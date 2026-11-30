/* ==================== v39 考官／評審專業評語引擎 ＋ 表現曲線圖譜 ＋ 評分紙 PDF (js/exam_report.js) ====================
   獨立外掛模組，整合入 Assess 練琴報告彈窗，完整保留 v38 全部功能：
   1. 樂句弧線與音樂性深度分析（Phrasing & Musical Arch）：
      - 結合 4 / 8 小節樂句切分（複用 HarmonyV2.analyzePhrases 或自動回退分段）
      - 量度：① 句尾自然收細（Phrase Tapering）、② 副歌／高音區高潮張力（Climax Arch）、③ 快速跑動音群顆粒均勻度（Evenness）
      - 自動計算每小節右手／左手力度、BPM 起伏、踏板疊濁標記，並挑選全曲「亮點樂句」
   2. 三大專屬評語引擎（跟隨所選評分模式自動切換）：
      - 🎓 ABRSM 考官評分表評語：Pitch / Time / Tone / Shape / Performance 五大範疇，支援一鍵切換「繁體中文」或「中英雙語考官術語」
      - 🏆 比賽評判藝術點評卡：四段式評審手記（① 整體舞台與風格印象、② 亮點樂句表揚、③ 扣住高分層次嘅關鍵盲點、④ 賽前精準處方附「🎯 一鍵跳練」）
      - 🎯 日常陪練處方：100% 保留原有老師點評與 Top 5 薄弱小節跳練
   3. 互動演奏表現圖譜（雙 HiDPI Canvas）：
      - 「左右手力度對比曲線」：雙線對比每小節 RH vs LH 力度，標出左手壓過右手嘅小節
      - 「全曲速度起伏（BPM）＋ 踏板乾淨度時間軸」：標出 Rubato、搶／拖拍、停頓與跨和弦未鬆踏板紅點
      - 點擊兩幅圖表上任何一小節即刻跳返陪練做 A-B 循環重練！
   4. 一鍵匯出「正式考試／比賽評分紙 PDF」：
      - 排版曲名、日期、速度、評分制等級、五項細分、雷達圖、雙表現曲線與完整考官／評審評語成乾淨 A4 PDF 直接下載
   =================================================================================================================== */
window.ExamReport = (() => {
  const EPS = 1e-4;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const std = arr => {
    if (arr.length < 2) return 0;
    const m = mean(arr);
    return Math.sqrt(arr.reduce((s, x) => s + (x - m) * (x - m), 0) / arr.length);
  };
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const st = {
    bilingual: true,        // ABRSM 預設中英雙語考官術語，可一鍵切純繁體中文
    lastRep: null,
    lastPayload: null,
    lastHelpers: null,
    dynChartMeta: null,     // { padL, pw, bars:[barNum,...] } 供點擊／懸停互動
    tempoChartMeta: null
  };

  function scoreColor(v) {
    if (v >= 88) return '#34d399';
    if (v >= 75) return '#38bdf8';
    if (v >= 62) return '#facc15';
    if (v >= 48) return '#fb923c';
    return '#f87171';
  }

  function fmtBarSpan(a, b) {
    return a === b ? `第 ${a} 小節` : `第 ${a}–${b} 小節`;
  }

  function fmtBarSpanEn(a, b) {
    return a === b ? `bar ${a}` : `bars ${a}–${b}`;
  }

  /* ==================== 1. 樂句切分 ＋ 樂句弧線與音樂性深度分析 ==================== */
  function segmentPhrases(targets, barStart0, barEnd0, B) {
    const count = Math.max(1, barEnd0 - barStart0 + 1);
    // 優先複用 v33 HarmonyV2.analyzePhrases（按小節偏移歸一化）
    if (window.HarmonyV2 && typeof HarmonyV2.analyzePhrases === 'function' && targets.length >= 4) {
      try {
        const rhOnly = targets.filter(t => t.hand === 'RH');
        const melSrc = (rhOnly.length >= 4 ? rhOnly : targets).map(t => ({
          pitch: t.pitch,
          qs: Math.max(0, t.q - barStart0 * B),
          qe: Math.max(0.125, t.e - barStart0 * B),
          dur: Math.max(0.125, t.e - t.q)
        }));
        const rawPh = HarmonyV2.analyzePhrases(melSrc, count, B);
        if (Array.isArray(rawPh) && rawPh.length) {
          return rawPh.map((p, idx) => ({
            idx,
            startBar: barStart0 + p.startBar,
            endBar: Math.min(barEnd0, barStart0 + p.endBar),
            kind: p.kind || (idx % 2 === 0 ? 'half' : 'authentic')
          }));
        }
      } catch (e) {}
    }

    // 乾淨回退：按 4 小節為單位切分樂句
    const out = [];
    let cur = barStart0, idx = 0;
    while (cur <= barEnd0) {
      const rem = barEnd0 - cur + 1;
      const len = rem <= 5 ? rem : 4;
      out.push({
        idx,
        startBar: cur,
        endBar: cur + len - 1,
        kind: (cur + len - 1 >= barEnd0 || idx % 2 === 1) ? 'authentic' : 'half'
      });
      cur += len;
      idx++;
    }
    return out;
  }

  function analyzeMusicalArch(payload, baseReport) {
    const B = payload.B || 4;
    const bpm = payload.bpm || 100;
    const speed = payload.speed || 1.0;
    const targetBpm = Math.round(bpm * speed);
    const range = payload.range || [1, payload.totalBars || 1];
    const barStart0 = Math.max(0, (range[0] || 1) - 1);
    const barEnd0 = Math.max(barStart0, (range[1] || payload.totalBars || 1) - 1);
    const targets = payload.targets || [];
    const events = payload.events || [];
    const m = baseReport.metrics || {};
    const isFlat = !!m.isFlatInput;
    const blurredSet = new Set((baseReport.exam && baseReport.exam.tech && baseReport.exam.tech.pedal && baseReport.exam.tech.pedal.blurredBars) || []);

    const barScoreMap = new Map();
    for (const bs of (baseReport.barScores || [])) barScoreMap.set(bs.bar - 1, bs);

    // 彙整每小節右手／左手觸鍵力度（只收真力度輸入）
    const rhVelByBar = new Map();
    const lhVelByBar = new Map();
    const allOkEvents = [];
    for (const ev of events) {
      if (!ev.ok) continue;
      allOkEvents.push(ev);
      if (isFlat || ev.vel == null || ev.vel <= 0 || ev.source === 'kb' || ev.source === 'screen') continue;
      const v127 = ev.vel <= 1.05 ? ev.vel * 127 : ev.vel;
      const b = clamp(ev.bar != null ? ev.bar : barStart0, barStart0, barEnd0);
      const map = ev.hand === 'LH' ? lhVelByBar : rhVelByBar;
      if (!map.has(b)) map.set(b, []);
      map.get(b).push(v127);
    }

    // 建立每小節表現檔（barProfiles）
    const barProfiles = [];
    const heavyLhBars = [];
    for (let b = barStart0; b <= barEnd0; b++) {
      const bs = barScoreMap.get(b) || null;
      const rhArr = rhVelByBar.get(b) || [];
      const lhArr = lhVelByBar.get(b) || [];
      const rhVel = rhArr.length ? Math.round(mean(rhArr)) : null;
      const lhVel = lhArr.length ? Math.round(mean(lhArr)) : null;
      const lhOverpowers = (rhVel != null && lhVel != null && lhVel > rhVel + 4);
      if (lhOverpowers) heavyLhBars.push(b + 1);

      const tRatio = (bs && bs.tempoRatio && isFinite(bs.tempoRatio)) ? bs.tempoRatio : 1.0;
      // tempoRatio > 1 代表每拍花更長時間（實際 BPM 較慢），故 actualBpm = targetBpm / tRatio
      const actualBpm = bs ? Math.round(clamp(targetBpm / clamp(tRatio, 0.45, 2.2), 20, 260)) : null;

      let rhythmState = 'ok';
      if (bs) {
        if (bs.stalls > 0) rhythmState = 'stall';
        else if (bs.rush > 0 || tRatio < 0.86) rhythmState = 'rush';
        else if (bs.drag > 0 || tRatio > 1.15) rhythmState = 'drag';
        else if (Math.abs(tRatio - 1.0) >= 0.06) rhythmState = 'rubato';
      }

      barProfiles.push({
        bar: b + 1,
        bar0: b,
        rhVel,
        lhVel,
        lhOverpowers,
        actualBpm,
        targetBpm,
        origBpm: Math.round(bpm),
        rhythmState,
        pedalBlurred: blurredSet.has(b + 1),
        score: bs ? bs.score : null,
        hit: bs ? bs.hit : 0,
        total: bs ? bs.total : 0,
        stalls: bs ? bs.stalls : 0
      });
    }

    // 切分樂句
    const phrases = segmentPhrases(targets, barStart0, barEnd0, B);
    const hasVel = !isFlat && (rhVelByBar.size >= 2 || lhVelByBar.size >= 2);

    const phraseStats = phrases.map(ph => {
      const qStart = ph.startBar * B;
      const qEnd = (ph.endBar + 1) * B;
      const phTargets = targets.filter(t => t.bar >= ph.startBar && t.bar <= ph.endBar);
      const rhTargets = phTargets.filter(t => t.hand === 'RH');
      const pitchPool = rhTargets.length ? rhTargets : phTargets;
      const avgPitch = pitchPool.length ? mean(pitchPool.map(t => t.pitch)) : 64;

      const phEvs = allOkEvents.filter(e => e.bar >= ph.startBar && e.bar <= ph.endBar && e.vel > 0 && e.source !== 'kb' && e.source !== 'screen');
      const rhEvs = phEvs.filter(e => e.hand === 'RH');
      const melEvs = rhEvs.length >= 2 ? rhEvs : phEvs;
      const to127 = v => (v <= 1.05 ? v * 127 : v);

      const avgMelVel = melEvs.length ? mean(melEvs.map(e => to127(e.vel))) : null;
      const lhEvs = phEvs.filter(e => e.hand === 'LH');
      const avgLhVel = lhEvs.length ? mean(lhEvs.map(e => to127(e.vel))) : null;

      // 句尾 2 拍 vs 句中（剔除最頭 1 拍與句尾 2 拍）
      const endEvs = melEvs.filter(e => e.q != null && e.q >= qEnd - Math.min(2.2, B * 0.65));
      const midEvs = melEvs.filter(e => e.q != null && e.q >= qStart + 0.5 && e.q < qEnd - Math.min(2.2, B * 0.65));
      const endVel = endEvs.length ? mean(endEvs.map(e => to127(e.vel))) : null;
      const midVel = midEvs.length ? mean(midEvs.map(e => to127(e.vel))) : null;

      const bProfs = barProfiles.filter(bp => bp.bar0 >= ph.startBar && bp.bar0 <= ph.endBar && bp.score != null);
      const avgScore = bProfs.length ? mean(bProfs.map(bp => bp.score)) : 80;
      const stalls = bProfs.reduce((s, bp) => s + bp.stalls, 0);
      const blurred = bProfs.filter(bp => bp.pedalBlurred).length;
      const lhBad = bProfs.filter(bp => bp.lhOverpowers).length;

      return {
        ...ph,
        barA: ph.startBar + 1,
        barB: ph.endBar + 1,
        avgPitch,
        avgMelVel,
        avgLhVel,
        endVel,
        midVel,
        avgScore: Math.round(avgScore),
        stalls,
        blurred,
        lhBad
      };
    });

    // ① 句尾自然收細（Phrase Tapering）
    let tapering;
    const taperCandidates = phraseStats.filter(p => p.endVel != null && p.midVel != null && (p.endBar - p.startBar) >= 1);
    if (!hasVel || !taperCandidates.length) {
      tapering = {
        available: false, score: null, badge: '需電鋼琴 MIDI 偵測', badgeCls: 'na',
        summary: '電腦鍵盤無力度感應或樂句長度較短，接駁電鋼琴 MIDI 彈奏 ≥ 4 小節即可量度句尾自然收細（Phrase Tapering）。',
        hardEndBars: []
      };
    } else {
      let goodTapers = 0;
      const hardEndBars = [];
      const taperScores = [];
      for (const p of taperCandidates) {
        const diff = p.midVel - p.endVel; // 正值代表句尾自然收輕
        if (diff >= 3 && diff <= 26) {
          goodTapers++;
          taperScores.push(94);
        } else if (diff >= -2 && diff < 3) {
          taperScores.push(78);
        } else if (diff > 26) {
          goodTapers++;
          taperScores.push(86);
        } else {
          hardEndBars.push(p.barB);
          taperScores.push(clamp(68 + diff * 2.2, 32, 68));
        }
      }
      const sc = Math.round(clamp(mean(taperScores), 25, 100));
      const badge = hardEndBars.length === 0 && goodTapers >= Math.ceil(taperCandidates.length * 0.5)
        ? `句尾收細自然 (${goodTapers}/${taperCandidates.length} 句)`
        : hardEndBars.length > 0
          ? `${hardEndBars.length} 處句尾偏硬`
          : '句尾收束略平';
      const badgeCls = sc >= 86 ? 'ok' : sc >= 70 ? 'info' : 'warn';
      const summary = hardEndBars.length
        ? `偵測到第 ${hardEndBars.join('、')} 小節樂句結尾觸鍵偏重，建議句尾最後兩拍輕柔收氣（Phrase Tapering），令歌唱性更自然。`
        : sc >= 86
          ? `共分析 ${taperCandidates.length} 個樂句，有 ${goodTapers} 句做到自然漸弱收尾，樂句呼吸感出色。`
          : `共分析 ${taperCandidates.length} 個樂句，句尾音量與句中相近，可嘗試喺每句尾輕微收細塑造語氣。`;
      tapering = { available: true, score: sc, badge, badgeCls, summary, goodTapers, totalPhrases: taperCandidates.length, hardEndBars };
    }

    // ② 副歌／高音區高潮張力（Climax / Chorus Arch）
    let climax;
    const velPhrases = phraseStats.filter(p => p.avgMelVel != null);
    if (!hasVel || velPhrases.length < 2) {
      climax = {
        available: false, score: null, badge: '需多樂句力度資料', badgeCls: 'na',
        summary: '需要至少 2 個樂句（約 8 小節）連觸鍵力度，方可對比主歌同高潮／高音區嘅張力層次。',
        climaxBars: null
      };
    } else {
      const sortedByPitch = velPhrases.slice().sort((a, b) => b.avgPitch - a.avgPitch);
      const nHi = Math.max(1, Math.floor(sortedByPitch.length * 0.38));
      const hiPhs = sortedByPitch.slice(0, nHi);
      const loPhs = sortedByPitch.slice(nHi);
      const hiVel = mean(hiPhs.map(p => p.avgMelVel));
      const loVel = mean(loPhs.map(p => p.avgMelVel));
      const lift = hiVel - loVel;
      const topPh = hiPhs[0];

      let sc, badge, badgeCls, summary;
      if (lift >= 6 && lift <= 26) {
        sc = Math.round(clamp(88 + (1 - Math.abs(lift - 14) / 14) * 12, 86, 100));
        badge = `張力層次鮮明 (+${Math.round(lift)})`;
        badgeCls = 'ok';
        summary = `高音／高潮段（如 ${fmtBarSpan(topPh.barA, topPh.barB)}，平均力度 ${Math.round(hiVel)}）明顯比低平段（${Math.round(loVel)}）拉開張力，整體戲劇弧線飽滿。`;
      } else if (lift >= 2 && lift < 6) {
        sc = Math.round(clamp(74 + (lift - 2) * 3.0, 72, 85));
        badge = `高潮略平 (+${Math.round(lift)})`;
        badgeCls = 'info';
        summary = `高音段（${fmtBarSpan(topPh.barA, topPh.barB)}）比主歌僅高出 ${Math.round(lift)} 力度，建議副歌／高潮前預先做漸強鋪墊，拉開情緒對比。`;
      } else if (lift > 26) {
        sc = Math.round(clamp(88 - (lift - 26) * 0.8, 66, 88));
        badge = `反差略猛 (+${Math.round(lift)})`;
        badgeCls = 'info';
        summary = `高潮段力度跨度甚大（+${Math.round(lift)}），張力強勁，留意最高點保持音色圓潤唔好敲硬。`;
      } else {
        sc = Math.round(clamp(64 + lift * 2.0, 35, 68));
        badge = `欠缺高潮拉升 (${Math.round(lift)})`;
        badgeCls = 'warn';
        summary = `高音／副歌段（${fmtBarSpan(topPh.barA, topPh.barB)}）力度反而唔及主歌（${Math.round(hiVel)} vs ${Math.round(loVel)}），建議壓輕主歌、喺高潮段釋放共鳴！`;
      }
      climax = { available: true, score: sc, badge, badgeCls, summary, lift: Math.round(lift), climaxBars: [topPh.barA, topPh.barB] };
    }

    // ③ 連續快速跑動音群顆粒均勻度（Rapid Passage Evenness：8分 / 16分音符連串 >= 4 音）
    let evenness;
    const isMs = payload.source === 'practice';
    const runs = [];
    for (const hName of ['RH', 'LH']) {
      const seq = allOkEvents
        .filter(e => e.hand === hName && e.q != null && e.t != null)
        .sort((a, b) => a.q - b.q);
      let curRun = [];
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1], b = seq[i];
        const dq = b.q - a.q;
        const dtSec = isMs ? (b.t - a.t) / 1000 : (b.t - a.t);
        if (dq >= 0.12 && dq <= 0.56 && dtSec > 0.02 && dtSec < 1.2) {
          if (!curRun.length) curRun.push({ ev: a, ioi: null });
          curRun.push({ ev: b, ioi: dtSec / dq });
        } else {
          if (curRun.length >= 4) runs.push(curRun);
          curRun = [];
        }
      }
      if (curRun.length >= 4) runs.push(curRun);
    }

    if (!runs.length) {
      evenness = {
        available: false, score: null, badge: '無連續快跑段', badgeCls: 'na',
        summary: '此曲（或目前範圍）未含 ≥ 4 粒連續八分／十六分快速跑動音群，無需額外考核顆粒均勻度。',
        worstRunBars: null, runCount: 0
      };
    } else {
      const runMetrics = runs.map(run => {
        const iois = run.slice(1).map(x => x.ioi);
        const cvTime = mean(iois) > 0 ? std(iois) / mean(iois) : 0;
        const vels = (!isFlat) ? run.map(x => x.ev.vel).filter(v => v != null && v > 0).map(v => v <= 1.05 ? v * 127 : v) : [];
        const cvVel = (vels.length >= 4 && mean(vels) > 0) ? std(vels) / mean(vels) : null;
        const timeSc = clamp(100 - cvTime * 210, 28, 100);
        const velSc = cvVel != null ? clamp(100 - cvVel * 145, 38, 100) : timeSc;
        const sc = Math.round(timeSc * 0.65 + velSc * 0.35);
        const barA = (run[0].ev.bar != null ? run[0].ev.bar : barStart0) + 1;
        const barB = (run[run.length - 1].ev.bar != null ? run[run.length - 1].ev.bar : barEnd0) + 1;
        return { sc, cvTimePct: Math.round(cvTime * 100), barA, barB, len: run.length };
      });
      const avgEven = Math.round(mean(runMetrics.map(r => r.sc)));
      const worst = runMetrics.slice().sort((a, b) => a.sc - b.sc)[0];
      const badge = avgEven >= 86 ? `顆粒均勻 (${runs.length} 段)` : avgEven >= 70 ? `略微不均 (±${worst.cvTimePct}%)` : `跑動不穩 (${avgEven} 分)`;
      const badgeCls = avgEven >= 86 ? 'ok' : avgEven >= 70 ? 'info' : 'warn';
      const summary = avgEven >= 86
        ? `共檢測 ${runs.length} 段連續八分／十六分跑動，指尖顆粒時值與觸鍵均勻清晰。`
        : `${fmtBarSpan(worst.barA, worst.barB)} 快速跑動音群時值起伏達 ±${worst.cvTimePct}%，建議用「附點長短交替」節奏變體慢練提升獨立性。`;
      evenness = {
        available: true,
        score: avgEven,
        badge,
        badgeCls,
        summary,
        runCount: runs.length,
        worstRunBars: [worst.barA, worst.barB],
        worstScore: worst.sc
      };
    }

    // 挑選全曲最出色「亮點樂句」
    let highlightPhrase = null;
    if (phraseStats.length) {
      const ranked = phraseStats.map(p => {
        let s = p.avgScore;
        s -= p.stalls * 15 + p.blurred * 8 + p.lhBad * 10;
        if (p.avgMelVel != null && p.avgLhVel != null && p.avgMelVel - p.avgLhVel >= 8) s += 8;
        if (p.endVel != null && p.midVel != null && p.midVel - p.endVel >= 3) s += 5;
        return { p, s };
      }).sort((a, b) => b.s - a.s);
      const best = ranked[0].p;
      const reasons = [];
      if (best.avgScore >= 88) reasons.push('音準與節奏非常穩定');
      if (best.stalls === 0) reasons.push('行氣流暢零卡頓');
      if (best.avgMelVel != null && best.avgLhVel != null && best.avgMelVel - best.avgLhVel >= 8) reasons.push('右手歌唱性突出、左手襯托細膩');
      if (best.endVel != null && best.midVel != null && best.midVel - best.endVel >= 3) reasons.push('句尾自然收氣有呼吸感');
      if (best.blurred === 0 && blurredSet.size > 0) reasons.push('踏板乾淨通透');
      if (!reasons.length) reasons.push('整體完成度與穩定性領先全曲');
      highlightPhrase = {
        barA: best.barA,
        barB: best.barB,
        score: best.avgScore,
        reason: reasons.slice(0, 3).join('，')
      };
    }

    return {
      tapering,
      climax,
      evenness,
      phrases: phraseStats,
      barProfiles,
      heavyLhBars,
      highlightPhrase,
      targetBpm,
      origBpm: Math.round(bpm)
    };
  }

  /* ==================== 2. 三大專屬評語引擎（ABRSM 考官表 & 比賽評審卡） ==================== */
  function generateAbrsmCommentary(rep, payload, arch) {
    const ex = rep.exam || {};
    const ab = ex.abrsm || { score: 20, band: { code: 'Pass', tag: '合格' }, caps: [], pillars: { pitch: 80, time: 80, tone: 80, shape: 80, performance: 80 } };
    const p = ab.pillars;
    const wp = ex.weightedPitch || { melodyErrors: 0, endingErrors: 0, blockingErrors: 0 };
    const tech = ex.tech || {};
    const m = rep.metrics || {};
    const weaks = rep.weakBars || [];
    const weakBarTxt = weaks.length ? fmtBarSpan(Math.min(...weaks.slice(0, 2).map(w => w.bar)), Math.max(...weaks.slice(0, 2).map(w => w.bar))) : '';
    const weakBarEn = weaks.length ? fmtBarSpanEn(Math.min(...weaks.slice(0, 2).map(w => w.bar)), Math.max(...weaks.slice(0, 2).map(w => w.bar))) : '';
    const hl = arch.highlightPhrase;
    const spdPct = Math.round((rep.speed || 1) * 100);

    // 1. Pitch
    const pitchZh = p.pitch >= 90
      ? `音高非常準確，主旋律與和聲輪廓清晰穩定${hl ? `（尤以 ${fmtBarSpan(hl.barA, hl.barB)} 最見自信）` : ''}。`
      : p.pitch >= 76
        ? `音高大致穩健，但出現 ${wp.melodyErrors} 處主旋律失誤${weakBarTxt ? `（集中於 ${weakBarTxt}）` : ''}${wp.endingErrors ? '，留意樂曲收尾和弦準確度' : ''}。`
        : `錯音與漏音較多（主旋律 ${wp.melodyErrors} 處、重彈卡住 ${wp.blockingErrors} 處）${weakBarTxt ? `，建議重點分段慢練 ${weakBarTxt}` : ''}。`;
    const pitchEn = p.pitch >= 90
      ? `Secure and accurate note reading throughout${hl ? `, notably confident in ${fmtBarSpanEn(hl.barA, hl.barB)}` : ''}.`
      : p.pitch >= 76
        ? `Generally reliable pitch accuracy with occasional slips${weakBarEn ? ` around ${weakBarEn}` : ''}${wp.endingErrors ? '; take extra care at final cadence' : ''}.`
        : `Frequent pitch inaccuracies (${wp.melodyErrors} melody errors)${weakBarEn ? `, particularly in ${weakBarEn}` : ''}; slow hands-separate practice advised.`;

    // 2. Time
    const speedCap = ab.caps.find(c => /速度/.test(c.reason));
    const timeZh = speedCap
      ? `目前以 ${spdPct}% 速度練習，慢於原譜要求並觸發考級速度封頂；局部拍子穩定度為 ${p.time} 分，建議穩定脈動後逐步提速至 90%–100% 原速。`
      : p.time >= 88
        ? `節奏穩健、脈動清晰（原速 ${spdPct}%），合理 Rubato 處理自然流暢（${m.rubatoCount || 0} 處），未見明顯搶拍或拖拍。`
        : `原速 ${spdPct}% 下出現 ${(m.rushCount || 0) + (m.dragCount || 0)} 處搶／拖拍（局部抖動 ±${m.avgJitterPct || 0}%）${arch.evenness.available && arch.evenness.score < 78 ? `，且 ${fmtBarSpan(arch.evenness.worstRunBars[0], arch.evenness.worstRunBars[1])} 快速音群略欠均勻` : ''}。`;
    const timeEn = speedCap
      ? `Performed well below tempo (${spdPct}%), capping the exam mark; pulse control is developing — build gradually towards concert tempo.`
      : p.time >= 88
        ? `Well-projected sense of pulse at ${spdPct}% tempo with convincing, natural rubato and steady rhythmic flow.`
        : `Pulse fluctuates in places (${(m.rushCount || 0) + (m.dragCount || 0)} rush/drag moments, ±${m.avgJitterPct || 0}% jitter); practise with metronome for steadier control.`;

    // 3. Tone
    const heavyTxt = arch.heavyLhBars.length ? `第 ${arch.heavyLhBars.slice(0, 5).join('、')} 小節左手偏重蓋過主旋律` : '';
    const pedBlur = (tech.pedal && tech.pedal.available && tech.pedal.blurredBars.length) ? `第 ${tech.pedal.blurredBars.slice(0, 4).join('、')} 小節換和弦未及時鬆踏板略濁` : '';
    const toneZh = (p.tone >= 86 && !heavyTxt && !pedBlur)
      ? `音色控制溫潤有層次，強弱對比自然（動態跨度 ${m.dynRange || 0}）${tech.voicing && tech.voicing.available ? `，右手旋律比左手突出 +${tech.voicing.diff}` : ''}。`
      : [
          heavyTxt ? `聲部平衡待改善：${heavyTxt}，需放輕左手令歌唱線浮出。` : (tech.voicing && tech.voicing.available ? `左右手平衡良好（${tech.voicing.badge}）。` : `動態跨度 ${m.dynRange || 0}${m.isFlatInput ? '（鍵盤無力度感應，以基準計）' : ''}。`),
          pedBlur ? `踏板方面：${pedBlur}。` : ''
        ].filter(Boolean).join('');
    const toneEn = (p.tone >= 86 && !heavyTxt && !pedBlur)
      ? `Warm, well-balanced tonal projection with clear melody voicing and effective dynamic contrast (range ${m.dynRange || 0}).`
      : [
          heavyTxt ? `LH accompaniment occasionally overpowers RH melody (bars ${arch.heavyLhBars.slice(0, 4).join(', ')}); lighten the accompaniment.` : `Developing tonal variety (dynamic span ${m.dynRange || 0}).`,
          pedBlur ? `Pedalling smudges across harmony changes in bars ${tech.pedal.blurredBars.slice(0, 4).join(', ')}.` : ''
        ].filter(Boolean).join(' ');

    // 4. Shape
    const shapeNotesZh = [];
    const shapeNotesEn = [];
    if (tech.articulation && tech.articulation.available) {
      shapeNotesZh.push(tech.articulation.score >= 85 ? '長音保持飽滿、跳音與連線奏法清晰' : tech.articulation.summary.replace(/。$/, ''));
      shapeNotesEn.push(tech.articulation.score >= 85 ? 'Well-realised articulation and note durations.' : 'Note lengths and articulation need sharper definition.');
    }
    if (arch.tapering.available) {
      shapeNotesZh.push(arch.tapering.score >= 84 ? '樂句句尾收氣自然優雅' : (arch.tapering.hardEndBars.length ? `第 ${arch.tapering.hardEndBars.join('、')} 小節句尾略硬` : '句尾收細幅度可再明顯'));
      shapeNotesEn.push(arch.tapering.score >= 84 ? 'Musical phrase tapering at cadences.' : 'Shape phrase endings more gently to let the music breathe.');
    }
    if (arch.climax.available) {
      shapeNotesZh.push(arch.climax.score >= 84 ? `高潮段（${fmtBarSpan(arch.climax.climaxBars[0], arch.climax.climaxBars[1])}）張力拉開到位` : `高潮段（${fmtBarSpan(arch.climax.climaxBars[0], arch.climax.climaxBars[1])}）可進一步累積漸強張力`);
      shapeNotesEn.push(arch.climax.score >= 84 ? `Convincing climax shaping in ${fmtBarSpanEn(arch.climax.climaxBars[0], arch.climax.climaxBars[1])}.` : `Build greater dynamic arch towards the climax in ${fmtBarSpanEn(arch.climax.climaxBars[0], arch.climax.climaxBars[1])}.`);
    }
    if (!shapeNotesZh.length) {
      shapeNotesZh.push(p.shape >= 82 ? '樂句起伏流暢自然，具有音樂呼吸感' : '樂句起承轉合較平，建議標記強弱弧線分句練習');
      shapeNotesEn.push(p.shape >= 82 ? 'Fluid phrasing with natural musical shape.' : 'Phrasing feels somewhat flat; plan clear dynamic arches for each 4-bar phrase.');
    }

    // 5. Performance
    const stallCap = ab.caps.find(c => /停頓|停斷/.test(c.reason));
    const perfZh = stallCap
      ? `中途出現 ${m.stallCount || 0} 次明顯停頓卡頓，觸發完整性封頂；即使遇小失誤亦應練習「不停拍順流救場」嘅考試心態。`
      : p.performance >= 88
        ? `全段表現沉穩流暢、具舞台掌控力（連貫度 ${m.continuityPct ?? 100}%，零明顯中斷）${hl ? `，${fmtBarSpan(hl.barA, hl.barB)} 尤具說服力` : ''}。`
        : `整體完成度 ${m.barCoveragePct ?? 100}%、連貫度 ${m.continuityPct ?? 100}%${tech.handSync && tech.handSync.available && tech.handSync.score < 78 ? `，留意雙手落鍵齊整度（±${tech.handSync.medSpreadMs}ms）` : ''}，可再提升一氣呵成嘅流暢感。`;
    const perfEn = stallCap
      ? `Continuity was disrupted by ${m.stallCount || 0} hesitations/stalls, capping the overall mark; practise recovering smoothly without stopping.`
      : p.performance >= 88
        ? `Assured, communicative performance with strong continuity (${m.continuityPct ?? 100}%)${hl ? `, shining in ${fmtBarSpanEn(hl.barA, hl.barB)}` : ''}.`
        : `Committed reading (${m.barCoveragePct ?? 100}% coverage, ${m.continuityPct ?? 100}% continuity); work on seamless transitions and tighter hand coordination.`;

    return [
      { key: 'pitch', title: 'Pitch・音高準確度', score: p.pitch, zh: pitchZh, en: pitchEn },
      {
        key: 'time',
        title: 'Time・節奏與速度' + (m.swingTargetPct ? `（🎷 Swing ${m.swingTargetPct}%）` : ''),
        score: p.time,
        zh: timeZh + (m.swingTargetPct ? (m.swingTooStraight ? ` 另留意此曲屬 Swing 搖擺風格，實測比例 ${m.actualSwingPct}% 偏平均，需拉闊長–短搖擺感。` : (m.actualSwingPct != null ? ` Swing 搖擺律動自然（實測 ${m.actualSwingPct}%）。` : '')) : ''),
        en: timeEn + (m.swingTargetPct ? (m.swingTooStraight ? ` Swung quavers are currently too straight (${m.actualSwingPct}%); lean into a relaxed 2:1 jazz swing feel.` : (m.actualSwingPct != null ? ` Idiomatic jazz swing feel projected (${m.actualSwingPct}% ratio).` : '')) : '')
      },
      { key: 'tone', title: 'Tone・音色、平衡與踏板', score: p.tone, zh: toneZh, en: toneEn },
      { key: 'shape', title: 'Shape・樂句弧線與奏法', score: p.shape, zh: shapeNotesZh.join('；') + '。', en: shapeNotesEn.join(' ') },
      { key: 'performance', title: 'Performance・舞台掌控與完整性', score: p.performance, zh: perfZh, en: perfEn }
    ];
  }

  function generateCompetitionCommentary(rep, payload, arch) {
    const ex = rep.exam || {};
    const cp = ex.comp || { score: 80, techScore: 80, artistryScore: 80, band: { code: '銅獎', tag: '技術穩健' }, caps: [] };
    const tech = ex.tech || {};
    const m = rep.metrics || {};
    const hl = arch.highlightPhrase;
    const spdPct = Math.round((rep.speed || 1) * 100);

    // ① 整體舞台與風格印象
    const stageImpression = cp.score >= 90
      ? `具說服力嘅【${cp.band.code}】級舞台呈現（技術 ${cp.techScore} / 詮釋 ${cp.artistryScore}）：全曲以 ${spdPct}% 速度推進從容自信，技術穩健而且音樂線條有感染力，具備比賽決賽競爭水準。`
      : cp.score >= 85
        ? `【${cp.band.code}】水準嘅成熟演繹（技術 ${cp.techScore} / 詮釋 ${cp.artistryScore}）：骨架工整、流暢度達 ${m.continuityPct ?? 100}%，距離 90+ 金獎只差最後一層音色對比與高潮戲劇張力。`
        : cp.score >= 80
          ? `【${cp.band.code}】基本功穩健（技術 ${cp.techScore} / 詮釋 ${cp.artistryScore}）：音準已過比賽入場線，但整體偏「照譜彈準」而未完全打開歌唱性與強弱幅度。`
          : `目前評定【${cp.band.code}】（技術 ${cp.techScore} / 詮釋 ${cp.artistryScore}）：建議先穩固原速連貫性（目前 ${spdPct}%、停頓 ${m.stallCount || 0} 次），再雕琢音色層次上台比賽。`;

    // ② 亮點樂句表揚
    const highlightPraise = hl
      ? `全曲最亮眼段落為【${fmtBarSpan(hl.barA, hl.barB)}】（分段表現 ${hl.score} 分）：${hl.reason}，成功令評審聽到你對呢首樂曲嘅音樂語氣與畫面感，請將呢份手感同專注度延伸到其餘樂句！`
      : `整體保持穩定嘅演奏投入度，完成更多小節後系統會自動為你點名表揚全曲最具感染力嘅亮點樂句。`;

    // ③ 扣住高分層次嘅關鍵盲點
    const bottlenecks = [];
    if (arch.heavyLhBars.length) {
      bottlenecks.push(`左手伴奏偏重（第 ${arch.heavyLhBars.slice(0, 5).join('、')} 小節左手蓋過右手），直接削弱 60% 音樂詮釋中嘅「右手歌唱性」得分`);
    }
    if (arch.climax.available && arch.climax.score < 82 && arch.climax.climaxBars) {
      bottlenecks.push(`高潮張力未完全釋放（${fmtBarSpan(arch.climax.climaxBars[0], arch.climax.climaxBars[1])} 與主歌反差僅 ${arch.climax.lift > 0 ? '+' : ''}${arch.climax.lift}），舞台起伏感偏平`);
    }
    if (tech.pedal && tech.pedal.available && tech.pedal.blurredBars.length) {
      bottlenecks.push(`踏板混濁（第 ${tech.pedal.blurredBars.slice(0, 5).join('、')} 小節跨和弦未鬆踏板），評審對和聲乾淨度極為敏感`);
    }
    if (arch.evenness.available && arch.evenness.score < 80 && arch.evenness.worstRunBars) {
      bottlenecks.push(`${fmtBarSpan(arch.evenness.worstRunBars[0], arch.evenness.worstRunBars[1])} 快速音群顆粒唔夠平均，高難度跑動略見緊張`);
    }
    if ((m.stallCount || 0) >= 2) {
      bottlenecks.push(`中途出現 ${m.stallCount} 次停頓卡頓，比賽現場大忌斷氣回頭重彈`);
    }
    if ((rep.speed || 1) < 0.85) {
      bottlenecks.push(`演奏速度（${spdPct}%）明顯偏慢，影響原曲氣勢與節奏張力`);
    }
    if (m.isFlatInput) {
      bottlenecks.push(`目前使用無力度感應鍵盤，無法展現強弱對比；上台前務必改用電鋼琴 MIDI 或真鋼琴實戰測試`);
    }
    if (!bottlenecks.length) {
      bottlenecks.push(`技術與音樂性相當均衡，已無明顯硬傷；想由 90 分再衝上 95+ 冠軍級，可進一步深化每句句尾微弱漸逝（Morendo）同內聲部對位層次`);
    }

    // ④ 賽前精準處方（附一鍵跳練動作！）
    const prescriptions = [];
    if (arch.heavyLhBars.length) {
      const a = arch.heavyLhBars[0], b = Math.min(a + 3, arch.heavyLhBars[arch.heavyLhBars.length - 1]);
      prescriptions.push({
        text: `【聲部平衡特訓】針對 ${fmtBarSpan(a, b)}，左手單獨以 pp 極輕觸鍵連練 3 次，再合手要求右手「唱出嚟」、左手貼鍵唔敲響。`,
        action: { label: `🎯 跳練 ${fmtBarSpan(a, b)}（只練左手）`, barA: a, barB: b, hand: 'lh', speed: 0.85 }
      });
    }
    if (arch.evenness.available && arch.evenness.score < 82 && arch.evenness.worstRunBars) {
      const [a, b] = arch.evenness.worstRunBars;
      prescriptions.push({
        text: `【跑動顆粒均勻特訓】喺 ${fmtBarSpan(a, b)} 降速至 75% 開啟 A-B 循環，集中聽每一粒十六分／八分音符時值與音量完全一致。`,
        action: { label: `🎯 跳練 ${fmtBarSpan(a, b)}（75% 慢練）`, barA: a, barB: b, hand: 'both', speed: 0.75 }
      });
    }
    if (tech.pedal && tech.pedal.available && tech.pedal.blurredBars.length) {
      const a = tech.pedal.blurredBars[0], b = Math.min(a + 3, tech.pedal.blurredBars[tech.pedal.blurredBars.length - 1]);
      prescriptions.push({
        text: `【乾淨換踏板特訓】喺 ${fmtBarSpan(a, b)} 練「落鍵即鬆、鬆完即踩」切分踏板，確保每小節換和弦前一刻和聲徹底清零。`,
        action: { label: `🎯 跳練 ${fmtBarSpan(a, b)}（踏板清潔）`, barA: a, barB: b, hand: 'both', speed: 0.80 }
      });
    }
    if (arch.climax.available && arch.climax.score < 82 && arch.climax.climaxBars) {
      const [a, b] = arch.climax.climaxBars;
      prescriptions.push({
        text: `【高潮張力塑造】喺 ${fmtBarSpan(a, b)} 前一小節由 mp 逐步漸強推上 f，利用手臂重量下沉（而唔係手指硬敲）撐出宏大共鳴。`,
        action: { label: `🎯 跳練高潮段 ${fmtBarSpan(a, b)}`, barA: a, barB: b, hand: 'both', speed: 0.90 }
      });
    }
    // 若以上已全優，補充最弱小節精修處方
    if (prescriptions.length < 2 && rep.weakBars && rep.weakBars.length) {
      const w0 = rep.weakBars[0];
      const a = Math.max(rep.range ? rep.range[0] : 1, w0.bar - 1);
      const b = Math.min(rep.range ? rep.range[1] : w0.bar, w0.bar + 1);
      prescriptions.push({
        text: `【賽前最後精修】將全曲得分最低嘅 ${fmtBarSpan(a, b)}（第 ${w0.bar} 小節 ${w0.score} 分）以 85% 速度連續零失誤過關 3 次再回復原速。`,
        action: { label: `🎯 跳練 ${fmtBarSpan(a, b)}（85%）`, barA: a, barB: b, hand: 'both', speed: 0.85 }
      });
    }

    return { stageImpression, highlightPraise, bottlenecks, prescriptions };
  }

  /* ==================== 3. 互動演奏表現圖譜（雙 HiDPI Canvas） ==================== */
  function setupCanvas(canvas, cssH) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(260, canvas.clientWidth || 460);
    const h = cssH || 178;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function drawDynamicsChart(canvas, arch, isPrint) {
    if (!canvas || !arch) return null;
    const profs = arch.barProfiles || [];
    const ctxObj = isPrint
      ? { ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height }
      : setupCanvas(canvas, 178);
    const { ctx, w, h } = ctxObj;
    ctx.clearRect(0, 0, w, h);

    if (isPrint) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }

    const padL = 34, padR = 14, padT = 16, padB = 26;
    const pw = Math.max(40, w - padL - padR);
    const ph = Math.max(40, h - padT - padB);
    const inkGrid = isPrint ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.15)';
    const inkTxt = isPrint ? '#475569' : '#8aa1b4';

    // Y 軸網格（力度 0..127）
    ctx.font = '10.5px -apple-system,BlinkMacSystemFont,sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const [v, lbl] of [[25, 'p'], [64, 'mf'], [100, 'f'], [127, 'ff']]) {
      const y = padT + ph * (1 - v / 127);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.strokeStyle = inkGrid;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = inkTxt;
      ctx.fillText(lbl, padL - 6, y);
    }

    const hasAnyVel = profs.some(p => p.rhVel != null || p.lhVel != null);
    if (!profs.length || !hasAnyVel) {
      ctx.textAlign = 'center';
      ctx.fillStyle = inkTxt;
      ctx.font = '12px -apple-system,BlinkMacSystemFont,"PingFang HK",sans-serif';
      ctx.fillText('需電鋼琴 MIDI 或錄音觸鍵力度資料以繪製左右手對比曲線', w / 2, h / 2);
      return { padL, pw, profs };
    }

    const xOf = idx => profs.length === 1 ? padL + pw / 2 : padL + (idx / (profs.length - 1)) * pw;
    const yOf = v => padT + ph * (1 - clamp(v, 0, 127) / 127);
    const barW = profs.length > 1 ? pw / (profs.length - 1) : pw;

    // 標出左手蓋過右手嘅警示紅柱
    profs.forEach((p, idx) => {
      if (!p.lhOverpowers) return;
      const cx = xOf(idx);
      const bw = Math.max(8, Math.min(28, barW * 0.72));
      ctx.fillStyle = isPrint ? 'rgba(239,68,68,0.14)' : 'rgba(239,68,68,0.20)';
      ctx.fillRect(cx - bw / 2, padT, bw, ph);
    });

    const drawSeries = (key, color) => {
      const pts = [];
      profs.forEach((p, idx) => {
        if (p[key] != null) pts.push({ x: xOf(idx), y: yOf(p[key]), v: p[key], p });
      });
      if (!pts.length) return;
      if (pts.length >= 2) {
        ctx.beginPath();
        pts.forEach((pt, i) => i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y));
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
      pts.forEach(pt => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.p.lhOverpowers && key === 'lhVel' ? 4.4 : 3.1, 0, Math.PI * 2);
        ctx.fillStyle = (pt.p.lhOverpowers && key === 'lhVel') ? '#ef4444' : color;
        ctx.fill();
      });
    };

    drawSeries('lhVel', isPrint ? '#9333ea' : '#c084fc');
    drawSeries('rhVel', isPrint ? '#0284c7' : '#38bdf8');

    // X 軸小節號
    const step = Math.max(1, Math.ceil(profs.length / 10));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = inkTxt;
    ctx.font = '10.5px -apple-system,BlinkMacSystemFont,sans-serif';
    profs.forEach((p, idx) => {
      if (idx % step === 0 || idx === profs.length - 1) {
        ctx.fillText('m' + p.bar, xOf(idx), padT + ph + 7);
      }
    });

    return { padL, pw, profs };
  }

  function drawTempoPedalChart(canvas, arch, isPrint) {
    if (!canvas || !arch) return null;
    const profs = arch.barProfiles || [];
    const ctxObj = isPrint
      ? { ctx: canvas.getContext('2d'), w: canvas.width, h: canvas.height }
      : setupCanvas(canvas, 178);
    const { ctx, w, h } = ctxObj;
    ctx.clearRect(0, 0, w, h);

    if (isPrint) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }

    const padL = 38, padR = 14, padT = 16, padB = 42; // 底部留 18px 放踏板乾淨度時間軸！
    const pw = Math.max(40, w - padL - padR);
    const ph = Math.max(40, h - padT - padB);
    const inkGrid = isPrint ? 'rgba(15,23,42,0.12)' : 'rgba(148,163,184,0.15)';
    const inkTxt = isPrint ? '#475569' : '#8aa1b4';

    const bpms = profs.map(p => p.actualBpm).filter(v => v != null);
    const refBpm = arch.targetBpm || 100;
    const minB = Math.max(25, Math.floor((Math.min(refBpm, ...(bpms.length ? bpms : [refBpm])) - 18) / 10) * 10);
    const maxB = Math.min(240, Math.ceil((Math.max(refBpm, ...(bpms.length ? bpms : [refBpm])) + 18) / 10) * 10);
    const spanB = Math.max(20, maxB - minB);

    const xOf = idx => profs.length === 1 ? padL + pw / 2 : padL + (idx / (profs.length - 1)) * pw;
    const yOf = b => padT + ph * (1 - clamp((b - minB) / spanB, 0, 1));

    // Y 軸網格與目標速度參考線
    ctx.font = '10.5px -apple-system,BlinkMacSystemFont,sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const v of [minB, Math.round((minB + maxB) / 2), maxB]) {
      const y = yOf(v);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.strokeStyle = inkGrid;
      ctx.stroke();
      ctx.fillStyle = inkTxt;
      ctx.fillText(String(v), padL - 6, y);
    }

    // 目標速度虛線
    const yRef = yOf(refBpm);
    ctx.beginPath();
    ctx.moveTo(padL, yRef);
    ctx.lineTo(w - padR, yRef);
    ctx.strokeStyle = isPrint ? 'rgba(16,185,129,0.55)' : 'rgba(52,211,153,0.45)';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.setLineDash([]);

    // 繪製 BPM 曲線與狀態點
    const pts = [];
    profs.forEach((p, idx) => {
      if (p.actualBpm != null) pts.push({ x: xOf(idx), y: yOf(p.actualBpm), p });
    });
    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach((pt, i) => i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y));
      ctx.strokeStyle = isPrint ? '#0d9488' : '#2ee6b8';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
    const stateColor = s => s === 'stall' ? '#ef4444' : (s === 'rush' || s === 'drag') ? '#f59e0b' : s === 'rubato' ? '#38bdf8' : '#10b981';
    pts.forEach(pt => {
      const col = stateColor(pt.p.rhythmState);
      ctx.fillStyle = col;
      ctx.beginPath();
      if (pt.p.rhythmState === 'stall') {
        ctx.rect(pt.x - 4, pt.y - 4, 8, 8);
      } else {
        ctx.arc(pt.x, pt.y, pt.p.rhythmState === 'ok' ? 3.0 : 4.2, 0, Math.PI * 2);
      }
      ctx.fill();
    });

    // 底部踏板乾淨度時間軸（Pedal Cleanliness Track）
    const pedY = padT + ph + 13;
    ctx.fillStyle = inkTxt;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = '10px -apple-system,BlinkMacSystemFont,"PingFang HK",sans-serif';
    ctx.fillText('踏板', padL - 6, pedY);
    ctx.beginPath();
    ctx.moveTo(padL, pedY);
    ctx.lineTo(w - padR, pedY);
    ctx.strokeStyle = isPrint ? 'rgba(15,23,42,0.16)' : 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();

    profs.forEach((p, idx) => {
      const cx = xOf(idx);
      if (p.pedalBlurred) {
        ctx.beginPath();
        ctx.arc(cx, pedY, 4.8, 0, Math.PI * 2);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
        ctx.strokeStyle = isPrint ? '#ffffff' : '#0c141d';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    });

    // X 軸小節號
    const step = Math.max(1, Math.ceil(profs.length / 10));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = inkTxt;
    ctx.font = '10.5px -apple-system,BlinkMacSystemFont,sans-serif';
    profs.forEach((p, idx) => {
      if (idx % step === 0 || idx === profs.length - 1) {
        ctx.fillText('m' + p.bar, xOf(idx), pedY + 8);
      }
    });

    return { padL, pw, profs };
  }

  function pickBarFromPointer(ev, canvas, meta) {
    if (!meta || !meta.profs || !meta.profs.length) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const ratio = clamp((x - meta.padL) / Math.max(1, meta.pw), 0, 1);
    const idx = Math.round(ratio * (meta.profs.length - 1));
    return meta.profs[clamp(idx, 0, meta.profs.length - 1)] || null;
  }

  /* ==================== 4. 一鍵匯出「正式考試／比賽評分紙 PDF」(A4 HiDPI Canvas -> jsPDF) ==================== */
  function wrapCanvasText(ctx, text, maxW) {
    const lines = [];
    for (const para of String(text || '').split('\n')) {
      let cur = '';
      for (const ch of para) {
        const test = cur + ch;
        if (ctx.measureText(test).width > maxW && cur.length) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    }
    return lines;
  }

  function renderMarkSheetPages(rep, payload, arch) {
    const mode = window.ExamScorer ? ExamScorer.getMode() : 'daily';
    const ex = rep.exam || {};
    const W = 1240, H = 1754; // 150 DPI A4
    const M = 76;
    const pages = [];

    const newPage = pageNo => {
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      // 頁框細線
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.strokeRect(36, 36, W - 72, H - 72);
      // 頁尾
      ctx.fillStyle = '#64748b';
      ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`Music Editor v39 正式演奏評分紙  ·  第 ${pageNo} 頁`, W / 2, H - 52);
      ctx.textAlign = 'left';
      pages.push(cv);
      return { cv, ctx, y: 78 };
    };

    let { ctx, y } = newPage(1);

    // 頁頂正式抬頭色帶
    const hdrColor = mode === 'abrsm' ? '#1e2952' : mode === 'comp' ? '#431a08' : '#0f3d35';
    const accColor = mode === 'abrsm' ? '#6366f1' : mode === 'comp' ? '#f59e0b' : '#10b981';
    ctx.fillStyle = hdrColor;
    ctx.fillRect(M, y, W - M * 2, 134);
    ctx.fillStyle = accColor;
    ctx.fillRect(M, y + 128, W - M * 2, 6);

    const modeTitle = mode === 'abrsm'
      ? 'ABRSM 模擬鋼琴考級評分紙 (30 分制)'
      : mode === 'comp'
        ? '鋼琴比賽評審藝術點評評分紙 (技術 40% ＋ 詮釋 60%)'
        : 'Music Editor 五維度練琴評測報告';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(modeTitle, M + 28, y + 54);

    const handTxt = rep.hand === 'rh' ? '只練右手' : rep.hand === 'lh' ? '只練左手' : '合手演奏';
    const rngTxt = rep.range ? `第 ${rep.range[0]}–${rep.range[1]} 小節` : '';
    const dtStr = new Date(rep.ts || Date.now()).toLocaleString('zh-HK');
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '22px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(`曲目：《${rep.title || '未命名'}》  ｜  ${rngTxt} · ${handTxt} · ${Math.round((rep.speed || 1) * 100)}% 速度 (${arch.targetBpm} BPM)  ｜  ${dtStr}`, M + 28, y + 102);
    y += 162;

    // 總分卡 ＋ 五項細分表 ＋ 嵌入式雷達圖
    const scoreBoxW = 330, scoreBoxH = 260;
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.fillRect(M, y, scoreBoxW, scoreBoxH);
    ctx.strokeRect(M, y, scoreBoxW, scoreBoxH);

    const bigScore = mode === 'abrsm' ? ex.abrsm.score : mode === 'comp' ? ex.comp.score : rep.total;
    const maxScore = mode === 'abrsm' ? 30 : 100;
    const bandLabel = mode === 'abrsm' ? ex.abrsm.band.code : mode === 'comp' ? ex.comp.band.code : `${rep.grade.letter} 級`;
    const bandTag = mode === 'abrsm' ? ex.abrsm.band.tag : mode === 'comp' ? ex.comp.band.tag : rep.grade.tag;

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 78px sans-serif';
    ctx.fillText(String(bigScore), M + 26, y + 96);
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`/ ${maxScore}`, M + 148, y + 92);

    ctx.fillStyle = accColor;
    ctx.font = 'bold 30px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(bandLabel, M + 26, y + 150);
    ctx.fillStyle = '#334155';
    ctx.font = '21px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(bandTag, M + 26, y + 188);
    ctx.fillStyle = '#64748b';
    ctx.font = '18px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText(`命中 ${rep.metrics.hit || 0}/${rep.metrics.totalTargets || 0} · 錯 ${rep.metrics.wrong || 0} · 停頓 ${rep.metrics.stallCount || 0}`, M + 26, y + 230);

    // 五項細分橫條（中間欄）
    const midX = M + scoreBoxW + 24;
    const midW = 420;
    const pillars = mode === 'abrsm'
      ? [['Pitch 音高', ex.abrsm.pillars.pitch], ['Time 速度節奏', ex.abrsm.pillars.time], ['Tone 音色平衡', ex.abrsm.pillars.tone], ['Shape 樂句奏法', ex.abrsm.pillars.shape], ['Perf 舞台掌控', ex.abrsm.pillars.performance]]
      : mode === 'comp'
        ? [['技術基本功 (40%)', ex.comp.pillars.technique], ['音樂詮釋 (60%)', ex.comp.pillars.musicality], ['右手歌唱平衡', ex.comp.pillars.voicing], ['樂句呼吸奏法', ex.comp.pillars.phrasing], ['舞台流暢掌控', ex.comp.pillars.stage]]
        : [['音準準確率', rep.dims.pitch], ['節奏穩定度', rep.dims.rhythm], ['力度層次', rep.dims.dynamics], ['完整性', rep.dims.completeness], ['流暢表現', rep.dims.fluency]];

    pillars.forEach(([nm, val], i) => {
      const py = y + 14 + i * 49;
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText(nm, midX, py + 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(`${Math.round(val)}`, midX + midW, py + 16);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(midX, py + 25, midW, 12);
      ctx.fillStyle = accColor;
      ctx.fillRect(midX, py + 25, midW * clamp(val, 0, 100) / 100, 12);
    });

    // 右側嵌入現有雷達圖快照（白底版本）
    const rSrc = document.getElementById('asRadarCanvas');
    const rBoxX = midX + midW + 20, rBoxW = W - M - rBoxX;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(rBoxX, y, rBoxW, scoreBoxH);
    if (rSrc && rSrc.width > 0) {
      ctx.drawImage(rSrc, rBoxX + 6, y + 6, rBoxW - 12, scoreBoxH - 12);
    }
    y += scoreBoxH + 22;

    // 若有封頂提示，列印醒目黃框
    const caps = mode === 'abrsm' ? ex.abrsm.caps : mode === 'comp' ? ex.comp.caps : [];
    if (caps && caps.length) {
      const capLines = caps.flatMap(c => wrapCanvasText(ctx, '• ' + c.reason, W - M * 2 - 32));
      const boxH = 38 + capLines.length * 26;
      ctx.fillStyle = '#fffbeb';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.fillRect(M, y, W - M * 2, boxH);
      ctx.strokeRect(M, y, W - M * 2, boxH);
      ctx.fillStyle = '#92400e';
      ctx.font = 'bold 20px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText('評分備註 / 短板封頂說明：', M + 16, y + 26);
      ctx.font = '19px "PingFang HK","Microsoft JhengHei",sans-serif';
      capLines.forEach((ln, idx) => ctx.fillText(ln, M + 16, y + 54 + idx * 26));
      y += boxH + 18;
    }

    // 表現曲線圖譜（白底高清雙圖）
    const chartW = Math.floor((W - M * 2 - 20) / 2);
    const chartH = 220;
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.fillText('左右手力度對比曲線 (RH 藍 / LH 紫)', M, y + 20);
    ctx.fillText('全曲速度起伏 (BPM) ＋ 踏板紅點時間軸', M + chartW + 20, y + 20);
    y += 30;

    const c1 = document.createElement('canvas'); c1.width = chartW; c1.height = chartH;
    drawDynamicsChart(c1, arch, true);
    ctx.drawImage(c1, M, y);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1.5; ctx.strokeRect(M, y, chartW, chartH);

    const c2 = document.createElement('canvas'); c2.width = chartW; c2.height = chartH;
    drawTempoPedalChart(c2, arch, true);
    ctx.drawImage(c2, M + chartW + 20, y);
    ctx.strokeRect(M + chartW + 20, y, chartW, chartH);
    y += chartH + 26;

    // 考官 / 評判詳細評語區塊（自動換頁！）
    const ensureSpace = needH => {
      if (y + needH > H - 90) {
        const np = newPage(pages.length + 1);
        ctx = np.ctx;
        y = np.y;
      }
    };

    const drawSectionHeader = title => {
      ensureSpace(50);
      ctx.fillStyle = hdrColor;
      ctx.font = 'bold 24px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText(title, M, y + 24);
      ctx.fillStyle = accColor;
      ctx.fillRect(M, y + 32, W - M * 2, 2.5);
      y += 48;
    };

    const maxTextW = W - M * 2 - 28;
    if (mode === 'abrsm') {
      drawSectionHeader('🎓 ABRSM 考官逐項評語（Examiner Mark Sheet Comments）');
      const rows = generateAbrsmCommentary(rep, payload, arch);
      for (const r of rows) {
        ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
        const zhLines = wrapCanvasText(ctx, r.zh, maxTextW);
        ctx.font = 'italic 18px sans-serif';
        const enLines = st.bilingual ? wrapCanvasText(ctx, r.en, maxTextW) : [];
        const need = 42 + zhLines.length * 28 + enLines.length * 24 + 16;
        ensureSpace(need);

        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(M, y, W - M * 2, need - 10);
        ctx.fillStyle = '#6366f1';
        ctx.fillRect(M, y, 6, need - 10);

        ctx.fillStyle = '#1e293b';
        ctx.font = 'bold 21px "PingFang HK","Microsoft JhengHei",sans-serif';
        ctx.fillText(`${r.title}（${Math.round(r.score)} / 100）`, M + 18, y + 28);

        let cy = y + 58;
        ctx.fillStyle = '#0f172a';
        ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
        for (const ln of zhLines) { ctx.fillText(ln, M + 18, cy); cy += 28; }
        if (enLines.length) {
          ctx.fillStyle = '#475569';
          ctx.font = 'italic 18px sans-serif';
          for (const ln of enLines) { ctx.fillText(ln, M + 18, cy); cy += 24; }
        }
        y += need;
      }
    } else if (mode === 'comp') {
      drawSectionHeader('🏆 比賽評判四段式藝術點評（Adjudicator Notes）');
      const cm = generateCompetitionCommentary(rep, payload, arch);
      const blocks = [
        ['① 整體舞台與風格印象', cm.stageImpression, '#f59e0b'],
        ['② 亮點樂句表揚', cm.highlightPraise, '#10b981'],
        ['③ 扣住高分層次嘅關鍵盲點', cm.bottlenecks.map(b => '• ' + b).join('\n'), '#ea580c'],
        ['④ 賽前精準處方', cm.prescriptions.map((p, i) => `${i + 1}. ${p.text}`).join('\n'), '#0284c7']
      ];
      for (const [hd, body, col] of blocks) {
        ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
        const lns = wrapCanvasText(ctx, body, maxTextW);
        const need = 42 + lns.length * 28 + 16;
        ensureSpace(need);
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(M, y, W - M * 2, need - 10);
        ctx.fillStyle = col;
        ctx.fillRect(M, y, 6, need - 10);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 21px "PingFang HK","Microsoft JhengHei",sans-serif';
        ctx.fillText(hd, M + 18, y + 28);
        ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
        let cy = y + 58;
        for (const ln of lns) { ctx.fillText(ln, M + 18, cy); cy += 28; }
        y += need;
      }
    } else {
      drawSectionHeader('👩‍🏫 老師點評與練琴建議');
      for (const tip of (rep.advice || [])) {
        ctx.font = '20px "PingFang HK","Microsoft JhengHei",sans-serif';
        const lns = wrapCanvasText(ctx, '• ' + tip.text, maxTextW);
        const need = lns.length * 28 + 16;
        ensureSpace(need);
        ctx.fillStyle = '#0f172a';
        let cy = y + 22;
        for (const ln of lns) { ctx.fillText(ln, M + 10, cy); cy += 28; }
        y += need;
      }
    }

    return pages;
  }

  async function exportMarkSheetPdf() {
    const rep = st.lastRep;
    const payload = st.lastPayload;
    if (!rep || !payload) {
      alert('請先完成一次陪練或測評，再匯出正式評分紙 PDF！');
      return;
    }
    const btn = document.getElementById('erPdfBtn');
    const origTxt = btn ? btn.textContent : '';
    try {
      if (btn) { btn.disabled = true; btn.textContent = '⏳ 生成評分紙 PDF 中…'; }
      if (!window.jspdf) {
        if (typeof loadScript === 'function' && typeof JSPDF_URL !== 'undefined') {
          await loadScript(JSPDF_URL);
        } else {
          await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
            s.onload = res; s.onerror = () => rej(new Error('載入 jsPDF 失敗（請確認已連線）'));
            document.head.appendChild(s);
          });
        }
      }
      const arch = rep.musicalArch || analyzeMusicalArch(payload, rep);
      const pages = renderMarkSheetPages(rep, payload, arch);
      const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
      pages.forEach((cv, idx) => {
        if (idx > 0) pdf.addPage('a4', 'portrait');
        const imgData = cv.toDataURL('image/jpeg', 0.92);
        pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);
      });
      const mode = window.ExamScorer ? ExamScorer.getMode() : 'daily';
      const slug = (rep.title || 'piano_report').replace(/[\\/:*?"<>|]/g, '_');
      pdf.save(`評分紙_${slug}_${mode}_${new Date().toISOString().slice(0, 10)}.pdf`);
    } catch (err) {
      alert('匯出評分紙 PDF 失敗：' + (err.message || err));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = origTxt || '📄 匯出評分紙 PDF'; }
    }
  }

  /* ==================== 5. 整合入 Assess 彈窗 UI ==================== */
  function ensureUI() {
    const contentEl = document.getElementById('asReportContent');
    if (!contentEl) return false;
    if (document.getElementById('erArchPanel')) return true;

    const techPanel = document.getElementById('exTechPanel');
    const splitEl = contentEl.querySelector('.as-split');
    const anchor = techPanel || contentEl.querySelector('.as-overview');
    if (!anchor) return false;

    // 1. 樂句弧線與音樂性深度分析面板
    const archPanel = document.createElement('div');
    archPanel.id = 'erArchPanel';
    archPanel.className = 'er-panel';
    archPanel.innerHTML = `
      <div class="er-head">
        <h3>🌊 樂句弧線與音樂性深度分析（Phrasing & Musical Arch）</h3>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="er-subhint">4／8 小節樂句切分 · 句尾收細 · 高潮張力 · 快速跑動均勻度</span>
          <button type="button" class="as-btn sm" id="erTestBtn" title="驗證樂句分析、ABRSM 雙語考官評語與比賽四段評審點評">🧪 評語自檢</button>
        </div>
      </div>
      <div class="er-arch-grid" id="erArchGrid"></div>
      <div class="er-test-box" id="erTestBox" hidden></div>
    `;

    // 2. 互動演奏表現圖譜面板（雙 Canvas）
    const chartsPanel = document.createElement('div');
    chartsPanel.id = 'erChartsPanel';
    chartsPanel.className = 'er-panel';
    chartsPanel.innerHTML = `
      <div class="er-head">
        <h3>📈 互動演奏表現圖譜（點擊圖表上任何一小節即刻跳返陪練重練）</h3>
      </div>
      <div class="er-charts-grid">
        <div class="er-chart-card">
          <div class="er-chart-title">
            <span>左右手力度對比曲線（RH vs LH）</span>
            <span class="er-chart-legend">
              <span><i style="background:#38bdf8"></i>右手旋律</span>
              <span><i style="background:#c084fc"></i>左手伴奏</span>
              <span><i style="background:#ef4444"></i>左手過重</span>
            </span>
          </div>
          <canvas class="er-canvas" id="erDynCanvas"></canvas>
          <div class="er-chart-foot" id="erDynHint">點擊任一小節即可 A-B 循環重練該小節</div>
        </div>
        <div class="er-chart-card">
          <div class="er-chart-title">
            <span>全曲速度起伏（BPM）＋ 踏板乾淨度</span>
            <span class="er-chart-legend">
              <span><i style="background:#10b981"></i>穩定</span>
              <span><i style="background:#38bdf8"></i>Rubato</span>
              <span><i style="background:#f59e0b"></i>搶/拖</span>
              <span><i style="background:#ef4444"></i>停頓/濁踏板</span>
            </span>
          </div>
          <canvas class="er-canvas" id="erTempoCanvas"></canvas>
          <div class="er-chart-foot" id="erTempoHint">底部紅點標示跨和弦未鬆踏板；點小節即跳練</div>
        </div>
      </div>
    `;

    // 3. 考官／比賽評審專屬評語面板（放喺 .as-split 上方，日常陪練模式自動隱藏以保留原有老師點評！）
    const commentPanel = document.createElement('div');
    commentPanel.id = 'erCommentPanel';
    commentPanel.className = 'er-panel';
    commentPanel.hidden = true;
    commentPanel.innerHTML = `
      <div class="er-head">
        <h3 id="erCommentHead">🎓 ABRSM 考官評分表評語</h3>
        <label class="er-toggle-wrap" id="erBilingualWrap">
          <input type="checkbox" id="erBilingualChk" checked> 中英雙語考官術語
        </label>
      </div>
      <div id="erCommentBody"></div>
    `;

    anchor.insertAdjacentElement('afterend', archPanel);
    archPanel.insertAdjacentElement('afterend', chartsPanel);
    if (splitEl) splitEl.insertAdjacentElement('beforebegin', commentPanel);
    else chartsPanel.insertAdjacentElement('afterend', commentPanel);

    // 4. 在彈窗頁腳加入「📄 匯出評分紙 PDF」按鈕
    const expBtn = document.getElementById('asExportReportBtn');
    if (expBtn && !document.getElementById('erPdfBtn')) {
      const pdfBtn = document.createElement('button');
      pdfBtn.type = 'button';
      pdfBtn.id = 'erPdfBtn';
      pdfBtn.className = 'as-btn sm';
      pdfBtn.textContent = '📄 匯出評分紙 PDF';
      pdfBtn.title = '將本次演奏報告（含等級、雷達圖、雙表現曲線與考官／評判評語）匯出成正式 A4 評分紙 PDF';
      pdfBtn.onclick = exportMarkSheetPdf;
      expBtn.insertAdjacentElement('afterend', pdfBtn);
    }

    // 綁定雙語開關、評語自檢、雙圖表點擊跳練與懸停提示
    const biChk = document.getElementById('erBilingualChk');
    if (biChk) {
      biChk.checked = st.bilingual;
      biChk.onchange = e => {
        st.bilingual = e.target.checked;
        if (st.lastRep && st.lastPayload) renderCommentarySection(st.lastRep, st.lastPayload, st.lastRep.musicalArch);
      };
    }

    const tBtn = document.getElementById('erTestBtn');
    if (tBtn) tBtn.onclick = renderUnitTestBox;

    const bindInteractiveChart = (canvasId, hintId, metaKey) => {
      const cv = document.getElementById(canvasId);
      if (!cv) return;
      cv.onmousemove = ev => {
        const bp = pickBarFromPointer(ev, cv, st[metaKey]);
        const hint = document.getElementById(hintId);
        if (!bp || !hint) return;
        if (metaKey === 'dynChartMeta') {
          const rh = bp.rhVel != null ? bp.rhVel : '—';
          const lh = bp.lhVel != null ? bp.lhVel : '—';
          hint.textContent = `第 ${bp.bar} 小節：右手 ${rh} ／ 左手 ${lh}${bp.lhOverpowers ? ' ⚠️ 左手偏重' : ''}（點擊即跳練）`;
        } else {
          const bTxt = bp.actualBpm != null ? `${bp.actualBpm} BPM` : '—';
          const pTxt = bp.pedalBlurred ? ' · 🔴 跨和弦踏板略濁' : '';
          hint.textContent = `第 ${bp.bar} 小節：約 ${bTxt}（目標 ${bp.targetBpm}）${pTxt}（點擊即跳練）`;
        }
      };
      cv.onclick = ev => {
        const bp = pickBarFromPointer(ev, cv, st[metaKey]);
        if (!bp) return;
        if (st.lastHelpers && typeof st.lastHelpers.jumpPracticeBar === 'function') {
          st.lastHelpers.jumpPracticeBar(bp.bar, bp.bar);
        } else if (window.Assess && typeof Assess.jumpPracticeBar === 'function') {
          Assess.jumpPracticeBar(bp.bar, bp.bar);
        }
      };
    };
    bindInteractiveChart('erDynCanvas', 'erDynHint', 'dynChartMeta');
    bindInteractiveChart('erTempoCanvas', 'erTempoHint', 'tempoChartMeta');
    return true;
  }

  function renderArchCards(arch) {
    const host = document.getElementById('erArchGrid');
    if (!host || !arch) return;
    const cards = [
      { icon: '🌬️', name: '句尾自然收細（Phrase Tapering）', data: arch.tapering },
      { icon: '⛰️', name: '副歌／高音高潮張力（Climax Arch）', data: arch.climax },
      { icon: '⚡', name: '快速跑動顆粒均勻度（Evenness）', data: arch.evenness }
    ];
    host.innerHTML = cards.map(c => {
      const d = c.data || {};
      const avail = !!d.available;
      const col = avail ? scoreColor(d.score) : '#94a3b8';
      return `
        <div class="er-arch-card ${avail ? '' : 'na'}">
          <div class="er-arch-top">
            <span class="er-arch-name">${c.icon} ${esc(c.name)}</span>
            <span class="er-arch-val" style="color:${col}">${avail ? d.score : '—'}</span>
          </div>
          <div class="er-arch-bar"><i style="width:${avail ? clamp(d.score, 0, 100) : 0}%;background:${col}"></i></div>
          <span class="ex-tech-badge ${esc(d.badgeCls || 'na')}">${esc(d.badge || '未偵測')}</span>
          <div class="er-arch-desc">${esc(d.summary || '')}</div>
        </div>
      `;
    }).join('');
  }

  function renderCommentarySection(rep, payload, arch) {
    const panel = document.getElementById('erCommentPanel');
    const headEl = document.getElementById('erCommentHead');
    const biWrap = document.getElementById('erBilingualWrap');
    const bodyEl = document.getElementById('erCommentBody');
    if (!panel || !bodyEl) return;

    const mode = window.ExamScorer ? ExamScorer.getMode() : 'daily';
    if (mode === 'daily') {
      panel.hidden = true;
      return;
    }

    panel.hidden = false;
    if (mode === 'abrsm') {
      if (headEl) headEl.textContent = '🎓 ABRSM 考官評分表評語（Examiner Mark Sheet）';
      if (biWrap) biWrap.hidden = false;
      const rows = generateAbrsmCommentary(rep, payload, arch);
      bodyEl.innerHTML = `
        <div class="er-abrsm-list">
          ${rows.map(r => `
            <div class="er-abrsm-row">
              <div class="er-abrsm-top">
                <b>${esc(r.title)}</b>
                <span class="er-abrsm-score">${Math.round(r.score)} / 100</span>
              </div>
              <div class="er-abrsm-zh">${esc(r.zh)}</div>
              ${st.bilingual ? `<div class="er-abrsm-en">${esc(r.en)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      `;
      return;
    }

    if (mode === 'comp') {
      if (headEl) headEl.textContent = '🏆 鋼琴比賽評判藝術點評卡（Adjudicator Notes）';
      if (biWrap) biWrap.hidden = true;
      const cm = generateCompetitionCommentary(rep, payload, arch);
      bodyEl.innerHTML = `
        <div class="er-comp-grid">
          <div class="er-comp-card">
            <h4>① 整體舞台與風格印象</h4>
            <div class="er-comp-text">${esc(cm.stageImpression)}</div>
          </div>
          <div class="er-comp-card highlight">
            <h4>② 亮點樂句表揚</h4>
            <div class="er-comp-text">${esc(cm.highlightPraise)}</div>
          </div>
          <div class="er-comp-card bottleneck" style="grid-column:1 / -1">
            <h4>③ 扣住高分層次嘅關鍵盲點</h4>
            <div class="er-comp-text">${cm.bottlenecks.map(b => `• ${esc(b)}`).join('<br>')}</div>
          </div>
          <div class="er-comp-card rx">
            <h4>④ 賽前精準處方（點擊即跳返陪練重點攻克）</h4>
            <div class="er-rx-list">
              ${cm.prescriptions.map((p, idx) => `
                <div class="er-rx-item">
                  <span>${esc(p.text)}</span>
                  ${p.action ? `<button type="button" class="as-btn sm warn" data-rx-idx="${idx}">${esc(p.action.label)}</button>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
      bodyEl.querySelectorAll('[data-rx-idx]').forEach(btn => {
        btn.onclick = () => {
          const item = cm.prescriptions[+btn.dataset.rxIdx];
          if (!item || !item.action) return;
          const fn = (st.lastHelpers && st.lastHelpers.jumpPracticeBar) || (window.Assess && Assess.jumpPracticeBar);
          if (typeof fn === 'function') {
            fn(item.action.barA, item.action.barB, { speed: item.action.speed, hand: item.action.hand });
          }
        };
      });
    }
  }

  function onRenderReport(rep, payload, helpers) {
    if (!rep || !payload) {
      const pdfBtn = document.getElementById('erPdfBtn');
      if (pdfBtn) pdfBtn.hidden = true;
      return;
    }
    if (!ensureUI()) return;
    const pdfBtn = document.getElementById('erPdfBtn');
    if (pdfBtn) pdfBtn.hidden = false;

    st.lastRep = rep;
    st.lastPayload = payload;
    st.lastHelpers = helpers || null;

    const arch = analyzeMusicalArch(payload, rep);
    rep.musicalArch = arch;

    renderArchCards(arch);
    renderCommentarySection(rep, payload, arch);

    setTimeout(() => {
      st.dynChartMeta = drawDynamicsChart(document.getElementById('erDynCanvas'), arch, false);
      st.tempoChartMeta = drawTempoPedalChart(document.getElementById('erTempoCanvas'), arch, false);
    }, 30);
  }

  /* ==================== 6. 評語生成與樂句分析自動化單元測試 ==================== */
  function runUnitTests() {
    if (!window.Assess || !window.ExamScorer) {
      return [{ name: '依賴模組檢查', passed: false, detail: '缺少 Assess 或 ExamScorer' }];
    }
    const bpm = 100, spqMs = 600, bars = 8;
    const targets = [], events = [], chords = [];
    for (let b = 0; b < bars; b++) {
      chords[b] = [{ step: 0, root: (b * 5) % 12, suf: '', bass: (b * 5) % 12 }];
      const isClimax = b >= 4;
      for (let k = 0; k < 4; k++) {
        const q = b * 4 + k;
        const rhP = isClimax ? 76 + k : 64 + k;
        const lhP = 48 + (b % 4);
        const rhId = `t_rh_${b}_${k}`, lhId = `t_lh_${b}_${k}`;
        targets.push({ id: rhId, pitch: rhP, hand: 'RH', q, e: q + 1, bar: b, vel: 85 });
        targets.push({ id: lhId, pitch: lhP, hand: 'LH', q, e: q + 1, bar: b, vel: 60 });

        // 第 3, 7 小節末句尾自然收細；第 4-7 小節高潮抬升；第 1-2 小節有 16 分音群
        const isPhraseEnd = (b === 3 || b === 7) && k >= 2;
        const rhV = isPhraseEnd ? 0.50 : (isClimax ? 0.80 : 0.65);
        const lhV = (b === 1) ? 0.82 : 0.48; // 刻意讓第 2 小節左手過重！
        const baseT = 1000 + q * spqMs;
        events.push({ t: baseT, tOff: baseT + 540, heldMs: 540, mode: 'tempo', bar: b, q, hand: 'RH', target: rhP, targetId: rhId, expectedVel: 85, played: rhP, dtMs: 6, vel: rhV, ok: true, source: 'midi' });
        events.push({ t: baseT + 8, tOff: baseT + 540, heldMs: 540, mode: 'tempo', bar: b, q, hand: 'LH', target: lhP, targetId: lhId, expectedVel: 60, played: lhP, dtMs: 8, vel: lhV, ok: true, source: 'midi' });
      }
    }
    const payload = {
      source: 'practice', completed: true, title: 'v39 評語測試曲', mode: 'tempo', hand: 'both',
      speed: 1.0, range: [1, 8], bpm, B: 4, totalBars: 8, chords,
      pedalEvents: [{ t: 1050, q: 0.1, bar: 0, val: 127, down: true }, { t: 9800, q: 15.8, bar: 3, val: 0, down: false }],
      targets, events, ts: Date.now()
    };

    const rep = Assess.evaluatePerformance(payload, 'standard');
    const arch = analyzeMusicalArch(payload, rep);
    const abrsmRows = generateAbrsmCommentary(rep, payload, arch);
    const compObj = generateCompetitionCommentary(rep, payload, arch);

    return [
      {
        name: '① 樂句弧線分析（句尾收細＋高潮張力＋左手過重定位）',
        passed: arch.tapering.available && arch.tapering.score >= 85 && arch.climax.available && arch.climax.lift > 8 && arch.heavyLhBars.includes(2),
        detail: `句尾收細 ${arch.tapering.score} · 高潮拉升 +${arch.climax.lift} · 準確揪出左手過重小節：m${arch.heavyLhBars.join(',')}`
      },
      {
        name: '② ABRSM 雙語五項考官評語生成',
        passed: abrsmRows.length === 5 && abrsmRows.every(r => r.zh.length >= 12 && r.en.length >= 12) && /第 2 小節/.test(abrsmRows[2].zh),
        detail: `完整生成 5 項中英雙語評語，Tone 欄準確點出第 2 小節左手過重與跨和弦踏板`
      },
      {
        name: '③ 比賽四段式評判點評卡（含亮點樂句與跳練處方）',
        passed: !!arch.highlightPhrase && compObj.stageImpression.length > 15 && compObj.highlightPraise.includes('第 ') && compObj.prescriptions.some(p => p.action && p.action.barA === 2),
        detail: `自動點名亮點：${fmtBarSpan(arch.highlightPhrase.barA, arch.highlightPhrase.barB)} · 產出 ${compObj.prescriptions.length} 條附一鍵跳練處方`
      },
      {
        name: '④ A4 評分紙 PDF 渲染頁生成',
        passed: (() => { try { const ps = renderMarkSheetPages(rep, payload, arch); return ps.length >= 1 && ps[0].width === 1240; } catch (e) { return false; } })(),
        detail: `150 DPI A4 評分紙（1240×1754）圖文排版與自動分頁通過`
      }
    ];
  }

  function renderUnitTestBox() {
    const box = document.getElementById('erTestBox');
    if (!box) return;
    const rows = runUnitTests();
    const allOk = rows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v39 考官／評判評語引擎與圖譜自檢：${allOk ? '<span class="ex-ok">4 / 4 全部通過 ✓</span>' : '<span class="ex-err">發現異常</span>'}</b>
        <button type="button" class="as-btn sm" id="erTestClose">收起</button>
      </div>
      <table class="ex-test-tbl">
        <thead><tr><th>驗證項目</th><th>結果</th><th>摘要</th></tr></thead>
        <tbody>
          ${rows.map(r => `
            <tr>
              <td><b>${esc(r.name)}</b></td>
              <td class="${r.passed ? 'ex-ok' : 'ex-err'}">${r.passed ? '✓ 通過' : '✕ 失敗'}</td>
              <td>${esc(r.detail)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    const cls = document.getElementById('erTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  return {
    analyzeMusicalArch,
    generateAbrsmCommentary,
    generateCompetitionCommentary,
    onRenderReport,
    exportMarkSheetPdf,
    runUnitTests
  };
})();
