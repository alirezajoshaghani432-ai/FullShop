// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش هشتم): علاقه‌مندی‌ها + مقایسه محصولات
//  - علاقه‌مندی: واقعی و ماندگار در دیتابیس (پس از خروج/ورود حفظ می‌شود)،
//    ضدتکرار با ایندکس یکتا، کنترل موجودی در نمایش، جداسازی کامل هر مشتری.
//  - مقایسه: انتخاب چند محصول (سقف ۴)، جدول مشخصات واقعی از specs ثبت‌شدهٔ
//    هر محصول (هیچ مشخصات ساختگی ساخته نمی‌شود)، گروه‌بندی بر اساس دسته.
// =====================================================================
import { Hono } from 'hono';
import db from '../db/index.js';
import { authRequired } from '../middleware/auth.js';
import { catVisSql } from '../utils/catvis.js';

const W = new Hono();

function productCard(p) {
    return {
        id: p.id, name: p.name, slug: p.slug, price: p.price, discount_price: p.discount_price,
        stock: p.stock, image: p.image, status: p.status, category_id: p.category_id,
        category_name: p.category_name || null, specs: (() => { try { return JSON.parse(p.specs || '{}'); } catch { return {}; } })()
    };
}

// ---------- علاقه‌مندی‌ها (پنل حساب کاربری) ----------
W.get('/account/wishlist', authRequired, (c) => {
    const user = c.get('user');
    const items = db.prepare(`
        SELECT w.id AS wishlist_id, w.created_at AS added_at, p.*
        FROM wishlists w JOIN products p ON p.id = w.product_id
        WHERE w.user_id = ? AND p.status = 'active'${catVisSql('p.category_id')}
        ORDER BY w.id DESC LIMIT 200`).all(user.id);
    return c.json({
        success: true,
        data: {
            items: items.map(p => ({ ...productCard(p), wishlist_id: p.wishlist_id, added_at: p.added_at, in_stock: Number(p.stock) > 0 }))
        },
        code: 200
    });
});

W.post('/account/wishlist/:productId', authRequired, (c) => {
    const user = c.get('user');
    const pid = parseInt(c.req.param('productId') || '0', 10);
    const p = db.prepare(`SELECT id, name, stock FROM products WHERE id = ? AND status = 'active'${catVisSql('category_id')}`).get(pid);
    if (!p) return c.json({ success: false, message: 'محصول یافت نشد یا فعال نیست', code: 404 }, 404);
    try {
        db.prepare(`INSERT INTO wishlists (user_id, product_id) VALUES (?, ?)`).run(user.id, pid);
    }
    catch (e) {
        if (/UNIQUE/i.test(String(e?.message || '')))
            return c.json({ success: true, data: { duplicate: true, in_stock: Number(p.stock) > 0 }, message: 'این محصول قبلاً به علاقه‌مندی‌ها اضافه شده است', code: 200 });
        return c.json({ success: false, message: 'خطا در ثبت علاقه‌مندی', code: 500 }, 500);
    }
    return c.json({ success: true, data: { in_stock: Number(p.stock) > 0 }, message: 'به علاقه‌مندی‌ها اضافه شد', code: 200 });
});

W.delete('/account/wishlist/:productId', authRequired, (c) => {
    const user = c.get('user');
    const pid = parseInt(c.req.param('productId') || '0', 10);
    const r = db.prepare(`DELETE FROM wishlists WHERE user_id = ? AND product_id = ?`).run(user.id, pid);
    if (Number(r.changes) === 0) return c.json({ success: false, message: 'این محصول در فهرست علاقه‌مندی‌های شما نیست', code: 404 }, 404);
    return c.json({ success: true, message: 'از علاقه‌مندی‌ها حذف شد', code: 200 });
});

export default W;
