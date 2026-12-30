/* علاقه‌مندی و مقایسه (2026-12-26) — کلاینت علاقه‌مندی (نیازمند ورود) + مقایسه (localStorage)
 * هیچ رفتار موجود صفحه را تغییر نمی‌دهد؛ فقط توابع سراسری برای دکمه‌های جدید.
 */
(function () {
  var CMP_KEY = 'ncp_compare';
  function getCompare() {
    try { return JSON.parse(localStorage.getItem(CMP_KEY) || '[]').slice(0, 4); } catch (e) { return []; }
  }
  function setCompare(list) {
    try { localStorage.setItem(CMP_KEY, JSON.stringify(list.slice(0, 4))); } catch (e) {}
  }
  window.compareAdd = function (pid) {
    pid = Number(pid);
    var list = getCompare();
    if (list.indexOf(pid) !== -1) { window.toast && window.toast('این محصول قبلاً در مقایسه است', 'warning'); return; }
    if (list.length >= 4) { window.toast && window.toast('حداکثر ۴ محصول هم‌زمان قابل مقایسه است', 'warning'); return; }
    list.push(pid);
    setCompare(list);
    window.toast && window.toast('به مقایسه اضافه شد (' + list.length + '/۴)', 'success');
  };
  window.compareRemove = function (pid) {
    setCompare(getCompare().filter(function (x) { return x !== Number(pid); }));
    if (typeof window.renderCompare === 'function') window.renderCompare();
  };
  window.compareCount = function () { return getCompare().length; };

  // علاقه‌مندی — فقط برای کاربر واردشده (API خودش کنترل می‌کند)
  window.wishlistToggle = async function (pid, btn) {
    try {
      var logged = window.NCPAuth && window.NCPAuth.isLoggedIn && window.NCPAuth.isLoggedIn();
      if (!logged) { location.href = '/login?redirect=' + encodeURIComponent(location.pathname); return; }
      var r = await axios.post('/api/account/wishlist/' + Number(pid));
      if (btn) btn.innerHTML = '<i class="fas fa-heart ml-1" style="color:#e11d48"></i><span>در علاقه‌مندی‌ها</span>';
      window.toast && window.toast(r.data.message || 'ثبت شد', 'success');
    } catch (e) {
      if (e.response && e.response.status === 401) { location.href = '/login?redirect=' + encodeURIComponent(location.pathname); return; }
      window.toast && window.toast((e.response && e.response.data && e.response.data.message) || 'خطا', 'error');
    }
  };
  // وضعیت قلب در بارگذاری صفحه محصول
  document.addEventListener('DOMContentLoaded', function () {
    try {
      var m = location.pathname.match(/^\/product\/([^/?#]+)/);
      if (!m || !window.NCPAuth || !window.NCPAuth.isLoggedIn || !window.NCPAuth.isLoggedIn()) return;
      // پیدا کردن id محصول از دکمه (اگر وجود دارد)
      var btn = document.getElementById('wishlist-btn');
      if (!btn) return;
      var pid = (btn.getAttribute('onclick') || '').match(/wishlistToggle\((\d+)/);
      if (!pid) return;
      axios.get('/api/account/wishlist').then(function (r) {
        var items = (r.data.data && r.data.data.items) || [];
        if (items.some(function (x) { return x.id === Number(pid[1]); })) {
          btn.innerHTML = '<i class="fas fa-heart ml-1" style="color:#e11d48"></i><span>در علاقه‌مندی‌ها</span>';
        }
      }).catch(function () {});
    } catch (e) {}
  });
})();
