// =====================================================================
//  روش‌های ارسال (2026-12-24) — صفحهٔ مدیریت روش‌های ارسال در پیشخوان
//  مسیر: /admin/shipping-methods   |   API: /api/admin/shipping-methods
//  امکانات: تعریف/ویرایش/حذف روش، هزینهٔ ثابت، فعال/غیرفعال، ترتیب نمایش،
//  توضیحات کوتاه. تغییر این روش‌ها فقط روی سفارش‌های «جدید» اثر دارد؛
//  هزینهٔ سفارش‌های قبلی به‌صورت snapshot داخل خود سفارش ذخیره شده است.
//  (سبک صفحه مطابق سایر صفحات پیشخوان: adminLayout + axios + showModal)
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

export function adminShippingMethodsPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-lg font-bold text-slate-800">روش‌های ارسال</h2>
          <p class="text-xs text-slate-500 mt-1">روش‌های فعال در مرحلهٔ ثبت سفارش («روش ارسال سفارش») به مشتری نمایش داده می‌شوند و هزینهٔ انتخابی به فاکتور اضافه می‌شود.</p>
        </div>
        <button id="sm-new" type="button" class="bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4 py-2 text-sm"><i class="fas fa-plus ml-1"></i>روش ارسال جدید</button>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 text-slate-600 text-xs">
              <tr>
                <th class="p-3 text-right">ترتیب</th>
                <th class="p-3 text-right">نام روش</th>
                <th class="p-3 text-right">هزینه (تومان)</th>
                <th class="p-3 text-right">توضیحات</th>
                <th class="p-3 text-center">وضعیت</th>
                <th class="p-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody id="sm-rows" class="divide-y divide-slate-100"></tbody>
          </table>
        </div>
        <div id="sm-empty" class="hidden p-8 text-center text-slate-400 text-sm">
          <i class="fas fa-truck-fast text-3xl mb-2 block"></i>
          هنوز هیچ روش ارسالی تعریف نشده است. تا زمان تعریف اولین روش، هزینهٔ ارسال از «تنظیمات» (هزینهٔ ثابت) استفاده می‌شود.
        </div>
      </div>

      <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
        <i class="fas fa-circle-info ml-1"></i>
        تغییر هزینه یا حذف یک روش ارسال، سفارش‌های قبلی را تغییر نمی‌دهد — هزینهٔ هر سفارش هنگام ثبت در خود سفارش ذخیره می‌شود.
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fp(n) { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); } }

      function load() {
        $('sm-rows').innerHTML = '<tr><td colspan="6" class="p-6 text-center text-slate-400 text-sm">در حال دریافت…</td></tr>';
        axios.get('/api/admin/shipping-methods').then(function (r) {
          var items = (r.data.data && r.data.data.items) || [];
          $('sm-empty').classList.toggle('hidden', items.length > 0);
          if (!items.length) { $('sm-rows').innerHTML = ''; return; }
          var html = '';
          items.forEach(function (m) {
            html += '<tr class="hover:bg-slate-50">'
              + '<td class="p-3 text-center font-bold text-slate-500">' + fp(m.sort_order) + '</td>'
              + '<td class="p-3 font-semibold">' + esc(m.name) + '</td>'
              + '<td class="p-3 whitespace-nowrap">' + fp(m.cost) + ' تومان</td>'
              + '<td class="p-3 text-slate-500 text-xs">' + (m.description ? esc(m.description) : '<span class="text-slate-300">—</span>') + '</td>'
              + '<td class="p-3 text-center">' + (Number(m.is_active) === 1
                  ? '<span class="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-800">فعال</span>'
                  : '<span class="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold bg-slate-100 text-slate-500">غیرفعال</span>') + '</td>'
              + '<td class="p-3 text-center whitespace-nowrap">'
              + '<button class="sm-edit border border-slate-200 hover:bg-indigo-50 rounded-lg px-2 py-1 text-xs ml-1" data-id="' + m.id + '" title="ویرایش"><i class="fas fa-pen"></i></button>'
              + '<button class="sm-del border border-red-200 text-red-600 hover:bg-red-50 rounded-lg px-2 py-1 text-xs" data-id="' + m.id + '" title="حذف"><i class="fas fa-trash"></i></button>'
              + '</td></tr>';
          });
          $('sm-rows').innerHTML = html;
          document.querySelectorAll('.sm-edit').forEach(function (b) { b.onclick = function () { openForm(Number(b.getAttribute('data-id'))); }; });
          document.querySelectorAll('.sm-del').forEach(function (b) {
            b.onclick = function () {
              var id = Number(b.getAttribute('data-id'));
              window.confirmAction('این روش ارسال حذف شود؟ سفارش‌های قبلیِ ثبت‌شده با این روش بدون تغییر باقی می‌مانند.').then(function (ok) {
                if (!ok) return;
                axios.delete('/api/admin/shipping-methods/' + id).then(function (r2) {
                  window.toast(r2.data.message || 'حذف شد', 'success'); load();
                }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
              });
            };
          });
        }).catch(function (e) {
          $('sm-rows').innerHTML = '<tr><td colspan="6" class="p-6 text-center text-red-500 text-sm">خطا در دریافت روش‌ها</td></tr>';
          if (window.toast) window.toast((e && e.response && e.response.data && e.response.data.message) || 'خطا', 'error');
        });
      }

      function openForm(id) {
        var fill = { name: '', description: '', cost: 0, is_active: 1, sort_order: 0 };
        if (id) {
          axios.get('/api/admin/shipping-methods').then(function (r) {
            var m = ((r.data.data && r.data.data.items) || []).find(function (x) { return Number(x.id) === id; });
            if (!m) { window.toast('روش یافت نشد', 'error'); return; }
            fill = { name: m.name, description: m.description || '', cost: Number(m.cost) || 0, is_active: Number(m.is_active) === 1 ? 1 : 0, sort_order: Number(m.sort_order) || 0 };
            renderModal(id, fill);
          }).catch(function (e) { window.toast((e.response && e.response.data && e.response.data.message) || 'خطا', 'error'); });
        } else {
          renderModal(null, fill);
        }
      }

      function renderModal(id, f) {
        var root = document.getElementById('modal-root');
        var html = '<form id="ship-form" class="space-y-3" dir="rtl">'
          + '<div><label class="block text-sm mb-1">نام روش ارسال *</label>'
          + '<input id="sf-name" required maxlength="190" class="w-full border rounded-lg px-3 py-2 text-sm" value="' + esc(f.name) + '" placeholder="مثال: پست پیشتاز"></div>'
          + '<div><label class="block text-sm mb-1">هزینهٔ ثابت (تومان) *</label>'
          + '<input id="sf-cost" type="number" min="0" step="1000" required class="w-full border rounded-lg px-3 py-2 text-sm" value="' + f.cost + '"></div>'
          + '<div><label class="block text-sm mb-1">توضیحات کوتاه (نمایش به مشتری)</label>'
          + '<textarea id="sf-desc" rows="2" maxlength="500" class="w-full border rounded-lg px-3 py-2 text-sm" placeholder="مثال: تحویل ۲ تا ۳ روز کاری">' + esc(f.description) + '</textarea></div>'
          + '<div class="flex gap-2">'
          + '<div class="flex-1"><label class="block text-sm mb-1">ترتیب نمایش</label>'
          + '<input id="sf-sort" type="number" min="0" class="w-full border rounded-lg px-3 py-2 text-sm" value="' + f.sort_order + '"></div>'
          + '<div class="flex-1 flex items-end pb-2"><label class="flex items-center gap-2 text-sm"><input type="checkbox" id="sf-active"' + (f.is_active ? ' checked' : '') + '/> فعال (نمایش به مشتری)</label></div>'
          + '</div>'
          + '<div class="flex gap-2 pt-3 border-t"><button type="submit" class="btn-indigo text-white px-5 py-2 rounded-lg text-sm">ذخیره</button><button type="button" onclick="closeModal(true)" class="px-5 py-2 bg-slate-200 rounded-lg text-sm">انصراف</button></div>'
          + '</form>';
        window.showModal(id ? 'ویرایش روش ارسال' : 'روش ارسال جدید', html, { size: 'lg' });
        document.getElementById('ship-form').addEventListener('submit', function (e) {
          e.preventDefault();
          var payload = {
            name: document.getElementById('sf-name').value.trim(),
            cost: Number(document.getElementById('sf-cost').value || 0),
            description: document.getElementById('sf-desc').value.trim(),
            sort_order: Number(document.getElementById('sf-sort').value || 0),
            is_active: document.getElementById('sf-active').checked ? 1 : 0
          };
          if (!payload.name) { window.toast('نام روش ارسال را وارد کنید', 'error'); return; }
          var req = id ? axios.put('/api/admin/shipping-methods/' + id, payload) : axios.post('/api/admin/shipping-methods', payload);
          req.then(function (r2) { window.toast(r2.data.message || 'ذخیره شد', 'success'); window.closeModal(true); load(); })
            .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا در ذخیره', 'error'); });
        });
      }

      $('sm-new').onclick = function () { openForm(null); };
      load();
    })();
    </script>`;
    return adminLayout({ title: 'روش‌های ارسال', currentPath: '/admin/shipping-methods' }, content);
}
