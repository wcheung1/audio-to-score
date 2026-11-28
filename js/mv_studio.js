/* ==================== v32 演奏 MV 特效短片製作室 (js/mv_studio.js) ====================
   獨立模組，完全相容 v31 全部功能：
   1. 畫面版型：橫度 16:9（1920×1080 / 1280×720 YouTube）及 直度 9:16（1080×1920 / 720×1280 Reels/Shorts/抖音/WhatsApp）
   2. 四大視覺主題：霓虹極光 / 浪漫星空 / 溫暖木紋音樂廳 / 極簡純白
   3. 底部發光 88 鍵鋼琴 ＋ 帶尾焰與命中粒子光效嘅瀑布流
   4. 上方同步覆蓋層：可揀「無」、「同步滾動五線譜（高清雙譜表）」或「簡譜＋卡拉 OK 逐字高亮歌詞」＋ 歌名／演奏者浮水印
   5. 三大音軌來源：樂譜合成三角琴聲 / 原曲錄音（自動支援階段五 S.alignMap Rubato 對齊）/ 階段五修音後演奏音軌
   6. 一鍵匯出聲畫同步短片：Canvas captureStream + Web Audio MediaStreamDestination + MediaRecorder（自動揀最佳 MP4/WebM）
   ====================================================================================== */
window.MvStudio = (() => {
  const THEMES = {
    aurora: {
      name: '霓虹極光',
      bgStops: ['#050816', '#0a1430', '#111d3a'],
      rhTop: '#06b6d4', rhBot: '#67e8f9',
      lhTop: '#9333ea', lhBot: '#f472b6',
      sparkA: '#38bdf8', sparkB: '#f472b6', sparkC: '#fde047',
      hitLine: '#38bdf8',
      textMain: '#f8fafc', textSub: '#bae6fd',
      cardBg: 'rgba(8,14,30,0.62)', cardBorder: 'rgba(56,189,248,0.32)',
      staffInk: '#e2e8f0', staffLine: 'rgba(148,163,184,0.38)',
      light: false
    },
    starry: {
      name: '浪漫星空',
      bgStops: ['#040611', '#0c1028', '#1a153a'],
      rhTop: '#6366f1', rhBot: '#93c5fd',
      lhTop: '#a855f7', lhBot: '#fde047',
      sparkA: '#fde047', sparkB: '#c4b5fd', sparkC: '#93c5fd',
      hitLine: '#a78bfa',
      textMain: '#f8fafc', textSub: '#ddd6fe',
      cardBg: 'rgba(10,12,32,0.64)', cardBorder: 'rgba(167,139,250,0.34)',
      staffInk: '#ede9fe', staffLine: 'rgba(196,181,253,0.35)',
      light: false
    },
    hall: {
      name: '溫暖木紋音樂廳',
      bgStops: ['#160d07', '#26160b', '#382010'],
      rhTop: '#d97706', rhBot: '#fde68a',
      lhTop: '#9a3412', lhBot: '#fdba74',
      sparkA: '#fbbf24', sparkB: '#fef08a', sparkC: '#fb923c',
      hitLine: '#fbbf24',
      textMain: '#fffbeb', textSub: '#fde68a',
      cardBg: 'rgba(28,16,8,0.68)', cardBorder: 'rgba(251,191,36,0.35)',
      staffInk: '#fef3c7', staffLine: 'rgba(253,230,138,0.34)',
      light: false
    },
    minimal: {
      name: '極簡純白',
      bgStops: ['#f8fafc', '#eef3f7', '#e2e8f0'],
      rhTop: '#0d9488', rhBot: '#2dd4bf',
      lhTop: '#3b82f6', lhBot: '#93c5fd',
      sparkA: '#0d9488', sparkB: '#38bdf8', sparkC: '#f59e0b',
      hitLine: '#0d9488',
      textMain: '#0f172a', textSub: '#475569',
      cardBg: 'rgba(255,255,255,0.82)', cardBorder: 'rgba(15,23,42,0.12)',
      staffInk: '#0f172a', staffLine: 'rgba(15,23,42,0.28)',
      light: true
    }
  };

  const RES_MAP = {
    '16:9': [
      { id: '1280x720', label: '1280×720 HD（流暢建議）', w: 1280, h: 720 },
      { id: '1920x1080', label: '1920×1080 Full HD', w: 1920, h: 1080 }
    ],
    '9:16': [
      { id: '720x1280', label: '720×1280 HD（流暢建議）', w: 720, h: 1280 },
      { id: '1080x1920', label: '1080×1920 Full HD', w: 1080, h: 1920 }
    ]
  };

  const st = {
    uiBuilt: false,
    open: false,
    aspect: '16:9',
    resW: 1280,
    resH: 720,
    fps: 30,
    theme: 'aurora',
    overlay: 'jianpu',       // 'none' | 'staff' | 'jianpu'
    audioSrc: 'score',       // 'score' | 'original' | 'polished'
    watermarkTitle: '',
    watermarkAuthor: '',
    fromBar: 1,
    toBar: 16,
    glow: true,
    sparks: true,
    showKeyLab: false,

    // 預覽／錄製核心狀態
    mode: 'idle',            // 'idle' | 'preview' | 'recording'
    rafId: 0,
    audioCtx: null,
    audioSource: null,
    recorder: null,
    recordedChunks: [],
    recordMime: '',
    recordUrl: '',
    recordBlob: null,
    cancelled: false,

    // 樂譜視覺資料（依所選範圍與音軌建立）
    notes: [],               // [{pitch, hand, t, endT, dur, vel, triggered}]
    jpPhrases: [],           // [{startT, endT, tokens:[{text, acc, oct, ul, dot, ly, t, endT}]}]
    totalDur: 10,
    barStartTimes: [],       // [{bar, t}]
    stars: [],
    particles: [],
    rings: [],
    keyGlow: new Float32Array(128),
    lastDrawT: 0,
    previewStartCtxT: 0,
    previewDuration: 10
  };

  const $v = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const isBlack = p => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);

  function initStars() {
    st.stars = [];
    for (let i = 0; i < 85; i++) {
      st.stars.push({
        x: Math.random(),
        y: Math.random() * 0.85,
        r: 0.7 + Math.random() * 2.1,
        ph: Math.random() * Math.PI * 2,
        spd: 0.8 + Math.random() * 2.2
      });
    }
  }
  initStars();

  /* ==================== 1. 準備時間軸資料（音符、小節線、簡譜卡拉 OK 句） ==================== */
  function getBeatTimeFn(audioSrc) {
    const bpm = ((typeof S !== 'undefined' && S) && S.arr && S.arr.bpm) || 100;
    const spq = 60 / bpm;
    if (audioSrc === 'original' && window.Masterclass && Masterclass.hasAlignMap()) {
      return q => Masterclass.timeOfQ(q);
    }
    if (audioSrc === 'original' && (typeof S !== 'undefined' && S) && S.an && typeof S.an.tOf === 'function') {
      return q => Math.max(0, S.an.tOf(q));
    }
    return q => q * spq;
  }

  function buildTimelineData() {
    if ((typeof S === 'undefined' || !S || !S.arr)) return false;
    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    const bA = clamp(Math.round(st.fromBar || 1), 1, totalBars);
    const bB = clamp(Math.round(st.toBar || totalBars), bA, totalBars);
    st.fromBar = bA;
    st.toBar = bB;

    const qMin = (bA - 1) * B;
    const qMax = bB * B;
    const tOfQ = getBeatTimeFn(st.audioSrc);
    const tOrigin = tOfQ(qMin);
    const tEnd = Math.max(tOrigin + 1.5, tOfQ(qMax));

    // A. 如果揀「階段五修音後音軌」且有 MIDI 修音資料，直接用修音後嘅精確演奏音符！
    let notes = [];
    const polInfo = (st.audioSrc === 'polished' && window.Masterclass && Masterclass.getPolishedTrack)
      ? Masterclass.getPolishedTrack()
      : null;

    if (st.audioSrc === 'polished' && polInfo && polInfo.hasMidi && polInfo.notes.length) {
      const p0 = polInfo.notes[0].t;
      notes = polInfo.notes.map(n => ({
        pitch: clamp(n.pitch, 21, 108),
        hand: n.hand || (n.pitch >= 60 ? 'RH' : 'LH'),
        t: Math.max(0, n.t - p0) + 0.35,
        endT: Math.max(0, n.t - p0) + 0.35 + Math.max(0.12, n.dur),
        dur: Math.max(0.12, n.dur),
        vel: clamp(n.vel || 0.78, 0.2, 1.0),
        triggered: false
      }));
      st.totalDur = Math.max(2, Math.max(...notes.map(n => n.endT)) + 1.8);
    } else {
      const pushList = (list, hand) => {
        for (const n of (list || [])) {
          const qs = n.s / 4, qe = Math.max(qs + 0.12, n.e / 4);
          if (qs < qMin - 1e-4 || qs >= qMax - 1e-4) continue;
          const t = Math.max(0, tOfQ(qs) - tOrigin) + 0.35;
          const eT = Math.max(t + 0.12, tOfQ(qe) - tOrigin + 0.35);
          notes.push({
            pitch: clamp(n.pitch, 21, 108),
            hand,
            t,
            endT: eT,
            dur: eT - t,
            vel: clamp((n.vel || 78) / 127, 0.25, 1.0),
            triggered: false
          });
        }
      };
      pushList(V.rh, 'RH');
      pushList(V.lh, 'LH');
      if (!notes.length && V.parts && V.parts.length) {
        const fp = V.parts.find(p => !p.hidden && !p.drum && p.notes && p.notes.length);
        if (fp) pushList(fp.notes, 'RH');
      }
      st.totalDur = Math.max(2, (tEnd - tOrigin) + 2.0);
    }
    notes.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
    st.notes = notes;

    // B. 小節線時間表
    const barTimes = [];
    for (let b = bA - 1; b <= bB; b++) {
      barTimes.push({ bar: b + 1, t: Math.max(0, tOfQ(b * B) - tOrigin) + 0.35 });
    }
    st.barStartTimes = barTimes;

    // C. 簡譜＋卡拉 OK 逐字歌詞樂句（每 2 小節一句，乾淨易讀）
    st.jpPhrases = buildJianpuKaraokePhrases(V, bA, bB, B, tOfQ, tOrigin);
    st.particles = [];
    st.rings = [];
    st.keyGlow.fill(0);
    return notes.length > 0;
  }

  function buildJianpuKaraokePhrases(V, bA, bB, B, tOfQ, tOrigin) {
    if (typeof Jianpu === 'undefined' || !Jianpu.pieceToTokens) return [];
    const prefs = Jianpu.getPrefs ? Jianpu.getPrefs() : { verse: 0 };
    const verse = prefs.verse || 0;

    let barsSrc = V.rhBars || [];
    const parts = (V.parts || []).filter(p => !p.hidden && !p.drum);
    const voc = parts.find(p => /人聲|vocal|voice|sing|melody|主唱/i.test(p.label || ''));
    if (voc && voc.bars && voc.bars.length) barsSrc = voc.bars;
    else if (!V.rh.length && parts.length && parts[0].bars) barsSrc = parts[0].bars;

    const k0 = V.key || { fifths: 0 };
    const tonicPc = ((k0.fifths * 7) % 12 + 12) % 12;
    const useFlat = k0.fifths < 0 || V.accPref === 'flat';
    let baseMidi = tonicPc <= 6 ? 60 + tonicPc : 48 + tonicPc;
    const psAll = [];
    for (let b = bA - 1; b < bB; b++) {
      for (const p of (barsSrc[b] || [])) if (!p.rest && p.pitches && p.pitches.length) psAll.push(Math.max(...p.pitches));
    }
    if (psAll.length) {
      psAll.sort((a, c) => a - c);
      const med = psAll[psAll.length >> 1];
      while (med < baseMidi - 7) baseMidi -= 12;
      while (med > baseMidi + 14) baseMidi += 12;
    }

    const phrases = [];
    const stepBars = st.aspect === '9:16' ? 2 : 4;
    for (let b0 = bA - 1; b0 < bB; b0 += stepBars) {
      const b1 = Math.min(bB - 1, b0 + stepBars - 1);
      const toks = [];
      for (let b = b0; b <= b1; b++) {
        for (const p of (barsSrc[b] || [])) {
          const pieceToks = Jianpu.pieceToTokens(p, b, baseMidi, useFlat);
          const nCount = Math.max(1, pieceToks.length);
          const pStartQ = b * B + (p.pos || 0) / 4;
          const pDurQ = Math.max(0.25, (p.d || 2) / 4);
          pieceToks.forEach((tk, idx) => {
            const tq0 = pStartQ + (pDurQ * idx) / nCount;
            const tq1 = pStartQ + (pDurQ * (idx + 1)) / nCount;
            const ly = (!tk.rest && !tk.dash && tk.isMain && tk.piece && tk.piece.notes)
              ? (((tk.piece.notes.find(n => n.ly && n.ly[verse]) || {}).ly || [])[verse] || '')
              : '';
            toks.push({
              text: tk.text,
              acc: tk.acc || '',
              oct: tk.oct || 0,
              ul: tk.ul || 0,
              dot: !!tk.dot,
              rest: !!tk.rest,
              ly,
              t: Math.max(0, tOfQ(tq0) - tOrigin) + 0.35,
              endT: Math.max(0, tOfQ(tq1) - tOrigin) + 0.35
            });
          });
        }
      }
      if (toks.length) {
        phrases.push({
          startBar: b0 + 1,
          endBar: b1 + 1,
          startT: Math.max(0, tOfQ(b0 * B) - tOrigin) + 0.35,
          endT: Math.max(0, tOfQ((b1 + 1) * B) - tOrigin) + 0.35,
          tokens: toks
        });
      }
    }
    return phrases;
  }

  /* ==================== 2. 預先準備音軌 AudioBuffer（聲畫 100% 同步關鍵） ==================== */
  async function prepareAudioBuffer(onProg) {
    const V = S.arr;
    const B = V.B || 4;
    const qMin = (st.fromBar - 1) * B;
    const qMax = st.toBar * B;
    const tOfQ = getBeatTimeFn(st.audioSrc);
    const tOrigin = tOfQ(qMin);
    const tEnd = tOfQ(qMax);

    // 來源 1：原曲錄音
    if (st.audioSrc === 'original') {
      if (!S.audioFile) throw new Error('目前未上載原曲錄音檔，請改選「樂譜合成三角琴聲」或先上載原曲！');
      if (onProg) onProg(0.10, '解碼並裁切原曲音軌…');
      const fullAb = await decodeAny(S.audioFile);
      const sr = fullAb.sampleRate;
      const startSamp = clamp(Math.floor(tOrigin * sr), 0, fullAb.length - 1);
      const endSamp = clamp(Math.ceil((tEnd + 1.4) * sr), startSamp + sr, fullAb.length);
      const padHead = Math.floor(0.35 * sr);
      const outLen = padHead + (endSamp - startSamp);
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const octx = new OAC(2, outLen, sr);
      const outBuf = octx.createBuffer(2, outLen, sr);
      for (let ch = 0; ch < 2; ch++) {
        const src = fullAb.getChannelData(Math.min(ch, fullAb.numberOfChannels - 1));
        const dst = outBuf.getChannelData(ch);
        for (let i = startSamp, j = padHead; i < endSamp && j < outLen; i++, j++) {
          dst[j] = src[i];
        }
      }
      st.totalDur = outLen / sr;
      return outBuf;
    }

    // 來源 2：階段五修音後音軌
    if (st.audioSrc === 'polished') {
      const pol = (window.Masterclass && Masterclass.getPolishedTrack) ? Masterclass.getPolishedTrack() : null;
      if (pol && pol.audioBuf) {
        if (onProg) onProg(0.15, '讀取階段五美化母帶音軌…');
        st.totalDur = pol.audioBuf.duration;
        return pol.audioBuf;
      }
      if (pol && pol.hasMidi && window.Masterclass && Masterclass.renderPolishedAudioBuffer) {
        if (onProg) onProg(0.12, '合成階段五修音後鋼琴音軌（含暖聲 EQ＋殘響）…');
        const ab = await Masterclass.renderPolishedAudioBuffer(p => { if (onProg) onProg(0.12 + p * 0.16, '合成修音鋼琴音軌…'); });
        // 補 0.35s 前導對齊瀑布流起點
        const sr = ab.sampleRate;
        const pad = Math.floor(0.35 * sr);
        const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        const octx = new OAC(2, ab.length + pad, sr);
        const out = octx.createBuffer(2, ab.length + pad, sr);
        for (let c = 0; c < 2; c++) {
          out.getChannelData(c).set(ab.getChannelData(Math.min(c, ab.numberOfChannels - 1)), pad);
        }
        st.totalDur = out.duration;
        return out;
      }
      throw new Error('尚未有階段五修音音軌：請先喺「✨ AI 修音」載入或美化一段演奏，或者改選「樂譜合成三角琴聲」！');
    }

    // 來源 3：樂譜合成三角琴聲（Tone.Offline 渲染所選範圍）
    if (onProg) onProg(0.08, '離線合成三角琴音軌（Salamander Grand Piano＋音樂廳殘響）…');
    if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
    const dur = Math.max(2.0, st.totalDur);
    const buf = await Tone.Offline(async () => {
      const eq = new Tone.EQ3({ low: 1.5, mid: 0.2, high: -0.4 }).toDestination();
      const verb = new Tone.Reverb({ decay: 2.3, wet: 0.24 }).connect(eq);
      try { await verb.ready; } catch (e) {}
      const pno = new Tone.Sampler({ urls: SAL, baseUrl: SAL_BASE, release: 1.15 }).connect(verb);
      await Tone.loaded();
      for (const n of st.notes) {
        pno.triggerAttackRelease(
          Tone.Frequency(n.pitch, 'midi').toNote(),
          clamp(n.dur, 0.08, 2.8),
          Math.max(0.02, n.t),
          clamp(n.vel, 0.2, 0.95)
        );
      }
    }, dur, 2, 44100);
    return buf.get();
  }

  /* ==================== 3. MV 高清特效渲染引擎（88 鍵＋尾焰粒子＋滾動五線譜／卡拉 OK 簡譜） ==================== */
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function build88KeyLayout(W, kbY, kbH) {
    // 完整 88 鍵：MIDI 21 (A0) .. 108 (C8)，共 52 個白鍵
    const whites = [];
    for (let p = 21; p <= 108; p++) if (!isBlack(p)) whites.push(p);
    const kw = W / whites.length;
    const bw = kw * 0.62;
    const bh = kbH * 0.62;
    const map = new Map();
    const list = [];
    whites.forEach((p, idx) => {
      const r = { pitch: p, isBlack: false, x: idx * kw, y: kbY, w: kw, h: kbH };
      map.set(p, r);
      list.push(r);
    });
    for (let p = 21; p <= 108; p++) {
      if (!isBlack(p)) continue;
      const lw = map.get(p - 1);
      if (!lw) continue;
      const r = { pitch: p, isBlack: true, x: lw.x + kw - bw * 0.5, y: kbY, w: bw, h: bh };
      map.set(p, r);
      list.push(r);
    }
    return { map, list, kw };
  }

  function spawnMvHitBurst(x, y, w, th, isLH) {
    if (!st.sparks) return;
    const col = isLH ? th.lhBot : th.rhBot;
    st.rings.push({ x: x + w * 0.5, y, r: 4, maxR: Math.max(26, w * 2.4), life: 0, maxLife: 0.42, color: col });
    const cnt = 11;
    for (let i = 0; i < cnt; i++) {
      if (st.particles.length >= 240) st.particles.shift();
      const ang = -Math.PI * (0.08 + Math.random() * 0.84);
      const spd = 90 + Math.random() * 210;
      const palette = [th.sparkA, th.sparkB, th.sparkC];
      st.particles.push({
        x: x + Math.random() * w,
        y: y - 2,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.34,
        color: palette[i % 3],
        size: 2.2 + Math.random() * 3.0
      });
    }
  }

  function drawBackground(ctx, W, H, t, th) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, th.bgStops[0]);
    grad.addColorStop(0.55, th.bgStops[1]);
    grad.addColorStop(1, th.bgStops[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (st.theme === 'aurora') {
      // 動態極光光帶
      ctx.save();
      for (let k = 0; k < 2; k++) {
        const cx = W * (0.3 + 0.4 * k + 0.12 * Math.sin(t * (0.4 + k * 0.2) + k));
        const cy = H * (0.28 + 0.08 * Math.cos(t * 0.35 + k * 2));
        const rad = Math.max(W, H) * 0.48;
        const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, rad);
        g.addColorStop(0, k === 0 ? 'rgba(6,182,212,0.18)' : 'rgba(168,85,247,0.16)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    } else if (st.theme === 'starry') {
      ctx.save();
      for (const s of st.stars) {
        const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.spd + s.ph));
        ctx.globalAlpha = a;
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (st.theme === 'hall') {
      // 溫暖聚光燈與微光塵粒
      ctx.save();
      const spot = ctx.createRadialGradient(W * 0.5, 0, 20, W * 0.5, H * 0.35, Math.max(W, H) * 0.72);
      spot.addColorStop(0, 'rgba(251,191,36,0.22)');
      spot.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spot;
      ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 36; i++) {
        const s = st.stars[i];
        const y = ((s.y - t * 0.015) % 0.85 + 0.85) % 0.85;
        ctx.globalAlpha = 0.22 + 0.35 * Math.sin(t * s.spd + s.ph);
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(s.x * W, y * H, s.r * 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawScrollingGrandStaff(ctx, W, boxY, boxH, curT, th) {
    // 100% 原生高清雙譜表（絕不污染 Canvas，captureStream 完全相容！）
    const padX = Math.round(W * 0.035);
    const x0 = padX, bw = W - padX * 2;
    ctx.save();
    roundRect(ctx, x0, boxY, bw, boxH, 14);
    ctx.fillStyle = th.cardBg;
    ctx.fill();
    ctx.strokeStyle = th.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();

    const sp = clamp(boxH / 16.5, 6.5, 13); // 五線譜線距
    const trebleMid = boxY + boxH * 0.32;    // B4 (MIDI 71)
    const bassMid = boxY + boxH * 0.72;      // D3 (MIDI 50)
    const drawFiveLines = midY => {
      ctx.strokeStyle = th.staffLine;
      ctx.lineWidth = 1.1;
      for (let k = -2; k <= 2; k++) {
        const y = midY + k * sp;
        ctx.beginPath();
        ctx.moveTo(x0 + 18, y);
        ctx.lineTo(x0 + bw - 18, y);
        ctx.stroke();
      }
    };
    drawFiveLines(trebleMid);
    drawFiveLines(bassMid);

    // 譜號標示
    ctx.fillStyle = th.staffInk;
    ctx.font = `700 ${Math.round(sp * 3.2)}px "Times New Roman",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('𝄞', x0 + 38, trebleMid + sp * 0.2);
    ctx.font = `700 ${Math.round(sp * 2.5)}px "Times New Roman",serif`;
    ctx.fillText('𝄢', x0 + 38, bassMid - sp * 0.15);

    // 水平捲動時間窗口（游標位於左側 24%，前方預覽未來音符）
    const playheadX = x0 + Math.max(88, bw * 0.24);
    const pxPerSec = bw / (st.aspect === '9:16' ? 4.4 : 7.2);

    // 小節線
    ctx.strokeStyle = th.staffLine;
    ctx.lineWidth = 1.2;
    ctx.font = `600 ${Math.round(sp * 1.15)}px sans-serif`;
    ctx.textAlign = 'left';
    for (const bm of st.barStartTimes) {
      const bx = playheadX + (bm.t - curT) * pxPerSec;
      if (bx < x0 + 62 || bx > x0 + bw - 12) continue;
      ctx.beginPath();
      ctx.moveTo(bx, trebleMid - 2 * sp);
      ctx.lineTo(bx, bassMid + 2 * sp);
      ctx.stroke();
      ctx.fillStyle = th.textSub;
      ctx.fillText(String(bm.bar), bx + 4, trebleMid - 2.6 * sp);
    }

    // MIDI 音高轉五線譜垂直位置（按白鍵音階步數）
    const diatIdx = m => {
      const oct = Math.floor(m / 12) - 1;
      const stepMap = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
      return oct * 7 + stepMap[m % 12];
    };
    const b4Steps = diatIdx(71);
    const d3Steps = diatIdx(50);

    for (const n of st.notes) {
      const nx = playheadX + (n.t - curT) * pxPerSec;
      if (nx < x0 + 62 || nx > x0 + bw - 12) continue;
      const isActive = curT >= n.t && curT <= n.endT;
      const isBass = n.hand === 'LH' || n.pitch < 60;
      const refMid = isBass ? bassMid : trebleMid;
      const refStep = isBass ? d3Steps : b4Steps;
      const dy = -(diatIdx(n.pitch) - refStep) * (sp * 0.5);
      const ny = clamp(refMid + dy, boxY + 10, boxY + boxH - 10);

      // 加線（若超出五線上下）
      if (Math.abs(ny - refMid) > sp * 2.4) {
        ctx.strokeStyle = th.staffLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(nx - sp * 0.85, ny);
        ctx.lineTo(nx + sp * 0.85, ny);
        ctx.stroke();
      }

      // 符頭＋符幹
      const col = isActive ? (isBass ? th.lhBot : th.rhBot) : th.staffInk;
      ctx.fillStyle = col;
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.ellipse(nx, ny, sp * 0.56, sp * 0.42, -0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.6;
      const stemUp = ny >= refMid;
      ctx.beginPath();
      ctx.moveTo(nx + (stemUp ? sp * 0.48 : -sp * 0.48), ny);
      ctx.lineTo(nx + (stemUp ? sp * 0.48 : -sp * 0.48), ny + (stemUp ? -sp * 2.6 : sp * 2.6));
      ctx.stroke();
    }

    // 發光同步游標紅／青線
    ctx.strokeStyle = th.hitLine;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(playheadX, boxY + 8);
    ctx.lineTo(playheadX, boxY + boxH - 8);
    ctx.stroke();
    ctx.restore();
  }

  function drawJianpuKaraokeOverlay(ctx, W, boxY, boxH, curT, th) {
    const padX = Math.round(W * 0.035);
    const x0 = padX, bw = W - padX * 2;
    ctx.save();
    roundRect(ctx, x0, boxY, bw, boxH, 14);
    ctx.fillStyle = th.cardBg;
    ctx.fill();
    ctx.strokeStyle = th.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const phrases = st.jpPhrases;
    if (!phrases.length) {
      ctx.fillStyle = th.textSub;
      ctx.font = `600 ${Math.round(boxH * 0.16)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('（暫無簡譜旋律資料）', W * 0.5, boxY + boxH * 0.5);
      ctx.restore();
      return;
    }

    let pIdx = phrases.findIndex(p => curT >= p.startT - 0.15 && curT < p.endT);
    if (pIdx < 0) pIdx = curT < phrases[0].startT ? 0 : phrases.length - 1;
    const curP = phrases[pIdx];
    const nextP = phrases[pIdx + 1] || null;

    const toks = curP.tokens;
    const nT = Math.max(1, toks.length);
    const usableW = bw - 48;
    const stepX = usableW / nT;
    const digFs = clamp(Math.round(Math.min(boxH * 0.23, stepX * 0.85)), 16, 40);
    const lyFs = clamp(Math.round(Math.min(boxH * 0.21, stepX * 0.82)), 15, 34);
    const yDig = boxY + boxH * 0.34;
    const yLy = boxY + boxH * 0.68;

    toks.forEach((tk, idx) => {
      const cx = x0 + 24 + stepX * (idx + 0.5);
      const isNow = curT >= tk.t && curT <= tk.endT;
      const isPast = curT > tk.endT;

      if (isNow) {
        roundRect(ctx, cx - stepX * 0.44, boxY + boxH * 0.10, stepX * 0.88, boxH * 0.72, 9);
        ctx.fillStyle = th.light ? 'rgba(13,148,136,0.16)' : 'rgba(56,189,248,0.22)';
        ctx.fill();
      }

      // 簡譜數字＋八度點＋減時底線
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${digFs}px "Georgia","Times New Roman",serif`;
      ctx.fillStyle = isNow ? th.sparkC : isPast ? th.rhBot : th.textMain;
      const digStr = (tk.acc || '') + tk.text + (tk.dot ? '·' : '');
      ctx.fillText(digStr, cx, yDig);

      if (tk.oct > 0) {
        ctx.font = `700 ${Math.round(digFs * 0.42)}px sans-serif`;
        ctx.fillText('•'.repeat(Math.min(2, tk.oct)), cx, yDig - digFs * 0.65);
      } else if (tk.oct < 0) {
        ctx.font = `700 ${Math.round(digFs * 0.42)}px sans-serif`;
        ctx.fillText('•'.repeat(Math.min(2, -tk.oct)), cx, yDig + digFs * 0.72);
      }
      if (tk.ul > 0) {
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 2;
        for (let u = 0; u < Math.min(2, tk.ul); u++) {
          const uy = yDig + digFs * 0.52 + u * 4;
          ctx.beginPath();
          ctx.moveTo(cx - digFs * 0.34, uy);
          ctx.lineTo(cx + digFs * 0.34, uy);
          ctx.stroke();
        }
      }

      // 卡拉 OK 逐字高亮歌詞
      if (tk.ly) {
        ctx.font = `700 ${lyFs}px -apple-system,BlinkMacSystemFont,"PingFang HK","Microsoft JhengHei",sans-serif`;
        ctx.fillStyle = isNow ? th.sparkC : isPast ? th.rhBot : th.textSub;
        ctx.fillText(tk.ly, cx, yLy);
      }
    });

    // 右下角預覽下一句歌詞／小節號
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.font = `600 ${Math.max(12, Math.round(boxH * 0.11))}px sans-serif`;
    ctx.fillStyle = th.textSub;
    const nextLyStr = nextP ? nextP.tokens.map(t => t.ly).filter(Boolean).join('').slice(0, 18) : '';
    const footLbl = nextLyStr ? `下一句：${nextLyStr}` : `第 ${curP.startBar}–${curP.endBar} 小節`;
    ctx.fillText(footLbl, x0 + bw - 14, boxY + boxH - 8);
    ctx.restore();
  }

  function renderMvFrame(canvas, curT, dt) {
    const W = canvas.width, H = canvas.height;
    const ctx = canvas.getContext('2d');
    const th = THEMES[st.theme] || THEMES.aurora;
    const isVert = H > W;

    drawBackground(ctx, W, H, curT, th);

    // 版面配置比例（橫度 16:9 與 直度 9:16 各自最佳化）
    const titleH = Math.round(H * (isVert ? 0.08 : 0.095));
    const hasOverlay = st.overlay !== 'none';
    const overlayH = hasOverlay ? Math.round(H * (isVert ? 0.165 : 0.22)) : 0;
    const kbH = Math.round(H * (isVert ? 0.135 : 0.19));
    const kbY = H - kbH;
    const fallTop = titleH + overlayH + (hasOverlay ? 14 : 6);
    const fallH = Math.max(80, kbY - fallTop);
    const visSec = isVert ? 3.2 : 2.55;
    const pxPerSec = fallH / visSec;

    const layout88 = build88KeyLayout(W, kbY, kbH);

    // 淡出按鍵餘光與粒子
    for (let p = 21; p <= 108; p++) {
      if (st.keyGlow[p] > 0) st.keyGlow[p] = Math.max(0, st.keyGlow[p] - dt * 3.2);
    }
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const pt = st.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) { st.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 380 * dt;
    }
    for (let i = st.rings.length - 1; i >= 0; i--) {
      const rg = st.rings[i];
      rg.life += dt;
      if (rg.life >= rg.maxLife) { st.rings.splice(i, 1); continue; }
      rg.r = 4 + (rg.maxR - 4) * (rg.life / rg.maxLife);
    }

    // 1. 淡淡八度軌道線
    for (const kr of layout88.list) {
      if (!kr.isBlack && kr.pitch % 12 === 0) {
        ctx.strokeStyle = th.light ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.07)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(kr.x, fallTop);
        ctx.lineTo(kr.x, kbY);
        ctx.stroke();
      }
    }

    // 2. 瀑布流音符塊（帶尾焰與即時觸發火花）
    const activePitchColor = new Map();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, fallTop - 8, W, fallH + 10);
    ctx.clip();

    for (const n of st.notes) {
      if (n.endT < curT - 0.15) continue;
      if (n.t > curT + visSec + 0.1) break;
      const kr = layout88.map.get(n.pitch);
      if (!kr) continue;

      const yBot = kbY - (n.t - curT) * pxPerSec;
      const yTop = kbY - (n.endT - curT) * pxPerSec;
      const hBlock = Math.max(10, yBot - yTop);
      const pad = kr.isBlack ? 0.8 : 1.2;
      const bx = kr.x + pad;
      const bw = Math.max(3, kr.w - pad * 2);
      const isLH = n.hand === 'LH';
      const isHitting = curT >= n.t && curT <= n.endT;

      if (isHitting) {
        activePitchColor.set(n.pitch, isLH ? th.lhBot : th.rhBot);
        st.keyGlow[n.pitch] = 1.0;
        if (!n.triggered) {
          n.triggered = true;
          spawnMvHitBurst(bx, kbY, bw, th, isLH);
        }
      }

      // 向上尾焰光暈（Comet Trail）
      if (st.glow) {
        const tailH = Math.min(70, hBlock * 0.75 + 24);
        const tGrad = ctx.createLinearGradient(0, yTop - tailH, 0, yTop);
        tGrad.addColorStop(0, 'rgba(0,0,0,0)');
        tGrad.addColorStop(1, isLH ? th.lhTop : th.rhTop);
        ctx.save();
        ctx.globalAlpha = th.light ? 0.16 : 0.34;
        ctx.fillStyle = tGrad;
        ctx.fillRect(bx, yTop - tailH, bw, tailH);
        ctx.restore();
      }

      // 主音符方塊
      const bGrad = ctx.createLinearGradient(bx, yTop, bx, yBot);
      bGrad.addColorStop(0, isLH ? th.lhTop : th.rhTop);
      bGrad.addColorStop(1, isLH ? th.lhBot : th.rhBot);
      ctx.save();
      if (st.glow && isHitting) {
        ctx.shadowColor = isLH ? th.lhBot : th.rhBot;
        ctx.shadowBlur = 18;
      }
      roundRect(ctx, bx, yTop, bw, hBlock, Math.min(6, bw * 0.42));
      ctx.fillStyle = bGrad;
      ctx.fill();
      ctx.strokeStyle = isHitting ? '#ffffff' : 'rgba(255,255,255,0.42)';
      ctx.lineWidth = isHitting ? 1.8 : 0.9;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    // 3. 發光判定光帶（琴鍵上方光柱）
    if (st.glow) {
      for (const kr of layout88.list) {
        const gVal = st.keyGlow[kr.pitch];
        if (gVal <= 0.02) continue;
        const beamH = Math.round(fallH * 0.28);
        const bg = ctx.createLinearGradient(0, kbY - beamH, 0, kbY);
        bg.addColorStop(0, 'rgba(0,0,0,0)');
        bg.addColorStop(1, activePitchColor.get(kr.pitch) || th.hitLine);
        ctx.save();
        ctx.globalAlpha = gVal * (th.light ? 0.22 : 0.38);
        ctx.fillStyle = bg;
        ctx.fillRect(kr.x, kbY - beamH, kr.w, beamH);
        ctx.restore();
      }
    }

    // 發光地平線
    ctx.save();
    const hl = ctx.createLinearGradient(0, kbY - 8, 0, kbY + 2);
    hl.addColorStop(0, 'rgba(0,0,0,0)');
    hl.addColorStop(0.7, th.hitLine);
    hl.addColorStop(1, '#ffffff');
    ctx.fillStyle = hl;
    ctx.fillRect(0, kbY - 7, W, 8);
    ctx.restore();

    // 4. 波紋與粒子火花
    for (const rg of st.rings) {
      const a = 1 - rg.life / rg.maxLife;
      ctx.save();
      ctx.globalAlpha = a * 0.78;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 2.4 * a;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const pt of st.particles) {
      const a = 1 - pt.life / pt.maxLife;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 5. 底部 88 鍵發光鋼琴
    ctx.fillStyle = '#07090f';
    ctx.fillRect(0, kbY, W, kbH);
    for (const kr of layout88.list) {
      if (kr.isBlack) continue;
      const col = activePitchColor.get(kr.pitch);
      const wg = ctx.createLinearGradient(0, kr.y, 0, kr.y + kr.h);
      if (col) {
        wg.addColorStop(0, col);
        wg.addColorStop(0.75, '#ffffff');
        wg.addColorStop(1, col);
      } else {
        wg.addColorStop(0, '#ffffff');
        wg.addColorStop(0.88, '#e5e7eb');
        wg.addColorStop(1, '#cbd5e1');
      }
      ctx.fillStyle = wg;
      ctx.fillRect(kr.x + 0.4, kr.y + 1, Math.max(1, kr.w - 0.8), kr.h - 1);
      if (st.showKeyLab && kr.pitch % 12 === 0 && kr.w >= 11) {
        ctx.fillStyle = col ? '#0f172a' : '#64748b';
        ctx.font = `700 ${Math.max(8, Math.round(kr.w * 0.55))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('C' + (Math.floor(kr.pitch / 12) - 1), kr.x + kr.w * 0.5, kr.y + kr.h - 5);
      }
    }
    for (const kr of layout88.list) {
      if (!kr.isBlack) continue;
      const col = activePitchColor.get(kr.pitch);
      const bg = ctx.createLinearGradient(0, kr.y, 0, kr.y + kr.h);
      if (col) {
        bg.addColorStop(0, '#1e293b');
        bg.addColorStop(1, col);
      } else {
        bg.addColorStop(0, '#1f2937');
        bg.addColorStop(0.85, '#090d14');
        bg.addColorStop(1, '#334155');
      }
      roundRect(ctx, kr.x, kr.y + 1, kr.w, kr.h, 2.5);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // 6. 頂部標題與演奏者浮水印
    const padX = Math.round(W * 0.035);
    const titleStr = st.watermarkTitle || ((typeof S !== 'undefined' && S) && S.title) || '未命名';
    const authorStr = st.watermarkAuthor || '';
    ctx.save();
    ctx.textBaseline = 'middle';
    const tFs = Math.round(clamp(titleH * 0.44, 20, 44));
    ctx.font = `800 ${tFs}px -apple-system,BlinkMacSystemFont,"PingFang HK","Microsoft JhengHei",sans-serif`;
    ctx.fillStyle = th.textMain;
    ctx.textAlign = isVert ? 'center' : 'left';
    ctx.fillText(titleStr, isVert ? W * 0.5 : padX, titleH * (authorStr && isVert ? 0.38 : 0.52));

    if (authorStr) {
      const aFs = Math.round(clamp(titleH * 0.25, 13, 24));
      ctx.font = `600 ${aFs}px -apple-system,BlinkMacSystemFont,"PingFang HK","Microsoft JhengHei",sans-serif`;
      ctx.fillStyle = th.textSub;
      ctx.textAlign = isVert ? 'center' : 'right';
      ctx.fillText(authorStr, isVert ? W * 0.5 : (W - padX), titleH * (isVert ? 0.76 : 0.54));
    }
    ctx.restore();

    // 7. 上方同步覆蓋層（滾動五線譜 或 簡譜＋卡拉 OK 逐字歌詞）
    if (st.overlay === 'staff') {
      drawScrollingGrandStaff(ctx, W, titleH + 4, overlayH, curT, th);
    } else if (st.overlay === 'jianpu') {
      drawJianpuKaraokeOverlay(ctx, W, titleH + 4, overlayH, curT, th);
    }
  }

  /* ==================== 4. 預覽動畫 & 一鍵匯出影片（MediaRecorder） ==================== */
  function pickBestVideoMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    const cands = [
      { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264)' },
      { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
      { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9 + Opus)' },
      { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8 + Opus)' },
      { mime: 'video/webm', ext: 'webm', label: 'WebM' }
    ];
    for (const c of cands) {
      try {
        if (MediaRecorder.isTypeSupported(c.mime)) return c;
      } catch (e) {}
    }
    return { mime: '', ext: 'webm', label: 'WebM' };
  }

  function stopPlaybackOrRecord() {
    st.cancelled = true;
    if (st.rafId) { cancelAnimationFrame(st.rafId); st.rafId = 0; }
    if (st.recorder && st.recorder.state !== 'inactive') {
      try { st.recorder.stop(); } catch (e) {}
    }
    st.recorder = null;
    if (st.audioSource) {
      try { st.audioSource.stop(); } catch (e) {}
      st.audioSource = null;
    }
    if (st.audioCtx) {
      try { st.audioCtx.close(); } catch (e) {}
      st.audioCtx = null;
    }
    st.mode = 'idle';
    syncActionButtons();
  }

  function drawStaticPoster() {
    const canvas = $v('mvPreviewCanvas');
    if (!canvas) return;
    canvas.width = st.resW;
    canvas.height = st.resH;
    buildTimelineData();
    const previewT = st.notes.length ? (st.notes[0].t + 0.15) : 0.5;
    for (const n of st.notes) n.triggered = false;
    renderMvFrame(canvas, previewT, 0.016);
  }

  async function startPreview() {
    stopPlaybackOrRecord();
    if (!buildTimelineData()) { alert('所選小節範圍內無音符，請調整範圍！'); return; }
    const canvas = $v('mvPreviewCanvas');
    canvas.width = st.resW;
    canvas.height = st.resH;

    const pw = $v('mvProgWrap'), pf = $v('mvProgFill'), pt = $v('mvProgText');
    if (pw) pw.hidden = false;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };

    try {
      st.cancelled = false;
      st.mode = 'preview';
      syncActionButtons();
      const ab = await prepareAudioBuffer(setP);
      if (st.cancelled) return;
      if (pw) pw.hidden = true;

      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const src = ctx.createBufferSource();
      src.buffer = ab;
      src.connect(ctx.destination);
      st.audioCtx = ctx;
      st.audioSource = src;
      for (const n of st.notes) n.triggered = false;
      st.particles = [];
      st.rings = [];
      st.keyGlow.fill(0);

      const startT = ctx.currentTime + 0.06;
      st.previewStartCtxT = startT;
      st.previewDuration = Math.min(ab.duration, st.totalDur);
      st.lastDrawT = 0;
      src.start(startT);

      const loop = () => {
        if (st.mode !== 'preview' || !st.audioCtx) return;
        const curT = Math.max(0, st.audioCtx.currentTime - st.previewStartCtxT);
        const dt = clamp(curT - st.lastDrawT, 0.001, 0.05);
        st.lastDrawT = curT;
        renderMvFrame(canvas, curT, dt);
        if (curT >= st.previewDuration) {
          stopPlaybackOrRecord();
          return;
        }
        st.rafId = requestAnimationFrame(loop);
      };
      st.rafId = requestAnimationFrame(loop);
    } catch (err) {
      stopPlaybackOrRecord();
      if (pw) pw.hidden = true;
      alert('預覽失敗：' + (err.message || err));
    }
  }

  async function startExportVideo() {
    if (typeof MediaRecorder === 'undefined') {
      alert('目前瀏覽器唔支援 MediaRecorder 影片錄製，建議使用最新版 Chrome 或 Edge。');
      return;
    }
    stopPlaybackOrRecord();
    if (!buildTimelineData()) { alert('所選小節範圍內無音符，請調整範圍！'); return; }

    const canvas = $v('mvPreviewCanvas');
    canvas.width = st.resW;
    canvas.height = st.resH;

    const pw = $v('mvProgWrap'), pf = $v('mvProgFill'), pt = $v('mvProgText');
    if (pw) pw.hidden = false;
    if ($v('mvResultBox')) $v('mvResultBox').hidden = true;
    const setP = (v, msg) => {
      if (pf) pf.style.width = `${Math.round(clamp(v, 0, 1) * 100)}%`;
      if (pt) pt.textContent = msg;
    };

    try {
      st.cancelled = false;
      st.mode = 'recording';
      syncActionButtons();
      const ab = await prepareAudioBuffer(setP);
      if (st.cancelled) return;

      const bestFmt = pickBestVideoMime();
      st.recordMime = bestFmt.mime;

      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const dest = ctx.createMediaStreamDestination();
      const src = ctx.createBufferSource();
      src.buffer = ab;
      src.connect(dest);
      // 同步輕微監聽（-8dB），避免錄製期間完全冇聲唔知進度
      const mon = ctx.createGain();
      mon.gain.value = 0.35;
      src.connect(mon);
      mon.connect(ctx.destination);

      const videoStream = canvas.captureStream(st.fps);
      const combined = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...dest.stream.getAudioTracks()
      ]);

      const recOpts = { videoBitsPerSecond: st.resW >= 1920 || st.resH >= 1920 ? 8000000 : 5000000 };
      if (bestFmt.mime) recOpts.mimeType = bestFmt.mime;
      const recorder = new MediaRecorder(combined, recOpts);

      st.audioCtx = ctx;
      st.audioSource = src;
      st.recorder = recorder;
      st.recordedChunks = [];

      recorder.ondataavailable = ev => {
        if (ev.data && ev.data.size > 0) st.recordedChunks.push(ev.data);
      };

      const donePromise = new Promise(resolve => {
        recorder.onstop = () => resolve();
      });

      for (const n of st.notes) n.triggered = false;
      st.particles = [];
      st.rings = [];
      st.keyGlow.fill(0);

      const dur = Math.min(ab.duration, st.totalDur);
      const startT = ctx.currentTime + 0.08;
      st.lastDrawT = 0;

      // 先畫第一幀確保 video stream 有有效首幀
      renderMvFrame(canvas, 0, 0.016);
      recorder.start(250);
      src.start(startT);

      const tick = () => {
        if (st.mode !== 'recording' || !st.audioCtx || st.cancelled) return;
        const curT = Math.max(0, st.audioCtx.currentTime - startT);
        const dt = clamp(curT - st.lastDrawT, 0.001, 0.05);
        st.lastDrawT = curT;
        renderMvFrame(canvas, curT, dt);

        const pct = clamp(curT / Math.max(0.5, dur), 0, 1);
        setP(0.25 + pct * 0.72, `🎬 錄製聲畫同步 MV 中… ${Math.round(pct * 100)}%（${curT.toFixed(1)}s / ${dur.toFixed(1)}s）`);

        if (curT >= dur) {
          if (recorder.state !== 'inactive') recorder.stop();
          return;
        }
        st.rafId = requestAnimationFrame(tick);
      };
      st.rafId = requestAnimationFrame(tick);

      await donePromise;
      if (st.cancelled) {
        if (pw) pw.hidden = true;
        return;
      }

      const blobType = bestFmt.mime || (st.recordedChunks[0] && st.recordedChunks[0].type) || 'video/webm';
      const blob = new Blob(st.recordedChunks, { type: blobType });
      st.recordBlob = blob;
      if (st.recordUrl) URL.revokeObjectURL(st.recordUrl);
      st.recordUrl = URL.createObjectURL(blob);

      stopPlaybackOrRecord();
      setP(1.0, `✅ MV 匯出完成！（${(blob.size / (1024 * 1024)).toFixed(2)} MB · ${bestFmt.label}）`);
      setTimeout(() => { if (pw) pw.hidden = true; }, 1000);

      if ($v('mvFormatBadge')) $v('mvFormatBadge').textContent = `${st.resW}×${st.resH} · ${bestFmt.label} · ${(blob.size / (1024 * 1024)).toFixed(2)} MB`;
      if ($v('mvPreviewVideo')) $v('mvPreviewVideo').src = st.recordUrl;
      if ($v('mvResultBox')) $v('mvResultBox').hidden = false;
      if ($v('mvDownloadBtn')) {
        $v('mvDownloadBtn').onclick = () => {
          const slug = (st.watermarkTitle || ((typeof S !== 'undefined' && S) && S.title) || 'piano_mv').replace(/[\\/:*?"<>|]/g, '_');
          const a = document.createElement('a');
          a.href = st.recordUrl;
          a.download = `${slug}_${st.aspect === '9:16' ? '9x16' : '16x9'}.${bestFmt.ext}`;
          document.body.appendChild(a);
          a.click();
          setTimeout(() => a.remove(), 200);
        };
      }
    } catch (err) {
      console.error(err);
      stopPlaybackOrRecord();
      if (pw) pw.hidden = true;
      alert('錄製 MV 失敗：' + (err.message || err));
    }
  }

  function syncActionButtons() {
    const busy = st.mode !== 'idle';
    if ($v('mvPlayPrevBtn')) $v('mvPlayPrevBtn').disabled = busy;
    if ($v('mvRecordBtn')) $v('mvRecordBtn').disabled = busy;
    if ($v('mvStopPrevBtn')) $v('mvStopPrevBtn').disabled = st.mode !== 'preview';
    if ($v('mvCancelRecBtn')) $v('mvCancelRecBtn').hidden = st.mode !== 'recording';
  }

  /* ==================== 5. 建立彈窗 UI ==================== */
  function fillResolutionSelect() {
    const sel = $v('mvResSel');
    if (!sel) return;
    const opts = RES_MAP[st.aspect] || RES_MAP['16:9'];
    sel.innerHTML = opts.map(o => `<option value="${o.id}">${o.label}</option>`).join('');
    st.resW = opts[0].w;
    st.resH = opts[0].h;
    sel.value = opts[0].id;
  }

  function buildUI() {
    if (st.uiBuilt) return;
    st.uiBuilt = true;

    const modal = document.createElement('div');
    modal.id = 'mvModal';
    modal.className = 'mv-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="mv-card" role="dialog" aria-modal="true" aria-label="演奏 MV 特效短片製作室">
        <div class="mv-head">
          <div>
            <h2>🎬 演奏 MV 特效短片製作室</h2>
            <small>橫度 16:9 (YouTube) / 直度 9:16 (Reels・Shorts・抖音・WhatsApp) ＋ 88 鍵發光瀑布流 ＋ 同步五線譜／卡拉 OK 歌詞</small>
          </div>
          <button type="button" class="mv-btn" id="mvClose">✕ 關閉</button>
        </div>

        <div class="mv-body">
          <div class="mv-controls">
            <div class="mv-grp">
              <h3>① 畫面版型與匯出範圍</h3>
              <div class="mv-field"><span>畫面比例</span>
                <select id="mvAspectSel">
                  <option value="16:9" selected>📺 橫度 16:9（YouTube / B站）</option>
                  <option value="9:16">📱 直度 9:16（Reels / Shorts / 抖音）</option>
                </select>
              </div>
              <div class="mv-field"><span>解像度</span><select id="mvResSel"></select></div>
              <div class="mv-field"><span>影格率</span>
                <select id="mvFpsSel">
                  <option value="30" selected>30 fps（穩定流暢）</option>
                  <option value="60">60 fps（極致絲滑）</option>
                </select>
              </div>
              <div class="mv-field">
                <span>錄製範圍</span>
                <span>第 <input type="number" id="mvFromBar" min="1" value="1"> 至 <input type="number" id="mvToBar" min="1" value="16"> 小節</span>
              </div>
            </div>

            <div class="mv-grp">
              <h3>② 視覺主題與同步覆蓋層</h3>
              <div class="mv-field"><span>主題風格</span>
                <select id="mvThemeSel">
                  <option value="aurora" selected>🌌 霓虹極光</option>
                  <option value="starry">✨ 浪漫星空</option>
                  <option value="hall">🏛️ 溫暖木紋音樂廳</option>
                  <option value="minimal">🤍 極簡純白</option>
                </select>
              </div>
              <div class="mv-field"><span>上方同步譜面</span>
                <select id="mvOverlaySel">
                  <option value="jianpu" selected>🔢 簡譜＋卡拉 OK 逐字歌詞</option>
                  <option value="staff">🎼 同步滾動五線譜（雙譜表）</option>
                  <option value="none">✨ 純瀑布流（唔顯示譜面）</option>
                </select>
              </div>
              <div class="mv-field"><span>歌名浮水印</span><input type="text" id="mvWatermarkIn" placeholder="歌名標題"></div>
              <div class="mv-field"><span>演奏者署名</span><input type="text" id="mvAuthorIn" placeholder="例如：Performed by …"></div>
              <div class="mv-checks">
                <label><input type="checkbox" id="mvGlowChk" checked> 尾焰光暈</label>
                <label><input type="checkbox" id="mvSparkChk" checked> 命中火花粒子</label>
                <label><input type="checkbox" id="mvKeyLabChk"> 琴鍵標 C 音</label>
              </div>
            </div>

            <div class="mv-grp">
              <h3>③ 音軌來源</h3>
              <div class="mv-field"><span>選擇音軌</span>
                <select id="mvAudioSrcSel">
                  <option value="score" selected>🎹 樂譜合成三角琴聲</option>
                  <option value="original">🎵 原曲錄音（支援大師對齊）</option>
                  <option value="polished">✨ 階段五修音後演奏音軌</option>
                </select>
              </div>
            </div>
          </div>

          <div class="mv-stage-col">
            <div class="mv-preview-wrap">
              <canvas id="mvPreviewCanvas" width="1280" height="720"></canvas>
            </div>

            <div class="mv-btn-row">
              <button type="button" class="mv-btn" id="mvPlayPrevBtn">▶ 即時預覽 MV</button>
              <button type="button" class="mv-btn danger" id="mvStopPrevBtn" disabled>■ 停止預覽</button>
              <span style="flex:1"></span>
              <button type="button" class="mv-btn danger" id="mvCancelRecBtn" hidden>✕ 取消錄製</button>
              <button type="button" class="mv-btn primary" id="mvRecordBtn">🎬 一鍵匯出 MV 短片</button>
            </div>

            <div class="mv-prog" id="mvProgWrap" hidden>
              <div class="mv-prog-track"><div class="mv-prog-fill" id="mvProgFill"></div></div>
              <div class="mv-prog-text" id="mvProgText">準備中…</div>
            </div>

            <div class="mv-result" id="mvResultBox" hidden>
              <div class="mv-result-head">
                <span>🎉 MV 短片已生成！即時預覽並下載：</span>
                <span class="mv-badge" id="mvFormatBadge">—</span>
                <button type="button" class="mv-btn green" id="mvDownloadBtn">⬇ 下載 MV 短片</button>
              </div>
              <video id="mvPreviewVideo" controls playsinline></video>
            </div>
          </div>
        </div>

        <div class="mv-foot">
          <span>小貼士：製作 IG Reels / Shorts 建議揀「直度 9:16」配「副歌 8–16 小節」，生成最快兼最吸睛！</span>
          <button type="button" class="mv-btn" id="mvFootClose">關閉</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    fillResolutionSelect();

    $v('mvClose').onclick = close;
    $v('mvFootClose').onclick = close;
    modal.onclick = e => { if (e.target === modal && st.mode !== 'recording') close(); };
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && st.open && st.mode !== 'recording') { e.preventDefault(); close(); }
    });

    $v('mvAspectSel').onchange = e => { st.aspect = e.target.value; fillResolutionSelect(); drawStaticPoster(); };
    $v('mvResSel').onchange = e => {
      const [w, h] = e.target.value.split('x').map(Number);
      st.resW = w || 1280; st.resH = h || 720;
      drawStaticPoster();
    };
    $v('mvFpsSel').onchange = e => { st.fps = +e.target.value || 30; };
    $v('mvThemeSel').onchange = e => { st.theme = e.target.value; drawStaticPoster(); };
    $v('mvOverlaySel').onchange = e => { st.overlay = e.target.value; drawStaticPoster(); };
    $v('mvAudioSrcSel').onchange = e => { st.audioSrc = e.target.value; drawStaticPoster(); };
    $v('mvWatermarkIn').oninput = e => { st.watermarkTitle = e.target.value; drawStaticPoster(); };
    $v('mvAuthorIn').oninput = e => { st.watermarkAuthor = e.target.value; drawStaticPoster(); };
    $v('mvFromBar').onchange = e => { st.fromBar = +e.target.value || 1; drawStaticPoster(); };
    $v('mvToBar').onchange = e => { st.toBar = +e.target.value || 1; drawStaticPoster(); };
    $v('mvGlowChk').onchange = e => { st.glow = e.target.checked; drawStaticPoster(); };
    $v('mvSparkChk').onchange = e => { st.sparks = e.target.checked; };
    $v('mvKeyLabChk').onchange = e => { st.showKeyLab = e.target.checked; drawStaticPoster(); };

    $v('mvPlayPrevBtn').onclick = startPreview;
    $v('mvStopPrevBtn').onclick = stopPlaybackOrRecord;
    $v('mvRecordBtn').onclick = startExportVideo;
    $v('mvCancelRecBtn').onclick = stopPlaybackOrRecord;
  }

  function open() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載扒譜或撳「示範」），再製作演奏 MV！');
      return;
    }
    buildUI();
    if (typeof S !== 'undefined' && S && S.playing && typeof pause === 'function') pause();
    st.open = true;
    const maxB = S.arr.totalBars || 1;
    st.fromBar = 1;
    st.toBar = maxB;
    st.watermarkTitle = S.title || '未命名';
    st.watermarkAuthor = S.composer ? S.composer : 'Music Editor Piano MV';

    if ($v('mvFromBar')) { $v('mvFromBar').max = maxB; $v('mvFromBar').value = 1; }
    if ($v('mvToBar')) { $v('mvToBar').max = maxB; $v('mvToBar').value = maxB; }
    if ($v('mvWatermarkIn')) $v('mvWatermarkIn').value = st.watermarkTitle;
    if ($v('mvAuthorIn')) $v('mvAuthorIn').value = st.watermarkAuthor;

    // 檢查三條音軌可用性
    const srcSel = $v('mvAudioSrcSel');
    if (srcSel) {
      const optOrig = srcSel.querySelector('option[value="original"]');
      const optPol = srcSel.querySelector('option[value="polished"]');
      if (optOrig) optOrig.textContent = S.audioFile ? '🎵 原曲錄音' + (S.alignMap ? '（已大師對齊）' : '') : '🎵 原曲錄音（未上載）';
      const pol = (window.Masterclass && Masterclass.getPolishedTrack) ? Masterclass.getPolishedTrack() : null;
      const hasPol = !!(pol && (pol.hasMidi || pol.audioBuf));
      if (optPol) optPol.textContent = hasPol ? '✨ 階段五修音後演奏音軌（已就緒）' : '✨ 階段五修音後演奏音軌（需先做修音）';
    }

    if ($v('mvModal')) $v('mvModal').hidden = false;
    syncActionButtons();
    setTimeout(drawStaticPoster, 30);
  }

  function close() {
    stopPlaybackOrRecord();
    st.open = false;
    if ($v('mvModal')) $v('mvModal').hidden = true;
  }

  function bindButtons() {
    const b = $v('btnMvStudio');
    if (b) b.onclick = open;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindButtons);
  } else {
    bindButtons();
  }

  return { open, close };
})();
