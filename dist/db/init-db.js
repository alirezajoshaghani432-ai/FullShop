// =====================================================================
//  رادیس — DB init & verify (گام «قبل از شروع سرویس»)
// ---------------------------------------------------------------------
//  این اسکریپت در docker-entrypoint.sh، بعد از آماده‌شدن اتصال MariaDB/MySQL
//  و قبل از seed و قبل از بالا آمدن سرور اجرا می‌شود تا:
//
//    1) کل زنجیرهٔ schema + ensureColumn + مهاجرت‌های V4 و V5 را یک‌بار،
//       کامل و همزمان (synchronously) از طریق import dist/db/index.js اجرا کند؛
//    2) وجود تمام جداول حیاتی پروژه (از جمله admin_sessions و sms_campaigns)
//       را در دیتابیس فعلی راستی‌آزمایی کند؛
//    3) خطاهای ثبت‌شدهٔ مهاجرت‌ها (v4Log/v5Log) را به‌صورت خوانا چاپ کند؛
//    4) اگر حتی یک جدول حیاتی وجود نداشت، با exit(1) خارج شود تا entrypoint
//       سرویس‌ها را بالا نیاورد و به‌جای «Internal Server Error» بعداً، همان
//       اول با پیام واضح متوقف شود.
//
//  هیچ داده یا جدول موجودی حذف/بازنشانی نمی‌شود — همهٔ دستورات IF NOT EXISTS
//  یا ADD COLUMN شرطی هستند و اجرای مجدد همیشه امن است.
// =====================================================================
import { writeSync } from 'fs';

const started = Date.now();

// نوشتن همزمان روی stdout/stderr قبل از exit — در Linux خروجی pipe ها async است
// و process.exit می‌تواند آخرین خطوط لاگ را قطع کند (لاگ‌های Docker مهم‌اند).
const out = (fd, msg) => { try { writeSync(fd, msg + '\n'); } catch { try { console.error(msg); } catch { } } };
const fail = (msg) => { out(2, msg); process.exit(1); };

let db, v4Log, v5Log, DB_TYPE;

try {
    // import کردن index.js کل زنجیرهٔ schema + V4 + V5 را به‌صورت همزمان اجرا می‌کند
    const mod = await import('./index.js');
    db = mod.default;
    const logs = await import('./migrate-log.js');
    v4Log = logs.v4Log;
    v5Log = logs.v5Log;
    DB_TYPE = mod.DB_TYPE;
}
catch (e) {
    out(2, '[init-db] FATAL: database initialization failed: ' + (e?.message || e));
    if (e?.stack) out(2, e.stack.split('\n').slice(0, 6).join('\n'));
    process.exit(1);
}

const isMysql = (process.env.DB_TYPE || 'mysql').toLowerCase() === 'mysql';

// ---------------------------------------------------------------------
// فهرست جداول حیاتی — اگر هر کدام نباشد، ماژول مربوطه 500 می‌دهد:
//   admin_sessions  → ورود/نشست مدیر (api/auth.js، utils/sessions.js، middleware/auth.js)
//   sms_*           → ماژول پیامک انبوه (utils/sms-campaigns.js)
//   بقیه            → هستهٔ فروشگاه + V4 + V5
// ---------------------------------------------------------------------
const REQUIRED = [
    // schema پایه
    'users', 'categories', 'brands', 'products', 'orders', 'order_items',
    'tickets', 'ticket_replies', 'posts', 'comments', 'newsletter_subscribers',
    'messages', 'settings', 'activity_logs', 'site_blocks', 'site_pages',
    'otp_codes', 'uploaded_files', 'shipping_methods',
    // جدول‌هایی که index.js خودش می‌سازد
    'home_pages', 'sms_logs', 'sms_events', 'bulk_price_snapshots',
    'discount_codes', 'banners', 'stock_alerts',
    // ماژول پیامک (ریشهٔ خطای «sms_campaigns doesn't exist»)
    'sms_campaigns', 'sms_campaign_recipients', 'sms_templates', 'sms_contacts',
    // مهاجرت‌های V4
    'order_status_history', 'order_notes', 'stock_movements', 'customer_notes',
    'expenses', 'refunds', 'tasks', 'notifications', 'jobs', 'admin_roles', 'torob_logs',
    // مهاجرت‌های V5 (ریشهٔ خطای «admin_sessions doesn't exist»)
    'admin_sessions', 'login_logs', 'return_requests', 'return_items', 'return_events',
    'email_logs', 'email_templates', 'analytics_events', 'wishlists',
    'customer_groups', 'product_group_prices', 'price_tiers', 'rfq_requests',
    'discount_usages', 'product_variants', 'bundles', 'bundle_items',
    'suppliers', 'purchase_orders', 'purchase_order_items', 'product_serials',
    'warehouses', 'warehouse_stock', 'warehouse_transfers', 'redirects', 'error_logs',
];

function existingTables() {
    if (isMysql) {
        return new Set(db.prepare(`SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`).all().map((r) => r.name));
    }
    return new Set(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => r.name));
}

const have = existingTables();
const missing = REQUIRED.filter((t) => !have.has(t));

// ---- چاپ خلاصهٔ خطاهای مهاجرت‌ها (ثبت‌شده در migrate-log.js) ----
// توجه: خطوط log4/log5 هنگام اجرا قبلاً با پیشوند [db] v4: / [db] v5: چاپ
// شده‌اند (همان بالا دیده می‌شوند)؛ اینجا فقط خلاصه و خطاهای ERR تکراری نداریم.
const allLogs = [...(v4Log || []), ...(v5Log || [])];
const errLines = allLogs.filter((m) => /ERR /.test(m));
console.log(`[init-db] dialect=${isMysql ? 'mysql/mariadb' : 'sqlite'}  tables=${have.size}/${REQUIRED.length} required present`);
console.log(`[init-db] migration log: ${v4Log?.length || 0} v4 line(s), ${v5Log?.length || 0} v5 line(s), ${errLines.length} error(s)`);
for (const line of errLines) console.error(`[init-db] migration ERR → ${line}`);

if (missing.length) {
    out(2, `[init-db] ❌ MISSING ${missing.length} required table(s): ${missing.join(', ')}`);
    out(2, '[init-db] Check the [db] / [db] v4: / [db] v5: ERR lines above for the root cause.');
    process.exit(1);
}

// ---- خطاهای مهاجرت را ثبت می‌کنیم؛ فقط نبودِ جدول حیاتی مانع شروع سرویس می‌شود ----
if (errLines.length)
    console.warn(`[init-db] ⚠ ${errLines.length} migration error(s) logged above (non-fatal — all required tables exist)`);

out(1, `[init-db] ✅ schema + V4 + V5 complete and verified in ${Date.now() - started}ms`);
process.exit(0);
