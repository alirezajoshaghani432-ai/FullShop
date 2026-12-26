/**
 * Backup & Restore module (پشتیبان‌گیری و بازیابی) — نسخه ۲ (2026-12-25).
 *
 * Upgrade of the 2026-11-26 module. Everything still ships as a plain ZIP in
 * ./backups (outside the web root — reachable only through authenticated API),
 * but the module now really does the full lifecycle required by the admin spec:
 *
 *   createBackup({sections,label,kind})  database / uploads / code files,
 *                                        manifest v2 with SHA-256 checksum
 *   listBackups()                        + kind/label/sections/health from manifest
 *   verifyBackup(name)                   zip structure, path-safety scan,
 *                                        manifest parse, checksum verification
 *   restoreBackup(name, actor)           pre-restore emergency backup, atomic
 *                                        DB restore (single transaction), uploads
 *                                        restore, code files -> staging dir
 *   uploadBackupFromTmp(path, actor)     validates a zip dropped by the admin
 *                                        (size, signature, entries, manifest,
 *                                        checksum) and only then keeps it
 *   schedule                             daily/weekly/monthly auto backups driven
 *                                        by settings, retention keep-count
 *   runBackupJob / runRestoreJob         job-queue handlers (heavy work never
 *                                        blocks the HTTP request)
 *
 * Safety rules enforced here:
 *   - backups never contain .env / JWT secrets; sms_api_key is stored AES-GCM
 *     encrypted in the settings table, so it is encrypted inside the dump too
 *   - ZIP entry names are scanned against path traversal (ZIP Slip) on every
 *     read: absolute paths, "..", backslashes and empty segments are rejected
 *   - restore replaces data atomically inside one SQLite transaction; a failure
 *     rolls everything back, and the pre-restore emergency backup is kept either way
 *   - restore of the `files` section never overwrites the running code: it is
 *     extracted to ./backups/staging/<name>/ for the admin to review manually
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import db, { DB_TYPE } from '../db/index.js';
import { getSetting, setSetting, logActivity } from './helpers.js';
import { runV4Migrations } from '../db/migrations-v4.js';

const BACKUP_DIR = path.join(process.cwd(), 'backups');
const STAGING_DIR = path.join(BACKUP_DIR, 'staging');
const NAME_RE = /^backup-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}[-\w]*\.zip$/;
const DEFAULT_KEEP = 10;            // retention when no setting is present
const PRE_RESTORE_KEEP = 5;         // emergency pre-restore copies kept
const MAX_UPLOAD_MB = Math.max(10, parseInt(getSetting('backup_max_upload_mb', '300') || '300', 10) || 300);
const CREATE_TIME_BUDGET_S = 150;   // processing-time guard for backup creation
const RESTORE_TIME_BUDGET_S = 300;  // processing-time guard for restore
const FILES_SECTION_MAX_FILES = 2500;
const FILES_SECTION_MAX_FILE_BYTES = 15 * 1024 * 1024;
const FILES_SECTION_MAX_TOTAL = 250 * 1024 * 1024;
const UPLOADS_MAX_FILES = 4000;
const UPLOADS_MAX_FILE_BYTES = 30 * 1024 * 1024;
// Archive members allowed inside uploads/ on restore — anything executable or
// server-renderable is rejected (uploads only ever contain media/documents).
const UPLOAD_SAFE_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'ico', 'svg', 'bmp', 'avif', 'mp4', 'webm', 'mp3', 'ogg', 'pdf', 'txt', 'csv', 'json', 'woff', 'woff2', 'ttf', 'otf', 'eot']);

export const BACKUP_SECTIONS = {
    database: 'دیتابیس کامل (محصولات، سفارش‌ها، مشتریان، دسته‌بندی‌ها، تنظیمات، پیامک، ارسال و…)',
    uploads: 'تصاویر و فایل‌های بارگذاری‌شده',
    files: 'فایل‌های کد بک‌اند و فرانت‌اند (استخراج در پوشه staging، بدون بازنویسی خودکار)'
};

// ---------- CRC32 ----------
const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        t[n] = c;
    }
    return t;
})();
function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function sha256(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
function nowStamp(d = new Date()) { return d.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, ''); }
function sanitizeLabel(s) { return String(s || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40); }

// ---------- minimal ZIP writer ----------
function dosDateTime(d = new Date()) {
    const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time, date };
}

/**
 * files: [{ name: 'dir/file.txt', data: Buffer }]
 * Returns a Buffer of a valid .zip archive.
 */
export function buildZip(files) {
    const { time, date } = dosDateTime();
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const f of files) {
        const nameBuf = Buffer.from(f.name.replace(/\\/g, '/'), 'utf8');
        const crc = crc32(f.data);
        let method = 8; // deflate
        let payload = zlib.deflateRawSync(f.data, { level: 6 });
        if (payload.length >= f.data.length) { method = 0; payload = f.data; } // store already-compressed data
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0);
        lh.writeUInt16LE(20, 4);           // version needed
        lh.writeUInt16LE(0x0800, 6);       // UTF-8 flag
        lh.writeUInt16LE(method, 8);
        lh.writeUInt16LE(time, 10);
        lh.writeUInt16LE(date, 12);
        lh.writeUInt32LE(crc, 14);
        lh.writeUInt32LE(payload.length, 18);
        lh.writeUInt32LE(f.data.length, 22);
        lh.writeUInt16LE(nameBuf.length, 26);
        locals.push(lh, nameBuf, payload);

        const ch = Buffer.alloc(46);
        ch.writeUInt32LE(0x02014b50, 0);
        ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
        ch.writeUInt16LE(0x0800, 8);
        ch.writeUInt16LE(method, 10);
        ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14);
        ch.writeUInt32LE(crc, 16);
        ch.writeUInt32LE(payload.length, 20);
        ch.writeUInt32LE(f.data.length, 24);
        ch.writeUInt16LE(nameBuf.length, 28);
        ch.writeUInt32LE(offset, 42);
        centrals.push(ch, nameBuf);
        offset += lh.length + nameBuf.length + payload.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, eocd]);
}

// ---------- ZIP reader (pure Node; ZIP64 not needed — caps keep archives small) ----------
/** Parse the central directory; returns [{ name, method, csize, usize, dataStart, crc }]. */
export function readZipIndex(buf) {
    if (!buf || buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('فایل ZIP معتبر نیست');
    let eocd = -1;
    const floor = Math.max(0, buf.length - 22 - 65535);
    for (let i = buf.length - 22; i >= floor; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('ساختار ZIP کامل نیست (EOCD پیدا نشد)');
    const count = buf.readUInt16LE(eocd + 10);
    let ptr = buf.readUInt32LE(eocd + 16);
    const entries = [];
    for (let i = 0; i < count; i++) {
        if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error('فهرست مرکزی ZIP خراب است');
        const method = buf.readUInt16LE(ptr + 10);
        const crc = buf.readUInt32LE(ptr + 16);
        const csize = buf.readUInt32LE(ptr + 20);
        const usize = buf.readUInt32LE(ptr + 24);
        const nameLen = buf.readUInt16LE(ptr + 28);
        const extraLen = buf.readUInt16LE(ptr + 30);
        const commLen = buf.readUInt16LE(ptr + 32);
        const lho = buf.readUInt32LE(ptr + 42);
        const name = buf.slice(ptr + 46, ptr + 46 + nameLen).toString('utf8');
        if (lho + 30 > buf.length) throw new Error('آفست محلی ZIP نامعتبر است');
        const lnLen = buf.readUInt16LE(lho + 26);
        const leLen = buf.readUInt16LE(lho + 28);
        entries.push({ name, method, crc, csize, usize, dataStart: lho + 30 + lnLen + leLen });
        ptr += 46 + nameLen + extraLen + commLen;
    }
    return entries;
}

/** Extract one entry already returned by readZipIndex. */
export function zipExtract(buf, entry) {
    const data = buf.slice(entry.dataStart, entry.dataStart + entry.csize);
    if (entry.method === 0) return data;
    if (entry.method === 8) return zlib.inflateRawSync(data);
    throw new Error('روش فشرده‌سازی پشتیبانی نمی‌شود: ' + entry.method);
}

/**
 * ZIP-Slip guard. Only relative, forward-slash names inside the archive root
 * are accepted. Returns true when safe.
 */
export function zipEntrySafe(name) {
    if (!name || typeof name !== 'string') return false;
    if (name.length > 250) return false;
    if (name.includes('\\') || name.includes('\0')) return false;
    if (/[/\\]$/.test(name)) return false;                       // directory entries are not needed
    if (name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false; // absolute / drive
    if (/[\u0000-\u001f]/.test(name)) return false;              // control chars
    const parts = name.split('/');
    if (parts.some(p => p === '' || p === '.' || p === '..')) return false;
    return true;
}
function entryExt(name) {
    const m = /\.([a-z0-9]{1,8})$/i.exec(name);
    return m ? m[1].toLowerCase() : '';
}

// ---------- SQL dump (portable: SQLite & MySQL via the db bridge) ----------
function sqlQuote(v) {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
    if (Buffer.isBuffer(v)) return `X'${v.toString('hex').slice(0, 200000)}'`;
    return `'${String(v).replace(/'/g, "''")}'`;
}

function listTables() {
    try {
        return db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map(r => r.name);
    } catch {
        const rows = db.prepare(`SHOW TABLES`).all();
        return rows.map(r => Object.values(r)[0]);
    }
}

/** Tables that are NOT part of a backup: the persistent job queue is live
 *  operational state (a running restore job must survive its own restore). */
const SKIP_TABLES = new Set(['jobs']);

export function dumpDatabase() {
    const tables = listTables().filter(t => !SKIP_TABLES.has(t));
    const out = [`-- رادیس backup ${new Date().toISOString()}`, `-- Data-only dump (schema is created automatically on server boot).`, `SET foreign_key_checks = 0;`];
    const counts = {};
    for (const t of tables) {
        let cols = [];
        let rows = [];
        try {
            rows = db.prepare(`SELECT * FROM ${t}`).all();
            cols = rows.length ? Object.keys(rows[0]) : [];
        } catch (e) {
            out.push(`-- table ${t} skipped: ${e.message}`);
            continue;
        }
        counts[t] = rows.length;
        out.push(``, `-- ==== ${t} (${rows.length} rows) ====`);
        if (!rows.length) continue;
        const colList = cols.map(c => `\`${c}\``).join(', ');
        const CHUNK = 100;
        for (let i = 0; i < rows.length; i += CHUNK) {
            const chunk = rows.slice(i, i + CHUNK);
            const values = chunk.map(r => '(' + cols.map(c => sqlQuote(r[c])).join(', ') + ')').join(',\n  ');
            out.push(`INSERT INTO \`${t}\` (${colList}) VALUES\n  ${values};`);
        }
    }
    out.push('', `SET foreign_key_checks = 1;`, '');
    return { sql: out.join('\n'), counts, tables };
}

// ---------- walkers (with size/time budgets) ----------
function walkFiles(dir, base, files, limit = UPLOADS_MAX_FILES, maxBytes = UPLOADS_MAX_FILE_BYTES, deadline = 0) {
    if (files.length >= limit) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
        if (files.length >= limit) return;
        if (deadline && Date.now() > deadline) throw new Error('زمان ساخت پشتیبان به پایان رسید (فایل‌های بیش از حد زیاد)');
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walkFiles(full, base, files, limit, maxBytes, deadline);
        else if (e.isFile()) {
            try {
                if (fs.statSync(full).size <= maxBytes) {
                    files.push({ name: 'uploads/' + path.relative(base, full).replace(/\\/g, '/'), data: fs.readFileSync(full) });
                }
            } catch { /* unreadable file is skipped */ }
        }
    }
}

/** Code files for the `files` section — dist + configs, never .env/node_modules/backups/data. */
function collectCodeFiles(files, deadline) {
    const root = process.cwd();
    const targets = ['dist', 'package.json', 'package-lock.json', 'tailwind.config.cjs', 'tailwind.input.css', 'nginx-radys.conf', 'Dockerfile', 'docker-compose.yml'];
    let total = 0;
    const push = (full, rel) => {
        if (files.length >= FILES_SECTION_MAX_FILES) return;
        const st = fs.statSync(full);
        if (st.size > FILES_SECTION_MAX_FILE_BYTES || total + st.size > FILES_SECTION_MAX_TOTAL) return;
        total += st.size;
        files.push({ name: 'files/' + rel.replace(/\\/g, '/'), data: fs.readFileSync(full) });
    };
    const walk = (dir, rel) => {
        if (files.length >= FILES_SECTION_MAX_FILES) return;
        if (Date.now() > deadline) throw new Error('زمان ساخت پشتیبان به پایان رسید');
        let entries = [];
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            const full = path.join(dir, e.name);
            const r = rel ? rel + '/' + e.name : e.name;
            if (e.isDirectory()) walk(full, r);
            else if (e.isFile()) { try { push(full, r); } catch { /* skip */ } }
        }
    };
    for (const t of targets) {
        const full = path.join(root, t);
        try {
            if (fs.statSync(full).isDirectory()) walk(full, t);
            else push(full, t);
        } catch { /* missing config is fine */ }
    }
}

function readMetaFromZip(buf) {
    try {
        const entries = readZipIndex(buf);
        const m = entries.find(e => e.name === 'meta.json');
        if (!m) return { meta: null, entries };
        return { meta: JSON.parse(zipExtract(buf, m).toString('utf8')), entries };
    } catch (e) {
        return { meta: null, entries: [], error: e.message };
    }
}

// ---------- history (گزارش عملیات) ----------
const HISTORY_FILE = path.join(BACKUP_DIR, 'history.json');
function pushHistory(entry) {
    try {
        ensureDir();
        let h = { entries: [] };
        try { h = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')); } catch { /* first run */ }
        if (!Array.isArray(h.entries)) h.entries = [];
        h.entries.unshift({ ts: new Date().toISOString(), ...entry });
        h.entries = h.entries.slice(0, 100);
        fs.writeFileSync(HISTORY_FILE, JSON.stringify(h, null, 2));
    } catch { /* history is best-effort */ }
}
export function getBackupHistory(limit = 50) {
    try {
        const h = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
        return (h.entries || []).slice(0, limit);
    } catch { return []; }
}

// ---------- public API ----------
function ensureDir() { try { fs.mkdirSync(BACKUP_DIR, { recursive: true }); } catch { /* exists */ } }
function ensureStaging() { try { fs.mkdirSync(STAGING_DIR, { recursive: true }); } catch { /* exists */ } }

function retentionKeep() {
    const n = parseInt(getSetting('backup_keep_count', String(DEFAULT_KEEP)) || String(DEFAULT_KEEP), 10);
    return Math.min(100, Math.max(3, isNaN(n) ? DEFAULT_KEEP : n));
}

export function listBackups() {
    ensureDir();
    const items = [];
    for (const name of fs.readdirSync(BACKUP_DIR)) {
        if (!NAME_RE.test(name)) continue;
        try {
            const p = path.join(BACKUP_DIR, name);
            const st = fs.statSync(p);
            let meta = null, health = 'unverified';
            try {
                const r = readMetaFromZip(fs.readFileSync(p));
                meta = r.meta;
                if (!meta) health = 'invalid';
                else if (meta.version >= 2) health = 'ok';
                else health = 'legacy';
            } catch { health = 'invalid'; }
            const kind = (meta && meta.kind) || 'manual';
            items.push({
                name, size: st.size, created_at: meta?.created_at || st.mtime.toISOString(),
                kind, label: meta?.label || '', sections: meta?.sections || ['database', 'uploads'],
                tables: meta?.tables || {}, tables_total: meta?.tables ? Object.values(meta.tables).reduce((s, n) => s + Number(n || 0), 0) : null,
                files_count: meta?.files_count ?? null, version: meta?.version || 1,
                health
            });
        } catch { /* raced delete */ }
    }
    return items.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function backupFilePath(name) {
    if (!NAME_RE.test(name)) return null; // path traversal guard
    const p = path.join(BACKUP_DIR, name);
    return fs.existsSync(p) ? p : null;
}

export function deleteBackup(name) {
    const p = backupFilePath(name);
    if (!p) return false;
    try { fs.unlinkSync(p); return true; } catch { return false; }
}

/** Verify a backup archive: structure, path-safety, manifest, checksum. */
export function verifyBackup(name) {
    const p = backupFilePath(name);
    if (!p) return { ok: false, name, issues: ['فایل پشتیبان پیدا نشد'] };
    const issues = [];
    let buf;
    try { buf = fs.readFileSync(p); } catch (e) { return { ok: false, name, issues: ['خواندن فایل ناموفق بود: ' + e.message] }; }
    let entries = [], meta = null;
    try { const r = readMetaFromZip(buf); entries = r.entries; meta = r.meta; if (r.error) issues.push(r.error); }
    catch (e) { issues.push(e.message); }
    // path-safety scan on every entry
    const unsafe = entries.filter(e => !zipEntrySafe(e.name)).map(e => e.name);
    if (unsafe.length) issues.push('نام فایل غیرمجاز در آرشیو: ' + unsafe.slice(0, 3).join(', '));
    if (!meta) issues.push('manifest (meta.json) در پشتیبان نیست یا خراب است');
    const hasDb = entries.some(e => e.name === 'database.sql');
    const hasMeta = entries.some(e => e.name === 'meta.json');
    if (!hasMeta) issues.push('meta.json یافت نشد');
    let checksum_ok = null;
    if (meta && meta.version >= 2 && meta.sections?.includes('database')) {
        if (!hasDb) issues.push('database.sql در پشتیبان نیست');
        else {
            try {
                const e = entries.find(x => x.name === 'database.sql');
                checksum_ok = sha256(zipExtract(buf, e)) === meta.database_sql_sha256;
                if (!checksum_ok) issues.push('چک‌سام database.sql با manifest مطابقت ندارد — فایل دست‌کاری شده است');
            } catch (e) { issues.push('استخراج database.sql ناموفق: ' + e.message); }
        }
    } else if (meta && meta.version >= 2 && !meta.sections?.includes('database')) {
        // data-less backup (files only) — database.sql not required
    }
    if (meta && meta.kind === undefined && meta.tables) issues.push('فرمت قدیمی (v1) — بازیابی ممکن است ولی چک‌سام ندارد');
    const zipOk = issues.filter(i => /ZIP/.test(i)).length === 0;
    return {
        ok: issues.length === 0 || (issues.every(i => i.includes('فرمت قدیمی'))),
        name, size: buf.length, meta: meta || null,
        checks: { zip_ok: zipOk, entries: entries.length, meta_ok: !!meta, has_database: hasDb, checksum_ok, entries_safe: unsafe.length === 0 },
        issues, version: meta?.version || 1
    };
}

/** Create a backup zip. opts: { sections: ['database','uploads','files'], label, kind } */
export function createBackup(opts = {}) {
    ensureDir();
    const deadline = Date.now() + CREATE_TIME_BUDGET_S * 1000;
    const sections = Array.isArray(opts.sections) && opts.sections.length
        ? opts.sections.filter(s => ['database', 'uploads', 'files'].includes(s))
        : ['database', 'uploads'];
    const kind = ['manual', 'auto', 'uploaded', 'pre-restore'].includes(opts.kind) ? opts.kind : 'manual';
    const label = sanitizeLabel(opts.label || (kind === 'auto' ? 'auto' : ''));
    const started = Date.now();

    const files = [];
    let counts = {}, sqlChecksum = null;
    if (sections.includes('database')) {
        const d = dumpDatabase();
        counts = d.counts;
        const sqlBuf = Buffer.from(d.sql, 'utf8');
        sqlChecksum = sha256(sqlBuf);
        files.push({ name: 'database.sql', data: sqlBuf });
    }
    files.push({
        name: 'meta.json', data: Buffer.from(JSON.stringify({
            version: 2, app: 'radys',
            created_at: new Date().toISOString(), kind, label: label || null,
            sections, db_dialect: DB_TYPE === 'mysql' ? 'mysql' : 'sqlite',
            tables: counts, files_count: null, // filled below
            database_sql_sha256: sqlChecksum,
            secret_policy: 'بدون .env و بدون کلید خام؛ کلیدهای حساس داخل داده‌ها به‌صورت رمزنگاری‌شده (AES-256-GCM) ذخیره شده‌اند',
            duration_ms: null, note: 'بازیابی فقط از طریق پیشخوان > مدیریت پشتیبان‌گیری و بازیابی انجام شود.'
        }, null, 2), 'utf8')
    });
    if (sections.includes('uploads')) {
        const upDir = path.join(process.cwd(), 'public/static/uploads');
        walkFiles(upDir, upDir, files, UPLOADS_MAX_FILES, UPLOADS_MAX_FILE_BYTES, deadline);
        const seen = new Set(files.map(f => f.name));
        const uploadsAlt = [];
        walkFiles(path.join(process.cwd(), 'uploads'), path.join(process.cwd(), 'uploads'), uploadsAlt, UPLOADS_MAX_FILES, UPLOADS_MAX_FILE_BYTES, deadline);
        for (const f of uploadsAlt) if (!seen.has(f.name)) { seen.add(f.name); files.push(f); }
    }
    if (sections.includes('files')) collectCodeFiles(files, deadline);

    const metaIdx = files.findIndex(f => f.name === 'meta.json');
    const metaObj = JSON.parse(files[metaIdx].data.toString('utf8'));
    metaObj.files_count = files.length;
    metaObj.duration_ms = Date.now() - started;
    files[metaIdx].data = Buffer.from(JSON.stringify(metaObj, null, 2), 'utf8');

    const suffix = (kind === 'manual' && label) ? '-' + label : (kind !== 'manual' ? '-' + kind.replace(/[^a-z]/g, '') + (label ? '-' + label : '') : '');
    const name = `backup-${nowStamp()}${suffix}.zip`;
    const zip = buildZip(files);
    fs.writeFileSync(path.join(BACKUP_DIR, name), zip);

    // retention — never auto-prune pre-restore (emergency) copies
    const keep = retentionKeep();
    const prunable = listBackups().filter(b => b.kind !== 'pre-restore');
    for (const old of prunable.slice(keep)) deleteBackup(old.name);
    const preRestore = listBackups().filter(b => b.kind === 'pre-restore');
    for (const old of preRestore.slice(PRE_RESTORE_KEEP)) deleteBackup(old.name);

    return { name, size: zip.length, created_at: metaObj.created_at, kind, label: label || null, sections, tables: counts, files: files.length, duration_ms: metaObj.duration_ms };
}

// ---------- restore ----------
function currentTableCounts() {
    const out = {};
    for (const t of listTables()) {
        try { out[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n; } catch { out[t] = null; }
    }
    return out;
}

/** Preview for the confirmation step: what will be replaced. */
export function restorePreview(name) {
    const p = backupFilePath(name);
    if (!p) return { ok: false, issues: ['فایل پشتیبان پیدا نشد'] };
    const v = verifyBackup(name);
    const meta = v.meta;
    if (!meta) return { ok: false, issues: v.issues };
    const cur = currentTableCounts();
    const tables = Object.entries(meta.tables || {}).map(([t, n]) => ({ table: t, backup_rows: Number(n || 0), current_rows: cur[t] ?? null }));
    return {
        ok: true, name, meta,
        tables,
        current_totals: Object.values(cur).reduce((s, n) => s + (n || 0), 0),
        backup_totals: tables.reduce((s, r) => s + (r.backup_rows || 0), 0),
        warnings: [
            'تمام داده‌های فعلی (سفارش‌ها، مشتریان، محصولات و…) با محتوای این پشتیبان جایگزین می‌شوند.',
            'قبل از بازیابی، به‌صورت خودکار یک پشتیبان اضطراری «پیش از بازیابی» گرفته می‌شود.',
            ...v.issues
        ],
        version: v.version
    };
}

function restoreDatabaseSqlite(sqlText, schemaSql) {
    // Atomic: everything happens in one transaction; a failure rolls back.
    // (Kept as the single place documenting the approach; restoreBackup below
    //  runs the same sequence inline so it can report precise errors.)
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
        for (const t of listTables()) db.exec(`DROP TABLE IF EXISTS "${t}"`);
        db.exec(schemaSql);
        runV4Migrations(db, 'sqlite');
        db.exec(sqlText);
        db.exec('COMMIT');
    } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* */ }
        db.exec('PRAGMA foreign_keys = ON');
        throw e;
    }
    db.exec('PRAGMA foreign_keys = ON');
}

/** Real restore. Runs in the job worker, never in the HTTP thread. */
export function restoreBackup(name, actor = 'system') {
    const deadline = Date.now() + RESTORE_TIME_BUDGET_S * 1000;
    ensureDir();
    const started = Date.now();
    const p = backupFilePath(name);
    if (!p) throw new Error('فایل پشتیبان پیدا نشد');
    const v = verifyBackup(name);
    if (!v.ok) throw new Error('پشتیبان سالم نیست: ' + (v.issues || []).join(' | '));
    const meta = v.meta;
    if (!meta) throw new Error('manifest پشتیبان خوانده نشد');

    // 1) emergency backup of the CURRENT state — abort the restore if it fails
    let emergency;
    try {
        emergency = createBackup({ sections: ['database', 'uploads'], kind: 'pre-restore', label: 'پیش از بازیابی' });
    } catch (e) {
        throw new Error('بکاپ اضطراری پیش از بازیابی ساخته نشد — بازیابی متوقف شد: ' + e.message);
    }

    const buf = fs.readFileSync(p);
    const entries = readZipIndex(buf);
    const result = { name, emergency_backup: emergency.name, restored: [], warnings: [] };

    // 2) database restore
    if (meta.sections?.includes('database') !== false) { // v1 archives always carry the dump
        const dbEntry = entries.find(e => e.name === 'database.sql');
        if (dbEntry) {
            if (DB_TYPE !== 'mysql') {
                const schemaSql = fs.readFileSync(path.join(process.cwd(), 'dist/db/schema.sql'), 'utf8');
                const dumpSql = zipExtract(buf, dbEntry).toString('utf8').replace(/^SET foreign_key_checks.*$/mg, '');
                db.exec('PRAGMA foreign_keys = OFF');
                db.exec('BEGIN');
                try {
                    // jobs table stays untouched — the running restore job survives
                    for (const t of listTables()) if (!SKIP_TABLES.has(t)) db.exec(`DROP TABLE IF EXISTS "${t}"`);
                    db.exec(schemaSql);
                    runV4Migrations(db, 'sqlite');
                    // Schema-drift reconciliation: the dump may carry columns that
                    // boot-time ensureColumn migrations add outside schema.sql (e.g.
                    // categories.attribute_schema). Align every fresh table with the
                    // dump's column list before importing (SQLite is dynamically
                    // typed — TEXT is a safe universal catch-up column type).
                    const dumpCols = {};
                    for (const m of dumpSql.matchAll(/^INSERT INTO `(\w+)` \(([^)]+)\)/mg)) {
                        if (!dumpCols[m[1]]) dumpCols[m[1]] = m[2].split(',').map(s => s.replace(/`/g, '').trim()).filter(Boolean);
                    }
                    for (const [t, cols] of Object.entries(dumpCols)) {
                        const info = db.prepare(`PRAGMA table_info("${t}")`).all();
                        if (!info.length) { // table unknown to the fresh schema — create it generically
                            db.exec(`CREATE TABLE "${t}" (${cols.map(c => `"${c}" TEXT`).join(', ')})`);
                            continue;
                        }
                        const have = new Set(info.map(c => c.name));
                        for (const c of cols) if (!have.has(c)) db.exec(`ALTER TABLE "${t}" ADD COLUMN "${c}" TEXT`);
                    }
                    // schema.sql + migrations re-seed some tables (admin_roles,
                    // sms_events, ...) — clear every table the dump will import
                    // so the dump INSERTs never collide with the fresh seeds
                    for (const t of Object.keys(meta.tables || {})) {
                        if (!SKIP_TABLES.has(t)) { try { db.exec(`DELETE FROM "${t}"`); } catch { /* */ } }
                    }
                    db.exec(dumpSql);
                    db.exec('COMMIT');
                } catch (e) {
                    try { db.exec('ROLLBACK'); } catch { /* */ }
                    db.exec('PRAGMA foreign_keys = ON');
                    throw new Error('بازیابی دیتابیس ناموفق بود و به حالت قبل برگشت (ROLLBACK): ' + e.message);
                }
                db.exec('PRAGMA foreign_keys = ON');
                result.restored.push('database');
            } else {
                // MySQL bridge — best-effort, statement-by-statement
                const schemaSql = fs.readFileSync(path.join(process.cwd(), 'dist/db/schema.mysql.sql'), 'utf8');
                const dumpSql = zipExtract(buf, dbEntry).toString('utf8');
                try {
                    db.exec('SET foreign_key_checks = 0');
                    for (const t of listTables()) if (!SKIP_TABLES.has(t)) db.exec(`DROP TABLE IF EXISTS \`${t}\``);
                    for (const stmt of schemaSql.split(';')) { const s = stmt.split('\n').filter(l => !l.trim().startsWith('--')).join('\n').trim(); if (s) db.exec(s); }
                    runV4Migrations(db, 'mysql');
                    for (const t of Object.keys(meta.tables || {})) {
                        if (!SKIP_TABLES.has(t)) { try { db.exec(`DELETE FROM \`${t}\``); } catch { /* */ } }
                    }
                    for (const stmt of dumpSql.split(';\n')) { const s = stmt.trim(); if (s && !/^--/.test(s)) db.exec(s); }
                    db.exec('SET foreign_key_checks = 1');
                    result.restored.push('database');
                } catch (e) {
                    result.warnings.push('بازیابی MySQL کامل نشد: ' + e.message);
                }
            }
        } else {
            result.warnings.push('پشتیبان شامل database.sql نیست — فقط فایل‌ها بازیابی می‌شوند');
        }
    }

    if (Date.now() > deadline) throw new Error('زمان بازیابی به پایان رسید');

    // 3) uploads restore — clear both mirrors, then extract safe entries
    const upEntries = entries.filter(e => e.name.startsWith('uploads/'));
    if (upEntries.length) {
        const targets = [path.join(process.cwd(), 'public/static/uploads'), path.join(process.cwd(), 'uploads')];
        const rmrf = (dir) => {
            try {
                for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                    const full = path.join(dir, e.name);
                    if (e.isDirectory()) { rmrf(full); try { fs.rmdirSync(full); } catch { /* */ } }
                    else { try { fs.unlinkSync(full); } catch { /* */ } }
                }
            } catch { /* missing dir */ }
        };
        for (const t of targets) { rmrf(t); try { fs.mkdirSync(t, { recursive: true }); } catch { /* */ } }
        let ok = 0, skipped = 0;
        for (const e of upEntries) {
            const rel = e.name.slice('uploads/'.length);
            if (!zipEntrySafe(e.name) || !UPLOAD_SAFE_EXT.has(entryExt(rel))) { skipped++; continue; }
            const data = zipExtract(buf, e);
            for (const t of targets) {
                const dest = path.join(t, rel);
                if (!dest.startsWith(t + path.sep)) { skipped++; continue; } // belt & braces
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                fs.writeFileSync(dest, data);
            }
            ok++;
        }
        result.uploads_restored = ok;
        if (skipped) result.warnings.push(`${skipped} فایل نامعتبر از بازیابی فایل‌ها حذف شد`);
        result.restored.push('uploads');
    }

    // 4) code files — staging only (never overwrite the running app automatically)
    const fileEntries = entries.filter(e => e.name.startsWith('files/'));
    if (fileEntries.length) {
        ensureStaging();
        const stageRoot = path.join(STAGING_DIR, name.replace(/\.zip$/, ''));
        try { fs.rmSync(stageRoot, { recursive: true, force: true }); } catch { /* */ }
        fs.mkdirSync(stageRoot, { recursive: true });
        let ok = 0;
        for (const e of fileEntries) {
            const rel = e.name.slice('files/'.length);
            if (!zipEntrySafe(e.name)) continue;
            const dest = path.join(stageRoot, rel);
            if (!dest.startsWith(stageRoot + path.sep)) continue;
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, zipExtract(buf, e));
            ok++;
        }
        result.staging_dir = stageRoot;
        result.staging_files = ok;
        result.warnings.push('فایل‌های کد در پوشه staging استخراج شدند و به‌صورت خودکار روی کد در حال اجرا بازنویسی نمی‌شوند.');
        result.restored.push('files');
    }

    // 5) fresh caches + summary
    result.duration_ms = Date.now() - started;
    result.tables_after = currentTableCounts();
    try { import('../utils/ssr-cache.js').then(m => m.cacheClearAll && m.cacheClearAll()).catch(() => { }); } catch { /* */ }
    return result;
}

// ---------- upload ----------
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

/**
 * Validate + accept a backup file the admin uploaded. The tmp file is REMOVED
 * on rejection and renamed into ./backups on acceptance. Returns a report.
 */
export function uploadBackupFromTmp(tmpPath, actor = 'system') {
    ensureDir();
    const issues = [];
    try {
        const st = fs.statSync(tmpPath);
        if (st.size > MAX_UPLOAD_BYTES) issues.push(`حجم فایل (${(st.size / 1048576).toFixed(1)}MB) از سقف مجاز ${MAX_UPLOAD_MB}MB بیشتر است`);
        if (st.size < 100) issues.push('فایل خالی یا خراب است');
        if (issues.length) { try { fs.unlinkSync(tmpPath); } catch { /* */ } return { ok: false, issues }; }
        const buf = fs.readFileSync(tmpPath);
        let entries = [], meta = null, parseError = null;
        try { const r = readMetaFromZip(buf); entries = r.entries; meta = r.meta; parseError = r.error || null; }
        catch (e) { parseError = e.message; }
        if (parseError) issues.push('ساختار ZIP نامعتبر: ' + parseError);
        const unsafe = entries.filter(e => !zipEntrySafe(e.name)).map(e => e.name);
        if (unsafe.length) issues.push('نام فایل غیرمجاز (خطر ZIP Slip): ' + unsafe.slice(0, 3).join(', '));
        if (!meta) issues.push('meta.json (manifest) یافت نشد — این فایل بکاپ رادیس نیست');
        else if (meta.app && meta.app !== 'radys') issues.push('این پشتیبان متعلق به فروشگاه رادیس نیست');
        let checksum_ok = null;
        if (meta && meta.version >= 2 && meta.database_sql_sha256) {
            const e = entries.find(x => x.name === 'database.sql');
            if (e) {
                checksum_ok = sha256(zipExtract(buf, e)) === meta.database_sql_sha256;
                if (!checksum_ok) issues.push('چک‌سام database.sql درست نیست — فایل دست‌کاری شده یا خراب است');
            }
        }
        if (issues.length) { try { fs.unlinkSync(tmpPath); } catch { /* */ } return { ok: false, issues, meta: meta || null }; }

        // accept: keep the original creation time in the name when identifiable
        let base = 'backup-' + nowStamp();
        if (meta?.created_at) {
            const d = new Date(meta.created_at);
            if (!isNaN(d) && Date.now() - d.getTime() > 60000) base = 'backup-' + nowStamp(d);
        }
        let name = base + '-up.zip';
        let i = 2;
        while (fs.existsSync(path.join(BACKUP_DIR, name))) name = `${base}-up-${i++}.zip`;
        fs.renameSync(tmpPath, path.join(BACKUP_DIR, name));
        pushHistory({ action: 'upload', ok: true, name, user: actor, size: buf.length, kind: meta?.kind || 'uploaded' });
        return { ok: true, name, size: buf.length, meta, checks: { entries: entries.length, checksum_ok, safe: true } };
    } catch (e) {
        try { fs.unlinkSync(tmpPath); } catch { /* */ }
        return { ok: false, issues: ['بررسی فایل ناموفق بود: ' + (e.message || e)] };
    }
}

// ---------- schedule (بکاپ خودکار روزانه/هفتگی/ماهانه) ----------
export function getBackupSchedule() {
    const schedule = ['off', 'daily', 'weekly', 'monthly'].includes(getSetting('backup_schedule', 'off')) ? getSetting('backup_schedule', 'off') : 'off';
    const hour = Math.min(23, Math.max(0, parseInt(getSetting('backup_schedule_hour', '3') || '3', 10) || 3));
    return {
        schedule, hour,
        keep_count: retentionKeep(),
        max_upload_mb: MAX_UPLOAD_MB,
        last_run: getSetting('backup_schedule_last_run', '') || null
    };
}

export function setBackupSchedule(cfg = {}) {
    const valid = ['off', 'daily', 'weekly', 'monthly'];
    if (cfg.schedule !== undefined) {
        if (!valid.includes(cfg.schedule)) throw new Error('مقدار زمان‌بندی نامعتبر است');
        setSetting('backup_schedule', cfg.schedule);
    }
    if (cfg.hour !== undefined) {
        const h = parseInt(cfg.hour, 10);
        if (isNaN(h) || h < 0 || h > 23) throw new Error('ساعت باید بین ۰ تا ۲۳ باشد');
        setSetting('backup_schedule_hour', String(h));
    }
    if (cfg.keep_count !== undefined) {
        const n = parseInt(cfg.keep_count, 10);
        if (isNaN(n) || n < 3 || n > 100) throw new Error('تعداد نگهداری باید بین ۳ تا ۱۰۰ باشد');
        setSetting('backup_keep_count', String(n));
    }
    return getBackupSchedule();
}

/** Most recent slot boundary the schedule should have fired at. */
function currentSlotStart(schedule, hour, now = new Date()) {
    const slot = new Date(now);
    slot.setHours(hour, 0, 0, 0);
    if (schedule === 'daily') {
        if (now < slot) slot.setDate(slot.getDate() - 1);
        return slot;
    }
    if (schedule === 'weekly') {
        while (slot.getDay() !== 1) slot.setDate(slot.getDate() - 1); // Monday 00:00 base
        if (now < slot) slot.setDate(slot.getDate() - 7);
        return slot;
    }
    if (schedule === 'monthly') {
        slot.setDate(1);
        if (now < slot) { slot.setMonth(slot.getMonth() - 1); slot.setDate(1); }
        return slot;
    }
    return null;
}

export async function runAutoBackupIfDue() {
    try {
        const cfg = getBackupSchedule();
        if (cfg.schedule === 'off') return null;
        const slot = currentSlotStart(cfg.schedule, cfg.hour);
        if (!slot) return null;
        const last = cfg.last_run ? new Date(cfg.last_run) : null;
        if (last && !isNaN(last) && last >= slot) return null;
        const result = createBackup({ sections: ['database', 'uploads'], kind: 'auto', label: cfg.schedule });
        setSetting('backup_schedule_last_run', new Date().toISOString());
        pushHistory({ action: 'auto_backup', ok: true, name: result.name, size: result.size, user: 'scheduler', kind: 'auto' });
        logActivity({ user_id: null, user_name: 'scheduler', action: 'create', entity_type: 'backup', entity_id: result.name, details: { auto: true, schedule: cfg.schedule, size: result.size } });
        return result;
    } catch (e) {
        pushHistory({ action: 'auto_backup', ok: false, user: 'scheduler', error: String(e?.message || e).slice(0, 300) });
        logActivity({ user_id: null, user_name: 'scheduler', action: 'job_failed', entity_type: 'backup', entity_id: 'auto', details: { error: String(e?.message || e).slice(0, 300) } });
        return null;
    }
}

// ---------- job handlers (registered in server.js) ----------
export function runBackupJob(payload = {}) {
    const user = payload.__user || 'system';
    const result = createBackup({ sections: payload.sections, label: payload.label, kind: payload.kind || 'manual' });
    pushHistory({ action: 'create', ok: true, name: result.name, size: result.size, user: user.full_name || user, kind: result.kind, sections: result.sections });
    logActivity({ user_id: user.id || null, user_name: user.full_name || String(user), action: 'create', entity_type: 'backup', entity_id: result.name, details: { size: result.size, sections: result.sections, kind: result.kind } });
    return result;
}

export function runRestoreJob(payload = {}) {
    const user = payload.__user || 'system';
    try {
        const result = restoreBackup(payload.name, user.full_name || String(user));
        pushHistory({ action: 'restore', ok: true, name: payload.name, user: user.full_name || String(user), emergency: result.emergency_backup, duration_ms: result.duration_ms });
        logActivity({ user_id: user.id || null, user_name: user.full_name || String(user), action: 'restore', entity_type: 'backup', entity_id: payload.name, details: { emergency: result.emergency_backup, restored: result.restored } });
        import('../api/admin-ops.js').then(m => m.pushNotification && m.pushNotification({
            title: 'بازیابی پشتیبان انجام شد',
            body: `پشتیبان ${payload.name} با موفقیت بازیابی شد. بکاپ اضطراری: ${result.emergency_backup}`,
            kind: 'tech'
        })).catch(() => { });
        return result;
    } catch (e) {
        pushHistory({ action: 'restore', ok: false, name: payload.name, user: user.full_name || String(user), error: String(e?.message || e).slice(0, 300) });
        logActivity({ user_id: user.id || null, user_name: user.full_name || String(user), action: 'job_failed', entity_type: 'backup_restore', entity_id: payload.name, details: { error: String(e?.message || e).slice(0, 300) } });
        throw e;
    }
}
