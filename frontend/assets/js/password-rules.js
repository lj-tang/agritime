/* 注册与改密共用的密码规则；登录旧账号时不套用新强度规则。 */
(function (root) {
  'use strict';
  var COMMON = ['12345678', '123456789', '1234567890', 'abcdefgh', 'qwerty123', 'password1', 'abc12345', 'abcd1234', 'a1234567', 'agritime2026'];

  function sequential(pwd) {
    var s = pwd.toLowerCase();
    var chains = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl'];
    for (var i = 0; i < chains.length; i++) {
      var c = chains[i];
      var r = c.split('').reverse().join('');
      if (c.indexOf(s) >= 0 || r.indexOf(s) >= 0) return true;
    }
    return false;
  }

  function validate(pwd, username) {
    var value = pwd || '';
    if (!value) return '请输入密码';
    if (value.length < 8) return '密码至少 8 位';
    if (value.length > 64) return '密码最多 64 位';
    if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return '密码需同时包含字母和数字';
    if (/^(.)\1+$/.test(value)) return '密码不能全部是同一个字符';
    var lower = value.toLowerCase();
    if (COMMON.indexOf(lower) >= 0 || sequential(value)) return '密码过于简单，请不要使用连续或常见组合';
    if (/^(.{2})\1{2,}$/.test(value)) return '密码不能由两个字符简单重复组成';
    var name = (username || '').trim().toLowerCase();
    if (name.length >= 3 && lower.indexOf(name) >= 0) return '密码中不要直接包含用户名';
    return '';
  }

  var api = { validate: validate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PasswordRules = api;
})(typeof window !== 'undefined' ? window : null);
