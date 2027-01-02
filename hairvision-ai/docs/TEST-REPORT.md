# گزارش تست و تضمین کیفیت — HairVision

تاریخ: ۲۰۲۶-۱۲-۰۳ · نسخه: 1.0.0 · بستر تست: Chromium headless (agent-browser) + اجراکننده تست داخلی

## ۱. خلاصه

| سنجه | مقدار |
|---|---|
| کل تست‌های خودکار داخلی | **41** |
| پاس‌شده | **41** ✅ |
| ناموفق | **0** |
| صفحات بازدیدشده در مرورگر | ۱۴ عمومی + ۱۲ داشبورد مشتری + ۹ آرایشگر + ۱۲ ادمین |
| خطای کنسول پس از رفع اشکال | **0** |
| سرریز افقی در 375px | **0** (سه صفحه بررسی شد: خانه/گالری/رزرو/ورود/FAQ/تعرفه) |
| باگ‌های یافت‌شده و رفع‌شده | **8** (فهرست بخش ۳) |

## ۲. فهرست ۴۱ تست خودکار (داخل اپ: `#/admin/diagnostics`)

| # | تست | نتیجه |
|---|---|---|
| 1 | data: catalog has ≥ 100 hairstyles | ✅ (۱۰۵) |
| 2 | data: catalog integrity (unique ids, 7 shape affinities, valid fields) | ✅ |
| 3 | data: 4 subscription plans seeded | ✅ |
| 4 | i18n: fa/en/ar key parity | ✅ |
| 5 | crypto: password hash roundtrip | ✅ |
| 6 | auth: register validation (weak password → 422) | ✅ |
| 7 | auth: duplicate email → 409 | ✅ |
| 8 | auth: login wrong password → 401 | ✅ |
| 9 | auth: login ok → tokens + role | ✅ |
| 10 | auth: refresh token works | ✅ |
| 11 | security: customer cannot access admin API (RBAC 403) | ✅ |
| 12 | security: unauthenticated request → 401 | ✅ |
| 13 | security: rate limiter blocks after 6 attempts | ✅ |
| 14 | rec: engine returns 10 ranked + alternatives (deterministic) | ✅ |
| 15 | rec: explainability — reasons present for shape match | ✅ |
| 16 | ai: synthetic oval ratios → oval | ✅ |
| 17 | ai: synthetic round ratios → round | ✅ |
| 18 | ai: synthetic square ratios → square | ✅ |
| 19 | ai: synthetic heart ratios → heart | ✅ |
| 20 | ai: quality check rejects dark image | ✅ |
| 21 | security: XSS escaping works | ✅ |
| 22 | booking: Friday closed → no slots; open weekday → slots | ✅ |
| 23 | booking: double-booking prevention (409) | ✅ |
| 24 | booking: cancel frees the slot again | ✅ |
| 25 | booking: barber can confirm & complete (status flow + history) | ✅ |
| 26 | notify: appointment actions create notifications | ✅ |
| 27 | quota: free plan scan quota enforced (402) | ✅ |
| 28 | security: invalid file type rejected (422) | ✅ |
| 29 | admin: dashboard stats computed | ✅ |
| 30 | admin: settings persistence | ✅ |
| 31 | admin: hairstyle CRUD | ✅ |
| 32 | privacy: failed scan never keeps the image | ✅ |
| 33 | privacy: consent record written | ✅ |
| 34 | export: user data export works | ✅ |
| 35 | barber: customer CRUD + notes | ✅ |
| 36 | roles: barber cannot promote himself to admin (RBAC) | ✅ |
| 37 | pay: monthly upgrade charges base + 10% VAT and activates plan | ✅ |
| 38 | pay: annual upgrade applies 20% discount + 10% VAT | ✅ |
| 39 | pay: declined gateway records failed payment, plan unchanged | ✅ |
| 40 | pay: credit pack purchase adds balance; bad pack 404 | ✅ |
| 41 | pay: expired subscription downgrades to free + notify | ✅ |

تست‌ها روی یک snapshot عمیق از فروشگاه داده اجرا و پس از پایان کامل بازیابی می‌شوند — داده واقعی دست‌نخورده می‌ماند.

**پایدارسازی اجراکنندهٔ تست:** در شروع هر اجرا، سطل‌های rate-limiter خالی می‌شوند تا لاگین‌های دستیِ قبل از اجرا، تست‌های احراز هویت را به خطا نیندازند. تست سهمیهٔ اسکن، پلن مشتری را صریحاً روی «رایگان» می‌گذارد و با `finally` همیشه پاک‌سازی می‌شود تا اگر کاربر در استفادهٔ واقعی روی پلن پولی باشد، نتیجهٔ تست قطعی بماند. سه اجرای متوالی با بارگذاری تازهٔ صفحه: ۴۱/۴۱ پاس.

## ۳. باگ‌های یافت و رفع‌شده در طول ساخت (root cause → fix → re-test)

| # | باگ | علت ریشه‌ای | اصلاح | تست مجدد |
|---|---|---|---|---|
| 1 | خطای تایپی در کلید دیکشنری فارسی (`gallery.diff`) | تایپ دستی | اصلاح کلید | i18n parity ✅ |
| 2 | خطای اجرا در مسیر `POST face-scans` (insert/push روی جدول ناموجود) | کد بقایای بازنویسی | حذف سه خط no-op | اسکن موفق ✅ |
| 3 | «چهره خیلی کوچک» برای همه تصاویر | bbox لندمارک نرمال‌شده است ولی بر ارتفاع پیکسلی تقسیم می‌شد | `rel = faceBox.h` | اسکن واقعی MediaPipe موفق ✅ |
| 4 | 401 برای همه کارهای احرازشده پس از رفرش صفحه | رجیستری توکن فقط در حافظه بود | اعتبارسنجی stateless توکن از رکورد نشست ذخیره‌شده (معادل JWT) | رفرش → کار می‌کند ✅ |
| 5 | سه صفحه ادمین خالی (Invalid time value) | کاربران Seed بدون `createdAt` | افزودن به Seed + backfill در boot | dashboard/reports/health ✅ |
| 6 | توضیحات مدل‌های مو تک‌حرف نمایش داده می‌شد | نقشه فیلدهای تاپل HAIR_RAW اشتباه (minutes=t[14] به‌جای t[15]) | اصلاح نگاشت desc/tip/minutes | تست 1/2 + گالری ✅ |
| 7 | سرریز افقی 484px در موبایل | عرض topbar و stepbar در 375px | CSS فشرده موبایل + پنهان‌کردن متن برند در <640px | 375/375 در ۶ صفحه ✅ |
| 8 | دو خطای کنسول در Diagnostics و `undefined.catch` | اجرای موازی runDiag پس از رفرش + صفحات sync بدون Promise | گارد runStamp/null + `Promise.resolve(fn)` | 0 خطای کنسول ✅ |

## ۴. تست مرورگری دستی (E2E با agent-browser)

- **ناوبری کامل**: ۱۴ صفحه عمومی + هر ۳۳ صفحه داشبوردی هر سه نقش — همه با محتوای واقعی رندر شدند (بدون empty view).
- **ثبت‌نام/ورود**: ورود با سه حساب نمایشی از UI؛ نقش‌ها به داشبورد درست هدایت شدند؛ خروج کار می‌کند.
- **جریان رزرو واقعی**: انتخاب سالن → خدمت → روز (جمعه به‌درستی بسته) → اسلات → تأیید → رکورد `pending` ثبت شد، اسلات از دسترس خارج شد، اعلان برای مشتری و سالن ساخته شد.
- **جریان اسکن واقعی**: تصویر آزمایشی → MediaPipe واقعاً از CDN بارگذاری شد → ۴ اندازه‌گیری + فرم + اطمینان (خروجی JSON ساخت‌یافته) → توصیه‌ها (۱۰+۴ کارت با امتیاز).
- **Try-On**: overlay قبل/بعد تولید و ذخیره شد؛ واترمارک MOCK در حالت آزمایشی.
- **RTL/LTR**: fa(rtl) / ar(rtl) / en(ltr) — جهت، فونت و چیدمان درست.
- **دسترس‌پذیری پایه**: aria-label روی برند/دکمه‌های آیکونی، focus-visible، متن جایگزین برای تصاویر placeholder.

## ۵. تست‌های نیازمند زیرساخت که در این محیط اجرا نشدند (شفاف)

| تست | دلیل | جایگزین انجام‌شده |
|---|---|---|
| Playwright E2E روی استک کامل (Next.js+FastAPI+Postgres) | محیط تحویل، سرویس دائمی/داکر ندارد | E2E واقعی روی کل اپ با مرورگر headless |
| Test migrations/constraints در PostgreSQL واقعی | همان دلیل | معادل‌های منطقی در تست‌های 22-25 (تداخل، بازیابی اسلات) + نقشه نگاشت در ARCHITECTURE |
| لود/استرس و کش Redis | همان دلیل | rate limit و سهمیه‌ها منطقاً تست شدند |
| تست ارائه‌دهنده واقعی پرداخت/تولید AI | نیازمند کلید API واقعی | آداپتور MOCK با واترمارک + پیام خطای شفاف |

## ۶. وضعیت آماده‌سازی تولید

- ✅ همه جریان‌های محصول اصلی کار می‌کنند و تست شده‌اند.
- ⚠️ برای Production: مهاجرت به استک بک‌اند طبق `ARCHITECTURE.md` (Argon2، JWT امضادار، Redis، S3، مانیتورینگ) ضروری است.
- ❌ ادعای «۱۰۰٪ تولیدی» نداریم — این نسخه **دموی کامل و کارکردی** با منطق AI/تجاری واقعی است.

## ۳. اشکالات واقعی کشف‌شده در این دور و اصلاحات (۲۰۲۶-۱۲-۰۳)

در تلاش برای اجرای پایدار مجموعه، چهار اشکال واقعی پیدا و رفع شد:

1. **rate-limiter و تست‌های احراز هویت:** لاگین‌های دستیِ قبل از اجرا، سهمیهٔ ۶ لاگین در دقیقه را پر می‌کرد و تست‌های زنجیره‌ای session را می‌شکست → در شروع هر اجرا سطل‌های limiter خالی می‌شوند.
2. **تست سهمیهٔ اسکن وابسته به پلن کاربر:** با پلن پولیِ واقعیِ کاربر، تست 402 به خطای 500 تبدیل می‌شد و cleanup اجرا نمی‌شد و به تست‌های بعدی نشت می‌کرد → تست پلن را صریحاً روی رایگان می‌گذارد و با `finally` همیشه پاک‌سازی می‌کند.
3. **زمان‌بندی احراز هویت در `api()`:** توکن از `S.session` بعد از تأخیر شبیه‌سازی‌شدهٔ شبکه خوانده می‌شد (نه لحظهٔ فراخوانی) → capture در ورودی تابع؛ اکنون auth دقیقاً به sessionِ لحظهٔ call تعلق می‌گیرد.
4. **اجرای همزمان runDiag:** `renderDiagnostics` خودش تست‌ها را اجرا می‌کند و فراخوانی دستیِ دوم، دو اجرا را با `S.session` سراسری قاطی می‌کرد (منشأ تمام خطاهای گذرای RBAC/booking/CRUD) → گارد `_diagRunning` + رندر نتایج به باکس زندهٔ DOM.

**نتیجه:** ۴۱/۴۱ پایدار (سه اجرای متوالی با بارگذاری تازه + اجرای مجدد روی همان صفحه). سه رشتهٔ خطای گذرای قبلی ریشه‌ای توضیح داده و بسته شد.
