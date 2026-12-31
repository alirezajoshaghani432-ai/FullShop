import { verifyToken } from '../utils/jwt.js';
import db from '../db/index.js';
// 2026-12-26 (بخش دهم): کنترل لغو نشست مدیران (jti)
import { isSessionRevoked, touchSession } from '../utils/sessions.js';
function adminSessionCheck(user) {
    if (user && user.jti) {
        if (isSessionRevoked(user.jti)) return false;
        touchSession(user.jti);
    }
    return true;
}
// Methods that never change state — safe to authenticate from the SSR cookie.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
function extractToken(c) {
    const auth = c.req.header('Authorization');
    if (auth && auth.startsWith('Bearer ')) {
        return auth.substring(7);
    }
    // Cookie fallback (used only so SSR pages can read the logged-in user).
    // For CSRF safety, the cookie is honored ONLY on safe/idempotent methods.
    // Any state-changing request (POST/PUT/DELETE/PATCH) MUST send the
    // Authorization: Bearer header, which a cross-site attacker cannot forge.
    const method = (c.req.method || 'GET').toUpperCase();
    if (!SAFE_METHODS.has(method))
        return null;
    const cookieHeader = c.req.header('Cookie') || '';
    const match = cookieHeader.match(/(?:^|;\s*)token=([^;]+)/);
    if (match)
        return decodeURIComponent(match[1]);
    return null;
}
export async function authOptional(c, next) {
    const token = extractToken(c);
    const user = token ? verifyToken(token) : null;
    c.set('user', user);
    await next();
}
export async function authRequired(c, next) {
    const token = extractToken(c);
    const user = token ? verifyToken(token) : null;
    if (!user) {
        return c.json({ success: false, message: 'احراز هویت لازم است', code: 401 }, 401);
    }
    c.set('user', user);
    await next();
}
export async function adminRequired(c, next) {
    const token = extractToken(c);
    const user = token ? verifyToken(token) : null;
    if (!user) {
        return c.json({ success: false, message: 'احراز هویت لازم است', code: 401 }, 401);
    }
    if (user.role !== 'admin') {
        return c.json({ success: false, message: 'دسترسی فقط برای مدیر', code: 403 }, 403);
    }
    if (!adminSessionCheck(user)) {
        return c.json({ success: false, message: 'نشست شما باطل شده است — دوباره وارد شوید', code: 401 }, 401);
    }
    c.set('user', user);
    c.set('session_jti', user.jti || '');
    await next();
}

// =====================================================================
//  MP-ADMIN (2026-12-12): نقش‌های مدیریتی و کنترل دسترسی
//  V4 (2026-12-12): نقش‌ها و بخش‌های مجاز اکنون از جدول admin_roles خوانده
//  می‌شوند (نقش سیستمی + نقش سفارشی مدیر). مقادیر ثابت زیر فقط fallback
//  هستند تا حتی اگر جدول در دسترس نبود، سامانه از کار نیفتد.
//  The role is read FRESH from the database on every check, so a role
//  change by the superadmin takes effect immediately (no stale JWT).
// =====================================================================
export const ADMIN_ROLES = {
    superadmin: 'مدیر کل',
    sales_manager: 'مدیر فروش',
    orders_operator: 'اپراتور سفارش‌ها',
    warehouse: 'مسئول انبار',
    products: 'مسئول محصولات',
    finance: 'مسئول مالی',
    support: 'مسئول پشتیبانی',
    seo_content: 'مدیر محتوا و سئو',
    // legacy keys kept working:
    products_old: 'مسئول محصولات (قدیمی)',
    orders: 'اپراتور سفارش‌ها'
};
// Fallback sections (used only if the admin_roles table is unavailable)
export const ROLE_SECTIONS = {
    superadmin: ['*'],
    sales_manager: ['/admin,/admin/orders,/admin/customers,/admin/discounts,/admin/finance,/admin/reports,/admin/sms,/admin/tasks,/admin/activity-logs'],
    orders_operator: ['/admin,/admin/orders,/admin/tasks,/admin/activity-logs'],
    warehouse: ['/admin,/admin/inventory,/admin/products,/admin/tasks,/admin/activity-logs'],
    products: ['/admin/products', '/admin/product-order', '/admin/pricing', '/admin/categories', '/admin/brands', '/admin/menu-builder', '/admin/banners', '/admin/home-slides', '/admin/inventory', '/admin/activity-logs'],
    finance: ['/admin,/admin/finance,/admin/orders,/admin/reports,/admin/tools,/admin/activity-logs'],
    support: ['/admin/tickets', '/admin/messages', '/admin/newsletter', '/admin/sms', '/admin/comments', '/admin/posts', '/admin/site-content', '/admin/site-routes', '/admin/home-pages', '/admin/tasks', '/admin/activity-logs'],
    seo_content: ['/admin/posts,/admin/comments,/admin/site-content,/admin/site-routes,/admin/home-pages,/admin/home-slides,/admin/search-console,/admin/tools,/admin/tasks,/admin/activity-logs'],
    orders: ['/admin,/admin/orders,/admin/tasks,/admin/activity-logs']
};
const ROLE_FALLBACK_SECTIONS = {
    superadmin: ['*'],
    sales_manager: ['/admin', '/admin/orders', '/admin/customers', '/admin/discounts', '/admin/finance', '/admin/reports', '/admin/sms', '/admin/tasks', '/admin/activity-logs'],
    orders_operator: ['/admin', '/admin/orders', '/admin/tasks', '/admin/activity-logs'],
    warehouse: ['/admin', '/admin/inventory', '/admin/products', '/admin/tasks', '/admin/activity-logs'],
    products: ['/admin/products', '/admin/product-order', '/admin/pricing', '/admin/categories', '/admin/brands', '/admin/menu-builder', '/admin/banners', '/admin/home-slides', '/admin/inventory', '/admin/activity-logs'],
    finance: ['/admin', '/admin/finance', '/admin/orders', '/admin/reports', '/admin/tools', '/admin/activity-logs'],
    support: ['/admin/tickets', '/admin/messages', '/admin/newsletter', '/admin/sms', '/admin/comments', '/admin/posts', '/admin/site-content', '/admin/site-routes', '/admin/home-pages', '/admin/tasks', '/admin/activity-logs'],
    seo_content: ['/admin/posts', '/admin/comments', '/admin/site-content', '/admin/site-routes', '/admin/home-pages', '/admin/home-slides', '/admin/search-console', '/admin/tools', '/admin/tasks', '/admin/activity-logs'],
    orders: ['/admin', '/admin/orders', '/admin/tasks', '/admin/activity-logs']
};
const ROLE_KEY_MAP = { products_old: 'products', orders: 'orders_operator' };
// Every admin (any role) can open these shared sections
export const ADMIN_SHARED_SECTIONS = ['/admin', '/admin/profile', '/admin/search-console', '/admin/tasks', '/admin/notifications'];

/** Resolve the admin's role fresh from DB. Legacy role keys ('orders', old
 *  'products') map to their V4 equivalents; unknown values fall back to
 *  superadmin so an existing shop never loses admin access. */
export function adminRoleOf(user) {
    try {
        const row = db.prepare(`SELECT admin_role FROM users WHERE id = ? AND role = 'admin'`).get(user.id);
        const raw = row && row.admin_role;
        if (!raw || String(raw).trim() === '') return 'superadmin';
        const r = String(raw).trim();
        if (ADMIN_ROLES[r]) return ROLE_KEY_MAP[r] ? ROLE_KEY_MAP[r] : r;
        const exists = db.prepare(`SELECT role_key FROM admin_roles WHERE role_key = ?`).get(r);
        return exists ? r : 'superadmin';
    } catch {
        return 'superadmin';
    }
}

/** Sections list for a role — from admin_roles table (CSV) or fallback. Exported
 *  for /admin/me-role so the sidebar always matches the live role matrix. */
export function sectionsOfRole(role) {
    try {
        const row = db.prepare(`SELECT sections FROM admin_roles WHERE role_key = ?`).get(role);
        if (row && row.sections) {
            const list = String(row.sections).split(',').map(s => s.trim()).filter(Boolean);
            if (list.length) return list;
        }
    } catch { /* fall back below */ }
    return ROLE_FALLBACK_SECTIONS[role] || ROLE_FALLBACK_SECTIONS.superadmin;
}
function roleSections(role) {
    return sectionsOfRole(role);
}

/** Can this admin open the given section path? */
export function adminCanAccess(user, sectionPath) {
    if (!user || user.role !== 'admin') return false;
    const role = adminRoleOf(user);
    const allowed = roleSections(role);
    if (allowed.includes('*')) return true;
    const matches = (s) => s === '/admin' ? sectionPath === '/admin' || sectionPath === '/admin/' : (sectionPath === s || sectionPath.startsWith(s + '/'));
    if (ADMIN_SHARED_SECTIONS.some(matches)) return true;
    return allowed.some(matches);
}

/** API guard: admin + one of the given roles (default = any admin role). */
export function adminRoleRequired(...roles) {
    return async (c, next) => {
        const token = extractToken(c);
        const user = token ? verifyToken(token) : null;
        if (!user) {
            return c.json({ success: false, message: 'احراز هویت لازم است', code: 401 }, 401);
        }
        if (user.role !== 'admin') {
            return c.json({ success: false, message: 'دسترسی فقط برای مدیر', code: 403 }, 403);
        }
        const role = adminRoleOf(user);
        if (roles.length && !roles.includes(role) && role !== 'superadmin') {
            return c.json({ success: false, message: 'این بخش خارج از سطح دسترسی نقش شماست', code: 403 }, 403);
        }
        if (!adminSessionCheck(user)) {
            return c.json({ success: false, message: 'نشست شما باطل شده است — دوباره وارد شوید', code: 401 }, 401);
        }
        c.set('user', user);
        c.set('admin_role', role);
        c.set('session_jti', user.jti || '');
        await next();
    };
}

/** SSR page guard: redirect anonymous / unauthorized admins to the login page.
 *  With roles given: only those roles pass. Without roles: any admin whose
 *  role may open THIS section path (adminCanAccess) passes. */
export function adminPageRequired(...roles) {
    return async (c, next) => {
        const token = extractToken(c);
        const user = token ? verifyToken(token) : null;
        if (!user || user.role !== 'admin') {
            // FIX 2026-12-24 — حلقه رفرش پیشخوان: وقتی توکن/کوکی نامعتبر است،
            // کوکی کهنه نشست باید در همین پاسخ در مرورگر باطل شود؛ وگرنه مرورگر
            // کوکی خراب را نگه می‌دارد و در رفت‌وبرگشت لاگین↔پیشخوان دوباره
            // ارسال می‌شود (رفرش بی‌پایان). هر دو path ممکن پاک می‌شوند.
            const res = c.redirect('/admin/login?redirect=' + encodeURIComponent(new URL(c.req.url).pathname));
            res.headers.append('Set-Cookie', 'token=; Path=/; Max-Age=0; SameSite=Lax');
            res.headers.append('Set-Cookie', 'token=; Path=/admin; Max-Age=0; SameSite=Lax');
            return res;
        }
        if (!adminSessionCheck(user)) {
            const res = c.redirect('/admin/login?session=revoked');
            return res;
        }
        const role = adminRoleOf(user);
        const path = new URL(c.req.url).pathname;
        const allowed = roles.length
            ? (role === 'superadmin' || roles.includes(role))
            : adminCanAccess(user, path);
        if (!allowed) {
            return c.redirect('/admin?denied=' + encodeURIComponent(path));
        }
        c.set('user', user);
        c.set('admin_role', role);
        await next();
    };
}

// =====================================================================
//  2026-12-26 (مأموریت جامع — بخش سوم): مجوزهای تفکیکی عملیات
//  گیت سکشن (/admin/<section>) فقط «باز شدن صفحه/دسترسی به سرویس» را کنترل
//  می‌کرد؛ عملیات حساس (حذف کاربر، تغییر تنظیمات، بازیابی بکاپ، حذف سفارش و…)
//  برای هر ادمینی که به سکشن راه داشت باز بود. از این پس هر عملیات حساس یک
//  کلید مجوز دارد که در Backend (نه فقط UI) بررسی می‌شود.
//  - نقش «مدیر کل» و هر نقشی با سکشن '*' همه مجوزها را دارد.
//  - مجوز پیش‌فرض هر نقش از مجوزهای نقش‌های سیستمی (ROLE_PERMS_FALLBACK)
//    یا ستون اختیاری `permissions` جدول admin_roles خوانده می‌شود.
//  - هر تلاش ردشده در activity_logs ثبت می‌شود (perm_denied).
// =====================================================================
export const PERMISSIONS = [
    // سفارش‌ها
    'orders.view', 'orders.status', 'orders.payment', 'orders.delete', 'orders.shipping_fix',
    // محصولات / قیمت
    'products.view', 'products.write', 'products.delete', 'products.import_export', 'pricing.write',
    // دسته‌بندی و برند
    'categories.write', 'brands.write',
    // محتوا
    'content.write', 'posts.write', 'comments.moderate', 'banners.write',
    // کاربران و کارکنان
    'users.view', 'users.write', 'users.delete', 'staff.roles',
    // تنظیمات
    'settings.write', 'settings.payment', 'sms.manage',
    // پشتیبانی
    'tickets.manage', 'messages.manage', 'newsletter.manage',
    // گزارش‌ها
    'reports.view', 'export.csv',
    // بکاپ
    'backup.view', 'backup.create', 'backup.download', 'backup.delete', 'backup.restore',
    // عملیاتی
    'inventory.write', 'finance.write', 'crm.write', 'tasks.write', 'logs.view', 'media.upload',
    // مأموریت 2026-12-26
    'returns.manage', 'b2b.manage', 'redirects.manage', 'monitoring.view', 'suppliers.manage', 'warranty.manage', 'shipping.manage'
];

/** مجوزهای پیش‌فرض نقش‌های سیستمی — هم‌راستا با سکشن‌های هر نقش. */
export const ROLE_PERMS_FALLBACK = {
    superadmin: ['*'],
    sales_manager: ['orders.view', 'orders.status', 'orders.payment', 'orders.delete', 'orders.shipping_fix',
        'products.view', 'users.view', 'users.write', 'crm.write', 'reports.view', 'export.csv',
        'sms.manage', 'tasks.write', 'logs.view', 'finance.write', 'returns.manage', 'b2b.manage',
        'tickets.manage', 'messages.manage', 'newsletter.manage', 'media.upload', 'inventory.write', 'shipping.manage'],
    orders_operator: ['orders.view', 'orders.status', 'orders.payment', 'orders.delete', 'orders.shipping_fix',
        'products.view', 'reports.view', 'tasks.write', 'logs.view', 'crm.write', 'returns.manage', 'media.upload'],
    warehouse: ['inventory.write', 'products.view', 'products.write', 'tasks.write', 'logs.view', 'media.upload',
        'suppliers.manage', 'warranty.manage', 'shipping.manage'],
    products: ['products.view', 'products.write', 'products.delete', 'products.import_export', 'pricing.write',
        'categories.write', 'brands.write', 'banners.write', 'content.write', 'inventory.write',
        'media.upload', 'logs.view', 'suppliers.manage', 'warranty.manage'],
    finance: ['finance.write', 'orders.view', 'orders.status', 'reports.view', 'export.csv', 'logs.view',
        'crm.write', 'media.upload'],
    support: ['tickets.manage', 'messages.manage', 'newsletter.manage', 'sms.manage', 'comments.moderate',
        'posts.write', 'content.write', 'tasks.write', 'logs.view', 'media.upload', 'returns.manage'],
    seo_content: ['posts.write', 'comments.moderate', 'content.write', 'banners.write', 'media.upload',
        'reports.view', 'tasks.write', 'logs.view']
};

const PERM_ROLE_KEY_MAP = { products_old: 'products', orders: 'orders_operator' };

/** کلیدهای مجوز یک نقش — از ستون permissions جدول admin_roles، وگرنه fallback. */
export function permsOfRole(role) {
    try {
        const r = PERM_ROLE_KEY_MAP[role] || role;
        const row = db.prepare(`SELECT permissions FROM admin_roles WHERE role_key = ?`).get(r);
        if (row && row.permissions && String(row.permissions).trim()) {
            const list = String(row.permissions).split(',').map(s => s.trim()).filter(Boolean);
            if (list.length) return list;
        }
    } catch { /* fallback below */ }
    return ROLE_PERMS_FALLBACK[PERM_ROLE_KEY_MAP[role] || role] || [];
}

/** آیا این ادمین مجوز مشخصی دارد؟ superadmin و هر نقش با '*' همه‌چیز. */
export function adminHasPerm(user, perm) {
    if (!user || user.role !== 'admin') return false;
    const role = adminRoleOf(user);
    const perms = permsOfRole(role);
    if (perms.includes('*')) return true;
    // wildcard پشتیبانی می‌شود: 'orders.*' همهٔ مجوزهای فضای سفارش‌ها
    return perms.some(p => p === perm || (p.endsWith('.*') && perm.startsWith(p.slice(0, -1))));
}

/** گارد API: ادمین + مجوز مشخص (ها) — enforcement در Backend. */
export function requirePerm(...perms) {
    return async (c, next) => {
        const token = extractToken(c);
        const user = token ? verifyToken(token) : null;
        if (!user) {
            return c.json({ success: false, message: 'احراز هویت لازم است', code: 401 }, 401);
        }
        if (user.role !== 'admin') {
            return c.json({ success: false, message: 'دسترسی فقط برای مدیر', code: 403 }, 403);
        }
        if (!adminSessionCheck(user)) {
            return c.json({ success: false, message: 'نشست شما باطل شده است — دوباره وارد شوید', code: 401 }, 401);
        }
        const ok = perms.some(p => adminHasPerm(user, p));
        if (!ok) {
            try {
                const { logActivity } = await import('../utils/helpers.js');
                logActivity({ user_id: user.id, user_name: user.full_name || user.email, action: 'perm_denied', entity_type: 'api', entity_id: 0, details: { path: c.req.path, need: perms.join('|'), role: adminRoleOf(user) }, ip_address: c.req.header('x-forwarded-for') || 'local' });
            } catch { /* logging must never break the guard */ }
            return c.json({ success: false, message: 'این عملیات خارج از مجوز نقش شماست', code: 403 }, 403);
        }
        c.set('user', user);
        c.set('admin_role', adminRoleOf(user));
        c.set('admin_perms', permsOfRole(adminRoleOf(user)));
        await next();
    };
}
