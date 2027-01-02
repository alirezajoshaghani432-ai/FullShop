# API-SPEC — قرارداد REST پیاده‌شده در لایه Api

تمام مسیرهای زیر در `app.html` پیاده شده‌اند (تابع `api(method, path, body)` و جدول `ROUTES`) و ۱:۱ به بک‌اند تولیدی (FastAPI) نگاشت می‌شوند. پیشوند همه مسیرها در تولید: `/api/v1/`.

**شکل پاسخ خطا (یکسان در همه مسیرها):**
```json
{ "error": { "status": 403, "code": "forbidden", "message": "..." } }
```

**احراز هویت:** `Authorization: Bearer <access>` — access ۳۰ دقیقه، refresh ۷ روز.

---

## Auth
| متد | مسیر | دسترسی | بدنه / خروجی |
|---|---|---|---|
| POST | `auth/register` | عمومی (rate limit 6/min) | `{name,email,phone,password,role:customer\|barber,salonName?,city?,gender?}` → `{user, salon?, access, refresh}` — رمز: ≥۸ کاراکتر، حرف+عدد |
| POST | `auth/login` | عمومی (rate limit 6/min) | `{email,password}` → `{user, access, refresh}` |
| POST | `auth/refresh` | عمومی | `{refresh}` → `{access, refresh}` (چرخش توکن) |
| POST | `auth/logout` | عمومی | ابطال جفت توکن |
| POST | `auth/forgot-password` | عمومی | `{email}` → `{sent:true, demoCode}` — در تولید ایمیل واقعی |
| POST | `auth/reset-password` | عمومی | `{email, code, password}` |
| GET | `auth/me` | کاربر | پروفایل جاری (بدون salt/hash) |

## Self-service
| متد | مسیر | توضیح |
|---|---|---|
| PUT | `me/profile` | `{name?, phone?, city?, gender?}` |
| PUT | `me/prefs` | ترجیحات کامل مو (`hairType, maint, lengthPref, vibe, hairline, density, gender`) |
| POST | `me/consent` | ثبت رضایت `{kind}` با timestamp |
| GET | `me/export` | خروجی JSON همه داده کاربر |
| DELETE | `me/account` | حذف کامل (تصاویر، تحلیل‌ها، علاقه‌مندی‌ها، سالن و…) |

## Face scans
| متد | مسیر | توضیح |
|---|---|---|
| POST | `face-scans` | `{imageData(dataURL), consented:true, source}` → `{scan, analysis}` — خطاهای 402 سهمیه / 403 رضایت / 422 کیفیت (`quality` با پیام دقیق). اسکن ناموفق ⇒ حذف تصویر |
| GET | `face-scans` | لیست با pagination |
| GET | `face-scans/{id}` | اسکن + آخرین تحلیل |
| DELETE | `face-scans/{id}` | حذف نرم + پاک‌کردن تصویر |

خروجی `analysis.result` (نمونه واقعی):
```json
{
  "face_shape": "oval", "confidence": 0.92,
  "face_length": 185, "forehead_width": 140, "cheekbone_width": 155, "jaw_width": 132,
  "ratios": {"length_to_cheek": 1.49, "forehead_to_cheek": 0.9, "jaw_to_cheek": 0.85, "forehead_to_jaw": 1.05},
  "runner_up": "rectangle",
  "probabilities": {"oval": 0.71, "rectangle": 0.12, "...": "..."},
  "recommendation_summary": "…", "hair_traits": {"visible": true, "colorGroup": "dark"}
}
```

## Recommendations
| متد | مسیر | توضیح |
|---|---|---|
| POST | `recommendations` | `{analysisId?, prefs?}` → `{items:[10 × {hairstyleId, score, reasons[]}], alternatives:[4], context}` — قطعی و قابل توضیح |
| GET | `recommendations/{id}` | بازیابی یک پیشنهاد ذخیره‌شده |

## Hairstyles
| متد | مسیر | دسترسی |
|---|---|---|
| GET | `hairstyles?q&gender&cat&len&hair&sort&page&limit` | عمومی — ۱۰۵ رکورد |
| GET | `hairstyles/{id}` | عمومی + ۴ مدل مشابه |
| POST / PUT / DELETE | `hairstyles[/{id}]` | admin/super — مانا (در `customHairstyles` ذخیره می‌شود) |

## Favorites / Try-on
| متد | مسیر | توضیح |
|---|---|---|
| GET/POST/DELETE | `favorites[/{id}]` | سهمیه پلن اعمال می‌شود |
| POST | `virtual-tryons` | `{scanId, hairstyleId, color, kind: overlay\|ai\|mock}` — kind=ai نیازمند ارائه‌دهنده تنظیم‌شده؛ بدون آن 502 `ai_unavailable` |
| GET / DELETE | `virtual-tryons[/{id}]` | |

## Barbers / Salons
| متد | مسیر | توضیح |
|---|---|---|
| GET | `barbers?q` | عمومی — سالن‌های تأییدشده + خدمات |
| GET | `barbers/{id}` | عمومی — جزئیات، نظرات، ساعات کاری |
| GET | `barbers/{id}/availability?date=YYYY-MM-DD` | عمومی — اسلات‌های آزاد |
| PUT | `barbers/profile` | barber — پروفایل، خدمات، ساعات، روزهای مسدود |

## Customers (مدیریت آرایشگر)
| متد | مسیر | توضیح |
|---|---|---|
| GET/POST | `customers?q` | barber |
| PUT/DELETE | `customers/{id}` | barber (مالکیت بررسی می‌شود) |
| GET/POST | `customers/{id}/notes` | یادداشت‌های خصوصی |

## Appointments
| متد | مسیر | توضیح |
|---|---|---|
| POST | `appointments` | `{salonId, serviceId, date, time}` → دو لایه بررسی تداخل → 409 `slot_conflict` |
| GET | `appointments?status&page` | نقش‌محور: مشتری=خودش، آرایشگر=سالن، admin=همه |
| PUT | `appointments/{id}` | `{status}` یا `{action:reschedule, date, time}` — مشتری فقط `cancelled` |
| DELETE | `appointments/{id}` | لغو + اعلان |

## Subscriptions / Payments
| متد | مسیر | توضیح |
|---|---|---|
| GET | `subscriptions/me` | پلن + مصرف ماه جاری |
| POST | `subscriptions/upgrade` | `{planCode}` → تراکنش آزمایشی + فعال‌سازی |

## Notifications / Tickets / Reviews
| متد | مسیر | توضیح |
|---|---|---|
| GET | `notifications` | + شمار unread |
| POST | `notifications/read-all` | |
| POST | `tickets` | عمومی — از صفحه تماس |
| GET/PUT | `tickets[/{id}]` | admin |
| POST | `reviews` | `{salonId, stars, text}` — میانگین سالن به‌روز می‌شود |

## Admin
| متد | مسیر | توضیح |
|---|---|---|
| GET | `admin/dashboard` | آمار کل + روند ۷ روزه + حجم داده |
| GET | `admin/users?role&q` | + PUT (status/role/plan) + DELETE (فقط super) |
| GET | `admin/reports` | همان داشبورد برای گزارش‌گیری |
| GET | `admin/logs` | Audit log |
| GET | `admin/ai-usage` | مصرف AI |
| PUT | `admin/settings` | `retentionDays, maintenance, allowRegistration, siteNotice` |

**Rate limitها:** login/register/forgot/reset = ۶ تلاش در ۶۰ ثانیه (کلید per-email).
**سهمیه‌های پلن:** free: 5 اسکن/۰ اعتبار تولید/۲۰ علاقه‌مندی — pro: 50/10/500 — barber: 200/30/2000 — salon: 1000/100/10000.

### اشتراک و پرداخت (به‌روزشده)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/subscriptions/me` | JWT | پلن فعال + مصرف ماهانه + `balance` (اعتبار خریداری‌شده) |
| POST | `/api/v1/subscriptions/upgrade` | JWT | `{planCode, months: 1\|12, cardLast4, status}` — قیمت سمت سرور محاسبه می‌شود: سالانه ۲۰٪ تخفیف + ۱۰٪ VAT. `status: "failed"` تراکنش ناموفق را ثبت می‌کند و پلن را تغییر نمی‌دهد |
| POST | `/api/v1/subscriptions/credits` | JWT | `{packId, cardLast4, status}` — خرید پکیج اعتبار (`pk8`: ۸ اعتبار ۹۹٬۰۰۰؛ `pk20`: ۲۰ اعتبار ۱۹۰٬۰۰۰) و افزودن به `creditBalance` کاربر |
| GET | `/api/v1/subscriptions/packs` | عمومی | فهرست پکیج‌های اعتبار |
| PUT | `/api/v1/admin/plans/{id}` | admin/super | `{price}` ویرایش قیمت ماهانهٔ پلن (۴۲۲ برای قیمت نامعتبر) |
| POST | `/api/v1/admin/broadcast` | admin/super | `{titleFa…, bodyFa…}` اطلاعیه همگانی به همهٔ کاربران فعال |

**مدل درآمد:** اشتراک ماهانه/سالانه (تخفیف ۲۰٪ سالانه، VAT ۱۰٪ در صورت‌حساب) + پکیج اعتبار تولید تصویر برای کاربران رایگان. اعتبار خریداری‌شده فقط وقتی مصرف می‌شود که سهمیهٔ ماهانهٔ پلن تمام شده باشد. پرداخت از درگاه آزمایشی می‌گذرد؛ هر تراکنش با `ref: PAY-…`، `cardLast4` و وضعیت success/failed در جدول `payments` ثبت می‌شود. اشتراک منقضی‌شده در boot به پلن رایگان بازمی‌گردد و به کاربر اطلاع‌رسانی می‌شود.

