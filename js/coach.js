/* ==================== v40 AI 鋼琴教練升級階段一 (js/coach.js) ====================
   獨立外掛模組，完全相容 v39 全部功能：
   1. 今日科學練琴課表引擎（10 / 15 / 30 分鐘）：
      - 讀取最近一份（或多份）Assess / ExamScorer / ExamReport 評測結果
      - 自動診斷 Top 3 最高回報弱點（錯音難段、左手過重、跑動唔均、停頓卡頓、速度未達標）
      - 排程由淺入深嘅「今日練琴任務清單」（熱身 → 專項攻克 → 倒推串連 → 整合驗收），附目標時間、練法原理與完成進度條
   2. 🎧 示範－模仿訓練模式（Listen & Echo，聽住彈＋睇住彈）：
      - 針對 2–4 小節難段：先以標準力度、樂句強弱與高亮跌落琴鍵示範播放（可選 70%–100% 及單／雙手）
      - 播完自動打 1 小節預備拍輪到你用電鋼琴 MIDI／電腦鍵盤／螢幕點擊／真琴咪高峰模仿重彈
      - 彈完即時對比「音準＋節奏＋強弱相似度」並亮出過關燈號（🟢／🟡／🔴）
   3. 🧱 倒推串連訓練法（Backward Chaining）＋ 🏆 3 連過關法（3-in-a-Row）＋ 階梯提速：
      - 長難段（4–8 小節）由最後 1 小節開始，每關必須連續 3 次達標（準確率 ≥ 90% 且零停頓）
      - 達標即自動向前擴展 1 小節（最後 1 → 最後 2 → … → 整段），整段 3 連過關再自動爬升速度階梯（60% → 75% → 90% → 100%）
      - 途中失手會友善提示重計 3 粒星連勝，培養真正穩定肌肉記憶
   4. 自動化單元測試（runUnitTests）：驗證課表排序、倒推小節展開序列、3 連過關與重設狀態機、示範模仿相似度判定
   ================================================================================== */
window.Coach = (() => {
  const EPS = 1e-4;
  const SPEED_LADDER = [0.60, 0.75, 0.90, 1.00];
  const PLAN_STORE_KEY = 'os.coach.plan.v1';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const isBlack = p => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
  const noteName = p => (typeof Core !== 'undefined' && typeof S !== 'undefined' && S && S.arr) ? Core.noteLabel(p, S.arr.key.fifths) : ('MIDI ' + p);
  const fmtBars = (a, b) => a === b ? `第 ${a} 小節` : `第 ${a}–${b} 小節`;
  const effQ = q => (typeof window.swingQ === 'function') ? window.swingQ(q) : q;

  const st = {
    uiBuilt: false,
    open: false,
    tab: 'plan',           // 'plan' | 'echo' | 'chain'
    budgetMin: 15,
    plan: null,            // { songTitle, dateStr, weaknesses:[], tasks:[] }
    activeTaskId: null,

    // MIDI & Mic 共用輸入
    midiAcc: null,
    midiBound: new WeakSet(),
    midiNames: [],
    micOn: false,
    micStream: null,
    micCtx: null,
    micAnalyser: null,
    micFreqBuf: null,
    micTimeBuf: null,
    micPrevE: new Float32Array(128),
    micHold: new Uint8Array(128),
    micCool: new Float64Array(128),
    micRaf: 0,

    // Listen & Echo 狀態
    echo: {
      barA: 1,
      barB: 4,
      hand: 'both',
      speed: 0.85,
      phase: 'idle',       // 'idle' | 'demo' | 'countin' | 'record'
      targets: [],
      played: [],
      rafId: 0,
      timers: [],
      phaseStartMs: 0,
      phaseDurSec: 0,
      q0: 0,
      spq: 0.6,
      lastResult: null,
      activeKeyGlow: new Map(), // pitch -> { color, until }
      keyRects: []
    },

    // Backward Chaining + 3-in-a-Row 狀態
    chain: {
      barA: 1,
      barB: 4,
      hand: 'both',
      stages: [],          // [[bB,bB], [bB-1,bB], ..., [bA,bB]]
      stageIdx: 0,
      speedIdx: 1,         // index into SPEED_LADDER (0=60%, 1=75%, 2=90%, 3=100%)
      streak: 0,           // 0..3
      mastered: false,
      phase: 'idle',       // 'idle' | 'countin' | 'record'
      targets: [],
      played: [],
      rafId: 0,
      timers: [],
      phaseStartMs: 0,
      phaseDurSec: 0,
      q0: 0,
      spq: 0.6,
      activeKeyGlow: new Map(),
      keyRects: []
    }
  };

  const $c = id => document.getElementById(id);

  /* ==================== 1. 樂譜擷取工具 ==================== */
  function getScoreCtx() {
    if (typeof S === 'undefined' || !S || !S.arr) return null;
    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    let rh = (V.rh || []).slice();
    let lh = (V.lh || []).slice();
    if (!rh.length && !lh.length && V.parts && V.parts.length) {
      const fp = V.parts.find(p => !p.hidden && !p.drum && p.notes && p.notes.length);
      if (fp) rh = fp.notes.slice();
    }
    return {
      title: S.title || '未命名',
      bpm: V.bpm || 100,
      B,
      totalBars,
      rh,
      lh,
      hasBothHands: rh.length > 0 && lh.length > 0
    };
  }

  function extractRangeNotes(ctx, barA, barB, hand) {
    if (!ctx) return [];
    const B = ctx.B || 4;
    const a = clamp(Math.round(barA || 1), 1, ctx.totalBars);
    const b = clamp(Math.round(barB || a), a, ctx.totalBars);
    const qMin = (a - 1) * B - EPS;
    const qMax = b * B - EPS;
    const wantRH = !hand || hand === 'both' || hand === 'rh';
    const wantLH = !hand || hand === 'both' || hand === 'lh';
    const out = [];
    if (window.GhostHands && GhostHands.ensureAllFingers) GhostHands.ensureAllFingers();
    const push = (list, hName) => {
      for (const n of (list || [])) {
        const q = n.s / 4, e = Math.max(q + 0.125, n.e / 4);
        if (q < qMin || q >= qMax) continue;
        const bar = clamp(Math.floor(q / B + EPS), 0, ctx.totalBars - 1);
        out.push({
          id: n.id,
          pitch: n.pitch,
          hand: hName,
          q,
          e,
          bar,
          vel: n.vel || (hName === 'RH' ? 84 : 62),
          finger: (n.finger >= 1 && n.finger <= 5) ? n.finger : null,
          grace: n.grace || null
        });
      }
    };
    if (wantRH) push(ctx.rh, 'RH');
    if (wantLH) push(ctx.lh, 'LH');
    out.sort((x, y) => x.q - y.q || x.pitch - y.pitch);
    return out;
  }

  // 若未做過評測，由樂譜本身密度找出最具挑戰性嘅 4 小節作起點
  function findDensestBars(ctx, spanLen) {
    if (!ctx) return [1, 4];
    const len = Math.min(ctx.totalBars, spanLen || 4);
    const B = ctx.B || 4;
    const counts = new Array(ctx.totalBars).fill(0);
    for (const n of ctx.rh.concat(ctx.lh)) {
      const b = clamp(Math.floor((n.s / 4) / B + EPS), 0, ctx.totalBars - 1);
      counts[b]++;
    }
    let bestA = 0, bestSum = -1;
    for (let a = 0; a <= ctx.totalBars - len; a++) {
      let s = 0;
      for (let k = 0; k < len; k++) s += counts[a + k];
      if (s > bestSum) { bestSum = s; bestA = a; }
    }
    return [bestA + 1, bestA + len];
  }

  /* ==================== 2. 弱點診斷 ＋ 今日科學練琴課表引擎 ==================== */
  function diagnoseTopWeaknesses(report, history, ctx) {
    const maxB = (ctx && ctx.totalBars) || (report && report.totalBars) || 8;
    const candidates = [];

    if (report) {
      const dims = report.dims || {};
      const m = report.metrics || {};
      const ex = report.exam || {};
      const tech = ex.tech || {};
      const arch = report.musicalArch || (window.ExamReport && ExamReport.analyzeMusicalArch && report.barScores ? null : null);
      const weaks = report.weakBars || [];

      // 找出最密集錯音連續段
      let weakA = 1, weakB = Math.min(maxB, 4);
      if (weaks.length) {
        const w0 = weaks[0].bar;
        weakA = clamp(w0 - 1, 1, maxB);
        weakB = clamp(w0 + 2, weakA, maxB);
      }

      // 1. 錯音／漏音難段（pitch_weak）
      if ((dims.pitch ?? 100) < 92 || (m.wrong || 0) + (m.miss || 0) >= 2) {
        const roi = clamp((100 - (dims.pitch ?? 80)) * 1.25 + ((m.wrong || 0) + (m.miss || 0)) * 2.2, 10, 100);
        const rhSum = weaks.slice(0, 3).reduce((s, w) => s + (w.rhErr || 0), 0);
        const lhSum = weaks.slice(0, 3).reduce((s, w) => s + (w.lhErr || 0), 0);
        const recHand = (rhSum > lhSum * 1.5 && rhSum > 0) ? 'rh' : (lhSum > rhSum * 1.5 && lhSum > 0) ? 'lh' : 'both';
        candidates.push({
          kind: 'pitch_weak',
          roi: Math.round(roi),
          label: `錯音難段（${fmtBars(weakA, weakB)}）`,
          barA: weakA,
          barB: weakB,
          hand: recHand,
          speed: (dims.pitch ?? 80) < 70 ? 0.70 : 0.80,
          detail: `音準 ${dims.pitch ?? '—'} 分（錯 ${m.wrong || 0}・漏 ${m.miss || 0}），集中於 ${fmtBars(weakA, weakB)}。`
        });
      }

      // 2. 左手過重失衡（lh_heavy）
      const heavyBars = (arch && arch.heavyLhBars && arch.heavyLhBars.length) ? arch.heavyLhBars : [];
      if ((tech.voicing && tech.voicing.available && tech.voicing.score < 78) || heavyBars.length >= 1) {
        const vSc = tech.voicing && tech.voicing.available ? tech.voicing.score : 62;
        const a = heavyBars.length ? heavyBars[0] : weakA;
        const b = clamp(a + 3, a, maxB);
        candidates.push({
          kind: 'lh_heavy',
          roi: Math.round(clamp((95 - vSc) * 1.15 + heavyBars.length * 4, 15, 96)),
          label: `左手伴奏過重（${fmtBars(a, b)}）`,
          barA: a,
          barB: b,
          hand: 'both',
          speed: 0.85,
          detail: `聲部平衡 ${vSc} 分，左手伴奏壓過右手歌唱線，需透過示範模仿練出「右唱左輕」。`
        });
      }

      // 3. 快速跑動唔均（evenness_weak）
      if (arch && arch.evenness && arch.evenness.available && arch.evenness.score < 84) {
        const [a, b] = arch.evenness.worstRunBars || [weakA, weakB];
        candidates.push({
          kind: 'evenness_weak',
          roi: Math.round(clamp((95 - arch.evenness.score) * 1.12, 15, 92)),
          label: `快速跑動唔均（${fmtBars(a, b)}）`,
          barA: a,
          barB: clamp(Math.max(b, a + 1), a, maxB),
          hand: 'rh',
          speed: 0.75,
          detail: `快速音群顆粒均勻度 ${arch.evenness.score} 分，建議先降速模仿聽清每粒平均時值再階梯提速。`
        });
      }

      // 4. 中途停頓卡頓（stall_weak）
      if ((m.stallCount || 0) >= 1 || (dims.completeness ?? 100) < 85 || (dims.fluency ?? 100) < 82) {
        const stalledBars = (report.barScores || []).filter(b => b.stalls > 0 || b.retries > 1).map(b => b.bar);
        const a = stalledBars.length ? clamp(stalledBars[0] - 2, 1, maxB) : clamp(weakA, 1, maxB);
        const b = stalledBars.length ? clamp(stalledBars[stalledBars.length - 1] + 1, a + 2, maxB) : clamp(a + 4, a, maxB);
        const roi = clamp((m.stallCount || 0) * 14 + (95 - (dims.fluency ?? 80)) * 0.9, 18, 98);
        candidates.push({
          kind: 'stall_weak',
          roi: Math.round(roi),
          label: `中途卡頓斷氣（${fmtBars(a, Math.min(maxB, Math.max(a + 3, b)))}）`,
          barA: a,
          barB: Math.min(maxB, Math.max(a + 3, Math.min(a + 7, b))),
          hand: 'both',
          speed: 0.75,
          detail: `出現 ${m.stallCount || 0} 次明顯卡頓（流暢 ${dims.fluency ?? '—'} 分），最適合用「倒推串連＋3 連過關」由尾段向前打通！`
        });
      }

      // 4b. 雙手落鍵唔齊（sync_weak）
      if (tech.handSync && tech.handSync.available && tech.handSync.score < 80) {
        candidates.push({
          kind: 'sync_weak',
          roi: Math.round(clamp((95 - tech.handSync.score) * 1.1, 15, 90)),
          label: `雙手落鍵唔齊（±${tech.handSync.medSpreadMs || 35}ms）`,
          barA: weakA, barB: clamp(weakA + 3, weakA, maxB), hand: 'both', speed: 0.75,
          detail: `雙手合奏平均落鍵相差 ±${tech.handSync.medSpreadMs || 35}ms，建議用「🤝 雙手齊整指針特訓」壓入 ±25ms 綠區。`
        });
      }

      // 4c. 換和弦踏板疊濁（pedal_weak）
      if (tech.pedal && tech.pedal.available && tech.pedal.blurredBars && tech.pedal.blurredBars.length >= 1) {
        const pa = tech.pedal.blurredBars[0];
        const pb = clamp(pa + 3, pa, maxB);
        candidates.push({
          kind: 'pedal_weak',
          roi: Math.round(clamp((95 - tech.pedal.score) * 1.15 + tech.pedal.blurredBars.length * 4, 18, 95)),
          label: `換和弦踏板疊濁（${fmtBars(pa, pb)}）`,
          barA: pa, barB: pb, hand: 'both', speed: 0.80,
          detail: `第 ${tech.pedal.blurredBars.slice(0, 4).join('、')} 小節跨和弦未鬆踏板，建議用「🦶 切分踏板視覺燈特訓」練成反射動作。`
        });
      }

      // 4d. 樂句弧線／句尾收細偏平（arch_weak）
      if (arch && ((arch.tapering && arch.tapering.available && arch.tapering.score < 78) || (arch.climax && arch.climax.available && arch.climax.score < 78))) {
        const ca = (arch.climax && arch.climax.climaxBars) ? arch.climax.climaxBars[0] : weakA;
        const cb = (arch.climax && arch.climax.climaxBars) ? arch.climax.climaxBars[1] : clamp(ca + 3, ca, maxB);
        candidates.push({
          kind: 'arch_weak',
          roi: 76,
          label: `樂句動態弧線偏平（${fmtBars(ca, cb)}）`,
          barA: ca, barB: cb, hand: 'both', speed: 0.85,
          detail: '樂句高潮反差或句尾收細未夠分明，建議用「🌬️ 樂句動態弧線跟彈特訓」邊睇波浪線邊練強弱。'
        });
      }

      // 5. 速度未達原速（speed_weak）
      if ((report.speed || 1) < 0.88) {
        const spdPct = Math.round((report.speed || 1) * 100);
        const a = clamp(weakA, 1, maxB);
        const b = clamp(a + 5, a, maxB);
        candidates.push({
          kind: 'speed_weak',
          roi: Math.round(clamp((0.95 - (report.speed || 0.7)) * 165, 20, 94)),
          label: `速度未達原速（目前 ${spdPct}%）`,
          barA: a,
          barB: b,
          hand: 'both',
          speed: Math.min(0.90, Math.max(0.60, Math.round(((report.speed || 0.7) + 0.1) * 20) / 20)),
          detail: `目前練琴速度 ${spdPct}% 觸發考級／比賽速度扣分，透過「3 連過關階梯提速（60%→75%→90%→100%）」穩步推上原速。`
        });
      }
    }

    // 結合歷史紀錄查看係咪有「長期重複弱點」加權
    if (Array.isArray(history) && history.length >= 2 && ctx) {
      const sameSong = history.filter(h => h.title === ctx.title).slice(-4);
      if (sameSong.length >= 2) {
        const avgRhy = mean(sameSong.map(h => (h.dims && h.dims.rhythm) || 80));
        if (avgRhy < 78 && !candidates.some(c => c.kind === 'stall_weak')) {
          const [a, b] = findDensestBars(ctx, 4);
          candidates.push({
            kind: 'stall_weak',
            roi: Math.round(clamp((90 - avgRhy) * 1.1, 20, 82)),
            label: `歷史節奏偏飄（${fmtBars(a, b)}）`,
            barA: a, barB: b, hand: 'both', speed: 0.75,
            detail: `最近 ${sameSong.length} 次評測平均節奏僅 ${Math.round(avgRhy)} 分，建議加強穩定脈動與 3 連過關訓練。`
          });
        }
      }
    }

    // 若完全冇報告或演奏近滿分，按目前樂譜密度自動挑出精修目標
    if (!candidates.length) {
      const [dA, dB] = findDensestBars(ctx, Math.min(4, maxB));
      const [cA, cB] = findDensestBars(ctx, Math.min(6, maxB));
      candidates.push(
        {
          kind: 'pitch_weak',
          roi: 72,
          label: `核心高密度段精修（${fmtBars(dA, dB)}）`,
          barA: dA, barB: dB, hand: 'both', speed: 0.85,
          detail: report ? '今次評測整體表現非常優秀！針對全曲音符最密集段落做音色與歌唱性打磨。' : '尚未有評測報告：已自動分析樂譜密度，鎖定最值得先練嘅核心段落。'
        },
        {
          kind: 'stall_weak',
          roi: 60,
          label: `樂句無縫串連（${fmtBars(cA, cB)}）`,
          barA: cA, barB: cB, hand: 'both', speed: 0.75,
          detail: '透過倒推串連與 3 連過關法，確保樂句銜接零停頓。'
        }
      );
    }

    candidates.sort((a, b) => b.roi - a.roi);
    return candidates.slice(0, 3);
  }

  function buildDailyPlan(budgetMin, weaknesses, ctx) {
    const totalMin = [10, 15, 30].includes(+budgetMin) ? +budgetMin : 15;
    const maxB = (ctx && ctx.totalBars) || 8;
    const top1 = weaknesses[0] || { kind: 'pitch_weak', barA: 1, barB: Math.min(4, maxB), hand: 'both', speed: 0.80, label: '重點段落' };
    const top2 = weaknesses[1] || top1;
    const hasBoth = ctx ? ctx.hasBothHands : true;

    // 時間比例分配（確保總和精準等於 10 / 15 / 30 分鐘！）
    const split = totalMin === 10 ? [2, 3, 3, 2] : totalMin === 15 ? [3, 4, 5, 3] : [5, 8, 11, 6];

    // 任務 1：熱身與手感喚醒
    const warmHand = (top1.kind === 'lh_heavy' || top2.kind === 'lh_heavy') && hasBoth ? 'lh' : (hasBoth ? 'rh' : 'both');
    const warmB = clamp(top1.barA + 1, top1.barA, maxB);
    const tWarm = {
      id: 'task_warmup',
      order: 1,
      phase: 'warmup',
      phaseLabel: '① 熱身啟動',
      minutes: split[0],
      title: warmHand === 'lh'
        ? `左手輕觸音色熱身（${fmtBars(top1.barA, warmB)}）`
        : `慢速聽覺與指尖熱身（${fmtBars(top1.barA, warmB)}）`,
      barA: top1.barA,
      barB: warmB,
      hand: warmHand,
      speed: 0.75,
      tool: 'echo',
      why: warmHand === 'lh'
        ? '先用 2–3 分鐘將左手觸鍵壓輕至 p/mp，建立「伴奏不喧賓奪主」嘅手腕放鬆記憶，之後合手會立竿見影。'
        : '先聽一次標準示範再慢速輕彈 2 小節，讓耳朵與手指同步進入音準與拍點狀態，避免冷手直接硬衝。',
      progress: 0,
      done: false
    };

    // 任務 2：專項攻克（若命中五大專項弱點，直連 v41 對應實時特訓儀表；否則走 Listen & Echo 示範模仿）
    const DRILL_MAP = {
      lh_heavy:      { drillId: 'voicing', icon: '⚖️', label: 'Voicing 聲部平衡儀表特訓' },
      evenness_weak: { drillId: 'rhythm',  icon: '⚡', label: '附點節奏變體三關特訓' },
      sync_weak:     { drillId: 'sync',    icon: '🤝', label: '雙手齊整 ±25ms 指針特訓' },
      pedal_weak:    { drillId: 'pedal',   icon: '🦶', label: '切分踏板視覺燈特訓' },
      arch_weak:     { drillId: 'arch',    icon: '🌬️', label: '樂句動態弧線跟彈特訓' }
    };
    const specMatch = DRILL_MAP[top1.kind] || DRILL_MAP[top2.kind] || null;
    const echoSrc = (specMatch && DRILL_MAP[top1.kind]) ? top1 : (specMatch ? top2 : top1);
    const echoA = echoSrc.barA;
    const echoB = clamp(Math.min(echoSrc.barB, echoA + 3), echoA, maxB);
    const tEcho = specMatch ? {
      id: 'task_echo',
      order: 2,
      phase: 'drill',
      phaseLabel: `② 專項特訓（${specMatch.icon} 即時儀表）`,
      minutes: split[1],
      title: `${specMatch.icon} ${specMatch.label}：${fmtBars(echoA, echoB)}`,
      barA: echoA,
      barB: echoB,
      hand: echoSrc.hand || 'both',
      speed: clamp(echoSrc.speed || 0.80, 0.60, 1.00),
      tool: 'drill',
      drillId: specMatch.drillId,
      why: `針對診斷弱點「${echoSrc.label}」：直接進入專屬實時可視化特訓館對症下藥，即時睇住儀表糾正肌肉發力！`,
      progress: 0,
      done: false
    } : {
      id: 'task_echo',
      order: 2,
      phase: 'drill',
      phaseLabel: '② 專項攻克（示範模仿）',
      minutes: split[1],
      title: `🎧 Listen & Echo 精準模仿：${fmtBars(echoA, echoB)}`,
      barA: echoA,
      barB: echoB,
      hand: top1.hand || 'both',
      speed: clamp(top1.speed || 0.80, 0.70, 1.00),
      tool: 'echo',
      why: `針對首要弱點「${top1.label}」：先聽睇示範嘅強弱起伏與落鍵位置，再於 1 小節預備拍後即時模仿，用聽覺直接糾正壞習慣。`,
      progress: 0,
      done: false
    };

    // 任務 3：倒推串連 ＋ 3 連過關階梯（Backward Chaining）
    const chainSrc = weaknesses.find(w => w.kind === 'stall_weak' || w.kind === 'speed_weak') || top2;
    const chainA = clamp(chainSrc.barA, 1, maxB);
    const chainB = clamp(Math.max(chainSrc.barB, chainA + 3), chainA, Math.min(maxB, chainA + 7));
    const startSpdIdx = (chainSrc.speed || 0.75) <= 0.65 ? 0 : (chainSrc.speed || 0.75) <= 0.80 ? 1 : 2;
    const tChain = {
      id: 'task_chain',
      order: 3,
      phase: 'chain',
      phaseLabel: '③ 倒推串連（3 連過關）',
      minutes: split[2],
      title: `🧱 倒推串連＋3 連過關：${fmtBars(chainA, chainB)}`,
      barA: chainA,
      barB: chainB,
      hand: chainSrc.hand || 'both',
      speed: SPEED_LADDER[startSpdIdx],
      speedIdx: startSpdIdx,
      tool: 'chain',
      why: `由最尾 1 小節（第 ${chainB} 小節）練起，必須連續 3 次準確率 ≥ 90% 且零停頓先向前加長 1 小節並爬升速度階梯，徹底醫好「頭順尾卡」。`,
      progress: 0,
      done: false
    };

    // 任務 4：整合驗收（跳去陪練模式測全段）
    const checkA = Math.min(echoA, chainA);
    const checkB = clamp(Math.max(echoB, chainB) + 2, checkA, maxB);
    const tCheck = {
      id: 'task_check',
      order: 4,
      phase: 'check',
      phaseLabel: '④ 串連驗收',
      minutes: split[3],
      title: `🏁 陪練實戰驗收：${fmtBars(checkA, checkB)}（原速／跟拍）`,
      barA: checkA,
      barB: checkB,
      hand: 'both',
      speed: 1.0,
      tool: 'practice',
      why: '將剛才拆解練熟嘅段落放回前後樂句，以跟拍陪練完整跑一次並產出新一份評測報告，即場驗證分數進步！',
      progress: 0,
      done: false
    };

    return {
      songTitle: (ctx && ctx.title) || '未命名',
      budgetMin: totalMin,
      dateStr: new Date().toISOString().slice(0, 10),
      weaknesses,
      tasks: [tWarm, tEcho, tChain, tCheck]
    };
  }

  /* ==================== 3. 倒推串連展開序列 & 3 連過關狀態機（純函數，可單測） ==================== */
  function buildBackwardChainStages(barA, barB) {
    const a = Math.max(1, Math.round(barA || 1));
    const b = Math.max(a, Math.round(barB || a));
    const stages = [];
    for (let s = b; s >= a; s--) {
      stages.push([s, b]);
    }
    return stages;
  }

  /**
   * 3 連過關狀態機：
   * state = { stages, stageIdx, speedIdx, streak, mastered }
   * attempt = { accuracyPct, stalls }
   * 規則：單次達標條件為 accuracyPct >= 90 且 stalls === 0。
   * - 達標：streak + 1；若 streak === 3：
   *     - 若仲有更早嘅倒推階段：stageIdx++、streak = 0（展開前一小節！）
   *     - 否則（已達整段）：若 speedIdx < SPEED_LADDER.length - 1 -> speedIdx++、streak = 0（階梯提速！）
   *     - 否則（已 100% 整段 3 連過關）：mastered = true！
   * - 失手：streak 重設為 0，友善提示再接再厲。
   */
  function advanceThreeInARow(curState, attempt) {
    const next = {
      stages: curState.stages.slice(),
      stageIdx: curState.stageIdx,
      speedIdx: curState.speedIdx,
      streak: curState.streak,
      mastered: !!curState.mastered
    };
    const acc = attempt && typeof attempt.accuracyPct === 'number' ? attempt.accuracyPct : 0;
    const stalls = attempt && typeof attempt.stalls === 'number' ? attempt.stalls : 0;
    const passed = acc >= 90 && stalls === 0;

    if (!passed) {
      const hadStreak = next.streak;
      next.streak = 0;
      const reason = stalls > 0 ? `出現 ${stalls} 次停頓` : `準確率 ${Math.round(acc)}%（需 ≥ 90%）`;
      return {
        state: next,
        outcome: 'reset',
        passed: false,
        message: hadStreak > 0
          ? `差少少（${reason}），連勝由 ${hadStreak} 歸零——放鬆手腕，再嚟一次即刻搵返手感！`
          : `今次未達標（${reason}），慢慢嚟，對準拍子再試一次！`
      };
    }

    next.streak++;
    if (next.streak < 3) {
      return {
        state: next,
        outcome: 'streak',
        passed: true,
        message: `⭐ 達標！（${next.streak} / 3 連勝 · 準確率 ${Math.round(acc)}% 零停頓），保持手感再彈多 ${3 - next.streak} 次就過關！`
      };
    }

    // 達成 3 連過關！
    if (next.stageIdx < next.stages.length - 1) {
      next.stageIdx++;
      next.streak = 0;
      const [na, nb] = next.stages[next.stageIdx];
      return {
        state: next,
        outcome: 'stage_up',
        passed: true,
        message: `🎉 3 連過關！倒推串連自動向前加長至【${fmtBars(na, nb)}】（速度 ${Math.round(SPEED_LADDER[next.speedIdx] * 100)}%）！`
      };
    }

    if (next.speedIdx < SPEED_LADDER.length - 1) {
      next.speedIdx++;
      next.streak = 0;
      return {
        state: next,
        outcome: 'speed_up',
        passed: true,
        message: `🚀 整段 3 連過關！速度階梯自動升級至 ${Math.round(SPEED_LADDER[next.speedIdx] * 100)}%！`
      };
    }

    next.mastered = true;
    return {
      state: next,
      outcome: 'mastered',
      passed: true,
      message: `🏆 100% 原速整段 3 連過關！呢段難點已經徹底攻克入肌肉記憶！`
    };
  }

  /* ==================== 4. 示範－模仿相似度評分引擎（音準＋節奏＋強弱＋停頓） ==================== */
  function evaluateEchoAttempt(targets, played, opts = {}) {
    const spq = opts.spq || 0.6;
    const q0 = targets.length ? targets[0].q : 0;
    const pool = (played || []).map(p => ({ ...p, used: false }));
    const octTol = !!opts.octTol;

    let hit = 0, wrong = 0, miss = 0;
    const dtAbsList = [];
    const matchedPairs = [];

    for (const tn of targets) {
      const expSec = (effQ(tn.q) - effQ(q0)) * spq;
      const winSec = Math.max(0.28, spq * 0.72);
      let best = null, bd = Infinity;
      for (const pn of pool) {
        if (pn.used) continue;
        const dt = pn.relSec - expSec;
        if (Math.abs(dt) > winSec) continue;
        const pMatch = pn.pitch === tn.pitch || (octTol && ((pn.pitch - tn.pitch) % 12 === 0));
        if (pMatch && Math.abs(dt) < bd) {
          best = pn;
          bd = Math.abs(dt);
        }
      }
      if (best) {
        best.used = true;
        hit++;
        dtAbsList.push(bd * 1000);
        matchedPairs.push({ tn, pn: best });
      } else {
        miss++;
      }
    }
    const extra = pool.filter(p => !p.used).length;
    wrong = extra;

    // 1. 音準相似度
    const recall = targets.length ? hit / targets.length : 0;
    const prec = (hit + extra) > 0 ? hit / (hit + extra * 0.8) : 0;
    const pitchSim = (recall + prec) > 0 ? Math.round(clamp((2 * recall * prec) / (recall + prec) * 100, 0, 100)) : 0;

    // 2. 節奏相似度（平均時間誤差＋停頓檢測）
    let stalls = 0;
    const sortedM = matchedPairs.slice().sort((a, b) => a.tn.q - b.tn.q);
    for (let i = 1; i < sortedM.length; i++) {
      const dq = effQ(sortedM[i].tn.q) - effQ(sortedM[i - 1].tn.q);
      if (dq < 0.1) continue;
      const expDt = dq * spq;
      const actDt = sortedM[i].pn.relSec - sortedM[i - 1].pn.relSec;
      if (actDt > Math.max(1.25, expDt * 2.25) && (actDt - expDt) > 0.85) stalls++;
    }
    const avgDtMs = dtAbsList.length ? mean(dtAbsList) : 350;
    const rhythmSim = hit > 0
      ? Math.round(clamp(100 - Math.max(0, avgDtMs - 38) * 0.32 - stalls * 15, 15, 100))
      : 0;

    // 3. 強弱相似度（對比目標與實際力度曲線；無力度鍵盤自動優雅降級）
    const realVelPairs = matchedPairs.filter(x => x.pn.vel != null && x.pn.vel > 0 && x.pn.source !== 'kb' && x.pn.source !== 'screen');
    const vels = realVelPairs.map(x => x.pn.vel <= 1.05 ? x.pn.vel * 127 : x.pn.vel);
    const velSpread = vels.length >= 3 ? (Math.max(...vels) - Math.min(...vels)) : 0;
    let dynAvailable = realVelPairs.length >= 3 && velSpread >= 2.0;
    let dynSim = null;

    if (dynAvailable) {
      const diffs = realVelPairs.map(x => {
        const pv = x.pn.vel <= 1.05 ? x.pn.vel * 127 : x.pn.vel;
        const tv = x.tn.vel || (x.tn.hand === 'RH' ? 84 : 62);
        return Math.abs(pv - tv);
      });
      dynSim = Math.round(clamp(100 - Math.max(0, mean(diffs) - 8) * 1.45, 25, 100));
    }

    const overall = dynAvailable
      ? Math.round(pitchSim * 0.48 + rhythmSim * 0.34 + dynSim * 0.18)
      : Math.round(pitchSim * 0.58 + rhythmSim * 0.42);

    const lamp = (overall >= 85 && pitchSim >= 85 && stalls === 0)
      ? 'pass'
      : (overall >= 68 && pitchSim >= 70) ? 'near' : 'fail';

    return {
      pitchSim,
      rhythmSim,
      dynSim,
      dynAvailable,
      overall,
      hit,
      total: targets.length,
      miss,
      extra,
      stalls,
      avgDtMs: Math.round(avgDtMs),
      lamp
    };
  }

  /* ==================== 5. 互動 Canvas 繪圖（跌落音符＋力度包絡線＋發光琴鍵） ==================== */
  function drawCoachCanvas(canvas, sub, curRelSec, modeLabel) {
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(320, canvas.clientWidth || 760);
    const H = 230;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 深邃背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070f1a');
    bg.addColorStop(1, '#0b1726');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const targets = sub.targets || [];
    let loP = 48, hiP = 84;
    if (targets.length) {
      const ps = targets.flatMap(t => [t.pitch, ...((t.grace || []).map(g => g.pitch).filter(p => p != null))]);
      loP = Math.max(21, Math.floor((Math.min(...ps) - 4) / 12) * 12);
      hiP = Math.min(108, Math.ceil((Math.max(...ps) + 5) / 12) * 12);
      if (hiP - loP < 24) { loP = Math.max(21, loP - 6); hiP = Math.min(108, loP + 36); }
    }

    const ghOn = !!(window.GhostHands && GhostHands.enabled);
    const kbH = ghOn ? 86 : 56;
    const kbY = H - kbH;
    const rollH = kbY - 8;
    const visSec = 2.4;
    const pxPerSec = rollH / visSec;

    // 建構琴鍵版面
    const whites = [];
    for (let p = loP; p <= hiP; p++) if (!isBlack(p)) whites.push(p);
    const kw = W / Math.max(1, whites.length);
    const bw = kw * 0.62;
    const bh = kbH * 0.60;
    const kMap = new Map();
    const kRects = [];
    whites.forEach((p, i) => {
      const r = { pitch: p, isBlack: false, x: i * kw, y: kbY, w: kw, h: kbH };
      kMap.set(p, r); kRects.push(r);
    });
    for (let p = loP; p <= hiP; p++) {
      if (!isBlack(p)) continue;
      const lw = kMap.get(p - 1);
      if (!lw) continue;
      const r = { pitch: p, isBlack: true, x: lw.x + kw - bw * 0.5, y: kbY, w: bw, h: bh };
      kMap.set(p, r); kRects.push(r);
    }
    sub.keyRects = kRects;

    // 淡背景八度線
    for (const kr of kRects) {
      if (!kr.isBlack && kr.pitch % 12 === 0) {
        ctx.strokeStyle = 'rgba(148,163,184,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(kr.x, 0); ctx.lineTo(kr.x, kbY); ctx.stroke();
      }
    }

    // 畫出跌落音符塊（寬度／亮度反映力度強弱！）
    const nowMs = performance.now();
    const hitHighlight = new Map();
    const q0 = sub.q0 || 0;
    const spq = sub.spq || 0.6;

    for (const tn of targets) {
      const tStart = (effQ(tn.q) - effQ(q0)) * spq;
      const tEnd = (effQ(tn.e) - effQ(q0)) * spq;
      if (tEnd < curRelSec - 0.15 || tStart > curRelSec + visSec + 0.1) continue;
      const kr = kMap.get(tn.pitch);
      if (!kr) continue;
      const yBot = kbY - (tStart - curRelSec) * pxPerSec;
      const yTop = kbY - (tEnd - curRelSec) * pxPerSec;
      const bhBlock = Math.max(8, yBot - yTop);
      const isNow = curRelSec >= tStart && curRelSec <= tEnd;
      const isLH = tn.hand === 'LH';
      const velAlpha = clamp((tn.vel || 76) / 115, 0.45, 1.0);
      const col = isLH ? '#a78bfa' : '#38bdf8';
      if (isNow) hitHighlight.set(tn.pitch, isLH ? '#c084fc' : '#2dd4bf');

      ctx.save();
      ctx.globalAlpha = isNow ? 1.0 : velAlpha;
      ctx.fillStyle = isNow ? '#5eead4' : col;
      ctx.fillRect(kr.x + 1, yTop, Math.max(3, kr.w - 2), bhBlock);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = isNow ? 1.5 : 0.7;
      ctx.strokeRect(kr.x + 1, yTop, Math.max(3, kr.w - 2), bhBlock);
      ctx.restore();
    }

    // 右上角疊加「樂句強弱包絡線小預覽」
    if (targets.length >= 2) {
      const envW = Math.min(200, W * 0.28), envH = 38;
      const ex = W - envW - 10, ey = 8;
      ctx.fillStyle = 'rgba(10,18,28,0.78)';
      ctx.strokeStyle = 'rgba(56,189,248,0.32)';
      ctx.lineWidth = 1;
      ctx.fillRect(ex, ey, envW, envH);
      ctx.strokeRect(ex, ey, envW, envH);
      const totSec = Math.max(0.5, sub.phaseDurSec || 4);
      ctx.beginPath();
      targets.forEach((tn, idx) => {
        const px = ex + 4 + clamp(((tn.q - q0) * spq) / totSec, 0, 1) * (envW - 8);
        const py = ey + envH - 4 - clamp((tn.vel || 75) / 127, 0.1, 1) * (envH - 10);
        idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      // 當前進度紅線
      const progX = ex + 4 + clamp(curRelSec / totSec, 0, 1) * (envW - 8);
      ctx.strokeStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(progX, ey + 2); ctx.lineTo(progX, ey + envH - 2); ctx.stroke();
    }

    // 底部判定線
    ctx.fillStyle = sub.phase === 'record' ? '#34d399' : sub.phase === 'countin' ? '#fbbf24' : '#38bdf8';
    ctx.fillRect(0, kbY - 3, W, 3);

    // 疊加用戶即時按鍵光暈
    for (const [p, g] of sub.activeKeyGlow.entries()) {
      if (g.until > nowMs) hitHighlight.set(p, g.color);
      else sub.activeKeyGlow.delete(p);
    }

    // 繪製底部鋼琴白鍵與黑鍵
    for (const kr of kRects) {
      if (kr.isBlack) continue;
      const hl = hitHighlight.get(kr.pitch);
      ctx.fillStyle = hl || '#f1f5f9';
      ctx.fillRect(kr.x + 0.5, kr.y + 1, Math.max(1, kr.w - 1), kr.h - 1);
      if (kr.pitch % 12 === 0 && kr.w >= 12) {
        ctx.fillStyle = hl ? '#04241b' : '#475569';
        ctx.font = '700 9.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText('C' + (Math.floor(kr.pitch / 12) - 1), kr.x + kr.w * 0.5, kr.y + kr.h - 3);
      }
    }
    for (const kr of kRects) {
      if (!kr.isBlack) continue;
      const hl = hitHighlight.get(kr.pitch);
      ctx.fillStyle = hl || '#111827';
      ctx.fillRect(kr.x, kr.y + 1, kr.w, kr.h);
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(kr.x, kr.y + 1, kr.w, kr.h);
    }

    // v72 疊加半透明俯視導引雙手＋琴鍵 1–5 指法（於示範播放、倒數與待機預覽均清晰可見！）
    if (ghOn && window.GhostHands && GhostHands.drawOnCoachCanvas) {
      const qCurCoach = q0 + Math.max(0, curRelSec) / Math.max(0.05, spq);
      GhostHands.drawOnCoachCanvas(ctx, targets, qCurCoach, kMap, kbY, kbH, W, H, canvas.id || 'coach');
    }

    // 左上角模式狀態小水印
    if (modeLabel) {
      ctx.fillStyle = 'rgba(10,18,28,0.75)';
      ctx.fillRect(10, 8, Math.min(260, ctx.measureText(modeLabel).width + 26), 24);
      ctx.fillStyle = '#e2f8f2';
      ctx.font = '700 12px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(modeLabel, 18, 20);
    }
  }

  /* ==================== 6. 統一停機、音頻預備拍、MIDI／鍵盤／咪輸入 ==================== */
  function clearSubTimers(sub) {
    if (sub.rafId) { cancelAnimationFrame(sub.rafId); sub.rafId = 0; }
    for (const id of (sub.timers || [])) clearTimeout(id);
    sub.timers = [];
    sub.phase = 'idle';
  }

  function stopAllCoachAudio() {
    clearSubTimers(st.echo);
    clearSubTimers(st.chain);
    if (window.CoachDrills && CoachDrills.stopDrill) CoachDrills.stopDrill();
    if (typeof sampler !== 'undefined' && sampler) {
      try { sampler.releaseAll(); } catch (e) {}
    }
    updateEchoControls();
    updateChainControls();
  }

  function playClick(high) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!window._coClickCtx) window._coClickCtx = new AC();
      const ctx = window._coClickCtx;
      if (ctx.state === 'suspended') ctx.resume();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = high ? 1180 : 820;
      g.gain.setValueAtTime(0.18, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.065);
    } catch (e) {}
  }

  function receiveNoteInput(pitch, velocity, source) {
    if (!st.open) return;
    if (st.tab === 'drills') {
      if (window.CoachDrills && CoachDrills.onNoteInput) CoachDrills.onNoteInput(pitch, velocity, source);
      return;
    }
    const now = performance.now();
    const sub = st.tab === 'echo' ? st.echo : (st.tab === 'chain' ? st.chain : null);
    if (!sub) return;

    sub.activeKeyGlow.set(pitch, { color: '#facc15', until: now + 380 });
    if (sub.phase === 'record') {
      const relSec = Math.max(0, (now - sub.phaseStartMs) / 1000);
      sub.played.push({ pitch, vel: velocity || 0.78, relSec, source: source || 'midi' });
      // 即時綠／紅按鍵反饋
      const expWin = sub.targets.some(t => Math.abs((effQ(t.q) - effQ(sub.q0)) * sub.spq - relSec) <= 0.45 && (t.pitch === pitch || ((t.pitch - pitch) % 12 === 0 && source === 'mic')));
      sub.activeKeyGlow.set(pitch, { color: expWin ? '#10b981' : '#ef4444', until: now + 420 });
    }
  }

  function initMidiForCoach() {
    if (!navigator.requestMIDIAccess) return;
    if (st.midiAcc) { bindMidiInputs(st.midiAcc); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.midiAcc = acc;
      acc.addEventListener('statechange', () => bindMidiInputs(acc));
      bindMidiInputs(acc);
    }).catch(() => {});
  }

  function bindMidiInputs(acc) {
    const names = [];
    acc.inputs.forEach(inp => {
      names.push(inp.name || 'MIDI');
      if (!st.midiBound.has(inp)) {
        st.midiBound.add(inp);
        inp.addEventListener('midimessage', ev => {
          if (!st.open) return;
          const d = ev.data;
          if (!d || d.length < 3) return;
          const stByte = d[0] & 0xf0;
          if (stByte === 0x90 && d[2] > 0) {
            receiveNoteInput(d[1], d[2] / 127, 'midi');
          } else if (stByte === 0xb0 && d[1] === 64) {
            if (st.tab === 'drills' && window.CoachDrills && CoachDrills.onPedalCC64) {
              CoachDrills.onPedalCC64(d[2]);
            }
          }
        });
      }
    });
    st.midiNames = names;
    const b = $c('coEchoMidiBadge');
    if (b) {
      b.textContent = names.length ? `🎹 MIDI：${names[0]}` : '🎹 MIDI 未接（可用鍵盤 / 點琴鍵 / 咪）';
      b.className = names.length ? 'co-badge ok' : 'co-badge';
    }
    if (window.CoachDrills && CoachDrills.updateMidiNotice) CoachDrills.updateMidiNotice();
  }

  async function toggleMicForCoach() {
    if (st.micOn) { stopMicForCoach(); return; }
    if (window.MicHelper && !MicHelper.isSupported()) {
      alert(MicHelper.unsupportedReason('AI 教練真琴收音'));
      return;
    }
    try {
      const mh = await window.MicHelper.acquire({
        owner: 'coach',
        feature: 'AI 教練真琴收音',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopMicForCoach
      });
      const stream = mh.stream;
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const src = chain ? chain.source : ctx.createMediaStreamSource(stream);
      const feed = chain ? chain.output : src;
      const an = ctx.createAnalyser();
      an.fftSize = 4096; an.smoothingTimeConstant = 0.22;
      feed.connect(an);
      mh.connectSilentSink(an);
      const nTrack = window.MicHelper ? MicHelper.createNoiseTracker() : null;
      st.micHandle = mh; st.micChain = chain; st.micSource = src;
      st.micStream = stream; st.micCtx = ctx; st.micAnalyser = an;
      st.micFreqBuf = new Float32Array(an.frequencyBinCount);
      st.micTimeBuf = new Float32Array(an.fftSize);
      st.micPrevE.fill(0); st.micHold.fill(0); st.micCool.fill(0);
      st.micOn = true;
      if ($c('coEchoMicBtn')) { $c('coEchoMicBtn').textContent = '🎙 真琴收音：開'; $c('coEchoMicBtn').classList.add('primary'); }
      const tickMic = () => {
        if (!st.micOn || !st.micAnalyser) return;
        st.micRaf = requestAnimationFrame(tickMic);
        if (st.micCtx && st.micCtx.state === 'suspended') { try { st.micCtx.resume().catch(() => {}); } catch (e) {} }
        an.getFloatTimeDomainData(st.micTimeBuf);
        an.getFloatFrequencyData(st.micFreqBuf);
        let sq = 0;
        for (let i = 0; i < st.micTimeBuf.length; i += 4) sq += st.micTimeBuf[i] * st.micTimeBuf[i];
        const rms = Math.sqrt(sq / (st.micTimeBuf.length / 4));
        const pct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : clamp(Math.round(Math.pow(rms * 14, 0.65) * 100), 0, 100);
        if ($c('coMicLvl')) $c('coMicLvl').style.width = `${pct}%`;
        const nt = nTrack ? nTrack.update(rms, st.micFreqBuf) : { noiseRms: 0.001, specDb: -74 };
        if (rms < Math.max(nt.noiseRms * 2.1, 0.0005)) { st.micHold.fill(0); return; }
        // 只於 record 階段送入音符，避免示範播放時自己收自己聲！
        const activeSub = st.tab === 'echo' ? st.echo : st.chain;
        if (activeSub.phase !== 'record') return;

        const sr = ctx.sampleRate, binHz = sr / an.fftSize, fb = st.micFreqBuf, maxBin = fb.length - 2;
        const dbFloor = Math.max(-90, Math.min(-42, nt.specDb + 12));
        let bestM = -1, bestE = 0;
        for (let m = 40; m <= 92; m++) {
          const idx = Math.round((440 * Math.pow(2, (m - 69) / 12)) / binHz);
          if (idx < 2 || idx >= maxBin) continue;
          const db = Math.max(fb[idx - 1], fb[idx], fb[idx + 1]);
          if (db > dbFloor) {
            const e = Math.pow(10, (db - dbFloor) / 20);
            if (e > bestE) { bestE = e; bestM = m; }
          }
        }
        const now = performance.now();
        if (bestM >= 0 && bestE > 1.5 && now > st.micCool[bestM]) {
          st.micHold[bestM]++;
          if (st.micHold[bestM] >= 2) {
            st.micCool[bestM] = now + 240;
            st.micHold[bestM] = 0;
            receiveNoteInput(bestM, clamp(rms * 9, 0.25, 0.95), 'mic');
          }
        }
      };
      st.micRaf = requestAnimationFrame(tickMic);
    } catch (err) {
      stopMicForCoach();
      alert(window.MicHelper ? MicHelper.formatError(err, 'AI 教練真琴收音') : ('開唔到咪高峰：' + (err.message || err)));
    }
  }

  function stopMicForCoach() {
    st.micOn = false;
    if (st.micRaf) { cancelAnimationFrame(st.micRaf); st.micRaf = 0; }
    if (st.micSource) { try { st.micSource.disconnect(); } catch (e) {} st.micSource = null; }
    if (st.micHandle) { try { st.micHandle.release(); } catch (e) {} st.micHandle = null; st.micStream = null; st.micCtx = null; }
    else {
      if (st.micStream) { try { st.micStream.getTracks().forEach(t => t.stop()); } catch (e) {} st.micStream = null; }
      if (st.micCtx) { try { st.micCtx.close(); } catch (e) {} st.micCtx = null; }
    }
    st.micAnalyser = null;
    if ($c('coMicLvl')) $c('coMicLvl').style.width = '0%';
    if ($c('coEchoMicBtn')) { $c('coEchoMicBtn').textContent = '🎙 真琴收音：關'; $c('coEchoMicBtn').classList.remove('primary'); }
  }

  /* ==================== 7. 示範－模仿（Listen & Echo）流程執行 ==================== */
  async function startEchoFlow(demoOnly) {
    const ctx = getScoreCtx();
    if (!ctx) { alert('請先打開一份樂譜！'); return; }
    stopAllCoachAudio();

    const bA = clamp(+$c('coEchoBarA').value || 1, 1, ctx.totalBars);
    const bB = clamp(+$c('coEchoBarB').value || bA, bA, Math.min(ctx.totalBars, bA + 5));
    const hand = $c('coEchoHand').value || 'both';
    const speed = clamp(+$c('coEchoSpeed').value || 0.85, 0.5, 1.1);
    st.echo.barA = bA; st.echo.barB = bB; st.echo.hand = hand; st.echo.speed = speed;
    $c('coEchoBarA').value = bA; $c('coEchoBarB').value = bB;

    const targets = extractRangeNotes(ctx, bA, bB, hand);
    if (!targets.length) { alert(`${fmtBars(bA, bB)} 喺所選聲部無音符，請調整範圍或聲部！`); return; }

    if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
    if (typeof ensureSampler === 'function') await ensureSampler();

    const spq = 60 / (ctx.bpm * speed);
    const q0 = (bA - 1) * ctx.B;
    const durBeats = (bB - bA + 1) * ctx.B;
    const durSec = durBeats * spq;

    st.echo.targets = targets;
    st.echo.played = [];
    st.echo.q0 = q0;
    st.echo.spq = spq;
    st.echo.phaseDurSec = durSec;
    st.echo.phase = 'demo';
    st.echo.phaseStartMs = performance.now() + 80;
    updateEchoControls();
    setEchoPhaseUI('demo', `🎧 教練示範中：${fmtBars(bA, bB)}（${Math.round(speed * 100)}% 速度）— 請細聽強弱與氣口！`);

    // 排程示範鋼琴音（使用樂譜力度與柔和樂句收細！）
    if (typeof sampler !== 'undefined' && sampler) {
      const tBase = Tone.now() + 0.08;
      targets.forEach((tn, idx) => {
        const offSec = (effQ(tn.q) - effQ(q0)) * spq;
        const nDur = clamp((effQ(tn.e) - effQ(tn.q)) * spq, 0.08, 2.2);
        const isEndNote = tn.q >= (bB * ctx.B - 1.5);
        const vNorm = clamp(((tn.vel || (tn.hand === 'RH' ? 86 : 60)) * (isEndNote ? 0.86 : 1.0)) / 127, 0.18, 0.92);
        try {
          if (tn.grace && tn.grace.length) {
            tn.grace.forEach((g, gi) => {
              const gt = Math.max(tBase, tBase + offSec - (tn.grace.length - gi) * 0.068);
              sampler.triggerAttackRelease(Tone.Frequency(g.pitch, 'midi').toNote(), 0.075, gt, vNorm * 0.85);
            });
          }
          sampler.triggerAttackRelease(Tone.Frequency(tn.pitch, 'midi').toNote(), nDur, tBase + offSec, vNorm);
        } catch (e) {}
      });
    }

    const canvas = $c('coEchoCanvas');
    const animateEcho = () => {
      if (st.echo.phase === 'idle') return;
      const elapsed = Math.max(0, (performance.now() - st.echo.phaseStartMs) / 1000);
      const lbl = st.echo.phase === 'demo'
        ? `🎧 示範中 (${elapsed.toFixed(1)}s / ${durSec.toFixed(1)}s)`
        : st.echo.phase === 'countin'
          ? `🥁 預備拍… 準備落鍵！`
          : `🎹 輪到你模仿 (${elapsed.toFixed(1)}s / ${durSec.toFixed(1)}s)`;
      drawCoachCanvas(canvas, st.echo, st.echo.phase === 'countin' ? -0.4 : elapsed, lbl);
      st.echo.rafId = requestAnimationFrame(animateEcho);
    };
    st.echo.rafId = requestAnimationFrame(animateEcho);

    // 示範結束後的銜接
    const tDemoEnd = setTimeout(() => {
      if (st.echo.phase !== 'demo') return;
      if (demoOnly) {
        clearSubTimers(st.echo);
        updateEchoControls();
        setEchoPhaseUI('idle', '✓ 示範完畢！隨時撳「🎧 開始示範→模仿」輪到你彈。');
        drawCoachCanvas(canvas, st.echo, 0, '準備就緒');
        return;
      }
      // 進入 1 小節預備拍
      st.echo.phase = 'countin';
      st.echo.phaseStartMs = performance.now();
      const B = ctx.B || 4;
      for (let k = 0; k < B; k++) {
        const tid = setTimeout(() => {
          if (st.echo.phase !== 'countin') return;
          playClick(k === 0);
          setEchoPhaseUI('count', `🥁 預備拍：${k + 1} / ${B}（預備跟住模仿！）`);
        }, Math.round(k * spq * 1000));
        st.echo.timers.push(tid);
      }
      // 進入錄製模仿階段
      const tidRec = setTimeout(() => {
        if (st.echo.phase !== 'countin') return;
        st.echo.phase = 'record';
        st.echo.played = [];
        st.echo.phaseStartMs = performance.now();
        setEchoPhaseUI('echo', `🎹 輪到你模仿！請喺電鋼琴 / 鍵盤 / 琴鍵彈出 ${fmtBars(bA, bB)}…`);

        const tidFinish = setTimeout(() => {
          if (st.echo.phase !== 'record') return;
          finishEchoAttempt();
        }, Math.round((durSec + 0.65) * 1000));
        st.echo.timers.push(tidFinish);
      }, Math.round(B * spq * 1000));
      st.echo.timers.push(tidRec);
    }, Math.round((durSec + 0.35) * 1000));
    st.echo.timers.push(tDemoEnd);
  }

  function finishEchoAttempt() {
    const res = evaluateEchoAttempt(st.echo.targets, st.echo.played, { spq: st.echo.spq, octTol: st.micOn });
    st.echo.lastResult = res;
    clearSubTimers(st.echo);
    updateEchoControls();
    drawCoachCanvas($c('coEchoCanvas'), st.echo, 0, res.lamp === 'pass' ? '🟢 模仿過關！' : '繼續微調再試');

    if ($c('coEchoSimPitch')) $c('coEchoSimPitch').textContent = `${res.pitchSim}%`;
    if ($c('coEchoSimRhythm')) $c('coEchoSimRhythm').textContent = `${res.rhythmSim}%`;
    if ($c('coEchoSimDyn')) $c('coEchoSimDyn').textContent = res.dynAvailable ? `${res.dynSim}%` : '鍵盤免評';

    const lampCard = $c('coEchoPassLamp');
    if (lampCard) {
      lampCard.className = 'co-sim-card ' + (res.lamp === 'pass' ? 'lamp-pass' : res.lamp === 'near' ? 'lamp-near' : 'lamp-fail');
      const bEl = lampCard.querySelector('b');
      if (bEl) bEl.textContent = res.lamp === 'pass' ? '🟢 過關！' : res.lamp === 'near' ? '🟡 接近過關' : '🔴 再聽再試';
    }

    const msg = res.lamp === 'pass'
      ? `🎉 模仿得好好！綜合相似度 ${res.overall}%（命中 ${res.hit}/${res.total} 音、平均拍差 ±${res.avgDtMs}ms）— 可以進階提速或做下一項任務！`
      : res.lamp === 'near'
        ? `🟡 已經好接近（綜合 ${res.overall}%，命中 ${res.hit}/${res.total}），特別留意${res.pitchSim < res.rhythmSim ? '音準落點' : '拍子穩定'}，再模仿一次就過關！`
        : `🔴 今次未達標（命中 ${res.hit}/${res.total}、綜合 ${res.overall}%），建議先減慢少少速度再聽一次示範。`;
    setEchoPhaseUI('idle', msg);

    if (res.lamp === 'pass' && st.activeTaskId) {
      bumpTaskProgress(st.activeTaskId, 50);
    }
  }

  function setEchoPhaseUI(phaseCls, text) {
    const p = $c('coEchoPhaseBadge');
    if (p) {
      p.className = 'co-phase-pill ' + (phaseCls || '');
      p.textContent = phaseCls === 'demo' ? '🎧 教練示範' : phaseCls === 'count' ? '🥁 預備拍' : phaseCls === 'echo' ? '🎹 輪到你模仿' : '⏹ 待命中';
    }
    if ($c('coEchoFeedback')) $c('coEchoFeedback').textContent = text;
  }

  function updateEchoControls() {
    const busy = st.echo.phase !== 'idle';
    if ($c('coEchoStartBtn')) $c('coEchoStartBtn').disabled = busy;
    if ($c('coEchoDemoOnlyBtn')) $c('coEchoDemoOnlyBtn').disabled = busy;
    if ($c('coEchoStopBtn')) $c('coEchoStopBtn').disabled = !busy;
  }

  /* ==================== 8. 倒推串連（Backward Chaining）＋ 3 連過關實戰執行 ==================== */
  function rebuildChainPlan(barA, barB, hand, speedIdx) {
    const ctx = getScoreCtx();
    if (!ctx) return;
    const a = clamp(Math.round(barA || 1), 1, ctx.totalBars);
    const b = clamp(Math.round(barB || a), a, Math.min(ctx.totalBars, a + 7));
    st.chain.barA = a;
    st.chain.barB = b;
    st.chain.hand = hand || 'both';
    st.chain.stages = buildBackwardChainStages(a, b);
    st.chain.stageIdx = 0;
    st.chain.speedIdx = clamp(speedIdx != null ? speedIdx : 1, 0, SPEED_LADDER.length - 1);
    st.chain.streak = 0;
    st.chain.mastered = false;

    if ($c('coChainBarA')) $c('coChainBarA').value = a;
    if ($c('coChainBarB')) $c('coChainBarB').value = b;
    if ($c('coChainHand')) $c('coChainHand').value = st.chain.hand;
    if ($c('coChainStartSpd')) $c('coChainStartSpd').value = String(st.chain.speedIdx);

    refreshChainTargetsAndUI();
  }

  function refreshChainTargetsAndUI() {
    const ctx = getScoreCtx();
    const curStage = st.chain.stages[st.chain.stageIdx] || [st.chain.barA, st.chain.barB];
    const spd = SPEED_LADDER[st.chain.speedIdx] || 0.75;
    if (ctx) {
      st.chain.targets = extractRangeNotes(ctx, curStage[0], curStage[1], st.chain.hand);
      st.chain.q0 = (curStage[0] - 1) * ctx.B;
      st.chain.spq = 60 / (ctx.bpm * spd);
      st.chain.phaseDurSec = (curStage[1] - curStage[0] + 1) * ctx.B * st.chain.spq;
    }

    // 渲染倒推階段按鈕列
    const stHost = $c('coChainStages');
    if (stHost) {
      stHost.innerHTML = st.chain.stages.map(([sa, sb], idx) => {
        const cls = idx < st.chain.stageIdx ? 'done' : idx === st.chain.stageIdx ? 'cur' : '';
        return `<button type="button" class="co-stage-pill ${cls}" data-cstage="${idx}">${idx < st.chain.stageIdx ? '✓ ' : ''}關卡 ${idx + 1}：${fmtBars(sa, sb)}</button>`;
      }).join('');
      stHost.querySelectorAll('[data-cstage]').forEach(btn => {
        btn.onclick = () => {
          stopAllCoachAudio();
          st.chain.stageIdx = +btn.dataset.cstage;
          st.chain.streak = 0;
          st.chain.mastered = false;
          refreshChainTargetsAndUI();
        };
      });
    }

    // 渲染 3 連過關星星燈
    const starsHost = $c('coChainStars');
    if (starsHost) {
      starsHost.innerHTML = [1, 2, 3].map(k => `<span class="co-star ${st.chain.streak >= k || st.chain.mastered ? 'lit' : ''}">★</span>`).join('');
    }

    // 渲染階梯速度
    const ladHost = $c('coChainLadder');
    if (ladHost) {
      ladHost.innerHTML = SPEED_LADDER.map((sp, idx) => {
        const cls = (st.chain.mastered || idx < st.chain.speedIdx) ? 'done' : idx === st.chain.speedIdx ? 'cur' : '';
        return `<span class="co-rung ${cls}">${Math.round(sp * 100)}%</span>`;
      }).join('');
    }

    if ($c('coChainCurGoal')) {
      $c('coChainCurGoal').textContent = st.chain.mastered
        ? `🏆 已於 100% 原速攻克整段 ${fmtBars(st.chain.barA, st.chain.barB)}！`
        : `目前關卡：${fmtBars(curStage[0], curStage[1])}（速度 ${Math.round(spd * 100)}%）· 連續 3 次準確率 ≥ 90% 且零停頓即自動晉級`;
    }

    drawCoachCanvas($c('coChainCanvas'), st.chain, 0, `🧱 ${fmtBars(curStage[0], curStage[1])} · ${Math.round(spd * 100)}%`);
    updateChainControls();
  }

  async function startChainAttempt() {
    const ctx = getScoreCtx();
    if (!ctx) { alert('請先打開一份樂譜！'); return; }
    stopAllCoachAudio();
    refreshChainTargetsAndUI();
    if (!st.chain.targets.length) { alert('此關卡小節內無音符！'); return; }

    if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
    if (typeof ensureSampler === 'function') await ensureSampler();

    const curStage = st.chain.stages[st.chain.stageIdx];
    const spq = st.chain.spq;
    const durSec = st.chain.phaseDurSec;
    const B = ctx.B || 4;

    st.chain.phase = 'countin';
    st.chain.played = [];
    st.chain.phaseStartMs = performance.now();
    updateChainControls();
    if ($c('coChainStatus')) $c('coChainStatus').textContent = `🥁 預備拍中… 準備挑戰 ${fmtBars(curStage[0], curStage[1])}（連勝 ${st.chain.streak}/3）`;

    const canvas = $c('coChainCanvas');
    const anim = () => {
      if (st.chain.phase === 'idle') return;
      const el = Math.max(0, (performance.now() - st.chain.phaseStartMs) / 1000);
      const lbl = st.chain.phase === 'countin'
        ? `🥁 預備拍…`
        : `🏆 3 連挑戰中（${st.chain.streak}/3 · ${el.toFixed(1)}s / ${durSec.toFixed(1)}s）`;
      drawCoachCanvas(canvas, st.chain, st.chain.phase === 'countin' ? -0.4 : el, lbl);
      st.chain.rafId = requestAnimationFrame(anim);
    };
    st.chain.rafId = requestAnimationFrame(anim);

    for (let k = 0; k < B; k++) {
      const tid = setTimeout(() => {
        if (st.chain.phase !== 'countin') return;
        playClick(k === 0);
        if ($c('coChainStatus')) $c('coChainStatus').textContent = `🥁 預備拍：${k + 1} / ${B}（請準備落鍵！）`;
      }, Math.round(k * spq * 1000));
      st.chain.timers.push(tid);
    }

    const tidStart = setTimeout(() => {
      if (st.chain.phase !== 'countin') return;
      st.chain.phase = 'record';
      st.chain.played = [];
      st.chain.phaseStartMs = performance.now();
      if ($c('coChainStatus')) $c('coChainStatus').textContent = `🎹 挑戰開始！請流暢彈出 ${fmtBars(curStage[0], curStage[1])}（零停頓、≥ 90%）…`;

      const tidEnd = setTimeout(() => {
        if (st.chain.phase !== 'record') return;
        finishChainAttempt();
      }, Math.round((durSec + 0.65) * 1000));
      st.chain.timers.push(tidEnd);
    }, Math.round(B * spq * 1000));
    st.chain.timers.push(tidStart);
  }

  function finishChainAttempt() {
    const evalRes = evaluateEchoAttempt(st.chain.targets, st.chain.played, { spq: st.chain.spq, octTol: st.micOn });
    clearSubTimers(st.chain);

    const stepRes = advanceThreeInARow({
      stages: st.chain.stages,
      stageIdx: st.chain.stageIdx,
      speedIdx: st.chain.speedIdx,
      streak: st.chain.streak,
      mastered: st.chain.mastered
    }, { accuracyPct: evalRes.pitchSim, stalls: evalRes.stalls });

    st.chain.stageIdx = stepRes.state.stageIdx;
    st.chain.speedIdx = stepRes.state.speedIdx;
    st.chain.streak = stepRes.state.streak;
    st.chain.mastered = stepRes.state.mastered;

    refreshChainTargetsAndUI();
    if ($c('coChainStatus')) $c('coChainStatus').textContent = stepRes.message;

    // 同步推進課表進度條
    if (stepRes.passed && st.activeTaskId) {
      const bump = stepRes.outcome === 'mastered' ? 100 : (stepRes.outcome === 'stage_up' || stepRes.outcome === 'speed_up' ? 35 : 15);
      bumpTaskProgress(st.activeTaskId, bump);
    }
  }

  function updateChainControls() {
    const busy = st.chain.phase !== 'idle';
    if ($c('coChainStartBtn')) $c('coChainStartBtn').disabled = busy;
    if ($c('coChainStopBtn')) $c('coChainStopBtn').disabled = !busy;
  }

  /* ==================== 9. 課表儲存與進度更新 ==================== */
  function savePlanProgress() {
    if (!st.plan) return;
    try {
      const store = JSON.parse(localStorage.getItem(PLAN_STORE_KEY) || '{}');
      const key = `${st.plan.songTitle}|${st.plan.dateStr}|${st.plan.budgetMin}`;
      store[key] = st.plan.tasks.map(t => ({ id: t.id, progress: t.progress, done: t.done }));
      localStorage.setItem(PLAN_STORE_KEY, JSON.stringify(store));
    } catch (e) {}
  }

  function loadPlanProgress(plan) {
    try {
      const store = JSON.parse(localStorage.getItem(PLAN_STORE_KEY) || '{}');
      const key = `${plan.songTitle}|${plan.dateStr}|${plan.budgetMin}`;
      const saved = store[key];
      if (!Array.isArray(saved)) return;
      for (const s of saved) {
        const t = plan.tasks.find(x => x.id === s.id);
        if (t) { t.progress = s.progress || 0; t.done = !!s.done; }
      }
    } catch (e) {}
  }

  function bumpTaskProgress(taskId, delta) {
    if (!st.plan) return;
    const t = st.plan.tasks.find(x => x.id === taskId);
    if (!t) return;
    t.progress = clamp((t.progress || 0) + delta, 0, 100);
    if (t.progress >= 100) t.done = true;
    savePlanProgress();
    renderPlanUI();
  }

  function refreshPlan(forceRegen) {
    const ctx = getScoreCtx();
    if (!ctx) return;
    const rep = (window.Assess && typeof Assess.getLastReport === 'function') ? Assess.getLastReport() : null;
    const hist = (window.Assess && typeof Assess.getHistory === 'function') ? Assess.getHistory() : [];
    const useRep = (rep && rep.title === ctx.title) ? rep : null;
    const weaknesses = diagnoseTopWeaknesses(useRep, hist, ctx);
    const plan = buildDailyPlan(st.budgetMin, weaknesses, ctx);
    if (!forceRegen) loadPlanProgress(plan);
    st.plan = plan;
    renderPlanUI();
  }

  function renderPlanUI() {
    if (!st.plan) return;
    const p = st.plan;
    const wHost = $c('coWeakSummary');
    if (wHost) {
      wHost.innerHTML = `<span style="font-size:12.5px;font-weight:700;color:#d6e9f8">🎯 今日診斷 Top ${p.weaknesses.length} 最高回報弱點：</span>` +
        p.weaknesses.map((w, i) => `<span class="co-weak-chip" title="${esc(w.detail)}">#${i + 1} ${esc(w.label)}</span>`).join('');
    }

    const donePct = Math.round(mean(p.tasks.map(t => t.done ? 100 : (t.progress || 0))));
    if ($c('coPlanProgFill')) $c('coPlanProgFill').style.width = `${donePct}%`;
    if ($c('coPlanProgTxt')) {
      const doneCnt = p.tasks.filter(t => t.done).length;
      $c('coPlanProgTxt').textContent = `今日課表進度：${doneCnt}/${p.tasks.length} 項完成（${donePct}% · 總長 ${p.budgetMin} 分鐘）`;
    }

    const listEl = $c('coPlanList');
    if (!listEl) return;
    listEl.innerHTML = p.tasks.map(t => {
      const hTxt = t.hand === 'rh' ? '只練右手' : t.hand === 'lh' ? '只練左手' : '合手';
      const btnLbl = t.tool === 'drill' ? '🔥 開專項特訓' : t.tool === 'echo' ? '🎧 去示範模仿' : t.tool === 'chain' ? '🧱 去倒推 3 連' : '🎯 去陪練驗收';
      return `
        <div class="co-task-card phase-${t.phase} ${t.done ? 'done' : ''}">
          <div>
            <div class="co-task-top">
              <span class="co-phase-tag">${esc(t.phaseLabel)}</span>
              <span class="co-task-title">${esc(t.title)}</span>
              <span class="co-task-meta">⏱ ${t.minutes} 分鐘 · ${hTxt} · ${Math.round(t.speed * 100)}% 速度</span>
            </div>
            <div class="co-task-why">💡 練法原理：${esc(t.why)}</div>
            <div class="co-task-bar"><i style="width:${t.done ? 100 : clamp(t.progress || 0, 0, 100)}%"></i></div>
          </div>
          <div class="co-task-actions">
            <button type="button" class="co-btn primary sm" data-launch="${esc(t.id)}">${btnLbl}</button>
            <button type="button" class="co-btn sm" data-toggle-done="${esc(t.id)}">${t.done ? '✓ 已完成' : '標記完成'}</button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-launch]').forEach(btn => {
      btn.onclick = () => {
        const t = p.tasks.find(x => x.id === btn.dataset.launch);
        if (!t) return;
        st.activeTaskId = t.id;
        if (t.tool === 'echo') {
          if ($c('coEchoBarA')) $c('coEchoBarA').value = t.barA;
          if ($c('coEchoBarB')) $c('coEchoBarB').value = t.barB;
          if ($c('coEchoHand')) $c('coEchoHand').value = t.hand;
          if ($c('coEchoSpeed')) $c('coEchoSpeed').value = String(t.speed);
          switchTab('echo');
          const ctx = getScoreCtx();
          if (ctx) {
            st.echo.targets = extractRangeNotes(ctx, t.barA, t.barB, t.hand);
            st.echo.q0 = (t.barA - 1) * ctx.B;
            st.echo.spq = 60 / (ctx.bpm * t.speed);
            st.echo.phaseDurSec = (t.barB - t.barA + 1) * ctx.B * st.echo.spq;
            setTimeout(() => drawCoachCanvas($c('coEchoCanvas'), st.echo, 0, `🎧 就緒：${fmtBars(t.barA, t.barB)}`), 30);
          }
        } else if (t.tool === 'drill') {
          switchTab('drills');
          if (window.CoachDrills && CoachDrills.openDrill) {
            CoachDrills.openDrill(t.drillId || 'voicing', { barA: t.barA, barB: t.barB, speed: t.speed });
          }
        } else if (t.tool === 'chain') {
          rebuildChainPlan(t.barA, t.barB, t.hand, t.speedIdx != null ? t.speedIdx : 1);
          switchTab('chain');
        } else {
          // 跳去陪練模式做整合驗收
          bumpTaskProgress(t.id, 40);
          close();
          if (window.Practice && typeof Practice.focusWeakRange === 'function') {
            Practice.focusWeakRange(t.barA, t.barB, { mode: 'tempo', hand: t.hand, speed: t.speed, autoStart: true });
          }
        }
      };
    });

    listEl.querySelectorAll('[data-toggle-done]').forEach(btn => {
      btn.onclick = () => {
        const t = p.tasks.find(x => x.id === btn.dataset.toggleDone);
        if (!t) return;
        t.done = !t.done;
        t.progress = t.done ? 100 : 0;
        savePlanProgress();
        renderPlanUI();
      };
    });
  }

  /* ==================== 10. 自動化單元測試（4 大核心驗證） ==================== */
  function runUnitTests() {
    const results = [];

    // Test 1: 課表自動排序邏輯（Top 3 弱點按 ROI 排序 + 10/15/30 分鐘總長精準吻合 + 熱身→專項→倒推→驗收順序）
    const mockCtx = { title: '測試曲', bpm: 100, B: 4, totalBars: 16, rh: [{ s: 0, e: 4, pitch: 72 }], lh: [{ s: 0, e: 4, pitch: 48 }], hasBothHands: true };
    const mockRep = {
      title: '測試曲', speed: 0.70, totalBars: 16,
      dims: { pitch: 74, rhythm: 78, dynamics: 70, completeness: 76, fluency: 72 },
      metrics: { wrong: 6, miss: 3, stallCount: 3 },
      weakBars: [{ bar: 12, score: 52, rhErr: 4, lhErr: 1 }, { bar: 13, score: 58, rhErr: 3, lhErr: 1 }],
      barScores: [{ bar: 12, stalls: 2, retries: 2 }, { bar: 14, stalls: 1, retries: 1 }],
      exam: { tech: { voicing: { available: true, score: 45 } } },
      musicalArch: { heavyLhBars: [5, 6], evenness: { available: true, score: 66, worstRunBars: [8, 9] } }
    };
    const w3 = diagnoseTopWeaknesses(mockRep, [], mockCtx);
    const plan15 = buildDailyPlan(15, w3, mockCtx);
    const plan30 = buildDailyPlan(30, w3, mockCtx);
    const sum15 = plan15.tasks.reduce((s, t) => s + t.minutes, 0);
    const sum30 = plan30.tasks.reduce((s, t) => s + t.minutes, 0);
    const orderedPhases = plan15.tasks.map(t => t.phase).join('→');
    const ok1 = w3.length === 3 && w3[0].roi >= w3[1].roi && w3[1].roi >= w3[2].roi
      && sum15 === 15 && sum30 === 30 && orderedPhases === 'warmup→drill→chain→check';
    results.push({
      name: '① 課表自動排序與時間分配（10/15/30 分）',
      passed: ok1,
      detail: `Top 3 弱點 ROI [${w3.map(w => w.roi).join('≥')}] · 順序 ${orderedPhases} · 時長合計 ${sum15}m / ${sum30}m`
    });

    // Test 2: 倒推串連小節展開序列（bars 12–16 -> [16-16]→[15-16]→[14-16]→[13-16]→[12-16]）
    const stages = buildBackwardChainStages(12, 16);
    const seqStr = stages.map(([a, b]) => `${a}-${b}`).join('→');
    const ok2 = seqStr === '16-16→15-16→14-16→13-16→12-16';
    results.push({
      name: '② 倒推串連小節展開序列（Backward Chaining）',
      passed: ok2,
      detail: `第 12–16 小節自動展開為：${seqStr}`
    });

    // Test 3: 3 連過關進階與重設狀態機
    let sm = { stages: [[16, 16], [15, 16]], stageIdx: 0, speedIdx: 0, streak: 0, mastered: false };
    let r = advanceThreeInARow(sm, { accuracyPct: 95, stalls: 0 }); sm = r.state; // streak 1
    r = advanceThreeInARow(sm, { accuracyPct: 92, stalls: 0 }); sm = r.state;     // streak 2
    const rFail = advanceThreeInARow(sm, { accuracyPct: 86, stalls: 0 }); sm = rFail.state; // reset -> 0!
    const resetWorked = rFail.outcome === 'reset' && sm.streak === 0 && sm.stageIdx === 0;
    // 連續 3 次達標 -> 應晉級 stageIdx=1 (15-16)
    for (let k = 0; k < 3; k++) { r = advanceThreeInARow(sm, { accuracyPct: 96, stalls: 0 }); sm = r.state; }
    const stageUpWorked = r.outcome === 'stage_up' && sm.stageIdx === 1 && sm.streak === 0;
    // 整段 3 連達標 -> 速度階梯由 60%(0) 升至 75%(1) -> 90%(2) -> 100%(3) -> mastered!
    for (let k = 0; k < 3; k++) { r = advanceThreeInARow(sm, { accuracyPct: 95, stalls: 0 }); sm = r.state; }
    const spdUpWorked = r.outcome === 'speed_up' && sm.speedIdx === 1;
    // 一路衝到 100% 並完成 3 連
    for (let k = 0; k < 9; k++) { r = advanceThreeInARow(sm, { accuracyPct: 97, stalls: 0 }); sm = r.state; }
    const masteredWorked = r.outcome === 'mastered' && sm.mastered && sm.speedIdx === 3;
    const ok3 = resetWorked && stageUpWorked && spdUpWorked && masteredWorked;
    results.push({
      name: '③ 3 連過關進階與失手重設狀態機',
      passed: ok3,
      detail: `失手歸零=${resetWorked ? '✓' : '✕'} · 3 連擴展小節=${stageUpWorked ? '✓' : '✕'} · 階梯提速 60%→100%=${spdUpWorked && masteredWorked ? '✓' : '✕'}`
    });

    // Test 4: 示範－模仿相似度判定（精準模仿過關 vs 錯音未過關）
    const echoT = [
      { pitch: 60, q: 0, e: 1, vel: 85, hand: 'RH' },
      { pitch: 62, q: 1, e: 2, vel: 88, hand: 'RH' },
      { pitch: 64, q: 2, e: 3, vel: 92, hand: 'RH' },
      { pitch: 65, q: 3, e: 4, vel: 72, hand: 'RH' }
    ];
    const goodPlay = [
      { pitch: 60, relSec: 0.01, vel: 0.66, source: 'midi' },
      { pitch: 62, relSec: 0.61, vel: 0.70, source: 'midi' },
      { pitch: 64, relSec: 1.22, vel: 0.73, source: 'midi' },
      { pitch: 65, relSec: 1.81, vel: 0.56, source: 'midi' }
    ];
    const badPlay = [
      { pitch: 61, relSec: 0.02, vel: 0.7, source: 'midi' },
      { pitch: 63, relSec: 0.85, vel: 0.7, source: 'midi' }
    ];
    const eGood = evaluateEchoAttempt(echoT, goodPlay, { spq: 0.6 });
    const eBad = evaluateEchoAttempt(echoT, badPlay, { spq: 0.6 });
    const ok4 = eGood.lamp === 'pass' && eGood.overall >= 90 && eBad.lamp === 'fail';
    results.push({
      name: '④ 示範－模仿相似度與過關燈號',
      passed: ok4,
      detail: `精準模仿：音準 ${eGood.pitchSim}%・節奏 ${eGood.rhythmSim}%・強弱 ${eGood.dynSim}% (${eGood.lamp}) ｜ 錯音組：${eBad.overall}% (${eBad.lamp})`
    });

    return results;
  }

  function renderUnitTestBox() {
    const box = $c('coTestBox');
    if (!box) return;
    const rows = runUnitTests();
    const allOk = rows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v40 AI 鋼琴教練單元測試：${allOk ? '<span class="co-ok">4 / 4 全部通過 ✓</span>' : '<span class="co-err">發現異常</span>'}</b>
        <button type="button" class="co-btn sm" id="coTestClose">收起</button>
      </div>
      <table class="co-test-tbl">
        <thead><tr><th>驗證項目</th><th>結果</th><th>測試摘要</th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td><b>${esc(r.name)}</b></td>
              <td class="${r.passed ? 'co-ok' : 'co-err'}">${r.passed ? '✓ 通過' : '✕ 失敗'}</td>
              <td>${esc(r.detail)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    const cls = $c('coTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  /* ==================== 11. 建立彈窗 UI 與事件綁定 ==================== */
  function bindCanvasKeyTap(canvasId, sub) {
    const cv = $c(canvasId);
    if (!cv) return;
    cv.onpointerdown = ev => {
      const rect = cv.getBoundingClientRect();
      const x = ev.clientX - rect.left;
      const y = ev.clientY - rect.top;
      // 先驗黑鍵再驗白鍵
      const hitB = (sub.keyRects || []).find(r => r.isBlack && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
      const hitW = !hitB ? (sub.keyRects || []).find(r => !r.isBlack && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) : null;
      const hit = hitB || hitW;
      if (!hit) return;
      if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
      if (typeof Live !== 'undefined') {
        Live.ready().then(() => { Live.on(hit.pitch, 0.8); setTimeout(() => Live.off(hit.pitch), 240); });
      }
      receiveNoteInput(hit.pitch, 0.8, 'screen');
    };
  }

  function buildUI() {
    if (st.uiBuilt) return;
    st.uiBuilt = true;

    const modal = document.createElement('div');
    modal.id = 'coachModal';
    modal.className = 'co-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="co-card" role="dialog" aria-modal="true" aria-label="AI 鋼琴教練中心">
        <div class="co-head">
          <div class="co-head-title">
            <h2>🎓 <span id="coSongTitle">AI 鋼琴教練</span></h2>
            <div class="co-head-sub" id="coMetaSub">智能練琴課表 · 示範模仿 (Listen & Echo) · 倒推串連 ＋ 3 連過關階梯</div>
          </div>
          <div class="co-tabs" id="coTabs">
            <button type="button" class="co-tab on" data-ctab="plan">📋 今日課表</button>
            <button type="button" class="co-tab" data-ctab="echo">🎧 示範模仿</button>
            <button type="button" class="co-tab" data-ctab="chain">🧱 倒推串連 & 3連過關</button>
            <button type="button" class="co-tab" data-ctab="drills">🔥 五大專項特訓</button>
            <button type="button" class="co-tab" data-ctab="profile">🧬 檔案 & 考前衝刺</button>
          </div>
          <button type="button" class="co-btn" id="coClose">✕ 關閉</button>
        </div>

        <div class="co-body">
          <!-- 分頁 1：今日科學練琴課表 -->
          <div class="co-pane" id="coTabPlan">
            <div class="co-toolbar">
              <label>今日可用時間
                <select id="coDurSel">
                  <option value="10">⚡ 10 分鐘（極速精修）</option>
                  <option value="15" selected>🎯 15 分鐘（黃金節奏）</option>
                  <option value="30">🏆 30 分鐘（深度攻克）</option>
                </select>
              </label>
              <button type="button" class="co-btn" id="coRegenPlanBtn">🔄 依最新報告重新排程</button>
              <span style="flex:1"></span>
              <button type="button" class="co-btn sm" id="coTestBtn">🧪 教練引擎自檢</button>
            </div>
            <div class="co-diag-strip" id="coWeakSummary"></div>
            <div class="co-prog-row">
              <span id="coPlanProgTxt">今日課表進度：0%</span>
              <div class="co-prog-track"><div class="co-prog-fill" id="coPlanProgFill"></div></div>
            </div>
            <div class="co-plan-list" id="coPlanList"></div>
            <div class="co-test-box" id="coTestBox" hidden></div>
          </div>

          <!-- 分頁 2：🎧 示範－模仿（Listen & Echo） -->
          <div class="co-pane" id="coTabEcho" hidden>
            <div class="co-toolbar">
              <label>範圍：第 <input type="number" id="coEchoBarA" min="1" value="1"> 至 <input type="number" id="coEchoBarB" min="1" value="4"> 小節</label>
              <label>聲部
                <select id="coEchoHand">
                  <option value="both">合手</option>
                  <option value="rh">只練右手</option>
                  <option value="lh">只練左手</option>
                </select>
              </label>
              <label>速度
                <select id="coEchoSpeed">
                  <option value="0.7">70% 慢速</option>
                  <option value="0.8">80% 穩練</option>
                  <option value="0.85" selected>85% 建議</option>
                  <option value="0.9">90% 接近原速</option>
                  <option value="1">100% 原速</option>
                </select>
              </label>
              <span class="co-badge" id="coEchoMidiBadge">🎹 MIDI 偵測中…</span>
              <button type="button" class="co-btn sm" id="coEchoMicBtn">🎙 真琴收音：關</button>
              <span class="co-mic-meter"><i id="coMicLvl"></i></span>
            </div>

            <div class="co-stage-box">
              <div class="co-stage-head">
                <span class="co-phase-pill" id="coEchoPhaseBadge">⏹ 待命中</span>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button type="button" class="co-btn primary" id="coEchoStartBtn">🎧 開始示範 → 預備拍 → 輪到我模仿</button>
                  <button type="button" class="co-btn" id="coEchoDemoOnlyBtn">🔊 只聽示範</button>
                  <button type="button" class="co-btn" id="coEchoHandsBtn" title="喺示範模仿琴鍵顯示／收起俯視導引雙手＋1–5指法（快捷鍵 F2 或 ~ (&#96;)）">👐 示範手：關</button>
                  <button type="button" class="co-btn danger" id="coEchoStopBtn" disabled>■ 停止</button>
                </div>
              </div>
              <canvas class="co-canvas" id="coEchoCanvas"></canvas>
              <div style="margin-top:8px;font-size:12.5px;color:#cfe4f5" id="coEchoFeedback">揀好 2–4 小節後撳「開始示範」，先聽睇右上角強弱曲線同發光琴鍵，1 小節預備拍後即刻跟住模仿！</div>
              <div class="co-sim-grid">
                <div class="co-sim-card"><small>音準相似度</small><b id="coEchoSimPitch">—</b></div>
                <div class="co-sim-card"><small>節奏相似度</small><b id="coEchoSimRhythm">—</b></div>
                <div class="co-sim-card"><small>強弱相似度</small><b id="coEchoSimDyn">—</b></div>
                <div class="co-sim-card" id="coEchoPassLamp"><small>過關燈號</small><b>等待模仿</b></div>
              </div>
            </div>
          </div>

          <!-- 分頁 3：🧱 倒推串連 ＋ 🏆 3 連過關法 -->
          <div class="co-pane" id="coTabChain" hidden>
            <div class="co-toolbar">
              <label>長難段：第 <input type="number" id="coChainBarA" min="1" value="1"> 至 <input type="number" id="coChainBarB" min="1" value="4"> 小節</label>
              <label>聲部
                <select id="coChainHand">
                  <option value="both">合手</option>
                  <option value="rh">只練右手</option>
                  <option value="lh">只練左手</option>
                </select>
              </label>
              <label>起始階梯速度
                <select id="coChainStartSpd">
                  <option value="0">60% 築基</option>
                  <option value="1" selected>75% 穩練</option>
                  <option value="2">90% 提速</option>
                  <option value="3">100% 原速</option>
                </select>
              </label>
              <button type="button" class="co-btn" id="coChainBuildBtn">🧱 重新生成倒推關卡</button>
              <button type="button" class="co-btn" id="coChainHandsBtn" title="喺倒推串連琴鍵顯示／收起俯視導引雙手＋1–5指法（快捷鍵 F2 或 ~ (&#96;)）">👐 示範手：關</button>
              <span style="flex:1"></span>
              <button type="button" class="co-btn warn sm" id="coChainPracticeBtn">🎯 轉去陪練模式練此關</button>
            </div>

            <div class="co-chain-board">
              <div class="co-chain-panel">
                <h4>🧱 倒推串連關卡（由最尾 1 小節向前逐格打通）</h4>
                <div class="co-stage-pills" id="coChainStages"></div>
              </div>
              <div class="co-chain-panel">
                <h4>🏆 3 連過關法（連續 3 次 ≥ 90% 且零停頓自動晉級）</h4>
                <div class="co-stars-row">
                  <div class="co-stars" id="coChainStars"></div>
                  <div style="font-size:12px;color:#b8cfe2" id="coChainCurGoal">—</div>
                </div>
                <div class="co-ladder" id="coChainLadder"></div>
              </div>
            </div>

            <div class="co-stage-box">
              <div class="co-stage-head">
                <span style="font-size:12.5px;color:#d6eaf8;font-weight:700" id="coChainStatus">準備好：撳「▶ 開始本關挑戰」，打完預備拍順住彈完即自動判定 3 連進度！</span>
                <div style="display:flex;gap:8px;flex-wrap:wrap">
                  <button type="button" class="co-btn primary" id="coChainStartBtn">▶ 開始本關挑戰</button>
                  <button type="button" class="co-btn danger" id="coChainStopBtn" disabled>■ 停止</button>
                </div>
              </div>
              <canvas class="co-canvas" id="coChainCanvas"></canvas>
            </div>
          </div>

          <!-- 分頁 4：🔥 五大專項鋼琴技術實時特訓館 (由 js/coach_drills.js 渲染) -->
          <div class="co-pane" id="coTabDrills" hidden></div>

          <!-- 分頁 5：🧬 個人長期技能檔案 ＋ 倒數衝刺日程 ＋ 一 Take 過驗收 (由 js/coach_profile.js 渲染) -->
          <div class="co-pane" id="coTabProfile" hidden></div>
        </div>

        <div class="co-foot">
          <span>💡 支援電鋼琴 USB MIDI（如 Roland F701）、電腦鍵盤（KeyMap）、滑鼠／平板點擊琴鍵及真琴咪高峰。</span>
          <button type="button" class="co-btn" id="coFootClose">關閉</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    $c('coClose').onclick = close;
    $c('coFootClose').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };

    $c('coTabs').querySelectorAll('.co-tab').forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.ctab);
    });

    $c('coDurSel').onchange = e => {
      st.budgetMin = +e.target.value || 15;
      refreshPlan(false);
    };
    $c('coRegenPlanBtn').onclick = () => refreshPlan(true);
    $c('coTestBtn').onclick = renderUnitTestBox;

    $c('coEchoStartBtn').onclick = () => startEchoFlow(false);
    $c('coEchoDemoOnlyBtn').onclick = () => startEchoFlow(true);
    if ($c('coEchoHandsBtn')) $c('coEchoHandsBtn').onclick = () => { if (window.GhostHands) GhostHands.toggleQuick(); };
    if ($c('coChainHandsBtn')) $c('coChainHandsBtn').onclick = () => { if (window.GhostHands) GhostHands.toggleQuick(); };
    if (window.GhostHands && GhostHands.syncAllButtons) GhostHands.syncAllButtons();
    $c('coEchoStopBtn').onclick = stopAllCoachAudio;
    $c('coEchoMicBtn').onclick = toggleMicForCoach;

    $c('coChainBuildBtn').onclick = () => {
      stopAllCoachAudio();
      rebuildChainPlan(+$c('coChainBarA').value, +$c('coChainBarB').value, $c('coChainHand').value, +$c('coChainStartSpd').value);
    };
    $c('coChainStartBtn').onclick = startChainAttempt;
    $c('coChainStopBtn').onclick = stopAllCoachAudio;
    $c('coChainPracticeBtn').onclick = () => {
      const curStage = st.chain.stages[st.chain.stageIdx] || [st.chain.barA, st.chain.barB];
      const spd = SPEED_LADDER[st.chain.speedIdx] || 0.75;
      close();
      if (window.Practice && typeof Practice.focusWeakRange === 'function') {
        Practice.focusWeakRange(curStage[0], curStage[1], { mode: 'tempo', hand: st.chain.hand, speed: spd, autoStart: true });
      }
    };

    bindCanvasKeyTap('coEchoCanvas', st.echo);
    bindCanvasKeyTap('coChainCanvas', st.chain);

    // 電腦鍵盤輸入支援（於 Echo / Chain 錄音階段直接彈琴！）
    window.addEventListener('keydown', e => {
      if (!st.open) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.code === 'Space' && st.tab === 'drills') {
        if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
        e.preventDefault();
        if (!e.repeat && window.CoachDrills && CoachDrills.onPedalCC64) CoachDrills.onPedalCC64(127);
        return;
      }
      if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (typeof KeyMap !== 'undefined') {
        const m = KeyMap.get()[e.code];
        if (m != null) {
          e.preventDefault();
          if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
          if (typeof Live !== 'undefined') {
            Live.ready().then(() => { Live.on(m, 0.8); setTimeout(() => Live.off(m), 220); });
          }
          receiveNoteInput(m, 0.8, 'kb');
        }
      }
    });
    window.addEventListener('keyup', e => {
      if (st.open && e.code === 'Space' && st.tab === 'drills' && window.CoachDrills && CoachDrills.onPedalCC64) {
        CoachDrills.onPedalCC64(0);
      }
    });
  }

  function switchTab(tab) {
    stopAllCoachAudio();
    st.tab = tab;
    const tabs = $c('coTabs');
    if (tabs) tabs.querySelectorAll('.co-tab').forEach(b => b.classList.toggle('on', b.dataset.ctab === tab));
    if ($c('coTabPlan')) $c('coTabPlan').hidden = tab !== 'plan';
    if ($c('coTabEcho')) $c('coTabEcho').hidden = tab !== 'echo';
    if ($c('coTabChain')) $c('coTabChain').hidden = tab !== 'chain';
    if ($c('coTabDrills')) $c('coTabDrills').hidden = tab !== 'drills';
    if ($c('coTabProfile')) $c('coTabProfile').hidden = tab !== 'profile';

    const ctx = getScoreCtx();
    if (tab === 'echo' && ctx) {
      if (!st.echo.targets.length) {
        const a = +$c('coEchoBarA').value || 1;
        const b = +$c('coEchoBarB').value || Math.min(ctx.totalBars, 4);
        st.echo.targets = extractRangeNotes(ctx, a, b, $c('coEchoHand').value);
        st.echo.q0 = (a - 1) * ctx.B;
        st.echo.spq = 60 / (ctx.bpm * (+$c('coEchoSpeed').value || 0.85));
        st.echo.phaseDurSec = (b - a + 1) * ctx.B * st.echo.spq;
      }
      setTimeout(() => drawCoachCanvas($c('coEchoCanvas'), st.echo, 0, '🎧 按「開始示範」聽睇示範再模仿'), 30);
    } else if (tab === 'chain' && ctx) {
      if (!st.chain.stages.length) {
        rebuildChainPlan(+$c('coChainBarA').value || 1, +$c('coChainBarB').value || Math.min(ctx.totalBars, 4), $c('coChainHand').value, +$c('coChainStartSpd').value || 1);
      } else {
        setTimeout(() => refreshChainTargetsAndUI(), 30);
      }
    } else if (tab === 'drills' && ctx) {
      if (window.CoachDrills && CoachDrills.openDrill) {
        setTimeout(() => CoachDrills.openDrill(), 20);
      }
    } else if (tab === 'profile') {
      if (window.CoachProfile && CoachProfile.renderProfileTab) {
        setTimeout(() => CoachProfile.renderProfileTab(), 20);
      }
    }
  }

  function open(tab) {
    const ctx = getScoreCtx();
    if (!ctx) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載扒譜或撳「示範」），再啟動 AI 鋼琴教練！');
      return;
    }
    buildUI();
    if (typeof S !== 'undefined' && S && S.playing && typeof pause === 'function') pause();
    if (window.Assess && typeof Assess.close === 'function') Assess.close();

    st.open = true;
    if ($c('coSongTitle')) $c('coSongTitle').textContent = `AI 鋼琴教練 — 《${ctx.title}》`;
    if ($c('coMetaSub')) $c('coMetaSub').textContent = `全曲 ${ctx.totalBars} 小節 · 原速 ${Math.round(ctx.bpm)} BPM · 科學課表＋Listen & Echo＋倒推 3 連過關`;

    if ($c('coEchoBarA')) $c('coEchoBarA').max = ctx.totalBars;
    if ($c('coEchoBarB')) $c('coEchoBarB').max = ctx.totalBars;
    if ($c('coChainBarA')) $c('coChainBarA').max = ctx.totalBars;
    if ($c('coChainBarB')) $c('coChainBarB').max = ctx.totalBars;

    refreshPlan(false);
    // 預設以今日課表首要難段預填 Echo 與 Chain 範圍
    if (st.plan && st.plan.tasks.length >= 3) {
      const tE = st.plan.tasks[1], tC = st.plan.tasks[2];
      if ($c('coEchoBarA')) $c('coEchoBarA').value = tE.barA;
      if ($c('coEchoBarB')) $c('coEchoBarB').value = tE.barB;
      if ($c('coEchoHand')) $c('coEchoHand').value = tE.hand;
      rebuildChainPlan(tC.barA, tC.barB, tC.hand, tC.speedIdx != null ? tC.speedIdx : 1);
    }

    initMidiForCoach();
    if ($c('coachModal')) $c('coachModal').hidden = false;
    switchTab(tab || 'plan');
    if (window.GhostHands && GhostHands.syncAllButtons) GhostHands.syncAllButtons();
  }

  function close() {
    stopAllCoachAudio();
    stopMicForCoach();
    st.open = false;
    if ($c('coachModal')) $c('coachModal').hidden = true;
    if (window.GhostHands && GhostHands.syncAllButtons) GhostHands.syncAllButtons();
  }

  function bindTopButtons() {
    const b = $c('btnCoach');
    if (b) b.onclick = () => open('plan');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTopButtons);
  } else {
    bindTopButtons();
  }

  return {
    SPEED_LADDER,
    open,
    close,
    switchTab,
    getScoreCtx,
    redrawActiveStage() {
      if (!st.open) return;
      if (st.tab === 'echo') {
        const elapsed = st.echo.phase === 'idle' ? 0 : Math.max(0, (performance.now() - st.echo.phaseStartMs) / 1000);
        drawCoachCanvas($c('coEchoCanvas'), st.echo, elapsed, st.echo.phase === 'idle' ? '🎧 就緒（可按 F2 / ` 開關示範手）' : '');
      } else if (st.tab === 'chain') {
        const elapsed = st.chain.phase === 'idle' ? 0 : Math.max(0, (performance.now() - st.chain.phaseStartMs) / 1000);
        drawCoachCanvas($c('coChainCanvas'), st.chain, elapsed, st.chain.phase === 'idle' ? '🧱 倒推關卡就緒（可按 F2 / ` 開關示範手）' : '');
      }
    },
    extractRangeNotes,
    playClick,
    getMidiNames: () => st.midiNames.slice(),
    bumpActiveTask: delta => { if (st.activeTaskId) bumpTaskProgress(st.activeTaskId, delta); },
    diagnoseTopWeaknesses,
    buildDailyPlan,
    buildBackwardChainStages,
    advanceThreeInARow,
    evaluateEchoAttempt,
    runUnitTests
  };
})();
