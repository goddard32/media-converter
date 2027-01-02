/* Echo回响 · 主题 / 自定义背景 */
(function () {
  var TKEY = 'mc_theme';
  var BKEY = 'mc_bg';

  function getTheme() {
    try { return localStorage.getItem(TKEY) || 'light'; } catch (e) { return 'light'; }
  }
  function getBg() {
    try { return localStorage.getItem(BKEY) || ''; } catch (e) { return ''; }
  }
  function apply() {
    var t = getTheme();
    document.documentElement.setAttribute('data-theme', t);
    var bg = getBg();
    if (bg) {
      document.body.style.backgroundImage = 'url("' + bg + '")';
      document.body.style.backgroundSize = 'cover';
      document.body.style.backgroundAttachment = 'fixed';
      document.body.style.backgroundPosition = 'center top';
    } else {
      document.body.style.backgroundImage = '';
    }
  }
  window.MCTheme = {
    get: getTheme,
    set: function (t) {
      try { localStorage.setItem(TKEY, t === 'dark' ? 'dark' : 'light'); } catch (e) {}
      apply();
      return getTheme();
    },
    toggle: function () { return this.set(getTheme() === 'dark' ? 'light' : 'dark'); },
    setBg: function (dataUrl) {
      try { localStorage.setItem(BKEY, dataUrl); } catch (e) { return false; }
      apply();
      return true;
    },
    clearBg: function () { try { localStorage.removeItem(BKEY); } catch (e) {} apply(); },
    getBg: getBg,
    apply: apply
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
})();
