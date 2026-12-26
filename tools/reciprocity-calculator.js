/* ==========================================================================
   光影工具箱 · 胶片倒易律失效计算器
   支持常见 10 种胶卷实测经验曲线 + 自定义指数 + 叠加 ND 滤镜 + B 门倒计时
   ========================================================================== */
(function (root) {
  'use strict';

  var M = root.ExposureMath;
  var STORAGE_KEY = 'phototoolbox.reciprocity.state.v1';

  // 常见胶卷倒易律补偿模型
  // type: 'power' => t <= threshold ? t : Math.pow(t, p)
  // type: 'acros' => Fuji Acros 100 II: <=120s 无补偿，120-1000s 约 +0.5 档
  // type: 'provia' => Fuji Provia 100F: <=128s 无补偿，128-256s +1/3档，>256s +1/2档
  var FILM_STOCKS = [
    { id: 'portra400', name: 'Kodak Portra 160 / 400', type: 'power', threshold: 1, p: 1.35, note: '彩色负片宽容度极佳，1 秒以上按 t^1.35 估算；建议略微过曝 1/3 档保留暗部。' },
    { id: 'ektar100', name: 'Kodak Ektar 100', type: 'power', threshold: 1, p: 1.28, note: '超细腻彩负，1 秒以上存在倒易律失效并可能略偏青色，长曝可适当暖色校正。' },
    { id: 'gold200', name: 'Kodak Gold 200 / ColorPlus', type: 'power', threshold: 1, p: 1.31, note: '消费级彩负 1 秒后效率衰减较明显，超过 10 秒建议多给半档暗部余量。' },
    { id: 'cinestill800t', name: 'CineStill 800T (500T)', type: 'power', threshold: 1, p: 1.33, note: '灯光卷适合夜景长曝，高光处易产生红色光晕，按暗部测光后叠加补偿更稳妥。' },
    { id: 'hp5', name: 'Ilford HP5 Plus 400', type: 'power', threshold: 1, p: 1.31, note: '依尔福官方提供标准幂指数 p = 1.31（适用于 1 秒以上），夜景与街头长曝表现稳定。' },
    { id: 'fp4', name: 'Ilford FP4 Plus 125', type: 'power', threshold: 1, p: 1.26, note: '依尔福官方标准幂指数 p = 1.26，中速黑白卷长曝影调过渡细腻。' },
    { id: 'delta100', name: 'Ilford Delta 100', type: 'power', threshold: 1, p: 1.26, note: 'T 颗粒精细黑白卷，官方幂指数 p = 1.26，非常适合风光慢门。' },
    { id: 'delta400', name: 'Ilford Delta 400', type: 'power', threshold: 1, p: 1.41, note: '官方幂指数 p = 1.41，超长曝光补偿幅度相对较大，建议配合三脚架与快门线。' },
    { id: 'trix400', name: 'Kodak Tri-X 400', type: 'power', threshold: 1, p: 1.54, note: '经典传统乳剂，倒易律失效较显著（p ≈ 1.54），长曝时反差会升高，冲洗可酌情减时。' },
    { id: 'acros2', name: 'Fuji Neopan Acros 100 II', type: 'acros', threshold: 120, p: 1.0, note: '胶片界“长曝之王”：120 秒内几乎无倒易律失效，120–1000 秒仅需补偿 +0.5 档。' },
    { id: 'provia100f', name: 'Fuji Provia 100F (反转片)', type: 'provia', threshold: 128, p: 1.0, note: '正片宽容度窄但抗倒易律极强：128 秒内无需补偿，超过 128 秒按 +1/3 ~ +1/2 档微调。' },
    { id: 'custom', name: '自定义 Schwarzschild 指数 p', type: 'power', threshold: 1, p: 1.30, note: '使用经验公式 t_修正 = t^p，可根据个人实拍密度试片微调 p 值。' }
  ];

  var QUICK_METERS = [1, 2, 4, 8, 15, 30, 60, 120];
  var QUICK_ND_STOPS = [0, 3, 6, 10];

  function loadState() {
    var base = {
      filmId: 'hp5',
      customP: 1.31,
      meteredSec: 8,
      ndStops: 0,
      useDelay3s: false,
      useSound: true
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

  function calcCorrectedSeconds(film, customP, rawSec) {
    var t = Math.max(0.01, Number(rawSec) || 1);
    if (film.type === 'acros') {
      if (t <= 120) return t;
      return t * Math.pow(2, 0.5); // +0.5 stop
    }
    if (film.type === 'provia') {
      if (t <= 128) return t;
      if (t <= 256) return t * Math.pow(2, 1 / 3);
      return t * Math.pow(2, 0.5);
    }
    if (t <= (film.threshold || 1)) return t;
    var p = film.id === 'custom' ? Math.max(1.0, Number(customP) || 1.3) : film.p;
    return Math.pow(t, p);
  }

  function compute(st) {
    var film = FILM_STOCKS.find(function (f) { return f.id === st.filmId; }) || FILM_STOCKS[4];
    var baseSec = Math.max(0.01, Number(st.meteredSec) || 1);
    var ndStops = Math.max(0, Number(st.ndStops) || 0);
    var effectiveMeterSec = baseSec * Math.pow(2, ndStops);
    var correctedSec = calcCorrectedSeconds(film, st.customP, effectiveMeterSec);
    var extraSec = Math.max(0, correctedSec - effectiveMeterSec);
    var extraStops = effectiveMeterSec > 0 ? Math.log2(correctedSec / effectiveMeterSec) : 0;
    var pShown = film.id === 'custom' ? Number(st.customP) : film.p;

    return {
      film: film,
      baseSec: baseSec,
      ndStops: ndStops,
      effectiveMeterSec: effectiveMeterSec,
      correctedSec: correctedSec,
      extraSec: extraSec,
      extraStops: extraStops,
      pShown: pShown
    };
  }

  function render(mount, ctx) {
    var state = loadState();
    var CIRCUMFERENCE = 2 * Math.PI * 46;

    var timer = {
      phase: 'idle',
      rafId: null,
      targetSeconds: 15,
      remainingMs: 15000,
      phaseDurationMs: 15000,
      lastTickTs: 0,
      lastBeepWholeSec: null,
      wakeLock: null
    };

    function releaseWakeLock() {
      if (timer.wakeLock && typeof timer.wakeLock.release === 'function') {
        timer.wakeLock.release().catch(function () {});
      }
      timer.wakeLock = null;
    }

    function requestWakeLock() {
      try {
        if ('wakeLock' in navigator && navigator.wakeLock.request) {
          navigator.wakeLock.request('screen').then(function (lock) {
            timer.wakeLock = lock;
            lock.addEventListener('release', function () { timer.wakeLock = null; });
          }).catch(function () {});
        }
      } catch (e) {}
    }

    function stopTimerLoop() {
      if (timer.rafId !== null) {
        cancelAnimationFrame(timer.rafId);
        timer.rafId = null;
      }
    }

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">胶片倒易律失效计算器</h1>' +
          '</div>' +
          '<p class="page-subtitle">内置 11 款常见黑白/彩色/反转胶卷倒易律曲线，支持叠加 ND 减光与实拍 B 门每秒提示音计时。</p>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title">选择胶卷型号</h2>' +
              '</div>' +
              '<span class="card-meta" id="recExpMeta">公式 t^1.31</span>' +
            '</div>' +

            '<div class="field-group">' +
              '<label for="recFilmSel">胶卷预设</label>' +
              '<select id="recFilmSel" class="select-input">' +
                FILM_STOCKS.map(function (f) {
                  return '<option value="' + f.id + '">' + f.name + '</option>';
                }).join('') +
              '</select>' +
            '</div>' +

            '<div class="field-group" id="recCustomPWrap" style="margin-top:12px;display:none;">' +
              '<label for="recCustomPSlider"><span>自定义指数 p</span><span class="field-val-badge num" id="recCustomPVal">1.31</span></label>' +
              '<div class="range-wrap">' +
                '<input type="range" class="dial-slider" id="recCustomPSlider" min="1.05" max="1.70" step="0.01" />' +
                '<div class="dial-ticks"><span>1.05 (极弱失效)</span><span>1.30 (常规)</span><span>1.55 (显著)</span><span>1.70</span></div>' +
              '</div>' +
            '</div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">02</span>' +
                '<h2 class="card-title">测光时间与可选 ND 叠加</h2>' +
              '</div>' +
              '<span class="card-meta">按测光表读数输入</span>' +
            '</div>' +

            '<div class="form-grid">' +
              '<div class="field-group">' +
                '<label for="recMeterInput">测光表快门时间（秒）</label>' +
                '<input type="number" class="text-input num" id="recMeterInput" min="0.5" max="600" step="0.5" />' +
              '</div>' +
              '<div class="field-group">' +
                '<label for="recNdSlider"><span>叠加 ND 减光档数</span><span class="field-val-badge num" id="recNdVal">0 档（裸镜）</span></label>' +
                '<div class="range-wrap" style="padding-top:10px;">' +
                  '<input type="range" class="dial-slider" id="recNdSlider" min="0" max="12" step="1" />' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div class="chip-grid" id="recMeterChips">' +
              QUICK_METERS.map(function (s) {
                return '<button type="button" class="chip-btn" data-sec="' + s + '">' + (s >= 60 ? (s / 60) + '分' : s + '"') + '</button>';
              }).join('') +
            '</div>' +

            '<div class="preset-row" id="recNdChips">' +
              '<span class="preset-label">常用 ND：</span>' +
              QUICK_ND_STOPS.map(function (st) {
                var lbl = st === 0 ? '无滤镜' : ('ND' + Math.pow(2, st) + ' (' + st + '档)');
                if (st === 10) lbl = 'ND1000 (10档)';
                return '<button type="button" class="chip-btn" data-nd="' + st + '">' + lbl + '</button>';
              }).join('') +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span>倒易律修正后实际快门</span>' +
              '<span class="ev-chip warn" id="recExtraChip">+0.9 EV</span>' +
            '</div>' +
            '<div class="hero-speed" id="recHeroVal">15"</div>' +
            '<div class="hero-secondary" id="recHeroSub"></div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell">' +
                '<span class="metric-label">补偿前理论时间</span>' +
                '<span class="metric-val" id="recBeforeVal">8"</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">额外增加时间</span>' +
                '<span class="metric-val" id="recAddSecVal">+7.2s</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label">补偿挡位</span>' +
                '<span class="metric-val" id="recAddEvVal">+0.93 EV</span>' +
              '</div>' +
            '</div>' +

            '<div class="scene-tip" id="recFilmNote"></div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnRecStartNow">按修正时间开始计时</button>' +
              '<button type="button" class="btn" id="btnCopyRec">复制补偿参数</button>' +
            '</div>' +
          '</section>' +

          '<section class="card" id="recTimerCard">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">TIMER</span>' +
                '<h2 class="card-title">B 门曝光倒计时</h2>' +
              '</div>' +
              '<span class="card-meta" id="recTimerMeta">目标 15.2s</span>' +
            '</div>' +
            '<div class="timer-layout">' +
              '<div class="timer-ring-wrap">' +
                '<svg viewBox="0 0 112 112" aria-hidden="true">' +
                  '<circle class="ring-track" cx="56" cy="56" r="46"></circle>' +
                  '<circle class="ring-progress" id="recTimerRing" cx="56" cy="56" r="46" stroke-dasharray="' + CIRCUMFERENCE.toFixed(2) + '" stroke-dashoffset="0"></circle>' +
                '</svg>' +
                '<div class="timer-center">' +
                  '<span class="timer-phase" id="recTimerPhase">就绪</span>' +
                  '<span class="timer-digits" id="recTimerDigits">15.2s</span>' +
                '</div>' +
              '</div>' +
              '<div class="timer-side">' +
                '<div class="timer-options">' +
                  '<label class="check-label"><input type="checkbox" id="recDelay3s" /><span>3 秒准备延时</span></label>' +
                  '<label class="check-label"><input type="checkbox" id="recSound" /><span>每秒提示音</span></label>' +
                '</div>' +
                '<div class="timer-controls">' +
                  '<button type="button" class="btn btn-primary" id="btnRecTimerStart">开始曝光</button>' +
                  '<button type="button" class="btn" id="btnRecTimerPause" disabled>暂停</button>' +
                  '<button type="button" class="btn" id="btnRecTimerReset">重置</button>' +
                '</div>' +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +

      '<section class="card" style="margin-top:18px;">' +
        '<div class="card-header">' +
          '<div class="card-title-group">' +
            '<span class="step-tag">REF</span>' +
            '<h2 class="card-title" id="recTableTitle">当前胶卷长曝速查表</h2>' +
          '</div>' +
          '<span class="card-meta">理论测光时间 → 倒易律修正后实际曝光</span>' +
        '</div>' +
        '<div id="recTableWrap"></div>' +
      '</section>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var filmSel = $('recFilmSel');
    var customPWrap = $('recCustomPWrap');
    var customPSlider = $('recCustomPSlider');
    var meterInput = $('recMeterInput');
    var ndSlider = $('recNdSlider');
    var timerRing = $('recTimerRing');
    var timerPhase = $('recTimerPhase');
    var timerDigits = $('recTimerDigits');
    var timerMeta = $('recTimerMeta');
    var btnStart = $('btnRecTimerStart');
    var btnPause = $('btnRecTimerPause');

    function updateTimerUI() {
      timerDigits.textContent = M.formatDurationClock(timer.remainingMs / 1000);
      timerMeta.textContent = '目标 ' + M.formatShutter(timer.targetSeconds, { precise: true, compact: true });

      var progress = timer.phaseDurationMs > 0
        ? Math.max(0, Math.min(1, 1 - timer.remainingMs / timer.phaseDurationMs))
        : 0;
      timerRing.setAttribute('stroke-dashoffset', String(CIRCUMFERENCE * progress));
      timerRing.classList.remove('delay-phase', 'done-phase');

      if (timer.phase === 'delay') {
        timerPhase.textContent = '准备延时';
        timerRing.classList.add('delay-phase');
        btnStart.disabled = true;
        btnPause.disabled = false;
        btnStart.textContent = '倒计时中';
      } else if (timer.phase === 'running') {
        timerPhase.textContent = '曝光中';
        btnStart.disabled = true;
        btnPause.disabled = false;
        btnStart.textContent = '曝光中';
      } else if (timer.phase === 'paused') {
        timerPhase.textContent = '已暂停';
        btnStart.disabled = false;
        btnPause.disabled = true;
        btnStart.textContent = '继续曝光';
      } else if (timer.phase === 'done') {
        timerPhase.textContent = '完成!';
        timerRing.classList.add('done-phase');
        timerRing.setAttribute('stroke-dashoffset', String(CIRCUMFERENCE));
        btnStart.disabled = false;
        btnPause.disabled = true;
        btnStart.textContent = '重新开始';
      } else {
        timerPhase.textContent = '就绪';
        btnStart.disabled = false;
        btnPause.disabled = true;
        btnStart.textContent = '开始曝光';
      }
    }

    function tickTimer(now) {
      if (timer.phase !== 'delay' && timer.phase !== 'running') return;
      var dt = Math.max(0, now - timer.lastTickTs);
      timer.lastTickTs = now;
      timer.remainingMs = Math.max(0, timer.remainingMs - dt);

      if (state.useSound) {
        var whole = Math.ceil(timer.remainingMs / 1000);
        if (whole >= 1 && whole !== timer.lastBeepWholeSec) {
          timer.lastBeepWholeSec = whole;
          if (timer.phase === 'delay') ctx.playTone(520, 70, 0.06);
          else if (whole <= 3) ctx.playTone(780, 85, 0.075);
          else ctx.playTone(600, 55, 0.05);
        }
      }

      if (timer.remainingMs <= 0) {
        if (timer.phase === 'delay') {
          timer.phase = 'running';
          timer.phaseDurationMs = timer.targetSeconds * 1000;
          timer.remainingMs = timer.targetSeconds * 1000;
          timer.lastBeepWholeSec = Math.ceil(timer.remainingMs / 1000);
          if (state.useSound) ctx.playTone(988, 180, 0.1);
          updateTimerUI();
          timer.rafId = requestAnimationFrame(tickTimer);
          return;
        }
        timer.phase = 'done';
        stopTimerLoop();
        releaseWakeLock();
        if (state.useSound) ctx.playChime();
        ctx.toast('胶片长曝计时结束，请关闭 B 门');
        updateTimerUI();
        return;
      }

      updateTimerUI();
      timer.rafId = requestAnimationFrame(tickTimer);
    }

    function startTimer() {
      var res = compute(state);
      if (timer.phase === 'paused') {
        timer.phase = 'running';
        timer.lastTickTs = performance.now();
        requestWakeLock();
        updateTimerUI();
        timer.rafId = requestAnimationFrame(tickTimer);
        return;
      }
      timer.targetSeconds = Math.max(0.5, res.correctedSec);
      if (state.useDelay3s) {
        timer.phase = 'delay';
        timer.phaseDurationMs = 3000;
        timer.remainingMs = 3000;
        timer.lastBeepWholeSec = 3;
        if (state.useSound) ctx.playTone(440, 90, 0.06);
      } else {
        timer.phase = 'running';
        timer.phaseDurationMs = timer.targetSeconds * 1000;
        timer.remainingMs = timer.targetSeconds * 1000;
        timer.lastBeepWholeSec = Math.ceil(timer.remainingMs / 1000);
        if (state.useSound) ctx.playTone(880, 120, 0.08);
      }
      timer.lastTickTs = performance.now();
      requestWakeLock();
      stopTimerLoop();
      updateTimerUI();
      timer.rafId = requestAnimationFrame(tickTimer);
    }

    function pauseTimer() {
      if (timer.phase === 'running' || timer.phase === 'delay') {
        timer.phase = 'paused';
        stopTimerLoop();
        releaseWakeLock();
        updateTimerUI();
      }
    }

    function resetTimer() {
      stopTimerLoop();
      releaseWakeLock();
      timer.phase = 'idle';
      var res = compute(state);
      timer.targetSeconds = Math.max(0.5, res.correctedSec);
      timer.phaseDurationMs = timer.targetSeconds * 1000;
      timer.remainingMs = timer.targetSeconds * 1000;
      updateTimerUI();
    }

    function renderTable(res) {
      var samples = [1, 2, 4, 8, 15, 30, 60, 120, 180, 300];
      $('recTableTitle').textContent = res.film.name + ' 长曝补偿速查表';
      var html = '<div class="table-wrap"><table class="ref-table"><thead><tr>' +
        '<th>测光时间</th><th>修正后曝光</th><th>额外增加</th><th>补偿挡位</th>' +
        '</tr></thead><tbody>';
      samples.forEach(function (sec) {
        var c = calcCorrectedSeconds(res.film, state.customP, sec);
        var add = Math.max(0, c - sec);
        var ev = Math.log2(c / sec);
        var isActive = Math.abs(sec - res.effectiveMeterSec) / Math.max(1, sec) < 0.08;
        html +=
          '<tr class="' + (isActive ? 'is-active' : '') + '">' +
            '<td>' + M.formatShutter(sec) + '</td>' +
            '<td class="' + (isActive ? 'is-highlight' : '') + '">' + M.formatShutter(c) + '</td>' +
            '<td>+' + M.formatShutter(add) + '</td>' +
            '<td>' + (ev < 0.02 ? '无需补偿' : ('+' + ev.toFixed(2) + ' EV')) + '</td>' +
          '</tr>';
      });
      html += '</tbody></table></div>';
      $('recTableWrap').innerHTML = html;
    }

    function sync() {
      var res = compute(state);
      filmSel.value = state.filmId;
      customPWrap.style.display = state.filmId === 'custom' ? 'flex' : 'none';
      customPSlider.value = String(state.customP);
      $('recCustomPVal').textContent = Number(state.customP).toFixed(2);
      meterInput.value = String(state.meteredSec);
      ndSlider.value = String(state.ndStops);
      $('recNdVal').textContent = state.ndStops === 0 ? '0 档（裸镜）' : (state.ndStops + ' 档');
      $('recDelay3s').checked = !!state.useDelay3s;
      $('recSound').checked = !!state.useSound;

      mount.querySelectorAll('#recMeterChips button').forEach(function (b) {
        b.classList.toggle('active', Math.abs(Number(b.getAttribute('data-sec')) - Number(state.meteredSec)) < 0.01);
      });
      mount.querySelectorAll('#recNdChips button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-nd')) === Number(state.ndStops));
      });

      $('recExpMeta').textContent = res.film.type === 'power'
        ? ('经验模型 t^' + res.pShown.toFixed(2))
        : '原厂分段抗倒易律模型';

      $('recHeroVal').textContent = M.formatShutter(res.correctedSec);
      $('recExtraChip').textContent = res.extraStops < 0.02 ? '无需额外补偿' : ('+' + res.extraStops.toFixed(2) + ' EV');
      $('recExtraChip').className = 'ev-chip ' + (res.extraStops < 0.02 ? 'ok' : 'warn');
      $('recHeroSub').innerHTML =
        '<span>精确秒数：<strong>' + (res.correctedSec >= 100 ? Math.round(res.correctedSec) : res.correctedSec.toFixed(1)) + ' s</strong></span>' +
        '<span>时钟格式：<strong>' + M.formatShutter(res.correctedSec, { compact: true }) + '</strong></span>';

      $('recBeforeVal').textContent = M.formatShutter(res.effectiveMeterSec);
      $('recAddSecVal').textContent = res.extraSec < 0.05 ? '0 s' : ('+' + M.formatShutter(res.extraSec, { compact: true }));
      $('recAddEvVal').textContent = res.extraStops < 0.02 ? '0 EV' : ('+' + res.extraStops.toFixed(2) + ' EV');
      $('recFilmNote').innerHTML = '<strong>' + res.film.name + '：</strong>' + res.film.note;

      if (timer.phase === 'idle' || timer.phase === 'done') {
        timer.targetSeconds = Math.max(0.5, res.correctedSec);
        timer.phaseDurationMs = timer.targetSeconds * 1000;
        timer.remainingMs = timer.targetSeconds * 1000;
        updateTimerUI();
      }
      renderTable(res);
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    filmSel.addEventListener('change', function () { state.filmId = filmSel.value; saveState(state); sync(); });
    customPSlider.addEventListener('input', function () { state.customP = Number(customPSlider.value); saveState(state); sync(); });
    meterInput.addEventListener('input', function () {
      var v = Number(meterInput.value);
      if (v > 0) { state.meteredSec = v; saveState(state); sync(); }
    });
    ndSlider.addEventListener('input', function () { state.ndStops = Number(ndSlider.value); saveState(state); sync(); });
    $('recMeterChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-sec]');
      if (!b) return;
      state.meteredSec = Number(b.getAttribute('data-sec'));
      saveState(state);
      sync();
    });
    $('recNdChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-nd]');
      if (!b) return;
      state.ndStops = Number(b.getAttribute('data-nd'));
      saveState(state);
      sync();
    });
    $('recDelay3s').addEventListener('change', function () { state.useDelay3s = $('recDelay3s').checked; saveState(state); });
    $('recSound').addEventListener('change', function () { state.useSound = $('recSound').checked; saveState(state); });

    btnStart.addEventListener('click', startTimer);
    btnPause.addEventListener('click', pauseTimer);
    $('btnRecTimerReset').addEventListener('click', resetTimer);
    $('btnRecStartNow').addEventListener('click', function () {
      resetTimer();
      $('recTimerCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
      startTimer();
    });

    $('btnCopyRec').addEventListener('click', function () {
      var res = compute(state);
      var txt = [
        '胶片倒易律补偿',
        res.film.name,
        '测光 ' + M.formatShutter(res.baseSec) + (res.ndStops ? ' + ND ' + res.ndStops + '档' : ''),
        '修正后曝光 ' + M.formatShutter(res.correctedSec) + ' (+' + res.extraStops.toFixed(2) + ' EV)'
      ].join(' | ');
      ctx.copy(txt, '已复制倒易律补偿参数');
    });

    sync();

    return function cleanup() {
      stopTimerLoop();
      releaseWakeLock();
    };
  }

  root.PhotoToolbox.registerTool({
    id: 'reciprocity',
    name: '胶片倒易律计算',
    shortDesc: '长曝补偿 · 胶卷曲线',
    category: '曝光测光',
    homeDesc: '内置 Portra、HP5、Tri-X、Acros II 等 11 款胶卷倒易律失效曲线，支持叠加 ND 减光与 B 门每秒提示音倒计时。',
    highlights: '11 款胶卷 · ND 叠加 · B 门计时',
    icon: '🎞',
    group: 'ready',
    render: render
  });
})(window);
