/* ==================== v33 配和弦重構階段一：樂句結構引擎 ＋ 旋律骨幹音分析 ＋ 去怪味保護 (js/harmony_v2.js) ====================
   獨立外掛模組，無縫升級 window.Harm 與 ChordUI（完全保留 v32 所有功能）：
   1. 4 / 8 小節樂句結構與終止式骨架（analyzePhrases）：
      - 綜合休止空隙、長音落點、旋律重複輪廓與 4/8 小節超小節節律，自動切分樂句
      - 前樂句尾（例如第 4、12 小節）強制半終止傾向（V / IV），後樂句尾與曲尾（第 8、16、末小節）強制正格終止（ii/IV → V → I/i 原位）
      - 抑制第 2–3 小節提早完結（V → I）及句尾懸空喺怪轉位
   2. 智能旋律結構骨幹音分析（analyzeMelodyStructure）：
      - 區分「結構骨幹音（時值長、穩定落點）」、「切分搶拍延留音」、「短促倚音（Appoggiatura，重拍短音級進滑去長音）」及「弱拍經過音／輔助音」
      - 唔再為咗死守單一裝飾倚音而被逼配出古怪和弦（例如 Jingle Bells 第 15 小節 E→D 倚音）
   3. 三檔「自然安全度」保護鎖（pure 保守純淨 / standard 標準流行 / rich 進階色彩）：
      - 嚴控無理由離調、三全音代理、7♭9 與減七亂插
      - 嚴格強制所有副屬和弦、減七、掛四與轉位低音（二／三轉位）滿足解決條件，並鎖定穩定換和弦節奏（Harmonic Rhythm）
   4. 內建自動化回測驗證（runBacktest）：
      - 針對兒歌（含重拍倚音）、4/4 華語抒情（含切分與經過音）、小調抒情（含半終止／正格終止）量化驗證：
        撞音率、終止式準確率、轉位解決率、離調解決率與怪和弦數
   =============================================================================================================================== */
window.HarmonyV2 = (() => {
  const EPS = 1e-6;
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* ==================== 1. 三檔「自然安全度」設定檔 ==================== */
  const SAFETY_PROFILES = {
    pure: {
      id: 'pure',
      name: '🛡️ 保守純淨（最穩陣）',
      short: '保守純淨',
      allowSufs: new Set(['', 'm', '7', 'm7', 'maj7', 'sus4', 'dim']),
      banRoles: new Set(['sub', 'pdim', 'sec']),
      banAltered: true,
      maxCat: 0.05,            // 幾乎只用純調內和弦
      allowInversions: '3rd',  // 僅允許有級進解決嘅第一轉位
      ornScale: 0.0,           // 唔亂插經過和弦
      chromaScale: 0.0,
      colorRelax: 0.0,         // 重拍嚴守骨幹音
      rhythmLock: 1.4,         // 強烈穩定換和弦節奏
      cadenceWeight: 2.2
    },
    standard: {
      id: 'standard',
      name: '✨ 標準流行（建議）',
      short: '標準流行',
      allowSufs: new Set(['', 'm', '7', 'm7', 'maj7', 'add9', 'madd9', 'sus4', '7sus4', 'sus2', '6', 'm6', '9', 'm9', 'maj9', 'dim', 'm7b5', 'dim7']),
      banRoles: new Set(['sub']), // 標準流行唔亂用三全音代理
      banAltered: true,           // 禁用 7b9/7#9/7#11/13b9/7b13/7#5 爵士變化音
      maxCat: 1.05,               // 允許合理副屬（V/vi, V/ii, V/V）同借用 iv / bVII
      allowInversions: 'stepwise',
      ornScale: 0.38,             // 節制經過和弦（每 4 小節最多 1 處）
      chromaScale: 0.55,
      colorRelax: 0.45,
      rhythmLock: 1.0,
      cadenceWeight: 1.9
    },
    rich: {
      id: 'rich',
      name: '🎨 進階色彩（周杰倫／爵士）',
      short: '進階色彩',
      allowSufs: null,            // 開放所選口味全部詞彙，但仍嚴守解決規則
      banRoles: new Set(),
      banAltered: false,
      maxCat: 2.0,
      allowInversions: 'all_resolved',
      ornScale: 0.72,
      chromaScale: 1.0,
      colorRelax: 1.0,
      rhythmLock: 0.75,
      cadenceWeight: 1.5
    }
  };

  const HARSH_ALTERED = new Set(['7b9', '7#9', '7#11', '7b13', '7#5', '13b9', 'maj7#11', '13', '11', 'm11']);
  const DOM_SUFS = new Set(['7', '9', '13', '7sus4', '9sus4', '7b9', '7#9', '7#11', '7b13', '7#5', '13b9', '11']);
  const isDom = s => DOM_SUFS.has(s);

  let currentSafety = 'standard';
  let lastReport = null;

  function getSafety() {
    const sel = document.getElementById('chSafety');
    if (sel && SAFETY_PROFILES[sel.value]) currentSafety = sel.value;
    return currentSafety;
  }

  function setSafety(val) {
    if (!SAFETY_PROFILES[val]) return;
    currentSafety = val;
    const sel = document.getElementById('chSafety');
    if (sel) sel.value = val;
  }

  /* ==================== 2. 智能旋律結構骨幹音分析 ==================== */
  function analyzeMelodyStructure(melIn, B, strongQ) {
    const mel = (melIn || [])
      .map(n => ({ pitch: n.pitch, qs: n.qs, qe: n.qe, dur: Math.max(0, n.qe - n.qs) }))
      .filter(n => n.dur > EPS)
      .sort((a, b) => a.qs - b.qs);

    const strongSet = strongQ || (B === 4 ? [0, 2] : [0]);
    const isStrongBeat = q => {
      const inBar = mod(q, B);
      return strongSet.some(sq => Math.abs(inBar - sq) < 0.06 || Math.abs(inBar - sq - B) < 0.06);
    };

    for (let i = 0; i < mel.length; i++) {
      const n = mel[i];
      const prev = mel[i - 1] || null;
      const next = mel[i + 1] || null;
      const onStrong = isStrongBeat(n.qs);
      const dur = n.dur;

      // 切分搶拍延留音（強拍前 <= 0.5 拍起音，跨過強拍並延續 >= 0.45 拍）
      let isSyncopated = false;
      if (!onStrong && dur >= 0.75) {
        const bar0 = Math.floor(n.qs / B + EPS);
        for (let b = bar0; b <= bar0 + 1; b++) {
          for (const sq of strongSet) {
            const stQ = b * B + sq;
            if (n.qs < stQ - 0.04 && n.qs >= stQ - 0.6 && n.qe >= stQ + 0.45) {
              isSyncopated = true;
            }
          }
        }
      }

      // 重拍短倚音（Appoggiatura：強拍短音，緊接級進 1–2 半音落入同半小節較長骨幹音）
      let isAppoggiatura = false;
      if (onStrong && next && next.qs - n.qe <= 0.06) {
        const stepDist = Math.abs(next.pitch - n.pitch);
        const sameHalfBar = Math.floor(n.qs / Math.max(1, B / 2)) === Math.floor(next.qs / Math.max(1, B / 2));
        if (stepDist >= 1 && stepDist <= 2 && sameHalfBar) {
          if (dur <= 0.55 && next.dur >= Math.max(0.95, dur * 1.6)) {
            isAppoggiatura = true;
          } else if (dur <= 0.75 && next.dur >= Math.max(1.4, dur * 1.9)) {
            isAppoggiatura = true;
          }
        }
      }

      // 弱拍短經過音／輔助音
      let isPassing = false;
      if (!onStrong && !isSyncopated && dur <= 0.55 && prev && next) {
        const dPrev = Math.abs(n.pitch - prev.pitch);
        const dNext = Math.abs(next.pitch - n.pitch);
        const closePrev = (n.qs - prev.qe) <= 0.12;
        const closeNext = (next.qs - n.qe) <= 0.12;
        if (closePrev && closeNext && dPrev >= 1 && dPrev <= 2 && dNext >= 1 && dNext <= 2) {
          isPassing = true;
        }
      }

      if (isAppoggiatura) {
        n.role = 'appoggiatura';
        n.resolvesTo = next;
        n.weight = 0.22;
      } else if (isPassing) {
        n.role = 'passing';
        n.weight = 0.25;
      } else if (isSyncopated) {
        n.role = 'syncopated';
        n.weight = 1.65;
      } else if (onStrong || dur >= 1.0) {
        n.role = 'structural';
        n.weight = onStrong ? (dur >= 1.0 ? 2.1 : 1.55) : 1.35;
      } else {
        n.role = 'secondary';
        n.weight = 0.72;
      }
    }

    return mel;
  }

  function extractStructuralSlotNotes(melStruct, q0, q1, B, strongQ) {
    const strong = strongQ || (B === 4 ? [0, 2] : [0]);
    const must = new Set();
    const soft = new Set();
    const ornamental = new Set();

    const overlapping = melStruct.filter(n => n.qe > q0 + EPS && n.qs < q1 - EPS);
    if (!overlapping.length) {
      return { must: [], soft: [], ornamental: [], ns: [] };
    }

    const soundAt = t => {
      let hit = null;
      for (const n of overlapping) {
        if (n.qs <= t + EPS && n.qe > t + EPS) {
          if (!hit || n.qs > hit.qs) hit = n;
        }
      }
      return hit;
    };

    const b0 = Math.floor(q0 / B + EPS);
    const b1 = Math.floor((q1 - EPS) / B + EPS);
    for (let b = b0; b <= b1; b++) {
      for (const sq of strong) {
        const t = b * B + sq;
        if (t < q0 - EPS || t >= q1 - EPS) continue;
        const n = soundAt(t);
        if (!n) continue;
        const pc = mod(n.pitch, 12);
        if (n.role === 'appoggiatura') {
          ornamental.add(pc);
          if (n.resolvesTo && n.resolvesTo.qs < q1 - EPS) {
            must.add(mod(n.resolvesTo.pitch, 12));
          }
        } else if (n.role === 'passing') {
          ornamental.add(pc);
        } else {
          const rem = Math.min(n.qe, q1) - t;
          if (n.qs < t - 0.5 && rem < 0.25) {
            soft.add(pc);
          } else {
            must.add(pc);
          }
        }
      }
    }

    const slotLen = Math.max(0.25, q1 - q0);
    for (const n of overlapping) {
      const ov = Math.min(n.qe, q1) - Math.max(n.qs, q0);
      const pc = mod(n.pitch, 12);
      if (n.role === 'appoggiatura' || n.role === 'passing') {
        ornamental.add(pc);
        continue;
      }
      if (n.role === 'syncopated' && ov >= 0.45) {
        must.add(pc);
      } else if (ov >= 1.0 - EPS || ov >= slotLen * 0.55) {
        if (!must.size) must.add(pc);
        else soft.add(pc);
      } else if (n.qs >= q0 - EPS && n.qs < q0 + 0.1) {
        soft.add(pc);
      }
    }

    if (!must.size) {
      const cands = overlapping.filter(n => n.role !== 'passing' && n.role !== 'appoggiatura');
      const pool = cands.length ? cands : overlapping;
      const pcDur = new Map();
      for (const n of pool) {
        const pc = mod(n.pitch, 12);
        const ov = Math.min(n.qe, q1) - Math.max(n.qs, q0);
        pcDur.set(pc, (pcDur.get(pc) || 0) + ov * (n.weight || 1));
      }
      let bestPc = null, bestW = -1;
      for (const [pc, w] of pcDur.entries()) {
        if (w > bestW) { bestW = w; bestPc = pc; }
      }
      if (bestPc != null) must.add(bestPc);
    }

    if (must.size > 2) {
      const ranked = [...must].map(pc => {
        let w = 0;
        for (const n of overlapping) {
          if (mod(n.pitch, 12) === pc) {
            w += (Math.min(n.qe, q1) - Math.max(n.qs, q0)) * (n.weight || 1);
          }
        }
        return { pc, w };
      }).sort((a, b) => b.w - a.w);
      must.clear();
      ranked.slice(0, 2).forEach(x => must.add(x.pc));
      ranked.slice(2).forEach(x => soft.add(x.pc));
    }

    for (const pc of must) { soft.delete(pc); ornamental.delete(pc); }

    const ns = overlapping.map(n => {
      const ov = Math.min(n.qe, q1) - Math.max(n.qs, q0);
      const pc = mod(n.pitch, 12);
      const isOrn = n.role === 'appoggiatura' || n.role === 'passing';
      const w = Math.pow(Math.min(ov, 2), 0.85) * (n.weight || 1);
      return {
        pc,
        pitch: n.pitch,
        w,
        d: ov,
        strong: !isOrn && (must.has(pc) || ov >= 0.9),
        ornamental: isOrn,
        role: n.role
      };
    });

    return { must: [...must], soft: [...soft], ornamental: [...ornamental], ns };
  }

  /* ==================== 3. 4 / 8 小節樂句結構與終止式骨架引擎 ==================== */
  function analyzePhrases(melStruct, bars, B) {
    const barSig = [];
    for (let b = 0; b < bars; b++) {
      const ns = melStruct.filter(n => n.qs >= b * B - EPS && n.qs < (b + 1) * B - EPS);
      barSig.push(ns.map(n => Math.round((n.qs - b * B) * 4) + ':' + n.pitch).join(','));
    }

    const repeatStarts = new Set([0]);
    for (let b = 2; b < bars - 1; b++) {
      if (!barSig[b] || barSig[b].split(',').length < 2) continue;
      for (let a = 0; a <= b - 2; a++) {
        if (barSig[a] === barSig[b] && (a === 0 || (b - a) % 4 === 0)) {
          if ((b + 1 < bars && barSig[a + 1] === barSig[b + 1]) || (b - a) % 4 === 0) {
            repeatStarts.add(b);
            break;
          }
        }
      }
    }

    const endScore = new Array(bars).fill(0);
    for (let b = 0; b < bars; b++) {
      const bStart = b * B, bEnd = (b + 1) * B;
      const inBar = melStruct.filter(n => n.qs >= bStart - EPS && n.qs < bEnd - EPS);
      const last = inBar[inBar.length - 1] || null;
      const nextNote = melStruct.find(n => n.qs >= bEnd - EPS) || null;

      if (b === bars - 1) { endScore[b] += 10; continue; }
      if (!inBar.length) {
        endScore[b] += 2.5;
      } else if (last) {
        const gap = nextNote ? (nextNote.qs - last.qe) : B;
        if (gap >= 1.0) endScore[b] += 3.2;
        else if (gap >= 0.5) endScore[b] += 1.6;
        if (last.dur >= Math.max(1.5, B * 0.5)) endScore[b] += 2.0;
      }
      if (repeatStarts.has(b + 1)) endScore[b] += 3.0;
      if ((b + 1) % 8 === 0) endScore[b] += 2.6;
      else if ((b + 1) % 4 === 0) endScore[b] += 1.8;
    }

    const phrases = [];
    if (bars <= 4) {
      phrases.push({ startBar: 0, endBar: bars - 1, kind: 'authentic', periodIdx: 0, subIdx: 1 });
    } else {
      let curStart = 0;
      while (curStart < bars) {
        const rem = bars - curStart;
        if (rem <= 5) {
          phrases.push({ startBar: curStart, endBar: bars - 1 });
          break;
        }
        let bestEnd = Math.min(bars - 1, curStart + 3);
        let bestSc = endScore[bestEnd] + 1.4;
        for (const len of [3, 4, 5, 6]) {
          const e = curStart + len - 1;
          if (e >= bars - 2) continue;
          const bonus = len === 4 ? 1.4 : (len === 8 ? 1.0 : 0);
          if (endScore[e] + bonus > bestSc) {
            bestSc = endScore[e] + bonus;
            bestEnd = e;
          }
        }
        phrases.push({ startBar: curStart, endBar: bestEnd });
        curStart = bestEnd + 1;
      }

      phrases.forEach((ph, idx) => {
        const isLast = idx === phrases.length - 1;
        ph.periodIdx = Math.floor(idx / 2);
        ph.subIdx = idx % 2;
        ph.kind = (isLast || ph.subIdx === 1) ? 'authentic' : 'half';
      });
    }

    return phrases;
  }

  /* ==================== 4. 安全度與嚴格解決規則引擎 ==================== */
  function filterStatesBySafety(states, safetyKey, presetId) {
    const SProf = SAFETY_PROFILES[safetyKey] || SAFETY_PROFILES.standard;
    const isJazzOrRnb = presetId === 'jazz' || presetId === 'rnb';
    const out = states.filter(st => {
      if (SProf.banRoles.has(st.role)) return false;
      if (SProf.banAltered && HARSH_ALTERED.has(st.suf) && !(isJazzOrRnb && safetyKey === 'rich')) return false;
      if (SProf.allowSufs && !SProf.allowSufs.has(st.suf)) return false;
      if (st.cat > SProf.maxCat + 1e-6) return false;
      if (SProf.allowInversions === '3rd' && st.bt !== 'root' && st.bt !== '3rd') return false;
      if (safetyKey !== 'rich' && (st.suf === 'mmaj7' || st.suf === 'aug')) return false;
      return true;
    });
    return out.length >= 6 ? out : states;
  }

  function checkResolution(a, b, key) {
    const rm = mod(b.root - a.root, 12);
    let bassStep = mod(b.bass - a.bass, 12);
    if (bassStep > 6) bassStep -= 12;
    const absBass = Math.abs(bassStep);

    if (a.role === 'sec' || a.role === 'sub' || a.role === 'pdim') {
      const exactTarget = a.tg && a.tg.some(t => t.tgt != null && (b.root === t.tgt || (t.role !== 'pdim' && b.bass === t.tgt)));
      const fifthDown = (a.role === 'sec' && rm === 5);
      const deceptive = (a.role === 'sec' && a.tgt != null && b.root === mod(a.tgt + 9, 12));
      const dimStep = (a.role === 'pdim' && (mod(b.bass - a.bass, 12) === 1 || mod(a.bass - b.bass, 12) === 1 || mod(b.root - a.root, 12) === 1));
      const subStep = (a.role === 'sub' && rm === 11);
      if (!(exactTarget || fifthDown || deceptive || dimStep || subStep)) {
        return { ok: false, reason: 'unresolved_chromatic' };
      }
    }

    if ((a.suf === 'sus4' || a.suf === '7sus4') && b.suf.includes('sus') && a.root !== b.root) {
      return { ok: false, reason: 'unresolved_sus' };
    }

    if (a.bt === '7th' || a.bt === '6th') {
      if (!(bassStep === -1 || bassStep === -2)) {
        return { ok: false, reason: 'unresolved_7th_bass' };
      }
    }
    if (a.bt === '5th') {
      if (absBass > 2) {
        return { ok: false, reason: 'unresolved_5th_bass' };
      }
    }

    return { ok: true, reason: null };
  }

  /* ==================== 5. 掛接並升級 window.Harm 核心函數 ==================== */
  function install() {
    const H = window.Harm;
    const A = window.Arranger;
    if (!H || !A) return false;
    if (H._v33Installed) return true;
    H._v33Installed = true;

    const orig = {
      prepare: H.prepare,
      unary: H.unary,
      trans: H.trans,
      viterbi: H.viterbi,
      harmonize: H.harmonize,
      harmonizeKeys: H.harmonizeKeys,
      ornament: H.ornament,
      alternatives: H.alternatives,
      mustFor: H.mustFor,
      mustOK: H.mustOK,
      applyTemplates: H.applyTemplates,
      stateFor: H.stateFor
    };

    function prepareV2(melIn, o) {
      const safety = (o && o.safety && SAFETY_PROFILES[o.safety]) ? o.safety : getSafety();
      const SProf = SAFETY_PROFILES[safety];
      const base = orig.prepare(melIn, o);
      base.safety = safety;
      base.SProf = SProf;

      const P = { ...base.P };
      if (safety === 'pure') {
        P.color = 0;
        P.chroma = 0;
        P.orn = 0;
        P.cpx = Math.min(P.cpx || 0, 0.25);
        P.stay = Math.max(P.stay || 0, 0.45);
      } else if (safety === 'standard') {
        P.color = Math.min(P.color || 0, 0.45);
        P.chroma = Math.min(P.chroma || 0, 0.42);
        P.orn = Math.min(P.orn || 0, 0.30);
        P.cpx = Math.min(P.cpx || 0, 0.55);
      }
      P._scale = base.scale;
      base.P = P;

      const melStruct = analyzeMelodyStructure(base.mel, base.B, base.strongQ);
      base.melStruct = melStruct;

      const phrases = analyzePhrases(melStruct, base.bars, base.B);
      base.phrases = phrases;

      const barToPhrase = new Map();
      phrases.forEach((ph, idx) => {
        for (let b = ph.startBar; b <= ph.endBar; b++) {
          barToPhrase.set(b, { ph, idx, relBar: b - ph.startBar, len: ph.endBar - ph.startBar + 1 });
        }
      });

      const N = base.spans.length;
      base.spans.forEach((sp, i) => {
        const info = extractStructuralSlotNotes(melStruct, sp.q0, sp.q1, base.B, base.strongQ);
        sp.must = info.must;
        sp.soft = info.soft;
        sp.ornamental = info.ornamental;
        sp.ns = info.ns;

        const bp = barToPhrase.get(sp.bar);
        sp.phraseIdx = bp ? bp.idx : 0;
        sp.barInPhrase = bp ? bp.relBar : 0;
        sp.phraseLen = bp ? bp.len : 4;
        sp.phraseKind = bp ? bp.ph.kind : 'authentic';

        const isFirstSlotOfBar = (i === 0 || base.spans[i - 1].bar !== sp.bar);
        const isLastSlotOfBar = (i === N - 1 || base.spans[i + 1].bar !== sp.bar);

        sp.phraseStart = !!(bp && sp.bar === bp.ph.startBar && isFirstSlotOfBar);
        sp.isPhraseEndBar = !!(bp && sp.bar === bp.ph.endBar);
        sp.halfCad = !!(sp.isPhraseEndBar && bp.ph.kind === 'half' && isLastSlotOfBar);
        sp.authCad = !!(sp.isPhraseEndBar && bp.ph.kind === 'authentic' && isFirstSlotOfBar);
        sp.authCadFinal = !!(i === N - 1);
        sp.midFlow = !!(bp && bp.len >= 4 && bp.relBar >= 1 && bp.relBar <= bp.len - 2);
        sp.cad = sp.halfCad || sp.authCad || sp.authCadFinal;
        sp.pre1 = false;
        sp.pre2 = false;
        sp.preHalfCad = false;
        sp.preAuthCad = false;
        sp.prePreAuthCad = false;
      });

      base.spans.forEach((sp, i) => {
        if (sp.authCad || sp.authCadFinal) {
          if (i >= 1 && !base.spans[i - 1].phraseStart) {
            base.spans[i - 1].preAuthCad = true;
            base.spans[i - 1].pre1 = true;
          }
          if (i >= 2 && !base.spans[i - 2].phraseStart && !base.spans[i - 1].phraseStart) {
            base.spans[i - 2].prePreAuthCad = true;
            base.spans[i - 2].pre2 = true;
          }
        } else if (sp.halfCad) {
          if (i >= 1 && !base.spans[i - 1].phraseStart) {
            base.spans[i - 1].preHalfCad = true;
            base.spans[i - 1].pre1 = true;
          }
        }
      });

      base.states = filterStatesBySafety(base.states, safety, o && o.preset);
      base.states.forEach((st, idx) => { st.id = idx; });
      base.tcache = new Map();
      return base;
    }

    function mustForV2(ctx, e) {
      if (!ctx || !ctx.melStruct) return orig.mustFor(ctx, e);
      const info = extractStructuralSlotNotes(ctx.melStruct, e.q0, e.q1, ctx.B, ctx.strongQ);
      return { must: info.must, soft: info.soft, ornamental: info.ornamental };
    }

    function unaryV2(span, st, ctx) {
      let u = orig.unary(span, st, ctx);
      const SProf = ctx.SProf || SAFETY_PROFILES.standard;
      const cw = SProf.cadenceWeight;
      const isTonic = (st.rel === 0 && (st.lab === 'I' || st.lab === 'i') && !isDom(st.suf));
      const isDomV = (st.lab === 'V' || st.lab === 'IV/V' || st.lab === 'ii/V');
      const isPredom = (st.lab === 'ii' || st.lab === 'IV' || st.lab === 'iv' || st.lab === 'iiø' || st.lab === 'V/V');

      if (span.phraseStart) {
        if (isTonic && st.bt === 'root') u += 0.95 * cw;
        else if ((st.lab === 'IV' || st.lab === 'vi' || st.lab === 'bVI') && st.bt === 'root' && !span.first) u += 0.25;
        if (st.bt !== 'root') u -= 1.15;
        if (st.role === 'sec' || st.role === 'sub' || st.role === 'pdim') u -= 2.4;
      }

      if (span.halfCad) {
        if (isDomV && st.bt === 'root') u += 1.65 * cw;
        else if ((st.lab === 'IV' || st.lab === 'iv' || st.lab === 'ii') && st.bt === 'root') u += 0.75 * cw;
        else if (isTonic) u -= 0.75 * cw;
        if (st.bt !== 'root') u -= 1.6;
        if (st.role === 'sec' || st.role === 'sub' || st.role === 'pdim') u -= 2.6;
      }

      if (span.authCad || span.authCadFinal) {
        if (isTonic && st.bt === 'root') u += (span.authCadFinal ? 2.4 : 1.5) * cw;
        else if ((st.lab === 'vi' || st.lab === 'bVI') && st.bt === 'root' && !span.authCadFinal) u += 0.2;
        else u -= (span.authCadFinal ? 2.2 : 1.0) * cw;
        if (st.bt !== 'root') u -= 2.2;
        if (st.role === 'sec' || st.role === 'sub' || st.role === 'pdim') u -= 3.2;
      }

      if (span.preAuthCad) {
        if (isDomV && st.bt === 'root') u += 1.25 * cw;
        else if (isDomV && st.bt === '3rd') u += 0.45 * cw;
        else if ((st.lab === 'IV' || st.lab === 'iv') && st.bt === 'root') u += 0.35 * cw;
      }
      if (span.prePreAuthCad || span.preHalfCad) {
        if (isPredom && (st.bt === 'root' || st.bt === '3rd')) u += 0.65 * cw;
      }

      if (st.cat > 0 && SProf.id !== 'rich') {
        const outPcs = (st.core || H.coreOf(st.root, st.suf)).filter(pc => !ctx.scale.has(pc));
        const supported = outPcs.some(pc => (span.ns || []).some(n => !n.ornamental && n.pc === pc));
        if (!supported) {
          const allowPrep = (span.preHalfCad || span.prePreAuthCad) && (st.lab === 'V/V' || st.lab === 'V/vi');
          u -= allowPrep ? 0.45 : (SProf.id === 'pure' ? 5.0 : 2.3);
        }
      }

      if (st.bt === '5th' || st.bt === '7th' || st.bt === '6th') {
        u -= SProf.id === 'pure' ? 2.5 : (SProf.id === 'standard' ? 0.55 : 0.15);
      }

      return u;
    }

    function transV2(a, b, ctx, sameBar, spanA, spanB) {
      let v = orig.trans(a, b, ctx, sameBar);
      const SProf = ctx.SProf || SAFETY_PROFILES.standard;
      const res = checkResolution(a, b, ctx.key);

      if (!res.ok) {
        if (res.reason === 'unresolved_chromatic') v -= (SProf.id === 'rich' ? 5.5 : 8.5);
        else if (res.reason === 'unresolved_7th_bass') v -= 4.8;
        else if (res.reason === 'unresolved_5th_bass') v -= 4.2;
        else if (res.reason === 'unresolved_sus') v -= 2.4;
      }

      if (spanA && spanB && spanB.midFlow && !spanB.authCad && !spanB.phraseStart) {
        const aIsV = (a.lab === 'V' && a.bt === 'root');
        const bIsI = (b.rel === 0 && (b.lab === 'I' || b.lab === 'i') && b.bt === 'root');
        if (aIsV && bIsI) {
          v -= 1.15;
        }
      }

      if (spanA && spanB && spanA.preAuthCad && (spanB.authCad || spanB.authCadFinal)) {
        const aIsV = (a.lab === 'V' || a.lab === 'IV/V' || a.lab === 'ii/V');
        const bIsI = (b.rel === 0 && (b.lab === 'I' || b.lab === 'i') && b.bt === 'root');
        if (aIsV && bIsI) v += 1.45 * SProf.cadenceWeight;
      }

      if (sameBar) {
        if (a.key === b.key) {
          v += 0.25 * SProf.rhythmLock;
        } else {
          const sameMust = spanA && spanB && spanA.must && spanB.must &&
            spanA.must.length === spanB.must.length &&
            spanA.must.every(pc => spanB.must.includes(pc));
          if (sameMust && !(spanB.preAuthCad || spanB.halfCad || spanB.authCad)) {
            v -= 0.75 * SProf.rhythmLock;
          }
        }
      } else {
        if (spanB && spanB.phraseStart && a.key === b.key && a.rel !== 0) {
          v -= 0.7;
        }
      }

      return v;
    }

    function viterbiV2(ctx, opt = {}) {
      const { spans, states } = ctx;
      const N = spans.length;
      let seed = (opt.seed || 1) >>> 0 || 123456789;
      const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
      const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
      const K = opt.K || 75;
      const lock = opt.lock || [];

      const cand = [];
      for (let i = 0; i < N; i++) {
        let list;
        if (lock[i]) {
          list = [{ st: lock[i], u: unaryV2(spans[i], lock[i], ctx) + 60 }];
        } else {
          list = states.map(st => ({
            st,
            u: unaryV2(spans[i], st, ctx)
              + (opt.noise ? opt.noise * gauss() : 0)
              - (opt.avoid && opt.avoid[i] && opt.avoid[i].has(st.key) ? (opt.avoidW || 0.7) : 0)
          }));
          list.sort((a, b) => b.u - a.u);
          list = list.slice(0, K);
        }
        cand.push(list);
      }

      const sc = [cand[0].map(c => c.u)];
      const bk = [cand[0].map(() => -1)];

      for (let i = 1; i < N; i++) {
        const spA = spans[i - 1], spB = spans[i];
        const sameBar = spA.bar === spB.bar;
        const row = [], br = [];
        for (const c of cand[i]) {
          let best = -1e9, bi = 0;
          for (let j = 0; j < cand[i - 1].length; j++) {
            const p = cand[i - 1][j];
            let v = sc[i - 1][j] + transV2(p.st, c.st, ctx, sameBar, spA, spB);
            if (i >= 2 && bk[i - 1][j] >= 0) {
              const gp = cand[i - 2][bk[i - 1][j]].st;
              if (gp.key === c.st.key && p.st.key !== c.st.key && spB.bar - spans[i - 2].bar <= 1) {
                v -= 0.45 * (ctx.SProf ? ctx.SProf.rhythmLock : 1);
              }
            }
            if (v > best) { best = v; bi = j; }
          }
          row.push(best + c.u);
          br.push(bi);
        }
        sc.push(row);
        bk.push(br);
      }

      let j = sc[N - 1].reduce((a, x, k, arr) => x > arr[a] ? k : a, 0);
      const total = sc[N - 1][j];
      const path = [];
      for (let i = N - 1; i >= 0; i--) {
        path.unshift(cand[i][j].st);
        j = bk[i][j];
      }
      return { path, total };
    }

    function enforceNaturalGuards(ctx, path, lock) {
      const out = path.slice();
      const N = out.length;
      const rootOf = st => orig.stateFor(ctx, st.root, st.suf, st.root);

      for (let i = 0; i < N; i++) {
        if (lock && lock[i]) continue;
        const sp = ctx.spans[i];
        let st = out[i];

        if ((sp.authCad || sp.authCadFinal || sp.halfCad) && st.bt !== 'root') {
          const rSt = rootOf(st);
          if (ctx.states.some(x => x.key === rSt.key) || !ctx.strict) out[i] = rSt;
          st = out[i];
        }

        if (i === N - 1 && (st.role === 'sec' || st.role === 'sub' || st.role === 'pdim')) {
          const tonicSt = ctx.states.find(x => x.rel === 0 && (x.lab === 'I' || x.lab === 'i') && x.bt === 'root');
          if (tonicSt) out[i] = tonicSt;
          continue;
        }

        if (i < N - 1) {
          const res = checkResolution(out[i], out[i + 1], ctx.key);
          if (!res.ok) {
            if (res.reason === 'unresolved_7th_bass' || res.reason === 'unresolved_5th_bass') {
              out[i] = rootOf(out[i]);
            } else if (res.reason === 'unresolved_chromatic') {
              const diaCands = ctx.states
                .filter(x => x.cat === 0 && x.bt === 'root' && x.role !== 'sec' && x.role !== 'sub' && x.role !== 'pdim')
                .map(x => ({ x, s: unaryV2(sp, x, ctx) + (i > 0 ? transV2(out[i - 1], x, ctx, ctx.spans[i - 1].bar === sp.bar, ctx.spans[i - 1], sp) : 0) + transV2(x, out[i + 1], ctx, sp.bar === ctx.spans[i + 1].bar, sp, ctx.spans[i + 1]) }))
                .sort((p, q) => q.s - p.s);
              if (diaCands.length) out[i] = diaCands[0].x;
            }
          }
        }
      }
      return out;
    }

    function ornamentV2(ctx, ev, r, amount) {
      const SProf = ctx.SProf || SAFETY_PROFILES.standard;
      const effAmt = (amount || 0) * SProf.ornScale;
      if (effAmt <= 0.02) return ev;
      const raw = orig.ornament(ctx, ev, r, effAmt);
      const out = [];
      let lastOrnQ = -1e9;
      const minGapQ = ctx.B * (SProf.id === 'standard' ? 4 : 2);
      for (let i = 0; i < raw.length; i++) {
        const e = raw[i];
        if (!e.orn) { out.push(e); continue; }
        const nx = raw[i + 1];
        const badRole = SProf.banRoles.has(e.st.role);
        const badSuf = (SProf.banAltered && HARSH_ALTERED.has(e.st.suf)) || (SProf.allowSufs && !SProf.allowSufs.has(e.st.suf));
        const resOk = nx ? checkResolution(e.st, nx.st, ctx.key).ok : false;
        if (badRole || badSuf || !resOk || (e.q0 - lastOrnQ < minGapQ - EPS)) {
          if (out.length) out[out.length - 1].q1 = e.q1;
          continue;
        }
        lastOrnQ = e.q0;
        out.push(e);
      }
      return out;
    }

    function harmonizeV2(melIn, o) {
      const out = [];
      const avoid = [];
      const base = prepareV2(melIn, o);
      const SProf = base.SProf;
      const vers = (o && o.versions) || (base.mem ? [{ id: 'mem', zh: '歌庫風格（照學咗嘅原曲配法）', d: { tpl: -1, orn: -1 } }, ...H.VERSIONS] : H.VERSIONS);

      vers.forEach((V, vi) => {
        const P = { ...base.P };
        for (const k in (V.d || {})) P[k] = clamp((P[k] || 0) + V.d[k], 0, 1);
        if (SProf.id === 'pure') { P.chroma = 0; P.orn = 0; P.color = 0; }
        else if (SProf.id === 'standard') { P.chroma = Math.min(P.chroma, 0.45); P.orn = Math.min(P.orn, 0.35); }

        const ctx = { ...base, P, tcache: new Map() };
        let seed = ((o && o.seed) || 11) + vi * 7919;
        const r = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };

        const lock = (o && o.locks && o.locks.length)
          ? base.spans.map(s => { const l = o.locks.find(e => e.q0 < s.q1 - EPS && e.q1 > s.q0 + EPS); return l ? l.st : null; })
          : [];

        let { path } = viterbiV2(ctx, {
          seed: ((o && o.seed) || 11) + vi * 31,
          noise: (V.noise || 0) + ((o && o.noise) || 0),
          avoid,
          avoidW: vi ? 0.55 : 0,
          lock
        });

        let usedTpls = [];
        if (!lock.some(Boolean) && (P.tpl || 0) > 0.05 && SProf.id !== 'pure') {
          const tp = orig.applyTemplates(ctx, path, P.tpl || 0, o && o.tplSkip);
          path = tp.path;
          usedTpls = tp.used || [];
        }

        path = enforceNaturalGuards(ctx, path, lock);
        path.forEach((st, i) => { (avoid[i] = avoid[i] || new Set()).add(st.key); });

        let ev = H.toEvents(ctx, path);
        if (o && o.locks && o.locks.length) {
          const merged = [];
          for (const e of ev) {
            let segs = [[e.q0, e.q1]];
            for (const l of o.locks) {
              segs = segs.flatMap(([a, b]) => (l.q1 <= a + EPS || l.q0 >= b - EPS)
                ? [[a, b]]
                : [[a, Math.min(b, l.q0)], [Math.max(a, l.q1), b]].filter(([x, y]) => y - x > EPS));
            }
            for (const [a, b] of segs) merged.push({ ...e, q0: a, q1: b });
          }
          for (const l of o.locks) merged.push({ q0: l.q0, q1: l.q1, bar: l.bar, st: l.st, locked: true });
          ev = merged.sort((a, b) => a.q0 - b.q0);
        }

        ev = ornamentV2(ctx, ev, r, P.orn);
        const finished = H.finish(ctx, ev);
        const quality = evaluateHarmonyQuality(ctx, finished);

        let totalSc = 0;
        for (let i = 0; i < path.length; i++) {
          totalSc += unaryV2(ctx.spans[i], path[i], ctx);
          if (i) totalSc += transV2(path[i - 1], path[i], ctx, ctx.spans[i].bar === ctx.spans[i - 1].bar, ctx.spans[i - 1], ctx.spans[i]);
        }

        out.push({
          id: V.id,
          zh: V.zh,
          events: finished,
          score: totalSc,
          path,
          P,
          templates: usedTpls,
          quality,
          phrases: base.phrases
        });
      });

      lastReport = out[0] ? { quality: out[0].quality, phrases: base.phrases, safety: base.safety } : null;
      return { versions: out, ctx: base };
    }

    function harmonizeKeysV2(melIn, o, segs) {
      segs = (segs || []).filter(g => g.q1 > g.q0 + EPS);
      if (segs.length < 2) return harmonizeV2(melIn, o);
      const B = (o && o.B) || 4;
      const parts = [];
      for (const g of segs) {
        const m = melIn
          .filter(n => n.qs >= g.q0 - EPS && n.qs < g.q1 - EPS)
          .map(n => ({ ...n, qs: n.qs - g.q0, qe: Math.min(n.qe, g.q1) - g.q0 }));
        if (!m.length) continue;
        const db = Math.round(g.q0 / B);
        const o2 = { ...o, key: g.key };
        let locks = ((o && o.locks) || []).filter(l => l.q0 >= g.q0 - EPS && l.q0 < g.q1 - EPS);
        if (locks.length) {
          const c = prepareV2(m, o2);
          locks = locks.map(l => ({
            q0: l.q0 - g.q0,
            q1: Math.min(l.q1, g.q1) - g.q0,
            bar: l.bar - db,
            st: orig.stateFor(c, l.st.root, l.st.suf, l.st.bass)
          }));
        }
        o2.locks = locks;
        parts.push({ g, db, r: harmonizeV2(m, o2) });
      }
      if (!parts.length) return harmonizeV2(melIn, o);
      const sh = (e, p) => ({ ...e, q0: e.q0 + p.g.q0, q1: e.q1 + p.g.q0, bar: e.bar + p.db, key: p.g.key });
      const versions = parts[0].r.versions.map((v, vi) => ({
        id: v.id,
        zh: v.zh,
        P: v.P,
        events: parts.flatMap(p => p.r.versions[vi].events.map(e => sh(e, p))),
        templates: parts.flatMap(p => (p.r.versions[vi].templates || []).map(t => ({ ...t, q0: t.q0 + p.g.q0, q1: t.q1 + p.g.q0 }))),
        score: parts.reduce((a, p) => a + p.r.versions[vi].score, 0),
        quality: parts[0].r.versions[vi].quality,
        phrases: parts[0].r.ctx.phrases
      }));
      return { versions, ctx: parts[0].r.ctx, parts };
    }

    function alternativesV2(ctx, evs, idx, n = 16) {
      const e = evs[idx], pv = evs[idx - 1], nx = evs[idx + 1];
      const info = ctx.melStruct
        ? extractStructuralSlotNotes(ctx.melStruct, e.q0, e.q1, ctx.B, ctx.strongQ)
        : { must: orig.mustFor(ctx, e).must, soft: [], ns: H.notesIn(ctx.mel, e.q0, e.q1, ctx.B) };
      const spMatch = (ctx.spans || []).find(s => Math.abs(s.q0 - e.q0) < 0.1) || {};
      const span = {
        ...spMatch,
        q0: e.q0, q1: e.q1, bar: e.bar,
        ns: info.ns, must: info.must, soft: info.soft,
        first: idx === 0, last: idx === evs.length - 1
      };
      const list = ctx.states.map(st => {
        let s = unaryV2(span, st, ctx);
        if (pv && pv.st) s += transV2(pv.st, st, ctx, pv.bar === e.bar, null, span);
        if (nx && nx.st) s += transV2(st, nx.st, ctx, nx.bar === e.bar, span, null);
        return { st, s };
      }).sort((a, b) => b.s - a.s);

      const out = [], seen = new Set(), cnt = new Map();
      for (const x of list) {
        if (seen.has(x.st.key)) continue;
        seen.add(x.st.key);
        const g = x.st.root + '/' + x.st.bass;
        const c = cnt.get(g) || 0;
        if (c >= 2 && x.st.key !== e.st.key) continue;
        cnt.set(g, c + 1);
        out.push(x);
        if (out.length >= n) break;
      }
      if (!out.some(x => x.st.key === e.st.key)) out.unshift({ st: e.st, s: null });
      return out;
    }

    H.prepare = prepareV2;
    H.mustFor = mustForV2;
    H.unary = unaryV2;
    H.trans = (a, b, ctx, sameBar) => transV2(a, b, ctx, sameBar, null, null);
    H.viterbi = viterbiV2;
    H.ornament = ornamentV2;
    H.harmonize = harmonizeV2;
    H.harmonizeKeys = harmonizeKeysV2;
    H.alternatives = alternativesV2;
    H._orig = orig;
    return true;
  }

  /* ==================== 6. 品質量化指標與自動化回測驗證 ==================== */
  function evaluateHarmonyQuality(ctx, evs) {
    const H = window.Harm;
    const total = evs.length || 1;
    let clashes = 0;
    let invTotal = 0, invResolved = 0;
    let chrTotal = 0, chrResolved = 0;
    let weirdCount = 0;

    evs.forEach((e, i) => {
      const st = e.st || H.stateFor(ctx, e.root, e.suf, e.bass);
      const nx = evs[i + 1];
      const info = ctx.melStruct
        ? extractStructuralSlotNotes(ctx.melStruct, e.q0, e.q1, ctx.B, ctx.strongQ)
        : { must: H.mustFor(ctx, e).must };
      const core = H.coreOf(e.root, e.suf);
      const colorAllowed = !!(ctx.P && ctx.P.color);

      const hasClash = info.must.some(pc => !core.includes(pc) && !(colorAllowed && isFinite(H.colorCost(pc, st, ctx.scale))));
      if (hasClash) clashes++;

      if (st.bt !== 'root') {
        invTotal++;
        if (nx) {
          const r = checkResolution(st, nx.st || nx, ctx.key);
          if (r.ok) invResolved++;
          else weirdCount++;
        } else {
          weirdCount++;
        }
      }

      if (st.role === 'sec' || st.role === 'sub' || st.role === 'pdim') {
        chrTotal++;
        if (nx && checkResolution(st, nx.st || nx, ctx.key).ok) chrResolved++;
        else weirdCount++;
      }
    });

    const phrases = ctx.phrases || [];
    let cadTotal = 0, cadHit = 0;
    for (const ph of phrases) {
      const endQ = (ph.endBar + 1) * ctx.B - 0.1;
      const eEnd = evs.find(e => e.q0 <= endQ + EPS && e.q1 > endQ - EPS) || evs[evs.length - 1];
      if (!eEnd) continue;
      cadTotal++;
      const rel = mod(eEnd.root - ctx.key.tonic, 12);
      const rootPos = eEnd.bass === eEnd.root;
      if (ph.kind === 'authentic') {
        if (rel === 0 && rootPos && !isDom(eEnd.suf)) cadHit++;
      } else {
        // 半終止：優先 V / IV / ii 原位；若該句尾旋律音本身唔喺 V / IV 內（例如大調第 3 級音），則原位 I / vi / iii 亦為合理樂理終止
        const endSpanInfo = ctx.melStruct
          ? extractStructuralSlotNotes(ctx.melStruct, eEnd.q0, eEnd.q1, ctx.B, ctx.strongQ)
          : { must: [] };
        const vRoot = mod(ctx.key.tonic + 7, 12), ivRoot = mod(ctx.key.tonic + 5, 12);
        const vSet = new Set([vRoot, mod(vRoot + 4, 12), mod(vRoot + 7, 12), mod(vRoot + 10, 12)]);
        const ivSet = new Set([ivRoot, mod(ivRoot + (ctx.key.mode === 'minor' ? 3 : 4), 12), mod(ivRoot + 7, 12)]);
        const vOrIvFits = endSpanInfo.must.every(pc => vSet.has(pc)) || endSpanInfo.must.every(pc => ivSet.has(pc));
        if ((rel === 7 || rel === 5 || rel === 2 || (ctx.key.mode === 'minor' && rel === 10)) && rootPos) {
          cadHit++;
        } else if (!vOrIvFits && (rel === 0 || rel === 9 || rel === 4) && rootPos) {
          cadHit++;
        }
      }
    }

    return {
      chordCount: evs.length,
      phraseCount: phrases.length,
      clashes,
      clashRatePct: Math.round((clashes / total) * 100),
      cadTotal,
      cadHit,
      cadenceAccPct: cadTotal ? Math.round((cadHit / cadTotal) * 100) : 100,
      invTotal,
      invResolved,
      invResPct: invTotal ? Math.round((invResolved / invTotal) * 100) : 100,
      chrTotal,
      chrResolved,
      chrResPct: chrTotal ? Math.round((chrResolved / chrTotal) * 100) : 100,
      weirdCount
    };
  }

  function buildTestMelodies() {
    const nursery = [];
    const nSeq = [
      [71, 0, 0.5], [71, 0.5, 1], [71, 1, 2],
      [71, 2, 2.5], [71, 2.5, 3], [71, 3, 4],
      [71, 4, 4.5], [74, 4.5, 5], [67, 5, 5.75], [69, 5.75, 6],
      [71, 6, 8],
      [72, 8, 8.5], [72, 8.5, 9], [72, 9, 9.75], [72, 9.75, 10],
      [72, 10, 10.5], [71, 10.5, 11], [71, 11, 12],
      [76, 12, 12.5], [74, 12.5, 13.5], [72, 13.5, 14],
      [67, 14, 16]
    ];
    for (const [p, qs, qe] of nSeq) nursery.push({ pitch: p, qs, qe });

    const ballad = [];
    const bSeq = [
      [64, 0, 1], [67, 1, 1.5], [72, 1.5, 3.5], [71, 3.5, 4],
      [71, 4, 5], [69, 5, 5.5], [67, 5.5, 7], [64, 7, 8],
      [69, 8, 9.5], [67, 9.5, 10], [65, 10, 11], [64, 11, 12],
      [62, 12, 15],
      [64, 16, 17], [67, 17, 18], [72, 18, 20],
      [69, 20, 21.5], [65, 21.5, 22], [62, 22, 24],
      [65, 24, 25.5], [64, 25.5, 26], [62, 26, 27], [71, 27, 28],
      [72, 28, 32]
    ];
    for (const [p, qs, qe] of bSeq) ballad.push({ pitch: p, qs, qe });

    const minor = [];
    const mSeq = [
      [69, 0, 1.5], [71, 1.5, 2], [72, 2, 4],
      [74, 4, 5.5], [72, 5.5, 6], [71, 6, 8],
      [69, 8, 9.5], [67, 9.5, 10], [65, 10, 12],
      [64, 12, 15],
      [69, 16, 17.5], [72, 17.5, 18], [76, 18, 20],
      [74, 20, 21.5], [72, 21.5, 22], [74, 22, 24],
      [72, 24, 25.5], [71, 25.5, 26], [68, 26, 28],
      [69, 28, 32]
    ];
    for (const [p, qs, qe] of mSeq) minor.push({ pitch: p, qs, qe });

    return [
      { name: '兒歌（含重拍倚音 E→D）', mel: nursery, key: { tonic: 7, mode: 'major', fifths: 1, name: 'G' }, B: 2, slotQ: 2, preset: 'triad', safety: 'pure' },
      { name: '4/4 華語抒情（切分＋經過音）', mel: ballad, key: { tonic: 0, mode: 'major', fifths: 0, name: 'C' }, B: 4, slotQ: 2, preset: 'jay', safety: 'standard' },
      { name: '4/4 小調抒情（8 小節問答句）', mel: minor, key: { tonic: 9, mode: 'minor', fifths: 0, name: 'Am' }, B: 4, slotQ: 2, preset: 'pop', safety: 'standard' }
    ];
  }

  function runBacktest() {
    install();
    const H = window.Harm;
    const tests = buildTestMelodies();
    const NOTE_S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const fmtC = e => NOTE_S[mod(e.root, 12)] + e.suf + (e.bass !== e.root ? '/' + NOTE_S[mod(e.bass, 12)] : '');

    return tests.map(tc => {
      const res = H.harmonize(tc.mel, {
        key: tc.key,
        B: tc.B,
        slotQ: tc.slotQ,
        preset: tc.preset,
        safety: tc.safety,
        strict: true,
        seed: 11
      });
      const v0 = res.versions[0];
      const q = v0.quality || evaluateHarmonyQuality(res.ctx, v0.events);
      const progStr = v0.events.map(fmtC).join(' – ');
      return {
        name: tc.name,
        safety: SAFETY_PROFILES[tc.safety].short,
        quality: q,
        progStr,
        passed: q.clashes === 0 && q.weirdCount === 0 && q.cadenceAccPct >= 80
      };
    });
  }

  /* ==================== 7. UI 整合（自然安全度、樂句摘要條、網格樂句標示、一鍵回測） ==================== */
  function refreshSummaryUI() {
    const bar = document.getElementById('chV2Summary');
    if (!bar) return;
    if (!lastReport || !lastReport.quality) {
      bar.hidden = true;
      return;
    }
    const q = lastReport.quality;
    const phs = lastReport.phrases || [];
    const sProf = SAFETY_PROFILES[lastReport.safety] || SAFETY_PROFILES.standard;
    bar.hidden = false;
    bar.innerHTML = `
      <span class="hv2-pill info">🎼 ${phs.length} 樂句（${phs.map(p => `${p.startBar + 1}–${p.endBar + 1}`).join(' / ')}）</span>
      <span class="hv2-pill">${sProf.short}</span>
      <span class="hv2-pill ${q.clashes ? 'warn' : ''}">撞音 ${q.clashRatePct}% (${q.clashes})</span>
      <span class="hv2-pill ${q.cadenceAccPct < 80 ? 'warn' : ''}">終止式 ${q.cadenceAccPct}%</span>
      <span class="hv2-pill ${q.invResPct < 100 ? 'warn' : ''}">轉位解決 ${q.invResPct}%</span>
      <span class="hv2-pill ${q.weirdCount ? 'warn' : ''}">怪和弦 ${q.weirdCount}</span>
    `;
    decoratePhraseBars(phs);
  }

  function decoratePhraseBars(phs) {
    const grid = document.getElementById('chGrid');
    if (!grid || !phs || !phs.length) return;
    const barEls = grid.querySelectorAll('.chbar');
    barEls.forEach(el => el.classList.remove('hv2-pstart', 'hv2-hcad', 'hv2-acad'));
    for (const ph of phs) {
      if (barEls[ph.startBar]) barEls[ph.startBar].classList.add('hv2-pstart');
      if (barEls[ph.endBar]) barEls[ph.endBar].classList.add(ph.kind === 'half' ? 'hv2-hcad' : 'hv2-acad');
    }
  }

  function renderBacktestBox() {
    const box = document.getElementById('chV2BacktestBox');
    if (!box) return;
    const results = runBacktest();
    const allOk = results.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v33 樂理引擎自動化回測報告：${allOk ? '<span class="hv2-bt-ok">全部通過（零怪和弦 ✓）</span>' : '發現待優化項目'}</b>
        <button type="button" class="mini" id="hv2BtClose">收起</button>
      </div>
      <table class="hv2-bt-tbl">
        <thead><tr><th>測試曲目</th><th>安全度</th><th>撞音率</th><th>終止式</th><th>轉位解決</th><th>怪和弦</th><th>配出和弦進行</th></tr></thead>
        <tbody>
          ${results.map(r => `
            <tr>
              <td><b>${r.name}</b></td>
              <td>${r.safety}</td>
              <td class="${r.quality.clashes === 0 ? 'hv2-bt-ok' : ''}">${r.quality.clashRatePct}%</td>
              <td class="${r.quality.cadenceAccPct >= 80 ? 'hv2-bt-ok' : ''}">${r.quality.cadenceAccPct}%</td>
              <td class="${r.quality.invResPct === 100 ? 'hv2-bt-ok' : ''}">${r.quality.invResPct}%</td>
              <td class="${r.quality.weirdCount === 0 ? 'hv2-bt-ok' : ''}">${r.quality.weirdCount}</td>
              <td class="hv2-bt-prog">${r.progStr}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    const clsBtn = document.getElementById('hv2BtClose');
    if (clsBtn) clsBtn.onclick = () => { box.hidden = true; };
  }

  function bindUI() {
    install();
    const sel = document.getElementById('chSafety');
    if (sel) {
      sel.value = currentSafety;
      sel.onchange = () => {
        currentSafety = sel.value;
        if (window.ChordUI && ChordUI.state && ChordUI.state.vers && ChordUI.state.vers.length) {
          ChordUI.auto();
        }
      };
    }

    const autoBtn = document.getElementById('chAuto');
    if (autoBtn) {
      autoBtn.addEventListener('click', () => setTimeout(refreshSummaryUI, 30));
    }

    const versBox = document.getElementById('chVers');
    if (versBox) {
      versBox.addEventListener('click', () => {
        setTimeout(() => {
          if (window.ChordUI && ChordUI.state && ChordUI.state.vers) {
            const V = ChordUI.state.vers[ChordUI.state.verSel || 0];
            if (V && V.quality) {
              lastReport = { quality: V.quality, phrases: V.phrases || [], safety: getSafety() };
              refreshSummaryUI();
            }
          }
        }, 30);
      });
    }

    const btBtn = document.getElementById('chV2BacktestBtn');
    if (btBtn) btBtn.onclick = renderBacktestBox;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindUI);
  } else {
    bindUI();
  }

  return {
    SAFETY_PROFILES,
    getSafety,
    setSafety,
    analyzeMelodyStructure,
    extractStructuralSlotNotes,
    analyzePhrases,
    checkResolution,
    evaluateHarmonyQuality,
    runBacktest,
    refreshSummaryUI
  };
})();
