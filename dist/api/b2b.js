// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش نهم): قیمت‌گذاری عمده و B2B
//  - گروه‌های مشتری عمده/سازمانی + قیمت اختصاصی گروه + قیمت پلکانی تعدادی
//  - RFQ (استعلام قیمت): ثبت توسط مشتری/مهمان، پاسخ مدیر با قیمت و شرایط
//  - قیمت نهایی همیشه سمت سرور resolve می‌شود (resolveB2BPrice) — هیچ
//    قیمتی که از مرورگر بیاید اعتماد نمی‌شود؛ قیمت محصولات عادی بدون
//    گروه/پلکانی دست‌نخورده می‌ماند.
//  - اولویت اعمال: قیمت گروه و قیمت پلکانی — مشتری بهترین قیمت مجاز را
//    می‌گیرد (min)؛ سپس تخفیف اختصاصی مشتری روی آن اعمال می‌شود.
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { authOptional, authRequired } from '../middleware/auth.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, zodIssuesMessage } from '../utils/helpers.js';
import { pushNotification } from './admin-ops.js';
import { resolveB2BPrice } from '../utils/b2b-pricing.js';
export { resolveB2BPrice };

const B = new Hono();
const fa = (n) => { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch { return String(n); } };


// ================= Admin: گروه‌ها =================
const groupSchema = z.object({
    name: z.string().trim().min(2, 'نام گروه الزامی است').max(190),
    code: z.string().trim().max(64).optional().or(z.literal('')),
    discount_percent: z.coerce.number().min(0).max(100).optional(),
    is_b2b: z.coerce.number().int().min(0).max(1).optional(),
    min_order_total: z.coerce.number().int().min(0).max(999999999999).optional(),
    notes: z.string().trim().max(1000).optional().or(z.literal(''))
});

B.get('/admin/b2b/groups', requirePerm('b2b.manage'), (c) => {
    const items = db.prepare(`
        SELECT g.*, (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS members
        FROM customer_groups g ORDER BY g.id DESC`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});

B.post('/admin/b2b/groups', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const parsed = groupSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const r = db.prepare(`INSERT INTO customer_groups (name, code, discount_percent, is_b2b, min_order_total, notes) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(d.name, d.code || null, d.discount_percent ?? 0, d.is_b2b ?? 0, d.min_order_total ?? 0, d.notes || '');
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'customer_group', entity_id: r.lastInsertRowid, details: { name: d.name } });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'گروه مشتری ایجاد شد', code: 200 });
});

B.put('/admin/b2b/groups/:id', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const parsed = groupSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const g = db.prepare(`SELECT id FROM customer_groups WHERE id = ?`).get(id);
    if (!g) return c.json({ success: false, message: 'گروه یافت نشد', code: 404 }, 404);
    db.prepare(`UPDATE customer_groups SET name = ?, code = ?, discount_percent = ?, is_b2b = ?, min_order_total = ?, notes = ? WHERE id = ?`)
        .run(d.name, d.code || null, d.discount_percent ?? 0, d.is_b2b ?? 0, d.min_order_total ?? 0, d.notes || '', id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'customer_group', entity_id: id });
    return c.json({ success: true, message: 'گروه به‌روزرسانی شد', code: 200 });
});

B.delete('/admin/b2b/groups/:id', requirePerm('b2b.manage'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const g = db.prepare(`SELECT id, name FROM customer_groups WHERE id = ?`).get(id);
    if (!g) return c.json({ success: false, message: 'گروه یافت نشد', code: 404 }, 404);
    const members = db.prepare(`SELECT COUNT(*) AS n FROM users WHERE group_id = ?`).get(id).n;
    if (members > 0) return c.json({ success: false, message: `این گروه ${members} عضو دارد؛ ابتدا اعضا را منتقل یا خارج کنید`, code: 400 }, 400);
    db.prepare(`DELETE FROM product_group_prices WHERE group_id = ?`).run(id);
    db.prepare(`DELETE FROM customer_groups WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'customer_group', entity_id: id, details: { name: g.name } });
    return c.json({ success: true, message: 'گروه حذف شد', code: 200 });
});

// ================= Admin: قیمت گروه و پلکانی =================
B.get('/admin/b2b/pricing/:productId', requirePerm('b2b.manage'), (c) => {
    const pid = parseInt(c.req.param('productId') || '0');
    const p = db.prepare(`SELECT id, name, price, discount_price FROM products WHERE id = ?`).get(pid);
    if (!p) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    const groupPrices = db.prepare(`
        SELECT pgp.*, g.name AS group_name FROM product_group_prices pgp JOIN customer_groups g ON g.id = pgp.group_id
        WHERE pgp.product_id = ? ORDER BY g.name`).all(pid);
    const tiers = db.prepare(`SELECT * FROM price_tiers WHERE product_id = ? ORDER BY min_qty ASC`).all(pid);
    return c.json({ success: true, data: { product: { id: p.id, name: p.name, price: p.price, discount_price: p.discount_price }, group_prices: groupPrices, tiers }, code: 200 });
});

const priceSchema = z.object({
    group_id: z.coerce.number().int().positive(),
    price: z.coerce.number().int('قیمت باید عدد صحیح باشد').min(0, 'قیمت نمی‌تواند منفی باشد').max(999999999999)
});
B.put('/admin/b2b/pricing/:productId/group', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const pid = parseInt(c.req.param('productId') || '0');
    const parsed = priceSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (!db.prepare(`SELECT id FROM products WHERE id = ?`).get(pid)) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    if (!db.prepare(`SELECT id FROM customer_groups WHERE id = ?`).get(d.group_id)) return c.json({ success: false, message: 'گروه یافت نشد', code: 404 }, 404);
    db.prepare(`INSERT INTO product_group_prices (product_id, group_id, price) VALUES (?, ?, ?)
        ON CONFLICT (product_id, group_id) DO UPDATE SET price = excluded.price`).run(pid, d.group_id, d.price);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'product_group_price', entity_id: pid, details: { group_id: d.group_id, price: d.price } });
    return c.json({ success: true, message: 'قیمت گروه ثبت شد', code: 200 });
});

const tierSchema = z.object({
    min_qty: z.coerce.number().int('حداقل تعداد باید عدد صحیح باشد').min(2, 'پلهٔ قیمت باید حداقل ۲ عدد باشد').max(1000000),
    price: z.coerce.number().int().min(0).max(999999999999)
});
B.put('/admin/b2b/pricing/:productId/tier', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const pid = parseInt(c.req.param('productId') || '0');
    const parsed = tierSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const p = db.prepare(`SELECT price, discount_price FROM products WHERE id = ?`).get(pid);
    if (!p) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    const base = Number(p.discount_price && p.discount_price < p.price ? p.discount_price : p.price);
    if (d.price >= base) return c.json({ success: false, message: `قیمت پلکانی باید کمتر از قیمت پایه (${fa(base)} تومان) باشد`, code: 400 }, 400);
    db.prepare(`INSERT INTO price_tiers (product_id, min_qty, price) VALUES (?, ?, ?)
        ON CONFLICT (product_id, min_qty) DO UPDATE SET price = excluded.price`).run(pid, d.min_qty, d.price);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'price_tier', entity_id: pid, details: { min_qty: d.min_qty, price: d.price } });
    return c.json({ success: true, message: 'پلهٔ قیمت ثبت شد', code: 200 });
});

B.delete('/admin/b2b/pricing/:productId/tier/:minQty', requirePerm('b2b.manage'), (c) => {
    const pid = parseInt(c.req.param('productId') || '0');
    const minQty = parseInt(c.req.param('minQty') || '0');
    db.prepare(`DELETE FROM price_tiers WHERE product_id = ? AND min_qty = ?`).run(pid, minQty);
    return c.json({ success: true, message: 'پلهٔ قیمت حذف شد', code: 200 });
});

// انتقال عضو به گروه (مدیریت عضویت مشتریان عمده)
B.put('/admin/b2b/members', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const parsed = z.object({
        user_id: z.coerce.number().int().positive(),
        group_id: z.coerce.number().int().min(0).nullable()
    }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const u = db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'customer'`).get(d.user_id);
    if (!u) return c.json({ success: false, message: 'مشتری یافت نشد', code: 404 }, 404);
    if (d.group_id && !db.prepare(`SELECT id FROM customer_groups WHERE id = ?`).get(d.group_id))
        return c.json({ success: false, message: 'گروه یافت نشد', code: 404 }, 404);
    db.prepare(`UPDATE users SET group_id = ? WHERE id = ?`).run(d.group_id || null, d.user_id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'customer_group_member', entity_id: d.user_id, details: { group_id: d.group_id } });
    return c.json({ success: true, message: 'عضویت گروه مشتری به‌روزرسانی شد', code: 200 });
});

// ================= Admin: درخواست‌های استعلام (RFQ) =================
B.get('/admin/b2b/rfq', requirePerm('b2b.manage'), (c) => {
    const status = String(c.req.query('status') || '').replace(/[^a-z_]/g, '');
    const where = status ? `WHERE r.status = '${status}'` : '';
    const items = db.prepare(`
        SELECT r.*, u.full_name AS user_name, u.email AS user_email
        FROM rfq_requests r LEFT JOIN users u ON u.id = r.user_id
        ${where} ORDER BY r.id DESC LIMIT 200`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});

const rfqAnswerSchema = z.object({
    status: z.enum(['new', 'answered', 'closed', 'rejected']),
    admin_answer: z.string().trim().max(5000, 'پاسخ بیش از حد طولانی است').optional().or(z.literal('')),
    quoted_total: z.coerce.number().int().min(0).max(999999999999).optional()
});
B.put('/admin/b2b/rfq/:id', requirePerm('b2b.manage'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const parsed = rfqAnswerSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const r = db.prepare(`SELECT * FROM rfq_requests WHERE id = ?`).get(id);
    if (!r) return c.json({ success: false, message: 'درخواست یافت نشد', code: 404 }, 404);
    const d = parsed.data;
    db.prepare(`UPDATE rfq_requests SET status = ?, admin_answer = COALESCE(NULLIF(?, ''), admin_answer), quoted_total = COALESCE(?, quoted_total), answered_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(d.status, d.admin_answer || '', d.quoted_total ?? null, user.full_name || user.email, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update_status', entity_type: 'rfq_request', entity_id: id, details: { status: d.status, quoted_total: d.quoted_total ?? null } });
    return c.json({ success: true, message: 'پاسخ استعلام ثبت شد', code: 200 });
});

// ================= مشتری/مهمان: ثبت استعلام =================
const rfqSchema = z.object({
    contact_name: z.string().trim().min(2, 'نام تماس‌گیرنده الزامی است').max(190),
    contact_phone: z.string().trim().min(10, 'شماره تماس معتبر نیست').max(32, 'شماره تماس معتبر نیست'),
    company: z.string().trim().max(190, 'نام شرکت بیش از حد طولانی است').optional().or(z.literal('')),
    note: z.string().trim().max(2000).optional().or(z.literal('')),
    items: z.array(z.object({
        product_id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive().max(1000000),
        note: z.string().trim().max(500).optional().or(z.literal(''))
    })).min(1, 'حداقل یک کالا را وارد کنید').max(50)
});
B.post('/rfq', authOptional, async (c) => {
    const user = c.get('user');
    const parsed = rfqSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const validItems = [];
    for (const it of d.items) {
        const p = db.prepare(`SELECT id, name FROM products WHERE id = ? AND status = 'active'`).get(it.product_id);
        if (!p) return c.json({ success: false, message: `محصول با شناسه ${it.product_id} یافت نشد`, code: 400 }, 400);
        validItems.push({ product_id: p.id, name: p.name, quantity: it.quantity, note: it.note || '' });
    }
    const r = db.prepare(`INSERT INTO rfq_requests (user_id, contact_name, contact_phone, company, items, note, status) VALUES (?, ?, ?, ?, ?, ?, 'new')`)
        .run(user?.id || null, d.contact_name, d.contact_phone, d.company || '', JSON.stringify(validItems), d.note || '');
    logActivity({ user_id: user?.id || null, user_name: d.contact_name, action: 'create', entity_type: 'rfq_request', entity_id: r.lastInsertRowid, details: { items: validItems.length }, ip_address: c.req.header('x-forwarded-for') || 'local' });
    pushNotification('rfq_new', 'استعلام قیمت جدید', `${d.contact_name} (${d.contact_phone}) — ${validItems.length} قلم`, 'rfq_request', r.lastInsertRowid);
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'درخواست استعلام شما ثبت شد؛ کارشناسان فروش با شما تماس می‌گیرند', code: 200 });
});

B.get('/account/rfq', authRequired, (c) => {
    const user = c.get('user');
    const items = db.prepare(`SELECT * FROM rfq_requests WHERE user_id = ? ORDER BY id DESC LIMIT 100`).all(user.id);
    for (const r of items) { try { r.items = JSON.parse(r.items || '[]'); } catch { r.items = []; } }
    return c.json({ success: true, data: { items }, code: 200 });
});

export default B;
