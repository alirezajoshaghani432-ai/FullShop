// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش هفتم): تحلیل رفتار کاربران
//  - جمع‌آوری رویداد به‌صورت ناشناس و تجمیعی (بدون اطلاعات شخصی):
//    visit / product_view / add_to_cart / checkout_start / order_complete / js_error
//  - UTM فقط از URL کمپین‌ها، ذخیره در سشن و الصاق به سفارش
//  - GA4 و Clarity فقط با تنظیمات اختیاری ادمین تزریق می‌شوند (پیش‌فرض: خاموش)
//  - فروشگاه هیچ وابستگی عملکردی به سرویس بیرونی ندارد (اسکریپت‌ها فقط ردیاب)
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';

const A = new Hono();
const TYPES = ['visit', 'product_view', 'add_to_cart', 'checkout_start', 'order_complete', 'js_error'];

const collectSchema = z.object({
    type: z.enum(['visit', 'product_view', 'add_to_cart', 'checkout_start', 'order_complete', 'js_error']),
    session_id: z.string().trim().max(64, 'شناسه سشن نامعتبر است').optional().or(z.literal('')),
    product_id: z.coerce.number().int().positive().optional().nullable(),
    path: z.string().trim().max(500).optional().or(z.literal('')),
    utm_source: z.string().trim().max(190).optional().or(z.literal('')),
    utm_medium: z.string().trim().max(190).optional().or(z.literal('')),
    utm_campaign: z.string().trim().max(190).optional().or(z.literal(''))
});

// جمع‌آوری رویداد — عمومی، بدون احراز هویت، بدون PII
A.post('/analytics/collect', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const parsed = collectSchema.safeParse(body);
    if (!parsed.success) return c.json({ success: false, message: 'رویداد نامعتبر است', code: 400 }, 400);
    const d = parsed.data;
    try {
        db.prepare(`INSERT INTO analytics_events (session_id, type, product_id, path, utm_source, utm_medium, utm_campaign) VALUES (?, ?, ?, ?, ?, ?, ?)`)
            .run(d.session_id || null, d.type, d.product_id || null, d.path || null, d.utm_source || null, d.utm_medium || null, d.utm_campaign || null);
    } catch (e) { /* تحلیل هرگز نباید مسیر اصلی را بشکند */ }
    return c.json({ success: true, code: 200 });
});

// گزارش تحلیلی ادمین
A.get('/admin/analytics/overview', requirePerm('reports.view'), (c) => {
    const from = (c.req.query('from') || '').match(/^\d{4}-\d{2}-\d{2}$/) ? c.req.query('from') : null;
    const to = (c.req.query('to') || '').match(/^\d{4}-\d{2}-\d{2}$/) ? c.req.query('to') : null;
    const args = [];
    let w = ` 1=1`;
    if (from) { w += ` AND datetime(created_at, '-3 hours', '-30 minutes') >= datetime(?, '-3 hours', '-30 minutes')`; args.push(from); }
    if (to) { w += ` AND datetime(created_at, '-3 hours', '-30 minutes') < datetime(?, '-3 hours', '-30 minutes', '+1 day')`; args.push(to); }
    const counts = {};
    for (const r of db.prepare(`SELECT type, COUNT(*) AS n, COUNT(DISTINCT session_id) AS sessions FROM analytics_events WHERE${w} GROUP BY type`).all(...args))
        counts[r.type] = { events: Number(r.n), sessions: Number(r.sessions) };
    // نرخ تبدیل: سفارش‌های ثبت‌شده (غیرلغوشده) در بازه نسبت به سشن‌های بازدید
    const oArgs = [];
    let ow = ` status != 'cancelled'`;
    if (from) { ow += ` AND datetime(created_at, '-3 hours', '-30 minutes') >= datetime(?, '-3 hours', '-30 minutes')`; oArgs.push(from); }
    if (to) { ow += ` AND datetime(created_at, '-3 hours', '-30 minutes') < datetime(?, '-3 hours', '-30 minutes', '+1 day')`; oArgs.push(to); }
    const ordersInRange = db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE${ow}`).get(...oArgs).n;
    const visitSessions = (counts.visit && counts.visit.sessions) || 0;
    const conversion = visitSessions ? Math.round(ordersInRange * 10000 / visitSessions) / 100 : null;
    // پربازدیدترین محصولات
    const topViewed = db.prepare(`
        SELECT p.id, p.name, p.views, COUNT(a.id) AS tracked_views
        FROM analytics_events a LEFT JOIN products p ON p.id = a.product_id
        WHERE a.type = 'product_view' AND p.id IS NOT NULL AND${w.replace(/created_at/g, 'a.created_at').replace('1=1 AND', '')}
        GROUP BY a.product_id ORDER BY tracked_views DESC LIMIT 10`).all(...args);
    // سبد رهاشده: سشن‌هایی که به سبد اضافه کردند ولی سفارش را کامل نکردند
    const abandoned = db.prepare(`
        SELECT COUNT(*) AS n FROM (
            SELECT DISTINCT session_id FROM analytics_events WHERE type = 'add_to_cart' AND session_id IS NOT NULL AND session_id != '' AND${w.replace(/created_at/g, 'a.created_at').replace('1=1 AND', '')}
            EXCEPT
            SELECT DISTINCT session_id FROM analytics_events WHERE type = 'order_complete' AND session_id IS NOT NULL AND session_id != '' AND${w.replace(/created_at/g, 'a.created_at').replace('1=1 AND', '')}
        )`).get(...args).n;
    // منابع ورود (UTM)
    const utm = db.prepare(`SELECT COALESCE(utm_source, 'مستقیم') AS source, COUNT(DISTINCT session_id) AS sessions, COUNT(*) AS events FROM analytics_events WHERE${w} GROUP BY utm_source ORDER BY sessions DESC LIMIT 10`).all(...args);
    // خطاهای فرانت‌اند (بدون محتوای پیام — فقط تعداد به تفکیک مسیر)
    const jsErrors = db.prepare(`SELECT path, COUNT(*) AS n FROM analytics_events WHERE type = 'js_error' AND${w.replace(/created_at/g, 'a.created_at').replace('1=1 AND', '')} GROUP BY path ORDER BY n DESC LIMIT 10`).all(...args);
    return c.json({
        success: true,
        data: {
            counts, orders_in_range: ordersInRange, conversion_rate_percent: conversion,
            top_viewed: topViewed, abandoned_carts: abandoned, utm_sources: utm, js_errors: jsErrors,
            settings: { ga4: String(db.prepare(`SELECT value FROM settings WHERE key='ga4_measurement_id'`).get()?.value || ''), clarity: String(db.prepare(`SELECT value FROM settings WHERE key='clarity_project_id'`).get()?.value || '') }
        },
        code: 200
    });
});

export default A;
