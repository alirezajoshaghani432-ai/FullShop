// =====================================================================
//  B2B و استعلام‌ها (2026-12-26) — گروه‌های مشتری، قیمت گروه/پلکانی، RFQ
//  مسیر: /admin/b2b   |   API: /api/admin/b2b/*
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

export function adminB2BPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div>
        <h2 class="text-lg font-bold text-slate-800">B2B و قیمت‌گذاری عمده</h2>
        <p class="text-xs text-slate-500 mt-1">گروه‌بندی مشتریان عمده، قیمت اختصاصی گروه، قیمت پلکانی تعدادی و مدیریت درخواست‌های استعلام قیمت (RFQ). قیمت نهایی همیشه سمت سرور هنگام ثبت سفارش محاسبه می‌شود.</p>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 p-4">
        <div class="flex items-center justify-between mb-3">
          <h3 class="font-bold text-sm">گروه‌های مشتری</h3>
          <button id="bg-new" class="bg-indigo-600 text-white rounded-lg px-3 py-1.5 text-xs"><i class="fas fa-plus ml-1"></i>گروه جدید</button>
        </div>
        <div id="bg-list" class="space-y-2"></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 p-4">
        <h3 class="font-bold text-sm mb-3">قیمت گروه / پلکانی برای یک محصول</h3>
        <div class="flex flex-wrap gap-2 items-end text-sm">
          <div><label class="text-xs text-slate-500">شناسهٔ محصول</label><input id="pr-id" type="number" class="border rounded-lg p-2 w-28" placeholder="مثلاً 1"></div>
          <button id="pr-load" class="border rounded-lg px-3 py-2 text-xs">بارگذاری قیمت‌ها</button>
          <span id="pr-name" class="text-xs text-slate-500"></span>
        </div>
        <div id="pr-body" class="mt-3 grid lg:grid-cols-2 gap-4"></div>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 class="font-bold text-sm">درخواست‌های استعلام قیمت (RFQ)</h3>
          <select id="rfq-filter" class="border rounded-lg px-2 py-1 text-xs">
            <option value="">همه</option><option value="new">جدید</option><option value="answered">پاسخ‌داده</option><option value="closed">بسته</option><option value="rejected">رد‌شده</option>
          </select>
        </div>
        <div id="rfq-list" class="divide-y divide-slate-50"></div>
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fp(n) { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); } }
      var RFQ_FA = { new: 'جدید', answered: 'پاسخ‌داده', closed: 'بسته', rejected: 'رد‌شده' };

      function loadGroups() {
        axios.get('/api/admin/b2b/groups').then(function (r) {
          var items = r.data.data.items || [];
          $('bg-list').innerHTML = items.length ? items.map(function (g) {
            return '<div class="flex flex-wrap items-center justify-between gap-2 border rounded-lg p-2.5 text-sm">'
              + '<div><b>' + esc(g.name) + '</b> <code class="text-[10px] text-slate-400">' + esc(g.code || '') + '</code>'
              + (Number(g.is_b2b) === 1 ? '<span class="badge badge-confirmed text-[10px]">B2B</span>' : '')
              + ' <span class="text-xs text-slate-400">' + fp(g.members) + ' عضو</span>'
              + (Number(g.min_order_total) > 0 ? '<span class="text-xs text-slate-400">حداقل سفارش: ' + fp(g.min_order_total) + ' ت</span>' : '')
              + '</div>'
              + '<div class="flex gap-1"><button class="bg-edit border rounded-lg px-2 py-1 text-xs" data-id="' + g.id + '" data-g=\\'' + esc(JSON.stringify(g)) + '\\'><i class="fas fa-pen"></i></button>'
              + '<button class="bg-del border border-red-200 text-red-600 rounded-lg px-2 py-1 text-xs" data-id="' + g.id + '"><i class="fas fa-trash"></i></button></div></div>';
          }).join('') : '<p class="text-xs text-slate-400 py-3 text-center">هنوز گروهی تعریف نشده است.</p>';
          document.querySelectorAll('.bg-edit').forEach(function (b) { b.onclick = function () { formGroup(JSON.parse(b.getAttribute('data-g'))); }; });
          document.querySelectorAll('.bg-del').forEach(function (b) {
            b.onclick = function () {
              window.confirmAction('این گروه حذف شود؟').then(function (ok) {
                if (!ok) return;
                axios.delete('/api/admin/b2b/groups/' + b.getAttribute('data-id')).then(function (r2) { window.toast(r2.data.message || 'حذف شد', 'success'); loadGroups(); })
                  .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
              });
            };
          });
        });
      }
      function formGroup(g) {
        g = g || { name: '', code: '', discount_percent: 0, is_b2b: 0, min_order_total: 0, notes: '' };
        var name = window.prompt('نام گروه:', g.name); if (name === null) return;
        var code = window.prompt('کد گروه (اختیاری):', g.code || '') || '';
        var isB2b = window.confirm('این گروه «B2B/سازمانی» است؟ (تأیید = بله)');
        var minOrder = window.prompt('حداقل مبلغ سفارش (تومان، ۰ = بدون محدودیت):', g.min_order_total || 0); if (minOrder === null) return;
        var payload = { name: name, code: code, is_b2b: isB2b ? 1 : 0, min_order_total: Number(minOrder) || 0, discount_percent: 0 };
        var p = g.id ? axios.put('/api/admin/b2b/groups/' + g.id, payload) : axios.post('/api/admin/b2b/groups', payload);
        p.then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); loadGroups(); })
          .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
      }
      $('bg-new').onclick = function () { formGroup(null); };

      function loadPricing(pid) {
        axios.get('/api/admin/b2b/pricing/' + pid).then(function (r) {
          var d = r.data.data;
          $('pr-name').textContent = '«' + d.product.name + '» — قیمت پایه: ' + fp(d.product.discount_price && d.product.discount_price < d.product.price ? d.product.discount_price : d.product.price) + ' تومان';
          var html = '<div><h4 class="font-bold text-xs mb-2">قیمت اختصاصی گروه</h4><div class="space-y-2">'
            + (d.group_prices.length ? d.group_prices.map(function (x) { return '<div class="text-xs border rounded-lg p-2 flex justify-between"><span>' + esc(x.group_name) + '</span><b>' + fp(x.price) + ' ت</b></div>'; }).join('') : '<p class="text-xs text-slate-400">قیمت گروهی ثبت نشده</p>')
            + '<div class="flex gap-2 mt-2"><input id="gp-group" type="number" placeholder="شناسهٔ گروه" class="border rounded-lg p-1.5 text-xs w-24"><input id="gp-price" type="number" placeholder="قیمت (تومان)" class="border rounded-lg p-1.5 text-xs w-36"><button id="gp-set" class="bg-indigo-600 text-white rounded-lg px-3 py-1.5 text-xs">ثبت</button></div></div>';
          html += '<div><h4 class="font-bold text-xs mb-2">قیمت پلکانی (تعداد → قیمت واحد)</h4><div class="space-y-2">'
            + (d.tiers.length ? d.tiers.map(function (x) { return '<div class="text-xs border rounded-lg p-2 flex justify-between"><span>' + fp(x.min_qty) + ' عدد و بیشتر</span><b>' + fp(x.price) + ' ت <button class="tier-del text-red-500 mr-2" data-q="' + x.min_qty + '"><i class="fas fa-times"></i></button></b></div>'; }).join('') : '<p class="text-xs text-slate-400">پله‌ای ثبت نشده</p>')
            + '<div class="flex gap-2 mt-2"><input id="tier-qty" type="number" placeholder="حداقل تعداد" class="border rounded-lg p-1.5 text-xs w-28"><input id="tier-price" type="number" placeholder="قیمت واحد" class="border rounded-lg p-1.5 text-xs w-32"><button id="tier-set" class="bg-indigo-600 text-white rounded-lg px-3 py-1.5 text-xs">ثبت</button></div></div>';
          $('pr-body').innerHTML = html;
          $('gp-set').onclick = function () {
            axios.put('/api/admin/b2b/pricing/' + pid + '/group', { group_id: Number($('gp-group').value), price: Number($('gp-price').value) })
              .then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); loadPricing(pid); })
              .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
          };
          $('tier-set').onclick = function () {
            axios.put('/api/admin/b2b/pricing/' + pid + '/tier', { min_qty: Number($('tier-qty').value), price: Number($('tier-price').value) })
              .then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); loadPricing(pid); })
              .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
          };
          document.querySelectorAll('.tier-del').forEach(function (b) {
            b.onclick = function () { axios.delete('/api/admin/b2b/pricing/' + pid + '/tier/' + b.getAttribute('data-q')).then(function () { loadPricing(pid); }); };
          });
        }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'محصول یافت نشد', 'error'); });
      }
      $('pr-load').onclick = function () { if (Number($('pr-id').value) > 0) loadPricing(Number($('pr-id').value)); };

      function loadRfq() {
        var st = $('rfq-filter').value;
        axios.get('/api/admin/b2b/rfq' + (st ? '?status=' + st : '')).then(function (r) {
          var items = r.data.data.items || [];
          $('rfq-list').innerHTML = items.length ? items.map(function (x) {
            var its = []; try { its = JSON.parse(x.items || '[]'); } catch (e) {}
            return '<div class="p-3 text-sm"><div class="flex flex-wrap justify-between gap-2">'
              + '<div><b>' + esc(x.contact_name) + '</b> <span class="nc-mono text-xs text-slate-400">' + esc(x.contact_phone) + '</span>'
              + (x.company ? ' <span class="text-xs text-slate-400">(' + esc(x.company) + ')</span>' : '')
              + ' <span class="badge ' + (x.status === 'new' ? 'badge-pending' : x.status === 'answered' ? 'badge-confirmed' : 'badge-closed') + '">' + (RFQ_FA[x.status] || x.status) + '</span></div>'
              + '<span class="text-xs text-slate-400">' + esc(x.created_at) + '</span></div>'
              + '<div class="text-xs text-slate-600 mt-1">' + its.map(function (i) { return esc(i.name) + ' × ' + fp(i.quantity); }).join('، ') + '</div>'
              + (x.admin_answer ? '<div class="text-xs mt-1 bg-emerald-50 rounded p-2">پاسخ: ' + esc(x.admin_answer) + (x.quoted_total ? ' — مبلغ پیشنهادی: <b>' + fp(x.quoted_total) + ' تومان</b>' : '') + '</div>' : '')
              + '<div class="mt-2"><button class="rfq-ans border rounded-lg px-2 py-1 text-xs" data-id="' + x.id + '"><i class="fas fa-reply ml-1"></i>پاسخ</button></div></div>';
          }).join('') : '<p class="text-xs text-slate-400 p-6 text-center">درخواست استعلامی ثبت نشده است.</p>';
          document.querySelectorAll('.rfq-ans').forEach(function (b) {
            b.onclick = function () {
              var id = b.getAttribute('data-id');
              var ans = window.prompt('پاسخ و شرایط پیشنهادی:'); if (ans === null) return;
              var total = window.prompt('مبلغ پیشنهادی کل (تومان، خالی = بدون مبلغ):', '');
              axios.put('/api/admin/b2b/rfq/' + id, { status: 'answered', admin_answer: ans, quoted_total: total && Number(total) > 0 ? Number(total) : undefined })
                .then(function (r2) { window.toast(r2.data.message || 'ثبت شد', 'success'); loadRfq(); })
                .catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
            };
          });
        });
      }
      $('rfq-filter').onchange = loadRfq;
      loadGroups(); loadRfq();
    })();
    </script>
    `;
    return adminLayout({ title: 'B2B و استعلام‌ها', currentPath: '/admin/b2b' }, content);
}
