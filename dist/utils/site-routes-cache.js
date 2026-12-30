// ===== کش جدول site_routes (2026-12-28) =====
//
// جدول `site_routes` در هر درخواست عمومی خوانده می‌شود (میدلورهای غیرفعال‌سازی
// و سئو در dist/server.js) پس یک کش کوتاه‌مدت لازم است تا هزینهٔ هر درخواست
// صفر بماند. اما مهم‌تر از آن: هر نوشتنِ پنل ادمین باید **فوراً** کش را باطل
// کند تا مدیر بلافاصله اثر تغییرش را ببیند (قبلاً تا ۵ ثانیه تأخیر داشت).
//
// این ماژول عمداً جدا از utils/site-routes.js است: آن فایل هیچ importی از db
// ندارد چون db/index.js خودش آن را import می‌کند (جلوگیری از چرخهٔ ورودی).
import db from '../db/index.js';
import { matchRoute } from './site-routes.js';

let memo = { at: 0, rows: null };

/** همهٔ ردیف‌های site_routes — با ۵ ثانیه کش مگر اینکه invalidate شده باشد. */
export function siteRoutesRows() {
    const now = Date.now();
    if (memo.rows && now - memo.at < 5000)
        return memo.rows;
    try {
        memo.rows = db.prepare(`SELECT * FROM site_routes`).all() || [];
    }
    catch {
        memo.rows = []; // جدول هنوز ساخته نشده (مهاجرت اجرا نشده)
    }
    memo.at = now;
    return memo.rows;
}

/** باطل کردن کش — بلافاصله بعد از هر INSERT/UPDATE/DELETE در پنل ادمین. */
export function invalidateSiteRoutes() {
    memo = { at: 0, rows: null };
}

/**
 * پیدا کردن ردیف مطابق با یک مسیر واقعی.
 * @param {string} pathname مثلاً `/product/cambox-16`
 * @returns {object|null}
 */
export function findSiteRoute(pathname) {
    if (!pathname) return null;
    const rows = siteRoutesRows();
    for (const r of rows) {
        if (matchRoute(r.path, pathname)) return r;
    }
    return null;
}

export { matchRoute };
