// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش چهارم): سیستم مرجوعی کالا
//  - مشتریِ وارد‌شده از پنل حساب کاربری برای سفارشِ «تحویل‌شده» درخواست
//    مرجوعی ثبت می‌کند (انتخاب کالا، تعداد، دلیل، توضیحات + تصویر مدرک).
//  - واجد شرایط بودن سمت سرور کنترل می‌شود: سفارش متعلق به کاربر، وضعیت
//    «delivered»، مهلت مرجوعی (تنظیمات return_window_days، پیش‌فرض ۷ روز از
//    تاریخ تحویل)، عدم درخواست تکراری برای همان کالا، تعداد ≤ مقدار خرید.
//  - مدیر: فهرست، جزئیات، تأیید/رد/نیازمند بررسی/دریافت کالا/تکمیل.
//    موجودی فقط در مرحلهٔ «دریافت کالا» واقعاً برمی‌گردد (ledger انبار).
//  - بازپرداخت مالی فقط در چارچوب زیرساخت موجود (جدول refunds) و با تأیید
//    مالی — هیچ درگاه/فرآیند پرداخت جدیدی در این ماژول نیست.
//  - تاریخچه کامل تغییر وضعیت در return_events + اعلان ایمیلی به مشتری.
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { authRequired } from '../middleware/auth.js';
import { requirePerm } from '../middleware/auth.js';
import { getSetting, logActivity, zodIssuesMessage } from '../utils/helpers.js';
import { saveUploadedImageHybrid } from '../utils/torob.js';
import { pushNotification } from './admin-ops.js';

const returns = new Hono();
const MAX_EVIDENCE_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const OPEN_STATUSES = ['pending', 'reviewing', 'approved', 'received'];

function sniffExt(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf[0] === 0xFF && buf[1] === 0xD8) return { ext: 'jpg', mime: 'image/jpeg' };
    if (buf[0] === 0x89 && buf[1] === 0x50) return { ext: 'png', mime: 'image/png' };
    if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
    return null;
}
const fa = (n) => { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch { return String(n); } };

/** تاریخ تحویل سفارش — از آخرین ردیف تاریخچه وضعیت delivered، وگرنه updated_at */
function deliveredAtOf(order) {
    try {
        const row = db.prepare(`SELECT created_at FROM order_status_history WHERE order_id = ? AND to_status = 'delivered' ORDER BY id DESC LIMIT 1`).get(order.id);
        if (row && row.created_at) return String(row.created_at);
    } catch { /* fall through */ }
    return String(order.updated_at || order.created_at || '');
}
/** آیا سفارش داخل مهلت مرجوعی است؟ */
function withinReturnWindow(order) {
    const days = Math.max(0, parseInt(getSetting('return_window_days', '7'), 10) || 7);
    const d = deliveredAtOf(order);
    const t = Date.parse(d.includes('T') ? d : d.replace(' ', 'T') + 'Z');
    if (Number.isNaN(t)) return { ok: false, message: 'تاریخ تحویل سفارش مشخص نیست' };
    if ((Date.now() - t) > days * 86400e3) return { ok: false, message: `مهلت ${days} روزهٔ درخواست مرجوعی برای این سفارش به پایان رسیده است` };
    return { ok: true, days };
}

// ============ Customer endpoints (پنل حساب کاربری) ============
returns.get('/account/returns', authRequired, (c) => {
    const user = c.get('user');
    const items = db.prepare(`
        SELECT r.*, o.order_number, o.total AS order_total
        FROM return_requests r JOIN orders o ON o.id = r.order_id
        WHERE r.user_id = ? ORDER BY r.id DESC LIMIT 100`).all(user.id);
    for (const r of items) {
        r.items = db.prepare(`SELECT ri.*, p.image AS product_image FROM return_items ri LEFT JOIN products p ON p.id = ri.product_id WHERE ri.return_id = ?`).all(r.id);
        r.events = db.prepare(`SELECT from_status, to_status, note, user_name, created_at FROM return_events WHERE return_id = ? ORDER BY id ASC`).all(r.id);
    }
    return c.json({ success: true, data: { items }, code: 200 });
});

returns.get('/account/returns/:id', authRequired, (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const r = db.prepare(`SELECT r.*, o.order_number FROM return_requests r JOIN orders o ON o.id = r.order_id WHERE r.id = ? AND r.user_id = ?`).get(id, user.id);
    if (!r) return c.json({ success: false, message: 'درخواست مرجوعی یافت نشد', code: 404 }, 404);
    r.items = db.prepare(`SELECT ri.*, p.image AS product_image FROM return_items ri LEFT JOIN products p ON p.id = ri.product_id WHERE ri.return_id = ?`).all(r.id);
    r.events = db.prepare(`SELECT from_status, to_status, note, user_name, created_at FROM return_events WHERE return_id = ? ORDER BY id ASC`).all(r.id);
    return c.json({ success: true, data: r, code: 200 });
});

const createSchema = z.object({
    order_id: z.coerce.number().int().positive(),
    customer_note: z.string().trim().max(2000, 'توضیحات بیش از حد طولانی است (حداکثر ۲۰۰۰ کاراکتر)').optional().or(z.literal('')),
    items: z.array(z.object({
        order_item_id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive().max(10000),
        reason: z.string().trim().min(2, 'دلیل مرجوعی را بنویسید').max(500, 'دلیل بیش از حد طولانی است')
    })).min(1, 'حداقل یک کالا را انتخاب کنید').max(50, 'تعداد اقلام بیش از حد مجاز است')
});

returns.post('/account/returns', authRequired, async (c) => {
    const user = c.get('user');
    let d = null;
    let evidenceUrl = null;
    const ctype = c.req.header('content-type') || '';
    if (ctype.includes('multipart/form-data')) {
        const form = await c.req.parseBody();
        // تصویر مدرک (اختیاری) — فقط JPG/PNG/WebP تا ۵MB با بررسی magic-byte
        const file = form['evidence'];
        if (file && typeof file !== 'string') {
            const buf = Buffer.from(await file.arrayBuffer());
            if (buf.length > MAX_EVIDENCE_BYTES)
                return c.json({ success: false, message: 'حجم تصویر مدرک بیش از ۵ مگابایت است', code: 400 }, 400);
            const sn = sniffExt(buf) || null;
            if (!sn) return c.json({ success: false, message: 'فرمت تصویر مدرک مجاز نیست (فقط JPG، PNG یا WebP)', code: 400 }, 400);
            const fname = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${sn.ext}`;
            saveUploadedImageHybrid(fname, sn.mime, buf);
            evidenceUrl = `/static/uploads/${fname}`;
        }
        const payload = form['payload'];
        if (!payload || typeof payload === 'string') {
            try { d = JSON.parse(String(payload || '{}')); } catch { d = {}; }
        }
        else {
            return c.json({ success: false, message: 'دادهٔ فرم نامعتبر است', code: 400 }, 400);
        }
    }
    else {
        d = await c.req.json().catch(() => ({}));
    }
    const parsed = createSchema.safeParse(d);
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const data = parsed.data;
    // سفارش باید متعلق به همین کاربر و «تحویل‌شده» باشد
    const order = db.prepare(`SELECT * FROM orders WHERE id = ? AND user_id = ?`).get(data.order_id, user.id);
    if (!order) return c.json({ success: false, message: 'سفارش یافت نشد یا متعلق به شما نیست', code: 404 }, 404);
    if (order.status !== 'delivered')
        return c.json({ success: false, message: 'فقط سفارش‌های تحویل‌شده امکان درخواست مرجوعی دارند', code: 400 }, 400);
    const win = withinReturnWindow(order);
    if (!win.ok) return c.json({ success: false, message: win.message, code: 400 }, 400);
    // اعتبارسنجی هر قلم: متعلق به سفارش، تعداد مجاز، عدم درخواست تکراری باز
    let refundTotal = 0;
    const validated = [];
    for (const it of data.items) {
        const oi = db.prepare(`SELECT * FROM order_items WHERE id = ? AND order_id = ?`).get(it.order_item_id, order.id);
        if (!oi) return c.json({ success: false, message: `قلم سفارش ${it.order_item_id} متعلق به این سفارش نیست`, code: 400 }, 400);
        const already = db.prepare(`
            SELECT COALESCE(SUM(ri.quantity), 0) AS q
            FROM return_items ri JOIN return_requests rr ON rr.id = ri.return_id
            WHERE ri.order_item_id = ? AND rr.status IN (${OPEN_STATUSES.map(() => '?').join(',')})`).get(it.order_item_id, ...OPEN_STATUSES).q;
        if (already + it.quantity > oi.quantity)
            return c.json({ success: false, message: `تعداد درخواستی برای «${oi.product_name}» بیش از مقدار قابل مرجوع است (${oi.quantity - already} عدد باقی‌مانده)`, code: 400 }, 400);
        refundTotal += Number(oi.unit_price || 0) * it.quantity;
        validated.push({ oi, quantity: it.quantity, reason: it.reason });
    }
    // درخواست تکراری برای «همان سفارش + همان قلم باز» رد می‌شود (کنترل بالا کافی است)
    const info = db.transaction(() => {
        const ins = db.prepare(`INSERT INTO return_requests (order_id, user_id, status, reason, customer_note, evidence_file) VALUES (?, ?, 'pending', ?, ?, ?)`)
            .run(order.id, user.id, validated[0].reason, data.customer_note || '', evidenceUrl);
        const rid = Number(ins.lastInsertRowid);
        const insItem = db.prepare(`INSERT INTO return_items (return_id, order_item_id, product_id, product_name, quantity, unit_price, reason) VALUES (?, ?, ?, ?, ?, ?, ?)`);
        for (const v of validated)
            insItem.run(rid, v.oi.id, v.oi.product_id, v.oi.product_name, v.quantity, v.oi.unit_price, v.reason);
        db.prepare(`INSERT INTO return_events (return_id, from_status, to_status, note, user_name) VALUES (?, NULL, 'pending', 'ثبت درخواست توسط مشتری', ?)`)
            .run(rid, user.full_name || 'مشتری');
        return rid;
    })();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'return_request', entity_id: info, details: { order_number: order.order_number, items: validated.length }, ip_address: c.req.header('x-forwarded-for') || 'local' });
    pushNotification('return_new', 'درخواست مرجوعی جدید', `سفارش ${order.order_number} — ${validated.length} قلم به مبلغ ${fa(refundTotal)} تومان`, 'return_request', info);
    // اعلان ایمیلی (اگر SMTP فعال باشد — بلاک‌کننده نیست)
    import('../utils/email.js').then(m => m.notifyReturnStatus(order, { id: info, status: 'pending', customer_name: user.full_name, refund_total: refundTotal })).catch(() => { });
    return c.json({ success: true, data: { id: info, refund_estimate: refundTotal }, message: 'درخواست مرجوعی ثبت شد و در پنل مدیریت بررسی می‌شود', code: 200 });
});

// ============ Admin endpoints (پنل مدیریت) ============
const RETURN_STATUS_FA = { pending: 'در انتظار بررسی', reviewing: 'در حال بررسی', approved: 'تأیید شده', rejected: 'رد شده', received: 'کالا دریافت شد', completed: 'تکمیل شد', cancelled: 'لغو شده' };
const TRANSITIONS = {
    pending: ['reviewing', 'approved', 'rejected', 'cancelled'],
    reviewing: ['approved', 'rejected', 'received', 'cancelled'],
    approved: ['received', 'rejected', 'cancelled'],
    received: ['completed', 'rejected'],
    completed: [], rejected: [], cancelled: []
};

returns.get('/admin/returns', requirePerm('returns.manage'), (c) => {
    const status = String(c.req.query('status') || '').trim();
    const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') || '20', 10) || 20));
    const where = status ? `WHERE r.status = '${status.replace(/[^a-z_]/g, '')}'` : '';
    const items = db.prepare(`
        SELECT r.*, o.order_number, o.customer_name, o.customer_phone, o.total AS order_total, u.full_name AS user_name
        FROM return_requests r JOIN orders o ON o.id = r.order_id LEFT JOIN users u ON u.id = r.user_id
        ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`).all(limit, (page - 1) * limit);
    const total = db.prepare(`SELECT COUNT(*) AS t FROM return_requests r ${where}`).get().t;
    const counts = {};
    for (const row of db.prepare(`SELECT status, COUNT(*) AS n FROM return_requests GROUP BY status`).all()) counts[row.status] = Number(row.n);
    return c.json({ success: true, data: { items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), counts }, code: 200 });
});

returns.get('/admin/returns/:id', requirePerm('returns.manage'), (c) => {
    const id = parseInt(c.req.param('id') || '0');
    const r = db.prepare(`
        SELECT r.*, o.order_number, o.customer_name, o.customer_phone, o.total AS order_total, o.shipping_address, u.full_name AS user_name
        FROM return_requests r JOIN orders o ON o.id = r.order_id LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?`).get(id);
    if (!r) return c.json({ success: false, message: 'درخواست یافت نشد', code: 404 }, 404);
    r.items = db.prepare(`SELECT ri.*, oi.quantity AS ordered_quantity FROM return_items ri LEFT JOIN order_items oi ON oi.id = ri.order_item_id WHERE ri.return_id = ?`).all(id);
    r.events = db.prepare(`SELECT * FROM return_events WHERE return_id = ? ORDER BY id ASC`).all(id);
    r.status_fa = RETURN_STATUS_FA[r.status] || r.status;
    return c.json({ success: true, data: r, code: 200 });
});

const statusSchema = z.object({
    status: z.enum(['reviewing', 'approved', 'rejected', 'received', 'completed', 'cancelled']),
    note: z.string().trim().max(500, 'یادداشت بیش از حد طولانی است').optional().or(z.literal('')),
    refund_amount: z.coerce.number().int().min(0).max(999999999999).optional()
});

returns.put('/admin/returns/:id/status', requirePerm('returns.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const parsed = statusSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const { status, note } = parsed.data;
    const r = db.prepare(`SELECT * FROM return_requests WHERE id = ?`).get(id);
    if (!r) return c.json({ success: false, message: 'درخواست مرجوعی یافت نشد', code: 404 }, 404);
    if (!(TRANSITIONS[r.status] || []).includes(status))
        return c.json({ success: false, message: `گذار وضعیت «${RETURN_STATUS_FA[r.status]}» به «${RETURN_STATUS_FA[status]}» مجاز نیست`, code: 400 }, 400);
    const items = db.prepare(`SELECT ri.*, oi.quantity AS ordered_quantity FROM return_items ri LEFT JOIN order_items oi ON oi.id = ri.order_item_id WHERE ri.return_id = ?`).all(id);
    let refundAmount = Number(parsed.data.refund_amount || 0);
    if (!refundAmount) refundAmount = items.reduce((s, it) => s + Number(it.unit_price || 0) * Number(it.quantity || 0), 0);

    const tx = db.transaction(() => {
        // ۱) دریافت کالا → موجودی واقعاً برمی‌گردد (فقط بار اول برای هر قلم)
        if (status === 'received') {
            // هر درخواست فقط یک‌بار موجودی برمی‌گرداند (محافظت در برابر دوباره‌کاری)
            const done = db.prepare(`SELECT COUNT(*) AS n FROM return_items WHERE return_id = ? AND restock_note = 'done'`).get(id).n;
            if (done === 0) {
                const upStock = db.prepare(`UPDATE products SET stock = stock + ? WHERE id = ?`);
                const after = db.prepare(`SELECT stock FROM products WHERE id = ?`);
                const mv = db.prepare(`INSERT INTO stock_movements (product_id, delta, stock_after, reason, ref_type, ref_id, user_name, note) VALUES (?, ?, ?, 'return', 'return_request', ?, ?, 'بازگشت کالای مرجوعی به انبار')`);
                const mark = db.prepare(`UPDATE return_items SET restock_note = 'done' WHERE id = ?`);
                for (const it of items) {
                    if (!it.product_id) continue;
                    upStock.run(it.quantity, it.product_id);
                    const afterQty = Number(after.get(it.product_id)?.stock ?? 0);
                    mv.run(it.product_id, it.quantity, afterQty, id, user.full_name);
                    mark.run(it.id);
                }
            }
        }
        // ۲) تأیید → ثبت درخواست بازپرداخت در زیرساخت مالی موجود (refunds)
        if (status === 'approved') {
            const existing = db.prepare(`SELECT id FROM refunds WHERE order_id = ? AND reason LIKE ?`).get(r.order_id, `مرجوعی #${id}%`);
            if (!existing) {
                db.prepare(`INSERT INTO refunds (order_id, amount, reason, status, requested_by, note) VALUES (?, ?, ?, 'requested', 'customer_return', ?)`)
                    .run(r.order_id, refundAmount, `مرجوعی #${id}`, note || 'بازپرداخت درخواست مرجوعی تأییدشده — نیازمند تأیید مالی');
            }
        }
        db.prepare(`UPDATE return_requests SET status = ?, admin_note = COALESCE(NULLIF(?, ''), admin_note), refund_amount = ?, refund_status = CASE WHEN ? = 'approved' THEN 'requested' WHEN ? = 'completed' THEN 'paid' ELSE refund_status END, handled_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
            .run(status, note || '', refundAmount, status, status, user.full_name || user.email, id);
        db.prepare(`INSERT INTO return_events (return_id, from_status, to_status, note, user_name) VALUES (?, ?, ?, ?, ?)`)
            .run(id, r.status, status, note || '', user.full_name || user.email);
        return refundAmount;
    });
    const amount = tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update_status', entity_type: 'return_request', entity_id: id, details: { from: r.status, to: status, refund_amount: amount } });
    // اعلان ایمیلی به مشتری
    const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(r.order_id);
    import('../utils/email.js').then(m => m.notifyReturnStatus(order || {}, { id, status, customer_name: r.customer_name || order?.customer_name, refund_total: amount, note })).catch(() => { });
    return c.json({ success: true, data: { status, refund_amount: amount }, message: `وضعیت درخواست به «${RETURN_STATUS_FA[status]}» تغییر کرد`, code: 200 });
});

// حذف درخواست — فقط ادمین؛ برای پاک‌سازی موارد آزمایشی/اشتباهی
returns.delete('/admin/returns/:id', requirePerm('returns.manage'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const r = db.prepare(`SELECT * FROM return_requests WHERE id = ?`).get(id);
    if (!r) return c.json({ success: false, message: 'درخواست یافت نشد', code: 404 }, 404);
    if (OPEN_STATUSES.includes(r.status))
        return c.json({ success: false, message: 'ابتدا درخواست را رد یا لغو کنید؛ حذف درخواست باز مجاز نیست', code: 400 }, 400);
    const tx = db.transaction(() => {
        db.prepare(`DELETE FROM return_items WHERE return_id = ?`).run(id);
        db.prepare(`DELETE FROM return_events WHERE return_id = ?`).run(id);
        db.prepare(`DELETE FROM return_requests WHERE id = ?`).run(id);
    });
    tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'return_request', entity_id: id });
    return c.json({ success: true, message: 'درخواست مرجوعی حذف شد', code: 200 });
});

export default returns;
