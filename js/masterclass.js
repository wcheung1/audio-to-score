/* ==================== v31 大師錄音逐小節對齊 & AI 演奏修音美化 (js/masterclass.js) ====================
   獨立模組，完全相容 v30 全部功能（簡譜、陪練、評測、自動翻頁、琴架模式、遊戲模式）：
   A. 大師課模式（Masterclass Mode）：
      - 計算樂譜合成特徵與真實原曲／演奏家錄音特徵之 DTW（動態時間規整）對齊路徑
      - 建立 S.alignMap（每小節、每拍對應原曲真實秒數），支援寫入 MusicXML music-editor-settings 永久保留
      - 在「原曲」播放模式撳樂譜任何一小節即刻由原曲最精準秒數開始播，紅線緊貼演奏家真實 Rubato 速度行
      - 雙層 Canvas「速度／力度對比曲線圖」，點擊任意小節即時試聽，並標示演奏家刻意放慢／漸強亮點
      - 同時支援匯入本機 Python tools/audio_pro.py 產出之高精度對齊 JSON
   B. AI 演奏修音與音質美化：
      - MIDI 演奏無損修音（純瀏覽器即時）：錯音自動修復強度、節奏微調拉正 (0–100%)、力度平滑＋音樂廳空間殘響
      - 支援讀取陪練演奏紀錄、AI 原始轉錄、上載 MIDI，或即場錄一段演奏；A/B 即時試聽對比＋一鍵匯出 MP3 / WAV / MIDI
      - 真實音頻錄音美化：純瀏覽器即時降噪／暖聲 EQ／音樂廳殘響／響度標準化＋A/B 試聽匯出，並對接 tools/audio_pro.py
   ====================================================================================================== */
window.Masterclass = (() => {
  const DYN_VEL = { pp: 32, p: 48, mp: 64, mf: 80, f: 96, ff: 112 };

  const st = {
    uiBuilt: false,
    activeTab: 'align',     // 'align' | 'polish' | 'audiofix'

    // 大師對齊狀態
    alignFile: null,
    alignBusy: false,

    // MIDI 無損修音狀態
    polishRawNotes: [],     // [{pitch, t, dur, vel, hand}]
    polishFixedNotes: [],
    polishStats: { pitchFixed: 0, ghostRemoved: 0, rhythmAdjusted: 0, velSmoothed: 0 },
    polishPitchStr: 75,     // 0..100
    polishRhythmStr: 65,    // 0..100
    polishToneStr: 60,      // 0..100 (力度平滑 + Reverb + Warm EQ)
    polishUploadedNotes: null,
    polishUploadedName: '',
    polishRecNotes: [],
    polishRecording: false,
    polishRecStart: 0,
    polishRecActive: new Map(),
    polishRecMidiAcc: null,
    polishRecMidiBound: new WeakSet(),
    polishPlayTimers: [],
    polishAudNodes: [],

    // 真實錄音美化（瀏覽器端）
    afFile: null,
    afOrigBuf: null,
    afFixBuf: null,
    afOrigUrl: '',
    afFixUrl: '',
    afAudioEl: null,
    afNoise: 45,
    afWarm: 55,
    afReverb: 38,
    afNorm: true,
    afBusy: false
  };

  const $m = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  function percentile(arr, p) {
    if (!arr || !arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const idx = clamp((s.length - 1) * p, 0, s.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  function median(arr) {
    return percentile(arr, 0.5);
  }

  function fmtSec(sec) {
    sec = Math.max(0, sec || 0);
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const d = Math.floor((sec - Math.floor(sec)) * 10);
    return `${m}:${String(s).padStart(2, '0')}.${d}`;
  }

  /* ==================== 1. S.alignMap 時間 ↔ 拍點雙向映射 ==================== */
  function hasAlignMap() {
    return !!((typeof S !== 'undefined' && S) && S.alignMap && Array.isArray(S.alignMap.beats) && S.alignMap.beats.length >= 2);
  }

  function timeOfQ(q) {
    if (!hasAlignMap()) {
      return ((typeof S !== 'undefined' && S) && S.an && S.an.tOf) ? S.an.tOf(q) : (q * 60 / (((typeof S !== 'undefined' && S) && S.arr && S.arr.bpm) || 100));
    }
    const bs = S.alignMap.beats;
    const last = bs.length - 1;
    if (q <= 0) {
      const spq0 = Math.max(0.05, bs[1] - bs[0]);
      return Math.max(0, bs[0] + q * spq0);
    }
    if (q >= last) {
      const spq1 = Math.max(0.05, bs[last] - bs[last - 1]);
      return bs[last] + (q - last) * spq1;
    }
    const i = Math.floor(q);
    const frac = q - i;
    return bs[i] + (bs[i + 1] - bs[i]) * frac;
  }

  function qOfTime(t) {
    if (!hasAlignMap()) {
      return ((typeof S !== 'undefined' && S) && S.an && S.an.qOf) ? S.an.qOf(t) : (t * (((typeof S !== 'undefined' && S) && S.arr && S.arr.bpm) || 100) / 60);
    }
    const bs = S.alignMap.beats;
    const last = bs.length - 1;
    if (t <= bs[0]) {
      const spq0 = Math.max(0.05, bs[1] - bs[0]);
      return Math.max(0, (t - bs[0]) / spq0);
    }
    if (t >= bs[last]) {
      const spq1 = Math.max(0.05, bs[last] - bs[last - 1]);
      return last + (t - bs[last]) / spq1;
    }
    let lo = 0, hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (bs[mid] <= t) lo = mid;
      else hi = mid;
    }
    const span = Math.max(1e-4, bs[hi] - bs[lo]);
    return lo + clamp((t - bs[lo]) / span, 0, 1);
  }

  function syncTopButtonState() {
    const b = $m('btnMasterclass');
    if (!b) return;
    const ok = hasAlignMap();
    b.classList.toggle('aligned', ok);
    b.textContent = ok ? '🎻 已對齊原曲' : '🎻 精準對齊原曲';
  }

  /* ==================== 2. 瀏覽器端高速 FFT + Chroma/Onset DTW 對齊 ==================== */
  function fftRadix2(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenRe = Math.cos(ang), wlenIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wRe = 1, wIm = 0;
        const half = len >> 1;
        for (let j = 0; j < half; j++) {
          const uRe = re[i + j], uIm = im[i + j];
          const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
          const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
          re[i + j] = uRe + vRe;
          im[i + j] = uIm + vIm;
          re[i + j + half] = uRe - vRe;
          im[i + j + half] = uIm - vIm;
          const nRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nRe;
        }
      }
    }
  }

  function resampleMono(audioBuffer, targetSr) {
    const srcSr = audioBuffer.sampleRate;
    const len = audioBuffer.length;
    const ch = audioBuffer.numberOfChannels;
    const mono = new Float32Array(len);
    for (let c = 0; c < ch; c++) {
      const d = audioBuffer.getChannelData(c);
      const g = 1 / ch;
      for (let i = 0; i < len; i++) mono[i] += d[i] * g;
    }
    if (Math.abs(srcSr - targetSr) < 10) return { data: mono, sr: srcSr };
    const ratio = srcSr / targetSr;
    const outLen = Math.max(1, Math.floor(len / ratio));
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = mono[idx] || 0;
      const b = mono[Math.min(len - 1, idx + 1)] || a;
      out[i] = a + (b - a) * frac;
    }
    return { data: out, sr: targetSr };
  }

  async function extractRecordingFeatures(audioBuffer, onProg) {
    const targetSr = 11025;
    const { data, sr } = resampleMono(audioBuffer, targetSr);
    const N = 2048;
    const hop = 441; // 25.0 fps (40ms per frame)
    const nFrames = Math.max(1, Math.floor((data.length - N) / hop) + 1);
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));

    const binHz = sr / N;
    const maxBin = (N >> 1) - 1;
    const midiBins = [];
    for (let m = 24; m <= 104; m++) {
      const f0 = 440 * Math.pow(2, (m - 69) / 12);
      const b1 = Math.round(f0 / binHz);
      const b2 = Math.round((f0 * 2) / binHz);
      midiBins.push([b1 >= 1 && b1 <= maxBin ? b1 : -1, b2 >= 1 && b2 <= maxBin ? b2 : -1, m % 12]);
    }

    const chroma = new Array(nFrames);
    const rms = new Float32Array(nFrames);
    const flux = new Float32Array(nFrames);
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    let prevMag = new Float32Array(maxBin + 1);

    for (let f = 0; f < nFrames; f++) {
      if (f % 90 === 0) {
        if (onProg) onProg(0.1 + 0.4 * (f / nFrames), `分析原曲錄音聲學特徵… ${Math.round((f / nFrames) * 100)}%`);
        await new Promise(r => setTimeout(r, 0));
      }
      const off = f * hop;
      let sumSq = 0;
      for (let i = 0; i < N; i++) {
        const s = data[off + i] || 0;
        sumSq += s * s;
        re[i] = s * hann[i];
        im[i] = 0;
      }
      rms[f] = Math.sqrt(sumSq / N);
      fftRadix2(re, im);

      const mag = new Float32Array(maxBin + 1);
      let flx = 0;
      for (let b = 1; b <= maxBin; b++) {
        const v = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
        const lv = Math.log1p(v * 6);
        mag[b] = lv;
        if (lv > prevMag[b]) flx += (lv - prevMag[b]);
      }
      flux[f] = flx;
      prevMag = mag;

      const chr = new Float32Array(12);
      for (let k = 0; k < midiBins.length; k++) {
        const [b1, b2, pc] = midiBins[k];
        if (b1 < 0) continue;
        const e1 = Math.max(mag[b1], mag[Math.max(1, b1 - 1)] * 0.7, mag[Math.min(maxBin, b1 + 1)] * 0.7);
        const e2 = b2 > 0 ? mag[b2] : 0;
        chr[pc] += e1 + Math.min(e1, e2) * 0.35;
      }
      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chr[c] * chr[c];
      norm = Math.sqrt(norm) || 1;
      for (let c = 0; c < 12; c++) chr[c] /= norm;
      chroma[f] = chr;
    }

    // 偵測有效演奏起訖點（跳過開頭幾秒掌聲／靜音與結尾尾音）
    const p96 = percentile(Array.from(rms), 0.96) || 1e-4;
    const silThr = Math.max(p96 * 0.055, 0.002);
    let fStart = 0, fEnd = nFrames - 1;
    while (fStart < nFrames - 8 && rms[fStart] < silThr) fStart++;
    while (fEnd > fStart + 8 && rms[fEnd] < silThr) fEnd--;
    fStart = Math.max(0, fStart - 2);
    fEnd = Math.min(nFrames - 1, fEnd + 3);

    const fluxP95 = percentile(Array.from(flux), 0.95) || 1;
    const fluxNorm = new Float32Array(fEnd - fStart + 1);
    for (let i = 0; i < fluxNorm.length; i++) fluxNorm[i] = clamp(flux[fStart + i] / fluxP95, 0, 1.5);

    return {
      fps: sr / hop,
      dtFrame: hop / sr,
      tOffset: fStart * (hop / sr),
      duration: audioBuffer.duration,
      chroma: chroma.slice(fStart, fEnd + 1),
      rms: rms.slice(fStart, fEnd + 1),
      flux: fluxNorm,
      peakRms: p96
    };
  }

  function synthesizeScoreFeatures(fps) {
    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    const totalQ = totalBars * B;
    const spq = 60 / (V.bpm || 100);
    const durSec = Math.max(0.5, totalQ * spq);
    const nFrames = Math.max(8, Math.ceil(durSec * fps));

    const chroma = Array.from({ length: nFrames }, () => new Float32Array(12));
    const onset = new Float32Array(nFrames);

    const allNotes = (V.rh || []).concat(V.lh || []);
    const activeParts = (V.parts || []).filter(p => !p.hidden && !p.drum);
    if (!allNotes.length && activeParts.length) {
      for (const p of activeParts) allNotes.push(...(p.notes || []));
    }

    for (const n of allNotes) {
      const fA = clamp(Math.floor((n.s / 4) * spq * fps), 0, nFrames - 1);
      const fB = clamp(Math.ceil(Math.max(n.e / 4, n.s / 4 + 0.15) * spq * fps), fA + 1, nFrames);
      const pc = ((n.pitch % 12) + 12) % 12;
      const pc5 = (pc + 7) % 12;
      const w = (n.vel || 76) / 100;
      onset[fA] += w;
      if (fA + 1 < nFrames) onset[fA + 1] += w * 0.4;
      for (let f = fA; f < fB; f++) {
        const decay = Math.exp(-((f - fA) / (fps * 1.45)));
        chroma[f][pc] += w * (0.38 + 0.62 * decay);
        chroma[f][pc5] += w * 0.12 * decay;
      }
    }

    const onP95 = percentile(Array.from(onset), 0.95) || 1;
    for (let f = 0; f < nFrames; f++) {
      onset[f] = clamp(onset[f] / onP95, 0, 1.5);
      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chroma[f][c] * chroma[f][c];
      norm = Math.sqrt(norm);
      if (norm > 1e-6) {
        for (let c = 0; c < 12; c++) chroma[f][c] /= norm;
      }
    }

    // 樂譜每小節預期力度（0..100）
    const scoreDyn = new Array(totalBars).fill(60);
    let curV = 76;
    for (let b = 0; b < totalBars; b++) {
      const dm = V.dyn && V.dyn[b];
      if (dm && DYN_VEL[dm]) curV = DYN_VEL[dm];
      const barNs = allNotes.filter(n => Math.floor((n.s / 4) / B) === b);
      const avgV = barNs.length ? barNs.reduce((s, x) => s + (x.vel || curV), 0) / barNs.length : curV;
      scoreDyn[b] = clamp(Math.round(((avgV - 20) / 100) * 100), 10, 100);
    }

    return { chroma, onset, nFrames, spq, fps, B, totalBars, totalQ, scoreBpm: V.bpm || 100, scoreDyn };
  }

  async function computeAlignmentDTW(file, onProg) {
    if ((typeof S === 'undefined' || !S || !S.arr)) throw new Error('請先打開一份目標樂譜');
    if (onProg) onProg(0.05, '解碼真實錄音檔案…');
    const ab = await decodeAny(file);
    const rec = await extractRecordingFeatures(ab, onProg);
    const ref = synthesizeScoreFeatures(rec.fps);

    // 降採樣至最多 ~1100 格做高速帶狀 DTW（即使 5 分鐘大曲亦可 1 秒內算完）
    const step = Math.max(1, Math.ceil(Math.max(ref.nFrames, rec.chroma.length) / 1050));
    const A = [], Aon = [], B = [], Bon = [];
    for (let i = 0; i < ref.nFrames; i += step) { A.push(ref.chroma[i]); Aon.push(ref.onset[i]); }
    for (let j = 0; j < rec.chroma.length; j += step) { B.push(rec.chroma[j]); Bon.push(rec.flux[j]); }

    const n = A.length, m = B.length;
    const band = Math.max(36, Math.round(Math.max(n, m) * 0.36));
    const INF = 1e12;
    const dp = new Float32Array(n * m).fill(INF);
    const bp = new Uint8Array(n * m); // 1=diag, 2=up(ref), 3=left(rec)

    const dist = (i, j) => {
      const u = A[i], v = B[j];
      let dot = 0, su = 0, sv = 0;
      for (let c = 0; c < 12; c++) { dot += u[c] * v[c]; su += u[c]; sv += v[c]; }
      let dChr;
      if (su < 1e-5 && sv < 1e-5) dChr = 0.14;
      else if (su < 1e-5 || sv < 1e-5) dChr = 0.65;
      else dChr = 1 - clamp(dot, 0, 1);
      const dOn = Math.abs(Aon[i] - Bon[j]) * 0.16;
      return dChr + dOn;
    };

    dp[0] = dist(0, 0);
    for (let i = 0; i < n; i++) {
      if (i % 60 === 0) {
        if (onProg) onProg(0.52 + 0.36 * (i / n), `計算 DTW 逐小節對齊路徑（追蹤 Rubato）… ${Math.round((i / n) * 100)}%`);
        await new Promise(r => setTimeout(r, 0));
      }
      const center = Math.round((i / Math.max(1, n - 1)) * (m - 1));
      const jMin = Math.max(0, center - band);
      const jMax = Math.min(m - 1, center + band);
      for (let j = jMin; j <= jMax; j++) {
        if (i === 0 && j === 0) continue;
        const d = dist(i, j);
        const idx = i * m + j;
        let best = INF, dir = 1;
        if (i > 0 && j > 0) {
          const v = dp[(i - 1) * m + (j - 1)] + d;
          if (v < best) { best = v; dir = 1; }
        }
        if (i > 0) {
          const v = dp[(i - 1) * m + j] + d * 1.14;
          if (v < best) { best = v; dir = 2; }
        }
        if (j > 0) {
          const v = dp[i * m + (j - 1)] + d * 1.14;
          if (v < best) { best = v; dir = 3; }
        }
        dp[idx] = best;
        bp[idx] = dir;
      }
    }

    // 回溯最佳對齊路徑
    const path = [];
    let i = n - 1, j = m - 1;
    while (i > 0 || j > 0) {
      path.push([i * step, j * step]);
      const dir = bp[i * m + j];
      if (dir === 1 && i > 0 && j > 0) { i--; j--; }
      else if (dir === 2 && i > 0) { i--; }
      else if (j > 0) { j--; }
      else break;
    }
    path.push([0, 0]);
    path.reverse();

    if (onProg) onProg(0.92, '生成逐拍與逐小節對照表、速度與力度曲線…');
    await new Promise(r => setTimeout(r, 0));

    // 映射每一拍 q = 0..totalQ 到真實錄音秒數
    const mapRefFrameToSec = rf => {
      let lo = 0, hi = path.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (path[mid][0] <= rf) lo = mid;
        else hi = mid;
      }
      const [r0, c0] = path[lo];
      const [r1, c1] = path[hi];
      const cf = r1 > r0 ? c0 + (c1 - c0) * clamp((rf - r0) / (r1 - r0), 0, 1) : c0;
      return rec.tOffset + cf * rec.dtFrame;
    };

    const beats = [];
    for (let q = 0; q <= ref.totalQ; q++) {
      const rf = clamp(q * ref.spq * ref.fps, 0, ref.nFrames - 1);
      beats.push(Number(mapRefFrameToSec(rf).toFixed(3)));
    }
    // 確保嚴格單調遞增（微平滑防零間隔）
    for (let q = 1; q < beats.length; q++) {
      if (beats[q] <= beats[q - 1] + 0.04) beats[q] = Number((beats[q - 1] + 0.04).toFixed(3));
    }

    const bars = [];
    const barBpm = [];
    const barDyn = [];
    const rmsP10 = Math.max(1e-5, percentile(Array.from(rec.rms), 0.10));
    const rmsP96 = Math.max(rmsP10 * 1.5, rec.peakRms);

    for (let b = 0; b <= ref.totalBars; b++) {
      const qIdx = Math.min(beats.length - 1, b * ref.B);
      bars.push(beats[qIdx]);
    }
    for (let b = 0; b < ref.totalBars; b++) {
      const tA = bars[b], tB = bars[b + 1];
      const dt = Math.max(0.25, tB - tA);
      const localBpm = clamp(Math.round((ref.B * 60) / dt), 28, 240);
      barBpm.push(localBpm);

      const fA = clamp(Math.floor((tA - rec.tOffset) / rec.dtFrame), 0, rec.rms.length - 1);
      const fB = clamp(Math.ceil((tB - rec.tOffset) / rec.dtFrame), fA + 1, rec.rms.length);
      let sRms = 0;
      for (let f = fA; f < fB; f++) sRms += rec.rms[f];
      const avgR = sRms / Math.max(1, fB - fA);
      const db = 20 * Math.log10(Math.max(1e-5, avgR) / rmsP96); // <= 0 dB
      barDyn.push(clamp(Math.round(96 + db * 2.4), 8, 100));
    }

    if (onProg) onProg(1.0, '對齊完成！');

    return {
      version: 1,
      audioName: file.name,
      duration: Number(ab.duration.toFixed(2)),
      B: ref.B,
      totalBars: ref.totalBars,
      scoreBpm: ref.scoreBpm,
      medianBpm: Math.round(median(barBpm)),
      beats,
      bars,
      barBpm,
      barDyn,
      scoreDyn: ref.scoreDyn,
      source: 'browser-dtw',
      ts: Date.now()
    };
  }

  async function attachAudioFileToPlayer(file) {
    if (!file) return;
    let playable = file;
    if (typeof ensurePlayable === 'function') {
      try { playable = await ensurePlayable(file); } catch (e) {}
    }
    S.audioFile = playable;
    if (typeof audioEl !== 'undefined' && audioEl) {
      if (audioEl.src) try { URL.revokeObjectURL(audioEl.src); } catch (e) {}
      audioEl.src = URL.createObjectURL(playable);
    }
    const audioBtn = document.querySelector('#modeSeg [data-mode="audio"]');
    if (audioBtn) audioBtn.disabled = false;
  }

  /* ==================== 3. 速度 / 力度對比曲線圖 Canvas ==================== */
  function setupCanvas(canvas, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.floor(canvas.clientWidth || 440));
    const h = cssH || 185;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function renderAlignCharts() {
    const am = (typeof S !== 'undefined' && S) && S.alignMap;
    const tCanvas = $m('mcTempoCanvas');
    const dCanvas = $m('mcDynCanvas');
    const insHost = $m('mcInsights');
    const statHost = $m('mcAlignStats');
    const badge = $m('mcAlignStatusBadge');

    if (!am || !am.barBpm || !am.barBpm.length) {
      if (badge) { badge.className = 'mc-badge'; badge.textContent = '未對齊'; }
      if (statHost) statHost.innerHTML = '<span>上載真實原曲或名家演奏錄音後按「開始精準對齊」，即可生成每小節精準時間表與 Rubato 速度／力度對比圖。</span>';
      if (insHost) insHost.innerHTML = '';
      if ($m('mcExportAlignBtn')) $m('mcExportAlignBtn').disabled = true;
      if ($m('mcClearAlignBtn')) $m('mcClearAlignBtn').disabled = true;
      if ($m('mcPlayAudioBtn')) $m('mcPlayAudioBtn').disabled = true;
      [tCanvas, dCanvas].forEach(c => {
        if (!c) return;
        const { ctx, w, h } = setupCanvas(c, 185);
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#64748b';
        ctx.font = '12.5px -apple-system,BlinkMacSystemFont,"PingFang HK",sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('完成對齊後將在此顯示逐小節對比曲線', w / 2, h / 2);
      });
      return;
    }

    if (badge) { badge.className = 'mc-badge gold'; badge.textContent = `✓ 已對齊 ${am.totalBars} 小節（${am.source === 'python-pro' ? 'Python 深度版' : '瀏覽器 DTW'}）`; }
    if ($m('mcExportAlignBtn')) $m('mcExportAlignBtn').disabled = false;
    if ($m('mcClearAlignBtn')) $m('mcClearAlignBtn').disabled = false;
    if ($m('mcPlayAudioBtn')) $m('mcPlayAudioBtn').disabled = !(audioEl && audioEl.getAttribute('src'));

    const medBpm = am.medianBpm || Math.round(median(am.barBpm));
    const minBpm = Math.min(...am.barBpm);
    const maxBpm = Math.max(...am.barBpm);
    if (statHost) {
      statHost.innerHTML = `
        <span>錄音：<b>${esc(am.audioName || '原曲')}</b>（${fmtSec(am.duration)}）</span>
        <span>樂譜 BPM：<b>${am.scoreBpm}</b></span>
        <span>演奏家平均 BPM：<b>${medBpm}</b>（範圍 ${minBpm}–${maxBpm}）</span>
        <span>💡 已自動同步「原曲」播放與 MusicXML 儲存</span>
      `;
    }

    // 繪製速度對比曲線（左圖）
    if (tCanvas) {
      const { ctx, w, h } = setupCanvas(tCanvas, 185);
      ctx.clearRect(0, 0, w, h);
      const padL = 36, padR = 14, padT = 18, padB = 26;
      const pw = w - padL - padR, ph = h - padT - padB;
      const n = am.barBpm.length;
      const loV = Math.max(25, Math.floor(Math.min(minBpm, am.scoreBpm) * 0.82));
      const hiV = Math.min(240, Math.ceil(Math.max(maxBpm, am.scoreBpm) * 1.15));
      const yOf = v => padT + ph * (1 - clamp((v - loV) / Math.max(10, hiV - loV), 0, 1));
      const xOf = idx => n === 1 ? padL + pw / 2 : padL + (idx / (n - 1)) * pw;

      // Y 軸網格
      ctx.font = '10.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 3; g++) {
        const val = Math.round(loV + ((hiV - loV) * g) / 3);
        const y = yOf(val);
        ctx.strokeStyle = 'rgba(148,163,184,0.14)';
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = '#7f93a8';
        ctx.fillText(String(val), padL - 6, y);
      }

      // 樂譜參考速度虛線
      const yRef = yOf(am.scoreBpm);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(148,163,184,0.55)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(padL, yRef); ctx.lineTo(w - padR, yRef); ctx.stroke();
      ctx.restore();

      // 演奏家真實 Rubato 曲線
      ctx.beginPath();
      am.barBpm.forEach((v, idx) => idx === 0 ? ctx.moveTo(xOf(idx), yOf(v)) : ctx.lineTo(xOf(idx), yOf(v)));
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // 顯著放慢（橙）與加快（青）節點
      const stepLbl = Math.max(1, Math.ceil(n / 8));
      am.barBpm.forEach((v, idx) => {
        const x = xOf(idx), y = yOf(v);
        const slow = v < medBpm * 0.87;
        const fast = v > medBpm * 1.13;
        if (slow || fast || n <= 24) {
          ctx.beginPath();
          ctx.arc(x, y, slow || fast ? 4 : 2.5, 0, Math.PI * 2);
          ctx.fillStyle = slow ? '#f59e0b' : fast ? '#34d399' : '#38bdf8';
          ctx.fill();
        }
        if (idx % stepLbl === 0 || idx === n - 1) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#7f93a8';
          ctx.fillText('m' + (idx + 1), x, padT + ph + 7);
        }
      });

      tCanvas.onclick = ev => {
        const r = tCanvas.getBoundingClientRect();
        const frac = clamp((ev.clientX - r.left - padL) / Math.max(1, pw), 0, 1);
        const barIdx = clamp(Math.round(frac * (n - 1)), 0, n - 1);
        auditionAlignedBar(barIdx);
      };
    }

    // 繪製力度對比曲線（右圖）
    if (dCanvas) {
      const { ctx, w, h } = setupCanvas(dCanvas, 185);
      ctx.clearRect(0, 0, w, h);
      const padL = 36, padR = 14, padT = 18, padB = 26;
      const pw = w - padL - padR, ph = h - padT - padB;
      const n = am.barDyn.length;
      const yOf = v => padT + ph * (1 - clamp(v / 100, 0, 1));
      const xOf = idx => n === 1 ? padL + pw / 2 : padL + (idx / (n - 1)) * pw;

      ctx.font = '10.5px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const [v, lbl] of [[20, 'p'], [55, 'mf'], [88, 'f']]) {
        const y = yOf(v);
        ctx.strokeStyle = 'rgba(148,163,184,0.14)';
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
        ctx.fillStyle = '#7f93a8';
        ctx.fillText(lbl, padL - 6, y);
      }

      // 樂譜預期力度線（綠虛線）
      if (am.scoreDyn && am.scoreDyn.length === n) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        am.scoreDyn.forEach((v, idx) => idx === 0 ? ctx.moveTo(xOf(idx), yOf(v)) : ctx.lineTo(xOf(idx), yOf(v)));
        ctx.strokeStyle = 'rgba(52,211,153,0.65)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // 演奏家真實音量曲線（金色填充＋折線）
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
      grad.addColorStop(0, 'rgba(251,191,36,0.34)');
      grad.addColorStop(1, 'rgba(251,191,36,0.02)');
      ctx.beginPath();
      ctx.moveTo(xOf(0), padT + ph);
      am.barDyn.forEach((v, idx) => ctx.lineTo(xOf(idx), yOf(v)));
      ctx.lineTo(xOf(n - 1), padT + ph);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      am.barDyn.forEach((v, idx) => idx === 0 ? ctx.moveTo(xOf(idx), yOf(v)) : ctx.lineTo(xOf(idx), yOf(v)));
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const stepLbl = Math.max(1, Math.ceil(n / 8));
      am.barDyn.forEach((v, idx) => {
        if (idx % stepLbl === 0 || idx === n - 1) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = '#7f93a8';
          ctx.fillText('m' + (idx + 1), xOf(idx), padT + ph + 7);
        }
      });

      dCanvas.onclick = ev => {
        const r = dCanvas.getBoundingClientRect();
        const frac = clamp((ev.clientX - r.left - padL) / Math.max(1, pw), 0, 1);
        const barIdx = clamp(Math.round(frac * (n - 1)), 0, n - 1);
        auditionAlignedBar(barIdx);
      };
    }

    // 提煉演奏家表現力亮點（刻意放慢 Rubato、最強高潮、最輕弱奏）
    if (insHost) {
      const pills = [];
      const slowest = am.barBpm.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v).slice(0, 2);
      for (const s of slowest) {
        if (s.v < medBpm * 0.90) {
          const pct = Math.round(((s.v - medBpm) / medBpm) * 100);
          pills.push({ bar: s.i, text: `🐢 第 ${s.i + 1} 小節刻意放慢至 ${s.v} BPM（${pct}% Rubato）` });
        }
      }
      // 搵出最明顯漸強小節
      let bestCresc = { bar: -1, diff: 12 };
      for (let i = 1; i < am.barDyn.length; i++) {
        const diff = am.barDyn[i] - am.barDyn[i - 1];
        if (diff > bestCresc.diff) bestCresc = { bar: i, diff };
      }
      if (bestCresc.bar >= 0) {
        pills.push({ bar: bestCresc.bar, text: `📈 第 ${bestCresc.bar}→${bestCresc.bar + 1} 小節明顯漸強（+${bestCresc.diff}% 音量）` });
      }
      const peakBar = am.barDyn.reduce((bi, v, i, arr) => v > arr[bi] ? i : bi, 0);
      pills.push({ bar: peakBar, text: `🔥 第 ${peakBar + 1} 小節全曲音量高潮（點擊由 ${fmtSec(am.bars[peakBar])} 試聽）` });

      insHost.innerHTML = pills.map(p => `<button type="button" class="mc-insight-pill" data-bar="${p.bar}">${esc(p.text)}</button>`).join('');
      insHost.querySelectorAll('.mc-insight-pill').forEach(btn => {
        btn.onclick = () => auditionAlignedBar(+btn.dataset.bar);
      });
    }
  }

  function auditionAlignedBar(barIdx) {
    if (!hasAlignMap()) return;
    if (!audioEl || !audioEl.getAttribute('src')) {
      alert('請先上載對應嘅原曲音頻檔，即可點小節精準播放！');
      return;
    }
    const q = barIdx * (S.alignMap.B || S.arr.B || 4);
    if (typeof setMode === 'function' && S.mode !== 'audio') setMode('audio', true);
    if (typeof seekQ === 'function') seekQ(q);
    if (typeof play === 'function') play();
    close();
  }

  /* ==================== 4. 功能 B-1：MIDI 演奏無損修音引擎（純瀏覽器） ==================== */
  function collectScoreTargetNotes() {
    if ((typeof S === 'undefined' || !S || !S.arr)) return [];
    const spq = 60 / (S.arr.bpm || 100);
    const out = [];
    const add = (list, h) => {
      for (const n of (list || [])) {
        out.push({
          pitch: n.pitch,
          t: (n.s / 4) * spq,
          dur: Math.max(0.1, ((n.e - n.s) / 4) * spq),
          vel: clamp((n.vel || 76) / 127, 0.25, 0.95),
          hand: h
        });
      }
    };
    add(S.arr.rh, 'RH');
    add(S.arr.lh, 'LH');
    if (!out.length && S.arr.parts) {
      const fp = S.arr.parts.find(p => !p.hidden && !p.drum && p.notes && p.notes.length);
      if (fp) add(fp.notes, 'RH');
    }
    out.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
    return out;
  }

  function loadPolishSource(srcKind) {
    let notes = [];
    if (srcKind === 'practice' && window.Practice && typeof Practice.getSessionData === 'function') {
      const sess = Practice.getSessionData();
      const evs = (sess.events || []).filter(e => e.played != null && !e.miss);
      if (evs.length) {
        const t0 = evs[0].t;
        notes = evs.map(e => ({
          pitch: e.played,
          t: Math.max(0, (e.t - t0) / 1000),
          dur: 0.42,
          vel: clamp(e.vel != null ? (e.vel <= 1.05 ? e.vel : e.vel / 127) : 0.72, 0.18, 1.0),
          hand: e.hand || (e.played >= 60 ? 'RH' : 'LH')
        }));
      }
    } else if (srcKind === 'recorded' && st.polishRecNotes.length) {
      notes = st.polishRecNotes.map(n => ({ ...n }));
    } else if (srcKind === 'uploaded' && st.polishUploadedNotes && st.polishUploadedNotes.length) {
      notes = st.polishUploadedNotes.map(n => ({ ...n }));
    } else if (srcKind === 'raw' && (typeof S !== 'undefined' && S) && S.raw && S.raw.length) {
      const t0 = Math.min(...S.raw.map(n => n.start));
      notes = S.raw.map(n => ({
        pitch: n.pitch,
        t: Math.max(0, n.start - t0),
        dur: Math.max(0.08, n.end - n.start),
        vel: clamp((n.velocity || 76) / 127, 0.18, 1.0),
        hand: n.pitch >= 60 ? 'RH' : 'LH'
      }));
    }

    notes.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
    st.polishRawNotes = notes;
    recomputePolishedMidi();
  }

  function recomputePolishedMidi() {
    const raw = st.polishRawNotes;
    if (!raw.length) {
      st.polishFixedNotes = [];
      st.polishStats = { pitchFixed: 0, ghostRemoved: 0, rhythmAdjusted: 0, velSmoothed: 0 };
      renderPolishStats();
      return;
    }

    const targets = collectScoreTargetNotes();
    const pStr = st.polishPitchStr / 100;   // 0..1
    const rStr = st.polishRhythmStr / 100;  // 0..1
    const tStr = st.polishToneStr / 100;    // 0..1

    const maxSemitoneSnap = pStr < 0.05 ? 0 : (pStr < 0.45 ? 1 : pStr < 0.8 ? 2 : 3);
    const spq = 60 / (((typeof S !== 'undefined' && S) && S.arr && S.arr.bpm) || 100);

    // 估計整體時間對齊比例（處理慢練或微快演奏）
    let scale = 1.0, offset = 0;
    if (targets.length >= 2 && raw.length >= 2) {
      const spanR = Math.max(0.5, raw[raw.length - 1].t - raw[0].t);
      const spanT = Math.max(0.5, targets[targets.length - 1].t - targets[0].t);
      if (Math.abs(raw.length - targets.length) / Math.max(raw.length, targets.length) < 0.45) {
        scale = clamp(spanT / spanR, 0.65, 1.55);
      }
      offset = targets[0].t - raw[0].t * scale;
    }

    let pitchFixed = 0, ghostRemoved = 0, rhythmAdjusted = 0, velSmoothed = 0;
    const usedTargets = new Set();
    const fixed = [];

    for (const n of raw) {
      const mappedT = Math.max(0, n.t * scale + offset);
      // 搵時間窗內最合適嘅樂譜目標音
      let bestExact = null, bestExactDt = Infinity;
      let bestNear = null, bestNearScore = Infinity;

      for (let idx = 0; idx < targets.length; idx++) {
        const tg = targets[idx];
        const dt = Math.abs(tg.t - mappedT);
        if (dt > 0.42) continue;
        const dp = Math.abs(tg.pitch - n.pitch);
        if (dp === 0 && !usedTargets.has(idx) && dt < bestExactDt) {
          bestExact = { tg, idx, dt };
          bestExactDt = dt;
        }
        if (dp > 0 && dp <= maxSemitoneSnap && !usedTargets.has(idx)) {
          const sc = dp * 0.22 + dt;
          if (sc < bestNearScore) {
            bestNear = { tg, idx, dt, dp };
            bestNearScore = sc;
          }
        }
      }

      let outPitch = n.pitch;
      let outT = n.t;
      let outDur = n.dur;
      let outVel = n.vel;
      let matchedTg = null;

      if (bestExact) {
        usedTargets.add(bestExact.idx);
        matchedTg = bestExact.tg;
      } else if (bestNear && maxSemitoneSnap > 0) {
        // 鄰近錯鍵貼返樂譜正確音符
        usedTargets.add(bestNear.idx);
        matchedTg = bestNear.tg;
        outPitch = bestNear.tg.pitch;
        pitchFixed++;
      } else if (pStr >= 0.72 && n.vel < 0.34 && targets.length > 0) {
        // 高修音強度下移除極輕微誤觸雜鍵
        ghostRemoved++;
        continue;
      }

      // 節奏微調拉正（保留自然人性感，只拉近超出微小容忍值嘅搶拍／拖拍）
      if (rStr > 0.01) {
        let idealT;
        if (matchedTg) {
          idealT = Math.max(0, (matchedTg.t - offset) / scale);
          outDur = n.dur + rStr * 0.45 * (matchedTg.dur / scale - n.dur);
        } else {
          // 冇直接配對就輕微對齊去十六分音符格
          const grid = (spq / 4) / scale;
          idealT = Math.round(n.t / grid) * grid;
        }
        const diff = idealT - n.t;
        if (Math.abs(diff) > 0.018) {
          outT = Math.max(0, n.t + diff * rStr);
          if (Math.abs(diff * rStr) > 0.02) rhythmAdjusted++;
        }
      }

      // 力度平滑（壓平突兀爆音、貼合樂譜 p/mf/f 動態輪廓）
      if (tStr > 0.01) {
        const refVel = matchedTg ? matchedTg.vel : 0.68;
        const smoothed = outVel * (1 - tStr * 0.55) + refVel * (tStr * 0.55);
        if (Math.abs(smoothed - outVel) > 0.04) velSmoothed++;
        outVel = clamp(smoothed, 0.22, 0.94);
      }

      fixed.push({
        pitch: outPitch,
        t: outT,
        dur: Math.max(0.08, outDur),
        vel: outVel,
        hand: n.hand
      });
    }

    fixed.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
    st.polishFixedNotes = fixed;
    st.polishStats = { pitchFixed, ghostRemoved, rhythmAdjusted, velSmoothed };
    renderPolishStats();
  }

  function renderPolishStats() {
    const host = $m('mcPolStats');
    const hasNotes = st.polishRawNotes.length > 0;
    ['mcPolPlayOrigBtn', 'mcPolPlayFixBtn', 'mcPolExpWavBtn', 'mcPolExpMp3Btn', 'mcPolExpMidBtn'].forEach(id => {
      if ($m(id)) $m(id).disabled = !hasNotes;
    });
    if (!host) return;
    if (!hasNotes) {
      host.innerHTML = '<span>暫無演奏資料：請揀「AI 原始轉錄」、完成一次陪練、上載 MIDI，或直接撳「● 即場錄一段」彈幾小節！</span>';
      return;
    }
    const s = st.polishStats;
    host.innerHTML = `
      <span>演奏音數：<b>${st.polishRawNotes.length}</b></span>
      <span>修正錯音：<b>${s.pitchFixed}</b> 粒${s.ghostRemoved ? `（去除誤觸 ${s.ghostRemoved}）` : ''}</span>
      <span>節奏拉正：<b>${s.rhythmAdjusted}</b> 處</span>
      <span>力度平滑：<b>${s.velSmoothed}</b> 音</span>
      <span>殘響暖聲：<b>${st.polishToneStr}%</b></span>
    `;
  }

  function stopPolishPreview() {
    for (const t of st.polishPlayTimers) clearTimeout(t);
    st.polishPlayTimers = [];
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}
    for (const nd of st.polishAudNodes) {
      try { nd.dispose(); } catch (e) {}
    }
    st.polishAudNodes = [];
    if ($m('mcPolStopBtn')) $m('mcPolStopBtn').disabled = true;
  }

  async function auditionPolished(isFixed) {
    const notes = isFixed ? st.polishFixedNotes : st.polishRawNotes;
    if (!notes.length) return;
    stopPolishPreview();
    if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
    if (typeof ensureSampler === 'function') await ensureSampler();

    let player = (typeof sampler !== 'undefined' ? sampler : null);
    const toneRatio = isFixed ? (st.polishToneStr / 100) : 0;

    // 修音後試聽：加上音樂廳空間殘響 (Reverb) + 暖聲 EQ (EQ3)
    if (isFixed && toneRatio > 0.05 && typeof Tone !== 'undefined') {
      const eq = new Tone.EQ3({ low: 2.2 * toneRatio, mid: 0.4 * toneRatio, high: -0.8 * toneRatio }).toDestination();
      const verb = new Tone.Reverb({ decay: 1.8 + 1.8 * toneRatio, wet: clamp(0.12 + 0.34 * toneRatio, 0, 0.5) }).connect(eq);
      try { await verb.ready; } catch (e) {}
      const sm = new Tone.Sampler({ urls: SAL, baseUrl: SAL_BASE, release: 1.2 }).connect(verb);
      try { await Tone.loaded(); } catch (e) {}
      st.polishAudNodes.push(sm, verb, eq);
      player = sm;
    }

    if ($m('mcPolStopBtn')) $m('mcPolStopBtn').disabled = false;
    const t0 = notes[0].t;
    const maxPreview = 26; // 試聽最多 26 秒免太長，匯出會渲染完整全曲
    let lastEnd = 0;

    for (const n of notes) {
      const rel = n.t - t0;
      if (rel > maxPreview) break;
      if (rel + n.dur > lastEnd) lastEnd = rel + n.dur;
      const tid = setTimeout(() => {
        if (!player) return;
        try {
          player.triggerAttackRelease(Tone.Frequency(n.pitch, 'midi').toNote(), clamp(n.dur, 0.08, 2.5), undefined, n.vel);
        } catch (e) {}
      }, Math.round(rel * 1000));
      st.polishPlayTimers.push(tid);
    }
    const endTid = setTimeout(() => stopPolishPreview(), Math.round((lastEnd + 1.4) * 1000));
    st.polishPlayTimers.push(endTid);
  }

  async function renderPolishedOfflineBuffer(onProg) {
    const notes = st.polishFixedNotes;
    if (!notes.length) throw new Error('未有可匯出嘅修音音符');
    const t0 = notes[0].t;
    const maxEnd = Math.max(...notes.map(n => (n.t - t0) + n.dur));
    const totalDur = Math.max(1.5, maxEnd + 3.0);
    const toneRatio = st.polishToneStr / 100;

    if (onProg) onProg(0.18, '離線合成三角琴＋暖聲 EQ＋音樂廳殘響…');
    const buf = await Tone.Offline(async () => {
      const eq = new Tone.EQ3({ low: 2.4 * toneRatio, mid: 0.4 * toneRatio, high: -0.7 * toneRatio }).toDestination();
      const verb = new Tone.Reverb({ decay: 1.8 + 1.8 * toneRatio, wet: clamp(0.10 + 0.34 * toneRatio, 0, 0.5) }).connect(eq);
      try { await verb.ready; } catch (e) {}
      const pno = new Tone.Sampler({ urls: SAL, baseUrl: SAL_BASE, release: 1.2 }).connect(verb);
      await Tone.loaded();
      for (const n of notes) {
        pno.triggerAttackRelease(
          Tone.Frequency(n.pitch, 'midi').toNote(),
          clamp(n.dur, 0.06, 3.0),
          Math.max(0.03, (n.t - t0) + 0.05),
          clamp(n.vel, 0.15, 0.96)
        );
      }
    }, totalDur, 2, 44100);
    return buf.get();
  }

  async function encodeMp3Blob(ab, onProg) {
    if (!window.lamejs && typeof loadScript === 'function' && typeof LAME_URL !== 'undefined') {
      if (onProg) onProg(0.65, '載入 MP3 編碼器…');
      await loadScript(LAME_URL);
    }
    if (!window.lamejs) throw new Error('載入唔到 MP3 編碼器（可改匯出無損 WAV）');
    const ch = Math.min(2, ab.numberOfChannels);
    const sr = ab.sampleRate;
    const enc = new lamejs.Mp3Encoder(ch, sr, 192);
    const L = ab.getChannelData(0);
    const R = ch > 1 ? ab.getChannelData(1) : null;
    let peak = 0;
    for (let c = 0; c < ch; c++) {
      const d = ab.getChannelData(c);
      for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
    }
    const g = peak > 0.96 ? 0.96 / peak : 1;
    const toI = (d, a, b) => {
      const o = new Int16Array(b - a);
      for (let i = a; i < b; i++) {
        const v = clamp(d[i] * g, -1, 1);
        o[i - a] = v < 0 ? v * 32768 : v * 32767;
      }
      return o;
    };
    const out = [];
    const blk = 1152 * 20;
    for (let i = 0; i < L.length; i += blk) {
      const e = Math.min(L.length, i + blk);
      const chunk = ch > 1 ? enc.encodeBuffer(toI(L, i, e), toI(R, i, e)) : enc.encodeBuffer(toI(L, i, e));
      if (chunk.length) out.push(new Uint8Array(chunk));
      if ((i / blk) % 16 === 0) {
        if (onProg) onProg(0.7 + 0.28 * (i / L.length), `壓縮 MP3 中… ${Math.round((i / L.length) * 100)}%`);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    const fin = enc.flush();
    if (fin.length) out.push(new Uint8Array(fin));
    return new Blob(out, { type: 'audio/mpeg' });
  }

  async function exportPolished(fmt) {
    if (!st.polishFixedNotes.length) return;
    stopPolishPreview();
    const slug = (((typeof S !== 'undefined' && S) && S.title) || 'performance').replace(/[\\/:*?"<>|]/g, '_');

    if (fmt === 'mid') {
      if (typeof Midi === 'undefined') { alert('MIDI 模組未載入'); return; }
      const midi = new Midi();
      midi.header.setTempo(((typeof S !== 'undefined' && S) && S.arr && S.arr.bpm) || 100);
      const tr = midi.addTrack();
      tr.name = 'AI Polished Piano';
      const t0 = st.polishFixedNotes[0].t;
      for (const n of st.polishFixedNotes) {
        tr.addNote({ midi: n.pitch, time: Math.max(0, n.t - t0), duration: n.dur, velocity: n.vel });
      }
      downloadBlob(new Blob([midi.toArray()], { type: 'audio/midi' }), `${slug}_polished.mid`);
      return;
    }

    const pw = $m('mcPolProgWrap'), pf = $m('mcPolProgFill'), pt = $m('mcPolProgText');
    if (pw) pw.hidden = false;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };

    try {
      if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
      const ab = await renderPolishedOfflineBuffer(setP);
      if (fmt === 'wav') {
        setP(0.92, '封裝 WAV 檔案…');
        const wavBuf = typeof encodeWav2 === 'function' ? encodeWav2(ab) : (await bufferToWav(ab, slug).arrayBuffer());
        downloadBlob(new Blob([wavBuf], { type: 'audio/wav' }), `${slug}_polished.wav`);
      } else {
        const mp3Blob = await encodeMp3Blob(ab, setP);
        downloadBlob(mp3Blob, `${slug}_polished.mp3`);
      }
      setP(1.0, '匯出完成！');
    } catch (err) {
      console.error(err);
      alert('匯出失敗：' + (err.message || err));
    } finally {
      setTimeout(() => { if (pw) pw.hidden = true; }, 600);
    }
  }

  /* ---- 即場錄一段 MIDI / 電腦鍵盤演奏供修音 ---- */
  function toggleQuickRecord() {
    if (st.polishRecording) {
      st.polishRecording = false;
      const now = performance.now();
      for (const [p, info] of st.polishRecActive.entries()) {
        st.polishRecNotes.push({
          pitch: p,
          t: Math.max(0, (info.start - st.polishRecStart) / 1000),
          dur: Math.max(0.12, (now - info.start) / 1000),
          vel: info.vel,
          hand: p >= 60 ? 'RH' : 'LH'
        });
      }
      st.polishRecActive.clear();
      if ($m('mcPolRecBtn')) { $m('mcPolRecBtn').textContent = '● 即場錄一段'; $m('mcPolRecBtn').classList.remove('rec'); }
      if ($m('mcPolRecStatus')) $m('mcPolRecStatus').textContent = `已錄製 ${st.polishRecNotes.length} 粒音`;
      if (st.polishRecNotes.length) {
        if ($m('mcPolSourceSel')) $m('mcPolSourceSel').value = 'recorded';
        loadPolishSource('recorded');
      }
      return;
    }

    st.polishRecNotes = [];
    st.polishRecActive.clear();
    st.polishRecStart = performance.now();
    st.polishRecording = true;
    if ($m('mcPolRecBtn')) { $m('mcPolRecBtn').textContent = '■ 停止錄音'; $m('mcPolRecBtn').classList.add('rec'); }
    if ($m('mcPolRecStatus')) $m('mcPolRecStatus').textContent = '🔴 錄緊音：直接用電鋼琴 MIDI 或電腦鍵盤（A S D F…）彈奏！';
    initPolishMidi();
  }

  function initPolishMidi() {
    if (!navigator.requestMIDIAccess) return;
    if (st.polishRecMidiAcc) { bindPolishMidi(st.polishRecMidiAcc); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.polishRecMidiAcc = acc;
      bindPolishMidi(acc);
    }).catch(() => {});
  }

  function bindPolishMidi(acc) {
    acc.inputs.forEach(inp => {
      if (st.polishRecMidiBound.has(inp)) return;
      st.polishRecMidiBound.add(inp);
      inp.addEventListener('midimessage', ev => {
        if (!st.polishRecording) return;
        const d = ev.data;
        if (!d || d.length < 2) return;
        const cmd = d[0] & 0xf0, p = d[1], v = d[2] || 0;
        recordLiveKey(p, v / 127, cmd === 0x90 && v > 0, 'midi');
      });
    });
  }

  function recordLiveKey(pitch, vel, isDown, source) {
    if (!st.polishRecording) return;
    const now = performance.now();
    const allowSnd = !(window.MidiSoundPref && MidiSoundPref.muteComputerMidi)
      && (source !== 'midi' || !window.MidiSoundPref || MidiSoundPref.midiEcho);
    if (isDown) {
      if (allowSnd && typeof Live !== 'undefined') Live.ready().then(() => Live.on(pitch, clamp(vel || 0.8, 0.2, 1)));
      st.polishRecActive.set(pitch, { start: now, vel: clamp(vel || 0.8, 0.2, 1) });
      if ($m('mcPolRecStatus')) $m('mcPolRecStatus').textContent = `🔴 錄緊音… 已收 ${st.polishRecNotes.length + st.polishRecActive.size} 粒音`;
    } else {
      if (typeof Live !== 'undefined') Live.off(pitch);
      const info = st.polishRecActive.get(pitch);
      if (info) {
        st.polishRecActive.delete(pitch);
        st.polishRecNotes.push({
          pitch,
          t: Math.max(0, (info.start - st.polishRecStart) / 1000),
          dur: Math.max(0.1, (now - info.start) / 1000),
          vel: info.vel,
          hand: pitch >= 60 ? 'RH' : 'LH'
        });
      }
    }
  }

  /* ==================== 5. 功能 B-2：真實音頻錄音純瀏覽器美化 ==================== */
  function createHallImpulse(ctx, seconds, decay) {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * seconds));
    const imp = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = imp.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // 模擬音樂廳高頻自然衰減（暖聲殘響）
        lp = lp * 0.72 + white * 0.28;
        d[i] = lp * env * 0.65;
      }
      // 加入初期牆面反射
      const taps = ch === 0 ? [0.018, 0.037, 0.061] : [0.023, 0.044, 0.072];
      taps.forEach((ts, k) => {
        const idx = Math.floor(ts * sr);
        if (idx < len) d[idx] += (0.45 - k * 0.1) * (k % 2 ? -1 : 1);
      });
    }
    return imp;
  }

  async function processRealAudioInBrowser() {
    if (!st.afFile || st.afBusy) return;
    st.afBusy = true;
    const pw = $m('mcAfProgWrap'), pf = $m('mcAfProgFill'), pt = $m('mcAfProgText');
    if (pw) pw.hidden = false;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };

    try {
      stopRealAudioPreview();
      setP(0.12, '解碼真實錄音檔案…');
      const ab = st.afOrigBuf || await decodeAny(st.afFile);
      st.afOrigBuf = ab;

      const sr = ab.sampleRate;
      const tailSec = st.afReverb > 0 ? 2.0 : 0.2;
      const outLen = Math.ceil(ab.length + tailSec * sr);
      setP(0.38, '套用降噪高通濾波、鋼琴暖聲 EQ 與音樂廳空間殘響…');
      await new Promise(r => setTimeout(r, 0));

      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const octx = new OAC(2, outLen, sr);
      const src = octx.createBufferSource();
      src.buffer = ab;

      // 1. 低頻轟鳴與環境底噪濾波
      const hpf = octx.createBiquadFilter();
      hpf.type = 'highpass';
      hpf.frequency.value = 32 + st.afNoise * 0.45;

      const lpf = octx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 15500 - st.afNoise * 55;

      // 2. 鋼琴暖聲 EQ（中低頻飽滿 + 輕柔泛音亮度）
      const warm = octx.createBiquadFilter();
      warm.type = 'peaking';
      warm.frequency.value = 240;
      warm.Q.value = 0.9;
      warm.gain.value = (st.afWarm / 100) * 3.8;

      const air = octx.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 3400;
      air.gain.value = (st.afWarm / 100) * 1.6;

      // 3. 輕度動態壓縮（令力度更均勻圓潤）
      const comp = octx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 18;
      comp.ratio.value = 2.6;
      comp.attack.value = 0.012;
      comp.release.value = 0.18;

      // 4. 乾濕混音＋音樂廳立體聲殘響
      const wetRatio = clamp((st.afReverb / 100) * 0.48, 0, 0.5);
      const dryGain = octx.createGain();
      dryGain.gain.value = 1 - wetRatio * 0.45;
      const wetGain = octx.createGain();
      wetGain.gain.value = wetRatio;
      const conv = octx.createConvolver();
      conv.buffer = createHallImpulse(octx, 2.2, 2.4);

      src.connect(hpf);
      hpf.connect(lpf);
      lpf.connect(warm);
      warm.connect(air);
      air.connect(comp);

      comp.connect(dryGain);
      dryGain.connect(octx.destination);
      comp.connect(conv);
      conv.connect(wetGain);
      wetGain.connect(octx.destination);

      src.start(0);
      setP(0.66, '離線渲染立體聲美化母帶…');
      const rendered = await octx.startRendering();

      // 5. 響度標準化（-1 dBFS 安全峰值＋防爆音）
      if (st.afNorm) {
        setP(0.86, '響度標準化與安全峰值保護…');
        let peak = 0;
        for (let c = 0; c < rendered.numberOfChannels; c++) {
          const d = rendered.getChannelData(c);
          for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > peak) peak = Math.abs(d[i]);
        }
        if (peak > 1e-4) {
          const g = 0.89 / peak;
          for (let c = 0; c < rendered.numberOfChannels; c++) {
            const d = rendered.getChannelData(c);
            for (let i = 0; i < d.length; i++) d[i] *= g;
          }
        }
      }

      st.afFixBuf = rendered;
      if (st.afFixUrl) URL.revokeObjectURL(st.afFixUrl);
      const wavBuf = typeof encodeWav2 === 'function' ? encodeWav2(rendered) : (await bufferToWav(rendered, 'enhanced').arrayBuffer());
      st.afFixUrl = URL.createObjectURL(new Blob([wavBuf], { type: 'audio/wav' }));

      if (!st.afOrigUrl) {
        st.afOrigUrl = URL.createObjectURL(st.afFile);
      }
      ['mcAfPlayOrigBtn', 'mcAfPlayFixBtn', 'mcAfExpWavBtn', 'mcAfExpMp3Btn'].forEach(id => {
        if ($m(id)) $m(id).disabled = false;
      });
      setP(1.0, '美化完成！而家可以按「▶ 聽原版」與「▶ 聽美化版」即時 A/B 對比。');
    } catch (err) {
      console.error(err);
      alert('真實音頻美化失敗：' + (err.message || err));
    } finally {
      st.afBusy = false;
      setTimeout(() => { if (pw) pw.hidden = true; }, 700);
    }
  }

  function stopRealAudioPreview() {
    if (st.afAudioEl) {
      try { st.afAudioEl.pause(); st.afAudioEl.currentTime = 0; } catch (e) {}
    }
    if ($m('mcAfStopBtn')) $m('mcAfStopBtn').disabled = true;
  }

  function playRealAudioPreview(isFixed) {
    const url = isFixed ? st.afFixUrl : st.afOrigUrl;
    if (!url) return;
    stopRealAudioPreview();
    if (!st.afAudioEl) st.afAudioEl = new Audio();
    st.afAudioEl.src = url;
    st.afAudioEl.play().catch(() => {});
    if ($m('mcAfStopBtn')) $m('mcAfStopBtn').disabled = false;
    st.afAudioEl.onended = () => { if ($m('mcAfStopBtn')) $m('mcAfStopBtn').disabled = true; };
  }

  async function exportRealAudio(fmt) {
    if (!st.afFixBuf) return;
    const slug = (st.afFile ? st.afFile.name.replace(/\.[^.]+$/, '') : 'recording').replace(/[\\/:*?"<>|]/g, '_');
    const pw = $m('mcAfProgWrap'), pf = $m('mcAfProgFill'), pt = $m('mcAfProgText');
    if (pw) pw.hidden = false;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };
    try {
      if (fmt === 'wav') {
        setP(0.7, '打包無損 WAV…');
        const wavBuf = typeof encodeWav2 === 'function' ? encodeWav2(st.afFixBuf) : (await bufferToWav(st.afFixBuf, slug).arrayBuffer());
        downloadBlob(new Blob([wavBuf], { type: 'audio/wav' }), `${slug}_enhanced.wav`);
      } else {
        const mp3Blob = await encodeMp3Blob(st.afFixBuf, setP);
        downloadBlob(mp3Blob, `${slug}_enhanced.mp3`);
      }
      setP(1.0, '匯出完成！');
    } catch (err) {
      alert('匯出失敗：' + (err.message || err));
    } finally {
      setTimeout(() => { if (pw) pw.hidden = true; }, 600);
    }
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  }

  /* ==================== 6. 建立彈窗 UI 與事件綁定 ==================== */
  function buildUI() {
    if (st.uiBuilt) return;
    st.uiBuilt = true;

    const modal = document.createElement('div');
    modal.id = 'mcModal';
    modal.className = 'mc-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="mc-card" role="dialog" aria-modal="true" aria-label="大師課對齊與 AI 演奏修音">
        <div class="mc-head">
          <div class="mc-head-title">
            <h2>🎻 大師課模式 ＋ ✨ AI 演奏修音</h2>
            <div class="mc-head-sub">真實原曲逐小節 DTW 對齊（貼合 Rubato 唔甩拍）・MIDI 無損修音・音樂廳音質美化</div>
          </div>
          <div class="mc-tabs" id="mcTabs">
            <button type="button" class="mc-tab on" data-tab="align">🎻 精準對齊原曲</button>
            <button type="button" class="mc-tab purple" data-tab="polish">✨ AI MIDI 修音</button>
            <button type="button" class="mc-tab purple" data-tab="audiofix">🎚️ 真實錄音美化</button>
          </div>
          <div class="mc-head-right">
            <button type="button" class="mc-btn" id="mcClose">✕ 關閉</button>
          </div>
        </div>

        <div class="mc-body">
          <!-- 分頁 1：大師課逐小節精準對齊 -->
          <div class="mc-pane" id="mcTabAlign">
            <div class="mc-drop" id="mcDrop">
              <strong>🎻 拖曳原曲或名家演奏錄音到呢度，或者撳呢度揀檔案</strong>
              <span>支援 MP3 / M4A / WAV / FLAC / MP4（純瀏覽器本機 DTW 對齊，無裝 Python 都即刻用到；亦支援匯入 tools/audio_pro.py 對齊 JSON）</span>
              <input type="file" id="mcFileInput" accept="audio/*,video/mp4,video/quicktime,video/webm,.mp3,.m4a,.wav,.flac,.ogg,.opus,.mp4,.mov,.webm" hidden>
            </div>

            <div class="mc-panel">
              <h3>
                <span>對齊控制與狀態</span>
                <span class="mc-badge" id="mcAlignStatusBadge">未對齊</span>
              </h3>
              <div class="mc-row">
                <span id="mcFileLabel" style="font-size:13px;color:#fde68a">未揀選錄音檔案</span>
                <span style="flex:1"></span>
                <button type="button" class="mc-btn sm" id="mcUseCurrentBtn" hidden>📎 用目前「原曲」音頻</button>
                <button type="button" class="mc-btn gold" id="mcRunAlignBtn" disabled>🚀 開始 DTW 逐小節對齊</button>
                <button type="button" class="mc-btn green" id="mcPlayAudioBtn" disabled>▶ 以對齊原曲播放</button>
              </div>
              <div class="mc-row">
                <label class="mc-btn sm" style="cursor:pointer">📥 匯入 Python 對齊 JSON<input type="file" id="mcImportAlignInput" accept=".json" hidden></label>
                <button type="button" class="mc-btn sm" id="mcExportAlignBtn" disabled>💾 匯出對齊表 JSON</button>
                <button type="button" class="mc-btn danger sm" id="mcClearAlignBtn" disabled>🗑 清除對齊</button>
                <span style="font-size:12px;color:#94a3b8">（匯出 MusicXML 時會自動永久保存 S.alignMap 對齊表）</span>
              </div>
              <div class="mc-prog" id="mcProgWrap" hidden>
                <div class="mc-prog-track"><div class="mc-prog-fill" id="mcProgFill"></div></div>
                <div class="mc-prog-text" id="mcProgText">準備中…</div>
              </div>
              <div class="mc-stats-bar" id="mcAlignStats"></div>
            </div>

            <div class="mc-charts">
              <div class="mc-chart-card">
                <div class="mc-chart-head"><span>⏱ 速度對比曲線（BPM / Rubato）</span><small>藍線＝演奏家｜虛線＝樂譜｜撳任意小節即播</small></div>
                <canvas id="mcTempoCanvas" width="440" height="185"></canvas>
              </div>
              <div class="mc-chart-card">
                <div class="mc-chart-head"><span>🎚️ 力度對比曲線（Dynamics）</span><small>金線＝演奏家｜綠線＝樂譜標記｜撳任意小節即播</small></div>
                <canvas id="mcDynCanvas" width="440" height="185"></canvas>
              </div>
            </div>

            <div class="mc-panel">
              <h3>✨ 演奏家 Rubato 與強弱處理亮點（點擊即跳去原曲嗰一小節聽）</h3>
              <div class="mc-insights" id="mcInsights"></div>
            </div>
          </div>

          <!-- 分頁 2：AI MIDI 演奏無損修音 -->
          <div class="mc-pane" id="mcTabPolish" hidden>
            <div class="mc-panel">
              <h3>① 揀選要修音嘅演奏來源（對照目前打開嘅標準樂譜修復）</h3>
              <div class="mc-row">
                <select id="mcPolSourceSel">
                  <option value="practice">🎯 最近一次陪練演奏紀錄</option>
                  <option value="raw">🎼 目前歌曲 AI 原始轉錄（未量化）</option>
                  <option value="recorded">🔴 啱啱即場錄製嘅演奏</option>
                  <option value="uploaded">📂 上載自訂演奏 MIDI</option>
                </select>
                <label class="mc-btn sm" style="cursor:pointer">📂 上載 MIDI 錄音<input type="file" id="mcPolMidiInput" accept=".mid,.midi" hidden></label>
                <button type="button" class="mc-btn sm" id="mcPolRecBtn">● 即場錄一段</button>
                <span id="mcPolRecStatus" style="font-size:12.5px;color:#cbd5e1"></span>
              </div>
            </div>

            <div class="mc-sliders">
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>🎯 錯音自動修復強度</b><output id="mcPolPitchVal">75%</output></div>
                <input type="range" id="mcPolPitchRng" min="0" max="100" value="75">
                <small>對照標準樂譜，將明顯彈錯嘅鄰近錯鍵（1–3 半音）自動貼返去譜上正確音符，高強度同時清走輕微誤觸。</small>
              </div>
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>⏱ 節奏微調拉正</b><output id="mcPolRhythmVal">65%</output></div>
                <input type="range" id="mcPolRhythmRng" min="0" max="100" value="65">
                <small>0% 保持原汁原味、65% 保留自然呼吸感兼修走明顯搶拍拖拍、100% 精準對齊樂譜拍點。</small>
              </div>
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>🏛️ 力度平滑＋音樂廳殘響</b><output id="mcPolToneVal">60%</output></div>
                <input type="range" id="mcPolToneRng" min="0" max="100" value="60">
                <small>撫平突兀爆音、貼合樂譜 p/mf/f 動態層次，並加入 Warm EQ 與立體聲音樂廳空間殘響（Reverb）。</small>
              </div>
            </div>

            <div class="mc-stats-bar" id="mcPolStats"></div>

            <div class="mc-panel">
              <h3>② A/B 前後對比試聽 ＋ 一鍵匯出完美版</h3>
              <div class="mc-row">
                <button type="button" class="mc-btn" id="mcPolPlayOrigBtn" disabled>▶ A 試聽修音前（原版）</button>
                <button type="button" class="mc-btn purple" id="mcPolPlayFixBtn" disabled>✨ B 試聽修音後（美化版）</button>
                <button type="button" class="mc-btn danger sm" id="mcPolStopBtn" disabled>■ 停止試聽</button>
                <span style="flex:1"></span>
                <button type="button" class="mc-btn green" id="mcPolExpMp3Btn" disabled>⬇ 匯出完美 MP3</button>
                <button type="button" class="mc-btn" id="mcPolExpWavBtn" disabled>⬇ 匯出 WAV</button>
                <button type="button" class="mc-btn sm" id="mcPolExpMidBtn" disabled>⬇ 匯出修音 MIDI</button>
              </div>
              <div class="mc-prog" id="mcPolProgWrap" hidden>
                <div class="mc-prog-track"><div class="mc-prog-fill" id="mcPolProgFill"></div></div>
                <div class="mc-prog-text" id="mcPolProgText">處理中…</div>
              </div>
            </div>
          </div>

          <!-- 分頁 3：真實音頻錄音美化 -->
          <div class="mc-pane" id="mcTabAudioFix" hidden>
            <div class="mc-drop purple" id="mcAfDrop">
              <strong>🎚️ 拖曳你錄嘅真實鋼琴音頻（MP3 / M4A / WAV / MP4）到呢度做母帶美化</strong>
              <span>純瀏覽器即時降噪、暖聲 EQ、音樂廳立體聲殘響與響度標準化，試聽滿意一鍵匯出 WAV / MP3</span>
              <input type="file" id="mcAfFileInput" accept="audio/*,video/mp4,video/quicktime,video/webm,.mp3,.m4a,.wav,.flac,.ogg,.opus,.mp4,.mov,.webm" hidden>
            </div>

            <div class="mc-sliders">
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>🧹 底噪與轟鳴降噪</b><output id="mcAfNoiseVal">45%</output></div>
                <input type="range" id="mcAfNoiseRng" min="0" max="100" value="45">
                <small>濾除冷氣低頻轟鳴與手機收音高頻嘶嘶雜音，保持鋼琴基頻純淨。</small>
              </div>
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>🔥 鋼琴暖聲 EQ</b><output id="mcAfWarmVal">55%</output></div>
                <input type="range" id="mcAfWarmRng" min="0" max="100" value="55">
                <small>增強中低頻木頭共鳴厚度與輕柔高音空氣感，減少手機咪尖刺感。</small>
              </div>
              <div class="mc-slider-card">
                <div class="mc-slider-top"><b>🏛️ 音樂廳空間殘響</b><output id="mcAfRevVal">38%</output></div>
                <input type="range" id="mcAfRevRng" min="0" max="100" value="38">
                <small>加入自然早期反射同音樂廳立體聲殘響尾音，令乾扁房間錄音變身音樂廳質感。</small>
              </div>
            </div>

            <div class="mc-panel">
              <div class="mc-row">
                <span id="mcAfFileLabel" style="font-size:13px;color:#e9d5ff">未揀選音頻檔案</span>
                <label style="font-size:12.5px;color:#cbd5e1;display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="mcAfNormChk" checked> 響度標準化（-1 dBFS 防爆音）</label>
                <span style="flex:1"></span>
                <button type="button" class="mc-btn purple" id="mcAfRunBtn" disabled>✨ 開始音質美化</button>
              </div>
              <div class="mc-row">
                <button type="button" class="mc-btn" id="mcAfPlayOrigBtn" disabled>▶ A 聽原版錄音</button>
                <button type="button" class="mc-btn purple" id="mcAfPlayFixBtn" disabled>✨ B 聽美化母帶</button>
                <button type="button" class="mc-btn danger sm" id="mcAfStopBtn" disabled>■ 停止</button>
                <span style="flex:1"></span>
                <button type="button" class="mc-btn green" id="mcAfExpMp3Btn" disabled>⬇ 匯出美化 MP3</button>
                <button type="button" class="mc-btn" id="mcAfExpWavBtn" disabled>⬇ 匯出美化 WAV</button>
              </div>
              <div class="mc-prog" id="mcAfProgWrap" hidden>
                <div class="mc-prog-track"><div class="mc-prog-fill" id="mcAfProgFill"></div></div>
                <div class="mc-prog-text" id="mcAfProgText">處理中…</div>
              </div>
            </div>

            <div class="mc-tip-box">
              <b>💻 本機專業 Python 離線深度引擎（7_Audio_Align_and_Fix.bat / tools/audio_pro.py）</b><br>
              如果你部電腦裝咗 HQ 工具環境，直接雙擊項目資料夾入面嘅 <b>7_Audio_Align_and_Fix.bat</b>，即可調用 Python <code>tools/audio_pro.py</code> 做頻譜門限深度降噪、對齊表輔助跑音微調修復、響度標準化，以及高精度 CQT-DTW 逐小節對齊（輸出 <code>.align.json</code> 再喺「精準對齊原曲」匯入即可）。
            </div>
          </div>
        </div>

        <div class="mc-foot">
          <span style="font-size:12px;color:#8fa1b5">所有音頻對齊與修音均喺本機運算，唔會上載到任何雲端伺服器。</span>
          <button type="button" class="mc-btn" id="mcFootClose">關閉</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    // 分頁切換
    modal.querySelectorAll('.mc-tab').forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });

    const closeFn = () => close();
    $m('mcClose').onclick = closeFn;
    $m('mcFootClose').onclick = closeFn;
    modal.onclick = e => { if (e.target === modal) closeFn(); };
    window.addEventListener('keydown', e => {
      if (modal.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); closeFn(); return; }
      if (st.polishRecording && typeof KeyMap !== 'undefined' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const m = KeyMap.get()[e.code];
        if (m != null && !e.repeat) {
          e.preventDefault();
          recordLiveKey(m, 0.82, true);
        }
      }
    });
    window.addEventListener('keyup', e => {
      if (!st.polishRecording || typeof KeyMap === 'undefined') return;
      const m = KeyMap.get()[e.code];
      if (m != null) recordLiveKey(m, 0, false);
    });

    // ---- Tab 1: 大師課對齊綁定 ----
    const drop = $m('mcDrop'), finp = $m('mcFileInput');
    drop.onclick = () => finp.click();
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
    drop.addEventListener('drop', e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) pickAlignFile(f);
    });
    finp.onchange = e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) pickAlignFile(f);
    };
    $m('mcUseCurrentBtn').onclick = () => {
      if ((typeof S !== 'undefined' && S) && S.audioFile) pickAlignFile(S.audioFile);
    };
    $m('mcRunAlignBtn').onclick = runAlignFlow;
    $m('mcPlayAudioBtn').onclick = () => auditionAlignedBar(0);
    $m('mcClearAlignBtn').onclick = () => {
      if (typeof S !== 'undefined' && S) S.alignMap = null;
      syncTopButtonState();
      renderAlignCharts();
    };
    $m('mcExportAlignBtn').onclick = () => {
      if (!hasAlignMap()) return;
      const slug = (((typeof S !== 'undefined' && S) && S.title) || 'score').replace(/[\\/:*?"<>|]/g, '_');
      downloadBlob(new Blob([JSON.stringify(S.alignMap, null, 2)], { type: 'application/json;charset=utf-8' }), `${slug}.align.json`);
    };
    $m('mcImportAlignInput').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        if (!obj || !Array.isArray(obj.beats) || obj.beats.length < 2) throw new Error('JSON 缺少有效 beats 對齊陣列');
        S.alignMap = obj;
        syncTopButtonState();
        renderAlignCharts();
        if (typeof $ === 'function' && $('tstat')) $('tstat').textContent = `🎻 已匯入大師對齊表（${obj.totalBars || '?'} 小節），切換「原曲」即可精準點播！`;
      } catch (err) {
        alert('匯入對齊 JSON 失敗：' + (err.message || err));
      }
    };

    // ---- Tab 2: AI MIDI 修音綁定 ----
    $m('mcPolSourceSel').onchange = e => loadPolishSource(e.target.value);
    $m('mcPolMidiInput').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const midi = new Midi(await f.arrayBuffer());
        const ns = [];
        for (const tr of midi.tracks) {
          if (tr.channel === 9 || (tr.instrument && tr.instrument.percussion)) continue;
          for (const n of tr.notes) {
            ns.push({ pitch: n.midi, t: n.time, dur: Math.max(0.06, n.duration), vel: clamp(n.velocity || 0.72, 0.15, 1), hand: n.midi >= 60 ? 'RH' : 'LH' });
          }
        }
        if (!ns.length) throw new Error('呢個 MIDI 檔冇音符');
        ns.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
        const t0 = ns[0].t;
        st.polishUploadedNotes = ns.map(n => ({ ...n, t: Math.max(0, n.t - t0) }));
        st.polishUploadedName = f.name;
        $m('mcPolSourceSel').value = 'uploaded';
        if ($m('mcPolRecStatus')) $m('mcPolRecStatus').textContent = `📂 已載入 ${f.name}（${ns.length} 粒音）`;
        loadPolishSource('uploaded');
      } catch (err) {
        alert('讀取 MIDI 失敗：' + (err.message || err));
      }
    };
    $m('mcPolRecBtn').onclick = toggleQuickRecord;

    $m('mcPolPitchRng').oninput = e => { st.polishPitchStr = +e.target.value; $m('mcPolPitchVal').textContent = st.polishPitchStr + '%'; recomputePolishedMidi(); };
    $m('mcPolRhythmRng').oninput = e => { st.polishRhythmStr = +e.target.value; $m('mcPolRhythmVal').textContent = st.polishRhythmStr + '%'; recomputePolishedMidi(); };
    $m('mcPolToneRng').oninput = e => { st.polishToneStr = +e.target.value; $m('mcPolToneVal').textContent = st.polishToneStr + '%'; recomputePolishedMidi(); };

    $m('mcPolPlayOrigBtn').onclick = () => auditionPolished(false);
    $m('mcPolPlayFixBtn').onclick = () => auditionPolished(true);
    $m('mcPolStopBtn').onclick = stopPolishPreview;
    $m('mcPolExpWavBtn').onclick = () => exportPolished('wav');
    $m('mcPolExpMp3Btn').onclick = () => exportPolished('mp3');
    $m('mcPolExpMidBtn').onclick = () => exportPolished('mid');

    // ---- Tab 3: 真實音頻美化綁定 ----
    const afDrop = $m('mcAfDrop'), afInp = $m('mcAfFileInput');
    afDrop.onclick = () => afInp.click();
    ['dragenter', 'dragover'].forEach(ev => afDrop.addEventListener(ev, e => { e.preventDefault(); afDrop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => afDrop.addEventListener(ev, e => { e.preventDefault(); afDrop.classList.remove('drag'); }));
    afDrop.addEventListener('drop', e => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) pickRealAudioFile(f);
    });
    afInp.onchange = e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) pickRealAudioFile(f);
    };

    $m('mcAfNoiseRng').oninput = e => { st.afNoise = +e.target.value; $m('mcAfNoiseVal').textContent = st.afNoise + '%'; };
    $m('mcAfWarmRng').oninput = e => { st.afWarm = +e.target.value; $m('mcAfWarmVal').textContent = st.afWarm + '%'; };
    $m('mcAfRevRng').oninput = e => { st.afReverb = +e.target.value; $m('mcAfRevVal').textContent = st.afReverb + '%'; };
    $m('mcAfNormChk').onchange = e => { st.afNorm = e.target.checked; };

    $m('mcAfRunBtn').onclick = processRealAudioInBrowser;
    $m('mcAfPlayOrigBtn').onclick = () => playRealAudioPreview(false);
    $m('mcAfPlayFixBtn').onclick = () => playRealAudioPreview(true);
    $m('mcAfStopBtn').onclick = stopRealAudioPreview;
    $m('mcAfExpWavBtn').onclick = () => exportRealAudio('wav');
    $m('mcAfExpMp3Btn').onclick = () => exportRealAudio('mp3');
  }

  function pickAlignFile(file) {
    st.alignFile = file;
    const sz = (file.size / (1024 * 1024)).toFixed(2);
    if ($m('mcFileLabel')) $m('mcFileLabel').textContent = `🎵 已揀：${file.name}（${sz} MB）`;
    if ($m('mcRunAlignBtn')) $m('mcRunAlignBtn').disabled = false;
  }

  function pickRealAudioFile(file) {
    stopRealAudioPreview();
    st.afFile = file;
    st.afOrigBuf = null;
    st.afFixBuf = null;
    if (st.afOrigUrl) { URL.revokeObjectURL(st.afOrigUrl); st.afOrigUrl = ''; }
    if (st.afFixUrl) { URL.revokeObjectURL(st.afFixUrl); st.afFixUrl = ''; }
    st.afOrigUrl = URL.createObjectURL(file);
    const sz = (file.size / (1024 * 1024)).toFixed(2);
    if ($m('mcAfFileLabel')) $m('mcAfFileLabel').textContent = `📎 ${file.name}（${sz} MB）`;
    if ($m('mcAfRunBtn')) $m('mcAfRunBtn').disabled = false;
    if ($m('mcAfPlayOrigBtn')) $m('mcAfPlayOrigBtn').disabled = false;
    ['mcAfPlayFixBtn', 'mcAfExpWavBtn', 'mcAfExpMp3Btn'].forEach(id => { if ($m(id)) $m(id).disabled = true; });
  }

  async function runAlignFlow() {
    if (st.alignBusy) return;
    if ((typeof S === 'undefined' || !S || !S.arr)) { alert('請先打開一份參考樂譜！'); return; }
    const file = st.alignFile || S.audioFile;
    if (!file) { alert('請先揀選要對齊嘅原曲／名家演奏錄音！'); return; }

    st.alignBusy = true;
    const btn = $m('mcRunAlignBtn');
    const pw = $m('mcProgWrap'), pf = $m('mcProgFill'), pt = $m('mcProgText');
    if (btn) btn.disabled = true;
    if (pw) pw.hidden = false;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };

    try {
      await attachAudioFileToPlayer(file);
      const alignMap = await computeAlignmentDTW(file, setP);
      S.alignMap = alignMap;
      syncTopButtonState();
      renderAlignCharts();
      if (typeof showEmpty === 'function') showEmpty(false);
      if ($m('job')) $m('job').classList.remove('show');
      if (typeof $ === 'function' && $('tstat')) {
        $('tstat').textContent = `🎻 大師課對齊完成：${alignMap.totalBars} 小節已精準對應原曲（平均 ${alignMap.medianBpm} BPM），撳任何一小節即精準點播！`;
      }
    } catch (err) {
      console.error(err);
      alert('精準對齊失敗：' + (err.message || err));
    } finally {
      st.alignBusy = false;
      if (btn) btn.disabled = false;
      setTimeout(() => { if (pw) pw.hidden = true; }, 500);
    }
  }

  function switchTab(tab) {
    st.activeTab = tab;
    const modal = $m('mcModal');
    if (!modal) return;
    modal.querySelectorAll('.mc-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $m('mcTabAlign').hidden = tab !== 'align';
    $m('mcTabPolish').hidden = tab !== 'polish';
    $m('mcTabAudioFix').hidden = tab !== 'audiofix';

    if (tab === 'align') {
      if ($m('mcUseCurrentBtn')) $m('mcUseCurrentBtn').hidden = !((typeof S !== 'undefined' && S) && S.audioFile);
      if (!st.alignFile && (typeof S !== 'undefined' && S) && S.audioFile) pickAlignFile(S.audioFile);
      setTimeout(renderAlignCharts, 25);
    } else if (tab === 'polish') {
      // 自動揀最有資料嘅來源
      const sel = $m('mcPolSourceSel');
      if (sel) {
        const hasPractice = window.Practice && Practice.getSessionData && (Practice.getSessionData().events || []).some(e => e.played != null);
        if (hasPractice) sel.value = 'practice';
        else if (st.polishRecNotes.length) sel.value = 'recorded';
        else if (st.polishUploadedNotes && st.polishUploadedNotes.length) sel.value = 'uploaded';
        else sel.value = 'raw';
        loadPolishSource(sel.value);
      }
    } else if (tab === 'audiofix') {
      if (!st.afFile && (typeof S !== 'undefined' && S) && S.audioFile) pickRealAudioFile(S.audioFile);
    }
  }

  function open(tab) {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      if (tab === 'audiofix') {
        buildUI();
        $m('mcModal').hidden = false;
        switchTab('audiofix');
        return;
      }
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載扒譜，或者撳「示範」），再使用大師對齊或 AI 修音！');
      return;
    }
    buildUI();
    $m('mcModal').hidden = false;
    switchTab(tab || 'align');
  }

  function close() {
    if (st.polishRecording) toggleQuickRecord();
    stopPolishPreview();
    stopRealAudioPreview();
    if ($m('mcModal')) $m('mcModal').hidden = true;
  }

  function alignCurrentJobAudio() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先有一份樂譜（例如先匯入 MIDI／MusicXML 或撳「示範」），先可以將呢段錄音同樂譜做大師對齊！');
      return;
    }
    open('align');
    if (S.audioFile) {
      pickAlignFile(S.audioFile);
      runAlignFlow();
    }
  }

  function bindButtons() {
    const bMc = $m('btnMasterclass');
    if (bMc) bMc.onclick = () => open('align');
    const bPol = $m('btnPolish');
    if (bPol) bPol.onclick = () => open('polish');
    const bJob = $m('btnJobAlign');
    if (bJob) bJob.onclick = alignCurrentJobAudio;
    syncTopButtonState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindButtons);
  } else {
    bindButtons();
  }

  function getPolishedTrack() {
    return {
      hasMidi: st.polishFixedNotes.length > 0,
      notes: st.polishFixedNotes.slice(),
      toneStr: st.polishToneStr,
      audioBuf: st.afFixBuf || null
    };
  }

  return {
    open,
    close,
    hasAlignMap,
    timeOfQ,
    qOfTime,
    syncTopButtonState,
    alignCurrentJobAudio,
    getPolishedTrack,
    renderPolishedAudioBuffer: renderPolishedOfflineBuffer
  };
})();
