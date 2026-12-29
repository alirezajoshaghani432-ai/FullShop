// =====================================================================
//  V5 migration (2026-12-26) — مأموریت جامع RADYS
//  RBAC / مرجوعی / تحلیل رفتار / علاقه‌مندی / B2B / 2FA و نشست / کوپن /
//  واریانت / باندل / تأمین‌کننده / گارانتی / انبار چندگانه / ریدایرکت /
//  مانیتورینگ / ایمیل
//  COMPLETELY ADDITIVE: only CREATE TABLE IF NOT EXISTS / ADD COLUMN IF
//  MISSING / CREATE INDEX IF NOT EXISTS — re-running is always safe and
//  reversible via the pre-change DB backup.
// =====================================================================
import { log5 } from './migrate-log.js';

export function runV5Migrations(db, DIALECT) {
    const isMysql = DIALECT === 'mysql';
    const T = {
        // FIX 2026-12-26: نام ستون «id» باید بخشی از pk باشد — الگوی بدون نام ستون
        // در SQLite با خطای «AUTOINCREMENT is only allowed on an INTEGER PRIMARY KEY»
        // شکست می‌خورد (همین باگ نهفته در v4 فقط چون schema.sql جدول‌ها را از قبل
        // می‌ساخت دیده نشده بود).
        pk: isMysql ? 'id INT AUTO_INCREMENT PRIMARY KEY' : 'id INTEGER PRIMARY KEY AUTOINCREMENT',
        ts: 'DATETIME DEFAULT CURRENT_TIMESTAMP',
        // FIX 2026-12-26 (ریشهٔ خطای «Table 'netcorepro.admin_sessions' doesn't exist»):
        // قبلاً این کلید تعریف نشده بود و `${T.tsNull}` در رشتهٔ SQL به «undefined»
        // تبدیل می‌شد → خطای syntax در MySQL/MariaDB و شکستِ CREATE TABLE جدول‌های
        // admin_sessions / email_logs / product_serials / warehouse_transfers.
        // (در SQLite «undefined» به‌عنوان نام TYPE پذیرفته می‌شد و باگ پنهان می‌ماند.)
        tsNull: isMysql ? 'DATETIME NULL' : 'DATETIME'
    };
    const tryExec = (label, sql) => {
        try { db.exec(sql); }
        catch (e) {
            if (!/already exists|Duplicate key name|Duplicate entry|duplicate column|Multiple primary key/i.test(String(e.message)))
                log5(`ERR ${label}: ${String(e.message).slice(0, 160)}`);
        }
    };
    // ایندکس سازگار با هر دو سرور:
    //  - MariaDB: CREATE INDEX IF NOT EXISTS دارد، MySQL (Oracle) ندارد ← پس اول
    //    از information_schema وجود ایندکس را می‌سنجیم و فقط در صورت نبود می‌سازیم.
    //  - SQLite: همیشه IF NOT EXISTS.
    const ensureIndex = (iname, table, colsSql, unique = false) => {
        if (isMysql) {
            try {
                const r = db.prepare(`SELECT COUNT(*) AS n FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`).get(table, iname);
                if (r && Number(r.n) > 0)
                    return; // ایندکس از قبل وجود دارد (ری‌انجام امن)
            }
            catch (e) { log5(`ERR idx-check ${iname}: ${String(e.message).slice(0, 160)}`); }
            tryExec(iname, `CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${iname} ON ${table} (${colsSql})`);
        }
        else {
            tryExec(iname, `CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${iname} ON ${table} (${colsSql})`);
        }
    };
    const mk = (name, cols, idx = []) => {
        tryExec(name, `CREATE TABLE IF NOT EXISTS ${name} (${cols.join(', ')}) ${isMysql ? 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci' : ''}`);
        for (const [iname, colsSql] of idx) ensureIndex(iname, name, colsSql);
    };
    const addCol = (table, column, def) => {
        try {
            const cols = isMysql
                ? db.prepare(`SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`).all(table)
                : db.prepare(`PRAGMA table_info(${table})`).all();
            if (!cols.some((c) => c.name === column)) {
                db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
                log5(`+ ${table}.${column}`);
            }
        } catch (e) { log5(`ERR ${table}.${column}: ${String(e.message).slice(0, 160)}`); }
    };

    // ---------- 1) RBAC: مجوزهای تفکیکی هر نقش (CSV از کلیدهای مجوز) ----------
    addCol('admin_roles', 'permissions', isMysql ? 'TEXT' : 'TEXT');

    // ---------- 2) مرجوعی کالا (درخواست مشتری) ----------
    mk('return_requests', [
        `${T.pk}`,
        `order_id INTEGER NOT NULL`,
        `user_id INTEGER`,
        `status VARCHAR(32) NOT NULL DEFAULT 'pending'`, // pending|reviewing|approved|rejected|received|completed|cancelled
        `reason VARCHAR(500)`,
        `customer_note TEXT`,
        `admin_note TEXT`,
        `evidence_file VARCHAR(500)`,
        `refund_amount REAL NOT NULL DEFAULT 0`,
        `refund_status VARCHAR(32) NOT NULL DEFAULT 'none'`, // none|requested|approved|paid
        `handled_by VARCHAR(190)`,
        `created_at ${T.ts}`,
        `updated_at ${T.ts}`
    ], [
        ['idx_return_requests_order', 'order_id'],
        ['idx_return_requests_status', 'status']
    ]);
    mk('return_items', [
        `${T.pk}`,
        `return_id INTEGER NOT NULL`,
        `order_item_id INTEGER`,
        `product_id INTEGER`,
        `product_name VARCHAR(190)`,
        `quantity INTEGER NOT NULL DEFAULT 1`,
        `unit_price REAL NOT NULL DEFAULT 0`,
        `reason VARCHAR(500)`,
        `restock_note VARCHAR(32)`
    ], [['idx_return_items_return', 'return_id']]);
    mk('return_events', [
        `${T.pk}`,
        `return_id INTEGER NOT NULL`,
        `from_status VARCHAR(32)`,
        `to_status VARCHAR(32) NOT NULL`,
        `note VARCHAR(500)`,
        `user_name VARCHAR(190)`,
        `created_at ${T.ts}`
    ], [['idx_return_events_return', 'return_id']]);

    // ---------- 3) ایمیل / SMTP ----------
    mk('email_logs', [
        `${T.pk}`,
        `to_email VARCHAR(190)`,
        `subject VARCHAR(500)`,
        `template VARCHAR(64)`,
        `status VARCHAR(32) NOT NULL DEFAULT 'queued'`, // queued|sent|failed|skipped
        `error VARCHAR(500)`,
        `attempts INTEGER NOT NULL DEFAULT 0`,
        `message_key VARCHAR(190)`,
        `related_type VARCHAR(64)`,
        `related_id INTEGER`,
        `created_at ${T.ts}`,
        `sent_at ${T.tsNull}`
    ], [
        ['idx_email_logs_status', 'status'],
        ['idx_email_logs_created', 'created_at']
    ]);
    // ایندکس یکتای message_key:
    //  - SQLite: ایندکس جزئی (WHERE) مجاز است.
    //  - MySQL/MariaDB: ایندکس جزئی وجود ندارد ← ایندکس یکتای معمولی می‌سازیم.
    //    امن است چون کدِ برنامه وقتی message_key ندارد NULL می‌نویسد و MySQL
    //    مقادیر NULL تکراری را در ایندکس یکتا می‌پذیرد (email.js: o.message_key || null).
    if (isMysql) ensureIndex('uq_email_message_key', 'email_logs', 'message_key', true);
    else tryExec('uq_email_message_key', `CREATE UNIQUE INDEX IF NOT EXISTS uq_email_message_key ON email_logs (message_key) WHERE message_key IS NOT NULL AND message_key != ''`);
    mk('email_templates', [
        `${T.pk}`,
        `tkey VARCHAR(64) NOT NULL UNIQUE`,
        `subject VARCHAR(500) NOT NULL`,
        `body_html TEXT NOT NULL`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `updated_at ${T.ts}`
    ]);

    // ---------- 4) تحلیل رفتار ----------
    mk('analytics_events', [
        `${T.pk}`,
        `session_id VARCHAR(64)`,
        `user_id INTEGER`,
        `type VARCHAR(64) NOT NULL`, // product_view|add_to_cart|checkout_start|order_complete|js_error|visit
        `product_id INTEGER`,
        `path VARCHAR(500)`,
        `value REAL`,
        `utm_source VARCHAR(190)`,
        `utm_medium VARCHAR(190)`,
        `utm_campaign VARCHAR(190)`,
        `created_at ${T.ts}`
    ], [
        ['idx_analytics_type_time', 'type, created_at'],
        ['idx_analytics_product', 'product_id']
    ]);
    addCol('orders', 'utm_source', 'VARCHAR(190)');
    addCol('orders', 'utm_medium', 'VARCHAR(190)');
    addCol('orders', 'utm_campaign', 'VARCHAR(190)');

    // ---------- 5) علاقه‌مندی ----------
    mk('wishlists', [
        `${T.pk}`,
        `user_id INTEGER NOT NULL`,
        `product_id INTEGER NOT NULL`,
        `created_at ${T.ts}`
    ], [['idx_wishlists_user', 'user_id']]);
    ensureIndex('uq_wishlist_user_product', 'wishlists', 'user_id, product_id', true);

    // ---------- 6) B2B ----------
    mk('customer_groups', [
        `${T.pk}`,
        `name VARCHAR(190) NOT NULL`,
        `code VARCHAR(64) UNIQUE`,
        `discount_percent REAL NOT NULL DEFAULT 0`,
        `is_b2b INTEGER NOT NULL DEFAULT 0`,
        `min_order_total REAL NOT NULL DEFAULT 0`,
        `notes TEXT`,
        `created_at ${T.ts}`
    ]);
    addCol('users', 'group_id', 'INTEGER');
    addCol('users', 'custom_discount_percent', 'REAL NOT NULL DEFAULT 0');
    mk('product_group_prices', [
        `${T.pk}`,
        `product_id INTEGER NOT NULL`,
        `group_id INTEGER NOT NULL`,
        `price INTEGER NOT NULL`
    ], [['idx_pgp_product', 'product_id']]);
    ensureIndex('uq_pgp_product_group', 'product_group_prices', 'product_id, group_id', true);
    mk('price_tiers', [
        `${T.pk}`,
        `product_id INTEGER NOT NULL`,
        `min_qty INTEGER NOT NULL`,
        `price INTEGER NOT NULL`
    ], [['idx_tiers_product', 'product_id']]);
    ensureIndex('uq_tier_product_qty', 'price_tiers', 'product_id, min_qty', true);
    mk('rfq_requests', [
        `${T.pk}`,
        `user_id INTEGER`,
        `contact_name VARCHAR(190)`,
        `contact_phone VARCHAR(32)`,
        `company VARCHAR(190)`,
        // MySQL: TEXT پیش‌فرض متنی نمی‌گیرد (ERROR 1101) — کدِ برنامه همیشه items
        // را می‌نویسد (api/b2b.js) پس بدون DEFAULT می‌سازیم؛ SQLite پیش‌فرض را نگه می‌دارد.
        `items ${isMysql ? 'TEXT NOT NULL' : "TEXT NOT NULL DEFAULT '[]'"}`, // JSON [{product_id,name,quantity,note}]
        `note TEXT`,
        `status VARCHAR(32) NOT NULL DEFAULT 'new'`, // new|answered|closed|rejected
        `admin_answer TEXT`,
        `quoted_total REAL`,
        `answered_by VARCHAR(190)`,
        `created_at ${T.ts}`,
        `updated_at ${T.ts}`
    ], [['idx_rfq_status', 'status']]);

    // ---------- 7) 2FA و نشست مدیران ----------
    addCol('users', 'twofa_secret', 'TEXT');
    addCol('users', 'twofa_enabled', 'INTEGER NOT NULL DEFAULT 0');
    addCol('users', 'twofa_recovery', 'TEXT');
    mk('admin_sessions', [
        `${T.pk}`,
        `user_id INTEGER NOT NULL`,
        `jti VARCHAR(64) NOT NULL UNIQUE`,
        `device VARCHAR(190)`,
        `ip VARCHAR(64)`,
        `ua VARCHAR(500)`,
        `created_at ${T.ts}`,
        `last_seen_at ${T.tsNull}`,
        `revoked_at ${T.tsNull}`
    ], [['idx_sessions_user', 'user_id']]);
    mk('login_logs', [
        `${T.pk}`,
        `user_id INTEGER`,
        `email VARCHAR(190)`,
        `ip VARCHAR(64)`,
        `ua VARCHAR(500)`,
        `success INTEGER NOT NULL DEFAULT 0`,
        `fail_reason VARCHAR(190)`,
        `created_at ${T.ts}`
    ], [['idx_login_logs_user', 'user_id'], ['idx_login_logs_time', 'created_at']]);

    // ---------- 8) کوپن: محدودسازی دقیق‌تر + مصرف هم‌زمان-امن ----------
    addCol('discount_codes', 'per_user_limit', 'INTEGER NOT NULL DEFAULT 0');
    addCol('discount_codes', 'first_order_only', 'INTEGER NOT NULL DEFAULT 0');
    addCol('discount_codes', 'restrict_type', "VARCHAR(16) NOT NULL DEFAULT 'none'"); // none|products|categories
    addCol('discount_codes', 'restrict_ids', "TEXT"); // JSON array of ids
    mk('discount_usages', [
        `${T.pk}`,
        `code_id INTEGER NOT NULL`,
        `code VARCHAR(64) NOT NULL`,
        `user_id INTEGER`,
        `order_id INTEGER`,
        `amount REAL NOT NULL DEFAULT 0`,
        `created_at ${T.ts}`
    ], [['idx_du_code', 'code_id']]);
    ensureIndex('uq_du_code_order', 'discount_usages', 'code_id, order_id', true);

    // ---------- 9) واریانت محصولات ----------
    mk('product_variants', [
        `${T.pk}`,
        `product_id INTEGER NOT NULL`,
        `sku VARCHAR(190)`,
        // MySQL: TEXT پیش‌فرض متنی نمی‌گیرد (ERROR 1101) — api/catalog-extra.js همیشه
        // attributes را می‌نویسد؛ بنابراین بدون DEFAULT روی MySQL، با DEFAULT روی SQLite.
        `attributes ${isMysql ? 'TEXT NOT NULL' : "TEXT NOT NULL DEFAULT '{}'"} `, // JSON {"رنگ":"مشکی","حافظه":"256GB"}
        `price INTEGER NOT NULL DEFAULT 0`,
        `discount_price INTEGER`,
        `stock INTEGER NOT NULL DEFAULT 0`,
        `image VARCHAR(500)`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `created_at ${T.ts}`
    ], [['idx_variants_product', 'product_id']]);
    addCol('order_items', 'variant_id', 'INTEGER');

    // ---------- 10) باندل محصولات ----------
    mk('bundles', [
        `${T.pk}`,
        `title VARCHAR(190) NOT NULL`,
        `slug VARCHAR(190) UNIQUE`,
        `description TEXT`,
        `image VARCHAR(500)`,
        `price INTEGER NOT NULL DEFAULT 0`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `created_at ${T.ts}`
    ]);
    mk('bundle_items', [
        `${T.pk}`,
        `bundle_id INTEGER NOT NULL`,
        `product_id INTEGER NOT NULL`,
        `quantity INTEGER NOT NULL DEFAULT 1`
    ], [['idx_bundle_items_bundle', 'bundle_id']]);
    ensureIndex('uq_bundle_item', 'bundle_items', 'bundle_id, product_id', true);

    // ---------- 11) تأمین‌کنندگان و خرید ----------
    mk('suppliers', [
        `${T.pk}`,
        `name VARCHAR(190) NOT NULL`,
        `contact_name VARCHAR(190)`,
        `phone VARCHAR(32)`,
        `email VARCHAR(190)`,
        `address VARCHAR(500)`,
        `notes TEXT`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `created_at ${T.ts}`
    ]);
    mk('purchase_orders', [
        `${T.pk}`,
        `supplier_id INTEGER NOT NULL`,
        `code VARCHAR(64) UNIQUE`,
        `status VARCHAR(32) NOT NULL DEFAULT 'draft'`, // draft|ordered|partial|received|cancelled
        `total REAL NOT NULL DEFAULT 0`,
        `note TEXT`,
        `created_by VARCHAR(190)`,
        `created_at ${T.ts}`,
        `updated_at ${T.ts}`
    ], [['idx_po_supplier', 'supplier_id']]);
    mk('purchase_order_items', [
        `${T.pk}`,
        `po_id INTEGER NOT NULL`,
        `product_id INTEGER`,
        `product_name VARCHAR(190)`,
        `quantity INTEGER NOT NULL DEFAULT 1`,
        `unit_cost REAL NOT NULL DEFAULT 0`,
        `received_qty INTEGER NOT NULL DEFAULT 0`
    ], [['idx_poi_po', 'po_id']]);
    addCol('products', 'cost_price', 'REAL');

    // ---------- 12) گارانتی و سریال کالا ----------
    mk('product_serials', [
        `${T.pk}`,
        `product_id INTEGER NOT NULL`,
        `serial VARCHAR(190) NOT NULL UNIQUE`,
        `order_id INTEGER`,
        `order_item_id INTEGER`,
        `warranty_months INTEGER NOT NULL DEFAULT 0`,
        `warranty_start ${T.tsNull}`,
        `warranty_end ${T.tsNull}`,
        `status VARCHAR(32) NOT NULL DEFAULT 'in_stock'`, // in_stock|sold|returned|service
        `notes VARCHAR(500)`,
        `created_at ${T.ts}`
    ], [['idx_serials_product', 'product_id'], ['idx_serials_order', 'order_id']]);

    // ---------- 13) انبار چندگانه ----------
    mk('warehouses', [
        `${T.pk}`,
        `name VARCHAR(190) NOT NULL`,
        `code VARCHAR(64) UNIQUE`,
        `location VARCHAR(500)`,
        `shelf_info VARCHAR(190)`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `is_default INTEGER NOT NULL DEFAULT 0`,
        `created_at ${T.ts}`
    ]);
    mk('warehouse_stock', [
        `${T.pk}`,
        `warehouse_id INTEGER NOT NULL`,
        `product_id INTEGER NOT NULL`,
        `qty INTEGER NOT NULL DEFAULT 0`
    ], [['idx_ws_product', 'product_id']]);
    ensureIndex('uq_ws_wh_product', 'warehouse_stock', 'warehouse_id, product_id', true);
    mk('warehouse_transfers', [
        `${T.pk}`,
        `from_wh INTEGER NOT NULL`,
        `to_wh INTEGER NOT NULL`,
        `product_id INTEGER NOT NULL`,
        `quantity INTEGER NOT NULL`,
        `status VARCHAR(32) NOT NULL DEFAULT 'pending'`, // pending|done|cancelled
        `user_name VARCHAR(190)`,
        `note VARCHAR(500)`,
        `created_at ${T.ts}`,
        `done_at ${T.tsNull}`
    ], [['idx_wt_status', 'status']]);

    // ---------- 14) ریدایرکت 301 ----------
    mk('redirects', [
        `${T.pk}`,
        `old_path VARCHAR(500) NOT NULL UNIQUE`,
        `new_path VARCHAR(500) NOT NULL`,
        `is_active INTEGER NOT NULL DEFAULT 1`,
        `hits INTEGER NOT NULL DEFAULT 0`,
        `created_at ${T.ts}`
    ]);

    // ---------- 15) مانیتورینگ خطاها ----------
    mk('error_logs', [
        `${T.pk}`,
        `kind VARCHAR(32) NOT NULL DEFAULT 'backend'`, // backend|api|frontend
        `message VARCHAR(500)`,
        `stack TEXT`,
        `path VARCHAR(500)`,
        `status_code INTEGER`,
        `user_name VARCHAR(190)`,
        `created_at ${T.ts}`
    ], [['idx_error_logs_time', 'created_at'], ['idx_error_logs_kind', 'kind']]);

    // ---------- 16) نقش‌ها: دسترسی «روش‌های ارسال» و «مرجوعی‌ها» ----------
    try {
        const roleRows = db.prepare(`SELECT role_key, sections FROM admin_roles WHERE role_key IN ('warehouse','sales_manager','orders_operator')`).all();
        const upd = db.prepare(`UPDATE admin_roles SET sections = ? WHERE role_key = ?`);
        for (const r of roleRows) {
            const list = String(r.sections || '').split(',').map(s => s.trim()).filter(Boolean);
            let changed = false;
            if (r.role_key === 'warehouse' && !list.includes('/admin/shipping-methods')) { list.push('/admin/shipping-methods'); changed = true; }
            if ((r.role_key === 'sales_manager' || r.role_key === 'orders_operator') && !list.includes('/admin/returns')) { list.push('/admin/returns'); changed = true; }
            if (changed) upd.run(list.join(','), r.role_key);
        }
    } catch (e) { log5(`ERR roles sections: ${String(e.message).slice(0, 160)}`); }

    log5('v5 done');
}
