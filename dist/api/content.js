// Content management API for site_blocks + site_pages
// Public read endpoints + Admin CRUD + SSR helpers exported for view templates.
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { adminRequired, requirePerm } from '../middleware/auth.js';
import { logActivity , zodIssuesMessage } from '../utils/helpers.js';
import { invalidateSiteRoutes } from '../utils/site-routes-cache.js';

const content = new Hono();

// ---------------- Public read endpoints ----------------

// GET /api/content/blocks?page=home&section=features
content.get('/blocks', (c) => {
    const page = c.req.query('page') || '';
    const section = c.req.query('section') || '';
    let sql = `SELECT id, page, section, icon, image, title, description, href, sort_order, is_active
               FROM site_blocks WHERE is_active = 1`;
    const args = [];
    if (page) { sql += ' AND page = ?'; args.push(page); }
    if (section) { sql += ' AND section = ?'; args.push(section); }
    sql += ' ORDER BY sort_order ASC, id ASC';
    const items = db.prepare(sql).all(...args);
    return c.json({ success: true, data: items, code: 200 });
});

// GET /api/content/pages?page=about&section=intro
content.get('/pages', (c) => {
    const page = c.req.query('page') || '';
    const section = c.req.query('section') || '';
    let sql = `SELECT id, page, section, title, subtitle, body, is_active
               FROM site_pages WHERE is_active = 1`;
    const args = [];
    if (page) { sql += ' AND page = ?'; args.push(page); }
    if (section) { sql += ' AND section = ?'; args.push(section); }
    sql += ' ORDER BY page ASC, section ASC';
    const items = db.prepare(sql).all(...args);
    return c.json({ success: true, data: items, code: 200 });
});

// ---------------- Admin: site_blocks CRUD ----------------

content.get('/admin/blocks', adminRequired, (c) => {
    const page = c.req.query('page') || '';
    const section = c.req.query('section') || '';
    let sql = `SELECT * FROM site_blocks WHERE 1=1`;
    const args = [];
    if (page) { sql += ' AND page = ?'; args.push(page); }
    if (section) { sql += ' AND section = ?'; args.push(section); }
    sql += ' ORDER BY page ASC, section ASC, sort_order ASC, id ASC';
    const items = db.prepare(sql).all(...args);
    return c.json({ success: true, data: items, code: 200 });
});

const blockSchema = z.object({
    page: z.string().min(1, 'page الزامی است').max(50, 'نام صفحه حداکثر ۵۰ کاراکتر'),
    section: z.string().min(1, 'section الزامی است').max(50, 'نام بخش حداکثر ۵۰ کاراکتر'),
    icon: z.string().max(190, 'آیکون حداکثر ۱۹۰ کاراکتر').optional().nullable(),
    image: z.string().max(500, 'آدرس تصویر حداکثر ۵۰۰ کاراکتر').optional().nullable(),
    title: z.string().max(255, 'عنوان حداکثر ۲۵۵ کاراکتر').optional().default(''),
    description: z.string().max(60000, 'توضیحات بیش از حد طولانی است').optional().nullable(),
    href: z.string().max(500, 'لینک حداکثر ۵۰۰ کاراکتر').optional().nullable(),
    sort_order: z.coerce.number().int().min(-1000000, 'ترتیب نامعتبر').max(1000000, 'ترتیب نامعتبر').optional().default(0),
    is_active: z.coerce.number().int().min(0).max(1).optional().default(1)
}).refine((d) => Boolean((d.title && d.title.trim()) || (d.image && d.image.trim())), {
    message: 'حداقل عنوان یا تصویر بنر باید وارد شود'
});

content.post('/admin/blocks', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const parsed = blockSchema.safeParse(body);
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const r = db.prepare(`INSERT INTO site_blocks (page, section, icon, image, title, description, href, sort_order, is_active)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.page, d.section, d.icon || null, d.image || null, d.title, d.description || null, d.href || null, d.sort_order, d.is_active);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'create', entity_type: 'site_block', entity_id: r.lastInsertRowid });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'بلوک ایجاد شد', code: 200 });
});

content.put('/admin/blocks/:id', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const body = await c.req.json().catch(() => ({}));
    const parsed = blockSchema.safeParse(body);
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (!db.prepare(`SELECT id FROM site_blocks WHERE id = ?`).get(id))
        return c.json({ success: false, message: 'بلوک یافت نشد', code: 404 }, 404);
    db.prepare(`UPDATE site_blocks
                SET page = ?, section = ?, icon = ?, image = ?, title = ?, description = ?, href = ?,
                    sort_order = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?`)
        .run(d.page, d.section, d.icon || null, d.image || null, d.title, d.description || null, d.href || null, d.sort_order, d.is_active, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'site_block', entity_id: id });
    return c.json({ success: true, message: 'بلوک به‌روزرسانی شد', code: 200 });
});

content.delete('/admin/blocks/:id', requirePerm('content.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    db.prepare(`DELETE FROM site_blocks WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'site_block', entity_id: id });
    return c.json({ success: true, message: 'بلوک حذف شد', code: 200 });
});

// ---------------- Admin: site_pages CRUD (upsert by page+section) ----------------

content.get('/admin/pages', adminRequired, (c) => {
    const items = db.prepare(`SELECT * FROM site_pages ORDER BY page ASC, section ASC`).all();
    return c.json({ success: true, data: items, code: 200 });
});

const pageSchema = z.object({
    page: z.string().min(1, 'page الزامی است').max(50, 'نام صفحه حداکثر ۵۰ کاراکتر'),
    section: z.string().min(1, 'section الزامی است').max(50, 'نام بخش حداکثر ۵۰ کاراکتر'),
    title: z.string().max(255, 'عنوان حداکثر ۲۵۵ کاراکتر').optional().nullable(),
    subtitle: z.string().max(500, 'زیرعنوان حداکثر ۵۰۰ کاراکتر').optional().nullable(),
    body: z.string().optional().nullable(),
    seo_title: z.string().optional().nullable(),
    seo_description: z.string().optional().nullable(),
    seo_keywords: z.string().optional().nullable(),
    is_active: z.coerce.number().int().min(0).max(1).optional().default(1)
});

content.post('/admin/pages', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const parsed = pageSchema.safeParse(body);
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    const r = db.prepare(`INSERT INTO site_pages (page, section, title, subtitle, body, seo_title, seo_description, seo_keywords, is_active)
                          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                          ON CONFLICT(page, section) DO UPDATE SET
                              title = excluded.title,
                              subtitle = excluded.subtitle,
                              body = excluded.body,
                              seo_title = excluded.seo_title,
                              seo_description = excluded.seo_description,
                              seo_keywords = excluded.seo_keywords,
                              is_active = excluded.is_active,
                              updated_at = CURRENT_TIMESTAMP`)
        .run(d.page, d.section, d.title || null, d.subtitle || null, d.body || null, d.seo_title || null, d.seo_description || null, d.seo_keywords || null, d.is_active);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'upsert', entity_type: 'site_page', entity_id: r.lastInsertRowid });
    return c.json({ success: true, data: { id: r.lastInsertRowid }, message: 'صفحه ذخیره شد', code: 200 });
});

content.put('/admin/pages/:id', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const body = await c.req.json().catch(() => ({}));
    const parsed = pageSchema.safeParse(body);
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (!db.prepare(`SELECT id FROM site_pages WHERE id = ?`).get(id))
        return c.json({ success: false, message: 'صفحه یافت نشد', code: 404 }, 404);
    const clash = db.prepare(`SELECT id FROM site_pages WHERE page = ? AND section = ? AND id != ?`).get(d.page, d.section, id);
    if (clash)
        return c.json({ success: false, message: 'برای این صفحه و بخش قبلاً محتوا ثبت شده است', code: 400 }, 400);
    db.prepare(`UPDATE site_pages
                SET page = ?, section = ?, title = ?, subtitle = ?, body = ?,
                    seo_title = ?, seo_description = ?, seo_keywords = ?,
                    is_active = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?`)
        .run(d.page, d.section, d.title || null, d.subtitle || null, d.body || null, d.seo_title || null, d.seo_description || null, d.seo_keywords || null, d.is_active, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'site_page', entity_id: id });
    return c.json({ success: true, message: 'صفحه به‌روزرسانی شد', code: 200 });
});

content.delete('/admin/pages/:id', requirePerm('content.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    db.prepare(`DELETE FROM site_pages WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'delete', entity_type: 'site_page', entity_id: id });
    return c.json({ success: true, message: 'صفحه حذف شد', code: 200 });
});

// ---------------- Admin: site_routes (فهرست و مدیریت همهٔ صفحات سایت) ----------------
// 2026-12-28 — درخواست کارفرما: «هر صفحه‌ای که توی سایت هست می‌خواهم از
// پیشخوان ببینم و مدیریت کنم». جدول site_routes در db/index.js seed شده است.

content.get('/admin/site-routes', adminRequired, (c) => {
    // ترتیب بر اساس id یعنی همان ترتیب فهرست رسمی سایت (اصلی، محتوایی، خرید، …)
    const items = db.prepare(`SELECT * FROM site_routes ORDER BY id ASC`).all();
    return c.json({ success: true, data: items, code: 200 });
});

const siteRouteSchema = z.object({
    seo_title: z.string().max(255, 'عنوان SEO حداکثر ۲۵۵ کاراکتر').optional().nullable(),
    seo_description: z.string().max(500, 'توضیح SEO حداکثر ۵۰۰ کاراکتر').optional().nullable(),
    seo_keywords: z.string().max(500, 'کلمات کلیدی حداکثر ۵۰۰ کاراکتر').optional().nullable(),
    is_active: z.coerce.number().int().min(0).max(1).optional(),
    noindex: z.coerce.number().int().min(0).max(1).optional(),
});

content.put('/admin/site-routes/:id', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const row = db.prepare(`SELECT * FROM site_routes WHERE id = ?`).get(id);
    if (!row)
        return c.json({ success: false, message: 'صفحه یافت نشد', code: 404 }, 404);
    const parsed = siteRouteSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
        return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    // صفحات حیاتی فروشگاه (خانه/سبد/تسویه/ورود) هرگز قابل غیرفعال شدن نیستند.
    if (d.is_active === 0 && row.critical)
        return c.json({ success: false, message: `«${row.label}» صفحهٔ حیاتی فروشگاه است و نمی‌توان آن را غیرفعال کرد`, code: 400 }, 400);
    db.prepare(`UPDATE site_routes
                SET seo_title = ?, seo_description = ?, seo_keywords = ?,
                    is_active = ?, noindex = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?`)
        .run(d.seo_title !== undefined ? d.seo_title : row.seo_title,
             d.seo_description !== undefined ? d.seo_description : row.seo_description,
             d.seo_keywords !== undefined ? d.seo_keywords : row.seo_keywords,
             d.is_active !== undefined ? d.is_active : row.is_active,
             d.noindex !== undefined ? d.noindex : row.noindex,
             id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'site_route', entity_id: id });
    invalidateSiteRoutes(); // اعمال فوری روی سایت عمومی
    return c.json({ success: true, message: 'تنظیمات صفحه ذخیره شد', code: 200 });
});

// روشن/خاموش کردن سریع یک صفحه از فهرست
content.post('/admin/site-routes/:id/toggle', requirePerm('content.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const row = db.prepare(`SELECT * FROM site_routes WHERE id = ?`).get(id);
    if (!row)
        return c.json({ success: false, message: 'صفحه یافت نشد', code: 404 }, 404);
    const next = row.is_active ? 0 : 1;
    if (next === 0 && row.critical)
        return c.json({ success: false, message: `«${row.label}» صفحهٔ حیاتی فروشگاه است و نمی‌توان آن را غیرفعال کرد`, code: 400 }, 400);
    db.prepare(`UPDATE site_routes SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(next, id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: next ? 'enable' : 'disable', entity_type: 'site_route', entity_id: id });
    invalidateSiteRoutes(); // اعمال فوری روی سایت عمومی
    return c.json({ success: true, data: { is_active: next }, message: next ? 'صفحه فعال شد' : 'صفحه غیرفعال شد', code: 200 });
});

// بررسی زنده: همهٔ صفحات ثابت را از خود همین سرور می‌خواند و کد وضعیت را برمی‌گرداند.
// مسیرهای پویا (`/product/:slug`) قابل درخواست مستقیم نیستند و «الگو» گزارش می‌شوند.
content.get('/admin/site-routes/check', adminRequired, async (c) => {
    const origin = new URL(c.req.url).origin;
    const rows = db.prepare(`SELECT id, path, label, kind, is_active FROM site_routes ORDER BY id ASC`).all();
    const out = [];
    const CONCURRENCY = 6;
    for (let i = 0; i < rows.length; i += CONCURRENCY) {
        const chunk = rows.slice(i, i + CONCURRENCY);
        const res = await Promise.all(chunk.map(async (r) => {
            if (r.kind !== 'static') return { id: r.id, path: r.path, status: null, kind: r.kind, note: 'الگوی پویا' };
            try {
                const ctrl = new AbortController();
                const timer = setTimeout(() => ctrl.abort(), 6000);
                const resp = await fetch(origin + r.path, { method: 'GET', redirect: 'manual', signal: ctrl.signal });
                clearTimeout(timer);
                return { id: r.id, path: r.path, status: resp.status, kind: r.kind, note: '' };
            }
            catch (e) {
                return { id: r.id, path: r.path, status: 0, kind: r.kind, note: 'عدم دسترسی' };
            }
        }));
        out.push(...res);
    }
    const bad = out.filter((o) => o.status === 0 || (o.status >= 400));
    return c.json({ success: true, data: out, message: bad.length ? `${bad.length} صفحه مشکل دارد` : 'همه صفحات سالم‌اند', code: 200 });
});

// ---------------- SSR helpers ----------------
// Synchronous helpers used directly from view templates to fetch content blocks/pages.
// Returns [] / null if the tables don't exist yet (graceful on first boot before seed).

export function getBlocks(page, section) {
    try {
        return db.prepare(`SELECT id, page, section, icon, image, title, description, href, sort_order
                           FROM site_blocks
                           WHERE is_active = 1 AND page = ? AND section = ?
                           ORDER BY sort_order ASC, id ASC`).all(page, section);
    } catch (e) {
        return [];
    }
}

// Total number of rows (active or not) for a section — lets views distinguish
// "never configured" (use built-in defaults) from "everything switched off".
export function countBlocks(page, section) {
    try {
        const r = db.prepare('SELECT COUNT(*) AS n FROM site_blocks WHERE page = ? AND section = ?').get(page, section);
        return Number(r && r.n) || 0;
    } catch (e) {
        return 0;
    }
}

export function getPage(page, section) {
    try {
        return db.prepare(`SELECT id, page, section, title, subtitle, body
                           FROM site_pages
                           WHERE is_active = 1 AND page = ? AND section = ?
                           LIMIT 1`).get(page, section) || null;
    } catch (e) {
        return null;
    }
}


// ================= Multiple home pages (voice n9) =================
// Landing "home" pages per product family (e.g. digital, passive) —
// created/edited from the admin dashboard, rendered at /h/:slug.
const homePageSchema = z.object({
    slug: z.string().min(1).max(190).regex(/^[a-z0-9\-]+$/, 'اسلاگ فقط حروف انگلیسی کوچک، عدد و خط تیره'),
    title: z.string().min(1).max(255),
    tagline: z.string().max(500).optional().nullable(),
    hero_image: z.string().max(500).optional().nullable(),
    hero_title: z.string().max(255).optional().nullable(),
    hero_sub: z.string().max(500).optional().nullable(),
    hero_link: z.string().max(500).optional().nullable(),
    category_ids: z.string().optional().nullable(), // CSV of category ids
    brand_ids: z.string().optional().nullable(), // CSV of brand ids
    show_in_nav: z.coerce.number().int().min(0).max(1).optional(),
    sort_order: z.coerce.number().int().min(-1000000, 'ترتیب نامعتبر').max(1000000, 'ترتیب نامعتبر').optional(),
    is_active: z.coerce.number().int().min(0).max(1).optional(),
    seo_title: z.string().max(255).optional().nullable(),
    seo_description: z.string().max(500).optional().nullable(),
});
content.get('/admin/home-pages', adminRequired, (c) => {
    const items = db.prepare(`SELECT * FROM home_pages ORDER BY sort_order ASC, id ASC`).all();
    return c.json({ success: true, data: items, code: 200 });
});
content.post('/admin/home-pages', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const parsed = homePageSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
        return c.json({ success: false, message: parsed.error.issues[0]?.message || 'ورودی نامعتبر', code: 400 }, 400);
    const d = parsed.data;
    const dup = db.prepare(`SELECT id FROM home_pages WHERE slug = ?`).get(d.slug);
    if (dup)
        return c.json({ success: false, message: 'این اسلاگ قبلاً استفاده شده است', code: 400 }, 400);
    const r = db.prepare(`INSERT INTO home_pages (slug, title, tagline, hero_image, hero_title, hero_sub, hero_link, category_ids, brand_ids, show_in_nav, sort_order, is_active, seo_title, seo_description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(d.slug, d.title, d.tagline || null, d.hero_image || null, d.hero_title || null, d.hero_sub || null, d.hero_link || null, d.category_ids || null, d.brand_ids || null, d.show_in_nav ?? 1, d.sort_order ?? 0, d.is_active ?? 1, d.seo_title || null, d.seo_description || null);
    logActivity({ user_id: user?.id, user_name: user?.full_name, action: 'create', entity_type: 'home_page', entity_id: r.lastInsertRowid, details: d.title });
    return c.json({ success: true, message: 'صفحه هوم ایجاد شد', data: { id: r.lastInsertRowid }, code: 201 }, 201);
});
content.put('/admin/home-pages/:id', requirePerm('content.write'), async (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id'));
    const row = db.prepare(`SELECT id FROM home_pages WHERE id = ?`).get(id);
    if (!row)
        return c.json({ success: false, message: 'یافت نشد', code: 404 }, 404);
    const parsed = homePageSchema.partial().safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success)
        return c.json({ success: false, message: parsed.error.issues[0]?.message || 'ورودی نامعتبر', code: 400 }, 400);
    const d = parsed.data;
    if (d.slug) {
        const dup = db.prepare(`SELECT id FROM home_pages WHERE slug = ? AND id != ?`).get(d.slug, id);
        if (dup)
            return c.json({ success: false, message: 'این اسلاگ قبلاً استفاده شده است', code: 400 }, 400);
    }
    const sets = [];
    const args = [];
    for (const [k, v] of Object.entries(d)) {
        sets.push(`${k} = ?`);
        args.push(v === '' ? null : v);
    }
    if (!sets.length)
        return c.json({ success: false, message: 'چیزی برای بروزرسانی نیست', code: 400 }, 400);
    args.push(id);
    db.prepare(`UPDATE home_pages SET ${sets.join(', ')} WHERE id = ?`).run(...args);
    logActivity({ user_id: user?.id, user_name: user?.full_name, action: 'update', entity_type: 'home_page', entity_id: id });
    return c.json({ success: true, message: 'بروزرسانی شد', code: 200 });
});
content.delete('/admin/home-pages/:id', requirePerm('content.write'), (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id'));
    db.prepare(`DELETE FROM home_pages WHERE id = ?`).run(id);
    logActivity({ user_id: user?.id, user_name: user?.full_name, action: 'delete', entity_type: 'home_page', entity_id: id });
    return c.json({ success: true, message: 'حذف شد', code: 200 });
});
// SSR helpers
export function getHomePages(navOnly = false) {
    try {
        return db.prepare(`SELECT * FROM home_pages WHERE is_active = 1 ${navOnly ? 'AND show_in_nav = 1' : ''} ORDER BY sort_order ASC, id ASC`).all();
    }
    catch (e) {
        return [];
    }
}
export function getHomePageBySlug(slug) {
    try {
        return db.prepare(`SELECT * FROM home_pages WHERE slug = ? AND is_active = 1`).get(slug) || null;
    }
    catch (e) {
        return null;
    }
}
export default content;
