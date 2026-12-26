/* ==========================================================================
   光影工具箱 · 色温 Mired 滤镜换算 & 应急屏幕灰阶/补光卡
   ========================================================================== */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'phototoolbox.color.state.v1';

  var KELVIN_PRESETS = [
    { name: '烛光', k: 1900 },
    { name: '暖白炽灯', k: 2800 },
    { name: '钨丝灯', k: 3200 },
    { name: '日出日落', k: 4000 },
    { name: '标准日光', k: 5500 },
    { name: '阴天散射', k: 6500 },
    { name: '晴天阴影', k: 8000 },
    { name: '蓝调天光', k: 10000 }
  ];

  // 标准影视色纸与镜头色温转换滤镜 Mired 差值表
  var GEL_CATALOG = [
    { name: 'Full CTB / 80A', mired: -131, loss: '2.0 档', desc: '将 3200K 钨丝灯转为 5500K 日光' },
    { name: '3/4 CTB / 80B', mired: -112, loss: '1.7 档', desc: '强力降温，适合强暖光转日光' },
    { name: '1/2 CTB / 80C', mired: -78, loss: '1.1 档', desc: '中等降温，平衡室内暖光与窗光' },
    { name: '1/4 CTB / 82C', mired: -45, loss: '0.6 档', desc: '轻度降温，去除轻微黄调' },
    { name: '1/8 CTB / 82A', mired: -24, loss: '0.3 档', desc: '细微冷调校正' },
    { name: '无需滤镜', mired: 0, loss: '0 档', desc: '源色温与目标色温已十分接近' },
    { name: '1/8 CTO / 81A', mired: 24, loss: '0.2 档', desc: '微暖肤色，消除阴天轻度发青' },
    { name: '1/4 CTO / 81C', mired: 45, loss: '0.3 档', desc: '轻度升温，柔和日光人像' },
    { name: '1/2 CTO / 85C', mired: 81, loss: '0.5 档', desc: '中等升温，日光转暖黄昏氛围' },
    { name: '3/4 CTO / 85', mired: 112, loss: '0.6 档', desc: '强升温滤镜' },
    { name: 'Full CTO / 85B', mired: 131, loss: '0.8 档', desc: '将 5500K 日光/闪光灯转为 3200K 钨丝灯' }
  ];

  function loadState() {
    var base = {
      sourceK: 5500,
      targetK: 3200,
      lightK: 5200,
      lightBright: 100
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

  // Tanner Helland 近似黑体色温转 sRGB（供色块与补光板预览）
  function kelvinToRgb(kelvin, brightnessPct) {
    var temp = Math.max(1000, Math.min(40000, kelvin)) / 100;
    var r, g, b;
    if (temp <= 66) {
      r = 255;
      g = 99.4708025861 * Math.log(temp) - 161.1195681661;
      b = temp <= 19 ? 0 : (138.5177312231 * Math.log(temp - 10) - 305.0447927307);
    } else {
      r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
      g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
      b = 255;
    }
    var scale = Math.max(0.05, Math.min(1, (brightnessPct == null ? 100 : brightnessPct) / 100));
    var clamp = function (v) { return Math.round(Math.max(0, Math.min(255, v)) * scale); };
    return 'rgb(' + clamp(r) + ', ' + clamp(g) + ', ' + clamp(b) + ')';
  }

  function findBestGel(deltaMired) {
    var best = GEL_CATALOG[0];
    var diff = Math.abs(best.mired - deltaMired);
    GEL_CATALOG.forEach(function (g) {
      var d = Math.abs(g.mired - deltaMired);
      if (d < diff) { diff = d; best = g; }
    });
    return best;
  }

  function render(mount, ctx) {
    var state = loadState();
    var overlayEl = null;

    function closeFullscreenCard() {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(function () {});
      }
      if (overlayEl && overlayEl.parentNode) {
        overlayEl.parentNode.removeChild(overlayEl);
      }
      overlayEl = null;
    }

    function openScreenCard(mode) {
      closeFullscreenCard();
      overlayEl = document.createElement('div');
      overlayEl.className = 'screen-card-overlay';
      overlayEl.setAttribute('role', 'dialog');
      overlayEl.setAttribute('aria-label', '全屏参考卡，点击任意位置退出');

      if (mode === 'gray18') {
        overlayEl.style.background = '#777777';
        overlayEl.innerHTML = '<div class="screen-card-hint">18% 中性灰卡参考（点击屏幕或按 Esc 退出）</div>';
      } else if (mode === 'white') {
        overlayEl.style.background = '#ffffff';
        overlayEl.innerHTML = '<div class="screen-card-hint" style="color:#111;background:rgba(255,255,255,0.75);">纯白平衡参考卡（点击屏幕或按 Esc 退出）</div>';
      } else if (mode === 'light') {
        overlayEl.style.background = kelvinToRgb(state.lightK, state.lightBright);
        overlayEl.innerHTML = '<div class="screen-card-hint">应急补光板 ' + state.lightK + 'K · ' + state.lightBright + '%（点击退出）</div>';
      } else {
        // 21 级灰阶 + RGB/CMY 校色图
        var steps = [];
        for (var i = 0; i <= 20; i++) {
          var v = Math.round((i / 20) * 255);
          var txtCol = v > 130 ? '#111' : '#eee';
          steps.push('<div style="flex:1;background:rgb(' + v + ',' + v + ',' + v + ');display:flex;align-items:flex-end;justify-content:center;padding-bottom:8px;font-size:10px;color:' + txtCol + ';">' + (i * 5) + '%</div>');
        }
        var patches = ['#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00', '#777777', '#ffffff', '#000000'];
        overlayEl.style.background = '#111';
        overlayEl.innerHTML =
          '<div style="width:100%;height:100%;display:flex;flex-direction:column;">' +
            '<div style="flex:2;display:flex;">' + steps.join('') + '</div>' +
            '<div style="flex:1;display:flex;">' +
              patches.map(function (c) { return '<div style="flex:1;background:' + c + ';"></div>'; }).join('') +
            '</div>' +
          '</div>' +
          '<div class="screen-card-hint">21 级灰阶 & RGBCMY 校色测试图（点击任意处或按 Esc 退出）</div>';
      }

      overlayEl.addEventListener('click', closeFullscreenCard);
      document.body.appendChild(overlayEl);
      if (overlayEl.requestFullscreen) {
        overlayEl.requestFullscreen().catch(function () {});
      }
    }

    function onKeyDown(ev) {
      if (ev.key === 'Escape' && overlayEl) closeFullscreenCard();
    }
    window.addEventListener('keydown', onKeyDown);

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">色温 Mired 滤镜 & 应急屏幕卡</h1>' +
          '</div>' +
          '<p class="page-subtitle">精准换算 CTO / CTB / 80A / 85B 色温转换色纸，并内置全屏 18% 灰卡、21 级灰阶检验图与可调色温应急补光板。</p>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">色温转换滤镜计算（Mired）</h2>' +
              '</div>' +
              '<button type="button" class="btn btn-sm" id="btnSwapKelvin">互换色温 ⇄</button>' +
            '</div>' +

            '<div class="form-grid">' +
              '<div class="field-group">' +
                '<label for="colSrcSlider"><span>当前光源色温</span><span class="field-val-badge num" id="colSrcVal">5500 K</span></label>' +
                '<div class="color-swatch-bar" id="colSrcSwatch"></div>' +
                '<input type="range" class="dial-slider" id="colSrcSlider" min="1800" max="12000" step="100" />' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="colTgtSlider"><span>目标期望色温</span><span class="field-val-badge num" id="colTgtVal">3200 K</span></label>' +
                '<div class="color-swatch-bar" id="colTgtSwatch"></div>' +
                '<input type="range" class="dial-slider" id="colTgtSlider" min="1800" max="12000" step="100" />' +
              '</div>' +
            '</div>' +

            '<div class="preset-row" id="colSrcPresets">' +
              '<span class="preset-label">光源快捷：</span>' +
              KELVIN_PRESETS.map(function (p) {
                return '<button type="button" class="chip-btn" data-sk="' + p.k + '">' + p.name + ' ' + p.k + 'K</button>';
              }).join('') +
            '</div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">02</span>' +
                '<h2 class="card-title">应急全屏参考卡 & 补光板</h2>' +
              '</div>' +
              '<span class="card-meta">点击全屏展开，轻触退出</span>' +
            '</div>' +

            '<div class="result-actions" style="margin-bottom:14px;">' +
              '<button type="button" class="btn" id="btnCardGray">18% 中性灰卡</button>' +
              '<button type="button" class="btn" id="btnCardWhite">纯白平衡卡</button>' +
              '<button type="button" class="btn" id="btnCardSteps">21 级灰阶 / 校色图</button>' +
            '</div>' +

            '<div class="form-grid">' +
              '<div class="field-group">' +
                '<label for="colLightK"><span>补光板色温</span><span class="field-val-badge num" id="colLightKVal">5200 K</span></label>' +
                '<input type="range" class="dial-slider" id="colLightK" min="2500" max="9000" step="100" />' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="colLightB"><span>补光板亮度</span><span class="field-val-badge num" id="colLightBVal">100%</span></label>' +
                '<input type="range" class="dial-slider" id="colLightB" min="10" max="100" step="5" />' +
              '</div>' +
            '</div>' +

            '<div class="light-preview-bar" id="colLightPreview" style="margin-top:12px;">' +
              '<button type="button" class="btn btn-primary" id="btnOpenLight">全屏开启应急补光板</button>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span>推荐色温转换滤镜 / 色纸</span>' +
              '<span class="ev-chip warn" id="colDirChip">升温（琥珀 CTO）</span>' +
            '</div>' +
            '<div class="hero-speed" id="colHeroVal" style="font-size:clamp(30px,3.8vw,44px);">Full CTO / 85B</div>' +
            '<div class="hero-secondary" id="colHeroSub"></div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell"><span class="metric-label">Mired 差值 (ΔM)</span><span class="metric-val" id="colDeltaVal">+131</span></div>' +
              '<div class="metric-cell"><span class="metric-label">近似光损</span><span class="metric-val" id="colLossVal">0.8 档</span></div>' +
              '<div class="metric-cell"><span class="metric-label">源 / 目标 Mired</span><span class="metric-val" id="colPairVal">182 → 313</span></div>' +
            '</div>' +

            '<div class="scene-tip" id="colAdviceBox"></div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnCopyColor">复制色温换算结果</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var srcSlider = $('colSrcSlider');
    var tgtSlider = $('colTgtSlider');
    var lightK = $('colLightK');
    var lightB = $('colLightB');

    function sync() {
      srcSlider.value = String(state.sourceK);
      tgtSlider.value = String(state.targetK);
      lightK.value = String(state.lightK);
      lightB.value = String(state.lightBright);

      $('colSrcVal').textContent = state.sourceK + ' K';
      $('colTgtVal').textContent = state.targetK + ' K';
      $('colSrcSwatch').style.background = kelvinToRgb(state.sourceK, 100);
      $('colTgtSwatch').style.background = kelvinToRgb(state.targetK, 100);
      $('colLightKVal').textContent = state.lightK + ' K';
      $('colLightBVal').textContent = state.lightBright + '%';
      $('colLightPreview').style.background = kelvinToRgb(state.lightK, state.lightBright);

      mount.querySelectorAll('#colSrcPresets button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-sk')) === Number(state.sourceK));
      });

      var mSrc = 1000000 / state.sourceK;
      var mTgt = 1000000 / state.targetK;
      var delta = mTgt - mSrc; // > 0 需要暖色纸 CTO；< 0 需要冷色纸 CTB
      var gel = findBestGel(delta);

      $('colHeroVal').textContent = gel.name;
      $('colDirChip').className = 'ev-chip ' + (Math.abs(delta) < 12 ? 'ok' : (delta > 0 ? 'warn' : 'info'));
      $('colDirChip').textContent = Math.abs(delta) < 12 ? '色温匹配' : (delta > 0 ? '降温→暖调 (CTO)' : '升温→冷调 (CTB)');
      $('colHeroSub').innerHTML =
        '<span>标准标称：<strong>' + (gel.mired > 0 ? '+' : '') + gel.mired + ' Mired</strong></span>' +
        '<span>转换：<strong>' + state.sourceK + 'K → ' + state.targetK + 'K</strong></span>';

      $('colDeltaVal').textContent = (delta > 0 ? '+' : '') + Math.round(delta);
      $('colLossVal').textContent = gel.loss;
      $('colPairVal').textContent = Math.round(mSrc) + ' → ' + Math.round(mTgt);
      $('colAdviceBox').innerHTML = '<strong>滤镜说明（' + gel.name + '）：</strong>' + gel.desc + '。若在热靴闪光灯前加装色纸，请同步将环境白平衡设定为目标色温（' + state.targetK + 'K）。';
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    $('btnSwapKelvin').addEventListener('click', function () {
      var t = state.sourceK; state.sourceK = state.targetK; state.targetK = t;
      saveState(state); sync();
    });
    srcSlider.addEventListener('input', function () { state.sourceK = Number(srcSlider.value); saveState(state); sync(); });
    tgtSlider.addEventListener('input', function () { state.targetK = Number(tgtSlider.value); saveState(state); sync(); });
    $('colSrcPresets').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-sk]');
      if (!b) return;
      state.sourceK = Number(b.getAttribute('data-sk'));
      saveState(state); sync();
    });
    lightK.addEventListener('input', function () { state.lightK = Number(lightK.value); saveState(state); sync(); });
    lightB.addEventListener('input', function () { state.lightBright = Number(lightB.value); saveState(state); sync(); });

    $('btnCardGray').addEventListener('click', function () { openScreenCard('gray18'); });
    $('btnCardWhite').addEventListener('click', function () { openScreenCard('white'); });
    $('btnCardSteps').addEventListener('click', function () { openScreenCard('steps'); });
    $('btnOpenLight').addEventListener('click', function () { openScreenCard('light'); });

    $('btnCopyColor').addEventListener('click', function () {
      var delta = Math.round(1000000 / state.targetK - 1000000 / state.sourceK);
      var gel = findBestGel(delta);
      ctx.copy('色温换算：' + state.sourceK + 'K → ' + state.targetK + 'K | ΔMired ' + (delta > 0 ? '+' : '') + delta + ' | 推荐 ' + gel.name + ' (光损约 ' + gel.loss + ')', '已复制色温滤镜参数');
    });

    sync();

    return function cleanup() {
      window.removeEventListener('keydown', onKeyDown);
      closeFullscreenCard();
    };
  }

  root.PhotoToolbox.registerTool({
    id: 'color',
    name: '色温滤镜与屏幕卡',
    shortDesc: 'Mired 色纸 · 灰卡补光',
    category: '色彩灯光',
    homeDesc: '计算 CTO / CTB / 80A / 85B 色温转换 Mired 差值，内置全屏 18% 灰卡、21 级灰阶测试图与可调色温应急补光板。',
    highlights: 'Mired 换算 · 18%灰卡 · 补光板',
    icon: '◐',
    group: 'ready',
    render: render
  });
})(window);
