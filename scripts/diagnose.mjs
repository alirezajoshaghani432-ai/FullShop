#!/usr/bin/env node
/**
 * radys diagnose — بررسی سلامت فروشگاه رادیس (۲۰۲6-12-29)
 * ------------------------------------------------------------------
 * چه چیزی را جواب می‌دهد:
 *   1) آیا seed اجرا شده و دیتابیس با دادهٔ دمو جایگزین شده؟
 *   2) تعداد دسته/محصول/مقاله/بلوک/صفحه چقدر است؟
 *   3) آیا job گیرکرده (به‌خصوص بازیابی بکاپ) وجود دارد؟
 *   4) آیا فایل‌های CSS ازپیش‌فشرده (‌.br/.gz) از نسخهٔ خام کهنه‌ترند؟
 *      (علت اصلی «چینش سایت به هم می‌ریزه» بعد از استقرار)
 *   5) آیا ASSET_V / MPV با آخرین تغییر CSS هماهنگ است؟
 *   6) چند مقاله صفحهٔ اصلی نشان می‌دهد و چند کل مقالهٔ منتشرشده هست؟
 *
 * خروجی: یک گزارش UTF-8 در diagnose-report.txt + چند خط ASCII در کنسول.
 * اجرا:  node scripts/diagnose.mjs
 * (با همان DB_* محیطی که سرور استفاده می‌کند)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lines = [];
const L = (s = '') => lines.push(s);

let exitCode = 0;
const FAIL = (s) => { exitCode = 1; L('  [FAIL] ' + s); };
const OK = (s) => L('  [ ok ] ' + s);
const WARN = (s) => L('  [warn] ' + s);
const INFO = (s) => L('  [....] ' + s);

L('========================================================');
L(' radys.ir — گزارش سلامت سایت');
L(' تاریخ اجرا: ' + new Date().toISOString());
L(' ریشه پروژه : ' + ROOT);
L('========================================================');

// ---------------------------------------------------------------- 1) دیتابیس
let db = null;
try {
    const mod = await import(pathToFileURL(path.join(ROOT, 'dist', 'db', 'index.js')).href);
    db = mod.default;
    L('');
    L('[1] وضعت دیتابیس');
    const cnt = (t) => {
        try { return Number(db.prepare(`SELECT COUNT(*) AS c FROM ${t}`).get().c); }
        catch (e) { return null; }
    };
    const tables = ['users', 'products', 'categories', 'brands', 'posts', 'site_blocks', 'site_pages', 'settings', 'orders', 'banners', 'jobs'];
    const counts = {};
    for (const t of tables) counts[t] = cnt(t);
    for (const t of tables) {
        if (counts[t] === null) INFO(`${t}: n/a (جدول وجود ندارد)`);
        else INFO(`${t}: ${counts[t]}`);
    }

    // ------------------------------------------------------------ 2) ردِ seed
    L('');
    L('[2] بررسی اینکه آیا seed اجرا شده (دادهٔ دمو جایگزین شده) یا نه');
    const demoMarkers = [];
    const has = (sql, ...a) => { try { return !!db.prepare(sql).get(...a); } catch (e) { return false; } };
    if (has(`SELECT 1 AS x FROM users WHERE email = 'customer@example.com'`)) demoMarkers.push('کاربر نمونه customer@example.com');
    if (has(`SELECT 1 AS x FROM products WHERE slug = 'dlink-dwr-m921'`)) demoMarkers.push('محصول نمونه dlink-dwr-m921');
    if (has(`SELECT 1 AS x FROM posts WHERE slug = 'sfp-module-guide'`)) demoMarkers.push('مقالهٔ نمونه sfp-module-guide');
    if (has(`SELECT 1 AS x FROM settings WHERE key = 'email' AND value = 'info@example.com'`)) demoMarkers.push('ایمیل پیش‌فرض info@example.com');
    if (has(`SELECT 1 AS x FROM orders WHERE order_number LIKE 'NCP-%' AND customer_email = 'customer@example.com'`)) demoMarkers.push('سفارش نمونه');

    const adminCount = cnt('users');
    // Forensic: if the catalog was re-created AFTER real activity existed, seed wiped it.
    const ts = (sql) => { try { const r = db.prepare(sql).get(); return r && r.v ? String(r.v) : null; } catch (e) { return null; } };
    const oldestActivity = ts(`SELECT MIN(created_at) AS v FROM activity_logs`);
    const oldestOrder = ts(`SELECT MIN(created_at) AS v FROM orders`);
    const oldestProduct = ts(`SELECT MIN(created_at) AS v FROM products`);
    const oldestUser = ts(`SELECT MIN(created_at) AS v FROM users`);
    INFO(`oldest activity=${oldestActivity || 'n/a'} | oldest order=${oldestOrder || 'n/a'} | oldest product=${oldestProduct || 'n/a'} | oldest user=${oldestUser || 'n/a'}`);
    const t = (s) => (s ? Date.parse(String(s).replace(' ', 'T')) : NaN);
    // real activity started before the catalog existed => catalog was replaced later
    const replaced = demoMarkers.length > 0
        && Number.isFinite(t(oldestProduct))
        && ((Number.isFinite(t(oldestActivity)) && t(oldestProduct) > t(oldestActivity) + 60000)
            || (Number.isFinite(t(oldestUser)) && t(oldestProduct) > t(oldestUser) + 60000));

    if (replaced) {
        FAIL(`نشانه‌های دادهٔ دمو پیدا شد (${demoMarkers.length} مورد): ${demoMarkers.join(' | ')}`);
        FAIL('==> محصولات دوباره ساخته شده‌اند در حالی که فعالیت/کاربر قدیمی‌تر است ⇒ احتمالاً seed اجرا شده.');
        FAIL('==> راه‌حل: نزدیک‌ترین بکاپ خودکار را بازیابی کنید (پیشخوان ← بکاپ).');
    }
    else if (demoMarkers.length) {
        WARN(`نشانه‌های دادهٔ seed پیدا شد (${demoMarkers.length} مورد) ولی ردِ جایگزینی دیده نشد — احتمالاً این دیتابیس همان دادهٔ اولیهٔ نصب است.`);
        INFO(demoMarkers.join(' | '));
    }
    else if (adminCount === 0) {
        FAIL('هیچ کاربری وجود ندارد — دیتابیس خالی است.');
    }
    else {
        OK('هیچ نشانه‌ای از دادهٔ دمو/seed پیدا نشد — دیتابیس به‌نظر واقعی است.');
    }
    if (counts.products === 0) FAIL('تعداد محصول صفر است!');
    if (counts.categories === 0) FAIL('تعداد دسته‌بندی صفر است!');
    if (counts.posts === 0) WARN('هیچ مقاله‌ای منتشر نشده است.');
    if (counts.site_blocks === 0) WARN('site_blocks خالی است — متن‌های بنرها از پیش‌فرض‌ها رندر می‌شود.');

    // ------------------------------------------------------- 3) job های گیرکرده
    L('');
    L('[3] صف کارها (job) — به‌خصوص بازیابی بکاپ');
    try {
        const jobs = db.prepare(`SELECT id, kind, status, attempts, created_at, result FROM jobs ORDER BY id DESC LIMIT 15`).all();
        if (!jobs.length) INFO('هیچ jobی ثبت نشده است.');
        for (const j of jobs) {
            const line = `#${j.id} ${j.kind} ${j.status} tries=${j.attempts} ${j.created_at}`;
            if (j.status === 'pending' && j.kind === 'backup_restore') FAIL('بازیابی بکاپ در صف اجراست: ' + line);
            else if (j.status === 'pending') WARN('job در انتظار اجرا: ' + line);
            else if (j.status === 'running') WARN('job در حال اجرا: ' + line);
            else INFO(line);
        }
    }
    catch (e) { INFO('جدول jobs در دسترس نیست: ' + e.message); }

    // ------------------------------------------------- 4) آخرین فعالیت ادمین
    L('');
    L('[4] آخرین فعالیت‌های ثبت‌شده (آیا کسی دسته/محصول را تغییر داده؟)');
    try {
        const logs = db.prepare(`SELECT action, entity_type, entity_id, user_name, created_at FROM activity_logs ORDER BY id DESC LIMIT 12`).all();
        if (!logs.length) INFO('activity_logs خالی است.');
        for (const g of logs) INFO(`${g.created_at} | ${g.action} ${g.entity_type}#${g.entity_id} | ${g.user_name || '-'}`);
    }
    catch (e) { INFO('activity_logs در دسترس نیست: ' + e.message); }

    // ------------------------------------- 5) تعداد مقالات صفحهٔ اصلی vs کل
    L('');
    L('[5] مقالات');
    try {
        const published = Number(db.prepare(`SELECT COUNT(*) AS c FROM posts WHERE status = 'published'`).get().c);
        const homeShown = Math.min(3, published);
        INFO(`کل مقالات منتشرشده: ${published}  → صفحهٔ اصلی MAX 3 (LIMIT 3 در pages.js)`);
        INFO(`صفحهٔ وبلاگ /blog: بدون LIMIT  → همهٔ ${published} تا را نشان می‌دهد`);
        if (published > 3) INFO('اگر صفحهٔ اصلی بیشتر از ۳ تا نشان داد، یعنی HTML صفحهٔ دیگری دارد سرو می‌شود.');
        void homeShown;
    }
    catch (e) { INFO('posts در دسترس نیست: ' + e.message); }

    // ------------------------------------- 6) ترتیب‌های ناپایدار (ORDER BY)
    L('');
    L('[6] جستجوی ORDER BY بدون کلید یکتا (علت «پریدن محصولات»)');
    const orderFiles = ['dist/views/site/pages.js', 'dist/api/products.js', 'dist/api/admin-extras.js'];
    let suspicious = 0;
    for (const rel of orderFiles) {
        const fp = path.join(ROOT, rel);
        if (!fs.existsSync(fp)) continue;
        const txt = fs.readFileSync(fp, 'utf8');
        txt.split(/\r?\n/).forEach((line, i) => {
            if (!/ORDER BY/i.test(line)) return;
            if (/\bASC\b|\bDESC\b/i.test(line) === false) return;          // بدون جهت → مرتب‌سازی معنادار ندارد
            if (/\b(id|slug|name|title|key|email|path|phone|sku|order_number|ticket_number)\b/i.test(line)) return;
            if (/GROUP BY|COUNT\(|MIN\(|MAX\(|datetime\('now'\)|is_active = 1\)/i.test(line)) return;
            suspicious++;
            FAIL(`${rel}:${i + 1} → ${line.trim().slice(0, 150)}`);
        });
    }
    if (!suspicious) OK('همهٔ ORDER BYهای حساس کلید یکتا دارند.');
}
catch (e) {
    FAIL('اتصال به دیتابیس ناموفق: ' + (e && e.message));
}
// NOTE: دیتابیس اینجا بسته نمی‌شود — بخش [8] بعد از اینجا هم به آن نیاز دارد.
// (پیش‌تر db.close() در همین finally بود و بخش ترب را می‌کشت: خروجی صفر جعلی.)

// ---------------------------------------------------------- 7) نسخهٔ asset
L('');
L('[7] هماهنگی نسخهٔ CSS/JS با فایل‌های فشرده (علت «چینش به هم می‌ریزه»)');
try {
    const readV = (rel, name) => {
        const fp = path.join(ROOT, rel);
        if (!fs.existsSync(fp)) return null;
        const m = fs.readFileSync(fp, 'utf8').match(new RegExp(name + String.raw`\s*=\s*['"]([^'"]+)['"]`));
        return m ? m[1] : null;
    };
    const assetV = readV('dist/views/shared/layout.js', 'ASSET_V');
    const mpv = readV('dist/views/shared/mp-layout.js', 'MPV');
    INFO(`ASSET_V = ${assetV || 'n/a'}   MPV = ${mpv || 'n/a'}`);
    if (assetV && mpv && assetV !== mpv) WARN('ASSET_V و MPV یکی نیستند — دو استایل‌شیت می‌توانند نسخه‌های متفاوت بگیرند.');

    const cssDir = path.join(ROOT, 'public', 'static', 'css');
    if (fs.existsSync(cssDir)) {
        let stale = 0, checked = 0;
        for (const f of fs.readdirSync(cssDir)) {
            if (!/\.(css|js)$/i.test(f)) continue;
            const raw = path.join(cssDir, f);
            const rawM = fs.statSync(raw).mtimeMs;
            for (const ext of ['.br', '.gz']) {
                const pre = raw + ext;
                if (!fs.existsSync(pre)) continue;
                checked++;
                const preM = fs.statSync(pre).mtimeMs;
                if (preM < rawM - 1000) {
                    stale++;
                    FAIL(`فایل فشردهٔ کهنه: ${f}${ext} (${new Date(preM).toISOString()}) ← خام: ${new Date(rawM).toISOString()}`);
                }
            }
        }
        if (checked === 0) WARN('هیچ فایل فشرده‌ای (.br/.gz) در public/static/css پیدا نشد — precompress اجرا نشده؟');
        else if (!stale) OK(`همهٔ ${checked} فایل فشرده به‌روزند (precompress سالم).`);
    }
    else WARN('پوشه public/static/css پیدا نشد.');
}
catch (e) {
    FAIL('بررسی asset ناموفق: ' + e.message);
}

// ------------------------------------------------- 8) سلامت اتصال ترب
L('');
L('[8] ترب (Torob) — آیا محصولات شناسایی می‌شوند؟');
try {
    if (!db) throw new Error('اتصال دیتابیس در دسترس نیست (بخش‌های قبلی ناتمام ماندند) — نتیجهٔ صفر قابل اعتماد نیست.');
    let qErr = null;
    const one = (sql, ...a) => { try { return db.prepare(sql).get(...a); } catch (e) { qErr = e; return null; } };
    const totalActive = Number(one(`SELECT COUNT(*) AS c FROM products WHERE status = 'active'`)?.c || 0);
    const inStock = Number(one(`SELECT COUNT(*) AS c FROM products WHERE status = 'active' AND stock > 0`)?.c || 0);
    const badPrice = Number(one(`SELECT COUNT(*) AS c FROM products WHERE status = 'active' AND (price IS NULL OR price < 1000)`)?.c || 0);
    if (qErr) throw qErr; // کوئری خراب بود ⇒ گزارش «صفر محصول» دروغ می‌گوید؛ خطا را صادقانه نشان بده
    INFO(`active=${totalActive}  in-stock=${inStock}  price<1000 (ترب رد می‌کند)=${badPrice}`);
    if (totalActive === 0) FAIL('هیچ محصول فعالی وجود ندارد → ترب چیزی نمی‌گیرد.');
    else if (inStock === 0) FAIL('هیچ محصول موجودی ندارد → ترب همه را ناموجود نشان می‌دهد.');
    else OK(`${inStock}/${totalActive} محصول فعال و موجود برای ترب آماده است.`);
    if (badPrice) WARN(`${badPrice} محصول قیمت زیر ۱٬۰۰۰ تومان دارد (در ترب availability=false می‌شود).`);

    let rows = [];
    let logErr = null;
    try { rows = db.prepare(`SELECT mode, status, error, COUNT(*) AS n FROM torob_logs GROUP BY mode, status, error ORDER BY n DESC`).all(); }
    catch (e) { logErr = e; rows = []; }
    if (logErr && !/no such table|does not exist|doesn't exist/i.test(logErr.message)) throw logErr;
    if (!rows.length) INFO('هنوز درخواستی از ترب ثبت نشده (روی سرور تست طبیعی است؛ ترب فقط دامنهٔ واقعی را می‌خزد).');
    else {
        for (const r of rows) INFO(`torob: ${r.mode} status=${r.status} x${r.n} :: ${r.error || '-'}`);
        // تفکیک صادقانهٔ 401ها:
        //  - «بدون توکن / توکن خراب» = ترافیک بدون امضای ترب (تست آزمایشگاهی یا اسکنر) — ردِ ترب نیست.
        //  - «امضا/انقضا/audience ردشده» = توکن معتبرِ ترب پس شده ⇒ ترب دارد رد می‌شود ⇒ محصول شناسایی نمی‌شود.
        const HARD_401 = /Invalid JWT signature|JWT token expired|JWT token not active|JWT audience mismatch/i;
        const hardFails = rows.filter(r => r.status === 401 && HARD_401.test(String(r.error || '')));
        const softFails = rows.filter(r => r.status === 401 && !HARD_401.test(String(r.error || '')));
        const okSync = rows.filter(r => r.status === 200 && /page|cursor|wcpe_/.test(r.mode));
        if (softFails.length) INFO(`${softFails.reduce((s, r) => s + r.n, 0)} درخواست بدون توکن/با توکن خراب ثبت شده — این‌ها ردِ ترب نیست (تست یا اسکنر)؛ ترب همیشه با X-Torob-Token امضاشده می‌آید.`);
        if (hardFails.length && !okSync.length) {
            FAIL(`${hardFails.reduce((s, r) => s + r.n, 0)} درخواست ترب با توکنِ ردشده (امضا/انقضا/audience) ثبت شده و هیچ همگام‌سازی موفقی نداریم ⇒ محصولات در ترب شناسایی نمی‌شوند.`);
            FAIL('علت محتمل: عدم تطابق `aud` توکن با دامنه، یا کهنه بودن ساعت سرور (NTP). جزئیات: پیشخوان ← ترب.');
        }
        else if (hardFails.length) WARN(`${hardFails.reduce((s, r) => s + r.n, 0)} درخواست با توکنِ ردشده در کنار همگام‌سازی‌های موفق — بررسی کنید.`);
        else OK('هیچ خطای احراز هویت واقعیِ ترب ثبت نشده است.');
        if (!okSync.length) INFO('هیچ همگام‌سازی API موفقی ثبت نشده — اگر ترب پنل را در حالت «خزش HTML» گذاشته باشد طبیعی است.');
    }
}
catch (e) {
    FAIL('بررسی ترب ناموفق: ' + e.message);
}

// ------------------------------------------------------------------ 9) گزارش
L('');
L('========================================================');
L(exitCode === 0 ? ' نتیجه: هیچ مشکل بحرانی پیدا نشد.' : ' نتیجه: حداقل یک مشکل [FAIL] پیدا شد — بالا را بخوانید.');
L('========================================================');

const outPath = path.join(ROOT, 'diagnose-report.txt');
fs.writeFileSync(outPath, '\uFEFF' + lines.join('\r\n'), 'utf8');

try { if (db && typeof db.close === 'function') db.close(); } catch (e) { /* ignore */ }

// کنسول: فقط ASCII تا در PowerShell به هم نریزد
console.log('radys diagnose — finished');
console.log('report : ' + outPath);
console.log('result : ' + (exitCode === 0 ? 'OK (no critical finding)' : 'FAIL (see report)'));
process.exit(exitCode);
