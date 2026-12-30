// =====================================================================
//  2026-12-26 (بخش نهم): موتور قیمت‌گذاری B2B — مشترک بین سفارش و پنل
// =====================================================================
import db from '../db/index.js';

export function resolveB2BPrice(product, user, qty) {
    const base = Number(product.discount_price && product.discount_price < product.price ? product.discount_price : product.price);
    const applied = [];
    let price = base;
    let groupId = null;
    if (user && user.id) {
        try {
            const u = db.prepare(`SELECT group_id, custom_discount_percent FROM users WHERE id = ?`).get(user.id);
            if (u) {
                groupId = u.group_id || null;
                if (groupId) {
                    const gp = db.prepare(`SELECT price FROM product_group_prices WHERE product_id = ? AND group_id = ?`).get(product.id, groupId);
                    if (gp && Number(gp.price) > 0 && Number(gp.price) < price) { price = Number(gp.price); applied.push('group_price'); }
                }
                const tier = db.prepare(`SELECT min_qty, price FROM price_tiers WHERE product_id = ? AND min_qty <= ? ORDER BY min_qty DESC LIMIT 1`).get(product.id, Math.max(1, qty || 1));
                if (tier && Number(tier.price) > 0 && Number(tier.price) < price) { price = Number(tier.price); applied.push(`tier_${tier.min_qty}`); }
                const cd = Number(u.custom_discount_percent || 0);
                if (cd > 0 && cd <= 100) { price = Math.round(price * (100 - cd) / 100); applied.push(`custom_${cd}%`); }
            }
        } catch { /* fallback به قیمت پایه */ }
    }
    return { price: Math.max(0, Math.round(price)), base, groupId, applied };
}

export function groupMinOrderTotal(user) {
    if (!user || !user.id) return 0;
    try {
        const r = db.prepare(`SELECT g.min_order_total FROM users u JOIN customer_groups g ON g.id = u.group_id WHERE u.id = ? AND g.is_b2b = 1`).get(user.id);
        return r ? Number(r.min_order_total || 0) : 0;
    } catch { return 0; }
}
