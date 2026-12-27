// =====================================================================
//  2026-12-26 (بخش دهم): نشست‌های مدیران — لایهٔ مشترک (بدون وابستگی چرخه‌ای)
//  توسط middleware/auth.js و api/security.js و api/auth.js استفاده می‌شود.
// =====================================================================
import db from '../db/index.js';

export function createAdminSession(userId, jti, ip, ua) {
    let device = 'دستگاه ناشناس';
    const s = String(ua || '');
    if (/Android/i.test(s)) device = 'Android';
    else if (/iPhone|iPad/i.test(s)) device = 'iOS';
    else if (/Windows/i.test(s)) device = 'Windows';
    else if (/Macintosh|Mac OS/i.test(s)) device = 'macOS';
    else if (/Linux/i.test(s)) device = 'Linux';
    db.prepare(`INSERT INTO admin_sessions (user_id, jti, device, ip, ua) VALUES (?, ?, ?, ?, ?)`)
        .run(userId, jti, device, ip || '', String(ua || '').slice(0, 490));
}

export function isSessionRevoked(jti) {
    if (!jti) return false;
    try {
        const row = db.prepare(`SELECT revoked_at FROM admin_sessions WHERE jti = ?`).get(jti);
        return !row || !!row.revoked_at;
    } catch { return false; }
}

const lastSeenCache = new Map();
export function touchSession(jti) {
    if (!jti) return;
    const now = Date.now();
    if ((lastSeenCache.get(jti) || 0) > now - 60_000) return;
    if (lastSeenCache.size > 5000) lastSeenCache.clear();
    lastSeenCache.set(jti, now);
    try { db.prepare(`UPDATE admin_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE jti = ? AND revoked_at IS NULL`).run(jti); } catch { }
}
