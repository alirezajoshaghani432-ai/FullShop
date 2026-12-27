// =====================================================================
//  امنیت و نشست‌ها (2026-12-26) — 2FA مدیر، نشست‌های فعال، تاریخچه ورود
//  مسیر: /admin/security   |   API: /api/admin/security/*
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

export function adminSecurityPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div>
        <h2 class="text-lg font-bold text-slate-800">امنیت حساب</h2>
        <p class="text-xs text-slate-500 mt-1">احراز هویت دومرحله‌ای (TOTP سازگار با Google Authenticator)، مدیریت نشست‌های فعال و تاریخچه ورود. عملیات امنیتی در گزارش فعالیت‌ها ثبت می‌شود.</p>
      </div>

      <div class="grid lg:grid-cols-2 gap-6">
        <div class="bg-white rounded-xl border border-slate-200 p-4">
          <h3 class="font-bold text-sm mb-3"><i class="fas fa-shield-halved ml-1 text-indigo-600"></i>احراز هویت دومرحله‌ای</h3>
          <div id="fa-status" class="text-sm mb-3"></div>
          <div id="fa-setup" class="hidden space-y-2">
            <p class="text-xs text-slate-600">۱) در اپ Authenticator این کلید را ثبت کنید (اسکن QR در اپ: افزودن دستی → کلید):</p>
            <code id="fa-secret" class="block bg-slate-50 border rounded-lg p-2 text-xs break-all" dir="ltr"></code>
            <p class="text-xs text-slate-600">۲) کد ۶ رقمی فعلی اپ را وارد کنید:</p>
            <div class="flex gap-2"><input id="fa-code" inputmode="numeric" maxlength="6" placeholder="------" class="border rounded-lg p-2 w-32 text-center tracking-widest" dir="ltr"><button id="fa-enable" class="bg-emerald-600 text-white rounded-lg px-4 py-2 text-xs">تأیید و فعال‌سازی</button></div>
          </div>
          <div id="fa-disable-box" class="hidden flex gap-2">
            <input id="fa-off-code" placeholder="کد فعلی یا کد بازیابی" class="border rounded-lg p-2 text-sm w-52" dir="ltr"><button id="fa-disable" class="bg-red-600 text-white rounded-lg px-4 py-2 text-xs">غیرفعال‌سازی</button>
          </div>
        </div>

        <div class="bg-white rounded-xl border border-slate-200 p-4">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-bold text-sm"><i class="fas fa-laptop ml-1 text-slate-500"></i>نشست‌های فعال</h3>
            <button id="ss-revoke-others" class="border border-red-200 text-red-600 rounded-lg px-3 py-1.5 text-xs">خروج از نشست‌های دیگر</button>
          </div>
          <div id="ss-list" class="space-y-2"></div>
        </div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100"><h3 class="font-bold text-sm">تاریخچه ورود (موفق و ناموفق)</h3></div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs">
            <thead class="bg-slate-50 text-slate-500"><tr><th class="p-2.5 text-right">ایمیل</th><th class="p-2.5 text-center">نتیجه</th><th class="p-2.5 text-right">IP</th><th class="p-2.5 text-right">دستگاه</th><th class="p-2.5 text-right">دلیل ناموفق</th><th class="p-2.5 text-right">زمان</th></tr></thead>
            <tbody id="ll-rows" class="divide-y divide-slate-50"></tbody>
          </table>
        </div>
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fd(s) { try { return new Date(String(s).replace(' ', 'T')).toLocaleString('fa-IR'); } catch (e) { return esc(s); } }
      var RECOVERY = null;

      function load() {
        axios.get('/api/admin/security/2fa/status').then(function (r) {
          var en = r.data.data.enabled;
          $('fa-status').innerHTML = en
            ? '<span class="badge badge-delivered">فعال</span> <span class="text-xs text-slate-500">ورود به پنل برای این حساب نیازمند کد دومرحله‌ای است.</span>'
            : '<span class="badge badge-pending">غیرفعال</span> <span class="text-xs text-slate-500">برای امنیت بیشتر فعال کنید.</span>';
          $('fa-setup').classList.toggle('hidden', en);
          $('fa-disable-box').classList.toggle('hidden', !en);
        });
        axios.get('/api/admin/security/sessions').then(function (r) {
          var items = r.data.data.items || [];
          $('ss-list').innerHTML = items.length ? items.map(function (x) {
            return '<div class="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-2.5 text-sm">'
              + '<div><b>' + esc(x.device || 'دستگاه') + '</b> <span class="text-xs text-slate-400 nc-mono" dir="ltr">' + esc(x.ip || '') + '</span>'
              + '<div class="text-[10px] text-slate-400 mt-0.5" dir="ltr">' + esc(String(x.ua || '').slice(0, 70)) + '</div>'
              + '<div class="text-[10px] text-slate-400">ورود: ' + fd(x.created_at) + ' — آخرین فعالیت: ' + fd(x.last_seen_at || x.created_at) + '</div></div>'
              + '<button class="ss-revoke border border-red-200 text-red-600 rounded-lg px-2 py-1 text-xs" data-id="' + x.id + '">لغو نشست</button></div>';
          }).join('') : '<p class="text-xs text-slate-400">نشست فعالی یافت نشد.</p>';
          document.querySelectorAll('.ss-revoke').forEach(function (b) {
            b.onclick = function () {
              window.confirmAction('این نشست لغو شود؟ آن دستگاه فوراً از پنل خارج می‌شود.').then(function (ok) {
                if (!ok) return;
                axios.post('/api/admin/security/sessions/' + b.getAttribute('data-id') + '/revoke').then(function (r2) { window.toast(r2.data.message || 'انجام شد', 'success'); load(); })
                  .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
              });
            };
          });
        });
        axios.get('/api/admin/security/login-logs').then(function (r) {
          var items = r.data.data.items || [];
          $('ll-rows').innerHTML = items.length ? items.map(function (x) {
            return '<tr><td class="p-2.5" dir="ltr">' + esc(x.email || '') + '</td>'
              + '<td class="p-2.5 text-center">' + (x.success ? '<span class="rounded-full px-2 py-0.5 bg-emerald-100 text-emerald-800 font-bold">موفق</span>' : '<span class="rounded-full px-2 py-0.5 bg-red-100 text-red-700 font-bold">ناموفق</span>') + '</td>'
              + '<td class="p-2.5 nc-mono" dir="ltr">' + esc(x.ip || '') + '</td>'
              + '<td class="p-2.5 text-slate-500 max-w-[180px] truncate" dir="ltr" title="' + esc(x.ua || '') + '">' + esc(String(x.ua || '').slice(0, 40) || '—') + '</td>'
              + '<td class="p-2.5 text-slate-400">' + esc(x.fail_reason || '—') + '</td>'
              + '<td class="p-2.5 text-slate-400">' + fd(x.created_at) + '</td></tr>';
          }).join('') : '<tr><td colspan="6" class="p-6 text-center text-slate-400">تاریخچه‌ای ثبت نشده است</td></tr>';
        });
      }

      $('fa-setup').classList.add('hidden');
      var setupBtn = document.createElement('button');
      setupBtn.className = 'bg-indigo-600 text-white rounded-lg px-4 py-2 text-xs mb-2';
      setupBtn.innerHTML = '<i class="fas fa-key ml-1"></i>راه‌اندازی 2FA';
      setupBtn.onclick = function () {
        axios.post('/api/admin/security/2fa/setup').then(function (r) {
          $('fa-secret').textContent = r.data.data.secret;
          $('fa-setup').classList.remove('hidden');
          window.toast(r.data.message, 'success');
        }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
      };
      $('fa-status').after(setupBtn);

      $('fa-enable').onclick = function () {
        axios.post('/api/admin/security/2fa/enable', { code: $('fa-code').value.trim() }).then(function (r) {
          RECOVERY = r.data.data.recovery_codes || [];
          var html = '<div class="bg-amber-50 border border-amber-200 rounded-lg p-3 mt-2"><b class="text-xs">کدهای بازیابی (فقط اکنون نمایش داده می‌شوند — جایی امن ذخیره کنید):</b><div class="grid grid-cols-2 gap-1 mt-2 text-xs nc-mono" dir="ltr">' + RECOVERY.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('') + '</div></div>';
          $('fa-status').innerHTML = '<span class="badge badge-delivered">فعال</span>' + html;
          $('fa-setup').classList.add('hidden');
          $('fa-disable-box').classList.remove('hidden');
          window.toast('2FA فعال شد', 'success');
          load();
        }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
      };
      $('fa-disable').onclick = function () {
        window.confirmAction('احراز هویت دومرحله‌ای غیرفعال شود؟').then(function (ok) {
          if (!ok) return;
          axios.post('/api/admin/security/2fa/disable', { code: $('fa-off-code').value.trim() }).then(function (r) { window.toast(r.data.message, 'success'); load(); })
            .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
        });
      };
      $('ss-revoke-others').onclick = function () {
        window.confirmAction('همهٔ نشست‌های دیگر لغو شوند؟ (نشست فعلی باقی می‌ماند)').then(function (ok) {
          if (!ok) return;
          axios.post('/api/admin/security/sessions/revoke-others').then(function (r2) { window.toast(r2.data.message || 'انجام شد', 'success'); load(); });
        });
      };
      load();
    })();
    </script>
    `;
    return adminLayout({ title: 'امنیت و نشست‌ها', currentPath: '/admin/security' }, content);
}
