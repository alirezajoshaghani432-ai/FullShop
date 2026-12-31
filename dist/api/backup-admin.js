/**
 * Backup admin API (پیشخوان > مدیریت پشتیبان‌گیری و بازیابی) — 2026-12-25.
 * Mounted at /api in server.js BEFORE miscApi; the legacy /admin/backups
 * handlers in misc.js were removed so this router is the single source.
 *
 * Security model:
 *  - every route requires an admin token AND the /admin/backup role section
 *    (enforced twice: adminRoleRequired here + the /api/admin/* section gate
 *     in server.js which maps seg `backups` -> section `backup`)
 *  - uploaded archives are validated (size, zip signature, path-safety,
 *     manifest, checksum) before they are ever kept in ./backups
 *  - heavy work (create / restore) runs in the persistent job queue
 */
import { Hono } from 'hono';
import fs from 'node:fs';
import path from 'node:path';
import { bodyLimit } from 'hono/body-limit';
import db from '../db/index.js';
import { adminRoleRequired, requirePerm } from '../middleware/auth.js';
import { logActivity } from '../utils/helpers.js';
import { enqueueJob } from '../utils/jobs.js';
import {
    listBackups, backupFilePath, deleteBackup, verifyBackup, restorePreview,
    uploadBackupFromTmp, MAX_UPLOAD_BYTES, getBackupSchedule, setBackupSchedule,
    getBackupHistory, BACKUP_SECTIONS, runBackupJob, runRestoreJob
} from '../utils/backup.js';

const backupAdmin = new Hono();

/** Read a backup_* job row (scoped so admin can poll only backup jobs). */
function jobInfo(id) {
    const job = db.prepare(`SELECT id, kind, status, attempts, result FROM jobs WHERE id = ?`).get(id);
    if (!job || !/^backup_/.test(job.kind || '')) return null;
    let parsed = null;
    try { parsed = JSON.parse(job.result || 'null'); } catch { parsed = null; }
    return { id: job.id, kind: job.kind, status: job.status, attempts: job.attempts, result: parsed };
}

backupAdmin.get('/admin/backups', requirePerm('backup.view'), (c) => {
    return c.json({
        success: true, code: 200,
        data: {
            items: listBackups(),
            sections: BACKUP_SECTIONS,
            schedule: getBackupSchedule(),
            history: getBackupHistory(20)
        }
    });
});

backupAdmin.post('/admin/backups', requirePerm('backup.create'), async (c) => {
    let body = {};
    try { body = await c.req.json(); } catch { /* empty body = default full backup */ }
    const sections = Array.isArray(body.sections) && body.sections.length ? body.sections : ['database', 'uploads'];
    const label = typeof body.label === 'string' ? body.label.slice(0, 40) : '';
    const user = c.get('user');
    const actor = { id: user.id, full_name: user.full_name };
    try {
        if (body.async === false) {
            const result = runBackupJob({ sections, label, kind: 'manual', __user: actor });
            return c.json({ success: true, data: { ...result, async: false }, message: 'پشتیبان ساخته شد', code: 200 });
        }
        const jobId = enqueueJob('backup_create', { sections, label, kind: 'manual', __user: actor });
        return c.json({ success: true, data: { job_id: jobId, async: true }, message: 'ساخت پشتیبان در صف اجرا قرار گرفت', code: 202 });
    } catch (e) {
        return c.json({ success: false, message: 'ساخت پشتیبان ناموفق بود: ' + (e.message || ''), code: 500 }, 500);
    }
});

backupAdmin.get('/admin/backups/job/:id', requirePerm('backup.view'), (c) => {
    const info = jobInfo(parseInt(c.req.param('id'), 10));
    if (!info) return c.json({ success: false, message: 'وظیفه پیدا نشد', code: 404 }, 404);
    return c.json({ success: true, data: info, code: 200 });
});

backupAdmin.get('/admin/backups/schedule', requirePerm('backup.view'), (c) => {
    return c.json({ success: true, data: getBackupSchedule(), code: 200 });
});

backupAdmin.put('/admin/backups/schedule', requirePerm('backup.create'), async (c) => {
    try {
        const body = await c.req.json();
        const cfg = setBackupSchedule(body);
        const user = c.get('user');
        logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'backup_schedule', entity_id: cfg.schedule, details: cfg });
        return c.json({ success: true, data: cfg, message: 'زمان‌بندی ذخیره شد', code: 200 });
    } catch (e) {
        return c.json({ success: false, message: e.message || 'خطا', code: 400 }, 400);
    }
});

backupAdmin.get('/admin/backups/history', requirePerm('backup.view'), (c) => {
    return c.json({ success: true, data: getBackupHistory(50), code: 200 });
});

backupAdmin.post('/admin/backups/upload',
    bodyLimit({
        maxSize: MAX_UPLOAD_BYTES,
        onError: (c) => c.json({ success: false, message: 'حجم فایل بکاپ از سقف مجاز بیشتر است', code: 413 }, 413)
    }),
    requirePerm('backup.create'),
    async (c) => {
        try {
            const body = await c.req.parseBody();
            const file = body.file;
            if (!file || typeof file === 'string') return c.json({ success: false, message: 'فایلی ارسال نشد', code: 400 }, 400);
            if (!/\.zip$/i.test(file.name || '')) return c.json({ success: false, message: 'فقط فایل ZIP پذیرفته می‌شود', code: 400 }, 400);
            const tmp = path.join(process.cwd(), 'backups', `.tmp-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.zip`);
            fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
            const user = c.get('user');
            const report = uploadBackupFromTmp(tmp, user.full_name || String(user.id));
            if (!report.ok) {
                logActivity({ user_id: user.id, user_name: user.full_name, action: 'upload_rejected', entity_type: 'backup', entity_id: file.name, details: { issues: report.issues } });
                return c.json({ success: false, message: 'فایل بکاپ رد شد', data: { ok: false, issues: report.issues, meta: report.meta }, code: 400 }, 400);
            }
            logActivity({ user_id: user.id, user_name: user.full_name, action: 'upload', entity_type: 'backup', entity_id: report.name, details: { size: report.size } });
            return c.json({ success: true, data: report, message: 'پشتیبان با موفقیت بارگذاری و اعتبارسنجی شد', code: 200 });
        } catch (e) {
            return c.json({ success: false, message: 'بارگذاری ناموفق بود: ' + (e.message || ''), code: 500 }, 500);
        }
    });

backupAdmin.post('/admin/backups/:name/verify', requirePerm('backup.view'), (c) => {
    const report = verifyBackup(c.req.param('name'));
    return c.json({ success: report.ok, data: report, message: report.ok ? 'پشتیبان سالم است' : 'پشتیبان مشکل دارد', code: 200 });
});

/** Two-phase restore: without confirm -> preview; with confirm -> enqueue job. */
backupAdmin.post('/admin/backups/:name/restore', requirePerm('backup.restore'), async (c) => {
    const name = c.req.param('name');
    let body = {};
    try { body = await c.req.json(); } catch { /* preview by default */ }
    const user = c.get('user');
    if (!body.confirm) {
        const preview = restorePreview(name);
        if (!preview.ok) return c.json({ success: false, message: 'پشتیبان قابل بازیابی نیست', data: preview, code: 400 }, 400);
        return c.json({ success: true, data: { ...preview, preview: true }, message: 'پیش‌نمایش بازیابی', code: 200 });
    }
    try {
        const jobId = enqueueJob('backup_restore', { name, __user: { id: user.id, full_name: user.full_name } });
        return c.json({ success: true, data: { job_id: jobId }, message: 'بازیابی در صف اجرا قرار گرفت', code: 202 });
    } catch (e) {
        return c.json({ success: false, message: 'قرار دادن بازیابی در صف ناموفق بود: ' + (e.message || ''), code: 500 }, 500);
    }
});

backupAdmin.get('/admin/backups/:name/download', requirePerm('backup.download'), (c) => {
    const p = backupFilePath(c.req.param('name'));
    if (!p) return c.json({ success: false, message: 'فایل پشتیبان پیدا نشد', code: 404 }, 404);
    c.header('Content-Type', 'application/zip');
    c.header('Content-Disposition', `attachment; filename="${path.basename(p)}"`);
    c.header('Content-Length', String(fs.statSync(p).size));
    return c.body(fs.createReadStream(p), 200);
});

backupAdmin.delete('/admin/backups/:name', requirePerm('backup.delete'), (c) => {
    const name = c.req.param('name');
    const ok = deleteBackup(name);
    if (!ok) return c.json({ success: false, message: 'حذف ناموفق بود یا فایل پیدا نشد', code: 404 }, 404);
    const user = c.get('user');
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'backup', entity_id: name });
    return c.json({ success: true, message: 'پشتیبان حذف شد', code: 200 });
});

export default backupAdmin;
