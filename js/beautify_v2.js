/* ==================== v35 配和弦重構階段三：可控四層美化和弦 ＋ 成句經典進行庫 ＋ 和弦一鍵診斷 (js/beautify_v2.js) ====================
   獨立外掛模組，整合入「🎹 配和弦」視窗，完整相容 v34 全部功能：
   1. 四層可控漸進式美化（Step-by-Step，永不越疊越複雜）：
      - Level 0：純淨三和弦（還原／簡化至乾淨原位三和弦＋正統屬七，零多餘雜色）
      - Level 1：清新流行（add9／m7／maj7，保持原位低音唔插離調）
      - Level 2：華語抒情（低音級進轉位＋適當副屬＋掛四解決，嚴守解決條件）
      - Level 3：進階色彩（借用 IVm6／經過減七／半音下行 Line Cliché／重複樂句重組）
      每級支援「↔ 即時 A/B 對比試聽」同白話逐小節改動說明。
   2. 成句級經典進行庫升級（4 小節 & 8 小節完整樂句範本）：
      - 擴充 4536251、卡農下行、1645、6415、1564、小調下行、大小調 Line Cliché 4/8 小節版本
      - 升級 Harm.applyTemplates：對齊 v33 樂句邊界並連同前後交界過渡（boundary transition）一齊計分，保證無縫銜接
      - 提供「🎼 套用成句經典進行」互動選單，對目前樂句即場挑出最夾旋律嘅經典進行一鍵套用
   3. 「🔍 點解呢粒聽落怪？」全曲診斷與一鍵修復：
      - 自動偵測 6 大怪聲成因：重拍骨幹音衝突、低音與旋律撞小九度、轉位／連續轉位未解決、離調冇旋律支持或未解決、聲部過低偏濁（LIL）、掛留未解決
      - 網格加掛診斷徽章＋頂部摘要列（「跳去下一個」與「🔧 一鍵全部修復」）
      - 彈出框（#chPop）即時顯示白話診斷原因＋3 個最穩陣順耳嘅「一鍵替換」建議（先「▶ 試聽」滿意再「✓ 替換」）
   ======================================================================================================================================== */
window.BeautifyV2 = (() => {
  const EPS = 1e-6;
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  /* ==================== 1. 四層可控美化設定檔 ==================== */
  const LEVELS = [
    {
      lv: 0,
      name: 'Lv0 純淨三和弦',
      short: '純淨三和弦',
      desc: '簡化至最乾淨嘅原位三和弦（只保留正統屬七 V7），清走多餘 9/11 延伸音、離調同怪轉位。適合兒歌、聖詩或打好最穩底稿。',
      colorOn: false,
      depth: 1,
      steps: { ext: false, sus: false, bass: false, sec: false, dim: false, bor: false, sub: false, sect: false, cliche: false }
    },
    {
      lv: 1,
      name: 'Lv1 清新流行',
      short: 'add9・m7・maj7',
      desc: '喺三和弦基礎上只加柔和色彩音（Cadd9、Fmaj7、Dm7、Am7），低音保持穩定原位、唔插離調，聽落即刻現代又唔會怪。',
      colorOn: true,
      depth: 1,
      steps: { ext: true, sus: false, bass: false, sec: false, dim: false, bor: false, sub: false, sect: false, cliche: false }
    },
    {
      lv: 2,
      name: 'Lv2 華語抒情',
      short: '級進低音＋副屬＋sus4',
      desc: '加入流暢低音級進轉位（C – G/B – Am – Am/G – F）、屬和弦掛四解決（Gsus4 → G）同節制嘅副屬和弦（E7 → Am），極具華語流行抒情味道。',
      colorOn: true,
      depth: 2,
      steps: { ext: true, sus: true, bass: true, sec: true, dim: false, bor: false, sub: false, sect: true, cliche: false }
    },
    {
      lv: 3,
      name: 'Lv3 進階色彩',
      short: 'IVm・減七・Line Cliché',
      desc: '全開進階編曲手法：借用小調 IVm6（F – Fm6 – C）、半音經過減七（C♯°7 → Dm）、半音下行 Line Cliché（Am – Am(maj7)/G♯ – Am7/G）同重複樂句和弦重組。',
      colorOn: true,
      depth: 3,
      steps: { ext: true, sus: true, bass: true, sec: true, dim: true, bor: true, sub: true, sect: true, cliche: true }
    }
  ];

  /* ==================== 2. 擴充成句級經典進行庫（4 小節 & 8 小節完整範本） ==================== */
  const PHRASE_TEMPLATES = [
    // --- 大調 4 小節經典樂句 ---
    { id: 'p4_4536', zh: '4-5-3-6-2-5-1（4小節華語經典）', mode: 'major', bars: 4, s: 'F G | Em Am | Dm7 G7 | C C' },
    { id: 'p4_436',  zh: '4-3-6-2-5-1（周杰倫抒情4小節）', mode: 'major', bars: 4, s: 'Fmaj7 F6 | Em7 Am7 | Dm7 G7 | Cadd9 Cadd9' },
    { id: 'p4_canon',zh: '卡農低音級進（4小節）', mode: 'major', bars: 4, s: 'C G/B | Am Em/G | F C/E | Dm7 G' },
    { id: 'p4_1645', zh: '1-6-4-5 流行循環（4小節）', mode: 'major', bars: 4, s: 'C C | Am Am | F F | G G' },
    { id: 'p4_6415', zh: '6-4-1-5 副歌進行（4小節）', mode: 'major', bars: 4, s: 'Am Am | F F | C C | G G' },
    { id: 'p4_1564', zh: '1-5-6-4 流行進行（4小節）', mode: 'major', bars: 4, s: 'C C | G/B G/B | Am Am | F F' },
    { id: 'p4_lc_m', zh: 'Line Cliché 半音下行（4小節）', mode: 'major', bars: 4, s: 'Am Am | Ammaj7/G# Ammaj7/G# | Am7/G Am7/G | D/F# D/F#' },
    { id: 'p4_ivm',  zh: '溫柔借用 IVm 終止（4小節）', mode: 'major', bars: 4, s: 'C C/E | F Fm6 | C/G G7 | C C' },
    // --- 大調 8 小節完整問答樂句（前4小節半終止，後4小節正格終止） ---
    { id: 'p8_4536', zh: '4536251 完整問答句（8小節）', mode: 'major', bars: 8, s: 'Fmaj7 G | Em7 Am7 | Dm7 G7 | C C/E | Fmaj7 G | Em7 A7 | Dm7 G7sus4 | C C' },
    { id: 'p8_canon',zh: '卡農下行完整版（8小節）', mode: 'major', bars: 8, s: 'C G/B | Am7 Em7/G | Fmaj7 C/E | Dm7 G7sus4 | C G/B | Am7 Am7/G | Fmaj7 Fm6 | C/G G7' },
    { id: 'p8_1645', zh: '1-6-4-5 抒情問答句（8小節）', mode: 'major', bars: 8, s: 'Cadd9 Cadd9 | Am7 Am7 | Fmaj7 Fmaj7 | Gsus4 G | Cadd9 G/B | Am7 Am7/G | Dm7 G7 | Cadd9 Cadd9' },
    { id: 'p8_6415', zh: '6-4-1-5 華語副歌大句（8小節）', mode: 'major', bars: 8, s: 'Am7 Am7 | Fmaj7 Fmaj7 | Cadd9 Cadd9 | G G/B | Am7 Am7/G | Fmaj7 Fmaj7 | Dm7 G7 | Cadd9 Cadd9' },
    { id: 'p8_1564', zh: '1-5-6-4 漸進式問答句（8小節）', mode: 'major', bars: 8, s: 'C C | G/B G/B | Am7 Am7 | Fmaj7 G | C G/B | Am7 Em/G | Fmaj7 G7 | C C' },
    { id: 'p8_lc',   zh: 'Line Cliché 抒情大句（8小節）', mode: 'major', bars: 8, s: 'Am Am | Ammaj7/G# Ammaj7/G# | Am7/G Am7/G | D/F# D/F# | Fmaj7 Fmaj7 | Em7 Am7 | Dm7 G7 | C C' },
    // --- 小調 4 小節 & 8 小節經典樂句 ---
    { id: 'pm4_desc',zh: '小調低音下行 i-i/♭7-VI-V（4小節）', mode: 'minor', bars: 4, s: 'Am Am/G | Fmaj7 Fmaj7 | Dm7 Dm7 | E7 E7' },
    { id: 'pm4_and', zh: '安達盧西亞小調下行 i-VII-VI-V（4小節）', mode: 'minor', bars: 4, s: 'Am Am | G G | F F | E7 E7' },
    { id: 'pm4_lc',  zh: '小調 Line Cliché 半音落（4小節）', mode: 'minor', bars: 4, s: 'Am Am | Ammaj7/G# Ammaj7/G# | Am7/G Am7/G | Fmaj7 E7' },
    { id: 'pm4_cad', zh: '小調正格循環 i-iv-VII-III（4小節）', mode: 'minor', bars: 4, s: 'Am Am | Dm7 Dm7 | G7 G7 | Cmaj7 E7' },
    { id: 'pm8_desc',zh: '小調抒情完整問答句（8小節）', mode: 'minor', bars: 8, s: 'Am Am/G | Fmaj7 C/E | Dm7 Dm7 | E7sus4 E7 | Am Am/G | Fmaj7 Dm7 | Bm7b5 E7 | Am Am' },
    { id: 'pm8_lc',  zh: '小調 Line Cliché 完整版（8小節）', mode: 'minor', bars: 8, s: 'Am Am | Ammaj7/G# Ammaj7/G# | Am7/G Am7/G | D/F# D/F# | Fmaj7 Dm7 | Bm7b5 E7 | Am E7 | Am Am' }
  ];

  const st = {
    curLevel: null,        // null | 0 | 1 | 2 | 3
    diagMap: new Map(),    // event q0Key -> { issues:[...], severity:'err'|'warn'|'ok' }
    diagList: [],          // [{ e, idx, issues, severity }]
    diagCursor: 0,
    uiInjected: false
  };

  /* ==================== 3. 升級 Harm.TEMPLATES 與成句無縫銜接套用 ==================== */
  function installTemplatesUpgrade() {
    const H = window.Harm;
    const A = window.Arranger;
    if (!H || !A || H._v35TplInstalled) return;
    H._v35TplInstalled = true;

    // 擴充現有 Harm.TEMPLATES（不重複 ID）
    const existingIds = new Set((H.TEMPLATES || []).map(t => t.id));
    for (const t of PHRASE_TEMPLATES) {
      if (!existingIds.has(t.id)) H.TEMPLATES.push(t);
    }

    // 升級 applyTemplates：對齊樂句邊界 + 檢查前後交界過渡（boundary transition），保證無縫銜接
    const triQ = suf => /^m7b5|^dim/.test(suf) ? 'd' : /^aug|#5/.test(suf) ? 'a' : /^sus|7sus|9sus/.test(suf) ? 's' : /^m(?!aj)/.test(suf) ? 'm' : 'M';

    H.applyTemplates = function applyTemplatesV35(ctx, path, w, skip) {
      if (!w) return { path, used: [] };
      const N = path.length;
      const sp = ctx.spans;
      const mode = ctx.key.mode === 'minor' ? 'minor' : 'major';
      const vcache = new Map();
      const variantsOf = st0 => {
        let v = vcache.get(st0.key);
        if (v) return v;
        const q = triQ(st0.suf);
        v = ctx.states.filter(x => x.root === st0.root && x.bass === st0.bass && triQ(x.suf) === q && (q !== 'd' || x.suf === st0.suf));
        if (!v.some(x => x.key === st0.key)) v.push(st0);
        vcache.set(st0.key, v);
        return v;
      };

      const tplToStates = T => {
        const off = T.mode === 'minor' ? mod(ctx.key.tonic - 9, 12) : mod(ctx.key.tonic, 12);
        let list = T.s.split(/\s+/).filter(x => x && x !== '|').map(tok => A.parseChord(tok));
        if (list.some(c => !c)) return null;
        if (ctx.per === 1) list = list.filter((_, i) => i % 2 === 0);
        else if (ctx.per !== 2) return null;
        return list.map(c => H.stateFor(ctx, mod(c.root + off, 12), c.suf, mod((c.bass ?? c.root) + off, 12)));
      };

      const U = (i, s0) => H.unary(sp[i], s0, ctx);
      const Tr = (a, b, i) => H.trans(a, b, ctx, sp[i].bar === sp[i - 1].bar);
      const phraseStartSlots = new Set((ctx.phrases || []).map(p => p.startBar * ctx.per));
      const freeScore = (i0, i1) => {
        let s = 0;
        for (let i = i0; i < i1; i++) {
          s += U(i, path[i]);
          if (i > i0) s += Tr(path[i - 1], path[i], i);
        }
        if (i0 > 0) s += Tr(path[i0 - 1], path[i0], i0);
        if (i1 < N) s += Tr(path[i1 - 1], path[i1], i1);
        return s;
      };

      const byEnd = new Map();
      for (const T of H.TEMPLATES) {
        if (T.mode !== mode || (skip && skip.has(T.id))) continue;
        const full = tplToStates(T);
        if (!full) continue;
        const L = full.length;
        for (let i0 = 0; i0 + L <= N; i0 += ctx.per) {
          // 優先對齊 4/8 小節樂句起點，防止跨樂句割裂
          const aligned = phraseStartSlots.size ? phraseStartSlots.has(i0) : (i0 % (4 * ctx.per) === 0);
          if (!aligned && L >= 8 * ctx.per) continue;

          let s = 0, ok = true;
          const pick = [];
          for (let k = 0; k < L; k++) {
            let bestSt = null, bu = -1e9;
            for (const v of variantsOf(full[k])) {
              const u = U(i0 + k, v);
              if (u > bu) { bu = u; bestSt = v; }
            }
            // 嚴格防撞音門檻：只要任何一格撞重拍骨幹音即淘汰該範本！
            if (bu < -12) { ok = false; break; }
            pick.push(bestSt);
            s += bu;
            if (k) s += Tr(pick[k - 1], pick[k], i0 + k);
          }
          if (!ok) continue;
          // 計算前後小節無縫交界過渡分！
          if (i0 > 0) s += Tr(path[i0 - 1], pick[0], i0);
          if (i0 + L < N) s += Tr(pick[L - 1], path[i0 + L], i0 + L);

          const alignBonus = aligned ? 0.45 * L : -0.3 * L;
          const gain = s - freeScore(i0, i0 + L) + w * L + alignBonus;
          if (gain > 0) {
            const c = { i0, i1: i0 + L, sts: pick, gain, T };
            if (!byEnd.has(c.i1)) byEnd.set(c.i1, []);
            byEnd.get(c.i1).push(c);
          }
        }
      }

      const best = Array(N + 1).fill(0);
      const pick = Array(N + 1).fill(null);
      for (let i = 1; i <= N; i++) {
        best[i] = best[i - 1];
        for (const c of (byEnd.get(i) || [])) {
          const v = best[c.i0] + c.gain;
          if (v > best[i]) { best[i] = v; pick[i] = c; }
        }
      }
      const out = path.slice();
      const used = [];
      let i = N;
      while (i > 0) {
        const c = pick[i];
        if (c && best[i] !== best[i - 1]) {
          for (let k = 0; k < c.sts.length; k++) out[c.i0 + k] = c.sts[k];
          used.push({ q0: sp[c.i0].q0, q1: sp[c.i1 - 1].q1, id: c.T.id, zh: c.T.zh });
          i = c.i0;
        } else i--;
      }
      return { path: out, used: used.reverse() };
    };
  }

  /* ==================== 4. 四層可控漸進式美化核心引擎 ==================== */
  function simplifyToPureTriads(evsIn, mel, o) {
    const B = window.Beau;
    const X = B.make(mel, o);
    const out = [];
    const log = [];
    for (let i = 0; i < evsIn.length; i++) {
      const e = evsIn[i];
      const nx = evsIn[i + 1];
      const key = X.keyAt(e.q0);
      const rel = mod(e.root - key.tonic, 12);
      const tq = B.triOf(e.suf);
      let newSuf = tq === 'm' ? 'm' : (tq === 'dim' ? 'dim' : '');
      // 保留正統屬七 V7 → I
      if (rel === 7 && tq === '' && nx && mod(nx.root - key.tonic, 12) === 0 && (e.suf === '7' || e.suf === '9' || e.suf === '13')) {
        newSuf = '7';
      }
      const cand = { root: e.root, suf: newSuf, bass: e.root };
      const changed = cand.suf !== e.suf || cand.bass !== e.bass;
      if (changed && X.fits(cand, e.q0, e.q1, null)) {
        log.push({ q0: e.q0, from: [{ root: e.root, suf: e.suf, bass: e.bass }], to: [cand], why: 'pure' });
        out.push({ ...e, ...cand, src: 'beau' });
      } else {
        out.push({ ...e });
      }
    }
    return { evs: out, log };
  }

  // Level 3 專屬：半音下行 Line Cliché（遇到長小三／小七和弦 2 小節或連續同根小和弦，自動寫出 Am → Am(maj7)/G# → Am7/G）
  function applyLineCliche(evsIn, mel, o) {
    const B = window.Beau;
    const X = B.make(mel, o);
    const beat = X.beat || 1;
    const out = [];
    const log = [];

    for (let i = 0; i < evsIn.length; i++) {
      const e = evsIn[i];
      const nx = evsIn[i + 1];
      const len = e.q1 - e.q0;
      const tq = B.triOf(e.suf);
      // 條件：小和弦，佔至少 4 拍（一整小節或更長），且下一粒和弦低音剛好喺 root - 2 或 root - 3 或 root - 4（例如 Am → F / Dm / D/F#）
      const bassDelta = nx ? mod(e.root - nx.bass, 12) : -1;
      if (tq === 'm' && e.bass === e.root && len >= 4 * beat - EPS && nx && (bassDelta === 3 || bassDelta === 4 || bassDelta === 5)) {
        const mid = e.q0 + Math.round(len / 2 / beat) * beat;
        const c1 = { root: e.root, suf: 'mmaj7', bass: mod(e.root - 1, 12) };
        const c2 = { root: e.root, suf: 'm7', bass: mod(e.root - 2, 12) };
        if (len >= 6 * beat - EPS) {
          const t1 = e.q0 + 2 * beat, t2 = e.q0 + 4 * beat;
          if (X.fits(c1, t1, t2, e) && X.fits(c2, t2, e.q1, e)) {
            out.push({ ...e, q1: t1 });
            out.push({ ...e, ...c1, q0: t1, q1: t2, src: 'beau' });
            out.push({ ...e, ...c2, q0: t2, src: 'beau' });
            log.push({ q0: e.q0, from: [{ root: e.root, suf: e.suf, bass: e.bass }], to: [{ root: e.root, suf: e.suf, bass: e.bass }, c1, c2], why: 'cliche' });
            continue;
          }
        } else if (mid > e.q0 + EPS && mid < e.q1 - EPS && X.fits(c2, mid, e.q1, e)) {
          out.push({ ...e, q1: mid });
          out.push({ ...e, ...c2, q0: mid, src: 'beau' });
          log.push({ q0: e.q0, from: [{ root: e.root, suf: e.suf, bass: e.bass }], to: [{ root: e.root, suf: e.suf, bass: e.bass }, c2], why: 'cliche' });
          continue;
        }
      }
      out.push(e);
    }
    return { evs: out, log };
  }

  function runLevelBeautify(evsBase, mel, level, baseOpts) {
    const L = LEVELS[clamp(Math.round(level || 0), 0, 3)];
    if (L.lv === 0) {
      return simplifyToPureTriads(evsBase, mel, baseOpts);
    }
    // 確保由純淨基準起步，層層疊加可控而不失控
    const opts = {
      ...baseOpts,
      depth: L.depth,
      steps: { ...L.steps }
    };
    const res = window.Beau.run(evsBase, mel, opts);
    let evs = res.evs;
    let log = res.log.slice();

    if (L.steps.cliche) {
      const lc = applyLineCliche(evs, mel, opts);
      evs = lc.evs;
      if (lc.log.length) log = log.concat(lc.log).sort((a, b) => a.q0 - b.q0);
    }
    return { evs, log, level: L };
  }

  /* ==================== 5. 「🔍 點解呢粒聽落怪？」全曲診斷與 3 個一鍵修復建議 ==================== */
  function diagnoseEvent(e, idx, evs, ctx, mel) {
    const H = window.Harm;
    const issues = [];
    const stObj = e.st || H.stateFor(ctx, e.root, e.suf, e.bass);
    const pv = evs[idx - 1] || null;
    const nx = evs[idx + 1] || null;
    const pvSt = pv ? (pv.st || H.stateFor(ctx, pv.root, pv.suf, pv.bass)) : null;
    const nxSt = nx ? (nx.st || H.stateFor(ctx, nx.root, nx.suf, nx.bass)) : null;
    const core = H.coreOf(e.root, e.suf);
    const pcs = H.pcsOf(e.root, e.suf);

    // 1. 重拍結構骨幹音衝突
    const mf = H.mustFor(ctx, e);
    const colorAllowed = !!(ctx.P && ctx.P.color);
    const badMust = (mf.must || []).filter(pc => !core.includes(pc) && !(colorAllowed && isFinite(H.colorCost(pc, stObj, ctx.scale))));
    if (badMust.length) {
      issues.push({
        code: 'mel_clash',
        sev: 'err',
        tag: '撞重拍音',
        msg: `重拍骨幹旋律音唔喺呢個和弦嘅核心音入面，容易聽落跑調。`
      });
    }

    // 2. 低音與旋律撞小九度／小二度（半音尖刺）
    const ovMel = mel.filter(m => m.qe > e.q0 + EPS && m.qs < e.q1 - EPS && (Math.min(m.qe, e.q1) - Math.max(m.qs, e.q0)) >= 0.45);
    const bassClashMel = ovMel.find(m => mod(m.pitch - e.bass, 12) === 1);
    if (bassClashMel) {
      issues.push({
        code: 'bass_clash',
        sev: 'err',
        tag: '低音撞半音',
        msg: `低音同旋律相差小九度（半音），鋼琴一彈落去會特別刺耳。`
      });
    }

    // 3. 轉位未解決／連續轉位／句尾懸空轉位
    const isInv = e.bass !== e.root;
    if (isInv) {
      let bassStep = nx ? mod(nx.bass - e.bass, 12) : 0;
      if (bassStep > 6) bassStep -= 12;
      const isLast = idx === evs.length - 1;
      const isCadEnd = (ctx.phrases || []).some(p => Math.abs((p.endBar + 1) * ctx.B - e.q1) < 0.15);
      const resCheck = nxSt && window.HarmonyV2 ? HarmonyV2.checkResolution(stObj, nxSt, ctx.key) : { ok: true };

      if (isLast || isCadEnd) {
        issues.push({
          code: 'inv_cadence',
          sev: 'warn',
          tag: '句尾轉位懸空',
          msg: `樂句結尾停喺轉位低音上唔夠穩陣，改用原位和弦收尾會落地好多。`
        });
      } else if (!resCheck.ok && (resCheck.reason === 'unresolved_7th_bass' || resCheck.reason === 'unresolved_5th_bass')) {
        issues.push({
          code: 'inv_unresolved',
          sev: 'warn',
          tag: '轉位冇解決',
          msg: `五度或七度擺喺低音但下一個和弦冇接級進解決（低音跳咗 ${Math.abs(bassStep)} 半音），聽落會突然斷氣。`
        });
      } else if (pv && pv.bass !== pv.root && nx && nx.bass !== nx.root && Math.abs(bassStep) > 2) {
        issues.push({
          code: 'inv_chain',
          sev: 'warn',
          tag: '連續轉位偏飄',
          msg: `連續幾粒都係轉位而且低音唔係級進步行，根基會聽落偏飄。`
        });
      }
    }

    // 4. 離調和弦（副屬 / 代理 / 減七 / 借用）冇解決或冇旋律支持
    const outPcs = core.filter(pc => !ctx.scale.has(pc));
    const isChromatic = stObj.role === 'sec' || stObj.role === 'sub' || stObj.role === 'pdim' || outPcs.length > 0;
    if (isChromatic) {
      const resCheck = nxSt && window.HarmonyV2 ? HarmonyV2.checkResolution(stObj, nxSt, ctx.key) : { ok: true };
      const hasMelSupport = outPcs.some(pc => ovMel.some(m => mod(m.pitch, 12) === pc));
      if (!nxSt || (!resCheck.ok && resCheck.reason === 'unresolved_chromatic')) {
        issues.push({
          code: 'chr_unresolved',
          sev: 'err',
          tag: '離調冇解決',
          msg: `離調／副屬／減七和弦後面冇接到佢要去嘅目標和弦，張力懸喺半空聽落好怪。`
        });
      } else if (!hasMelSupport && stObj.cat >= 1.2) {
        issues.push({
          code: 'chr_unsupported',
          sev: 'warn',
          tag: '離調突兀',
          msg: `旋律冇出現調外音，突然插入濃烈離調和弦容易顯得突兀；換做調內和弦會自然好多。`
        });
      }
    }

    // 5. 掛留和弦 sus4 未解決
    if ((e.suf === 'sus4' || e.suf === '7sus4') && (!nx || (nx.root !== e.root && mod(nx.root - e.root, 12) !== 5))) {
      issues.push({
        code: 'sus_unresolved',
        sev: 'warn',
        tag: 'sus4 冇解決',
        msg: `掛四和弦（sus4）後面冇還原三度或落五度，會有少少懸空感。`
      });
    }

    // 6. 聲部過低偏濁／旋律夾逼（結合 v34 VoicingV2 檢查）
    if (ovMel.length && window.VoicingV2 && VoicingV2.analyzeChordStructure) {
      const melLo = Math.min(...ovMel.map(m => m.pitch));
      if (melLo <= 55 && pcs.length >= 4) {
        issues.push({
          code: 'muddy_low',
          sev: 'warn',
          tag: '中低音偏濁',
          msg: `呢格旋律落到好低（G3 以下）又用複雜多音和弦，容易同伴奏迫埋一齊變濁，建議轉簡單三和弦或 Shell Voicing。`
        });
      }
    }

    const severity = issues.some(x => x.sev === 'err') ? 'err' : (issues.length ? 'warn' : 'ok');
    return { issues, severity };
  }

  function diagnoseAll(evs, ctx, mel) {
    const map = new Map();
    const list = [];
    evs.forEach((e, idx) => {
      const res = diagnoseEvent(e, idx, evs, ctx, mel);
      const key = e.q0.toFixed(3);
      map.set(key, res);
      if (res.issues.length) {
        list.push({ e, idx, ...res });
      }
    });
    st.diagMap = map;
    st.diagList = list;
    return { map, list };
  }

  // 為任何一格和弦產生 3 個「最穩陣順耳」嘅一鍵替換建議（零診斷錯誤優先！）
  function suggestSafeFixes(e, idx, evs, ctx, mel) {
    const H = window.Harm;
    const alts = H.alternatives(ctx, evs, idx, 24);
    const key = ctx.key;
    const minor = key.mode === 'minor';
    const diaRoots = minor ? [[0, 'm'], [5, 'm'], [7, '7'], [8, ''], [10, ''], [3, '']] : [[0, ''], [5, ''], [7, ''], [7, '7'], [9, 'm'], [2, 'm'], [4, 'm']];

    // 補齊乾淨原位調內三和弦入候選，保證永遠搵到最穩陣選擇
    const candMap = new Map();
    const addCand = (st0, baseScore) => {
      if (!st0) return;
      if (st0.root === e.root && st0.suf === e.suf && st0.bass === e.bass) return;
      if (!candMap.has(st0.key)) candMap.set(st0.key, { st: st0, baseScore });
    };
    for (const a of alts) if (a.st) addCand(a.st, a.s ?? 0);
    // 同根音轉回原位三和弦
    const triSuf = window.Beau.triOf(e.suf) === 'm' ? 'm' : (window.Beau.triOf(e.suf) === 'dim' ? 'dim' : '');
    addCand(H.stateFor(ctx, e.root, triSuf, e.root), 0);
    for (const [rel, suf] of diaRoots) {
      const r = mod(key.tonic + rel, 12);
      addCand(H.stateFor(ctx, r, suf, r), 0);
    }

    const scored = [];
    for (const { st: candSt, baseScore } of candMap.values()) {
      const testEv = { ...e, root: candSt.root, suf: candSt.suf, bass: candSt.bass, st: candSt };
      const testEvs = evs.slice();
      testEvs[idx] = testEv;
      const diag = diagnoseEvent(testEv, idx, testEvs, ctx, mel);
      const errCnt = diag.issues.filter(x => x.sev === 'err').length;
      const warnCnt = diag.issues.filter(x => x.sev === 'warn').length;

      // 同時檢查會唔會影響上一粒和弦嘅解決
      let prevBreak = 0;
      if (idx > 0) {
        const prevDiag = diagnoseEvent(testEvs[idx - 1], idx - 1, testEvs, ctx, mel);
        prevBreak = prevDiag.issues.filter(x => x.sev === 'err').length;
      }

      const cleanScore = -errCnt * 40 - warnCnt * 12 - prevBreak * 20
        + (candSt.bt === 'root' ? 2.0 : 0.4)
        + (candSt.cat === 0 ? 1.8 : -0.6)
        + clamp(baseScore, -20, 20) * 0.45;

      let why = '';
      if (errCnt === 0 && warnCnt === 0) {
        if (candSt.root === e.root && candSt.bass === candSt.root && e.bass !== e.root) why = '轉返原位低音，即刻穩陣落地';
        else if (candSt.root === e.root && candSt.suf !== e.suf) why = '簡化色彩消除撞音，保留原功能';
        else if (candSt.cat === 0) why = '純淨調內和弦，零撞音且前後順接';
        else why = '順滑解決，兼顧色彩同穩定度';
      } else {
        why = diag.issues[0] ? ('仍微有：' + diag.issues[0].tag) : '備選方案';
      }

      scored.push({
        root: candSt.root,
        suf: candSt.suf,
        bass: candSt.bass,
        st: candSt,
        cleanScore,
        errCnt,
        warnCnt,
        why
      });
    }

    scored.sort((a, b) => b.cleanScore - a.cleanScore);
    // 挑選 3 個盡量唔同根音或形態嘅最穩選擇
    const picked = [];
    const seenRoot = new Set();
    for (const x of scored) {
      const k = x.root + '|' + (x.bass === x.root ? 'R' : 'I');
      if (seenRoot.has(k) && picked.length < 3 && scored.length > 5) continue;
      seenRoot.add(k);
      picked.push(x);
      if (picked.length >= 3) break;
    }
    return picked.length ? picked : scored.slice(0, 3);
  }

  /* ==================== 6. UI 整合入現有「🎹 配和弦」視窗 ==================== */
  function syncCheckboxesForLevel(lv) {
    const L = LEVELS[clamp(lv, 0, 3)];
    const map = {
      bzDepth: String(L.depth),
      bzExt: L.steps.ext,
      bzSus: L.steps.sus,
      bzBass: L.steps.bass,
      bzSec: L.steps.sec,
      bzDim: L.steps.dim,
      bzBor: L.steps.bor,
      bzSub: L.steps.sub,
      bzSect: L.steps.sect
    };
    for (const [id, val] of Object.entries(map)) {
      const el = document.getElementById(id);
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = !!val;
      else el.value = val;
    }
    const sl = document.getElementById('bzLevelSlider');
    if (sl) sl.value = String(L.lv);
    const lb = document.getElementById('bzLevelLabel');
    if (lb) lb.textContent = L.name;
    const desc = document.getElementById('bzLevelDesc');
    if (desc) desc.textContent = L.desc;
    const btns = document.getElementById('bzLevelBtns');
    if (btns) {
      btns.querySelectorAll('.bz2-lvl-btn').forEach(b => b.classList.toggle('on', +b.dataset.lv === L.lv));
    }
  }

  function applyBeautifyLevel(lv) {
    const UI = window.ChordUI;
    if (!UI) return;
    UI.prep();
    const CH = UI.state;
    const I = UI.info();
    if (!I || !CH.pts.length) {
      const msg = document.getElementById('bzMsg');
      if (msg) msg.textContent = '未有和弦：先撳「🎼 按樂理自動配」、「AI 配」或者逐格揀。';
      return;
    }

    syncCheckboxesForLevel(lv);
    st.curLevel = lv;

    // 永遠以「美化基準版（before）」重新計算，確保由 Lv3 降返 Lv1 或由 Lv0 升去 Lv2 絕唔會越疊越亂！
    const curSig = UI.ptsSig(CH.pts);
    const basePts = (CH.bz && CH.bz.after === curSig) ? CH.bz.before.map(p => ({ ...p })) : CH.pts.map(p => ({ ...p }));
    const baseEvs = UI.events(basePts);

    const opts = {
      key: CH.key,
      keyAt: UI.keyAt,
      B: I.B,
      beatQ: I.beatQ,
      strongQ: I.strongQ,
      strict: !!(document.getElementById('chStrict') && document.getElementById('chStrict').checked)
    };
    const res = runLevelBeautify(baseEvs, I.notes, lv, opts);

    const oldMap = new Map(basePts.map(p => [p.q.toFixed(3), p]));
    CH.pts = res.evs.map(e => {
      const o0 = oldMap.get(e.q0.toFixed(3));
      const same = o0 && o0.root === e.root && o0.suf === e.suf && o0.bass === e.bass;
      return same ? { ...o0 } : { q: e.q0, root: e.root, suf: e.suf, bass: e.bass, src: lv === 0 ? 'auto' : 'beau', vo: o0 && o0.root === e.root ? o0.vo : undefined };
    });
    CH.bz = { before: basePts, after: UI.ptsSig(CH.pts), log: res.log, level: lv };

    const colCb = document.getElementById('chColor');
    if (colCb) colCb.checked = LEVELS[lv].colorOn;
    CH.sel = null;
    const pop = document.getElementById('chPop');
    if (pop) pop.hidden = true;
    UI.render();
    renderBeautifyLog(res.log, lv);

    const msg = document.getElementById('bzMsg');
    if (msg) {
      msg.textContent = res.log.length
        ? `已套用【${LEVELS[lv].name}】，共調整 ${res.log.length} 處！撳「↔ 前後對比試聽」比較美化前後。`
        : `【${LEVELS[lv].name}】呢版已經最貼合目前級別（可試切換其他級別對比）。`;
    }
  }

  function renderBeautifyLog(log, lv) {
    const UI = window.ChordUI;
    const box = document.getElementById('bzLog');
    if (!box || !UI) return;
    if (!log || !log.length) { box.hidden = true; return; }
    const I = UI.info();
    const WHY_MAP = {
      pure: '簡化為純淨原位三和弦，去蕪存菁',
      ext: '加入柔和色彩延伸音（add9 / m7 / maj7）',
      sus: '屬和弦前半掛四（sus4）、後半解決',
      bass: '轉位低音級進，低音線更流暢',
      sec: '插入副屬和弦加強推進張力',
      dom: '加入屬七和弦強化回主和弦傾向',
      iiV: '插入相關 ii–V 走向，爵士流行感更濃',
      dim: '插入半音經過減七連接全音低音',
      bor: '借用小調 IVm6，增添溫柔抒情色彩',
      sub: '重複樂句換用代理和弦，避免單調',
      cliche: '半音下行 Line Cliché（低音半音遞降，華語經典）'
    };
    box.hidden = false;
    box.innerHTML = `<div class="muted">【${esc(LEVELS[lv].name)}】改動說明（共 ${log.length} 處，撳小節號碼試聽前後 2 小節）：</div>` +
      log.map(g => {
        const bar = Math.floor(g.q0 / I.B + EPS);
        const fromStr = (g.from || []).map(c => UI.cName({ ...c, q0: g.q0 })).join(' → ');
        const toStr = (g.to || []).map(c => UI.cName({ ...c, q0: g.q0 })).join(' → ');
        return `<div><span class="go" data-b="${bar}">第 ${bar + 1} 小節</span>：${esc(fromStr)} → <b>${esc(toStr)}</b>　<span class="muted">${esc(g.note || WHY_MAP[g.why] || g.why)}</span></div>`;
      }).join('');
    box.querySelectorAll('.go').forEach(el => {
      el.onclick = () => {
        const b = +el.dataset.b;
        const fromInp = document.getElementById('chFrom');
        if (fromInp) fromInp.value = b + 1;
        UI.playSpan(b * I.B, Math.min(UI.endQ(), (b + 2) * I.B));
      };
    });
  }

  function populatePhraseDropdown() {
    const sel = document.getElementById('bzPhraseSel');
    const UI = window.ChordUI;
    if (!sel || !UI || !UI.state || !UI.state.key) return;
    const mode = UI.state.key.mode === 'minor' ? 'minor' : 'major';
    const list = PHRASE_TEMPLATES.filter(t => t.mode === mode);
    const prev = sel.value;
    sel.innerHTML = list.map(t => `<option value="${t.id}">[${t.bars}小節] ${esc(t.zh)}</option>`).join('');
    if (prev && list.some(t => t.id === prev)) sel.value = prev;
  }

  function applySelectedPhraseTemplate() {
    const UI = window.ChordUI;
    const sel = document.getElementById('bzPhraseSel');
    if (!UI || !sel || !sel.value) return;
    const T = PHRASE_TEMPLATES.find(x => x.id === sel.value);
    if (!T) return;
    UI.prep();
    const CH = UI.state;
    const I = UI.info();
    const startBar = clamp((+(document.getElementById('bzPhraseBar')?.value) || 1) - 1, 0, Math.max(0, I.nb - 1));
    const qStart = startBar * I.B;
    const qEnd = Math.min(UI.endQ(), (startBar + T.bars) * I.B);

    const key = UI.keyAt(qStart);
    const off = T.mode === 'minor' ? mod(key.tonic - 9, 12) : mod(key.tonic, 12);
    const per = (I.B % 2 === 0 && !I.compound) ? 2 : 1;
    let list = T.s.split(/\s+/).filter(x => x && x !== '|').map(tok => window.Arranger.parseChord(tok)).filter(Boolean);
    if (per === 1) list = list.filter((_, i) => i % 2 === 0);
    const stepQ = I.B / per;

    // 保留此範圍之外原有和弦
    const keep = CH.pts.filter(p => p.q < qStart - EPS || p.q >= qEnd - EPS);
    let last = null;
    list.forEach((c, idx) => {
      const q = qStart + idx * stepQ;
      if (q >= qEnd - EPS) return;
      const cc = { q, root: mod(c.root + off, 12), suf: c.suf, bass: mod((c.bass ?? c.root) + off, 12), src: 'user' };
      if (last && last.root === cc.root && last.suf === cc.suf && last.bass === cc.bass) return;
      keep.push(cc);
      last = cc;
    });
    CH.pts = keep.sort((a, b) => a.q - b.q);
    UI.render();
    UI.playSpan(qStart, qEnd);
    const msg = document.getElementById('bzMsg');
    if (msg) msg.textContent = `🎼 已喺第 ${startBar + 1}–${Math.min(I.nb, startBar + T.bars)} 小節套用「${T.zh}」並開始試聽！`;
  }

  /* ==================== 7. 網格與彈出框診斷渲染 ==================== */
  function onGridRender() {
    const UI = window.ChordUI;
    if (!UI || !UI.state || !UI.state.ctx || !UI.info()) return;
    populatePhraseDropdown();
    const I = UI.info();
    const evs = UI.events();
    const barEl = document.getElementById('chDiagBar');
    if (!evs.length) {
      st.diagMap.clear();
      st.diagList = [];
      if (barEl) barEl.hidden = true;
      return;
    }

    const { map, list } = diagnoseAll(evs, UI.state.ctx, I.notes);

    // 喺網格對應格子加上診斷徽章
    const grid = document.getElementById('chGrid');
    if (grid) {
      grid.querySelectorAll('.chbeat').forEach(btn => {
        btn.classList.remove('has-diag', 'has-diag-err');
        const oldTag = btn.querySelector('.ch-diag-tag');
        if (oldTag) oldTag.remove();

        const q = +btn.dataset.q;
        const d = map.get(q.toFixed(3));
        if (d && d.issues.length) {
          btn.classList.add(d.severity === 'err' ? 'has-diag-err' : 'has-diag');
          const tag = document.createElement('span');
          tag.className = 'ch-diag-tag' + (d.severity === 'err' ? ' sev-err' : '');
          tag.textContent = '🔍 ' + d.issues[0].tag;
          tag.title = d.issues.map(x => '• ' + x.msg).join('\n');
          btn.appendChild(tag);
        }
      });
    }

    // 更新網格上方全曲診斷摘要列
    if (barEl) {
      barEl.hidden = false;
      const errN = list.filter(x => x.severity === 'err').length;
      const warnN = list.filter(x => x.severity === 'warn').length;
      if (!list.length) {
        barEl.className = 'ch-diag-bar clean';
        barEl.innerHTML = `<span class="ch-diag-pill">✓ 和弦體檢全通過</span><span>全曲 ${evs.length} 粒和弦零撞低音、零未解決離調、零懸空轉位，放心試聽！</span>`;
      } else {
        barEl.className = 'ch-diag-bar';
        barEl.innerHTML = `
          <span class="ch-diag-pill">🔍 發現 ${list.length} 處潛在怪聲${errN ? `（${errN} 處嚴重）` : ''}${warnN ? `（${warnN} 處微調）` : ''}</span>
          <span>點擊橙／紅框格子睇「點解聽落怪」同 3 個替換方案</span>
          <span style="flex:1"></span>
          <button type="button" class="btn" style="padding:3px 9px;font-size:12px" id="chDiagNext">🔍 睇下一個怪和弦</button>
          <button type="button" class="btn primary" style="padding:3px 10px;font-size:12px" id="chDiagFixAll">🔧 一鍵全部修復</button>
        `;
        const nextBtn = document.getElementById('chDiagNext');
        if (nextBtn) {
          nextBtn.onclick = () => {
            if (!st.diagList.length) return;
            const item = st.diagList[st.diagCursor % st.diagList.length];
            st.diagCursor++;
            UI.openPick(item.e.q0);
          };
        }
        const fixAllBtn = document.getElementById('chDiagFixAll');
        if (fixAllBtn) fixAllBtn.onclick = fixAllIssues;
      }
    }
  }

  function fixAllIssues() {
    const UI = window.ChordUI;
    if (!UI || !st.diagList.length) return;
    UI.prep();
    const I = UI.info();
    let fixedCount = 0;
    // 逐個問題從頭修到尾，每次用最新事件表評估
    for (let pass = 0; pass < 2; pass++) {
      const evs = UI.events();
      const { list } = diagnoseAll(evs, UI.state.ctx, I.notes);
      if (!list.length) break;
      for (const item of list) {
        const curEvs = UI.events();
        const idx = curEvs.findIndex(x => Math.abs(x.q0 - item.e.q0) < 1e-4);
        if (idx < 0) continue;
        const fixes = suggestSafeFixes(curEvs[idx], idx, curEvs, UI.state.ctx, I.notes);
        if (fixes.length && fixes[0].errCnt === 0) {
          UI.setAt(curEvs[idx].q0, fixes[0], 'beau');
          fixedCount++;
        }
      }
    }
    UI.render();
    const msg = document.getElementById('chMsg');
    if (msg) msg.textContent = `🔧 已一鍵修復 ${fixedCount} 處潛在怪聲和弦！撳 ▶ 試聽對比下。`;
  }

  function onPickOpen(q, popEl) {
    const UI = window.ChordUI;
    if (!UI || !popEl || !UI.state || !UI.state.ctx || !UI.info()) return;
    const I = UI.info();
    const evs = UI.events();
    const idx = evs.findIndex(x => Math.abs(x.q0 - q) < 1e-4);
    if (idx < 0) return;

    const e = evs[idx];
    const diag = diagnoseEvent(e, idx, evs, UI.state.ctx, I.notes);
    const fixes = suggestSafeFixes(e, idx, evs, UI.state.ctx, I.notes);

    const oldBox = document.getElementById('chPopDiagBox');
    if (oldBox) oldBox.remove();

    const box = document.createElement('div');
    box.id = 'chPopDiagBox';
    box.className = 'ch-pop-diag' + (diag.issues.length ? '' : ' ok');

    const headText = diag.issues.length
      ? `🔍 點解呢粒（${UI.cName(e)}）聽落可能怪？（${diag.issues.length} 項診斷）`
      : `✓ 呢粒（${UI.cName(e)}）診斷良好・亦可試試以下 3 個順耳替代`;

    const listHtml = diag.issues.length
      ? `<ul class="ch-pop-diag-list">${diag.issues.map(it => `<li><b>${esc(it.tag)}：</b>${esc(it.msg)}</li>`).join('')}</ul>`
      : `<div style="margin-bottom:5px">低音冇撞半音、重拍音吻合、轉位同離調解決正常。</div>`;

    const fixesHtml = fixes.length
      ? `<div style="font-weight:700;font-size:12px;margin-bottom:3px">✨ 3 個最穩陣順耳「一鍵替換」建議（先試聽再套用）：</div>
         <div class="ch-pop-fixes">
           ${fixes.map((fx, i) => `
             <div class="ch-pop-fix-row">
               <b>${esc(UI.cName({ ...fx, q0: e.q0 }))}</b>
               <small>${esc(fx.why)}</small>
               <button type="button" class="btn" data-fx-pv="${i}">▶ 試聽</button>
               <button type="button" class="btn primary" data-fx-use="${i}">✓ 替換</button>
             </div>
           `).join('')}
         </div>`
      : '';

    box.innerHTML = `<div class="ch-pop-diag-head"><span>${esc(headText)}</span></div>${listHtml}${fixesHtml}`;

    // 插入到彈出框頂部工具列之後，第一眼即見到
    const anchor = popEl.querySelector('.tools') || popEl.firstElementChild;
    if (anchor) anchor.insertAdjacentElement('afterend', box);
    else popEl.prepend(box);

    // 先試聽（臨時替換試聽前後 2 小節，唔破壞原資料）
    box.querySelectorAll('[data-fx-pv]').forEach(btn => {
      btn.onclick = () => {
        const fx = fixes[+btn.dataset.fxPv];
        if (!fx) return;
        const CH = UI.state;
        const backupPts = CH.pts.map(p => ({ ...p }));
        try {
          UI.setAt(e.q0, fx, 'user');
          const a = Math.max(0, Math.floor(e.q0 / I.B) * I.B - I.B);
          const b = Math.min(UI.endQ(), Math.floor(e.q0 / I.B + 1) * I.B + I.B);
          UI.playSpan(a, b);
        } finally {
          CH.pts = backupPts;
        }
      };
    });

    // 一鍵替換並刷新網格
    box.querySelectorAll('[data-fx-use]').forEach(btn => {
      btn.onclick = () => {
        const fx = fixes[+btn.dataset.fxUse];
        if (!fx) return;
        UI.setAt(e.q0, fx, 'user');
        UI.render();
        const a = Math.max(0, Math.floor(e.q0 / I.B) * I.B - I.B);
        const b = Math.min(UI.endQ(), Math.floor(e.q0 / I.B + 1) * I.B + I.B);
        UI.playSpan(a, b);
        UI.openPick(e.q0);
      };
    });
  }

  /* ==================== 8. 初始化與事件綁定 ==================== */
  function initUI() {
    installTemplatesUpgrade();
    if (st.uiInjected) return;
    st.uiInjected = true;

    const btns = document.getElementById('bzLevelBtns');
    if (btns) {
      btns.querySelectorAll('.bz2-lvl-btn').forEach(btn => {
        btn.onclick = () => applyBeautifyLevel(+btn.dataset.lv);
      });
    }
    const slider = document.getElementById('bzLevelSlider');
    if (slider) {
      slider.oninput = e => syncCheckboxesForLevel(+e.target.value);
      slider.onchange = e => applyBeautifyLevel(+e.target.value);
    }

    const advBtn = document.getElementById('bzAdvToggle');
    const advBox = document.getElementById('bzAdvOpts');
    if (advBtn && advBox) {
      advBtn.onclick = () => {
        advBox.hidden = !advBox.hidden;
        advBtn.textContent = advBox.hidden ? '⚙ 細項微調 ▾' : '⚙ 收起細項 ▴';
      };
    }

    const phBtn = document.getElementById('bzPhraseApply');
    if (phBtn) phBtn.onclick = applySelectedPhraseTemplate;

    syncCheckboxesForLevel(1);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUI);
  } else {
    initUI();
  }

  return {
    LEVELS,
    PHRASE_TEMPLATES,
    runLevelBeautify,
    applyBeautifyLevel,
    diagnoseEvent,
    diagnoseAll,
    suggestSafeFixes,
    fixAllIssues,
    onGridRender,
    onPickOpen
  };
})();
