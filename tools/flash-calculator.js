/* ==========================================================================
   光影工具箱 · 闪光灯指数 GN 与布光计算器
   ========================================================================== */
(function (root) {
  'use strict';

  var M = root.ExposureMath;
  var STORAGE_KEY = 'phototoolbox.flash.state.v1';

  var GN_PRESETS = [
    { label: '小巧机顶 (GN 20)', gn: 20 },
    { label: '便携热靴 (GN 36)', gn: 36 },
    { label: '旗舰热靴 (GN 60)', gn: 60 },
    { label: '外拍灯 200W (GN 52)', gn: 52 },
    { label: '外拍灯 400W (GN 72)', gn: 72 },
    { label: '影室灯 600W (GN 87)', gn: 87 }
  ];

  var POWER_STEPS = [
    { label: '1/1 (全光)', ratio: 1, stops: 0 },
    { label: '1/2', ratio: 1 / 2, stops: -1 },
    { label: '1/4', ratio: 1 / 4, stops: -2 },
    { label: '1/8', ratio: 1 / 8, stops: -3 },
    { label: '1/16', ratio: 1 / 16, stops: -4 },
    { label: '1/32', ratio: 1 / 32, stops: -5 },
    { label: '1/64', ratio: 1 / 64, stops: -6 },
    { label: '1/128', ratio: 1 / 128, stops: -7 },
    { label: '1/256', ratio: 1 / 256, stops: -8 }
  ];

  var MODIFIERS = [
    { id: 'bare', name: '裸灯直射 (0 EV)', lossEv: 0 },
    { id: 'umbrella', name: '反光伞 (-1.0 EV)', lossEv: 1.0 },
    { id: 'bounce', name: '跳闪白墙/天花板 (-1.5 EV)', lossEv: 1.5 },
    { id: 'softbox', name: '单层柔光箱 (-1.5 EV)', lossEv: 1.5 },
    { id: 'octa', name: '深口八角双层柔光 (-2.0 EV)', lossEv: 2.0 },
    { id: 'grid', name: '柔光箱 + 蜂巢格栅 (-2.5 EV)', lossEv: 2.5 }
  ];

  function loadState() {
    var base = {
      mode: 'aperture', // 'aperture' | 'distance' | 'power'
      gn100: 60,
      powerRatio: 0.25,
      iso: 100,
      lossEv: 1.5,
      distanceM: 3.0,
      aperture: 5.6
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

  function findNearestAperture(val) {
    var best = M.APERTURES[0];
    var bestDiff = Math.abs(Math.log2(best / val));
    M.APERTURES.forEach(function (a) {
      var d = Math.abs(Math.log2(a / val));
      if (d < bestDiff) { bestDiff = d; best = a; }
    });
    return best;
  }

  function formatPowerFraction(ratio) {
    if (ratio > 1) return '超载 (+' + Math.log2(ratio).toFixed(1) + ' 档)';
    if (ratio >= 0.92) return '1/1 全光';
    var inv = 1 / ratio;
    var pow2 = Math.round(Math.log2(inv) * 3) / 3; // 1/3 档精度
    var baseExp = Math.floor(pow2);
    var frac = Math.round((pow2 - baseExp) * 3);
    var denom = Math.pow(2, baseExp);
    if (frac === 0) return '1/' + denom;
    return '1/' + denom + ' −' + frac + '/3 档';
  }

  function compute(st) {
    var gn100 = Math.max(5, Number(st.gn100) || 60);
    var iso = Math.max(50, Number(st.iso) || 100);
    var lossEv = Math.max(0, Number(st.lossEv) || 0);
    var powerRatio = Math.max(1 / 256, Math.min(1, Number(st.powerRatio) || 1));
    var distM = Math.max(0.2, Number(st.distanceM) || 3);
    var ap = Math.max(1.0, Number(st.aperture) || 5.6);

    // 全光 + 当前 ISO + 控光附件光损下的最大有效 GN
    var maxGnEff = gn100 * Math.sqrt(iso / 100) * Math.pow(2, -lossEv / 2);
    var gnEff = maxGnEff * Math.sqrt(powerRatio);

    var calcAperture = gnEff / distM;
    var calcDistance = gnEff / ap;
    var requiredPower = Math.pow((ap * distM) / maxGnEff, 2);

    return {
      maxGnEff: maxGnEff,
      gnEff: gnEff,
      calcAperture: calcAperture,
      nearestAperture: findNearestAperture(calcAperture),
      calcDistance: calcDistance,
      requiredPower: requiredPower
    };
  }

  function render(mount, ctx) {
    var state = loadState();

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">闪光灯指数 GN 与布光计算器</h1>' +
          '</div>' +
          '<p class="page-subtitle">支持机顶闪、离机闪与棚拍外拍灯：在指数 GN、出力挡位、附件光损、ISO、距离与光圈间三向互算。</p>' +
        '</div>' +
        '<div class="segmented" id="flModeSwitch">' +
          '<button type="button" data-mode="aperture">算光圈</button>' +
          '<button type="button" data-mode="distance">算距离</button>' +
          '<button type="button" data-mode="power">算所需出力</button>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">灯具指数与控光附件</h2>' +
              '</div>' +
              '<span class="card-meta">GN 基准：ISO 100 / 米</span>' +
            '</div>' +

            '<div class="form-grid">' +
              '<div class="field-group">' +
                '<label for="flGnInput">闪光灯标称 GN（米）</label>' +
                '<input type="number" class="text-input num" id="flGnInput" min="5" max="200" step="1" />' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="flIsoSel">机身 ISO</label>' +
                '<select id="flIsoSel" class="select-input num">' +
                  M.ISOS.map(function (v) { return '<option value="' + v + '">ISO ' + v + '</option>'; }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +

            '<div class="chip-grid" id="flGnChips">' +
              GN_PRESETS.map(function (p) {
                return '<button type="button" class="chip-btn" data-gn="' + p.gn + '">' + p.label + '</button>';
              }).join('') +
            '</div>' +

            '<div class="field-group" style="margin-top:14px;">' +
              '<label for="flLossSlider"><span>控光附件光损补偿</span><span class="field-val-badge num" id="flLossVal">-1.5 EV</span></label>' +
              '<div class="range-wrap">' +
                '<input type="range" class="dial-slider" id="flLossSlider" min="0" max="4" step="0.5" />' +
              '</div>' +
              '<div class="chip-grid" id="flModChips" style="margin-top:4px;">' +
                MODIFIERS.map(function (m) {
                  return '<button type="button" class="chip-btn" data-loss="' + m.lossEv + '">' + m.name + '</button>';
                }).join('') +
              '</div>' +
            '</div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">02</span>' +
                '<h2 class="card-title">布光现场参数</h2>' +
              '</div>' +
              '<span class="card-meta" id="flModeHint">已知出力与灯距，求光圈</span>' +
            '</div>' +

            '<div class="form-grid">' +
              '<div class="field-group" id="fgFlPower">' +
                '<label for="flPowerSel">闪光灯出力挡位</label>' +
                '<select id="flPowerSel" class="select-input num">' +
                  POWER_STEPS.map(function (p) {
                    return '<option value="' + p.ratio + '">' + p.label + '</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="field-group" id="fgFlDist">' +
                '<label for="flDistInput">灯到主体距离（米）</label>' +
                '<input type="number" class="text-input num" id="flDistInput" min="0.2" max="50" step="0.1" />' +
              '</div>' +
              '<div class="field-group" id="fgFlAp">' +
                '<label for="flApSel">目标拍摄光圈</label>' +
                '<select id="flApSel" class="select-input num">' +
                  M.APERTURES.map(function (a) { return '<option value="' + a + '">f/' + a + '</option>'; }).join('') +
                '</select>' +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span id="flHeroLabel">建议拍摄光圈</span>' +
              '<span class="ev-chip ok" id="flStatusChip">曝光正常</span>' +
            '</div>' +
            '<div class="hero-speed" id="flHeroVal">f/5.6</div>' +
            '<div class="hero-secondary" id="flHeroSub"></div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell">' +
                '<span class="metric-label">当前等效 GN</span>' +
                '<span class="metric-val" id="flEffGnVal">17.8</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">全光等效 GN</span>' +
                '<span class="metric-val" id="flMaxGnVal">35.7</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">平方反比定律</span>' +
                '<span class="metric-val">距离×2 ⇒ −2 EV</span>' +
              '</div>' +
            '</div>' +

            '<div class="scene-tip" id="flAdviceBox"></div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnCopyFl">复制布光参数</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +

      '<section class="card" style="margin-top:18px;">' +
        '<div class="card-header">' +
          '<div class="card-title-group">' +
            '<span class="step-tag">REF</span>' +
            '<h2 class="card-title">当前配置下「灯距 × 光圈」速查表</h2>' +
          '</div>' +
          '<span class="card-meta" id="flTableMeta">按当前等效 GN 计算</span>' +
        '</div>' +
        '<div id="flTableWrap"></div>' +
      '</section>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var gnInput = $('flGnInput');
    var isoSel = $('flIsoSel');
    var lossSlider = $('flLossSlider');
    var powerSel = $('flPowerSel');
    var distInput = $('flDistInput');
    var apSel = $('flApSel');

    function sync() {
      mount.querySelectorAll('#flModeSwitch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-mode') === state.mode);
      });

      $('fgFlPower').style.display = state.mode === 'power' ? 'none' : 'flex';
      $('fgFlDist').style.display = state.mode === 'distance' ? 'none' : 'flex';
      $('fgFlAp').style.display = state.mode === 'aperture' ? 'none' : 'flex';

      $('flModeHint').textContent = state.mode === 'aperture'
        ? '已知出力与灯距，计算正确光圈'
        : (state.mode === 'distance' ? '已知出力与光圈，计算最佳灯距' : '已知灯距与目标光圈，反推所需出力');

      gnInput.value = String(state.gn100);
      isoSel.value = String(state.iso);
      lossSlider.value = String(state.lossEv);
      $('flLossVal').textContent = state.lossEv === 0 ? '0 EV（裸灯）' : ('-' + Number(state.lossEv).toFixed(1) + ' EV');
      powerSel.value = String(state.powerRatio);
      distInput.value = String(state.distanceM);
      apSel.value = String(state.aperture);

      mount.querySelectorAll('#flGnChips button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-gn')) === Number(state.gn100));
      });
      mount.querySelectorAll('#flModChips button').forEach(function (b) {
        b.classList.toggle('active', Math.abs(Number(b.getAttribute('data-loss')) - Number(state.lossEv)) < 0.05);
      });

      var res = compute(state);
      $('flEffGnVal').textContent = res.gnEff.toFixed(1);
      $('flMaxGnVal').textContent = res.maxGnEff.toFixed(1);

      if (state.mode === 'aperture') {
        $('flHeroLabel').textContent = '建议拍摄光圈';
        $('flHeroVal').textContent = 'f/' + res.nearestAperture;
        var outOfLens = res.calcAperture < 1.2 || res.calcAperture > 22;
        $('flStatusChip').className = 'ev-chip ' + (outOfLens ? 'warn' : 'ok');
        $('flStatusChip').textContent = res.calcAperture < 1.2 ? '出力偏弱' : (res.calcAperture > 22 ? '出力过强' : '合理范围');
        $('flHeroSub').innerHTML =
          '<span>理论光圈：<strong>f/' + res.calcAperture.toFixed(2) + '</strong></span>' +
          '<span>灯距：<strong>' + state.distanceM + ' m</strong></span>';
        $('flAdviceBox').innerHTML = res.calcAperture < 1.4
          ? '<strong>光线不足提醒：</strong>理论需要大于 f/1.4 的光圈，建议提高出力挡位、拉近灯距或将 ISO 提高 1–2 档。'
          : (res.calcAperture > 22
            ? '<strong>光线过强提醒：</strong>当前距离下输出偏强，建议调低出力挡位、拉远灯距或增加柔光附件。'
            : '<strong>布光提示：</strong>快门速度主要控制环境光亮度，光圈与闪光出力共同决定主体曝光；请确保快门不高于机身闪光同步速度（通常 1/200"–1/250"），否则需开启高速同步 HSS。');
      } else if (state.mode === 'distance') {
        $('flHeroLabel').textContent = '建议灯到主体距离';
        $('flHeroVal').textContent = res.calcDistance < 1 ? Math.round(res.calcDistance * 100) + ' cm' : res.calcDistance.toFixed(2) + ' m';
        $('flStatusChip').className = 'ev-chip ' + (res.calcDistance < 0.5 ? 'warn' : 'ok');
        $('flStatusChip').textContent = res.calcDistance < 0.5 ? '距离过近' : '合理布光距离';
        $('flHeroSub').innerHTML =
          '<span>目标光圈：<strong>f/' + state.aperture + '</strong></span>' +
          '<span>当前出力：<strong>' + formatPowerFraction(state.powerRatio) + '</strong></span>';
        $('flAdviceBox').innerHTML =
          '<strong>光质与距离：</strong>柔光箱越靠近人物（如 0.8–1.8m），相对发光面积越大，阴影过渡越柔和，但光衰也越快（适合压暗背景）。';
      } else {
        $('flHeroLabel').textContent = '所需闪光灯出力';
        $('flHeroVal').textContent = formatPowerFraction(res.requiredPower);
        var overload = res.requiredPower > 1;
        var tooLow = res.requiredPower < 1 / 256;
        $('flStatusChip').className = 'ev-chip ' + (overload || tooLow ? 'warn' : 'ok');
        $('flStatusChip').textContent = overload ? '超出全光上限' : (tooLow ? '低于最低出力' : '可精准调节');
        $('flHeroSub').innerHTML =
          '<span>目标：<strong>' + state.distanceM + ' m · f/' + state.aperture + '</strong></span>' +
          '<span>所需有效 GN：<strong>' + (state.distanceM * state.aperture).toFixed(1) + '</strong></span>';
        $('flAdviceBox').innerHTML = overload
          ? '<strong>功率不足：</strong>即使全光 1/1 仍欠曝约 ' + Math.log2(res.requiredPower).toFixed(1) + ' 档，建议提高 ISO、开大光圈或将灯位向主体拉近。'
          : (tooLow
            ? '<strong>功率过剩：</strong>已低于常规 1/256 最低档位，建议降低 ISO、缩小光圈、拉远灯距或加装柔光层/ND 减光膜。'
            : '<strong>回电参考：</strong>将出力控制在 1/4 及以下时，大多数闪光灯回电更快且连续闪光不易过热。');
      }

      // 速查表
      var dists = [0.8, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0, 8.0];
      var refGn = state.mode === 'power' ? res.maxGnEff : res.gnEff;
      $('flTableMeta').textContent = (state.mode === 'power' ? '全光 1/1 有效 GN ' : '当前有效 GN ') + refGn.toFixed(1);
      var html = '<div class="table-wrap"><table class="ref-table"><thead><tr><th>灯距</th>';
      dists.forEach(function (d) { html += '<th>' + d + ' m</th>'; });
      html += '</tr></thead><tbody><tr><td>对应光圈</td>';
      dists.forEach(function (d) {
        var n = refGn / d;
        var isNear = Math.abs(d - Number(state.distanceM)) < 0.25;
        html += '<td class="' + (isNear ? 'is-highlight' : '') + '">f/' + (n >= 10 ? n.toFixed(0) : n.toFixed(1)) + '</td>';
      });
      html += '</tr></tbody></table></div>';
      $('flTableWrap').innerHTML = html;
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    $('flModeSwitch').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-mode]');
      if (!b) return;
      state.mode = b.getAttribute('data-mode');
      saveState(state);
      sync();
    });
    gnInput.addEventListener('input', function () {
      var v = Number(gnInput.value);
      if (v >= 5) { state.gn100 = v; saveState(state); sync(); }
    });
    $('flGnChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-gn]');
      if (!b) return;
      state.gn100 = Number(b.getAttribute('data-gn'));
      saveState(state);
      sync();
    });
    isoSel.addEventListener('change', function () { state.iso = Number(isoSel.value); saveState(state); sync(); });
    lossSlider.addEventListener('input', function () { state.lossEv = Number(lossSlider.value); saveState(state); sync(); });
    $('flModChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-loss]');
      if (!b) return;
      state.lossEv = Number(b.getAttribute('data-loss'));
      saveState(state);
      sync();
    });
    powerSel.addEventListener('change', function () { state.powerRatio = Number(powerSel.value); saveState(state); sync(); });
    distInput.addEventListener('input', function () {
      var v = Number(distInput.value);
      if (v > 0) { state.distanceM = v; saveState(state); sync(); }
    });
    apSel.addEventListener('change', function () { state.aperture = Number(apSel.value); saveState(state); sync(); });

    $('btnCopyFl').addEventListener('click', function () {
      var res = compute(state);
      var txt = '闪光灯 GN' + state.gn100 + ' · ISO ' + state.iso + ' · 光损 -' + state.lossEv + 'EV | 等效 GN ' + res.gnEff.toFixed(1) + ' | ' + state.distanceM + 'm → f/' + res.nearestAperture;
      ctx.copy(txt, '已复制闪光布光参数');
    });

    sync();
  }

  root.PhotoToolbox.registerTool({
    id: 'flash',
    name: '闪光灯 GN 布光',
    shortDesc: '出力 · 灯距 · 光圈互算',
    category: '曝光测光',
    homeDesc: '结合闪光指数 GN、出力挡位、柔光附件光损与 ISO，三向反推光圈、最佳灯距或所需出力，附带灯距光圈速查表。',
    highlights: '三向互算 · 附件光损 · 速查表',
    icon: '⚡',
    group: 'ready',
    render: render
  });
})(window);
