// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش دهم): امنیت پنل مدیریت
//  - 2FA مدیران با TOTP (Google Authenticator سازگار) + کدهای بازیابی
//  - نشست‌های فعال (jti): مشاهده دستگاه‌ها، خروج از نشست‌های دیگر، لغو نشست
//  - تاریخچه ورود موفق/ناموفق + هشدار ورود از دستگاه جدید
//  - محدودیت تلاش ورود (۵ خطا در ۱۵ دقیقه → قفل موقت)
//  - کلید TOTP فقط رمزنگاری‌شده ذخیره می‌شود؛ کدهای بازیابی هش‌شده‌اند؛
//    هیچ راز حساسی در لاگ‌ها ثبت نمی‌شود.
// =====================================================================
import { Hono } from 'hono';
import { z } from 'zod';
import crypto from 'node:crypto';
import db from '../db/index.js';
import { authRequired } from '../middleware/auth.js';
import { requirePerm } from '../middleware/auth.js';
import { logActivity, zodIssuesMessage } from '../utils/helpers.js';
import { writeSecretSetting, readSecretSetting } from '../utils/secure-store.js';
import { generateTotpSecret, verifyTotp, otpauthUri } from '../utils/totp.js';
import { pushNotification } from './admin-ops.js';

const SEC = new Hono();

// ---------- وضعیت و راه‌اندازی 2FA ----------
SEC.get('/admin/security/2fa/status', authRequired, (c) => {
    const user = c.get('user');
    const row = db.prepare(`SELECT twofa_enabled FROM users WHERE id = ?`).get(user.id);
    return c.json({ success: true, data: { enabled: Number(row?.twofa_enabled) === 1 }, code: 200 });
});

// گام ۱: تولید کلید — تا زمان تأیید، کلید جدید جایگزین می‌شود (قبلی باطل)
SEC.post('/admin/security/2fa/setup', authRequired, (c) => {
    const user = c.get('user');
    const secret = generateTotpSecret();
    writeSecretSetting((k, v) => db.prepare(`UPDATE users SET twofa_secret = ? WHERE id = ?`).run(v, user.id), 'twofa_secret', secret);
    // دوباره بخوان تا مقدار رمزنگاری‌شدهٔ واقعی برای URI باز شود
    const stored = readSecretSetting((k) => db.prepare(`SELECT twofa_secret AS v FROM users WHERE id = ?`).get(user.id)?.v || '', 'twofa_secret');
    logActivity({ user_id: user.id, user_name: user.full_name, action: '2fa_setup_started', entity_type: 'user', entity_id: user.id });
    return c.json({
        success: true,
        data: { otpauth_uri: otpauthUri(stored, user.email, 'RADYS Panel'), secret: stored },
        message: 'کلید تولید شد — با اپ احراز هویت اسکن/ثبت کنید و سپس کد فعلی را تأیید کنید',
        code: 200
    });
});

// گام ۲: تأیید کد و فعال‌سازی + کدهای بازیابی (فقط یک‌بار نمایش)
SEC.post('/admin/security/2fa/enable', authRequired, async (c) => {
    const user = c.get('user');
    const parsed = z.object({ code: z.string().trim().min(6, 'کد ۶ رقمی الزامی است').max(8) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const secret = readSecretSetting((k) => db.prepare(`SELECT twofa_secret AS v FROM users WHERE id = ?`).get(user.id)?.v || '', 'twofa_secret');
    if (!secret) return c.json({ success: false, message: 'ابتدا «راه‌اندازی» را انجام دهید', code: 400 }, 400);
    if (!verifyTotp(secret, parsed.data.code)) return c.json({ success: false, message: 'کد وارد‌شده درست نیست — ساعت دستگاه را چک کنید و دوباره تلاش کنید', code: 400 }, 400);
    // ۸ کد بازیابی — فقط هش ذخیره می‌شود
    const codes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
    const hashed = codes.map(x => crypto.createHash('sha256').update(x).digest('hex'));
    db.prepare(`UPDATE users SET twofa_enabled = 1, twofa_recovery = ? WHERE id = ?`).run(JSON.stringify(hashed), user.id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: '2fa_enabled', entity_type: 'user', entity_id: user.id });
    pushNotification('security', 'احراز هویت دومرحله‌ای فعال شد', `${user.full_name} — ورود به پنل از این پس نیازمند کد دومرحله‌ای است`, 'user', user.id);
    return c.json({ success: true, data: { recovery_codes: codes }, message: 'احراز هویت دومرحله‌ای فعال شد — کدهای بازیابی را اکنون ذخیره کنید (فقط یک‌بار نمایش داده می‌شوند)', code: 200 });
});

// غیرفعال‌سازی — نیازمند کد معتبر فعلی
SEC.post('/admin/security/2fa/disable', authRequired, async (c) => {
    const user = c.get('user');
    const parsed = z.object({ code: z.string().trim().min(6).max(10) }).safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ success: false, message: zodIssuesMessage(parsed.error), code: 400 }, 400);
    const secret = readSecretSetting((k) => db.prepare(`SELECT twofa_secret AS v FROM users WHERE id = ?`).get(user.id)?.v || '', 'twofa_secret');
    const row = db.prepare(`SELECT twofa_recovery FROM users WHERE id = ?`).get(user.id);
    const okTotp = secret && verifyTotp(secret, parsed.data.code);
    const okRec = verifyRecoveryCode(row?.twofa_recovery, parsed.data.code);
    if (!okTotp && !okRec) return c.json({ success: false, message: 'کد معتبر نیست', code: 400 }, 400);
    db.prepare(`UPDATE users SET twofa_enabled = 0, twofa_secret = NULL, twofa_recovery = NULL WHERE id = ?`).run(user.id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: '2fa_disabled', entity_type: 'user', entity_id: user.id });
    pushNotification('security', 'احراز هویت دومرحله‌ای غیرفعال شد', `${user.full_name}`, 'user', user.id);
    return c.json({ success: true, message: 'احراز هویت دومرحله‌ای غیرفعال شد', code: 200 });
});

function verifyRecoveryCode(storedJson, code) {
    try {
        const hashes = JSON.parse(storedJson || '[]');
        const h = crypto.createHash('sha256').update(String(code).trim().toLowerCase()).digest('hex');
        const idx = hashes.indexOf(h);
        if (idx === -1) return false;
        hashes.splice(idx, 1); // هر کد فقط یک‌بار
        db.prepare(`UPDATE users SET twofa_recovery = ? WHERE twofa_recovery = ?`).run(JSON.stringify(hashes), storedJson);
        return true;
    } catch { return false; }
}

// ---------- ورود دومرحله‌ای (از auth.js فراخوانی می‌شود) ----------
export function adminNeeds2fa(userRow) {
    return userRow && userRow.role === 'admin' && Number(userRow.twofa_enabled) === 1;
}
export function verify2faLogin(userRow, code) {
    const secret = readSecretSetting((k) => userRow.twofa_secret || '', 'twofa_secret');
    if (verifyTotp(secret, code)) return { ok: true, via: 'totp' };
    if (verifyRecoveryCode(userRow.twofa_recovery, code)) return { ok: true, via: 'recovery' };
    return { ok: false };
}

// ---------- نشست‌های فعال ----------
SEC.get('/admin/security/sessions', authRequired, (c) => {
    const user = c.get('user');
    const rows = db.prepare(`SELECT id, jti, device, ip, ua, created_at, last_seen_at FROM admin_sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 50`).all(user.id);
    return c.json({ success: true, data: { items: rows }, code: 200 });
});

SEC.post('/admin/security/sessions/:id/revoke', authRequired, (c) => {
    const user = c.get('user');
    const id = parseInt(c.req.param('id') || '0');
    const row = db.prepare(`SELECT id FROM admin_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL`).get(id, user.id);
    if (!row) return c.json({ success: false, message: 'نشست یافت نشد', code: 404 }, 404);
    db.prepare(`UPDATE admin_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?`).run(id);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'session_revoked', entity_type: 'admin_session', entity_id: id });
    return c.json({ success: true, message: 'نشست لغو شد — آن دستگاه دیگر دسترسی ندارد', code: 200 });
});

SEC.post('/admin/security/sessions/revoke-others', authRequired, (c) => {
    const user = c.get('user');
    const current = c.get('session_jti') || '';
    const r = db.prepare(`UPDATE admin_sessions SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL AND jti != ?`).run(user.id, current);
    logActivity({ user_id: user.id, user_name: user.full_name, action: 'sessions_revoked_others', entity_type: 'admin_session', details: { count: Number(r.changes) } });
    return c.json({ success: true, data: { revoked: Number(r.changes) }, message: `${r.changes} نشست دیگر باطل شد`, code: 200 });
});

// ---------- تاریخچه ورود ----------
SEC.get('/admin/security/login-logs', requirePerm('logs.view'), (c) => {
    const user = c.get('user');
    const limit = Math.min(200, Math.max(1, parseInt(c.req.query('limit') || '50', 10) || 50));
    const items = db.prepare(`SELECT id, email, ip, ua, success, fail_reason, created_at FROM login_logs WHERE user_id = ? ORDER BY id DESC LIMIT ?`).all(user.id, limit);
    return c.json({ success: true, data: { items }, code: 200 });
});

// ---------- ابزارهای مشترک نشست در utils/sessions.js (بدون وابستگی چرخه‌ای) ----------
import { createAdminSession, isSessionRevoked, touchSession } from '../utils/sessions.js';
// محدودیت تلاش ورود (در حافظه — هر فرآیند سرور مستقل)
const failMap = new Map();
export function loginAttemptsLeft(email) {
    const arr = failMap.get(String(email).toLowerCase()) || [];
    return 5 - arr.filter(t => t > Date.now() - 15 * 60_000).length;
}
export function recordLoginFail(email) {
    const key = String(email).toLowerCase();
    const arr = failMap.get(key) || [];
    arr.push(Date.now());
    if (arr.length > 50) arr.shift();
    failMap.set(key, arr);
}
export function clearLoginFails(email) { failMap.delete(String(email).toLowerCase()); }
export function logLoginAttempt(userId, email, success, ip, ua, reason) {
    try {
        db.prepare(`INSERT INTO login_logs (user_id, email, ip, ua, success, fail_reason) VALUES (?, ?, ?, ?, ?, ?)`)
            .run(userId || null, email || '', ip || '', String(ua || '').slice(0, 490), success ? 1 : 0, reason || null);
    } catch { }
}
export function checkSuspiciousLogin(userId, ip, ua) {
    try {
        const known = db.prepare(`SELECT COUNT(*) AS n FROM login_logs WHERE user_id = ? AND success = 1 AND ip = ? AND ua = ?`).get(userId, ip || '', String(ua || '').slice(0, 490)).n;
        return known === 0;
    } catch { return false; }
}
export default SEC;
