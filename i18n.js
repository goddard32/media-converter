/* Echo回响 · 语言切换（简体中文 / English，界面文字级切换） */
(function () {
  var DICT = {
    '首页': 'Home', '图库': 'Gallery', '论坛': 'Forum', '指南': 'Guide', '我的': 'Me',
    '开发者工具': 'Developer Tools', '更多': 'More', '学习': 'Learn', '活动': 'Events', '专区': 'Zone',
    '模板市场': 'Template Market', '最新': 'Latest', '最热': 'Hot', '推荐': 'Recommended',
    '按型号浏览 →': 'Browse by model →', '按型号浏览': 'Browse by model',
    '图片库': 'Image Library', '未登录': 'Not signed in', '已登录': 'Signed in',
    '登录后才能创建图片库': 'Sign in to create a library',
    '去「我的」登录 / 注册': 'Sign in / Sign up', '登录 / 注册': 'Sign in / Sign up',
    '新建图片库': 'New library', '创建图片库': 'Create library', '打开图片库': 'Open library',
    '打开': 'Open', '上传图片': 'Upload', '刷新': 'Refresh', '下载': 'Download', '删除': 'Delete',
    '退出登录': 'Sign out', '登录成功': 'Signed in', '注册成功': 'Signed up',
    '库名称，例如：旅行照片': 'Library name',
    '库名称': 'Library name', '库密码': 'Library password', '库密码打开': 'Open with password',
    '库 ID 或分享链接': 'Library ID or share link',
    '密码（至少 4 位）': 'Password (4+ chars)', '密码（至少 6 位）': 'Password (6+ chars)',
    '手机号（11 位）': 'Phone (11 digits)',
    '登录': 'Sign in', '注册': 'Sign up', '手机号登录 / 注册': 'Phone sign in / sign up',
    '我的图片库': 'My libraries', '我的账户': 'My account', '我的图库': 'My libraries',
    '关于 Echo回响': 'About Echo', '常见问题': 'FAQ', '摄影交流 | 反馈': 'Feedback',
    '主题模式': 'Theme', '跟随系统': 'System', '语言切换': 'Language', '简体中文': 'Simplified Chinese',
    '历史更新': 'Changelog', '用户协议': 'Terms of Service', '隐私政策': 'Privacy Policy',
    '重新登录': 'Sign in again', '个人中心': 'Profile', '发布作品': 'Publish', '使用指南': 'Guide',
    '发布图片到论坛': 'Post to forum', '发布到论坛': 'Post', '重新加载': 'Reload',
    '加载失败': 'Failed to load', '还没有帖子': 'No posts yet', '该型号下还没有帖子': 'No posts for this model',
    '相机型号目录': 'Camera Models', '该型号的帖子': 'Posts for this model',
    '选择自己图库里的图片（最多 9 张）：': 'Pick images from your libraries (max 9):',
    '标签，用逗号分隔，例如：风光, 人像': 'Tags, comma separated',
    '正文（可选，最多 2000 字）': 'Text (optional)',
    '标题（最多 80 字）': 'Title',
    '正在准备下载…': 'Preparing download…', '已开始下载': 'Download started',
    '上传图片': 'Upload images', '图片库 · 图库': 'Gallery', '发布': 'Publish',
    '提交反馈': 'Submit feedback', '反馈内容': 'Your feedback',
    '我的作品集': 'My works', '我的名片': 'My card', '设置': 'Settings',
    '深色主题': 'Dark theme', '浅色主题': 'Light theme', '自定义背景': 'Custom background',
    '选择背景图片': 'Choose background', '清除背景': 'Clear background', '保存': 'Save',
    '修改密码': 'Change password', '旧密码': 'Old password', '新密码': 'New password',
    '确认新密码': 'Confirm new password', '头像': 'Avatar', '昵称': 'Nickname',
    '管理员': 'Admin', '反馈列表': 'Feedback list', '编辑更新日志': 'Edit changelog',
    '保存更新日志': 'Save changelog', '返回': 'Back', '返回个人中心': 'Back to profile'
  };

  var lang = 'zh';
  var textStore = new WeakMap();
  var attrStore = new WeakMap();
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, PRE: 1 };
  var ATTRS = ['placeholder', 'title'];

  function matchCore(raw) {
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
    if (!m) return null;
    return m;
  }

  function walkText(root, toEnglish) {
    if (!document.createTreeWalker) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      var parent = n.parentNode;
      if (parent && SKIP[parent.nodeName]) continue;
      var raw = n.nodeValue;
      if (toEnglish) {
        var m = matchCore(raw);
        if (!m || !m[2]) continue;
        var tr = DICT[m[2]];
        if (tr === undefined) continue;
        if (!textStore.has(n)) textStore.set(n, raw);
        n.nodeValue = m[1] + tr + m[3];
      } else if (textStore.has(n)) {
        n.nodeValue = textStore.get(n);
        textStore.delete(n);
      }
    }
  }

  function walkAttrs(root, toEnglish) {
    var els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[title]') : [];
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      for (var j = 0; j < ATTRS.length; j++) {
        var a = ATTRS[j];
        if (!el.hasAttribute(a)) continue;
        var v = el.getAttribute(a);
        if (toEnglish) {
          var tr = DICT[v];
          if (tr === undefined) continue;
          var rec = attrStore.get(el) || {};
          if (!(a in rec)) rec[a] = v;
          attrStore.set(el, rec);
          el.setAttribute(a, tr);
        } else {
          var rec2 = attrStore.get(el) || {};
          if (a in rec2) { el.setAttribute(a, rec2[a]); }
        }
      }
    }
  }

  function apply() {
    if (!document.body) return;
    walkText(document.body, lang === 'en');
    walkAttrs(document.body, lang === 'en');
  }

  window.MCLang = {
    get: function () { return lang; },
    set: function (l) {
      lang = (l === 'en') ? 'en' : 'zh';
      try { localStorage.setItem('mc_lang', lang); } catch (e) {}
      apply();
      if (window.MCTheme) window.MCTheme.apply();
      return lang;
    },
    toggle: function () { return this.set(lang === 'en' ? 'zh' : 'en'); },
    apply: apply
  };

  try { lang = (localStorage.getItem('mc_lang') === 'en') ? 'en' : 'zh'; } catch (e) {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', apply);
  else apply();
})();
