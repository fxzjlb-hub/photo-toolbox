/* ==========================================================================
   光影工具箱 · 工具主页（陈列全部摄影工具，支持分类筛选，点击即用）
   ========================================================================== */
(function (root) {
  'use strict';

  function render(mount, ctx) {
    var readyTools = root.PhotoToolbox.getTools().filter(function (t) {
      return t.group !== 'home';
    });

    // 动态收集分类标签（保持注册顺序）
    var categories = [];
    readyTools.forEach(function (t) {
      var cat = t.category || '摄影工具';
      if (categories.indexOf(cat) === -1) categories.push(cat);
    });

    var activeCat = 'all';

    mount.innerHTML =
      '<section class="home-hero">' +
        '<div>' +
          '<span class="home-hero-badge">现场外拍 · 离线可用</span>' +
          '<h1 class="home-hero-title">光影工具箱</h1>' +
          '<p class="home-hero-desc">聚合慢门曝光、胶片倒易律、EV 阳光十六、闪光布光、景深超焦距、延时星空、存储估算、本地 EXIF 解析、色温屏幕卡及火烧云星图查询，点击下方卡片即可使用。</p>' +
        '</div>' +
      '</section>' +

      '<div class="home-filter-bar" id="homeCatBar" role="tablist" aria-label="工具分类筛选">' +
        '<button type="button" class="chip-btn active" data-cat="all">全部 (' + readyTools.length + ')</button>' +
        categories.map(function (cat) {
          var count = readyTools.filter(function (t) { return (t.category || '摄影工具') === cat; }).length;
          return '<button type="button" class="chip-btn" data-cat="' + cat + '">' + cat + ' (' + count + ')</button>';
        }).join('') +
      '</div>' +

      '<section class="home-grid" id="homeToolGrid" aria-label="摄影工具列表"></section>' +

      '<footer class="home-disclaimer">' +
        '<span>数据仅供参考，网站作者FXZJLB，问题反馈QQ1626765235</span>' +
      '</footer>';

    var gridEl = mount.querySelector('#homeToolGrid');
    var catBar = mount.querySelector('#homeCatBar');

    function drawGrid() {
      var list = activeCat === 'all'
        ? readyTools
        : readyTools.filter(function (t) { return (t.category || '摄影工具') === activeCat; });

      gridEl.innerHTML = list.map(function (tool) {
        return (
          '<button type="button" class="tool-tile" data-open-tool="' + tool.id + '">' +
            '<div class="tool-tile-head">' +
              '<span class="tool-tile-icon" aria-hidden="true">' + (tool.icon || '◆') + '</span>' +
              '<span class="tool-tile-tag">' + (tool.category || '摄影工具') + '</span>' +
            '</div>' +
            '<h2 class="tool-tile-title">' + tool.name + '</h2>' +
            '<p class="tool-tile-desc">' + (tool.homeDesc || tool.shortDesc || '') + '</p>' +
            '<div class="tool-tile-foot">' +
              '<span class="tool-tile-features">' + (tool.highlights || '') + '</span>' +
              '<span class="tool-tile-enter">' + (tool.externalUrl ? '前往查询 ↗' : '立即使用 →') + '</span>' +
            '</div>' +
          '</button>'
        );
      }).join('');

      gridEl.querySelectorAll('button[data-open-tool]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          ctx.navigate(btn.getAttribute('data-open-tool'));
        });
      });
    }

    catBar.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button[data-cat]');
      if (!btn) return;
      activeCat = btn.getAttribute('data-cat');
      catBar.querySelectorAll('button').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
      drawGrid();
    });

    drawGrid();
  }

  root.PhotoToolbox.registerTool({
    id: 'home',
    name: '工具主页',
    shortDesc: '全部摄影工具',
    icon: '⊞',
    group: 'home',
    render: render
  });
})(window);
