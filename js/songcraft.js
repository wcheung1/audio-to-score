/* ==================== v58 流行作曲工作台 (js/songcraft.js) ====================
   獨立零外部依賴模組：
   1. 🧱 段落結構積木軌（Arrangement Track）：
      - 標記 Intro / Verse / Pre-Chorus / Chorus / Bridge / Outro 色塊與編曲能量檔（留白 / 鋪底 / 爆發）
      - 一鍵複製整段到曲尾、上下對調段落次序、最後副歌一鍵升 Key（+1/+2 半音，同步轉調音符、和弦名與調號）
      - 連結「林家謙式・留白抒情（terence）」與段落能量動態編曲
   2. 🎹 和弦墊（Chord Pads）＋ Loop 多 Take 即興錄譜拼接（Quick Swipe Comping）：
      - 8 格互動高階和弦墊（觸控 / 滑鼠 / 鍵盤 1–8 試彈）＋ 流行／林家謙／周杰倫進行快選 ＋ 下一步推薦和弦
      - 4 / 8 小節和弦循環伴奏＋自動連錄 Take 1 / Take 2 / Take 3…（支援 Roland USB MIDI ＋ 電腦鍵盤）
      - 逐小節點選拼接（Quick Swipe Comping）、試聽拼接成品並一鍵寫入主樂譜
   3. 📸 A/B 靈感版本庫（Song Snapshots）：
      - 隨時儲存多個命名快照、釘選 A / B 版一鍵即時切換比較試聽與安全還原（連同 Ctrl+Z 復原保護）
   ================================================================================ */
window.Songcraft = (() => {
  const $g = id => document.getElementById(id);
  const mod = (a, n) => ((a % n) + n) % n;
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const SEC_META = {
    intro:  { zh: 'Intro 前奏',      defLabel: 'Intro',      defEnergy: 'minimal' },
    verse:  { zh: 'Verse 主歌',      defLabel: 'Verse',      defEnergy: 'minimal' },
    pre:    { zh: 'Pre-Chorus 導歌', defLabel: 'Pre-Chorus', defEnergy: 'mid'     },
    chorus: { zh: 'Chorus 副歌',     defLabel: 'Chorus',     defEnergy: 'full'    },
    bridge: { zh: 'Bridge 橋段',     defLabel: 'Bridge',     defEnergy: 'mid'     },
    outro:  { zh: 'Outro 尾奏',      defLabel: 'Outro',      defEnergy: 'minimal' }
  };
  const ENERGY_LBL = { minimal: '☁️ 留白', mid: '🌊 鋪底', full: '🔥 爆發' };
  const PCF = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };
  const MAJ_FIFTHS_TO_PC = f => mod(f * 7, 12);

  // 內建 8 格和弦墊進行預設（C 大調基準，自動移去用戶所選調）
  const PAD_PROGS = {
    terenceMinimal: {
      name: '林家謙式・留白抒情（Cmaj7–G/B–Am9–Em7/G–Fmaj7–Fm6–Dm9–G7sus4）',
      chords: ['Cmaj7', 'G/B', 'Am9', 'Em7/G', 'Fmaj7', 'Fm6', 'Dm9', 'G7sus4']
    },
    terenceFloat: {
      name: '廣東歌空氣感（Fmaj7–G6–Em7–Am9–Dm9–G7sus4–Cmaj7–Csus2）',
      chords: ['Fmaj7', 'G6', 'Em7', 'Am9', 'Dm9', 'G7sus4', 'Cmaj7', 'Csus2']
    },
    jayCanon: {
      name: '周杰倫式卡農（Cadd9–G/B–Am7–Em7/G–Fmaj7–C/E–Dm7–G7sus4）',
      chords: ['Cadd9', 'G/B', 'Am7', 'Em7/G', 'Fmaj7', 'C/E', 'Dm7', 'G7sus4']
    },
    jayIVm: {
      name: '深情借用小調 IVm（Cadd9–Em7/B–Am7–Am7/G–Fmaj7–Fm6–C/E–Gsus4）',
      chords: ['Cadd9', 'Em7/B', 'Am7', 'Am7/G', 'Fmaj7', 'Fm6', 'C/E', 'Gsus4']
    },
    royal4536: {
      name: '4536251 萬能副歌（Fmaj7–G–Em7–Am7–Dm7–G7–Cmaj7–Cadd9）',
      chords: ['Fmaj7', 'G', 'Em7', 'Am7', 'Dm7', 'G7', 'Cmaj7', 'Cadd9']
    },
    pop1564: {
      name: '流行 1–5–6–4（Cadd9–G–Am7–Fmaj7 ×2）',
      chords: ['Cadd9', 'G', 'Am7', 'Fmaj7', 'Cadd9', 'G/B', 'Am9', 'Fmaj7']
    }
  };

  // 功能和聲「下一步推薦和弦」（以相對大調主音半音計）
  const NEXT_SUGGESTIONS = {
    0:  [{ deg: 7, suf: '', bassOff: 4, why: '級進下行 V/7' }, { deg: 5, suf: 'maj7', why: '開闊溫暖 IVmaj7' }, { deg: 9, suf: 'm9', why: '抒情轉入 vi9' }, { deg: 4, suf: 'm7', why: '留白推進 iii7' }],
    2:  [{ deg: 7, suf: '7sus4', why: '標準懸留 V7sus4' }, { deg: 7, suf: '9', why: '柔和屬九 V9' }, { deg: 5, suf: 'm6', why: '廣東歌深情借用 iv6' }, { deg: 4, suf: '7', why: '副屬推進 V/vi' }],
    4:  [{ deg: 9, suf: 'm9', why: '順行轉入 vi9' }, { deg: 5, suf: 'maj7', why: '柔和上行 IVmaj7' }, { deg: 9, suf: '7', why: '副屬推向 ii' }, { deg: 2, suf: 'm9', why: '流暢落入 ii9' }],
    5:  [{ deg: 7, suf: '7sus4', why: '穩定推向屬和弦' }, { deg: 5, suf: 'm6', why: '林家謙／周杰倫最愛 IV→iv6' }, { deg: 4, suf: 'm7', why: '柔和下行 IV→iii7' }, { deg: 0, suf: 'add9', bassOff: 4, why: '轉位過渡 I/3' }],
    7:  [{ deg: 0, suf: 'maj7', why: '留白解決 Imaj7' }, { deg: 9, suf: 'm9', why: '假終止延長情緒 vi9' }, { deg: 4, suf: 'm7', why: '4536 進行 V→iii7' }, { deg: 5, suf: 'maj7', why: '反推回暖 IVmaj7' }],
    9:  [{ deg: 5, suf: 'maj7', why: '經典抒情 vi→IVmaj7' }, { deg: 4, suf: 'm7', bassOff: 3, why: '卡農低音下行 iii7/G' }, { deg: 2, suf: 'm9', why: '循環推進 vi→ii9' }, { deg: 7, suf: '', why: '直接上揚 vi→V' }]
  };

  let built = false;
  let openFlag = false;
  let activeTab = 'arr';

  // Chord Pads & Loop Multi-Take 狀態
  let padKeyTonic = 0; // 0=C .. 11=B
  let padBars = 4;     // 4 or 8
  let padB = 4;        // 跟隨目前樂譜拍號（支援 4/4、3/4、2/4、6/8）
  let padBpm = 84;
  let padFeel = 'minimal'; // 'minimal' | 'arp' | 'pop'
  let padChords = [];  // array of 8 { root, suf, bass, name }
  let selPadIdx = 0;

  let loopMode = null; // null | 'play' | 'rec' | 'comp'
  let loopTimer = null;
  let loopStartSec = 0;
  let loopLastSchedStep = -1;
  let loopCountInBeats = 0;
  let clickSyn = null;
  let curTakeIdx = -1;
  let takes = [];      // [{ id, name, rawNotes: [{pitch, q0, q1, vel}], bars: { 0:[...], ... } }]
  let heldRec = new Map(); // key -> { pitch, q0, vel, takeIdx }
  let compPick = [];   // compPick[barIdx] = takeIdx (0-based, or -1 for empty)

  // A/B 靈感版本庫狀態
  let snapshots = [];  // [{ id, name, at, bars, keyName, bpm, notesCnt, secSummary, data }]
  let pinA = null;
  let pinB = null;
  let activeAB = null; // 'A' | 'B' | null

  function setStat(msg) {
    const el = $g('scStat');
    if (el) el.textContent = msg;
  }

  /* ==================== 核心工具：音名與和弦拼寫 ==================== */
  function spellChordObj(root, suf, bass, fifths = 0) {
    const tm = MAJ_FIFTHS_TO_PC(fifths);
    const diat = new Set([0, 2, 4, 5, 7, 9, 11].map(i => (i + tm) % 12));
    const rs = Core.chordRootSpell(mod(root, 12), fifths, diat, suf || '');
    const bs = (bass != null && mod(bass, 12) !== mod(root, 12))
      ? Core.spellRel(rs, mod(bass - root, 12), mod(bass, 12))
      : null;
    const nm = x => x.step + (x.alter === 1 ? '♯' : x.alter === -1 ? '♭' : '');
    const dispSuf = (Arranger.SUF_DISP && Arranger.SUF_DISP[suf]) ?? (suf || '');
    return {
      root: mod(root, 12),
      suf: suf || '',
      bass: bass != null ? mod(bass, 12) : mod(root, 12),
      rs,
      bs,
      name: nm(rs) + dispSuf + (bs ? '/' + nm(bs) : '')
    };
  }

  function buildPadChords(progKey, tonic) {
    const p = PAD_PROGS[progKey] || PAD_PROGS.terenceMinimal;
    const f = PCF[mod(tonic, 12)] ?? 0;
    return p.chords.map(sym => {
      const c = Arranger.parseChord(sym) || { root: 0, suf: 'maj7', bass: 0 };
      return spellChordObj(c.root + tonic, c.suf, c.bass + tonic, f);
    });
  }

  function voiceChordPitches(ch) {
    const pcs = Arranger.chordPcs(ch.root, ch.suf);
    let bassMidi = 36 + mod(ch.bass, 12);
    if (bassMidi < 40) bassMidi += 12; // 40..51 (E2..D#3)
    const out = [bassMidi];
    let cur = 55;
    for (const pc of pcs.slice(0, 4)) {
      let p = 48 + mod(pc, 12);
      while (p < cur - 2) p += 12;
      while (p > 74) p -= 12;
      if (!out.includes(p)) out.push(p);
      cur = Math.max(cur, p);
    }
    return out.sort((a, b) => a - b);
  }

  /* ==================== 一、段落結構積木軌演算法（純邏輯可單測） ==================== */
  function ensureSectionsArray(arr) {
    if (!arr) return [];
    if (!Array.isArray(arr.sections)) arr.sections = [];
    const maxB = Math.max(0, (arr.totalBars || 1) - 1);
    arr.sections = arr.sections
      .filter(s => s && typeof s.bar0 === 'number' && typeof s.bar1 === 'number')
      .map((s, idx) => ({
        id: s.id || ('sec_' + (idx + 1) + '_' + Math.random().toString(36).slice(2, 5)),
        type: SEC_META[s.type] ? s.type : 'verse',
        label: String(s.label || (SEC_META[s.type] ? SEC_META[s.type].defLabel : 'Section')).trim(),
        bar0: Math.max(0, Math.min(maxB, Math.round(s.bar0))),
        bar1: Math.max(0, Math.min(maxB, Math.round(s.bar1))),
        energy: ['minimal', 'mid', 'full'].includes(s.energy) ? s.energy : 'mid'
      }))
      .map(s => (s.bar1 < s.bar0 ? { ...s, bar1: s.bar0 } : s))
      .sort((a, b) => a.bar0 - b.bar0 || a.bar1 - b.bar1);
    return arr.sections;
  }

  function autoBuildSections(totalBars) {
    const n = Math.max(1, totalBars || 8);
    if (n <= 8) {
      const m = Math.max(1, Math.floor(n / 2));
      return [
        { id: 'sec_1', type: 'verse',  label: 'Verse 1',  bar0: 0, bar1: m - 1, energy: 'minimal' },
        { id: 'sec_2', type: 'chorus', label: 'Chorus 1', bar0: m, bar1: n - 1, energy: 'full' }
      ];
    }
    if (n <= 16) {
      const q = Math.floor(n / 4);
      return [
        { id: 'sec_1', type: 'verse',  label: 'Verse 1',    bar0: 0,     bar1: q * 2 - 1, energy: 'minimal' },
        { id: 'sec_2', type: 'pre',    label: 'Pre-Chorus', bar0: q * 2, bar1: q * 3 - 1, energy: 'mid' },
        { id: 'sec_3', type: 'chorus', label: 'Chorus 1',   bar0: q * 3, bar1: n - 1,     energy: 'full' }
      ];
    }
    const u = Math.max(4, Math.floor(n / 4));
    const out = [
      { id: 'sec_1', type: 'intro',  label: 'Intro',    bar0: 0,         bar1: Math.min(3, n - 1), energy: 'minimal' },
      { id: 'sec_2', type: 'verse',  label: 'Verse 1',  bar0: 4,         bar1: Math.min(4 + u - 1, n - 1), energy: 'minimal' },
      { id: 'sec_3', type: 'chorus', label: 'Chorus 1', bar0: 4 + u,     bar1: Math.min(4 + u * 2 - 1, n - 1), energy: 'full' }
    ];
    if (4 + u * 2 < n) {
      out.push({ id: 'sec_4', type: 'bridge', label: 'Bridge', bar0: 4 + u * 2, bar1: n - 1, energy: 'mid' });
    }
    return out.filter(s => s.bar0 <= s.bar1 && s.bar0 < n);
  }

  function cloneNoteForBarShift(n, deltaSteps, nextIdFn) {
    const c = JSON.parse(JSON.stringify(n));
    c.id = nextIdFn();
    c.s = n.s + deltaSteps;
    c.e = n.e + deltaSteps;
    return c;
  }

  function copySectionToEndLogic(arr, keyCh, secIdx, nextIdFn) {
    const secs = ensureSectionsArray(arr);
    const sec = secs[secIdx];
    if (!sec) return null;
    const bs = arr.barSteps || (arr.B * 4) || 16;
    const lenBars = sec.bar1 - sec.bar0 + 1;
    const oldTotal = arr.totalBars || 1;
    const dstBar0 = oldTotal;
    const dstBar1 = dstBar0 + lenBars - 1;
    const s0 = sec.bar0 * bs, s1 = (sec.bar1 + 1) * bs;
    const deltaSteps = (dstBar0 - sec.bar0) * bs;

    const idMap = new Map();
    const copyList = list => {
      if (!Array.isArray(list)) return;
      const src = list.filter(n => n.s >= s0 - 1e-6 && n.s < s1 - 1e-6);
      for (const n of src) {
        const cn = cloneNoteForBarShift(n, deltaSteps, nextIdFn);
        cn.e = Math.min(cn.e, (dstBar1 + 1) * bs);
        if (cn.e <= cn.s) cn.e = cn.s + 1;
        idMap.set(n.id, cn.id);
        list.push(cn);
      }
    };
    copyList(arr.rh);
    copyList(arr.lh);
    for (const pt of (arr.parts || [])) copyList(pt.notes);

    // 複製圓滑線、漸強漸弱、表情字、和弦名、小節力度、譜號、轉調
    if (Array.isArray(arr.slurs)) {
      const addSl = [];
      for (const sl of arr.slurs) {
        if (idMap.has(sl.a) && idMap.has(sl.b)) addSl.push({ a: idMap.get(sl.a), b: idMap.get(sl.b) });
      }
      arr.slurs.push(...addSl);
    }
    if (Array.isArray(arr.hairpinSpans)) {
      const addHp = arr.hairpinSpans
        .filter(h => h.s0 >= s0 - 1e-6 && h.s0 < s1 - 1e-6)
        .map(h => ({ ...h, s0: h.s0 + deltaSteps, s1: Math.min(h.s1, s1) + deltaSteps }));
      arr.hairpinSpans.push(...addHp);
    }
    if (Array.isArray(arr.exprs)) {
      const addEx = arr.exprs
        .filter(ex => ex.s >= s0 - 1e-6 && ex.s < s1 - 1e-6)
        .map(ex => ({ ...ex, s: ex.s + deltaSteps }));
      arr.exprs.push(...addEx);
    }
    arr.chords = arr.chords || [];
    arr.dyn = arr.dyn || [];
    for (let k = 0; k < lenBars; k++) {
      const sb = sec.bar0 + k, db = dstBar0 + k;
      arr.chords[db] = arr.chords[sb] ? JSON.parse(JSON.stringify(arr.chords[sb])) : [];
      arr.dyn[db] = arr.dyn[sb] ?? null;
      if (keyCh && keyCh[sb]) keyCh[db] = { ...keyCh[sb] };
      if (arr.clefs) {
        for (const v of Object.keys(arr.clefs)) {
          if (arr.clefs[v] && arr.clefs[v][sb] != null) arr.clefs[v][db] = arr.clefs[v][sb];
        }
      }
    }

    arr.minBars = Math.max(arr.minBars || 0, dstBar1 + 1);
    arr.totalBars = dstBar1 + 1;
    // 自動遞增編號標籤（Chorus 1 → Chorus 2）
    const baseLbl = sec.label.replace(/\s*\d+$/, '').trim() || SEC_META[sec.type].defLabel;
    const sameCnt = secs.filter(x => x.type === sec.type).length;
    const newSec = {
      id: 'sec_' + (secs.length + 1) + '_' + Date.now().toString(36).slice(-3),
      type: sec.type,
      label: `${baseLbl} ${sameCnt + 1}`,
      bar0: dstBar0,
      bar1: dstBar1,
      energy: sec.energy
    };
    arr.sections.push(newSec);
    return newSec;
  }

  function swapAdjacentSectionsLogic(arr, keyCh, idxA, idxB) {
    const secs = ensureSectionsArray(arr);
    if (idxA < 0 || idxB < 0 || idxA >= secs.length || idxB >= secs.length || idxA === idxB) return false;
    const i1 = Math.min(idxA, idxB), i2 = Math.max(idxA, idxB);
    const A = secs[i1], B = secs[i2];
    if (A.bar1 >= B.bar0) return false; // 有重疊唔可以直接對調

    const bs = arr.barSteps || (arr.B * 4) || 16;
    const total = arr.totalBars || 1;
    const lenA = A.bar1 - A.bar0 + 1;
    const lenB = B.bar1 - B.bar0 + 1;
    const midStart = A.bar1 + 1, midEnd = B.bar0 - 1;
    const lenMid = Math.max(0, midEnd - midStart + 1);

    // 建立舊小節 → 新小節 1-to-1 置換表：原本 [A | Mid | B] 變成 [B | Mid | A]
    const barMap = new Array(total);
    for (let b = 0; b < total; b++) barMap[b] = b;
    for (let k = 0; k < lenB; k++) barMap[B.bar0 + k] = A.bar0 + k;
    for (let k = 0; k < lenMid; k++) barMap[midStart + k] = A.bar0 + lenB + k;
    for (let k = 0; k < lenA; k++) barMap[A.bar0 + k] = A.bar0 + lenB + lenMid + k;

    const remapStep = st => {
      const b = Math.max(0, Math.min(total - 1, Math.floor(st / bs + 1e-6)));
      return barMap[b] * bs + (st - b * bs);
    };
    const remapList = list => {
      if (!Array.isArray(list)) return;
      for (const n of list) {
        const dur = n.e - n.s;
        n.s = remapStep(n.s);
        n.e = n.s + dur;
      }
      list.sort((x, y) => x.s - y.s || x.pitch - y.pitch);
    };
    remapList(arr.rh);
    remapList(arr.lh);
    for (const pt of (arr.parts || [])) remapList(pt.notes);
    for (const ex of (arr.exprs || [])) ex.s = remapStep(ex.s);
    for (const hp of (arr.hairpinSpans || [])) {
      const d = hp.s1 - hp.s0;
      hp.s0 = remapStep(hp.s0);
      hp.s1 = hp.s0 + d;
    }

    const oldCh = (arr.chords || []).slice();
    const oldDyn = (arr.dyn || []).slice();
    const oldKc = keyCh ? { ...keyCh } : {};
    const newCh = new Array(total), newDyn = new Array(total);
    if (keyCh) for (const k of Object.keys(keyCh)) delete keyCh[k];
    for (let b = 0; b < total; b++) {
      const nb = barMap[b];
      newCh[nb] = oldCh[b] || [];
      newDyn[nb] = oldDyn[b] ?? null;
      if (keyCh && oldKc[b]) keyCh[nb] = { ...oldKc[b] };
    }
    arr.chords = newCh;
    arr.dyn = newDyn;
    // v68 修正：同步搬移中途轉譜號 (clefs) 同踏板 (pedal)
    if (arr.clefs) {
      for (const v of Object.keys(arr.clefs)) {
        const oldC = arr.clefs[v] || {}, newC = {};
        for (const kb of Object.keys(oldC)) {
          const bIdx = +kb;
          if (bIdx >= 0 && bIdx < total) newC[barMap[bIdx]] = oldC[kb];
        }
        arr.clefs[v] = newC;
      }
    }
    if (Array.isArray(arr.pedal)) {
      for (const pd of arr.pedal) {
        if (pd && pd.down != null && pd.up != null) {
          const dLen = pd.up - pd.down;
          pd.down = remapStep(pd.down);
          pd.up = pd.down + dLen;
        }
      }
    }

    // 更新所有段落嘅起訖小節
    for (const s of secs) {
      if (s === A) { s.bar0 = A.bar0 + lenB + lenMid; s.bar1 = s.bar0 + lenA - 1; }
      else if (s === B) { s.bar0 = A.bar0; s.bar1 = s.bar0 + lenB - 1; }
      else if (s.bar0 >= midStart && s.bar1 <= midEnd) {
        const sh = lenB - lenA;
        s.bar0 += sh; s.bar1 += sh;
      }
    }
    ensureSectionsArray(arr);
    return true;
  }

  function modulateSectionKeyLogic(arr, keyCh, secIdx, semis, coreApi) {
    const secs = ensureSectionsArray(arr);
    const sec = secs[secIdx];
    if (!sec || !semis) return null;
    const bs = arr.barSteps || (arr.B * 4) || 16;
    const s0 = sec.bar0 * bs, s1 = (sec.bar1 + 1) * bs;

    const shiftNotes = list => {
      if (!Array.isArray(list)) return 0;
      let cnt = 0;
      for (const n of list) {
        if (n.s >= s0 - 1e-6 && n.s < s1 - 1e-6) {
          n.pitch = Math.max(21, Math.min(108, n.pitch + semis));
          delete n.sp;
          delete n.cautAcc;
          cnt++;
        }
      }
      return cnt;
    };
    let moved = shiftNotes(arr.rh) + shiftNotes(arr.lh);
    for (const pt of (arr.parts || [])) if (!pt.drum) moved += shiftNotes(pt.notes);

    // 計算該段落原本生效嘅調號 → 升 Key 後新調號
    let baseKey = arr.key || { fifths: 0, mode: 'major' };
    if (keyCh) {
      for (const kb of Object.keys(keyCh).map(Number).sort((a, b) => a - b)) {
        if (kb <= sec.bar0) baseKey = keyCh[kb];
      }
    }
    const baseTonicMaj = MAJ_FIFTHS_TO_PC(baseKey.fifths || 0);
    const newTonicMaj = mod(baseTonicMaj + semis, 12);
    const newFifths = PCF[newTonicMaj] ?? 0;
    const newKey = { fifths: newFifths, mode: baseKey.mode || 'major' };
    newKey.name = coreApi.keyName(newKey);

    if (sec.bar0 === 0) {
      arr.key = { ...arr.key, ...newKey };
    } else if (keyCh) {
      keyCh[sec.bar0] = { fifths: newFifths, mode: newKey.mode };
    }
    // v68 修正：若係中段升 Key 且後面仲有其他未升 Key 嘅段落，自動喺下一段開頭恢復原調號（唔污染後面）
    const nextBar = sec.bar1 + 1;
    if (keyCh && nextBar < (arr.totalBars || 0) && !keyCh[nextBar]) {
      keyCh[nextBar] = { fifths: baseKey.fifths || 0, mode: baseKey.mode || 'major' };
    }

    // 同步轉調該段落所有小節嘅和弦名
    const diat = new Set([0, 2, 4, 5, 7, 9, 11].map(i => (i + newTonicMaj) % 12));
    const nm = x => x.step + (x.alter === 1 ? '#' : x.alter === -1 ? 'b' : '');
    for (let b = sec.bar0; b <= sec.bar1; b++) {
      for (const c of (arr.chords && arr.chords[b]) || []) {
        if (!c || c.root == null) continue;
        c.root = mod(c.root + semis, 12);
        if (c.bass != null) c.bass = mod(c.bass + semis, 12);
        c.rs = coreApi.chordRootSpell(c.root, newFifths, diat, c.suf);
        c.bs = (c.bass != null && c.bass !== c.root) ? coreApi.spellRel(c.rs, mod(c.bass - c.root, 12), c.bass) : null;
        c.pcs = (c.pcs || []).map(x => mod(x + semis, 12));
        c.name = nm(c.rs) + ((Arranger.SUF_DISP && Arranger.SUF_DISP[c.suf]) ?? (c.suf || '')) + (c.bs ? '/' + nm(c.bs) : '');
      }
    }

    if (!/\(\+\d/.test(sec.label)) sec.label = `${sec.label} (+${semis}半音)`;
    return { moved, newKey };
  }

  /* ==================== 二、多 Take 量化與逐小節拼接演算法（純邏輯可單測） ==================== */
  function quantizeTakeNotes(rawNotes, numBars, B = 4, gridStep = 2) {
    // rawNotes: [{ pitch, q0, q1, vel }]（q0/q1 以四分音符拍計，範圍 0 .. numBars*B）
    // gridStep: 2 = 八分音符（2 個 16 分格），1 = 十六分音符
    const barSteps = B * 4;
    const totalSteps = numBars * barSteps;
    const outByBar = {};
    for (let b = 0; b < numBars; b++) outByBar[b] = [];
    if (!rawNotes || !rawNotes.length) return outByBar;

    const quant = rawNotes
      .filter(n => n && isFinite(n.pitch) && isFinite(n.q0) && n.q0 >= -0.25 && n.q0 < numBars * B + 0.1)
      .map(n => {
        const sRaw = Math.max(0, Math.min(totalSteps - gridStep, Math.round((n.q0 * 4) / gridStep) * gridStep));
        const eRaw = Math.max(sRaw + gridStep, Math.min(totalSteps, Math.round(((n.q1 ?? (n.q0 + 0.5)) * 4) / gridStep) * gridStep));
        return { pitch: Math.round(n.pitch), s: sRaw, e: eRaw, vel: Math.max(40, Math.min(115, Math.round((n.vel || 0.72) * 110))) };
      })
      .sort((a, b) => a.s - b.s || b.pitch - a.pitch);

    // 單旋律去重疊並按小節分配
    const clean = [];
    for (const n of quant) {
      const prev = clean[clean.length - 1];
      if (prev && prev.s === n.s && prev.pitch === n.pitch) { prev.e = Math.max(prev.e, n.e); continue; }
      if (prev && prev.s < n.s && prev.e > n.s) prev.e = n.s;
      clean.push(n);
    }
    for (const n of clean) {
      const b = Math.max(0, Math.min(numBars - 1, Math.floor(n.s / barSteps)));
      const bEnd = (b + 1) * barSteps;
      outByBar[b].push({ ...n, e: Math.min(n.e, bEnd) });
    }
    return outByBar;
  }

  function compTakesLogic(takeList, picks, numBars, B = 4) {
    // 依 picks[barIdx] = takeIndex 逐小節拼接成單一連續旋律音符陣列
    const barSteps = B * 4;
    const merged = [];
    for (let b = 0; b < numBars; b++) {
      const ti = picks[b];
      if (ti == null || ti < 0 || ti >= takeList.length) continue;
      const bNotes = (takeList[ti].bars && takeList[ti].bars[b]) || [];
      for (const n of bNotes) {
        if (n.s >= b * barSteps && n.s < (b + 1) * barSteps) {
          merged.push({ ...n });
        }
      }
    }
    merged.sort((a, b) => a.s - b.s || a.pitch - b.pitch);
    return merged;
  }

  /* ==================== 三、DOM 建構與分頁切換 ==================== */
  function buildUI() {
    if (built) return;
    built = true;
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'scDlg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="sc-card">
        <div class="sc-head">
          <h2>✨ 流行作曲工作台 <span class="sc-badge">v58 Songcraft</span></h2>
          <div class="sc-tabs">
            <button type="button" class="sc-tab on" id="scTabArr">🧱 段落積木軌</button>
            <button type="button" class="sc-tab" id="scTabPads">🎹 和弦墊 ＋ Loop 多 Take</button>
            <button type="button" class="sc-tab" id="scTabSnap">📸 A/B 靈感版本庫</button>
          </div>
          <span style="flex:1"></span>
          <span id="scMidiStat" class="midi-pill" title="接駁 Roland 等 USB 電鋼琴即可於和弦 Loop 中多 Take 即興錄譜">🎹 MIDI：偵測中</span>
          <button type="button" class="sc-btn" id="scClose">✕ 關閉</button>
        </div>

        <div class="sc-stat" id="scStat">準備就緒：喺度可以排流行曲段落、一鍵最後副歌升 Key、用林家謙式留白編曲、玩和弦墊 Loop 多 Take 拼接同儲 A/B 快照。</div>

        <!-- TAB 1: 段落結構積木軌 -->
        <div class="sc-pane" id="scPaneArr">
          <div class="sc-bar">
            <button type="button" class="sc-btn primary" id="scAutoSec" title="按全曲小節數自動劃分 Intro / Verse / Pre-Chorus / Chorus">🪄 智能劃分段落</button>
            <label>最後副歌升 Key
              <select id="scModSteps">
                <option value="1">升 1 半音（+1）</option>
                <option value="2" selected>升 2 半音（全音 +2）</option>
              </select>
            </label>
            <button type="button" class="sc-btn warn" id="scModLastChorus" title="自動鎖定最後一段副歌（或最後一段），連同音符、和弦名與調號一鍵升 Key">🚀 最後副歌升 Key</button>
            <span style="flex:1"></span>
            <label>段落動態編曲風格
              <select id="scArrStyleSel">
                <option value="terence" selected>☁️ 林家謙式・留白抒情</option>
                <option value="jay">🎹 周杰倫式・鋼琴抒情</option>
                <option value="ballad">🎵 流行抒情</option>
                <option value="jayrnb">🎷 周杰倫式・R&B</option>
                <option value="jaycn">🏮 周杰倫式・中國風</option>
              </select>
            </label>
            <button type="button" class="sc-btn primary" id="scApplySecArr" title="讀取每個段落嘅能量檔（留白 / 鋪底 / 爆發），即時重新生成對應配器密度嘅編曲">🎼 按段落能量自動編曲</button>
          </div>

          <div class="sc-timeline" id="scTimeline"></div>

          <div class="sc-bar">
            <label>類型
              <select id="scAddType">
                <option value="intro">Intro 前奏</option>
                <option value="verse" selected>Verse 主歌</option>
                <option value="pre">Pre-Chorus 導歌</option>
                <option value="chorus">Chorus 副歌</option>
                <option value="bridge">Bridge 橋段</option>
                <option value="outro">Outro 尾奏</option>
              </select>
            </label>
            <label>名稱 <input type="text" id="scAddLabel" value="Verse 1" style="width:110px"></label>
            <label>第 <input type="number" id="scAddB0" min="1" value="1" style="width:54px"> 至 <input type="number" id="scAddB1" min="1" value="4" style="width:54px"> 小節</label>
            <label>能量
              <select id="scAddEnergy">
                <option value="minimal">☁️ 留白（主歌）</option>
                <option value="mid">🌊 鋪底（導歌／橋段）</option>
                <option value="full">🔥 爆發（副歌）</option>
              </select>
            </label>
            <button type="button" class="sc-btn" id="scAddBtn">＋ 新增段落</button>
          </div>

          <div class="sc-sec-list" id="scSecList"></div>
        </div>

        <!-- TAB 2: 和弦墊 + Loop 多 Take 拼接 -->
        <div class="sc-pane" id="scPanePads" hidden>
          <div class="sc-bar">
            <label>調號
              <select id="scPadKey"></select>
            </label>
            <label>BPM <input type="number" id="scPadBpm" min="45" max="180" value="84" style="width:60px"></label>
            <label>循環長度
              <select id="scPadBars">
                <option value="4" selected>4 小節 Loop</option>
                <option value="8">8 小節 Loop</option>
              </select>
            </label>
            <label>伴奏質感
              <select id="scPadFeel">
                <option value="minimal" selected>☁️ 林家謙式留白</option>
                <option value="arp">🎹 周杰倫式分解</option>
                <option value="pop">🎵 流行柱式和弦</option>
              </select>
            </label>
            <label>和弦進行快選
              <select id="scPadProg"></select>
            </label>
          </div>

          <div class="sc-pad-grid" id="scPadGrid"></div>
          <div class="sc-sug-box" id="scPadSuggest">💡 點選上方任意一個和弦墊（或按鍵盤 1–8）試彈，即顯示下一步推薦和弦。</div>

          <div class="sc-bar">
            <button type="button" class="sc-btn" id="scLoopPlay" title="只循環播和弦伴奏，俾你自由即興試哼／試彈">▶ 試聽和弦 Loop</button>
            <button type="button" class="sc-btn rec" id="scLoopRec" title="1 小節預備拍後循環伴奏，用 Roland 電鋼琴或電腦鍵盤連續錄製 Take 1 / Take 2 / Take 3…">● 開始 Loop 多 Take 錄音</button>
            <button type="button" class="sc-btn" id="scLoopStop" disabled>■ 停止</button>
            <label title="循環錄音時開啟拍子機"><input type="checkbox" id="scPadMetro" checked> 節拍器</label>
            <label title="如果你部電鋼琴自己有喇叭，保持唔勾選避免雙重聲"><input type="checkbox" id="scMidiSnd"> 電腦出聲</label>
            <label>量化
              <select id="scPadQuant">
                <option value="2" selected>8 分音符（順滑）</option>
                <option value="1">16 分音符（精細）</option>
              </select>
            </label>
            <span id="scLoopStatus" style="font-size:12.5px;color:#fbbf24;font-weight:600"></span>
          </div>

          <div class="sc-take-wrap">
            <div id="scTakeGrid"></div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px">
              <button type="button" class="sc-btn" id="scCompPlay" title="播和弦伴奏＋目前每小節揀出嚟嘅最佳 Take 旋律">▶ 試聽拼接成品</button>
              <label style="font-size:12.5px;color:#b9c4d2">寫入方式
                <select id="scCompWriteMode" style="background:#11151b;border:1px solid #303a49;border-radius:6px;padding:4px 7px;color:#fff">
                  <option value="append">附加到目前樂譜曲尾（建新段落）</option>
                  <option value="replace">覆蓋目前樂譜（開新靈感草稿）</option>
                </select>
              </label>
              <button type="button" class="sc-btn primary" id="scCompCommit">✓ 拼接寫入主樂譜</button>
              <button type="button" class="sc-btn danger" id="scCompClear">🗑 清除全部 Takes</button>
            </div>
          </div>
        </div>

        <!-- TAB 3: A/B 靈感版本庫 -->
        <div class="sc-pane" id="scPaneSnap" hidden>
          <div class="sc-bar">
            <label>快照名稱 <input type="text" id="scSnapName" placeholder="例如：副歌 A 版 / 林家謙留白版" style="width:230px"></label>
            <button type="button" class="sc-btn primary" id="scSnapSave">📸 儲存目前樂譜快照</button>
            <button type="button" class="sc-btn" data-qsnap="主歌留白版">＋ 主歌留白版</button>
            <button type="button" class="sc-btn" data-qsnap="副歌 A 版">＋ 副歌 A 版</button>
            <button type="button" class="sc-btn" data-qsnap="副歌 B 版">＋ 副歌 B 版</button>
            <button type="button" class="sc-btn" data-qsnap="升 Key 版">＋ 升 Key 版</button>
          </div>

          <div class="sc-ab-bar">
            <span class="sc-ab-slot" id="scSnapAInfo">🅰️ A 版：未釘選</span>
            <button type="button" class="sc-btn primary" id="scSnapABBtn" title="一鍵即時切換 A / B 兩個版本試聽比較（支援播放中切換）">⇄ 即時切換 A / B 試聽</button>
            <span class="sc-ab-slot" id="scSnapBInfo">🅱️ B 版：未釘選</span>
          </div>

          <div class="sc-snap-grid" id="scSnapList"></div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    // 填滿調號與進行下拉
    const pk = $g('scPadKey');
    const KN = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
    KN.forEach((n, i) => { pk.innerHTML += `<option value="${i}">${n} 大調 / ${KN[(i + 9) % 12]} 小調</option>`; });

    const pp = $g('scPadProg');
    Object.entries(PAD_PROGS).forEach(([k, v]) => { pp.innerHTML += `<option value="${k}">${esc(v.name)}</option>`; });

    // 分頁事件
    const setTab = tab => {
      activeTab = tab;
      [['arr', 'scTabArr', 'scPaneArr'], ['pads', 'scTabPads', 'scPanePads'], ['snap', 'scTabSnap', 'scPaneSnap']].forEach(([t, bt, pn]) => {
        $g(bt).classList.toggle('on', t === tab);
        $g(pn).hidden = t !== tab;
      });
      if (tab === 'arr') renderArrangement();
      if (tab === 'pads') { renderPads(); renderTakeGrid(); }
      if (tab === 'snap') renderSnapshots();
    };
    $g('scTabArr').onclick = () => setTab('arr');
    $g('scTabPads').onclick = () => setTab('pads');
    $g('scTabSnap').onclick = () => setTab('snap');
    $g('scClose').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };

    // TAB 1 綁定
    $g('scAddType').onchange = e => {
      const m = SEC_META[e.target.value];
      if (!m) return;
      const cnt = (S.arr && S.arr.sections ? S.arr.sections.filter(s => s.type === e.target.value).length : 0);
      $g('scAddLabel').value = (e.target.value === 'intro' || e.target.value === 'outro' || e.target.value === 'bridge' || e.target.value === 'pre')
        ? m.defLabel : `${m.defLabel} ${cnt + 1}`;
      $g('scAddEnergy').value = m.defEnergy;
    };
    $g('scAutoSec').onclick = () => {
      if (!S.arr) return;
      Ed.snap();
      S.arr.sections = autoBuildSections(S.arr.totalBars || 8);
      S.dirty = true;
      renderScore();
      renderArrangement();
      setStat(`🪄 已按全曲 ${S.arr.totalBars} 小節智能劃分 ${S.arr.sections.length} 個流行段落！`);
    };
    $g('scAddBtn').onclick = () => {
      if (!S.arr) return;
      const maxB = Math.max(1, S.arr.totalBars || 1);
      const b0 = Math.max(1, Math.min(maxB, +$g('scAddB0').value || 1)) - 1;
      const b1 = Math.max(b0, Math.min(maxB - 1, (+$g('scAddB1').value || (b0 + 4)) - 1));
      const type = $g('scAddType').value || 'verse';
      const label = ($g('scAddLabel').value || '').trim() || SEC_META[type].defLabel;
      const energy = $g('scAddEnergy').value || 'mid';
      Ed.snap();
      ensureSectionsArray(S.arr);
      S.arr.sections.push({ id: 'sec_' + Date.now().toString(36), type, label, bar0: b0, bar1: b1, energy });
      ensureSectionsArray(S.arr);
      S.dirty = true;
      renderScore();
      renderArrangement();
      setStat(`＋ 已新增段落「${label}」（第 ${b0 + 1}–${b1 + 1} 小節 · ${ENERGY_LBL[energy]}）`);
    };
    $g('scModLastChorus').onclick = () => {
      if (!S.arr) return;
      const secs = ensureSectionsArray(S.arr);
      if (!secs.length) {
        alert('請先撳「🪄 智能劃分段落」或新增最少一個段落，再執行最後副歌升 Key。');
        return;
      }
      let targetIdx = -1;
      for (let i = secs.length - 1; i >= 0; i--) if (secs[i].type === 'chorus') { targetIdx = i; break; }
      if (targetIdx < 0) targetIdx = secs.length - 1;
      applyModulateSection(targetIdx, +$g('scModSteps').value || 2);
    };
    $g('scApplySecArr').onclick = applySectionDynamicArrange;

    // TAB 2 綁定
    $g('scPadKey').onchange = e => {
      padKeyTonic = +e.target.value || 0;
      padChords = buildPadChords($g('scPadProg').value, padKeyTonic);
      renderPads();
      renderTakeGrid();
    };
    $g('scPadProg').onchange = e => {
      padChords = buildPadChords(e.target.value, padKeyTonic);
      renderPads();
      renderTakeGrid();
    };
    $g('scPadBpm').onchange = e => { padBpm = Math.max(45, Math.min(180, +e.target.value || 84)); };
    $g('scPadBars').onchange = e => {
      stopLoop();
      padBars = +e.target.value || 4;
      compPick = Array.from({ length: padBars }, (_, b) => (compPick[b] ?? (takes.length ? takes.length - 1 : -1)));
      renderPads();
      renderTakeGrid();
    };
    $g('scPadFeel').onchange = e => { padFeel = e.target.value || 'minimal'; };
    if ($g('scMidiSnd') && window.MidiSoundPref) {
      $g('scMidiSnd').checked = MidiSoundPref.midiEcho;
      $g('scMidiSnd').onchange = e => MidiSoundPref.setMidiEcho(e.target.checked);
    }
    $g('scLoopPlay').onclick = () => startLoop('play');
    $g('scLoopRec').onclick = () => loopMode === 'rec' ? stopLoop() : startLoop('rec');
    $g('scLoopStop').onclick = stopLoop;
    $g('scCompPlay').onclick = () => startLoop('comp');
    $g('scCompCommit').onclick = commitCompToScore;
    $g('scCompClear').onclick = () => {
      if (!takes.length) return;
      stopLoop();
      takes = [];
      compPick = Array(padBars).fill(-1);
      renderTakeGrid();
      setStat('已清除全部錄音 Takes，可以重新開 Loop 錄過。');
    };

    // TAB 3 綁定
    $g('scSnapSave').onclick = () => saveCurrentSnapshot(($g('scSnapName').value || '').trim());
    modal.querySelectorAll('[data-qsnap]').forEach(b => {
      b.onclick = () => saveCurrentSnapshot(b.dataset.qsnap);
    });
    $g('scSnapABBtn').onclick = toggleAB;

    // 鍵盤事件：喺和弦墊分頁按 1–8 試彈墊；錄音中支援電腦鍵盤彈奏旋律！
    const kbDown = new Map();
    window.addEventListener('keydown', e => {
      if (!openFlag) return;
      const tg = e.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA')) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        if (loopMode) stopLoop(); else close();
        return;
      }
      if (activeTab === 'pads') {
        if (loopMode === 'rec') {
          const m = typeof KeyMap !== 'undefined' ? KeyMap.get()[e.code] : null;
          if (m != null && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            if (!e.repeat && !kbDown.has(e.code)) {
              kbDown.set(e.code, m);
              onMIDI(m, 0.78, true, true);
            }
            return;
          }
        } else if (/^Digit[1-8]$/.test(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const idx = +e.code.slice(5) - 1;
          if (idx < padBars && padChords[idx]) {
            e.preventDefault();
            triggerPad(idx);
          }
        }
      }
    }, true);
    window.addEventListener('keyup', e => {
      if (!kbDown.has(e.code)) return;
      const m = kbDown.get(e.code);
      kbDown.delete(e.code);
      onMIDI(m, 0, false, true);
    }, true);
  }

  /* ==================== TAB 1 畫面與互動 ==================== */
  function renderArrangement() {
    if (!S.arr) return;
    const secs = ensureSectionsArray(S.arr);
    const total = Math.max(1, S.arr.totalBars || 1);
    const tl = $g('scTimeline'), list = $g('scSecList');

    // 自動填下一個新增段落預設小節
    const lastEnd = secs.length ? secs[secs.length - 1].bar1 + 1 : 0;
    $g('scAddB0').value = Math.min(total, lastEnd + 1);
    $g('scAddB1').value = Math.min(total, lastEnd + 4);

    if (!secs.length) {
      tl.innerHTML = '<span style="color:#64748b;font-size:12.5px;margin:auto">未劃分段落 — 撳上面「🪄 智能劃分段落」或喺下面手動新增段落色塊</span>';
      list.innerHTML = '';
      return;
    }

    tl.innerHTML = secs.map((s, idx) => {
      const span = Math.max(1, s.bar1 - s.bar0 + 1);
      return `<div class="sc-blk sc-t-${s.type}" data-idx="${idx}" style="flex:${span} 1 ${Math.max(82, span * 26)}px" title="點一下即由第 ${s.bar0 + 1} 小節開始試聽">
        <b>${esc(s.label)}</b>
        <small>m${s.bar0 + 1}–${s.bar1 + 1} · ${ENERGY_LBL[s.energy]}</small>
      </div>`;
    }).join('');
    tl.querySelectorAll('.sc-blk').forEach(b => {
      b.onclick = () => previewSection(+b.dataset.idx);
    });

    list.innerHTML = secs.map((s, idx) => `
      <div class="sc-sec-row" data-type="${s.type}" data-idx="${idx}">
        <select data-f="type" title="段落類型">
          ${Object.entries(SEC_META).map(([k, m]) => `<option value="${k}" ${k === s.type ? 'selected' : ''}>${m.zh}</option>`).join('')}
        </select>
        <input type="text" data-f="label" value="${esc(s.label)}" title="段落名稱（會顯示喺五線譜上方及寫入 MusicXML rehearsal）">
        <span style="font-size:12px;color:#94a3b8">第</span>
        <input type="number" data-f="bar0" min="1" max="${total}" value="${s.bar0 + 1}">
        <span style="font-size:12px;color:#94a3b8">–</span>
        <input type="number" data-f="bar1" min="1" max="${total}" value="${s.bar1 + 1}">
        <span style="font-size:12px;color:#94a3b8">小節</span>
        <select data-f="energy" title="按段落控制自動編曲密度">
          <option value="minimal" ${s.energy === 'minimal' ? 'selected' : ''}>☁️ 留白</option>
          <option value="mid" ${s.energy === 'mid' ? 'selected' : ''}>🌊 鋪底</option>
          <option value="full" ${s.energy === 'full' ? 'selected' : ''}>🔥 爆發</option>
        </select>
        <span style="flex:1"></span>
        <button type="button" class="sc-btn" data-act="play" title="由呢段開頭試聽">▶ 試聽</button>
        <button type="button" class="sc-btn" data-act="up" ${idx === 0 ? 'disabled' : ''} title="同上一段調換次序（連同音符與和弦一齊搬）">⬆</button>
        <button type="button" class="sc-btn" data-act="dn" ${idx === secs.length - 1 ? 'disabled' : ''} title="同下一段調換次序（連同音符與和弦一齊搬）">⬇</button>
        <button type="button" class="sc-btn" data-act="dup" title="複製成段音符、和弦與表情到曲尾">📋 複製到尾</button>
        <button type="button" class="sc-btn warn" data-act="mod" title="將呢段連同和弦與調號升高指定半音">+Key</button>
        <button type="button" class="sc-btn danger" data-act="del" title="只刪除段落標記（唔刪音符）">✕</button>
      </div>
    `).join('');

    list.querySelectorAll('.sc-sec-row').forEach(row => {
      const idx = +row.dataset.idx;
      row.querySelectorAll('[data-f]').forEach(inp => {
        inp.onchange = () => {
          const s = S.arr.sections[idx]; if (!s) return;
          const f = inp.dataset.f;
          if (f === 'type') { s.type = inp.value; row.dataset.type = s.type; }
          else if (f === 'label') s.label = inp.value.trim() || s.label;
          else if (f === 'energy') s.energy = inp.value;
          else if (f === 'bar0') s.bar0 = Math.max(0, Math.min(total - 1, (+inp.value || 1) - 1));
          else if (f === 'bar1') s.bar1 = Math.max(s.bar0, Math.min(total - 1, (+inp.value || 1) - 1));
          ensureSectionsArray(S.arr);
          S.dirty = true;
          renderScore();
          renderArrangement();
        };
      });
      row.querySelectorAll('[data-act]').forEach(btn => {
        btn.onclick = () => {
          const act = btn.dataset.act;
          if (act === 'play') previewSection(idx);
          else if (act === 'up' && idx > 0) applySwapSections(idx - 1, idx);
          else if (act === 'dn' && idx < S.arr.sections.length - 1) applySwapSections(idx, idx + 1);
          else if (act === 'dup') applyCopySectionToEnd(idx);
          else if (act === 'mod') applyModulateSection(idx, +$g('scModSteps').value || 2);
          else if (act === 'del') {
            Ed.snap();
            S.arr.sections.splice(idx, 1);
            S.dirty = true;
            renderScore();
            renderArrangement();
            setStat('已移除段落標記（原樂譜音符不受影響）。');
          }
        };
      });
    });
  }

  function previewSection(idx) {
    if (!S.arr || !S.arr.sections || !S.arr.sections[idx]) return;
    const s = S.arr.sections[idx];
    const q = s.bar0 * (S.arr.B || 4);
    stopLoop();
    if (S.playing) pause();
    seekQ(q);
    play();
    setStat(`▶ 正在試聽段落「${s.label}」（第 ${s.bar0 + 1}–${s.bar1 + 1} 小節）`);
  }

  function applyCopySectionToEnd(idx) {
    if (!S.arr) return;
    Ed.snap();
    const added = copySectionToEndLogic(S.arr, S.keyCh, idx, () => Core.nextId());
    if (!added) return;
    Ed.changed();
    renderArrangement();
    setStat(`📋 已複製段落到曲尾成為「${added.label}」（第 ${added.bar0 + 1}–${added.bar1 + 1} 小節），可用 Ctrl+Z 復原。`);
  }

  function applySwapSections(i1, i2) {
    if (!S.arr) return;
    Ed.snap();
    const ok = swapAdjacentSectionsLogic(S.arr, S.keyCh, i1, i2);
    if (!ok) {
      alert('兩個段落嘅小節範圍有重疊，請先調整起訖小節再對調。');
      return;
    }
    Ed.changed();
    renderArrangement();
    setStat('⇅ 已完成段落對調（連同音符、和弦名、表情與調號一併搬移），可用 Ctrl+Z 復原。');
  }

  function applyModulateSection(idx, semis) {
    if (!S.arr) return;
    Ed.snap();
    const res = modulateSectionKeyLogic(S.arr, S.keyCh, idx, semis, Core);
    if (!res) return;
    Ed.changed();
    renderArrangement();
    setStat(`🚀 已將該段升 Key +${semis} 半音（共移調 ${res.moved} 粒音 → 新調 ${res.newKey.name}，和弦名與調號已同步更新）！`);
  }

  function applySectionDynamicArrange() {
    if (!S.arr) return;
    const styleId = $g('scArrStyleSel').value || 'terence';
    const rh = S.arr.rh || [];
    if (rh.length < 3) {
      alert('目前樂譜右手未有足夠旋律音符（最少 3 粒音）；你可以先用「🎹 和弦墊 ＋ Loop 多 Take」錄一段旋律！');
      return;
    }
    const B = S.arr.B || 4, bpm = S.arr.bpm || 88;
    const by = new Map();
    for (const n of rh) { const c = by.get(n.s); if (!c || n.pitch > c.pitch) by.set(n.s, n); }
    const xs = [...by.values()].sort((a, b) => a.s - b.s);
    const melNotes = xs.map((n, i) => ({
      pitch: n.pitch,
      qs: n.s / 4,
      qe: Math.min(n.e, xs[i + 1] ? xs[i + 1].s : n.e) / 4
    })).filter(n => n.qe > n.qs);

    const k = S.arr.key || { fifths: 0, mode: 'major' };
    const tonicMaj = MAJ_FIFTHS_TO_PC(k.fifths || 0);
    const tonic = k.mode === 'minor' ? mod(tonicMaj + 9, 12) : tonicMaj;
    const keyObj = { tonic, mode: k.mode || 'major', fifths: k.fifths || 0, name: k.name || Core.keyName(k) };
    const diat = new Set([0, 2, 4, 5, 7, 9, 11].map(i => (i + tonicMaj) % 12));
    const spell = { root: (pc, f) => Core.chordRootSpell(pc, f, diat), rel: (rs, iv, pc) => Core.spellRel(rs, mod(iv, 12), pc) };

    const secs = ensureSectionsArray(S.arr);
    const stObj = Arranger.STYLES[styleId] || Arranger.STYLES.terence;
    const prevSecsCopy = JSON.parse(JSON.stringify(secs));

    // 先保存快照保護原稿
    saveCurrentSnapshot(`編曲前自動備份 (${new Date().toTimeString().slice(0, 5)})`, true);

    const res = Arranger.arrange(melNotes, {
      style: styleId, key: keyObj, B, bpm, rate: 'auto',
      intro: 0, outro: false, build: true,
      inst: { ...(stObj.inst || {}) }, seed: 7, spell,
      sections: prevSecsCopy
    });

    const secOf = q => q * 60 / bpm;
    const mk = (n, hand) => ({ pitch: n.pitch, start: secOf(n.qs), end: secOf(n.qe), velocity: n.vel || 78, qs: n.qs, qe: n.qe, hand });
    const tracks = [{ name: 'Melody', zh: '旋律', program: 0, role: 'piano', isMelody: true, notes: res.melody.map(n => mk(n, 'r')) }];
    for (const t of res.tracks) {
      tracks.push({ name: t.name, zh: t.zh, program: t.program, drum: !!t.drum, vol: t.vol, role: t.id === 'piano' ? 'piano' : 'play', notes: t.notes.map(n => mk(n, t.id === 'piano' ? 'l' : undefined)) });
    }
    const per = [];
    for (const c of res.chords) {
      const bar = Math.floor(c.q0 / B + 1e-9);
      (per[bar] = per[bar] || []).push({ step: Math.round((c.q0 - bar * B) * 4), root: c.root, suf: c.suf, kind: c.kind, pcs: Arranger.chordPcs(c.root, c.suf), bass: c.bass !== c.root ? c.bass : null, rs: c.rs, bs: c.bs, name: c.name });
    }
    stopAll();
    S.chordOverride = per;
    S.fixed = { bpm, key: keyObj, B, meter: S.arr.meter || null };
    S.opts.B = B; S.opts.bpm = null; S.opts.key = null;
    ensureTimesig(B, S.fixed.meter);
    S.pedal = res.pedal.map(p => ({ start: secOf(p.qs), end: secOf(p.qe) }));
    S.sourceLabel = '流行作曲工作台 · ' + stObj.name;
    S.level = 5;
    S.dirty = false;
    loadTracks(tracks, true);
    if (S.arr) {
      S.arr.sections = prevSecsCopy;
      renderScore();
    }
    renderArrangement();
    setStat(`🎼 已套用「${stObj.name}」＋ 段落動態能量完成編曲（留白主歌／爆發副歌），並已自動備份原稿到「📸 A/B 靈感版本庫」！`);
  }

  /* ==================== TAB 2: 和弦墊 ＋ Loop 多 Take 錄譜 ==================== */
  function renderPads() {
    const box = $g('scPadGrid');
    if (!box) return;
    if (!padChords.length) padChords = buildPadChords($g('scPadProg').value || 'terenceMinimal', padKeyTonic);
    const activeCount = padBars;
    box.innerHTML = padChords.slice(0, activeCount).map((ch, idx) => `
      <div class="sc-pad ${idx === selPadIdx ? 'sel' : ''}" data-pidx="${idx}">
        <div class="sc-pad-top">
          <span>Bar ${idx + 1}</span>
          <span class="sc-pad-key">${idx + 1}</span>
        </div>
        <div class="sc-pad-name">${esc(ch.name)}</div>
        <div class="sc-pad-sub">
          <span>點按試彈</span>
          <input class="sc-pad-edit" data-pedit="${idx}" value="${esc(ch.name.replace(/♯/g, '#').replace(/♭/g, 'b'))}" title="直接改呢格和弦（例如 Fmaj7、G/B、Fm6）">
        </div>
      </div>
    `).join('');

    box.querySelectorAll('.sc-pad').forEach(el => {
      el.onclick = ev => {
        if (ev.target && ev.target.classList.contains('sc-pad-edit')) return;
        triggerPad(+el.dataset.pidx);
      };
    });
    box.querySelectorAll('.sc-pad-edit').forEach(inp => {
      inp.onclick = ev => ev.stopPropagation();
      inp.onchange = () => {
        const idx = +inp.dataset.pedit;
        const parsed = Arranger.parseChord(inp.value);
        if (!parsed) {
          setStat(`⚠ 讀唔到和弦「${inp.value}」，請試例如 Cmaj7、G/B、Am9、Fm6`);
          inp.value = padChords[idx].name.replace(/♯/g, '#').replace(/♭/g, 'b');
          return;
        }
        const f = PCF[mod(padKeyTonic, 12)] ?? 0;
        padChords[idx] = spellChordObj(parsed.root, parsed.suf, parsed.bass, f);
        selPadIdx = idx;
        renderPads();
        renderTakeGrid();
        triggerPad(idx);
      };
    });
    renderNextChordSuggestions();
  }

  function triggerPad(idx) {
    if (!padChords[idx]) return;
    selPadIdx = idx;
    const ch = padChords[idx];
    const ps = voiceChordPitches(ch);
    AudioUnlock.kick();
    ensureSampler().then(() => {
      if (!sampler) return;
      const now = Tone.now();
      ps.forEach((p, i) => {
        try {
          sampler.triggerAttackRelease(Tone.Frequency(p, 'midi').toNote(), 1.35, now + i * 0.025, i === 0 ? 0.65 : 0.48);
        } catch (e) {}
      });
    });
    const pads = document.querySelectorAll('#scPadGrid .sc-pad');
    pads.forEach((p, i) => {
      p.classList.toggle('sel', i === idx);
      if (i === idx) {
        p.classList.add('hit');
        setTimeout(() => p.classList.remove('hit'), 260);
      }
    });
    renderNextChordSuggestions();
    setStat(`🎹 試彈 Bar ${idx + 1}：${ch.name}（可點下面推薦和弦直接填入下一格）`);
  }

  function renderNextChordSuggestions() {
    const box = $g('scPadSuggest');
    if (!box || !padChords[selPadIdx]) return;
    const cur = padChords[selPadIdx];
    const rel = mod(cur.root - padKeyTonic, 12);
    const list = NEXT_SUGGESTIONS[rel] || NEXT_SUGGESTIONS[0];
    const f = PCF[mod(padKeyTonic, 12)] ?? 0;
    const nextIdx = (selPadIdx + 1) % padBars;

    box.innerHTML = `<span>💡 接喺 <b>${esc(cur.name)}</b> 後面推薦和弦（點一下試聽並填入 Bar ${nextIdx + 1}）：</span>` +
      list.map((sg, i) => {
        const root = mod(padKeyTonic + sg.deg, 12);
        const bass = sg.bassOff != null ? mod(root + sg.bassOff, 12) : root;
        const co = spellChordObj(root, sg.suf, bass, f);
        return `<button type="button" class="sc-sug-chip" data-si="${i}"><b>${esc(co.name)}</b><small>${esc(sg.why)}</small></button>`;
      }).join('');

    box.querySelectorAll('.sc-sug-chip').forEach(btn => {
      btn.onclick = () => {
        const sg = list[+btn.dataset.si];
        const root = mod(padKeyTonic + sg.deg, 12);
        const bass = sg.bassOff != null ? mod(root + sg.bassOff, 12) : root;
        padChords[nextIdx] = spellChordObj(root, sg.suf, bass, f);
        selPadIdx = nextIdx;
        renderPads();
        renderTakeGrid();
        triggerPad(nextIdx);
      };
    });
  }

  function playBackingChordAt(ch, timeSec, beatDur, feel) {
    if (!sampler || !ch) return;
    const ps = voiceChordPitches(ch);
    const nm = p => Tone.Frequency(p, 'midi').toNote();
    try {
      if (feel === 'minimal') {
        // 林家謙式留白：第 1 拍低音＋溫暖中音，第 2.5 拍空氣感高音點綴
        sampler.triggerAttackRelease(nm(ps[0]), beatDur * 3.6, timeSec, 0.56);
        if (ps[1]) sampler.triggerAttackRelease(nm(ps[1]), beatDur * 3.2, timeSec + 0.03, 0.40);
        if (ps[2]) sampler.triggerAttackRelease(nm(ps[2]), beatDur * 2.4, timeSec + beatDur * 1.5, 0.36);
        if (ps[3]) sampler.triggerAttackRelease(nm(ps[3]), beatDur * 1.8, timeSec + beatDur * 2.5, 0.34);
      } else if (feel === 'arp') {
        const seq = [0, 1, 2, 3, 2, 1, 2, 3];
        for (let k = 0; k < 8; k++) {
          const p = ps[Math.min(ps.length - 1, seq[k])];
          sampler.triggerAttackRelease(nm(p), beatDur * 0.85, timeSec + k * beatDur * 0.5, k === 0 ? 0.58 : 0.38);
        }
      } else {
        ps.forEach((p, i) => sampler.triggerAttackRelease(nm(p), beatDur * 1.8, timeSec + i * 0.015, i === 0 ? 0.58 : 0.40));
        ps.slice(1).forEach((p, i) => sampler.triggerAttackRelease(nm(p), beatDur * 1.6, timeSec + beatDur * 2 + i * 0.015, 0.36));
      }
    } catch (e) {}
  }

  function startNewTake() {
    const idx = takes.length;
    takes.push({
      id: 'tk_' + (idx + 1) + '_' + Date.now().toString(36).slice(-3),
      name: `Take ${idx + 1}`,
      rawNotes: [],
      bars: {}
    });
    curTakeIdx = idx;
    const grid = +($g('scPadQuant') ? $g('scPadQuant').value : 2) || 2;
    takes[idx].bars = quantizeTakeNotes([], padBars, padB, grid);
    return idx;
  }

  function finalizeTakeQuant(tIdx) {
    if (tIdx < 0 || tIdx >= takes.length) return;
    const grid = +($g('scPadQuant') ? $g('scPadQuant').value : 2) || 2;
    takes[tIdx].bars = quantizeTakeNotes(takes[tIdx].rawNotes, padBars, padB, grid);
    // 若該小節原本未有揀 Take 而呢個 Take 有音，自動幫用戶揀入拼接成品！
    for (let b = 0; b < padBars; b++) {
      if ((compPick[b] == null || compPick[b] < 0) && takes[tIdx].bars[b] && takes[tIdx].bars[b].length) {
        compPick[b] = tIdx;
      }
    }
    renderTakeGrid();
  }

  async function startLoop(mode) {
    stopLoop();
    stopAll();
    AudioUnlock.kick();
    await ensureSampler();
    if (typeof ScoreMIDI !== 'undefined') ScoreMIDI.init();

    padBpm = Math.max(45, Math.min(180, +($g('scPadBpm').value) || 84));
    padBars = +($g('scPadBars').value) || 4;
    padB = Math.max(2, Math.round((S && S.arr && S.arr.B) || 4));
    padFeel = $g('scPadFeel').value || 'minimal';
    if (!padChords.length) padChords = buildPadChords($g('scPadProg').value, padKeyTonic);
    if (compPick.length !== padBars) compPick = Array.from({ length: padBars }, (_, b) => compPick[b] ?? -1);

    const compNotes = (mode === 'comp') ? compTakesLogic(takes, compPick, padBars, padB) : [];
    if (mode === 'comp' && !compNotes.length) {
      setStat('⚠ 目前拼接清單未有錄音音符，請先按「● 開始 Loop 多 Take 錄音」錄幾個 Take！');
      return;
    }

    loopMode = mode;
    heldRec.clear();
    loopCountInBeats = (mode === 'rec') ? padB : 0;
    const spq = 60 / padBpm;
    const totalBeats = padBars * padB;
    const now0 = Tone.context.currentTime + 0.14;
    loopStartSec = now0 + loopCountInBeats * spq;
    loopLastSchedStep = -loopCountInBeats - 1;

    if ($g('scPadMetro') && $g('scPadMetro').checked && !clickSyn) {
      clickSyn = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 }, volume: -7 }).toDestination();
    }
    if (mode === 'rec') startNewTake();

    $g('scLoopStop').disabled = false;
    $g('scLoopRec').classList.toggle('live', mode === 'rec');
    $g('scLoopRec').textContent = mode === 'rec' ? '■ 停止錄音' : '● 開始 Loop 多 Take 錄音';

    const tick = () => {
      if (!loopMode) return;
      const now = Tone.context.currentTime;
      const aheadSec = 0.22;
      const beatNow = (now - loopStartSec) / spq;
      const maxBeatToSched = Math.floor((now + aheadSec - loopStartSec) / spq);

      while (loopLastSchedStep < maxBeatToSched) {
        loopLastSchedStep++;
        const bAbs = loopLastSchedStep;
        const t = loopStartSec + bAbs * spq;
        if (t < now - 0.03) continue;

        if (bAbs < 0) {
          // 預備拍
          if (clickSyn) try { clickSyn.triggerAttackRelease(bAbs === -padB ? 'C6' : 'G5', '32n', t, 0.9); } catch (e) {}
          continue;
        }
        const beatInLoop = mod(bAbs, totalBeats);
        const barInLoop = Math.floor(beatInLoop / padB);
        const beatInBar = beatInLoop % padB;
        const loopNum = Math.floor(bAbs / totalBeats);

        if ($g('scPadMetro') && $g('scPadMetro').checked && clickSyn) {
          try { clickSyn.triggerAttackRelease(beatInBar === 0 ? 'C6' : 'G5', '32n', t, beatInBar === 0 ? 0.85 : 0.5); } catch (e) {}
        }
        if (beatInBar === 0) {
          playBackingChordAt(padChords[barInLoop], t, spq, padFeel);
        }
        // 試聽拼接成品：於每個小節開頭排程該小節拼接好嘅旋律音符
        if (loopMode === 'comp' && beatInBar === 0 && sampler) {
          const bSteps = padB * 4;
          const bStartS = barInLoop * bSteps, bEndS = (barInLoop + 1) * bSteps;
          for (const n of compNotes) {
            if (n.s >= bStartS && n.s < bEndS) {
              const dt = ((n.s - bStartS) / 4) * spq;
              const durS = Math.max(0.1, ((n.e - n.s) / 4) * spq);
              try { sampler.triggerAttackRelease(Tone.Frequency(n.pitch, 'midi').toNote(), durS, t + dt, Math.min(0.95, (n.vel || 82) / 110)); } catch (e) {}
            }
          }
        }
        // 多 Take 循環換圈：當錄音進入新一圈（loopNum 遞增）即自動結算舊 Take 並開啟新 Take！
        if (loopMode === 'rec' && beatInLoop === 0 && loopNum > 0) {
          const prevT = curTakeIdx;
          const delayMs = Math.max(0, Math.round((t - now) * 1000));
          setTimeout(() => {
            if (loopMode !== 'rec') return;
            // 把上一圈仲撳住嘅音收尾喺圈尾
            for (const [k, h] of heldRec.entries()) {
              if (h.takeIdx === prevT) {
                takes[prevT].rawNotes.push({ pitch: h.pitch, q0: h.q0, q1: totalBeats, vel: h.vel });
                heldRec.delete(k);
              }
            }
            finalizeTakeQuant(prevT);
            startNewTake();
            renderTakeGrid();
          }, delayMs);
        }
      }

      // 更新狀態顯示同亮燈小節
      const stEl = $g('scLoopStatus');
      if (beatNow < 0) {
        if (stEl) stEl.textContent = `⏳ 預備拍：${Math.ceil(-beatNow)} …`;
      } else {
        const bLoop = mod(Math.floor(beatNow), totalBeats);
        const barIdx = Math.floor(bLoop / padB);
        const btIdx = (bLoop % padB) + 1;
        if (stEl) {
          stEl.textContent = loopMode === 'rec'
            ? `● 錄緊 Take ${curTakeIdx + 1} · Bar ${barIdx + 1}/${padBars} 第 ${btIdx} 拍（彈完一圈自動開下一個 Take！）`
            : loopMode === 'comp'
              ? `▶ 試聽拼接成品 · Bar ${barIdx + 1}/${padBars} 第 ${btIdx} 拍`
              : `▶ 伴奏循環 · Bar ${barIdx + 1}/${padBars} 第 ${btIdx} 拍`;
        }
        document.querySelectorAll('#scPadGrid .sc-pad').forEach((p, i) => p.classList.toggle('hit', i === barIdx));
        document.querySelectorAll('#scTakeGrid th[data-barcol]').forEach(th => th.classList.toggle('playing-bar', +th.dataset.barcol === barIdx));
      }
    };
    tick();
    loopTimer = setInterval(tick, 40);
  }

  function stopLoop() {
    const wasRec = loopMode === 'rec';
    loopMode = null;
    if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
    if (clickSyn) { try { clickSyn.dispose(); } catch (e) {} clickSyn = null; }
    if (wasRec && curTakeIdx >= 0 && takes[curTakeIdx]) {
      const spq = 60 / padBpm, totalBeats = padBars * padB;
      const curQInLoop = mod(Math.max(0, (Tone.context.currentTime - loopStartSec) / spq), totalBeats);
      for (const h of heldRec.values()) {
        if (takes[h.takeIdx]) takes[h.takeIdx].rawNotes.push({ pitch: h.pitch, q0: h.q0, q1: Math.max(h.q0 + 0.25, curQInLoop), vel: h.vel });
      }
      heldRec.clear();
      // 如果最後一個 Take 完全冇音且已有其他 Take，順手清走空 Take
      if (takes.length > 1 && takes[curTakeIdx].rawNotes.length === 0) {
        takes.pop();
      } else {
        finalizeTakeQuant(curTakeIdx);
      }
      curTakeIdx = -1;
      renderTakeGrid();
      setStat(`✅ 錄音完成（共 ${takes.length} 個 Takes）：喺下方拼接表逐小節點選最好嗰個 Take，再按「✓ 拼接寫入主樂譜」！`);
    }
    if (sampler) try { sampler.releaseAll(); } catch (e) {}
    if ($g('scLoopStop')) $g('scLoopStop').disabled = true;
    if ($g('scLoopRec')) { $g('scLoopRec').classList.remove('live'); $g('scLoopRec').textContent = '● 開始 Loop 多 Take 錄音'; }
    if ($g('scLoopStatus')) $g('scLoopStatus').textContent = '';
    document.querySelectorAll('#scPadGrid .sc-pad').forEach(p => p.classList.remove('hit'));
    document.querySelectorAll('#scTakeGrid th[data-barcol]').forEach(th => th.classList.remove('playing-bar'));
  }

  function onMIDI(pitch, vNorm, isOn, fromKb = false) {
    const playSnd = !(window.MidiSoundPref && MidiSoundPref.muteComputerMidi) && (fromKb || ($g('scMidiSnd') && $g('scMidiSnd').checked));
    if (playSnd) {
      if (isOn) Live.ready().then(() => Live.on(pitch, vNorm));
      else Live.off(pitch);
    }
    if (loopMode !== 'rec' || curTakeIdx < 0 || !takes[curTakeIdx]) return;
    const spq = 60 / padBpm, totalBeats = padBars * padB;
    const rawQ = (Tone.context.currentTime - loopStartSec) / spq;
    if (rawQ < -0.2) return;
    let qInLoop = mod(Math.max(0, rawQ), totalBeats);
    // 換圈搶拍容錯：距離圈尾 <= 80ms 搶彈下圈第 1 拍，自動歸齊 0 唔會切斷落舊圈尾
    const earlyBeats = 0.08 / spq;
    let targetTake = curTakeIdx;
    if (isOn && rawQ > 0.5 && (totalBeats - qInLoop) <= earlyBeats) {
      qInLoop = 0;
    }
    const k = (fromKb ? 'k' : 'm') + pitch;
    if (isOn) {
      heldRec.set(k, { pitch, q0: qInLoop, vel: vNorm, takeIdx: targetTake });
    } else {
      const h = heldRec.get(k);
      if (!h) return;
      heldRec.delete(k);
      const q1 = qInLoop > h.q0 ? qInLoop : totalBeats;
      if (takes[h.takeIdx]) takes[h.takeIdx].rawNotes.push({ pitch: h.pitch, q0: h.q0, q1: Math.max(h.q0 + 0.18, q1), vel: h.vel });
    }
  }

  function miniRollSvg(notes, barIdx) {
    if (!notes || !notes.length) return '';
    const bSteps = padB * 4;
    const s0 = barIdx * bSteps;
    const ps = notes.map(n => n.pitch);
    const lo = Math.min(...ps) - 2, hi = Math.max(...ps) + 2, rng = Math.max(6, hi - lo);
    const rects = notes.map(n => {
      const x = ((n.s - s0) / bSteps) * 100;
      const w = Math.max(6, ((n.e - n.s) / bSteps) * 100);
      const y = (1 - (n.pitch - lo) / rng) * 18 + 2;
      return `<rect x="${x.toFixed(1)}%" y="${y.toFixed(1)}" width="${Math.min(100 - x, w).toFixed(1)}%" height="4" rx="1.5" fill="#34d399"/>`;
    }).join('');
    return `<svg class="sc-mini-roll" viewBox="0 0 100 24" preserveAspectRatio="none">${rects}</svg>`;
  }

  function renderTakeGrid() {
    const box = $g('scTakeGrid');
    if (!box) return;
    if (!takes.length) {
      box.innerHTML = '<div style="padding:14px;text-align:center;color:#64748b;font-size:13px">尚未錄製任何 Take — 按上方紅色「● 開始 Loop 多 Take 錄音」，跟住和弦循環彈 2–3 圈即興旋律，每圈會自動變成新一行 Take 供你逐小節拼接！</div>';
      return;
    }
    let h = '<table class="sc-take-tbl"><thead><tr><th>Take / 小節</th>';
    for (let b = 0; b < padBars; b++) {
      const ch = padChords[b] ? padChords[b].name : `Bar ${b + 1}`;
      h += `<th data-barcol="${b}">Bar ${b + 1}<br><span style="color:#7ff0cf">${esc(ch)}</span></th>`;
    }
    h += '</tr></thead><tbody>';
    takes.forEach((tk, ti) => {
      h += `<tr><td class="sc-take-row-hd">${esc(tk.name)}${ti === curTakeIdx && loopMode === 'rec' ? ' 🔴' : ''}</td>`;
      for (let b = 0; b < padBars; b++) {
        const bns = (tk.bars && tk.bars[b]) || [];
        const picked = compPick[b] === ti;
        h += `<td class="sc-take-cell ${picked ? 'picked' : ''} ${bns.length ? '' : 'empty'}" data-ti="${ti}" data-bi="${b}" title="點一下揀 ${esc(tk.name)} 嘅第 ${b + 1} 小節">
          ${bns.length ? miniRollSvg(bns, b) + `<div class="sc-cell-cnt">${bns.length} 粒音${picked ? ' ✓' : ''}</div>` : '（空）'}
        </td>`;
      }
      h += '</tr>';
    });
    h += '</tbody></table>';
    box.innerHTML = h;

    box.querySelectorAll('.sc-take-cell').forEach(td => {
      td.onclick = () => {
        const ti = +td.dataset.ti, bi = +td.dataset.bi;
        compPick[bi] = (compPick[bi] === ti) ? -1 : ti;
        renderTakeGrid();
      };
    });
  }

  function commitCompToScore() {
    stopLoop();
    const melNotes = compTakesLogic(takes, compPick, padBars, padB);
    if (!melNotes.length) {
      alert('拼接清單入面未有音符，請先錄音並喺拼接表揀選至少一個有音符嘅小節。');
      return;
    }
    const mode = $g('scCompWriteMode').value || 'append';
    const f = PCF[mod(padKeyTonic, 12)] ?? 0;
    const keyObj = { fifths: f, mode: 'major', name: Core.keyName({ fifths: f, mode: 'major' }) };

    // 若目前未開譜或揀覆蓋，建立／重置為新樂譜草稿（保留目前拍號 padB）
    const curB = (mode === 'replace' || !S.arr) ? padB : (S.arr.B || 4);
    const curMeter = (S.arr && S.arr.meter && mode !== 'replace') ? S.arr.meter : null;
    if (!S.arr || mode === 'replace') {
      if (S.arr) saveCurrentSnapshot(`寫入拼接前自動備份 (${new Date().toTimeString().slice(0, 5)})`, true);
      const bs = curB * 4;
      const arr = {
        rh: [], lh: [], chords: Array.from({ length: padBars }, () => []), dyn: Array(padBars).fill(null),
        pedal: [], exprs: [], sections: [], B: curB, barSteps: bs, totalBars: padBars, minBars: padBars,
        bpm: padBpm, key: keyObj, level: 5, slurs: [], hairpins: [], showPiano: true, parts: []
      };
      S.scratch = true; S.raw = null; S.rawOrig = []; S.allRaw = []; S.tracks = [];
      S.fixed = { bpm: padBpm, key: keyObj, B: curB, meter: curMeter };
      S.an = Core.linearAnalysis([], padBpm, curB, keyObj);
      S.marks = {}; S.keyCh = {};
      S.arr = arr;
      if (!S.title || S.title === '未命名') { S.title = '即興創作草稿'; if ($g('title')) $g('title').value = S.title; }
      S.sourceLabel = '流行作曲工作台 · 多 Take 拼接';
    } else {
      Ed.snap();
    }

    const a = S.arr;
    const bs = a.barSteps || 16;
    const dstBar0 = (mode === 'replace') ? 0 : (a.totalBars || 0);
    const stepOff = dstBar0 * bs;

    // 寫入拼接右手旋律
    for (const n of melNotes) {
      a.rh.push({ id: Core.nextId(), pitch: n.pitch, s: n.s + stepOff, e: n.e + stepOff, vel: n.vel || 82 });
    }
    // 寫入和弦墊對應嘅左手留白伴奏同和弦名
    a.chords = a.chords || [];
    a.dyn = a.dyn || [];
    for (let b = 0; b < padBars; b++) {
      const ch = padChords[b];
      if (!ch) continue;
      const db = dstBar0 + b, s0 = db * bs;
      a.chords[db] = [{
        step: 0, root: ch.root, suf: ch.suf, kind: (Arranger.KIND && Arranger.KIND[ch.suf]) || 'major',
        pcs: Arranger.chordPcs(ch.root, ch.suf), bass: ch.bass !== ch.root ? ch.bass : null,
        rs: ch.rs, bs: ch.bs, name: ch.name.replace(/♯/g, '#').replace(/♭/g, 'b')
      }];
      const vp = voiceChordPitches(ch);
      const halfBs = Math.max(4, Math.floor(bs / 2));
      if (padFeel === 'minimal') {
        a.lh.push({ id: Core.nextId(), pitch: vp[0], s: s0, e: s0 + bs, vel: 60 });
        if (vp[1] && bs >= 8) a.lh.push({ id: Core.nextId(), pitch: vp[1], s: s0 + 4, e: s0 + bs, vel: 54 });
        if (vp[2] && bs >= 12) a.lh.push({ id: Core.nextId(), pitch: vp[2], s: s0 + 8, e: s0 + bs, vel: 52 });
      } else {
        for (const p of vp.slice(0, 3)) {
          a.lh.push({ id: Core.nextId(), pitch: p, s: s0, e: s0 + halfBs, vel: 60 });
          if (bs > halfBs) a.lh.push({ id: Core.nextId(), pitch: p, s: s0 + halfBs, e: s0 + bs, vel: 56 });
        }
      }
    }

    a.minBars = Math.max(a.minBars || 0, dstBar0 + padBars);
    a.totalBars = Math.max(a.totalBars || 0, dstBar0 + padBars);
    ensureSectionsArray(a);
    a.sections.push({
      id: 'sec_comp_' + Date.now().toString(36),
      type: a.sections.length === 0 ? 'verse' : 'chorus',
      label: a.sections.length === 0 ? 'Verse 1' : `Idea ${a.sections.length + 1}`,
      bar0: dstBar0,
      bar1: dstBar0 + padBars - 1,
      energy: padFeel === 'minimal' ? 'minimal' : 'mid'
    });
    ensureSectionsArray(a);

    if (mode === 'replace') {
      Core.layoutBars(a, true);
      if (typeof showEmpty === 'function') showEmpty(false);
      ensureTimesig(curB, curMeter);
      if ($g('bpm')) $g('bpm').value = padBpm;
      refreshChrome();
      renderScore();
      buildPart();
      seekQ(0);
    } else {
      Ed.changed();
    }
    setStat(`✓ 已將 ${melNotes.length} 粒拼接旋律＋${padBars} 小節和弦伴奏寫入主樂譜（第 ${dstBar0 + 1}–${dstBar0 + padBars} 小節）！`);
  }

  /* ==================== TAB 3: A/B 靈感版本庫 ==================== */
  function snapStorageKey() {
    const t = String((S && S.title) || 'untitled').trim().toLowerCase().slice(0, 40);
    return 'os.songcraft.snaps.' + t;
  }

  function syncSnapshotPins() {
    if (pinA && !snapshots.some(x => x.id === pinA)) pinA = snapshots[0] ? snapshots[0].id : null;
    if (pinB && !snapshots.some(x => x.id === pinB)) pinB = snapshots[1] ? snapshots[1].id : null;
    if (!pinA || !pinB) activeAB = null;
  }

  function loadSnapshots() {
    const k = snapStorageKey();
    try {
      const raw = window.AppStorage
        ? AppStorage.getSync(k, [])
        : JSON.parse(localStorage.getItem(k) || '[]');
      snapshots = Array.isArray(raw) ? raw : [];
    } catch (e) { snapshots = []; }
    syncSnapshotPins();
    if (window.AppStorage && !AppStorage.isHydrated) {
      AppStorage.getAsync(k, []).then(arr => {
        if (k !== snapStorageKey()) return;
        if (Array.isArray(arr) && arr.length > snapshots.length) {
          snapshots = arr;
          syncSnapshotPins();
          if (openFlag && activeTab === 'snap') renderSnapshots();
        }
      }).catch(() => {});
    }
  }

  function persistSnapshots() {
    const k = snapStorageKey();
    // v69 升級 IndexedDB：每首歌由最多 12 個擴容至 24 個完整快照，不再受 localStorage 5MB 上限威脅！
    while (snapshots.length > 24) snapshots.pop();
    if (window.AppStorage) {
      AppStorage.set(k, snapshots, {
        fallbackTransform: arr => (Array.isArray(arr) ? arr.slice(0, 6) : [])
      }).catch(() => {});
    } else {
      try {
        localStorage.setItem(k, JSON.stringify(snapshots.slice(0, 12)));
      } catch (e) {
        try { snapshots = snapshots.slice(0, 6); localStorage.setItem(k, JSON.stringify(snapshots)); } catch (_) {}
      }
    }
  }

  function saveCurrentSnapshot(name, silent = false) {
    if (!S.arr) { if (!silent) alert('請先打開或建立一份樂譜。'); return; }
    loadSnapshots();
    const stData = Ed.state();
    const secs = (S.arr.sections || []).map(s => s.label).join(' → ') || '未分段落';
    const snapObj = {
      id: 'sn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      name: name || `靈感快照 #${snapshots.length + 1}`,
      at: new Date().toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      bars: S.arr.totalBars || 1,
      keyName: (S.arr.key && S.arr.key.name) || 'C',
      bpm: Math.round(S.arr.bpm || 90),
      notesCnt: (S.arr.rh ? S.arr.rh.length : 0) + (S.arr.lh ? S.arr.lh.length : 0),
      secSummary: secs,
      data: JSON.parse(JSON.stringify(stData))
    };
    snapshots.unshift(snapObj);
    if (!pinA) pinA = snapObj.id;
    else if (!pinB) pinB = snapObj.id;
    persistSnapshots();
    if ($g('scSnapName')) $g('scSnapName').value = '';
    renderSnapshots();
    if (!silent) setStat(`📸 已儲存快照「${snapObj.name}」（${snapObj.bars} 小節 · ${snapObj.notesCnt} 粒音 · ${snapObj.keyName} 調）`);
  }

  function restoreSnapshot(snapId, labelOverride) {
    const sp = snapshots.find(x => x.id === snapId);
    if (!sp || !S.arr) return;
    const wasPlaying = !!S.playing;
    const qCur = (typeof curQ === 'function') ? curQ() : 0;
    if (wasPlaying) pause();
    Ed.snap();
    Ed.restore(JSON.parse(JSON.stringify(sp.data)));
    Ed.changed();
    if (qCur > 0) seekQ(Math.min(qCur, S.arr.totalQ || qCur));
    if (wasPlaying) play();
    renderSnapshots();
    setStat(`↺ 已切換至${labelOverride ? labelOverride + ' ' : ''}「${sp.name}」（${sp.bars} 小節 · ${sp.keyName} 調；可用 Ctrl+Z 復原）`);
  }

  function toggleAB() {
    const a = snapshots.find(x => x.id === pinA);
    const b = snapshots.find(x => x.id === pinB);
    if (!a || !b) {
      alert('請先喺下方快照清單分別撳「釘選 A」同「釘選 B」揀兩個版本，就可以一鍵 A/B 即時切換比較！');
      return;
    }
    if (activeAB === 'A') {
      activeAB = 'B';
      restoreSnapshot(b.id, '🅱️ B 版');
    } else {
      activeAB = 'A';
      restoreSnapshot(a.id, '🅰️ A 版');
    }
  }

  function renderSnapshots() {
    const list = $g('scSnapList');
    if (!list) return;
    const a = snapshots.find(x => x.id === pinA);
    const b = snapshots.find(x => x.id === pinB);
    const infoA = $g('scSnapAInfo'), infoB = $g('scSnapBInfo');
    if (infoA) {
      infoA.textContent = a ? `🅰️ A 版：${a.name}` : '🅰️ A 版：未釘選';
      infoA.classList.toggle('active-ab', activeAB === 'A');
    }
    if (infoB) {
      infoB.textContent = b ? `🅱️ B 版：${b.name}` : '🅱️ B 版：未釘選';
      infoB.classList.toggle('active-ab', activeAB === 'B');
    }

    if (!snapshots.length) {
      list.innerHTML = '<div style="grid-column:1/-1;padding:18px;text-align:center;color:#64748b;font-size:13px">仲未有呢首歌嘅快照 — 按上方「📸 儲存目前樂譜快照」即可記低目前版本，方便 A/B 切換試聽比較！</div>';
      return;
    }

    list.innerHTML = snapshots.map(sp => {
      const isA = sp.id === pinA, isB = sp.id === pinB;
      const isCur = (isA && activeAB === 'A') || (isB && activeAB === 'B');
      return `<div class="sc-snap-card ${isCur ? 'active-snap' : ''}" data-sid="${sp.id}">
        <div class="sc-snap-title">
          <b>${isA ? '🅰️ ' : ''}${isB ? '🅱️ ' : ''}${esc(sp.name)}</b>
          <small style="color:#64748b">${esc(sp.at)}</small>
        </div>
        <div class="sc-snap-meta">${sp.bars} 小節 · ${esc(sp.keyName)} 調 · ♩=${sp.bpm} · ${sp.notesCnt} 粒音<br>段落：${esc(sp.secSummary)}</div>
        <div class="sc-snap-acts">
          <button type="button" class="sc-btn primary" data-sact="load">↺ 還原</button>
          <button type="button" class="sc-btn" data-sact="pinA">${isA ? '✓ 已釘 A' : '釘選 A'}</button>
          <button type="button" class="sc-btn" data-sact="pinB">${isB ? '✓ 已釘 B' : '釘選 B'}</button>
          <button type="button" class="sc-btn" data-sact="ren">✎ 改名</button>
          <button type="button" class="sc-btn danger" data-sact="del">🗑</button>
        </div>
      </div>`;
    }).join('');

    list.querySelectorAll('.sc-snap-card').forEach(card => {
      const sid = card.dataset.sid;
      card.querySelectorAll('[data-sact]').forEach(btn => {
        btn.onclick = () => {
          const act = btn.dataset.sact;
          const sp = snapshots.find(x => x.id === sid);
          if (!sp) return;
          if (act === 'load') { activeAB = sid === pinA ? 'A' : (sid === pinB ? 'B' : null); restoreSnapshot(sid); }
          else if (act === 'pinA') { pinA = sid; renderSnapshots(); }
          else if (act === 'pinB') { pinB = sid; renderSnapshots(); }
          else if (act === 'ren') {
            const nn = prompt('改快照名稱：', sp.name);
            if (nn && nn.trim()) { sp.name = nn.trim(); persistSnapshots(); renderSnapshots(); }
          } else if (act === 'del') {
            snapshots = snapshots.filter(x => x.id !== sid);
            if (pinA === sid) pinA = null;
            if (pinB === sid) pinB = null;
            persistSnapshots();
            renderSnapshots();
          }
        };
      });
    });
  }

  /* ==================== 開啟 / 關閉與外部整合 ==================== */
  function open(tab) {
    buildUI();
    if (!S.arr) {
      // 未開譜都容許直接開和弦墊寫新靈感！
      activeTab = 'pads';
    } else if (tab) {
      activeTab = tab;
    }
    if (S.arr) {
      const f = (S.arr.key && S.arr.key.fifths) || 0;
      padKeyTonic = MAJ_FIFTHS_TO_PC(f);
      padB = Math.max(2, Math.round(S.arr.B || 4));
      padBpm = Math.round(S.arr.bpm || 84);
      $g('scPadKey').value = String(padKeyTonic);
      $g('scPadBpm').value = String(padBpm);
    }
    padChords = buildPadChords($g('scPadProg').value || 'terenceMinimal', padKeyTonic);
    loadSnapshots();

    openFlag = true;
    $g('scDlg').hidden = false;
    if (typeof ScoreMIDI !== 'undefined') ScoreMIDI.init();

    [['arr', 'scTabArr', 'scPaneArr'], ['pads', 'scTabPads', 'scPanePads'], ['snap', 'scTabSnap', 'scPaneSnap']].forEach(([t, bt, pn]) => {
      $g(bt).classList.toggle('on', t === activeTab);
      $g(pn).hidden = t !== activeTab;
    });
    if (S.arr) renderArrangement();
    renderPads();
    renderTakeGrid();
    renderSnapshots();
  }

  function loadExternalChords(chordList, opts = {}) {
    buildUI();
    const list = Array.isArray(chordList) ? chordList : [];
    if (!list.length) return;
    if (opts.tonic != null) padKeyTonic = mod(opts.tonic, 12);
    if (opts.bpm != null) padBpm = Math.max(45, Math.min(180, Math.round(opts.bpm)));
    if (opts.feel) padFeel = opts.feel;
    padBars = list.length > 4 ? 8 : 4;
    const f = PCF[padKeyTonic] ?? 0;
    padChords = Array.from({ length: 8 }, (_, idx) => {
      const src = list[idx % list.length];
      return spellChordObj(src.root, src.suf || '', src.bass != null ? src.bass : src.root, f);
    });
    if ($g('scPadKey')) $g('scPadKey').value = String(padKeyTonic);
    if ($g('scPadBpm')) $g('scPadBpm').value = String(padBpm);
    if ($g('scPadBars')) $g('scPadBars').value = String(padBars);
    if ($g('scPadFeel')) $g('scPadFeel').value = padFeel;
    compPick = Array(padBars).fill(-1);
    activeTab = 'pads';
    openFlag = true;
    $g('scDlg').hidden = false;
    if (typeof ScoreMIDI !== 'undefined') ScoreMIDI.init();
    [['arr', 'scTabArr', 'scPaneArr'], ['pads', 'scTabPads', 'scPanePads'], ['snap', 'scTabSnap', 'scPaneSnap']].forEach(([t, bt, pn]) => {
      $g(bt).classList.toggle('on', t === 'pads');
      $g(pn).hidden = t !== 'pads';
    });
    renderPads();
    renderTakeGrid();
    setStat(`🎹 已從「${opts.sourceLabel || '樂理 X 光室'}」匯入 ${list.length} 格和弦到和弦墊！撳 1–${padBars} 試彈或即刻開 Loop 錄新旋律！`);
  }

  function close() {
    stopLoop();
    openFlag = false;
    if ($g('scDlg')) $g('scDlg').hidden = true;
  }

  const triggerBtn = $g('btnSongcraft');
  if (triggerBtn) triggerBtn.onclick = () => open('arr');

  return {
    open,
    close,
    loadExternalChords,
    get isOpen() { return openFlag; },
    isCapturingMIDI() { return openFlag && activeTab === 'pads'; },
    onMIDI,
    _test: {
      ensureSectionsArray,
      autoBuildSections,
      copySectionToEndLogic,
      swapAdjacentSectionsLogic,
      modulateSectionKeyLogic,
      quantizeTakeNotes,
      compTakesLogic
    }
  };
})();
