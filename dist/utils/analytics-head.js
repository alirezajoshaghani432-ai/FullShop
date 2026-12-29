// =====================================================================
//  2026-12-26 (بخش هفتم): تزریق اسکریپت‌های تحلیل به <head> صفحات عمومی
//  همه اختیاری و فقط با تنظیمات ادمین فعال می‌شوند (پیش‌فرض: هیچ چیزی تزریق
//  نمی‌شود و HTML مثل قبل است). فروشگاه به سرویس بیرونی وابسته نیست.
//  ردیاب داخلی: رفتار ناشناس (بدون PII) — قابل غیرفعال‌سازی با تنظیم
//  analytics_beacon=غیرفعال
// =====================================================================
import { getSetting } from './helpers.js';

function esc(s) {
    return String(s || '').replace(/[^A-Za-z0-9_-]/g, '');
}

export function analyticsHead(settings = null) {
    const get = (k) => String((settings && settings[k]) || getSetting(k, '') || '').trim();
    let out = '';
    // 1) GA4 — فقط با شناسهٔ معتبر
    const ga4 = esc(get('ga4_measurement_id'));
    if (/^G-[A-Z0-9]+$/i.test(ga4)) {
        out += `\n<script async src="https://www.googletagmanager.com/gtag/js?id=${ga4}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga4}',{anonymize_ip:true});</script>`;
    }
    // 2) Microsoft Clarity — فقط با شناسهٔ معتبر
    const clarity = esc(get('clarity_project_id'));
    if (/^[a-z0-9]{6,40}$/i.test(clarity)) {
        out += `\n<script>(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${clarity}");</script>`;
    }
    // 3) ردیاب داخلی (UTM + قیف خرید + خطای JS) — پیش‌فرض فعال، قابل غیرفعال‌سازی
    if (get('analytics_beacon') !== 'غیرفعال') {
        out += `\n<script defer src="/static/js/ncp-analytics.js"></script>`;
    }
    return out;
}
