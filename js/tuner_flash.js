/* ==================== v65 半音調音器 (±1 cent) ＋ 靜音視覺閃光節拍器 (js/tuner_flash.js) ====================
   1. 🎚️ 半音調音器（Chromatic Tuner）：
      - 複用現有 Hum.liveTracker (YIN 精準音高偵測) 與可調基準音 A4 = 438–444 Hz
      - ±1 cent 精度即時指針錶盤（±5 cents 內亮綠燈）、音名／八度／Hz 顯示與基準音試聽
   2. 💡 視覺閃光節拍器（Silent Visual Flash Metronome）：
      - 整合於底部播放列 (#flashMetro) 與琴架全螢幕 (#stFlashBtn)
      - 強拍（金／綠光框）與弱拍（淡藍光框）無聲柔和閃動，支援跟隨播放節拍或獨立定速運作
   =========================================================================================================== */
window.TunerFlash = (() => {
  const $tf = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const LS_A4 = 'os.tuner.a4.v65';
  const LS_FLASH = 'os.flashMetro.v65';

  /* ==================== 一、純數學音分換算核心（可單測） ==================== */
  function freqToTunerData(freqHz, a4Hz = 440) {
    if (!isFinite(freqHz) || freqHz < 26 || freqHz > 4250) return null;
    const ref = clamp(Number(a4Hz) || 440, 438, 444);
    const midiFloat = 69 + 12 * Math.log2(freqHz / ref);
    const midi = Math.round(midiFloat);
    const cents = Math.round((midiFloat - midi) * 100);
    const pc = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1;
    const targetHz = ref * Math.pow(2, (midi - 69) / 12);
    const absC = Math.abs(cents);
    return {
      freqHz: Math.round(freqHz * 10) / 10,
      targetHz: Math.round(targetHz * 10) / 10,
      midi,
      noteName: NOTE_NAMES[pc],
      octave,
      label: NOTE_NAMES[pc] + octave,
      cents,
      inTune: absC <= 5,
      status: absC <= 5 ? 'in-tune' : (cents < 0 ? 'flat' : 'sharp')
    };
  }

  /* ==================== 二、半音調音器狀態與麥克風 YIN 實時追蹤 ==================== */
  const tnr = {
    built: false,
    open: false,
    listening: false,
    a4: (() => { try { return clamp(parseInt(localStorage.getItem(LS_A4) || '440', 10) || 440, 438, 444); } catch (e) { return 440; } })(),
    stream: null,
    ctx: null,
    src: null,
    proc: null,
    tracker: null,
    smoothCents: 0,
    lastData: null,
    lastHitAt: 0,
    rafId: 0,
    refOsc: null
  };

  function buildTunerUI() {
    if (tnr.built) return;
    tnr.built = true;
    const dlg = document.createElement('div');
    dlg.id = 'tnrDlg';
    dlg.className = 'modal';
    dlg.hidden = true;
    dlg.innerHTML = `
      <div class="tnr-card">
        <div class="tnr-head">
          <h2>🎚️ 半音調音器 <span class="tnr-badge">±1 cent · YIN 離線</span></h2>
          <button type="button" class="tnr-btn" id="tnrClose">✕ 關閉</button>
        </div>

        <div class="tnr-dial-box">
          <canvas id="tnrCanvas"></canvas>
          <div class="tnr-readout">
            <div class="tnr-note" id="tnrNote">—</div>
            <div class="tnr-metrics">
              <div id="tnrFreq">0.0 Hz</div>
              <div class="tnr-cents" id="tnrCents">等待收音…</div>
            </div>
          </div>
        </div>

        <div class="tnr-bar">
          <button type="button" class="tnr-btn primary" id="tnrToggleMic">🎙 開始聽音校準</button>
          <button type="button" class="tnr-btn" id="tnrToneBtn" title="播放純淨正弦波基準音 A4 供人耳對音">🔊 播 A4 基準音</button>
          <label style="margin-left:auto;display:inline-flex;align-items:center;gap:6px">基準 A4
            <input type="range" id="tnrA4" min="438" max="444" step="1" value="${tnr.a4}" style="width:86px;accent-color:#1fb58f">
            <b id="tnrA4Val">${tnr.a4} Hz</b>
          </label>
        </div>

        <div class="tnr-hint" id="tnrHint">對準真鋼琴或樂器彈單音：±5 cents 以內會亮綠燈代表音準完美（亦可用嚟檢查屋企座鋼琴係咪需要請師傅調音）。</div>
      </div>
    `;
    document.body.appendChild(dlg);

    $tf('tnrClose').onclick = closeTuner;
    dlg.onclick = e => { if (e.target === dlg) closeTuner(); };
    $tf('tnrToggleMic').onclick = () => tnr.listening ? stopTunerMic() : startTunerMic();
    $tf('tnrA4').oninput = e => {
      tnr.a4 = clamp(+e.target.value || 440, 438, 444);
      $tf('tnrA4Val').textContent = tnr.a4 + ' Hz';
      try { localStorage.setItem(LS_A4, String(tnr.a4)); } catch (_) {}
      if (tnr.refOsc) { try { tnr.refOsc.frequency.value = tnr.a4; } catch (_) {} }
    };
    $tf('tnrToneBtn').onclick = toggleRefTone;
  }

  function toggleRefTone() {
    const btn = $tf('tnrToneBtn');
    if (tnr.refOsc) {
      try { tnr.refOsc.stop(); tnr.refOsc.dispose(); } catch (e) {}
      tnr.refOsc = null;
      if (btn) btn.textContent = '🔊 播 A4 基準音';
      return;
    }
    if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
    try {
      const osc = new Tone.Oscillator({ frequency: tnr.a4, type: 'sine', volume: -10 }).toDestination();
      osc.start();
      tnr.refOsc = osc;
      if (btn) btn.textContent = `■ 停 ${tnr.a4}Hz`;
    } catch (e) {}
  }

  async function startTunerMic() {
    if (tnr.listening) return;
    if (window.MicHelper && !MicHelper.isSupported()) {
      alert(MicHelper.unsupportedReason('半音調音器'));
      return;
    }
    let mh;
    try {
      mh = await window.MicHelper.acquire({
        owner: 'tuner',
        feature: '半音調音器',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopTunerMic
      });
    } catch (err) {
      alert(window.MicHelper ? MicHelper.formatError(err, '半音調音器') : ('未能開啟麥克風：' + (err.message || err)));
      return;
    }

    const stream = mh.stream;
    const ctx = mh.ctx;
    const tracker = (typeof Hum !== 'undefined' && Hum.liveTracker) ? Hum.liveTracker(ctx.sampleRate, { instrument: true }) : null;
    if (!tracker) { mh.release(); alert('找不到 YIN 音高引擎'); return; }

    const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
    const src = chain ? chain.source : ctx.createMediaStreamSource(stream);
    const feed = chain ? chain.output : src;
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    proc.onaudioprocess = ev => {
      if (!tnr.listening) return;
      const samples = ev.inputBuffer.getChannelData(0);
      const frames = tracker.push(samples);
      for (const fr of frames) {
        if (fr && isFinite(fr.f0) && fr.f0 > 27 && fr.ap < 0.26 && fr.rms > 0.0008) {
          const d = freqToTunerData(fr.f0, tnr.a4);
          if (d) {
            tnr.lastData = d;
            tnr.lastHitAt = performance.now();
          }
        }
      }
    };
    feed.connect(proc);
    mh.connectSilentSink(proc);

    tnr.handle = mh; tnr.stream = stream; tnr.ctx = ctx; tnr.src = src; tnr.proc = proc; tnr.tracker = tracker;
    tnr.listening = true;
    if ($tf('tnrToggleMic')) { $tf('tnrToggleMic').textContent = '■ 停止收音'; $tf('tnrToggleMic').className = 'tnr-btn live'; }
    drawTunerLoop();
  }

  function stopTunerMic() {
    tnr.listening = false;
    if (tnr.rafId) { cancelAnimationFrame(tnr.rafId); tnr.rafId = 0; }
    try { if (tnr.proc) { tnr.proc.onaudioprocess = null; tnr.proc.disconnect(); } } catch (e) {}
    try { if (tnr.src) tnr.src.disconnect(); } catch (e) {}
    if (tnr.handle) {
      try { tnr.handle.release(); } catch (e) {}
      tnr.handle = null;
    } else {
      try { if (tnr.stream) tnr.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
      try { if (tnr.ctx) tnr.ctx.close(); } catch (e) {}
    }
    tnr.proc = tnr.src = tnr.stream = tnr.ctx = tnr.tracker = null;
    if ($tf('tnrToggleMic')) { $tf('tnrToggleMic').textContent = '🎙 開始聽音校準'; $tf('tnrToggleMic').className = 'tnr-btn primary'; }
  }

  function drawTunerDial(cents, status, active) {
    const cv = $tf('tnrCanvas');
    if (!cv) return;
    const w = cv.clientWidth || 440, h = cv.clientHeight || 180;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const cx = w / 2, cy = h - 18, R = Math.min(w * 0.42, h - 34);
    // 刻度弧線 (-50 .. +50 cents)
    const angOf = c => -Math.PI / 2 + (clamp(c, -50, 50) / 50) * (Math.PI * 0.44);

    // 綠區 (±5 cents)
    g.strokeStyle = 'rgba(52,211,153,0.45)';
    g.lineWidth = 10;
    g.beginPath();
    g.arc(cx, cy, R, angOf(-5), angOf(5));
    g.stroke();

    // 刻度線
    for (let c = -50; c <= 50; c += 5) {
      const a = angOf(c);
      const major = c % 10 === 0;
      const r0 = R - (major ? 14 : 8), r1 = R + 2;
      g.strokeStyle = Math.abs(c) <= 5 ? '#34d399' : (major ? '#94a3b8' : '#475569');
      g.lineWidth = major ? 2 : 1;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      g.stroke();
      if (c === -50 || c === -25 || c === 0 || c === 25 || c === 50) {
        g.fillStyle = c === 0 ? '#34d399' : '#94a3b8';
        g.font = 'bold 11px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText((c > 0 ? '+' : '') + c, cx + Math.cos(a) * (R - 25), cy + Math.sin(a) * (R - 25) + 4);
      }
    }

    // 指針
    const aNow = angOf(active ? cents : 0);
    const col = !active ? '#475569' : (status === 'in-tune' ? '#34d399' : (status === 'flat' ? '#38bdf8' : '#fb7185'));
    g.strokeStyle = col;
    g.lineWidth = 3.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(aNow) * (R - 6), cy + Math.sin(aNow) * (R - 6));
    g.stroke();

    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, 7, 0, Math.PI * 2);
    g.fill();
  }

  function drawTunerLoop() {
    if (!tnr.open) return;
    const now = performance.now();
    const fresh = tnr.lastData && (now - tnr.lastHitAt) < 1200;
    const d = fresh ? tnr.lastData : null;
    if (d) {
      tnr.smoothCents = tnr.smoothCents * 0.65 + d.cents * 0.35;
      const sc = Math.round(tnr.smoothCents);
      const stCls = Math.abs(sc) <= 5 ? 'in-tune' : (sc < 0 ? 'flat' : 'sharp');
      drawTunerDial(tnr.smoothCents, stCls, true);
      if ($tf('tnrNote')) { $tf('tnrNote').textContent = d.label; $tf('tnrNote').className = 'tnr-note ' + stCls; }
      if ($tf('tnrFreq')) $tf('tnrFreq').textContent = `${d.freqHz.toFixed(1)} Hz（標準 ${d.targetHz.toFixed(1)} Hz）`;
      if ($tf('tnrCents')) {
        $tf('tnrCents').className = 'tnr-cents ' + stCls;
        $tf('tnrCents').textContent = stCls === 'in-tune'
          ? `✓ 準音（${sc >= 0 ? '+' : ''}${sc} cents）`
          : (sc < 0 ? `♭ 偏低 ${sc} cents` : `♯ 偏高 +${sc} cents`);
      }
    } else {
      tnr.smoothCents *= 0.85;
      drawTunerDial(tnr.smoothCents, '', false);
      if (!tnr.listening && $tf('tnrCents')) $tf('tnrCents').textContent = '撳「🎙 開始聽音校準」';
    }
    if (tnr.listening) tnr.rafId = requestAnimationFrame(drawTunerLoop);
  }

  function openTuner() {
    buildTunerUI();
    tnr.open = true;
    $tf('tnrDlg').hidden = false;
    drawTunerDial(0, '', false);
  }

  function closeTuner() {
    stopTunerMic();
    if (tnr.refOsc) toggleRefTone();
    tnr.open = false;
    if ($tf('tnrDlg')) $tf('tnrDlg').hidden = true;
  }

  /* ==================== 三、靜音視覺閃光節拍器 ==================== */
  const flash = {
    on: (() => { try { return localStorage.getItem(LS_FLASH) === '1'; } catch (e) { return false; } })(),
    frameEl: null,
    clearTimer: null,
    standaloneTimer: null,
    standaloneBeat: 0,
    lastPlayBeat: -1
  };

  function ensureFlashFrame() {
    if (flash.frameEl) return flash.frameEl;
    if (typeof document === 'undefined' || !document.body) return null;
    let el = $tf('tfFlashFrame');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tfFlashFrame';
      el.className = 'tf-flash-frame';
      document.body.appendChild(el);
    }
    flash.frameEl = el;
    return el;
  }

  function pulseBeat(isDownbeat) {
    if (!flash.on) return;
    const el = ensureFlashFrame();
    if (!el) return;
    if (flash.clearTimer) clearTimeout(flash.clearTimer);
    el.classList.remove('strong', 'weak');
    void el.offsetWidth;
    el.classList.add(isDownbeat ? 'strong' : 'weak');
    flash.clearTimer = setTimeout(() => {
      el.classList.remove('strong', 'weak');
    }, isDownbeat ? 155 : 110);
  }

  function stopStandaloneFlash() {
    if (flash.standaloneTimer) { clearInterval(flash.standaloneTimer); flash.standaloneTimer = null; }
  }

  function syncStandaloneFlash() {
    stopStandaloneFlash();
    if (!flash.on) return;
    const isPlayingScore = typeof S !== 'undefined' && S && S.playing && S.mode === 'score';
    if (isPlayingScore) return; // 播放中直接由 onFrameTick 精準同步拍點
    const bpm = (typeof S !== 'undefined' && S && S.arr && S.arr.bpm) ? (S.arr.bpm * (S.speed || 1)) : 88;
    const B = (typeof S !== 'undefined' && S && S.arr && S.arr.B) || 4;
    const ms = Math.max(220, Math.round(60000 / Math.max(30, bpm)));
    flash.standaloneBeat = 0;
    pulseBeat(true);
    flash.standaloneTimer = setInterval(() => {
      if (!flash.on) { stopStandaloneFlash(); return; }
      if (typeof S !== 'undefined' && S && S.playing && S.mode === 'score') { stopStandaloneFlash(); return; }
      flash.standaloneBeat = (flash.standaloneBeat + 1) % B;
      pulseBeat(flash.standaloneBeat === 0);
    }, ms);
  }

  function syncFlashUI() {
    const cb = $tf('flashMetro');
    if (cb) cb.checked = flash.on;
    const sb = $tf('stFlashBtn');
    if (sb) {
      sb.classList.toggle('primary', flash.on);
      sb.textContent = flash.on ? '💡 閃光拍：開' : '💡 閃光拍';
    }
  }

  function setFlash(on) {
    flash.on = !!on;
    try { localStorage.setItem(LS_FLASH, flash.on ? '1' : '0'); } catch (e) {}
    flash.lastPlayBeat = -1;
    syncFlashUI();
    if (flash.on) {
      ensureFlashFrame();
      syncStandaloneFlash();
    } else {
      stopStandaloneFlash();
      if (flash.frameEl) flash.frameEl.classList.remove('strong', 'weak');
    }
  }

  function toggleFlash() { setFlash(!flash.on); }

  // 由 index.html frame() 每幀呼叫，播放時嚴格對齊節拍（零漂移！）
  function onFrameTick(q) {
    if (!flash.on || typeof S === 'undefined' || !S || !S.arr) return;
    if (S.playing && S.mode === 'score') {
      stopStandaloneFlash();
      const beat = Math.floor(q + 0.03);
      if (beat !== flash.lastPlayBeat && beat >= 0) {
        flash.lastPlayBeat = beat;
        const B = S.arr.B || 4;
        pulseBeat(beat % B === 0);
      }
    } else {
      flash.lastPlayBeat = -1;
    }
  }

  // 初始綁定
  const btnT = $tf('btnTuner');
  if (btnT) btnT.onclick = openTuner;
  const cbF = $tf('flashMetro');
  if (cbF) {
    cbF.checked = flash.on;
    cbF.onchange = e => setFlash(e.target.checked);
  }
  if (flash.on) ensureFlashFrame();

  return {
    openTuner,
    closeTuner,
    get flashOn() { return flash.on; },
    setFlash,
    toggleFlash,
    pulseBeat,
    onFrameTick,
    syncFlashUI,
    _test: {
      freqToTunerData
    }
  };
})();
