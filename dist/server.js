import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getConnInfo } from '@hono/node-server/conninfo';
import nodeFs from 'node:fs';
import nodePath from 'node:path';
import { imgEntry, bestUrl } from './utils/img.js';
import { logger } from 'hono/logger';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { compress } from 'hono/compress';
import { etag } from 'hono/etag';
import db, { closeDatabase } from './db/index.js';
import { findSiteRoute } from './utils/site-routes-cache.js';
import { rateLimit } from './middleware/rate-limit.js';
import { knownDbError } from './utils/helpers.js';
import authApi from './api/auth.js';
import productsApi from './api/products.js';
import ordersApi from './api/orders.js';
import ticketsApi from './api/tickets.js';
import blogApi from './api/blog.js';
import miscApi from './api/misc.js';
// 2026-12-25: ماژول کامل مدیریت پشتیبان‌گیری و بازیابی (تهیه انتخابی، آپلود، بازیابی، زمان‌بندی)
import backupAdminApi from './api/backup-admin.js';
import contentApi from './api/content.js';
import { adminSiteRoutesPage } from './views/admin/site-routes.js';
import productIoApi from './api/product-io.js'; // 2026-11-03: products export / import
import torobApi, { wcpeApi, recordTorobLog } from './api/torob.js'; // Torob Product API v3 + WooCommerce wcpe/v1 + diagnostics
import { resolveSiteBaseUrl, requestOriginFromHono } from './utils/helpers.js';
import { syncPersistentUploads, localImageFilePath, readUploadedImageFromDb } from './utils/torob.js';
import { homeLandingPage, homePage, productsPage, productPage, categoriesPage, brandsPage, blogListPage, blogPostPage, cartPage, checkoutPage, orderSuccessPage, loginPage, registerPage, accountPage, comparePage, aboutPage, contactPage, privacyPage, termsPage, notFoundPage } from './views/site/pages.js';
import { adminLoginPage, dashboardPage, adminProductsPage, adminOrdersPage, adminTicketsPage, adminCommentsPage, adminPostsPage, adminCategoriesPage, adminBrandsPage, adminCustomersPage, adminMessagesPage, adminNewsletterPage, adminActivityLogsPage, adminReportsPage, adminSettingsPage, adminProfilePage, adminSiteContentPage, adminBannersPage, adminHomePagesPage, adminProductOrderPage, adminPricingPage, adminSmsPage, adminBackupPage, adminNotFoundPage } from './views/admin/pages.js';
import { adminMenuBuilderPage } from './views/admin/menu-builder.js';
// V4 2026-12-12: صفحات عملیاتی جدید (سفارش‌های پرتعداد، انبار، CRM، مالی، وظایف، نقش‌ها، ترب، چاپ)
import { adminOrdersV2Page, invoicePrintPage, packingPrintPage } from './views/admin/ops-orders.js';
import { adminInventoryPage, adminCrmPage, adminFinancePage, adminTasksPage, adminStaffPage, adminTorobPage } from './views/admin/ops-pages.js';
import { catVisSql, visibleCats } from './utils/catvis.js';
// MP-ADMIN 2026-12-12: new admin modules (insights, discounts, banners, SMS bulk, GSC, tools)
import adminExtrasApi from './api/admin-extras.js';
// V4 2026-12-12: high-volume orders / warehouse / CRM / finance / tasks / staff / torob
import adminOpsApi, { pushNotification } from './api/admin-ops.js';
import { registerJob, startJobWorker, tick as jobsTick } from './utils/jobs.js';
import { changeOrderStatusTx, STATUS_FA } from './api/admin-ops.js';
// Register the heavy-op handlers BEFORE the worker starts.
registerJob('bulk_order_status', async (payload) => {
    const user = payload.__user || 'system';
    const d = { ids: payload.ids, status: payload.status, note: payload.note || '' };
    const { processBulkStatus } = await import('./api/admin-ops.js');
    return processBulkStatus(d, user);
});
// 2026-12-25: heavy backup create / restore never run in the HTTP thread
registerJob('backup_create', async (payload) => {
    const { runBackupJob } = await import('./utils/backup.js');
    return runBackupJob(payload);
});
registerJob('backup_restore', async (payload) => {
    const { runRestoreJob } = await import('./utils/backup.js');
    return runRestoreJob(payload);
});
// 2026-12-26: ارسال ایمیل هرگز در نخ HTTP اجرا نمی‌شود (صف کار)
registerJob('email_send', async (payload) => {
    const { runEmailSendJob } = await import('./utils/email.js');
    return runEmailSendJob(payload);
});
startJobWorker();

// 2026-12-25: بکاپ خودکار روزانه/هفتگی/ماهانه — هر دقیقه کنترل می‌شود که آیا
// نوبت اجرا رسیده است (تنظیمات: backup_schedule / backup_schedule_hour)
const backupSchedulerTimer = setInterval(() => {
    import('./utils/backup.js').then(m => m.runAutoBackupIfDue()).catch(() => { });
}, 60000);
if (backupSchedulerTimer.unref) backupSchedulerTimer.unref();
const backupBootTimer = setTimeout(() => {
    import('./utils/backup.js').then(m => m.runAutoBackupIfDue()).catch(() => { });
}, 15000);
if (backupBootTimer.unref) backupBootTimer.unref();
import { verifyToken } from './utils/jwt.js';
import { adminCanAccess, adminPageRequired, ADMIN_ROLES } from './middleware/auth.js';
import { adminSearchConsolePage, adminToolsPage, adminDiscountsPage, adminBannersV2Page, adminHomeSlidesPage } from './views/admin/mp-pages.js';
// Sync persistent ./uploads volume with ./public/static/uploads on boot so Docker rebuilds never 404 product images
syncPersistentUploads();
const app = new Hono();
// ===== Global middleware =====
const isProd = process.env.NODE_ENV === 'production';
const maxBodyMb = parseInt(process.env.MAX_BODY_SIZE_MB || '10');
if (!isProd)
    app.use('*', logger());
// Compression (gzip/deflate).
// 2026-12-28: قبلاً فقط در NODE_ENV=production فعال بود و چون .env پیش‌فرض
// `development` است، عملاً هیچ‌وقت روشن نمی‌شد → ۲۲۲KB CSS بدون فشرده‌سازی
// ارسال می‌شد و امتیاز Performance در موبایل و دسکتاپ افت می‌کرد.
// حالا همیشه فعال است (فشرده‌سازی فقط پاسخ‌های ≥1KB و بدون Content-Encoding
// را دربرمی‌گیرد؛ امن و سازگار با middleware فایل‌های ازپیش‌فشرده). برای
// عیب‌یابی می‌توان با DISABLE_COMPRESS=1 خاموشش کرد.
if (process.env.DISABLE_COMPRESS !== '1')
    app.use('*', compress());
// ETag for cacheable GET responses
app.use('*', etag());
// Security headers (helmet-like)
app.use('*', secureHeaders({
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: 'cross-origin'
}));
// CORS - configurable per env
const corsOrigins = (process.env.CORS_ORIGINS || '*').split(',').map(s => s.trim());
// API responses must never be cached by the browser (admin edit modals were
// re-showing stale data from disk cache after a successful save).
app.use('/api/*', async (c, next) => {
    await next();
    if (c.req.method === 'GET' && !c.res.headers.get('Cache-Control'))
        c.header('Cache-Control', 'no-store');
});
// ===== 2026-12-28: فهرست صفحات سایت (site_routes) =====
// درخواست کارفرما: «هر صفحه‌ای که توی سایت هست می‌خواهم از پیشخوان ببینم و
// مدیریت کنم». دو میدلور که به پیشخوان معنای واقعی می‌دهند:
//   1) اگر مدیر صفحه‌ای را «غیرفعال» کرد، هر مسیری که با آن الگو بخواند
//      (از جمله مسیرهای پویا مثل /product/:slug) واقعاً 404 می‌شود.
//   2) اگر مدیر عنوان/توضیح سئو یا noindex برای صفحه ثبت کرد، روی همان
//      رندر عمومی اعمال می‌شود. پیش‌فرضِ همه null/0 است ⇒ بدون تنظیم مدیر
//      هیچ رفتاری عوض نمی‌شود (SEO موجود سایت دست‌نخورده می‌ماند).
// خواندن جدول در کش کوتاه‌مدتی است که پنل ادمین با هر ذخیره فوراً باطلش
// می‌کند (dist/utils/site-routes-cache.js) — یعنی تغییر مدیر همان لحظه اعمال
// می‌شود ولی هزینهٔ هر درخواست عمومی صفر می‌ماند.
const SITE_ROUTE_SKIP = ['/api', '/admin', '/static', '/uploads', '/torob_api', '/wp-json'];
function siteRoutePathname(c) {
    try {
        return decodeURIComponent(new URL(c.req.url).pathname);
    }
    catch {
        return '';
    }
}
function siteRouteSkipped(pathname) {
    return SITE_ROUTE_SKIP.some((p) => pathname === p || pathname.startsWith(p + '/'));
}
// (1) غیرفعال‌سازی واقعی صفحات
app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD')
        return next();
    const pathname = siteRoutePathname(c);
    if (!pathname || siteRouteSkipped(pathname))
        return next();
    const hit = findSiteRoute(pathname);
    if (hit && !hit.is_active)
        return c.html(notFoundPage('صفحه'), 404);
    return next();
});
// (2) اعمال سئوی دستی مدیر روی رندر عمومی (فقط وقتی مقدار ثبت شده باشد)
function siteRouteAttr(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
app.use('*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET' || c.res.status !== 200)
        return;
    const ct = c.res.headers.get('content-type') || '';
    if (!ct.includes('text/html'))
        return;
    const pathname = siteRoutePathname(c);
    if (!pathname || siteRouteSkipped(pathname))
        return;
    const hit = findSiteRoute(pathname);
    if (!hit || (!hit.seo_title && !hit.seo_description && !hit.noindex))
        return;
    let html;
    try {
        html = await c.res.text();
    }
    catch {
        return;
    }
    const before = html;
    if (hit.seo_title) {
        const t = `<title>${siteRouteAttr(hit.seo_title)}</title>`;
        html = /<title>[\s\S]*?<\/title>/i.test(html) ? html.replace(/<title>[\s\S]*?<\/title>/i, t) : html.replace('</head>', `${t}</head>`);
    }
    if (hit.seo_description) {
        const m = `<meta name="description" content="${siteRouteAttr(hit.seo_description)}">`;
        html = /<meta\s+name=["']description["'][^>]*>/i.test(html)
            ? html.replace(/<meta\s+name=["']description["'][^>]*>/i, m)
            : html.replace('</head>', `${m}</head>`);
    }
    if (hit.noindex) {
        // اگر صفحه از قبل متا robots داشته باشد باید جایگزین شود، وگرنه
        // noindex مدیر هرگز اعمال نمی‌شد (پیش‌فرض سایت «index, follow» است).
        const rm = `<meta name="robots" content="noindex, nofollow">`;
        html = /<meta\s+name=["']robots["'][^>]*>/i.test(html)
            ? html.replace(/<meta\s+name=["']robots["'][^>]*>/i, rm)
            : html.replace('</head>', `${rm}</head>`);
    }
    if (html === before)
        return;
    const headers = new Headers(c.res.headers);
    headers.delete('content-length');
    c.res = new Response(html, { status: c.res.status, statusText: c.res.statusText, headers });
});
app.use('/api/*', cors({
    origin: corsOrigins.includes('*') ? '*' : corsOrigins,
    credentials: !corsOrigins.includes('*')
}));
// Body limit on POST/PUT — the backup upload route is exempt and enforces its
// own (much larger, admin-only) limit inside dist/api/backup-admin.js
app.use('/api/*', (c, next) => {
    if (c.req.path === '/api/admin/backups/upload') return next();
    return bodyLimit({
        maxSize: maxBodyMb * 1024 * 1024,
        onError: (c2) => c2.json({ success: false, message: `حجم درخواست از ${maxBodyMb}MB بیشتر است`, code: 413 }, 413)
    })(c, next);
});
// Rate limit on /api/auth/*
app.use('/api/auth/*', (c, next) => authLimiter(c, next));
// Round 9 (2026-11-03): anti-spam for PUBLIC write endpoints (POST only — admin
// GET lists such as GET /api/orders are never limited). One bucket per IP and
// group (not per path), limits generous enough that real customers never hit them.
// Round 10: spoof-resistant client IP.
//  - socket address is PUBLIC  -> the site is exposed directly; proxy headers are
//    client-controlled there, so they are IGNORED (a bot cannot fake its IP).
//  - socket is loopback/private -> we sit behind a reverse proxy (nginx, docker):
//    use X-Real-IP (set by the proxy), else the LAST X-Forwarded-For entry (the
//    one the proxy appended itself; earlier entries can be forged by the client).
//  - behind a proxy without any header -> '' (caller decides: fail-open).
function isPrivateIp(ip) {
    if (!ip) return true;
    if (ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip)) return true;
    const m = ip.match(/^(\d+)\.(\d+)\./);
    if (!m) return false;
    const a = +m[1], b = +m[2];
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
function clientIp(c) {
    let sock = '';
    try { sock = getConnInfo(c).remote.address || ''; } catch { sock = ''; }
    sock = sock.replace(/^::ffff:/i, '');
    if (sock && !isPrivateIp(sock)) return sock;
    const real = (c.req.header('x-real-ip') || '').trim();
    if (real) return real.replace(/^::ffff:/i, '');
    const xff = (c.req.header('x-forwarded-for') || '').split(',').map(x => x.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1].replace(/^::ffff:/i, '');
    return '';
}
function postLimit(group, windowMs, max) {
    const lim = rateLimit({ windowMs, max, keyFn: (c) => `${clientIp(c)}:pub:${group}` });
    return (c, next) => {
        if (c.req.method !== 'POST') return next();
        const ip = clientIp(c);
        // Fail-open: unknown or loopback address = a reverse proxy that does not pass
        // the visitor IP. Limiting then would put ALL customers in one bucket.
        if (!ip) return next();
        return lim(c, next);
    };
}
// Round 10: auth limiter keyed by the spoof-resistant IP (same window/limit as before)
const authLimiter = rateLimit({ windowMs: 60_000, max: 10, keyFn: (c) => `${clientIp(c) || 'unknown'}:${c.req.path}` });
app.use('/api/messages', postLimit('messages', 10 * 60_000, 5));
app.use('/api/products/:id/comments', postLimit('comments', 10 * 60_000, 10));
app.use('/api/blog/posts/:id/comments', postLimit('comments', 10 * 60_000, 10));
app.use('/api/newsletter/subscribe', postLimit('newsletter', 10 * 60_000, 10));
app.use('/api/orders', postLimit('orders', 10 * 60_000, 20));
app.use('/api/tickets', postLimit('tickets', 10 * 60_000, 10)); // Round 12: guest tickets (exact path; replies need login)
// ===== F3: SPA (pjax) fragment responses =====
// `site.js` navigates by fetching the next page with `X-NC-PJAX: 1`. Instead of
// shipping the whole document (header + mega-menu + footer ≈ 60 % of the bytes)
// we slice out <main id="main-content"> and answer with a small JSON payload.
// Everything stays server-rendered, so crawlers and no-JS visitors are
// unaffected — they simply never send the header and get the full document.
app.use('*', pjaxFragment); // only acts when the X-NC-PJAX header is present (storefront pages)
async function pjaxFragment(c, next) {
    await next();
    if (c.req.header('X-NC-PJAX') !== '1')
        return;
    const res = c.res;
    if (!res || res.status !== 200)
        return;
    const type = res.headers.get('content-type') || '';
    if (!type.includes('text/html'))
        return;
    try {
        const html = await res.clone().text();
        const open = html.indexOf('<main id="main-content"');
        if (open === -1)
            return;
        const start = html.indexOf('>', open) + 1;
        const end = html.lastIndexOf('</main>');
        if (start <= 0 || end <= start)
            return;
        const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
        const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
        // MP 2026-12-12: layout variant of the target page. The single product
        // page keeps the classic layout; the storefront pages use the mp layout.
        // site.js falls back to a FULL navigation when the variant changes, so
        // the header/footer of each layout is always correct on screen.
        const lvMatch = html.match(/<main id="main-content"[^>]*data-lv="([^"]+)"/i);
        c.res = new Response(JSON.stringify({
            html: html.slice(start, end),
            title: titleMatch ? decodeEntities(titleMatch[1]) : '',
            desc: descMatch ? decodeEntities(descMatch[1]) : '',
            lv: lvMatch ? lvMatch[1] : 'classic'
        }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'Vary': 'X-NC-PJAX'
            }
        });
    }
    catch (e) {
        /* fall through: the browser receives the full document and reloads */
    }
}
function decodeEntities(s) {
    return String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}
// ===== Static: long-term cache headers (همیشه، نه فقط در production) =====
// 2026-12-28: قبلاً فقط در production سالانه بود و در حالت development تنها
// ۳۰۰ ثانیه بود → مرورگر هر بار ۲۲۲KB CSS/JS را دانلود می‌کرد و Lighthouse
// «Serve static assets with an efficient cache policy» را رد می‌کرد.
// قانون: فایل‌های نسخه‌دار (؟v=20261228c — که با هر تغییر CSS/JS عوض
// می‌شود) immutable سالانه‌اند؛ بقیهٔ فایل‌های /static یک هفته ذخیره می‌شوند.
app.use('/static/*', async (c, next) => {
    await next();
    const url = c.req.url;
    const versioned = /[?&]v=20\d{6}[a-z]?/i.test(url);
    c.header('Cache-Control', versioned
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=604800');
});
// --- 2026-11-26: precompressed static (gzip/brotli) ----------------------
// scripts/perf/precompress.mjs writes .gz/.br siblings for text assets. When the
// browser advertises gzip/br we answer with the pre-built file under the SAME
// URL, so the server pays zero compression CPU per request (Tailwind CSS alone
// is ~170 KB raw / ~26 KB brotli). hono's compress() skips responses that
// already carry a Content-Encoding, so nothing is compressed twice.
const STATIC_CT = { '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8' };
app.use('/static/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD')
        return next();
    const enc = c.req.header('accept-encoding') || '';
    const wantsBr = /\bbr\b/i.test(enc);
    const wantsGz = /\bgzip\b/i.test(enc);
    if (!wantsBr && !wantsGz)
        return next();
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(c.req.url).pathname);
    }
    catch {
        return next();
    }
    const ext = nodePath.extname(pathname).toLowerCase();
    if (!STATIC_CT[ext])
        return next();
    const base = nodePath.join(process.cwd(), 'public', pathname.replace(/^\//, ''));
    if (!nodeFs.existsSync(base))
        return next(); // missing file -> normal static handling (404 there)
    const pick = wantsBr && nodeFs.existsSync(base + '.br') ? [base + '.br', 'br']
        : nodeFs.existsSync(base + '.gz') ? [base + '.gz', 'gzip'] : null;
    if (!pick)
        return next();
    const buf = await nodeFs.promises.readFile(pick[0]);
    c.header('Content-Type', STATIC_CT[ext]);
    c.header('Content-Encoding', pick[1]);
    c.header('Vary', 'Accept-Encoding');
    c.header('X-NC-Precompressed', pick[1]);
    return c.body(c.req.method === 'HEAD' ? null : buf, 200, { 'Content-Length': String(buf.length) });
});
// --- F2f: WebP content negotiation -------------------------------------
// Legacy URLs such as /static/uploads/u-123.jpg are still requested by CSS
// background-image rules, client-rendered cards and the admin panel, where a
// srcset cannot be used. When the browser advertises WebP support we quietly
// answer with the pre-built variant (~65% smaller) under the SAME URL.
// The original file is never modified and is still served to anything that
// does not ask for WebP, so this is a pure, reversible bandwidth win.
app.use('/static/*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD')
        return next();
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(c.req.url).pathname);
    }
    catch (e) {
        return next();
    }
    // Only raster source images take part in negotiation.
    if (!/^\/static\/(images|uploads)\/.+\.(jpe?g|png|webp)$/i.test(pathname))
        return next();
    const entry = imgEntry(pathname);
    if (!entry)
        return next();
    // IMPORTANT: `Vary: Accept` must be present on BOTH branches. If only the
    // WebP answer carried it, a shared proxy could cache the original under a
    // key that ignores Accept and then hand a JPEG to a WebP client (or the
    // reverse) for the whole `immutable` year.
    const accept = c.req.header('accept') || '';
    if (!accept.includes('image/webp')) {
        await next();
        c.header('Vary', 'Accept');
        c.header('X-NC-Img', 'original');
        return;
    }
    const variantUrl = bestUrl(pathname, 1600);
    if (!variantUrl || variantUrl === pathname) {
        await next();
        c.header('Vary', 'Accept');
        return;
    }
    const file = nodePath.join(process.cwd(), 'public', variantUrl.replace(/^\//, ''));
    try {
        const buf = await nodeFs.promises.readFile(file);
        c.header('Content-Type', 'image/webp');
        c.header('Vary', 'Accept');
        c.header('X-NC-Img', 'webp');
        return c.body(buf);
    }
    catch (e) {
        await next();
        c.header('Vary', 'Accept');
        return;
    }
});
// Fallback for /static/uploads/* -> ./uploads/* if file only exists on persistent volume
// (Must run BEFORE serveStatic('./public') because serveStatic stops calling next() on missing files!)
app.use('/static/uploads/*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
        try {
            const pathname = decodeURIComponent(new URL(c.req.url).pathname);
            const primaryFile = nodePath.join(process.cwd(), 'public', pathname.replace(/^\//, ''));
            if (!nodeFs.existsSync(primaryFile)) {
                const fp = localImageFilePath(pathname);
                if (fp && nodeFs.existsSync(fp)) {
                    const buf = await nodeFs.promises.readFile(fp);
                    const ext = nodePath.extname(fp).toLowerCase();
                    const mime = ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
                    return c.body(c.req.method === 'HEAD' ? null : buf, 200, { 'Content-Type': mime, 'Content-Length': String(buf.length), 'Cache-Control': 'public, max-age=31536000, immutable' });
                }
                const dbHit = readUploadedImageFromDb(pathname);
                if (dbHit && dbHit.buffer) {
                    return c.body(c.req.method === 'HEAD' ? null : dbHit.buffer, 200, { 'Content-Type': dbHit.mime, 'Content-Length': String(dbHit.buffer.length), 'Cache-Control': 'public, max-age=31536000, immutable' });
                }
            }
        } catch { /* fall through */ }
    }
    return next();
});
app.use('/static/*', serveStatic({ root: './public' }));
app.use('/uploads/*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
        try {
            const pathname = decodeURIComponent(new URL(c.req.url).pathname);
            const fp = localImageFilePath(pathname);
            if (!fp || !nodeFs.existsSync(fp)) {
                const dbHit = readUploadedImageFromDb(pathname);
                if (dbHit && dbHit.buffer) {
                    return c.body(c.req.method === 'HEAD' ? null : dbHit.buffer, 200, { 'Content-Type': dbHit.mime, 'Content-Length': String(dbHit.buffer.length), 'Cache-Control': 'public, max-age=31536000, immutable' });
                }
            }
        } catch { /* fall through */ }
    }
    await next();
    c.header('Cache-Control', 'public, max-age=86400');
});
app.use('/uploads/*', serveStatic({ root: './' }));
// Favicon: serve the real .ico from public/, fall back to 204 if missing
app.use('/favicon.ico', serveStatic({ path: './public/favicon.ico' }));
app.get('/favicon.ico', (c) => c.body(null, 204));
// ===== Change report (v3) =====
// A permanent, always-reachable link to the Persian change report so the owner
// never has to hunt for a download. Served from disk on every request so an
// updated report file goes live without a restart.
app.get('/report', async (c) => {
    try {
        const html = await nodeFs.promises.readFile(nodePath.join(process.cwd(), 'REPORT_V3.html'), 'utf8');
        c.header('Cache-Control', 'no-cache');
        return c.html(html);
    }
    catch (e) {
        return c.text('گزارش در دسترس نیست.', 404);
    }
});
// ===== Health =====
app.get('/api/health', (c) => {
    let dbOk = false;
    try {
        db.prepare('SELECT 1').get();
        dbOk = true;
    }
    catch { /* ignore */ }
    return c.json({
        success: true,
        data: {
            status: 'ok',
            uptime: Math.round(process.uptime()),
            memory: process.memoryUsage().rss,
            db: dbOk ? 'ok' : 'down',
            env: process.env.NODE_ENV || 'development',
            time: new Date().toISOString()
        },
        code: 200
    });
});
app.get('/api', (c) => {
    return c.json({
        success: true,
        data: {
            name: 'رادیس API',
            version: '1.0.0',
            endpoints: ['/api/health', '/api/auth', '/api/products', '/api/orders', '/api/tickets', '/api/blog']
        },
        code: 200
    });
});
// ===== API mounts =====
// ===== SSR micro-cache (declared before API routes so the invalidation
// middleware below can reference it). MP-ADMIN 2026-12-12: moved into a
// shared registry (utils/ssr-cache.js) so /admin/tools can clear it live. =====
import { registerCache, cacheGet, cacheSet, cacheClearAll, cacheStats } from './utils/ssr-cache.js';
registerCache('ssr-html', 120_000);
function cachedHtml(key, ttlMs, render) {
    const hit = cacheGet('ssr-html', key);
    if (hit !== undefined) return hit;
    const html = render();
    cacheSet('ssr-html', key, html);
    return html;
}
// Invalidate the SSR cache after ANY mutating API call (admin edits, reorder,
// bulk price, settings, banners, ...) so changes show up on the site instantly
// instead of waiting out the TTL.
app.use('/api/*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET' && c.res.status < 400)
        cacheClearAll();
});
app.route('/api/auth', authApi);
app.route('/api/products', productsApi);
app.route('/api/orders', ordersApi);
app.route('/api/tickets', ticketsApi);
app.route('/api/blog', blogApi);
app.route('/api/content', contentApi);
app.route('/api/product-io', productIoApi);
// MP-ADMIN 2026-12-12: نقش‌محورِ gating برای APIهای ادمین (sections هر نقش)
app.use('/api/admin/*', async (c, next) => {
    const auth = c.req.header('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.substring(7) : '';
    const user = token ? verifyToken(token) : null;
    // anonymous → the endpoint-level guard answers 401 with the standard shape
    if (!user || user.role !== 'admin') return next();
    const parts = c.req.path.split('/'); // ['', 'api', 'admin', '<seg>', ...]
    const seg = parts[3] || '';
    const segToSection = {
        'product-order': 'product-order', pricing: 'pricing', categories: 'categories',
        brands: 'brands', 'menu-builder': 'menu-builder', banners: 'banners',
        orders: 'orders', 'orders2': 'orders', 'orders2-duplicates': 'orders', refunds: 'orders',
        customers: 'customers', crm: 'customers', discounts: 'discounts', reports: 'reports',
        inventory: 'inventory', finance: 'finance', tasks: 'tasks', staff: 'users',
        torob: 'torob', alerts: 'alerts', notifications: 'notifications',
        tickets: 'tickets', messages: 'messages', newsletter: 'newsletter', sms: 'sms',
        comments: 'comments', posts: 'posts', 'site-content': 'site-content', 'home-pages': 'home-pages',
        users: 'users', tools: 'tools',
        // 2026-12-25 (ارتقای امنیتی): بکاپ و تنظیمات اکنون در سطح API هم نقش‌محور
        // گیت می‌شوند — مطابق سیاست صفحات /admin/backup و /admin/settings که از
        // قبل فقط برای نقش‌های مجاز باز بودند.
        backups: 'backup', settings: 'settings',
        // 2026-12-26 (مأموریت جامع): پوشش کامل سگمنت‌های باقی‌مانده —
        // روش‌های ارسال، بلوک‌ها/صفحات محتوا، لاگ فعالیت، گوگل سرچ کنسول و
        // ماژول‌های جدید (مرجوعی/B2B/تحلیل/تأمین/گارانتی/انبار/ریدایرکت/خطاها)
        'shipping-methods': 'shipping-methods', 'reports2': 'reports', blocks: 'site-content', pages: 'site-content',
        'activity-logs': 'activity-logs', gsc: 'search-console',
        returns: 'returns', rfq: 'b2b', b2b: 'b2b', 'customer-groups': 'b2b',
        analytics: 'reports', suppliers: 'suppliers', 'purchase-orders': 'suppliers',
        serials: 'warranty', 'warranty-claims': 'warranty', warehouses: 'inventory',
        redirects: 'redirects', errors: 'monitoring', email: 'settings',
        variants: 'products', bundles: 'products', wishlist: 'customers'
    };
    if (segToSection[seg]) {
        const section = '/admin/' + segToSection[seg];
        if (!adminCanAccess(user, section)) {
            // 2026-12-26: تلاش ردشده در Activity Log ثبت می‌شود (بخش سوم مأموریت)
            try {
                const { logActivity } = await import('./utils/helpers.js');
                logActivity({ user_id: user.id, user_name: user.full_name || user.email, action: 'perm_denied', entity_type: 'api', entity_id: 0, details: { path: c.req.path, section }, ip_address: c.req.header('x-forwarded-for') || 'local' });
            } catch { /* never break the gate */ }
            return c.json({ success: false, message: 'این بخش خارج از سطح دسترسی نقش شماست', code: 403 }, 403);
        }
    }
    await next();
});
app.route('/api', adminExtrasApi);
app.route('/api/admin', adminOpsApi); // V4: orders2/inventory/crm/finance/tasks/notifications/staff/torob
app.route('/api', backupAdminApi); // 2026-12-25: /api/admin/backups* — باید قبل از miscApi باشد
// 2026-12-26 FIX: ماژول «روش‌های ارسال» (۲۰۲۶-۱۲-۲۴) در زیپ نهایی بدون اتصال
// سرور بود (روتر و صفحه هر دو موجود ولی mount نشده → صفحه و API هر دو 404).
// اتصال API + روت صفحه + گارد نقش در همین‌جا انجام می‌شود.
import adminShippingApi from './api/admin-shipping.js';
import { adminShippingMethodsPage } from './views/admin/shipping-methods.js';
app.route('/api/admin', adminShippingApi);
// 2026-12-26 (مأموریت جامع — بخش چهارم): سیستم مرجوعی کالا
import returnsApi from './api/returns.js';
app.route('/api', returnsApi);
// 2026-12-26 (بخش پنجم): موتور گزارش‌های فروش
import reports2Api from './api/reports2.js';
app.route('/api/admin', reports2Api);
// 2026-12-26 (بخش ششم): مدیریت ایمیل/SMTP
import emailAdminApi from './api/email-admin.js';
app.route('/api/admin', emailAdminApi);
import { adminEmailPage } from './views/admin/email-page.js';
// 2026-12-26 (مأموریت جامع): ماژول «پیامک گروهی و کمپین‌ها» — روتر، صفحات و
// Worker هر سه در زیپ نهایی قطع شده بودند (منو لینک داشت ولی صفحه و API 404 بود).
import smsCampaignsApi from './api/sms-campaigns.js';
import { adminSmsCampaignsPage, adminSmsCampaignWizardPage, adminSmsCampaignReportPage, adminSmsContactsPage } from './views/admin/campaigns.js';
import { startCampaignWorker } from './utils/sms-campaigns.js';
app.route('/api/admin', smsCampaignsApi); // → /api/admin/sms-campaigns/*
startCampaignWorker(); // ادامهٔ خودکار کمپین‌های در حال ارسال (resume-safe، هر ۴ ثانیه)
// 2026-12-26 (بخش هفتم): تحلیل رفتار
import analyticsApi from './api/analytics.js';
app.route('/api', analyticsApi);
// 2026-12-26 (بخش هشتم): علاقه‌مندی + مقایسه
import wishlistApi from './api/wishlist.js';
app.route('/api', wishlistApi);
// 2026-12-26 (بخش نهم): B2B / قیمت‌گذاری عمده
import b2bApi from './api/b2b.js';
app.route('/api', b2bApi);
import { adminB2BPage } from './views/admin/b2b-page.js';
// 2026-12-26 (بخش دهم): امنیت پنل (2FA/نشست/لاگ ورود)
import securityApi from './api/security.js';
app.route('/api', securityApi);
import { adminSecurityPage } from './views/admin/security-page.js';
// 2026-12-26 (بخش یازدهم): تأمین‌کننده/گارانتی/انبار/ریدایرکت/مانیتورینگ/بکاپ خارجی
import missionExtraApi from './api/mission-extra.js';
app.route('/api', missionExtraApi);
// واریانت‌ها و باندل‌ها
import catalogExtraApi from './api/catalog-extra.js';
app.route('/api', catalogExtraApi);
import { adminVariantsPage, adminBundlesPage, adminSuppliersPage, adminWarrantyPage, adminWarehousesPage, adminRedirectsPage, adminMonitoringPage } from './views/admin/extra-pages.js';
import { adminAnalyticsPage } from './views/admin/analytics-page.js';
import { adminReturnsPage } from './views/admin/returns-page.js';
app.route('/torob_api/v3', torobApi);
app.route('/api/torob/v3', torobApi);
app.route('/wp-json/wcpe/v1', wcpeApi);
app.route('/index.php/wp-json/wcpe/v1', wcpeApi);
app.route('/api', miscApi);

// ===== Trailing-slash & legacy WordPress/WooCommerce URL normalization =====
// Ensures `/product/slug/`, `/products/slug`, `/?p=123`, `/blog/slug/`, `/categories/`, etc.
// NEVER return HTTP 404 to Torob's crawler, Googlebot, or customers!
app.use('*', async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') {
        const p = c.req.path || '/';
        // 1) Legacy WordPress `/?p=123` or `/?post_type=product&p=123`
        if (p === '/') {
            const wpId = parseInt(c.req.query('p') || c.req.query('product_id') || '0', 10);
            if (Number.isFinite(wpId) && wpId > 0) {
                const row = db.prepare(`SELECT slug FROM products WHERE id = ?`).get(wpId);
                if (row && row.slug) {
                    return c.redirect('/product/' + encodeURIComponent(row.slug), 301);
                }
            }
        }
        // 2) Trailing slash on any non-root storefront/API path (except /static/ and /uploads/)
        if (p.length > 1 && p.endsWith('/') && !p.startsWith('/static/') && !p.startsWith('/uploads/')) {
            const trimmed = p.replace(/\/+$/, '') || '/';
            // For product pages, serve directly or 301 redirect cleanly while preserving query string
            const q = new URL(c.req.url).search || '';
            return c.redirect(trimmed + q, 301);
        }
    }
    return next();
});
// ===== 2026-12-26 (بخش یازدهم/۸): ریدایرکت‌های 301 مدیریت‌شده =====
// با کش ۳۰ ثانیه‌ای در حافظه؛ تشخیص حلقه (حداکثر ۳ پرش)؛ شمارش hits.
let redirectCache = { rows: null, at: 0 };
function loadRedirects() {
    if (Date.now() - redirectCache.at > 30_000) {
        try { redirectCache.rows = db.prepare(`SELECT old_path, new_path FROM redirects WHERE is_active = 1`).all(); }
        catch { redirectCache.rows = []; }
        redirectCache.at = Date.now();
    }
    return redirectCache.rows || [];
}
app.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next();
    const p = c.req.path;
    const row = loadRedirects().find(r => r.old_path === p);
    if (row) {
        // جلوگیری از حلقه: زنجیره حداکثر ۳ پرش، مقصد نباید خودِ مبدأ باشد
        if (row.new_path === p) return next();
        let hops = 0;
        let target = row.new_path;
        let cur = row.old_path;
        while (hops < 3) {
            const nxt = loadRedirects().find(r => r.old_path === target);
            if (!nxt) break;
            if (nxt.new_path === cur || nxt.new_path === target) return next();
            target = nxt.new_path;
            cur = nxt.old_path;
            hops++;
        }
        db.prepare(`UPDATE redirects SET hits = hits + 1 WHERE old_path = ?`).run(p);
        return c.redirect(target, 301);
    }
    return next();
});
// ===== Site Routes =====
// ===== Backward-compat: old /site1 URLs permanently redirect to the new root paths =====
app.get('/site1', (c) => {
    const q = new URL(c.req.url).search || '';
    return c.redirect('/' + q, 301);
});
app.get('/site1/*', (c) => {
    const p = c.req.path.replace(/^\/site1/, '') || '/';
    const q = new URL(c.req.url).search || '';
    return c.redirect(p + q, 301);
});
app.get('/', (c) => {
    const reqOrigin = requestOriginFromHono(c);
    // 2026-11-26 speed: TTLs raised (admin edits still invalidate instantly via
    // the /api/* mutation hook below, so freshness is not lost).
    return c.html(cachedHtml('home:' + reqOrigin, 120_000, () => homePage(reqOrigin)));
});
// Multiple home/landing pages (voice n9): admin-defined mini-homes per product family
app.get('/h/:slug', (c) => {
    const slug = c.req.param('slug') || '';
    const reqOrigin = requestOriginFromHono(c);
    const html = cachedHtml('hl:' + reqOrigin + ':' + slug, 30_000, () => homeLandingPage(slug, reqOrigin));
    if (!html)
        return c.html(notFoundPage('صفحه'), 404);
    return c.html(html);
});
app.get('/products', (c) => {
    const q = c.req.query();
    const reqOrigin = requestOriginFromHono(c);
    // Only cache the parameterized listing briefly (filters vary a lot)
    const key = 'plist:' + reqOrigin + ':' + JSON.stringify(q);
    return c.html(cachedHtml(key, 60_000, () => productsPage(q, reqOrigin)));
});
// Short permanent product link by numeric ID (`/p/123` -> 301 redirect to `/product/:slug`)
// Ensures even if a product slug is edited or product is deactivated later, ID-based links never 404!
app.get('/p/:id', (c) => {
    const id = parseInt(c.req.param('id') || '0', 10);
    if (!Number.isFinite(id) || id < 1) return c.html(notFoundPage('محصول'), 404);
    const row = db.prepare(`SELECT slug FROM products WHERE id = ?`).get(id);
    if (!row || !row.slug) return c.html(notFoundPage('محصول'), 404);
    const q = new URL(c.req.url).search || '';
    return c.redirect('/product/' + encodeURIComponent(row.slug) + q, 301);
});
app.get('/products/:slug', (c) => {
    const slug = c.req.param('slug') || '';
    const q = new URL(c.req.url).search || '';
    return c.redirect('/product/' + encodeURIComponent(slug) + q, 301);
});
app.get('/product/:slug', (c) => {
    const slug = c.req.param('slug') || '';
    const reqOrigin = requestOriginFromHono(c);
    const ua = c.req.header('user-agent') || '';
    const isBot = /torob|emalls|bot|crawler|spider|python-requests|go-http-client|slurp|bingpreview/i.test(ua);
    const html = cachedHtml('prod:' + reqOrigin + ':' + slug, 60_000, () => productPage(slug, reqOrigin, { skipViewIncrement: isBot }));
    const status = html.includes('class="nc-error-page') ? 404 : 200;
    if (isBot) {
        recordTorobLog({ mode: 'html_crawl', slug, status, ua: ua.slice(0, 90) });
    }
    return c.html(html, status);
});
app.get('/categories', (c) => {
    const reqOrigin = requestOriginFromHono(c);
    return c.html(cachedHtml('cats:' + reqOrigin, 120_000, () => categoriesPage(reqOrigin)));
});
// MP 2026-12-12: dedicated brands showcase page
app.get('/brands', (c) => {
    const reqOrigin = requestOriginFromHono(c);
    return c.html(cachedHtml('brands:' + reqOrigin, 120_000, () => brandsPage(reqOrigin)));
});
app.get('/blog', (c) => {
    const reqOrigin = requestOriginFromHono(c);
    return c.html(cachedHtml('blog:' + reqOrigin, 120_000, () => blogListPage(reqOrigin)));
});
app.get('/blog/:slug', (c) => {
    const ua = c.req.header('user-agent') || '';
    const isBot = /torob|emalls|bot|crawler|spider|python-requests|go-http-client|slurp|bingpreview/i.test(ua);
    const html = blogPostPage(c.req.param('slug') || '', requestOriginFromHono(c), { skipViewIncrement: isBot });
    return c.html(html, html.includes('class="nc-error-page') ? 404 : 200);
});
app.get('/cart', (c) => c.html(cartPage(requestOriginFromHono(c))));
app.get('/checkout', (c) => c.html(checkoutPage(requestOriginFromHono(c))));
app.get('/order-success/:orderNumber', (c) => c.html(orderSuccessPage(c.req.param('orderNumber') || '')));
app.get('/login', (c) => c.html(loginPage()));
app.get('/register', (c) => c.html(registerPage()));
app.get('/account', (c) => c.html(accountPage()));
app.get('/compare', (c) => c.html(comparePage(requestOriginFromHono(c))));
app.get('/about', (c) => c.html(aboutPage()));
app.get('/contact', (c) => c.html(contactPage()));
app.get('/privacy', (c) => c.html(privacyPage()));
app.get('/terms', (c) => c.html(termsPage()));
// ===== Admin Routes =====
// MP-ADMIN 2026-12-12: صفحات ادمین — گیت سطح صفحه (ورود بدون توکن → لاگین)
// + صفحات جدید. /admin/login استثناست؛ بقیه با adminPageRequired محافظت می‌شوند.
app.use('/admin/*', async (c, next) => {
    if (c.req.path === '/admin/login') return next();
    return adminPageRequired()(c, next);
});
app.get('/admin/login', (c) => c.html(adminLoginPage()));
app.get('/admin', (c) => c.html(dashboardPage()));
app.get('/admin/products', (c) => c.html(adminProductsPage()));
// V4: صفحهٔ بازطراحی‌شدهٔ مدیریت سفارش‌ها (حجم بالا) جایگزین نسخه قبلی
app.get('/admin/orders', (c) => c.html(adminOrdersV2Page()));
app.get('/admin/tickets', (c) => c.html(adminTicketsPage()));
app.get('/admin/sms', (c) => c.html(adminSmsPage()));
// 2026-12-26 (مأموریت جامع): صفحات ماژول پیامک گروهی/کمپین‌ها — قبلاً در منو بودند
// ولی روت نداشتند (404). ترتیب: مسیرهای ثابت قبل از :id.
app.get('/admin/sms-campaigns', (c) => c.html(adminSmsCampaignsPage()));
app.get('/admin/sms-contacts', (c) => c.html(adminSmsContactsPage()));
app.get('/admin/sms-campaigns/new', (c) => c.html(adminSmsCampaignWizardPage(null)));
app.get('/admin/sms-campaigns/:id/edit', (c) => c.html(adminSmsCampaignWizardPage(c.req.param('id'))));
app.get('/admin/sms-campaigns/:id', (c) => c.html(adminSmsCampaignReportPage(c.req.param('id'))));
app.get('/admin/backup', (c) => c.html(adminBackupPage()));
app.get('/admin/comments', (c) => c.html(adminCommentsPage()));
app.get('/admin/posts', (c) => c.html(adminPostsPage()));
app.get('/admin/categories', (c) => c.html(adminCategoriesPage()));
app.get('/admin/menu-builder', (c) => c.html(adminMenuBuilderPage()));
app.get('/admin/brands', (c) => c.html(adminBrandsPage()));
app.get('/admin/customers', (c) => c.html(adminCustomersPage('customer')));
app.get('/admin/users', (c) => c.html(adminCustomersPage('admin')));
app.get('/admin/messages', (c) => c.html(adminMessagesPage()));
app.get('/admin/newsletter', (c) => c.html(adminNewsletterPage()));
app.get('/admin/activity-logs', (c) => c.html(adminActivityLogsPage()));
app.get('/admin/reports', (c) => c.html(adminReportsPage()));
app.get('/admin/settings', (c) => c.html(adminSettingsPage()));
app.get('/admin/profile', (c) => c.html(adminProfilePage()));
app.get('/admin/site-content', (c) => c.html(adminSiteContentPage()));
// 2026-12-28 — «صفحات سایت»: فهرست و مدیریت همهٔ صفحات عمومی از پیشخوان
app.get('/admin/site-routes', (c) => c.html(adminSiteRoutesPage()));
// MP-ADMIN 2026-12-12: صفحه بنرهای حرفه‌ای جدید (جدول banners) — جایگاه/زمان‌بندی/اولویت/دسکتاپ‌وموبایل
app.get('/admin/banners', (c) => c.html(adminBannersV2Page()));
// اسلایدر و بنرهای ساختاری صفحه اصلی (site_blocks) — مدیریت جدا از بنرهای تبلیغاتی
app.get('/admin/home-slides', (c) => c.html(adminHomeSlidesPage()));
// صفحات جدید: سرچ کنسول / ابزارها / کدهای تخفیف
app.get('/admin/search-console', (c) => c.html(adminSearchConsolePage()));
app.get('/admin/tools', (c) => c.html(adminToolsPage()));
app.get('/admin/discounts', (c) => c.html(adminDiscountsPage()));
// 2026-12-31: duplicate /admin/banners (old adminBannersPage) removed — V2 above is
// the one that serves; the dead registration only risked serving the wrong page.
app.get('/admin/home-pages', (c) => c.html(adminHomePagesPage()));
app.get('/admin/product-order', (c) => c.html(adminProductOrderPage()));
app.get('/admin/pricing', (c) => c.html(adminPricingPage()));
// ===== V4 routes (2026-12-12) =====
app.get('/admin/inventory', (c) => c.html(adminInventoryPage()));
app.get('/admin/crm', (c) => c.html(adminCrmPage()));
app.get('/admin/finance', (c) => c.html(adminFinancePage()));
app.get('/admin/tasks', (c) => c.html(adminTasksPage()));
app.get('/admin/staff', (c) => c.html(adminStaffPage()));
app.get('/admin/torob', (c) => c.html(adminTorobPage()));
// FIX 2026-12-26: صفحهٔ «روش‌های ارسال» — فایل view موجود بود ولی روت نداشت
app.get('/admin/shipping-methods', (c) => c.html(adminShippingMethodsPage()));
// مأموریت 2026-12-26: صفحهٔ مدیریت مرجوعی‌ها
app.get('/admin/returns', (c) => c.html(adminReturnsPage()));
// مأموریت 2026-12-26: صفحهٔ ایمیل و SMTP
app.get('/admin/email', (c) => c.html(adminEmailPage()));
app.get('/admin/analytics', (c) => c.html(adminAnalyticsPage()));
app.get('/admin/b2b', (c) => c.html(adminB2BPage()));
app.get('/admin/security', (c) => c.html(adminSecurityPage()));
// صفحات ماژول‌های بخش یازدهم مأموریت
app.get('/admin/variants', (c) => c.html(adminVariantsPage()));
app.get('/admin/bundles', (c) => c.html(adminBundlesPage()));
app.get('/admin/suppliers', (c) => c.html(adminSuppliersPage()));
app.get('/admin/warranty', (c) => c.html(adminWarrantyPage()));
app.get('/admin/warehouses', (c) => c.html(adminWarehousesPage()));
app.get('/admin/redirects', (c) => c.html(adminRedirectsPage()));
app.get('/admin/monitoring', (c) => c.html(adminMonitoringPage()));
// صفحات چاپ (پشت گیت /admin/*): فاکتور تکی/گروهی + لیست بسته‌بندی
app.get('/admin/print/invoice/:ids', (c) => c.html(invoicePrintPage(c.req.param('ids'))));
app.get('/admin/print/packing/:ids', (c) => c.html(packingPrintPage(c.req.param('ids'))));
// ===== sitemap.xml =====
app.get('/sitemap.xml', (c) => {
    const baseUrl = resolveSiteBaseUrl(null, requestOriginFromHono(c));
    const products = db.prepare(`SELECT slug, updated_at FROM products WHERE status = 'active'${catVisSql('category_id')}`).all();
    const posts = db.prepare(`SELECT slug, updated_at FROM posts WHERE status = 'published'`).all();
    const cats = visibleCats(db.prepare(`SELECT id, slug FROM categories`).all());
    const staticUrls = ['/', '/products', '/categories', '/brands', '/blog', '/about', '/contact'];
    const xmlEsc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
    const encSeg = (v) => encodeURIComponent(String(v || ''));
    const safeIsoDate = (d) => { try { const x = new Date(d); return Number.isNaN(x.getTime()) ? '' : x.toISOString().split('T')[0]; } catch { return ''; } };
    const urls = [
        ...staticUrls.map(u => ({ loc: baseUrl + u, priority: u === '/' ? '1.0' : '0.8' })),
        ...cats.map(c => ({ loc: `${baseUrl}/products?category=${encSeg(c.slug)}`, priority: '0.7' })),
        ...products.map(p => ({ loc: `${baseUrl}/product/${encSeg(p.slug)}`, lastmod: safeIsoDate(p.updated_at), priority: '0.9' })),
        ...posts.map(p => ({ loc: `${baseUrl}/blog/${encSeg(p.slug)}`, lastmod: safeIsoDate(p.updated_at), priority: '0.6' }))
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${xmlEsc(u.loc)}</loc>
    ${u.lastmod ? `<lastmod>${xmlEsc(u.lastmod)}</lastmod>` : ''}
    <priority>${u.priority || '0.5'}</priority>
  </url>`).join('\n')}
</urlset>`;
    return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8' });
});
// ===== robots.txt =====
app.get('/robots.txt', (c) => {
    const baseUrl = resolveSiteBaseUrl(null, requestOriginFromHono(c));
    const txt = `User-agent: *
Allow: /
Allow: /product/
Allow: /products
Allow: /static/
Allow: /torob_api/
Disallow: /admin/
Disallow: /api/
Disallow: /checkout
Disallow: /cart
Disallow: /account

Sitemap: ${baseUrl}/sitemap.xml
`;
    return c.body(txt, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
});
// ===== 404 handlers =====
app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) {
        return c.json({ success: false, message: 'منبع یافت نشد', code: 404 }, 404);
    }
    if (c.req.path.startsWith('/admin')) {
        return c.html(adminNotFoundPage(), 404);
    }
    return c.html(notFoundPage('صفحه'), 404);
});
app.onError((err, c) => {
    console.error('[ERROR]', err);
    // V4: technical errors become a real admin notification (اعلان خطاهای فنی سایت)
    try {
        pushNotification('tech_error', 'خطای فنی در سایت', (c.req.method + ' ' + c.req.path + ' — ' + String(err?.message || err)).slice(0, 400), null, null);
    }
    catch { /* never break the error handler itself */ }
    if (c.req.path.startsWith('/api/')) {
        // Round 15: a recognised DB error (value too long / duplicate / bad number)
        // is the user's input, not a server fault -> 400 with a Persian message.
        const known = knownDbError(err);
        if (known)
            return c.json({ success: false, message: known, code: 400 }, 400);
        return c.json({ success: false, message: 'خطای داخلی سرور', code: 500 }, 500);
    }
    if (c.req.path.startsWith('/admin')) {
        return c.html(adminNotFoundPage(), 500);
    }
    return c.html(notFoundPage('صفحه', 500), 500);
});
// ===== Start =====
const PORT = parseInt(process.env.PORT || '3000');
const server = serve({ fetch: app.fetch, port: PORT, hostname: '0.0.0.0' }, (info) => {
    console.log(`✅ رادیس server running on http://localhost:${info.port}`);
    console.log(`   📦 Site:   http://localhost:${info.port}/`);
    console.log(`   🛡️  Admin:  http://localhost:${info.port}/admin/login`);
    console.log(`   ❤️  Health: http://localhost:${info.port}/api/health`);
});
// ===== Graceful shutdown =====
let shuttingDown = false;
function shutdown(signal) {
    if (shuttingDown)
        return;
    shuttingDown = true;
    console.log(`\n[${signal}] Graceful shutdown initiated...`);
    // Stop accepting new connections
    try {
        server.close?.(() => console.log('[shutdown] HTTP server closed.'));
    }
    catch { }
    // Close DB
    try {
        closeDatabase();
        console.log('[shutdown] Database closed.');
    }
    catch (e) {
        console.error(e);
    }
    // Force exit after 5s
    setTimeout(() => { console.log('[shutdown] Force exit'); process.exit(0); }, 5000);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
export default app;
