/**
 * =====================================================================
 *  discounts (2026-12-12، ارتقای 2026-12-26 — بخش یازدهم/۱ مأموریت)
 *  قوانین کد: percent (٪) | fixed (تومان)، سقف کل استفاده، حداقل مبلغ سبد،
 *  بازه شروع/پایان، فعال/غیرفعال + موارد جدید مأموریت:
 *   - سقف مصرف برای هر مشتری (per_user_limit)
 *   - فقط سفارش اول مشتری (first_order_only)
 *   - محدودیت بر اساس محصول یا دسته‌بندی (restrict_type/restrict_ids —
 *     حداقل یک قلم سبد باید مطابق محدودیت باشد)
 *   - مصرف هم‌زمان-امن: consumeDiscountAtomic داخل تراکنش سفارش اجرا
 *     می‌شود و «دو سفارش هم‌زمان» هرگز نمی‌توانند از ظرفیت بیشتر استفاده کنند.
 *  هیچ تخفیفی «اعتماد به کلاینت» اعمال نمی‌شود — هر بار در سرور اعتبارسنجی
 *  و مبلغ واقعی محاسبه می‌شود.
 * =====================================================================
 */
import db from '../db/index.js';

function normalizeCode(code) {
    return String(code || '').trim().toUpperCase().slice(0, 64);
}

function matchesRestriction(row, items) {
    const type = String(row.restrict_type || 'none');
    if (type === 'none') return { ok: true };
    let ids = [];
    try { ids = JSON.parse(row.restrict_ids || '[]').map(x => Number(x)); } catch { ids = []; }
    if (!ids.length) return { ok: true }; // محدودیت تعریف شده ولی خالی = بدون محدودیت عملی
    const list = items || [];
    if (!list.length) return { ok: false, message: 'این کد فقط برای محصولات مشخص اعمال می‌شود' };
    for (const it of list) {
        if (type === 'products' && ids.includes(Number(it.product_id))) return { ok: true };
        if (type === 'categories') {
            const catId = it.category_id ?? (it.product_id ? db.prepare(`SELECT category_id FROM products WHERE id = ?`).get(it.product_id)?.category_id : null);
            if (catId && ids.includes(Number(catId))) return { ok: true };
        }
    }
    return { ok: false, message: type === 'products' ? 'این کد فقط برای محصولات مشخص‌شده اعمال می‌شود' : 'این کد فقط برای دسته‌بندی‌های مشخص‌شده اعمال می‌شود' };
}

/**
 * اعتبارسنجی کامل یک کد برای مبلغ مشخص.
 * opts: { user_id, items: [{product_id, category_id}] }
 * خروجی: { ok: true, code, id, type, value, amount } یا { ok: false, message }
 */
export function validateDiscountCode(rawCode, subtotal, opts = {}) {
    const code = normalizeCode(rawCode);
    const sub = Math.max(0, Math.round(Number(subtotal) || 0));
    if (!code) return { ok: false, message: 'کد تخفیف را وارد کنید' };
    const row = db.prepare(`SELECT * FROM discount_codes WHERE code = ?`).get(code);
    if (!row) return { ok: false, message: 'کد تخفیف معتبر نیست' };
    if (!row.is_active) return { ok: false, message: 'این کد تخفیف غیرفعال است' };
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    if (row.starts_at && String(row.starts_at) > now) return { ok: false, message: 'این کد هنوز فعال نشده است' };
    if (row.ends_at && String(row.ends_at) < now) return { ok: false, message: 'این کد تخفیف منقضی شده است' };
    if (row.max_uses > 0 && row.used_count >= row.max_uses) return { ok: false, message: 'ظرفیت استفاده از این کد تکمیل شده است' };
    if (sub < (row.min_subtotal || 0)) {
        return { ok: false, message: `حداقل مبلغ سبد برای این کد ${new Intl.NumberFormat('fa-IR').format(row.min_subtotal)} تومان است` };
    }
    // محدودیت محصول/دسته‌بندی
    const rr = matchesRestriction(row, opts.items || []);
    if (!rr.ok) return { ok: false, message: rr.message };
    // محدودیت‌های مشتری‌محور
    const uid = opts.user_id || null;
    if (Number(row.per_user_limit || 0) > 0) {
        if (!uid) return { ok: false, message: 'برای استفاده از این کد ابتدا وارد حساب کاربری شوید' };
        const used = db.prepare(`SELECT COUNT(*) AS n FROM discount_usages WHERE code_id = ? AND user_id = ?`).get(row.id, uid).n;
        if (used >= Number(row.per_user_limit)) return { ok: false, message: `شما ظرفیت استفاده از این کد را تکمیل کرده‌اید (حداکثر ${new Intl.NumberFormat('fa-IR').format(row.per_user_limit)} بار)` };
    }
    if (Number(row.first_order_only || 0) === 1) {
        if (!uid) return { ok: false, message: 'این کد مخصوص اولین سفارش است؛ ابتدا وارد حساب کاربری شوید' };
        const prior = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND status != 'cancelled' AND id != ?`).get(uid, Number(opts.exclude_order_id || 0)).n;
        if (prior > 0) return { ok: false, message: 'این کد فقط برای اولین سفارش مشتری قابل استفاده است' };
    }
    let amount = 0;
    if (row.type === 'percent') {
        amount = Math.round(sub * Math.min(100, Math.max(0, row.value)) / 100);
    } else {
        amount = Math.min(Math.max(0, row.value), sub); // تخفیف ثابت هرگز از مبلغ سبد بیشتر نمی‌شود
    }
    return { ok: true, code: row.code, id: row.id, type: row.type, value: row.value, amount, description: row.description || '' };
}

/** ثبت یک استفاده (سازگاری با مسیرهای قدیمی — غیر تراکنشی؛ مسیر تراکنشی تابع بعدی است) */
export function consumeDiscountCode(code, userId = null, orderId = null, amount = 0) {
    try {
        const row = db.prepare(`SELECT id FROM discount_codes WHERE code = ?`).get(normalizeCode(code));
        if (row) {
            db.prepare(`UPDATE discount_codes SET used_count = used_count + 1 WHERE code = ?`).run(normalizeCode(code));
            if (orderId) db.prepare(`INSERT OR IGNORE INTO discount_usages (code_id, code, user_id, order_id, amount) VALUES (?, ?, ?, ?, ?)`).run(row.id, normalizeCode(code), userId, orderId, amount);
        }
    } catch (e) { /* مصرف نباید ثبت سفارش را بشکند */ }
}

/**
 * مصرف هم‌زمان-امن داخل تراکنش سفارش (2026-12-26):
 * شمارش ظرفیت با UPDATE شرطی — دو سفارش هم‌زمان هرگز از یک ظرفیت گذشته
 * استفاده نمی‌کنند؛ رکورد مصرف با UNIQUE(code_id, order_id) ضد دوباره‌کاری است.
 * خطا با isDiscountRace مشخص می‌شود تا مانند موجودی، پیام 409 مودبانه بدهد.
 */
export function consumeDiscountAtomic(codeId, code, userId, orderId, amount) {
    const row = db.prepare(`SELECT max_uses, used_count FROM discount_codes WHERE id = ?`).get(codeId);
    if (!row) throw makeDiscountRace('کد تخفیف معتبر نیست');
    if (row.max_uses > 0 && row.used_count >= row.max_uses) throw makeDiscountRace('ظرفیت استفاده از این کد در همین لحظه تکمیل شد');
    const r = db.prepare(`UPDATE discount_codes SET used_count = used_count + 1 WHERE id = ? AND (max_uses = 0 OR used_count < max_uses)`).run(codeId);
    if (Number(r.changes) === 0) throw makeDiscountRace('ظرفیت استفاده از این کد در همین لحظه تکمیل شد');
    try {
        db.prepare(`INSERT INTO discount_usages (code_id, code, user_id, order_id, amount) VALUES (?, ?, ?, ?, ?)`)
            .run(codeId, code, userId || null, orderId, amount || 0);
    } catch (e) {
        if (/UNIQUE/i.test(String(e?.message || ''))) throw makeDiscountRace('این کد برای همین سفارش قبلاً مصرف شده است');
        throw e;
    }
}
function makeDiscountRace(msg) {
    const err = new Error(msg);
    err.isDiscountRace = true;
    return err;
}
