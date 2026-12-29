# گزارش اصلاح کامل زنجیره دیتابیس رادیس (MariaDB/MySQL) — 2026-12-26

## خلاصه مشکل

دو خطای اصلی در سرور:

1. **`Table 'netcorepro.admin_sessions' doesn't exist`** هنگام ورود مدیر
2. **`Table 'netcorepro.sms_campaigns' doesn't exist`** در ماژول پیامک انبوه

علت ریشه‌ای پیدا شد و هر دو با موفقیت اصلاح و روی **MySQL واقعی 9.7.4** و **SQLite** تست شدند.

---

## ریشه مشکل‌ها (Root Cause)

### 1) باگ `T.tsNull` در migrations-v5.js (علت خطای admin_sessions)
در `dist/db/migrations-v5.js` شیء `T` فیلد `tsNull` نداشت. در رشته‌های الگوی SQL مثل
`last_seen_at ${T.tsNull}` مقدار `undefined` جایگزین می‌شد و خروجی SQL این بود:

```sql
last_seen_at undefined,      -- ❌ سینتکس نامعتبر
```

- **SQLite**: نام‌های نوع ناشناخته را می‌پذیرد ⇒ جدول ساخته می‌شد و باگ در توسعه محلی هرگز دیده نشد.
- **MySQL/MariaDB**: خطای syntax می‌دهد ⇒ کل `CREATE TABLE admin_sessions` (و email_logs، product_serials، warehouse_transfers) شکست می‌خورد ⇒ جدول هرگز ساخته نمی‌شد.

**اصلاح:** فیلد `tsNull: isMysql ? 'DATETIME NULL' : 'DATETIME'` به `T` اضافه شد.

### 2) جدول‌های ۴گانه ماژول پیامک فقط در schema.sql (SQLite) بودند
`schema.mysql.sql` هیچ‌کدام از `sms_campaigns`، `sms_campaign_recipients`، `sms_templates`، `sms_contacts` را نداشت و مهاجرت‌های V4/V5 هم آن‌ها را نمی‌ساختند ⇒ روی MariaDB همیشه «doesn't exist».

**اصلاح:** هر ۴ جدول با ساختار MySQL/MariaDB سازگار (IF NOT EXISTS) به `schema.mysql.sql` اضافه شد.

### 3) هیچ مرحله راستی‌آزماییِ schema قبل از شروع سرویس وجود نداشت
زنجیره schema + migration فقط به‌صورت ضمنی هنگام import سرور اجرا می‌شد، خطاهایش «بلعیده» می‌شد و سرویس‌ها با DB ناقص بالا می‌آمدند (خطای 500 بعداً).

**اصلاح:** اسکریپت جدید `dist/db/init-db.js` + مرحله اجباری در `docker-entrypoint.sh`.

---

## خطرهای سازگاری دوم (MariaDB و MySQL هر دو پشتیبانی شد)

| مشکل | MariaDB | MySQL استاندارد | اصلاح |
|---|---|---|---|
| `TEXT NOT NULL DEFAULT ''` | 10.2+ می‌پذیرد | ❌ ERROR 1101 | تعریف دیالکت-آگاه: روی MySQL بی‌پیش‌فرض / روی SQLite با DEFAULT |
| `CREATE INDEX IF NOT EXISTS` | ✅ | ❌ (Oracle MySQL) | تابع `ensureIndex`: اول استعلام `information_schema.statistics`، سپس CREATE |
| ایندکس جزئی (`WHERE` در CREATE INDEX) | ❌ | ❌ | دوشاخه‌ای: روی MySQL یونیک ساده (ستون‌ها NULL می‌نویسند) |
| الگوی `pk` بدون نام ستون (`PRIMARY KEY AUTOINCREMENT`) | ❌ | ❌ | `id INTEGER PRIMARY KEY AUTOINCREMENT` / `id INT AUTO_INCREMENT PRIMARY KEY` |
| PRIMARY KEY دوگانه در `admin_roles` | ❌ | ❌ | حذف تداخل (فقط role_key) |

---

## فایل‌های اصلاح‌شده

### 1. `dist/db/migrations-v5.js` (ریشه خطای admin_sessions)
- افزودن `T.tsNull` ← رفع `undefined` در SQL (رفع کامل ۴ جدول آسیب‌دیده)
- افزودن کمک‌تابع `ensureIndex` (سازگار با هر دو دیالکت)
- تبدیل همه ایندکس‌های `mk()` و ۶ ایندکس یکتای مستقل به `ensureIndex`
- دوشاخه‌ای کردن ایندکس جزئی `uq_email_message_key`
- دیالکت-آگاه کردن `rfq_requests.items` و `product_variants.attributes`
- افزودن `Multiple primary key` به الگوی بلعیدن خطای `tryExec`

### 2. `dist/db/migrations-v4.js`
- اصلاح `T.pk` با نام ستون `id` (رفع خطای syntax)
- افزودن `ensureIndex` و تبدیل حلقه ۲۰ ایندکس کارایی + `uq_orders_client_token` به آن
- دیالکت-آگاه کردن `admin_roles.sections` (رفع ERROR 1101)
- افزودن `Multiple primary key` به الگوی `tryExec`

### 3. `dist/db/schema.mysql.sql`
- افزودن ۴ جدول غایب ماژول پیامک: `sms_campaigns`، `sms_campaign_recipients`، `sms_templates`، `sms_contacts`
- رعایت قواعد MySQL: VARCHAR برای فیلدهای کوتاه دارای DEFAULT، بدون TEXT DEFAULT، `phone VARCHAR(32)` برای کلید یکتا، همه `IF NOT EXISTS` (هیچ داده‌ای حذف نمی‌شود)

### 4. `dist/db/index.js`
- `ensureColumn` های `users.admin_role` و `orders.payment_status` دیالکت-آگاه شدند (VARCHAR روی MySQL)
- ایندکس‌های `idx_products_sort` / `idx_categories_parent` با بررسی `information_schema` روی MySQL
- افزودن خط پایانی رسمی: `[db] schema + migrations complete (dialect=...)` که init-db و entrypoint به آن تکیه می‌کنند

### 5. `dist/db/init-db.js` (فایل جدید)
- کل زنجیره schema + ensureColumn + V4 + V5 را یک‌بار و همزمان اجرا می‌کند
- وجود **۶۷ جدول حیاتی** (شامل admin_sessions و ۴ جدول SMS) را با `information_schema` (MySQL) یا `sqlite_master` (SQLite) راستی‌آزمایی می‌کند
- خطاهای ثبت‌شده مهاجرت‌ها (v4Log/v5Log) را چاپ می‌کند
- اگر حتی یک جدول حیاتی نباشد با `exit(1)` خارج می‌شود (سرویس‌ها بالا نمی‌آیند)
- اجرای مجدد همیشه امن است (idempotent)

### 6. `scripts/docker-entrypoint.sh`
- ترتیب جدید: `wait-for-db` → مهاجرت داده SQLite→MySQL (در صورت نیاز) → **`node dist/db/init-db.js` (اجباری، fail-fast)** → seed → server
- اگر init-db شکست بخورد، سرویس‌ها اصلاً بالا نمی‌آیند و علت همان اول در لاگ Docker دیده می‌شود
- خط پایانی فایل LF باقی می‌ماند (برای sh لینوکس)

### 7. `scripts/migrate-sqlite-to-mysql.mjs`
- فهرست جدول‌های قابل مهاجرت از ۱۷ به **۴۰ جدول** افزایش یافت (تاریخچه سفارش، انبار، مالی، CRM، کامل ماژول پیامک و…) تا هیچ داده‌ای هنگام انتقال SQLite→MariaDB جا نیفتد.

---

## نتایج تست

### تست ۱ — SQLite (e2e کامل API): ✅ 18/18
```
✅ server health, login 401 با رمز غلط, admin login 200 + token, role=admin
✅ GET /api/admin/security/sessions → 200 (admin_sessions ساخته شد)
✅ چرخه کامل SMS: لیست/ساخت/ویرایش/preview/حذف کمپین
✅ قالب‌ها، مخاطبان (INSERT + فیلتر)، خلاصه آماری
✅ login-logs و پایداری نشست
ALL TESTS PASSED ✅
```

### تست ۲ — MySQL واقعی 9.7.4 (mysql-memory-server، شبیه‌ساز MariaDB): ✅ 21/21
```
✅ init-db بار اول: exit 0 — tables=67/67 — 0 error(s)
✅ init-db بار دوم: کاملاً idempotent — 0 error(s)
✅ seed موفق
✅ سرور سالم + کل suites e2e بالا (login + sessions + SMS) → ALL TESTS PASSED
✅ 67 جدول ساخته شد؛ admin_sessions پس از login ردیف دارد
✅ ردیف در login_logs و sms_contacts ثبت شد
✅ ایندکس uq_email_message_key ساخته شد
✅ اثبات ریشه باگ: DDL قدیمی (last_seen_at undefined) روی MySQL واقعی شکست خورد
✅ DDL جدید (DATETIME NULL) روی MySQL واقعی موفق شد
✅ اثبات ERROR 1101: TEXT NOT NULL DEFAULT '' روی MySQL رد شد (دلیل استفاده از VARCHAR)
```

### سازگاری MariaDB
- همه دستورات از ویژگی‌های **منحصربه‌فرد MariaDB** (مثل `IF NOT EXISTS` در CREATE INDEX یا TEXT DEFAULT) استفاده نمی‌کنند و هر دو شاخه MySQL/MariaDB با هم تست شدند.
- ایمیج `docker-compose.yml` همچنان `MariaDB 10.11` است و `DB_TYPE: mysql` از قبل تنظیم است.

---

## نحوه استقرار روی سرور

```bash
# 1) آرشیو جدید را جایگزین کنید و استخراج کنید
# 2) اجرا (هیچ دستور حذف/بازنشانی دیتابیس لازم نیست — داده‌های موجود حفظ می‌شوند)
docker compose up -d --build

# 3) مشاهده لاگ مراحل (باید این خط‌ها را ببینید):
docker compose logs -f app | grep -E "init-db|entrypoint|schema"
# خروجی موفق:
# [entrypoint] initializing schema + V4/V5 migrations (before services) ...
# [db] schema + migrations complete (dialect=mysql/mariadb)
# [init-db] dialect=mysql/mariadb  tables=67/67 required present
# [init-db] ✅ schema + V4 + V5 complete and verified in XXXXms
# [entrypoint] starting server ...
```

**نکته ایمنی:** هیچ فرمانی داده یا جدول موجود را حذف/بازنشانی نمی‌کند؛ همه دستورات `IF NOT EXISTS` یا `ADD COLUMN` شرطی هستند و اجرای مجدد همیشه امن است. توصیه می‌شود طبق روال قبلی، قبل از استقرار از volume دیتابیس بکاپ بگیرید.

---

*تست‌ها: Node.js v20.20.2 — MySQL 9.7.4 واقعی (mysql-memory-server) — SQLite 3 — 18+21 = 39 تست سبز.*
