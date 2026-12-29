// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش ششم): سامانهٔ ایمیل مستقل از درگاه پرداخت
//  - تنظیمات SMTP در پنل مدیریت (رمز با AES-256-GCM رمزنگاری می‌شود و هرگز
//    در پاسخ API یا UI نمایش داده نمی‌شود)
//  - قالب‌های ایمیل قابل مدیریت در جدول email_templates (متغیر {{...}})
//  - ارسال از طریق صف کار (jobs) — ثبت سفارش هرگز بلاک نمی‌شود
//  - جلوگیری از ارسال تکراری با message_key یکتا (ایندکس یکتا در email_logs)
//  - همهٔ خطاها در email_logs ثبت می‌شوند؛ هیچ خطایی به مسیر اصلی سرریز نمی‌کند
//  - خبرنامه فقط به مشترکین دارای رضایت فعال (is_active = 1)
// =====================================================================
import db from '../db/index.js';
import { getSetting, setSetting } from './helpers.js';
import { writeSecretSetting, readSecretSetting, maskSecretStatus } from './secure-store.js';
import { enqueueJob, registerJob } from './jobs.js';

// ---------- قالب‌های پیش‌فرض (فقط بار اول درج می‌شوند) ----------
const DEFAULT_TEMPLATES = [
    {
        tkey: 'registration',
        subject: 'خوش آمدید به {{site_name}}',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><h2>سلام {{full_name}} عزیز،</h2><p>ثبت‌نام شما در <b>{{site_name}}</b> با موفقیت انجام شد.</p><p>حساب کاربری شما اکنون فعال است و می‌توانید از پنل کاربری استفاده کنید.</p></div>'
    },
    {
        tkey: 'order_created',
        subject: 'سفارش {{order_number}} ثبت شد',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><h2>سفارش شما ثبت شد</h2><p>{{customer_name}} عزیز، سفارش <b>{{order_number}}</b> با مبلغ <b>{{total}} تومان</b> ثبت شد.</p><p>وضعیت پرداخت: {{payment_status}}</p></div>'
    },
    {
        tkey: 'order_status',
        subject: 'به‌روزرسانی وضعیت سفارش {{order_number}}',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><h2>وضعیت سفارش {{order_number}}</h2><p>{{customer_name}} عزیز، وضعیت سفارش شما به <b>{{status_fa}}</b> تغییر کرد.</p>{{#note}}<p>یادداشت: {{note}}</p>{{/note}}</div>'
    },
    {
        tkey: 'password_reset',
        subject: 'بازیابی رمز عبور — {{site_name}}',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><h2>درخواست بازیابی رمز عبور</h2><p>کد بازیابی شما: <b>{{reset_code}}</b></p><p>اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.</p></div>'
    },
    {
        tkey: 'return_status',
        subject: 'وضعیت درخواست مرجوعی #{{return_id}} — سفارش {{order_number}}',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><h2>درخواست مرجوعی {{return_id}}</h2><p>{{customer_name}} عزیز، وضعیت درخواست مرجوعی سفارش <b>{{order_number}}</b> به <b>{{status_fa}}</b> تغییر کرد.</p>{{#note}}<p>توضیح: {{note}}</p>{{/note}}</div>'
    },
    {
        tkey: 'newsletter',
        subject: '{{subject}}',
        body_html: '<div style="font-family:Tahoma,sans-serif;direction:rtl">{{content}}<hr style="border:none;border-top:1px solid #eee;margin:16px 0"><p style="font-size:11px;color:#999">این ایمیل به دلیل عضویت شما در خبرنامهٔ {{site_name}} ارسال شده است.</p></div>'
    }
];
export function ensureEmailTemplates() {
    try {
        const ins = db.prepare(`INSERT INTO email_templates (tkey, subject, body_html, is_active) SELECT ?, ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM email_templates WHERE tkey = ?)`);
        for (const t of DEFAULT_TEMPLATES) ins.run(t.tkey, t.subject, t.body_html, t.tkey);
    } catch (e) { console.error('[email] template seed error:', e?.message); }
}

function tpl(tkey) {
    try {
        return db.prepare(`SELECT * FROM email_templates WHERE tkey = ? AND is_active = 1`).get(tkey) || null;
    } catch { return null; }
}
function render(str, vars) {
    let out = String(str || '');
    for (const [k, v] of Object.entries(vars || {})) {
        const safe = String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        out = out.split('{{' + k + '}}').join(safe);
    }
    // بلوک‌های شرطی ساده {{#key}}...{{/key}}
    out = out.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, k2, body) => (vars && vars[k2]) ? body : '');
    return out.replace(/\{\{[^}]+\}\}/g, ''); // متغیرهای باقی‌مانده پاک می‌شوند
}

// ---------- پیکربندی SMTP ----------
export function smtpConfig() {
    const host = String(getSetting('smtp_host', '') || '').trim();
    const port = parseInt(getSetting('smtp_port', '587'), 10) || 587;
    const user = String(getSetting('smtp_user', '') || '').trim();
    const pass = readSecretSetting(getSetting, 'smtp_pass');
    const secureSetting = String(getSetting('smtp_secure', 'tls') || 'tls');
    // tls=STARTTLS (پورت ۵۸۷) | ssl=TLS مستقیم (پورت ۴۶۵) | none
    const secure = secureSetting === 'ssl' ? true : secureSetting === 'none' ? false : port === 465;
    const fromEmail = String(getSetting('smtp_from_email', '') || '').trim();
    const fromName = String(getSetting('smtp_from_name', '') || '').trim();
    const enabled = String(getSetting('email_enabled', 'غیرفعال')) === 'فعال';
    return { host, port, user, pass, secure, secureSetting, fromEmail, fromName, enabled, hasConfig: !!(host && fromEmail) };
}
export function smtpMaskedStatus() {
    const stored = String(getSetting('smtp_pass', '') || '');
    const m = maskSecretStatus(stored);
    return { ...m };
}

async function buildTransport(cfg) {
    const nodemailer = (await import('nodemailer')).default;
    return nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 8000,
        socketTimeout: 15000,
        tls: { rejectUnauthorized: false }
    });
}

/** تست اتصال SMTP (و در صورت موفقیت ارسال ایمیل آزمایشی) — همیشه نتیجهٔ کامل برمی‌گرداند */
export async function testSmtp(toEmail) {
    const cfg = smtpConfig();
    if (!cfg.hasConfig) return { ok: false, message: 'ابتدا آدرس سرور و فرستندهٔ SMTP را ذخیره کنید' };
    let transport = null;
    const started = Date.now();
    try {
        transport = await buildTransport(cfg);
        await transport.verify();
        if (toEmail) {
            const info = await transport.sendMail({
                from: cfg.fromName ? `"${cfg.fromName}" <${cfg.fromEmail}>` : cfg.fromEmail,
                to: toEmail,
                subject: 'ایمیل آزمایشی — پنل مدیریت رادیس',
                html: '<div style="font-family:Tahoma,sans-serif;direction:rtl"><p>اتصال SMTP با موفقیت برقرار شد و این ایمیل آزمایشی ارسال گردید.</p></div>'
            });
            logEmail({ to: toEmail, subject: 'ایمیل آزمایشی', template: 'test', status: 'sent', ms: Date.now() - started });
            return { ok: true, message: `اتصال موفق و ایمیل آزمایشی به ${toEmail} ارسال شد (${Date.now() - started}ms، id: ${info.messageId})` };
        }
        return { ok: true, message: `اتصال SMTP تأیید شد (${Date.now() - started}ms)` };
    }
    catch (e) {
        logEmail({ to: toEmail || '-', subject: 'تست SMTP', template: 'test', status: 'failed', error: e?.message });
        return { ok: false, message: 'خطای اتصال SMTP: ' + (e?.message || 'نامشخص') };
    }
    finally { try { transport && transport.close(); } catch { } }
}

function logEmail(o) {
    try {
        // اگر ردیفی با همین message_key وجود دارد (مثلاً 'queued' هنگام صف‌شدن)،
        // وضعیت همان ردیف به‌روزرسانی می‌شود — نه ردیف جدید.
        if (o.message_key) {
            const ex = db.prepare(`SELECT id, status FROM email_logs WHERE message_key = ?`).get(o.message_key);
            if (ex) {
                if (o.status === 'queued' && ex.status !== 'skipped') return; // ردیف صف موجود است
                db.prepare(`UPDATE email_logs SET status = ?, error = ?, sent_at = CASE WHEN ? = 'sent' THEN CURRENT_TIMESTAMP ELSE sent_at END WHERE id = ?`)
                    .run(o.status || 'queued', String(o.error || '').slice(0, 490), o.status || '', ex.id);
                return;
            }
        }
        db.prepare(`INSERT INTO email_logs (to_email, subject, template, status, error, message_key, related_type, related_id, sent_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? = 'sent' THEN CURRENT_TIMESTAMP ELSE NULL END)`)
            .run(o.to || '', String(o.subject || '').slice(0, 490), o.template || '', o.status || 'queued', String(o.error || '').slice(0, 490), o.message_key || null, o.related_type || null, o.related_id || null, o.status || '');
    } catch (e) {
        // duplicate message_key → 'skipped' ثبت می‌شود
        if (/UNIQUE/i.test(String(e?.message || ''))) {
            try {
                db.prepare(`UPDATE email_logs SET status = 'skipped', error = 'تلاش ارسال تکراری مسدود شد' WHERE message_key = ?`).run(o.message_key);
            } catch { }
        }
        else console.error('[email] log error:', e?.message);
    }
}

// ---------- صف ارسال ----------
/** Handler صف — توسط server.js ثبت می‌شود. payload: {to, subject, html, template, message_key, related_type, related_id} */
export async function runEmailSendJob(payload) {
    const cfg = smtpConfig();
    if (!cfg.enabled) { logEmail({ ...payload, status: 'skipped', error: 'سرویس ایمیل غیرفعال است' }); return { skipped: true }; }
    if (!cfg.hasConfig) { logEmail({ ...payload, status: 'skipped', error: 'SMTP پیکربندی نشده است' }); return { skipped: true }; }
    let transport = null;
    try {
        transport = await buildTransport(cfg);
        const info = await transport.sendMail({
            from: cfg.fromName ? `"${cfg.fromName}" <${cfg.fromEmail}>` : cfg.fromEmail,
            to: payload.to,
            subject: payload.subject,
            html: payload.html
        });
        logEmail({ ...payload, status: 'sent' });
        return { sent: true, messageId: info.messageId };
    }
    catch (e) {
        logEmail({ ...payload, status: 'failed', error: e?.message });
        throw e; // صف تا ۳ بار تلاش می‌کند
    }
    finally { try { transport && transport.close(); } catch { } }
}

/**
 * نقطهٔ ورود ارسال تراکنشی — در صف قرار می‌دهد و فوراً برمی‌گردد.
 * اگر message_key قبلاً ارسال شده باشد، صف اصلاً شروع نمی‌کند (ضد تکرار).
 */
export function queueEmail({ to, template, vars = {}, message_key = null, related_type = null, related_id = null }) {
    try {
        if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) return false;
        if (message_key) {
            const dup = db.prepare(`SELECT id FROM email_logs WHERE message_key = ? AND status IN ('sent','queued')`).get(message_key);
            if (dup) return false;
        }
        const t = tpl(template);
        if (!t) return false;
        const subject = render(t.subject, { site_name: getSetting('site_name', 'رادیس'), ...vars });
        const html = render(t.body_html, { site_name: getSetting('site_name', 'رادیس'), ...vars });
        logEmail({ to, subject, template, status: 'queued', message_key, related_type, related_id });
        enqueueJob('email_send', { to, subject, html, template, message_key, related_type, related_id });
        return true;
    } catch (e) { console.error('[email] queue error:', e?.message); return false; }
}

const STATUS_FA = { pending: 'در انتظار بررسی', confirmed: 'تایید شده', shipping: 'در حال ارسال', delivered: 'تحویل شده', cancelled: 'لغو شده' };

// ---------- توابع اعلان (از ماژول‌های دیگر صدا زده می‌شوند — هرگز throw نمی‌کنند) ----------
export function notifyWelcome(user) {
    queueEmail({ to: user.email, template: 'registration', vars: { full_name: user.full_name || 'کاربر' }, message_key: `welcome:${user.id}`, related_type: 'user', related_id: user.id });
}
export function notifyOrderCreatedEmail(order) {
    if (!order || !order.customer_email) return;
    queueEmail({
        to: order.customer_email, template: 'order_created',
        vars: { order_number: order.order_number, customer_name: order.customer_name, total: new Intl.NumberFormat('fa-IR').format(order.total), payment_status: order.payment_status === 'paid' ? 'پرداخت‌شده' : 'در انتظار پرداخت' },
        message_key: `order_created:${order.id}`, related_type: 'order', related_id: order.id
    });
}
export function notifyOrderStatusEmail(order, newStatus, note) {
    if (!order || !order.customer_email) return;
    queueEmail({
        to: order.customer_email, template: 'order_status',
        vars: { order_number: order.order_number, customer_name: order.customer_name, status_fa: STATUS_FA[newStatus] || newStatus, note: note || '' },
        message_key: `order_status:${order.id}:${newStatus}`, related_type: 'order', related_id: order.id
    });
}
export function notifyReturnStatus(order, info) {
    if (!order) return;
    const to = order.customer_email || (info && info.email);
    if (!to) return;
    queueEmail({
        to, template: 'return_status',
        vars: { return_id: info.id, order_number: order.order_number || '', customer_name: info.customer_name || order.customer_name || '', status_fa: STATUS_FA[info.status] || info.status, note: info.note || '' },
        message_key: `return_status:${info.id}:${info.status}`, related_type: 'return_request', related_id: info.id
    });
}
export function notifyPasswordReset(user, code) {
    queueEmail({ to: user.email, template: 'password_reset', vars: { reset_code: code, full_name: user.full_name || '' }, message_key: `pwreset:${user.id}:${Date.now()}`, related_type: 'user', related_id: user.id });
}
/** خبرنامه — فقط مشترکین دارای رضایت فعال؛ به‌صورت صف‌بندی‌شده با کنترل حجم */
export function queueNewsletter(subject, contentHtml) {
    const subs = db.prepare(`SELECT id, email FROM newsletter_subscribers WHERE status = 'subscribed' AND email != ''`).all(); // رضایت فعال = وضعیت subscribed
    let queued = 0;
    for (const s of subs) {
        const ok = queueEmail({ to: s.email, template: 'newsletter', vars: { subject, content: contentHtml }, message_key: `newsletter:${s.id}:${Date.now()}`, related_type: 'newsletter', related_id: s.id });
        if (ok) queued++;
    }
    return { total: subs.length, queued };
}
registerJob('email_newsletter', async (payload) => {
    return queueNewsletter(String(payload.subject || 'خبرنامه'), String(payload.content || ''));
});
