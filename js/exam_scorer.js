/* ==================== v38 考級／比賽三模式評分制 ＋ 專業鋼琴技術評測引擎 (js/exam_scorer.js) ====================
   獨立模組，掛接現有 js/assess.js 與 js/practice.js（100% 保留 v37 全部功能）：
   1. 練琴報告三種評分模式即時切換（同一份演奏紀錄可即時重算對比）：
      - 🎯 日常陪練制（100 分 S/A/B/C/D）：保留原有五維雷達圖與進步紀錄
      - 🎓 專業考級制（ABRSM 30 分制）：Pitch / Time / Tone / Shape / Performance，27–30 Distinction / 24–26 Merit / 20–23 Pass / <20 未達標，
        內建「基準線＋短板封頂」規則（速度慢於原速 20% 以上、停斷卡頓過多、或單項過弱皆觸發合理封頂並標明原因）
      - 🏆 比賽評判制（100 分制）：技術 40%＋音樂詮釋 60%（90+ 金獎演奏級 / 85–89 銀獎 / 80–84 銅獎 / 75–79 潛力獎），
        純零錯音只屬約 80 分入場基準，衝上 90+ 必須靠右手歌唱性、動態對比、奏法與流暢表現拉分
   2. 錯音主次加權：右手主旋律、重拍與樂句／曲尾錯音權重高於左手伴奏；區分「偶發小錯順流過（輕扣）」vs「回頭重彈／卡頓（重扣）」
   3. 四大新增鋼琴技術指標（並支援非 MIDI 輸入優雅降級，絕不亂扣分）：
      ① 左右手聲部平衡（Voicing）
      ② 奏法與時值保持度（Articulation & Duration）
      ③ 雙手與和弦齊整度（Hand & Chord Sync，自動排除 Rolled 琶音）
      ④ 踏板乾淨度（Pedal Control，MIDI CC64 跨和弦疊濁偵測）
   4. 內建自動化單元測試（runUnitTests）驗證四大關鍵情境
   ================================================================================================================= */
window.ExamScorer = (() => {
  const EPS = 1e-4;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const median = arr => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const MODES = {
    daily: { id: 'daily', label: '🎯 日常陪練制', sub: '100 分 · S/A/B/C/D', max: 100 },
    abrsm: { id: 'abrsm', label: '🎓 專業考級制', sub: 'ABRSM 30 分制', max: 30 },
    comp:  { id: 'comp',  label: '🏆 比賽評判制', sub: '技術 40%＋詮釋 60%', max: 100 }
  };

  let activeMode = 'daily';
  let uiInjected = false;

  function scoreColor100(v) {
    if (v >= 88) return '#34d399';
    if (v >= 75) return '#38bdf8';
    if (v >= 62) return '#facc15';
    if (v >= 48) return '#fb923c';
    return '#f87171';
  }

  function scoreColor30(v) {
    if (v >= 27) return '#818cf8';
    if (v >= 24) return '#38bdf8';
    if (v >= 20) return '#34d399';
    return '#f87171';
  }

  function getMode() { return activeMode; }
  function setMode(m) {
    if (MODES[m]) activeMode = m;
  }

  /* ==================== 1. 錯音主次加權計算 ==================== */
  function computeWeightedPitch(payload, baseReport) {
    const B = payload.B || 4;
    const range = payload.range || [1, payload.totalBars || 1];
    const lastBar0 = (range[1] || payload.totalBars || 1) - 1;
    const targets = payload.targets || [];
    const events = payload.events || [];
    const m = baseReport.metrics || {};

    // 建立 target 查詢表與每拍點最高音（識別主旋律頂音）
    const targetById = new Map();
    const topPitchAtQ = new Map();
    for (const t of targets) {
      if (t.id != null) targetById.set(t.id, t);
      const qk = Math.round((t.q || 0) * 24);
      if (t.hand === 'RH') {
        const cur = topPitchAtQ.get(qk);
        if (cur == null || t.pitch > cur) topPitchAtQ.set(qk, t.pitch);
      }
    }

    const noteWeight = (hand, q, bar, pitch) => {
      const qk = Math.round((q || 0) * 24);
      const isTopMel = hand === 'RH' && topPitchAtQ.get(qk) === pitch;
      let w = isTopMel ? 1.40 : (hand === 'RH' ? 1.15 : 0.72);
      const inBar = ((q % B) + B) % B;
      const isStrong = Math.abs(inBar) < 0.08 || (B === 4 && Math.abs(inBar - 2) < 0.08);
      if (isStrong) w *= 1.18;
      const isPhraseEnd = ((bar + 1) % 4 === 0) || bar === lastBar0;
      if (isPhraseEnd) w *= 1.25;
      if (bar === lastBar0) w *= 1.18; // 全曲結尾最重要
      return w;
    };

    let wHit = 0, wErr = 0, wMiss = 0, wExtra = 0;
    let melodyErrors = 0, endingErrors = 0, passingSlips = 0, blockingErrors = 0;

    for (const ev of events) {
      const tn = (ev.targetId != null && targetById.get(ev.targetId)) || null;
      const hand = ev.hand || (tn && tn.hand) || 'RH';
      const q = ev.q != null ? ev.q : (tn ? tn.q : 0);
      const bar = ev.bar != null ? ev.bar : (tn ? tn.bar : 0);
      const pitch = ev.target != null ? ev.target : (tn ? tn.pitch : (ev.played || 60));
      const w = noteWeight(hand, q, bar, pitch);

      if (ev.ok) {
        wHit += w;
        if (ev.retry) {
          // 回頭重彈修正：比順流小錯多一層扣分
          wErr += w * 0.35;
          blockingErrors++;
        }
      } else if (ev.miss) {
        wMiss += w * 1.05;
        if (hand === 'RH') melodyErrors++;
        if (bar === lastBar0) endingErrors++;
      } else if (ev.extra) {
        wExtra += w * 0.65;
        passingSlips++;
      } else {
        // 錯音：區分「回頭卡住重試（retry）」vs「偶發順流小錯」
        const flowMul = ev.retry ? 1.30 : 0.85;
        wErr += w * flowMul;
        if (ev.retry) blockingErrors++;
        else passingSlips++;
        if (hand === 'RH') melodyErrors++;
        if (bar === lastBar0) endingErrors++;
      }
    }

    const totalW = Math.max(1e-4, wHit + wMiss);
    const wRecall = clamp(wHit / totalW, 0, 1);
    const wPrec = clamp(wHit / Math.max(1e-4, wHit + wErr + wExtra), 0, 1);
    const wF1 = (wRecall + wPrec) > 0 ? (2 * wRecall * wPrec) / (wRecall + wPrec) : 0;
    const weightedPitchScore = Math.round(clamp(wF1 * 100, 0, 100));

    return {
      score: weightedPitchScore,
      melodyErrors,
      endingErrors,
      passingSlips,
      blockingErrors,
      diffFromRaw: weightedPitchScore - (baseReport.dims.pitch || 0)
    };
  }

  /* ==================== 2. 四大專業鋼琴技術指標（含非 MIDI 優雅降級） ==================== */

  // ① 左右手聲部平衡（Voicing / Melody Projection）
  function computeVoicingMetric(payload, baseReport) {
    const events = payload.events || [];
    const m = baseReport.metrics || {};
    const hand = payload.hand || 'both';

    if (hand !== 'both') {
      return {
        available: false,
        score: null,
        badge: '單手練習不適用',
        badgeCls: 'na',
        summary: '目前為單手練習模式，切換至「合手練習」並使用電鋼琴 MIDI 可分析右手旋律與左手伴奏平衡。',
        rhAvg: null, lhAvg: null, diff: null
      };
    }

    const rhVels = [];
    const lhVels = [];
    for (const ev of events) {
      if (!ev.ok || ev.vel == null || ev.vel <= 0) continue;
      if (ev.source === 'kb' || ev.source === 'screen') continue;
      const v127 = ev.vel <= 1.05 ? ev.vel * 127 : ev.vel;
      if (ev.hand === 'RH') rhVels.push(v127);
      else if (ev.hand === 'LH') lhVels.push(v127);
    }

    const allV = rhVels.concat(lhVels);
    const velSpread = allV.length >= 4 ? (Math.max(...allV) - Math.min(...allV)) : 0;
    if (m.isFlatInput || rhVels.length < 3 || lhVels.length < 3 || velSpread < 2.0) {
      return {
        available: false,
        score: null,
        badge: '需電鋼琴 MIDI 偵測',
        badgeCls: 'na',
        summary: '電腦鍵盤／螢幕琴鍵無觸鍵力度感應，或雙手力度樣本不足；接駁電鋼琴 MIDI 即可精準檢測左右手聲部平衡。',
        rhAvg: null, lhAvg: null, diff: null
      };
    }

    const rhAvg = mean(rhVels);
    const lhAvg = mean(lhVels);
    const diff = rhAvg - lhAvg; // 正值 = 右手比左手突出（理想 +8..+26）

    let score, badge, badgeCls, summary;
    if (diff >= 8 && diff <= 28) {
      score = Math.round(clamp(90 + (1 - Math.abs(diff - 16) / 14) * 10, 88, 100));
      badge = `旋律突出 (+${Math.round(diff)})`;
      badgeCls = 'ok';
      summary = `右手平均力度 ${Math.round(rhAvg)}、左手 ${Math.round(lhAvg)}，主旋律歌唱線條清晰突出，伴奏襯托自然。`;
    } else if (diff >= 2 && diff < 8) {
      score = Math.round(clamp(76 + (diff - 2) * 2.2, 74, 88));
      badge = `略平 (+${Math.round(diff)})`;
      badgeCls = 'info';
      summary = `右手（${Math.round(rhAvg)}）略高於左手（${Math.round(lhAvg)}），可再放輕左手伴奏令主旋律更有立體感。`;
    } else if (diff > 28) {
      score = Math.round(clamp(88 - (diff - 28) * 0.9, 65, 88));
      badge = `伴奏過輕 (+${Math.round(diff)})`;
      badgeCls = 'warn';
      summary = `右手（${Math.round(rhAvg)}）遠大於左手（${Math.round(lhAvg)}），左手和聲支撐略顯單薄，可稍增低音共鳴。`;
    } else if (diff >= -5) {
      score = Math.round(clamp(68 + diff * 2.2, 54, 72));
      badge = `左右手齊平 (${Math.round(diff)})`;
      badgeCls = 'warn';
      summary = `左手（${Math.round(lhAvg)}）幾乎同右手（${Math.round(rhAvg)}）一樣大聲，建議左手再輕 15–20% 讓出主旋律空間。`;
    } else {
      // 左手明顯蓋過右手！
      score = Math.round(clamp(55 + (diff + 5) * 2.2, 22, 55));
      badge = `左手過重 (${Math.round(diff)})`;
      badgeCls = 'err';
      summary = `左手伴奏平均力度（${Math.round(lhAvg)}）明顯大過右手旋律（${Math.round(rhAvg)}），伴奏蓋過歌唱線條，需重點練習左手輕彈！`;
    }

    return { available: true, score, badge, badgeCls, summary, rhAvg: Math.round(rhAvg), lhAvg: Math.round(lhAvg), diff: Math.round(diff) };
  }

  // ② 奏法與時值保持度（Articulation & Duration）
  function computeArticulationMetric(payload) {
    const events = payload.events || [];
    const targets = payload.targets || [];
    const bpm = payload.bpm || 100;
    const speed = payload.speed || 1.0;
    const spqMs = (60 / (bpm * speed)) * 1000;

    const targetById = new Map();
    for (const t of targets) if (t.id != null) targetById.set(t.id, t);

    const ratios = [];
    let shortLongNotes = 0; // 長音未彈夠時值
    let longStaccNotes = 0; // 跳音拖得太長
    let legatoGaps = 0;
    let totalLong = 0, totalStacc = 0;

    const heldEvs = [];
    for (const ev of events) {
      if (!ev.ok || ev.heldMs == null || !isFinite(ev.heldMs) || ev.heldMs <= 0) continue;
      const tn = (ev.targetId != null && targetById.get(ev.targetId)) || null;
      const durQ = tn ? Math.max(0.125, (tn.e - tn.q)) : (ev.expectedDurQ || 1.0);
      const expMs = durQ * spqMs;
      if (expMs < 60) continue;

      const isStacc = !!(ev.stacc || (tn && tn.stacc));
      const ratio = ev.heldMs / expMs;
      heldEvs.push({ ev, tn, durQ, expMs, ratio, isStacc });

      if (isStacc) {
        totalStacc++;
        // 跳音理想比例：0.20..0.58
        if (ratio > 0.68) longStaccNotes++;
        const s = ratio <= 0.58 ? 100 : clamp(100 - (ratio - 0.58) * 110, 35, 100);
        ratios.push(s);
      } else {
        if (durQ >= 1.5) totalLong++;
        // 一般／連音理想保持比例：0.70..1.18
        if (durQ >= 1.5 && ratio < 0.60) shortLongNotes++;
        let s;
        if (ratio >= 0.72 && ratio <= 1.22) s = 100;
        else if (ratio < 0.72) s = clamp(100 - (0.72 - ratio) * 125, 25, 100);
        else s = clamp(100 - (ratio - 1.22) * 45, 55, 100);
        ratios.push(s);
      }
    }

    if (ratios.length < 4) {
      return {
        available: false,
        score: null,
        badge: '需 MIDI / 鍵盤放鍵數據',
        badgeCls: 'na',
        summary: '目前未收齊音符放鍵時長（NoteOff）數據（例如咪高峰收音或舊版紀錄）；用電鋼琴 MIDI 或電腦鍵盤練琴即可評估長音與跳音奏法。',
        shortLongNotes: 0, longStaccNotes: 0, sampleCount: ratios.length
      };
    }

    // 檢查右手連續相鄰非跳音之間有冇明顯斷氣（legato gap）
    const rhHeld = heldEvs.filter(x => x.ev.hand === 'RH' && !x.isStacc && x.ev.t != null).sort((a, b) => a.ev.t - b.ev.t);
    for (let i = 1; i < rhHeld.length; i++) {
      const prev = rhHeld[i - 1], cur = rhHeld[i];
      if (!prev.tn || !cur.tn) continue;
      if (Math.abs(cur.tn.q - prev.tn.e) > 0.08) continue; // 本身有休止符唔算斷
      const isMs = payload.source === 'practice';
      const dtMs = isMs ? (cur.ev.t - prev.ev.t) : (cur.ev.t - prev.ev.t) * 1000;
      const gapMs = dtMs - prev.ev.heldMs;
      if (gapMs > Math.max(140, prev.expMs * 0.42)) legatoGaps++;
    }

    const rawAvg = mean(ratios);
    const gapPen = clamp(legatoGaps * 2.5, 0, 14);
    const score = Math.round(clamp(rawAvg - gapPen, 25, 100));

    let badge, badgeCls, summary;
    if (score >= 86) {
      badge = '奏法清晰準確';
      badgeCls = 'ok';
      summary = `已檢測 ${ratios.length} 粒音保持時值：長音飽滿、句內連線自然${totalStacc ? `，跳音俐落` : ''}。`;
    } else if (shortLongNotes >= 2) {
      badge = `長音偏短 (${shortLongNotes} 處)`;
      badgeCls = 'warn';
      summary = `發現 ${shortLongNotes} 處長音未保持夠拍數就提早放手${legatoGaps ? `、${legatoGaps} 處連音偏斷` : ''}，建議數足拍子先離鍵。`;
    } else if (longStaccNotes >= 2) {
      badge = `跳音偏黏 (${longStaccNotes} 處)`;
      badgeCls = 'warn';
      summary = `發現 ${longStaccNotes} 處跳音按住太耐唔夠彈跳感，離鍵可以更果斷輕巧。`;
    } else {
      badge = `時值微偏 (${score} 分)`;
      badgeCls = 'info';
      summary = `已分析 ${ratios.length} 粒音實際時值（斷連 ${legatoGaps} 處），可再留意長音收尾同觸鍵乾淨度。`;
    }

    return { available: true, score, badge, badgeCls, summary, shortLongNotes, longStaccNotes, legatoGaps, sampleCount: ratios.length };
  }

  // ③ 雙手與和弦齊整度（Hand & Chord Sync，自動排除 Rolled 琶音）
  function computeHandSyncMetric(payload) {
    const events = payload.events || [];
    const targets = payload.targets || [];
    const targetById = new Map();
    for (const t of targets) if (t.id != null) targetById.set(t.id, t);

    const byQ = new Map();
    for (const ev of events) {
      if (!ev.ok || ev.q == null || ev.t == null) continue;
      const tn = (ev.targetId != null && targetById.get(ev.targetId)) || null;
      // 自動排除樂譜標示為 Rolled 琶音和弦嘅音符！
      if (ev.orn === 'arpeggio' || (tn && tn.orn === 'arpeggio')) continue;
      const qk = Math.round(ev.q * 24);
      if (!byQ.has(qk)) byQ.set(qk, []);
      byQ.get(qk).push(ev);
    }

    const isMs = payload.source === 'practice';
    const spreads = [];
    const handDiffs = []; // rhT - lhT (>0 代表左手搶先，右手遲落)
    let asyncCount = 0;

    for (const grp of byQ.values()) {
      if (grp.length < 2) continue;
      const timesMs = grp.map(e => isMs ? e.t : e.t * 1000);
      const sp = Math.max(...timesMs) - Math.min(...timesMs);
      if (sp > 650) continue; // 排除異常重試極端值
      spreads.push(sp);
      if (sp > 48) asyncCount++;

      const rhTs = grp.filter(e => e.hand === 'RH').map(e => isMs ? e.t : e.t * 1000);
      const lhTs = grp.filter(e => e.hand === 'LH').map(e => isMs ? e.t : e.t * 1000);
      if (rhTs.length && lhTs.length) {
        handDiffs.push(mean(rhTs) - mean(lhTs));
      }
    }

    if (spreads.length < 2) {
      return {
        available: false,
        score: null,
        badge: '單音旋律不適用',
        badgeCls: 'na',
        summary: '此段落主要為單音旋律（或全屬 Rolled 琶音），無需評估同拍多音齊整度。',
        avgSpreadMs: null, rhLeadBiasMs: null, chordCount: spreads.length
      };
    }

    const avgSpread = mean(spreads);
    const medSpread = median(spreads);
    const bias = handDiffs.length >= 2 ? mean(handDiffs) : 0;

    let score;
    if (medSpread <= 26) score = Math.round(clamp(94 + (26 - medSpread) * 0.25, 92, 100));
    else if (medSpread <= 55) score = Math.round(clamp(92 - (medSpread - 26) * 0.85, 65, 92));
    else score = Math.round(clamp(65 - (medSpread - 55) * 0.55, 25, 65));

    let badge, badgeCls, summary;
    const biasTxt = Math.abs(bias) >= 22
      ? (bias > 0 ? `（傾向左手早約 ${Math.round(bias)}ms）` : `（傾向右手早約 ${Math.round(-bias)}ms）`)
      : '';

    if (score >= 86) {
      badge = `齊整 (±${Math.round(medSpread)}ms)`;
      badgeCls = 'ok';
      summary = `已量度 ${spreads.length} 個同拍和弦／雙手合奏位（已自動排除琶音），落鍵整齊利落${biasTxt}。`;
    } else if (score >= 68) {
      badge = `略微錯開 (±${Math.round(medSpread)}ms)`;
      badgeCls = 'warn';
      summary = `雙手／和弦落鍵平均相差 ${Math.round(avgSpread)}ms${biasTxt}，有 ${asyncCount} 處明顯唔齊，建議慢速練習同時落鍵。`;
    } else {
      badge = `明顯唔齊 (±${Math.round(medSpread)}ms)`;
      badgeCls = 'err';
      summary = `同拍和弦落鍵差距達 ${Math.round(avgSpread)}ms${biasTxt}（${asyncCount}/${spreads.length} 處超標），需留意避免無意識「左手先落、右手後落」。`;
    }

    return { available: true, score, badge, badgeCls, summary, avgSpreadMs: Math.round(avgSpread), medSpreadMs: Math.round(medSpread), rhLeadBiasMs: Math.round(bias), asyncCount, chordCount: spreads.length };
  }

  // ④ 踏板乾淨度（Pedal Control — MIDI CC64 跨和弦疊濁偵測）
  function computePedalMetric(payload) {
    const pedalEvents = payload.pedalEvents || [];
    const B = payload.B || 4;
    const range = payload.range || [1, payload.totalBars || 1];
    const barStart = range[0] - 1;
    const barEnd = range[1] - 1;

    if (!pedalEvents.length) {
      return {
        available: false,
        score: null,
        badge: '需電鋼琴 MIDI 踏板',
        badgeCls: 'na',
        summary: '未偵測到 MIDI 延音踏板（CC64）訊號；用電鋼琴（如 Roland F701）直連電腦踩踏板練習時會自動檢測換和弦有冇疊濁。',
        blurredBars: [], cleanChanges: 0, totalChanges: 0
      };
    }

    // 整理踏板踩放區間 [{ startQ, endQ, startBar, endBar }]
    const sortedPed = pedalEvents.slice().sort((a, b) => (a.q != null ? a.q : a.t) - (b.q != null ? b.q : b.t));
    const spans = [];
    let openStart = null;
    for (const pe of sortedPed) {
      const q = pe.q != null ? pe.q : 0;
      const isDown = pe.down != null ? !!pe.down : (pe.val >= 64);
      if (isDown && openStart == null) {
        openStart = q;
      } else if (!isDown && openStart != null) {
        spans.push({ q0: openStart, q1: q });
        openStart = null;
      }
    }
    if (openStart != null) {
      spans.push({ q0: openStart, q1: (barEnd + 1) * B });
    }

    if (!spans.length) {
      return {
        available: true,
        score: 88,
        badge: '未長踩踏板',
        badgeCls: 'info',
        summary: '偵測到踏板介面但幾乎未有長踩延音，聲音乾淨但抒情樂句可適當加入和聲踏板。',
        blurredBars: [], cleanChanges: 0, totalChanges: 0
      };
    }

    // 找出所有換和弦界線（優先使用 payload.chords，否則以每小節換和聲推算）
    const chordChangeQs = [];
    const chords = payload.chords || [];
    let lastChordSig = null;
    if (chords.length) {
      for (let b = barStart; b <= barEnd; b++) {
        const list = chords[b] || [];
        for (const c of list) {
          if (!c) continue;
          const sig = `${c.root}|${c.suf || ''}|${c.bass ?? c.root}`;
          const cq = b * B + (c.step || 0) / 4;
          if (lastChordSig != null && sig !== lastChordSig) {
            chordChangeQs.push({ q: cq, bar: b + 1 });
          }
          lastChordSig = sig;
        }
      }
    }
    if (chordChangeQs.length < 2) {
      // 由每小節低音／和聲主音變化推算換和弦點
      const targets = payload.targets || [];
      let prevBarRoot = null;
      for (let b = barStart; b <= barEnd; b++) {
        const inB = targets.filter(t => t.bar === b);
        if (!inB.length) continue;
        const lh = inB.filter(t => t.hand === 'LH');
        const bassNote = (lh.length ? lh : inB).reduce((lo, x) => x.pitch < lo.pitch ? x : lo);
        const pc = ((bassNote.pitch % 12) + 12) % 12;
        if (prevBarRoot != null && pc !== prevBarRoot) {
          chordChangeQs.push({ q: b * B, bar: b + 1 });
        }
        prevBarRoot = pc;
      }
    }

    // 檢查每次換和弦時，踏板係咪「一直踩死跨過界線」而喺 ±0.35 拍內冇鬆開換踏板！
    const blurredBarSet = new Set();
    let totalChecked = 0, cleanChanges = 0;
    for (const ch of chordChangeQs) {
      // 搵出有冇任何踏板踩住覆蓋到 ch.q 前後（超過 0.35 拍）
      const activeSpan = spans.find(sp => sp.q0 < ch.q - 0.35 && sp.q1 > ch.q + 0.35);
      const nearSpan = spans.find(sp => sp.q0 <= ch.q + 0.5 && sp.q1 >= ch.q - 0.5);
      if (!nearSpan) continue; // 嗰個位本來冇踩踏板，自然乾淨
      totalChecked++;
      if (activeSpan) {
        blurredBarSet.add(ch.bar);
      } else {
        cleanChanges++;
      }
    }

    // 同時檢查有冇單次長踩超過 2 小節（極易疊濁）
    const overLongSpans = spans.filter(sp => (sp.q1 - sp.q0) > B * 2.1).length;
    const blurredBars = [...blurredBarSet].sort((a, b) => a - b);

    let score;
    if (totalChecked === 0) {
      score = clamp(92 - overLongSpans * 12, 45, 96);
    } else {
      const cleanRatio = cleanChanges / totalChecked;
      score = Math.round(clamp(cleanRatio * 96 + 4 - overLongSpans * 8, 20, 100));
    }

    let badge, badgeCls, summary;
    if (!blurredBars.length && !overLongSpans) {
      badge = `踏板乾淨 (${cleanChanges}/${totalChecked || spans.length})`;
      badgeCls = 'ok';
      summary = '每次換和弦都能及時鬆開再補踩（Syncopated Pedal），和聲清晰通透無疊濁！';
    } else if (blurredBars.length <= 2) {
      badge = `${blurredBars.length} 小節略濁`;
      badgeCls = 'warn';
      summary = `第 ${blurredBars.join('、')} 小節跨過換和弦位未及時鬆踏板，和聲輕微疊濁，記得「換和弦即鬆再踩」。`;
    } else {
      badge = `${blurredBars.length} 小節踏板疊濁`;
      badgeCls = 'err';
      summary = `偵測到第 ${blurredBars.slice(0, 6).join('、')}${blurredBars.length > 6 ? ' 等' : ''} 小節跨和弦未換踏板，聲音易變渾濁，建議練習腳隨和弦換氣！`;
    }

    return { available: true, score, badge, badgeCls, summary, blurredBars, cleanChanges, totalChanges: totalChecked, overLongSpans };
  }

  /* ==================== 3. 考級（ABRSM 30 分制）與比賽（100 分制）核心計分 ==================== */
  function scoreABRSM(baseReport, payload, tech, wPitch) {
    const d = baseReport.dims;
    const m = baseReport.metrics || {};
    const speed = payload.speed || 1.0;

    // 1. Pitch (音高與準確度) — 採納主次加權錯音
    const pitch100 = Math.round(clamp(wPitch.score * 0.75 + d.pitch * 0.25, 0, 100));

    // 2. Time (節奏與速度達標)
    const speedRatio = clamp(speed, 0.2, 1.3);
    const speedPenalty = speedRatio < 0.85 ? clamp((0.85 - speedRatio) * 65, 0, 32) : 0;
    const time100 = Math.round(clamp(d.rhythm - speedPenalty, 10, 100));

    // 3. Tone (音色、力度與聲部平衡＋踏板，非 MIDI 優雅重分配權重！)
    let toneNum = d.dynamics * 1.0;
    let toneDen = 1.0;
    if (tech.voicing.available) { toneNum += tech.voicing.score * 0.85; toneDen += 0.85; }
    if (tech.pedal.available)   { toneNum += tech.pedal.score * 0.55;   toneDen += 0.55; }
    const tone100 = Math.round(clamp(toneNum / toneDen, 15, 100));

    // 4. Shape (樂句呼吸與奏法時值)
    let shapeNum = d.dynamics * 0.55 + d.rhythm * 0.45;
    let shapeDen = 1.0;
    if (tech.articulation.available) { shapeNum += tech.articulation.score * 1.10; shapeDen += 1.10; }
    if (tech.voicing.available)      { shapeNum += tech.voicing.score * 0.35;      shapeDen += 0.35; }
    const shape100 = Math.round(clamp(shapeNum / shapeDen, 15, 100));

    // 5. Performance (完整性、流暢度與雙手齊整)
    let perfNum = d.completeness * 0.48 + d.fluency * 0.52;
    let perfDen = 1.0;
    if (tech.handSync.available) { perfNum += tech.handSync.score * 0.45; perfDen += 0.45; }
    const perf100 = Math.round(clamp(perfNum / perfDen - (m.stallCount || 0) * 3.5, 10, 100));

    // ABRSM 30 分制基準映射（五項平衡分：100→30, 88→27 Distinction, 76→24 Merit, 62→20 Pass）
    const composite100 = pitch100 * 0.24 + time100 * 0.22 + tone100 * 0.18 + shape100 * 0.18 + perf100 * 0.18;
    let raw30;
    if (composite100 >= 62) {
      raw30 = 20 + ((composite100 - 62) / 38) * 10;
    } else {
      raw30 = 10 + (composite100 / 62) * 10;
    }
    let final30 = Math.round(clamp(raw30, 10, 30));

    // 短板封頂規則（Bottleneck Caps）
    const caps = [];
    const applyCap = (maxPt, reason, severe) => {
      if (final30 > maxPt) {
        final30 = maxPt;
        caps.push({ maxPt, reason, severe: !!severe });
      } else {
        // 即使原本分數已低於封頂線，仍喺嚴重速度不足或嚴重斷氣時溫馨標註
        if (severe) caps.push({ maxPt, reason, severe: true, noteOnly: true });
      }
    };

    if (speed < 0.65 - EPS) {
      applyCap(19, `目前屬慢練速度（${Math.round(speed * 100)}%，慢於原速超過 35%），ABRSM 考級分封頂 19/30（未達演奏原速）`, true);
    } else if (speed < 0.80 - EPS) {
      applyCap(23, `目前速度 ${Math.round(speed * 100)}% 慢於原速超過 20%，ABRSM 考級分封頂 23/30（Pass 合格上限，未能上 Merit / Distinction）`, false);
    }

    const stalls = m.stallCount || 0;
    const cov = (m.barCoveragePct != null ? m.barCoveragePct : 100);
    if (stalls >= 6 || cov < 70) {
      applyCap(19, `中途停斷卡頓 ${stalls} 次或覆蓋不足（${cov}%），破壞演奏完整性，考級分封頂 19/30`, true);
    } else if (stalls >= 3 || cov < 85) {
      applyCap(23, `中途出現 ${stalls} 次明顯停頓／跳段，影響流暢度，考級分封頂 23/30（Pass）`, false);
    }

    const minPillar = Math.min(pitch100, time100, tone100, shape100, perf100);
    if (minPillar < 50) {
      applyCap(22, `出現明顯短板（最低單項 ${minPillar}/100），考官難以給出 Merit 以上，封頂 22/30`, false);
    } else if (minPillar < 65) {
      applyCap(25, `單項表現未夠均衡（最低單項 ${minPillar}/100），暫未達 Distinction 標準，封頂 25/30`, false);
    }

    let band;
    if (final30 >= 27) band = { code: 'Distinction', tag: '優異（Distinction）', cls: 'grade-distinction' };
    else if (final30 >= 24) band = { code: 'Merit', tag: '良好（Merit）', cls: 'grade-merit' };
    else if (final30 >= 20) band = { code: 'Pass', tag: '合格（Pass）', cls: 'grade-pass' };
    else band = { code: 'Below Pass', tag: '未達標（需繼續打磨）', cls: 'grade-below' };

    return {
      score: final30,
      max: 30,
      raw30: Number(raw30.toFixed(1)),
      band,
      caps,
      pillars: {
        pitch: pitch100,
        time: time100,
        tone: tone100,
        shape: shape100,
        performance: perf100
      }
    };
  }

  function scoreCompetition(baseReport, payload, tech, wPitch) {
    const d = baseReport.dims;
    const m = baseReport.metrics || {};
    const speed = payload.speed || 1.0;

    // 技術層面（40%）：主次加權音準 + 節奏穩定 + 速度達標 + 雙手齊整
    const speedPen = speed < 0.85 ? clamp((0.85 - speed) * 45, 0, 22) : 0;
    let techNum = wPitch.score * 0.45 + clamp(d.rhythm - speedPen, 10, 100) * 0.35 + d.completeness * 0.20;
    let techDen = 1.0;
    if (tech.handSync.available) { techNum += tech.handSync.score * 0.25; techDen += 0.25; }
    const techScore = Math.round(clamp(techNum / techDen, 10, 100));

    // 音樂詮釋層面（60%）：右手歌唱性（Voicing）+ 動態張力（Dynamics）+ 奏法樂句（Articulation）+ 踏板 + 舞台流暢度
    // 若欠缺表現力（例如平淡零對比或電腦鍵盤無力度），音樂詮釋分最高只停留喺 ~80 基準線，衝上 90+ 必須有真·音樂感染力！
    let artNum = d.dynamics * 0.42 + d.fluency * 0.33 + d.rhythm * 0.25;
    let artDen = 1.0;
    if (tech.voicing.available)      { artNum += tech.voicing.score * 0.55;      artDen += 0.55; }
    if (tech.articulation.available) { artNum += tech.articulation.score * 0.45; artDen += 0.45; }
    if (tech.pedal.available)        { artNum += tech.pedal.score * 0.30;        artDen += 0.30; }
    let artistryScore = Math.round(clamp(artNum / artDen, 15, 100));

    // 「無錯音只屬 ~80 分基準」：如果動態跨度極平（< 12）或屬無力度鍵盤，音樂詮釋封頂 81
    const caps = [];
    if (m.isFlatInput) {
      if (artistryScore > 81) artistryScore = 81;
      caps.push({ maxPt: 81, reason: '電腦鍵盤／螢幕琴鍵無觸鍵力度，比賽「音樂詮釋 (60%)」以基準上限 81 計；接駁電鋼琴 MIDI 先可衝擊 90+ 金獎！', severe: false });
    } else if ((m.dynRange || 0) < 12 && !tech.voicing.available) {
      if (artistryScore > 82) artistryScore = 82;
      caps.push({ maxPt: 82, reason: '整體強弱動態對比偏平（跨度 < 12），欠缺舞台起伏張力，音樂詮釋分較難突破 82', severe: false });
    }

    let total = Math.round(clamp(techScore * 0.40 + artistryScore * 0.60, 10, 100));

    // 比賽現場大忌：嚴重慢速或多次停斷回頭重彈
    if (speed < 0.75 - EPS && total > 79) {
      total = 79;
      caps.push({ maxPt: 79, reason: `比賽評審要求接近原曲速度（目前 ${Math.round(speed * 100)}%），總分封頂 79（潛力獎）`, severe: false });
    }
    if ((m.stallCount || 0) >= 3 && total > 82) {
      total = 82;
      caps.push({ maxPt: 82, reason: `舞台演奏中途停斷 ${m.stallCount} 次打斷音樂流動，總分封頂 82`, severe: false });
    }

    let band;
    if (total >= 90) band = { code: '金獎', tag: '金獎・演奏級感染力', cls: 'grade-gold' };
    else if (total >= 85) band = { code: '銀獎', tag: '銀獎・優秀舞台表現', cls: 'grade-silver' };
    else if (total >= 80) band = { code: '銅獎', tag: '銅獎・技術穩健良好', cls: 'grade-bronze' };
    else if (total >= 75) band = { code: '潛力獎', tag: '潛力獎・可加強詮釋', cls: 'grade-potential' };
    else band = { code: '繼續打磨', tag: '未達比賽水準・建議慢練', cls: 'grade-below' };

    return {
      score: total,
      max: 100,
      techScore,
      artistryScore,
      band,
      caps,
      pillars: {
        technique: techScore,
        musicality: artistryScore,
        voicing: tech.voicing.available ? tech.voicing.score : d.dynamics,
        phrasing: tech.articulation.available ? tech.articulation.score : Math.round((d.dynamics + d.rhythm) / 2),
        stage: d.fluency
      }
    };
  }

  /* ==================== 4. 綜合增強報告物件（掛接 Assess.evaluatePerformance） ==================== */
  function enrichReport(baseReport, payload) {
    if (!baseReport || !payload) return baseReport;
    const wPitch = computeWeightedPitch(payload, baseReport);
    const tech = {
      voicing: computeVoicingMetric(payload, baseReport),
      articulation: computeArticulationMetric(payload),
      handSync: computeHandSyncMetric(payload),
      pedal: computePedalMetric(payload)
    };
    const abrsm = scoreABRSM(baseReport, payload, tech, wPitch);
    const comp = scoreCompetition(baseReport, payload, tech, wPitch);

    baseReport.exam = {
      weightedPitch: wPitch,
      tech,
      abrsm,
      comp
    };
    return baseReport;
  }

  /* ==================== 5. 整合入 Assess 練琴報告彈窗 UI ==================== */
  function ensureReportUI() {
    const contentEl = document.getElementById('asReportContent');
    if (!contentEl) return false;
    if (document.getElementById('exModeBar')) return true;

    const overviewEl = contentEl.querySelector('.as-overview');
    if (!overviewEl) return false;

    // 1. 頂部三模式評分制切換條
    const bar = document.createElement('div');
    bar.id = 'exModeBar';
    bar.className = 'ex-mode-bar';
    bar.innerHTML = `
      <div class="ex-mode-btns" id="exModeBtns">
        <button type="button" class="ex-mode-btn on mode-daily" data-exmode="daily">🎯 日常陪練制<small>100 分 · S/A/B/C/D</small></button>
        <button type="button" class="ex-mode-btn mode-abrsm" data-exmode="abrsm">🎓 專業考級制<small>ABRSM 30 分制</small></button>
        <button type="button" class="ex-mode-btn mode-comp" data-exmode="comp">🏆 比賽評判制<small>技術 40%＋詮釋 60%</small></button>
      </div>
      <div class="ex-mode-right">
        <span class="ex-mode-hint" id="exModeHint">同一段演奏即時切換三種評分標準對比</span>
        <button type="button" class="as-btn sm" id="exTestBtn" title="執行 v38 考級速度封頂、左手過重、踏板疊濁與三模式單元自檢">🧪 評分自檢</button>
      </div>
    `;

    // 2. 短板封頂提示橫額 + 自檢報告箱
    const capBanner = document.createElement('div');
    capBanner.id = 'exCapBanner';
    capBanner.className = 'ex-cap-banner';
    capBanner.hidden = true;

    const testBox = document.createElement('div');
    testBox.id = 'exTestBox';
    testBox.className = 'ex-test-box';
    testBox.hidden = true;

    overviewEl.insertAdjacentElement('beforebegin', bar);
    overviewEl.insertAdjacentElement('beforebegin', capBanner);
    overviewEl.insertAdjacentElement('beforebegin', testBox);

    // 3. 四大專業鋼琴技術指標面板（放喺雷達圖下面、老師點評上面）
    const techPanel = document.createElement('div');
    techPanel.id = 'exTechPanel';
    techPanel.className = 'ex-tech-panel';
    techPanel.innerHTML = `
      <div class="ex-tech-head">
        <h3>🎹 鋼琴專業技術細項（Voicing 平衡 · 奏法時值 · 雙手齊整 · 踏板乾淨度）</h3>
        <span class="ex-mode-hint">非 MIDI 輸入項目會自動優雅降級並重分配權重，絕不亂扣分</span>
      </div>
      <div class="ex-tech-grid" id="exTechGrid"></div>
    `;
    overviewEl.insertAdjacentElement('afterend', techPanel);

    bar.querySelectorAll('.ex-mode-btn').forEach(btn => {
      btn.onclick = () => {
        activeMode = btn.dataset.exmode;
        if (window.Assess && typeof Assess.refreshReportView === 'function') {
          Assess.refreshReportView();
        }
      };
    });

    const tBtn = document.getElementById('exTestBtn');
    if (tBtn) tBtn.onclick = renderUnitTestBox;
    uiInjected = true;
    return true;
  }

  function renderTechGrid(tech, wPitch) {
    const host = document.getElementById('exTechGrid');
    if (!host || !tech) return;

    const cards = [
      { key: 'voicing', icon: '⚖️', name: '左右手聲部平衡 (Voicing)', data: tech.voicing },
      { key: 'articulation', icon: '🎼', name: '奏法與時值保持 (Articulation)', data: tech.articulation },
      { key: 'handSync', icon: '🤝', name: '雙手與和弦齊整 (Hand Sync)', data: tech.handSync },
      { key: 'pedal', icon: '🦶', name: '踏板乾淨度 (Pedal CC64)', data: tech.pedal }
    ];

    host.innerHTML = cards.map(c => {
      const d = c.data || {};
      const avail = !!d.available;
      const col = avail ? scoreColor100(d.score) : '#94a3b8';
      return `
        <div class="ex-tech-card ${avail ? '' : 'na'}">
          <div class="ex-tech-top">
            <span class="ex-tech-name">${c.icon} ${esc(c.name)}</span>
            <span class="ex-tech-val" style="color:${col}">${avail ? d.score : '—'}</span>
          </div>
          <div class="ex-tech-bar"><i style="width:${avail ? clamp(d.score, 0, 100) : 0}%;background:${col}"></i></div>
          <span class="ex-tech-badge ${esc(d.badgeCls || 'na')}">${esc(d.badge || '未偵測')}</span>
          <div class="ex-tech-desc">${esc(d.summary || '')}</div>
        </div>
      `;
    }).join('');
  }

  function onRenderReport(rep, payload, helpers) {
    if (!rep) return;
    if (!rep.exam && payload) enrichReport(rep, payload);
    if (!ensureReportUI()) return;

    const ex = rep.exam;
    if (!ex) return;

    // 同步三模式按鈕高亮
    const btns = document.getElementById('exModeBtns');
    if (btns) {
      btns.querySelectorAll('.ex-mode-btn').forEach(b => b.classList.toggle('on', b.dataset.exmode === activeMode));
    }

    // 渲染四大鋼琴技術卡片
    renderTechGrid(ex.tech, ex.weightedPitch);

    const scoreNumEl = document.getElementById('asScoreNum');
    const scoreMaxEl = document.querySelector('#asReportContent .as-score-max');
    const gradeEl = document.getElementById('asScoreGrade');
    const capEl = document.getElementById('exCapBanner');
    const cardsHost = document.getElementById('asDimCards');
    const radarCanvas = document.getElementById('asRadarCanvas');

    if (activeMode === 'daily') {
      if (scoreMaxEl) scoreMaxEl.textContent = '/ 100';
      if (capEl) capEl.hidden = true;
      return; // 保留 Assess 原生 5 維渲染完全不變！
    }

    if (activeMode === 'abrsm') {
      const ab = ex.abrsm;
      const p = ab.pillars;
      const wp = ex.weightedPitch;
      const m = rep.metrics || {};
      if (scoreNumEl) {
        scoreNumEl.textContent = String(ab.score);
        scoreNumEl.style.color = scoreColor30(ab.score);
      }
      if (scoreMaxEl) scoreMaxEl.textContent = '/ 30';
      if (gradeEl) {
        gradeEl.className = 'as-grade-badge ' + ab.band.cls;
        gradeEl.innerHTML = `<span>${esc(ab.band.code)}</span><small>${esc(ab.band.tag)}</small>`;
      }
      if (capEl) {
        if (ab.caps.length) {
          capEl.hidden = false;
          capEl.className = 'ex-cap-banner' + (ab.caps.some(c => c.severe) ? ' severe' : '');
          capEl.innerHTML = `<b>⚠️ ABRSM 短板封頂觸發（未封頂理論分 ${ab.raw30} / 30 → 實得 ${ab.score} / 30）：</b><br>` +
            ab.caps.map(c => `• ${esc(c.reason)}`).join('<br>');
        } else {
          capEl.hidden = true;
        }
      }

      const dimSpecs = [
        {
          name: 'Pitch・音高準確度（主次加權）',
          val: p.pitch,
          sub: `右手主旋律、重拍與樂句結尾錯音權重較高；區分順流小錯與停頓重彈。`,
          pills: [
            { t: `主旋律錯 ${wp.melodyErrors}`, c: wp.melodyErrors ? 'err' : 'ok' },
            { t: `結尾錯 ${wp.endingErrors}`, c: wp.endingErrors ? 'err' : '' },
            { t: `重彈卡住 ${wp.blockingErrors}`, c: wp.blockingErrors ? 'warn' : '' }
          ]
        },
        {
          name: 'Time・節奏穩定與演奏速度',
          val: p.time,
          sub: `Rubato 彈性寬容兼核對原譜速度（目前 ${Math.round((rep.speed || 1) * 100)}% 速度）。`,
          pills: [
            { t: `速度 ${Math.round((rep.speed || 1) * 100)}%`, c: (rep.speed || 1) < 0.8 ? 'err' : 'ok' },
            { t: `搶/拖拍 ${(m.rushCount || 0) + (m.dragCount || 0)}`, c: ((m.rushCount || 0) + (m.dragCount || 0)) ? 'warn' : '' },
            { t: `Rubato ${m.rubatoCount || 0}`, c: 'info' }
          ]
        },
        {
          name: 'Tone・音色動態、平衡與踏板',
          val: p.tone,
          sub: `綜合強弱層次、左右手 Voicing 平衡與踏板乾淨度（非 MIDI 自動重分配權重）。`,
          pills: [
            { t: `動態 ${rep.dims.dynamics}`, c: '' },
            { t: ex.tech.voicing.available ? `平衡 ${ex.tech.voicing.score}` : '平衡：待 MIDI', c: ex.tech.voicing.available ? ex.tech.voicing.badgeCls : '' },
            { t: ex.tech.pedal.available ? `踏板 ${ex.tech.pedal.score}` : '踏板：待 MIDI', c: ex.tech.pedal.available ? ex.tech.pedal.badgeCls : '' }
          ]
        },
        {
          name: 'Shape・樂句弧線與奏法時值',
          val: p.shape,
          sub: `評估長音時值保持、跳音彈性、連線連貫與樂句強弱走向。`,
          pills: [
            { t: ex.tech.articulation.available ? `奏法 ${ex.tech.articulation.score}` : '奏法：待放鍵數據', c: ex.tech.articulation.available ? ex.tech.articulation.badgeCls : '' },
            { t: `動態跨度 ${m.dynRange || 0}`, c: '' }
          ]
        },
        {
          name: 'Performance・完整性與舞台掌控',
          val: p.performance,
          sub: `涵蓋全曲覆蓋度、連貫度、停斷次數與雙手合奏齊整度。`,
          pills: [
            { t: `停頓 ${m.stallCount || 0}`, c: (m.stallCount || 0) ? 'warn' : 'ok' },
            { t: `覆蓋 ${m.barCoveragePct ?? 100}%`, c: '' },
            { t: ex.tech.handSync.available ? `齊整 ${ex.tech.handSync.score}` : '單音段', c: '' }
          ]
        }
      ];

      if (cardsHost) {
        cardsHost.innerHTML = dimSpecs.map(ds => {
          const col = scoreColor100(ds.val);
          return `
            <div class="as-dim-card">
              <div class="as-dim-top">
                <span class="as-dim-name">${esc(ds.name)}</span>
                <span class="as-dim-val" style="color:${col}">${Math.round(ds.val)}</span>
              </div>
              <div class="as-dim-bar"><i style="width:${clamp(ds.val, 0, 100)}%;background:${col}"></i></div>
              <div class="as-dim-sub">${esc(ds.sub)}</div>
              <div class="as-dim-pills">${ds.pills.map(pl => `<span class="as-pill ${pl.c}">${esc(pl.t)}</span>`).join('')}</div>
            </div>
          `;
        }).join('');
      }

      if (helpers && helpers.drawRadar && radarCanvas) {
        setTimeout(() => helpers.drawRadar(radarCanvas, [
          { label: 'Pitch 音高', val: p.pitch },
          { label: 'Time 速度節奏', val: p.time },
          { label: 'Tone 音色平衡', val: p.tone },
          { label: 'Shape 樂句奏法', val: p.shape },
          { label: 'Perf 舞台掌控', val: p.performance }
        ]), 25);
      }
      return;
    }

    if (activeMode === 'comp') {
      const cp = ex.comp;
      const p = cp.pillars;
      const wp = ex.weightedPitch;
      if (scoreNumEl) {
        scoreNumEl.textContent = String(cp.score);
        scoreNumEl.style.color = scoreColor100(cp.score);
      }
      if (scoreMaxEl) scoreMaxEl.textContent = '/ 100';
      if (gradeEl) {
        gradeEl.className = 'as-grade-badge ' + cp.band.cls;
        gradeEl.innerHTML = `<span>${esc(cp.band.code)}</span><small>${esc(cp.band.tag)}</small>`;
      }
      if (capEl) {
        if (cp.caps.length) {
          capEl.hidden = false;
          capEl.className = 'ex-cap-banner';
          capEl.innerHTML = `<b>🏆 比賽評判備註（技術 40%：${cp.techScore} 分 ｜ 音樂詮釋 60%：${cp.artistryScore} 分）：</b><br>` +
            cp.caps.map(c => `• ${esc(c.reason)}`).join('<br>');
        } else {
          capEl.hidden = false;
          capEl.className = 'ex-cap-banner';
          capEl.innerHTML = `<b>🏆 比賽權重構成：</b>技術基本功（40%）= <b>${cp.techScore} 分</b>　｜　音樂詮釋與感染力（60%）= <b>${cp.artistryScore} 分</b>（90+ 金獎必須靠歌唱性、強弱張力與流暢表現拉分）。`;
        }
      }

      const dimSpecs = [
        {
          name: '技術基本功（佔總分 40%）',
          val: p.technique,
          sub: `主次加權音準、節奏精準度、原速達標與雙手落鍵齊整度。`,
          pills: [
            { t: `加權音準 ${wp.score}`, c: wp.score >= 85 ? 'ok' : 'warn' },
            { t: `節奏 ${rep.dims.rhythm}`, c: '' },
            { t: ex.tech.handSync.available ? `齊整 ±${ex.tech.handSync.medSpreadMs}ms` : '單音段', c: '' }
          ]
        },
        {
          name: '音樂詮釋總評（佔總分 60%）',
          val: p.musicality,
          sub: `純零錯音只係入場券（~80 分）；衝 90+ 靠右手歌唱線條、動態起伏與樂句呼吸。`,
          pills: [
            { t: `動態 ${rep.dims.dynamics}`, c: rep.dims.dynamics >= 82 ? 'ok' : 'warn' },
            { t: `流暢 ${rep.dims.fluency}`, c: '' }
          ]
        },
        {
          name: '右手歌唱性與聲部層次',
          val: p.voicing,
          sub: ex.tech.voicing.available ? ex.tech.voicing.summary : '以整體動態表現估計；接駁電鋼琴 MIDI 可實測左右手力度差。',
          pills: [{ t: ex.tech.voicing.badge, c: ex.tech.voicing.badgeCls }]
        },
        {
          name: '樂句呼吸與奏法雕琢',
          val: p.phrasing,
          sub: ex.tech.articulation.available ? ex.tech.articulation.summary : '由動態起伏與 Rubato 自然度綜合評估。',
          pills: [{ t: ex.tech.articulation.badge, c: ex.tech.articulation.badgeCls }]
        },
        {
          name: '舞台流暢與踏板音色',
          val: p.stage,
          sub: `比賽最忌停斷重彈與換和弦踏板疊濁。`,
          pills: [
            { t: `連貫 ${rep.metrics.continuityPct ?? 100}%`, c: 'ok' },
            { t: ex.tech.pedal.available ? ex.tech.pedal.badge : '踏板：待 MIDI', c: ex.tech.pedal.badgeCls }
          ]
        }
      ];

      if (cardsHost) {
        cardsHost.innerHTML = dimSpecs.map(ds => {
          const col = scoreColor100(ds.val);
          return `
            <div class="as-dim-card">
              <div class="as-dim-top">
                <span class="as-dim-name">${esc(ds.name)}</span>
                <span class="as-dim-val" style="color:${col}">${Math.round(ds.val)}</span>
              </div>
              <div class="as-dim-bar"><i style="width:${clamp(ds.val, 0, 100)}%;background:${col}"></i></div>
              <div class="as-dim-sub">${esc(ds.sub)}</div>
              <div class="as-dim-pills">${ds.pills.map(pl => `<span class="as-pill ${pl.c}">${esc(pl.t)}</span>`).join('')}</div>
            </div>
          `;
        }).join('');
      }

      if (helpers && helpers.drawRadar && radarCanvas) {
        setTimeout(() => helpers.drawRadar(radarCanvas, [
          { label: '技術 40%', val: p.technique },
          { label: '詮釋 60%', val: p.musicality },
          { label: '歌唱平衡', val: p.voicing },
          { label: '樂句奏法', val: p.phrasing },
          { label: '舞台流暢', val: p.stage }
        ]), 25);
      }
    }
  }

  /* ==================== 6. 自動化單元測試（驗證 4 大必測情境） ==================== */
  function buildMockPayload(opts) {
    const bpm = 100;
    const speed = opts.speed || 1.0;
    const spqMs = (60 / (bpm * speed)) * 1000;
    const targets = [];
    const events = [];
    const chords = [];
    const bars = 8;

    for (let b = 0; b < bars; b++) {
      chords[b] = [{ step: 0, root: (b * 5) % 12, suf: '', bass: (b * 5) % 12 }];
      for (let k = 0; k < 4; k++) {
        const q = b * 4 + k;
        const rhId = `rh_${b}_${k}`;
        const lhId = `lh_${b}_${k}`;
        const rhP = 64 + ((b + k) % 7);
        const lhP = 48 + (b % 4);
        targets.push({ id: rhId, pitch: rhP, hand: 'RH', q, e: q + 1, bar: b, vel: 85 });
        targets.push({ id: lhId, pitch: lhP, hand: 'LH', q, e: q + 1, bar: b, vel: 62 });

        const baseT = 1000 + q * spqMs;
        const rhVel = opts.rhVelFn ? opts.rhVelFn(b, k) : (0.62 + (b % 4) * 0.06);
        const lhVel = opts.lhVelFn ? opts.lhVelFn(b, k) : (0.45 + (b % 4) * 0.03);
        const heldMs = opts.heldRatio ? spqMs * opts.heldRatio : spqMs * 0.90;
        const src = opts.sourceType || 'midi';

        events.push({ t: baseT, tOff: baseT + heldMs, heldMs, mode: 'tempo', bar: b, q, hand: 'RH', target: rhP, targetId: rhId, expectedVel: 85, played: rhP, dtMs: 5, vel: rhVel, ok: true, source: src });
        events.push({ t: baseT + (opts.lhLagMs || 8), tOff: baseT + heldMs, heldMs, mode: 'tempo', bar: b, q, hand: 'LH', target: lhP, targetId: lhId, expectedVel: 62, played: lhP, dtMs: 8, vel: lhVel, ok: true, source: src });
      }
    }

    return {
      source: 'practice',
      completed: true,
      title: opts.title || '自檢測試曲',
      mode: 'tempo',
      hand: 'both',
      speed,
      range: [1, bars],
      bpm,
      B: 4,
      totalBars: bars,
      chords,
      pedalEvents: opts.pedalEvents || [],
      targets,
      events,
      ts: Date.now()
    };
  }

  function runUnitTests() {
    if (!window.Assess || typeof Assess.evaluatePerformance !== 'function') {
      return [{ name: 'Assess 引擎載入', passed: false, detail: '找不到 Assess.evaluatePerformance' }];
    }

    const results = [];

    // 測試 1：50% 慢速全對必受考級速度封頂（≤ 19，絕不可能 Merit / Distinction）
    const p1 = buildMockPayload({ speed: 0.50 });
    const r1 = Assess.evaluatePerformance(p1, 'standard');
    const ok1 = r1.dims.pitch === 100 && r1.exam.abrsm.score <= 19 && r1.exam.abrsm.caps.length >= 1;
    results.push({
      name: '① 50% 慢速全對 → 考級速度封頂',
      passed: ok1,
      detail: `日常 ${r1.total}/100 · ABRSM ${r1.exam.abrsm.score}/30（${r1.exam.abrsm.band.code}，封頂原因：${r1.exam.abrsm.caps[0]?.reason.slice(0, 26) || '無'}…）`
    });

    // 測試 2：左手伴奏明顯重過右手旋律 → Voicing 必須扣分並標記「左手過重」
    const p2 = buildMockPayload({ speed: 1.0, rhVelFn: () => 0.45, lhVelFn: () => 0.78 });
    const r2 = Assess.evaluatePerformance(p2, 'standard');
    const v2 = r2.exam.tech.voicing;
    const ok2 = v2.available && v2.diff < -20 && v2.score < 50 && /左手過重/.test(v2.badge);
    results.push({
      name: '② 左手過重 → Voicing 聲部平衡扣分',
      passed: ok2,
      detail: `右手 ${v2.rhAvg} vs 左手 ${v2.lhAvg}（差 ${v2.diff}）→ Voicing ${v2.score} 分（${v2.badge}）`
    });

    // 測試 3：CC64 延音踏板由頭踩到尾跨越 7 次換和弦唔鬆 → 偵測疊濁小節並扣分
    const p3 = buildMockPayload({
      speed: 1.0,
      pedalEvents: [
        { t: 1000, q: 0.2, bar: 0, val: 127, down: true },
        { t: 20000, q: 31.5, bar: 7, val: 0, down: false }
      ]
    });
    const r3 = Assess.evaluatePerformance(p3, 'standard');
    const ped3 = r3.exam.tech.pedal;
    const ok3 = ped3.available && ped3.blurredBars.length >= 6 && ped3.score < 35;
    results.push({
      name: '③ 跨和弦唔鬆踏板 → CC64 疊濁偵測',
      passed: ok3,
      detail: `偵測到 ${ped3.blurredBars.length} 個小節疊濁（m${ped3.blurredBars.slice(0, 4).join(',')}…）→ 踏板分 ${ped3.score}`
    });

    // 測試 4：原速高表現力 MIDI（乾淨換踏板＋右手突出）vs 鍵盤無力度優雅降級，驗證三模式數值正確
    const cleanPeds = [];
    for (let b = 0; b < 8; b++) {
      cleanPeds.push({ t: 1000 + b * 2400 + 60, q: b * 4 + 0.1, bar: b, val: 127, down: true });
      cleanPeds.push({ t: 1000 + (b + 1) * 2400 - 80, q: (b + 1) * 4 - 0.15, bar: b, val: 0, down: false });
    }
    const p4 = buildMockPayload({
      speed: 1.0,
      rhVelFn: (b, k) => 0.65 + (b % 4) * 0.08 + (k === 0 ? 0.05 : 0),
      lhVelFn: (b) => 0.45 + (b % 4) * 0.05,
      pedalEvents: cleanPeds
    });
    const r4 = Assess.evaluatePerformance(p4, 'standard');
    const p4Flat = buildMockPayload({ speed: 1.0, sourceType: 'kb', rhVelFn: () => 0.8, lhVelFn: () => 0.8, pedalEvents: [] });
    const r4Flat = Assess.evaluatePerformance(p4Flat, 'standard');
    const ok4 = r4.total >= 90 && r4.exam.abrsm.score >= 27 && r4.exam.comp.score >= 90
      && !r4Flat.exam.tech.voicing.available && !r4Flat.exam.tech.pedal.available
      && r4Flat.exam.abrsm.score >= 24 && r4Flat.exam.comp.score <= 88;
    results.push({
      name: '④ 三模式高分一致 ＋ 非 MIDI 優雅降級',
      passed: ok4,
      detail: `MIDI 演奏：日常 ${r4.total} / ABRSM ${r4.exam.abrsm.score}/30 (${r4.exam.abrsm.band.code}) / 比賽 ${r4.exam.comp.score} (${r4.exam.comp.band.code})；鍵盤無力度降級：ABRSM ${r4Flat.exam.abrsm.score}/30 · 比賽 ${r4Flat.exam.comp.score}`
    });

    return results;
  }

  function renderUnitTestBox() {
    const box = document.getElementById('exTestBox');
    if (!box) return;
    const rows = runUnitTests();
    const allOk = rows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v38 考級／比賽三模式評分引擎自檢：${allOk ? '<span class="ex-ok">4 / 4 全部通過 ✓</span>' : '<span class="ex-err">發現異常</span>'}</b>
        <button type="button" class="as-btn sm" id="exTestClose">收起</button>
      </div>
      <table class="ex-test-tbl">
        <thead><tr><th>測試項目</th><th>結果</th><th>驗證數值</th></tr></thead>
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
    const cls = document.getElementById('exTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  return {
    MODES,
    getMode,
    setMode,
    enrichReport,
    onRenderReport,
    computeWeightedPitch,
    computeVoicingMetric,
    computeArticulationMetric,
    computeHandSyncMetric,
    computePedalMetric,
    scoreABRSM,
    scoreCompetition,
    runUnitTests
  };
})();
