// ===== ثبت‌نام همهٔ صفحات عمومی سایت (site route registry) =====
//
// چرا؟ پیش از این هیچ فهرستی از صفحات سایت وجود نداشت؛ همهٔ مسیرها به‌صورت
// hardcoded داخل `dist/server.js` ثبت شده بودند و مدیر نمی‌توانست ببیند یا
// مدیریت کند. این ماژول یک **منبع واحد حقیقت** برای فهرست صفحات می‌سازد و
// سه مصرف‌کننده دارد:
//   1) db/index.js     → ساخت جدول `site_routes` + کاشت ردیف‌ها (seed)
//   2) api/content.js  → CRUD پنل ادمین («صفحات سایت»)
//   3) server.js       → اعمال غیرفعال‌سازی + متا‌های SEO روی رندر عمومی
//
// این ماژول **عمداً** هیچ importی از db ندارد تا حلقهٔ ورودی (import cycle)
// بین db/index.js و این فایل ایجاد نشود؛ تابع‌های دیتابیس‌محور آرگومان `db`
// می‌گیرند.

/**
 * @typedef {Object} SiteRoute
 * @property {string} path    مسیر عمومی؛ `:param` برای مسیرهای پویا
 * @property {string} label   عنوان فارسی برای نمایش در پیشخوان
 * @property {string} group   گروه‌بندی در فهرست
 * @property {'static'|'dynamic'} kind
 *        static   → مسیر ثابت؛ غیرفعال‌سازی واقعاً اعمال می‌شود
 *        dynamic  → مسیر الگو (محصول/قالب/فرود)؛ فقط نمایش + SEO الگویی
 * @property {string} source  ماژول ادمین که محتوای این صفحه را مدیریت می‌کند
 * @property {boolean} [critical]
 *        صفحهٔ حیاتی فروشگاه → در پیشخوان دکمهٔ غیرفعال‌سازی قفل است
 */

/** @type {SiteRoute[]} */
export const SITE_ROUTES = [
    // ===== اصلی =====
    { path: '/', label: 'صفحه اصلی', group: 'اصلی', kind: 'static', source: 'محتوای سایت / اسلایدر', critical: true },
    { path: '/products', label: 'لیست محصولات', group: 'اصلی', kind: 'static', source: 'محصولات' },
    { path: '/categories', label: 'همه دسته‌بندی‌ها', group: 'اصلی', kind: 'static', source: 'دسته‌بندی‌ها' },
    { path: '/brands', label: 'برندها', group: 'اصلی', kind: 'static', source: 'برندها' },
    { path: '/blog', label: 'مقالات و راهنماها', group: 'اصلی', kind: 'static', source: 'مقالات' },

    // ===== محتوایی (CMS) =====
    { path: '/about', label: 'درباره ما', group: 'محتوایی', kind: 'static', source: 'محتوای سایت' },
    { path: '/contact', label: 'تماس با ما', group: 'محتوایی', kind: 'static', source: 'تنظیمات عمومی' },
    { path: '/privacy', label: 'حریم خصوصی', group: 'محتوایی', kind: 'static', source: 'محتوای سایت' },
    { path: '/terms', label: 'شرایط و قوانین', group: 'محتوایی', kind: 'static', source: 'محتوای سایت' },

    // ===== خرید =====
    { path: '/cart', label: 'سبد خرید', group: 'خرید', kind: 'static', source: 'هسته فروشگاه', critical: true },
    { path: '/checkout', label: 'تسویه و پرداخت', group: 'خرید', kind: 'static', source: 'هسته فروشگاه', critical: true },
    { path: '/order-success/:orderNumber', label: 'صفحه موفقیت سفارش', group: 'خرید', kind: 'dynamic', source: 'هسته فروشگاه' },

    // ===== حساب کاربری =====
    { path: '/login', label: 'ورود', group: 'حساب کاربری', kind: 'static', source: 'هسته فروشگاه', critical: true },
    { path: '/register', label: 'ثبت‌نام', group: 'حساب کاربری', kind: 'static', source: 'هسته فروشگاه' },
    { path: '/account', label: 'پنل کاربری', group: 'حساب کاربری', kind: 'static', source: 'هسته فروشگاه' },

    // ===== ابزاری =====
    { path: '/compare', label: 'مقایسه محصولات', group: 'ابزاری', kind: 'static', source: 'هسته فروشگاه' },
    { path: '/sitemap.xml', label: 'نقشه سایت (sitemap)', group: 'ابزاری', kind: 'static', source: 'خودکار' },
    { path: '/robots.txt', label: 'فایل ربات‌ها (robots)', group: 'ابزاری', kind: 'static', source: 'خودکار' },

    // ===== صفحات پویا (الگو) =====
    { path: '/product/:slug', label: 'صفحه جزئیات محصول', group: 'صفحات پویا', kind: 'dynamic', source: 'محصولات' },
    { path: '/blog/:slug', label: 'صفحه مقاله', group: 'صفحات پویا', kind: 'dynamic', source: 'مقالات' },
    { path: '/h/:slug', label: 'صفحه فرود (لندینگ)', group: 'صفحات پویا', kind: 'dynamic', source: 'صفحات هوم چندگانه' },
    { path: '/products/:slug', label: 'مسیر قدیمی محصول (ریدایرکت)', group: 'صفحات پویا', kind: 'dynamic', source: 'خودکار' },
    { path: '/p/:id', label: 'مسیر قدیمی با شناسه (ریدایرکت)', group: 'صفحات پویا', kind: 'dynamic', source: 'خودکار' },
];

/** گروه‌ها به ترتیب نمایش در پیشخوان */
export const SITE_ROUTE_GROUPS = ['اصلی', 'محتوایی', 'خرید', 'حساب کاربری', 'ابزاری', 'صفحات پویا'];

/**
 * تطبیق یک مسیر واقعی با یک الگوی رجیستری.
 * `/product/cambox-16` با `/product/:slug` منطبق است.
 * @param {string} pattern
 * @param {string} pathname
 * @returns {boolean}
 */
export function matchRoute(pattern, pathname) {
    if (!pattern || !pathname) return false;
    if (pattern === pathname) return true;
    const a = pattern.split('/').filter(Boolean);
    const b = pathname.split('/').filter(Boolean);
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i].startsWith(':')) continue;   // پارامتر با هر بخشی می‌خواند
        if (a[i] !== b[i]) return false;
    }
    return true;
}

/**
 * پیدا کردن ردیف رجیستری برای یک مسیر واقعی. تطبیق دقیق مقدم است.
 * @param {string} pathname
 * @param {SiteRoute[]} [routes]
 * @returns {SiteRoute|null}
 */
export function matchSiteRoute(pathname, routes = SITE_ROUTES) {
    if (!pathname) return null;
    const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    return routes.find((r) => r.path === clean) || routes.find((r) => matchRoute(r.path, clean)) || null;
}

/**
 * ساخت جدول `site_routes` + کاشت ردیف‌های ثابت.
 * ردیف‌های موجود هرگز بازنویسی نمی‌شوند (ویرایش‌های مدیر حفظ می‌شود).
 * @param {object} db شیء دیتابیس (better-sqlite3 یا اجرای هم‌ارز با prepare/exec)
 * @param {'mysql'|'sqlite'} dialect
 */
export function ensureSiteRoutes(db, dialect = 'sqlite') {
    try {
        if (dialect === 'mysql') {
            db.exec(`CREATE TABLE IF NOT EXISTS site_routes (
                id INT AUTO_INCREMENT PRIMARY KEY,
                path VARCHAR(190) NOT NULL UNIQUE,
                label VARCHAR(255) NOT NULL,
                grp VARCHAR(100) NOT NULL,
                kind VARCHAR(20) NOT NULL DEFAULT 'static',
                source VARCHAR(255),
                is_active TINYINT NOT NULL DEFAULT 1,
                critical TINYINT NOT NULL DEFAULT 0,
                seo_title VARCHAR(255),
                seo_description VARCHAR(500),
                seo_keywords VARCHAR(500),
                noindex TINYINT NOT NULL DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        }
        else {
            db.exec(`CREATE TABLE IF NOT EXISTS site_routes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                path TEXT NOT NULL UNIQUE,
                label TEXT NOT NULL,
                grp TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'static',
                source TEXT,
                is_active INTEGER NOT NULL DEFAULT 1,
                critical INTEGER NOT NULL DEFAULT 0,
                seo_title TEXT,
                seo_description TEXT,
                seo_keywords TEXT,
                noindex INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT DEFAULT (datetime('now'))
            )`);
        }
    }
    catch (e) {
        console.error('[db] site_routes create error:', String(e && e.message || e).slice(0, 160));
        return;
    }

    // کاشت (seed) — فقط ردیف‌های تازه؛ هیچ ستون موجودی تغییر نمی‌کند.
    let inserted = 0;
    const stmt = dialect === 'mysql'
        ? db.prepare(`INSERT IGNORE INTO site_routes (path, label, grp, kind, source, critical) VALUES (?, ?, ?, ?, ?, ?)`)
        : db.prepare(`INSERT OR IGNORE INTO site_routes (path, label, grp, kind, source, critical) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const r of SITE_ROUTES) {
        try {
            const res = stmt.run(r.path, r.label, r.group, r.kind, r.source || '', r.critical ? 1 : 0);
            if (dialect === 'mysql') { if (res.changes > 0) inserted++; }
            else if (res.changes > 0) inserted++;
        }
        catch (e) { console.error('[db] site_routes seed error:', String(e && e.message || e).slice(0, 120)); }
    }
    if (inserted > 0) console.log(`[db] site_routes: ${inserted} صفحه ثبت شد`);
}
