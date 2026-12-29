/**
 * =====================================================================
 *  admin-shipping (2026-12-24) — مدیریت روش‌های ارسال فروشگاه
 * =====================================================================
 *  Mount روی /api/admin در server.js. نقاط:
 *    GET    /admin/shipping-methods        فهرست همهٔ روش‌ها (فعال و غیرفعال)
 *    POST   /admin/shipping-methods        تعریف روش جدید
 *    PUT    /admin/shipping-methods/:id    ویرایش (نام/هزینه/توضیح/فعال/ترتیب)
 *    DELETE /admin/shipping-methods/:id    حذف روش
 *
 *  روش‌های تعریف‌شده فقط برای سفارش‌های «جدید» استفاده می‌شوند؛ هزینهٔ
 *  سفارش‌های قبلی به‌صورت snapshot داخل خود سفارش ذخیره شده و حذف یا
 *  تغییر قیمت یک روش، هیچ سفارش قبلی را تغییر نمی‌دهد.
 *
 *  کنترل دسترسی: adminRoleRequired (نقش‌ها از middleware/auth.js)
 *  اعتبارسنجی با zod (سمت سرور) و ثبت فعالیت در activity_logs.
 * =====================================================================
 */
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity } from '../utils/helpers.js';

const shippingApi = new Hono();

const methodSchema = z.object({
    name: z.string().trim().min(1, 'نام روش ارسال لازم است').max(190, 'نام بیش از حد طولانی است'),
    description: z.string().trim().max(500, 'توضیحات بیش از حد طولانی است (حداکثر ۵۰۰ کاراکتر)').optional().or(z.literal('')),
    cost: z.coerce.number().int('هزینه باید عدد صحیح باشد').min(0, 'هزینه نمی‌تواند منفی باشد').max(100000000000, 'هزینه بیش از حد مجاز است'),
    is_active: z.coerce.number().int().min(0).max(1).default(1),
    sort_order: z.coerce.number().int().min(0).max(100000).default(0)
});

shippingApi.get('/shipping-methods', requirePerm('shipping.manage'), (c) => {
    const items = db.prepare(`SELECT * FROM shipping_methods ORDER BY sort_order ASC, id ASC`).all();
    return c.json({ success: true, data: { items }, code: 200 });
});

shippingApi.post('/shipping-methods', requirePerm('shipping.manage'), async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = methodSchema.safeParse(raw);
    if (!parsed.success) {
        return c.json({ success: false, message: parsed.error.issues[0].message, code: 400 }, 400);
    }
    const d = parsed.data;
    const user = c.get('user');
    const r = db.prepare(`INSERT INTO shipping_methods (name, description, cost, is_active, sort_order) VALUES (?, ?, ?, ?, ?)`)
        .run(d.name, d.description || null, d.cost, d.is_active ? 1 : 0, d.sort_order || 0);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'shipping_method', entity_id: Number(r.lastInsertRowid), details: { name: d.name, cost: d.cost }, ip_address: c.req.header('x-forwarded-for') || 'local' });
    const row = db.prepare(`SELECT * FROM shipping_methods WHERE id = ?`).get(Number(r.lastInsertRowid));
    return c.json({ success: true, data: row, message: 'روش ارسال ایجاد شد', code: 200 });
});

shippingApi.put('/shipping-methods/:id', requirePerm('shipping.manage'), async (c) => {
    const id = parseInt(c.req.param('id') || '0');
    const existing = db.prepare(`SELECT * FROM shipping_methods WHERE id = ?`).get(id);
    if (!existing) return c.json({ success: false, message: 'روش ارسال یافت نشد', code: 404 }, 404);
    const raw = await c.req.json().catch(() => ({}));
    const parsed = methodSchema.safeParse(raw);
    if (!parsed.success) {
        return c.json({ success: false, message: parsed.error.issues[0].message, code: 400 }, 400);
    }
    const d = parsed.data;
    const user = c.get('user');
    db.prepare(`UPDATE shipping_methods SET name = ?, description = ?, cost = ?, is_active = ?, sort_order = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(d.name, d.description || null, d.cost, d.is_active ? 1 : 0, d.sort_order || 0, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'shipping_method', entity_id: id, details: { name: d.name, cost: d.cost, is_active: d.is_active }, ip_address: c.req.header('x-forwarded-for') || 'local' });
    const row = db.prepare(`SELECT * FROM shipping_methods WHERE id = ?`).get(id);
    return c.json({ success: true, data: row, message: 'روش ارسال به‌روزرسانی شد', code: 200 });
});

shippingApi.delete('/shipping-methods/:id', requirePerm('shipping.manage'), (c) => {
    const id = parseInt(c.req.param('id') || '0');
    const existing = db.prepare(`SELECT * FROM shipping_methods WHERE id = ?`).get(id);
    if (!existing) return c.json({ success: false, message: 'روش ارسال یافت نشد', code: 404 }, 404);
    const user = c.get('user');
    db.prepare(`DELETE FROM shipping_methods WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'shipping_method', entity_id: id, details: { name: existing.name }, ip_address: c.req.header('x-forwarded-for') || 'local' });
    // سفارش‌های قبلی متصل به این روش دست‌نخورده می‌مانند (snapshot در خود سفارش)
    return c.json({ success: true, data: { id }, message: 'روش ارسال حذف شد — سفارش‌های قبلی بدون تغییر باقی می‌مانند', code: 200 });
});

export default shippingApi;
