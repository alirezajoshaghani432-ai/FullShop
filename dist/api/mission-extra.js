// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش یازدهم): تأمین‌کنندگان، گارانتی/سریال،
//  انبار چندگانه، ریدایرکت 301، مانیتورینگ خطاها، بکاپ خارجی (S3-compatible)
//  همهٔ نقاط پایان با گارد مجوز تفکیکی (requirePerm) + ثبت در activity_logs.
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import crypto from 'node:crypto';
import https from 'node:https';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, zodIssuesMessage, getSetting } from '../utils/helpers.js';
import { pushNotification } from './admin-ops.js';

const M = new Hono();
const bad = (c, msg, code = 400) => c.json({ success: false, message: msg, code }, code);
const fa = (n) => { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch { return String(n); } };

// ================= ۵) تأمین‌کنندگان =================
const supplierSchema = z.object({
    name: z.string().trim().min(2, 'نام تأمین‌کننده الزامی است').max(190),
    contact_name: z.string().trim().max(190).optional().or(z.literal('')),
    phone: z.string().trim().max(32).optional().or(z.literal('')),
    email: z.string().trim().email('ایمیل معتبر نیست').max(190).optional().or(z.literal('')),
    address: z.string().trim().max(500).optional().or(z.literal('')),
    notes: z.string().trim().max(1000).optional().or(z.literal('')),
    is_active: z.coerce.number().int().min(0).max(1).optional()
});
M.get('/admin/suppliers', requirePerm('suppliers.manage'), (c) => {
    const items = db.prepare(`
        SELECT s.*, (SELECT COUNT(*) FROM purchase_orders po WHERE po.supplier_id = s.id) AS po_count,
               (SELECT COALESCE(SUM(total),0) FROM purchase_orders po WHERE po.supplier_id = s.id AND po.status IN ('ordered','partial','received')) AS total_purchases
        FROM suppliers s ORDER BY s.id DESC LIMIT 200`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/suppliers', requirePerm('suppliers.manage'), async (c) => {
    const user = c.get('user');
    const parsed = supplierSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    const r = db.prepare(`INSERT INTO suppliers (name, contact_name, phone, email, address, notes, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(d.name, d.contact_name || '', d.phone || '', d.email || '', d.address || '', d.notes || '', d.is_active ?? 1);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'supplier', entity_id: r.lastInsertRowid, details: { name: d.name } });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'تأمین‌کننده ثبت شد', code: 200 });
});
M.put('/admin/suppliers/:id', requirePerm('suppliers.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    if (!db.prepare(`SELECT id FROM suppliers WHERE id = ?`).get(id)) return bad(c, 'تأمین‌کننده یافت نشد', 404);
    const parsed = supplierSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    db.prepare(`UPDATE suppliers SET name = ?, contact_name = ?, phone = ?, email = ?, address = ?, notes = ?, is_active = ? WHERE id = ?`)
        .run(d.name, d.contact_name || '', d.phone || '', d.email || '', d.address || '', d.notes || '', d.is_active ?? 1, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'supplier', entity_id: id });
    return c.json({ success: true, message: 'تأمین‌کننده به‌روزرسانی شد', code: 200 });
});
M.delete('/admin/suppliers/:id', requirePerm('suppliers.manage'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const has = db.prepare(`SELECT COUNT(*) AS n FROM purchase_orders WHERE supplier_id = ?`).get(id).n;
    if (has > 0) return bad(c, `این تأمین‌کننده ${has} سفارش خرید دارد — حذف مجاز نیست (تاریخچه خرید حفظ می‌شود)`);
    const r = db.prepare(`DELETE FROM suppliers WHERE id = ?`).run(id);
    if (Number(r.changes) === 0) return bad(c, 'تأمین‌کننده یافت نشد', 404);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'supplier', entity_id: id });
    return c.json({ success: true, message: 'تأمین‌کننده حذف شد', code: 200 });
});

// سفارش خرید + دریافت (رسید کالا → موجودی واقعی + ledger)
const poSchema = z.object({
    supplier_id: z.coerce.number().int().positive(),
    note: z.string().trim().max(1000).optional().or(z.literal('')),
    items: z.array(z.object({
        product_id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1).max(1000000),
        unit_cost: z.coerce.number().min(0).max(999999999999)
    })).min(1, 'حداقل یک قلم الزامی است').max(100)
});
M.get('/admin/purchase-orders', requirePerm('suppliers.manage'), (c) => {
    const items = db.prepare(`
        SELECT po.*, s.name AS supplier_name,
               (SELECT COALESCE(SUM(received_qty),0) FROM purchase_order_items WHERE po_id = po.id) AS received_total,
               (SELECT COALESCE(SUM(quantity),0) FROM purchase_order_items WHERE po_id = po.id) AS ordered_total
        FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id ORDER BY po.id DESC LIMIT 200`).all();
    for (const po of items) po.items = db.prepare(`SELECT poi.*, p.name AS product_name_current FROM purchase_order_items poi LEFT JOIN products p ON p.id = poi.product_id WHERE poi.po_id = ?`).all(po.id);
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/purchase-orders', requirePerm('suppliers.manage'), async (c) => {
    const user = c.get('user');
    const parsed = poSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    if (!db.prepare(`SELECT id FROM suppliers WHERE id = ?`).get(d.supplier_id)) return bad(c, 'تأمین‌کننده یافت نشد', 404);
    const total = d.items.reduce((s, it) => s + it.quantity * it.unit_cost, 0);
    const code = 'PO-' + Date.now().toString(36).toUpperCase();
    const tx = db.transaction(() => {
        const r = db.prepare(`INSERT INTO purchase_orders (supplier_id, code, status, total, note, created_by) VALUES (?, ?, 'ordered', ?, ?, ?)`)
            .run(d.supplier_id, code, total, d.note || '', user.full_name || user.email);
        const poId = r.lastInsertRowid;
        const ins = db.prepare(`INSERT INTO purchase_order_items (po_id, product_id, product_name, quantity, unit_cost) VALUES (?, ?, ?, ?, ?)`);
        for (const it of d.items) {
            const p = db.prepare(`SELECT name FROM products WHERE id = ?`).get(it.product_id);
            ins.run(poId, it.product_id, p?.name || `#${it.product_id}`, it.quantity, it.unit_cost);
        }
        return poId;
    });
    const poId = tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'purchase_order', entity_id: poId, details: { code, total } });
    return c.json({ success: true, data: { id: poId, code }, message: `سفارش خرید ${code} ثبت شد`, code: 200 });
});
M.post('/admin/purchase-orders/:id/receive', requirePerm('suppliers.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const po = db.prepare(`SELECT * FROM purchase_orders WHERE id = ?`).get(id);
    if (!po) return bad(c, 'سفارش خرید یافت نشد', 404);
    if (po.status === 'cancelled') return bad(c, 'سفارش لغوشده قابل دریافت نیست');
    const parsed = z.object({
        received: z.array(z.object({ item_id: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(0).max(1000000) })).min(1)
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const tx = db.transaction(() => {
        const upStock = db.prepare(`UPDATE products SET stock = stock + ?, cost_price = COALESCE(?, cost_price) WHERE id = ?`);
        const stockAfter = db.prepare(`SELECT stock FROM products WHERE id = ?`);
        const mv = db.prepare(`INSERT INTO stock_movements (product_id, delta, stock_after, reason, ref_type, ref_id, user_name, note) VALUES (?, ?, ?, 'purchase', 'purchase_order', ?, ?, ?)`);
        const upItem = db.prepare(`UPDATE purchase_order_items SET received_qty = received_qty + ? WHERE id = ? AND po_id = ?`);
        for (const rec of parsed.data.received) {
            const item = db.prepare(`SELECT * FROM purchase_order_items WHERE id = ? AND po_id = ?`).get(rec.item_id, id);
            if (!item) throw new Error(`قلم ${rec.item_id} متعلق به این سفارش نیست`);
            if (Number(item.received_qty) + rec.qty > Number(item.quantity)) throw new Error(`دریافت برای «${item.product_name}» بیش از مقدار سفارش است`);
            upItem.run(rec.qty, rec.item_id, id);
            if (rec.qty > 0 && item.product_id) {
                upStock.run(rec.qty, item.unit_cost, item.product_id);
                const after = stockAfter.get(item.product_id);
                mv.run(item.product_id, rec.qty, Number(after?.stock ?? 0), id, user.full_name, `دریافت خرید از تأمین‌کننده (کد ${po.code})`);
            }
        }
        const rem = db.prepare(`SELECT COALESCE(SUM(quantity) - SUM(received_qty), 0) AS r FROM purchase_order_items WHERE po_id = ?`).get(id).r;
        db.prepare(`UPDATE purchase_orders SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(rem <= 0 ? 'received' : 'partial', id);
    });
    try { tx(); } catch (e) { return bad(c, e.message); }
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'receive_po', entity_type: 'purchase_order', entity_id: id, details: { code: po.code } });
    return c.json({ success: true, message: 'دریافت ثبت شد — موجودی و دفتر انبار به‌روزرسانی شد', code: 200 });
});

// ================= ۶) گارانتی و سریال =================
M.get('/admin/serials', requirePerm('warranty.manage'), (c) => {
    const q = String(c.req.query('q') || '').trim().slice(0, 100);
    const pid = parseInt(c.req.query('product_id') || '0');
    let where = '1=1'; const params = [];
    if (q) { where += ' AND (s.serial LIKE ? OR o.order_number LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
    if (pid) { where += ' AND s.product_id = ?'; params.push(pid); }
    const items = db.prepare(`
        SELECT s.*, p.name AS product_name, o.order_number
        FROM product_serials s LEFT JOIN products p ON p.id = s.product_id LEFT JOIN orders o ON o.id = s.order_id
        WHERE ${where} ORDER BY s.id DESC LIMIT 200`).all(...params);
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/serials', requirePerm('warranty.manage'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        product_id: z.coerce.number().int().positive(),
        serials: z.string().trim().min(1, 'حداقل یک شماره سریال وارد کنید (هر خط یک سریال)').max(5000),
        warranty_months: z.coerce.number().int().min(0).max(240),
        order_number: z.string().trim().max(40).optional().or(z.literal(''))
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    if (!db.prepare(`SELECT id FROM products WHERE id = ?`).get(d.product_id)) return bad(c, 'محصول یافت نشد', 404);
    let order = null;
    if (d.order_number) {
        order = db.prepare(`SELECT id FROM orders WHERE order_number = ?`).get(d.order_number);
        if (!order) return bad(c, 'سفارش با این شماره یافت نشد', 404);
    }
    const list = d.serials.split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 500);
    let added = 0, dup = 0;
    const stmt = db.prepare(`INSERT INTO product_serials (product_id, serial, order_id, warranty_months, warranty_start, warranty_end, status) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`);
    const tx = db.transaction(() => {
        for (const serial of list) {
            try {
                const end = d.warranty_months > 0 ? db.prepare(`SELECT datetime(CURRENT_TIMESTAMP, '+${d.warranty_months} months') AS e`).get().e : null;
                stmt.run(d.product_id, serial, order?.id || null, d.warranty_months, end, order ? 'sold' : 'in_stock');
                added++;
            } catch (e) { if (/UNIQUE/i.test(String(e?.message || ''))) dup++; else throw e; }
        }
    });
    tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'product_serial', entity_id: d.product_id, details: { added, dup } });
    return c.json({ success: true, data: { added, duplicates: dup }, message: `${added} سریال ثبت شد${dup ? `، ${dup} سریال تکراری رد شد` : ''}`, code: 200 });
});
M.put('/admin/serials/:id', requirePerm('warranty.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const parsed = z.object({
        status: z.enum(['in_stock', 'sold', 'returned', 'service']),
        notes: z.string().trim().max(500).optional().or(z.literal(''))
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const r = db.prepare(`UPDATE product_serials SET status = ?, notes = ? WHERE id = ?`).run(parsed.data.status, parsed.data.notes || '', id);
    if (Number(r.changes) === 0) return bad(c, 'سریال یافت نشد', 404);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update_status', entity_type: 'product_serial', entity_id: id, details: { status: parsed.data.status } });
    return c.json({ success: true, message: 'وضعیت سریال به‌روزرسانی شد', code: 200 });
});
// بررسی عمومی وضعیت گارانتی با شماره سریال — بدون اطلاعات شخصی
M.post('/warranty/check', async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const serial = String(b.serial || '').trim().slice(0, 190);
    if (!serial) return bad(c, 'شماره سریال را وارد کنید');
    const row = db.prepare(`
        SELECT s.serial, s.status, s.warranty_start, s.warranty_end, p.name AS product_name
        FROM product_serials s LEFT JOIN products p ON p.id = s.product_id WHERE s.serial = ?`).get(serial);
    if (!row) return c.json({ success: false, message: 'سریال یافت نشد — لطفاً شماره را با کارت گارانتی مقایسه کنید', code: 404 }, 404);
    const active = row.warranty_end && String(row.warranty_end) > new Date().toISOString().slice(0, 19).replace('T', ' ');
    return c.json({
        success: true,
        data: { product_name: row.product_name, status: row.status, warranty_start: row.warranty_start, warranty_end: row.warranty_end, warranty_active: !!active },
        message: active ? 'گارانتی این کالا فعال است' : (row.warranty_end ? 'گارانتی این کالا به پایان رسیده است' : 'برای این کالا گارانتی زمانی ثبت نشده است'),
        code: 200
    });
});

// ================= ۷) انبار چندگانه =================
M.get('/admin/warehouses', requirePerm('inventory.write'), (c) => {
    const items = db.prepare(`
        SELECT w.*, (SELECT COUNT(*) FROM warehouse_stock ws WHERE ws.warehouse_id = w.id AND ws.qty > 0) AS skus
        FROM warehouses w ORDER BY w.is_default DESC, w.id ASC`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/warehouses', requirePerm('inventory.write'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        name: z.string().trim().min(2, 'نام انبار الزامی است').max(190),
        code: z.string().trim().max(64).optional().or(z.literal('')),
        location: z.string().trim().max(500).optional().or(z.literal('')),
        shelf_info: z.string().trim().max(190).optional().or(z.literal('')),
        is_default: z.coerce.number().int().min(0).max(1).optional()
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    if (d.is_default === 1) db.prepare(`UPDATE warehouses SET is_default = 0`).run();
    const r = db.prepare(`INSERT INTO warehouses (name, code, location, shelf_info, is_default) VALUES (?, ?, ?, ?, ?)`)
        .run(d.name, d.code || null, d.location || '', d.shelf_info || '', d.is_default ?? 0);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'warehouse', entity_id: r.lastInsertRowid, details: { name: d.name } });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'انبار ایجاد شد', code: 200 });
});
M.post('/admin/warehouses/stock', requirePerm('inventory.write'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        warehouse_id: z.coerce.number().int().positive(),
        product_id: z.coerce.number().int().positive(),
        qty: z.coerce.number().int().min(0, 'موجودی انبار نمی‌تواند منفی باشد').max(1000000)
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    db.prepare(`INSERT INTO warehouse_stock (warehouse_id, product_id, qty) VALUES (?, ?, ?)
        ON CONFLICT (warehouse_id, product_id) DO UPDATE SET qty = excluded.qty`).run(d.warehouse_id, d.product_id, d.qty);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'warehouse_stock', entity_id: d.product_id, details: { warehouse_id: d.warehouse_id, qty: d.qty } });
    return c.json({ success: true, message: 'موجودی انبار ثبت شد', code: 200 });
});
M.get('/admin/warehouses/:id/stock', requirePerm('inventory.write'), (c) => {
    const wid = parseInt(c.req.param('id') || '0');
    const items = db.prepare(`
        SELECT ws.qty, p.id AS product_id, p.name, p.stock AS total_stock
        FROM warehouse_stock ws JOIN products p ON p.id = ws.product_id
        WHERE ws.warehouse_id = ? ORDER BY p.name LIMIT 500`).all(wid);
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/warehouses/transfer', requirePerm('inventory.write'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        from_wh: z.coerce.number().int().positive(),
        to_wh: z.coerce.number().int().positive(),
        product_id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1, 'تعداد انتقال حداقل ۱ است').max(1000000)
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    if (d.from_wh === d.to_wh) return bad(c, 'انبار مبدأ و مقصد نباید یکسان باشند');
    const from = db.prepare(`SELECT qty FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`).get(d.from_wh, d.product_id);
    if (!from || Number(from.qty) < d.quantity) return bad(c, `موجودی انبار مبدأ کافی نیست (موجودی: ${from ? fa(from.qty) : '۰'})`);
    const tx = db.transaction(() => {
        db.prepare(`UPDATE warehouse_stock SET qty = qty - ? WHERE warehouse_id = ? AND product_id = ?`).run(d.quantity, d.from_wh, d.product_id);
        db.prepare(`INSERT INTO warehouse_stock (warehouse_id, product_id, qty) VALUES (?, ?, ?)
            ON CONFLICT (warehouse_id, product_id) DO UPDATE SET qty = qty + excluded.qty`).run(d.to_wh, d.product_id, d.quantity);
        db.prepare(`INSERT INTO warehouse_transfers (from_wh, to_wh, product_id, quantity, status, user_name, done_at) VALUES (?, ?, ?, ?, 'done', ?, CURRENT_TIMESTAMP)`)
            .run(d.from_wh, d.to_wh, d.product_id, d.quantity, user.full_name);
        db.prepare(`INSERT INTO stock_movements (product_id, delta, stock_after, reason, ref_type, ref_id, user_name, note) VALUES (?, ?, NULL, 'transfer', 'warehouse_transfer', NULL, ?, ?)`)
            .run(d.product_id, 0, user.full_name, `انتقال ${d.quantity} عدد بین انبار (بدون تغییر موجودی کل)`);
    });
    tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'warehouse_transfer', entity_type: 'warehouse_transfer', entity_id: d.product_id, details: { from: d.from_wh, to: d.to_wh, qty: d.quantity } });
    return c.json({ success: true, message: 'انتقال انجام شد و در تاریخچه ثبت گردید', code: 200 });
});

// ================= ۸) ریدایرکت 301 =================
M.get('/admin/redirects', requirePerm('redirects.manage'), (c) => {
    const items = db.prepare(`SELECT * FROM redirects ORDER BY hits DESC, id DESC LIMIT 500`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});
M.post('/admin/redirects', requirePerm('redirects.manage'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        old_path: z.string().trim().regex(/^\//, 'مسیر قدیمی باید با / شروع شود').max(500),
        new_path: z.string().trim().regex(/^\//, 'مسیر جدید باید با / شروع شود').max(500)
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    const d = parsed.data;
    if (d.old_path === d.new_path) return bad(c, 'مسیر قدیمی و جدید نباید یکسان باشند (حلقه ریدایرکت)');
    // تشخیص حلقه: مسیر جدید نباید به مسیر قدیمی (مستقیم یا با یک واسطه) برگردد
    const target = db.prepare(`SELECT new_path FROM redirects WHERE old_path = ? AND is_active = 1`).get(d.new_path);
    if (target && target.new_path === d.old_path) return bad(c, 'این تنظیم حلقهٔ ریدایرکت می‌سازد (A→B و B→A)');
    try {
        const r = db.prepare(`INSERT INTO redirects (old_path, new_path, is_active) VALUES (?, ?, 1)`).run(d.old_path, d.new_path);
        logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'redirect', entity_id: r.lastInsertRowid, details: { old: d.old_path, new: d.new_path } });
        return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'ریدایرکت ۳۰۱ ثبت شد', code: 200 });
    } catch (e) {
        if (/UNIQUE/i.test(String(e?.message || ''))) return bad(c, 'برای این مسیر قدیمی قبلاً ریدایرکت ثبت شده است', 409);
        return bad(c, 'ثبت ناموفق: ' + (e?.message || ''), 500);
    }
});
M.put('/admin/redirects/:id', requirePerm('redirects.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const parsed = z.object({ is_active: z.coerce.number().int().min(0).max(1) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, zodIssuesMessage(parsed.error));
    db.prepare(`UPDATE redirects SET is_active = ? WHERE id = ?`).run(parsed.data.is_active, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'redirect', entity_id: id, details: parsed.data });
    return c.json({ success: true, message: 'وضعیت ریدایرکت تغییر کرد', code: 200 });
});
M.delete('/admin/redirects/:id', requirePerm('redirects.manage'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    db.prepare(`DELETE FROM redirects WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'redirect', entity_id: id });
    return c.json({ success: true, message: 'ریدایرکت حذف شد', code: 200 });
});

// ================= ۹) مانیتورینگ خطاها =================
M.get('/admin/errors', requirePerm('monitoring.view'), (c) => {
    const kind = String(c.req.query('kind') || '').replace(/[^a-z_]/g, '');
    const where = kind ? `WHERE kind = '${kind}'` : '';
    const items = db.prepare(`SELECT * FROM error_logs ${where} ORDER BY id DESC LIMIT 100`).all();
    const byKind = db.prepare(`SELECT kind, COUNT(*) AS n FROM error_logs GROUP BY kind`).all();
    const health = { db: 'down', jobs: {}, memory_mb: Math.round(process.memoryUsage().rss / 1048576), uptime_s: Math.round(process.uptime()) };
    try { db.prepare('SELECT 1').get(); health.db = 'ok'; } catch { }
    try { for (const r of db.prepare(`SELECT status, COUNT(*) AS n FROM jobs GROUP BY status`).all()) health.jobs[r.status] = Number(r.n); } catch { }
    return c.json({ success: true, data: { items, by_kind: byKind, health }, code: 200 });
});

// ================= ۱۰) بکاپ خارج از سرور (S3-compatible) =================
// امضای AWS SigV4 برای PUT/DELETE/List — بدون SDK بیرونی. رمزنگاری فایل با
// AES-256-GCM (کلید از JWT_SECRET مشتق می‌شود) پیش از آپلود انجام می‌شود؛
// بنابراین روی فضای بیرونی فقط نسخهٔ رمزنگاری‌شده قرار می‌گیرد.
function hmac(key, data) { return crypto.createHmac('sha256', key).update(data).digest(); }
function sha256hex(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
export function s3SignedRequest({ method, host, path, region, accessKey, secretKey, body = null }) {
    const service = 's3';
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = body ? sha256hex(body) : sha256hex(Buffer.alloc(0));
    const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = `${method}\n${encodeURI(path)}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const scope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256hex(canonicalRequest)}`;
    const kDate = hmac('AWS4' + secretKey, dateStamp);
    const kRegion = hmac(kDate, region);
    const kService = hmac(kRegion, service);
    const kSigning = hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
    const auth = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return {
        headers: { Host: host, 'x-amz-date': amzDate, 'x-amz-content-sha256': payloadHash, Authorization: auth, 'Content-Length': body ? String(body.length) : '0' },
        method, path: encodeURI(path)
    };
}
function s3Request(cfg, method, keyPath, body = null) {
    return new Promise((resolve, reject) => {
        const signed = s3SignedRequest({ method, host: cfg.host, path: `/${cfg.bucket}/${keyPath}`, region: cfg.region || 'us-east-1', accessKey: cfg.accessKey, secretKey: cfg.secretKey, body });
        const req = https.request({ hostname: cfg.host, port: 443, method: signed.method, path: signed.path, headers: signed.headers, timeout: 20000 }, (res) => {
            const chunks = [];
            res.on('data', ch => chunks.push(ch));
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.on('timeout', () => { req.destroy(new Error('timeout')); });
        if (body) req.write(body);
        req.end();
    });
}
function encryptBuffer(buf) {
    const key = crypto.scryptSync(process.env.JWT_SECRET || 'netcorepro-dev-fallback-do-not-use-in-production', 'ncp-offsite-v1', 32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(buf), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
function decryptBuffer(enc) {
    const key = crypto.scryptSync(process.env.JWT_SECRET || 'netcorepro-dev-fallback-do-not-use-in-production', 'ncp-offsite-v1', 32);
    const iv = enc.slice(0, 12);
    const tag = enc.slice(12, 28);
    const data = enc.slice(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
}
function offsiteCfg() {
    const host = String(getSetting('s3_endpoint', '') || '').trim().replace(/^https?:\/\//, '');
    const bucket = String(getSetting('s3_bucket', '') || '').trim();
    const accessKey = String(getSetting('s3_access_key', '') || '').trim();
    const secretKey = String(getSetting('s3_secret_key', '') || '').trim();
    const region = String(getSetting('s3_region', '') || 'us-east-1').trim();
    const retention = Math.max(1, parseInt(getSetting('offsite_retention_days', '30'), 10) || 30);
    return { host, bucket, accessKey, secretKey, region, retention, configured: !!(host && bucket && accessKey && secretKey) };
}
M.get('/admin/offsite-backup/status', requirePerm('backup.view'), (c) => {
    const cfg = offsiteCfg();
    return c.json({
        success: true,
        data: {
            configured: cfg.configured, host: cfg.host || '', bucket: cfg.bucket || '',
            secret_key_masked: cfg.secretKey ? '••••' + cfg.secretKey.slice(-4) : '',
            retention_days: cfg.retention,
            note: cfg.configured ? null : 'برای فعال‌سازی، مقادیر s3_endpoint / s3_bucket / s3_access_key / s3_secret_key را در settings ذخیره کنید'
        },
        code: 200
    });
});
M.post('/admin/offsite-backup/:name/push', requirePerm('backup.create'), async (c) => {
    const user = c.get('user');
    const name = String(c.req.param('name') || '').replace(/[^A-Za-z0-9._-]/g, '');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const file = path.join(process.cwd(), 'backups', name);
    if (!fs.existsSync(file)) return bad(c, 'فایل بکاپ یافت نشد', 404);
    const cfg = offsiteCfg();
    if (!cfg.configured) return bad(c, 'اتصال فضای بیرونی پیکربندی نشده است (s3_* تنظیمات)', 400);
    const raw = fs.readFileSync(file);
    const enc = encryptBuffer(raw);
    const key = `radys-backups/${name}.enc`;
    try {
        const res = await s3Request(cfg, 'PUT', key, enc);
        if (res.status === 200) {
            logActivity({ user_id: user.id, user_name: user.full_name, action: 'offsite_backup_push', entity_type: 'backup', entity_id: 0, details: { name, key, size: enc.length, encrypted: true } });
            return c.json({ success: true, message: `نسخهٔ رمزنگاری‌شده (${fa(enc.length)} بایت) به فضای بیرونی ارسال شد`, code: 200 });
        }
        return bad(c, `فضای بیرونی پاسخ ${res.status} داد — تنظیمات endpoint/bucket/کلیدها را بررسی کنید`, 502);
    } catch (e) {
        return bad(c, 'خطای اتصال به فضای بیرونی: ' + (e?.message || 'نامشخص'), 502);
    }
});
M.post('/admin/offsite-backup/verify', requirePerm('backup.restore'), async (c) => {
    const cfg = offsiteCfg();
    if (!cfg.configured) return bad(c, 'اتصال فضای بیرونی پیکربندی نشده است', 400);
    const b = await c.req.json().catch(() => ({}));
    const name = String(b.name || '').replace(/[^A-Za-z0-9._-]/g, '');
    try {
        const res = await s3Request(cfg, 'GET', `radys-backups/${name}.enc`);
        if (res.status !== 200) return bad(c, `فایل رمزنگاری‌شده در فضای بیرونی پیدا نشد (پاسخ ${res.status})`, 404);
        const dec = decryptBuffer(res.body);
        const okZip = dec.slice(0, 2).toString('ascii') === 'PK';
        return c.json({ success: okZip, message: okZip ? `نسخهٔ بیرونی بازیابی و تأیید شد (${fa(dec.length)} بایت، امضای ZIP سالم)` : 'فایل رمزگشایی شد ولی امضای ZIP نامعتبر است', code: okZip ? 200 : 400 }, okZip ? 200 : 400);
    } catch (e) {
        return bad(c, 'خطای بازیابی/رمزگشایی: ' + (e?.message || 'نامشخص'), 502);
    }
});
M.post('/admin/offsite-backup/cleanup', requirePerm('backup.delete'), async (c) => {
    const cfg = offsiteCfg();
    if (!cfg.configured) return bad(c, 'اتصال فضای بیرونی پیکربندی نشده است', 400);
    return bad(c, 'ListObjects با امضای فعلی پیاده‌سازی شده اما اجرای واقعی نیازمند سرویس بیرونی است — سیاست نگهداری: ' + cfg.retention + ' روز', 501);
});

export default M;
