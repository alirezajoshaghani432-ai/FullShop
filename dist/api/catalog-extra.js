// =====================================================================
//  2026-12-26 (مأموریت — بخش یازدهم/۲ و ۳): واریانت محصولات و باندل
//  واریانت: رنگ/مدل/حافظه و هر مشخصهٔ دیگر (JSON آزاد) با قیمت و موجودی
//  مستقل — اطلاعات محصولات موجود دست‌نخورده می‌ماند (جدول جداگانه).
//  باندل: بستهٔ ترکیبی با قیمت خودش؛ موجودی در لحظهٔ سفارش از «اجزا» چک و
//  کسر می‌شود (ضد فروش بیش از موجودی واقعی، داخل تراکنش).
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, zodIssuesMessage } from '../utils/helpers.js';
import { catVisSql } from '../utils/catvis.js';

const C = new Hono();

// ================= واریانت‌ها =================
function variantRow(v) {
    let attrs = {};
    try { attrs = JSON.parse(v.attributes || '{}'); } catch { }
    return { ...v, attributes: attrs, label: Object.entries(attrs).map(([k, x]) => `${k}: ${x}`).join(' — '), effective_price: Number(v.discount_price && v.discount_price < v.price ? v.discount_price : v.price) };
}

// عمومی: واریانت‌های یک محصول فعال
C.get('/products/:id/variants', (c) => {
    const pid = parseInt(c.req.param('id') || '0');
    const p = db.prepare(`SELECT id FROM products WHERE id = ? AND status = 'active'`).get(pid);
    if (!p) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    const items = db.prepare(`SELECT * FROM product_variants WHERE product_id = ? AND is_active = 1 ORDER BY id ASC`).all(pid).map(variantRow);
    return c.json({ success: true, data: { items }, code: 200 });
});

// ادمین: همهٔ واریانت‌ها (شامل غیرفعال)
C.get('/admin/variants/:productId', requirePerm('products.write'), (c) => {
    const pid = parseInt(c.req.param('productId') || '0');
    const p = db.prepare(`SELECT id, name FROM products WHERE id = ?`).get(pid);
    if (!p) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    const items = db.prepare(`SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC`).all(pid).map(variantRow);
    return c.json({ success: true, data: { product: { id: p.id, name: p.name }, items }, code: 200 });
});

const variantSchema = z.object({
    attributes: z.record(z.string().trim().max(190), z.string().trim().max(190)).refine(x => Object.keys(x).length > 0, 'حداقل یک مشخصه (مثل رنگ) الزامی است'),
    sku: z.string().trim().max(190).optional().or(z.literal('')),
    price: z.coerce.number().int('قیمت باید عدد صحیح باشد').min(0).max(999999999999),
    discount_price: z.coerce.number().int().min(0).max(999999999999).optional().nullable(),
    stock: z.coerce.number().int().min(0, 'موجودی نمی‌تواند منفی باشد').max(1000000),
    image: z.string().trim().max(500).optional().or(z.literal('')),
    is_active: z.coerce.number().int().min(0).max(1).optional()
});

C.post('/admin/variants/:productId', requirePerm('products.write'), async (c) => {
    const user = c.get('user');
    const pid = parseInt(c.req.param('productId') || '0');
    if (!db.prepare(`SELECT id FROM products WHERE id = ?`).get(pid)) return c.json({ success: false, message: 'محصول یافت نشد', code: 404 }, 404);
    const parsed = variantSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (d.discount_price && d.discount_price >= d.price) return c.json({ success: false, message: 'قیمت با تخفیف باید کمتر از قیمت اصلی باشد', code: 400 }, 400);
    const r = db.prepare(`INSERT INTO product_variants (product_id, sku, attributes, price, discount_price, stock, image, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(pid, d.sku || null, JSON.stringify(d.attributes), d.price, d.discount_price ?? null, d.stock, d.image || '', d.is_active ?? 1);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'product_variant', entity_id: r.lastInsertRowid, details: { product_id: pid } });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'واریانت ایجاد شد', code: 200 });
});

C.put('/admin/variants/:id', requirePerm('products.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const v = db.prepare(`SELECT * FROM product_variants WHERE id = ?`).get(id);
    if (!v) return c.json({ success: false, message: 'واریانت یافت نشد', code: 404 }, 404);
    const parsed = variantSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (d.discount_price && d.discount_price >= d.price) return c.json({ success: false, message: 'قیمت با تخفیف باید کمتر از قیمت اصلی باشد', code: 400 }, 400);
    db.prepare(`UPDATE product_variants SET sku = ?, attributes = ?, price = ?, discount_price = ?, stock = ?, image = ?, is_active = ? WHERE id = ?`)
        .run(d.sku || null, JSON.stringify(d.attributes), d.price, d.discount_price ?? null, d.stock, d.image || '', d.is_active ?? 1, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'product_variant', entity_id: id });
    return c.json({ success: true, message: 'واریانت به‌روزرسانی شد', code: 200 });
});

C.delete('/admin/variants/:id', requirePerm('products.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const r = db.prepare(`DELETE FROM product_variants WHERE id = ?`).run(id);
    if (Number(r.changes) === 0) return c.json({ success: false, message: 'واریانت یافت نشد', code: 404 }, 404);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'product_variant', entity_id: id });
    return c.json({ success: true, message: 'واریانت حذف شد (سفارش‌های قبلی با snapshot خودشان باقی می‌مانند)', code: 200 });
});

// ================= باندل‌ها =================
C.get('/bundles', (c) => {
    const rows = db.prepare(`
        SELECT b.*, (SELECT COUNT(*) FROM bundle_items bi WHERE bi.bundle_id = b.id) AS components_count
        FROM bundles b WHERE b.is_active = 1 ORDER BY b.id DESC LIMIT 50`).all();
    return c.json({ success: true, data: { items: rows }, code: 200 });
});

C.get('/bundles/:id', (c) => {
    const id = parseInt(c.req.param('id') || '0');
    const b = db.prepare(`SELECT * FROM bundles WHERE id = ? AND is_active = 1`).get(id);
    if (!b) return c.json({ success: false, message: 'باندل یافت نشد', code: 404 }, 404);
    const items = db.prepare(`
        SELECT bi.*, p.name AS product_name, p.stock AS product_stock, p.image AS product_image
        FROM bundle_items bi LEFT JOIN products p ON p.id = bi.product_id WHERE bi.bundle_id = ?`).all(id);
    // موجودی قابل فروش باندل = کمترین (موجودی جزء ÷ تعداد در باندل)
    let sellable = null;
    for (const it of items) {
        if (!it.product_id) { sellable = 0; continue; }
        const per = Math.floor(Number(it.product_stock || 0) / Math.max(1, Number(it.quantity || 1)));
        sellable = sellable === null ? per : Math.min(sellable, per);
    }
    return c.json({ success: true, data: { bundle: b, items, sellable: sellable ?? 0 }, code: 200 });
});

C.get('/admin/bundles', requirePerm('products.write'), (c) => {
    const rows = db.prepare(`
        SELECT b.*, (SELECT COUNT(*) FROM bundle_items bi WHERE bi.bundle_id = b.id) AS components_count
        FROM bundles b ORDER BY b.id DESC LIMIT 100`).all();
    return c.json({ success: true, data: { items: rows }, code: 200 });
});

const bundleSchema = z.object({
    title: z.string().trim().min(2, 'عنوان باندل الزامی است').max(190),
    description: z.string().trim().max(1000).optional().or(z.literal('')),
    image: z.string().trim().max(500).optional().or(z.literal('')),
    price: z.coerce.number().int('قیمت باید عدد صحیح باشد').min(0).max(999999999999),
    is_active: z.coerce.number().int().min(0).max(1).optional(),
    items: z.array(z.object({
        product_id: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().min(1, 'تعداد جزء حداقل ۱ است').max(1000)
    })).min(1, 'حداقل یک جزء برای باندل الزامی است').max(20, 'حداکثر ۲۰ جزء')
});

C.post('/admin/bundles', requirePerm('products.write'), async (c) => {
    const user = c.get('user');
    const parsed = bundleSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    for (const it of d.items) {
        if (!db.prepare(`SELECT id FROM products WHERE id = ?`).get(it.product_id))
            return c.json({ success: false, message: `محصول با شناسه ${it.product_id} یافت نشد`, code: 400 }, 400);
    }
    const slug = 'bundle-' + Date.now().toString(36);
    const tx = db.transaction(() => {
        const r = db.prepare(`INSERT INTO bundles (title, slug, description, image, price, is_active) VALUES (?, ?, ?, ?, ?, ?)`)
            .run(d.title, slug, d.description || '', d.image || '', d.price, d.is_active ?? 1);
        const bid = r.lastInsertRowid;
        const ins = db.prepare(`INSERT INTO bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, ?)`);
        for (const it of d.items) ins.run(bid, it.product_id, it.quantity);
        return bid;
    });
    const bid = tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'bundle', entity_id: bid, details: { title: d.title, price: d.price, items: d.items.length } });
    return c.json({ success: true, data: { id: bid }, message: 'باندل ایجاد شد', code: 200 });
});

C.put('/admin/bundles/:id', requirePerm('products.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const b = db.prepare(`SELECT id FROM bundles WHERE id = ?`).get(id);
    if (!b) return c.json({ success: false, message: 'باندل یافت نشد', code: 404 }, 404);
    const parsed = bundleSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const tx = db.transaction(() => {
        db.prepare(`UPDATE bundles SET title = ?, description = ?, image = ?, price = ?, is_active = ? WHERE id = ?`)
            .run(d.title, d.description || '', d.image || '', d.price, d.is_active ?? 1, id);
        db.prepare(`DELETE FROM bundle_items WHERE bundle_id = ?`).run(id);
        const ins = db.prepare(`INSERT INTO bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, ?)`);
        for (const it of d.items) ins.run(id, it.product_id, it.quantity);
    });
    tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'bundle', entity_id: id });
    return c.json({ success: true, message: 'باندل به‌روزرسانی شد', code: 200 });
});

C.delete('/admin/bundles/:id', requirePerm('products.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const tx = db.transaction(() => {
        db.prepare(`DELETE FROM bundle_items WHERE bundle_id = ?`).run(id);
        db.prepare(`DELETE FROM bundles WHERE id = ?`).run(id);
    });
    tx();
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'bundle', entity_id: id });
    return c.json({ success: true, message: 'باندل حذف شد', code: 200 });
});

export default C;
