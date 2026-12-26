/* ==========================================================================
   光影工具箱 · 视频码率 / 照片连拍与存储卡容量估算器
   ========================================================================== */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'phototoolbox.storage.state.v1';

  var VIDEO_PRESETS = [
    { name: '1080p 60fps H.264', mbps: 50 },
    { name: '4K 30fps 8-bit', mbps: 100 },
    { name: '4K 60fps 10-bit 4:2:2', mbps: 200 },
    { name: '4K 120fps All-I', mbps: 400 },
    { name: '8K 30fps / 6K OpenGate', mbps: 600 },
    { name: 'ProRes 422 HQ (4K 30p)', mbps: 880 },
    { name: 'ProRes RAW (4K 60p)', mbps: 1600 }
  ];

  var PHOTO_PRESETS = [
    { name: '24MP JPG (精细)', mb: 10 },
    { name: '24MP 压缩 RAW', mb: 28 },
    { name: '33MP 无损 RAW', mb: 42 },
    { name: '45MP RAW', mb: 58 },
    { name: '61MP RAW + JPG', mb: 85 },
    { name: '100MP 中画幅 RAW', mb: 130 }
  ];

  var CARD_SIZES = [32, 64, 128, 256, 512, 1024, 2048];

  function loadState() {
    var base = {
      tab: 'video', // 'video' | 'photo'
      bitrateMbps: 200,
      photoMb: 42,
      cardGb: 256,
      cardCount: 1,
      useRealUsable: true // 标称十进制 GB 转实际可用空间 (~93%)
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

  function formatRecordDuration(totalMin) {
    if (!isFinite(totalMin) || totalMin <= 0) return '0 分钟';
    if (totalMin < 1) return Math.round(totalMin * 60) + ' 秒';
    if (totalMin < 60) return totalMin.toFixed(1) + ' 分钟';
    var h = Math.floor(totalMin / 60);
    var m = Math.round(totalMin % 60);
    return h + ' 小时 ' + m + ' 分';
  }

  function getSpeedClass(mbPerSec) {
    if (mbPerSec <= 24) return { grade: 'V30 (U3)', level: 'ok', desc: '普通高速 SD 卡（V30）即可稳定录制。' };
    if (mbPerSec <= 50) return { grade: 'V60 (UHS-II)', level: 'ok', desc: '建议使用 V60 及以上 UHS-II SD 卡，留出持续写入余量。' };
    if (mbPerSec <= 80) return { grade: 'V90 / CFexpress', level: 'warn', desc: '持续写入已达高码率区间，需 V90 UHS-II 或 CFexpress 卡。' };
    return { grade: 'CFexpress Type A/B', level: 'warn', desc: '超出 SD 卡 V90 写入上限（90 MB/s），必须使用 CFexpress 或外录 SSD。' };
  }

  function render(mount, ctx) {
    var state = loadState();

    mount.innerHTML =
      '<div class="page-header">' +
        '<div>' +
          '<div class="page-title-row">' +
            '<button type="button" class="back-home-btn" id="btnBackHome">← 返回主页</button>' +
            '<h1 class="page-title">视频码率 / 照片与存储卡估算</h1>' +
          '</div>' +
          '<p class="page-subtitle">出门备卡神器：按真实可用容量计算最长录制时间、最低速度等级（V30/V60/V90/CFexpress）与照片余量。</p>' +
        '</div>' +
        '<div class="segmented" id="stTabSwitch">' +
          '<button type="button" data-tab="video">视频录制估算</button>' +
          '<button type="button" data-tab="photo">照片张数估算</button>' +
        '</div>' +
      '</div>' +

      '<div class="tool-grid">' +
        '<div class="tool-col">' +
          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">01</span>' +
                '<h2 class="card-title" id="stInputTitle">视频编码码率设置</h2>' +
              '</div>' +
              '<span class="card-meta" id="stRateMeta">25.0 MB/s</span>' +
            '</div>' +

            '<div id="stVideoPane">' +
              '<div class="form-grid">' +
                '<div class="field-group">' +
                  '<label for="stBitrateInput">视频总码率（Mbps）</label>' +
                  '<input type="number" class="text-input num" id="stBitrateInput" min="5" max="4000" step="5" />' +
                '</div>' +
                '<div class="field-group">' +
                  '<label for="stBitrateSlider"><span>快速滑块</span><span class="field-val-badge num" id="stBitrateVal">200 Mbps</span></label>' +
                  '<div class="range-wrap" style="padding-top:10px;">' +
                    '<input type="range" class="dial-slider" id="stBitrateSlider" min="10" max="1600" step="10" />' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="chip-grid" id="stVideoPresets">' +
                VIDEO_PRESETS.map(function (p) {
                  return '<button type="button" class="chip-btn" data-mbps="' + p.mbps + '">' + p.name + ' (' + p.mbps + 'M)</button>';
                }).join('') +
              '</div>' +
            '</div>' +

            '<div id="stPhotoPane" style="display:none;">' +
              '<div class="form-grid">' +
                '<div class="field-group">' +
                  '<label for="stPhotoMbInput">单张照片平均体积（MB）</label>' +
                  '<input type="number" class="text-input num" id="stPhotoMbInput" min="1" max="300" step="1" />' +
                '</div>' +
                '<div class="field-group">' +
                  '<label for="stPhotoMbSlider"><span>快速滑块</span><span class="field-val-badge num" id="stPhotoMbVal">42 MB</span></label>' +
                  '<div class="range-wrap" style="padding-top:10px;">' +
                    '<input type="range" class="dial-slider" id="stPhotoMbSlider" min="3" max="160" step="1" />' +
                  '</div>' +
                '</div>' +
              '</div>' +
              '<div class="chip-grid" id="stPhotoPresets">' +
                PHOTO_PRESETS.map(function (p) {
                  return '<button type="button" class="chip-btn" data-mb="' + p.mb + '">' + p.name + ' (' + p.mb + 'MB)</button>';
                }).join('') +
              '</div>' +
            '</div>' +
          '</section>' +

          '<section class="card">' +
            '<div class="card-header">' +
              '<div class="card-title-group">' +
                '<span class="step-tag">02</span>' +
                '<h2 class="card-title">存储卡容量配置</h2>' +
              '</div>' +
              '<label class="check-label" style="font-size:12px;"><input type="checkbox" id="stRealUsable" /><span>按真实可用空间 (~93%)</span></label>' +
            '</div>' +

            '<div class="chip-grid" id="stCardChips" style="margin-top:0;">' +
              CARD_SIZES.map(function (gb) {
                return '<button type="button" class="chip-btn" data-gb="' + gb + '">' + (gb >= 1024 ? (gb / 1024) + ' TB' : gb + ' GB') + '</button>';
              }).join('') +
            '</div>' +

            '<div class="form-grid" style="margin-top:12px;">' +
              '<div class="field-group">' +
                '<label for="stCardCount">存储卡张数</label>' +
                '<select id="stCardCount" class="select-input num">' +
                  [1, 2, 3, 4, 6, 8].map(function (n) { return '<option value="' + n + '">' + n + ' 张卡</option>'; }).join('') +
                '</select>' +
              '</div>' +
              '<div class="field-group">' +
                '<label>实际可用总容量</label>' +
                '<div class="text-input num" id="stUsableReadout" style="background:var(--surface-2);">238.1 GiB</div>' +
              '</div>' +
            '</div>' +
          '</section>' +
        '</div>' +

        '<div class="tool-col">' +
          '<section class="card result-hero-card">' +
            '<div class="hero-eyebrow">' +
              '<span id="stHeroLabel">最长可录制时长</span>' +
              '<span class="ev-chip ok" id="stGradeChip">推荐 V30</span>' +
            '</div>' +
            '<div class="hero-speed" id="stHeroVal">2 小时 42 分</div>' +
            '<div class="hero-secondary" id="stHeroSub"></div>' +

            '<div class="metric-strip">' +
              '<div class="metric-cell">' +
                '<span class="metric-label" id="stM1Label">持续写入速度</span>' +
                '<span class="metric-val" id="stM1Val">25.0 MB/s</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label" id="stM2Label">每分钟占用</span>' +
                '<span class="metric-val" id="stM2Val">1.46 GB</span>' +
              '</div>' +
              '<div class="metric-cell">' +
                '<span class="metric-label" id="stM3Label">每小时占用</span>' +
                '<span class="metric-val" id="stM3Val">87.9 GB</span>' +
              '</div>' +
            '</div>' +

            '<div class="scene-tip" id="stAdviceBox"></div>' +

            '<div class="result-actions">' +
              '<button type="button" class="btn btn-primary" id="btnCopySt">复制备卡估算</button>' +
            '</div>' +
          '</section>' +
        '</div>' +
      '</div>' +

      '<section class="card" style="margin-top:18px;">' +
        '<div class="card-header">' +
          '<div class="card-title-group">' +
            '<span class="step-tag">REF</span>' +
            '<h2 class="card-title">不同容量存储卡对照表</h2>' +
          '</div>' +
          '<span class="card-meta" id="stTableMeta">单张卡参考容量</span>' +
        '</div>' +
        '<div id="stTableWrap"></div>' +
      '</section>';

    var $ = function (id) { return mount.querySelector('#' + id); };
    var bitrateInput = $('stBitrateInput');
    var bitrateSlider = $('stBitrateSlider');
    var photoMbInput = $('stPhotoMbInput');
    var photoMbSlider = $('stPhotoMbSlider');
    var cardCountSel = $('stCardCount');
    var realChk = $('stRealUsable');

    function getUsableGiB(gb, count) {
      var factor = state.useRealUsable ? 0.93 : 1.0;
      return gb * count * factor;
    }

    function sync() {
      var isVideo = state.tab === 'video';
      mount.querySelectorAll('#stTabSwitch button').forEach(function (b) {
        b.classList.toggle('active', b.getAttribute('data-tab') === state.tab);
      });
      $('stVideoPane').style.display = isVideo ? 'block' : 'none';
      $('stPhotoPane').style.display = isVideo ? 'none' : 'block';
      $('stInputTitle').textContent = isVideo ? '视频编码码率设置' : '照片格式与体积设置';

      bitrateInput.value = String(state.bitrateMbps);
      bitrateSlider.value = String(Math.min(1600, Math.max(10, state.bitrateMbps)));
      $('stBitrateVal').textContent = state.bitrateMbps + ' Mbps';
      photoMbInput.value = String(state.photoMb);
      photoMbSlider.value = String(Math.min(160, Math.max(3, state.photoMb)));
      $('stPhotoMbVal').textContent = state.photoMb + ' MB';
      cardCountSel.value = String(state.cardCount);
      realChk.checked = !!state.useRealUsable;

      mount.querySelectorAll('#stVideoPresets button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-mbps')) === Number(state.bitrateMbps));
      });
      mount.querySelectorAll('#stPhotoPresets button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-mb')) === Number(state.photoMb));
      });
      mount.querySelectorAll('#stCardChips button').forEach(function (b) {
        b.classList.toggle('active', Number(b.getAttribute('data-gb')) === Number(state.cardGb));
      });

      var usableGb = getUsableGiB(state.cardGb, state.cardCount);
      $('stUsableReadout').textContent = usableGb >= 1024
        ? (usableGb / 1024).toFixed(2) + ' TB'
        : usableGb.toFixed(1) + ' GB';

      if (isVideo) {
        var mbps = Math.max(1, Number(state.bitrateMbps) || 200);
        var mbPerSec = mbps / 8;
        var gbPerMin = (mbPerSec * 60) / 1024;
        var gbPerHour = gbPerMin * 60;
        var totalMin = usableGb / gbPerMin;
        var sp = getSpeedClass(mbPerSec);

        $('stRateMeta').textContent = mbPerSec.toFixed(1) + ' MB/s';
        $('stHeroLabel').textContent = '最长可录制时长（' + state.cardCount + ' 张卡）';
        $('stHeroVal').textContent = formatRecordDuration(totalMin);
        $('stGradeChip').textContent = '最低需 ' + sp.grade;
        $('stGradeChip').className = 'ev-chip ' + sp.level;
        $('stHeroSub').innerHTML =
          '<span>视频码率：<strong>' + mbps + ' Mbps</strong></span>' +
          '<span>可用空间：<strong>' + usableGb.toFixed(1) + ' GB</strong></span>';

        $('stM1Label').textContent = '持续写入速度';
        $('stM1Val').textContent = mbPerSec.toFixed(1) + ' MB/s';
        $('stM2Label').textContent = '每分钟占用';
        $('stM2Val').textContent = gbPerMin.toFixed(2) + ' GB';
        $('stM3Label').textContent = '每小时占用';
        $('stM3Val').textContent = gbPerHour.toFixed(1) + ' GB';
        $('stAdviceBox').innerHTML = '<strong>存储卡建议（' + sp.grade + '）：</strong>' + sp.desc;
      } else {
        var mb = Math.max(1, Number(state.photoMb) || 42);
        var shots = Math.floor((usableGb * 1024) / mb);
        var gbPer1000 = (mb * 1000) / 1024;

        $('stRateMeta').textContent = mb + ' MB / 张';
        $('stHeroLabel').textContent = '预计可拍摄总张数';
        $('stHeroVal').textContent = shots.toLocaleString('en-US') + ' 张';
        $('stGradeChip').textContent = mb >= 60 ? '高像素大文件' : '常规体积';
        $('stGradeChip').className = 'ev-chip ' + (mb >= 60 ? 'warn' : 'ok');
        $('stHeroSub').innerHTML =
          '<span>单张体积：<strong>' + mb + ' MB</strong></span>' +
          '<span>可用空间：<strong>' + usableGb.toFixed(1) + ' GB</strong></span>';

        $('stM1Label').textContent = '每 100 张占用';
        $('stM1Val').textContent = ((mb * 100) / 1024).toFixed(2) + ' GB';
        $('stM2Label').textContent = '每 1000 张占用';
        $('stM2Val').textContent = gbPer1000.toFixed(1) + ' GB';
        $('stM3Label').textContent = '20fps 连拍 1 秒';
        $('stM3Val').textContent = (mb * 20) + ' MB/s';
        $('stAdviceBox').innerHTML =
          '<strong>连拍与冗余建议：</strong>RAW 体积会随画面复杂度与 ISO 波动 ±20%，重要商拍或旅行建议额外预留 25% 以上冗余容量，或开启双卡槽备份写入。';
      }

      // 横向对照表
      var html = '<div class="table-wrap"><table class="ref-table"><thead><tr>' +
        '<th>单卡标称容量</th><th>实际可用</th>' +
        (isVideo ? '<th>最长可录时长</th><th>可录 30 分钟片段</th>' : '<th>可拍照片张数</th><th>剩余 1000 张后余量</th>') +
        '</tr></thead><tbody>';

      CARD_SIZES.forEach(function (sz) {
        var u = getUsableGiB(sz, 1);
        var isActive = sz === Number(state.cardGb);
        html += '<tr class="' + (isActive ? 'is-active' : '') + '"><td>' + (sz >= 1024 ? (sz / 1024) + ' TB' : sz + ' GB') + '</td><td>' + u.toFixed(1) + ' GB</td>';
        if (isVideo) {
          var gpm = ((Math.max(1, state.bitrateMbps) / 8) * 60) / 1024;
          var mins = u / gpm;
          html += '<td class="' + (isActive ? 'is-highlight' : '') + '">' + formatRecordDuration(mins) + '</td><td>' + (mins / 30).toFixed(1) + ' 段</td>';
        } else {
          var cnt = Math.floor((u * 1024) / Math.max(1, state.photoMb));
          var rem = u - (state.photoMb * 1000) / 1024;
          html += '<td class="' + (isActive ? 'is-highlight' : '') + '">' + cnt.toLocaleString('en-US') + ' 张</td><td>' + (rem >= 0 ? rem.toFixed(1) + ' GB' : '空间不足') + '</td>';
        }
        html += '</tr>';
      });
      html += '</tbody></table></div>';
      $('stTableWrap').innerHTML = html;
    }

    $('btnBackHome').addEventListener('click', function () { ctx.navigate('home'); });
    $('stTabSwitch').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-tab]');
      if (!b) return;
      state.tab = b.getAttribute('data-tab');
      saveState(state);
      sync();
    });
    bitrateInput.addEventListener('input', function () {
      var v = Number(bitrateInput.value);
      if (v > 0) { state.bitrateMbps = v; saveState(state); sync(); }
    });
    bitrateSlider.addEventListener('input', function () { state.bitrateMbps = Number(bitrateSlider.value); saveState(state); sync(); });
    $('stVideoPresets').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-mbps]');
      if (!b) return;
      state.bitrateMbps = Number(b.getAttribute('data-mbps'));
      saveState(state);
      sync();
    });
    photoMbInput.addEventListener('input', function () {
      var v = Number(photoMbInput.value);
      if (v > 0) { state.photoMb = v; saveState(state); sync(); }
    });
    photoMbSlider.addEventListener('input', function () { state.photoMb = Number(photoMbSlider.value); saveState(state); sync(); });
    $('stPhotoPresets').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-mb]');
      if (!b) return;
      state.photoMb = Number(b.getAttribute('data-mb'));
      saveState(state);
      sync();
    });
    $('stCardChips').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-gb]');
      if (!b) return;
      state.cardGb = Number(b.getAttribute('data-gb'));
      saveState(state);
      sync();
    });
    cardCountSel.addEventListener('change', function () { state.cardCount = Number(cardCountSel.value); saveState(state); sync(); });
    realChk.addEventListener('change', function () { state.useRealUsable = realChk.checked; saveState(state); sync(); });

    $('btnCopySt').addEventListener('click', function () {
      var u = getUsableGiB(state.cardGb, state.cardCount);
      var txt = state.tab === 'video'
        ? ('存储卡估算：' + state.cardCount + '×' + state.cardGb + 'GB (可用 ' + u.toFixed(1) + 'GB) @ ' + state.bitrateMbps + 'Mbps → ' + $('stHeroVal').textContent + ' · ' + $('stGradeChip').textContent)
        : ('存储卡估算：' + state.cardCount + '×' + state.cardGb + 'GB (可用 ' + u.toFixed(1) + 'GB) @ ' + state.photoMb + 'MB/张 → ' + $('stHeroVal').textContent);
      ctx.copy(txt, '已复制存储卡估算摘要');
    });

    sync();
  }

  root.PhotoToolbox.registerTool({
    id: 'storage',
    name: '码率与存储卡估算',
    shortDesc: '录制时长 · 速度等级',
    category: '器材存储',
    homeDesc: '按真实可用容量估算视频最长录制时间、持续写入速度与最低卡速等级（V30/V60/V90/CFexpress），以及 RAW 照片可拍张数。',
    highlights: '码率换算 · V30–CFexpress · 照片余量',
    icon: '▦',
    group: 'ready',
    render: render
  });
})(window);
