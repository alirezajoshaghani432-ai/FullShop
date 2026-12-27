/* ردیاب تحلیل رفتار رادیس (2026-12-26) — ناشناس، سبک، بدون PII
 * - شناسهٔ سشن تصادفی در sessionStorage (شخصی‌سازی‌پذیر نیست و ذخیرهٔ بلندمدت ندارد)
 * - UTM فقط در سشن؛ ارسال با sendBeacon؛ هیچ اطلاعات شخصی ارسال نمی‌شود
 * - عملکرد فروشگاه به این اسکریپت وابسته نیست (try/catch کامل)
 */
(function () {
  try {
    var SS = window.sessionStorage;
    if (!SS) return;
    var sid = SS.getItem('ncp_sid');
    if (!sid) { sid = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); SS.setItem('ncp_sid', sid); }
    var q = new URLSearchParams(location.search);
    ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
      var v = q.get(k);
      if (v) SS.setItem('ncp_' + k, String(v).slice(0, 180));
    });
    function send(type, extra) {
      try {
        var body = JSON.stringify({
          type: type, path: location.pathname.slice(0, 400), session_id: sid,
          product_id: (extra && extra.product_id) || null,
          utm_source: SS.getItem('ncp_utm_source') || '', utm_medium: SS.getItem('ncp_utm_medium') || '', utm_campaign: SS.getItem('ncp_utm_campaign') || ''
        });
        if (navigator.sendBeacon) navigator.sendBeacon('/api/analytics/collect', new Blob([body], { type: 'application/json' }));
        else fetch('/api/analytics/collect', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: body }).catch(function () {});
      } catch (e) { /* noop */ }
    }
    var p = location.pathname;
    if (/^\/product\//.test(p)) send('product_view');
    else if (p === '/checkout') send('checkout_start');
    else if (/^\/order-success\//.test(p)) send('order_complete');
    else if (p === '/' || p === '/products' || p === '/categories' || p === '/brands') send('visit');
    window.addEventListener('error', function () { send('js_error'); });
    // قلاب افزودن به سبد — بدون تغییر رفتار واقعی سبد
    var origAdd = window.NCPCart && window.NCPCart.add;
    if (origAdd) {
      window.NCPCart.add = function (product, qty) {
        try { send('add_to_cart', { product_id: product && product.id }); } catch (e) {}
        return origAdd.apply(this, arguments);
      };
    }
    // UTM در ثبت سفارش: تکمیل خودکار فیلدهای مخفی فرم تسویه‌حساب
    document.addEventListener('submit', function (ev) {
      try {
        var f = ev.target;
        if (!f || !f.querySelector || !f.querySelector('input[name=shipping_address]')) return;
        ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
          var v = SS.getItem('ncp_' + k);
          if (v && !f.querySelector('input[name="' + k + '"]')) {
            var i = document.createElement('input');
            i.type = 'hidden'; i.name = k; i.value = v;
            f.appendChild(i);
          }
        });
      } catch (e) {}
    }, true);
  } catch (e) { /* noop */ }
})();
