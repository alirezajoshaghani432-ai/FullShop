// =====================================================================
//  2026-12-26 (بخش ششم): مدیریت ایمیل/SMTP از پیشخوان
//  مسیر: /api/admin/email  |  صفحه: /admin/email
//  امنیت: رمز SMTP فقط ciphertext؛ در پاسخ API فقط ماسک؛ گارد مجوز
//  settings.write برای تغییر پیکربندی و logs.view برای مشاهدهٔ گزارش.
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import db from '../db/index.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, zodIssuesMessage, setSetting } from '../utils/helpers.js';
import { smtpConfig, smtpMaskedStatus, testSmtp, ensureEmailTemplates } from '../utils/email.js';
import { writeSecretSetting } from '../utils/secure-store.js';

const E = new Hono();
ensureEmailTemplates();

E.get('/email/config', requirePerm('settings.write'), (c) => {
    const cfg = smtpConfig();
    const templates = db.prepare(`SELECT tkey, subject, body_html, is_active, updated_at FROM email_templates ORDER BY tkey`).all();
    const stats = {};
    for (const r of db.prepare(`SELECT status, COUNT(*) AS n FROM email_logs GROUP BY status`).all()) stats[r.status] = Number(r.n);
    return c.json({
        success: true,
        data: {
            config: { host: cfg.host, port: cfg.port, user: cfg.user, secure: cfg.secureSetting, from_email: cfg.fromEmail, from_name: cfg.fromName, enabled: cfg.enabled },
            password_status: smtpMaskedStatus(),
            templates,
            stats
        },
        code: 200
    });
});

const cfgSchema = z.object({
    host: z.string().trim().max(190, 'آدرس سرور بیش از حد طولانی است').optional().or(z.literal('')),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    user: z.string().trim().max(190).optional().or(z.literal('')),
    pass: z.string().max(190).optional().or(z.literal('')),
    secure: z.enum(['tls', 'ssl', 'none']).optional(),
    from_email: z.string().trim().email('ایمیل فرستنده معتبر نیست').max(190).optional().or(z.literal('')),
    from_name: z.string().trim().max(190).optional().or(z.literal('')),
    enabled: z.string().optional()
});

E.put('/email/config', requirePerm('settings.write'), async (c) => {
    const user = c.get('user');
    const parsed = cfgSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const d = parsed.data;
    if (d.host !== undefined) setSetting('smtp_host', d.host);
    if (d.port !== undefined) setSetting('smtp_port', String(d.port));
    if (d.user !== undefined) setSetting('smtp_user', d.user);
    if (d.pass !== undefined && !d.pass.includes('••')) {
        // رمز خالی = حذف رمز ذخیره‌شده
        if (!d.pass.trim()) setSetting('smtp_pass', '');
        else writeSecretSetting(setSetting, 'smtp_pass', d.pass);
    }
    if (d.secure !== undefined) setSetting('smtp_secure', d.secure);
    if (d.from_email !== undefined) setSetting('smtp_from_email', d.from_email);
    if (d.from_name !== undefined) setSetting('smtp_from_name', d.from_name);
    if (d.enabled !== undefined) setSetting('email_enabled', d.enabled === 'فعال' ? 'فعال' : 'غیرفعال');
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'settings', details: { area: 'smtp', keys: Object.keys(d) } });
    return c.json({ success: true, message: 'تنظیمات SMTP ذخیره شد', code: 200 });
});

E.post('/email/test', requirePerm('settings.write'), async (c) => {
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const to = String(body.to || '').trim();
    if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to))
        return c.json({ success: false, message: 'ایمیل مقصد معتبر نیست', code: 400 }, 400);
    const r = await testSmtp(to || user.email || '');
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'smtp_test', entity_type: 'settings', details: { ok: r.ok, message: r.message.slice(0, 200) } });
    return c.json({ success: r.ok, message: r.message, code: r.ok ? 200 : 502 }, r.ok ? 200 : 502);
});

const tplSchema = z.object({
    subject: z.string().trim().min(2, 'موضوع قالب الزامی است').max(490),
    body_html: z.string().trim().min(10, 'متن قالب الزامی است').max(50000, 'متن قالب بیش از حد طولانی است'),
    is_active: z.coerce.number().int().min(0).max(1).optional()
});
E.put('/email/templates/:key', requirePerm('settings.write'), async (c) => {
    const user = c.get('user');
    const key = String(c.req.param('key') || '');
    const parsed = tplSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const existing = db.prepare(`SELECT tkey FROM email_templates WHERE tkey = ?`).get(key);
    if (!existing) return c.json({ success: false, message: 'قالب یافت نشد', code: 404 }, 404);
    const d = parsed.data;
    db.prepare(`UPDATE email_templates SET subject = ?, body_html = ?, is_active = COALESCE(?, is_active), updated_at = CURRENT_TIMESTAMP WHERE tkey = ?`)
        .run(d.subject, d.body_html, d.is_active ?? null, key);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'update', entity_type: 'email_template', entity_id: 0, details: { key } });
    return c.json({ success: true, message: `قالب «${key}» به‌روزرسانی شد`, code: 200 });
});

E.get('/email/logs', requirePerm('settings.write', 'logs.view'), (c) => {
    const limit = Math.min(200, Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50));
    const items = db.prepare(`SELECT id, to_email, subject, template, status, error, message_key, created_at, sent_at FROM email_logs ORDER BY id DESC LIMIT ?`).all(limit);
    return c.json({ success: true, data: { items }, code: 200 });
});

const newsSchema = z.object({
    subject: z.string().trim().min(2, 'موضوع الزامی است').max(190),
    content: z.string().trim().min(5, 'متن خبرنامه الزامی است').max(20000, 'متن بیش از حد طولانی است')
});
E.post('/email/newsletter', requirePerm('newsletter.manage'), async (c) => {
    const user = c.get('user');
    const parsed = newsSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const { queueNewsletter } = await import('../utils/email.js');
    const r = queueNewsletter(parsed.data.subject, parsed.data.content);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'newsletter_send', entity_type: 'newsletter', details: { queued: r.queued, total: r.total } });
    return c.json({ success: true, data: r, message: `${r.queued} ایمیل از ${r.total} مشترکِ دارای رضایت در صف ارسال قرار گرفت`, code: 200 });
});

export default E;
