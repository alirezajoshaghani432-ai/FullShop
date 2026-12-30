// =====================================================================
//  تحلیل رفتار (2026-12-26) — قیف خرید، پربازدیدها، سبد رهاشده، UTM،
//  نرخ تبدیل + تنظیمات GA4/Clarity (تزریق اختیاری به صفحات عمومی)
//  مسیر: /admin/analytics   |   API: /api/admin/analytics/overview
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

export function adminAnalyticsPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div>
        <h2 class="text-lg font-bold text-slate-800">تحلیل رفتار کاربران</h2>
        <p class="text-xs text-slate-500 mt-1">داده‌ها به‌صورت ناشناس و تجمیعی جمع می‌شوند (بدون اطلاعات شخصی). ردیاب داخلی با تنظیم <code>analytics_beacon=غیرفعال</code> در تنظیمات خاموش می‌شود.</p>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 p-4">
        <h3 class="font-bold text-sm mb-3">اتصال سرویس‌های تحلیل (اختیاری)</h3>
        <div class="grid sm:grid-cols-3 gap-3 text-sm items-end">
          <div><label class="text-xs text-slate-500">GA4 Measurement ID</label><input id="an-ga4" placeholder="G-XXXXXXXXXX" class="w-full border rounded-lg p-2 mt-1" dir="ltr"></div>
          <div><label class="text-xs text-slate-500">Microsoft Clarity ID</label><input id="an-clarity" placeholder="xxxxxxxx" class="w-full border rounded-lg p-2 mt-1" dir="ltr"></div>
          <div class="flex gap-2"><button id="an-save" class="bg-indigo-600 text-white rounded-lg px-4 py-2 text-xs">ذخیره</button><button id="an-clear" class="border rounded-lg px-3 py-2 text-xs">پاک کردن</button></div>
        </div>
        <p class="text-[10px] text-slate-400 mt-2">پس از ذخیره، اسکریپت‌ها فقط برای بازدیدکنندگان سایت تزریق می‌شوند؛ هیچ دادهٔ شخصی مشتری به سرویس تحلیل ارسال نمی‌شود (anonymize_ip فعال است).</p>
      </div>

      <div id="an-funnel" class="grid grid-cols-2 lg:grid-cols-6 gap-3"></div>
      <div class="grid lg:grid-cols-2 gap-6">
        <div class="bg-white rounded-xl border border-slate-200 p-4"><h3 class="font-bold text-sm mb-2">پربازدیدترین محصولات</h3><div id="an-top"></div></div>
        <div class="bg-white rounded-xl border border-slate-200 p-4"><h3 class="font-bold text-sm mb-2">منابع ورود (UTM)</h3><div id="an-utm"></div></div>
        <div class="bg-white rounded-xl border border-slate-200 p-4"><h3 class="font-bold text-sm mb-2">صفحات با خطای جاوااسکریپت (فرانت‌اند)</h3><div id="an-errors"></div></div>
        <div class="bg-white rounded-xl border border-slate-200 p-4"><h3 class="font-bold text-sm mb-2">سبدهای خرید رهاشده</h3><div id="an-abandoned"></div></div>
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      function fp(n) { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); } }
      function rows(el, arr, cols, emptyText) {
        if (!arr || !arr.length) { $(el).innerHTML = '<p class="text-slate-400 text-center py-3 text-xs">' + (emptyText || 'هنوز داده‌ای جمع نشده است') + '</p>'; return; }
        $(el).innerHTML = '<table class="w-full text-xs"><thead class="text-slate-500 border-b"><tr>' + cols.map(function (c) { return '<th class="p-1.5 ' + (c[2] || 'text-right') + '">' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
          arr.map(function (x) { return '<tr class="border-b border-slate-50">' + cols.map(function (c) { return '<td class="p-1.5 ' + (c[2] || '') + '">' + c[1](x) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
      }
      function load() {
        axios.get('/api/admin/analytics/overview').then(function (r) {
          var d = r.data.data, c = d.counts || {};
          var V = function (k) { return c[k] ? c[k].events : 0; };
          $('an-funnel').innerHTML = [
            ['بازدید', V('visit')], ['مشاهدهٔ محصول', V('product_view')], ['افزودن به سبد', V('add_to_cart')],
            ['شروع تسویه', V('checkout_start')], ['تکمیل سفارش', V('order_complete')],
            ['نرخ تبدیل', d.conversion_rate_percent === null ? '—' : d.conversion_rate_percent + '٪']
          ].map(function (x) { return '<div class="stat-card"><div class="text-xs text-slate-500">' + x[0] + '</div><div class="text-lg font-bold mt-1">' + fp(x[1]) + '</div></div>'; }).join('');
          rows('an-top', d.top_viewed, [['محصول', function (x) { return x.name; }], ['شمارش ردیاب', function (x) { return fp(x.tracked_views); }, 'text-center'], ['مجموع بازدید', function (x) { return fp(x.views); }, 'text-center']]);
          rows('an-utm', d.utm_sources, [['منبع', function (x) { return x.source; }], ['سشن', function (x) { return fp(x.sessions); }, 'text-center'], ['رویداد', function (x) { return fp(x.events); }, 'text-center']]);
          rows('an-errors', d.js_errors, [['مسیر', function (x) { return x.path || '—'; }], ['تعداد', function (x) { return fp(x.n); }, 'text-center']], 'هیچ خطای فرانت‌اندی ثبت نشده ✅');
          $('an-abandoned').innerHTML = '<div class="text-center py-3"><div class="text-2xl font-bold">' + fp(d.abandoned_carts) + '</div><div class="text-xs text-slate-500">سشن با افزودن به سبد بدون تکمیل سفارش</div></div>';
          $('an-ga4').value = d.settings.ga4 || '';
          $('an-clarity').value = d.settings.clarity || '';
        });
      }
      $('an-save').onclick = function () {
        axios.put('/api/admin/settings', { ga4_measurement_id: $('an-ga4').value.trim(), clarity_project_id: $('an-clarity').value.trim() })
          .then(function (r2) { window.toast(r2.data.message || 'ذخیره شد', 'success'); })
          .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
      };
      $('an-clear').onclick = function () {
        axios.put('/api/admin/settings', { ga4_measurement_id: '', clarity_project_id: '' })
          .then(function () { $('an-ga4').value = ''; $('an-clarity').value = ''; window.toast('پاک شد — اسکریپت خارجی تزریق نمی‌شود', 'success'); });
      };
      load();
    })();
    </script>
    `;
    return adminLayout({ title: 'تحلیل رفتار', currentPath: '/admin/analytics' }, content);
}
