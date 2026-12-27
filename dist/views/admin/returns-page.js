// =====================================================================
//  مرجوعی‌ها (2026-12-26) — مدیریت درخواست‌های مرجوعی مشتریان
//  مسیر: /admin/returns   |   API: /api/admin/returns
//  جریان وضعیت: ثبت مشتری → در انتظار بررسی → (نیازمند بررسی) → تأیید/رد →
//  دریافت کالا (بازگشت واقعی موجودی به انبار) → تکمیل (بازپرداخت در چارچوب
//  زیرساخت مالی موجود). هر تغییر وضعیت در تاریخچه ثبت و ایمیلی می‌شود.
//  (سبک صفحه مطابق سایر صفحات پیشخوان: adminLayout + axios + confirmAction)
// =====================================================================
import { adminLayout } from './layout.js';
import { escAdmin } from './esc.js';

const ST = {
    pending: ['در انتظار بررسی', 'bg-amber-100 text-amber-800'],
    reviewing: ['در حال بررسی', 'bg-sky-100 text-sky-800'],
    approved: ['تأیید شده', 'bg-emerald-100 text-emerald-800'],
    rejected: ['رد شده', 'bg-red-100 text-red-700'],
    received: ['کالا دریافت شد', 'bg-indigo-100 text-indigo-800'],
    completed: ['تکمیل شد', 'bg-slate-200 text-slate-700'],
    cancelled: ['لغو شده', 'bg-slate-100 text-slate-500']
};

export function adminReturnsPage() {
    const content = `
    <div class="space-y-4" dir="rtl">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-lg font-bold text-slate-800">مرجوعی‌های کالا</h2>
          <p class="text-xs text-slate-500 mt-1">درخواست‌های مرجوعی ثبت‌شده توسط مشتریان. با «دریافت کالا» موجودی واقعاً به انبار برمی‌گردد؛ بازپرداخت مالی در بخش مالی (برگه‌های مرجوعی) تأیید می‌شود.</p>
        </div>
        <select id="rt-filter" class="border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
          <option value="">همهٔ وضعیت‌ها</option>
          ${Object.entries(ST).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}
        </select>
      </div>

      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 text-slate-600 text-xs">
              <tr>
                <th class="p-3 text-right">#</th>
                <th class="p-3 text-right">سفارش</th>
                <th class="p-3 text-right">مشتری</th>
                <th class="p-3 text-center">اقلام</th>
                <th class="p-3 text-right">مبلغ تقریبی بازپرداخت</th>
                <th class="p-3 text-right">تاریخ</th>
                <th class="p-3 text-center">وضعیت</th>
                <th class="p-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody id="rt-rows" class="divide-y divide-slate-100"></tbody>
          </table>
        </div>
        <div id="rt-empty" class="hidden p-8 text-center text-slate-400 text-sm">
          <i class="fas fa-rotate-left text-3xl mb-2 block"></i>
          هیچ درخواست مرجوعی ثبت نشده است.
        </div>
      </div>

      <!-- مودال جزئیات و تصمیم -->
      <div id="rt-modal" class="hidden fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-y-auto">
        <div class="bg-white rounded-2xl w-full max-w-3xl my-8 shadow-2xl">
          <div class="flex items-center justify-between p-4 border-b border-slate-100">
            <h3 class="font-bold text-slate-800" id="rt-modal-title">جزئیات درخواست مرجوعی</h3>
            <button id="rt-modal-close" class="text-slate-400 hover:text-slate-700"><i class="fas fa-times text-lg"></i></button>
          </div>
          <div id="rt-modal-body" class="p-4 space-y-4 text-sm"></div>
        </div>
      </div>
    </div>

    <script>
    (function () {
      var $ = function (id) { return document.getElementById(id); };
      var ST = ${JSON.stringify(ST)};
      function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fp(n) { try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); } }
      function fd(s) { try { return new Date(String(s).replace(' ', 'T')).toLocaleDateString('fa-IR') + ' ' + new Date(String(s).replace(' ', 'T')).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return esc(s); } }
      function badge(st) { var x = ST[st] || [st, 'bg-slate-100 text-slate-500']; return '<span class="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ' + x[1] + '">' + esc(x[0]) + '</span>'; }

      function load() {
        $('rt-rows').innerHTML = '<tr><td colspan="8" class="p-6 text-center text-slate-400 text-sm">در حال دریافت…</td></tr>';
        var st = $('rt-filter').value;
        axios.get('/api/admin/returns' + (st ? '?status=' + encodeURIComponent(st) : '')).then(function (r) {
          var items = (r.data.data && r.data.data.items) || [];
          $('rt-empty').classList.toggle('hidden', items.length > 0);
          if (!items.length) { $('rt-rows').innerHTML = ''; return; }
          var html = '';
          items.forEach(function (x) {
            html += '<tr class="hover:bg-slate-50">'
              + '<td class="p-3 font-bold text-slate-400">' + x.id + '</td>'
              + '<td class="p-3 nc-mono">' + esc(x.order_number || '') + '</td>'
              + '<td class="p-3">' + esc(x.customer_name || x.user_name || '—') + '</td>'
              + '<td class="p-3 text-center">' + fp(x.items_count || '') + '</td>'
              + '<td class="p-3 whitespace-nowrap">' + fp(x.refund_amount) + ' تومان</td>'
              + '<td class="p-3 text-xs text-slate-500">' + fd(x.created_at) + '</td>'
              + '<td class="p-3 text-center">' + badge(x.status) + '</td>'
              + '<td class="p-3 text-center"><button class="rt-view border border-slate-200 hover:bg-indigo-50 rounded-lg px-2 py-1 text-xs" data-id="' + x.id + '"><i class="fas fa-eye ml-1"></i>بررسی</button></td>'
              + '</tr>';
          });
          $('rt-rows').innerHTML = html;
          document.querySelectorAll('.rt-view').forEach(function (b) { b.onclick = function () { openDetail(Number(b.getAttribute('data-id'))); }; });
        }).catch(function (e) {
          $('rt-rows').innerHTML = '<tr><td colspan="8" class="p-6 text-center text-red-500 text-sm">خطا در دریافت درخواست‌ها</td></tr>';
          window.toast((e && e.response && e.response.data && e.response.data.message) || 'خطا', 'error');
        });
      }

      var DECISIONS = {
        pending: [['reviewing', 'نیازمند بررسی', 'sky'], ['approved', 'تأیید درخواست', 'emerald'], ['rejected', 'رد درخواست', 'red']],
        reviewing: [['approved', 'تأیید درخواست', 'emerald'], ['rejected', 'رد درخواست', 'red']],
        approved: [['received', 'کالا دریافت شد (بازگشت به انبار)', 'indigo'], ['rejected', 'رد درخواست', 'red']],
        received: [['completed', 'تکمیل و ثبت بازپرداخت', 'slate']]
      };

      function openDetail(id) {
        $('rt-modal').classList.remove('hidden');
        $('rt-modal-body').innerHTML = '<div class="text-center p-6"><span class="spinner"></span></div>';
        axios.get('/api/admin/returns/' + id).then(function (r) {
          var x = r.data.data;
          $('rt-modal-title').innerHTML = 'درخواست مرجوعی #' + x.id + ' — سفارش <span class="nc-mono">' + esc(x.order_number) + '</span> ' + badge(x.status);
          var html = '';
          html += '<div class="grid grid-cols-2 gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl p-3">'
            + '<div>مشتری: <b>' + esc(x.customer_name || '—') + '</b></div>'
            + '<div>تلفن: <b class="nc-mono">' + esc(x.customer_phone || '—') + '</b></div>'
            + '<div>مبلغ سفارش: <b>' + fp(x.order_total) + ' تومان</b></div>'
            + '<div>تاریخ درخواست: <b>' + fd(x.created_at) + '</b></div>'
            + (x.evidence_file ? '<div class="col-span-2">تصویر مدرک: <a href="' + esc(x.evidence_file) + '" target="_blank" class="text-indigo-600 underline">مشاهده تصویر</a></div>' : '')
            + (x.customer_note ? '<div class="col-span-2">توضیح مشتری: ' + esc(x.customer_note) + '</div>' : '')
            + '</div>';
          html += '<div><div class="font-bold text-slate-700 mb-1">اقلام مرجوعی</div><table class="w-full text-xs"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2 text-right">کالا</th><th class="p-2 text-center">تعداد مرجوعی</th><th class="p-2 text-center">خریداری‌شده</th><th class="p-2 text-right">دلیل</th><th class="p-2 text-right">مبلغ واحد</th></tr></thead><tbody>'
            + (x.items || []).map(function (it) {
              return '<tr class="border-t border-slate-100"><td class="p-2">' + esc(it.product_name) + '</td><td class="p-2 text-center font-bold">' + fp(it.quantity) + '</td><td class="p-2 text-center text-slate-400">' + fp(it.ordered_quantity) + '</td><td class="p-2 text-slate-500">' + esc(it.reason || '—') + '</td><td class="p-2">' + fp(it.unit_price) + '</td></tr>';
            }).join('') + '</tbody></table></div>';
          html += '<div><div class="font-bold text-slate-700 mb-1">تاریخچه وضعیت</div><ul class="text-xs space-y-1 text-slate-600">'
            + (x.events || []).map(function (ev) { return '<li><i class="fas fa-circle text-[6px] ml-1 text-slate-300"></i>' + fd(ev.created_at) + ' — ' + (ST[ev.to_status] || [ev.to_status])[0] + (ev.user_name ? ' <span class="text-slate-400">(' + esc(ev.user_name) + ')</span>' : '') + (ev.note ? ' — ' + esc(ev.note) : '') + '</li>'; }).join('')
            + '</ul></div>';
          var ds = DECISIONS[x.status] || [];
          if (ds.length) {
            html += '<div class="border-t border-slate-100 pt-3"><div class="font-bold text-slate-700 mb-2">تصمیم مدیر</div>'
              + '<textarea id="rt-note" rows="2" placeholder="یادداشت (در تاریخچه و اعلان مشتری ثبت می‌شود)" class="w-full border border-slate-200 rounded-lg p-2 text-xs"></textarea>'
              + '<div class="flex flex-wrap gap-2 mt-2">'
              + ds.map(function (d0) { return '<button class="rt-decide rounded-lg px-3 py-2 text-xs font-bold text-white bg-' + d0[2] + '-600 hover:bg-' + d0[2] + '-700" data-id="' + x.id + '" data-status="' + d0[0] + '"><i class="fas fa-check ml-1"></i>' + d0[1] + '</button>'; }).join('')
              + '</div></div>';
          }
          $('rt-modal-body').innerHTML = html;
          document.querySelectorAll('.rt-decide').forEach(function (b) {
            b.onclick = function () {
              var sid = Number(b.getAttribute('data-id'));
              var st = b.getAttribute('data-status');
              var note = ($('rt-note') && $('rt-note').value) || '';
              var label = (ST[st] || [st])[0];
              window.confirmAction('وضعیت درخواست به «' + label + '» تغییر کند؟' + (st === 'received' ? ' موجودی کالاها به انبار برمی‌گردد.' : '')).then(function (ok) {
                if (!ok) return;
                axios.put('/api/admin/returns/' + sid + '/status', { status: st, note: note }).then(function (r2) {
                  window.toast(r2.data.message || 'ثبت شد', 'success'); load(); openDetail(sid);
                }).catch(function (e2) { window.toast((e2.response && e2.response.data && e2.response.data.message) || 'خطا', 'error'); });
              });
            };
          });
        }).catch(function (e) {
          $('rt-modal-body').innerHTML = '<div class="p-6 text-center text-red-500 text-sm">خطا در دریافت جزئیات</div>';
        });
      }

      $('rt-modal-close').onclick = function () { $('rt-modal').classList.add('hidden'); };
      $('rt-filter').onchange = load;
      load();
    })();
    </script>
    `;
    return adminLayout({ title: 'مرجوعی‌ها', currentPath: '/admin/returns' }, content);
}
