/* ==================== v29 AI 聽聲自動翻頁 (Score Following) ＋ 琴架全螢幕看譜模式 (js/follower.js) ====================
   獨立模組，完全相容 v28 全部功能（簡譜、陪練、五維度評測）：
   1. 實時聽聲追譜引擎（Audio Score Follower）：
      - 咪高峰實時擷取音頻（4096-point FFT → 12 維正規化 Chromagram 色度向量，每 ~50ms 一幀）
      - 同時支援 Web MIDI 電鋼琴零延遲直接輸入
      - 預先由現有樂譜（五線譜左右手／簡譜旋律）每半拍建立「預期色度模板序列」
      - 線上動態規劃 / 局部視窗 HMM（Online Score Following）：支援 ±40% 速度變化、Rubato、偶發錯音唔卡死唔亂飛
      - 低音量靜音鎖定（停手傾計或翻頁雜音自動暫停追蹤）＋ 重彈回跳保護
   2. 智能平滑翻頁／捲動 ＋ 琴架全螢幕看譜模式：
      - 捲動模式（游標行到畫面下半段自動平滑上捲，永遠預見下兩行譜）
      - 半頁預載模式（針對 iPad / 平板放琴架：上半頁預先載入下頁前半，雙手唔離鍵無縫視奏）
      - 整頁翻頁模式（提前 N 拍乾淨整頁翻頁，支援藍牙翻頁踏板 PageUp / PageDown / 方向鍵）
      - 同時支援切換「五線譜」或「簡譜＋歌詞」，大字無干擾全螢幕設計
   3. 微調與診斷工具：
      - 咪高峰收音表、追蹤信心度指示燈、手動點選任意小節「重新對齊起點」、提前翻頁（0–4 拍）
   ==================================================================================================================== */
window.Follower = (() => {
  const PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const STEP_Q = 0.5;          // 每半拍（0.5 個四分音符）一格模板
  const FRAME_MS = 50;         // 約 50ms 一幀（符合 40–60ms 規格）

  const st = {
    active: false,             // 自動翻頁控制列開啟中
    listening: false,          // 正在聽聲 / 收 MIDI 追譜中
    standOpen: false,          // 琴架全螢幕看譜模式開啟中
    standView: 'staff',        // 'staff' | 'jianpu'
    navMode: 'half',           // 'scroll' | 'half' | 'page' | 'two'（琴架預設半頁預載；v65 新增橫屏雙頁並排 two）
    lookAheadBeats: 2,         // 提前翻頁拍數（預設 2 拍）
    micSens: 52,               // 15..95（靈敏度，越高噪音門檻越低）
    replayProtect: true,       // 重彈回跳保護
    silenceLock: true,         // 低音量靜音鎖定
    nightMode: false,          // 相容舊標記
    paperTheme: (()=>{ try{ const t=localStorage.getItem('os.paperTheme.v65'); return ['white','sepia','night'].includes(t)?t:'white'; }catch(e){ return 'white'; } })(),
    halfSplitRatio: (()=>{ try{ const r=parseFloat(localStorage.getItem('os.standHalfRatio.v65')||'0.5'); return isFinite(r)?Math.max(0.25,Math.min(0.75,r)):0.5; }catch(e){ return 0.5; } })(),
    hudMinimized: false,       // 琴架全螢幕收起頂部工具列
    zoom: 1.0,                 // 琴架字體／譜面縮放（0.85 / 1.0 / 1.2）

    // 預先建立嘅半拍色度模板序列
    scoreSig: '',
    templates: [],             // [{idx, q, bar, chroma:Float32Array(12), energy, isSilence, pitches:Set}]
    totalQ: 0,
    totalBars: 1,
    B: 4,
    bpm: 100,

    // 線上局部視窗 HMM / DP 狀態
    logP: null,                // Float64Array(N)
    curState: 0,               // 目前估計半拍位置（浮點數平滑值）
    curBar: 0,                 // 目前估計小節（0-indexed）
    tempoScale: 1.0,           // 動態估計演奏速度比例（0.6 .. 1.4，±40%）
    confidence: 0,             // 0..100 追蹤信心度
    silenceFrames: 0,          // 連續靜音 / 非樂音幀數
    isSilenceLocked: false,
    lastTickAt: 0,
    lastStepTime: 0,
    lastScrollAt: 0,
    micRms: 0,
    detectedPcs: [],

    // 咪高峰 Web Audio 資源
    micStream: null,
    micCtx: null,
    micAnalyser: null,
    micFreqBuf: null,
    micTimeBuf: null,
    micTimer: 0,
    micReady: false,

    // Web MIDI 零延遲輸入
    midiAcc: null,
    midiInputs: [],
    midiBound: new WeakSet(),
    midiHeld: new Set(),
    midiRecent: new Map(),     // pitch -> expiryTimestamp
    lastMidiAt: 0,

    // 琴架模式排頁與半頁預載狀態
    standSystems: [],          // 五線譜或簡譜的「行」清單：[{lineIdx, startBar, endBar, startQ, endQ, el}]
    standPages: [],            // 分頁清單：[{pageIdx, topLines:[], botLines:[], startBar, endBar, startQ, endQ, midQ}]
    standPageIdx: 0,
    halfPreloadNextTop: false, // 半頁預載旗標：true 表示上半區已預載下一頁上半部
    standCursorEl: null,
    mainCursorEl: null
  };

  let barBuilt = false;
  let standBuilt = false;

  const $f = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  /* ==================== 1. 樂譜半拍色度模板序列建立 ==================== */
  function scoreSignature() {
    if ((typeof S === 'undefined' || !S || !S.arr)) return '';
    return [S.title, S.arr.totalBars, S.arr.B, S.arr.bpm, S.arr.rh.length, S.arr.lh.length, (S.arr.parts || []).length, S.level, st.standView].join('|');
  }

  function buildTemplates(force) {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      st.templates = [];
      st.logP = null;
      return;
    }
    const sig = scoreSignature();
    if (!force && sig === st.scoreSig && st.templates.length) return;
    st.scoreSig = sig;

    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    const totalQ = totalBars * B;
    const nSteps = Math.max(1, Math.ceil(totalQ / STEP_Q));

    st.B = B;
    st.bpm = V.bpm || 100;
    st.totalBars = totalBars;
    st.totalQ = totalQ;

    // 收集所有有效演奏音符（鋼琴左右手，或單行旋律）
    const notes = [];
    const addNotes = (list, wMult) => {
      for (const n of (list || [])) {
        notes.push({
          pitch: n.pitch,
          q0: n.s / 4,
          q1: Math.max(n.s / 4 + 0.15, n.e / 4),
          w: ((n.vel || 76) / 100) * wMult
        });
      }
    };
    if (st.standOpen && st.standView === 'jianpu' && typeof Jianpu !== 'undefined') {
      // 簡譜模式仍保留原曲伴奏聲部低權重（真琴彈唱或跟伴奏都追得到）
      addNotes(V.rh, 1.0);
      addNotes(V.lh, 0.72);
      for (const p of (V.parts || [])) {
        if (!p.hidden && !p.drum) addNotes(p.notes, 0.9);
      }
    } else {
      addNotes(V.rh, 1.0);
      addNotes(V.lh, 0.88);
      if (!V.rh.length && !V.lh.length) {
        for (const p of (V.parts || [])) {
          if (!p.hidden && !p.drum) addNotes(p.notes, 1.0);
        }
      }
    }

    const templates = new Array(nSteps);
    for (let k = 0; k < nSteps; k++) {
      const qA = k * STEP_Q;
      const qB = qA + STEP_Q;
      const chr = new Float32Array(12);
      const pitches = new Set();
      let rawEnergy = 0;

      for (const n of notes) {
        if (n.q1 <= qA + 1e-4 || n.q0 >= qB - 1e-4) continue;
        const ov = Math.min(n.q1, qB) - Math.max(n.q0, qA);
        const isOnset = n.q0 >= qA - 0.08 && n.q0 < qB;
        const w = n.w * (ov / STEP_Q) * (isOnset ? 1.45 : 0.72);
        const pc = ((n.pitch % 12) + 12) % 12;
        const pc5 = (pc + 7) % 12; // 輕微計入鋼琴三次泛音五度分量
        chr[pc] += w;
        chr[pc5] += w * 0.14;
        rawEnergy += w;
        pitches.add(pc);
      }

      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chr[c] * chr[c];
      norm = Math.sqrt(norm);
      const isSilence = norm < 1e-4;
      if (!isSilence) {
        for (let c = 0; c < 12; c++) chr[c] /= norm;
      }

      templates[k] = {
        idx: k,
        q: qA,
        bar: clamp(Math.floor(qA / B + 1e-4), 0, totalBars - 1),
        chroma: chr,
        energy: rawEnergy,
        isSilence,
        pitches
      };
    }

    st.templates = templates;
    resetBeliefAt(Math.min(st.curState, Math.max(0, nSteps - 1)));
  }

  /* ==================== 2. 線上局部視窗 HMM / DP 追蹤引擎 ==================== */
  function resetBeliefAt(stateIdx) {
    const N = st.templates.length;
    if (!N) { st.logP = null; return; }
    const s0 = clamp(Math.round(stateIdx || 0), 0, N - 1);
    const lp = new Float64Array(N).fill(-1e9);
    for (let i = Math.max(0, s0 - 2); i <= Math.min(N - 1, s0 + 2); i++) {
      const d = i - s0;
      lp[i] = -0.8 * d * d;
    }
    st.logP = lp;
    st.curState = s0;
    st.curBar = st.templates[s0].bar;
    st.tempoScale = 1.0;
    st.silenceFrames = 0;
    st.isSilenceLocked = false;
    st.halfPreloadNextTop = false;
    updatePositionUI();
    syncCursorAndScroll(true);
  }

  function alignToBar(bar1) {
    buildTemplates();
    if (!st.templates.length) return;
    const b0 = clamp(Math.round(bar1 || 1) - 1, 0, st.totalBars - 1);
    const targetQ = b0 * st.B;
    const sIdx = clamp(Math.round(targetQ / STEP_Q), 0, st.templates.length - 1);
    resetBeliefAt(sIdx);
    setDiagHint(`📍 已重新對齊至第 ${b0 + 1} 小節起點`);
  }

  function cosineSim12(a, b) {
    let dot = 0;
    for (let i = 0; i < 12; i++) dot += a[i] * b[i];
    return clamp(dot, 0, 1);
  }

  /**
   * 單步線上局部視窗 HMM 更新（支援 ±40% 速度變化、Rubato、偶發錯音、重彈回跳保護）
   * @param {Float32Array} obsChroma 12 維 L2 正規化色度向量
   * @param {number} dtSec 距上一幀時間（秒）
   * @param {boolean} isMidi 是否來自零延遲 MIDI 輸入
   * @param {Set<number>|null} midiPcs 若來自 MIDI，目前響緊嘅 pitch-class 集合
   */
  function stepHMM(obsChroma, dtSec, isMidi, midiPcs) {
    const T = st.templates;
    const N = T.length;
    if (!N || !st.logP) return;

    const prevPos = st.curState;
    const stepSec = STEP_Q * (60 / (st.bpm || 100)); // 理論每半拍秒數
    const expectedDelta = clamp((dtSec / Math.max(0.08, stepSec)) * st.tempoScale, 0.04, 1.8);

    // 局部活動視窗：防亂飛同時涵蓋 ±40% 速度偏差、Rubato 及跳過 1–2 粒錯音／漏音
    const winBack = st.replayProtect ? 2 : 6;
    const winFwd = isMidi ? 16 : 12;
    const iMin = Math.max(0, Math.floor(prevPos) - winBack);
    const iMax = Math.min(N - 1, Math.ceil(prevPos) + winFwd);

    const nextLogP = new Float64Array(N).fill(-1e9);
    const oldLogP = st.logP;

    // 轉移機率模型：主推前進（容許 ±40% 速度），保留原位寬容（Rubato / 停頓），嚴懲回跳（重彈回跳保護）
    const sigma = Math.max(0.75, expectedDelta * 0.95 + 0.55);
    const twoSig2 = 2 * sigma * sigma;

    let maxLog = -1e18;
    for (let j = iMin; j <= iMax; j++) {
      // 計算來自視窗內所有合理前驅狀態 i -> j 的最大路徑對數機率（Online Viterbi / Max-Product HMM）
      const srcMin = Math.max(iMin, j - 6);
      const srcMax = Math.min(iMax, j + (st.replayProtect ? 1 : 3));
      let bestPrev = -1e9;

      for (let i = srcMin; i <= srcMax; i++) {
        if (oldLogP[i] < -1e8) continue;
        const delta = j - i;
        let transLog;
        if (delta < 0) {
          // 重彈回跳保護：大幅懲罰倒退，防止殘響或錯音觸發往回跳
          transLog = st.replayProtect ? (-5.5 - Math.abs(delta) * 2.4) : (-2.2 - Math.abs(delta) * 1.1);
        } else if (delta === 0) {
          // 停留原半拍（正常 50ms 幀內多數停留，或 Rubato 慢速延音）
          transLog = isMidi ? -0.95 : -0.18 * expectedDelta;
        } else {
          // 向前推進：以 expectedDelta 為中心，±40% 範圍內平滑過渡
          const diff = delta - Math.max(0.25, expectedDelta);
          transLog = -(diff * diff) / twoSig2 - (delta > 3 ? (delta - 3) * 0.75 : 0);
        }
        const cand = oldLogP[i] + transLog;
        if (cand > bestPrev) bestPrev = cand;
      }

      // 觀測發射機率（Emission）：色度餘弦相似度 + 錯音軟底線保護（1–2 粒錯音唔會令路徑崩潰）
      const tpl = T[j];
      let sim;
      if (tpl.isSilence) {
        sim = 0.24;
      } else {
        sim = cosineSim12(obsChroma, tpl.chroma);
        if (isMidi && midiPcs && midiPcs.size) {
          let hitPc = 0;
          for (const pc of midiPcs) if (tpl.pitches.has(pc)) hitPc++;
          const midiRatio = hitPc / midiPcs.size;
          sim = sim * 0.45 + midiRatio * 0.55;
        }
      }
      // 軟底線 0.16：偶發錯音只輕微降低信心，唔會卡死
      const emitScale = isMidi ? 4.2 : 2.9;
      const emitLog = Math.log(Math.max(0.16, sim)) * emitScale;

      const total = bestPrev + emitLog;
      nextLogP[j] = total;
      if (total > maxLog) maxLog = total;
    }

    // 正規化防數值下溢，並計算後驗期望位置與最佳狀態相似度
    let wSum = 0, posSum = 0, bestJ = Math.round(prevPos), bestVal = -1e18;
    for (let j = iMin; j <= iMax; j++) {
      if (nextLogP[j] > -1e8) {
        nextLogP[j] -= maxLog;
        if (nextLogP[j] > bestVal) { bestVal = nextLogP[j]; bestJ = j; }
        const w = Math.exp(clamp(nextLogP[j], -30, 0));
        wSum += w;
        posSum += w * j;
      }
    }
    st.logP = nextLogP;

    const rawEst = wSum > 1e-9 ? (posSum / wSum) : prevPos;
    // 重彈回跳保護（輸出層雙重防護）：唔允許小幅雜訊把游標往回拉
    let nextPos = rawEst;
    if (st.replayProtect && nextPos < prevPos - 0.15) {
      nextPos = prevPos;
    }
    // 單幀最大跳躍限幅（防雜音亂飛）
    const maxJump = isMidi ? 6.0 : 2.8;
    nextPos = clamp(nextPos, 0, N - 1);
    if (nextPos - prevPos > maxJump) nextPos = prevPos + maxJump;

    // 計算即時觀測相似度並更新追蹤信心度
    const curTpl = T[clamp(Math.round(nextPos), 0, N - 1)];
    const obsSim = curTpl && !curTpl.isSilence ? cosineSim12(obsChroma, curTpl.chroma) : 0.45;
    const targetConf = Math.round(clamp((obsSim - 0.18) / 0.72, 0, 1) * 100);
    st.confidence = Math.round(st.confidence * 0.72 + targetConf * 0.28);

    // 動態自適應速度比例（±40% 範圍：0.60x .. 1.40x）
    const deltaPos = nextPos - prevPos;
    if (deltaPos > 0.01 && obsSim >= 0.45 && dtSec > 0.01) {
      const instScale = (deltaPos * stepSec) / dtSec;
      if (instScale >= 0.45 && instScale <= 1.75) {
        st.tempoScale = clamp(st.tempoScale * 0.92 + clamp(instScale, 0.6, 1.4) * 0.08, 0.6, 1.4);
      }
    }

    st.curState = nextPos;
    st.curBar = T[clamp(Math.round(nextPos), 0, N - 1)].bar;
    updatePositionUI();
    syncCursorAndScroll(false);
  }

  /* ==================== 3. 咪高峰 4096-point FFT → 12 維 Chromagram ==================== */
  async function startMic() {
    if (st.micReady) return true;
    if (window.MicHelper && !MicHelper.isSupported()) {
      setDiagHint(MicHelper.unsupportedReason('自動跟譜翻頁收音'));
      return false;
    }
    try {
      const mh = await window.MicHelper.acquire({
        owner: 'follower',
        feature: '自動跟譜翻頁收音',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopMic
      });
      const stream = mh.stream;
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const src = chain ? chain.source : ctx.createMediaStreamSource(stream);
      const feed = chain ? chain.output : src;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096; // 規格要求：4096-point FFT
      analyser.smoothingTimeConstant = 0.2;
      feed.connect(analyser);
      mh.connectSilentSink(analyser);

      st.micHandle = mh;
      st.micChain = chain;
      st.micNoiseTracker = window.MicHelper ? MicHelper.createNoiseTracker() : null;
      st.micSource = src;
      st.micStream = stream;
      st.micCtx = ctx;
      st.micAnalyser = analyser;
      st.micFreqBuf = new Float32Array(analyser.frequencyBinCount);
      st.micTimeBuf = new Float32Array(analyser.fftSize);
      st.micReady = true;
      return true;
    } catch (err) {
      console.warn('Follower mic error:', err);
      const msg = window.MicHelper ? MicHelper.formatError(err, '自動跟譜翻頁收音') : ('咪高峰未授權或被佔用：' + (err.message || err));
      setDiagHint(msg.replace(/\n+/g, ' '));
      return false;
    }
  }

  function stopMic() {
    st.micReady = false;
    if (st.micTimer) { clearInterval(st.micTimer); st.micTimer = 0; }
    if (st.micSource) { try { st.micSource.disconnect(); } catch (e) {} st.micSource = null; }
    if (st.micHandle) {
      try { st.micHandle.release(); } catch (e) {}
      st.micHandle = null;
      st.micStream = null;
      st.micCtx = null;
    } else {
      if (st.micStream) {
        try { st.micStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        st.micStream = null;
      }
      if (st.micCtx) {
        try { st.micCtx.close(); } catch (e) {}
        st.micCtx = null;
      }
    }
    st.micAnalyser = null;
    st.micRms = 0;
    updateMeterUI(0);
  }

  function audioTick() {
    if (!st.listening) return;
    const now = performance.now();
    const dtSec = clamp((now - (st.lastTickAt || now - FRAME_MS)) / 1000, 0.02, 0.2);
    st.lastTickAt = now;

    // 若近 600ms 內有零延遲 MIDI 鍵盤演奏，優先由 MIDI 驅動，唔受環境咪雜音干擾
    if (now - st.lastMidiAt < 650) {
      const midiChr = buildMidiChroma(now);
      if (midiChr) {
        st.isSilenceLocked = false;
        st.silenceFrames = 0;
        stepHMM(midiChr.vec, dtSec, true, midiChr.pcs);
        return;
      }
    }

    if (!st.micReady || !st.micAnalyser || !st.micCtx) return;
    if (st.micCtx.state === 'suspended') { try { st.micCtx.resume().catch(() => {}); } catch (e) {} }

    const an = st.micAnalyser;
    const sr = st.micCtx.sampleRate;
    const binHz = sr / an.fftSize; // 4096-point FFT 頻率解析度
    an.getFloatTimeDomainData(st.micTimeBuf);
    an.getFloatFrequencyData(st.micFreqBuf);

    // 計算即時音量 RMS
    let sumSq = 0;
    const tb = st.micTimeBuf;
    for (let i = 0; i < tb.length; i += 2) sumSq += tb[i] * tb[i];
    const rms = Math.sqrt(sumSq / (tb.length / 2));
    st.micRms = rms;
    const lvlPct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : clamp(Math.round(Math.pow(rms * 14, 0.65) * 100), 0, 100);
    updateMeterUI(lvlPct);

    const nt = st.micNoiseTracker ? st.micNoiseTracker.update(rms, st.micFreqBuf) : { noiseRms: 0.001, specDb: -76 };
    const sensNorm = clamp((st.micSens - 15) / 80, 0, 1);
    const minRms = Math.max(nt.noiseRms * (3.1 - sensNorm * 1.6), 0.00045);
    const dbFloor = clamp(nt.specDb + (19 - sensNorm * 11), -92, -38);
    if (rms < minRms) {
      st.silenceFrames++;
      if (st.silenceLock && st.silenceFrames >= 5) {
        st.isSilenceLocked = true;
        st.detectedPcs = [];
        updateLedUI();
      }
      return;
    }

    // 4096-point FFT → 12 維 Chromagram（MIDI 28..96，E1..C7）
    const fb = st.micFreqBuf;
    const maxBin = fb.length - 2;
    const binLin = f => {
      const idx = Math.round(f / binHz);
      if (idx < 2 || idx >= maxBin) return 0;
      const db = Math.max(fb[idx - 1], fb[idx], fb[idx + 1]);
      if (db < dbFloor) return 0;
      return Math.pow(10, (db - dbFloor) / 22);
    };

    const chr = new Float32Array(12);
    let totalE = 0, maxPcE = 0;
    for (let m = 28; m <= 96; m++) {
      const f0 = 440 * Math.pow(2, (m - 69) / 12);
      const e1 = binLin(f0);
      if (e1 <= 0) continue;
      const e2 = binLin(f0 * 2);
      const sc = e1 + Math.min(e1, e2) * 0.42;
      const pc = m % 12;
      chr[pc] += sc;
      totalE += sc;
    }

    // 偵測「說話 / 紙張翻頁寬頻雜音」：樂音能量會集中喺少數音高，雜音分佈極平坦
    let norm = 0;
    for (let c = 0; c < 12; c++) {
      if (chr[c] > maxPcE) maxPcE = chr[c];
      norm += chr[c] * chr[c];
    }
    norm = Math.sqrt(norm);
    const tonalPeakRatio = totalE > 1e-6 ? (maxPcE / (totalE / 12)) : 0;

    if (norm < 0.8 || (st.silenceLock && tonalPeakRatio < 1.65)) {
      st.silenceFrames++;
      if (st.silenceLock && st.silenceFrames >= 6) {
        st.isSilenceLocked = true;
        st.detectedPcs = [];
        updateLedUI();
      }
      return;
    }

    for (let c = 0; c < 12; c++) chr[c] /= norm;
    st.silenceFrames = 0;
    st.isSilenceLocked = false;

    // 紀錄最強 3 個偵測音名作診斷顯示
    const ranked = [];
    for (let c = 0; c < 12; c++) if (chr[c] >= 0.34) ranked.push([chr[c], PC_NAMES[c]]);
    ranked.sort((a, b) => b[0] - a[0]);
    st.detectedPcs = ranked.slice(0, 3).map(x => x[1]);

    stepHMM(chr, dtSec, false, null);
  }

  /* ==================== 4. Web MIDI 零延遲直連 ==================== */
  function initMIDI() {
    if (!navigator.requestMIDIAccess) return;
    if (st.midiAcc) { refreshMidiInputs(); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.midiAcc = acc;
      acc.addEventListener('statechange', refreshMidiInputs);
      refreshMidiInputs();
    }).catch(() => {});
  }

  function refreshMidiInputs() {
    if (!st.midiAcc) return;
    const names = [];
    st.midiAcc.inputs.forEach(inp => {
      names.push(inp.name || 'MIDI 鍵盤');
      if (!st.midiBound.has(inp)) {
        st.midiBound.add(inp);
        inp.addEventListener('midimessage', onMidiMessage);
      }
    });
    st.midiInputs = names;
    updateLedUI();
  }

  function onMidiMessage(ev) {
    if (!st.listening && !st.standOpen) return;
    const d = ev.data;
    if (!d || d.length < 2) return;
    const status = d[0] & 0xf0;
    const pitch = d[1];
    const vel = d.length > 2 ? d[2] : 0;
    const now = performance.now();

    if (status === 0x90 && vel > 0) {
      st.midiHeld.add(pitch);
      st.midiRecent.set(pitch, now + 380);
      st.lastMidiAt = now;
      if (st.listening) {
        const midiChr = buildMidiChroma(now);
        if (midiChr) {
          const dtSec = clamp((now - (st.lastTickAt || now - FRAME_MS)) / 1000, 0.03, 0.25);
          st.lastTickAt = now;
          st.isSilenceLocked = false;
          st.silenceFrames = 0;
          st.detectedPcs = [...midiChr.pcs].slice(0, 3).map(pc => PC_NAMES[pc]);
          stepHMM(midiChr.vec, dtSec, true, midiChr.pcs);
        }
      }
    } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
      st.midiHeld.delete(pitch);
    }
  }

  function buildMidiChroma(now) {
    const vec = new Float32Array(12);
    const pcs = new Set();
    for (const [p, exp] of st.midiRecent.entries()) {
      if (exp < now && !st.midiHeld.has(p)) { st.midiRecent.delete(p); continue; }
      const pc = p % 12;
      vec[pc] += st.midiHeld.has(p) ? 1.0 : 0.65;
      pcs.add(pc);
    }
    for (const p of st.midiHeld) {
      const pc = p % 12;
      vec[pc] += 0.9;
      pcs.add(pc);
    }
    if (!pcs.size) return null;
    let norm = 0;
    for (let c = 0; c < 12; c++) norm += vec[c] * vec[c];
    norm = Math.sqrt(norm) || 1;
    for (let c = 0; c < 12; c++) vec[c] /= norm;
    return { vec, pcs };
  }

  /* ==================== 5. 開始 / 暫停聽聲追蹤 ==================== */
  async function startListening() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、扒譜或撳「示範」），再開啟自動翻頁！');
      return;
    }
    buildTemplates();
    initMIDI();
    const okMic = await startMic();
    if (!okMic && !st.midiInputs.length) {
      // 就算冇咪，依然容許 MIDI 或手動測試
      setDiagHint('未偵測到咪高峰（如插上電鋼琴 MIDI 鍵盤可零延遲追蹤）');
    } else {
      setDiagHint(st.midiInputs.length
        ? `🎹 已接駁 ${st.midiInputs[0]}（零延遲）＋ 🎙 4096-FFT 咪高峰就緒`
        : '🎙 正在聆聽演奏：直接喺鋼琴開始彈，游標同翻頁會自動跟上');
    }

    st.listening = true;
    st.lastTickAt = performance.now();
    if (st.micTimer) clearInterval(st.micTimer);
    st.micTimer = setInterval(audioTick, FRAME_MS);
    if (st._syncStandTheme) st._syncStandTheme(st.paperTheme);
    if (window.TunerFlash) TunerFlash.syncFlashUI();
    if (window.SetlistPdf && SetlistPdf.syncStandSetlistUI) SetlistPdf.syncStandSetlistUI();
    updateListeningBtns();
    updateLedUI();
    syncCursorAndScroll(true);
  }

  function stopListening() {
    st.listening = false;
    stopMic();
    st.isSilenceLocked = false;
    updateListeningBtns();
    updateLedUI();
    setDiagHint('已暫停自動追譜（撳「▶ 開始聽聲」繼續）');
  }

  function toggleListening() {
    st.listening ? stopListening() : startListening();
  }

  /* ==================== 6. 主頁平滑自動捲動 & 追蹤游標 ==================== */
  function ensureMainCursor() {
    const svg = document.querySelector('#paper svg');
    if (!svg) return null;
    let line = svg.querySelector('.fl-cursor');
    if (!line) {
      line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('class', 'fl-cursor');
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    }
    st.mainCursorEl = line;
    return line;
  }

  function syncCursorAndScroll(forceScroll) {
    const curQ = st.curState * STEP_Q;
    const lookAheadQ = curQ + st.lookAheadBeats;

    // A. 更新主頁五線譜游標與平滑捲動
    if (st.active && !st.standOpen && (typeof S !== 'undefined' && S) && S.cmap && S.cmap.length) {
      const line = ensureMainCursor();
      const M = S.cmap;
      let lo = 0, hi = M.length - 1, idx = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (M[mid].q <= curQ + 1e-4) { idx = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      const ev = M[idx], nx = M[idx + 1];
      if (line && ev) {
        let x = ev.x;
        if (nx && nx.q > ev.q && nx.gi === ev.gi) {
          const frac = clamp((curQ - ev.q) / (nx.q - ev.q), 0, 1);
          x = ev.x + (nx.x - ev.x) * frac;
        }
        line.setAttribute('x1', x);
        line.setAttribute('x2', x);
        line.setAttribute('y1', ev.top);
        line.setAttribute('y2', ev.bot);
        line.style.display = '';

        // 捲動模式：當游標（連同提前翻頁拍數）進入畫面下半段（> 46% 高度）時平滑上捲，確保下兩行譜永遠預先睇到
        const wrap = $f('scoreWrap');
        const now = performance.now();
        if (wrap && (forceScroll || now - st.lastScrollAt > 360)) {
          const r = line.getBoundingClientRect();
          const wr = wrap.getBoundingClientRect();
          if (r.height > 0) {
            const relY = (r.top - wr.top) / Math.max(1, wr.height);
            if (relY > 0.44 || relY < 0.05) {
              const targetTop = wrap.scrollTop + (r.top - wr.top) - wr.height * 0.22;
              wrap.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
              st.lastScrollAt = now;
            }
          }
        }
      }
    }

    // B. 更新琴架全螢幕看譜模式（捲動 / 半頁預載 / 整頁翻頁）
    if (st.standOpen) {
      syncStandPlaybackView(curQ, lookAheadQ, forceScroll);
    }
  }

  /* ==================== 7. 琴架全螢幕看譜模式（五線譜 & 簡譜＋歌詞） ==================== */
  function buildStandOverlay() {
    if (standBuilt) return;
    standBuilt = true;

    const ov = document.createElement('div');
    ov.id = 'standOverlay';
    ov.className = 'stand-ov mode-half';
    ov.hidden = true;
    ov.innerHTML = `
      <div class="stand-bar" id="stTopBar">
        <span class="stand-title" id="stTitle">琴架看譜模式</span>
        <span class="st-setlist-nav" id="stSetlistNav" hidden>
          <button type="button" class="fl-btn" id="stPrevSong" title="切換至歌單上一首曲目">⏮ 上一首</button>
          <span id="stSetlistCur" style="font-size:12px;color:#7ff0cf;font-weight:700;padding:0 4px"></span>
          <button type="button" class="fl-btn" id="stNextSong" title="切換至歌單下一首曲目">下一首 ⏭</button>
        </span>
        <button type="button" class="fl-btn primary" id="stListenBtn" title="開啟 / 暫停 AI 聽聲自動翻頁">🎙 開始聽聲翻頁</button>

        <div class="stand-seg" id="stViewSeg" title="切換五線譜或簡譜＋歌詞">
          <button type="button" data-view="staff" class="on">🎼 五線譜</button>
          <button type="button" data-view="jianpu">🔢 簡譜＋歌詞</button>
        </div>

        <div class="stand-seg" id="stNavSeg" title="選擇翻頁或捲動方式">
          <button type="button" data-nav="half" class="on">📑 半頁預載</button>
          <button type="button" data-nav="two">📖 雙頁並排</button>
          <button type="button" data-nav="page">📄 整頁翻頁</button>
          <button type="button" data-nav="scroll">📜 平滑捲動</button>
        </div>

        <label title="提早幾拍開始翻頁，令視奏更從容">提前翻頁
          <select id="stLookAhead">
            <option value="0">準拍 (0拍)</option>
            <option value="1">提前 1 拍</option>
            <option value="2" selected>提前 2 拍（建議）</option>
            <option value="3">提前 3 拍</option>
            <option value="4">提前 4 拍</option>
          </select>
        </label>

        <label title="調整琴架字體同五線譜大細">大小
          <select id="stZoom">
            <option value="0.88">精簡</option>
            <option value="1" selected>標準</option>
            <option value="1.18">放大</option>
          </select>
        </label>

        <button type="button" class="fl-btn" id="stResetBtn" title="將追譜游標重設去第 1 小節">⏮ 重設起點</button>
        <select id="stPaperTheme" title="三種護眼紙色：純白紙 / 羊皮紙護眼 / 夜間反白倒置（與主畫面同步）" style="background:#0d1a26;color:#e8f2f9;border:1px solid #2b4a62;border-radius:7px;padding:4px 7px;font-size:12.5px">
          <option value="white">☀️ 純白紙</option>
          <option value="sepia">📜 羊皮紙</option>
          <option value="night">🌙 夜間反白</option>
        </select>
        <button type="button" class="fl-btn" id="stAnnotBtn" title="開啟 Apple Pencil / 手寫批註筆盒（支援筆指分離防誤觸）">✏️ 批註</button>
        <button type="button" class="fl-btn" id="stFlashBtn" title="無聲視覺閃光節拍器（柔和邊框閃動強弱拍）">💡 閃光拍</button>
        <button type="button" class="fl-btn" id="stMinHudBtn" title="收起工具列，全螢幕無干擾看譜（右上角可隨時展開）">⤢ 隱藏工具列</button>
        <span style="flex:1"></span>
        <span class="fl-led paused" id="stLed"><i></i><span id="stLedTxt">待機</span></span>
        <span class="fl-meter" title="咪高峰收音表"><i id="stMicLvl"></i></span>
        <button type="button" class="fl-btn danger" id="stExitBtn" title="退出琴架全螢幕模式（Esc）">✕ 退出</button>
      </div>

      <div class="stand-mini-hud" id="stMiniHud">
        <span class="fl-led paused" id="stMiniLed"><i></i><span id="stMiniPos">第 1 小節</span></span>
        <span class="fl-meter" style="width:54px"><i id="stMiniMicLvl"></i></span>
        <button type="button" class="fl-btn primary" style="padding:3px 8px;font-size:12px" id="stMiniListen">🎙</button>
        <button type="button" class="fl-btn" style="padding:3px 8px;font-size:12px" id="stExpandHudBtn">⚙ 工具列</button>
        <button type="button" class="fl-btn danger" style="padding:3px 8px;font-size:12px" id="stMiniExit">✕</button>
      </div>

      <div class="stand-stage" id="stStage"></div>

      <div class="stand-foot">
        <div style="display:flex;align-items:center;gap:8px">
          <button type="button" class="fl-btn" id="stPrevPage">◀ 上一頁</button>
          <span id="stPageLabel" style="font-weight:700;font-variant-numeric:tabular-nums">第 1 / 1 頁</span>
          <button type="button" class="fl-btn" id="stNextPage">下一頁 ▶</button>
        </div>
        <span id="stFootHint" style="color:#9cc2d9;font-size:12px">撳任何一小節即可「重新對齊起點」・亦支援藍牙翻頁踏板 / 左右方向鍵</span>
        <span class="fl-pos" id="stPosLabel">第 1 小節 · 速度 100%</span>
      </div>
    `;
    document.body.appendChild(ov);

    // 事件綁定
    $f('stListenBtn').onclick = toggleListening;
    $f('stMiniListen').onclick = toggleListening;
    $f('stExitBtn').onclick = closeStandMode;
    $f('stMiniExit').onclick = closeStandMode;
    $f('stResetBtn').onclick = () => alignToBar(1);
    if ($f('stPrevSong')) $f('stPrevSong').onclick = () => { if (window.SetlistPdf) SetlistPdf.stepSetlistSong(-1, true); };
    if ($f('stNextSong')) $f('stNextSong').onclick = () => { if (window.SetlistPdf) SetlistPdf.stepSetlistSong(1, true); };

    $f('stMinHudBtn').onclick = () => {
      st.hudMinimized = true;
      ov.classList.add('hud-min');
      setTimeout(renderStandScore, 40);
    };
    $f('stExpandHudBtn').onclick = () => {
      st.hudMinimized = false;
      ov.classList.remove('hud-min');
      setTimeout(renderStandScore, 40);
    };
    const syncStandTheme = theme => {
      const th = ['white', 'sepia', 'night'].includes(theme) ? theme : 'white';
      st.paperTheme = th;
      st.nightMode = th === 'night';
      ov.classList.remove('theme-white', 'theme-sepia', 'theme-night', 'night');
      ov.classList.add('theme-' + th);
      if (th === 'night') ov.classList.add('night');
      if ($f('stPaperTheme')) $f('stPaperTheme').value = th;
    };
    syncStandTheme(st.paperTheme);
    if ($f('stPaperTheme')) {
      $f('stPaperTheme').onchange = e => {
        const th = e.target.value;
        if (typeof window.setPaperTheme === 'function') window.setPaperTheme(th);
        else syncStandTheme(th);
      };
    }
    if ($f('stAnnotBtn')) {
      $f('stAnnotBtn').onclick = () => { if (window.Annotator) Annotator.toggle(); };
    }
    if ($f('stFlashBtn')) {
      $f('stFlashBtn').onclick = () => { if (window.TunerFlash) TunerFlash.toggleFlash(); };
    }
    st._syncStandTheme = syncStandTheme;

    $f('stViewSeg').querySelectorAll('button').forEach(btn => {
      btn.onclick = () => {
        st.standView = btn.dataset.view;
        $f('stViewSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.view === st.standView));
        buildTemplates(true);
        renderStandScore();
      };
    });

    $f('stNavSeg').querySelectorAll('button').forEach(btn => {
      btn.onclick = () => {
        st.navMode = btn.dataset.nav;
        $f('stNavSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.nav === st.navMode));
        ov.classList.remove('mode-scroll', 'mode-half', 'mode-page', 'mode-two');
        ov.classList.add('mode-' + st.navMode);
        st.halfPreloadNextTop = false;
        renderStandScore();
      };
    });

    $f('stLookAhead').onchange = e => {
      st.lookAheadBeats = +e.target.value;
      if ($f('flLookAhead')) $f('flLookAhead').value = String(st.lookAheadBeats);
    };

    $f('stZoom').onchange = e => {
      st.zoom = +e.target.value || 1;
      renderStandScore();
    };

    $f('stPrevPage').onclick = () => turnStandPage(-1);
    $f('stNextPage').onclick = () => turnStandPage(1);

    // 鍵盤與藍牙翻頁踏板支援（PageDown/PageUp/ArrowRight/ArrowLeft/Esc）
    window.addEventListener('keydown', e => {
      if (!st.standOpen) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeStandMode(); }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turnStandPage(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turnStandPage(-1); }
    });

    let standRs = null;
    window.addEventListener('resize', () => {
      if (!st.standOpen) return;
      clearTimeout(standRs);
      standRs = setTimeout(renderStandScore, 200);
    });
  }

  function renderStandStaffSystems() {
    // 利用 Core.toABC 逐行切分五線譜系統，令每行都可以獨立放入捲動／整頁／半頁預載容器
    const stage = $f('stStage');
    const stageW = Math.max(520, Math.min(1220, (stage ? stage.clientWidth : window.innerWidth) - 56));
    const renderW = Math.round(stageW / st.zoom);

    const baseOpts = typeof scoreOpts === 'function' ? scoreOpts(renderW) : { title: S.title, width: renderW, show: S.show, marks: S.marks };
    baseOpts.width = renderW;
    const fullAbc = Core.toABC(S.arr, baseOpts);
    const lines = baseOpts.lines || [];

    // 拆出 ABC header 與每個系統區塊（每個系統以第一個 V:/[V: 開頭到下一系統前）
    const abcLines = fullAbc.split('\n');
    const headerLines = [];
    const bodyLines = [];
    let inBody = false;
    for (const ln of abcLines) {
      if (!inBody && /^\[V:/.test(ln)) inBody = true;
      if (!inBody) {
        // 移除標題 T: 與作者 C:，由琴架頂部標題列顯示，騰出最大空間畀譜面
        if (/^[TC]:/.test(ln)) continue;
        headerLines.push(ln);
      } else {
        bodyLines.push(ln);
      }
    }
    const headerStr = headerLines.join('\n') + '\n';

    // 計算每個系統包含幾行 bodyLines（按第一個出現嘅 voice id 作為每個系統開頭）
    const firstVoiceMatch = bodyLines.length ? bodyLines[0].match(/^\[V:([^\s\]]+)/) : null;
    const firstVid = firstVoiceMatch ? firstVoiceMatch[1] : null;
    const sysChunks = [];
    if (firstVid) {
      let cur = [];
      for (const ln of bodyLines) {
        if (ln.startsWith(`[V:${firstVid}`) && cur.length) {
          sysChunks.push(cur.join('\n') + '\n');
          cur = [ln];
        } else {
          cur.push(ln);
        }
      }
      if (cur.length) sysChunks.push(cur.join('\n') + '\n');
    }

    const B = S.arr.B || 4;
    const systems = [];
    for (let i = 0; i < Math.max(sysChunks.length, lines.length); i++) {
      const barArr = lines[i] || [i];
      const startBar = barArr[0];
      const endBar = barArr[barArr.length - 1];
      const chunkAbc = headerStr + (sysChunks[i] || '');
      const el = document.createElement('div');
      el.className = 'stand-sys';
      el.dataset.line = String(i);
      el.dataset.sysidx = String(i);
      el.dataset.bar = String(startBar + 1);
      el.innerHTML = `<span class="stand-sys-tag">第 ${startBar + 1}${endBar > startBar ? '–' + (endBar + 1) : ''} 小節</span><div class="st-abc-host"></div>`;
      const host = el.querySelector('.st-abc-host');
      if (sysChunks[i] && typeof ABCJS !== 'undefined') {
        try {
          ABCJS.renderAbc(host, chunkAbc, {
            add_classes: true,
            staffwidth: renderW,
            responsive: 'resize',
            paddingleft: 2,
            paddingright: 2,
            paddingtop: 4,
            paddingbottom: 4
          });
          if (typeof drawOttavaLines === 'function') drawOttavaLines(host);
        } catch (e) {
          host.textContent = `第 ${startBar + 1}–${endBar + 1} 小節`;
        }
      }
      el.onclick = () => {
        alignToBar(startBar + 1);
      };
      systems.push({
        lineIdx: i,
        startBar,
        endBar,
        startQ: startBar * B,
        endQ: (endBar + 1) * B,
        el
      });
    }
    return systems;
  }

  function renderStandJianpuSystems() {
    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    const prefs = (typeof Jianpu !== 'undefined' && Jianpu.getPrefs) ? Jianpu.getPrefs() : { key: 'auto', oct: 'auto', verse: 0 };
    const verse = prefs.verse || 0;

    // 優先揀人聲旋律，否則鋼琴右手
    let barsSrc = V.rhBars || [];
    const parts = (V.parts || []).filter(p => !p.hidden && !p.drum);
    const voc = parts.find(p => /人聲|vocal|voice|sing|melody|主唱/i.test(p.label || ''));
    if (voc && voc.bars && voc.bars.length) barsSrc = voc.bars;
    else if (!V.rh.length && parts.length && parts[0].bars) barsSrc = parts[0].bars;

    const k0 = V.key || { fifths: 0, mode: 'major' };
    const tonicPc = ((k0.fifths * 7) % 12 + 12) % 12;
    const useFlat = k0.fifths < 0 || V.accPref === 'flat';
    let baseMidi = tonicPc <= 6 ? 60 + tonicPc : 48 + tonicPc;
    const allPitches = [];
    for (const b of barsSrc) for (const p of (b || [])) if (!p.rest && p.pitches && p.pitches.length) allPitches.push(Math.max(...p.pitches));
    if (allPitches.length) {
      allPitches.sort((a, b) => a - b);
      const med = allPitches[allPitches.length >> 1];
      while (med < baseMidi - 7) baseMidi -= 12;
      while (med > baseMidi + 14) baseMidi += 12;
    }

    const barsPerRow = 4;
    const systems = [];
    const fs = Math.round(22 * st.zoom);
    const lyFs = Math.round(17 * st.zoom);

    for (let row = 0; row * barsPerRow < totalBars; row++) {
      const bStart = row * barsPerRow;
      const bEnd = Math.min(totalBars - 1, bStart + barsPerRow - 1);
      const el = document.createElement('div');
      el.className = 'stand-sys';
      el.style.setProperty('--st-jp-fs', fs + 'px');
      el.style.setProperty('--st-ly-fs', lyFs + 'px');

      const grid = document.createElement('div');
      grid.className = 'st-jp-line';

      for (let b = bStart; b <= bEnd; b++) {
        const ps = barsSrc[b] || [];
        const chNames = ((V.chords && V.chords[b]) || []).filter(Boolean).map(c => c.name).slice(0, 2).join('  ');
        const toks = [];
        for (const p of ps) {
          if (typeof Jianpu !== 'undefined' && Jianpu.pieceToTokens) {
            toks.push(...Jianpu.pieceToTokens(p, b, baseMidi, useFlat));
          }
        }
        const barDiv = document.createElement('div');
        barDiv.className = 'st-jp-bar';
        barDiv.dataset.bar = String(b);
        barDiv.innerHTML = `<span class="st-jp-bnum">${b + 1}</span>${chNames ? `<span class="st-jp-chords">${esc(chNames)}</span>` : ''}<div class="st-jp-toks"></div>`;
        const tokHost = barDiv.querySelector('.st-jp-toks');

        for (const tk of toks) {
          const ly = (!tk.rest && !tk.dash && tk.isMain && tk.piece && tk.piece.notes)
            ? ((tk.piece.notes.find(n => n.ly && n.ly[verse]) || {}).ly || [])[verse] || ''
            : '';
          const hiDots = tk.oct > 0 ? '•'.repeat(Math.min(2, tk.oct)) : '';
          const loDots = tk.oct < 0 ? '•'.repeat(Math.min(2, -tk.oct)) : '';
          const ulHtml = tk.ul ? '<i></i>'.repeat(Math.min(3, tk.ul)) : '';
          const tokEl = document.createElement('span');
          tokEl.className = 'st-jp-tok';
          tokEl.dataset.q = String(b * B + (tk.pos || 0) / 4);
          tokEl.innerHTML = `
            <span class="st-jp-hi">${hiDots}</span>
            <span class="st-jp-dig">${tk.acc ? `<sup>${esc(tk.acc)}</sup>` : ''}${esc(tk.text)}${tk.dot ? '·' : ''}</span>
            <span class="st-jp-ul">${ulHtml}</span>
            <span class="st-jp-lo">${loDots}</span>
            <span class="st-jp-ly">${esc(ly)}</span>
          `;
          tokHost.appendChild(tokEl);
        }

        barDiv.onclick = ev => {
          ev.stopPropagation();
          alignToBar(b + 1);
        };
        grid.appendChild(barDiv);
      }

      el.appendChild(grid);
      systems.push({
        lineIdx: row,
        startBar: bStart,
        endBar: bEnd,
        startQ: bStart * B,
        endQ: (bEnd + 1) * B,
        el
      });
    }
    return systems;
  }

  function computeHalfSplit(totalLines, ratio) {
    const r = clamp(Number(ratio) || 0.5, 0.25, 0.75);
    const n = Math.max(1, Math.round(totalLines || 1));
    if (n <= 1) return { ratio: r, topPct: Math.round(r * 100), botPct: Math.round((1 - r) * 100), topCount: 1, botCount: 0 };
    const topCount = clamp(Math.round(n * r), 1, n - 1);
    return {
      ratio: r,
      topPct: Math.round(r * 100),
      botPct: Math.round((1 - r) * 100),
      topCount,
      botCount: n - topCount
    };
  }

  function renderStandScore() {
    if (!st.standOpen || (typeof S === 'undefined' || !S || !S.arr)) return;
    const stage = $f('stStage');
    if (!stage) return;

    if ($f('stTitle')) $f('stTitle').textContent = (S.title || '未命名') + (st.standView === 'jianpu' ? '（簡譜）' : '（五線譜）');

    const systems = st.standView === 'jianpu' ? renderStandJianpuSystems() : renderStandStaffSystems();
    st.standSystems = systems;

    // 依畫面高度估計每頁放幾行系統（半頁預載必為偶數行，方便均分上下兩半！）
    const availH = Math.max(360, stage.clientHeight || (window.innerHeight - 110));
    const estSysH = st.standView === 'jianpu' ? (135 * st.zoom) : (165 * st.zoom);
    let perPage = clamp(Math.floor((availH - 36) / estSysH), 2, 6);
    const splitInfo = computeHalfSplit(perPage, st.halfSplitRatio);
    const halfCount = splitInfo.topCount;

    const pages = [];
    for (let i = 0; i < systems.length; i += perPage) {
      const slice = systems.slice(i, i + perPage);
      const splitSlice = computeHalfSplit(slice.length, st.halfSplitRatio);
      const topLines = slice.slice(0, splitSlice.topCount);
      const botLines = slice.slice(splitSlice.topCount);
      pages.push({
        pageIdx: pages.length,
        allLines: slice,
        topLines,
        botLines,
        startBar: slice[0].startBar,
        endBar: slice[slice.length - 1].endBar,
        startQ: slice[0].startQ,
        endQ: slice[slice.length - 1].endQ,
        midQ: topLines.length ? topLines[topLines.length - 1].endQ : slice[0].endQ
      });
    }
    st.standPages = pages;

    // 找出目前游標所在頁
    const curQ = st.curState * STEP_Q;
    const pIdx = pages.findIndex(p => curQ >= p.startQ - 1e-4 && curQ < p.endQ - 1e-4);
    st.standPageIdx = clamp(pIdx >= 0 ? pIdx : 0, 0, Math.max(0, pages.length - 1));
    st.halfPreloadNextTop = false;

    mountStandCurrentView();
    syncStandPlaybackView(curQ, curQ + st.lookAheadBeats, true);
  }

  function mountStandCurrentView() {
    const stage = $f('stStage');
    if (!stage) return;
    stage.innerHTML = '';

    if (st.navMode === 'scroll') {
      const sheet = document.createElement('div');
      sheet.className = 'stand-sheet';
      for (const sys of st.standSystems) sheet.appendChild(sys.el);
      stage.appendChild(sheet);
      updateStandPageLabel();
      if (window.Annotator) Annotator.onStandRender();
      return;
    }

    const pages = st.standPages;
    if (!pages.length) return;
    const curIdx = clamp(st.standPageIdx, 0, pages.length - 1);
    const curP = pages[curIdx];
    const nextP = pages[curIdx + 1] || null;

    if (st.navMode === 'two') {
      const targetIdx = pages.findIndex(p => lookAheadQ >= p.startQ - 1e-4 && lookAheadQ < p.endQ - 1e-4);
      const wantSpread = targetIdx >= 0 ? Math.floor(targetIdx / 2) * 2 : Math.floor(st.standPageIdx / 2) * 2;
      const curSpread = Math.floor(st.standPageIdx / 2) * 2;
      if (wantSpread !== curSpread) {
        st.standPageIdx = wantSpread;
        mountStandCurrentView();
        syncStandPlaybackView(curQ, lookAheadQ, false);
      }
      return;
    }

    if (st.navMode === 'page') {
      const wrap = document.createElement('div');
      wrap.className = 'stand-page-wrap';
      for (const sys of curP.allLines) wrap.appendChild(sys.el);
      stage.appendChild(wrap);
      updateStandPageLabel();
      if (window.Annotator) Annotator.onStandRender();
      return;
    }

    if (st.navMode === 'two') {
      const spreadIdx = Math.floor(curIdx / 2) * 2;
      const leftP = pages[spreadIdx];
      const rightP = pages[spreadIdx + 1] || null;
      const spread = document.createElement('div');
      spread.className = 'stand-two-wrap';

      const colL = document.createElement('div');
      colL.className = 'stand-two-col';
      colL.innerHTML = `<div class="stand-two-hdr">第 ${leftP.pageIdx + 1} 頁（m${leftP.startBar + 1}–${leftP.endBar + 1}）</div>`;
      for (const sys of leftP.allLines) colL.appendChild(sys.el);

      const colR = document.createElement('div');
      colR.className = 'stand-two-col';
      if (rightP) {
        colR.innerHTML = `<div class="stand-two-hdr">第 ${rightP.pageIdx + 1} 頁（m${rightP.startBar + 1}–${rightP.endBar + 1}）</div>`;
        for (const sys of rightP.allLines) colR.appendChild(sys.el);
      } else {
        colR.innerHTML = '<div class="stand-two-empty">（全曲終）</div>';
      }

      spread.appendChild(colL);
      spread.appendChild(colR);
      stage.appendChild(spread);
      updateStandPageLabel();
      if (window.Annotator) Annotator.onStandRender();
      return;
    }

    // 半頁預載模式 (Half-Page Preload) ＋ v65 可手動上下拖動分隔線
    const wrap = document.createElement('div');
    wrap.className = 'stand-half-wrap';
    const sp = computeHalfSplit(curP.allLines.length, st.halfSplitRatio);

    const topSlot = document.createElement('div');
    topSlot.className = 'stand-half-slot' + (st.halfPreloadNextTop && nextP ? ' preloaded' : '');
    topSlot.style.flex = `${sp.topPct} 1 0`;
    const topSrc = (st.halfPreloadNextTop && nextP) ? nextP.topLines : curP.topLines;
    for (const sys of topSrc) topSlot.appendChild(sys.el);

    const divBar = document.createElement('div');
    divBar.className = 'stand-half-divider draggable';
    divBar.title = '上下拖動即可自由調整半頁分割比例（自動記憶位置）';
    const gripHtml = `<span class="stand-half-grip">⋮⋮ ${sp.topPct}% / ${sp.botPct}%</span>`;
    if (st.halfPreloadNextTop && nextP) {
      divBar.innerHTML = `<span>⬆ 已預載第 ${nextP.pageIdx + 1} 頁上半（m${nextP.topLines[0].startBar + 1} 起）</span>${gripHtml}<span>⬇ 第 ${curP.pageIdx + 1} 頁下半</span>`;
    } else {
      divBar.innerHTML = `<span>⬆ 第 ${curP.pageIdx + 1} 頁上半</span>${gripHtml}<span>⬇ 第 ${curP.pageIdx + 1} 頁下半（可上下拖動分隔線）</span>`;
    }

    const botSlot = document.createElement('div');
    botSlot.className = 'stand-half-slot';
    botSlot.style.flex = `${sp.botPct} 1 0`;
    for (const sys of curP.botLines) botSlot.appendChild(sys.el);

    let draggingDiv = false;
    divBar.addEventListener('pointerdown', e => {
      e.preventDefault();
      e.stopPropagation();
      draggingDiv = true;
      divBar.classList.add('dragging');
      try { divBar.setPointerCapture(e.pointerId); } catch (_) {}
    });
    divBar.addEventListener('pointermove', e => {
      if (!draggingDiv) return;
      e.preventDefault();
      const wr = wrap.getBoundingClientRect();
      if (wr.height <= 40) return;
      const nextR = clamp((e.clientY - wr.top) / wr.height, 0.25, 0.75);
      st.halfSplitRatio = Math.round(nextR * 100) / 100;
      const spLive = computeHalfSplit(curP.allLines.length, st.halfSplitRatio);
      topSlot.style.flex = `${spLive.topPct} 1 0`;
      botSlot.style.flex = `${spLive.botPct} 1 0`;
      const gp = divBar.querySelector('.stand-half-grip');
      if (gp) gp.textContent = `⋮⋮ ${spLive.topPct}% / ${spLive.botPct}%`;
    });
    const finishDivDrag = () => {
      if (!draggingDiv) return;
      draggingDiv = false;
      divBar.classList.remove('dragging');
      try { localStorage.setItem('os.standHalfRatio.v65', String(st.halfSplitRatio)); } catch (_) {}
      renderStandScore();
    };
    divBar.addEventListener('pointerup', finishDivDrag);
    divBar.addEventListener('pointercancel', finishDivDrag);

    wrap.appendChild(topSlot);
    wrap.appendChild(divBar);
    wrap.appendChild(botSlot);
    stage.appendChild(wrap);
    updateStandPageLabel();
    if (window.Annotator) Annotator.onStandRender();
  }

  function updateStandPageLabel() {
    const lbl = $f('stPageLabel');
    if (!lbl) return;
    if (st.navMode === 'scroll') {
      lbl.textContent = `捲動模式（共 ${st.totalBars} 小節）`;
    } else if (st.navMode === 'two') {
      const tot = Math.max(1, st.standPages.length);
      const sp0 = Math.floor(clamp(st.standPageIdx, 0, tot - 1) / 2) * 2;
      const pA = sp0 + 1, pB = Math.min(tot, sp0 + 2);
      lbl.textContent = pB > pA ? `第 ${pA}–${pB} / ${tot} 頁（雙頁並排）` : `第 ${pA} / ${tot} 頁（雙頁並排）`;
    } else {
      const tot = Math.max(1, st.standPages.length);
      lbl.textContent = `第 ${st.standPageIdx + 1} / ${tot} 頁` + (st.navMode === 'half' && st.halfPreloadNextTop ? '（下頁半頁已預載）' : '');
    }
  }

  function turnStandPage(delta) {
    if (!st.standOpen) return;
    if (st.navMode === 'scroll') {
      const stage = $f('stStage');
      if (stage) stage.scrollBy({ top: delta * stage.clientHeight * 0.65, behavior: 'smooth' });
      return;
    }
    const maxP = Math.max(0, st.standPages.length - 1);
    const stepDelta = st.navMode === 'two' ? delta * 2 : delta;
    const nextIdx = clamp((st.navMode === 'two' ? Math.floor(st.standPageIdx / 2) * 2 : st.standPageIdx) + stepDelta, 0, maxP);
    if (nextIdx === st.standPageIdx && !st.halfPreloadNextTop) return;
    st.standPageIdx = nextIdx;
    st.halfPreloadNextTop = false;
    mountStandCurrentView();
    // 手動翻頁亦同步對齊游標到新頁首小節，方便隨時接續聽聲
    const p = st.standPages[nextIdx];
    if (p) {
      const sIdx = clamp(Math.round(p.startQ / STEP_Q), 0, Math.max(0, st.templates.length - 1));
      resetBeliefAt(sIdx);
    }
  }

  function syncStandPlaybackView(curQ, lookAheadQ, forceLayout) {
    const systems = st.standSystems;
    if (!systems.length) return;

    // 1. 高亮目前所在系統與游標位置
    let activeSys = systems[0];
    for (const sys of systems) {
      const isCur = curQ >= sys.startQ - 1e-4 && curQ < sys.endQ - 1e-4;
      sys.el.classList.toggle('active', isCur);
      if (isCur) activeSys = sys;
      // 移除非活動系統游標線
      const oldC = sys.el.querySelector('.st-cursor');
      if (oldC && !isCur) oldC.style.display = 'none';
    }

    // 繪製五線譜系統內藍色追蹤游標（按目前拍點線性定位）
    if (st.standView === 'staff' && activeSys) {
      const svg = activeSys.el.querySelector('svg');
      if (svg) {
        let curLine = svg.querySelector('.st-cursor');
        if (!curLine) {
          curLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
          curLine.setAttribute('class', 'st-cursor');
          curLine.setAttribute('stroke-linecap', 'round');
          svg.appendChild(curLine);
        }
        const vb = svg.viewBox && svg.viewBox.baseVal;
        const svgW = (vb && vb.width) ? vb.width : (svg.getBoundingClientRect().width || 800);
        const svgH = (vb && vb.height) ? vb.height : (svg.getBoundingClientRect().height || 140);
        const frac = clamp((curQ - activeSys.startQ) / Math.max(0.5, activeSys.endQ - activeSys.startQ), 0, 1);
        const x = 58 + frac * Math.max(40, svgW - 76);
        curLine.setAttribute('x1', x);
        curLine.setAttribute('x2', x);
        curLine.setAttribute('y1', 12);
        curLine.setAttribute('y2', Math.max(40, svgH - 12));
        curLine.style.display = '';
      }
    } else if (st.standView === 'jianpu') {
      // 高亮簡譜目前小節與目前拍音符
      const stage = $f('stStage');
      if (stage) {
        stage.querySelectorAll('.st-jp-bar.cur').forEach(el => el.classList.remove('cur'));
        stage.querySelectorAll('.st-jp-tok.beat-now').forEach(el => el.classList.remove('beat-now'));
        const curBarEl = stage.querySelector(`.st-jp-bar[data-bar="${st.curBar}"]`);
        if (curBarEl) {
          curBarEl.classList.add('cur');
          let bestTok = null, bestDiff = Infinity;
          curBarEl.querySelectorAll('.st-jp-tok').forEach(tk => {
            const q = parseFloat(tk.dataset.q || '0');
            if (q <= curQ + 0.12 && (curQ - q) < bestDiff) {
              bestDiff = curQ - q;
              bestTok = tk;
            }
          });
          if (bestTok) bestTok.classList.add('beat-now');
        }
      }
    }

    // 2. 根據導覽模式執行平滑捲動 / 半頁預載 / 整頁翻頁
    if (st.navMode === 'scroll') {
      const stage = $f('stStage');
      const now = performance.now();
      if (stage && activeSys && (forceLayout || now - st.lastScrollAt > 360)) {
        const r = activeSys.el.getBoundingClientRect();
        const sr = stage.getBoundingClientRect();
        const relY = (r.top - sr.top) / Math.max(1, sr.height);
        // 當游標行到畫面下半段（> 45%）時平滑上捲，保留上方約 14% 空間、下方永遠預見下兩行譜
        if (relY > 0.45 || relY < 0.04) {
          const targetTop = stage.scrollTop + (r.top - sr.top) - sr.height * 0.14;
          stage.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
          st.lastScrollAt = now;
        }
      }
      return;
    }

    const pages = st.standPages;
    if (!pages.length) return;
    const curP = pages[clamp(st.standPageIdx, 0, pages.length - 1)];

    if (st.navMode === 'page') {
      // 整頁翻頁：以 lookAheadQ（提前 1–2 拍）判斷是否需要翻到下一頁
      const targetIdx = pages.findIndex(p => lookAheadQ >= p.startQ - 1e-4 && lookAheadQ < p.endQ - 1e-4);
      const wantIdx = targetIdx >= 0 ? targetIdx : (lookAheadQ >= pages[pages.length - 1].endQ ? pages.length - 1 : st.standPageIdx);
      if (wantIdx !== st.standPageIdx) {
        st.standPageIdx = wantIdx;
        mountStandCurrentView();
        syncStandPlaybackView(curQ, lookAheadQ, false);
      }
      return;
    }

    // 半頁預載模式（Half-Page Preload）
    if (st.navMode === 'half') {
      const hasNext = st.standPageIdx + 1 < pages.length;
      // 如果手動跳到其他頁（forceLayout），直接重整該頁
      const exactPageIdx = pages.findIndex(p => curQ >= p.startQ - 1e-4 && curQ < p.endQ - 1e-4);
      if (forceLayout && exactPageIdx >= 0 && exactPageIdx !== st.standPageIdx) {
        st.standPageIdx = exactPageIdx;
        st.halfPreloadNextTop = false;
        mountStandCurrentView();
        return;
      }

      // 階段一：彈過上半頁中線（含提前拍數），自動將上半區預載做「下一頁上半部」
      if (!st.halfPreloadNextTop && hasNext && curP.botLines.length && lookAheadQ >= curP.midQ) {
        st.halfPreloadNextTop = true;
        mountStandCurrentView();
        return;
      }

      // 階段二：彈到本頁最尾（含提前拍數），正式翻入下一頁（下半區換成下一頁下半部，上半區保持已預載的下一頁上半部）
      if (hasNext && lookAheadQ >= curP.endQ) {
        st.standPageIdx = st.standPageIdx + 1;
        st.halfPreloadNextTop = false;
        mountStandCurrentView();
      }
    }
  }

  function openStandMode() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載音頻扒譜或撳「示範」），再開琴架全螢幕看譜！');
      return;
    }
    buildStandOverlay();
    buildTemplates();
    st.standOpen = true;
    const ov = $f('standOverlay');
    if (ov) {
      ov.hidden = false;
      ov.classList.remove('mode-scroll', 'mode-half', 'mode-page', 'mode-two');
      ov.classList.add('mode-' + st.navMode);
    }
    // 嘗試進入原生全螢幕（iPad Safari 如唔支援會無縫用滿版 fixed overlay）
    try {
      if (ov && ov.requestFullscreen && !document.fullscreenElement) {
        ov.requestFullscreen().catch(() => {});
      }
    } catch (e) {}

    updateListeningBtns();
    updateLedUI();
    updatePositionUI();
    setTimeout(renderStandScore, 40);
  }

  function closeStandMode() {
    st.standOpen = false;
    const ov = $f('standOverlay');
    if (ov) ov.hidden = true;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
    if (st.active) syncCursorAndScroll(true);
  }

  /* ==================== 8. 主頁自動翻頁控制列 UI ==================== */
  function buildControlBar() {
    if (barBuilt) return;
    const host = $f('followerBar');
    if (!host) return;
    barBuilt = true;

    host.innerHTML = `
      <div class="fl-row">
        <div class="fl-grp">
          <button type="button" class="fl-btn primary" id="flListenBtn" title="開啟 / 暫停 AI 聽聲自動追譜與翻頁">🎙 開始聽聲翻頁</button>
          <button type="button" class="fl-btn" id="flStandBtn" title="打開專為 iPad／手提電腦琴架設計的大字全螢幕無干擾看譜模式（支援半頁預載／整頁／簡譜）">🖥️ 琴架全螢幕看譜</button>
        </div>
        <div class="fl-grp">
          <label title="提早幾拍觸發翻頁／預載">提前翻頁
            <select id="flLookAhead">
              <option value="0">0 拍</option>
              <option value="1">提前 1 拍</option>
              <option value="2" selected>提前 2 拍</option>
              <option value="3">提前 3 拍</option>
              <option value="4">提前 4 拍</option>
            </select>
          </label>
          <label title="手動跳去指定小節重新對齊起點">對齊第 <input type="number" id="flAlignBar" min="1" value="1"> 小節</label>
          <button type="button" class="fl-btn" id="flAlignGo">📍 對齊</button>
          <button type="button" class="fl-btn" id="flResetBtn" title="重設游標返去第 1 小節">⏮ 重頭</button>
        </div>
        <div class="fl-grp">
          <label title="向右拉越靈敏，嘈雜環境可向左調低">收音靈敏度 <input type="range" id="flMicSens" min="15" max="95" value="52"></label>
          <label title="停手傾計或翻頁紙聲時自動暫停追蹤，開始彈琴即時恢復"><input type="checkbox" id="flSilLock" checked> 靜音鎖定</label>
          <label title="防止殘響或單粒錯音導致游標向後亂跳"><input type="checkbox" id="flReplayProt" checked> 防回跳保護</label>
        </div>
        <span style="flex:1"></span>
        <button type="button" class="fl-btn danger" id="flCloseBtn" title="關閉自動翻頁工具列">✕ 關閉</button>
      </div>

      <div class="fl-hud">
        <span class="fl-led paused" id="flLed"><i></i><span id="flLedTxt">待機（撳「🎙 開始聽聲翻頁」開始）</span></span>
        <span class="fl-meter" title="咪高峰即時音量電平"><i id="flMicLvl"></i></span>
        <span class="fl-pos" id="flPosTxt">第 1 小節 · 速度 100%</span>
        <span class="fl-chroma" id="flChromaTxt">—</span>
        <span class="fl-hint" id="flHintTxt">提示：直接喺五線譜撳任何一粒音，即可將追譜起點對齊到嗰一小節</span>
      </div>
    `;

    $f('flListenBtn').onclick = toggleListening;
    $f('flStandBtn').onclick = openStandMode;
    $f('flCloseBtn').onclick = close;
    $f('flResetBtn').onclick = () => alignToBar(1);
    $f('flAlignGo').onclick = () => alignToBar(+($f('flAlignBar') && $f('flAlignBar').value) || 1);
    $f('flAlignBar').onkeydown = e => { if (e.key === 'Enter') $f('flAlignGo').click(); };

    $f('flLookAhead').onchange = e => {
      st.lookAheadBeats = +e.target.value;
      if ($f('stLookAhead')) $f('stLookAhead').value = String(st.lookAheadBeats);
    };
    $f('flMicSens').oninput = e => { st.micSens = +e.target.value; };
    $f('flSilLock').onchange = e => { st.silenceLock = e.target.checked; };
    $f('flReplayProt').onchange = e => { st.replayProtect = e.target.checked; };
  }

  function updateListeningBtns() {
    const b1 = $f('flListenBtn');
    if (b1) {
      b1.classList.toggle('listening', st.listening);
      b1.classList.toggle('primary', !st.listening);
      b1.textContent = st.listening ? '❚❚ 暫停聽聲' : '🎙 開始聽聲翻頁';
    }
    const b2 = $f('stListenBtn');
    if (b2) {
      b2.classList.toggle('listening', st.listening);
      b2.classList.toggle('primary', !st.listening);
      b2.textContent = st.listening ? '❚❚ 暫停聽聲' : '🎙 開始聽聲翻頁';
    }
    const b3 = $f('stMiniListen');
    if (b3) {
      b3.classList.toggle('listening', st.listening);
      b3.classList.toggle('primary', !st.listening);
      b3.textContent = st.listening ? '❚❚' : '🎙';
    }
  }

  function updateMeterUI(pct) {
    const w = clamp(pct || 0, 0, 100) + '%';
    if ($f('flMicLvl')) $f('flMicLvl').style.width = w;
    if ($f('stMicLvl')) $f('stMicLvl').style.width = w;
    if ($f('stMiniMicLvl')) $f('stMiniMicLvl').style.width = w;
  }

  function updateLedUI() {
    const now = performance.now();
    const isMidiLive = st.listening && (now - st.lastMidiAt < 1200);
    let cls = 'paused', txt = '待機';
    if (st.listening) {
      if (isMidiLive) {
        cls = 'midi';
        txt = 'MIDI 零延遲追蹤中';
      } else if (st.isSilenceLocked) {
        cls = 'paused';
        txt = '🔇 靜音鎖定（暫停追蹤）';
      } else if (st.confidence >= 62) {
        cls = 'high';
        txt = `追譜高信心 (${st.confidence}%)`;
      } else if (st.confidence >= 38) {
        cls = 'mid';
        txt = `追譜中 (${st.confidence}%)`;
      } else {
        cls = 'low';
        txt = `尋找位置 (${st.confidence}%)`;
      }
    } else if (st.midiInputs.length) {
      txt = `待機 · MIDI 就緒 (${st.midiInputs[0]})`;
    }

    const setLed = (elId, txtId) => {
      const el = $f(elId);
      if (el) el.className = 'fl-led ' + cls;
      if (txtId && $f(txtId)) $f(txtId).textContent = txt;
    };
    setLed('flLed', 'flLedTxt');
    setLed('stLed', 'stLedTxt');
    const miniLed = $f('stMiniLed');
    if (miniLed) miniLed.className = 'fl-led ' + cls;
  }

  function updatePositionUI() {
    const barNum = st.curBar + 1;
    const spdPct = Math.round(st.tempoScale * 100);
    const posStr = `第 ${barNum}/${st.totalBars} 小節 · 估計速度 ${spdPct}%`;
    if ($f('flPosTxt')) $f('flPosTxt').textContent = posStr;
    if ($f('stPosLabel')) $f('stPosLabel').textContent = posStr;
    if ($f('stMiniPos')) $f('stMiniPos').textContent = `第 ${barNum} 小節`;
    if ($f('flAlignBar') && document.activeElement !== $f('flAlignBar')) {
      $f('flAlignBar').max = st.totalBars;
      $f('flAlignBar').value = barNum;
    }
    if ($f('flChromaTxt')) {
      $f('flChromaTxt').textContent = st.detectedPcs.length ? ('偵測：' + st.detectedPcs.join(' ')) : '—';
    }
    updateLedUI();
  }

  function setDiagHint(msg) {
    if ($f('flHintTxt')) $f('flHintTxt').textContent = msg;
    if ($f('stFootHint')) $f('stFootHint').textContent = msg;
  }

  /* ==================== 9. 生命週期與主編輯器接駁 ==================== */
  function open() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載音頻扒譜或撳「示範」），再開啟自動翻頁！');
      return;
    }
    buildControlBar();
    if (window.Practice && Practice.active) Practice.close();
    if ((typeof S !== 'undefined' && S) && S.editing && typeof Ed !== 'undefined') Ed.stop();
    if ((typeof S !== 'undefined' && S) && S.playing && typeof pause === 'function') pause();

    st.active = true;
    document.body.classList.add('following');
    if ($f('followerBar')) $f('followerBar').hidden = false;
    if ($f('btnFollower')) $f('btnFollower').classList.add('on');

    buildTemplates(true);
    initMIDI();
    updateListeningBtns();
    updatePositionUI();
    syncCursorAndScroll(true);
    setTimeout(() => { try { if (typeof sizeCanvas === 'function') sizeCanvas(); } catch (e) {} }, 60);
  }

  function close() {
    stopListening();
    if (st.standOpen) closeStandMode();
    st.active = false;
    document.body.classList.remove('following');
    if ($f('followerBar')) $f('followerBar').hidden = true;
    if ($f('btnFollower')) $f('btnFollower').classList.remove('on');
    if (st.mainCursorEl) st.mainCursorEl.style.display = 'none';
    setTimeout(() => { try { if (typeof sizeCanvas === 'function') sizeCanvas(); } catch (e) {} }, 60);
  }

  function toggle() {
    st.active ? close() : open();
  }

  function onScoreClick(el) {
    if (!st.active || (typeof S === 'undefined' || !S || !S.arr) || !S.abcMap) return false;
    const sc = el && el.startChar;
    if (sc == null) return false;
    const m = S.abcMap.find(x => sc < x.e && el.endChar > x.s);
    if (!m) return false;
    alignToBar(m.bar + 1);
    return true;
  }

  function onScoreRender() {
    if (!st.active && !st.standOpen) return;
    buildTemplates(true);
    if (st.standOpen) renderStandScore();
    else syncCursorAndScroll(false);
  }

  function bindTopButtons() {
    const bFl = $f('btnFollower');
    if (bFl) bFl.onclick = toggle;
    const bSt = $f('btnStandMode');
    if (bSt) bSt.onclick = openStandMode;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTopButtons);
  } else {
    bindTopButtons();
  }

  return {
    get active() { return st.active; },
    get listening() { return st.listening; },
    get standOpen() { return st.standOpen; },
    open,
    close,
    toggle,
    startListening,
    stopListening,
    openStandMode,
    closeStandMode,
    alignToBar,
    onScoreClick,
    onScoreRender,
    setPaperTheme(th) { if (st._syncStandTheme) st._syncStandTheme(th); else st.paperTheme = th; },
    computeHalfSplit,
    // 供單元測試與診斷讀取內部狀態
    _debug: {
      buildTemplates,
      stepHMM,
      resetBeliefAt,
      getState: () => ({
        curState: st.curState,
        curBar: st.curBar,
        tempoScale: st.tempoScale,
        confidence: st.confidence,
        isSilenceLocked: st.isSilenceLocked,
        templatesCount: st.templates.length
      })
    }
  };
})();
