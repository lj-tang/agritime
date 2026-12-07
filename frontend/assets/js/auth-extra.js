/* 登录页补充：背景按时段选一张（清晨 / 黄昏 / 夜晚），天气不好时压暗；
   密码规则只做即时反馈，不改变原有校验口径（后端仍以「≥6 位」为准）。 */
(function () {
  var layers = document.querySelectorAll('.auth-bg-cycle span');
  if (layers.length === 3) {
    var h = new Date().getHours();
    var weather = '';
    try {
      var wc = document.getElementById('weather-card');
      weather = (wc && wc.getAttribute('data-weather')) || '';
    } catch (e) { weather = ''; }

    var idx;
    if (h >= 5 && h < 11) idx = 0;          // 清晨 5:00–10:59
    else if (h >= 16 && h < 19) idx = 1;    // 黄昏 16:00–18:59
    else idx = 2;                            // 夜里 / 白天其余时段
    // 阴雨雪雾的白天按黄昏那张的灰调走，别把大太阳摆在下雨天
    if (idx === 0 && /rain|snow|overcast|fog|cloud/.test(weather)) idx = 1;

    layers[idx].classList.add('is-active');
  }

  var pwd = document.getElementById('password');
  var hint = document.getElementById('auth-pwd-hint');
  if (!pwd || !hint) return;

  function sync() {
    var v = pwd.value || '';
    hint.classList.toggle('is-ok', v.length >= 8 && /[A-Za-z]/.test(v) && /\d/.test(v));
  }
  pwd.addEventListener('input', sync);
  pwd.addEventListener('change', sync);
  sync();
})();
