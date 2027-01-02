# معماری HairVision

## ۱. معماری نسخه نمایشی (این مخزن)

```
┌──────────────────────────────────────────────────────────────┐
│                    app.html (تک‌فایل)                          │
│                                                              │
│  ┌──────────────┐   ┌──────────────────┐   ┌──────────────┐  │
│  │  UI Layer    │──▶│   Api Layer      │──▶│   Store      │  │
│  │  SPA + i18n  │   │  /api/v1/...     │   │ localStorage │  │
│  │  hash-router │◀──│  RBAC+Validation │◀──│  ۲۳ جدول     │  │
│  └──────────────┘   └──────────────────┘   └──────────────┘  │
│         │                    │                    │          │
│  ┌──────────────┐   ┌──────────────────┐   ┌──────────────┐  │
│  │  AI Engine   │   │  Auth (SHA-256)  │   │  Audit Log   │  │
│  │  MediaPipe   │   │  access/refresh  │   │  Rate limit  │  │
│  │  in-browser  │   │  tokenPair()     │   │  Quotas      │  │
│  └──────────────┘   └──────────────────┘   └──────────────┘  │
└──────────────────────────────────────────────────────────────┘
```

**چرا تک‌فایل؟** محیط تحویل این پروژه از اجرای سرویس‌های دائمی (PostgreSQL/Redis/Node server) پشتیبانی نمی‌کند. برای اینکه «هر دکمه واقعاً کار کند»، کل منطق بک‌اند به‌صورت یک لایه `Api` با همان قرارداد REST درون مرورگر پیاده شده است. تمام منطق‌های حیاتی (طبقه‌بندی فرم صورت، امتیازدهی، اسلات‌گیری، سهمیه‌ها، RBAC) **دقیقاً همان توابعی هستند که در بک‌اند تولیدی استفاده می‌شوند** — یعنی مهاجرت، انتقال منطق نیست بلکه فقط تعویض بستر است.

## ۲. نقشه جداول داده (Store → PostgreSQL)

| جدول در Store | جدول PostgreSQL | نکته |
|---|---|---|
| `users` | `users` + `user_profiles` | prefs/consents در تولید جدول جدا می‌شوند |
| `salons`, `services` | `salons`, `salon_services` | |
| `workingHours`, `blockedDates` | `salon_working_hours`, `salon_blocked_dates` | |
| `customers`, `notes` | `customers`, `customer_notes` | دفتر مشتری آرایشگر |
| `faceScans`, `faceAnalyses` | `face_scans`, `face_analysis_results` | تصویر در تولید به S3 با لینک موقت |
| `recommendations` | `recommendations` + `hairstyle_compatibility` | |
| `tryons` | `virtual_tryons` | |
| `favorites` | `favorites` | |
| `appointments`, `apptHistory` | `appointments`, `appointment_status_history` | UNIQUE(salon_id,date,time) در تولید |
| `subscriptions`, `plans`, `payments` | `subscription_plans`, `subscriptions`, `payments` | |
| `notifications` | `notifications` | |
| `reviews`, `tickets` | `reviews`, `support_tickets` | |
| `auditLogs` | `audit_logs` | |
| `settings` | `system_settings` | |
| `aiUsage` | `ai_usage_logs` | |
| `customHairstyles` | `hairstyles` (رکوردهای مدیر) | |
| — | `roles`, `permissions`, `user_roles` | در نمایشی به آرایه `roles[]` ساده شده |
| — | `hairstyle_categories`, `hairstyle_tags` | در نمایشی به فیلد `category` و `tags[]` |

## ۳. نقشه مهاجرت به استک تولیدی

### بک‌اند (FastAPI)
- هر `route(method, pattern, roles, handler)` به یک endpoint FastAPI با همان path و همان شکل خطا (`{status, code, message}`) تبدیل می‌شود. لیست کامل: `docs/API-SPEC.md`.
- `hashPw` → **Argon2id** (`argon2-cffi`)؛ ساختار salt+hash حفظ شده است.
- `tokenPair` → JWT امضادار (access 30min / refresh 7d)؛ رفتار stateless قبلاً شبیه‌سازی شده است.
- `rateLimit` → Redis token bucket (`INCR` + `EXPIRE`).
- `availableSlots` → همان تابع، به‌علاوه `SELECT ... FOR UPDATE` و `UNIQUE(salon_id, date, time)` برای جلوگیری از رزرو تکراری در سطح DB.
- سهمیه‌ها (`monthUsage`) → جدول `ai_usage_logs` با ایندکس `(user_id, kind, ts)`.

### فرانت‌اند (Next.js)
- صفحات ۱:۱ به مسیرهای App Router نگاشت می‌شوند (`#/gallery` → `/gallery`).
- کامپوننت‌های UI (Toast/Modal/Table/Empty) به shadcn/ui + Tailwind منتقل می‌شوند؛ کلاس‌های CSS فعلی مرجع طراحی هستند.
- i18n: دیکشنری `I18N` مستقیماً به `next-intl` منتقل می‌شود (کلیدها یکسان‌اند).
- PWA: افزودن manifest + service worker (کش مدل MediaPipe برای کار offline).

### سرویس AI
- `ensureLandmarker` + `runAnalysis` همان‌جا در مرورگر می‌ماند (کاهش بار سرور و حفظ حریم خصوصی).
- `callAiProvider` → آداپتور سمت سرور (FastAPI) با پشتیبانی از چند ارائه‌دهنده؛ کلیدها فقط در env سرور.
- صف پردازش: Redis + worker برای تولید تصویر؛ retry با backoff.

### زیرساخت
```
docker-compose:  frontend(Next.js) · backend(FastAPI+Uvicorn) · worker
                 postgres:16 · redis:7 · nginx (TLS, gzip, static)
backups:         pg_dump روزانه → S3 با lifecycle
logging:         JSON structured → Loki/CloudWatch
health:          /healthz (DB+Redis+disk) و /readyz
```

## ۴. جریان‌های کلیدی

### اسکن چهره
```
رضایت → آپلود/دوربین → چرخش/زوم → [کیفیت: ≥300px، روشنایی 45-215، Laplacian>40، چهره≥18% ارتفاع]
→ MediaPipe(1 چهره) → اندازه‌گیری L/F/C/J → softmax روی ۷ فرم → ذخیره JSON ساخت‌یافته
→ موتور توصیه → Top-10 + جایگزین‌ها با دلایل
```
اسکن ناموفق ⇒ رکورد اسکن `deleted:true` و تصویر پاک می‌شود (تست‌شده).

### نوبت‌دهی
```
انتخاب سالن/خدمت → روز → اسلات آزاد (ساعات − استراحت − رزرو − گذشته)
→ POST appointments → بررسی مجدد درون «تراکنش» → 409 در صورت تداخل
→ اعلان به مشتری و آرایشگر → Audit log
```

## ۵. تصمیم‌های طراحی قابل توجه

1. **امتیازدهی قطعی و قابل توضیح**: `scoreHairstyle` pure است؛ همان ورودی همان خروجی. وزن‌ها: فرم صورت ۳۴٪، جنس مو ۱۶٪، طول ۱۲٪، نگهداری ۱۲٪، محبوبیت ۸٪، سبک ۱۰٪، تناسب جنسیتی ۸٪ + پاداش خط مو. هر عامل فعال به «دلایل پیشنهاد» اضافه می‌شود.
2. **طبقه‌بندی فرم با احتمال نرم‌شده**: به‌جای if/else سخت، توابع گاوسی روی ۴ نسبت + softmax ⇒ درصد اطمینان واقعی و رتبه دوم (`runner_up`) برای شفافیت.
3. **صادق‌بودن Try-On**: پیش‌نمایش هم‌پوشانی صریحاً «تولید AI نیست» برچسب می‌خورد؛ حالت MOCK خروجی با واترمارک MOCK می‌دهد.
4. **مدل در مرورگر**: حریم خصوصی قوی‌تر + هزینه سرور صفر برای اسکن؛ سقوط با برچسب «حالت تقریبی» به‌جای خطای خام.
