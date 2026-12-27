// =====================================================================
//  2026-12-26 (مأموریت — بخش دهم): TOTP (RFC 6238) بدون وابستگی بیرونی
//  SHA-1، ۶ رقم، گام ۳۰ ثانیه، پنجرهٔ تحمل ±1 — سازگار با Google Authenticator
//  و همهٔ اپ‌های احراز هویت دومرحله‌ای. کلید فقط به‌صورت رمزنگاری‌شده ذخیره می‌شود.
// =====================================================================
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf) {
    let bits = 0, value = 0, out = '';
    for (const byte of buf) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            out += B32[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}
export function base32Decode(str) {
    let bits = 0, value = 0, out = [];
    for (const ch of String(str).toUpperCase().replace(/=+$/, '').replace(/\s/g, '')) {
        const idx = B32.indexOf(ch);
        if (idx === -1) continue;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return Buffer.from(out);
}

export function generateTotpSecret() {
    return base32Encode(crypto.randomBytes(20));
}

export function totpCode(secret, timeStepOffset = 0) {
    const key = base32Decode(secret);
    const counter = Math.floor(Date.now() / 30000) + timeStepOffset;
    const buf = Buffer.alloc(8);
    buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
    buf.writeUInt32BE(counter >>> 0, 4);
    const hmac = crypto.createHmac('sha1', key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const bin = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
    return String(bin % 1000000).padStart(6, '0');
}

/** تأیید کد با پنجرهٔ ±1 گام (۳۰ ثانیه) — ضد drift ساعت */
export function verifyTotp(secret, code, window = 1) {
    const clean = String(code || '').replace(/\D/g, '');
    if (clean.length !== 6) return false;
    for (let i = -window; i <= window; i++) {
        if (totpCode(secret, i) === clean) return true;
    }
    return false;
}

export function otpauthUri(secret, account, issuer) {
    return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
