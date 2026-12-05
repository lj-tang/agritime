/* 首页登录守卫：游客显式进入时保留本地模式，接口不可用时允许离线使用。 */
(function () {
  'use strict';
  if (location.protocol === 'file:') return;
  var guest = false;
  try {
    guest = new URLSearchParams(location.search).get('guest') === '1' || localStorage.getItem('agritime.guest') === '1';
    // 游客从 auth.html?guest=1 进来后记住状态：刷新/跳子页再回来不会被守卫反复踢回登录页
    if (new URLSearchParams(location.search).get('guest') === '1') localStorage.setItem('agritime.guest', '1');
  } catch (e) { guest = new URLSearchParams(location.search).get('guest') === '1'; }
  fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
    .then(function (r) {
      if (r.status === 401 && !guest) {
        location.replace('./auth.html?next=' + encodeURIComponent('./index.html'));
      }
      return r.ok ? r.json() : null;
    })
    .then(function (data) {
      if (data && data.data && data.data.user) document.body.setAttribute('data-auth', 'signed-in');
      else if (guest) document.body.setAttribute('data-auth', 'guest');
    })
    .catch(function () { document.body.setAttribute('data-auth', guest ? 'guest' : 'offline'); });
})();
