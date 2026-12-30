// =====================================================================
//  2026-12-26 — صفحات ماژول‌های بخش یازدهم مأموریت (کامپکت اما واقعی)
//  واریانت‌ها، باندل‌ها، تأمین‌کنندگان، گارانتی/سریال، انبارها، ریدایرکت، مانیتورینگ
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

function card(title, bodyHtml, extraJs) {
    // FIX 2026-12-26 — ترتیب خروجی: ابتدا محتوای HTML، بعد اسکریپت.
    // قبلاً <script> قبل از bodyHtml تولید می‌شد و چون اسکریپت هنگام پارس
    // سند اجرا می‌شود، عناصری مانند s-add / v-add هنوز ساخته نشده بودند و
    // `$('...').onclick = ...` با null برخورد می‌کرد → شش صفحه (واریانت، باندل،
    // تأمین‌کنندگان، گارانتی، انبارها، ریدایرکت) list خود را هم لود نمی‌کردند.
    return `
    ${bodyHtml}
    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fp(n) { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); } }
      function toastFn(m, t) { if (window.toast) window.toast(m, t || 'success'); }
      function errFn(e) { if (window.toast) window.toast((e && e.response && e.response.data && e.response.data.message) || 'خطا', 'error'); }
      ${extraJs}
    })();
    </script>
    `;
}

export function adminVariantsPage() {
    return adminLayout({ title: 'واریانت‌ها', currentPath: '/admin/variants' }, card('واریانت‌ها', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">مدیریت واریانت‌های محصول</h2>
      <p class="text-xs text-slate-500 mt-1">رنگ/مدل/حافظه با قیمت و موجودی مستقل. محصولات موجود دست‌نخورده می‌مانند.</p>
      <div class="flex gap-2 mt-3"><input id="v-pid" type="number" placeholder="شناسهٔ محصول" class="border rounded-lg p-2 w-32"><button id="v-load" class="bg-indigo-600 text-white rounded-lg px-4 py-2 text-sm">بارگذاری</button></div>
      <div id="v-list" class="mt-4 space-y-2"></div>
    </div>`, `
      function load() {
        var pid = Number($('v-pid').value || 0);
        if (!pid) return;
        axios.get('/api/admin/variants/' + pid).then(function (r) {
          var d = r.data.data;
          $('v-list').innerHTML = '<div class="text-xs text-slate-500 mb-2">محصول: <b>' + esc(d.product.name) + '</b></div>' +
            (d.items.length ? d.items.map(function (v) {
              return '<div class="border rounded-lg p-2.5 text-sm flex flex-wrap justify-between gap-2"><div><b>' + esc(v.label) + '</b> <span class="text-xs text-slate-400">' + esc(v.sku || '') + '</span></div><div class="flex gap-2 items-center"><span>' + fp(v.effective_price) + ' ت</span><span class="badge ' + (v.stock > 0 ? 'badge-delivered' : 'badge-cancelled') + '">' + fp(v.stock) + '</span>' +
                '<button class="v-del border border-red-200 text-red-600 rounded-lg px-2 py-1 text-xs" data-id="' + v.id + '">حذف</button></div></div>';
            }).join('') : '<p class="text-xs text-slate-400">واریانتی ندارد.</p>')
            + '<div class="flex gap-2 mt-3 text-sm"><input id="v-attr" placeholder="رنگ: مشکی" class="border rounded-lg p-2 w-40"><input id="v-price" type="number" placeholder="قیمت" class="border rounded-lg p-2 w-32"><input id="v-stock" type="number" placeholder="موجودی" class="border rounded-lg p-2 w-28"><button id="v-add" class="bg-emerald-600 text-white rounded-lg px-3 py-2 text-xs">افزودن واریانت</button></div>';
          document.querySelectorAll('.v-del').forEach(function (b) { b.onclick = function () { axios.delete('/api/admin/variants/' + b.getAttribute('data-id')).then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn); }; });
          $('v-add').onclick = function () {
            var parts = $('v-attr').value.split(':');
            if (parts.length < 2) { toastFn('مشخصه را به شکل «رنگ: مشکی» وارد کنید', 'error'); return; }
            var attrs = {}; attrs[parts[0].trim()] = parts.slice(1).join(':').trim();
            axios.post('/api/admin/variants/' + pid, { attributes: attrs, price: Number($('v-price').value), stock: Number($('v-stock').value) })
              .then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn);
          };
        }).catch(errFn);
      }
      $('v-load').onclick = load;`));
}

export function adminBundlesPage() {
    return adminLayout({ title: 'باندل‌ها', currentPath: '/admin/bundles' }, card('باندل‌ها', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">بسته‌های ترکیبی (باندل)</h2>
      <p class="text-xs text-slate-500 mt-1">موجودی در لحظهٔ سفارش از اجزا کنترل و کسر می‌شود — فروش بیش از موجودی واقعی ممکن نیست.</p>
      <div id="b-list" class="mt-3 space-y-2"></div>
      <div class="flex gap-2 mt-3 text-sm"><input id="b-title" placeholder="عنوان باندل" class="border rounded-lg p-2 w-52"><input id="b-price" type="number" placeholder="قیمت بسته" class="border rounded-lg p-2 w-32"><input id="b-items" placeholder="شناسه‌ها: 1x2,3x1" class="border rounded-lg p-2 w-56" dir="ltr"><button id="b-add" class="bg-indigo-600 text-white rounded-lg px-3 py-2 text-xs">ایجاد باندل</button></div>
    </div>`, `
      function load() {
        axios.get('/api/admin/bundles').then(function (r) {
          $('b-list').innerHTML = (r.data.data.items || []).map(function (b) {
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div><b>' + esc(b.title) + '</b> — ' + fp(b.price) + ' ت (' + fp(b.components_count) + ' جزء) ' + (Number(b.is_active) === 1 ? '<span class="badge badge-delivered">فعال</span>' : '<span class="badge badge-cancelled">غیرفعال</span>') + '</div><button class="b-del border border-red-200 text-red-600 rounded-lg px-2 py-1 text-xs" data-id="' + b.id + '">حذف</button></div>';
          }).join('') || '<p class="text-xs text-slate-400">باندلی ثبت نشده است.</p>';
          document.querySelectorAll('.b-del').forEach(function (b) { b.onclick = function () { axios.delete('/api/admin/bundles/' + b.getAttribute('data-id')).then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn); }; });
        }).catch(errFn);
      }
      $('b-add').onclick = function () {
        var items = [];
        ($('b-items').value || '').split(',').forEach(function (part) {
          var m = part.trim().match(/^(\\d+)x(\\d+)$/);
          if (m) items.push({ product_id: Number(m[1]), quantity: Number(m[2]) });
        });
        if (!items.length) { toastFn('اجزا را به شکل 1x2,3x1 وارد کنید', 'error'); return; }
        axios.post('/api/admin/bundles', { title: $('b-title').value, price: Number($('b-price').value), items: items })
          .then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn);
      };
      load();`));
}

export function adminSuppliersPage() {
    return adminLayout({ title: 'تأمین‌کنندگان', currentPath: '/admin/suppliers' }, card('تأمین‌کنندگان', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">تأمین‌کنندگان و سفارش‌های خرید</h2>
      <div class="flex gap-2 mt-3 text-sm"><input id="s-name" placeholder="نام تأمین‌کننده" class="border rounded-lg p-2 w-48"><input id="s-phone" placeholder="تلفن" class="border rounded-lg p-2 w-32" dir="ltr"><button id="s-add" class="bg-indigo-600 text-white rounded-lg px-3 py-2 text-xs">افزودن</button></div>
      <div id="s-list" class="mt-3 space-y-2"></div>
      <h3 class="font-bold text-sm mt-5 mb-2">سفارش‌های خرید</h3>
      <div id="po-list" class="space-y-2"></div>
    </div>`, `
      function load() {
        axios.get('/api/admin/suppliers').then(function (r) {
          $('s-list').innerHTML = (r.data.data.items || []).map(function (s) {
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div><b>' + esc(s.name) + '</b> <span class="text-xs text-slate-400" dir="ltr">' + esc(s.phone || '') + '</span></div><div class="text-xs">سفارش‌ها: ' + fp(s.po_count) + ' | خرید کل: ' + fp(s.total_purchases) + ' ت</div></div>';
          }).join('') || '<p class="text-xs text-slate-400">ثبت نشده است.</p>';
        }).catch(errFn);
        axios.get('/api/admin/purchase-orders').then(function (r) {
          $('po-list').innerHTML = (r.data.data.items || []).map(function (po) {
            var stFa = { ordered: 'سفارش‌شده', partial: 'دریافت جزئی', received: 'دریافت کامل', cancelled: 'لغو', draft: 'پیش‌نویس' };
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div><b class="nc-mono">' + esc(po.code) + '</b> ' + esc(po.supplier_name || '') + ' — ' + fp(po.total) + ' ت <span class="badge badge-confirmed">' + (stFa[po.status] || po.status) + '</span></div>' +
              (po.status !== 'received' && po.status !== 'cancelled' ? '<button class="po-rec bg-emerald-600 text-white rounded-lg px-2 py-1 text-xs" data-id="' + po.id + '">دریافت کامل</button>' : '') + '</div>';
          }).join('') || '<p class="text-xs text-slate-400">سفارش خریدی ثبت نشده است.</p>';
          document.querySelectorAll('.po-rec').forEach(function (b) {
            b.onclick = function () {
              var id = b.getAttribute('data-id');
              axios.get('/api/admin/purchase-orders').then(function (r) {
                var po = r.data.data.items.find(function (x) { return x.id === Number(id); });
                if (!po) return;
                axios.post('/api/admin/purchase-orders/' + id + '/receive', { received: po.items.map(function (i) { return { item_id: i.id, qty: Number(i.quantity) - Number(i.received_qty) }; }) })
                  .then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn);
              });
            };
          });
        }).catch(errFn);
      }
      $('s-add').onclick = function () {
        axios.post('/api/admin/suppliers', { name: $('s-name').value, phone: $('s-phone').value })
          .then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn);
      };
      load();`));
}

export function adminWarrantyPage() {
    return adminLayout({ title: 'گارانتی و سریال', currentPath: '/admin/warranty' }, card('گارانتی', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">گارانتی و سریال کالا</h2>
      <div class="flex gap-2 mt-3 text-sm"><input id="w-pid" type="number" placeholder="شناسهٔ محصول" class="border rounded-lg p-2 w-32"><input id="w-serials" placeholder="سریال‌ها (هر خط یک سریال)" class="border rounded-lg p-2 w-72" dir="ltr"><input id="w-months" type="number" placeholder="ماه گارانتی" class="border rounded-lg p-2 w-28"><button id="w-add" class="bg-indigo-600 text-white rounded-lg px-3 py-2 text-xs">ثبت سریال‌ها</button></div>
      <div class="flex gap-2 mt-2 text-sm"><input id="w-q" placeholder="جستجوی سریال" class="border rounded-lg p-2 w-56" dir="ltr"><button id="w-search" class="border rounded-lg px-3 py-2 text-xs">جستجو</button></div>
      <div id="w-list" class="mt-3 space-y-2"></div>
    </div>`, `
      function load(q) {
        axios.get('/api/admin/serials' + (q ? '?q=' + encodeURIComponent(q) : '')).then(function (r) {
          $('w-list').innerHTML = (r.data.data.items || []).map(function (s) {
            var stFa = { in_stock: 'در انبار', sold: 'فروش‌رفته', returned: 'مرجوعی', service: 'در تعمیر' };
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div><b class="nc-mono" dir="ltr">' + esc(s.serial) + '</b> — ' + esc(s.product_name || '') + ' ' + (s.order_number ? '<span class="text-xs text-slate-400 nc-mono">' + esc(s.order_number) + '</span>' : '') + '</div><div><span class="badge badge-confirmed">' + (stFa[s.status] || s.status) + '</span> <span class="text-xs text-slate-400">گارانتی تا: ' + esc(s.warranty_end || '—') + '</span></div></div>';
          }).join('') || '<p class="text-xs text-slate-400">سریالی یافت نشد.</p>';
        }).catch(errFn);
      }
      $('w-add').onclick = function () {
        axios.post('/api/admin/serials', { product_id: Number($('w-pid').value), serials: $('w-serials').value, warranty_months: Number($('w-months').value) || 0 })
          .then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn);
      };
      $('w-search').onclick = function () { load($('w-q').value); };
      load();`));
}

export function adminWarehousesPage() {
    return adminLayout({ title: 'انبارها', currentPath: '/admin/warehouses' }, card('انبارها', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">انبار چندگانه و انتقال کالا</h2>
      <div class="flex gap-2 mt-3 text-sm"><input id="wh-name" placeholder="نام انبار جدید" class="border rounded-lg p-2 w-48"><button id="wh-add" class="bg-indigo-600 text-white rounded-lg px-3 py-2 text-xs">افزودن انبار</button></div>
      <div id="wh-list" class="mt-3 space-y-2"></div>
      <h3 class="font-bold text-sm mt-5 mb-2">انتقال کالا بین انبارها</h3>
      <div class="flex gap-2 text-sm"><input id="tr-from" type="number" placeholder="از انبار#" class="border rounded-lg p-2 w-28"><input id="tr-to" type="number" placeholder="به انبار#" class="border rounded-lg p-2 w-28"><input id="tr-pid" type="number" placeholder="محصول#" class="border rounded-lg p-2 w-28"><input id="tr-qty" type="number" placeholder="تعداد" class="border rounded-lg p-2 w-24"><button id="tr-go" class="bg-emerald-600 text-white rounded-lg px-3 py-2 text-xs">انتقال</button></div>
      <div id="tr-result" class="text-xs text-slate-500 mt-2"></div>
    </div>`, `
      function load() {
        axios.get('/api/admin/warehouses').then(function (r) {
          $('wh-list').innerHTML = (r.data.data.items || []).map(function (w) {
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div><b>' + esc(w.name) + '</b> <code class="text-[10px] text-slate-400">' + esc(w.code || '') + '</code>' + (Number(w.is_default) === 1 ? '<span class="badge badge-confirmed">پیش‌فرض</span>' : '') + '</div><div class="text-xs text-slate-400">' + fp(w.skus) + ' کد کالا</div></div>';
          }).join('') || '<p class="text-xs text-slate-400">انباری تعریف نشده است.</p>';
        }).catch(errFn);
      }
      $('wh-add').onclick = function () { axios.post('/api/admin/warehouses', { name: $('wh-name').value }).then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn); };
      $('tr-go').onclick = function () {
        axios.post('/api/admin/warehouses/transfer', { from_wh: Number($('tr-from').value), to_wh: Number($('tr-to').value), product_id: Number($('tr-pid').value), quantity: Number($('tr-qty').value) })
          .then(function (r2) { $('tr-result').textContent = r2.data.message; toastFn(r2.data.message); }).catch(function (e) { $('tr-result').textContent = (e.response && e.response.data && e.response.data.message) || 'خطا'; });
      };
      load();`));
}

export function adminRedirectsPage() {
    return adminLayout({ title: 'ریدایرکت 301', currentPath: '/admin/redirects' }, card('ریدایرکت', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">ریدایرکت‌های 301</h2>
      <p class="text-xs text-slate-500 mt-1">مسیر قدیمی → مسیر جدید؛ با محافظ حلقه و شمارش استفاده. برای حفظ سئو هنگام تغییر URLها.</p>
      <div class="flex gap-2 mt-3 text-sm"><input id="r-old" placeholder="/مسیر-قدیمی" class="border rounded-lg p-2 w-52" dir="ltr"><input id="r-new" placeholder="/مسیر-جدید" class="border rounded-lg p-2 w-52" dir="ltr"><button id="r-add" class="bg-indigo-600 text-white rounded-lg px-3 py-2 text-xs">افزودن</button></div>
      <div id="r-list" class="mt-3 space-y-2"></div>
    </div>`, `
      function load() {
        axios.get('/api/admin/redirects').then(function (r) {
          $('r-list').innerHTML = (r.data.data.items || []).map(function (x) {
            return '<div class="border rounded-lg p-2.5 text-sm flex justify-between"><div class="nc-mono" dir="ltr">' + esc(x.old_path) + ' → ' + esc(x.new_path) + '</div><div class="flex gap-2 items-center"><span class="text-xs text-slate-400">' + fp(x.hits) + ' بار</span><button class="r-tgl border rounded-lg px-2 py-1 text-xs" data-id="' + x.id + '" data-a="' + (Number(x.is_active) === 1 ? 0 : 1) + '">' + (Number(x.is_active) === 1 ? 'غیرفعال' : 'فعال') + '</button><button class="r-del border border-red-200 text-red-600 rounded-lg px-2 py-1 text-xs" data-id="' + x.id + '">حذف</button></div></div>';
          }).join('') || '<p class="text-xs text-slate-400">ریدایرکتی ثبت نشده است.</p>';
          document.querySelectorAll('.r-tgl').forEach(function (b) { b.onclick = function () { axios.put('/api/admin/redirects/' + b.getAttribute('data-id'), { is_active: Number(b.getAttribute('data-a')) }).then(load).catch(errFn); }; });
          document.querySelectorAll('.r-del').forEach(function (b) { b.onclick = function () { axios.delete('/api/admin/redirects/' + b.getAttribute('data-id')).then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn); }; });
        }).catch(errFn);
      }
      $('r-add').onclick = function () { axios.post('/api/admin/redirects', { old_path: $('r-old').value, new_path: $('r-new').value }).then(function (r2) { toastFn(r2.data.message); load(); }).catch(errFn); };
      load();`));
}

export function adminMonitoringPage() {
    return adminLayout({ title: 'مانیتورینگ', currentPath: '/admin/monitoring' }, card('مانیتورینگ', `
    <div class="bg-white rounded-xl border border-slate-200 p-4" dir="rtl">
      <h2 class="font-bold text-lg">مانیتورینگ سلامت و خطاها</h2>
      <div id="m-health" class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3"></div>
      <div id="m-errors" class="mt-4 space-y-2"></div>
    </div>`, `
      function load() {
        axios.get('/api/admin/errors').then(function (r) {
          var d = r.data.data, h = d.health;
          $('m-health').innerHTML = [
            ['دیتابیس', h.db === 'ok' ? '✅ سالم' : '❌ قطع'], ['حافظه', fp(h.memory_mb) + ' MB'],
            ['آپ‌تایم', fp(h.uptime_s) + ' ثانیه'], ['صف کار', Object.entries(h.jobs || {}).map(function (x) { return x[0] + ': ' + x[1]; }).join(' | ') || 'خالی']
          ].map(function (x) { return '<div class="stat-card"><div class="text-xs text-slate-500">' + x[0] + '</div><div class="text-sm font-bold mt-1">' + x[1] + '</div></div>'; }).join('');
          $('m-errors').innerHTML = (d.items || []).length ? d.items.slice(0, 30).map(function (e) {
            return '<div class="border rounded-lg p-2 text-xs flex justify-between"><div class="truncate" dir="ltr">' + esc(e.message || '') + '</div><div class="text-slate-400 whitespace-nowrap">' + esc(e.kind) + ' | ' + esc(e.created_at) + '</div></div>';
          }).join('') : '<p class="text-xs text-emerald-600 text-center py-3">هیچ خطایی ثبت نشده است ✅</p>';
        }).catch(errFn);
      }
      load();`));
}
