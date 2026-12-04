/* ==================== v28 五維度練琴評測報告 & 一鍵錄音/影片測評 (js/assess.js) ====================
   獨立模組，完全相容 v27 陪練核心 (js/practice.js) 與 index.html：
   1. 五維度練琴評測引擎（Canvas 五邊形雷達圖 + 0–100 總分與等級）：
      (1) 音準準確率（命中／錯音／漏音／多彈）
      (2) 節奏穩定度（支援 Rubato 彈性速度寬容，區分合理漸快漸慢與真正搶拍／拖拍）
      (3) 力度層次（MIDI Velocity / 錄音 dB 動態範圍對比樂譜 p/mf/f）
      (4) 完整性（跳段、停頓卡頓次數）
      (5) 流暢表現（節奏連貫度與重彈比例）
   2. 逐小節評分、Top 5 薄弱小節一鍵跳入 A-B 循環重練、簡明中文老師式點評建議
   3. 🏆 一鍵測評：上載自己彈琴嘅 MP3/M4A/WAV/MP4 錄音影片（瀏覽器端 STFT+Chroma DTW 自動對齊）、
      MIDI 錄音精準比對，或匯入 tools/assess_perf.py 離線深度評測 JSON 報告
   4. 📈 進步曲線紀錄：localStorage 按歌名儲存總分與日期、折線進步圖、匯出 JSON/CSV 與清除紀錄
   ==================================================================================================== */
window.Assess = (() => {
  const HIST_KEY = 'os.assess.history.v1';
  const DYN_VEL = { pp: 32, p: 48, mp: 64, mf: 80, f: 96, ff: 112 };
  const RUBATO_CFG = {
    strict:   { label: '嚴格節拍器', logTol: 0.095, msTol: 95,  rubatoCredit: 0.25 },
    standard: { label: '標準 Rubato 寬容', logTol: 0.165, msTol: 145, rubatoCredit: 0.78 },
    loose:    { label: '浪漫彈性寬鬆', logTol: 0.245, msTol: 210, rubatoCredit: 0.92 }
  };

  const state = {
    uiBuilt: false,
    activeTab: 'report',
    rubato: 'standard',
    rawPayload: null,
    currentReport: null,
    fromLoop: false,
    uploadFile: null,
    analyzing: false
  };

  const $a = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function applySwingQ(q, swingRatio, beatType) {
    if (!swingRatio || beatType === 8) return q;
    const b = Math.floor(q + 1e-9), x = q - b;
    return b + (x < 0.5 ? x * 2 * swingRatio : swingRatio + (x - 0.5) * 2 * (1 - swingRatio));
  }
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  function median(arr) {
    if (!arr || !arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function mean(arr) {
    if (!arr || !arr.length) return 0;
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return s / arr.length;
  }

  function percentile(arr, p) {
    if (!arr || !arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const idx = clamp((s.length - 1) * p, 0, s.length - 1);
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  function pearson(xs, ys) {
    if (!xs.length || xs.length !== ys.length || xs.length < 3) return null;
    const mx = mean(xs), my = mean(ys);
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < xs.length; i++) {
      const a = xs[i] - mx, b = ys[i] - my;
      num += a * b;
      dx += a * a;
      dy += b * b;
    }
    if (dx < 1e-9 || dy < 1e-9) return null;
    return num / Math.sqrt(dx * dy);
  }

  function scoreColor(v) {
    if (v >= 88) return '#34d399';
    if (v >= 75) return '#38bdf8';
    if (v >= 62) return '#facc15';
    if (v >= 48) return '#fb923c';
    return '#f87171';
  }

  function gradeOf(score) {
    if (score >= 92) return { letter: 'S', tag: '演奏級表現' };
    if (score >= 82) return { letter: 'A', tag: '流暢穩健' };
    if (score >= 70) return { letter: 'B', tag: '良好進步中' };
    if (score >= 58) return { letter: 'C', tag: '基本成形' };
    return { letter: 'D', tag: '需分段慢練' };
  }

  function fmtDate(ts) {
    const d = new Date(ts || Date.now());
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtShortDate(ts) {
    const d = new Date(ts || Date.now());
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  /* ==================== 1. 讀取目前樂譜目標音符與力度輪廓 ==================== */
  function extractScoreContext(hand, barA, barB) {
    if ((typeof S === 'undefined' || !S || !S.arr)) return null;
    const V = S.arr;
    const B = V.B || 4;
    const totalBars = V.totalBars || 1;
    const a = clamp(Math.round(barA || 1), 1, totalBars);
    const b = clamp(Math.round(barB || totalBars), a, totalBars);
    const qMin = (a - 1) * B - 1e-4;
    const qMax = b * B - 1e-4;

    let rh = (V.rh || []).slice();
    let lh = (V.lh || []).slice();
    if (!rh.length && !lh.length && V.parts && V.parts.length) {
      const firstPart = V.parts.find(p => !p.hidden && !p.drum && p.notes && p.notes.length);
      if (firstPart) rh = firstPart.notes.slice();
    }

    const wantRH = !hand || hand === 'both' || hand === 'rh';
    const wantLH = !hand || hand === 'both' || hand === 'lh';

    const barDynVel = new Array(totalBars).fill(76);
    const barDynMark = new Array(totalBars).fill(null);
    let curVel = 76;
    let curMark = null;
    for (let i = 0; i < totalBars; i++) {
      const m = (V.dyn && V.dyn[i]) || null;
      if (m && DYN_VEL[m]) {
        curVel = DYN_VEL[m];
        curMark = m;
      }
      barDynVel[i] = curVel;
      barDynMark[i] = curMark;
    }

    const targets = [];
    const pushList = (list, hName) => {
      for (const n of list) {
        const q = n.s / 4, e = n.e / 4;
        if (q < qMin || q >= qMax) continue;
        const bar = clamp(Math.floor(q / B + 1e-4), 0, totalBars - 1);
        const nm = n.dynMark && DYN_VEL[n.dynMark] ? n.dynMark : barDynMark[bar];
        const expVel = (n.dynMark && DYN_VEL[n.dynMark]) || (n.vel ? n.vel : barDynVel[bar]);
        targets.push({
          id: n.id,
          pitch: n.pitch,
          hand: hName,
          q,
          e,
          bar,
          vel: expVel,
          dynMark: nm || null,
          stacc: !!n.stacc,
          orn: n.orn || null
        });
      }
    };
    if (wantRH) pushList(rh, 'RH');
    if (wantLH) pushList(lh, 'LH');
    targets.sort((x, y) => x.q - y.q || x.pitch - y.pitch);

    return {
      title: S.title || '未命名',
      bpm: V.bpm || 100,
      B,
      swing: (V.swing && !(V.meter && V.meter.beatType === 8)) ? V.swing : 0,
      meterBeatType: (V.meter && V.meter.beatType) || 4,
      totalBars,
      range: [a, b],
      hand: hand || 'both',
      dyn: (V.dyn || []).slice(),
      chords: (V.chords || []).slice(),
      barDynVel,
      barDynMark,
      targets
    };
  }

  /* ==================== 2. 五維度評測核心演算法 ==================== */
  function evaluatePerformance(payload, rubatoLevel) {
    const rKey = RUBATO_CFG[rubatoLevel] ? rubatoLevel : (state.rubato || 'standard');
    const rCfg = RUBATO_CFG[rKey];
    const bpm = payload.bpm || 100;
    const speed = payload.speed || 1.0;
    const refSpq = 60 / (bpm * speed);
    const range = payload.range || [1, payload.totalBars || 1];
    const barStart = range[0] - 1;
    const barEnd = range[1] - 1;
    const targets = payload.targets || [];
    const events = payload.events || [];
    const isWait = payload.mode === 'wait';

    const barMap = new Map();
    const ensureBar = b => {
      if (!barMap.has(b)) {
        barMap.set(b, {
          bar: b,
          total: 0,
          hit: 0,
          wrong: 0,
          miss: 0,
          extra: 0,
          rush: 0,
          drag: 0,
          rubato: 0,
          stalls: 0,
          retries: 0,
          rhErr: 0,
          lhErr: 0,
          highErr: 0,
          lowErr: 0,
          tempoRatios: [],
          dtMsList: [],
          playedVels: [],
          expectedVels: []
        });
      }
      return barMap.get(b);
    };
    for (let b = barStart; b <= barEnd; b++) ensureBar(b);
    for (const t of targets) {
      const bm = ensureBar(t.bar);
      bm.total++;
      bm.expectedVels.push(t.vel || 75);
    }

    // 1. 音準準確率（命中 / 錯音 / 漏音 / 多彈）
    let hit = 0, wrong = 0, miss = 0, extra = 0, retryCount = 0;
    const matchedEvents = [];

    for (const ev of events) {
      const b = clamp(ev.bar != null ? ev.bar : barStart, barStart, barEnd);
      const bm = ensureBar(b);
      if (ev.ok) {
        hit++;
        bm.hit++;
        if (ev.retry) { retryCount++; bm.retries++; }
        if (ev.vel != null && ev.vel > 0) bm.playedVels.push(ev.vel <= 1.05 ? ev.vel * 127 : ev.vel);
        if (ev.dtMs != null && isFinite(ev.dtMs)) bm.dtMsList.push(ev.dtMs);
        matchedEvents.push(ev);
      } else if (ev.miss) {
        miss++;
        bm.miss++;
        if (ev.hand === 'LH') bm.lhErr++; else bm.rhErr++;
        if ((ev.target || 0) >= 72) bm.highErr++;
        if ((ev.target || 0) > 0 && (ev.target || 0) <= 52) bm.lowErr++;
      } else if (ev.extra) {
        extra++;
        bm.extra++;
        if (ev.hand === 'LH') bm.lhErr++; else if (ev.hand === 'RH') bm.rhErr++;
      } else {
        wrong++;
        bm.wrong++;
        if (ev.retry) { retryCount++; bm.retries++; }
        if (ev.hand === 'LH') bm.lhErr++; else bm.rhErr++;
        if ((ev.target || ev.played || 0) >= 72) bm.highErr++;
        if ((ev.target || ev.played || 0) > 0 && (ev.target || ev.played || 0) <= 52) bm.lowErr++;
      }
    }

    const totalTargets = Math.max(targets.length, hit + miss);
    let untouched = 0;
    if (payload.source === 'practice' && !payload.completed && targets.length > hit + miss) {
      untouched = Math.max(0, targets.length - hit - miss);
    }
    const effectiveDenom = Math.max(1, totalTargets - untouched);
    const recall = clamp(hit / effectiveDenom, 0, 1);
    const precision = clamp(hit / Math.max(1, hit + wrong + extra * 0.75), 0, 1);
    const pitchF1 = (recall + precision) > 0 ? (2 * recall * precision) / (recall + precision) : 0;
    const pitchScore = Math.round(clamp(pitchF1 * 100, 0, 100));

    // 2. 節奏穩定度（Rubato 彈性速度寬容）
    const stepPoints = [];
    const byQ = new Map();
    for (const ev of matchedEvents) {
      if (ev.q == null || ev.t == null) continue;
      const qKey = Math.round(ev.q * 48);
      if (!byQ.has(qKey)) {
        byQ.set(qKey, { q: ev.q, t: ev.t, bar: ev.bar, dtMs: ev.dtMs, count: 1 });
      } else {
        const cur = byQ.get(qKey);
        cur.t = (cur.t * cur.count + ev.t) / (cur.count + 1);
        if (ev.dtMs != null && cur.dtMs != null) cur.dtMs = (cur.dtMs * cur.count + ev.dtMs) / (cur.count + 1);
        cur.count++;
      }
    }
    for (const pt of byQ.values()) stepPoints.push(pt);
    stepPoints.sort((a, b) => a.q - b.q);

    const swingRatio = (payload.swing && payload.meterBeatType !== 8) ? payload.swing : 0;
    const isMs = payload.source === 'practice';
    const intervals = [];
    const swingPairRatios = [];
    let stallCount = 0;
    for (let i = 1; i < stepPoints.length; i++) {
      const a = stepPoints[i - 1], b = stepPoints[i];
      const dq = applySwingQ(b.q, swingRatio, payload.meterBeatType) - applySwingQ(a.q, swingRatio, payload.meterBeatType);
      const dtSec = isMs ? (b.t - a.t) / 1000 : (b.t - a.t);
      if (dq < 0.08 || dtSec <= 0.015) continue;

      if (swingRatio > 0 && i + 1 < stepPoints.length) {
        const c = stepPoints[i + 1];
        const onBeatA = Math.abs(a.q - Math.round(a.q)) < 0.06;
        const rawAB = b.q - a.q, rawBC = c.q - b.q;
        if (onBeatA && Math.abs(rawAB - 0.5) < 0.06 && Math.abs(rawBC - 0.5) < 0.06) {
          const dtAB = isMs ? (b.t - a.t) / 1000 : (b.t - a.t);
          const dtAC = isMs ? (c.t - a.t) / 1000 : (c.t - a.t);
          if (dtAB > 0.04 && dtAC > dtAB + 0.04 && dtAC < refSpq * 2.1) {
            const sr = dtAB / dtAC;
            if (sr >= 0.35 && sr <= 0.82) swingPairRatios.push(sr);
          }
        }
      }
      const localSpq = dtSec / dq;
      const expectedSec = dq * refSpq;
      const isStall = (dtSec > Math.max(1.25, expectedSec * 2.35)) && (dtSec - expectedSec > 0.9);
      if (isStall) {
        stallCount++;
        ensureBar(b.bar).stalls++;
      }
      intervals.push({
        i,
        bar: b.bar,
        q: b.q,
        dq,
        dtSec,
        localSpq,
        logSpq: Math.log(Math.max(0.05, localSpq)),
        isStall
      });
    }

    const cleanIv = intervals.filter(x => !x.isStall);
    const medLogSpq = cleanIv.length ? median(cleanIv.map(x => x.logSpq)) : Math.log(refSpq);
    let rubatoCount = 0, rushCount = 0, dragCount = 0;
    const jitterAbs = [];
    const continuityFlags = [];

    for (let k = 0; k < intervals.length; k++) {
      const iv = intervals[k];
      if (iv.isStall) {
        continuityFlags.push(false);
        continue;
      }
      const win = [];
      for (let j = Math.max(0, k - 2); j <= Math.min(intervals.length - 1, k + 2); j++) {
        if (intervals[j].isStall) continue;
        const w = j === k ? 0.5 : (Math.abs(j - k) === 1 ? 1.2 : 0.7);
        win.push({ v: intervals[j].logSpq, w });
      }
      let wSum = 0, vSum = 0;
      for (const x of win) { wSum += x.w; vSum += x.v * x.w; }
      const smoothLog = wSum > 0 ? vSum / wSum : medLogSpq;

      const localDev = iv.logSpq - smoothLog;
      const globalShift = smoothLog - medLogSpq;
      const bm = ensureBar(iv.bar);
      bm.tempoRatios.push(Math.exp(iv.logSpq - medLogSpq));

      if (Math.abs(localDev) <= rCfg.logTol) {
        continuityFlags.push(true);
        if (Math.abs(globalShift) >= 0.08) {
          rubatoCount++;
          bm.rubato++;
        }
        jitterAbs.push(Math.abs(localDev) * (1 - rCfg.rubatoCredit * 0.45));
      } else {
        continuityFlags.push(false);
        if (localDev < -rCfg.logTol) {
          rushCount++;
          bm.rush++;
        } else {
          dragCount++;
          bm.drag++;
        }
        jitterAbs.push(Math.abs(localDev));
      }
    }

    let tempoDtPenalty = 0;
    const dtPts = stepPoints.filter(p => p.dtMs != null && isFinite(p.dtMs));
    if (dtPts.length >= 4 && !isWait) {
      const dtDevs = [];
      for (let i = 0; i < dtPts.length; i++) {
        const nb = [];
        for (let j = Math.max(0, i - 2); j <= Math.min(dtPts.length - 1, i + 2); j++) {
          if (j !== i) nb.push(dtPts[j].dtMs);
        }
        const locBase = nb.length ? median(nb) : 0;
        dtDevs.push(Math.abs(dtPts[i].dtMs - locBase));
      }
      const meanDevMs = mean(dtDevs);
      if (meanDevMs > rCfg.msTol * 0.5) {
        tempoDtPenalty = clamp((meanDevMs - rCfg.msTol * 0.5) / 14, 0, 26);
      }
    }

    const avgJitter = jitterAbs.length ? mean(jitterAbs) : 0;
    const avgJitterPct = Math.round((Math.exp(avgJitter) - 1) * 100);
    const badRatio = intervals.length ? (rushCount + dragCount + stallCount * 0.8) / intervals.length : 0;
    let rhythmScore;
    if (intervals.length < 2) {
      rhythmScore = hit > 0 ? Math.round(clamp(75 - tempoDtPenalty, 40, 92)) : 0;
    } else {
      const rawRhythm = 100 - (avgJitter * 145) - (badRatio * 34) - tempoDtPenalty;
      rhythmScore = Math.round(clamp(isWait ? (rawRhythm + 6) : rawRhythm, 15, 100));
    }
    const swingTargetPct = swingRatio > 0 ? Math.round(swingRatio * 100) : 0;
    const actualSwingPct = swingPairRatios.length >= 2 ? Math.round(median(swingPairRatios) * 100) : null;
    const swingTooStraight = !!(swingTargetPct >= 62 && actualSwingPct != null && actualSwingPct < 56);
    if (swingTooStraight) {
      rhythmScore = Math.max(15, rhythmScore - 6);
    }

    // 3. 力度層次（Dynamics）
    const playedVels = [];
    for (const ev of matchedEvents) {
      if (ev.vel != null && ev.vel > 0) {
        playedVels.push(ev.vel <= 1.05 ? ev.vel * 127 : ev.vel);
      }
    }
    const barExpectedDyn = [];
    const barActualDyn = [];
    for (let b = barStart; b <= barEnd; b++) {
      const bm = barMap.get(b);
      if (!bm || !bm.playedVels.length || !bm.expectedVels.length) continue;
      barExpectedDyn.push(mean(bm.expectedVels));
      barActualDyn.push(mean(bm.playedVels));
    }

    const dynRange = playedVels.length >= 4 ? (percentile(playedVels, 0.92) - percentile(playedVels, 0.08)) : 0;
    const isFlatInput = playedVels.length >= 4 && dynRange < 2.2 && payload.source === 'practice' &&
      events.some(e => e.source === 'kb' || e.source === 'screen');
    const dynCorr = pearson(barExpectedDyn, barActualDyn);

    let dynamicsScore = 76;
    let dynamicsNote = '';
    if (!playedVels.length) {
      dynamicsScore = 65;
      dynamicsNote = '未偵測到有效力度資料，以基本基準分計。';
    } else if (isFlatInput) {
      dynamicsScore = 76;
      dynamicsNote = '電腦鍵盤／螢幕琴鍵無力度感應（固定音量），接駁電鋼琴 MIDI 或上載錄音可精準評估 p/mf/f 層次。';
    } else {
      const rangeScore = dynRange < 8 ? (45 + dynRange * 3.5)
        : dynRange <= 62 ? (74 + clamp((dynRange - 8) / 28, 0, 1) * 24)
        : clamp(98 - (dynRange - 62) * 0.5, 70, 98);
      if (dynCorr != null) {
        const corrScore = clamp(62 + dynCorr * 38, 30, 100);
        dynamicsScore = Math.round(clamp(rangeScore * 0.55 + corrScore * 0.45, 25, 100));
        dynamicsNote = dynCorr >= 0.35
          ? `強弱起伏貼合樂譜力度標記（動態跨度 ${Math.round(dynRange)}，相關度 ${Math.round(dynCorr * 100)}%）。`
          : `動態跨度 ${Math.round(dynRange)}，部分段落強弱對比可再貼近樂譜標記。`;
      } else {
        dynamicsScore = Math.round(clamp(rangeScore, 30, 98));
        dynamicsNote = dynRange >= 18
          ? `音量動態層次自然（跨度 ${Math.round(dynRange)}），強弱有分明感。`
          : `整體音量較平（跨度 ${Math.round(dynRange)}），建議拉闊強弱對比。`;
      }
    }

    // 4. 完整性（Completeness）
    const activeBars = [];
    let coveredBars = 0;
    for (let b = barStart; b <= barEnd; b++) {
      const bm = barMap.get(b);
      if (!bm || bm.total === 0) continue;
      activeBars.push(b);
      if (bm.hit > 0) coveredBars++;
    }
    const barCoverage = activeBars.length ? coveredBars / activeBars.length : 1;
    let skippedSegments = payload.skips || 0;
    let inGap = false;
    for (const b of activeBars) {
      const bm = barMap.get(b);
      if (bm.hit === 0 && bm.total >= 2) {
        if (!inGap) { skippedSegments++; inGap = true; }
      } else {
        inGap = false;
      }
    }
    const completenessScore = Math.round(clamp(
      barCoverage * 100 - skippedSegments * 8 - stallCount * 4.5,
      10, 100
    ));

    // 5. 流暢表現（Fluency）
    const continuityRate = continuityFlags.length
      ? continuityFlags.filter(Boolean).length / continuityFlags.length
      : (hit > 0 ? 0.8 : 0);
    const retryRatio = retryCount / Math.max(1, hit + wrong);
    const extraRatio = extra / Math.max(1, totalTargets);
    let streak = 0, maxStreak = 0;
    for (const ev of events) {
      if (ev.ok && !ev.retry) { streak++; if (streak > maxStreak) maxStreak = streak; }
      else if (!ev.ok) { streak = 0; }
    }
    const streakBonus = clamp((maxStreak / Math.max(8, effectiveDenom * 0.4)) * 12, 0, 12);
    const fluencyScore = Math.round(clamp(
      continuityRate * 72 + (1 - clamp(retryRatio * 1.4, 0, 1)) * 22 - extraRatio * 18 + streakBonus * 0.6,
      15, 100
    ));

    const totalScore = Math.round(clamp(
      pitchScore * 0.30 +
      rhythmScore * 0.25 +
      dynamicsScore * 0.15 +
      completenessScore * 0.15 +
      fluencyScore * 0.15,
      0, 100
    ));
    const grade = gradeOf(totalScore);

    // 逐小節評分
    const barScores = [];
    for (let b = barStart; b <= barEnd; b++) {
      const bm = barMap.get(b);
      if (!bm || bm.total === 0) continue;
      const bPitchAcc = bm.hit / Math.max(1, bm.total + bm.wrong * 0.7 + bm.extra * 0.5);
      const bAvgRatio = bm.tempoRatios.length ? median(bm.tempoRatios) : 1.0;
      const bScore = Math.round(clamp(
        bPitchAcc * 100 - bm.wrong * 7 - bm.miss * 6 - bm.extra * 4 - (bm.rush + bm.drag) * 5 - bm.stalls * 10,
        0, 100
      ));
      const issues = [];
      if (bm.wrong > 0) issues.push(`錯音 ${bm.wrong}`);
      if (bm.miss > 0) issues.push(`漏音 ${bm.miss}`);
      if (bm.extra > 0) issues.push(`多彈 ${bm.extra}`);
      if (bm.stalls > 0) issues.push(`卡頓 ${bm.stalls}`);
      if (bm.drag > 0 || bAvgRatio > 1.18) issues.push('偏慢 / 拖拍');
      else if (bm.rush > 0 || bAvgRatio < 0.84) issues.push('偏快 / 搶拍');
      if (bm.retries > 1) issues.push(`重彈 ${bm.retries}`);

      barScores.push({
        bar: b + 1,
        score: bScore,
        total: bm.total,
        hit: bm.hit,
        wrong: bm.wrong,
        miss: bm.miss,
        extra: bm.extra,
        rush: bm.rush,
        drag: bm.drag,
        stalls: bm.stalls,
        retries: bm.retries,
        rhErr: bm.rhErr,
        lhErr: bm.lhErr,
        highErr: bm.highErr,
        lowErr: bm.lowErr,
        tempoRatio: bAvgRatio,
        issues
      });
    }

    const weakBars = barScores
      .slice()
      .sort((a, b) => a.score - b.score || (b.wrong + b.miss + b.stalls) - (a.wrong + a.miss + a.stalls) || a.bar - b.bar)
      .slice(0, 5);

    const report = {
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      ts: payload.ts || Date.now(),
      title: payload.title || ((typeof S !== 'undefined' && S) && S.title) || '未命名',
      source: payload.source || 'practice',
      sourceLabel: payload.sourceLabel || (payload.source === 'audio' ? '錄音 / 影片測評' : payload.source === 'midi' ? 'MIDI 錄音測評' : payload.source === 'offline' ? '離線深度評測' : (isWait ? '逐音跟練' : '跟拍陪練')),
      mode: payload.mode || 'tempo',
      hand: payload.hand || 'both',
      speed,
      range,
      rubato: rKey,
      total: totalScore,
      grade,
      dims: {
        pitch: pitchScore,
        rhythm: rhythmScore,
        dynamics: dynamicsScore,
        completeness: completenessScore,
        fluency: fluencyScore
      },
      metrics: {
        totalTargets,
        hit,
        wrong,
        miss,
        extra,
        rubatoCount,
        rushCount,
        dragCount,
        avgJitterPct,
        swingTargetPct,
        actualSwingPct,
        swingTooStraight,
        dynRange: Math.round(dynRange),
        dynCorr: dynCorr != null ? Math.round(dynCorr * 100) : null,
        dynamicsNote,
        isFlatInput,
        barCoveragePct: Math.round(barCoverage * 100),
        skippedSegments,
        stallCount,
        continuityPct: Math.round(continuityRate * 100),
        retryRatioPct: Math.round(retryRatio * 100),
        maxStreak
      },
      barScores,
      weakBars,
      advice: []
    };

    report.advice = generateTeacherAdvice(report);
    if (window.ExamScorer && typeof ExamScorer.enrichReport === 'function') {
      ExamScorer.enrichReport(report, payload);
    }
    if (window.ExamReport && typeof ExamReport.analyzeMusicalArch === 'function') {
      report.musicalArch = ExamReport.analyzeMusicalArch(payload, report);
    }
    return report;
  }

  /* ==================== 3. 中文老師式點評建議生成器 ==================== */
  function generateTeacherAdvice(rep) {
    const tips = [];
    const weakNeedWork = (rep.barScores || []).filter(b => b.score < 85);

    if (weakNeedWork.length) {
      const sortedByBar = weakNeedWork.slice().sort((a, b) => a.bar - b.bar);
      const groups = [];
      for (const b of sortedByBar) {
        const last = groups[groups.length - 1];
        if (last && b.bar <= last.end + 1) {
          last.end = b.bar;
          last.bars.push(b);
        } else {
          groups.push({ start: b.bar, end: b.bar, bars: [b] });
        }
      }
      groups.sort((a, b) => mean(a.bars.map(x => x.score)) - mean(b.bars.map(x => x.score)));
      for (const grp of groups.slice(0, 2)) {
        const rhSum = grp.bars.reduce((s, x) => s + (x.rhErr || 0), 0);
        const lhSum = grp.bars.reduce((s, x) => s + (x.lhErr || 0), 0);
        const hiSum = grp.bars.reduce((s, x) => s + (x.highErr || 0), 0);
        const loSum = grp.bars.reduce((s, x) => s + (x.lowErr || 0), 0);
        const slow = mean(grp.bars.map(x => x.tempoRatio || 1)) > 1.12 || grp.bars.some(x => (x.drag || 0) > 0);
        const fast = mean(grp.bars.map(x => x.tempoRatio || 1)) < 0.88 || grp.bars.some(x => (x.rush || 0) > 0);
        const stalled = grp.bars.some(x => (x.stalls || 0) > 0);
        const avgSc = mean(grp.bars.map(x => x.score));

        const rangeTxt = grp.start === grp.end ? `第 ${grp.start} 小節` : `第 ${grp.start}–${grp.end} 小節`;
        let handPart = '';
        let recHand = 'both';
        if (rhSum > lhSum * 1.5 && rhSum > 0) {
          handPart = hiSum >= rhSum * 0.45 ? '右手高音' : '右手旋律';
          recHand = 'rh';
        } else if (lhSum > rhSum * 1.5 && lhSum > 0) {
          handPart = loSum >= lhSum * 0.45 ? '左手低音' : '左手伴奏';
          recHand = 'lh';
        } else {
          handPart = '雙手配合';
        }

        const cause = stalled ? '出現停頓卡頓' : slow ? '偏慢或拖拍' : fast ? '略微搶拍' : '錯音／漏音較集中';
        const recSpeed = avgSc < 60 ? 0.65 : avgSc < 75 ? 0.75 : 0.85;
        const speedPct = Math.round(recSpeed * 100);
        const splitTip = recHand !== 'both' ? '分手練' : 'A-B 循環慢練';

        tips.push({
          kind: 'warn',
          text: `${rangeTxt}${handPart}${cause}，建議降速至 ${speedPct}% ${splitTip}，練熟指法銜接再逐步加速。`,
          action: {
            label: `🎯 跳練 ${rangeTxt}（${speedPct}%${recHand === 'rh' ? '・只練右手' : recHand === 'lh' ? '・只練左手' : ''}）`,
            barA: grp.start,
            barB: grp.end,
            speed: recSpeed,
            hand: recHand
          }
        });
      }
    }

    const m = rep.metrics || {};
    if ((m.rubatoCount || 0) >= 2 && rep.dims.rhythm >= 78) {
      tips.push({
        kind: 'ok',
        text: `你喺 ${m.rubatoCount} 處樂句做出咗自然嘅彈性速度（Rubato），系統已自動寬容唔會誤判成錯拍，音樂呼吸感好好！`
      });
    } else if (rep.dims.rhythm < 75) {
      const dir = (m.rushCount || 0) > (m.dragCount || 0) ? '搶拍偏多（容易越彈越快）' : '拖拍偏多（過門位容易遲入）';
      tips.push({
        kind: 'warn',
        text: `節奏穩定度有進步空間：今次${dir}，建議開啟跟拍模式＋節拍器，以 75%–80% 速度先穩住拍點。`
      });
    }

    if (!m.isFlatInput && rep.dims.dynamics < 72) {
      tips.push({
        kind: 'warn',
        text: `力度層次較平面（動態跨度 ${m.dynRange || 0}），建議喺樂譜 f 標記處下鍵果斷啲、p 段落收輕指尖觸鍵，令旋律更有立體感。`
      });
    } else if (!m.isFlatInput && rep.dims.dynamics >= 85) {
      tips.push({
        kind: 'ok',
        text: `力度層次控制出色，強弱對比鮮明自然，好有歌唱性。`
      });
    }

    if ((m.stallCount || 0) >= 2 || (m.skippedSegments || 0) >= 1) {
      tips.push({
        kind: 'warn',
        text: `今次偵測到 ${m.stallCount || 0} 次卡頓停頓${m.skippedSegments ? `與 ${m.skippedSegments} 次跳段` : ''}，建議先用「逐音跟練」掃清指法盲點，再一口氣連貫彈完。`
      });
    } else if ((m.retryRatioPct || 0) >= 18) {
      tips.push({
        kind: 'warn',
        text: `重彈修改比例約 ${m.retryRatioPct}%，練琴時可以刻意提前半拍「眼睛睇下一小節」，減少臨場回頭重彈。`
      });
    }

    if (!tips.length) {
      tips.push({
        kind: 'ok',
        text: `整體表現非常出色（總分 ${rep.total} 分）！可以試下開啟「自動遞增速 (+5%)」挑戰原速甚至 105% 速度鞏固肌肉記憶。`
      });
    }
    if (rep.metrics && rep.metrics.swingTargetPct > 0) {
      if (rep.metrics.swingTooStraight) {
        tips.unshift({
          kind: 'warn',
          text: `🎷 呢首係 Swing 搖擺曲目（目標 ${rep.metrics.swingTargetPct}% 長–短律動），目前八分音符實測約 ${rep.metrics.actualSwingPct}%（偏平均直拍）；建議拉長每拍第一粒八分、第二粒短促輕彈出「Da-doo, Da-doo」爵士搖擺感！`
        });
      } else if (rep.metrics.actualSwingPct != null) {
        tips.push({
          kind: 'ok',
          text: `🎷 Swing 搖擺律動到位！八分音符實測比例 ${rep.metrics.actualSwingPct}%（目標 ${rep.metrics.swingTargetPct}%），系統已按搖擺拍點精準評分，無任何拖拍誤判！`
        });
      }
    }
    return tips.slice(0, 5);
  }

  /* ==================== 4. 瀏覽器端錄音 / 影片自動對齊評測（STFT + Chroma DTW） ==================== */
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

  async function extractAudioFeatures(audioBuffer, onProg) {
    const targetSr = 11025;
    const { data, sr } = resampleMono(audioBuffer, targetSr);
    const N = 2048;
    const hop = 441;
    const nFrames = Math.max(1, Math.floor((data.length - N) / hop) + 1);

    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));

    const binHz = sr / N;
    const maxBin = (N >> 1) - 1;
    const midiBins = [];
    for (let m = 21; m <= 108; m++) {
      const f0 = 440 * Math.pow(2, (m - 69) / 12);
      const b1 = Math.round(f0 / binHz);
      const b2 = Math.round((f0 * 2) / binHz);
      const b3 = Math.round((f0 * 3) / binHz);
      midiBins.push([
        b1 >= 1 && b1 <= maxBin ? b1 : -1,
        b2 >= 1 && b2 <= maxBin ? b2 : -1,
        b3 >= 1 && b3 <= maxBin ? b3 : -1
      ]);
    }

    const chroma = new Array(nFrames);
    const pitchSal = new Array(nFrames);
    const rmsArr = new Float32Array(nFrames);
    const fluxArr = new Float32Array(nFrames);
    const re = new Float32Array(N);
    const im = new Float32Array(N);
    let prevMag = new Float32Array(maxBin + 1);

    for (let f = 0; f < nFrames; f++) {
      if (f % 80 === 0) {
        if (onProg) onProg(0.12 + 0.42 * (f / nFrames), `提取音高與音量特徵… ${Math.round((f / nFrames) * 100)}%`);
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
      rmsArr[f] = Math.sqrt(sumSq / N);
      fftRadix2(re, im);

      const mag = new Float32Array(maxBin + 1);
      let flux = 0;
      for (let b = 1; b <= maxBin; b++) {
        const v = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
        const lv = Math.log1p(v * 6);
        mag[b] = lv;
        const diff = lv - prevMag[b];
        if (diff > 0) flux += diff;
      }
      fluxArr[f] = flux;
      prevMag = mag;

      const sal = new Float32Array(88);
      const chr = new Float32Array(12);
      for (let k = 0; k < 88; k++) {
        const [b1, b2, b3] = midiBins[k];
        if (b1 < 0) continue;
        const e1 = Math.max(mag[b1], mag[Math.max(1, b1 - 1)] * 0.7, mag[Math.min(maxBin, b1 + 1)] * 0.7);
        const e2 = b2 > 0 ? mag[b2] : 0;
        const e3 = b3 > 0 ? mag[b3] : 0;
        const sc = e1 + Math.min(e1, e2) * 0.45 + Math.min(e1, e3) * 0.2;
        sal[k] = sc;
        chr[(k + 21) % 12] += sc;
      }
      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chr[c] * chr[c];
      norm = Math.sqrt(norm) || 1;
      for (let c = 0; c < 12; c++) chr[c] /= norm;

      chroma[f] = chr;
      pitchSal[f] = sal;
    }

    const peakRms = percentile(Array.from(rmsArr), 0.96) || 1e-4;
    const silThr = Math.max(peakRms * 0.06, 0.002);
    let fStart = 0, fEnd = nFrames - 1;
    while (fStart < nFrames - 5 && rmsArr[fStart] < silThr) fStart++;
    while (fEnd > fStart + 5 && rmsArr[fEnd] < silThr) fEnd--;
    fStart = Math.max(0, fStart - 2);
    fEnd = Math.min(nFrames - 1, fEnd + 3);

    return {
      fps: sr / hop,
      dtFrame: hop / sr,
      fStart,
      fEnd,
      chroma: chroma.slice(fStart, fEnd + 1),
      pitchSal: pitchSal.slice(fStart, fEnd + 1),
      rms: rmsArr.slice(fStart, fEnd + 1),
      flux: fluxArr.slice(fStart, fEnd + 1),
      peakRms
    };
  }

  function buildReferenceChroma(scoreCtx, fps) {
    const spq = 60 / (scoreCtx.bpm || 100);
    const q0 = (scoreCtx.range[0] - 1) * scoreCtx.B;
    const qEnd = scoreCtx.range[1] * scoreCtx.B;
    const durSec = Math.max(0.5, (qEnd - q0) * spq);
    const nFrames = Math.max(4, Math.ceil(durSec * fps));
    const chroma = Array.from({ length: nFrames }, () => new Float32Array(12));

    const swR = scoreCtx.swing || 0, swBt = scoreCtx.meterBeatType || 4;
    for (const t of scoreCtx.targets) {
      const swS = applySwingQ(t.q, swR, swBt);
      const swE = applySwingQ(Math.max(t.e, t.q + 0.15), swR, swBt);
      const fA = clamp(Math.floor(((swS - q0) * spq) * fps), 0, nFrames - 1);
      const fB = clamp(Math.ceil(((swE - q0) * spq) * fps), fA + 1, nFrames);
      const pc = ((t.pitch % 12) + 12) % 12;
      const pc5 = (pc + 7) % 12;
      const w = (t.vel || 75) / 100;
      for (let f = fA; f < fB; f++) {
        const decay = Math.exp(-((f - fA) / (fps * 1.4)));
        chroma[f][pc] += w * (0.4 + 0.6 * decay);
        chroma[f][pc5] += w * 0.12 * decay;
      }
    }
    for (let f = 0; f < nFrames; f++) {
      let norm = 0;
      for (let c = 0; c < 12; c++) norm += chroma[f][c] * chroma[f][c];
      norm = Math.sqrt(norm);
      if (norm > 1e-6) {
        for (let c = 0; c < 12; c++) chroma[f][c] /= norm;
      }
    }
    return { chroma, q0, spq, fps, nFrames };
  }

  async function runChromaDTW(refChr, recChr, onProg) {
    const step = Math.max(1, Math.ceil(Math.max(refChr.length, recChr.length) / 900));
    const A = [], B = [];
    for (let i = 0; i < refChr.length; i += step) A.push(refChr[i]);
    for (let j = 0; j < recChr.length; j += step) B.push(recChr[j]);

    const n = A.length, m = B.length;
    const band = Math.max(28, Math.round(Math.max(n, m) * 0.34));
    const INF = 1e12;
    const dp = new Float32Array(n * m).fill(INF);
    const bp = new Uint8Array(n * m);

    const cosDist = (u, v) => {
      let dot = 0, su = 0, sv = 0;
      for (let c = 0; c < 12; c++) { dot += u[c] * v[c]; su += u[c]; sv += v[c]; }
      if (su < 1e-5 && sv < 1e-5) return 0.15;
      if (su < 1e-5 || sv < 1e-5) return 0.65;
      return 1 - clamp(dot, 0, 1);
    };

    dp[0] = cosDist(A[0], B[0]);
    for (let i = 0; i < n; i++) {
      if (i % 60 === 0) {
        if (onProg) onProg(0.56 + 0.28 * (i / n), `自動對齊樂譜與演奏時間軸（支援 Rubato）… ${Math.round((i / n) * 100)}%`);
        await new Promise(r => setTimeout(r, 0));
      }
      const center = Math.round((i / Math.max(1, n - 1)) * (m - 1));
      const jMin = Math.max(0, center - band);
      const jMax = Math.min(m - 1, center + band);
      for (let j = jMin; j <= jMax; j++) {
        if (i === 0 && j === 0) continue;
        const d = cosDist(A[i], B[j]);
        const idx = i * m + j;
        let best = INF, dir = 1;
        if (i > 0 && j > 0) {
          const v = dp[(i - 1) * m + (j - 1)] + d;
          if (v < best) { best = v; dir = 1; }
        }
        if (i > 0) {
          const v = dp[(i - 1) * m + j] + d * 1.12;
          if (v < best) { best = v; dir = 2; }
        }
        if (j > 0) {
          const v = dp[i * m + (j - 1)] + d * 1.12;
          if (v < best) { best = v; dir = 3; }
        }
        dp[idx] = best;
        bp[idx] = dir;
      }
    }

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

    const refToRec = new Float32Array(refChr.length);
    let pIdx = 0;
    for (let rf = 0; rf < refChr.length; rf++) {
      while (pIdx < path.length - 2 && path[pIdx + 1][0] <= rf) pIdx++;
      const [r0, c0] = path[pIdx];
      const [r1, c1] = path[Math.min(path.length - 1, pIdx + 1)];
      if (r1 <= r0) refToRec[rf] = c0;
      else {
        const frac = clamp((rf - r0) / (r1 - r0), 0, 1);
        refToRec[rf] = c0 + (c1 - c0) * frac;
      }
    }
    return { refToRec, path, step };
  }

  async function analyzeAudioFile(file, scoreCtx, rubatoLevel, onProg) {
    if (onProg) onProg(0.05, '解碼音頻／影片檔案…');
    if (typeof decodeAny !== 'function') {
      throw new Error('找不到解碼器 decodeAny，請確認喺 Music Editor 主頁開啟。');
    }
    const ab = await decodeAny(file);
    const feat = await extractAudioFeatures(ab, onProg);
    const ref = buildReferenceChroma(scoreCtx, feat.fps);
    const { refToRec } = await runChromaDTW(ref.chroma, feat.chroma, onProg);

    if (onProg) onProg(0.88, '比對逐粒音準、力度與 Rubato 節奏…');
    await new Promise(r => setTimeout(r, 0));

    const allMaxSal = feat.pitchSal.map(s => {
      let mx = 0;
      for (let k = 0; k < 88; k++) if (s[k] > mx) mx = s[k];
      return mx;
    });
    const salRef = percentile(allMaxSal, 0.85) || 1.0;
    const fluxRef = percentile(Array.from(feat.flux), 0.90) || 1.0;
    const rmsP10 = Math.max(1e-5, percentile(Array.from(feat.rms), 0.10));
    const rmsP95 = Math.max(rmsP10 * 1.5, percentile(Array.from(feat.rms), 0.95));

    const rmsToVel = r => {
      const db = 20 * Math.log10(Math.max(1e-5, r) / rmsP95);
      return clamp(Math.round(108 + db * 2.2), 24, 120);
    };

    const events = [];
    const matchedRecFrames = new Set();

    const swR = scoreCtx.swing || 0, swBt = scoreCtx.meterBeatType || 4;
    for (const t of scoreCtx.targets) {
      const swQ = applySwingQ(t.q, swR, swBt);
      const rf = clamp(Math.round(((swQ - ref.q0) * ref.spq) * ref.fps), 0, ref.nFrames - 1);
      const cfCenter = Math.round(refToRec[rf]);
      const win = Math.max(2, Math.round(0.18 * feat.fps));
      const fA = clamp(cfCenter - win, 0, feat.pitchSal.length - 1);
      const fB = clamp(cfCenter + win, 0, feat.pitchSal.length - 1);

      const mIdx = clamp(t.pitch - 21, 0, 87);
      let bestFrame = cfCenter, bestScore = -1, bestPitchE = 0, bestChromaE = 0;
      let rivalPitch = t.pitch, rivalE = 0;

      for (let f = fA; f <= fB; f++) {
        const sal = feat.pitchSal[f];
        const eExact = sal[mIdx];
        const eOct = Math.max(
          mIdx >= 12 ? sal[mIdx - 12] * 0.72 : 0,
          mIdx + 12 < 88 ? sal[mIdx + 12] * 0.72 : 0
        );
        const eTarget = Math.max(eExact, eOct);
        const fluxBonus = (feat.flux[f] / fluxRef) * 0.35;
        const sc = eTarget + fluxBonus;
        if (sc > bestScore) {
          bestScore = sc;
          bestFrame = f;
          bestPitchE = eTarget;
          bestChromaE = feat.chroma[f][((t.pitch % 12) + 12) % 12];
        }
        for (let k = 0; k < 88; k++) {
          if (Math.abs(k - mIdx) <= 1 || Math.abs(k - mIdx) === 12) continue;
          if (sal[k] > rivalE) { rivalE = sal[k]; rivalPitch = k + 21; }
        }
      }

      const localRms = feat.rms[bestFrame] || 0;
      const vel = rmsToVel(localRms);
      const actualTimeSec = bestFrame * feat.dtFrame;
      const isPresent = (bestPitchE >= salRef * 0.24 || bestChromaE >= 0.26) && localRms >= feat.peakRms * 0.055;

      if (isPresent) {
        matchedRecFrames.add(bestFrame);
        events.push({
          t: actualTimeSec,
          mode: 'tempo',
          bar: t.bar,
          q: t.q,
          hand: t.hand,
          target: t.pitch,
          targetId: t.id,
          expectedVel: t.vel,
          played: t.pitch,
          vel: vel / 127,
          ok: true,
          source: 'audio'
        });
      } else if (rivalE >= salRef * 0.38 && localRms >= feat.peakRms * 0.12) {
        events.push({
          t: actualTimeSec,
          mode: 'tempo',
          bar: t.bar,
          q: t.q,
          hand: t.hand,
          target: t.pitch,
          targetId: t.id,
          expectedVel: t.vel,
          played: rivalPitch,
          vel: vel / 127,
          ok: false,
          extra: false,
          source: 'audio'
        });
      } else {
        events.push({
          t: actualTimeSec,
          mode: 'tempo',
          bar: t.bar,
          q: t.q,
          hand: t.hand,
          target: t.pitch,
          targetId: t.id,
          expectedVel: t.vel,
          played: null,
          ok: false,
          miss: true,
          source: 'audio'
        });
      }
    }

    const extraThr = fluxRef * 0.85;
    let lastExtraF = -10;
    for (let f = 2; f < feat.flux.length - 2; f++) {
      if (f - lastExtraF < Math.round(0.22 * feat.fps)) continue;
      if (feat.flux[f] < extraThr || feat.rms[f] < feat.peakRms * 0.16) continue;
      if (feat.flux[f] < feat.flux[f - 1] || feat.flux[f] < feat.flux[f + 1]) continue;
      let nearMatched = false;
      for (let df = -5; df <= 5; df++) {
        if (matchedRecFrames.has(f + df)) { nearMatched = true; break; }
      }
      if (!nearMatched) {
        lastExtraF = f;
        let bestRf = 0, bestDiff = Infinity;
        for (let rf = 0; rf < refToRec.length; rf++) {
          const d = Math.abs(refToRec[rf] - f);
          if (d < bestDiff) { bestDiff = d; bestRf = rf; }
        }
        const qEst = ref.q0 + (bestRf / ref.fps) / ref.spq;
        const barEst = clamp(Math.floor(qEst / scoreCtx.B), scoreCtx.range[0] - 1, scoreCtx.range[1] - 1);
        events.push({
          t: f * feat.dtFrame,
          mode: 'tempo',
          bar: barEst,
          q: qEst,
          hand: 'MIX',
          target: null,
          played: null,
          vel: rmsToVel(feat.rms[f]) / 127,
          ok: false,
          extra: true,
          source: 'audio'
        });
      }
    }

    events.sort((a, b) => a.t - b.t);
    if (onProg) onProg(1.0, '分析完成！');

    return {
      source: 'audio',
      sourceLabel: `錄音 / 影片測評（${file.name}）`,
      completed: true,
      title: scoreCtx.title,
      mode: 'tempo',
      hand: scoreCtx.hand,
      speed: 1.0,
      range: scoreCtx.range,
      bpm: scoreCtx.bpm,
      B: scoreCtx.B,
      swing: scoreCtx.swing || 0,
      meterBeatType: scoreCtx.meterBeatType || 4,
      totalBars: scoreCtx.totalBars,
      dyn: scoreCtx.dyn,
      chords: scoreCtx.chords || [],
      skips: 0,
      targets: scoreCtx.targets,
      events,
      ts: Date.now()
    };
  }

  /* ==================== 5. MIDI 錄音檔精準對齊評測 ==================== */
  async function analyzeMidiFile(file, scoreCtx, onProg) {
    if (onProg) onProg(0.15, '讀取演奏 MIDI 檔案…');
    if (typeof Midi === 'undefined') throw new Error('MIDI 解析器未載入');
    const buf = await file.arrayBuffer();
    const midi = new Midi(buf);
    const played = [];
    const rawPedal = [];
    for (const tr of midi.tracks) {
      if (tr.channel === 9 || (tr.instrument && tr.instrument.percussion)) continue;
      const cc64 = tr.controlChanges && tr.controlChanges[64];
      if (Array.isArray(cc64)) {
        for (const ev of cc64) rawPedal.push({ t: ev.time, val: Math.round((ev.value || 0) * 127), down: (ev.value || 0) >= 0.5 });
      }
      for (const n of tr.notes) {
        played.push({
          pitch: n.midi,
          t: n.time,
          dur: Math.max(0.03, n.duration),
          vel: clamp(n.velocity || 0.7, 0.05, 1.0),
          used: false
        });
      }
    }
    if (!played.length) throw new Error('呢個 MIDI 檔入面搵唔到音符');
    played.sort((a, b) => a.t - b.t || a.pitch - b.pitch);

    if (onProg) onProg(0.45, '對齊演奏 MIDI 與樂譜目標音符…');
    await new Promise(r => setTimeout(r, 0));

    const targets = scoreCtx.targets;
    if (!targets.length) throw new Error('目前所選範圍內樂譜無音符');

    const swR = scoreCtx.swing || 0, swBt = scoreCtx.meterBeatType || 4;
    const t0Score = applySwingQ(targets[0].q, swR, swBt);
    const tEndScore = applySwingQ(targets[targets.length - 1].q, swR, swBt);
    const qSpan = Math.max(1, tEndScore - t0Score);
    const t0Play = played[0].t;
    const tEndPlay = played[played.length - 1].t;
    const refSpq = 60 / (scoreCtx.bpm || 100);

    // v68 強化：以局部音符間距中位數估算真實演奏速度（抗中途停頓與半曲錄音失真）
    const scoreSteps = [];
    for (const tn of targets) {
      const sq = applySwingQ(tn.q, swR, swBt);
      if (!scoreSteps.length || sq - scoreSteps[scoreSteps.length - 1] > 0.08) scoreSteps.push(sq);
    }
    const playSteps = [];
    for (const pn of played) {
      if (!playSteps.length || pn.t - playSteps[playSteps.length - 1] > 0.045) playSteps.push(pn.t);
    }
    const localSpqs = [];
    const limPair = Math.min(scoreSteps.length, playSteps.length) - 1;
    for (let k = 0; k < limPair; k++) {
      const dq = scoreSteps[k + 1] - scoreSteps[k];
      const dt = playSteps[k + 1] - playSteps[k];
      if (dq >= 0.2 && dt >= 0.06 && dt <= refSpq * dq * 2.8) {
        const candSpq = dt / dq;
        if (candSpq >= refSpq * 0.4 && candSpq <= refSpq * 2.4) localSpqs.push(candSpq);
      }
    }
    const globalSpq = (tEndPlay - t0Play) / qSpan;
    const estSpq = clamp(localSpqs.length >= 6 ? median(localSpqs) : globalSpq, refSpq * 0.45, refSpq * 2.2);

    let rollingOffset = t0Play - t0Score * estSpq;
    let consecMiss = 0;
    const events = [];

    for (const tn of targets) {
      const swQ = applySwingQ(tn.q, swR, swBt);
      const expT = swQ * estSpq + rollingOffset;
      const winSec = Math.max(0.28, estSpq * 0.75);
      let best = null, bestDist = Infinity;
      for (const pn of played) {
        if (pn.used) continue;
        const dt = pn.t - expT;
        if (dt < -winSec) continue;
        if (dt > winSec) break;
        if (pn.pitch === tn.pitch && Math.abs(dt) < bestDist) {
          best = pn;
          bestDist = Math.abs(dt);
        }
      }
      // 中途停頓再重連保護：連續漏配 >= 2 粒後，容許向前搜索最多 6 秒重新對齊停頓後落點
      if (!best && consecMiss >= 2) {
        const resyncWin = Math.max(2.5, Math.min(6.0, estSpq * 6));
        for (const pn of played) {
          if (pn.used) continue;
          const dt = pn.t - expT;
          if (dt < 0) continue;
          if (dt > resyncWin) break;
          if (pn.pitch === tn.pitch) {
            best = pn;
            rollingOffset = pn.t - swQ * estSpq;
            break;
          }
        }
      }
      if (best) consecMiss = 0; else consecMiss++;
      if (best) {
        best.used = true;
        const dtMs = Math.round((best.t - expT) * 1000);
        rollingOffset = rollingOffset * 0.78 + (best.t - swQ * estSpq) * 0.22;
        events.push({
          t: best.t,
          mode: 'tempo',
          bar: tn.bar,
          q: tn.q,
          hand: tn.hand,
          target: tn.pitch,
          targetId: tn.id,
          expectedVel: tn.vel,
          played: best.pitch,
          dtMs,
          vel: best.vel,
          heldMs: Math.round(best.dur * 1000),
          stacc: !!tn.stacc,
          orn: tn.orn || null,
          ok: true,
          source: 'midi'
        });
      } else {
        let wrongCand = null, wDist = Infinity;
        for (const pn of played) {
          if (pn.used) continue;
          const dt = pn.t - expT;
          if (dt < -0.18) continue;
          if (dt > 0.18) break;
          if (Math.abs(pn.pitch - tn.pitch) <= 5 && Math.abs(dt) < wDist) {
            wrongCand = pn;
            wDist = Math.abs(dt);
          }
        }
        if (wrongCand) {
          wrongCand.used = true;
          events.push({
            t: wrongCand.t,
            mode: 'tempo',
            bar: tn.bar,
            q: tn.q,
            hand: tn.hand,
            target: tn.pitch,
            targetId: tn.id,
            expectedVel: tn.vel,
            played: wrongCand.pitch,
            vel: wrongCand.vel,
            ok: false,
            extra: false,
            source: 'midi'
          });
        } else {
          events.push({
            t: expT,
            mode: 'tempo',
            bar: tn.bar,
            q: tn.q,
            hand: tn.hand,
            target: tn.pitch,
            targetId: tn.id,
            expectedVel: tn.vel,
            played: null,
            ok: false,
            miss: true,
            source: 'midi'
          });
        }
      }
    }

    for (const pn of played) {
      if (pn.used) continue;
      const qEst = (pn.t - rollingOffset) / estSpq;
      const barEst = clamp(Math.floor(qEst / scoreCtx.B), scoreCtx.range[0] - 1, scoreCtx.range[1] - 1);
      events.push({
        t: pn.t,
        mode: 'tempo',
        bar: barEst,
        q: qEst,
        hand: pn.pitch >= 60 ? 'RH' : 'LH',
        target: null,
        played: pn.pitch,
        vel: pn.vel,
        ok: false,
        extra: true,
        source: 'midi'
      });
    }

    events.sort((a, b) => a.t - b.t);
    if (onProg) onProg(1.0, 'MIDI 精準評測完成！');

    return {
      source: 'midi',
      sourceLabel: `MIDI 精準測評（${file.name}）`,
      completed: true,
      title: scoreCtx.title,
      mode: 'tempo',
      hand: scoreCtx.hand,
      speed: clamp(Math.round((refSpq / estSpq) * 100) / 100, 0.25, 2.0),
      range: scoreCtx.range,
      bpm: scoreCtx.bpm,
      B: scoreCtx.B,
      swing: scoreCtx.swing || 0,
      meterBeatType: scoreCtx.meterBeatType || 4,
      totalBars: scoreCtx.totalBars,
      dyn: scoreCtx.dyn,
      chords: scoreCtx.chords || [],
      pedalEvents: rawPedal.map(pe => {
        const qEst = Math.max(0, (pe.t - rollingOffset) / estSpq);
        return { t: pe.t, q: qEst, bar: Math.max(0, Math.min(scoreCtx.totalBars - 1, Math.floor(qEst / (scoreCtx.B || 4)))), val: pe.val, down: pe.down };
      }),
      skips: 0,
      targets,
      events,
      ts: Date.now()
    };
  }

  /* ==================== 6. 進步曲線紀錄（v69 IndexedDB 大容量儲存＋自動遷移） ==================== */
  function loadHistory() {
    try {
      if (window.AppStorage) {
        const arr = AppStorage.getSync(HIST_KEY, []);
        return Array.isArray(arr) ? arr : [];
      }
      const raw = localStorage.getItem(HIST_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  let _quotaWarned = false;
  function saveHistory(arr) {
    const trimmed = Array.isArray(arr) ? arr.slice(-2000) : [];
    if (window.AppStorage) {
      AppStorage.set(HIST_KEY, trimmed, {
        fallbackTransform: a => (Array.isArray(a) ? a.slice(-200) : [])
      }).catch(() => {});
      return true;
    }
    const caps = [300, 150, 60];
    for (const cap of caps) {
      try {
        localStorage.setItem(HIST_KEY, JSON.stringify(trimmed.slice(-cap)));
        return true;
      } catch (e) {}
    }
    if (!_quotaWarned) {
      _quotaWarned = true;
      setTimeout(() => alert('⚠ 瀏覽器本機儲存空間已滿，未能保存新嘅進步曲線紀錄。建議喺「📈 進步曲線」先匯出 JSON 備份，再清除部分舊紀錄。'), 60);
    }
    return false;
  }
  if (window.AppStorage) {
    AppStorage.onReady(() => {
      const modal = $a('assessModal');
      if (modal && !modal.hidden && state.activeTab === 'history') renderHistory();
    });
  }

  function recordHistory(rep) {
    if (!rep || rep.total == null) return;
    const hist = loadHistory();
    if (hist.some(x => x.id === rep.id)) return;
    hist.push({
      id: rep.id,
      title: rep.title || '未命名',
      ts: rep.ts || Date.now(),
      date: fmtDate(rep.ts),
      total: rep.total,
      grade: rep.grade ? rep.grade.letter : gradeOf(rep.total).letter,
      dims: { ...rep.dims },
      source: rep.source,
      sourceLabel: rep.sourceLabel,
      hand: rep.hand,
      speed: rep.speed,
      range: rep.range,
      stalls: (rep.metrics && rep.metrics.stallCount) || 0,
      abrsmScore: (rep.exam && rep.exam.abrsm) ? rep.exam.abrsm.score : null,
      compScore: (rep.exam && rep.exam.comp) ? rep.exam.comp.score : null,
      tech: (rep.exam && rep.exam.tech) ? {
        voicing: rep.exam.tech.voicing.available ? rep.exam.tech.voicing.score : null,
        articulation: rep.exam.tech.articulation.available ? rep.exam.tech.articulation.score : null,
        handSync: rep.exam.tech.handSync.available ? rep.exam.tech.handSync.score : null,
        pedal: rep.exam.tech.pedal.available ? rep.exam.tech.pedal.score : null
      } : null,
      arch: rep.musicalArch ? {
        tapering: rep.musicalArch.tapering && rep.musicalArch.tapering.available ? rep.musicalArch.tapering.score : null,
        climax: rep.musicalArch.climax && rep.musicalArch.climax.available ? rep.musicalArch.climax.score : null,
        evenness: rep.musicalArch.evenness && rep.musicalArch.evenness.available ? rep.musicalArch.evenness.score : null,
        heavyLhCount: (rep.musicalArch.heavyLhBars || []).length
      } : null
    });
    saveHistory(hist);
  }

  function exportHistoryJson() {
    const data = loadHistory();
    if (!data.length) { alert('目前未有進步曲線紀錄可匯出。'); return; }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `music-editor-progress-${new Date().toISOString().slice(0, 10)}.json`);
  }

  function exportHistoryCsv() {
    const data = loadHistory();
    if (!data.length) { alert('目前未有進步曲線紀錄可匯出。'); return; }
    const header = ['日期', '歌名', '來源', '範圍', '速度', '總分', '等級', '音準', '節奏穩定', '力度層次', '完整性', '流暢表現'];
    const rows = data.map(r => [
      r.date || fmtDate(r.ts),
      `"${String(r.title || '').replace(/"/g, '""')}"`,
      `"${String(r.sourceLabel || r.source || '').replace(/"/g, '""')}"`,
      r.range ? `第${r.range[0]}-${r.range[1]}小節` : '',
      r.speed ? `${Math.round(r.speed * 100)}%` : '100%',
      r.total,
      r.grade || '',
      r.dims ? r.dims.pitch : '',
      r.dims ? r.dims.rhythm : '',
      r.dims ? r.dims.dynamics : '',
      r.dims ? r.dims.completeness : '',
      r.dims ? r.dims.fluency : ''
    ].join(','));
    const csv = '\uFEFF' + [header.join(','), ...rows].join('\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `music-editor-progress-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  }

  /* ==================== 7. Canvas 繪圖：五邊形雷達圖 & 折線進步圖 ==================== */
  function setupHiDpiCanvas(canvas, cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(120, Math.round(cssW || canvas.clientWidth || 300));
    const h = Math.max(120, Math.round(cssH || canvas.clientHeight || 240));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function drawRadarChart(canvas, dims) {
    if (!canvas || !dims) return;
    const { ctx, w, h } = setupHiDpiCanvas(canvas, canvas.clientWidth || 296, 255);
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2 + 8;
    const R = Math.min(w, h) * 0.34;
    const axes = Array.isArray(dims) ? dims : [
      { key: 'pitch', label: '音準準確', val: dims.pitch || 0 },
      { key: 'rhythm', label: '節奏穩定', val: dims.rhythm || 0 },
      { key: 'dynamics', label: '力度層次', val: dims.dynamics || 0 },
      { key: 'completeness', label: '完整性', val: dims.completeness || 0 },
      { key: 'fluency', label: '流暢表現', val: dims.fluency || 0 }
    ];
    const N = axes.length;
    const pt = (idx, ratio) => {
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / N;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };

    for (let ring = 1; ring <= 5; ring++) {
      const r = ring / 5;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const [x, y] = pt(i, r);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = ring % 2 === 0 ? 'rgba(31,181,143,0.03)' : 'rgba(255,255,255,0.015)';
      ctx.fill();
      ctx.strokeStyle = ring === 5 ? 'rgba(127,240,207,0.28)' : 'rgba(148,163,184,0.16)';
      ctx.lineWidth = ring === 5 ? 1.2 : 1;
      ctx.stroke();
    }

    for (let i = 0; i < N; i++) {
      const [x, y] = pt(i, 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(x, y);
      ctx.strokeStyle = 'rgba(148,163,184,0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, R);
    grad.addColorStop(0, 'rgba(56,189,248,0.42)');
    grad.addColorStop(1, 'rgba(31,181,143,0.24)');
    ctx.beginPath();
    axes.forEach((a, i) => {
      const [x, y] = pt(i, clamp(a.val, 4, 100) / 100);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = '#2ee6b8';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = '600 12px -apple-system,BlinkMacSystemFont,"PingFang HK","Microsoft JhengHei",sans-serif';
    axes.forEach((a, i) => {
      const [vx, vy] = pt(i, clamp(a.val, 4, 100) / 100);
      ctx.beginPath();
      ctx.arc(vx, vy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = scoreColor(a.val);
      ctx.fill();
      ctx.strokeStyle = '#091318';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const [lx, ly] = pt(i, 1.27);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#dbe7f0';
      ctx.fillText(a.label, lx, ly - 6);
      ctx.fillStyle = scoreColor(a.val);
      ctx.font = '700 12px -apple-system,BlinkMacSystemFont,sans-serif';
      ctx.fillText(String(Math.round(a.val)), lx, ly + 9);
      ctx.font = '600 12px -apple-system,BlinkMacSystemFont,"PingFang HK","Microsoft JhengHei",sans-serif';
    });
  }

  function drawProgressChart(canvas, records) {
    if (!canvas) return;
    const { ctx, w, h } = setupHiDpiCanvas(canvas, canvas.clientWidth || 720, 230);
    ctx.clearRect(0, 0, w, h);

    const padL = 38, padR = 20, padT = 22, padB = 34;
    const pw = Math.max(40, w - padL - padR);
    const ph = Math.max(40, h - padT - padB);

    ctx.font = '11px -apple-system,BlinkMacSystemFont,sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [0, 25, 50, 75, 100]) {
      const y = padT + ph * (1 - v / 100);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.strokeStyle = v === 75 ? 'rgba(31,181,143,0.22)' : 'rgba(148,163,184,0.14)';
      ctx.setLineDash(v === 0 || v === 100 ? [] : [4, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#7f95a6';
      ctx.fillText(String(v), padL - 7, y);
    }

    if (!records || !records.length) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8aa0b2';
      ctx.font = '13px -apple-system,BlinkMacSystemFont,"PingFang HK",sans-serif';
      ctx.fillText('暫未有此曲評測紀錄，完成陪練或一鍵測評後會自動繪製進步曲線', w / 2, h / 2);
      return;
    }

    const pts = records.map((r, i) => {
      const x = records.length === 1 ? padL + pw / 2 : padL + (i / (records.length - 1)) * pw;
      const y = padT + ph * (1 - clamp(r.total || 0, 0, 100) / 100);
      return { x, y, r };
    });

    if (pts.length >= 2) {
      const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
      grad.addColorStop(0, 'rgba(31,181,143,0.32)');
      grad.addColorStop(1, 'rgba(31,181,143,0.01)');
      ctx.beginPath();
      ctx.moveTo(pts[0].x, padT + ph);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(pts[pts.length - 1].x, padT + ph);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.strokeStyle = '#2ee6b8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    const labelStep = Math.max(1, Math.ceil(pts.length / 8));
    pts.forEach((p, idx) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.8, 0, Math.PI * 2);
      ctx.fillStyle = scoreColor(p.r.total);
      ctx.fill();
      ctx.strokeStyle = '#0c131a';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.font = '700 11px -apple-system,BlinkMacSystemFont,sans-serif';
      ctx.fillStyle = '#e8fff8';
      ctx.fillText(String(p.r.total), p.x, p.y - 7);

      if (idx % labelStep === 0 || idx === pts.length - 1) {
        ctx.textBaseline = 'top';
        ctx.font = '11px -apple-system,BlinkMacSystemFont,sans-serif';
        ctx.fillStyle = '#8aa0b2';
        ctx.fillText(fmtShortDate(p.r.ts), p.x, padT + ph + 8);
      }
    });
  }

  /* ==================== 8. 建立彈窗 UI 與渲染 ==================== */
  function buildUI() {
    if (state.uiBuilt) return;
    state.uiBuilt = true;

    const modal = document.createElement('div');
    modal.id = 'assessModal';
    modal.className = 'as-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="as-card" role="dialog" aria-modal="true" aria-label="五維度練琴評測報告">
        <div class="as-head">
          <div class="as-head-title">
            <h2>📊 <span id="asSongTitle">五維度練琴評測報告</span></h2>
            <div class="as-meta" id="asMetaLine">支援 Rubato 彈性速度寬容・五維雷達圖・薄弱小節一鍵重練・進步曲線</div>
          </div>
          <div class="as-tabs" id="asTabs">
            <button type="button" class="as-tab on" data-tab="report">📊 五維報告</button>
            <button type="button" class="as-tab" data-tab="upload">🏆 一鍵錄音 / 影片測評</button>
            <button type="button" class="as-tab" data-tab="history">📈 進步曲線</button>
          </div>
          <div class="as-head-right">
            <button type="button" class="as-btn" id="asClose">✕ 關閉</button>
          </div>
        </div>

        <div class="as-body">
          <div class="as-pane" id="asTabReport">
            <div class="as-empty" id="asReportEmpty">
              <h3>暫未有今次練琴評測報告</h3>
              <p>你可以用「🎯 陪練模式」完成一段或全曲（完成後會自動彈出報告），或者撳「🏆 一鍵錄音 / 影片測評」上載自己彈琴嘅錄音／影片／MIDI，對照目前樂譜即時打分。</p>
              <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
                <button type="button" class="as-btn primary" id="asEmptyGoUpload">🏆 立即上載錄音 / 影片測評</button>
                <button type="button" class="as-btn" id="asEmptyGoPractice">🎯 開啟陪練模式</button>
              </div>
            </div>

            <div id="asReportContent" hidden>
              <div class="as-overview">
                <div class="as-radar-box">
                  <div class="as-score-top">
                    <div class="as-score-big">
                      <span class="as-score-num" id="asScoreNum">—</span>
                      <span class="as-score-max">/ 100</span>
                    </div>
                    <div class="as-grade-badge" id="asScoreGrade">
                      <span>—</span>
                      <small id="asScoreTag">—</small>
                    </div>
                  </div>
                  <canvas id="asRadarCanvas" width="300" height="255"></canvas>
                  <div class="as-rubato-row">
                    <span title="計算相鄰音符局部相對速度比率，區分合理漸快漸慢（Rubato）與真正搶拍／拖拍">Rubato 寬容度</span>
                    <select id="asRubatoSel">
                      <option value="standard" selected>標準 Rubato 寬容</option>
                      <option value="loose">浪漫彈性寬鬆</option>
                      <option value="strict">嚴格節拍器</option>
                    </select>
                  </div>
                </div>
                <div class="as-dims" id="asDimCards"></div>
              </div>

              <div class="as-split" style="margin-top:14px">
                <div class="as-panel">
                  <div class="as-panel-head">
                    <h3>👩‍🏫 老師點評與練琴建議</h3>
                  </div>
                  <div class="as-advice-list" id="asAdviceList"></div>
                </div>
                <div class="as-panel">
                  <div class="as-panel-head">
                    <h3>🔥 Top 5 薄弱小節（點擊即刻 A-B 循環重練）</h3>
                    <button type="button" class="as-btn warn sm" id="asWeakAllBtn" hidden>🔁 重練最弱區間</button>
                  </div>
                  <div class="as-weak-list" id="asWeakList"></div>
                </div>
              </div>
            </div>
          </div>

          <div class="as-pane" id="asTabUpload" hidden>
            <div class="as-drop" id="asDropZone">
              <strong>🏆 拖曳你彈琴嘅錄音／影片／MIDI 到呢度，或者撳呢度揀檔案</strong>
              <span>支援 MP3 / M4A / WAV / FLAC / OGG / MP4 / MOV / WEBM（瀏覽器端本機分析，唔會上載伺服器）；亦支援 .mid 精準比對及離線 .json 報告</span>
              <input type="file" id="asFileInput" accept="audio/*,video/mp4,video/quicktime,video/webm,.mp3,.m4a,.wav,.flac,.ogg,.opus,.mp4,.mov,.webm,.mid,.midi,.json" hidden>
            </div>

            <div class="as-file-bar" id="asFileInfo" hidden>
              <span id="asFileNameText">已揀檔案</span>
              <button type="button" class="as-btn primary" id="asRunBtn">🚀 開始一鍵五維評測</button>
            </div>

            <div class="as-up-opts">
              <label>比對聲部
                <select id="asUpHand">
                  <option value="both">合手（右手＋左手）</option>
                  <option value="rh">只比對右手</option>
                  <option value="lh">只比對左手</option>
                </select>
              </label>
              <label>樂譜範圍：第 <input type="number" id="asUpFromBar" min="1" value="1"> 小節 至 第 <input type="number" id="asUpToBar" min="1" value="1"> 小節</label>
              <label>Rubato 寬容度
                <select id="asUpRubato">
                  <option value="standard" selected>標準寬容（建議）</option>
                  <option value="loose">浪漫寬鬆</option>
                  <option value="strict">嚴格節拍器</option>
                </select>
              </label>
            </div>

            <div class="as-prog-wrap" id="asProgressWrap" hidden>
              <div class="as-prog-track"><div class="as-prog-fill" id="asProgressFill"></div></div>
              <div class="as-prog-text" id="asProgressText">準備分析…</div>
            </div>

            <div class="as-offline-tip">
              <div>
                <b style="color:#e6fff7">💡 想做專業級離線深度評測？</b><br>
                如果你已經裝咗本機 HQ 工具，亦可以用 <code>tools/assess_perf.py 錄音.mp3 --score 樂譜.mid</code> 產出深度評測 <code>.json</code>，再喺度匯入睇五維雷達圖同跳練。
              </div>
              <label class="as-btn sm" style="cursor:pointer">📥 匯入離線報告 JSON<input type="file" id="asImportJsonInput" accept=".json" hidden></label>
            </div>
          </div>

          <div class="as-pane" id="asTabHistory" hidden>
            <div class="as-hist-top">
              <label style="font-size:13px;color:#b8cbd9">歌曲篩選：</label>
              <select id="asHistSongSel"></select>
              <span style="flex:1"></span>
              <button type="button" class="as-btn sm" id="asHistExportCsv">⬇ 匯出 CSV</button>
              <button type="button" class="as-btn sm" id="asHistExportJson">⬇ 匯出 JSON</button>
              <button type="button" class="as-btn danger sm" id="asHistClearSong">🗑 清除此曲</button>
              <button type="button" class="as-btn danger sm" id="asHistClearAll">清除全部</button>
            </div>

            <div class="as-hist-chart-box">
              <div class="as-hist-summary" id="asHistSummary"></div>
              <canvas id="asHistCanvas" width="720" height="230"></canvas>
            </div>

            <div class="as-hist-list" id="asHistList"></div>
          </div>
        </div>

        <div class="as-foot">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="as-btn sm" id="asExportReportBtn" hidden>💾 下載本次報告 JSON</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="as-btn" id="asOpenCoachBtn" title="根據今次報告生成今日科學練琴課表、示範模仿同倒推 3 連過關訓練">🎓 AI 鋼琴教練</button>
            <button type="button" class="as-btn primary" id="asContinuePracticeBtn" hidden>▶ 繼續練琴</button>
            <button type="button" class="as-btn" id="asFootClose">關閉</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelectorAll('.as-tab').forEach(btn => {
      btn.onclick = () => switchTab(btn.dataset.tab);
    });

    const closeFn = () => close();
    $a('asClose').onclick = closeFn;
    $a('asFootClose').onclick = closeFn;
    modal.onclick = e => { if (e.target === modal) closeFn(); };
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !modal.hidden) {
        e.preventDefault();
        closeFn();
      }
    });

    $a('asEmptyGoUpload').onclick = () => switchTab('upload');
    $a('asEmptyGoPractice').onclick = () => { close(); if (window.Practice) Practice.open(); };

    $a('asRubatoSel').onchange = e => {
      state.rubato = e.target.value;
      if ($a('asUpRubato')) $a('asUpRubato').value = state.rubato;
      if (state.rawPayload) {
        const prevId = state.currentReport && state.currentReport.id;
        state.currentReport = evaluatePerformance(state.rawPayload, state.rubato);
        if (prevId) state.currentReport.id = prevId;
        renderReport();
      }
    };
    $a('asUpRubato').onchange = e => {
      state.rubato = e.target.value;
      if ($a('asRubatoSel')) $a('asRubatoSel').value = state.rubato;
    };

    const drop = $a('asDropZone');
    const finp = $a('asFileInput');
    drop.onclick = () => finp.click();
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag'); }));
    drop.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) selectUploadFile(f);
    });
    finp.onchange = e => {
      const f = e.target.files && e.target.files[0];
      if (f) selectUploadFile(f);
      e.target.value = '';
    };
    $a('asRunBtn').onclick = () => runUploadAssessment();

    $a('asImportJsonInput').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      await importOfflineJson(f);
    };

    $a('asExportReportBtn').onclick = () => {
      if (!state.currentReport) return;
      const slug = (state.currentReport.title || 'report').replace(/[\\/:*?"<>|]/g, '_');
      downloadBlob(
        new Blob([JSON.stringify(state.currentReport, null, 2)], { type: 'application/json;charset=utf-8' }),
        `assess-${slug}-${new Date().toISOString().slice(0, 10)}.json`
      );
    };

    if ($a('asOpenCoachBtn')) {
      $a('asOpenCoachBtn').onclick = () => {
        close();
        if (window.Coach && typeof Coach.open === 'function') Coach.open('plan');
      };
    }
    $a('asContinuePracticeBtn').onclick = () => {
      close();
      if (window.Practice) {
        if (!Practice.active) Practice.open();
        Practice.restartRun();
      }
    };

    $a('asHistSongSel').onchange = () => renderHistory();
    $a('asHistExportJson').onclick = exportHistoryJson;
    $a('asHistExportCsv').onclick = exportHistoryCsv;
    $a('asHistClearSong').onclick = () => {
      const sel = $a('asHistSongSel').value;
      if (!sel || sel === '__ALL__') { alert('請先揀一首指定歌曲，或撳「清除全部」。'); return; }
      if (!confirm(`確定清除《${sel}》嘅全部評測紀錄？`)) return;
      saveHistory(loadHistory().filter(x => x.title !== sel));
      renderHistory();
    };
    $a('asHistClearAll').onclick = () => {
      if (!confirm('確定清除全部歌曲嘅進步曲線紀錄？')) return;
      saveHistory([]);
      renderHistory();
    };
  }

  function switchTab(tab) {
    state.activeTab = tab;
    const modal = $a('assessModal');
    if (!modal) return;
    modal.querySelectorAll('.as-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $a('asTabReport').hidden = tab !== 'report';
    $a('asTabUpload').hidden = tab !== 'upload';
    $a('asTabHistory').hidden = tab !== 'history';

    if (tab === 'report' && state.currentReport) {
      setTimeout(() => {
        if (window.ExamScorer && typeof ExamScorer.onRenderReport === 'function') {
          ExamScorer.onRenderReport(state.currentReport, state.rawPayload, { drawRadar: drawRadarChart, jumpPracticeBar });
        } else {
          drawRadarChart($a('asRadarCanvas'), state.currentReport.dims);
        }
        if (window.ExamReport && typeof ExamReport.onRenderReport === 'function') {
          ExamReport.onRenderReport(state.currentReport, state.rawPayload, { drawRadar: drawRadarChart, jumpPracticeBar });
        }
      }, 25);
    } else if (tab === 'upload') {
      syncUploadDefaults();
    } else if (tab === 'history') {
      renderHistory();
    }
  }

  function syncUploadDefaults() {
    if ((typeof S === 'undefined' || !S || !S.arr)) return;
    const maxB = S.arr.totalBars || 1;
    const aInp = $a('asUpFromBar'), bInp = $a('asUpToBar');
    if (aInp) { aInp.max = maxB; if (!aInp.value || +aInp.value > maxB) aInp.value = 1; }
    if (bInp) { bInp.max = maxB; bInp.value = maxB; }
  }

  function selectUploadFile(file) {
    if (/\.json$/i.test(file.name)) {
      importOfflineJson(file);
      return;
    }
    state.uploadFile = file;
    const bar = $a('asFileInfo');
    if (bar) bar.hidden = false;
    const kind = /\.midi?$/i.test(file.name) ? 'MIDI 精準比對' : '音頻 / 影片 STFT+DTW 自動對齊';
    const sz = (file.size / (1024 * 1024)).toFixed(2);
    if ($a('asFileNameText')) $a('asFileNameText').textContent = `📎 ${file.name}（${sz} MB · ${kind}）`;
  }

  async function importOfflineJson(file) {
    try {
      const txt = await file.text();
      const rep = JSON.parse(txt);
      if (!rep || !rep.dims || rep.total == null) {
        throw new Error('JSON 格式唔符合五維度評測報告規格');
      }
      rep.id = rep.id || ('offline_' + Date.now());
      rep.source = rep.source || 'offline';
      rep.sourceLabel = rep.sourceLabel || `離線深度評測（${file.name}）`;
      rep.grade = rep.grade || gradeOf(rep.total);
      rep.weakBars = rep.weakBars || [];
      rep.barScores = rep.barScores || [];
      rep.advice = rep.advice && rep.advice.length ? rep.advice : generateTeacherAdvice(rep);
      state.rawPayload = null;
      state.currentReport = rep;
      recordHistory(rep);
      markReportBtnReady();
      renderReport();
      switchTab('report');
    } catch (err) {
      alert('匯入報告失敗：' + (err.message || err));
    }
  }

  async function runUploadAssessment() {
    if (state.analyzing) return;
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先喺主頁打開一份目標樂譜（匯入 MIDI／MusicXML、上載扒譜，或者撳「示範」），再上載你彈琴嘅錄音做對比測評！');
      return;
    }
    if (!state.uploadFile) {
      alert('請先揀選一個你彈琴嘅錄音、影片或 MIDI 檔案。');
      return;
    }

    const hand = $a('asUpHand') ? $a('asUpHand').value : 'both';
    const barA = Math.max(1, +($a('asUpFromBar') && $a('asUpFromBar').value) || 1);
    const barB = Math.max(barA, +($a('asUpToBar') && $a('asUpToBar').value) || (S.arr.totalBars || 1));
    const rubato = $a('asUpRubato') ? $a('asUpRubato').value : state.rubato;
    state.rubato = rubato;
    if ($a('asRubatoSel')) $a('asRubatoSel').value = rubato;

    const scoreCtx = extractScoreContext(hand, barA, barB);
    if (!scoreCtx || !scoreCtx.targets.length) {
      alert(`第 ${barA}–${barB} 小節喺所選聲部入面搵唔到音符，請調整範圍或聲部。`);
      return;
    }

    state.analyzing = true;
    const runBtn = $a('asRunBtn');
    const progWrap = $a('asProgressWrap');
    const progFill = $a('asProgressFill');
    const progText = $a('asProgressText');
    if (runBtn) runBtn.disabled = true;
    if (progWrap) progWrap.hidden = false;

    const setProg = (pct, msg) => {
      if (progFill) progFill.style.width = `${Math.round(clamp(pct, 0, 1) * 100)}%`;
      if (progText) progText.textContent = msg;
    };

    try {
      let payload;
      if (/\.midi?$/i.test(state.uploadFile.name)) {
        payload = await analyzeMidiFile(state.uploadFile, scoreCtx, setProg);
      } else {
        payload = await analyzeAudioFile(state.uploadFile, scoreCtx, rubato, setProg);
      }
      state.rawPayload = payload;
      state.currentReport = evaluatePerformance(payload, rubato);
      state.fromLoop = false;
      recordHistory(state.currentReport);
      markReportBtnReady();
      renderReport();
      switchTab('report');
    } catch (err) {
      console.error(err);
      alert('測評分析失敗：' + (err.message || err));
    } finally {
      state.analyzing = false;
      if (runBtn) runBtn.disabled = false;
      setTimeout(() => { if (progWrap) progWrap.hidden = true; }, 400);
    }
  }

  function renderReport() {
    const rep = state.currentReport;
    const emptyEl = $a('asReportEmpty');
    const contentEl = $a('asReportContent');
    if (!rep) {
      if (emptyEl) emptyEl.hidden = false;
      if (contentEl) contentEl.hidden = true;
      if ($a('asExportReportBtn')) $a('asExportReportBtn').hidden = true;
      if ($a('erPdfBtn')) $a('erPdfBtn').hidden = true;
      if ($a('asContinuePracticeBtn')) $a('asContinuePracticeBtn').hidden = true;
      return;
    }

    if (emptyEl) emptyEl.hidden = true;
    if (contentEl) contentEl.hidden = false;
    if ($a('asExportReportBtn')) $a('asExportReportBtn').hidden = false;
    if ($a('asContinuePracticeBtn')) $a('asContinuePracticeBtn').hidden = !(rep.source === 'practice');

    if ($a('asSongTitle')) $a('asSongTitle').textContent = `${rep.title} — 五維度評測報告`;
    const handTxt = rep.hand === 'rh' ? '只練右手' : rep.hand === 'lh' ? '只練左手' : '合手';
    const rngTxt = rep.range ? `第 ${rep.range[0]}–${rep.range[1]} 小節` : '';
    const spdTxt = rep.speed ? `${Math.round(rep.speed * 100)}% 速度` : '';
    if ($a('asMetaLine')) {
      $a('asMetaLine').textContent = [rep.sourceLabel, rngTxt, handTxt, spdTxt, fmtDate(rep.ts)].filter(Boolean).join(' · ');
    }

    if ($a('asScoreNum')) {
      $a('asScoreNum').textContent = String(rep.total);
      $a('asScoreNum').style.color = scoreColor(rep.total);
    }
    const gb = $a('asScoreGrade');
    if (gb) {
      gb.className = 'as-grade-badge grade-' + rep.grade.letter;
      gb.innerHTML = `<span>${esc(rep.grade.letter)}</span><small>${esc(rep.grade.tag)}</small>`;
    }
    if ($a('asRubatoSel')) $a('asRubatoSel').value = rep.rubato || state.rubato;

    const m = rep.metrics || {};
    const dimSpecs = [
      {
        name: '1. 音準準確率',
        val: rep.dims.pitch,
        sub: `目標 ${m.totalTargets || 0} 音，綜合命中率與精準度。`,
        pills: [
          { t: `命中 ${m.hit || 0}`, c: 'ok' },
          { t: `錯音 ${m.wrong || 0}`, c: (m.wrong || 0) ? 'err' : '' },
          { t: `漏音 ${m.miss || 0}`, c: (m.miss || 0) ? 'err' : '' },
          { t: `多彈 ${m.extra || 0}`, c: (m.extra || 0) ? 'warn' : '' }
        ]
      },
      {
        name: '2. 節奏穩定度（Rubato 寬容）',
        val: rep.dims.rhythm,
        sub: `分析相鄰音符局部相對速度，區分自然漸快漸慢與突發搶／拖拍。`,
        pills: [
          { t: `Rubato 寬容 ${m.rubatoCount || 0} 處`, c: 'info' },
          { t: `搶拍 ${m.rushCount || 0}`, c: (m.rushCount || 0) ? 'warn' : '' },
          { t: `拖拍 ${m.dragCount || 0}`, c: (m.dragCount || 0) ? 'warn' : '' },
          { t: `局部抖動 ±${m.avgJitterPct || 0}%`, c: '' },
          ...(m.swingTargetPct ? [{ t: m.actualSwingPct != null ? `🎷 Swing 實測 ${m.actualSwingPct}%（目標 ${m.swingTargetPct}%）` : `🎷 Swing ${m.swingTargetPct}% 判定中`, c: m.swingTooStraight ? 'warn' : 'ok' }] : [])
        ]
      },
      {
        name: '3. 力度層次（Dynamics）',
        val: rep.dims.dynamics,
        sub: m.dynamicsNote || '對比實際觸鍵／錄音動態與樂譜強弱標記。',
        pills: [
          { t: `動態跨度 ${m.dynRange || 0}`, c: (m.dynRange || 0) >= 18 ? 'ok' : 'warn' },
          ...(m.dynCorr != null ? [{ t: `樂譜貼合 ${m.dynCorr}%`, c: m.dynCorr >= 35 ? 'ok' : '' }] : [])
        ]
      },
      {
        name: '4. 完整性',
        val: rep.dims.completeness,
        sub: `評估全段覆蓋度、跳段情況與中途卡頓停頓次數。`,
        pills: [
          { t: `小節覆蓋 ${m.barCoveragePct != null ? m.barCoveragePct : 100}%`, c: 'ok' },
          { t: `跳段 ${m.skippedSegments || 0}`, c: (m.skippedSegments || 0) ? 'err' : '' },
          { t: `停頓卡頓 ${m.stallCount || 0}`, c: (m.stallCount || 0) ? 'warn' : '' }
        ]
      },
      {
        name: '5. 流暢表現',
        val: rep.dims.fluency,
        sub: `綜合節奏連貫比例、重彈回改比例與最長連貫表現。`,
        pills: [
          { t: `連貫度 ${m.continuityPct != null ? m.continuityPct : 100}%`, c: 'ok' },
          { t: `重彈比例 ${m.retryRatioPct || 0}%`, c: (m.retryRatioPct || 0) >= 15 ? 'warn' : '' },
          { t: `最長連對 ${m.maxStreak || 0}`, c: 'info' }
        ]
      }
    ];

    const cardsHost = $a('asDimCards');
    if (cardsHost) {
      cardsHost.innerHTML = dimSpecs.map(d => {
        const col = scoreColor(d.val);
        return `
          <div class="as-dim-card">
            <div class="as-dim-top">
              <span class="as-dim-name">${esc(d.name)}</span>
              <span class="as-dim-val" style="color:${col}">${Math.round(d.val)}</span>
            </div>
            <div class="as-dim-bar"><i style="width:${clamp(d.val, 0, 100)}%;background:${col}"></i></div>
            <div class="as-dim-sub">${esc(d.sub)}</div>
            <div class="as-dim-pills">
              ${d.pills.map(p => `<span class="as-pill ${p.c}">${esc(p.t)}</span>`).join('')}
            </div>
          </div>
        `;
      }).join('');
    }

    const advHost = $a('asAdviceList');
    if (advHost) {
      advHost.innerHTML = (rep.advice || []).map((tip, idx) => `
        <div class="as-advice-item ${tip.kind === 'warn' ? 'warn' : ''}">
          <div>${esc(tip.text)}</div>
          ${tip.action ? `<div class="as-advice-actions"><button type="button" class="as-btn sm warn" data-adv="${idx}">${esc(tip.action.label)}</button></div>` : ''}
        </div>
      `).join('');
      advHost.querySelectorAll('[data-adv]').forEach(btn => {
        btn.onclick = () => {
          const tip = rep.advice[+btn.dataset.adv];
          if (tip && tip.action) jumpPracticeBar(tip.action.barA, tip.action.barB, { speed: tip.action.speed, hand: tip.action.hand });
        };
      });
    }

    const weakHost = $a('asWeakList');
    const weakAllBtn = $a('asWeakAllBtn');
    const weaks = rep.weakBars || [];
    if (weakHost) {
      if (!weaks.length) {
        weakHost.innerHTML = '<div class="as-dim-sub">暫無薄弱小節資料。</div>';
        if (weakAllBtn) weakAllBtn.hidden = true;
      } else {
        weakHost.innerHTML = weaks.map((wb, i) => `
          <div class="as-weak-row" data-bar="${wb.bar}" title="撳一下即刻跳去第 ${wb.bar} 小節 A-B 循環重練">
            <span class="as-weak-rank">${i + 1}</span>
            <div class="as-weak-info">
              <b>第 ${wb.bar} 小節（命中 ${wb.hit}/${wb.total}）</b>
              <small>${wb.issues && wb.issues.length ? esc(wb.issues.join(' · ')) : '表現接近滿分，可微調音色細節'}</small>
            </div>
            <div class="as-weak-score">
              <span class="as-weak-pts" style="color:${scoreColor(wb.score)}">${wb.score} 分</span>
              <button type="button" class="as-btn sm warn">🔁 重練</button>
            </div>
          </div>
        `).join('');
        weakHost.querySelectorAll('.as-weak-row').forEach(row => {
          row.onclick = () => jumpPracticeBar(+row.dataset.bar, +row.dataset.bar);
        });
        if (weakAllBtn) {
          const top3 = weaks.slice(0, 3).map(w => w.bar);
          const minB = Math.min(...top3), maxB = Math.max(...top3);
          weakAllBtn.hidden = false;
          weakAllBtn.textContent = minB === maxB ? `🔁 重練第 ${minB} 小節` : `🔁 循環第 ${minB}–${maxB} 小節`;
          weakAllBtn.onclick = () => jumpPracticeBar(minB, maxB);
        }
      }
    }

    setTimeout(() => drawRadarChart($a('asRadarCanvas'), rep.dims), 20);
    if (window.ExamScorer && typeof ExamScorer.onRenderReport === 'function') {
      ExamScorer.onRenderReport(rep, state.rawPayload, { drawRadar: drawRadarChart, jumpPracticeBar });
    }
    if (window.ExamReport && typeof ExamReport.onRenderReport === 'function') {
      ExamReport.onRenderReport(rep, state.rawPayload, { drawRadar: drawRadarChart, jumpPracticeBar });
    }
  }

  function renderHistory() {
    if (window.CoachProfile && typeof CoachProfile.onAssessHistoryRender === 'function') CoachProfile.onAssessHistoryRender();
    const hist = loadHistory();
    const sel = $a('asHistSongSel');
    if (!sel) return;

    const songs = [...new Set(hist.map(x => x.title).filter(Boolean))];
    const curTitle = (state.currentReport && state.currentReport.title) || ((typeof S !== 'undefined' && S) && S.title) || '';
    const prevSel = sel.value;

    sel.innerHTML = `<option value="__ALL__">全部歌曲（${hist.length} 筆）</option>` +
      songs.map(t => `<option value="${esc(t)}">${esc(t)}（${hist.filter(x => x.title === t).length} 次）</option>`).join('');

    if (prevSel && (prevSel === '__ALL__' || songs.includes(prevSel))) {
      sel.value = prevSel;
    } else if (curTitle && songs.includes(curTitle)) {
      sel.value = curTitle;
    } else {
      sel.value = '__ALL__';
    }

    const chosen = sel.value;
    const filtered = (chosen === '__ALL__' ? hist : hist.filter(x => x.title === chosen))
      .slice()
      .sort((a, b) => (a.ts || 0) - (b.ts || 0));

    const sumEl = $a('asHistSummary');
    if (sumEl) {
      if (!filtered.length) {
        sumEl.innerHTML = '<span>暫未有評測紀錄</span>';
      } else {
        const best = Math.max(...filtered.map(x => x.total));
        const avg = Math.round(mean(filtered.map(x => x.total)));
        const latest = filtered[filtered.length - 1];
        const prev = filtered.length >= 2 ? filtered[filtered.length - 2] : null;
        const delta = prev ? (latest.total - prev.total) : null;
        const deltaHtml = delta != null
          ? `<span>較上次：<b style="color:${delta >= 0 ? '#34d399' : '#f87171'}">${delta >= 0 ? '+' : ''}${delta} 分 ${delta > 0 ? '↑' : delta < 0 ? '↓' : '→'}</b></span>`
          : '';
        sumEl.innerHTML = `
          <span>評測次數：<b>${filtered.length}</b></span>
          <span>最高分：<b>${best}</b></span>
          <span>平均分：<b>${avg}</b></span>
          <span>最近一次：<b>${latest.total} 分（${esc(latest.grade || gradeOf(latest.total).letter)}）</b></span>
          ${deltaHtml}
        `;
      }
    }

    setTimeout(() => drawProgressChart($a('asHistCanvas'), filtered), 20);

    const listEl = $a('asHistList');
    if (listEl) {
      if (!filtered.length) {
        listEl.innerHTML = '';
      } else {
        listEl.innerHTML = filtered.slice().reverse().map(r => `
          <div class="as-hist-item">
            <span class="date">${esc(r.date || fmtDate(r.ts))}</span>
            <span class="meta"><b>${esc(r.title)}</b> · ${esc(r.sourceLabel || r.source)}${r.range ? ` · 第 ${r.range[0]}–${r.range[1]} 小節` : ''}</span>
            <span class="sc" style="color:${scoreColor(r.total)}">${r.total} 分</span>
            <span class="as-pill">${esc(r.grade || gradeOf(r.total).letter)}</span>
          </div>
        `).join('');
      }
    }
  }

  /* ==================== 9. 與陪練模式互動入口 ==================== */
  function jumpPracticeBar(barA, barB, opts) {
    close();
    if (!window.Practice) {
      alert('陪練模組未載入。');
      return;
    }
    Practice.focusWeakRange(barA, barB, opts || {});
  }

  function markReportBtnReady() {
    const b = $a('btnReport');
    if (b) b.classList.add('has-report');
  }

  function open(tab) {
    buildUI();
    const modal = $a('assessModal');
    if (modal) modal.hidden = false;
    if (tab) switchTab(tab);
    else switchTab(state.currentReport ? 'report' : 'upload');
  }

  function close() {
    const modal = $a('assessModal');
    if (modal) modal.hidden = true;
  }

  function onPracticePassDone(snapshot, opts) {
    const o = opts || {};
    state.rawPayload = snapshot;
    state.currentReport = evaluatePerformance(snapshot, state.rubato);
    state.fromLoop = !!o.fromLoop;
    recordHistory(state.currentReport);
    markReportBtnReady();
    if (o.autoOpen) {
      open('report');
      renderReport();
    }
    if (o.oneTakeExam && window.CoachProfile && typeof CoachProfile.onOneTakeFinished === 'function') {
      CoachProfile.onOneTakeFinished(state.currentReport, o.oneTakeExam);
    }
  }

  function openReportFromPractice() {
    buildUI();
    if (window.Practice && typeof Practice.getSessionData === 'function') {
      const sess = Practice.getSessionData();
      const cand = (sess.currentPass && sess.currentPass.events && sess.currentPass.events.length)
        ? sess.currentPass
        : (sess.lastPass && sess.lastPass.events && sess.lastPass.events.length ? sess.lastPass : null);
      if (cand) {
        const sameAsCurrent = state.rawPayload && state.rawPayload.ts === cand.ts && state.rawPayload.events.length === cand.events.length;
        if (!sameAsCurrent) {
          state.rawPayload = cand;
          state.currentReport = evaluatePerformance(cand, state.rubato);
          if (cand.completed) recordHistory(state.currentReport);
          markReportBtnReady();
        }
      }
    }
    open('report');
    renderReport();
  }

  function openUpload() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份參考樂譜（匯入 MIDI／MusicXML、上載音頻扒譜，或者撳頂部「示範」），再用「🏆 一鍵測評」對照樂譜分析你嘅彈奏錄音！');
      return;
    }
    open('upload');
    syncUploadDefaults();
  }

  function bindTopButtons() {
    const bAssess = $a('btnAssess');
    if (bAssess) bAssess.onclick = openUpload;
    const bReport = $a('btnReport');
    if (bReport) bReport.onclick = () => openReportFromPractice();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTopButtons);
  } else {
    bindTopButtons();
  }

  return {
    open,
    close,
    openUpload,
    openReportFromPractice,
    onPracticePassDone,
    evaluatePerformance,
    refreshReportView: renderReport,
    jumpPracticeBar,
    getLastReport() { return state.currentReport; },
    getHistory: loadHistory,
    saveHistory
  };
})();
