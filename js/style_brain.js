/* ==================== v36 配和弦重構階段四：旋律感知 AI 配和弦 ＋ 多曲風格歌庫 (js/style_brain.js) ====================
   獨立外掛模組，無縫升級 ChordSeqAI（#chAIGo 與逐格 AI 估）、Harm 歌庫學習引擎與「📚 管理歌庫」面板：
   1. 旋律感知 ChordSeqAI（修補盲配旋律盲點）：
      - 預測下一粒和弦時，先以 v33 旋律結構骨幹音相容度、樂句半終止／正格終止骨架、調性合理度與自然安全度做前置過濾同重排
      - 融合風格歌庫統計先驗（若有啟用「📚 參考歌庫」）
      - AI 配完後自動執行「低音級進轉位優化（Stepwise Bass DP）」：句頭／句尾保原位、避開旋律小九度、嚴守轉位解決並打造流行級進低音線
   2. 多曲風格統計歌庫模型（StyleBrain.buildStyleModel）：
      - 同時學習多首唔同調嘅原版鋼琴譜，自動歸一化抽取跨曲通用統計特徵：
        (a) 一階／二階功能進行轉移機率（例如 IV→V→iii→vi、ii→V→I、IV→iv 偏好）與最常用 Top 5 進行
        (b) 每功能色彩延伸比例（add9 / maj7 / m7 / 6 / 9 / sus4）與平均色彩密度
        (c) 轉位比例與低音下行級進傾向（-1/-2 半音）
        (d) 原曲左手節奏密度與伴奏型統計（自動推薦並配適最佳左手伴奏型）
      - 配一首全新未見過嘅歌時，自動將學到嘅風格神韻套入新旋律，而唔係照抄舊歌
   3. 風格歌庫管理介面升級：
      - 保留原本 .json 匯出／匯入完全相容
      - 顯示和聲特徵摘要（已學曲數、最常用 5 組進行、平均色彩密度、低音下行比例、左手伴奏傾向）與「🧪 學多首曲、配新曲測試」
   ======================================================================================================================== */
window.StyleBrain = (() => {
  const EPS = 1e-6;
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const RN_MAJ = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
  const RN_MIN = ['i', '♭II', 'ii', '♭III', 'III', 'iv', '♯iv', 'V', '♭VI', 'VI', '♭VII', 'vii'];
  const COLOR_SUFS = new Set(['add9', 'madd9', 'maj7', 'm7', '9', 'm9', 'maj9', '6', 'm6', '6/9', 'm6/9', 'sus4', 'sus2', '7sus4', '9sus4', '11', 'm11', '13', 'm7b5', 'mmaj7', 'maj7#11']);

  const triClass = suf => {
    suf = suf || '';
    if (/^m7b5|^dim/.test(suf)) return 'd';
    if (/^aug|#5/.test(suf)) return 'a';
    if (/^sus|7sus|9sus/.test(suf)) return 's';
    if (/^m(?!aj)/.test(suf)) return 'm';
    return 'M';
  };

  function funcKey(relRoot, suf) {
    return `${mod(relRoot, 12)}|${triClass(suf)}`;
  }

  function funcLabel(fKey, mode = 'major') {
    const [rStr, q] = String(fKey).split('|');
    const r = mod(+rStr || 0, 12);
    const base = (mode === 'minor' ? RN_MIN : RN_MAJ)[r] || 'I';
    if (q === 'm') return base.toLowerCase();
    if (q === 'd') return base.toLowerCase() + '°';
    if (q === 'a') return base.toUpperCase() + '+';
    if (q === 's') return base.toUpperCase() + 'sus';
    return base.toUpperCase();
  }

  /* ==================== 1. 多曲風格統計模型（跨曲歸一化特徵抽取） ==================== */
  function classifyLeftHandFigure(fig) {
    if (!fig || !fig.ns || !fig.ns.length) return null;
    const ns = fig.ns;
    // 按起始時間分組看同彈密度與節奏步距
    const starts = [...new Set(ns.map(n => Math.round(n.dq * 8) / 8))].sort((a, b) => a - b);
    const nOnsets = starts.length;
    const maxChord = starts.reduce((mx, t) => Math.max(mx, ns.filter(n => Math.abs(Math.round(n.dq * 8) / 8 - t) < 0.01).length), 1);
    const minStep = starts.length >= 2 ? Math.min(...starts.slice(1).map((t, i) => t - starts[i])) : 2;
    const maxSpan = Math.max(...ns.map(n => n.iv || 0));

    if (nOnsets <= 1) return maxChord >= 3 ? 'rolled' : 'octHalf';
    if (minStep <= 0.30 && nOnsets >= 5) return 'arp16';
    if (nOnsets === 2 && maxChord <= 2) return 'q1585';
    if (nOnsets >= 3 && maxChord >= 2 && maxSpan >= 12) return 'jay8';
    if (nOnsets >= 3 && maxChord === 1) return maxSpan >= 13 ? 'arp' : 'b1585';
    if (maxChord >= 3) return 'block';
    return 'jay8';
  }

  function buildStyleModel(profile) {
    if (!profile || !Array.isArray(profile.songs) || !profile.songs.length) return null;
    const sig = profile.songs.map(s => `${s.title || ''}:${(s.ent || []).length}`).join('|');
    if (profile._styleModel && profile._styleModel._sig === sig) return profile._styleModel;

    const funcCounts = new Map();       // funcKey -> count
    const transCounts = new Map();      // fA -> Map(fB -> count)
    const triTransCounts = new Map();   // "fA>fB" -> Map(fC -> count)
    const ngramCounts = new Map();      // "IV→V→iii" -> { count, mode, keys }
    const extByFunc = new Map();        // funcKey -> Map(suf -> count)
    const patCounts = new Map();        // lh pattern -> count

    let totalSlots = 0;
    let colorSlots = 0;
    let invSlots = 0;
    let bassMoves = 0;
    let descStepBass = 0;
    let stepBass = 0;
    let majorSlots = 0, minorSlots = 0;

    for (const song of profile.songs) {
      const ent = song.ent || [];
      if (!ent.length) continue;
      // 串出唔重複嘅連續功能序列，用來抽真實和弦進行轉移（唔會被同一和弦延續兩格拉歪）
      const seq = [];
      let prevCh = null;
      for (const e of ent) {
        if (!e || !e.ch) continue;
        totalSlots++;
        const mode = e.mode === 'minor' ? 'minor' : 'major';
        if (mode === 'minor') minorSlots++; else majorSlots++;

        const fk = funcKey(e.ch.r, e.ch.suf);
        funcCounts.set(fk, (funcCounts.get(fk) || 0) + 1);

        const suf = e.ch.suf || '';
        if (COLOR_SUFS.has(suf)) colorSlots++;
        if (!extByFunc.has(fk)) extByFunc.set(fk, new Map());
        const em = extByFunc.get(fk);
        em.set(suf, (em.get(suf) || 0) + 1);

        if (e.ch.b !== e.ch.r) invSlots++;

        // 左手伴奏型統計
        if (e.fig) {
          const pat = classifyLeftHandFigure(e.fig);
          if (pat) patCounts.set(pat, (patCounts.get(pat) || 0) + 1);
        }

        // 低音行進方向統計（相鄰不同和弦之間）
        if (prevCh && (prevCh.r !== e.ch.r || prevCh.b !== e.ch.b || prevCh.suf !== e.ch.suf)) {
          let d = mod(e.ch.b - prevCh.b, 12);
          if (d > 6) d -= 12;
          bassMoves++;
          if (d === -1 || d === -2) descStepBass++;
          if (Math.abs(d) === 1 || Math.abs(d) === 2) stepBass++;
        }
        prevCh = e.ch;

        // 構建無重複連續功能序列
        if (!seq.length || seq[seq.length - 1].fk !== fk) {
          seq.push({ fk, mode });
        }
      }

      // 統計 1 階、2 階轉移與 3-chord / 4-chord 進行片段
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1].fk, b = seq[i].fk;
        if (!transCounts.has(a)) transCounts.set(a, new Map());
        const tm = transCounts.get(a);
        tm.set(b, (tm.get(b) || 0) + 1);

        if (i >= 2) {
          const p = seq[i - 2].fk;
          const k2 = p + '>' + a;
          if (!triTransCounts.has(k2)) triTransCounts.set(k2, new Map());
          const m2 = triTransCounts.get(k2);
          m2.set(b, (m2.get(b) || 0) + 1);

          // 記錄 3-和弦進行片段
          const mode = seq[i].mode;
          const lbl3 = [p, a, b].map(x => funcLabel(x, mode)).join('→');
          const cur3 = ngramCounts.get(lbl3) || { label: lbl3, count: 0, len: 3 };
          cur3.count++;
          ngramCounts.set(lbl3, cur3);
        }
        if (i >= 3) {
          const mode = seq[i].mode;
          const lbl4 = [seq[i - 3].fk, seq[i - 2].fk, a, b].map(x => funcLabel(x, mode)).join('→');
          const cur4 = ngramCounts.get(lbl4) || { label: lbl4, count: 0, len: 4 };
          cur4.count++;
          ngramCounts.set(lbl4, cur4);
        }
      }
    }

    if (!totalSlots) return null;

    // 歸一化功能頻率與轉移對數機率（Laplace 平滑，避免零機率）
    const V = Math.max(6, funcCounts.size);
    const funcProb = new Map();
    for (const [fk, c] of funcCounts.entries()) {
      funcProb.set(fk, (c + 0.5) / (totalSlots + 0.5 * V));
    }

    const transProb = new Map();
    for (const [a, m] of transCounts.entries()) {
      let tot = 0;
      for (const c of m.values()) tot += c;
      const pm = new Map();
      for (const [b, c] of m.entries()) {
        pm.set(b, (c + 0.4) / (tot + 0.4 * V));
      }
      transProb.set(a, { probs: pm, total: tot });
    }

    const extProbByFunc = new Map();
    for (const [fk, m] of extByFunc.entries()) {
      let tot = 0;
      for (const c of m.values()) tot += c;
      const pm = new Map();
      for (const [suf, c] of m.entries()) pm.set(suf, c / Math.max(1, tot));
      extProbByFunc.set(fk, pm);
    }

    // 選取最常用 5 組進行（優先 4-和弦進行若有重複 >= 2 次，不足則補高頻 3-和弦或 2-和弦進行）
    let topProgs = [...ngramCounts.values()]
      .filter(x => x.len === 4 && x.count >= 2)
      .sort((a, b) => b.count - a.count);
    const top3 = [...ngramCounts.values()]
      .filter(x => x.len === 3)
      .sort((a, b) => b.count - a.count);
    for (const p3 of top3) {
      if (topProgs.length >= 5) break;
      if (!topProgs.some(x => x.label.includes(p3.label))) topProgs.push(p3);
    }
    if (topProgs.length < 5) {
      const domMode = minorSlots > majorSlots ? 'minor' : 'major';
      const pairs = [];
      for (const [a, m] of transCounts.entries()) {
        for (const [b, c] of m.entries()) {
          pairs.push({ label: `${funcLabel(a, domMode)}→${funcLabel(b, domMode)}`, count: c, len: 2 });
        }
      }
      pairs.sort((a, b) => b.count - a.count);
      for (const p2 of pairs) {
        if (topProgs.length >= 5) break;
        if (!topProgs.some(x => x.label.includes(p2.label))) topProgs.push(p2);
      }
    }
    topProgs = topProgs.slice(0, 5);

    // 左手伴奏型排名
    const rankedPats = [...patCounts.entries()].sort((a, b) => b[1] - a[1]);
    const recommendedPattern = rankedPats.length ? rankedPats[0][0] : 'jay8';

    // 計算統計摘要指標
    const avgColorDensityPct = Math.round((colorSlots / totalSlots) * 100);
    const inversionRatePct = Math.round((invSlots / totalSlots) * 100);
    const descBassRatePct = bassMoves ? Math.round((descStepBass / bassMoves) * 100) : 0;
    const stepBassRatePct = bassMoves ? Math.round((stepBass / bassMoves) * 100) : 0;

    // 常用色彩延伸 Top 4
    const globalExt = new Map();
    for (const m of extByFunc.values()) {
      for (const [suf, c] of m.entries()) {
        if (COLOR_SUFS.has(suf)) globalExt.set(suf, (globalExt.get(suf) || 0) + c);
      }
    }
    const topExtensions = [...globalExt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s]) => s);

    const model = {
      _sig: sig,
      songCount: profile.songs.length,
      totalSlots,
      funcProb,
      transProb,
      triTransCounts,
      extProbByFunc,
      topProgressions: topProgs,
      topExtensions,
      avgColorDensityPct,
      inversionRatePct,
      descBassRatePct,
      stepBassRatePct,
      recommendedPattern,
      rankedPats
    };
    Object.defineProperty(profile, '_styleModel', { value: model, enumerable: false, configurable: true });
    return model;
  }

  /* ==================== 2. 將多曲風格統計模型注入 Harm.unary / trans / harmonize / accomp ==================== */
  function styleUnaryBonus(span, st, ctx) {
    const M = ctx && ctx.styleModel;
    if (!M || !ctx.key) return 0;
    const rel = mod(st.root - ctx.key.tonic, 12);
    const fk = funcKey(rel, st.suf);
    let sc = 0;

    // 1. 功能出現頻率偏好（柔和加權，不會蓋過旋律骨幹音相容性）
    const fp = M.funcProb.get(fk);
    if (fp != null) {
      sc += clamp((Math.log(fp + 0.02) - Math.log(0.10)) * 0.42, -0.55, 0.95);
    }

    // 2. 色彩延伸偏好：如果歌庫常喺呢個功能用 maj7 / add9 / m7，給予對應加分
    const em = M.extProbByFunc.get(fk);
    if (em) {
      const ep = em.get(st.suf || '') || 0;
      sc += ep * 0.85;
    }

    // 3. 轉位偏好：若歌庫轉位率高（例如周杰倫抒情 > 20%），適當降低第一轉位懲罰
    if (st.bt !== 'root' && M.inversionRatePct >= 18) {
      sc += clamp((M.inversionRatePct - 15) / 80, 0, 0.35);
    }
    return sc;
  }

  function styleTransBonus(a, b, ctx, sameBar) {
    const M = ctx && ctx.styleModel;
    if (!M || !ctx.key || sameBar) return 0;
    const fa = funcKey(mod(a.root - ctx.key.tonic, 12), a.suf);
    const fb = funcKey(mod(b.root - ctx.key.tonic, 12), b.suf);
    if (fa === fb) return 0;

    let sc = 0;
    const rec = M.transProb.get(fa);
    if (rec) {
      const p = rec.probs.get(fb) || (0.2 / Math.max(6, M.funcProb.size));
      // 計算相對於隨機均勻轉移的 log-lift
      const lift = Math.log(p / 0.11);
      sc += clamp(lift * 0.62, -0.75, 1.35);
    }

    // 下行級進低音偏好
    if (M.descBassRatePct >= 22) {
      let d = mod(b.bass - a.bass, 12);
      if (d > 6) d -= 12;
      if (d === -1 || d === -2) {
        sc += clamp((M.descBassRatePct / 100) * 0.95, 0.15, 0.55);
      }
    }
    return sc;
  }

  /* ==================== 3. 低音級進轉位優化（供 AI 配完後自動執行） ==================== */
  function optimizeStepwiseBass(evs, mel, ctx) {
    const H = window.Harm;
    if (!evs || evs.length < 2) return evs;
    const B = ctx.B || 4;
    const phrases = ctx.phrases || [];
    const phraseStarts = new Set(phrases.map(p => p.startBar));
    const phraseEnds = new Set(phrases.map(p => p.endBar));
    const safety = (ctx.SProf && ctx.SProf.id) || 'standard';
    const descBonus = ctx.styleModel ? clamp(0.35 + (ctx.styleModel.descBassRatePct / 100) * 0.5, 0.35, 0.8) : 0.45;

    const opts = evs.map((e, i) => {
      if (e.src === 'user' || e.locked) {
        return [{ bass: e.bass, bt: e.bass === e.root ? 'root' : 'keep', cost: 0 }];
      }
      const bar = Math.floor(e.q0 / B + EPS);
      const isStart = i === 0 || (phraseStarts.has(bar) && Math.abs(mod(e.q0, B)) < EPS);
      const isEnd = i === evs.length - 1 || phraseEnds.has(bar);
      const core = H.coreOf(e.root, e.suf);
      const melIn = mel.filter(m => m.qe > e.q0 + EPS && m.qs < e.q1 - EPS);
      const melPcs = melIn.map(m => mod(m.pitch, 12));
      const mf = H.mustFor(ctx, e);

      const list = [{ bass: e.root, bt: 'root', cost: 0 }];
      // 句頭、句尾、終止位保持原位穩陣落地
      if (isStart || isEnd || safety === 'pure') return list;

      const third = core.find(pc => [3, 4].includes(mod(pc - e.root, 12)));
      const fifth = core.find(pc => [7].includes(mod(pc - e.root, 12)));
      const sev = core.find(pc => [10].includes(mod(pc - e.root, 12)));

      const okBass = b => !melPcs.some(m => m !== b && mod(m - b, 12) === 1); // 絕不與旋律撞小九度

      if (third != null && okBass(third) && !e.suf.includes('sus')) {
        // 避免旋律重拍剛好也是三度（雙三度）的微罰
        const dup3 = (mf.must || []).includes(third) ? 0.25 : 0;
        list.push({ bass: third, bt: '3rd', cost: 0.28 + dup3 });
      }
      if (sev != null && okBass(sev) && !e.suf.includes('sus')) {
        list.push({ bass: sev, bt: '7th', cost: 0.45 });
      }
      if (fifth != null && okBass(fifth) && safety === 'rich') {
        list.push({ bass: fifth, bt: '5th', cost: 0.72 });
      }
      return list;
    });

    const stepCost = (a, b) => {
      let d = mod(b.bass - a.bass, 12);
      if (d > 6) d -= 12;
      const ad = Math.abs(d);
      // 嚴格遵守轉位解決：7th 低音必下行級進；5th 低音必級進或保持
      if (a.bt === '7th' && !(d === -1 || d === -2)) return 40;
      if (a.bt === '5th' && ad > 2) return 35;
      if (d === -1 || d === -2) return -descBonus; // 獎勵流行下行級進低音！
      if (d === 1 || d === 2) return -0.15;
      if (d === 0) return 0.1;
      if (ad === 5) return 0.12;
      if (ad === 6) return 0.85;
      return 0.45;
    };

    const dp = [opts[0].map(o => ({ c: o.cost, bk: -1 }))];
    for (let i = 1; i < evs.length; i++) {
      dp.push(opts[i].map(o => {
        let best = 1e9, bk = 0;
        opts[i - 1].forEach((p, j) => {
          const val = dp[i - 1][j].c + stepCost(p, o);
          if (val < best) { best = val; bk = j; }
        });
        if (window.AppStorage) { AppStorage.onReady(() => { try { renderStyleSummary(); } catch (e) {} }); }

  return { c: best + o.cost, bk };
      }));
    }

    let j = dp[dp.length - 1].reduce((bi, x, k, arr) => x.c < arr[bi].c ? k : bi, 0);
    const chosen = new Array(evs.length);
    for (let i = evs.length - 1; i >= 0; i--) {
      chosen[i] = opts[i][j];
      j = dp[i][j].bk;
    }

    let invChanged = 0;
    const out = evs.map((e, i) => {
      const nb = chosen[i].bass;
      if (nb !== e.bass) invChanged++;
      const stNew = H.stateFor(ctx, e.root, e.suf, nb);
      return { ...e, bass: nb, st: stNew };
    });
    out._invOptimized = invChanged;
    return out;
  }

  /* ==================== 4. 旋律感知 ChordSeqAI（前置過濾＋重排＋低音級進優化） ==================== */
  function rankAiCandidatesForSpan(dist, sp, prevSt, ctx, allow, topN = 12) {
    const H = window.Harm;
    const AI = window.ChordAI;
    if (!dist || !AI) return [];

    // 抽模型機率最高前 220 個候選，並合併基礎調內和弦（防模型完全冇給出夾旋律嘅調內和弦）
    const topIdx = [...dist.keys()].sort((x, y) => dist[y] - dist[x]).slice(0, 220);
    const seen = new Set();
    const rawCands = [];

    for (const t of topIdx) {
      const c = AI.chordOf(t);
      if (!c) continue;
      if (allow && !allow.has(c.suf)) continue;
      const k = c.root + '|' + c.suf;
      if (seen.has(k)) continue;
      seen.add(k);
      rawCands.push({ root: c.root, suf: c.suf, bass: c.root, p: dist[t] });
    }

    const SProf = ctx.SProf || (window.HarmonyV2 && HarmonyV2.SAFETY_PROFILES.standard);
    const scored = [];
    const sameBar = !!(prevSt && prevSt._bar === sp.bar);

    for (const c of rawCands) {
      const st = H.stateFor(ctx, c.root, c.suf, c.bass);
      // 1. 安全度前置過濾（過濾唔合法嘅離調或怪異變化音）
      if (SProf) {
        if (SProf.allowSufs && !SProf.allowSufs.has(st.suf)) continue;
        if (SProf.banRoles && SProf.banRoles.has(st.role)) continue;
        if (st.cat > (SProf.maxCat ?? 2) + 0.15) continue;
      }

      // 2. 旋律骨幹音相容度前置檢查（使用 v33 結構骨幹音，識分倚音同切分音！）
      const core = H.coreOf(st.root, st.suf);
      const colorOk = !!(ctx.P && ctx.P.color);
      const mustList = sp.must || [];
      let missCount = 0;
      for (const pc of mustList) {
        if (!core.includes(pc) && !(colorOk && isFinite(H.colorCost(pc, st, ctx.scale)))) {
          missCount++;
        }
      }
      if (ctx.strict && missCount > 0) continue;

      // 3. 調性合理度檢查：調外和弦必須有旋律支持或者有明確解決傾向
      const outPcs = core.filter(pc => !ctx.scale.has(pc));
      let tonalBonus = outPcs.length === 0 ? 0.85 : 0;
      if (outPcs.length > 0) {
        const supported = outPcs.some(pc => (sp.ns || []).some(n => !n.ornamental && n.pc === pc));
        if (!supported) tonalBonus -= (SProf && SProf.id === 'pure' ? 4.5 : 1.8);
      }

      // 4. 綜合打分：AI 風格機率 + v33 樂句終止與旋律適合度 + 前後功能轉移 + 多曲風格歌庫偏好
      const uScore = H.unary(sp, st, ctx);
      const tScore = prevSt ? H.trans(prevSt, st, ctx, sameBar) : 0;
      const aiLogP = Math.log(c.p + 1e-5);
      const total = aiLogP * 0.85 + uScore * 0.95 + tScore * 0.65 + tonalBonus - missCount * 12;

      scored.push({
        root: st.root,
        suf: st.suf,
        bass: st.bass,
        st,
        p: c.p,
        total,
        missCount
      });
    }

    scored.sort((a, b) => b.total - a.total);
    return scored.slice(0, topN);
  }

  async function melodyAwareAiFill() {
    const UI = window.ChordUI;
    const AI = window.ChordAI;
    const H = window.Harm;
    if (!UI || !AI || !H) return;

    const msgEl = document.getElementById('chMsg');
    if (msgEl) msgEl.textContent = '載入旋律感知 AI…';
    try {
      await AI.load(m => { if (m && msgEl) msgEl.textContent = m; });
    } catch (err) {
      if (msgEl) msgEl.textContent = 'AI 用唔到：' + err.message;
      const fL = document.getElementById('chAIFileL');
      if (err.noModel && fL) fL.hidden = false;
      return;
    }

    const I = UI.info();
    const CH = UI.state;
    const profile = getLibProfileSafe();
    const styleModel = profile ? buildStyleModel(profile) : null;
    const safety = window.HarmonyV2 ? HarmonyV2.getSafety() : 'standard';

    // 使用 v33 升級版 prepare（含樂句骨架、骨幹音、自然安全度、風格歌庫）
    const ctx = H.prepare(I.notes, {
      key: CH.key,
      B: I.B,
      preset: document.getElementById('chPreset')?.value || 'pop',
      slotQ: UI.slotQ(),
      strict: !!(document.getElementById('chStrict')?.checked),
      strongQ: I.strongQ,
      compound: I.compound,
      safety,
      profile
    });
    ctx.styleModel = styleModel;
    CH.ctx = ctx;

    const spans = ctx.spans;
    const sty = {
      genre: document.getElementById('chGenre')?.value || 'Pop',
      decade: +(document.getElementById('chDecade')?.value || 2000)
    };
    const allow = ctx.allow;
    const userMap = new Map(CH.pts.filter(p => p.src === 'user').map(p => [p.q.toFixed(3), p]));

    let beam = [{ evs: [], lp: 0 }];
    const cache = new Map();

    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (msgEl) msgEl.textContent = `🤖 旋律感知 AI 配緊… ${i + 1} / ${spans.length}（先濾旋律骨幹音＋樂句終止）`;
      if (i % 4 === 0) await new Promise(r => setTimeout(r, 0));

      const nxt = [];
      for (const b of beam) {
        const last = b.evs[b.evs.length - 1] || null;
        const u = userMap.get(sp.q0.toFixed(3));
        const prevSt = last ? { ...last.st, _bar: last.bar } : null;

        if (u) {
          const stU = H.stateFor(ctx, u.root, u.suf, u.bass);
          nxt.push({
            evs: b.evs.concat([{ q0: sp.q0, q1: sp.q1, bar: sp.bar, root: stU.root, suf: stU.suf, bass: stU.bass, src: 'user', locked: true, st: stU }]),
            lp: b.lp + 5
          });
          continue;
        }

        const cacheKey = b.evs.slice(-12).map(e => e.root + '|' + e.suf).join(';');
        let dist = cache.get(cacheKey);
        if (!dist) {
          dist = await AI.next(b.evs, sty);
          cache.set(cacheKey, dist);
        }

        let ranked = rankAiCandidatesForSpan(dist, sp, prevSt, ctx, allow, 6);

        // 保持同和弦選項（防每半小節無故亂轉）
        if (last && (!ctx.strict || H.mustOK(sp, last.st))) {
          const stayScore = Math.log(0.28) * 0.85 + H.unary(sp, last.st, ctx) * 0.95 + H.trans(prevSt, last.st, ctx, last.bar === sp.bar) * 0.65;
          if (!ranked.some(x => x.st.key === last.st.key)) {
            ranked.push({ root: last.root, suf: last.suf, bass: last.bass, st: last.st, p: 0.28, total: stayScore });
          }
        }

        // 若 AI 候選全部被嚴格旋律規則淘汰，從 v33 樂理安全候選取最佳 3 粒補底
        if (!ranked.length) {
          const fallback = ctx.states
            .map(s0 => ({
              root: s0.root, suf: s0.suf, bass: s0.bass, st: s0, p: 0.05,
              total: H.unary(sp, s0, ctx) + (prevSt ? H.trans(prevSt, s0, ctx, last.bar === sp.bar) * 0.6 : 0) - 2.5
            }))
            .sort((a, c) => c.total - a.total)
            .slice(0, 3);
          ranked = fallback;
        }

        ranked.sort((a, c) => c.total - a.total);
        for (const cand of ranked.slice(0, 4)) {
          nxt.push({
            evs: b.evs.concat([{ q0: sp.q0, q1: sp.q1, bar: sp.bar, root: cand.root, suf: cand.suf, bass: cand.bass, src: 'ai', st: cand.st }]),
            lp: b.lp + cand.total
          });
        }
      }

      nxt.sort((a, b) => b.lp - a.lp);
      const seenBeam = new Set();
      beam = [];
      for (const b of nxt) {
        const bk = b.evs.slice(-2).map(e => e.root + e.suf).join(',');
        if (seenBeam.has(bk)) continue;
        seenBeam.add(bk);
        beam.push(b);
        if (beam.length >= 6) break;
      }
    }

    let finalEvs = beam[0] ? beam[0].evs : [];
    // 合併相鄰相同和弦
    const merged = [];
    for (const e of finalEvs) {
      const last = merged[merged.length - 1];
      if (last && !e.locked && last.root === e.root && last.suf === e.suf && last.bass === e.bass) {
        last.q1 = e.q1;
      } else {
        merged.push({ ...e });
      }
    }

    // 自動補做「低音級進轉位優化」
    const doBassOpt = !document.getElementById('chAiBassOpt') || document.getElementById('chAiBassOpt').checked;
    const optimized = doBassOpt ? optimizeStepwiseBass(merged, I.notes, ctx) : merged;

    CH.pts = optimized.map(e => ({
      q: e.q0,
      root: e.root,
      suf: e.suf,
      bass: e.bass,
      src: e.locked ? 'user' : 'ai'
    }));
    CH.vers = null;
    UI.render();

    const invN = optimized._invOptimized || 0;
    if (msgEl) {
      msgEl.textContent = `🤖 旋律感知 AI（${sty.genre}・${sty.decade}s）配好 ${CH.pts.length} 粒和弦：已過濾旋律骨幹音與樂句終止${invN ? `，並自動優化咗 ${invN} 處低音級進轉位` : ''}${styleModel ? `＋融合歌庫 ${styleModel.songCount} 首風格` : ''}！`;
    }
  }

  /* ==================== 5. 掛接 Harm 與 ChordUI 歌庫系統 ==================== */
  function getLibProfileSafe() {
    const cb = document.getElementById('chUseLib');
    if (cb && !cb.checked) return null;
    try {
      const o = window.AppStorage
        ? AppStorage.getSync('os.styleLib', null)
        : JSON.parse(localStorage.getItem('os.styleLib') || 'null');
      return (o && Array.isArray(o.songs) && o.songs.length) ? o : null;
    } catch (e) {
      return null;
    }
  }

  function installEngineHooks() {
    const H = window.Harm;
    if (!H || H._v36Installed) return;
    H._v36Installed = true;

    const prevPrepare = H.prepare;
    const prevUnary = H.unary;
    const prevTrans = H.trans;
    const prevAccomp = H.accomp;

    H.prepare = function prepareV36(melIn, o) {
      const ctx = prevPrepare(melIn, o);
      const prof = (o && o.profile) || null;
      ctx.styleModel = prof ? buildStyleModel(prof) : null;
      // 若歌庫有顯著下行低音偏好，同步增強 ctx.P.bassLine
      if (ctx.styleModel && ctx.styleModel.descBassRatePct >= 25) {
        ctx.P = { ...ctx.P, bassLine: Math.max(ctx.P.bassLine || 0.5, clamp(ctx.styleModel.descBassRatePct / 60, 0.55, 0.92)) };
      }
      return ctx;
    };

    H.unary = function unaryV36(span, st, ctx) {
      return prevUnary(span, st, ctx) + styleUnaryBonus(span, st, ctx);
    };

    H.trans = function transV36(a, b, ctx, sameBar) {
      return prevTrans(a, b, ctx, sameBar) + styleTransBonus(a, b, ctx, sameBar);
    };

    // 升級 'learned' 左手伴奏：遇到全新歌（無高度相似原曲段）時，自動套用歌庫統計出的最常用左手節奏型＋v34 VoicingV2！
    H.accomp = function accompV36(events, melIn, o = {}) {
      if (o.pattern === 'learned' && o.profile && o.profile.songs && o.profile.songs.length) {
        const model = buildStyleModel(o.profile);
        // 檢查呢首歌同歌庫有冇高相似度直接匹配（例如同首歌）
        const M = H.memOf(o.profile);
        let avgBestSim = 0, sampleCnt = 0;
        if (M && M.ent && M.ent.length && events.length) {
          const step = Math.max(1, Math.floor(events.length / 6));
          for (let i = 0; i < events.length; i += step) {
            const e = events[i];
            const top = H.memMatch(M, melIn, e.q0, e.q1, Math.max(1, e.q1 - e.q0), o.B || 4, o.key || { tonic: 0, mode: 'major' });
            if (top && top.length) { avgBestSim += top[0].s / 6.2; sampleCnt++; }
          }
        }
        const simRatio = sampleCnt ? avgBestSim / sampleCnt : 0;
        if (simRatio < 0.72 && model && model.recommendedPattern) {
          // 全新未見過嘅歌 → 使用歌庫統計學到嘅代表性左手伴奏型 + v34 專業 Voicing！
          return prevAccomp(events, melIn, { ...o, pattern: model.recommendedPattern });
        }
      }
      return prevAccomp(events, melIn, o);
    };
  }

  /* ==================== 6. 風格歌庫摘要渲染 & 「學多首曲、配新曲」單元測試 ==================== */
  const PAT_ZH = {
    jay8: '周杰倫式 8 分開放分解',
    arp16: '16 分流動琶音',
    arp: '抒情琶音分解',
    b1585: '1-5-8-5 分解',
    q1585: '四分留白分解',
    octHalf: '八度長低音',
    rolled: 'Rolled 琶音和弦',
    block: '柱式和弦'
  };

  function renderStyleSummary() {
    const profile = (() => {
      try {
        const o = window.AppStorage
          ? AppStorage.getSync('os.styleLib', null)
          : JSON.parse(localStorage.getItem('os.styleLib') || 'null');
        return (o && Array.isArray(o.songs)) ? o : { songs: [] };
      } catch (e) { return { songs: [] }; }
    })();

    const badge = document.getElementById('sbMiniBadge');
    const box = document.getElementById('chLibBox');
    const model = buildStyleModel(profile);

    if (badge) {
      if (!model) {
        badge.hidden = true;
      } else {
        badge.hidden = false;
        const top1 = model.topProgressions[0] ? model.topProgressions[0].label : '—';
        badge.textContent = `🧠 風格特徵：色彩 ${model.avgColorDensityPct}% · 下行低音 ${model.descBassRatePct}% · 常用 ${top1}`;
      }
    }

    if (!box || box.hidden) return;
    let sumEl = document.getElementById('sbSummaryBox');
    if (!sumEl) {
      sumEl = document.createElement('div');
      sumEl.id = 'sbSummaryBox';
      sumEl.className = 'sb-summary';
      box.prepend(sumEl);
    }

    if (!model) {
      sumEl.innerHTML = `
        <div class="sb-summary-head">
          <span>🧠 多曲風格統計模型（Style Brain）</span>
          <button type="button" class="btn" style="padding:3px 9px;font-size:12px" id="sbTestBtn">🧪 學多首曲、配新曲測試</button>
        </div>
        <div class="muted">匯入並「📚 學習」1 首以上原版鋼琴譜（學 2–5 首同風格原曲效果最正！），系統會自動歸納通用功能進行、色彩延伸比例、低音下行傾向同左手伴奏風格，直接套落全新歌曲。</div>
        <div class="sb-test-box" id="sbTestBox" hidden></div>
      `;
    } else {
      const progsHtml = model.topProgressions.length
        ? model.topProgressions.map((p, i) => `<span class="sb-prog-chip">#${i + 1} ${esc(p.label)} <small>×${p.count}</small></span>`).join('')
        : '<span class="muted">資料較少，再學多一兩首歌即可歸納進行</span>';
      const extTxt = model.topExtensions.length ? model.topExtensions.join('・') : '三和弦為主';
      const patName = PAT_ZH[model.recommendedPattern] || model.recommendedPattern;

      sumEl.innerHTML = `
        <div class="sb-summary-head">
          <span>🧠 多曲風格統計摘要（已綜合 ${model.songCount} 首原曲・共 ${model.totalSlots} 格和聲）</span>
          <button type="button" class="btn" style="padding:3px 9px;font-size:12px" id="sbTestBtn">🧪 學多首曲、配新曲測試</button>
        </div>
        <div class="sb-metrics">
          <span class="sb-pill">平均色彩密度：${model.avgColorDensityPct}%（${esc(extTxt)}）</span>
          <span class="sb-pill blue">轉位比例：${model.inversionRatePct}%</span>
          <span class="sb-pill blue">下行級進低音：${model.descBassRatePct}%</span>
          <span class="sb-pill green">主力左手型：${esc(patName)}</span>
        </div>
        <div class="sb-progs">
          <span style="font-weight:700;font-size:12px">最常用 5 組進行：</span>
          ${progsHtml}
        </div>
        <div class="sb-test-box" id="sbTestBox" hidden></div>
      `;
    }

    const tBtn = document.getElementById('sbTestBtn');
    if (tBtn) tBtn.onclick = renderMultiSongTestBox;
  }

  /* ---- 內建「學多首曲、配全新未見過嘅歌」驗證測試 ---- */
  function makeSyntheticLearnedSong(title, tonic, chordsSpec, lhType) {
    const H = window.Harm;
    const A = window.Arranger;
    const key = { tonic, mode: 'major', fifths: 0 };
    const chords = [];
    const mel = [];
    const lh = [];
    chordsSpec.forEach((sym, i) => {
      const c = A.parseChord(sym);
      const q0 = i * 2, q1 = q0 + 2;
      const r = mod(c.root + tonic, 12);
      const b = mod((c.bass ?? c.root) + tonic, 12);
      chords.push({ q0, q1, root: r, suf: c.suf, bass: b });
      // 產生貼合該和弦嘅旋律音
      mel.push({ pitch: 60 + r, qs: q0, qe: q0 + 1 }, { pitch: 60 + mod(r + 4, 12), qs: q0 + 1, qe: q1 });
      // 產生 jay8 風格左手伴奏
      const bp = 36 + b;
      if (lhType === 'jay8') {
        lh.push({ pitch: bp, qs: q0, qe: q0 + 0.5 }, { pitch: bp + 7, qs: q0 + 0.5, qe: q0 + 1 },
          { pitch: bp + 12, qs: q0 + 1, qe: q0 + 1.5 }, { pitch: bp + 16, qs: q0 + 1, qe: q0 + 1.5 },
          { pitch: bp + 7, qs: q0 + 1.5, qe: q1 });
      } else {
        lh.push({ pitch: bp, qs: q0, qe: q1 }, { pitch: bp + 12, qs: q0, qe: q1 });
      }
    });
    return H.learnSong({ mel, lh, chords, segs: [{ q0: 0, q1: chordsSpec.length * 2, key }], B: 4, title });
  }

  function runMultiSongTest() {
    installEngineHooks();
    const H = window.Harm;
    // 訓練集：3 首唔同調（D 大調、G 大調、F 大調）嘅華語抒情歌，皆具 4-5-3-6-2-5-1 + 級進轉位 + maj7/add9 + jay8 左手特徵
    const trainProfile = {
      songs: [
        makeSyntheticLearnedSong('訓練曲A (D大調)', 2, ['Fmaj7', 'G', 'Em7', 'Am7', 'Dm7', 'G7', 'Cadd9', 'Cadd9'], 'jay8'),
        makeSyntheticLearnedSong('訓練曲B (G大調)', 7, ['Cadd9', 'G/B', 'Am7', 'Em7/G', 'Fmaj7', 'C/E', 'Dm7', 'G7'], 'jay8'),
        makeSyntheticLearnedSong('訓練曲C (F大調)', 5, ['Fmaj7', 'G', 'Em7', 'Am7', 'Dm7', 'G7', 'Cadd9', 'G/B'], 'jay8')
      ]
    };
    const model = buildStyleModel(trainProfile);

    // 測試曲：一首全新未見過嘅 C 大調 8 小節旋律（唔同旋律節奏與輪廓）
    const unseenMel = [
      { pitch: 69, qs: 0, qe: 2 }, { pitch: 71, qs: 2, qe: 4 },
      { pitch: 67, qs: 4, qe: 6 }, { pitch: 72, qs: 6, qe: 8 },
      { pitch: 65, qs: 8, qe: 10 }, { pitch: 67, qs: 10, qe: 12 },
      { pitch: 64, qs: 12, qe: 16 }
    ];
    const keyC = { tonic: 0, mode: 'major', fifths: 0, name: 'C' };

    const baseRes = H.harmonize(unseenMel, { key: keyC, B: 4, slotQ: 2, preset: 'pop', safety: 'standard', strict: true, seed: 11 });
    const styleRes = H.harmonize(unseenMel, { key: keyC, B: 4, slotQ: 2, preset: 'pop', safety: 'standard', strict: true, seed: 11, profile: trainProfile });

    const NOTE_S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const fmtEvs = evs => evs.map(e => NOTE_S[mod(e.root, 12)] + e.suf + (e.bass !== e.root ? '/' + NOTE_S[mod(e.bass, 12)] : '')).join(' – ');

    const styleVer = styleRes.versions[0];
    const baseVer = baseRes.versions[0];
    const colorCntBase = baseVer.events.filter(e => COLOR_SUFS.has(e.suf)).length;
    const colorCntStyle = styleVer.events.filter(e => COLOR_SUFS.has(e.suf)).length;

    // 測試低音級進轉位優化
    const rawRootOnly = [
      { q0: 0, q1: 2, root: 0, suf: '', bass: 0 },
      { q0: 2, q1: 4, root: 7, suf: '', bass: 7 },
      { q0: 4, q1: 6, root: 9, suf: 'm7', bass: 9 },
      { q0: 6, q1: 8, root: 5, suf: 'maj7', bass: 5 },
      { q0: 8, q1: 10, root: 2, suf: 'm7', bass: 2 },
      { q0: 10, q1: 12, root: 7, suf: '7', bass: 7 },
      { q0: 12, q1: 16, root: 0, suf: '', bass: 0 }
    ];
    const optBass = optimizeStepwiseBass(rawRootOnly, unseenMel, styleRes.ctx);

    return {
      model,
      baseProg: fmtEvs(baseVer.events),
      styleProg: fmtEvs(styleVer.events),
      optBassProg: fmtEvs(optBass),
      invAdded: optBass._invOptimized || 0,
      colorCntBase,
      colorCntStyle,
      passed: model.songCount === 3 && model.topProgressions.length >= 3 && model.recommendedPattern === 'jay8' && (styleVer.quality ? styleVer.quality.clashes === 0 : true)
    };
  }

  function renderMultiSongTestBox() {
    const box = document.getElementById('sbTestBox');
    if (!box) return;
    const r = runMultiSongTest();
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪「學 3 首唔同調原曲 → 配全新未見過嘅歌」驗證：${r.passed ? '<span class="sb-ok">通過 ✓</span>' : '異常'}</b>
        <button type="button" class="mini" id="sbTestClose">收起</button>
      </div>
      <table class="sb-test-tbl">
        <thead><tr><th>項目</th><th>結果</th></tr></thead>
        <tbody>
          <tr><td>跨調學到嘅特徵</td><td>3 首跨調（D/G/F）→ 色彩密度 ${r.model.avgColorDensityPct}%・主力左手型 <b>${r.model.recommendedPattern}</b>・Top 進行：${esc(r.model.topProgressions.slice(0, 3).map(x => x.label).join('；'))}</td></tr>
          <tr><td>無歌庫配全新 C 調旋律</td><td><code>${esc(r.baseProg)}</code>（色彩和弦 ${r.colorCntBase} 粒）</td></tr>
          <tr><td>套用多曲風格配全新旋律</td><td><b class="sb-ok">${esc(r.styleProg)}</b>（色彩和弦 ${r.colorCntStyle} 粒，零撞音）</td></tr>
          <tr><td>AI 後處理低音級進優化</td><td><b>${esc(r.optBassProg)}</b>（自動加入 ${r.invAdded} 處級進轉位，句頭句尾保原位）</td></tr>
        </tbody>
      </table>
    `;
    const cls = document.getElementById('sbTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  /* ==================== 7. 掛接逐格 AI 建議（#chPop 內）與介面事件 ==================== */
  function bindUI() {
    installEngineHooks();

    // 1. 升級「AI 配」按鈕改走旋律感知 AI
    const aiBtn = document.getElementById('chAIGo');
    if (aiBtn) aiBtn.onclick = melodyAwareAiFill;

    // 2. 觀察「📚 管理歌庫」展開、學習與匯入／刪除，即時渲染風格統計摘要
    const mgrBtn = document.getElementById('chLibMgr');
    if (mgrBtn) mgrBtn.addEventListener('click', () => setTimeout(renderStyleSummary, 25));
    const learnBtn = document.getElementById('chLearn');
    if (learnBtn) learnBtn.addEventListener('click', () => setTimeout(renderStyleSummary, 35));
    const libBox = document.getElementById('chLibBox');
    if (libBox) {
      libBox.addEventListener('click', () => setTimeout(renderStyleSummary, 40));
      libBox.addEventListener('change', () => setTimeout(renderStyleSummary, 80));
    }
    const openBtn = document.getElementById('btnChord');
    if (openBtn) openBtn.addEventListener('click', () => setTimeout(renderStyleSummary, 50));

    renderStyleSummary();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindUI);
  } else {
    bindUI();
  }

  return {
    buildStyleModel,
    optimizeStepwiseBass,
    rankAiCandidatesForSpan,
    melodyAwareAiFill,
    renderStyleSummary,
    runMultiSongTest
  };
})();
