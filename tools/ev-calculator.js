/* ==========================================================================
   光影工具箱 · EV 曝光值与阳光十六法则换算器
   ========================================================================== */
(function (root) {
  'use strict';

  var M = root.ExposureMath;
  var STORAGE_KEY = 'phototoolbox.ev.state.v1';

  var SCENES = [
    { ev100: 16, name: '雪地 / 沙滩烈日', rule: 'f/22', tip: '强反光表面，阳光十六基础上再收 1 档光圈防高光溢出。' },
    { ev100: 15, name: '晴天直射（阳光十六）', rule: 'f/16', tip: '经典阳光十六基准：f/16 下快门速度 ≈ 1 / ISO。' },
    { ev100: 14, name: '薄云微阴 / 柔和阴影', rule: 'f/11', tip: '地面影子边缘略微柔和，开大 1 档至 f/11。' },
    { ev100: 13, name: '普通阴天', rule: 'f/8', tip: '几乎无明显地面投影，光线均匀柔和。' },
    { ev100: 12, name: '重阴天 / 日落前后', rule: 'f/5.6', tip: '开放阴影或太阳刚落入地平线时的明亮天空。' },
    { ev100: 10, name: '日落后黄昏', rule: 'f/2.8', tip: '天空仍有暖色余晖，手持建议提高 ISO 至 400–800。' },
    { ev100: 8, name: '蓝调时刻 / 亮橱窗', rule: 'f/1.4', tip: '城市华灯初上与深蓝天空平衡的黄金窗口。' },
    { ev100: 6, name: '明亮室内 / 舞台照明', rule: '高 ISO', tip: '客厅主灯或咖啡馆靠窗弱光，建议大光圈 + ISO 800–1600。' },
    { ev100: 4, name: '夜间街道 / 霓虹夜景', rule: '高 ISO', tip: '霓虹招牌与路灯照亮的夜街，注意保留高光灯牌不过曝。' },
    { ev100: 1, name: '暗夜街景 / 远处城市', rule: '三脚架', tip: '弱光夜景，建议上三脚架低 ISO 长曝获取纯净画质。' },
    { ev100: -2, name: '满月照亮风光', rule: '长曝', tip: '满月夜拍雪山或海面，一般需 15–30 秒曝光。' },
    { ev100: -5, name: '无月银河星空', rule: '大光圈长曝', tip: '暗夜区拍银河典型光强，通常需 f/1.4–2.8 · ISO 3200–6400 · 10–20 秒。' }
  ];

  var MATRIX_APERTURES = [1.4, 2.0, 2.8, 4.0, 5.6, 8.0, 11, 16, 22];

  function loadState() {
    var base = {
      mode: 'scene', // 'scene' | 'params'
      ev100: 15,
      aperture: 16,
      shutterSec: 1 / 125,
      iso: 100
    };
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.keys(base).forEach(function (k) {
          if (parsed[k] !== undefined) base[k] = parsed[k];
        });
      }
    } catch (e) {}
    return base;
  }

  function saveState(st) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(st)); } catch (e) {}
  }

  function findClosestScene(ev100) {
    var best = SCENES[0];
    var diff = Math.abs(best.ev100 - ev100);
    SCENES.forEach(function (sc) {
      var d = Math.abs(sc.ev100 - ev100);
      if (d < diff) { diff = d; best = sc; }
    });
    return best;
  }

  function formatLux(ev100) {
    var lux = 2.5 * Math.pow(2, ev100);
    if (lux >= 10000) return Math.round(lux / 1000) + 'k lx';
    if (lux >= 10) return Math.round(lux) + ' lx';
    if (lux >= 0.1) return lux.toFixed(1) + ' lx';
    return lux.toFixed(3) + ' lx';
  }

  function render(mount, ctx) {
    var state = loadState();

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">EV 曝光值 & 阳光十六法则</h1>' +
          '</div>' +
          '<p class="page-subtitle">在光照场景、EV₁₀₀ 曝光值与光圈/快门/ISO 组合间自由互算，无测光表也能快速估曝（适合机械胶片机与手动模式）。</p>' +
        '</div>' +
        '<div class="segmented" id="evModeSwitch">' +
          '<button type="button" data-mode="scene">按场景估曝光</button>' +
          '<button type="button" data-mode="params">按参数算 EV</button>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card" id="evSceneCard">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">选择环境光照场景（阳光十六）</h2>' +
              '</div>' +
              '<span class="card-meta" id="evSliderMeta">EV₁₀₀ = 15</span>' +
            '</div>' +

            '<div class="range-wrap">' +
              '<input type="range" class="dial-slider" id="evSlider" min="-6" max="17" step="0.5" />' +
              '<div class="dial-ticks"><span>-6 星空</span><span>0 满月</span><span>6 室内</span><span>12 日落</span><span>15 晴天</span><span>17</span></div>' +
            '</div>' +

            '<div class="chip-grid" id="evSceneChips">' +
              SCENES.map(function (sc) {
                return '<button type="button" class="chip-btn" data-ev="' + sc.ev100 + '">' + sc.name + ' (EV ' + sc.ev100 + ')</button>';
              }).join('') +
            '</div>' +

            '<div class="field-group" style="margin-top:14px;">' +
              '<label for="evSceneIsoSel">设定拍摄 ISO（等效矩阵将自动联动）</label>' +
              '<select id="evSceneIsoSel" class="select-input num">' +
                M.ISOS.map(function (v) { return '<option value="' + v + '">ISO ' + v + '</option>'; }).join('') +
              '</select>' +
            '</div>' +
          '</section>' +

          '<section class="card" id="evParamsCard" style="display:none;">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">输入当前曝光三要素</h2>' +
              '</div>' +
              '<span class="card-meta">EV₁₀₀ = log₂(N² / t) − log₂(ISO / 100)</span>' +
            '</div>' +

            '<div class="form-grid-3">' +
              '<div class="field-group">' +
                '<label for="evApSel">光圈</label>' +
                '<select id="evApSel" class="select-input num">' +
                  M.APERTURES.map(function (a) { return '<option value="' + a + '">f/' + a + '</option>'; }).join('') +
                '</select>' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="evShSel">快门速度</label>' +
                '<select id="evShSel" class="select-input num">' +
                  M.SHUTTER_THIRD.map(function (s) { return '<option value="' + s.seconds + '">' + s.label + '</option>'; }).join('') +
                '</select>' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="evParamIsoSel">ISO</label>' +
                '<select id="evParamIsoSel" class="select-input num">' +
                  M.ISOS.map(function (v) { return '<option value="' + v + '">ISO ' + v + '</option>'; }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span>环境曝光值 (ISO 100 基准)</span>' +
              '<span class="ev-chip ok" id="evRuleChip">阳光十六 f/16</span>' +
            '</div>' +
            '<div class="hero-speed" id="evHeroVal">EV 15.0</div>' +
            '<div class="hero-secondary" id="evHeroSub"></div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell">' +
                '<span class="metric-label">估算照度</span>' +
                '<span class="metric-val" id="evLuxVal">82k lx</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">当前 ISO 对应 EV</span>' +
                '<span class="metric-val" id="evIsoVal">EV 15.0</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">典型匹配场景</span>' +
                '<span class="metric-val" id="evMatchName">晴天直射</span>' +
              '</div>' +
            '</div>' +

            '<div class="scene-tip" id="evTipBox"></div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnCopyEv">复制等效曝光方案</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +

      '<section class="card" style="margin-top:18px;">' +
        '<div class="card-header">' +
          '<div class="card-title-group">' +
            '<span class="step-tag">MATRIX</span>' +
            '<h2 class="card-title" id="evMatrixTitle">等效曝光组合表（ISO 100）</h2>' +
          '</div>' +
          '<span class="card-meta">以下每一行光圈与快门组合的曝光量完全相同</span>' +
        '</div>' +
        '<div id="evMatrixWrap"></div>' +
      '</section>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var evSlider = $('evSlider');
    var sceneIsoSel = $('evSceneIsoSel');
    var apSel = $('evApSel');
    var shSel = $('evShSel');
    var paramIsoSel = $('evParamIsoSel');

    function sync() {
      mount.querySelectorAll('#evModeSwitch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-mode') === state.mode);
      });
      $('evSceneCard').style.display = state.mode === 'scene' ? 'block' : 'none';
      $('evParamsCard').style.display = state.mode === 'params' ? 'block' : 'none';

      var ev100;
      if (state.mode === 'params') {
        var N = Number(state.aperture) || 8;
        var t = Number(state.shutterSec) || (1 / 125);
        var iso = Number(state.iso) || 100;
        ev100 = Math.log2((N * N) / t) - Math.log2(iso / 100);
        state.ev100 = Math.round(ev100 * 10) / 10;
      } else {
        ev100 = Number(state.ev100);
      }

      evSlider.value = String(Math.max(-6, Math.min(17, ev100)));
      $('evSliderMeta').textContent = 'EV₁₀₀ = ' + ev100.toFixed(1).replace(/\.0$/, '');
      sceneIsoSel.value = String(state.iso);
      paramIsoSel.value = String(state.iso);
      apSel.value = String(state.aperture);

      // 选中最接近的快门选项
      var nearestSh = M.findNearestShutter(state.shutterSec, 'third').item;
      shSel.value = String(nearestSh.seconds);

      mount.querySelectorAll('#evSceneChips button').forEach(function (b) {
        b.classList.toggle('active', Math.abs(Number(b.getAttribute('data-ev')) - ev100) < 0.3);
      });

      var evAtIso = ev100 + Math.log2((Number(state.iso) || 100) / 100);
      var scene = findClosestScene(ev100);

      $('evHeroVal').textContent = 'EV ' + ev100.toFixed(1).replace(/\.0$/, '');
      $('evRuleChip').textContent = '推荐基准 ' + scene.rule;
      $('evLuxVal').textContent = formatLux(ev100);
      $('evIsoVal').textContent = 'EV ' + evAtIso.toFixed(1).replace(/\.0$/, '');
      $('evMatchName').textContent = scene.name.split(' / ')[0].replace(/（.*?）/g, '');

      var sampleF8Shutter = (8 * 8) / Math.pow(2, evAtIso);
      var sampleF28Shutter = (2.8 * 2.8) / Math.pow(2, evAtIso);
      $('evHeroSub').innerHTML =
        '<span>f/2.8 约需：<strong>' + M.formatShutter(sampleF28Shutter) + '</strong></span>' +
        '<span>f/8 约需：<strong>' + M.formatShutter(sampleF8Shutter) + '</strong></span>';
      $('evTipBox').innerHTML = '<strong>' + scene.name + '：</strong>' + scene.tip;

      $('evMatrixTitle').textContent = '等效曝光互易表（EV₁₀₀ = ' + ev100.toFixed(1).replace(/\.0$/, '') + ' · ISO ' + state.iso + '）';
      var html = '<div class="table-wrap"><table class="ref-table"><thead><tr>' +
        '<th>光圈</th><th>理论快门</th><th>最接近相机挡位</th><th>拍摄状态提示</th>' +
        '</tr></thead><tbody>';

      MATRIX_APERTURES.forEach(function (ap) {
        var tExact = (ap * ap) / Math.pow(2, evAtIso);
        var nearest = M.findNearestShutter(tExact, 'third');
        var status = tExact < 1 / 8000
          ? '超过 1/8000" 需加 ND 或降 ISO'
          : (tExact <= 1 / 60 ? '适合稳妥手持' : (tExact <= 1 / 15 ? '建议开启防抖' : (tExact <= 30 ? '建议使用三脚架' : '需 B 门长曝')));
        var isHL = Math.abs(ap - Number(state.aperture)) < 0.15;
        html +=
          '<tr class="' + (isHL ? 'is-active' : '') + '">' +
            '<td>f/' + ap + '</td>' +
            '<td>' + M.formatShutter(tExact, { precise: true }) + '</td>' +
            '<td class="' + (isHL ? 'is-highlight' : '') + '">' + (nearest.needsBulb ? M.formatShutter(tExact) + ' (B门)' : (tExact < 1 / 8000 ? '超出上限' : nearest.item.label)) + '</td>' +
            '<td>' + status + '</td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
      $('evMatrixWrap').innerHTML = html;
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    $('evModeSwitch').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-mode]');
      if (!b) return;
      state.mode = b.getAttribute('data-mode');
      saveState(state);
      sync();
    });
    evSlider.addEventListener('input', function () {
      state.ev100 = Number(evSlider.value);
      saveState(state);
      sync();
    });
    $('evSceneChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-ev]');
      if (!b) return;
      state.ev100 = Number(b.getAttribute('data-ev'));
      saveState(state);
      sync();
    });
    sceneIsoSel.addEventListener('change', function () { state.iso = Number(sceneIsoSel.value); saveState(state); sync(); });
    paramIsoSel.addEventListener('change', function () { state.iso = Number(paramIsoSel.value); saveState(state); sync(); });
    apSel.addEventListener('change', function () { state.aperture = Number(apSel.value); saveState(state); sync(); });
    shSel.addEventListener('change', function () { state.shutterSec = Number(shSel.value); saveState(state); sync(); });

    $('btnCopyEv').addEventListener('click', function () {
      var evAtIso = Number(state.ev100) + Math.log2((Number(state.iso) || 100) / 100);
      var t8 = M.formatShutter(64 / Math.pow(2, evAtIso));
      var t28 = M.formatShutter((2.8 * 2.8) / Math.pow(2, evAtIso));
      var txt = 'EV₁₀₀ ' + state.ev100 + ' (ISO ' + state.iso + ') | f/2.8 → ' + t28 + ' · f/8 → ' + t8;
      ctx.copy(txt, '已复制等效曝光摘要');
    });

    sync();
  }

  root.PhotoToolbox.registerTool({
    id: 'ev',
    name: 'EV 曝光值与阳光十六',
    shortDesc: '场景估曝 · 等效矩阵',
    category: '曝光测光',
    homeDesc: '依据阳光十六法则与 12 种常见光照场景估算 EV₁₀₀ 曝光值，或输入三要素反算环境光强并生成整张等效互易表。',
    highlights: '阳光十六 · 照度估算 · 等效互易表',
    icon: '☀',
    group: 'ready',
    render: render
  });
})(window);
