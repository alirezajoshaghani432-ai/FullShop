// ===== 2026-12-28 — «صفحات سایت»: فهرست و مدیریت همهٔ صفحات عمومی =====
//
// درخواست کارفرما: «هر صفحه‌ای که توی سایت هست می‌خواهم از پیشخوان ببینم و
// مدیریت کنم». پیش از این هیچ فهرستی وجود نداشت و مسیرها فقط به‌صورت
// hardcoded داخل dist/server.js ثبت بودند.
//
// داده از جدول `site_routes` می‌آید (seed شده در dist/utils/site-routes.js و
// dist/db/index.js) و سه کار انجام می‌دهد:
//   • نمایش همهٔ صفحات (ثابت + الگوهای پویا) با گروه، منبع محتوا و وضعیت
//   • فعال/غیرفعال کردن واقعی (میدلور site-routes در server.js اعمال می‌کند)
//   • سئوی دستی (عنوان/توضیح/کلمات کلیدی/noindex) روی همان صفحهٔ عمومی
//   • «بررسی سلامت»: هر صفحهٔ ثابت را از خود همین سرور می‌خواند و کد وضعیت
//     را نشان می‌دهد (۲۰۰ سالم، ۴۰۴/۵۰۰ خراب).
//
// صفحات «حیاتی» (خانه/سبد/تسویه/ورود) دکمهٔ غیرفعال‌سازی قفل دارند.
import { adminLayout } from './layout.js';

export function adminSiteRoutesPage() {
    const content = `
    <div class="bg-white rounded-xl shadow-sm p-5">
      <div class="flex items-center justify-between flex-wrap gap-2 mb-3">
        <h2 class="font-bold text-slate-800"><i class="fas fa-sitemap ml-1 text-indigo-600"></i>صفحات سایت</h2>
        <div class="flex gap-2">
          <button type="button" id="sr-check" class="border border-slate-200 px-4 py-2 rounded-lg text-sm hover:bg-slate-50"><i class="fas fa-stethoscope ml-1"></i>بررسی سلامت صفحات</button>
          <button type="button" id="sr-reload" class="border border-slate-200 px-4 py-2 rounded-lg text-sm hover:bg-slate-50"><i class="fas fa-rotate ml-1"></i>به‌روزرسانی</button>
        </div>
      </div>

      <div class="bg-sky-50 border border-sky-200 rounded-lg p-3 text-xs text-sky-800 mb-4 leading-6">
        <i class="fas fa-circle-info ml-1"></i>
        همهٔ صفحات عمومی سایت اینجا فهرست شده‌اند.
        <b>غیرفعال کردن</b> یک صفحهٔ ثابت باعث می‌شود آدرس آن (و در صورت الگو بودن، همهٔ زیرمسیرهایش) واقعاً ۴۰۴ شود.
        <b>صفحات حیاتی</b> (صفحه اصلی، سبد خرید، تسویه، ورود) قفل‌اند و هرگز خاموش نمی‌شوند.
        <b>سئوی دستی</b> فقط وقتی مقدار داشته باشد اعمال می‌شود؛ خالی بودن یعنی همان سئوی پیش‌فرض سایت.
        صفحات «الگو» (محصول/مقاله/فرود) آدرس ثابت ندارند و هر بار با دادهٔ تازه رندر می‌شوند.
      </div>

      <div class="flex flex-wrap gap-2 mb-3">
        <input id="sr-q" type="search" placeholder="جستجو در نام یا آدرس صفحه…" class="border rounded-lg px-3 py-2 text-sm w-64">
        <select id="sr-grp" class="border rounded-lg px-3 py-2 text-sm"><option value="">همهٔ گروه‌ها</option></select>
        <span id="sr-count" class="text-xs text-slate-400 self-center"></span>
      </div>

      <div id="sr-list" class="overflow-x-auto"><div class="text-center py-10"><span class="spinner"></span></div></div>
    </div>

    <script>
      var SR_ROWS = [], SR_STATUS = {};
      var SR_GROUPS = ${JSON.stringify([])};

      function srOpenable(r) {
        return r.kind === 'static';
      }
      function srStatusCell(r) {
        if (r.kind !== 'static') return '<span class="text-[11px] text-slate-400">الگوی پویا</span>';
        if (!(r.id in SR_STATUS)) return '<span class="text-[11px] text-slate-400">—</span>';
        var s = SR_STATUS[r.id];
        if (s === 200) return '<span class="text-[11px] text-emerald-600"><i class="fas fa-circle-check ml-1"></i>200 سالم</span>';
        if (!s) return '<span class="text-[11px] text-red-500"><i class="fas fa-circle-xmark ml-1"></i>عدم دسترسی</span>';
        return '<span class="text-[11px] text-red-500"><i class="fas fa-circle-xmark ml-1"></i>' + s + '</span>';
      }
      function srFiltered() {
        var q = (document.getElementById('sr-q').value || '').trim().toLowerCase();
        var g = document.getElementById('sr-grp').value;
        return SR_ROWS.filter(function (r) {
          if (g && r.grp !== g) return false;
          if (!q) return true;
          return (r.label || '').toLowerCase().indexOf(q) >= 0
              || (r.path || '').toLowerCase().indexOf(q) >= 0
              || (r.source || '').toLowerCase().indexOf(q) >= 0;
        });
      }
      function renderSR() {
        var rows = srFiltered();
        document.getElementById('sr-count').textContent = rows.length + ' از ' + SR_ROWS.length + ' صفحه';
        if (!rows.length) {
          document.getElementById('sr-list').innerHTML = '<p class="text-center text-slate-400 py-10">صفحه‌ای پیدا نشد.</p>';
          return;
        }
        var groups = [];
        rows.forEach(function (r) { if (groups.indexOf(r.grp) < 0) groups.push(r.grp); });
        var html = '<table class="w-full text-sm"><thead class="bg-slate-50 text-xs"><tr>'
          + '<th class="px-3 py-3 text-right">صفحه</th>'
          + '<th class="px-3 py-3 text-right">آدرس</th>'
          + '<th class="px-3 py-3 text-right">نوع</th>'
          + '<th class="px-3 py-3 text-right">منبع محتوا</th>'
          + '<th class="px-3 py-3 text-right">سئو</th>'
          + '<th class="px-3 py-3 text-right">سلامت</th>'
          + '<th class="px-3 py-3 text-right">وضعیت</th>'
          + '<th class="px-3 py-3 text-right">عملیات</th></tr></thead><tbody>';
        groups.forEach(function (g) {
          html += '<tr><td colspan="8" class="px-3 pt-4 pb-1 text-[11px] font-bold text-indigo-600 bg-slate-50/60">'
                + escAdmin(g) + '</td></tr>';
          rows.filter(function (r) { return r.grp === g; }).forEach(function (r) {
            var link = srOpenable(r)
              ? '<a href="' + escAdmin(r.path) + '" target="_blank" rel="noopener" dir="ltr" class="text-indigo-600 text-xs hover:underline">' + escAdmin(r.path) + ' <i class="fas fa-up-right-from-square text-[10px]"></i></a>'
              : '<span dir="ltr" class="text-xs text-slate-500">' + escAdmin(r.path) + '</span>';
            var kind = r.kind === 'static'
              ? '<span class="badge badge-active">ثابت</span>'
              : '<span class="badge badge-inactive">الگو</span>';
            var seoBits = [];
            if (r.seo_title) seoBits.push('<i class="fas fa-check text-emerald-600" title="عنوان سئو"></i>');
            if (r.seo_description) seoBits.push('<i class="fas fa-check text-emerald-600" title="توضیح سئو"></i>');
            if (r.noindex) seoBits.push('<span class="text-[10px] bg-amber-100 text-amber-700 rounded px-1">noindex</span>');
            var seo = seoBits.length ? seoBits.join(' ') : '<span class="text-slate-300">پیش‌فرض</span>';
            var status = r.is_active
              ? '<span class="badge badge-active">فعال</span>'
              : '<span class="badge badge-inactive">غیرفعال</span>';
            var power = r.critical
              ? '<span class="text-slate-300 ml-2" title="صفحهٔ حیاتی — غیرفعال‌سازی قفل است"><i class="fas fa-lock"></i></span>'
              : '<button type="button" onclick="srToggle(' + r.id + ')" class="' + (r.is_active ? 'text-amber-600' : 'text-emerald-600') + ' ml-2" title="' + (r.is_active ? 'غیرفعال کردن' : 'فعال کردن') + '"><i class="fas fa-power-off"></i></button>';
            html += '<tr class="border-t hover:bg-slate-50/60">'
              + '<td class="px-3 py-2 font-bold text-slate-700">' + escAdmin(r.label) + (r.critical ? ' <i class="fas fa-star text-[10px] text-amber-500" title="حیاتی"></i>' : '') + '</td>'
              + '<td class="px-3 py-2">' + link + '</td>'
              + '<td class="px-3 py-2">' + kind + '</td>'
              + '<td class="px-3 py-2 text-xs text-slate-500">' + escAdmin(r.source || '—') + '</td>'
              + '<td class="px-3 py-2 text-xs">' + seo + '</td>'
              + '<td class="px-3 py-2 sr-health">' + srStatusCell(r) + '</td>'
              + '<td class="px-3 py-2">' + status + '</td>'
              + '<td class="px-3 py-2 whitespace-nowrap">'
              + '<button type="button" onclick="srEdit(' + r.id + ')" class="text-indigo-600 ml-2" title="ویرایش (سئو و وضعیت)"><i class="fas fa-pen"></i></button>'
              + power
              + '</td></tr>';
          });
        });
        html += '</tbody></table>';
        document.getElementById('sr-list').innerHTML = html;
      }

      function srForm(r) {
        return '<form id="sr-form" class="space-y-3">'
          + '<div class="bg-slate-50 border rounded-lg p-3 text-xs text-slate-600 leading-6">'
          + '<b>' + escAdmin(r.label) + '</b> — <span dir="ltr">' + escAdmin(r.path) + '</span><br>'
          + 'منبع محتوا: ' + escAdmin(r.source || '—') + ' · نوع: ' + (r.kind === 'static' ? 'صفحهٔ ثابت' : 'الگوی پویا')
          + '</div>'
          + '<div class="grid md:grid-cols-2 gap-3">'
          + '<div><label class="block text-sm mb-1">عنوان سئو (title)</label><input name="seo_title" maxlength="255" value="' + escAdmin(r.seo_title || '') + '" placeholder="خالی = عنوان پیش‌فرض سایت" class="w-full border rounded-lg px-3 py-2 text-sm"></div>'
          + '<div><label class="block text-sm mb-1">کلمات کلیدی</label><input name="seo_keywords" maxlength="500" value="' + escAdmin(r.seo_keywords || '') + '" class="w-full border rounded-lg px-3 py-2 text-sm"></div>'
          + '</div>'
          + '<div><label class="block text-sm mb-1">توضیح سئو (description)</label><textarea name="seo_description" maxlength="500" rows="2" placeholder="خالی = توضیح پیش‌فرض سایت" class="w-full border rounded-lg px-3 py-2 text-sm">' + escAdmin(r.seo_description || '') + '</textarea></div>'
          + '<div class="grid md:grid-cols-2 gap-3">'
          + '<div><label class="block text-sm mb-1">نمایش در نتایج جستجو</label><select name="noindex" class="w-full border rounded-lg px-3 py-2 text-sm"><option value="0"' + (!r.noindex ? ' selected' : '') + '>بله (ایندکس شود)</option><option value="1"' + (r.noindex ? ' selected' : '') + '>خیر (noindex)</option></select></div>'
          + (r.critical
              ? '<div><label class="block text-sm mb-1">وضعیت صفحه</label><select disabled class="w-full border rounded-lg px-3 py-2 text-sm bg-slate-100"><option>فعال (صفحهٔ حیاتی — قفل)</option></select></div>'
              : '<div><label class="block text-sm mb-1">وضعیت صفحه</label><select name="is_active" class="w-full border rounded-lg px-3 py-2 text-sm"><option value="1"' + (r.is_active ? ' selected' : '') + '>فعال</option><option value="0"' + (!r.is_active ? ' selected' : '') + '>غیرفعال (۴۰۴ شود)</option></select></div>')
          + '</div>'
          + '<div class="flex gap-2 pt-3 border-t"><button type="submit" class="btn-indigo text-white px-5 py-2 rounded-lg text-sm">ذخیره</button>'
          + '<button type="button" onclick="closeModal(true)" class="px-5 py-2 bg-slate-200 rounded-lg text-sm">انصراف</button></div>'
          + '</form>';
      }

      window.srEdit = function (id) {
        var r = SR_ROWS.find(function (x) { return x.id === id; });
        if (!r) return;
        showModal('تنظیمات صفحه: ' + r.label, srForm(r));
        document.getElementById('sr-form').addEventListener('submit', async function (e) {
          e.preventDefault();
          var data = Object.fromEntries(new FormData(e.target).entries());
          data.noindex = parseInt(data.noindex || '0');
          if (data.is_active !== undefined) data.is_active = parseInt(data.is_active);
          try {
            await axios.put('/api/content/admin/site-routes/' + id, data);
            toast('ذخیره شد', 'success');
            closeModal();
            await loadSR();
          } catch (err) { toast((err.response && err.response.data && err.response.data.message) || 'خطا در ذخیره', 'error'); }
        });
      };

      window.srToggle = function (id) {
        var r = SR_ROWS.find(function (x) { return x.id === id; });
        if (!r) return;
        var turningOff = !!r.is_active;
        var msg = turningOff
          ? '«' + r.label + '» غیرفعال شود؟ بازدیدکنندگان به‌جای این صفحه ۴۰۴ می‌بینند.'
          : '«' + r.label + '» دوباره فعال شود؟';
        confirmDialog(msg, async function () {
          try {
            await axios.post('/api/content/admin/site-routes/' + id + '/toggle');
            toast('انجام شد', 'success');
            await loadSR();
          } catch (err) { toast((err.response && err.response.data && err.response.data.message) || 'خطا', 'error'); }
        });
      };

      document.getElementById('sr-reload').addEventListener('click', function () { loadSR(); });
      document.getElementById('sr-q').addEventListener('input', renderSR);
      document.getElementById('sr-grp').addEventListener('change', renderSR);

      document.getElementById('sr-check').addEventListener('click', async function () {
        var btn = this;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin ml-1"></i>در حال بررسی…';
        try {
          var r = await axios.get('/api/content/admin/site-routes/check');
          SR_STATUS = {};
          (r.data.data || []).forEach(function (x) { SR_STATUS[x.id] = x.status; });
          renderSR();
          toast(r.data.message || 'بررسی انجام شد', 'success');
        } catch (err) { toast('بررسی ناموفق بود', 'error'); }
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-stethoscope ml-1"></i>بررسی سلامت صفحات';
      });

      async function loadSR() {
        try {
          var r = await axios.get('/api/content/admin/site-routes');
          SR_ROWS = r.data.data || [];
          var sel = document.getElementById('sr-grp');
          var cur = sel.value;
          var groups = [];
          SR_ROWS.forEach(function (x) { if (groups.indexOf(x.grp) < 0) groups.push(x.grp); });
          sel.innerHTML = '<option value="">همهٔ گروه‌ها</option>' + groups.map(function (g) {
            return '<option value="' + escAdmin(g) + '"' + (g === cur ? ' selected' : '') + '>' + escAdmin(g) + '</option>';
          }).join('');
          renderSR();
        } catch (err) {
          document.getElementById('sr-list').innerHTML = '<p class="text-center text-red-500 py-10">خطا در دریافت فهرست صفحات.</p>';
        }
      }
      loadSR();
    </script>
  `;
    return adminLayout({ title: 'صفحات سایت', currentPath: '/admin/site-routes' }, content);
}
