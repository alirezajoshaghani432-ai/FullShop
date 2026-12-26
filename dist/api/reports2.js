// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش پنجم): موتور گزارش‌گیری و تحلیل فروش
//  مسیر: /api/admin/reports2  (گیت سکشن: reports + مجوز reports.view)
//  قوانین محاسبات (طبق درخواست مالک):
//   ۱) سفارش‌های لغوشده هرگز «فروش موفق» محسوب نمی‌شوند.
//   ۲) وضعیت سفارش و پرداخت واقعیِ دیتابیس ملاک است (هم جریان ثبت‌شده و هم
//      جریان پرداخت‌شده جداگانه گزارش می‌شود).
//   ۳) هر سفارش فقط یک‌بار می‌شمارد (تجمیع SQL روی id یکتا — نه «۲۰۰ سفارش آخر»).
//   ۴) منطقهٔ زمانی همهٔ گزارش‌ها: تهران (+03:30) روی created_at دیتابیس.
//   ۵) سود ناخالص فقط وقتی محاسبه می‌شود که برای «همهٔ» اقلام دوره، هزینهٔ
//      خرید (products.cost_price) ثبت شده باشد؛ در غیر این صورت null — هیچ
//      عددی جعل نمی‌شود.
// =====================================================================
import { Hono } from 'hono';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';

const R = new Hono();
const TZ = '+03:30';
const PAID_OK = `status != 'cancelled'`;           // فروش ثبت‌شده (غیرلغوشده)
const PAID_STRICT = `status != 'cancelled' AND payment_status = 'paid'`; // فروش وصول‌شده

// SQLite modifier برای تبدیل ساعت تهران به UTC = -3:30
const TO_UTC = `'-3 hours', '-30 minutes'`; // دو modifier جداگانه — یک رشتهٔ ترکیبی در SQLite نامعتبر است و NULL برمی‌گرداند

function safeRange(c) {
    const from = (c.req.query('from') || '').match(/^\d{4}-\d{2}-\d{2}$/) ? c.req.query('from') : null;
    const to = (c.req.query('to') || '').match(/^\d{4}-\d{2}-\d{2}$/) ? c.req.query('to') : null;
    return { from, to };
}
function shiftDate(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
}

function kpis(from, to) {
    const has = !!(from || to);
    const args = [];
    let ow = '';
    if (from) { ow += ` AND datetime(created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { ow += ` AND datetime(created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    // فروش ثبت‌شده (غیرلغوشده) و فروش وصول‌شده — بدون شمارش دوباره
    const sales = has
        ? db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(subtotal),0) AS subtotal, COALESCE(SUM(discount_amount),0) AS discount, COALESCE(SUM(shipping_cost),0) AS shipping, COALESCE(SUM(tax),0) AS tax FROM orders WHERE status != 'cancelled'${ow}`).get(...args)
        : db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(subtotal),0) AS subtotal, COALESCE(SUM(discount_amount),0) AS discount, COALESCE(SUM(shipping_cost),0) AS shipping, COALESCE(SUM(tax),0) AS tax FROM orders WHERE status != 'cancelled'`).get();
    const paid = has
        ? db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE status != 'cancelled' AND payment_status = 'paid'${ow}`).get(...args)
        : db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue FROM orders WHERE status != 'cancelled' AND payment_status = 'paid'`).get();
    // مشتریان جدید / تکراری
    const newCustomers = has
        ? db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'customer'${ow}`).get(...args).n
        : db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'customer'`).get().n;
    const repeat = has
        ? db.prepare(`SELECT COUNT(*) AS n FROM (SELECT user_id FROM orders WHERE status != 'cancelled' AND user_id IS NOT NULL${ow} GROUP BY user_id HAVING COUNT(*) >= 2)`).get(...args).n
        : db.prepare(`SELECT COUNT(*) AS n FROM (SELECT user_id FROM orders WHERE status != 'cancelled' AND user_id IS NOT NULL GROUP BY user_id HAVING COUNT(*) >= 2)`).get().n;
    // مرجوعی‌ها
    const returns = has
        ? db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(refund_amount),0) AS amount FROM return_requests r WHERE r.status NOT IN ('cancelled','rejected')${ow.replace(/datetime\(created_at/g, 'datetime(r.created_at')}`).get(...args)
        : db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(refund_amount),0) AS amount FROM return_requests WHERE status NOT IN ('cancelled','rejected')`).get();
    // هزینه‌های ثبت‌شده (جدول expenses بر اساس spent_at)
    const expenses = has
        ? db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM expenses WHERE 1=1${ow.replace(/datetime\(created_at/g, 'datetime(spent_at')}`).get(...args).t
        : db.prepare(`SELECT COALESCE(SUM(amount),0) AS t FROM expenses`).get().t;
    // سود ناخالص — فقط اگر برای همهٔ اقلامِ دوره هزینهٔ خرید موجود است (قانون صداقت)
    let grossProfit = null;
    let netProfit = null;
    if (has) {
        const missing = db.prepare(`SELECT COUNT(*) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled'${ow.replace(/datetime\(created_at/g, 'datetime(o.created_at')} AND (p.cost_price IS NULL OR oi.product_id IS NULL)`).get(...args).n;
        if (missing === 0) {
            grossProfit = db.prepare(`SELECT COALESCE(SUM((oi.unit_price - COALESCE(p.cost_price,0)) * oi.quantity),0) AS gp FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.status != 'cancelled'${ow.replace(/datetime\(created_at/g, 'datetime(o.created_at')}`).get(...args).gp;
            netProfit = Math.round(grossProfit - expenses - Number(returns.amount || 0));
        }
    }
    const aov = sales.orders ? Math.round(sales.revenue / sales.orders) : 0;
    return {
        orders: Number(sales.orders), revenue: Number(sales.revenue), subtotal: Number(sales.subtotal),
        discount: Number(sales.discount), shipping: Number(sales.shipping), tax: Number(sales.tax), aov,
        paid_orders: Number(paid.orders), paid_revenue: Number(paid.revenue),
        new_customers: Number(newCustomers), repeat_customers: Number(repeat),
        returns_count: Number(returns.n), returns_amount: Number(returns.amount),
        expenses_total: Number(expenses), gross_profit: grossProfit, net_profit: netProfit
    };
}

const GRAN_FMT = {
    daily: `%Y-%m-%d`, weekly: `%Y-W%W`, monthly: `%Y-%m`, yearly: `%Y`
};
function series(from, to, gran) {
    const fmt = GRAN_FMT[gran] || GRAN_FMT.daily;
    const args = [];
    let where = ` WHERE status != 'cancelled'`;
    if (from) { where += ` AND datetime(created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { where += ` AND datetime(created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    const rows = db.prepare(`
        SELECT strftime('${fmt}', datetime(created_at, ${TO_UTC})) AS bucket,
               COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(tax),0) AS tax
        FROM orders${where} GROUP BY bucket ORDER BY bucket ASC`).all(...args);
    return rows;
}

R.get('/reports2/sales', requirePerm('reports.view'), (c) => {
    const { from, to } = safeRange(c);
    const gran = ['daily', 'weekly', 'monthly', 'yearly'].includes(c.req.query('granularity')) ? c.req.query('granularity') : 'daily';
    const k = kpis(from, to);
    let prev = null;
    if (from && to) {
        const days = Math.max(1, Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400e3) + 1);
        const pFrom = shiftDate(from, days), pTo = shiftDate(to, days);
        prev = { from: pFrom, to: pTo, kpis: kpis(pFrom, pTo) };
    }
    // تفکیک وضعیت سفارش‌ها
    const args = [];
    let w = '';
    if (from) { w += ` AND datetime(created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { w += ` AND datetime(created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    const byStatus = db.prepare(`SELECT status, COUNT(*) AS n, COALESCE(SUM(total),0) AS amount FROM orders WHERE 1=1${w} GROUP BY status`).all(...args);
    const byPayment = db.prepare(`SELECT payment_status, COUNT(*) AS n, COALESCE(SUM(total),0) AS amount FROM orders WHERE 1=1${w} GROUP BY payment_status`).all(...args);
    return c.json({
        success: true,
        data: {
            range: { from: from || 'همه', to: to || 'همه', granularity: gran, timezone: 'Asia/Tehran (+03:30)' },
            kpis: k,
            previous_period: prev,
            series: series(from, to, gran),
            orders_by_status: byStatus,
            orders_by_payment: byPayment
        },
        code: 200
    });
});

R.get('/reports2/products', requirePerm('reports.view'), (c) => {
    const { from, to } = safeRange(c);
    const args = [];
    let w = ` o.status != 'cancelled'`;
    if (from) { w += ` AND datetime(o.created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { w += ` AND datetime(o.created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    const top = db.prepare(`
        SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue, COUNT(DISTINCT o.id) AS orders
        FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${w}
        GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 20`).all(...args);
    const low = db.prepare(`
        SELECT p.id, p.name, p.stock, COALESCE(s.qty, 0) AS sold_qty, COALESCE(s.revenue, 0) AS revenue
        FROM products p LEFT JOIN (
            SELECT oi.product_id, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue
            FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${w}
            GROUP BY oi.product_id
        ) s ON s.product_id = p.id
        WHERE p.status = 'active' ORDER BY s.revenue ASC, p.id ASC LIMIT 20`).all(...args);
    const outOfStock = db.prepare(`SELECT id, name, stock FROM products WHERE status = 'active' AND stock <= 0 ORDER BY name LIMIT 50`).all();
    // عملکرد دسته‌بندی‌ها
    const cats = db.prepare(`
        SELECT COALESCE(c.name, 'بدون دسته') AS category, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue
        FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
        WHERE ${w} GROUP BY c.id ORDER BY revenue DESC`).all(...args);
    const brands = db.prepare(`
        SELECT COALESCE(b.name, 'بدون برند') AS brand, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue
        FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN brands b ON b.id = p.brand_id
        WHERE ${w} GROUP BY b.id ORDER BY revenue DESC`).all(...args);
    return c.json({ success: true, data: { top_products: top, low_products: low, out_of_stock: outOfStock, categories: cats, brands }, code: 200 });
});

R.get('/reports2/returns', requirePerm('reports.view'), (c) => {
    const { from, to } = safeRange(c);
    const args = [];
    let w = ` 1=1`;
    if (from) { w += ` AND datetime(r.created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { w += ` AND datetime(r.created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    const byStatus = db.prepare(`SELECT r.status, COUNT(*) AS n, COALESCE(SUM(r.refund_amount),0) AS amount FROM return_requests r WHERE${w} GROUP BY r.status`).all(...args);
    const top = db.prepare(`
        SELECT ri.product_name, SUM(ri.quantity) AS qty, SUM(ri.unit_price * ri.quantity) AS amount
        FROM return_items ri JOIN return_requests r ON r.id = ri.return_id WHERE${w}
        GROUP BY ri.product_id ORDER BY qty DESC LIMIT 10`).all(...args);
    return c.json({ success: true, data: { by_status: byStatus, top_returned: top }, code: 200 });
});

R.get('/reports2/export.csv', requirePerm('reports.view', 'export.csv'), (c) => {
    const type = String(c.req.query('type') || 'sales');
    const { from, to } = safeRange(c);
    const gran = ['daily', 'weekly', 'monthly', 'yearly'].includes(c.req.query('granularity')) ? c.req.query('granularity') : 'daily';
    const csvEsc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    let rows = [];
    let header = [];
    if (type === 'products') {
        const d = reportProducts(from, to);
        header = ['محصول', 'شناسه', 'تعداد فروش', 'درآمد (تومان)', 'تعداد سفارش'];
        rows = d.top.map(x => [x.product_name, x.product_id, x.qty, x.revenue, x.orders]);
    } else if (type === 'categories') {
        const d = reportProducts(from, to);
        header = ['دسته‌بندی', 'تعداد فروش', 'درآمد (تومان)'];
        rows = d.categories.map(x => [x.category, x.qty, x.revenue]);
    } else if (type === 'returns') {
        const d = reportReturns(from, to);
        header = ['وضعیت', 'تعداد', 'مبلغ (تومان)'];
        rows = d.by_status.map(x => [x.status, x.n, x.amount]);
    } else {
        const k = kpis(from, to);
        header = ['بازه', 'دوره', 'تعداد سفارش', 'درآمد (تومان)', 'میانگین سبد', 'سفارش وصول‌شده', 'درآمد وصول‌شده', 'تخفیف', 'مالیات', 'هزینه ارسال', 'مشتری جدید', 'مشتری تکراری', 'مرجوعی', 'مبلغ مرجوعی', 'هزینه ثبت‌شده', 'سود ناخالص', 'سود خالص'];
        const per = series(from, to, gran);
        rows = per.map(x => [gran === 'daily' ? 'روزانه' : gran, x.bucket, x.orders, x.revenue, x.orders ? Math.round(x.revenue / x.orders) : 0, '', '', '', x.tax, '', '', '', '', '', '', '', '']);
        rows.unshift(['کل', `${from || 'همه'} تا ${to || 'همه'}`, k.orders, k.revenue, k.aov, k.paid_orders, k.paid_revenue, k.discount, k.tax, k.shipping, k.new_customers, k.repeat_customers, k.returns_count, k.returns_amount, k.expenses_total, k.gross_profit ?? 'نیاز به ثبت هزینه خرید', k.net_profit ?? 'نیاز به ثبت هزینه خرید']);
    }
    const BOM = '\uFEFF';
    const csv = BOM + [header.map(csvEsc).join(','), ...rows.map(r => r.map(csvEsc).join(','))].join('\r\n');
    return new Response(csv, { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="radys-report-${type}-${Date.now()}.csv"` } });
});

function reportProducts(from, to) {
    const args = [];
    let w = ` o.status != 'cancelled'`;
    if (from) { w += ` AND datetime(o.created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { w += ` AND datetime(o.created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    return {
        top: db.prepare(`SELECT oi.product_id, oi.product_name, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue, COUNT(DISTINCT o.id) AS orders FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE ${w} GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 100`).all(...args),
        categories: db.prepare(`SELECT COALESCE(c.name,'بدون دسته') AS category, SUM(oi.quantity) AS qty, SUM(oi.total) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id WHERE ${w} GROUP BY c.id ORDER BY revenue DESC`).all(...args)
    };
}
function reportReturns(from, to) {
    const args = [];
    let w = ` 1=1`;
    if (from) { w += ` AND datetime(r.created_at, ${TO_UTC}) >= datetime(?, ${TO_UTC})`; args.push(from); }
    if (to) { w += ` AND datetime(r.created_at, ${TO_UTC}) < datetime(?, ${TO_UTC}, '+1 day')`; args.push(to); }
    return { by_status: db.prepare(`SELECT r.status, COUNT(*) AS n, COALESCE(SUM(r.refund_amount),0) AS amount FROM return_requests r WHERE${w} GROUP BY r.status`).all(...args) };
}

export default R;
