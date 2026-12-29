// =====================================================================
//  ایمیل و SMTP (2026-12-26) — پیکربندی، تست اتصال، قالب‌ها و گزارش ارسال
//  مسیر: /admin/email   |   API: /api/admin/email
//  رمز SMTP هرگز نمایش داده نمی‌شود (فقط وضعیت ماسک‌شده).
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

export function adminEmailPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div>
        <h2 class="text-lg font-bold text-slate-800">ایمیل و SMTP</h2>
        <p class="text-xs text-slate-500 mt-1">پیکربندی سرویس ارسال ایمیل، تست اتصال، مدیریت قالب‌ها و مشاهدهٔ گزارش ارسال. ارسال‌ها از طریق صف کار انجام می‌شود و هیچ‌گاه ثبت سفارش را بلاک نمی‌کند.</p>
      </div>

      <div class="grid lg:grid-cols-2 gap-6">
        <div class="bg-white rounded-xl border border-slate-200 p-4">
          <h3 class="font-bold text-sm mb-3">پیکربندی SMTP</h3>
          <div class="grid grid-cols-2 gap-3 text-sm">
            <div class="col-span-2"><label class="text-xs text-slate-500">سرور (Host)</label><input id="em-host" class="w-full border rounded-lg p-2 mt-1" placeholder="smtp.example.com" dir="ltr"></div>
            <div><label class="text-xs text-slate-500">پورت</label><input id="em-port" type="number" class="w-full border rounded-lg p-2 mt-1" placeholder="587" dir="ltr"></div>
            <div><label class="text-xs text-slate-500">رمزنگاری</label>
              <select id="em-secure" class="w-full border rounded-lg p-2 mt-1">
                <option value="tls">STARTTLS (معمولاً ۵۸۷)</option>
                <option value="ssl">SSL/TLS مستقیم (معمولاً ۴۶۵)</option>
                <option value="none">بدون رمزنگاری</option>
              </select></div>
            <div><label class="text-xs text-slate-500">نام کاربری</label><input id="em-user" class="w-full border rounded-lg p-2 mt-1" dir="ltr"></div>
            <div><label class="text-xs text-slate-500">رمز عبور <span id="em-pass-status" class="text-[10px] text-slate-400"></span></label><input id="em-pass" type="password" class="w-full border rounded-lg p-2 mt-1" placeholder="خالی = بدون تغییر" dir="ltr"></div>
            <div><label class="text-xs text-slate-500">ایمیل فرستنده</label><input id="em-from" class="w-full border rounded-lg p-2 mt-1" dir="ltr"></div>
            <div><label class="text-xs text-slate-500">نام فرستنده</label><input id="em-fromname" class="w-full border rounded-lg p-2 mt-1"></div>
            <div class="col-span-2 flex items-center gap-2">
              <label class="text-xs text-slate-500">سرویس ایمیل</label>
              <select id="em-enabled" class="border rounded-lg p-1.5 text-xs"><option value="فعال">فعال</option><option value="غیرفعال">غیرفعال</option></select>
              <span id="em-enabled-note" class="text-[10px] text-slate-400">وقتی غیرفعال است، ایمیل‌ها در صف با وضعیت «ردشده» ثبت می‌شوند.</span>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 mt-4">
            <button id="em-save" class="bg-indigo-600 text-white rounded-lg px-4 py-2 text-sm">ذخیره تنظیمات</button>
            <input id="em-test-to" type="email" placeholder="ایمیل مقصد تست (اختیاری)" class="border rounded-lg p-2 text-sm w-56" dir="ltr">
            <button id="em-test" class="border border-emerald-300 text-emerald-700 rounded-lg px-4 py-2 text-sm"><i class="fas fa-plug ml-1"></i>تست اتصال و ارسال</button>
          </div>
          <div id="em-test-result" class="mt-3 text-xs hidden rounded-lg p-3"></div>
        </div>

        <div class="bg-white rounded-xl border border-slate-200 p-4">
          <h3 class="font-bold text-sm mb-3">خبرنامه (فقط مشترکین دارای رضایت)</h3>
          <input id="nl-subject" placeholder="موضوع خبرنامه" class="w-full border rounded-lg p-2 text-sm mb-2">
          <textarea id="nl-content" rows="4" placeholder="متن HTML خبرنامه" class="w-full border rounded-lg p-2 text-sm mb-2"></textarea>
          <button id="nl-send" class="bg-slate-800 text-white rounded-lg px-4 py-2 text-sm"><i class="fas fa-paper-plane ml-1"></i>قرار دادن در صف ارسال</button>
          <div id="nl-result" class="mt-2 text-xs text-slate-500"></div>
        </div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 p-4">
        <h3 class="font-bold text-sm mb-3">قالب‌های ایمیل</h3>
        <div id="em-tpl-list" class="space-y-2"></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="font-bold text-sm">گزارش ارسال ایمیل (آخرین ۵۰ مورد)</h3>
          <span id="em-stats" class="text-xs text-slate-400"></span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs">
            <thead class="bg-slate-50 text-slate-500"><tr><th class="p-2.5 text-right">مقصد</th><th class="p-2.5 text-right">موضوع</th><th class="p-2.5 text-right">قالب</th><th class="p-2.5 text-center">وضعیت</th><th class="p-2.5 text-right">خطا</th><th class="p-2.5 text-right">زمان</th></tr></thead>
            <tbody id="em-logs" class="divide-y divide-slate-50"></tbody>
          </table>
        </div>
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      var TPL_FA = { registration: 'خوش‌آمد / ثبت‌نام', order_created: 'ثبت سفارش', order_status: 'تغییر وضعیت سفارش', password_reset: 'بازیابی رمز عبور', return_status: 'وضعیت مرجوعی', newsletter: 'خبرنامه' };
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fd(s) { try { return new Date(String(s).replace(' ', 'T')).toLocaleString('fa-IR'); } catch (e) { return esc(s); } }
      var ST_CLS = { sent: 'bg-emerald-100 text-emerald-800', failed: 'bg-red-100 text-red-700', queued: 'bg-amber-100 text-amber-800', skipped: 'bg-slate-100 text-slate-500' };
      var ST_FA = { sent: 'ارسال‌شده', failed: 'ناموفق', queued: 'در صف', skipped: 'ردشده' };

      function load() {
        axios.get('/api/admin/email/config').then(function (r) {
          var d = r.data.data;
          $('em-host').value = d.config.host || ''; $('em-port').value = d.config.port || 587;
          $('em-secure').value = d.config.secure || 'tls'; $('em-user').value = d.config.user || '';
          $('em-from').value = d.config.from_email || ''; $('em-fromname').value = d.config.from_name || '';
          $('em-enabled').value = d.config.enabled ? 'فعال' : 'غیرفعال';
          $('em-pass-status').textContent = d.password_status.set ? ('رمز ذخیره شده ' + d.password_status.tail + ' — رمزنگاری‌شده: ' + (d.password_status.encrypted ? 'بله' : 'خیر')) : '(رمزی ذخیره نشده)';
          var html = '';
          (d.templates || []).forEach(function (t) {
            html += '<details class="border rounded-lg"><summary class="p-2.5 cursor-pointer text-sm flex justify-between"><span><b>' + esc(TPL_FA[t.tkey] || t.tkey) + '</b> <code class="text-[10px] text-slate-400">' + esc(t.tkey) + '</code></span><span class="text-[10px] ' + (Number(t.is_active) === 1 ? 'text-emerald-600' : 'text-slate-400') + '">' + (Number(t.is_active) === 1 ? 'فعال' : 'غیرفعال') + '</span></summary>'
              + '<div class="p-3 border-t space-y-2">'
              + '<input class="w-full border rounded-lg p-2 text-sm" value="' + esc(t.subject) + '" data-subj="' + esc(t.tkey) + '">'
              + '<textarea class="w-full border rounded-lg p-2 text-xs font-mono" rows="5" data-body="' + esc(t.tkey) + '">' + esc(t.body_html) + '</textarea>'
              + '<div class="flex gap-2"><button class="em-tpl-save bg-indigo-600 text-white rounded-lg px-3 py-1.5 text-xs" data-key="' + esc(t.tkey) + '">ذخیره قالب</button>'
              + '<button class="em-tpl-toggle border rounded-lg px-3 py-1.5 text-xs" data-key="' + esc(t.tkey) + '" data-act="' + (Number(t.is_active) === 1 ? 0 : 1) + '">' + (Number(t.is_active) === 1 ? 'غیرفعال‌سازی' : 'فعال‌سازی') + '</button></div></div></details>';
          });
          $('em-tpl-list').innerHTML = html || '<p class="text-xs text-slate-400">قالبی یافت نشد.</p>';
          document.querySelectorAll('.em-tpl-save').forEach(function (b) {
            b.onclick = function () {
              var k = b.getAttribute('data-key');
              axios.put('/api/admin/email/templates/' + k, { subject: document.querySelector('[data-subj="' + k + '"]').value, body_html: document.querySelector('[data-body="' + k + '"]').value }).then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
            };
          });
          document.querySelectorAll('.em-tpl-toggle').forEach(function (b) {
            b.onclick = function () {
              var k = b.getAttribute('data-key');
              axios.put('/api/admin/email/templates/' + k, { subject: document.querySelector('[data-subj="' + k + '"]').value, body_html: document.querySelector('[data-body="' + k + '"]').value, is_active: Number(b.getAttribute('data-act')) }).then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); load(); }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
            };
          });
          var stats = Object.entries(d.stats || {}).map(function (x) { return (ST_FA[x[0]] || x[0]) + ': ' + x[1]; }).join(' | ');
          $('em-stats').textContent = stats || 'هنوز ارسالی ثبت نشده';
        });
        axios.get('/api/admin/email/logs').then(function (r) {
          var items = (r.data.data && r.data.data.items) || [];
          $('em-logs').innerHTML = items.length ? items.map(function (x) {
            return '<tr><td class="p-2.5" dir="ltr">' + esc(x.to_email) + '</td><td class="p-2.5">' + esc(x.subject) + '</td><td class="p-2.5 text-slate-400">' + esc(x.template) + '</td><td class="p-2.5 text-center"><span class="rounded-full px-2 py-0.5 font-bold ' + (ST_CLS[x.status] || '') + '">' + (ST_FA[x.status] || x.status) + '</span></td><td class="p-2.5 text-red-600 max-w-[220px] truncate" title="' + esc(x.error || '') + '">' + esc(x.error || '—') + '</td><td class="p-2.5 text-slate-400">' + fd(x.sent_at || x.created_at) + '</td></tr>';
          }).join('') : '<tr><td colspan="6" class="p-6 text-center text-slate-400">هیچ ارسالی ثبت نشده است</td></tr>';
        });
      }

      $('em-save').onclick = function () {
        axios.put('/api/admin/email/config', {
          host: $('em-host').value, port: Number($('em-port').value) || 587,
          user: $('em-user').value, pass: $('em-pass').value,
          secure: $('em-secure').value, from_email: $('em-from').value, from_name: $('em-fromname').value,
          enabled: $('em-enabled').value
        }).then(function (r2) { $('em-pass').value = ''; window.toast(r2.data.message || 'ذخیره شد', 'success'); load(); })
          .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
      };
      $('em-test').onclick = function () {
        var box = $('em-test-result');
        box.classList.remove('hidden');
        box.className = 'mt-3 text-xs rounded-lg p-3 bg-amber-50 text-amber-800';
        box.textContent = 'در حال تست اتصال… (تا ۱۵ ثانیه)';
        axios.post('/api/admin/email/test', { to: $('em-test-to').value }, { timeout: 30000 })
          .then(function (r2) { box.className = 'mt-3 text-xs rounded-lg p-3 bg-emerald-50 text-emerald-800'; box.textContent = r2.data.message; })
          .catch(function (e2) { box.className = 'mt-3 text-xs rounded-lg p-3 bg-red-50 text-red-700'; box.textContent = (e2.response && e2.response.data && e2.response.data.message) || 'خطا'; load(); });
      };
      $('nl-send').onclick = function () {
        axios.post('/api/admin/email/newsletter', { subject: $('nl-subject').value, content: $('nl-content').value }).then(function (r2) { $('nl-result').textContent = r2.data.message; window.toast(r2.data.message, 'success'); load(); })
          .catch(function (e2) { $('nl-result').textContent = (e2.response && e2.response.data && e2.response.data.message) || 'خطا'; });
      };
      load();
    })();
    </script>
    `;
    return adminLayout({ title: 'ایمیل و SMTP', currentPath: '/admin/email' }, content);
}
