/* ==================== v94 大提琴左側直向指板 ＋ 半透明立體 Ghost Fingers ＋ 指板重疊微斜 Ghost Bow ＋ 霓虹實時音 (js/cello_guide.js) ====================
   1. 左側靠上直向 4 弦指板（左→右：A｜D｜G｜C；上→下：0空弦→1·2·3·4指）
   2. 👐 Ghost Fingers（半透明左手按弦示範手）：
      - 呈現真實大提琴「疊指撐弦」（如拉 4 指時 1–3 指一齊半透明貼弦支撐）、空弦微浮離弦、擴指張開與換把位滑動！
   3. 🎻 Ghost Bow（半透明琴弓動態殘影 ＋ 自動上下弓推算邏輯）：
      - 依循弦樂「強拍下弓法則 (Rule of the Down-Bow)」：正拍起手下弓 ∏、弱起拍上弓 V、分弓自然交替、休止符後重設、圓滑線／連音線一弓連拉；同時優先讀取 MusicXML 原譜 <down-bow/>/<up-bow/>，並支援隨時點弓向膠囊手動反轉並自動順推！
      - 弓道區隨音符時值實時左右滑行（抱琴第一身視角：∏ 下弓左→右、V 上弓右→左；可一鍵鏡像）並附殘影尾跡！
   4. 譜面與 PDF 同步印出 ∏ / V 弓法記號：預設關閉（manual choice, default NO），喺「⚙ 設定」勾選「∏/V 譜面弓法」即刻於五線譜同匯出 PDF 一併印出！
   ======================================================================================================== */
window.CelloGuide = (() => {
  const $cg = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const STORE_KEY = 'os.celloGuide.v93';

  // 內部弦索引 0=C(36), 1=G(43), 2=D(50), 3=A(57)；直向畫面由左至右：A(col 0), D(col 1), G(col 2), C(col 3)
  const STRINGS = [
    { idx: 0, col: 3, name: 'C', open: 36, label: 'C 弦 (最右/最粗)', color: '#38bdf8', printColor: '#0284c7', gauge: 4.0 },
    { idx: 1, col: 2, name: 'G', open: 43, label: 'G 弦',              color: '#10b981', printColor: '#059669', gauge: 3.2 },
    { idx: 2, col: 1, name: 'D', open: 50, label: 'D 弦',              color: '#f59e0b', printColor: '#d97706', gauge: 2.5 },
    { idx: 3, col: 0, name: 'A', open: 57, label: 'A 弦 (最左/最幼)', color: '#f43f5e', printColor: '#e11d48', gauge: 1.8 }
  ];
  const DISPLAY_STRINGS = [STRINGS[3], STRINGS[2], STRINGS[1], STRINGS[0]]; // A, D, G, C (左 → 右)
  const STR_BY_NAME = { C: STRINGS[0], G: STRINGS[1], D: STRINGS[2], A: STRINGS[3] };
  const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const midiName = m => NOTE_NAMES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

  const savedPrefs = (() => {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
  })();

  const st = {
    active: false,
    built: false,
    settingsOpen: false,
    voiceKey: 'auto',
    mode: savedPrefs.mode === 'smooth' ? 'smooth' : 'first',
    octShift: [0, -12, -24].includes(savedPrefs.octShift) ? savedPrefs.octShift : 0,
    tapes: ['4', '3', 'off'].includes(savedPrefs.tapes) ? savedPrefs.tapes : '4',
    showCodes: savedPrefs.showCodes !== false,
    colorNotes: savedPrefs.colorNotes !== false,
    showGhostFingers: savedPrefs.showGhostFingers !== false,  // v93：預設開 Ghost Fingers
    showGhostBow: savedPrefs.showGhostBow !== false,          // v93：預設開 Ghost Bow
    bowMirror: savedPrefs.bowMirror === true,                 // v93：預設抱琴第一身視角（∏ 下弓 →、V 上弓 ←）
    showBowMarks: savedPrefs.showBowMarks === true,           // v93：五線譜同步印 ∏/V（預設 FALSE，由用戶手動勾選！）
    waitPractice: false,
    waitStepIdx: 0,
    waitHoldFrames: 0,
    plan: [],
    steps: [],
    planById: new Map(),
    planByBarPos: new Map(),
    bowOverrides: new Map(), // stepIdx -> 'down' | 'up'（手動反轉某音弓向，自動順推後面）
    lastScoreKey: '',
    curStepIdx: -1,
    prevStepIdx: -1,
    curScoreQ: 0,
    animFromStepIdx: -1,
    animStartMs: 0,
    animDurMs: 190,
    // Ghost Fingers 平滑插值狀態
    ghostPosSemi: 2,
    ghostStrCol: 1,
    ghostOpenLift: 0,
    activeNotes: [],
    nextNotes: [],
    queueSteps: [],
    audition: null,
    micOn: false,
    micHandle: null,
    micChain: null,
    micProc: null,
    micTracker: null,
    livePitch: null,
    celloSampler: null,
    fallbackSynth: null,
    ro: null
  };

  function savePrefs() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        mode: st.mode,
        octShift: st.octShift,
        tapes: st.tapes,
        showCodes: st.showCodes,
        colorNotes: st.colorNotes,
        showGhostFingers: st.showGhostFingers,
        showGhostBow: st.showGhostBow,
        bowMirror: st.bowMirror,
        showBowMarks: st.showBowMarks
      }));
    } catch (e) {}
  }

  function songKeyNow() {
    if (typeof S === 'undefined' || !S || !S.arr) return '';
    return `${S.title || ''}|${S.arr.totalBars || 0}|${S.arr.bpm || 0}`;
  }

  /* ==================== 一、大提琴動態規劃（DP）把位＋指法引擎 ==================== */
  function candidatesForPitch(midi, mode) {
    const out = [];
    for (const s of STRINGS) {
      const semis = midi - s.open;
      if (semis < 0 || semis > 22) continue;
      if (semis === 0) {
        out.push({ strIdx: s.idx, str: s.name, semis: 0, pos: 0, finger: 0, fingerTxt: '0', ext: '', baseCost: mode === 'first' ? 0.0 : 0.7 });
        continue;
      }
      if (semis === 1) {
        out.push({ strIdx: s.idx, str: s.name, semis: 1, pos: 1, finger: 1, fingerTxt: '1↓', ext: 'back', baseCost: mode === 'first' ? 1.15 : 1.5 });
        continue;
      }
      if (semis >= 2 && semis <= 5) {
        const f = semis - 1;
        out.push({
          strIdx: s.idx, str: s.name, semis, pos: 1, finger: f, fingerTxt: String(f), ext: '',
          baseCost: (mode === 'first' ? 0.15 : 0.45) + (f === 4 && s.idx < 3 && mode === 'first' ? 0.25 : 0)
        });
      }
      if (semis === 6) {
        out.push({ strIdx: s.idx, str: s.name, semis: 6, pos: 1, finger: 4, fingerTxt: '4↑', ext: 'fwd', baseCost: mode === 'first' ? 1.55 : 2.1 });
      }
      if (semis >= 4 && semis <= 7) {
        const f = semis - 3;
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 2, finger: f, fingerTxt: String(f), ext: '', baseCost: mode === 'first' ? 4.2 : 1.7 });
      }
      if (semis >= 5 && semis <= 8) {
        const f = semis - 4;
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 3, finger: f, fingerTxt: String(f), ext: '', baseCost: mode === 'first' ? 4.8 : 2.1 });
      }
      if (semis >= 7 && semis <= 10) {
        const f = semis - 6;
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 4, finger: f, fingerTxt: String(f), ext: '', baseCost: (mode === 'first' ? 2.8 : 1.4) + (s.idx < 3 ? 0.8 : 0) });
      }
      if (semis >= 9 && semis <= 12) {
        const f = semis - 8;
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 5, finger: f, fingerTxt: String(f), ext: '', baseCost: (mode === 'first' ? 5.6 : 2.7) + (s.idx < 3 ? 1.2 : 0) });
      }
      if (semis >= 12 && semis <= 16) {
        const f = semis === 12 ? 0 : Math.min(3, semis - 11);
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 6, finger: f, fingerTxt: semis === 12 ? '◇' : String(f), ext: semis === 12 ? 'harm' : '', baseCost: (mode === 'first' ? 6.2 : 3.2) + (s.idx < 3 ? 1.8 : 0) });
      }
      if (semis >= 17 && semis <= 22) {
        const f = Math.min(3, Math.max(1, semis - 16));
        out.push({ strIdx: s.idx, str: s.name, semis, pos: 7, finger: f, fingerTxt: String(f), ext: '', baseCost: 7.5 + (s.idx < 3 ? 2.5 : 0) });
      }
    }
    return out;
  }

  function solveCelloFingering(notes, opts = {}) {
    const mode = opts.mode || 'first';
    const octShift = opts.octShift || 0;
    const sorted = (notes || [])
      .filter(n => n && typeof n.pitch === 'number' && isFinite(n.pitch))
      .slice()
      .sort((a, b) => (a.s - b.s) || (b.pitch - a.pitch));
    if (!sorted.length) return [];

    const candLists = sorted.map(n => {
      let eff = Math.round(n.pitch + octShift);
      let outOfRange = false;
      while (eff < 36) { eff += 12; outOfRange = true; }
      while (eff > 79) { eff -= 12; outOfRange = true; }
      return { n, eff, outOfRange, cs: candidatesForPitch(eff, mode) };
    });

    const N = candLists.length;
    const dp = new Array(N);
    const parent = new Array(N);

    dp[0] = candLists[0].cs.map(c => c.baseCost);
    parent[0] = candLists[0].cs.map(() => -1);

    for (let i = 1; i < N; i++) {
      const prevL = candLists[i - 1].cs;
      const curL = candLists[i].cs;
      const dtQ = Math.max(0, (candLists[i].n.s - candLists[i - 1].n.s) / 4);
      const isRestGap = dtQ >= 2.0;

      dp[i] = new Array(curL.length).fill(Infinity);
      parent[i] = new Array(curL.length).fill(0);

      for (let j = 0; j < curL.length; j++) {
        const cur = curL[j];
        let bestC = Infinity, bestK = 0;
        for (let k = 0; k < prevL.length; k++) {
          const prev = prevL[k];
          let trans = 0;
          const strDiff = Math.abs(cur.strIdx - prev.strIdx);
          if (strDiff === 1) trans += (mode === 'first' ? 0.45 : 0.75);
          else if (strDiff === 2) trans += 2.2;
          else if (strDiff >= 3) trans += 4.2;

          if (prev.pos > 0 && cur.pos > 0 && prev.pos !== cur.pos) {
            trans += (isRestGap ? 0.9 : 2.3) + Math.abs(cur.pos - prev.pos) * 0.65;
          }
          if (prev.ext !== cur.ext && cur.ext && !isRestGap) trans += 0.55;
          if (!isRestGap && cur.strIdx === prev.strIdx && cur.semis !== prev.semis && cur.finger > 0 && cur.finger === prev.finger && cur.pos === prev.pos) {
            trans += 0.7;
          }
          const total = dp[i - 1][k] + trans + cur.baseCost;
          if (total < bestC) { bestC = total; bestK = k; }
        }
        dp[i][j] = bestC;
        parent[i][j] = bestK;
      }
    }

    const chosen = new Array(N);
    let lastBest = 0;
    for (let j = 1; j < dp[N - 1].length; j++) {
      if (dp[N - 1][j] < dp[N - 1][lastBest]) lastBest = j;
    }
    chosen[N - 1] = lastBest;
    for (let i = N - 1; i >= 1; i--) chosen[i - 1] = parent[i][chosen[i]];

    let activePos = 1;
    return candLists.map((item, i) => {
      const c = item.cs[chosen[i]] || item.cs[0];
      const posChanged = c.pos > 1 && c.pos !== activePos;
      if (c.pos > 0) activePos = c.pos;
      const baseCode = `${c.str}${c.fingerTxt}`;
      const fullCode = posChanged ? `[${c.pos}]${baseCode}` : baseCode;
      const origN = item.n;
      return {
        id: origN.id,
        s: origN.s,
        e: origN.e,
        q: origN.s / 4,
        qEnd: origN.e / 4,
        pitch: origN.pitch,
        effPitch: item.eff,
        outOfRange: item.outOfRange,
        stacc: !!(origN.stacc || (origN.art && origN.art.stacc)),
        slur: origN.slur || null,
        xmlBow: origN.bow === 'down' || origN.bow === 'up' ? origN.bow : null,
        strIdx: c.strIdx,
        str: c.str,
        semis: c.semis,
        pos: c.pos,
        finger: c.finger,
        fingerTxt: c.fingerTxt,
        ext: c.ext,
        posChanged,
        code: baseCode,
        fullCode,
        bow: 'down',
        bowStart: true,
        strokeStartQ: origN.s / 4,
        strokeEndQ: origN.e / 4,
        strokeType: 'mid'
      };
    });
  }

  /* ==================== 二、v93 自動上下弓法推算引擎（Common Logic：強拍下弓＋交替＋休止重設＋圓滑連弓＋手動反轉） ==================== */
  function solveCelloBowing(steps, arr, overrides) {
    if (!steps || !steps.length) return;
    const barSteps = (arr && arr.barSteps) || 16;

    // 1. 整理所有圓滑線區間（同時支援 arr.slurs 同個別音符嘅 slur='start'/'stop'）
    const idToStep = new Map();
    steps.forEach((sp, si) => {
      sp.slurContinue = false;
      sp.s = sp.notes[0].s;
      sp.e = Math.max(...sp.notes.map(n => n.e));
      for (const n of sp.notes) {
        if (n.id != null) idToStep.set(n.id, si);
      }
    });

    const markSlurRange = (siA, siB) => {
      if (siA == null || siB == null || siB <= siA) return;
      for (let k = siA + 1; k <= siB; k++) steps[k].slurContinue = true;
    };

    if (arr && Array.isArray(arr.slurs)) {
      for (const sl of arr.slurs) {
        markSlurRange(idToStep.get(sl.a), idToStep.get(sl.b));
      }
    }
    let openSlurSi = null;
    for (let i = 0; i < steps.length; i++) {
      const hasStart = steps[i].notes.some(n => n.slur === 'start');
      const hasStop = steps[i].notes.some(n => n.slur === 'stop');
      if (hasStop && openSlurSi != null) {
        markSlurRange(openSlurSi, i);
        openSlurSi = null;
      }
      if (hasStart) openSlurSi = i;
    }

    // 2. 逐歩套用 5 條大提琴弓法規則
    const strokeGroups = []; // { bow, startIdx, endIdx, startQ, endQ, hasStacc }
    let curGroup = null;

    for (let i = 0; i < steps.length; i++) {
      const sp = steps[i];
      const prevSp = i > 0 ? steps[i - 1] : null;
      const gapSteps = prevSp ? (sp.s - prevSp.e) : 999;
      const barPos = ((sp.s % barSteps) + barSteps) % barSteps;

      const userBow = overrides && overrides.has(i) ? overrides.get(i) : null;
      const xmlBow = sp.notes.map(n => n.xmlBow).find(Boolean) || null;
      const explicitBow = userBow || xmlBow;

      // 規則 A：圓滑線連弓延續（冇手動反轉時保持同一弓向，連續拉完）
      if (sp.slurContinue && curGroup && !explicitBow) {
        sp.bow = curGroup.bow;
        sp.bowStart = false;
        sp.bowSource = 'slur';
        curGroup.endIdx = i;
        curGroup.endQ = Math.max(curGroup.endQ, sp.qEnd);
        continue;
      }

      // 決定新起弓方向
      let bow = 'down';
      let bowSource = 'auto';

      if (explicitBow) {
        bow = explicitBow;
        bowSource = userBow ? 'user' : 'xml';
      } else if (i === 0 || gapSteps >= 4) {
        // 規則 B：樂曲開頭或四分以上休止符後重起 — 強拍下弓 ∏、弱起拍上弓 V！
        if (barPos === 0) bow = 'down';
        else if (barPos >= barSteps - 4) bow = 'up';
        else if (barSteps >= 12 && barPos === Math.floor(barSteps / 2)) bow = 'down';
        else bow = 'up';
      } else {
        // 規則 C：自然交替分弓（∏ → V → ∏ → V）
        const prevBow = curGroup ? curGroup.bow : 'up';
        bow = prevBow === 'down' ? 'up' : 'down';
        // 規則 D：小休止（八分休止）後剛好落喺新小節第 1 拍強拍 → 回弓重設下弓 ∏
        if (gapSteps >= 2 && barPos === 0 && bow === 'up') {
          bow = 'down';
        }
      }

      sp.bow = bow;
      sp.bowStart = true;
      sp.bowSource = bowSource;
      curGroup = {
        bow,
        startIdx: i,
        endIdx: i,
        startQ: sp.q,
        endQ: sp.qEnd,
        isSlur: false,
        hasStacc: sp.notes.some(n => n.stacc)
      };
      strokeGroups.push(curGroup);
    }

    // 3. 回寫每一弓嘅完整起止時間與弓段類型（供 Ghost Bow 流暢滑行）
    for (const grp of strokeGroups) {
      grp.isSlur = grp.endIdx > grp.startIdx;
      const durQ = Math.max(0.25, grp.endQ - grp.startQ);
      const stype = grp.isSlur ? 'slur' : (grp.hasStacc || durQ <= 0.55 ? 'stacc' : (durQ >= 1.9 ? 'full' : 'mid'));
      for (let k = grp.startIdx; k <= grp.endIdx; k++) {
        const sp = steps[k];
        sp.strokeStartQ = grp.startQ;
        sp.strokeEndQ = grp.endQ;
        sp.strokeType = stype;
        for (const n of sp.notes) {
          n.bow = sp.bow;
          n.bowStart = sp.bowStart;
          n.bowSource = sp.bowSource;
          n.strokeStartQ = grp.startQ;
          n.strokeEndQ = grp.endQ;
          n.strokeType = stype;
        }
      }
    }
  }

  function flipCurrentBow() {
    if (!st.steps.length) return;
    const idx = clamp(st.curStepIdx >= 0 ? st.curStepIdx : 0, 0, st.steps.length - 1);
    const sp = st.steps[idx];
    if (!sp) return;
    const flipped = sp.bow === 'down' ? 'up' : 'down';
    st.bowOverrides.set(idx, flipped);
    solveCelloBowing(st.steps, S && S.arr, st.bowOverrides);
    updateHudText();
    drawFingerboard();
    if (st.showBowMarks && typeof renderScore === 'function' && S && S.arr) {
      renderScore();
    }
  }

  /* ==================== 三、聲部挑選與五線譜同步（畫面 ＋ PDF） ==================== */
  function availableVoices() {
    if (typeof S === 'undefined' || !S || !S.arr) return [];
    const a = S.arr, out = [];
    (a.parts || []).forEach((p, i) => {
      if (!p.drum && !p.hidden && (p.notes || []).length) {
        out.push({ k: 'P' + i, label: p.label || ('樂器 ' + (i + 1)), isCello: /cello|大提琴/i.test(p.label || p.inst || ''), notes: p.notes });
      }
    });
    if ((a.lh || []).length) out.push({ k: 'LH', label: '低音譜 / 左手 (LH)', isCello: false, notes: a.lh });
    if ((a.rh || []).length) out.push({ k: 'RH', label: '高音譜 / 右手 (RH)', isCello: false, notes: a.rh });
    return out;
  }

  function resolveTargetVoice() {
    const vs = availableVoices();
    if (!vs.length) return null;
    if (st.voiceKey && st.voiceKey !== 'auto') {
      const hit = vs.find(v => v.k === st.voiceKey);
      if (hit) return hit;
    }
    const cel = vs.find(v => v.isCello);
    if (cel) return cel;
    const bassPart = vs.find(v => v.k.startsWith('P'));
    if (bassPart) return bassPart;
    const lh = vs.find(v => v.k === 'LH');
    if (lh && (!vs.find(v => v.k === 'RH') || lh.notes.length >= 8)) return lh;
    return vs[0];
  }

  function buildStepsFromPlan(plan) {
    const steps = [];
    for (const p of plan) {
      const last = steps[steps.length - 1];
      if (last && Math.abs(p.q - last.q) <= 0.04) {
        last.notes.push(p);
        if (p.qEnd > last.qEnd) last.qEnd = p.qEnd;
      } else {
        steps.push({ q: p.q, qEnd: p.qEnd, notes: [p] });
      }
    }
    return steps;
  }

  function recomputePlan() {
    const sk = songKeyNow();
    if (sk !== st.lastScoreKey) {
      st.bowOverrides.clear();
      st.lastScoreKey = sk;
    }
    st.plan = [];
    st.steps = [];
    st.planById.clear();
    st.planByBarPos.clear();
    st.curStepIdx = -1;
    st.prevStepIdx = -1;
    const v = resolveTargetVoice();
    if (!v || !v.notes || !v.notes.length) return;
    const plan = solveCelloFingering(v.notes, { mode: st.mode, octShift: st.octShift });
    st.plan = plan;
    st.steps = buildStepsFromPlan(plan);
    solveCelloBowing(st.steps, S && S.arr, st.bowOverrides);

    const bs = (S && S.arr && S.arr.barSteps) || 16;
    for (const p of plan) {
      if (p.id != null) st.planById.set(p.id, p);
      const b = Math.floor(p.s / bs);
      const pos = Math.round(p.s - b * bs);
      const key = `${v.k}|${b}|${pos}|${p.pitch}`;
      if (!st.planByBarPos.has(key)) st.planByBarPos.set(key, p);
    }
    if (st.waitStepIdx >= st.steps.length) st.waitStepIdx = 0;
  }

  function getScoreCodeMap() {
    if (!st.active || (!st.showCodes && !st.showBowMarks)) return null;
    const v = resolveTargetVoice();
    if (!v) return null;
    recomputePlan();
    return {
      voice: v.k,
      showCodes: !!st.showCodes,
      showBowMarks: !!st.showBowMarks,
      byId: st.planById,
      byBarPos: st.planByBarPos
    };
  }

  const CODE_RE = /^(?:\[([2-7])\])?([CGDA])([0-4◇][↓↑]?)$/;

  function decorateSvg(root) {
    if (!root || !st.active || !st.showCodes) return;
    const isNight = document.body.classList.contains('theme-night') && !root.style.left;
    root.querySelectorAll('svg').forEach(svg => {
      svg.querySelectorAll('text').forEach(t => {
        const raw = (t.textContent || '').trim();
        const m = raw.match(CODE_RE);
        if (!m) return;
        const sObj = STR_BY_NAME[m[2]];
        if (!sObj) return;
        const fill = isNight ? sObj.color : sObj.printColor;
        t.setAttribute('fill', fill);
        t.style.fill = fill;
        t.style.fontWeight = '800';
        t.style.fontFamily = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
        if (st.colorNotes) {
          const noteGrp = t.closest('g.abcjs-note');
          if (noteGrp) {
            noteGrp.querySelectorAll('path.abcjs-notehead, path[data-name="notehead"]').forEach(nh => {
              nh.setAttribute('fill', fill);
              nh.style.fill = fill;
            });
          }
        }
      });
    });
  }

  /* ==================== 四、實時大提琴音色試聽 ==================== */
  async function playCelloPitch(midi, durSec = 0.75) {
    try {
      if (typeof AudioUnlock !== 'undefined' && AudioUnlock.kick) AudioUnlock.kick();
      if (typeof Tone === 'undefined') return;
      await Tone.start();
      const noteStr = Tone.Frequency(midi, 'midi').toNote();
      if (typeof Inst !== 'undefined' && Inst.forPart && !st.celloSampler) {
        try {
          st.celloSampler = Inst.forPart({ program: 42, notes: [{ pitch: 48 }], lo: 36, hi: 76, vol: -2 }, null);
        } catch (e) {}
      }
      if (st.celloSampler && st.celloSampler.loaded && !st.celloSampler.failed) {
        st.celloSampler.triggerAttackRelease(noteStr, durSec, Tone.now(), 0.85);
        return;
      }
      if (!st.fallbackSynth) {
        const flt = new Tone.Filter({ frequency: 1450, type: 'lowpass', Q: 1.2 }).toDestination();
        st.fallbackSynth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.055, decay: 0.15, sustain: 0.65, release: 0.35 },
          volume: -10
        }).connect(flt);
      }
      st.fallbackSynth.triggerAttackRelease(noteStr, durSec, Tone.now(), 0.7);
    } catch (e) {}
  }

  /* ==================== 五、直向 4 弦指板 ＋ Ghost Fingers ＋ Ghost Bow ＋ 未來 4 音排隊區 ==================== */
  const MAX_SEMI = 12;
  function semiFrac(semi) {
    if (semi <= 0) return 0;
    const ratio = (1 - Math.pow(2, -semi / 12)) / (1 - Math.pow(2, -MAX_SEMI / 12));
    return clamp(ratio, 0, 1);
  }
  function fracToSemi(f) {
    const k = clamp(f, 0, 1) * (1 - Math.pow(2, -MAX_SEMI / 12));
    const s = -12 * Math.log2(Math.max(0.05, 1 - k));
    return clamp(Math.round(s), 0, MAX_SEMI);
  }

  function getBoardLayout(w, h) {
    const leftX = 42;
    const rightX = w - 12;
    const boardW = Math.max(100, rightX - leftX);
    const nutY = 36;

    // v94：Ghost Bow 直接半透明疊加喺指板中下段（第 4 指對落），將高度全數還俾指板，1–4 指間距更闊更易睇！
    const queueH = clamp(Math.round(h * 0.28), 106, 154);
    const dividerY = h - queueH;
    const boardBotY = dividerY - 8;
    const spanY = Math.max(165, boardBotY - nutY);

    const queueTopY = dividerY + 18;
    const queueRowH = Math.max(21, (h - 6 - queueTopY) / 4);

    // 左 → 右：A(col 0), D(col 1), G(col 2), C(col 3)
    const xOfStr = strIdx => leftX + (STRINGS[strIdx].col + 0.5) * (boardW / 4);
    const yOfSemi = semi => nutY + semiFrac(clamp(semi, 0, MAX_SEMI)) * spanY;
    const yOfQueueRow = rowIdx => queueTopY + (rowIdx + 0.5) * queueRowH;

    // 固定於指板中下段（第 4 指貼紙 semi=5 同第 4 把位 semi=7 之間偏下，約 6.5 半音位）
    const bowCenterY = yOfSemi(6.6);
    const bowBadgeRect = { x: rightX - 78, y: bowCenterY + 16, w: 74, h: 18 };

    return { leftX, rightX, boardW, nutY, boardBotY, spanY, bowCenterY, bowBadgeRect, dividerY, queueTopY, queueRowH, xOfStr, yOfSemi, yOfQueueRow };
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || '#fbbf24').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    const r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
    return `rgba(${r},${gg},${b},${alpha})`;
  }

  function drawCircleNote(g, x, y, r, color, text, style, extraGlow, nowMs, animT, isForwardStepAnim) {
    g.save();
    if (style === 'filled') {
      if (extraGlow) {
        const t = (nowMs || performance.now()) * 0.006;
        const pulse = 0.5 + 0.5 * Math.sin(t);

        // 1. 多層霓虹外發光（Radial Neon Aura）：柔和滲出周圍，餘光一眼鎖定當下實時音！
        const auraR = r * (2.25 + pulse * 0.35);
        const aura = g.createRadialGradient(x, y, r * 0.55, x, y, auraR);
        aura.addColorStop(0, hexToRgba(color, 0.72));
        aura.addColorStop(0.38, hexToRgba(color, 0.38 + pulse * 0.14));
        aura.addColorStop(0.72, hexToRgba(color, 0.14));
        aura.addColorStop(1, hexToRgba(color, 0));
        g.fillStyle = aura;
        g.beginPath(); g.arc(x, y, auraR, 0, Math.PI * 2); g.fill();

        // 2. 閃耀呼吸霓虹光環（Neon Breathing Ring）
        g.save();
        g.strokeStyle = hexToRgba(color, 0.55 + pulse * 0.35);
        g.shadowColor = color;
        g.shadowBlur = 12 + pulse * 8;
        g.lineWidth = 2.0 + pulse * 0.8;
        g.beginPath(); g.arc(x, y, r + 3.8 + pulse * 2.4, 0, Math.PI * 2); g.stroke();
        g.restore();

        // 3. 換新音瞬間擴散霓虹波紋（Onset Shimmer Ripple）
        if (isForwardStepAnim && animT != null && animT < 1) {
          const ripR = r + 4 + animT * 18;
          g.save();
          g.strokeStyle = hexToRgba('#ffffff', (1 - animT) * 0.75);
          g.lineWidth = Math.max(0.8, 2.6 * (1 - animT));
          g.beginPath(); g.arc(x, y, ripR, 0, Math.PI * 2); g.stroke();
          g.restore();
        }

        // 4. 實心圓雙重霓虹陰影
        g.shadowColor = color;
        g.shadowBlur = 18 + pulse * 10;
      }

      // 實心色彩本體
      g.fillStyle = color;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;

      // 內層微閃玻璃高光（提升閃耀立體感）
      if (extraGlow) {
        const gloss = g.createRadialGradient(x - r * 0.32, y - r * 0.35, r * 0.08, x, y, r);
        gloss.addColorStop(0, 'rgba(255,255,255,0.58)');
        gloss.addColorStop(0.45, 'rgba(255,255,255,0.12)');
        gloss.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gloss;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }

      // 鮮明白色外框＋粗體指號
      g.strokeStyle = '#ffffff';
      g.lineWidth = extraGlow ? 2.5 : 2.1;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#070b12';
      g.font = `900 ${Math.round(r * 0.94)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x, y + 0.5);
    } else if (style === 'hollow') {
      // 下一粒預備音：維持清晰實線空心圓圈（唔填滿顏色、唔搶走實時音嘅霓虹焦點！）
      g.fillStyle = 'rgba(13, 18, 26, 0.88)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = color;
      g.lineWidth = 3.2;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#f8fafc';
      g.font = `900 ${Math.round(r * 0.92)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x, y + 0.5);
    } else {
      g.fillStyle = 'rgba(20, 27, 38, 0.92)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = color;
      g.lineWidth = 1.9;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
      g.fillStyle = color;
      g.font = `800 ${Math.round(r * 0.96)}px system-ui, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x, y + 0.5);
    }
    g.restore();
  }

  // ===== v94 繪製真實半透明手指形狀 Ghost Fingers（ sculpted 指形＋關節線＋指甲高光＋疊指撐弦 ） =====
  function drawSculptedFinger(g, rootX, rootY, tipX, tipY, widthPx, stateKind, accentColor, fNum) {
    // stateKind: 'press' | 'support' | 'hover' | 'idle'
    const dx = tipX - rootX;
    const dy = tipY - rootY;
    const len = Math.max(20, Math.hypot(dx, dy));
    const ang = Math.atan2(dy, dx);
    const halfW = widthPx * 0.5;

    const cfg = stateKind === 'press'
      ? { alpha: 0.72, fillA: 'rgba(255, 226, 198, 0.42)', fillB: hexToRgba(accentColor, 0.52), stroke: 'rgba(255, 245, 232, 0.85)', nail: 'rgba(255, 255, 255, 0.58)', shadow: true }
      : stateKind === 'support'
      ? { alpha: 0.46, fillA: 'rgba(241, 215, 192, 0.30)', fillB: hexToRgba(accentColor, 0.34), stroke: 'rgba(255, 238, 220, 0.58)', nail: 'rgba(255, 255, 255, 0.38)', shadow: false }
      : stateKind === 'hover'
      ? { alpha: 0.30, fillA: 'rgba(226, 232, 240, 0.24)', fillB: 'rgba(203, 213, 225, 0.30)', stroke: 'rgba(226, 232, 240, 0.48)', nail: 'rgba(255, 255, 255, 0.28)', shadow: false }
      : { alpha: 0.22, fillA: 'rgba(203, 213, 225, 0.18)', fillB: 'rgba(148, 163, 184, 0.24)', stroke: 'rgba(203, 213, 225, 0.38)', nail: 'rgba(255, 255, 255, 0.20)', shadow: false };

    g.save();
    g.translate(rootX, rootY);
    g.rotate(ang);
    g.globalAlpha = cfg.alpha;

    // 1. 手指自然微彎輪廓路徑（根部較闊 → 中段指節微收 → 指尖圓潤飽滿）
    const tipR = halfW * 0.90;
    const baseW = halfW * 1.12;
    const midX = len * 0.52;
    const bend = -2.2; // 向上微拱（似真人手指按弦嘅弧度）

    if (cfg.shadow) {
      g.save();
      g.shadowColor = 'rgba(0, 0, 0, 0.55)';
      g.shadowBlur = 7;
      g.shadowOffsetY = 3;
    }

    const grad = g.createLinearGradient(0, -baseW, len, tipR);
    grad.addColorStop(0, cfg.fillA);
    grad.addColorStop(0.65, cfg.fillB);
    grad.addColorStop(1, cfg.fillB);

    g.beginPath();
    g.moveTo(0, -baseW);
    g.quadraticCurveTo(midX, -halfW * 1.02 + bend, len - tipR, -tipR);
    g.arc(len - tipR, 0, tipR, -Math.PI * 0.5, Math.PI * 0.5);
    g.quadraticCurveTo(midX, halfW * 0.98 + bend * 0.5, 0, baseW);
    g.closePath();

    g.fillStyle = grad;
    g.fill();

    if (cfg.shadow) g.restore();

    // 清晰半透明外輪廓線（令深色指板上都一清二楚睇到係一隻手指！）
    g.strokeStyle = cfg.stroke;
    g.lineWidth = stateKind === 'press' ? 1.65 : 1.15;
    g.stroke();

    // 2. 兩條細緻指節皺摺弧線（一睇即認出係手指形狀！）
    g.strokeStyle = stateKind === 'press' ? 'rgba(255, 255, 255, 0.36)' : 'rgba(255, 255, 255, 0.20)';
    g.lineWidth = 1.0;
    for (const frac of [0.38, 0.68]) {
      const jx = len * frac;
      const jh = halfW * 0.58;
      g.beginPath();
      g.moveTo(jx, -jh);
      g.quadraticCurveTo(jx + 2.2, 0, jx, jh);
      g.stroke();
    }

    // 3. 指尖半透明指甲面反光（Rounded Nail Highlight）
    const nailW = Math.min(8.5, tipR * 1.05);
    const nailH = tipR * 0.62;
    const nailX = len - tipR * 1.05;
    g.fillStyle = cfg.nail;
    g.beginPath();
    g.ellipse(nailX, -0.4, nailW * 0.52, nailH, 0, 0, Math.PI * 2);
    g.fill();

    // 4. 疊指撐弦輔助指嘅小指號標示（方便睇清 1·2·3 指點樣一齊幫 4 指撐住條弦）
    if (stateKind === 'support' && fNum) {
      g.fillStyle = 'rgba(255, 255, 255, 0.85)';
      g.font = '800 8.5px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(fNum), len - tipR * 1.9, 0.5);
    }

    g.restore();
  }

  function drawGhostFingers(g, L, activeDot, nextDot) {
    if (!st.showGhostFingers) return;
    const ref = activeDot || nextDot;
    if (!ref) return;

    const isOpen = !activeDot || activeDot.semis === 0;
    const sObj = STRINGS[ref.strIdx];
    const targetCol = sObj.col;

    // 計算 4 隻手指（1, 2, 3, 4）對應嘅半音位置
    let fSemis = [2, 3, 4, 5];
    if (activeDot && activeDot.semis > 0) {
      if (activeDot.pos === 1) {
        fSemis = [activeDot.ext === 'back' ? 1 : 2, 3, 4, activeDot.ext === 'fwd' ? 6 : 5];
      } else {
        const f = clamp(activeDot.finger || 1, 1, 4);
        const base1 = clamp(activeDot.semis - (f - 1), 1, MAX_SEMI - 3);
        fSemis = [base1, base1 + 1, base1 + 2, base1 + 3];
      }
    } else if (nextDot && nextDot.semis > 0) {
      if (nextDot.pos === 1) {
        fSemis = [nextDot.ext === 'back' ? 1 : 2, 3, 4, nextDot.ext === 'fwd' ? 6 : 5];
      } else {
        const f = clamp(nextDot.finger || 1, 1, 4);
        const base1 = clamp(nextDot.semis - (f - 1), 1, MAX_SEMI - 3);
        fSemis = [base1, base1 + 1, base1 + 2, base1 + 3];
      }
    }

    // 平滑插值手掌把位與換弦角度
    st.ghostPosSemi = st.ghostPosSemi + (fSemis[0] - st.ghostPosSemi) * 0.32;
    st.ghostStrCol = st.ghostStrCol + (targetCol - st.ghostStrCol) * 0.32;
    st.ghostOpenLift = st.ghostOpenLift + ((isOpen ? 1 : 0) - st.ghostOpenLift) * 0.32;

    const shiftSemi = st.ghostPosSemi - fSemis[0];
    const strX = L.leftX + (st.ghostStrCol + 0.5) * (L.boardW / 4);
    const activeFinger = (activeDot && activeDot.semis > 0) ? (activeDot.finger || 1) : 0;

    g.save();
    // 1. 左側半透明手掌虎口輪廓（連接 4 隻手指嘅手掌邊緣）
    const palmTopY = L.yOfSemi(clamp(fSemis[0] + shiftSemi, 0.6, MAX_SEMI)) - 12;
    const palmBotY = L.yOfSemi(clamp(fSemis[3] + shiftSemi, 1.2, MAX_SEMI)) + 14;
    const palmMidY = (palmTopY + palmBotY) * 0.5;
    const palmX = 8 - st.ghostOpenLift * 5;
    const palmRx = 18;
    const palmRy = Math.max(30, (palmBotY - palmTopY) * 0.56);

    const palmGrad = g.createLinearGradient(0, palmMidY, palmX + palmRx, palmMidY);
    palmGrad.addColorStop(0, 'rgba(255, 224, 196, 0.24)');
    palmGrad.addColorStop(1, 'rgba(226, 232, 240, 0.14)');
    g.fillStyle = palmGrad;
    g.strokeStyle = isOpen ? 'rgba(203, 213, 225, 0.32)' : 'rgba(255, 236, 218, 0.42)';
    g.lineWidth = 1.3;
    g.beginPath();
    g.ellipse(palmX, palmMidY, palmRx, palmRy, 0, -Math.PI * 0.55, Math.PI * 0.55);
    g.fill();
    g.stroke();

    // 2. 繪製 4 隻真實半透明手指（先畫待機/撐弦手指，最後畫按實嗰隻手指喺最上層！）
    const fingerWidths = [13.5, 14.0, 13.0, 11.2]; // 食指、中指、無名指、尾指自然粗幼比例
    const drawOrder = [0, 1, 2, 3].sort((a, b) => ((a + 1 === activeFinger) ? 1 : 0) - ((b + 1 === activeFinger) ? 1 : 0));

    for (const k of drawOrder) {
      const fNum = k + 1;
      const semiDraw = clamp(fSemis[k] + shiftSemi, 0.6, MAX_SEMI);
      const fy = L.yOfSemi(semiDraw);
      const isPressed = !isOpen && fNum === activeFinger;
      const isSupport = !isOpen && activeFinger > 0 && fNum < activeFinger;
      const kind = isPressed ? 'press' : (isSupport ? 'support' : (isOpen ? 'hover' : 'idle'));

      // 根部貼實左側手掌邊緣，指尖按向目標弦中心
      const rootX = palmX + 10;
      const rootY = fy + (k - 1.5) * 2.2;
      const tipX = isPressed
        ? (strX + 5)
        : (isSupport ? (strX + 1) : (isOpen ? Math.max(L.leftX + 14, strX - 24) : Math.max(L.leftX + 16, strX - 18)));
      const tipY = fy;

      drawSculptedFinger(g, rootX, rootY, tipX, tipY, fingerWidths[k], kind, sObj.color, fNum);
    }
    g.restore();
  }

  // ===== v94 繪製半透明微斜 Ghost Bow（固定重疊於指板中下段・第 4 指對落一帶 ＋ 大方向箭咀） =====
  function drawGhostBow(g, L, w, activeDot, qScore) {
    if (!st.showGhostBow) return;
    const bowY = L.bowCenterY;
    const bow = activeDot ? (activeDot.bow || 'down') : 'down';
    const isDown = bow === 'down';
    // 抱琴第一身視角：∏ 下弓＝左→右 (+1)、V 上弓＝右→左 (-1)；若開鏡像則對調
    const dir = (isDown ? 1 : -1) * (st.bowMirror ? -1 : 1);
    const bowColor = isDown ? '#fbbf24' : '#38bdf8';

    // 1. 計算實時運弓進度（0 = 起弓點，1 = 收弓點）
    const isPlaying = !!(typeof S !== 'undefined' && S && S.playing);
    let prog = 0.35;
    if (activeDot && isPlaying) {
      const spanQ = Math.max(0.15, (activeDot.strokeEndQ || activeDot.qEnd) - (activeDot.strokeStartQ || activeDot.q));
      prog = clamp((qScore - (activeDot.strokeStartQ || activeDot.q)) / spanQ, 0, 1);
    } else {
      const cyc = (performance.now() % 1300) / 1300;
      prog = 0.14 + 0.72 * (0.5 - 0.5 * Math.cos(cyc * Math.PI));
    }

    const stype = (activeDot && activeDot.strokeType) || 'mid';
    const loP = stype === 'stacc' ? 0.28 : (stype === 'mid' ? 0.16 : 0.06);
    const hiP = stype === 'stacc' ? 0.72 : (stype === 'mid' ? 0.84 : 0.94);
    const strokePos = loP + (hiP - loP) * prog;

    const contactX = activeDot ? L.xOfStr(activeDot.strIdx) : (L.leftX + L.boardW * 0.5);
    const strColor = activeDot ? STRINGS[activeDot.strIdx].color : bowColor;
    const bowLen = Math.min(w * 0.82, 190);

    // 微斜約 -9°（與橫向黃色貼紙線錯開角度，自然似真正拉大提琴咁斜斜哋橫過四條弦！）
    const tiltRad = (st.bowMirror ? 9 : -9) * Math.PI / 180;

    // 沿微斜弓軸左右滑行（相對 contactX）
    const travel = bowLen - 28;
    let frogOff, tipOff;
    if (dir > 0) {
      // 下弓 (左→右)：弓根向右拉走，接觸點由弓根移向弓尖
      frogOff = 14 + strokePos * travel;
      tipOff = frogOff - bowLen;
    } else {
      // 上弓 (右→左)：推返弓根向左移
      const inv = 1 - strokePos;
      frogOff = 14 + inv * travel;
      tipOff = frogOff - bowLen;
    }
    if (st.bowMirror) {
      frogOff = -frogOff;
      tipOff = -tipOff;
    }

    g.save();
    g.translate(contactX, bowY);
    g.rotate(tiltRad);

    // 2. 半透明 Ghost 殘影光帶（跟住琴弓方向拉出一道柔和尾跡）
    const trailA = -dir * 52;
    const trailB = dir * 32;
    const trailGrad = g.createLinearGradient(trailA, 0, trailB, 0);
    trailGrad.addColorStop(0, 'rgba(0,0,0,0)');
    trailGrad.addColorStop(0.62, hexToRgba(bowColor, 0.24));
    trailGrad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = trailGrad;
    g.fillRect(Math.min(trailA, trailB), -11, Math.abs(trailB - trailA), 22);

    // 3. 半透明大提琴琴弓（不遮住後面弦線與貼紙，同時清晰可辨！）
    const hairY = 4.2;
    const stickY = -4.6;

    g.save();
    g.globalAlpha = activeDot ? 0.64 : 0.36;

    // 馬尾弓毛（發光半透明白帶）
    g.strokeStyle = 'rgba(248, 250, 252, 0.92)';
    g.lineWidth = 3.0;
    g.beginPath(); g.moveTo(tipOff, hairY); g.lineTo(frogOff, hairY); g.stroke();

    // 紅木／冰藍微彎弓桿
    g.strokeStyle = bowColor;
    g.lineWidth = 3.8;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(tipOff, stickY + 2.2);
    g.quadraticCurveTo((tipOff + frogOff) * 0.5, stickY + 5.0, frogOff, stickY - 1.0);
    g.stroke();

    // 弓根 Frog（烏木方塊＋螺絲尾端）
    const frogW = 15;
    const fLeft = frogOff > tipOff ? (frogOff - frogW) : frogOff;
    g.fillStyle = bowColor;
    g.strokeStyle = 'rgba(9, 13, 20, 0.85)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect ? g.roundRect(fLeft, stickY - 2, frogW, 11, 3) : g.rect(fLeft, stickY - 2, frogW, 11);
    g.fill(); g.stroke();

    // 弓尖 Tip
    const tipSign = tipOff < frogOff ? -1 : 1;
    g.fillStyle = '#f8fafc';
    g.beginPath();
    g.moveTo(tipOff, stickY + 1.2);
    g.lineTo(tipOff + tipSign * 5.5, hairY + 1.2);
    g.lineTo(tipOff, hairY + 1.2);
    g.closePath();
    g.fill();
    g.restore();

    // 4. 擦弦接觸霓虹火花點
    if (activeDot) {
      g.save();
      g.shadowColor = strColor;
      g.shadowBlur = 12;
      g.fillStyle = strColor;
      g.beginPath(); g.arc(0, hairY, 4.6, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // 5. 超醒目半透明大箭咀（左→右 下弓 / 右→左 上弓，餘光一瞄即知方向！）
    g.save();
    g.globalAlpha = activeDot ? 0.88 : 0.45;
    g.shadowColor = bowColor;
    g.shadowBlur = 10;
    g.strokeStyle = bowColor;
    g.fillStyle = bowColor;
    g.lineWidth = 3.2;
    g.lineCap = 'round';

    const arrStart = -dir * 28;
    const arrEnd = dir * 34;
    const arrY = -16;
    g.beginPath();
    g.moveTo(arrStart, arrY);
    g.lineTo(arrEnd, arrY);
    g.stroke();

    // 大實心箭頭
    g.beginPath();
    g.moveTo(arrEnd + dir * 9, arrY);
    g.lineTo(arrEnd - dir * 3, arrY - 6.5);
    g.lineTo(arrEnd - dir * 3, arrY + 6.5);
    g.closePath();
    g.fill();
    g.restore();

    g.restore();

    // 6. 右下角迷你半透明弓向膠囊（點一下即可手動反轉 ∏ ↔ V，唔會同按弦試音撞掣！）
    const b = L.bowBadgeRect;
    g.save();
    g.fillStyle = isDown ? 'rgba(180, 83, 9, 0.72)' : 'rgba(3, 105, 161, 0.72)';
    g.strokeStyle = bowColor;
    g.lineWidth = 1.2;
    g.beginPath();
    g.roundRect ? g.roundRect(b.x, b.y, b.w, b.h, 9) : g.rect(b.x, b.y, b.w, b.h);
    g.fill(); g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '800 10px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const sym = isDown ? '∏' : 'V';
    const arrowTxt = dir > 0 ? '→' : '←';
    const slurMini = (activeDot && activeDot.strokeType === 'slur') ? '連' : '';
    g.fillText(`${sym} ${isDown ? '下弓' : '上弓'}${slurMini} ${arrowTxt}`, b.x + b.w * 0.5, b.y + b.h * 0.5 + 0.5);
    g.restore();
  }

  function drawFingerboard() {
    const cv = $cg('cgCanvas');
    if (!cv || !st.active) return;
    const w = cv.clientWidth || 252;
    const h = cv.clientHeight || 440;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const L = getBoardLayout(w, h);
    const nowMs = performance.now();

    let animT = 1;
    let isForwardStepAnim = false;
    if (st.animStartMs > 0 && st.curStepIdx === st.animFromStepIdx + 1) {
      const rawT = (nowMs - st.animStartMs) / st.animDurMs;
      if (rawT < 1) {
        animT = 1 - Math.pow(1 - clamp(rawT, 0, 1), 3);
        isForwardStepAnim = true;
      }
    }

    const liveDots = st.activeNotes || [];
    const nextDots = st.nextNotes || [];
    const qSteps = st.queueSteps || [];
    const aud = (st.audition && st.audition.until > nowMs) ? st.audition : null;
    const micLive = (st.micOn && st.livePitch && (nowMs - st.livePitch.at) < 420) ? st.livePitch : null;

    // 1. 烏木指板底色
    const bgGrad = g.createLinearGradient(L.leftX, 0, L.rightX, 0);
    bgGrad.addColorStop(0, '#1c2028');
    bgGrad.addColorStop(0.5, '#13161c');
    bgGrad.addColorStop(1, '#1c2028');
    g.fillStyle = bgGrad;
    g.fillRect(L.leftX, L.nutY, L.boardW, L.spanY);

    // 排隊區深色底槽
    g.fillStyle = 'rgba(7, 11, 17, 0.94)';
    g.fillRect(0, L.dividerY, w, h - L.dividerY);

    // 2. 琴枕（0 空弦）
    g.fillStyle = '#e2e8f0';
    g.fillRect(L.leftX - 2, L.nutY - 4, L.boardW + 4, 5);
    g.fillStyle = '#e2e8f0';
    g.font = '800 10px system-ui, sans-serif';
    g.textAlign = 'right'; g.textBaseline = 'middle';
    g.fillText('0空弦', L.leftX - 6, L.nutY);

    // 3. 半音淡參考格
    for (let s = 1; s <= MAX_SEMI; s++) {
      const y = L.yOfSemi(s);
      g.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(L.leftX, y); g.lineTo(L.rightX, y); g.stroke();
    }

    // 4. 第一把位貼紙線（1指..4指）
    const tapeList = st.tapes === '4' ? [2, 3, 4, 5] : (st.tapes === '3' ? [2, 4, 5] : []);
    const tapeNames = { 2: '1指', 3: '2指', 4: '3指', 5: '4指' };
    for (const s of tapeList) {
      const y = L.yOfSemi(s);
      g.strokeStyle = (s === 2 || s === 5) ? 'rgba(250, 204, 21, 0.78)' : 'rgba(250, 204, 21, 0.45)';
      g.lineWidth = (s === 2 || s === 5) ? 2.4 : 1.7;
      g.beginPath(); g.moveTo(L.leftX, y); g.lineTo(L.rightX, y); g.stroke();
      g.fillStyle = '#fde68a';
      g.font = '800 10.5px system-ui, sans-serif';
      g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(tapeNames[s], L.leftX - 6, y);
    }

    // 物理地標：4 把位（7 半音）＋ 中點泛音（12 半音）
    const yPos4 = L.yOfSemi(7);
    g.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(L.leftX, yPos4); g.lineTo(L.rightX, yPos4); g.stroke();
    g.fillStyle = '#7dd3fc';
    g.font = '700 9.5px system-ui, sans-serif';
    g.textAlign = 'right'; g.textBaseline = 'middle';
    g.fillText('4把位', L.leftX - 6, yPos4);

    const yHarm = L.yOfSemi(12);
    g.strokeStyle = 'rgba(192, 132, 252, 0.45)';
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(L.leftX, yHarm); g.lineTo(L.rightX, yHarm); g.stroke();
    g.fillStyle = '#d8b4fe';
    g.fillText('◇泛音', L.leftX - 6, yHarm);

    // 5. 四條直弦（左 → 右：A、D、G、C）＋ 頂部膠囊 ＋ 排隊區延伸線
    for (const s of DISPLAY_STRINGS) {
      const x = L.xOfStr(s.idx);
      const isActiveStr = liveDots.some(d => d.strIdx === s.idx) || (aud && aud.strIdx === s.idx);
      const isNextStr = nextDots.some(d => d.strIdx === s.idx);

      g.strokeStyle = isActiveStr ? s.color : (isNextStr ? `${s.color}99` : 'rgba(203, 213, 225, 0.36)');
      g.lineWidth = isActiveStr ? s.gauge + 1.0 : s.gauge;
      g.beginPath(); g.moveTo(x, L.nutY - 4); g.lineTo(x, L.boardBotY); g.stroke();

      g.strokeStyle = `${s.color}2c`;
      g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x, L.queueTopY - 4); g.lineTo(x, h - 6); g.stroke();

      g.fillStyle = isActiveStr ? s.color : 'rgba(30, 41, 59, 0.94)';
      g.strokeStyle = s.color;
      g.lineWidth = isActiveStr ? 2 : 1.5;
      g.beginPath();
      g.roundRect ? g.roundRect(x - 16, 5, 32, 22, 6) : g.rect(x - 16, 5, 32, 22);
      g.fill(); g.stroke();
      g.fillStyle = isActiveStr ? '#090d14' : s.color;
      g.font = '900 12.5px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(s.name, x, 16.5);
    }

    // 6. 👐 Ghost Fingers 層（畫喺弦線之上、發光音符圓圈之下，絕唔遮住指號！）
    drawGhostFingers(g, L, liveDots[0] || null, nextDots[0] || null);

    // 7. 🎻 Ghost Bow 弓道區（指板正下方、排隊區正上方）
    drawGhostBow(g, L, w, liveDots[0] || null, st.curScoreQ);

    // 8. 排隊區分隔欄與未來 4 粒音排隊
    g.strokeStyle = 'rgba(245, 158, 11, 0.45)';
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(6, L.dividerY); g.lineTo(w - 6, L.dividerY); g.stroke();
    g.fillStyle = '#fbbf24';
    g.font = '800 9.5px system-ui, sans-serif';
    g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('▲ 排隊預備（未來 4 粒音）', 8, L.dividerY + 9);

    for (let qi = 0; qi < 4; qi++) {
      const baseRowY = L.yOfQueueRow(qi);
      g.fillStyle = qi === 0 ? '#cbd5e1' : 'rgba(148, 163, 184, 0.45)';
      g.font = '700 9.5px system-ui, sans-serif';
      g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillText(`#${qi + 1}`, L.leftX - 8, baseRowY);

      if (qi > 0) {
        g.strokeStyle = 'rgba(148, 163, 184, 0.10)';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(L.leftX, baseRowY - L.queueRowH * 0.5); g.lineTo(L.rightX, baseRowY - L.queueRowH * 0.5); g.stroke();
      }

      const qStep = qSteps[qi];
      if (!qStep) continue;
      const yDraw = isForwardStepAnim ? (baseRowY + (1 - animT) * L.queueRowH) : baseRowY;
      const rQ = clamp(Math.floor(L.queueRowH * 0.42), 8.5, 11.5);
      for (const n of qStep.notes) {
        const qx = L.xOfStr(n.strIdx);
        const qColor = STRINGS[n.strIdx].color;
        g.save();
        g.globalAlpha = qi === 0 ? 0.96 : (qi === 1 ? 0.80 : (qi === 2 ? 0.64 : 0.48));
        drawCircleNote(g, qx, yDraw, rQ, qColor, n.fingerTxt, 'queue', false);
        if (n.posChanged) {
          g.fillStyle = '#fde68a';
          g.font = '800 8.5px system-ui, sans-serif';
          g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(`[${n.pos}]`, qx + rQ + 2, yDraw);
        }
        g.restore();
      }
    }

    // 9. 下一粒預備音（實線空心圓圈・唔填滿顏色；順滑由排隊 #1 跳上指板）
    const liveKeySet = new Set(liveDots.map(d => `${d.strIdx}:${clamp(d.semis, 0, MAX_SEMI)}`));
    for (const nd of nextDots) {
      const targetX = L.xOfStr(nd.strIdx);
      const targetY = L.yOfSemi(nd.semis);
      const sc = STRINGS[nd.strIdx].color;
      const sameAsLive = liveKeySet.has(`${nd.strIdx}:${clamp(nd.semis, 0, MAX_SEMI)}`);
      const drawY = isForwardStepAnim
        ? (L.yOfQueueRow(0) + (targetY - L.yOfQueueRow(0)) * animT)
        : targetY;

      if (sameAsLive && !isForwardStepAnim) {
        g.save();
        g.strokeStyle = sc;
        g.lineWidth = 3.0;
        g.beginPath(); g.arc(targetX, targetY, 18.5, 0, Math.PI * 2); g.stroke();
        g.fillStyle = '#fde68a';
        g.font = '900 10px system-ui, sans-serif';
        g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText('×2', targetX + 20, targetY);
        g.restore();
      } else {
        drawCircleNote(g, targetX, drawY, 13, sc, nd.fingerTxt, 'hollow', false);
        if (nd.posChanged) {
          g.fillStyle = '#fde68a';
          g.font = '800 9.5px system-ui, sans-serif';
          g.textAlign = 'left'; g.textBaseline = 'middle';
          g.fillText(`[${nd.pos}]`, targetX + 15, drawY);
        }
      }
    }

    // 10. 目前實時音（填滿實心顏色＋霓虹閃耀外光＋呼吸光環＋換音波紋，永遠置頂絕唔被遮！）
    const popR = isForwardStepAnim ? (14.5 + Math.sin(animT * Math.PI) * 2.4) : 14.5;
    for (const ld of liveDots) {
      const cx = L.xOfStr(ld.strIdx);
      const cy = L.yOfSemi(ld.semis);
      const sc = STRINGS[ld.strIdx].color;
      drawCircleNote(g, cx, cy, popR, sc, ld.fingerTxt, 'filled', true, nowMs, animT, isForwardStepAnim);
      if (ld.posChanged) {
        g.fillStyle = '#fef08a';
        g.font = '800 9.5px system-ui, sans-serif';
        g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText(`[${ld.pos}]`, cx + 16, cy);
      }
    }

    // 11. 點擊試聽臨時圓點
    if (aud) {
      const ax = L.xOfStr(aud.strIdx);
      const ay = L.yOfSemi(aud.semis);
      const sc = STRINGS[aud.strIdx].color;
      drawCircleNote(g, ax, ay, 12.5, sc, midiName(aud.pitch), 'filled', true);
    }

    // 12. 收音音準實時黃／綠菱形指標
    if (micLive && liveDots.length) {
      const tgt = liveDots[0];
      const liveSemi = micLive.midi - STRINGS[tgt.strIdx].open;
      if (liveSemi >= -0.8 && liveSemi <= MAX_SEMI + 0.8) {
        const lx = L.xOfStr(tgt.strIdx);
        const ly = L.yOfSemi(liveSemi);
        const inTune = Math.abs(micLive.midi - tgt.effPitch) <= 0.25;
        g.save();
        g.fillStyle = inTune ? '#34d399' : '#facc15';
        g.strokeStyle = '#090d14';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(lx + 18, ly); g.lineTo(lx + 11, ly - 5.5); g.lineTo(lx + 4, ly); g.lineTo(lx + 11, ly + 5.5); g.closePath();
        g.fill(); g.stroke();
        g.restore();
      }
    }
  }

  function handleCanvasTap(ev) {
    const cv = $cg('cgCanvas');
    if (!cv) return;
    const rect = cv.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const L = getBoardLayout(rect.width || 252, rect.height || 440);

    // 點擊指板右下角迷你弓向膠囊 → 手動反轉當前音符上下弓方向（自動順推後面），點指板其餘位置維持試聽琴聲！
    if (st.showGhostBow && L.bowBadgeRect) {
      const b = L.bowBadgeRect;
      if (x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4) {
        flipCurrentBow();
        return;
      }
    }

    const col = clamp(Math.floor(((x - L.leftX) / L.boardW) * 4), 0, 3);
    const sObj = DISPLAY_STRINGS[col];

    if (y >= L.dividerY) {
      const qi = clamp(Math.floor((y - L.queueTopY) / L.queueRowH), 0, 3);
      const qStep = st.queueSteps[qi];
      if (qStep && qStep.notes.length) {
        const n0 = qStep.notes[0];
        st.audition = { strIdx: n0.strIdx, semis: n0.semis, pitch: n0.effPitch, until: performance.now() + 900 };
        playCelloPitch(n0.effPitch, 0.8);
        const det = $cg('cgDetail');
        if (det) det.textContent = `🎻 試聽排隊 #${qi + 1}：${n0.fullCode} · ${midiName(n0.effPitch)}`;
        drawFingerboard();
      }
      return;
    }

    const semis = y < L.nutY + 8 ? 0 : fracToSemi((y - L.nutY) / L.spanY);
    const pitch = sObj.open + semis;
    st.audition = { strIdx: sObj.idx, semis, pitch, until: performance.now() + 900 };
    playCelloPitch(pitch, 0.85);
    const fTxt = semis === 0 ? '0 空弦' : (semis === 1 ? '1↓ 向後擴指' : (semis <= 5 ? `${semis - 1} 指` : `高把位 (+${semis})`));
    const det = $cg('cgDetail');
    if (det) det.textContent = `🎻 試音：${sObj.name} 弦 · ${fTxt} · ${midiName(pitch)}`;
    drawFingerboard();
  }

  /* ==================== 六、大提琴收音音準箭咀 ＋ 逐音跟拉 ==================== */
  async function toggleMic() {
    if (st.micOn) { stopMic(); return; }
    if (!window.MicHelper || !MicHelper.isSupported()) {
      alert(window.MicHelper ? MicHelper.unsupportedReason('大提琴音準收音') : '此瀏覽器唔支援咪高峰');
      return;
    }
    if (typeof Hum === 'undefined' || !Hum.liveTracker) {
      alert('找不到音高追蹤引擎');
      return;
    }
    try {
      const mh = await MicHelper.acquire({
        owner: 'cello_guide',
        feature: '大提琴音準收音',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopMic
      });
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const feed = chain ? chain.output : ctx.createMediaStreamSource(mh.stream);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const tracker = Hum.liveTracker(ctx.sampleRate, { instrument: true });

      proc.onaudioprocess = ev => {
        if (!st.micOn) return;
        const ch = ev.inputBuffer.getChannelData(0);
        const frames = tracker.push(ch);
        for (const fr of frames) {
          if (fr && isFinite(fr.midi) && fr.ap < 0.28) {
            const rMidi = Math.round(fr.midi);
            const cents = Math.round((fr.midi - rMidi) * 100);
            st.livePitch = { midi: fr.midi, rMidi, cents, hz: fr.f0, at: performance.now() };
            updateLiveTunerAndWait();
          }
        }
      };
      feed.connect(proc);
      mh.connectSilentSink(proc);

      st.micHandle = mh; st.micChain = chain; st.micProc = proc; st.micTracker = tracker;
      st.micOn = true;
      syncHeadButtons();
      updateLiveTunerAndWait();
    } catch (err) {
      stopMic();
      alert(window.MicHelper ? MicHelper.formatError(err, '大提琴音準收音') : ('開唔到咪：' + (err.message || err)));
    }
  }

  function stopMic() {
    st.micOn = false;
    st.livePitch = null;
    st.waitHoldFrames = 0;
    if (st.micProc) { try { st.micProc.onaudioprocess = null; st.micProc.disconnect(); } catch (e) {} st.micProc = null; }
    if (st.micChain) { try { st.micChain.disconnect(); } catch (e) {} st.micChain = null; }
    if (st.micHandle) { try { st.micHandle.release(); } catch (e) {} st.micHandle = null; }
    st.micTracker = null;
    syncHeadButtons();
    const tp = $cg('cgTunerPill');
    if (tp) { tp.hidden = true; tp.className = 'cg-tuner-pill'; }
  }

  function updateLiveTunerAndWait() {
    const tp = $cg('cgTunerPill');
    if (!tp) return;
    if (!st.micOn) { tp.hidden = true; return; }
    tp.hidden = false;
    const lp = st.livePitch;
    if (!lp || (performance.now() - lp.at) > 700) {
      tp.className = 'cg-tuner-pill';
      tp.textContent = '🎙 拉響一條弦即測音準…';
      return;
    }
    const tgt = st.activeNotes && st.activeNotes[0];
    if (tgt) {
      const diffCents = Math.round((lp.midi - tgt.effPitch) * 100);
      if (Math.abs(diffCents) <= 22) {
        tp.className = 'cg-tuner-pill ok';
        tp.textContent = `✓ ${midiName(lp.rMidi)} 音準完美 (${diffCents >= 0 ? '+' : ''}${diffCents}¢)`;
      } else if (Math.abs(diffCents) <= 140) {
        tp.className = 'cg-tuner-pill off';
        tp.textContent = diffCents > 0 ? `▲ 偏高 +${diffCents}¢（移向琴頭）` : `▼ 偏低 ${diffCents}¢（移向琴橋）`;
      } else {
        tp.className = 'cg-tuner-pill off';
        tp.textContent = `🎙 收到 ${midiName(lp.rMidi)}（目標 ${tgt.fullCode}）`;
      }
      if (st.waitPractice && Math.abs(diffCents) <= 35) {
        st.waitHoldFrames++;
        if (st.waitHoldFrames >= 4) {
          st.waitHoldFrames = 0;
          advanceWaitStep(1);
        }
      } else if (st.waitPractice) {
        st.waitHoldFrames = Math.max(0, st.waitHoldFrames - 1);
      }
    } else {
      const ok = Math.abs(lp.cents) <= 15;
      tp.className = 'cg-tuner-pill ' + (ok ? 'ok' : 'off');
      tp.textContent = `🎙 ${midiName(lp.rMidi)} (${lp.cents >= 0 ? '+' : ''}${lp.cents}¢)`;
    }
  }

  function applyStepIndex(idx) {
    if (!st.steps.length) {
      st.curStepIdx = -1;
      st.activeNotes = [];
      st.nextNotes = [];
      st.queueSteps = [];
      updateHudText();
      drawFingerboard();
      return;
    }
    const clamped = clamp(idx, 0, st.steps.length - 1);
    if (clamped !== st.curStepIdx) {
      if (clamped === st.curStepIdx + 1) {
        st.animFromStepIdx = st.curStepIdx;
        st.animStartMs = performance.now();
      } else {
        st.animStartMs = 0;
      }
      st.prevStepIdx = st.curStepIdx;
      st.curStepIdx = clamped;
    }
    st.activeNotes = st.steps[clamped] ? st.steps[clamped].notes : [];
    st.nextNotes = st.steps[clamped + 1] ? st.steps[clamped + 1].notes : [];
    st.queueSteps = st.steps.slice(clamped + 2, clamped + 6);
    updateHudText();
    drawFingerboard();
  }

  function advanceWaitStep(delta) {
    if (!st.steps.length) return;
    st.waitStepIdx = clamp(st.waitStepIdx + delta, 0, st.steps.length - 1);
    const curStep = st.steps[st.waitStepIdx];
    applyStepIndex(st.waitStepIdx);
    if (curStep && typeof seekQ === 'function' && typeof toPlayQ === 'function') {
      const pq = toPlayQ(curStep.q);
      try { seekQ(pq); highlight(pq); } catch (e) {}
    }
  }

  /* ==================== 七、內置《巴赫第一無伴奏大提琴組曲・前奏曲》示範譜 ==================== */
  function loadBachCelloDemo() {
    if (typeof loadTracks !== 'function' || typeof Core === 'undefined') return;
    if (typeof stopAll === 'function') stopAll();
    const barsPattern = [
      [43, 50, 59, 57, 59, 50, 59, 50],
      [43, 52, 60, 59, 60, 52, 60, 52],
      [43, 54, 60, 59, 60, 54, 60, 54],
      [43, 55, 59, 57, 59, 55, 59, 55],
      [43, 52, 59, 57, 59, 55, 54, 55],
      [43, 54, 57, 55, 57, 54, 55, 52],
      [43, 50, 57, 55, 57, 50, 55, 50],
      [43, 50, 59, 57, 59, 55, 50, 43]
    ];
    const bpm = 76, spq = 60 / bpm, stepDur = spq * 0.25;
    const notes = [];
    let t = 0;
    for (let bi = 0; bi < barsPattern.length; bi++) {
      const pat = barsPattern[bi];
      for (let rep = 0; rep < 2; rep++) {
        for (let k = 0; k < pat.length; k++) {
          const isLast = (bi === barsPattern.length - 1 && rep === 1 && k === pat.length - 1);
          const dur = isLast ? spq : stepDur * 0.94;
          // 經典巴赫前奏曲前 3 粒十六分連弓（slur start → stop）
          const slur = (k === 0) ? 'start' : (k === 2 ? 'stop' : undefined);
          notes.push({ pitch: pat[k], start: t, end: t + dur, velocity: k === 0 ? 86 : 74, slur });
          t += isLast ? spq : stepDur;
        }
      }
    }
    S.fixed = { bpm, key: { fifths: 1, mode: 'major', name: 'G' }, B: 4 };
    S.pedal = []; S.midiUrl = null; S.audioFile = null;
    S.title = '巴赫第一大提琴組曲・前奏曲（示範）';
    if ($cg('title')) $cg('title').value = S.title;
    S.composer = 'J.S. Bach (BWV 1007)';
    if ($cg('composer')) $cg('composer').value = S.composer;
    S.sourceLabel = '大提琴示範';

    loadTracks([{ name: 'Cello', zh: '大提琴', program: 42, role: 'staff', notes }]);
    st.voiceKey = 'auto';
    st.octShift = 0;
    st.bowOverrides.clear();
    if ($cg('cgOctSel')) $cg('cgOctSel').value = '0';
    recomputePlan();
    if (typeof renderScore === 'function') renderScore();
    refreshVoiceDropdown();
    updateForScoreQ(0);
  }

  /* ==================== 八、左側靠上直向介面建構 ==================== */
  function buildUI() {
    if (st.built) return;
    st.built = true;

    const dock = document.createElement('div');
    dock.id = 'cgDock';
    dock.className = 'cg-dock';
    dock.hidden = true;
    dock.innerHTML = `
      <div class="cg-top">
        <span class="cg-title">🎻 大提琴出貓指板</span>
        <span class="cg-top-acts">
          <button type="button" class="cg-btn" id="cgSetBtn" title="展開／收起聲部、把位、Ghost 手指／琴弓與譜面 ∏/V 設定">⚙ 設定</button>
          <button type="button" class="cg-btn" id="cgCloseBtn" title="關閉大提琴出貓模式">✕</button>
        </span>
      </div>
      <div class="cg-hud">
        <div class="cg-hud-row">
          <span class="cg-now-pill" id="cgNowPill">🎻 準備就緒</span>
          <button type="button" class="cg-bow-pill" id="cgBowPill" hidden title="目前自動推算弓向（點一下可手動反轉此音 ∏ ↔ V，後面自動順推！）">∏ 下弓 →</button>
          <span class="cg-next" id="cgNext"></span>
        </div>
        <div class="cg-detail" id="cgDetail">撳「▶ 播放」或點譜上任何一粒音，左側 4 弦指板＋Ghost 手指／琴弓即亮燈！</div>
        <span class="cg-tuner-pill" id="cgTunerPill" hidden>🎙 等候拉弦…</span>
      </div>
      <div class="cg-canvas-wrap" id="cgCanvasWrap" title="點指板試聽大提琴原聲 · 點弓道區手動反轉上下弓（左至右：A｜D｜G｜C）">
        <canvas id="cgCanvas"></canvas>
      </div>
      <div class="cg-settings" id="cgSettings" hidden>
        <label class="cg-ctrl">聲部 <select id="cgVoiceSel"></select></label>
        <label class="cg-ctrl">把位
          <select id="cgModeSel">
            <option value="first">🟢 第一把位優先</option>
            <option value="smooth">🎻 進階把位連貫</option>
          </select>
        </label>
        <label class="cg-ctrl">八度
          <select id="cgOctSel">
            <option value="0">原音高</option>
            <option value="-12">−1 八度</option>
            <option value="-24">−2 八度</option>
          </select>
        </label>
        <label class="cg-ctrl">貼紙
          <select id="cgTapeSel">
            <option value="4">4 條 (1·2·3·4)</option>
            <option value="3">3 條 (1·3·4)</option>
            <option value="off">唔顯示</option>
          </select>
        </label>
        <div class="cg-chk-row">
          <label class="cg-chk" title="顯示半透明左手 4 隻示範手指（含疊指撐弦與把位滑移）"><input type="checkbox" id="cgGhostFingers" checked> 👐 Ghost 手指</label>
          <label class="cg-chk" title="顯示半透明琴弓實時動態滑行（∏ 下弓 → / V 上弓 ←）"><input type="checkbox" id="cgGhostBow" checked> 🎻 Ghost 琴弓</label>
          <label class="cg-chk" title="喺五線譜音符頂部標示 C0/G2/D1/A3 出貓碼（印 PDF 同步生效）"><input type="checkbox" id="cgShowCodes" checked> 譜面出貓碼</label>
          <label class="cg-chk" title="用四色標記四條弦（A紅 / D橙 / G綠 / C藍）"><input type="checkbox" id="cgColorNotes" checked> 四色弦</label>
          <label class="cg-chk" title="手動開啟於五線譜與匯出 PDF 同步印出 ∏（下弓）/ V（上弓）弓法記號（預設關閉）"><input type="checkbox" id="cgShowBowMarks"> ∏/V 譜面弓法</label>
          <label class="cg-chk" title="切換 Ghost 琴弓左右方向（預設抱琴第一身：∏ 下弓 →）"><input type="checkbox" id="cgBowMirror"> ⇄ 鏡像弓向</label>
        </div>
      </div>
      <div class="cg-quick-bar">
        <button type="button" class="cg-btn" id="cgMicBtn" title="開咪實時顯示大提琴音準箭咀">🎙 音準收音</button>
        <button type="button" class="cg-btn" id="cgWaitBtn" title="逐音拉琴跟練：拉啱自動跳下一粒">🎯 逐音跟拉</button>
        <button type="button" class="cg-btn" id="cgRefBtn" title="第一把位 A/D/G/C 速查表（點格聽聲）">📋 速查表</button>
        <button type="button" class="cg-btn primary" id="cgDemoBtn" title="載入巴赫第一大提琴組曲前奏曲示範">🎼 巴赫示範</button>
      </div>
      <div class="cg-legend">✨ 霓虹填色＝而家拉 · ○ 實線空心＝下粒 · ∏→下弓 / V←上弓</div>
    `;
    document.body.appendChild(dock);

    // 速查表彈窗（左至右 A｜D｜G｜C）
    const refModal = document.createElement('div');
    refModal.id = 'cgRefModal';
    refModal.className = 'cg-ref-modal';
    refModal.hidden = true;
    const rowsDef = [
      { f: '0（空弦・最頂）', semi: 0 },
      { f: '1↓（向後擴指）', semi: 1 },
      { f: '1 指（第 1 貼紙）', semi: 2 },
      { f: '2 指（第 2 貼紙）', semi: 3 },
      { f: '3 指（第 3 貼紙）', semi: 4 },
      { f: '4 指（第 4 貼紙）', semi: 5 }
    ];
    const rowsHtml = rowsDef.map(r => {
      const cells = DISPLAY_STRINGS.map(s => {
        const m = s.open + r.semi;
        const code = `${s.name}${r.semi === 0 ? '0' : (r.semi === 1 ? '1↓' : (r.semi - 1))}`;
        return `<td class="cg-play-cell" data-cg-midi="${m}" data-cg-str="${s.idx}" data-cg-semi="${r.semi}" title="點一下即聽大提琴 ${midiName(m)}">
          <b style="color:${s.color}">${code}</b><br><small style="color:#cbd5e1">${midiName(m)}</small>
        </td>`;
      }).join('');
      return `<tr><th style="text-align:left">${r.f}</th>${cells}</tr>`;
    }).join('');

    refModal.innerHTML = `
      <div class="cg-ref-card" role="dialog" aria-modal="true">
        <h3><span>📋 大提琴第一把位出貓速查表（點格聽聲）</span><button type="button" class="cg-btn" id="cgRefClose">✕ 關閉</button></h3>
        <table class="cg-ref-table">
          <thead>
            <tr>
              <th>手指／貼紙線</th>
              <th style="color:#f43f5e">A 弦（最左）</th>
              <th style="color:#f59e0b">D 弦</th>
              <th style="color:#10b981">G 弦</th>
              <th style="color:#38bdf8">C 弦（最右）</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <ul class="cg-ref-notes">
          <li><b>直向視角＋Ghost 手指</b>：由左至右 <b>A → D → G → C</b>，最頂係空弦 <code>0</code>，由上至下係 <code>1 / 2 / 3 / 4</code> 指；半透明 Ghost 手指會實時示範「疊指撐弦」同換把位。</li>
          <li><b>Ghost 琴弓與自動弓法</b>：即使樂譜冇寫弓法，系統亦會按「強拍下弓 <code>∏ →</code>、弱起拍上弓 <code>V ←</code>、分弓自然交替、休止符後重設、圓滑線連弓」自動推算；點弓向膠囊或弓道區隨時可手動反轉某一音弓向！</li>
          <li><b>譜面與 PDF 印出 ∏ / V</b>：預設唔會喺五線譜加印弓法符號；如需連同 <code>∏ / V</code> 一齊印落五線譜或 PDF，只要撳「⚙ 設定」勾選 <b>「∏/V 譜面弓法」</b> 即可。</li>
        </ul>
      </div>
    `;
    document.body.appendChild(refModal);
    refModal.onclick = e => { if (e.target === refModal) refModal.hidden = true; };
    $cg('cgRefClose').onclick = () => { refModal.hidden = true; };
    refModal.querySelectorAll('[data-cg-midi]').forEach(td => {
      td.onclick = () => {
        const m = +td.dataset.cgMidi, si = +td.dataset.cgStr, sm = +td.dataset.cgSemi;
        st.audition = { strIdx: si, semis: sm, pitch: m, until: performance.now() + 900 };
        playCelloPitch(m, 0.85);
        drawFingerboard();
      };
    });

    $cg('cgModeSel').value = st.mode;
    $cg('cgOctSel').value = String(st.octShift);
    $cg('cgTapeSel').value = st.tapes;
    $cg('cgGhostFingers').checked = st.showGhostFingers;
    $cg('cgGhostBow').checked = st.showGhostBow;
    $cg('cgShowCodes').checked = st.showCodes;
    $cg('cgColorNotes').checked = st.colorNotes;
    $cg('cgShowBowMarks').checked = st.showBowMarks;
    $cg('cgBowMirror').checked = st.bowMirror;

    $cg('cgBowPill').onclick = () => flipCurrentBow();
    $cg('cgSetBtn').onclick = () => {
      st.settingsOpen = !st.settingsOpen;
      $cg('cgSettings').hidden = !st.settingsOpen;
      $cg('cgSetBtn').classList.toggle('on', st.settingsOpen);
      setTimeout(drawFingerboard, 30);
    };
    $cg('cgVoiceSel').onchange = e => {
      st.voiceKey = e.target.value;
      st.bowOverrides.clear();
      recomputePlan();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
      updateForScoreQ(currentScoreQ());
    };
    $cg('cgModeSel').onchange = e => {
      st.mode = e.target.value;
      savePrefs();
      recomputePlan();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
      updateForScoreQ(currentScoreQ());
    };
    $cg('cgOctSel').onchange = e => {
      st.octShift = +e.target.value || 0;
      savePrefs();
      recomputePlan();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
      updateForScoreQ(currentScoreQ());
    };
    $cg('cgTapeSel').onchange = e => {
      st.tapes = e.target.value;
      savePrefs();
      drawFingerboard();
    };
    $cg('cgGhostFingers').onchange = e => {
      st.showGhostFingers = e.target.checked;
      savePrefs();
      drawFingerboard();
    };
    $cg('cgGhostBow').onchange = e => {
      st.showGhostBow = e.target.checked;
      savePrefs();
      drawFingerboard();
    };
    $cg('cgShowCodes').onchange = e => {
      st.showCodes = e.target.checked;
      savePrefs();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
    };
    $cg('cgColorNotes').onchange = e => {
      st.colorNotes = e.target.checked;
      savePrefs();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
    };
    $cg('cgShowBowMarks').onchange = e => {
      st.showBowMarks = e.target.checked;
      savePrefs();
      if (typeof renderScore === 'function' && S && S.arr) renderScore();
    };
    $cg('cgBowMirror').onchange = e => {
      st.bowMirror = e.target.checked;
      savePrefs();
      updateHudText();
      drawFingerboard();
    };
    $cg('cgMicBtn').onclick = () => toggleMic();
    $cg('cgWaitBtn').onclick = async () => {
      st.waitPractice = !st.waitPractice;
      st.waitHoldFrames = 0;
      if (st.waitPractice) {
        if (typeof S !== 'undefined' && S && S.playing && typeof pause === 'function') pause();
        if (!st.micOn) await toggleMic();
        if (st.steps.length) {
          const curQNow = currentScoreQ();
          const idx = st.steps.findIndex(sp => sp.q >= curQNow - 0.15);
          st.waitStepIdx = idx >= 0 ? idx : 0;
          advanceWaitStep(0);
        }
      }
      syncHeadButtons();
    };
    $cg('cgRefBtn').onclick = () => { refModal.hidden = false; };
    $cg('cgDemoBtn').onclick = () => loadBachCelloDemo();
    $cg('cgCloseBtn').onclick = () => close();
    $cg('cgCanvas').addEventListener('pointerdown', handleCanvasTap);

    if (typeof ResizeObserver !== 'undefined') {
      st.ro = new ResizeObserver(() => { if (st.active) drawFingerboard(); });
      st.ro.observe(dock);
    }
  }

  function applyLayoutClasses() {
    document.body.classList.toggle('cg-open', st.active);
    const dock = $cg('cgDock');
    if (dock) {
      dock.hidden = !st.active;
      if (st.active) setTimeout(drawFingerboard, 35);
    }
  }

  function syncHeadButtons() {
    const mb = $cg('cgMicBtn');
    if (mb) {
      mb.classList.toggle('live', st.micOn);
      mb.textContent = st.micOn ? '🎙 收音：開' : '🎙 音準收音';
    }
    const wb = $cg('cgWaitBtn');
    if (wb) {
      wb.classList.toggle('on', st.waitPractice);
      wb.textContent = st.waitPractice ? '🎯 跟拉中' : '🎯 逐音跟拉';
    }
    const topBtn = $cg('btnCelloGuide');
    if (topBtn) topBtn.classList.toggle('on', st.active);
  }

  function refreshVoiceDropdown() {
    const sel = $cg('cgVoiceSel');
    if (!sel) return;
    const vs = availableVoices();
    const cur = resolveTargetVoice();
    sel.innerHTML = '<option value="auto">自動（優先大提琴）</option>' +
      vs.map(v => `<option value="${v.k}">${v.label} (${v.notes.length}音)</option>`).join('');
    sel.value = (st.voiceKey !== 'auto' && vs.some(v => v.k === st.voiceKey)) ? st.voiceKey : 'auto';
    if (!vs.length) {
      const det = $cg('cgDetail');
      if (det) det.textContent = '未載入樂譜：請匯入大提琴譜，或撳下方「🎼 巴赫示範」！';
    } else if (cur && cur.k === 'RH' && st.octShift === 0) {
      const med = cur.notes.map(n => n.pitch).sort((a, b) => a - b)[cur.notes.length >> 1];
      if (med > 74) {
        const det = $cg('cgDetail');
        if (det) det.textContent = '💡 高音旋律：可撳「⚙ 設定 → 八度 −1」轉入大提琴音域';
      }
    }
  }

  function currentScoreQ() {
    try {
      if (typeof curQ === 'function' && typeof toScoreQ === 'function') return toScoreQ(curQ());
    } catch (e) {}
    return 0;
  }

  function updateHudText() {
    const pill = $cg('cgNowPill');
    const bowPill = $cg('cgBowPill');
    const det = $cg('cgDetail');
    const nxtEl = $cg('cgNext');
    if (!pill || !det) return;

    const cur = st.activeNotes && st.activeNotes[0];
    if (!cur) {
      pill.className = 'cg-now-pill';
      pill.textContent = st.steps.length ? '🎻 等候起音' : '🎻 未有音符';
      if (bowPill) bowPill.hidden = true;
      if (nxtEl) nxtEl.textContent = st.nextNotes.length ? `下粒 ○ ${st.nextNotes.map(x => x.fullCode).join('+')}` : '';
      return;
    }

    pill.className = `cg-now-pill str-${cur.str}`;
    pill.textContent = st.activeNotes.map(x => x.fullCode).join(' + ');

    if (bowPill) {
      const isDown = cur.bow !== 'up';
      const dirArrow = (isDown !== st.bowMirror) ? '→' : '←';
      bowPill.hidden = false;
      bowPill.classList.toggle('up', !isDown);
      bowPill.textContent = `${isDown ? '∏ 下弓' : 'V 上弓'} ${dirArrow}`;
    }

    const posTxt = cur.pos === 0 ? '空弦' : `第${cur.pos}把位`;
    const fDesc = cur.finger === 0 ? '0空弦' : `${cur.fingerTxt}指`;
    det.textContent = `${cur.str}弦 · ${posTxt} · ${fDesc} · ${midiName(cur.effPitch)}`;
    if (nxtEl) {
      nxtEl.textContent = st.nextNotes.length ? `○ ${st.nextNotes.map(x => x.fullCode).join('+')}` : '尾音';
    }
  }

  function updateForScoreQ(qScore) {
    if (!st.active) return;
    st.curScoreQ = qScore;
    if (!st.steps.length) {
      applyStepIndex(-1);
      return;
    }
    if (st.waitPractice) {
      applyStepIndex(st.waitStepIdx);
      return;
    }
    let hitIdx = -1;
    for (let i = 0; i < st.steps.length; i++) {
      const sp = st.steps[i];
      if (qScore >= sp.q - 0.04 && qScore < sp.qEnd - 0.015) {
        hitIdx = i;
        break;
      }
      if (sp.q > qScore + 0.02) {
        hitIdx = Math.max(0, i - 1);
        break;
      }
    }
    if (hitIdx < 0) hitIdx = st.steps.length - 1;
    applyStepIndex(hitIdx);
  }

  /* ==================== 九、生命週期掛接 ==================== */
  function open() {
    buildUI();
    st.active = true;
    recomputePlan();
    refreshVoiceDropdown();
    applyLayoutClasses();
    syncHeadButtons();
    if (typeof S !== 'undefined' && S && S.arr && typeof renderScore === 'function') {
      renderScore();
      updateForScoreQ(currentScoreQ());
    } else {
      updateHudText();
      drawFingerboard();
    }
  }

  function close() {
    if (!st.active) return;
    st.active = false;
    st.waitPractice = false;
    stopMic();
    applyLayoutClasses();
    syncHeadButtons();
    if ($cg('cgRefModal')) $cg('cgRefModal').hidden = true;
    if (typeof S !== 'undefined' && S && S.arr && typeof renderScore === 'function') {
      renderScore();
    }
  }

  function toggle() {
    if (st.active) close();
    else open();
  }

  function onScoreRender() {
    if (!st.active) return;
    refreshVoiceDropdown();
    updateForScoreQ(currentScoreQ());
  }

  let _lastTickQ = -999;
  let _lastDrawMs = 0;
  function tick(qPlay) {
    if (!st.active) return;
    const nowMs = performance.now();
    const animating = st.animStartMs > 0 && (nowMs - st.animStartMs) <= st.animDurMs + 40;
    const neonOrBowAlive = st.activeNotes.length > 0 && (nowMs - _lastDrawMs >= 32);
    const qScore = (typeof toScoreQ === 'function') ? toScoreQ(qPlay) : qPlay;
    if (Math.abs(qScore - _lastTickQ) > 0.01 || animating || neonOrBowAlive || st.micOn || st.audition) {
      _lastTickQ = qScore;
      _lastDrawMs = nowMs;
      updateForScoreQ(qScore);
      if (st.micOn) updateLiveTunerAndWait();
    }
  }

  return {
    get active() { return st.active; },
    get showCodes() { return st.showCodes; },
    get showBowMarks() { return st.showBowMarks; },
    STRINGS,
    DISPLAY_STRINGS,
    open,
    close,
    toggle,
    flipCurrentBow,
    loadBachCelloDemo,
    solveCelloFingering,
    solveCelloBowing,
    getScoreCodeMap,
    decorateSvg,
    onScoreRender,
    tick,
    playCelloPitch
  };
})();
