/* ==================== v41 五大專項鋼琴技術實時特訓館 (js/coach_drills.js) ====================
   獨立外掛模組，整合入「🎓 AI 鋼琴教練」介面（新增「🔥 五大專項特訓」分頁並由 v40 課表一鍵直達）：
   1. ⚖️ 特訓 1：左右手聲部平衡實時儀表（Voicing Trainer）
      - 雙直立力度條（右手目標藍區、左手安全上限綠／紅線），即時跳動；左手超紅線蓋過右手即閃紅警示，連續達標數小節即過關
   2. ⚡ 特訓 2：快速跑動「附點節奏變體」特訓（Rhythm Variation Drill）
      - 自動抓取報告 Evenness 偏低段或樂譜最密 8/16 分音群，生成三關科學變體：
        關卡 A「長-短附點 (3:1)」→ 關卡 B「短-長反附點 (1:3)」→ 關卡 C「回復原譜平均 (1:1)」
      - 同步調整示範播放與跟練判定時值，練完即場對比均勻度（Evenness）提升
   3. 🤝 特訓 3：雙手落鍵齊整度特訓（Hand Sync Meter）
      - 自動排除 Rolled 琶音，畫出實時「早／齊／遲」毫秒指針（目標 ±25ms 綠區），每次合手落鍵即時讀出如「左手早咗 38ms」或「完美齊整」
   4. 🦶 特訓 4：切分踏板（Syncopated Pedal）視覺導引特訓
      - 對照樂譜和弦轉換點，顯示「踩下（藍）／換和弦即鬆（黃閃）／補踩（綠）」實時腳部節奏燈，透過 MIDI CC64（或空白鍵模擬）實時判定換踏板乾淨度
   5. 🌬️ 特訓 5：樂句動態弧線跟彈（Dynamic Arch Guide）
      - 在 Canvas 畫出每樂句理想「起音 → 推向高潮 → 句尾自然收細（Tapering）」波浪包絡帶，實時疊畫你的實際觸鍵力度線並計算貼合度
   ============================================================================================== */
window.CoachDrills = (() => {
  const EPS = 1e-4;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const std = a => {
    if (a.length < 2) return 0;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / a.length);
  };
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const fmtBars = (a, b) => a === b ? `第 ${a} 小節` : `第 ${a}–${b} 小節`;

  const DRILLS = {
    voicing: {
      id: 'voicing',
      icon: '⚖️',
      name: '左右手聲部平衡',
      short: 'Voicing 力度儀表',
      needsMidiVel: true,
      title: '⚖️ 左右手聲部平衡實時儀表（Voicing Trainer）',
      sub: '右手旋律保持於目標藍區、左手伴奏壓喺安全綠線下；左手一超過紅線蓋過右手即閃警示！'
    },
    rhythm: {
      id: 'rhythm',
      icon: '⚡',
      name: '附點節奏變體',
      short: '快跑均勻度三關',
      needsMidiVel: false,
      title: '⚡ 快速跑動「附點節奏變體」特訓（Rhythm Variation Drill）',
      sub: '關卡 A「長-短附點」→ 關卡 B「短-長反附點」→ 關卡 C「回復原譜平均」，練出粒粒平均清脆跑動！'
    },
    sync: {
      id: 'sync',
      icon: '🤝',
      name: '雙手落鍵齊整',
      short: '±25ms 齊整指針',
      needsMidiVel: false,
      title: '🤝 雙手與和弦落鍵齊整度特訓（Hand Sync Meter）',
      sub: '自動排除 Rolled 琶音，實時以毫秒指針量度左右手同拍落鍵誤差，目標鎖定 ±25ms 綠區！'
    },
    pedal: {
      id: 'pedal',
      icon: '🦶',
      name: '切分踏板導引',
      short: 'CC64 視覺節奏燈',
      needsMidiVel: false,
      needsPedal: true,
      title: '🦶 切分踏板（Syncopated Pedal）視覺導引特訓',
      sub: '跟住和弦轉換點嘅「踩下（藍）→ 換和弦即鬆（黃閃）→ 補踩（綠）」腳燈，杜絕換和弦疊濁！'
    },
    arch: {
      id: 'arch',
      icon: '🌬️',
      name: '樂句動態弧線',
      short: '高潮＋句尾收細',
      needsMidiVel: true,
      title: '🌬️ 樂句動態弧線跟彈（Dynamic Arch Guide）',
      sub: '跟住理想「起音 → 推向高潮 → 句尾自然收細（Tapering）」波浪包絡線彈奏，實時疊畫你的力度軌跡！'
    }
  };

  const st = {
    uiBuilt: false,
    drillId: 'voicing',
    barA: 1,
    barB: 4,
    speed: 0.80,
    phase: 'idle',         // 'idle' | 'demo' | 'countin' | 'run'
    rafId: 0,
    timers: [],
    phaseStartMs: 0,
    durSec: 8,
    q0: 0,
    spq: 0.65,
    targets: [],           // 原始目標音符（含 orn / stacc）
    varTargets: [],        // 附點變體後目標音符
    played: [],            // { pitch, vel, relSec, handGuess, source, qEst }
    pedalDown: false,
    pedalLog: [],          // { relSec, q, down, val }
    chordChanges: [],      // [{ q, relSec, bar, label }]
    pedalChangeResults: [],// [{ q, relSec, bar, status:'pending'|'clean'|'muddy', liftedAt }]

    // 特訓 1：Voicing 設定與即時讀數
    rhTargetMin: 74,
    rhTargetMax: 106,
    lhCap: 58,
    liveRhVel: 0,
    liveLhVel: 0,
    voicingViolations: 0,
    voicingCleanHits: 0,
    voicingHistory: [],    // [{ relSec, rh, lh, bad }]

    // 特訓 2：附點變體關卡
    rhythmStage: 'A',      // 'A' (長-短 3:1) | 'B' (短-長 1:3) | 'C' (回復平均 1:1)
    rhythmDone: { A: false, B: false, C: false },
    rhythmBaselineEven: null,
    rhythmLastEven: null,
    rhythmPairCount: 0,

    // 特訓 3：雙手齊整儀
    syncEvents: [],        // [{ q, rhT, lhT, diffMs, absMs, ok, text }] (diffMs = rhT - lhT; >0 = LH early)
    syncLastDiffMs: 0,
    syncLastText: '等待合手落鍵…',
    syncPendingCluster: [],// 暫存 120ms 內落鍵用於配對雙手

    // 特訓 5：樂句動態弧線
    archIdealPts: [],      // [{ relSec, q, vel, label }]
    archPlayedPts: [],     // [{ relSec, vel, pitch }]

    flashUntil: 0,
    flashKind: ''          // 'alert' | 'pass'
  };

  const $d = id => document.getElementById(id);

  /* ==================== 1. 科學演算法（純函數，供實戰與單元測試共用） ==================== */

  /**
   * 附點節奏變體轉換（Rhythm Variation Transform）：
   * 偵測相鄰成對嘅連續等長快速音符（8分或16分，時值 <= 0.55 拍且兩音等長），
   * - stage 'A'（長-短附點）：將每對 (d, d) 轉為 (1.5d, 0.5d) [比例 3:1 = 75%:25%]，總時長 2d 100% 不變！
   * - stage 'B'（短-長反附點）：轉為 (0.5d, 1.5d) [比例 1:3 = 25%:75%]，總時長 2d 100% 不變！
   * - stage 'C'（回復原譜平均）：維持原始 (d, d) [比例 1:1 = 50%:50%]。
   */
  function transformRhythmVariation(notes, stage) {
    const src = (notes || []).map(n => ({ ...n })).sort((a, b) => a.q - b.q || a.pitch - b.pitch);
    if (!src.length || stage === 'C') {
      return { notes: src, pairCount: countRapidPairs(src), stage: 'C' };
    }

    // 按起始拍位分組（容忍同拍雙音和弦同步變換）
    const groups = [];
    for (const n of src) {
      const last = groups[groups.length - 1];
      if (last && Math.abs(last.q - n.q) < 0.03) last.items.push(n);
      else groups.push({ q: n.q, items: [n] });
    }

    let pairCount = 0;
    const out = [];
    let i = 0;
    while (i < groups.length) {
      if (i + 1 < groups.length) {
        const g1 = groups[i], g2 = groups[i + 1];
        const d1 = g2.q - g1.q;
        const g3 = groups[i + 2];
        const d2 = g3 ? (g3.q - g2.q) : Math.max(0.125, g2.items[0].e - g2.q);
        // 條件：成對連續 8 分 (0.5) 或 16 分 (0.25) 等長音符
        if (d1 >= 0.18 && d1 <= 0.56 && Math.abs(d2 - d1) <= 0.08) {
          const pairDur = d1 + d2;
          const firstDur = stage === 'A' ? pairDur * 0.75 : pairDur * 0.25;
          const secondDur = pairDur - firstDur;
          for (const it of g1.items) {
            out.push({ ...it, q: g1.q, e: g1.q + firstDur, origQ: it.q });
          }
          for (const it of g2.items) {
            out.push({ ...it, q: g1.q + firstDur, e: g1.q + firstDur + secondDur, origQ: it.q });
          }
          pairCount++;
          i += 2;
          continue;
        }
      }
      for (const it of groups[i].items) out.push({ ...it, origQ: it.q });
      i++;
    }
    return { notes: out, pairCount, stage };
  }

  function countRapidPairs(notes) {
    const qs = [...new Set((notes || []).map(n => Math.round(n.q * 16) / 16))].sort((a, b) => a - b);
    let cnt = 0, i = 0;
    while (i + 1 < qs.length) {
      const d1 = qs[i + 1] - qs[i];
      const d2 = (i + 2 < qs.length) ? (qs[i + 2] - qs[i + 1]) : d1;
      if (d1 >= 0.18 && d1 <= 0.56 && Math.abs(d2 - d1) <= 0.08) { cnt++; i += 2; }
      else i++;
    }
    return cnt;
  }

  // 判斷單次 Voicing 雙手力度（純函數）
  function judgeVoicingSample(rhVel, lhVel, rhMin = 74, lhCap = 58) {
    const overpower = (lhVel > lhCap) || (rhVel > 0 && lhVel >= rhVel - 4);
    const rhTooSoft = (rhVel > 0 && rhVel < rhMin - 10);
    const ok = !overpower && !rhTooSoft;
    const diff = Math.round(rhVel - lhVel);
    let status = 'ok', msg = `✓ 右唱左輕（右 ${Math.round(rhVel)} vs 左 ${Math.round(lhVel)}，差 +${diff}）`;
    if (overpower) {
      status = 'alert';
      msg = `⚠️ 左手過重！（左 ${Math.round(lhVel)} 超過安全上限 ${lhCap}，請即刻放輕左手）`;
    } else if (rhTooSoft) {
      status = 'warn';
      msg = `右手旋律偏細聲（${Math.round(rhVel)}），可稍增指尖支撐令主旋律浮出！`;
    }
    return { ok, overpower, status, diff, msg };
  }

  // 判斷單次雙手同拍齊整度（純函數，目標 ±25ms 綠區）
  function judgeHandSyncPair(rhMs, lhMs, tolMs = 25) {
    const diffMs = Math.round(rhMs - lhMs); // >0: LH earlier than RH; <0: RH earlier than LH
    const absMs = Math.abs(diffMs);
    const ok = absMs <= tolMs;
    const near = !ok && absMs <= 45;
    let text;
    if (absMs <= 12) text = `✓ 完美齊整（±${absMs}ms）`;
    else if (ok) text = `✓ 齊整達標（${diffMs > 0 ? '左手微早' : '右手微早'} ${absMs}ms）`;
    else if (diffMs > 0) text = `左手早咗 ${absMs}ms（右手遲落）`;
    else text = `右手早咗 ${absMs}ms（左手遲落）`;
    return { diffMs, absMs, ok, near, text };
  }

  // 判斷切分踏板是否於換和弦窗口乾淨鬆開再補踩（純函數）
  function judgeSyncopatedPedalChange(chordQ, pedalLog, winQ = 0.42) {
    // 找出在 chordQ - winQ .. chordQ + winQ 內有冇鬆踏板（down=false）
    const lifted = pedalLog.some(p => !p.down && p.q >= chordQ - winQ && p.q <= chordQ + winQ);
    // 檢查換和弦前係咪正踩住踏板
    let downBefore = false;
    for (const p of pedalLog) {
      if (p.q < chordQ - winQ) downBefore = !!p.down;
    }
    if (!downBefore) {
      // 換和弦前冇踩住，自然唔會濁；若之後有補踩更好
      const pressedAfter = pedalLog.some(p => p.down && p.q >= chordQ - 0.1 && p.q <= chordQ + 0.8);
      return { clean: true, status: pressedAfter ? 'clean' : 'dry', reason: pressedAfter ? '✓ 乾淨補踩' : '✓ 無疊濁' };
    }
    if (lifted) {
      return { clean: true, status: 'clean', reason: '✓ 換和弦及時鬆踏板（乾淨！）' };
    }
    return { clean: false, status: 'muddy', reason: '🔴 跨和弦未鬆踏板（和聲疊濁！）' };
  }

  // 計算樂句理想動態弧線（起音 → 推向高潮 → 句尾自然收細 Tapering）
  function buildIdealDynamicArch(targets, q0, spq, durSec) {
    if (!targets || !targets.length) return [];
    const rh = targets.filter(t => t.hand === 'RH');
    const pool = rh.length >= 2 ? rh : targets;
    const pitches = pool.map(t => t.pitch);
    const minP = Math.min(...pitches), maxP = Math.max(...pitches);
    const pSpan = Math.max(4, maxP - minP);

    // 找出高潮位置（最高音所在相對進度 0.35..0.78，或預設 0.62）
    let peakFrac = 0.62, bestP = -1;
    for (const t of pool) {
      const f = clamp(((t.q - q0) * spq) / Math.max(0.5, durSec), 0, 1);
      if (t.pitch > bestP && f >= 0.25 && f <= 0.85) { bestP = t.pitch; peakFrac = f; }
    }

    const pts = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const f = i / N;
      const relSec = f * durSec;
      const q = q0 + relSec / Math.max(0.05, spq);
      // 基礎鐘形樂句弧線：起音 ~66 → 高潮 peak ~96 → 句尾自然收細 Tapering ~56
      let env;
      if (f <= peakFrac) {
        const u = f / Math.max(0.08, peakFrac);
        env = 66 + Math.sin(u * Math.PI * 0.5) * 30;
      } else {
        const u = (f - peakFrac) / Math.max(0.08, 1 - peakFrac);
        env = 96 - Math.pow(u, 1.15) * 40;
      }
      // 依該時刻附近旋律音高微調起伏
      const near = pool.find(t => Math.abs((t.q - q0) * spq - relSec) <= spq * 0.6);
      if (near) {
        env += ((near.pitch - minP) / pSpan - 0.5) * 10;
      }
      pts.push({ relSec, q, vel: Math.round(clamp(env, 46, 108)), f });
    }
    return pts;
  }

  function scoreArchAdherence(idealPts, playedPts) {
    if (!idealPts.length || playedPts.length < 3) return { score: 0, taperOk: false, avgErr: 99 };
    const errs = [];
    for (const pp of playedPts) {
      let best = idealPts[0], bd = Infinity;
      for (const ip of idealPts) {
        const d = Math.abs(ip.relSec - pp.relSec);
        if (d < bd) { bd = d; best = ip; }
      }
      errs.push(Math.abs(pp.vel - best.vel));
    }
    const avgErr = mean(errs);
    const score = Math.round(clamp(100 - Math.max(0, avgErr - 7) * 2.1, 20, 100));
    const endPts = playedPts.filter(p => p.relSec >= idealPts[idealPts.length - 1].relSec * 0.78);
    const midPts = playedPts.filter(p => p.relSec >= idealPts[idealPts.length - 1].relSec * 0.25 && p.relSec < idealPts[idealPts.length - 1].relSec * 0.78);
    const taperOk = endPts.length > 0 && midPts.length > 0 && (mean(midPts.map(x => x.vel)) - mean(endPts.map(x => x.vel)) >= 4);
    return { score, taperOk, avgErr: Math.round(avgErr) };
  }

  /* ==================== 2. 樂譜和弦點擷取（供切分踏板特訓用） ==================== */
  function extractChordChanges(ctx, barA, barB, q0, spq) {
    const B = ctx.B || 4;
    const out = [];
    const V = (typeof S !== 'undefined' && S && S.arr) ? S.arr : null;
    const NOTE_N = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
    let lastSig = null;

    if (V && Array.isArray(V.chords)) {
      for (let b = barA - 1; b < barB; b++) {
        const list = V.chords[b] || [];
        for (const c of list) {
          if (!c) continue;
          const sig = `${c.root}|${c.suf || ''}|${c.bass ?? c.root}`;
          const cq = b * B + (c.step || 0) / 4;
          if (sig !== lastSig) {
            out.push({
              q: cq,
              relSec: (cq - q0) * spq,
              bar: b + 1,
              label: c.name || (NOTE_N[((c.root % 12) + 12) % 12] + (c.suf || ''))
            });
            lastSig = sig;
          }
        }
      }
    }
    if (out.length < 2) {
      out.length = 0;
      for (let b = barA - 1; b < barB; b++) {
        const cq = b * B;
        const lhIn = ctx.lh.filter(n => Math.floor((n.s / 4) / B + EPS) === b);
        const lo = lhIn.length ? Math.min(...lhIn.map(n => n.pitch)) : null;
        out.push({
          q: cq,
          relSec: (cq - q0) * spq,
          bar: b + 1,
          label: lo != null ? (`低音 ${NOTE_N[((lo % 12) + 12) % 12]}`) : `第 ${b + 1} 小節`
        });
      }
    }
    return out;
  }

  // 自動為特訓 2 揀選最密集連續八分／十六分跑動段落（優先報告 evenness.worstRunBars）
  function pickBestBarsForDrill(drillId, ctx) {
    const maxB = ctx.totalBars || 4;
    const rep = (window.Assess && typeof Assess.getLastReport === 'function') ? Assess.getLastReport() : null;
    const useRep = rep && rep.title === ctx.title ? rep : null;
    const arch = useRep && useRep.musicalArch;
    const tech = useRep && useRep.exam && useRep.exam.tech;

    if (drillId === 'voicing' && arch && arch.heavyLhBars && arch.heavyLhBars.length) {
      const a = arch.heavyLhBars[0];
      return [a, clamp(a + 3, a, maxB)];
    }
    if (drillId === 'rhythm') {
      if (arch && arch.evenness && arch.evenness.worstRunBars) {
        const [a, b] = arch.evenness.worstRunBars;
        return [clamp(a, 1, maxB), clamp(Math.max(b, a + 1), a, maxB)];
      }
      // 掃描全曲搵連續 8/16 分音符最多嘅 2 小節
      let bestA = 1, bestCnt = -1;
      for (let a = 1; a <= Math.max(1, maxB - 1); a++) {
        const ns = extractNotesWithMeta(ctx, a, Math.min(maxB, a + 1), 'rh');
        const c = countRapidPairs(ns);
        if (c > bestCnt) { bestCnt = c; bestA = a; }
      }
      return [bestA, Math.min(maxB, bestA + 1)];
    }
    if (drillId === 'pedal' && tech && tech.pedal && tech.pedal.blurredBars && tech.pedal.blurredBars.length) {
      const a = tech.pedal.blurredBars[0];
      return [a, clamp(a + 3, a, maxB)];
    }
    if (drillId === 'arch' && arch && arch.climax && arch.climax.climaxBars) {
      return arch.climax.climaxBars;
    }
    return [1, Math.min(maxB, 4)];
  }

  function extractNotesWithMeta(ctx, barA, barB, hand) {
    const B = ctx.B || 4;
    const a = clamp(Math.round(barA || 1), 1, ctx.totalBars);
    const b = clamp(Math.round(barB || a), a, ctx.totalBars);
    const qMin = (a - 1) * B - EPS;
    const qMax = b * B - EPS;
    const wantRH = !hand || hand === 'both' || hand === 'rh';
    const wantLH = !hand || hand === 'both' || hand === 'lh';
    const out = [];
    const push = (list, hName) => {
      for (const n of (list || [])) {
        const q = n.s / 4, e = Math.max(q + 0.125, n.e / 4);
        if (q < qMin || q >= qMax) continue;
        out.push({
          id: n.id, pitch: n.pitch, hand: hName, q, e,
          bar: clamp(Math.floor(q / B + EPS), 0, ctx.totalBars - 1),
          vel: n.vel || (hName === 'RH' ? 86 : 56),
          stacc: !!n.stacc, orn: n.orn || null
        });
      }
    };
    if (wantRH) push(ctx.rh, 'RH');
    if (wantLH) push(ctx.lh, 'LH');
    out.sort((x, y) => x.q - y.q || x.pitch - y.pitch);
    return out;
  }

  /* ==================== 3. 五大專項實時 Canvas 視覺化渲染 ==================== */
  function setupCanvas(canvas) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(320, canvas.clientWidth || 760);
    const H = 256;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, W, H };
  }

  function drawDrillCanvas(curRelSec) {
    const canvas = $d('cdCanvas');
    if (!canvas) return;
    const { ctx, W, H } = setupCanvas(canvas);
    ctx.clearRect(0, 0, W, H);

    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#07101c');
    bg.addColorStop(1, '#0b1828');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 柔和衰減即時雙力度條視覺
    if (st.phase !== 'idle') {
      st.liveRhVel *= 0.965;
      st.liveLhVel *= 0.965;
    }

    if (st.drillId === 'voicing') drawVoicingCanvas(ctx, W, H, curRelSec);
    else if (st.drillId === 'rhythm') drawRhythmCanvas(ctx, W, H, curRelSec);
    else if (st.drillId === 'sync') drawSyncCanvas(ctx, W, H, curRelSec);
    else if (st.drillId === 'pedal') drawPedalCanvas(ctx, W, H, curRelSec);
    else if (st.drillId === 'arch') drawArchCanvas(ctx, W, H, curRelSec);
  }

  // 特訓 1 畫面：雙直立力度條 ＋ 歷史平衡軌跡
  function drawVoicingCanvas(ctx, W, H, curRelSec) {
    const padT = 26, padB = 34;
    const meterH = H - padT - padB;
    const barW = 74;
    const lhX = 56, rhX = 170;
    const yOf = v => padT + meterH * (1 - clamp(v, 0, 127) / 127);

    // 左手直立槽
    ctx.fillStyle = '#0c1826';
    ctx.strokeStyle = '#253c54';
    ctx.lineWidth = 1.5;
    ctx.fillRect(lhX, padT, barW, meterH);
    ctx.strokeRect(lhX, padT, barW, meterH);

    // 左手安全綠區（0 .. lhCap）與警戒紅線
    const yCap = yOf(st.lhCap);
    ctx.fillStyle = 'rgba(16,185,129,0.16)';
    ctx.fillRect(lhX + 1, yCap, barW - 2, padT + meterH - yCap);
    ctx.fillStyle = 'rgba(239,68,68,0.12)';
    ctx.fillRect(lhX + 1, padT, barW - 2, yCap - padT);

    // 左手即時力度柱
    const lhOver = st.liveLhVel > st.lhCap;
    const yLh = yOf(st.liveLhVel);
    ctx.fillStyle = lhOver ? '#ef4444' : '#a78bfa';
    ctx.fillRect(lhX + 10, yLh, barW - 20, Math.max(0, padT + meterH - yLh));

    // 左手警戒紅線
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(lhX - 8, yCap); ctx.lineTo(lhX + barW + 8, yCap); ctx.stroke();

    // 右手直立槽
    ctx.fillStyle = '#0c1826';
    ctx.strokeStyle = '#253c54';
    ctx.lineWidth = 1.5;
    ctx.fillRect(rhX, padT, barW, meterH);
    ctx.strokeRect(rhX, padT, barW, meterH);

    // 右手目標藍區（rhTargetMin .. rhTargetMax）
    const yRhHi = yOf(st.rhTargetMax), yRhLo = yOf(st.rhTargetMin);
    ctx.fillStyle = 'rgba(56,189,248,0.22)';
    ctx.fillRect(rhX + 1, yRhHi, barW - 2, yRhLo - yRhHi);
    ctx.strokeStyle = '#38bdf8';
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(rhX + 1, yRhHi, barW - 2, yRhLo - yRhHi);
    ctx.setLineDash([]);

    // 右手即時力度柱
    const yRh = yOf(st.liveRhVel);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(rhX + 10, yRh, barW - 20, Math.max(0, padT + meterH - yRh));

    // 底部標籤
    ctx.textAlign = 'center';
    ctx.font = '700 12px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillStyle = lhOver ? '#fca5a5' : '#ddd6fe';
    ctx.fillText(`左手伴奏 (${Math.round(st.liveLhVel)})`, lhX + barW / 2, H - 12);
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(`右手旋律 (${Math.round(st.liveRhVel)})`, rhX + barW / 2, H - 12);

    ctx.fillStyle = '#fca5a5';
    ctx.font = '700 10.5px sans-serif';
    ctx.fillText(`上限 ${st.lhCap}`, lhX + barW / 2, yCap - 6);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`目標區 ${st.rhTargetMin}–${st.rhTargetMax}`, rhX + barW / 2, yRhHi - 6);

    // 右半區：實時平衡時間軌跡
    const gx = 288, gw = Math.max(120, W - gx - 20);
    ctx.fillStyle = '#091420';
    ctx.strokeStyle = '#203347';
    ctx.fillRect(gx, padT, gw, meterH);
    ctx.strokeRect(gx, padT, gw, meterH);

    // 警戒線與目標區延伸
    ctx.strokeStyle = 'rgba(239,68,68,0.45)';
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(gx, yCap); ctx.lineTo(gx + gw, yCap); ctx.stroke();
    ctx.setLineDash([]);

    const hist = st.voicingHistory.slice(-24);
    if (hist.length) {
      hist.forEach((h, i) => {
        const px = gx + 14 + (hist.length === 1 ? gw * 0.5 : (i / Math.max(1, hist.length - 1)) * (gw - 28));
        if (h.lh > 0) {
          ctx.beginPath(); ctx.arc(px, yOf(h.lh), h.bad ? 5.2 : 3.6, 0, Math.PI * 2);
          ctx.fillStyle = h.bad ? '#ef4444' : '#c084fc'; ctx.fill();
        }
        if (h.rh > 0) {
          ctx.beginPath(); ctx.arc(px, yOf(h.rh), 4.2, 0, Math.PI * 2);
          ctx.fillStyle = '#38bdf8'; ctx.fill();
        }
      });
    } else {
      ctx.fillStyle = '#7f99af';
      ctx.font = '12.5px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText('彈奏電鋼琴時，左右手力度點會即時繪製於此（藍點在上、紫點喺紅線下 = 過關！）', gx + gw / 2, padT + meterH / 2);
    }
    ctx.fillStyle = '#9bb4c9';
    ctx.font = '700 11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('即時平衡軌跡（藍＝右手 · 紫＝左手 · 紅＝左手超線警示）', gx + gw / 2, H - 12);
  }

  // 特訓 2 畫面：附點節奏變體滾動時間軸（顯示長-短 / 短-長 / 平均方塊＋用戶落鍵）
  function drawRhythmCanvas(ctx, W, H, curRelSec) {
    const padL = 32, padR = 20, padT = 36, padB = 34;
    const pw = W - padL - padR;
    const laneH = H - padT - padB;
    const tot = Math.max(0.8, st.durSec);
    const xOf = sec => padL + clamp(sec / tot, 0, 1) * pw;

    const stTitle = st.rhythmStage === 'A'
      ? '關卡 A：長-短附點 (3:1 · 75% / 25%)'
      : st.rhythmStage === 'B'
        ? '關卡 B：短-長反附點 (1:3 · 25% / 75%)'
        : '關卡 C：回復原譜平均跑動 (1:1 · 50% / 50%)';
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 13px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${stTitle}  （偵測到 ${st.rhythmPairCount} 組快速音群）`, padL, 22);

    // 拍子背景線
    const ctxScore = window.Coach && Coach.getScoreCtx ? Coach.getScoreCtx() : null;
    const B = (ctxScore && ctxScore.B) || 4;
    const totalBeats = Math.max(1, Math.round(tot / st.spq));
    for (let b = 0; b <= totalBeats; b++) {
      const bx = xOf(b * st.spq);
      ctx.strokeStyle = b % B === 0 ? 'rgba(56,189,248,0.34)' : 'rgba(148,163,184,0.14)';
      ctx.lineWidth = b % B === 0 ? 1.5 : 1;
      ctx.beginPath(); ctx.moveTo(bx, padT); ctx.lineTo(bx, padT + laneH); ctx.stroke();
    }

    // 繪製變體目標音符塊（上半軌道）
    const notes = st.varTargets.length ? st.varTargets : st.targets;
    const ps = notes.map(n => n.pitch);
    const minP = ps.length ? Math.min(...ps) : 60;
    const maxP = ps.length ? Math.max(...ps) : 72;
    const spanP = Math.max(6, maxP - minP);

    for (const tn of notes) {
      const ts = (tn.q - st.q0) * st.spq;
      const te = (tn.e - st.q0) * st.spq;
      const x1 = xOf(ts), x2 = Math.max(x1 + 5, xOf(te) - 2);
      const y = padT + laneH * 0.12 + (1 - (tn.pitch - minP) / spanP) * (laneH * 0.56);
      const isNow = curRelSec >= ts && curRelSec <= te;
      ctx.fillStyle = isNow ? '#5eead4' : (st.rhythmStage === 'A' ? '#38bdf8' : st.rhythmStage === 'B' ? '#a78bfa' : '#10b981');
      ctx.fillRect(x1, y - 7, x2 - x1, 14);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.strokeRect(x1, y - 7, x2 - x1, 14);
    }

    // 繪製用戶實際落鍵點（底部軌道）
    const py = padT + laneH * 0.86;
    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.beginPath(); ctx.moveTo(padL, py); ctx.lineTo(padL + pw, py); ctx.stroke();
    for (const pn of st.played) {
      const px = xOf(pn.relSec);
      ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#facc15'; ctx.fill();
    }

    // 播放／錄音進度線
    if (st.phase === 'demo' || st.phase === 'run') {
      const lx = xOf(curRelSec);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(lx, padT - 4); ctx.lineTo(lx, padT + laneH + 4); ctx.stroke();
    }

    ctx.fillStyle = '#90a9be';
    ctx.font = '11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('上方彩色塊＝本關變體目標時值（長塊按穩、短塊急跳） · 底部黃點＝你嘅實際落鍵', W / 2, H - 11);
  }

  // 特訓 3 畫面：半圓形 ±80ms 毫秒齊整度指針儀表（中央 ±25ms 綠區）
  function drawSyncCanvas(ctx, W, H) {
    const cx = W * 0.34, cy = H * 0.78, R = Math.min(W * 0.24, H * 0.62);

    // 畫半圓刻度盤（-80ms .. +80ms）
    const angOf = ms => -Math.PI + ((clamp(ms, -80, 80) + 80) / 160) * Math.PI;
    const drawArcBand = (aMs, bMs, col, lw) => {
      ctx.beginPath();
      ctx.arc(cx, cy, R, angOf(aMs), angOf(bMs));
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    drawArcBand(-80, -45, 'rgba(239,68,68,0.45)', 18);
    drawArcBand(-45, -25, 'rgba(245,158,11,0.5)', 18);
    drawArcBand(-25, 25, 'rgba(16,185,129,0.75)', 22);
    drawArcBand(25, 45, 'rgba(245,158,11,0.5)', 18);
    drawArcBand(45, 80, 'rgba(239,68,68,0.45)', 18);

    // 刻度文字
    ctx.font = '700 11px sans-serif';
    ctx.fillStyle = '#9bb4c9';
    ctx.textAlign = 'center';
    for (const ms of [-80, -25, 0, 25, 80]) {
      const a = angOf(ms);
      const tx = cx + Math.cos(a) * (R + 22);
      const ty = cy + Math.sin(a) * (R + 22);
      ctx.fillText(ms === 0 ? '0ms 齊' : `${ms > 0 ? '+' : ''}${ms}`, tx, ty);
    }
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('← 右手早', cx - R * 0.72, cy + 24);
    ctx.fillText('左手早 →', cx + R * 0.72, cy + 24);

    // 實時指針
    const needleA = angOf(st.syncLastDiffMs || 0);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needleA) * (R - 14), cy + Math.sin(needleA) * (R - 14));
    ctx.strokeStyle = Math.abs(st.syncLastDiffMs) <= 25 ? '#34d399' : (Math.abs(st.syncLastDiffMs) <= 45 ? '#fbbf24' : '#f87171');
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fillStyle = '#f8fafc'; ctx.fill();

    // 指針中央讀數
    ctx.fillStyle = '#f1f9ff';
    ctx.font = '800 15px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(st.syncLastText, cx, cy + 42);

    // 右側最近 10 次合手紀錄柱狀條
    const rx = W * 0.62, rw = W - rx - 22, ry = 26, rh = H - 56;
    ctx.fillStyle = '#091420';
    ctx.strokeStyle = '#213448';
    ctx.lineWidth = 1.2;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    const midX = rx + rw / 2;
    ctx.strokeStyle = 'rgba(16,185,129,0.45)';
    ctx.beginPath(); ctx.moveTo(midX, ry); ctx.lineTo(midX, ry + rh); ctx.stroke();

    const rec = st.syncEvents.slice(-8);
    rec.forEach((ev, idx) => {
      const y = ry + 18 + idx * 22;
      const dx = clamp(ev.diffMs / 80, -1, 1) * (rw * 0.44);
      ctx.fillStyle = ev.ok ? '#10b981' : ev.near ? '#f59e0b' : '#ef4444';
      ctx.fillRect(Math.min(midX, midX + dx), y - 6, Math.max(4, Math.abs(dx)), 12);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '10.5px sans-serif';
      ctx.textAlign = dx >= 0 ? 'left' : 'right';
      ctx.fillText(`${ev.diffMs > 0 ? '+' : ''}${ev.diffMs}ms`, midX + dx + (dx >= 0 ? 5 : -5), y + 4);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#9bb4c9';
    ctx.font = '700 11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('最近合手誤差條（綠＝±25ms 達標）', midX, H - 10);
  }

  // 特訓 4 畫面：切分踏板三色腳部節奏燈 ＋ 和弦換踏板時間軸
  function drawPedalCanvas(ctx, W, H, curRelSec) {
    const lampX = 116, lampY = 112, lampR = 62;
    const chs = st.chordChanges || [];
    const nearCh = chs.find(c => Math.abs(c.relSec - curRelSec) <= st.spq * 0.42);
    const justAfter = chs.find(c => (curRelSec - c.relSec) > st.spq * 0.42 && (curRelSec - c.relSec) <= st.spq * 1.1);

    let lampCol = '#0284c7', lampBg = 'rgba(2,132,199,0.22)', lampTxt = '踩下延音', subTxt = '保持踏板共鳴';
    if (st.phase === 'idle') {
      lampCol = '#38bdf8'; lampBg = 'rgba(56,189,248,0.16)'; lampTxt = '準備就緒'; subTxt = 'CC64 / 空白鍵';
    } else if (nearCh) {
      lampCol = '#facc15'; lampBg = 'rgba(250,204,21,0.34)'; lampTxt = '⚡ 即鬆踏板！'; subTxt = `換和弦：${nearCh.label}`;
    } else if (justAfter) {
      lampCol = '#10b981'; lampBg = 'rgba(16,185,129,0.28)'; lampTxt = '↓ 補踩下去'; subTxt = '切分踏板回踩';
    }

    // 大型腳部節奏燈
    ctx.beginPath(); ctx.arc(lampX, lampY, lampR, 0, Math.PI * 2);
    ctx.fillStyle = lampBg; ctx.fill();
    ctx.strokeStyle = lampCol; ctx.lineWidth = 4; ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 17px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(lampTxt, lampX, lampY - 4);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '12px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(subTxt, lampX, lampY + 20);

    // 當前腳部實際狀態（CC64）
    ctx.fillStyle = st.pedalDown ? '#38bdf8' : '#94a3b8';
    ctx.font = '700 13px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(st.pedalDown ? '🦶 你的踏板：踩住中 (DOWN)' : '🦶 你的踏板：已鬆開 (UP)', lampX, H - 24);

    // 右側時間軸：和弦轉換點（黃閃區）＋ 實際踏板踩住藍條 ＋ 換踏板對錯燈
    const tx = 220, tw = Math.max(160, W - tx - 24), ty = 34, th = H - 72;
    const tot = Math.max(1, st.durSec);
    const xOf = sec => tx + clamp(sec / tot, 0, 1) * tw;

    ctx.fillStyle = '#091420';
    ctx.strokeStyle = '#22364c';
    ctx.lineWidth = 1.2;
    ctx.fillRect(tx, ty, tw, th);
    ctx.strokeRect(tx, ty, tw, th);

    for (const c of chs) {
      const cx = xOf(c.relSec);
      const winPx = Math.max(8, (st.spq * 0.42 / tot) * tw);
      ctx.fillStyle = 'rgba(250,204,21,0.16)';
      ctx.fillRect(cx - winPx, ty, winPx * 2, th);
      ctx.strokeStyle = 'rgba(250,204,21,0.65)';
      ctx.beginPath(); ctx.moveTo(cx, ty); ctx.lineTo(cx, ty + th); ctx.stroke();

      ctx.fillStyle = '#fde68a';
      ctx.font = '700 11px sans-serif';
      ctx.fillText(c.label, cx, ty - 8);
    }

    // 畫出用戶實際 CC64 踩住區間（中層藍條）
    const pedY = ty + th * 0.56;
    let openSec = null;
    for (const pe of st.pedalLog) {
      if (pe.down && openSec == null) openSec = pe.relSec;
      else if (!pe.down && openSec != null) {
        ctx.fillStyle = 'rgba(56,189,248,0.72)';
        ctx.fillRect(xOf(openSec), pedY - 12, Math.max(3, xOf(pe.relSec) - xOf(openSec)), 24);
        openSec = null;
      }
    }
    if (openSec != null && st.phase === 'run') {
      ctx.fillStyle = 'rgba(56,189,248,0.72)';
      ctx.fillRect(xOf(openSec), pedY - 12, Math.max(3, xOf(curRelSec) - xOf(openSec)), 24);
    }

    // 已判定嘅和弦換踏板結果圓點
    for (const res of st.pedalChangeResults) {
      const rx = xOf(res.relSec);
      ctx.beginPath(); ctx.arc(rx, ty + th - 16, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = res.status === 'clean' ? '#10b981' : res.status === 'muddy' ? '#ef4444' : '#475569';
      ctx.fill();
    }

    // 進度紅線
    if (st.phase === 'run' || st.phase === 'demo') {
      const lx = xOf(curRelSec);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(lx, ty); ctx.lineTo(lx, ty + th); ctx.stroke();
    }
    ctx.fillStyle = '#9bb4c9';
    ctx.font = '11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('黃色帶＝換和弦鬆踏板窗口（藍條需喺黃帶斷開再重踩）· 鍵盤 Space 亦可模擬踏板', tx + tw / 2, H - 12);
  }

  // 特訓 5 畫面：理想樂句動態波浪包絡線 ＋ 實時疊畫實際觸鍵力度線
  function drawArchCanvas(ctx, W, H, curRelSec) {
    const padL = 42, padR = 20, padT = 28, padB = 34;
    const pw = W - padL - padR, ph = H - padT - padB;
    const tot = Math.max(1, st.durSec);
    const xOf = sec => padL + clamp(sec / tot, 0, 1) * pw;
    const yOf = v => padT + ph * (1 - clamp(v, 0, 127) / 127);

    // 力度水平參考線
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const [v, lbl] of [[38, 'p'], [68, 'mp/mf'], [96, 'f'], [118, 'ff']]) {
      const y = yOf(v);
      ctx.strokeStyle = 'rgba(148,163,184,0.16)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#8aa1b4';
      ctx.fillText(lbl, padL - 6, y);
    }

    // 繪製理想樂句波浪包絡帶（±10 力度寬容光帶 + 理想主線）
    const ideal = st.archIdealPts || [];
    if (ideal.length >= 2) {
      ctx.beginPath();
      ideal.forEach((pt, i) => i === 0 ? ctx.moveTo(xOf(pt.relSec), yOf(pt.vel + 11)) : ctx.lineTo(xOf(pt.relSec), yOf(pt.vel + 11)));
      for (let i = ideal.length - 1; i >= 0; i--) ctx.lineTo(xOf(ideal[i].relSec), yOf(ideal[i].vel - 11));
      ctx.closePath();
      ctx.fillStyle = 'rgba(56,189,248,0.18)';
      ctx.fill();

      ctx.beginPath();
      ideal.forEach((pt, i) => i === 0 ? ctx.moveTo(xOf(pt.relSec), yOf(pt.vel)) : ctx.lineTo(xOf(pt.relSec), yOf(pt.vel)));
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 標示「起音」「高潮」「句尾收細」
      const peakPt = ideal.reduce((a, b) => b.vel > a.vel ? b : a, ideal[0]);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '700 11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText('起音', xOf(ideal[0].relSec) + 18, yOf(ideal[0].vel) - 16);
      ctx.fillText('⛰️ 高潮頂點', xOf(peakPt.relSec), Math.max(14, yOf(peakPt.vel) - 16));
      ctx.fillText('🌬️ 句尾收細', xOf(ideal[ideal.length - 1].relSec) - 34, yOf(ideal[ideal.length - 1].vel) - 16);
    }

    // 疊畫用戶實際觸鍵力度線（亮金橙實線）
    const played = st.archPlayedPts || [];
    if (played.length >= 2) {
      ctx.beginPath();
      played.forEach((pt, i) => i === 0 ? ctx.moveTo(xOf(pt.relSec), yOf(pt.vel)) : ctx.lineTo(xOf(pt.relSec), yOf(pt.vel)));
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
    for (const pt of played) {
      ctx.beginPath(); ctx.arc(xOf(pt.relSec), yOf(pt.vel), 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fde047'; ctx.fill();
    }

    if (st.phase === 'demo' || st.phase === 'run') {
      const lx = xOf(curRelSec);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(lx, padT); ctx.lineTo(lx, padT + ph); ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#9bb4c9';
    ctx.font = '11.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('藍色光帶＝理想樂句動態弧線 · 金橙線＝你嘅實際觸鍵力度軌跡', W / 2, H - 11);
  }

  /* ==================== 4. 特訓啟動、示範播放與實時輸入處理 ==================== */
  function stopDrill() {
    if (st.rafId) { cancelAnimationFrame(st.rafId); st.rafId = 0; }
    for (const id of st.timers) clearTimeout(id);
    st.timers = [];
    st.phase = 'idle';
    if (typeof sampler !== 'undefined' && sampler) {
      try { sampler.releaseAll(); } catch (e) {}
    }
    updateDrillControls();
  }

  function prepareDrillData() {
    const ctx = window.Coach && Coach.getScoreCtx ? Coach.getScoreCtx() : null;
    if (!ctx) return false;
    st.barA = clamp(+$d('cdBarA').value || 1, 1, ctx.totalBars);
    st.barB = clamp(+$d('cdBarB').value || st.barA, st.barA, Math.min(ctx.totalBars, st.barA + 7));
    st.speed = clamp(+$d('cdSpeed').value || 0.80, 0.5, 1.1);
    $d('cdBarA').value = st.barA;
    $d('cdBarB').value = st.barB;

    const hand = st.drillId === 'rhythm' ? 'rh' : 'both';
    st.targets = extractNotesWithMeta(ctx, st.barA, st.barB, hand);
    if (!st.targets.length) st.targets = extractNotesWithMeta(ctx, st.barA, st.barB, 'both');
    st.q0 = (st.barA - 1) * ctx.B;
    st.spq = 60 / (ctx.bpm * st.speed);
    st.durSec = (st.barB - st.barA + 1) * ctx.B * st.spq;

    if (st.drillId === 'rhythm') {
      const tr = transformRhythmVariation(st.targets, st.rhythmStage);
      st.varTargets = tr.notes;
      st.rhythmPairCount = tr.pairCount;
    } else {
      st.varTargets = st.targets;
    }
    st.chordChanges = extractChordChanges(ctx, st.barA, st.barB, st.q0, st.spq);
    st.pedalChangeResults = st.chordChanges.map(c => ({ ...c, status: 'pending' }));
    st.archIdealPts = buildIdealDynamicArch(st.targets, st.q0, st.spq, st.durSec);
    return st.targets.length > 0;
  }

  async function runDrill(demoOnly) {
    stopDrill();
    if (!prepareDrillData()) {
      alert('所選小節範圍無音符，請調整範圍！');
      return;
    }
    if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
    if (typeof ensureSampler === 'function') await ensureSampler();

    const ctx = Coach.getScoreCtx();
    const B = (ctx && ctx.B) || 4;
    const playList = st.drillId === 'rhythm' ? st.varTargets : st.targets;

    // 重設本輪特訓狀態
    st.played = [];
    st.pedalLog = [];
    st.voicingViolations = 0;
    st.voicingCleanHits = 0;
    st.voicingHistory = [];
    st.syncEvents = [];
    st.syncPendingCluster = [];
    st.syncLastDiffMs = 0;
    st.syncLastText = '預備合手落鍵…';
    st.archPlayedPts = [];
    st.pedalChangeResults = st.chordChanges.map(c => ({ ...c, status: 'pending' }));

    if (demoOnly) {
      st.phase = 'demo';
      st.phaseStartMs = performance.now() + 80;
      updateDrillControls();
      setDrillStatus(`🔊 播放示範中（${fmtBars(st.barA, st.barB)} · ${Math.round(st.speed * 100)}% 速度）…`);
      if (typeof sampler !== 'undefined' && sampler) {
        const tBase = Tone.now() + 0.08;
        for (const tn of playList) {
          const off = (tn.q - st.q0) * st.spq;
          const dur = clamp((tn.e - tn.q) * st.spq, 0.06, 2.0);
          let v = tn.vel || (tn.hand === 'RH' ? 86 : 54);
          if (st.drillId === 'voicing') v = tn.hand === 'RH' ? 92 : 48;
          if (st.drillId === 'arch' && st.archIdealPts.length) {
            const near = st.archIdealPts.reduce((a, b) => Math.abs(b.relSec - off) < Math.abs(a.relSec - off) ? b : a, st.archIdealPts[0]);
            v = tn.hand === 'LH' ? Math.round(near.vel * 0.65) : near.vel;
          }
          try { sampler.triggerAttackRelease(Tone.Frequency(tn.pitch, 'midi').toNote(), dur, tBase + off, clamp(v / 127, 0.15, 0.94)); } catch (e) {}
        }
      }
      const loopD = () => {
        if (st.phase !== 'demo') return;
        const el = Math.max(0, (performance.now() - st.phaseStartMs) / 1000);
        drawDrillCanvas(el);
        st.rafId = requestAnimationFrame(loopD);
      };
      st.rafId = requestAnimationFrame(loopD);
      st.timers.push(setTimeout(() => {
        stopDrill();
        drawDrillCanvas(0);
        setDrillStatus('✓ 示範完畢！隨時撳「▶ 開始實時特訓」落手練。');
      }, Math.round((st.durSec + 0.45) * 1000)));
      return;
    }

    // 1 小節預備拍 → 實時特訓
    st.phase = 'countin';
    st.phaseStartMs = performance.now();
    updateDrillControls();

    for (let k = 0; k < B; k++) {
      st.timers.push(setTimeout(() => {
        if (st.phase !== 'countin') return;
        if (window.Coach && Coach.playClick) Coach.playClick(k === 0);
        setDrillStatus(`🥁 預備拍：${k + 1} / ${B}（準備開始【${DRILLS[st.drillId].name}】特訓！）`);
      }, Math.round(k * st.spq * 1000)));
    }

    st.timers.push(setTimeout(() => {
      if (st.phase !== 'countin') return;
      st.phase = 'run';
      st.phaseStartMs = performance.now();
      setDrillStatus(`🔥 實時特訓進行中（${fmtBars(st.barA, st.barB)}）：邊睇實時儀表邊調整觸鍵！`);

      // 特訓 4（切分踏板）：同時播輕聲鋼琴和聲伴奏，等用家唔使自己彈晒都可以集中練腳（亦歡迎邊彈邊踩）
      if (st.drillId === 'pedal' && typeof sampler !== 'undefined' && sampler) {
        const tBase = Tone.now() + 0.04;
        for (const tn of st.targets) {
          const off = (tn.q - st.q0) * st.spq;
          const dur = clamp((tn.e - tn.q) * st.spq, 0.12, 2.0);
          try { sampler.triggerAttackRelease(Tone.Frequency(tn.pitch, 'midi').toNote(), dur, tBase + off, 0.36); } catch (e) {}
        }
      }

      const loopR = () => {
        if (st.phase !== 'run') return;
        const el = Math.max(0, (performance.now() - st.phaseStartMs) / 1000);
        // 特訓 4 實時更新已過嘅換和弦踏板判定
        if (st.drillId === 'pedal') {
          for (const cr of st.pedalChangeResults) {
            if (cr.status === 'pending' && el > cr.relSec + st.spq * 0.45) {
              const j = judgeSyncopatedPedalChange(cr.q, st.pedalLog, 0.42);
              cr.status = j.clean ? 'clean' : 'muddy';
              if (!j.clean) triggerStageFlash('alert');
              renderDrillMetrics();
            }
          }
        }
        drawDrillCanvas(el);
        st.rafId = requestAnimationFrame(loopR);
      };
      st.rafId = requestAnimationFrame(loopR);

      st.timers.push(setTimeout(() => {
        if (st.phase !== 'run') return;
        finishDrillSession();
      }, Math.round((st.durSec + 0.7) * 1000)));
    }, Math.round(B * st.spq * 1000)));
  }

  function finishDrillSession() {
    stopDrill();
    let passed = false;
    let summary = '';

    if (st.drillId === 'voicing') {
      const total = st.voicingCleanHits + st.voicingViolations;
      const rate = total ? Math.round((st.voicingCleanHits / total) * 100) : 0;
      passed = total >= 4 && rate >= 80 && st.voicingViolations <= 2;
      summary = passed
        ? `🎉 Voicing 聲部平衡過關！達標率 ${rate}%（僅 ${st.voicingViolations} 次左手超線），右手歌唱線條清晰突出！`
        : `本輪達標率 ${rate}%（左手超紅線 ${st.voicingViolations} 次，共測 ${total} 次）：記得左手貼鍵輕觸壓喺 ${st.lhCap} 以下再試一次！`;
    } else if (st.drillId === 'rhythm') {
      const evalRes = window.Coach && Coach.evaluateEchoAttempt
        ? Coach.evaluateEchoAttempt(st.varTargets, st.played, { spq: st.spq })
        : { pitchSim: 0, rhythmSim: 0, overall: 0 };
      st.rhythmLastEven = evalRes.rhythmSim;
      passed = evalRes.pitchSim >= 80 && evalRes.rhythmSim >= 80;
      if (passed) st.rhythmDone[st.rhythmStage] = true;
      const baseTxt = st.rhythmBaselineEven != null ? `（原本評測均勻度 ${st.rhythmBaselineEven} → 今次 ${evalRes.rhythmSim}，${evalRes.rhythmSim >= st.rhythmBaselineEven ? '+' : ''}${evalRes.rhythmSim - st.rhythmBaselineEven} 分）` : '';
      if (passed && st.rhythmStage === 'A') {
        summary = `🎉 關卡 A「長-短附點」過關（節奏 ${evalRes.rhythmSim}%）！建議即刻切換「關卡 B：短-長反附點」！`;
      } else if (passed && st.rhythmStage === 'B') {
        summary = `🎉 關卡 B「短-長反附點」過關（節奏 ${evalRes.rhythmSim}%）！而家切換「關卡 C：回復原譜平均」驗收均勻度飛躍！`;
      } else if (passed && st.rhythmStage === 'C') {
        summary = `🏆 關卡 C「回復原譜平均」完美過關！均勻度達 ${evalRes.rhythmSim}% ${baseTxt}！`;
      } else {
        summary = `本輪音準 ${evalRes.pitchSim}% · 節奏 ${evalRes.rhythmSim}% ${baseTxt}，建議先聽一次「🔊 聽本關示範」感受附點張力再彈。`;
      }
      renderExtraControls();
    } else if (st.drillId === 'sync') {
      const okCnt = st.syncEvents.filter(e => e.ok).length;
      const tot = st.syncEvents.length;
      const avgAbs = tot ? Math.round(mean(st.syncEvents.map(e => e.absMs))) : 0;
      const rate = tot ? Math.round((okCnt / tot) * 100) : 0;
      passed = tot >= 2 && rate >= 75;
      summary = passed
        ? `🎉 雙手齊整度過關！${okCnt}/${tot} 次落入 ±25ms 綠區（平均誤差 ±${avgAbs}ms）！`
        : `本輪齊整率 ${rate}%（${okCnt}/${tot} 次達標，平均 ±${avgAbs}ms）：練慢少少、雙手同時發力落鍵再挑戰！`;
    } else if (st.drillId === 'pedal') {
      for (const cr of st.pedalChangeResults) {
        if (cr.status === 'pending') {
          const j = judgeSyncopatedPedalChange(cr.q, st.pedalLog, 0.42);
          cr.status = j.clean ? 'clean' : 'muddy';
        }
      }
      const cleanN = st.pedalChangeResults.filter(c => c.status === 'clean').length;
      const muddyN = st.pedalChangeResults.filter(c => c.status === 'muddy').length;
      const tot = st.pedalChangeResults.length;
      passed = tot > 0 && muddyN === 0 && st.pedalLog.length >= 2;
      summary = passed
        ? `🎉 切分踏板完美過關！全部 ${tot} 個換和弦點零疊濁，和聲清澈通透！`
        : st.pedalLog.length < 2
          ? '本輪未偵測到踏板踩放訊號：請踩電鋼琴延音踏板（CC64）或於電腦按空白鍵（Space）模擬踏板練習！'
          : `本輪乾淨換踏板 ${cleanN}/${tot}（疊濁 ${muddyN} 處）：記住黃燈閃起嗰一刻「落鍵即鬆再補踩」！`;
    } else if (st.drillId === 'arch') {
      const sc = scoreArchAdherence(st.archIdealPts, st.archPlayedPts);
      passed = st.archPlayedPts.length >= 4 && sc.score >= 80;
      summary = passed
        ? `🎉 樂句動態弧線過關！貼合度 ${sc.score}%（平均誤差 ±${sc.avgErr} 力度${sc.taperOk ? ' · 句尾自然收細 ✓' : ''}）！`
        : `本輪弧線貼合度 ${sc.score}%（樣本 ${st.archPlayedPts.length} 音${sc.taperOk ? ' · 句尾有收細' : ' · 句尾收細可更柔和'}），對住藍色光帶再感受起伏！`;
    }

    if (window.CoachProfile && typeof CoachProfile.recordDrillResult === 'function') {
      let drSc = passed ? 92 : 66;
      if (st.drillId === 'voicing') {
        const tot = st.voicingCleanHits + st.voicingViolations;
        drSc = tot ? Math.round((st.voicingCleanHits / tot) * 100) : 75;
      } else if (st.drillId === 'rhythm' && st.rhythmLastEven != null) {
        drSc = st.rhythmLastEven;
      } else if (st.drillId === 'sync' && st.syncEvents.length) {
        drSc = Math.round((st.syncEvents.filter(e => e.ok).length / st.syncEvents.length) * 100);
      } else if (st.drillId === 'pedal' && st.pedalChangeResults.length) {
        drSc = Math.round((st.pedalChangeResults.filter(c => c.status === 'clean').length / st.pedalChangeResults.length) * 100);
      } else if (st.drillId === 'arch' && st.archPlayedPts.length >= 3) {
        drSc = scoreArchAdherence(st.archIdealPts, st.archPlayedPts).score;
      }
      CoachProfile.recordDrillResult({ drillId: st.drillId, passed, score: drSc });
    }
    if (passed) {
      triggerStageFlash('pass');
      if (window.Coach && typeof Coach.bumpActiveTask === 'function') Coach.bumpActiveTask(50);
    }
    setDrillStatus(summary);
    renderDrillMetrics();
    drawDrillCanvas(st.durSec);
  }

  function triggerStageFlash(kind) {
    const card = $d('cdCanvas') && $d('cdCanvas').closest('.cd-stage-card');
    if (!card) return;
    card.classList.remove('alert-flash', 'pass-flash');
    void card.offsetWidth;
    card.classList.add(kind === 'alert' ? 'alert-flash' : 'pass-flash');
    setTimeout(() => card.classList.remove('alert-flash', 'pass-flash'), 420);
  }

  /* ==================== 5. 接收 MIDI NoteOn / CC64 與鍵盤輸入 ==================== */
  function onNoteInput(pitch, velocity, source) {
    const vel127 = Math.round(clamp((velocity <= 1.05 ? velocity * 127 : velocity) || 78, 1, 127));
    const now = performance.now();
    const relSec = st.phase === 'run' ? Math.max(0, (now - st.phaseStartMs) / 1000) : 0;
    const qEst = st.q0 + relSec / Math.max(0.05, st.spq);

    // 判斷左右手（比對最近目標音符，否則以 C4 = 60 分界）
    const nearT = st.targets.find(t => Math.abs(t.pitch - pitch) <= 2 && Math.abs((t.q - st.q0) * st.spq - relSec) <= 0.6);
    const hand = nearT ? nearT.hand : (pitch >= 60 ? 'RH' : 'LH');

    if (st.phase === 'run') {
      st.played.push({ pitch, vel: vel127 / 127, relSec, hand, source, qEst });
    }

    // 1. Voicing 實時儀表（即使未撳開始亦實時跳動方便試琴調手感！）
    if (st.drillId === 'voicing') {
      if (hand === 'RH') st.liveRhVel = vel127;
      else st.liveLhVel = vel127;
      const j = judgeVoicingSample(st.liveRhVel || st.rhTargetMin, hand === 'LH' ? vel127 : st.liveLhVel, st.rhTargetMin, st.lhCap);
      if (st.phase === 'run') {
        if (hand === 'LH' && j.overpower) {
          st.voicingViolations++;
          triggerStageFlash('alert');
        } else {
          st.voicingCleanHits++;
        }
        st.voicingHistory.push({ relSec, rh: hand === 'RH' ? vel127 : 0, lh: hand === 'LH' ? vel127 : 0, bad: hand === 'LH' && j.overpower });
      } else if (hand === 'LH' && j.overpower) {
        triggerStageFlash('alert');
      }
      setDrillStatus(j.msg);
      renderDrillMetrics();
      if (st.phase === 'idle') drawDrillCanvas(0);
      return;
    }

    // 3. 雙手落鍵齊整度儀表（配對 140ms 內左右手落鍵，自動排除 Rolled 琶音！）
    if (st.drillId === 'sync') {
      if (nearT && nearT.orn === 'arpeggio') {
        setDrillStatus('🌊 呢粒係 Rolled 琶音和弦，已自動豁免齊整度扣分。');
        return;
      }
      st.syncPendingCluster = st.syncPendingCluster.filter(x => now - x.now <= 160);
      const opp = st.syncPendingCluster.find(x => x.hand !== hand);
      if (opp) {
        st.syncPendingCluster = st.syncPendingCluster.filter(x => x !== opp);
        const rhT = hand === 'RH' ? now : opp.now;
        const lhT = hand === 'LH' ? now : opp.now;
        const j = judgeHandSyncPair(rhT, lhT, 25);
        st.syncLastDiffMs = j.diffMs;
        st.syncLastText = j.text;
        st.syncEvents.push({ q: qEst, rhT, lhT, ...j });
        if (!j.ok) triggerStageFlash('alert');
        setDrillStatus(`🤝 ${j.text}`);
        renderDrillMetrics();
        if (st.phase === 'idle') drawDrillCanvas(0);
      } else {
        st.syncPendingCluster.push({ hand, pitch, now });
      }
      return;
    }

    // 5. 樂句動態弧線實時點繪製
    if (st.drillId === 'arch' && st.phase === 'run') {
      if (hand === 'RH' || !st.targets.some(t => t.hand === 'RH')) {
        st.archPlayedPts.push({ relSec, vel: vel127, pitch });
        renderDrillMetrics();
      }
    }
  }

  function onPedalCC64(val) {
    const down = val >= 64;
    if (down === st.pedalDown) return;
    st.pedalDown = down;
    const now = performance.now();
    const relSec = st.phase === 'run' ? Math.max(0, (now - st.phaseStartMs) / 1000) : 0;
    const q = st.q0 + relSec / Math.max(0.05, st.spq);
    if (st.phase === 'run') {
      st.pedalLog.push({ relSec, q, down, val });
      renderDrillMetrics();
    }
    if (st.drillId === 'pedal' && st.phase === 'idle') drawDrillCanvas(0);
  }

  /* ==================== 6. UI 建構與渲染 ==================== */
  function setDrillStatus(txt) {
    if ($d('cdStatus')) $d('cdStatus').textContent = txt;
  }

  function updateDrillControls() {
    const busy = st.phase !== 'idle';
    if ($d('cdStartBtn')) $d('cdStartBtn').disabled = busy;
    if ($d('cdDemoBtn')) $d('cdDemoBtn').disabled = busy;
    if ($d('cdStopBtn')) $d('cdStopBtn').disabled = !busy;
  }

  function updateMidiNotice() {
    const names = (window.Coach && Coach.getMidiNames) ? Coach.getMidiNames() : [];
    const hasMidi = names.length > 0;
    const badge = $d('cdMidiBadge');
    if (badge) {
      badge.textContent = hasMidi ? `🎹 MIDI：${names[0]}` : '🎹 未接電鋼琴 MIDI';
      badge.className = hasMidi ? 'co-badge ok' : 'co-badge';
    }
    const notice = $d('cdMidiNotice');
    if (!notice) return;
    const d = DRILLS[st.drillId];
    if (hasMidi) {
      notice.hidden = true;
    } else if (d.needsMidiVel) {
      notice.hidden = false;
      notice.innerHTML = `<span>💡 <b>友善提示：</b>【${esc(d.name)}】需要觸鍵力度感應（建議 USB 直連 Roland F701 等電鋼琴）；目前未偵測到 MIDI，電腦鍵盤僅作固定音量體驗，你亦可以先切去「⚡ 附點節奏變體」或「🤝 雙手齊整」！</span>
        <button type="button" class="co-btn sm" id="cdSwitchSafeBtn">⚡ 切換至附點節奏特訓</button>`;
      const sw = document.getElementById('cdSwitchSafeBtn');
      if (sw) sw.onclick = () => selectDrill('rhythm');
    } else if (d.needsPedal) {
      notice.hidden = false;
      notice.innerHTML = `<span>💡 <b>友善提示：</b>未接電鋼琴 MIDI 踏板（CC64），但你可以直接按電腦 <b>空白鍵（Space）</b> 模擬踩／鬆踏板即時試玩！</span>`;
    } else {
      notice.hidden = true;
    }
  }

  function renderExtraControls() {
    const host = $d('cdExtraControls');
    if (!host) return;
    if (st.drillId === 'voicing') {
      host.hidden = false;
      host.innerHTML = `
        <label>右手旋律目標下限：<b id="cdRhMinLbl">${st.rhTargetMin}</b> <input type="range" id="cdVoiceRhTarget" min="58" max="95" value="${st.rhTargetMin}"></label>
        <label>左手伴奏安全上限（紅線）：<b id="cdLhCapLbl">${st.lhCap}</b> <input type="range" id="cdVoiceLhCap" min="35" max="78" value="${st.lhCap}"></label>
        <span style="color:#90a9be">彈琴即試儀表跳動，撳「▶ 開始實時特訓」正式計分</span>
      `;
      $d('cdVoiceRhTarget').oninput = e => { st.rhTargetMin = +e.target.value; $d('cdRhMinLbl').textContent = st.rhTargetMin; drawDrillCanvas(0); };
      $d('cdVoiceLhCap').oninput = e => { st.lhCap = +e.target.value; $d('cdLhCapLbl').textContent = st.lhCap; drawDrillCanvas(0); };
    } else if (st.drillId === 'rhythm') {
      host.hidden = false;
      host.innerHTML = `
        <span><b>三關科學變體：</b></span>
        <div class="cd-stage-pills" id="cdRhythmStageBtns">
          <button type="button" class="cd-rstage-btn ${st.rhythmStage === 'A' ? 'on' : (st.rhythmDone.A ? 'done' : '')}" data-rst="A">${st.rhythmDone.A ? '✓ ' : ''}關卡 A：長-短附點 (3:1)</button>
          <button type="button" class="cd-rstage-btn ${st.rhythmStage === 'B' ? 'on' : (st.rhythmDone.B ? 'done' : '')}" data-rst="B">${st.rhythmDone.B ? '✓ ' : ''}關卡 B：短-長反附點 (1:3)</button>
          <button type="button" class="cd-rstage-btn ${st.rhythmStage === 'C' ? 'on' : (st.rhythmDone.C ? 'done' : '')}" data-rst="C">${st.rhythmDone.C ? '✓ ' : ''}關卡 C：回復原譜平均 (1:1)</button>
        </div>
      `;
      $d('cdRhythmStageBtns').querySelectorAll('[data-rst]').forEach(btn => {
        btn.onclick = () => {
          stopDrill();
          st.rhythmStage = btn.dataset.rst;
          prepareDrillData();
          renderExtraControls();
          drawDrillCanvas(0);
          renderDrillMetrics();
        };
      });
    } else if (st.drillId === 'pedal') {
      host.hidden = false;
      host.innerHTML = `
        <span>踏板來源：電鋼琴 MIDI CC64（自動偵測）或按住電腦 <b>Space 鍵</b> 模擬踩踏板</span>
        <button type="button" class="co-btn sm" id="cdPedalTestBtn">🦶 按住測試模擬踏板</button>
      `;
      const pb = $d('cdPedalTestBtn');
      if (pb) {
        pb.onpointerdown = () => onPedalCC64(127);
        pb.onpointerup = () => onPedalCC64(0);
        pb.onpointerleave = () => { if (st.pedalDown) onPedalCC64(0); };
      }
    } else {
      host.hidden = true;
    }
  }

  function renderDrillMetrics() {
    const host = $d('cdMetricsRow');
    if (!host) return;
    let cards = [];

    if (st.drillId === 'voicing') {
      const tot = st.voicingCleanHits + st.voicingViolations;
      const rate = tot ? Math.round((st.voicingCleanHits / tot) * 100) : 100;
      cards = [
        { k: '右手旋律力度', v: st.liveRhVel ? Math.round(st.liveRhVel) : '—', c: '' },
        { k: '左手伴奏力度', v: st.liveLhVel ? Math.round(st.liveLhVel) : '—', c: st.liveLhVel > st.lhCap ? 'err' : 'ok' },
        { k: '左手超線次數', v: String(st.voicingViolations), c: st.voicingViolations ? 'err' : 'ok' },
        { k: '平衡達標率', v: tot ? `${rate}%` : '待測試', c: tot ? (rate >= 80 ? 'ok' : 'warn') : '' }
      ];
    } else if (st.drillId === 'rhythm') {
      const doneN = [st.rhythmDone.A, st.rhythmDone.B, st.rhythmDone.C].filter(Boolean).length;
      cards = [
        { k: '目前關卡', v: `關卡 ${st.rhythmStage}`, c: '' },
        { k: '快速音群數', v: `${st.rhythmPairCount} 組`, c: '' },
        { k: '本輪均勻度', v: st.rhythmLastEven != null ? `${st.rhythmLastEven}%` : '—', c: st.rhythmLastEven >= 82 ? 'ok' : '' },
        { k: '三關完成度', v: `${doneN} / 3`, c: doneN === 3 ? 'ok' : '' }
      ];
    } else if (st.drillId === 'sync') {
      const okN = st.syncEvents.filter(e => e.ok).length;
      const tot = st.syncEvents.length;
      const avgMs = tot ? Math.round(mean(st.syncEvents.map(e => e.absMs))) : null;
      cards = [
        { k: '最近落鍵差', v: tot ? `${st.syncLastDiffMs > 0 ? '+' : ''}${st.syncLastDiffMs}ms` : '—', c: tot ? (Math.abs(st.syncLastDiffMs) <= 25 ? 'ok' : 'warn') : '' },
        { k: '平均誤差', v: avgMs != null ? `±${avgMs}ms` : '—', c: avgMs != null ? (avgMs <= 25 ? 'ok' : 'warn') : '' },
        { k: '±25ms 綠區命中', v: tot ? `${okN} / ${tot}` : '—', c: tot && okN / tot >= 0.75 ? 'ok' : '' },
        { k: '目標標準', v: '≤ ±25ms', c: '' }
      ];
    } else if (st.drillId === 'pedal') {
      const cleanN = st.pedalChangeResults.filter(c => c.status === 'clean').length;
      const muddyN = st.pedalChangeResults.filter(c => c.status === 'muddy').length;
      cards = [
        { k: '換和弦總數', v: `${st.chordChanges.length} 處`, c: '' },
        { k: '乾淨換踏板', v: String(cleanN), c: cleanN > 0 ? 'ok' : '' },
        { k: '跨和弦疊濁', v: String(muddyN), c: muddyN > 0 ? 'err' : 'ok' },
        { k: '目前腳踏狀態', v: st.pedalDown ? 'DOWN' : 'UP', c: '' }
      ];
    } else if (st.drillId === 'arch') {
      const sc = scoreArchAdherence(st.archIdealPts, st.archPlayedPts);
      cards = [
        { k: '弧線貼合度', v: st.archPlayedPts.length >= 3 ? `${sc.score}%` : '—', c: sc.score >= 80 ? 'ok' : '' },
        { k: '句尾自然收細', v: st.archPlayedPts.length >= 3 ? (sc.taperOk ? '✓ 達標' : '偏平') : '—', c: sc.taperOk ? 'ok' : '' },
        { k: '平均力度差', v: st.archPlayedPts.length >= 3 ? `±${sc.avgErr}` : '—', c: '' },
        { k: '已收樣本音', v: `${st.archPlayedPts.length} 音`, c: '' }
      ];
    }

    host.innerHTML = cards.map(c => `<div class="cd-metric ${c.c}"><small>${esc(c.k)}</small><b>${esc(c.v)}</b></div>`).join('');
  }

  function selectDrill(drillId, opts = {}) {
    if (!DRILLS[drillId]) return;
    stopDrill();
    st.drillId = drillId;
    const ctx = window.Coach && Coach.getScoreCtx ? Coach.getScoreCtx() : null;

    if (ctx) {
      let a = opts.barA, b = opts.barB;
      if (a == null || b == null) [a, b] = pickBestBarsForDrill(drillId, ctx);
      st.barA = clamp(a, 1, ctx.totalBars);
      st.barB = clamp(b, st.barA, Math.min(ctx.totalBars, st.barA + 7));
      if (opts.speed != null) st.speed = clamp(opts.speed, 0.5, 1.1);
      if ($d('cdBarA')) { $d('cdBarA').max = ctx.totalBars; $d('cdBarA').value = st.barA; }
      if ($d('cdBarB')) { $d('cdBarB').max = ctx.totalBars; $d('cdBarB').value = st.barB; }
      if ($d('cdSpeed')) $d('cdSpeed').value = String(st.speed);
    }

    // 記錄評測原本均勻度作對比基線
    const rep = (window.Assess && Assess.getLastReport) ? Assess.getLastReport() : null;
    st.rhythmBaselineEven = (rep && rep.musicalArch && rep.musicalArch.evenness && rep.musicalArch.evenness.available)
      ? rep.musicalArch.evenness.score
      : null;

    const nav = $d('cdNavBtns');
    if (nav) nav.querySelectorAll('.cd-nav-btn').forEach(btn => btn.classList.toggle('on', btn.dataset.drill === drillId));
    const d = DRILLS[drillId];
    if ($d('cdTitle')) $d('cdTitle').textContent = d.title;
    if ($d('cdSubtitle')) $d('cdSubtitle').textContent = d.sub;

    prepareDrillData();
    updateMidiNotice();
    renderExtraControls();
    renderDrillMetrics();
    setDrillStatus(`已準備【${d.name}】特訓（${fmtBars(st.barA, st.barB)}）：可先聽示範或直接撳「▶ 開始實時特訓」！`);
    setTimeout(() => drawDrillCanvas(0), 25);
  }

  function ensureUI() {
    const pane = $d('coTabDrills');
    if (!pane) return false;
    if (st.uiBuilt) return true;
    st.uiBuilt = true;

    pane.innerHTML = `
      <div class="cd-nav" id="cdNavBtns">
        ${Object.values(DRILLS).map(d => `
          <button type="button" class="cd-nav-btn ${d.id === 'voicing' ? 'on' : ''}" data-drill="${d.id}">
            ${d.icon} ${esc(d.name)}<small>${esc(d.short)}</small>
          </button>
        `).join('')}
      </div>

      <div class="co-toolbar">
        <label>特訓範圍：第 <input type="number" id="cdBarA" min="1" value="1"> 至 <input type="number" id="cdBarB" min="1" value="4"> 小節</label>
        <label>速度
          <select id="cdSpeed">
            <option value="0.6">60% 慢練</option>
            <option value="0.7">70% 穩練</option>
            <option value="0.8" selected>80% 建議</option>
            <option value="0.9">90% 提速</option>
            <option value="1">100% 原速</option>
          </select>
        </label>
        <span class="co-badge" id="cdMidiBadge">🎹 MIDI 偵測中…</span>
        <span style="flex:1"></span>
        <button type="button" class="co-btn sm" id="cdTestBtn">🧪 五大特訓自檢</button>
      </div>

      <div class="cd-midi-notice" id="cdMidiNotice" hidden></div>

      <div class="cd-stage-card">
        <div class="cd-stage-head">
          <div class="cd-title-grp">
            <h3 id="cdTitle">⚖️ 左右手聲部平衡實時儀表（Voicing Trainer）</h3>
            <small id="cdSubtitle">—</small>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="co-btn" id="cdDemoBtn">🔊 聽標準示範</button>
            <button type="button" class="co-btn primary" id="cdStartBtn">▶ 開始實時特訓</button>
            <button type="button" class="co-btn danger" id="cdStopBtn" disabled>■ 停止</button>
          </div>
        </div>

        <div class="cd-extra-row" id="cdExtraControls" hidden></div>
        <canvas class="cd-canvas" id="cdCanvas"></canvas>
        <div class="cd-status" id="cdStatus">準備就緒</div>
        <div class="cd-metrics" id="cdMetricsRow"></div>
      </div>

      <div class="cd-test-box" id="cdTestBox" hidden></div>
    `;

    $d('cdNavBtns').querySelectorAll('.cd-nav-btn').forEach(btn => {
      btn.onclick = () => selectDrill(btn.dataset.drill);
    });
    $d('cdBarA').onchange = () => { prepareDrillData(); drawDrillCanvas(0); renderDrillMetrics(); };
    $d('cdBarB').onchange = () => { prepareDrillData(); drawDrillCanvas(0); renderDrillMetrics(); };
    $d('cdSpeed').onchange = () => { prepareDrillData(); drawDrillCanvas(0); };
    $d('cdDemoBtn').onclick = () => runDrill(true);
    $d('cdStartBtn').onclick = () => runDrill(false);
    $d('cdStopBtn').onclick = stopDrill;
    $d('cdTestBtn').onclick = renderUnitTestBox;
    return true;
  }

  function openDrill(drillId, opts) {
    ensureUI();
    selectDrill(drillId || st.drillId || 'voicing', opts || {});
  }

  /* ==================== 7. 自動化單元測試（5 項核心驗證） ==================== */
  function runUnitTests() {
    // 1. 附點節奏變體轉換（3:1, 1:3, 1:1 且總拍數 100% 守恆）
    const even8 = [
      { pitch: 60, q: 0.0, e: 0.5 }, { pitch: 62, q: 0.5, e: 1.0 },
      { pitch: 64, q: 1.0, e: 1.5 }, { pitch: 65, q: 1.5, e: 2.0 }
    ];
    const rA = transformRhythmVariation(even8, 'A');
    const rB = transformRhythmVariation(even8, 'B');
    const rC = transformRhythmVariation(even8, 'C');
    const ok1 = rA.pairCount === 2
      && Math.abs((rA.notes[0].e - rA.notes[0].q) - 0.75) < 1e-4
      && Math.abs((rA.notes[1].e - rA.notes[1].q) - 0.25) < 1e-4
      && Math.abs((rB.notes[0].e - rB.notes[0].q) - 0.25) < 1e-4
      && Math.abs((rB.notes[1].e - rB.notes[1].q) - 0.75) < 1e-4
      && Math.abs(rA.notes[3].e - 2.0) < 1e-4 && Math.abs(rC.notes[0].e - 0.5) < 1e-4;

    // 2. Voicing 實時儀表判定
    const vGood = judgeVoicingSample(88, 50, 74, 58);
    const vBad = judgeVoicingSample(72, 78, 74, 58);
    const ok2 = vGood.ok && !vGood.overpower && !vBad.ok && vBad.overpower && vBad.status === 'alert';

    // 3. 雙手齊整度指針判定（±25ms 綠區 vs 左手早 38ms）
    const sGood = judgeHandSyncPair(1012, 1000, 25);
    const sBad = judgeHandSyncPair(1038, 1000, 25);
    const ok3 = sGood.ok && sGood.absMs === 12 && !sBad.ok && sBad.diffMs === 38 && /左手早咗 38ms/.test(sBad.text);

    // 4. 切分踏板 CC64 判定（換和弦鬆開 vs 跨和弦踩死疊濁）
    const cleanLog = [{ q: 0.2, down: true }, { q: 3.9, down: false }, { q: 4.15, down: true }];
    const muddyLog = [{ q: 0.2, down: true }, { q: 7.8, down: false }];
    const pClean = judgeSyncopatedPedalChange(4.0, cleanLog, 0.42);
    const pMuddy = judgeSyncopatedPedalChange(4.0, muddyLog, 0.42);
    const ok4 = pClean.clean && !pMuddy.clean && pMuddy.status === 'muddy';

    // 5. 樂句動態弧線生成與貼合度評分（高潮高於起音、句尾低於高潮）
    const archT = [
      { pitch: 64, q: 0, hand: 'RH' }, { pitch: 69, q: 2, hand: 'RH' },
      { pitch: 76, q: 5, hand: 'RH' }, { pitch: 67, q: 7.5, hand: 'RH' }
    ];
    const ideal = buildIdealDynamicArch(archT, 0, 0.6, 4.8);
    const peakV = Math.max(...ideal.map(x => x.vel));
    const endV = ideal[ideal.length - 1].vel;
    const matchPlay = ideal.filter((_, i) => i % 4 === 0).map(x => ({ relSec: x.relSec, vel: x.vel + 2 }));
    const aSc = scoreArchAdherence(ideal, matchPlay);
    const ok5 = peakV > ideal[0].vel + 10 && peakV > endV + 18 && aSc.score >= 95 && aSc.taperOk;

    return [
      { name: '① 附點節奏變體轉換 (3:1 / 1:3 / 1:1 拍數守恆)', passed: ok1, detail: `關卡A=${rA.notes[0].e - rA.notes[0].q}/${rA.notes[1].e - rA.notes[1].q} · 關卡B=${rB.notes[0].e - rB.notes[0].q}/${rB.notes[1].e - rB.notes[1].q} · 總長=2.0拍` },
      { name: '② Voicing 左右手力度儀表警示判定', passed: ok2, detail: `右88/左50=${vGood.status} · 右72/左78=${vBad.status} (紅線警示✓)` },
      { name: '③ 雙手齊整度毫秒指針 (±25ms 綠區)', passed: ok3, detail: `12ms=${sGood.text} ｜ 38ms=${sBad.text}` },
      { name: '④ 切分踏板 CC64 換和弦乾淨度判定', passed: ok4, detail: `及時鬆開=${pClean.status} ｜ 跨和弦踩死=${pMuddy.status}` },
      { name: '⑤ 樂句動態弧線與句尾收細 (Tapering)', passed: ok5, detail: `起音 ${ideal[0].vel} → 高潮 ${peakV} → 句尾 ${endV} · 貼合度 ${aSc.score}%` }
    ];
  }

  function renderUnitTestBox() {
    const box = $d('cdTestBox');
    if (!box) return;
    const rows = runUnitTests();
    const allOk = rows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v41 五大專項特訓引擎自檢：${allOk ? '<span class="co-ok">5 / 5 全部通過 ✓</span>' : '<span class="co-err">發現異常</span>'}</b>
        <button type="button" class="co-btn sm" id="cdTestClose">收起</button>
      </div>
      <table class="co-test-tbl">
        <thead><tr><th>驗證項目</th><th>結果</th><th>測試讀數</th></tr></thead>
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
    const cls = $d('cdTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  return {
    DRILLS,
    ensureUI,
    openDrill,
    stopDrill,
    onNoteInput,
    onPedalCC64,
    updateMidiNotice,
    transformRhythmVariation,
    judgeVoicingSample,
    judgeHandSyncPair,
    judgeSyncopatedPedalChange,
    buildIdealDynamicArch,
    scoreArchAdherence,
    runUnitTests
  };
})();
