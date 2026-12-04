/* ==================== v42 個人長期鋼琴技能檔案 ＋ 考級／比賽倒數衝刺日程 ＋ 一 Take 過驗收 (js/coach_profile.js) ====================
   獨立外掛模組，整合入「🎓 AI 鋼琴教練」與「📊 練琴報告」，完整保留 v41 全部功能：
   1. 🧬 個人跨曲鋼琴技能檔案（Long-Term Pianist Profile）：
      - 自動彙整 localStorage 內所有歌曲評測紀錄（os.assess.history.v1）與教練專項特訓紀錄（os.coach.drills.v1）
      - 6 大長期技能維度雷達圖：音準穩定、節奏均勻、Voicing 平衡、奏法時值、踏板控制、舞台連貫
      - 自動識別「🌟 最強優勢」同「🔍 最常重複出現嘅個人盲點」（例：「最近 5 首歌有 4 首出現左手偏重」），盲點附一鍵直達對應特訓掣
      - 支援一鍵匯出／匯入 .json 跨機完整備份（歷史評測＋特訓＋衝刺日程＋今日課表）
   2. 📅 考級／比賽倒數衝刺日程生成器：
      - 輸入目標日期（支援 14 天／30 天快捷設定）與目標模式（ABRSM Distinction / Merit、比賽金獎 / 銀獎）
      - 自動分四期規劃每日練琴計畫：築基分手期 → 專項補短板期 → 原速連貫期 → 模擬考場一 Take 過驗收期
      - 支援每日打卡打剔、自動計算距離達標進度百分比，點擊當日按鈕直達對應練琴模組
   3. 🎭 模擬考場／舞台「一 Take 過」驗收模式：
      - 一鍵啟動嚴格原速（100%）、關閉逐音等待與中途提示音、只俾一次過彈完整首曲
      - 完場自動切換至指定考級／比賽評分制、打開練琴報告並自動匯出正式 A4 評分紙 PDF（同步幫當日衝刺打卡！）
   ================================================================================================================================= */
window.CoachProfile = (() => {
  const DRILL_LOG_KEY = 'os.coach.drills.v1';
  const SPRINT_KEY = 'os.coach.sprints.v1';
  const HIST_KEY = 'os.assess.history.v1';
  const PLAN_KEY = 'os.coach.plan.v1';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const GOALS = {
    abrsm_distinction: { id: 'abrsm_distinction', label: '🎓 ABRSM Distinction 優異 (27–30/30)', mode: 'abrsm', targetScore: '27+/30' },
    abrsm_merit:       { id: 'abrsm_merit',       label: '🎓 ABRSM Merit 良好 (24–26/30)',       mode: 'abrsm', targetScore: '24+/30' },
    comp_gold:         { id: 'comp_gold',         label: '🏆 鋼琴比賽金獎演奏級 (90+ 分)',         mode: 'comp',  targetScore: '90+/100' },
    comp_silver:       { id: 'comp_silver',       label: '🥈 鋼琴比賽銀獎優秀 (85+ 分)',           mode: 'comp',  targetScore: '85+/100' }
  };

  const st = {
    uiBuilt: false,
    profileCache: null
  };

  const $cp = id => document.getElementById(id);

  function todayIso(offsetDays = 0) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function addDaysIso(baseIso, delta) {
    const parts = String(baseIso || todayIso()).split('-').map(Number);
    const d = new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1, 12, 0, 0);
    d.setDate(d.getDate() + delta);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function diffDaysIso(fromIso, toIso) {
    const parse = s => {
      const p = String(s || todayIso()).split('-').map(Number);
      return new Date(p[0] || 2026, (p[1] || 1) - 1, p[2] || 1, 12, 0, 0).getTime();
    };
    return Math.round((parse(toIso) - parse(fromIso)) / 86400000);
  }

  function scoreColor(v) {
    if (v >= 88) return '#34d399';
    if (v >= 75) return '#38bdf8';
    if (v >= 62) return '#facc15';
    if (v >= 48) return '#fb923c';
    return '#f87171';
  }

  /* ==================== 1. 本地儲存讀寫（v69 IndexedDB 大容量儲存＋自動遷移） ==================== */
  function loadDrillLog() {
    try {
      const arr = window.AppStorage
        ? AppStorage.getSync(DRILL_LOG_KEY, [])
        : JSON.parse(localStorage.getItem(DRILL_LOG_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveDrillLog(arr) {
    const trimmed = (arr || []).slice(-1000);
    if (window.AppStorage) {
      AppStorage.set(DRILL_LOG_KEY, trimmed, { fallbackTransform: a => a.slice(-250) }).catch(() => {});
      return;
    }
    try { localStorage.setItem(DRILL_LOG_KEY, JSON.stringify(trimmed.slice(-300))); } catch (e) {}
  }

  function recordDrillResult(rec) {
    if (!rec || !rec.drillId) return;
    const arr = loadDrillLog();
    arr.push({
      id: 'dr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      drillId: rec.drillId,
      songTitle: rec.songTitle || ((typeof S !== 'undefined' && S && S.title) || '未命名'),
      passed: !!rec.passed,
      score: typeof rec.score === 'number' ? Math.round(rec.score) : (rec.passed ? 90 : 68),
      ts: rec.ts || Date.now()
    });
    saveDrillLog(arr);
  }

  function loadSprints() {
    try {
      const obj = window.AppStorage
        ? AppStorage.getSync(SPRINT_KEY, {})
        : JSON.parse(localStorage.getItem(SPRINT_KEY) || '{}');
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (e) { return {}; }
  }

  function saveSprints(obj) {
    if (window.AppStorage) {
      AppStorage.set(SPRINT_KEY, obj || {}).catch(() => {});
      return;
    }
    try { localStorage.setItem(SPRINT_KEY, JSON.stringify(obj || {})); } catch (e) {}
  }

  /* ==================== 2. 個人跨曲 6 維技能檔案分析（純函數，可單測） ==================== */
  function computeLongTermProfile(history, drillLog) {
    const hist = Array.isArray(history) ? history : [];
    const drills = Array.isArray(drillLog) ? drillLog : [];

    // 按歌曲分組（最近 8 首不同曲目作跨曲盲點統計）
    const bySong = new Map();
    for (const h of hist) {
      const t = h.title || '未命名';
      if (!bySong.has(t)) bySong.set(t, []);
      bySong.get(t).push(h);
    }
    const recentSongs = [...bySong.entries()]
      .map(([title, list]) => {
        list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        return { title, latest: list[list.length - 1], list };
      })
      .sort((a, b) => (b.latest.ts || 0) - (a.latest.ts || 0));

    // 6 大長期維度累計桶
    const bPitch = [], bRhythm = [], bVoicing = [], bArtic = [], bPedal = [], bStage = [];

    for (const h of hist) {
      const d = h.dims || {};
      if (typeof d.pitch === 'number') bPitch.push(d.pitch);
      if (typeof d.rhythm === 'number') bRhythm.push(d.rhythm);
      if (typeof d.fluency === 'number' && typeof d.completeness === 'number') {
        bStage.push(d.fluency * 0.55 + d.completeness * 0.45);
      } else if (typeof d.fluency === 'number') {
        bStage.push(d.fluency);
      }

      const tech = h.tech || (h.exam && h.exam.tech) || null;
      const arch = h.arch || h.musicalArch || null;
      if (tech && tech.voicing != null && typeof tech.voicing === 'number') bVoicing.push(tech.voicing);
      else if (tech && tech.voicing && tech.voicing.available) bVoicing.push(tech.voicing.score);
      else if (typeof d.dynamics === 'number') bVoicing.push(d.dynamics);

      if (tech && tech.articulation != null && typeof tech.articulation === 'number') bArtic.push(tech.articulation);
      else if (tech && tech.articulation && tech.articulation.available) bArtic.push(tech.articulation.score);

      if (tech && tech.pedal != null && typeof tech.pedal === 'number') bPedal.push(tech.pedal);
      else if (tech && tech.pedal && tech.pedal.available) bPedal.push(tech.pedal.score);

      if (arch && typeof arch.evenness === 'number') bRhythm.push(arch.evenness);
      else if (arch && arch.evenness && arch.evenness.available) bRhythm.push(arch.evenness.score);
    }

    // 亦融合 v41 五大專項特訓表現（權重柔和融入，反映訓練進步）
    for (const dr of drills) {
      if (typeof dr.score !== 'number') continue;
      if (dr.drillId === 'voicing') bVoicing.push(dr.score);
      else if (dr.drillId === 'rhythm') bRhythm.push(dr.score);
      else if (dr.drillId === 'sync') bStage.push(dr.score);
      else if (dr.drillId === 'pedal') bPedal.push(dr.score);
      else if (dr.drillId === 'arch') bArtic.push(dr.score);
    }

    const avgOrNull = arr => arr.length ? Math.round(clamp(mean(arr), 0, 100)) : null;
    const dims6 = [
      { key: 'pitch',   label: '音準穩定',   val: avgOrNull(bPitch),   drillId: null },
      { key: 'rhythm',  label: '節奏均勻',   val: avgOrNull(bRhythm),  drillId: 'rhythm' },
      { key: 'voicing', label: 'Voicing 平衡', val: avgOrNull(bVoicing), drillId: 'voicing' },
      { key: 'artic',   label: '奏法時值',   val: avgOrNull(bArtic),   drillId: 'arch' },
      { key: 'pedal',   label: '踏板控制',   val: avgOrNull(bPedal),   drillId: 'pedal' },
      { key: 'stage',   label: '舞台連貫',   val: avgOrNull(bStage),   drillId: 'sync' }
    ];

    // 跨曲重複個人盲點偵測（以最近最多 5 首不同歌曲統計發生頻率！）
    const sampleSongs = recentSongs.slice(0, 5);
    const nSongs = sampleSongs.length;
    const blindSpots = [];

    if (nSongs >= 1) {
      const cntLhHeavy = sampleSongs.filter(s => {
        const l = s.latest;
        const v = l.tech ? l.tech.voicing : null;
        const heavy = (l.arch && l.arch.heavyLhCount > 0) || (typeof v === 'number' && v < 72);
        return !!heavy;
      }).length;
      if (cntLhHeavy >= Math.max(1, Math.ceil(nSongs * 0.4))) {
        blindSpots.push({
          key: 'lh_heavy',
          severity: cntLhHeavy / nSongs * 100 + 20,
          drillId: 'voicing',
          text: nSongs >= 2
            ? `最近 ${nSongs} 首歌有 ${cntLhHeavy} 首出現左手伴奏偏重，容易蓋過右手主旋律歌唱性。`
            : `《${sampleSongs[0].title}》出現左手伴奏偏重，建議先用 Voicing 儀表建立「右唱左輕」習慣。`,
          actionLabel: '⚖️ 練 Voicing 平衡'
        });
      }

      const cntPedalMud = sampleSongs.filter(s => {
        const p = s.latest.tech ? s.latest.tech.pedal : null;
        return typeof p === 'number' && p < 75;
      }).length;
      if (cntPedalMud >= Math.max(1, Math.ceil(nSongs * 0.4))) {
        blindSpots.push({
          key: 'pedal_mud',
          severity: cntPedalMud / nSongs * 100 + 18,
          drillId: 'pedal',
          text: nSongs >= 2
            ? `最近 ${nSongs} 首歌有 ${cntPedalMud} 首喺換和弦位未及時鬆踏板，容易出現和聲疊濁。`
            : `《${sampleSongs[0].title}》跨和弦踏板略濁，建議練「切分踏板視覺燈」養成腳隨和弦換氣。`,
          actionLabel: '🦶 練切分踏板'
        });
      }

      const cntStall = sampleSongs.filter(s => {
        const l = s.latest;
        return (l.stalls && l.stalls >= 2) || (l.dims && (l.dims.fluency < 78 || l.dims.completeness < 80));
      }).length;
      if (cntStall >= Math.max(1, Math.ceil(nSongs * 0.4))) {
        blindSpots.push({
          key: 'stalls',
          severity: cntStall / nSongs * 100 + 15,
          drillId: 'chain',
          text: nSongs >= 2
            ? `最近 ${nSongs} 首歌有 ${cntStall} 首中途出現停頓卡頓或重彈，影響整體舞台連貫感。`
            : `《${sampleSongs[0].title}》出現停頓斷氣，建議用「倒推串連＋3 連過關」練穩尾段。`,
          actionLabel: '🧱 去倒推 3 連'
        });
      }

      const cntSlow = sampleSongs.filter(s => (s.latest.speed || 1) < 0.85).length;
      if (cntSlow >= Math.max(1, Math.ceil(nSongs * 0.5))) {
        blindSpots.push({
          key: 'slow_speed',
          severity: cntSlow / nSongs * 100 + 12,
          drillId: 'chain',
          text: nSongs >= 2
            ? `最近 ${nSongs} 首歌有 ${cntSlow} 首停留喺 85% 以下慢練速度，距離考級／比賽原速仲差最後一哩路。`
            : `目前練習速度偏慢（${Math.round((sampleSongs[0].latest.speed || 1) * 100)}%），可用階梯提速穩步衝上 100% 原速。`,
          actionLabel: '🚀 階梯衝原速'
        });
      }

      const cntRhythm = sampleSongs.filter(s => (s.latest.dims && s.latest.dims.rhythm < 78) || (s.latest.arch && typeof s.latest.arch.evenness === 'number' && s.latest.arch.evenness < 76)).length;
      if (cntRhythm >= Math.max(1, Math.ceil(nSongs * 0.4))) {
        blindSpots.push({
          key: 'rhythm_uneven',
          severity: cntRhythm / nSongs * 100 + 14,
          drillId: 'rhythm',
          text: nSongs >= 2
            ? `最近 ${nSongs} 首歌有 ${cntRhythm} 首節奏穩定度或快跑均勻度偏低，建議用附點節奏變體提升手指獨立性。`
            : `節奏均勻度有提升空間，建議針對跑動段落做「長-短／短-長附點變體」三關特訓。`,
          actionLabel: '⚡ 練附點變體'
        });
      }
    }

    blindSpots.sort((a, b) => b.severity - a.severity);

    // 最強優勢（由已有數值嘅 6 維挑出 Top 2）
    const scoredDims = dims6.filter(d => d.val != null).sort((a, b) => b.val - a.val);
    const strengths = scoredDims.slice(0, 2).map(d => ({
      key: d.key,
      label: d.label,
      val: d.val,
      text: d.val >= 86
        ? `【${d.label}】長期平均達 ${d.val} 分，係你最穩健突出嘅演奏強項！`
        : `【${d.label}】目前平均 ${d.val} 分，喺 6 大維度中表現最領先。`
    }));

    // 若無明顯重複盲點但有低分維度，補上一條溫和精進建議
    if (!blindSpots.length && scoredDims.length >= 2) {
      const lowest = scoredDims[scoredDims.length - 1];
      if (lowest.val < 88) {
        blindSpots.push({
          key: lowest.key,
          severity: 100 - lowest.val,
          drillId: lowest.drillId || 'arch',
          text: `【${lowest.label}】平均 ${lowest.val} 分，係目前 6 大維度中最高回報嘅再提升空間。`,
          actionLabel: '🔥 去專項特訓'
        });
      }
    }

    const avgTotal = hist.length ? Math.round(mean(hist.map(h => h.total || 0))) : null;
    return {
      totalRuns: hist.length,
      distinctSongs: recentSongs.length,
      drillCount: drills.length,
      avgTotal,
      dims6,
      strengths,
      blindSpots: blindSpots.slice(0, 3)
    };
  }

  /* ==================== 3. 考級／比賽倒數衝刺日程生成器（四期純函數，可單測） ==================== */
  function generateSprintSchedule(opts) {
    const songTitle = opts.songTitle || '未命名';
    const startDate = opts.todayStr || todayIso(0);
    const targetDate = opts.targetDate || todayIso(14);
    const goalKey = GOALS[opts.goal] ? opts.goal : 'abrsm_distinction';
    const goalInfo = GOALS[goalKey];
    const dailyMin = clamp(Math.round(opts.dailyMin || 30), 10, 90);
    const rawDays = diffDaysIso(startDate, targetDate);
    const totalDays = clamp(rawDays, 4, 60);

    // 四期天數切分：築基分手 (~25%) → 專項補短板 (~30%) → 原速連貫 (~25%) → 模擬考場一 Take 過 (~20%, 至少 2 天)
    const p4Days = Math.max(2, Math.round(totalDays * 0.20));
    const rem123 = Math.max(2, totalDays - p4Days);
    const p1Days = Math.max(1, Math.round(rem123 * 0.30));
    const p2Days = Math.max(1, Math.round(rem123 * 0.38));
    const p3Days = Math.max(0, rem123 - p1Days - p2Days);

    const weaknesses = Array.isArray(opts.weaknesses) && opts.weaknesses.length
      ? opts.weaknesses
      : [{ label: '核心難段', barA: 1, barB: 4, drillId: 'voicing' }];
    const topWeak = weaknesses[0];
    const drillCycle = ['voicing', 'rhythm', 'sync', 'pedal', 'arch'];
    const drillNames = { voicing: 'Voicing 平衡儀表', rhythm: '附點節奏變體三關', sync: '雙手 ±25ms 齊整', pedal: '切分踏板視覺燈', arch: '樂句動態弧線' };

    const days = [];
    for (let i = 0; i < totalDays; i++) {
      const dayNum = i + 1;
      const dateStr = addDaysIso(startDate, i);
      let phase, phaseName, title, desc, actionTool, actionArg;

      if (i < p1Days) {
        phase = 1;
        phaseName = '一期・築基分手期';
        const isFirst = i === 0;
        title = isFirst
          ? `全曲摸底＋慢速分手建立指法（70% 速度）`
          : `難段精拆與聽覺建立（Listen & Echo 75%）`;
        desc = `專注零錯音與正確指法：重點處理「${topWeak.label}」，先單手後合手慢練 ${dailyMin} 分鐘，絕不急於加速。`;
        actionTool = 'echo';
        actionArg = { barA: topWeak.barA || 1, barB: topWeak.barB || 4 };
      } else if (i < p1Days + p2Days) {
        phase = 2;
        phaseName = '二期・專項補短板期';
        const dIdx = (i - p1Days) % drillCycle.length;
        const dId = (i === p1Days && topWeak.drillId && drillNames[topWeak.drillId]) ? topWeak.drillId : drillCycle[dIdx];
        title = `專項破關：${drillNames[dId]} ＋ 倒推 3 連過關`;
        desc = `用 10 分鐘完成「${drillNames[dId]}」實時儀表達標，其餘 ${Math.max(5, dailyMin - 10)} 分鐘做長難段倒推串連 3 連過關（75%→90%）。`;
        actionTool = 'drill';
        actionArg = { drillId: dId, barA: topWeak.barA || 1, barB: topWeak.barB || 4 };
      } else if (i < p1Days + p2Days + p3Days) {
        phase = 3;
        phaseName = '三期・原速連貫期';
        const stepSpd = (i - (p1Days + p2Days)) === 0 ? '90%' : '95%–100%';
        title = `大段落無縫串連與音樂性雕琢（${stepSpd} 原速）`;
        desc = `拉長練習單位至整段／全曲，跟拍練就「出小錯不停拍順流救場」能力，同時拉開副歌高潮與句尾收細對比。`;
        actionTool = 'chain';
        actionArg = { barA: topWeak.barA || 1, barB: topWeak.barB || 8 };
      } else {
        phase = 4;
        phaseName = '四期・模擬考場一 Take 過期';
        const isLast = i === totalDays - 1;
        title = isLast
          ? `🎭 終極模擬考場「一 Take 過」＋ 正式評分紙 PDF 總檢`
          : `🎭 模擬考場一 Take 過壓力測試（100% 原速）`;
        desc = isLast
          ? `上台前最後彩排：嚴格 100% 原速一次過彈完整首曲，匯出正式 ${goalInfo.mode === 'abrsm' ? 'ABRSM 考級' : '比賽評審'}評分紙 PDF，保持放鬆自信！`
          : `嚴格原速不中斷跑完整首曲，對照評分紙檢查封頂項與最後 2 個微瑕疵，絕不臨時大改指法。`;
        actionTool = 'onetake';
        actionArg = { goalMode: goalInfo.mode };
      }

      days.push({
        dayNum,
        dateStr,
        phase,
        phaseName,
        title,
        desc,
        minutes: dailyMin,
        actionTool,
        actionArg,
        done: false
      });
    }

    return {
      songTitle,
      startDate,
      targetDate: addDaysIso(startDate, totalDays - 1),
      requestedTargetDate: targetDate,
      goal: goalKey,
      goalLabel: goalInfo.label,
      goalMode: goalInfo.mode,
      dailyMin,
      totalDays,
      phaseCounts: { p1: p1Days, p2: p2Days, p3: p3Days, p4: p4Days },
      days,
      createdAt: Date.now()
    };
  }

  function calcSprintProgress(sprint) {
    if (!sprint || !Array.isArray(sprint.days) || !sprint.days.length) {
      return { doneDays: 0, totalDays: 0, pct: 0, daysLeft: 0 };
    }
    const doneDays = sprint.days.filter(d => d.done).length;
    const totalDays = sprint.days.length;
    const pct = Math.round((doneDays / totalDays) * 100);
    const daysLeft = Math.max(0, diffDaysIso(todayIso(0), sprint.requestedTargetDate || sprint.targetDate));
    return { doneDays, totalDays, pct, daysLeft };
  }

  /* ==================== 4. 跨機完整 JSON 備份匯出／匯入 ==================== */
  function buildBackupBundle() {
    const safeGet = (k, def) => {
      try {
        if (window.AppStorage) {
          const v = AppStorage.getSync(k, null);
          if (v != null) return v;
        }
        const v = JSON.parse(localStorage.getItem(k) || 'null');
        return v != null ? v : def;
      } catch (e) { return def; }
    };
    return {
      app: 'Music-Editor-Pianist-Profile',
      version: 69,
      exportedAt: new Date().toISOString(),
      history: (window.Assess && Assess.getHistory) ? Assess.getHistory() : safeGet(HIST_KEY, []),
      drills: loadDrillLog(),
      sprints: loadSprints(),
      plans: safeGet(PLAN_KEY, {})
    };
  }

  function mergeBackupBundle(bundle) {
    if (!bundle || typeof bundle !== 'object') throw new Error('檔案格式無效');
    let addedHist = 0, addedDrills = 0, addedSprints = 0;

    if (Array.isArray(bundle.history)) {
      const curH = (window.Assess && Assess.getHistory) ? Assess.getHistory() : [];
      const seen = new Set(curH.map(x => x.id));
      for (const item of bundle.history) {
        if (item && item.id && !seen.has(item.id)) { curH.push(item); seen.add(item.id); addedHist++; }
      }
      curH.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (window.Assess && typeof Assess.saveHistory === 'function') Assess.saveHistory(curH);
      else if (window.AppStorage) AppStorage.set(HIST_KEY, curH.slice(-2000)).catch(() => {});
      else { try { localStorage.setItem(HIST_KEY, JSON.stringify(curH.slice(-300))); } catch (e) {} }
    }

    if (Array.isArray(bundle.drills)) {
      const curD = loadDrillLog();
      const seen = new Set(curD.map(x => x.id));
      for (const item of bundle.drills) {
        if (item && item.id && !seen.has(item.id)) { curD.push(item); seen.add(item.id); addedDrills++; }
      }
      saveDrillLog(curD);
    }

    if (bundle.sprints && typeof bundle.sprints === 'object') {
      const curS = loadSprints();
      for (const [k, v] of Object.entries(bundle.sprints)) {
        if (!curS[k]) { curS[k] = v; addedSprints++; }
      }
      saveSprints(curS);
    }

    if (bundle.plans && typeof bundle.plans === 'object') {
      try {
        const curP = JSON.parse(localStorage.getItem(PLAN_KEY) || '{}');
        localStorage.setItem(PLAN_KEY, JSON.stringify({ ...bundle.plans, ...curP }));
      } catch (e) {}
    }

    return { addedHist, addedDrills, addedSprints };
  }

  function exportBackupJson() {
    const bundle = buildBackupBundle();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pianist-profile-v42-${todayIso(0)}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
  }

  /* ==================== 5. 模擬考場「一 Take 過」啟動與完場回調 ==================== */
  function launchOneTakeExam(goalMode, autoPdf) {
    if (!window.Practice || typeof Practice.startOneTakeExam !== 'function') {
      alert('找不到陪練引擎，請重新整理頁面。');
      return;
    }
    const mode = (goalMode === 'comp') ? 'comp' : 'abrsm';
    if (window.Coach && typeof Coach.close === 'function') Coach.close();
    if (window.Assess && typeof Assess.close === 'function') Assess.close();
    Practice.startOneTakeExam({ goalMode: mode, autoPdf: autoPdf !== false });
  }

  function onOneTakeFinished(rep, oneTakeMeta) {
    if (!rep || !oneTakeMeta) return;
    const mode = oneTakeMeta.goalMode === 'comp' ? 'comp' : 'abrsm';
    if (window.ExamScorer && typeof ExamScorer.setMode === 'function') {
      ExamScorer.setMode(mode);
    }
    // 自動幫今日衝刺日程打卡！
    const sprints = loadSprints();
    const sp = sprints[rep.title];
    if (sp && Array.isArray(sp.days)) {
      const td = todayIso(0);
      const dayItem = sp.days.find(d => d.dateStr === td) || sp.days.find(d => !d.done && d.phase === 4);
      if (dayItem && !dayItem.done) {
        dayItem.done = true;
        saveSprints(sprints);
      }
    }
    if (window.Assess && typeof Assess.refreshReportView === 'function') {
      Assess.refreshReportView();
    }
    if (oneTakeMeta.autoPdf && window.ExamReport && typeof ExamReport.exportMarkSheetPdf === 'function') {
      setTimeout(() => ExamReport.exportMarkSheetPdf(), 550);
    }
  }

  /* ==================== 6. 繪製 6 維長期個人技能雷達圖 ==================== */
  function drawSixAxisRadar(canvas, dims6) {
    if (!canvas || !dims6) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(240, canvas.clientWidth || 286);
    const h = 252;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2, cy = h / 2 + 4, R = Math.min(w, h) * 0.34;
    const N = dims6.length;
    const pt = (idx, ratio) => {
      const ang = -Math.PI / 2 + (idx * 2 * Math.PI) / N;
      return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
    };

    for (let ring = 1; ring <= 5; ring++) {
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const [x, y] = pt(i, ring / 5);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = ring % 2 === 0 ? 'rgba(45,212,191,0.03)' : 'rgba(255,255,255,0.015)';
      ctx.fill();
      ctx.strokeStyle = ring === 5 ? 'rgba(94,234,212,0.32)' : 'rgba(148,163,184,0.16)';
      ctx.lineWidth = ring === 5 ? 1.2 : 1;
      ctx.stroke();
    }
    for (let i = 0; i < N; i++) {
      const [x, y] = pt(i, 1);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y);
      ctx.strokeStyle = 'rgba(148,163,184,0.18)'; ctx.stroke();
    }

    const hasAny = dims6.some(d => d.val != null);
    if (hasAny) {
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, R);
      grad.addColorStop(0, 'rgba(99,102,241,0.44)');
      grad.addColorStop(1, 'rgba(20,184,166,0.22)');
      ctx.beginPath();
      dims6.forEach((d, i) => {
        const r = d.val != null ? clamp(d.val, 8, 100) / 100 : 0.35;
        const [x, y] = pt(i, r);
        i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = grad; ctx.fill();
      ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 2.2; ctx.stroke();
    }

    dims6.forEach((d, i) => {
      if (d.val != null) {
        const [vx, vy] = pt(i, clamp(d.val, 8, 100) / 100);
        ctx.beginPath(); ctx.arc(vx, vy, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = scoreColor(d.val); ctx.fill();
        ctx.strokeStyle = '#08101a'; ctx.lineWidth = 1.5; ctx.stroke();
      }
      const [lx, ly] = pt(i, 1.28);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#dbe7f0';
      ctx.font = '600 11px "PingFang HK","Microsoft JhengHei",sans-serif';
      ctx.fillText(d.label, lx, ly - 6);
      ctx.fillStyle = d.val != null ? scoreColor(d.val) : '#64748b';
      ctx.font = '700 11.5px sans-serif';
      ctx.fillText(d.val != null ? String(d.val) : '—', lx, ly + 8);
    });
  }

  /* ==================== 7. UI 渲染（「🧬 檔案 & 考前衝刺」分頁 ＋ Assess 進步曲線橫幅） ==================== */
  function ensureUI() {
    const pane = $cp('coTabProfile');
    if (!pane) return false;
    if (st.uiBuilt) return true;
    st.uiBuilt = true;

    pane.innerHTML = `
      <!-- 區塊 A：🎭 模擬考場／舞台「一 Take 過」驗收模式 -->
      <div class="cp-onetake-card">
        <div class="cp-sec-head" style="margin-bottom:4px">
          <h3>🎭 模擬考場／舞台「一 Take 過」驗收模式</h3>
          <span class="cp-sec-sub">嚴格 100% 原速 · 關閉逐音等待與中途提示音 · 一次過彈完整首曲直接出評分紙 PDF</span>
        </div>
        <div class="cp-onetake-row">
          <label>驗收標準
            <select id="cpOneTakeGoal">
              <option value="abrsm">🎓 ABRSM 考級官模擬（30 分制・含短板封頂）</option>
              <option value="comp">🏆 鋼琴比賽評審模擬（技術 40%＋詮釋 60%）</option>
            </select>
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="cpOneTakeAutoPdf" checked> 完場自動匯出正式評分紙 PDF
          </label>
          <span style="flex:1"></span>
          <button type="button" class="co-btn" id="cpOneTakeStartBtn">🎭 啟動一 Take 過考場驗收</button>
        </div>
      </div>

      <!-- 區塊 B：🧬 個人跨曲鋼琴技能檔案 -->
      <div class="cp-section">
        <div class="cp-sec-head">
          <div>
            <h3>🧬 個人跨曲鋼琴技能成長檔案（6 大維度長期畫像）</h3>
            <span class="cp-sec-sub">自動綜合你彈過所有歌曲嘅評測與特訓紀錄，找出長期強項與跨曲重複盲點</span>
          </div>
          <div style="display:flex;gap:7px;flex-wrap:wrap">
            <button type="button" class="co-btn sm" id="cpExportJsonBtn">⬇ 匯出檔案備份 JSON</button>
            <label class="co-btn sm" style="cursor:pointer">⬆ 匯入備份 JSON<input type="file" id="cpImportJsonInput" accept=".json" hidden></label>
            <button type="button" class="co-btn sm" id="cpTestBtn">🧪 檔案與日程自檢</button>
          </div>
        </div>

        <div class="cp-profile-grid">
          <div class="cp-radar-card">
            <canvas class="cp-radar-canvas" id="cpRadarCanvas"></canvas>
            <div class="cp-stats-bar" id="cpStatsBar"></div>
          </div>
          <div class="cp-insights">
            <div class="cp-insight-box strength">
              <h4>🌟 你的長期最強優勢</h4>
              <div class="cp-insight-list" id="cpStrengthList"></div>
            </div>
            <div class="cp-insight-box blindspot">
              <h4>🔍 最常重複出現嘅個人盲點（點擊直達對症特訓）</h4>
              <div class="cp-insight-list" id="cpBlindSpotList"></div>
            </div>
          </div>
        </div>
        <div class="cp-test-box" id="cpTestBox" hidden></div>
      </div>

      <!-- 區塊 C：📅 考級／比賽倒數衝刺日程生成器 -->
      <div class="cp-section">
        <div class="cp-sec-head">
          <div>
            <h3>📅 考級／比賽倒數衝刺日程生成器（四期科學排程）</h3>
            <span class="cp-sec-sub">築基分手期 → 專項補短板期 → 原速連貫期 → 模擬考場一 Take 過驗收期 · 每日打卡推進達標進度</span>
          </div>
        </div>

        <div class="cp-sprint-controls">
          <label>目標日期 <input type="date" id="cpSprintDate"></label>
          <button type="button" class="co-btn sm" id="cpSprintPreset14">14 天衝刺</button>
          <button type="button" class="co-btn sm" id="cpSprintPreset30">30 天衝刺</button>
          <label>目標等級
            <select id="cpSprintGoal">
              ${Object.values(GOALS).map(g => `<option value="${g.id}">${esc(g.label)}</option>`).join('')}
            </select>
          </label>
          <label>每日時間
            <select id="cpSprintMin">
              <option value="15">15 分鐘</option>
              <option value="30" selected>30 分鐘</option>
              <option value="45">45 分鐘</option>
            </select>
          </label>
          <button type="button" class="co-btn primary sm" id="cpSprintGenBtn">📅 生成 / 更新衝刺日程</button>
        </div>

        <div class="cp-sprint-meta" id="cpSprintMeta"></div>
        <div class="co-prog-row">
          <span id="cpSprintProgTxt">尚未生成此曲衝刺日程</span>
          <div class="co-prog-track"><div class="co-prog-fill" id="cpSprintProgFill"></div></div>
        </div>
        <div class="cp-sprint-list" id="cpSprintList"></div>
      </div>
    `;

    $cp('cpSprintDate').value = todayIso(14);
    $cp('cpSprintPreset14').onclick = () => { $cp('cpSprintDate').value = todayIso(14); generateAndSaveCurrentSprint(); };
    $cp('cpSprintPreset30').onclick = () => { $cp('cpSprintDate').value = todayIso(30); generateAndSaveCurrentSprint(); };
    $cp('cpSprintGenBtn').onclick = generateAndSaveCurrentSprint;

    $cp('cpOneTakeStartBtn').onclick = () => {
      launchOneTakeExam($cp('cpOneTakeGoal').value, $cp('cpOneTakeAutoPdf').checked);
    };

    $cp('cpExportJsonBtn').onclick = exportBackupJson;
    $cp('cpImportJsonInput').onchange = async e => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const obj = JSON.parse(await f.text());
        const res = mergeBackupBundle(obj);
        renderProfileTab();
        alert(`✅ 匯入備份成功！新增評測紀錄 ${res.addedHist} 筆、特訓紀錄 ${res.addedDrills} 筆、衝刺日程 ${res.addedSprints} 份。`);
      } catch (err) {
        alert('匯入備份失敗：' + (err.message || err));
      }
    };
    $cp('cpTestBtn').onclick = renderUnitTestBox;
    return true;
  }

  function generateAndSaveCurrentSprint() {
    const ctx = window.Coach && Coach.getScoreCtx ? Coach.getScoreCtx() : null;
    const songTitle = (ctx && ctx.title) || ((typeof S !== 'undefined' && S && S.title) || '未命名');
    const rep = (window.Assess && Assess.getLastReport) ? Assess.getLastReport() : null;
    const hist = (window.Assess && Assess.getHistory) ? Assess.getHistory() : [];
    const weaknesses = (window.Coach && Coach.diagnoseTopWeaknesses && ctx)
      ? Coach.diagnoseTopWeaknesses(rep && rep.title === songTitle ? rep : null, hist, ctx)
      : [];

    const sprint = generateSprintSchedule({
      songTitle,
      todayStr: todayIso(0),
      targetDate: $cp('cpSprintDate').value || todayIso(14),
      goal: $cp('cpSprintGoal').value || 'abrsm_distinction',
      dailyMin: +$cp('cpSprintMin').value || 30,
      weaknesses
    });
    const all = loadSprints();
    all[songTitle] = sprint;
    saveSprints(all);
    renderSprintSection(songTitle);
  }

  function renderSprintSection(songTitle) {
    const all = loadSprints();
    let sp = all[songTitle];
    const metaEl = $cp('cpSprintMeta');
    const listEl = $cp('cpSprintList');
    const progTxt = $cp('cpSprintProgTxt');
    const progFill = $cp('cpSprintProgFill');

    if (!sp) {
      if (metaEl) metaEl.innerHTML = `<span class="cp-phase-chip">尚未為《${esc(songTitle)}》建立倒數衝刺計畫 — 揀好目標日期撳「📅 生成衝刺日程」即自動排四期計畫！</span>`;
      if (progTxt) progTxt.textContent = '進度：0%';
      if (progFill) progFill.style.width = '0%';
      if (listEl) listEl.innerHTML = '';
      return;
    }

    if ($cp('cpSprintDate')) $cp('cpSprintDate').value = sp.requestedTargetDate || sp.targetDate;
    if ($cp('cpSprintGoal')) $cp('cpSprintGoal').value = sp.goal || 'abrsm_distinction';
    if ($cp('cpSprintMin')) $cp('cpSprintMin').value = String(sp.dailyMin || 30);

    const prog = calcSprintProgress(sp);
    const pc = sp.phaseCounts || { p1: 0, p2: 0, p3: 0, p4: 0 };
    if (metaEl) {
      metaEl.innerHTML = `
        <span class="cp-phase-chip">🎯 <b>${esc(sp.goalLabel)}</b>（距離目標剩餘 <b>${prog.daysLeft}</b> 天）</span>
        <span class="cp-phase-chip p1">一期築基 ${pc.p1} 天</span>
        <span class="cp-phase-chip p2">二期補短板 ${pc.p2} 天</span>
        <span class="cp-phase-chip p3">三期原速 ${pc.p3} 天</span>
        <span class="cp-phase-chip p4">四期一Take過 ${pc.p4} 天</span>
      `;
    }
    if (progTxt) progTxt.textContent = `距離達標衝刺進度：已完成 ${prog.doneDays} / ${prog.totalDays} 天（${prog.pct}%）`;
    if (progFill) progFill.style.width = `${prog.pct}%`;

    const td = todayIso(0);
    if (listEl) {
      listEl.innerHTML = sp.days.map((d, idx) => {
        const isToday = d.dateStr === td;
        const btnTxt = d.actionTool === 'onetake' ? '🎭 一 Take 過' : d.actionTool === 'drill' ? '🔥 開專項特訓' : d.actionTool === 'chain' ? '🧱 去倒推 3 連' : '🎧 去示範模仿';
        return `
          <div class="cp-day-card phase-${d.phase} ${isToday ? 'today' : ''} ${d.done ? 'checked' : ''}">
            <div class="cp-day-top">
              <label class="cp-day-chk">
                <input type="checkbox" data-sp-day="${idx}" ${d.done ? 'checked' : ''}>
                Day ${d.dayNum}（${esc(d.dateStr.slice(5))}${isToday ? ' · 今日' : ''}）
              </label>
              <span class="cp-phase-chip p${d.phase}">${esc(d.phaseName)}</span>
            </div>
            <div style="font-size:12.5px;font-weight:700;color:#f1f9ff">${esc(d.title)}</div>
            <div class="cp-day-desc">${esc(d.desc)}</div>
            <div class="cp-day-foot">
              <span style="font-size:11px;color:#8aa4ba">⏱ ${d.minutes} 分鐘</span>
              <button type="button" class="co-btn sm primary" data-sp-go="${idx}">${btnTxt}</button>
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('[data-sp-day]').forEach(chk => {
        chk.onchange = e => {
          sp.days[+chk.dataset.spDay].done = e.target.checked;
          all[songTitle] = sp;
          saveSprints(all);
          renderSprintSection(songTitle);
        };
      });
      listEl.querySelectorAll('[data-sp-go]').forEach(btn => {
        btn.onclick = () => {
          const d = sp.days[+btn.dataset.spGo];
          if (!d) return;
          if (d.actionTool === 'onetake') {
            launchOneTakeExam((d.actionArg && d.actionArg.goalMode) || sp.goalMode, true);
          } else if (d.actionTool === 'drill' && window.Coach && window.CoachDrills) {
            Coach.switchTab('drills');
            CoachDrills.openDrill((d.actionArg && d.actionArg.drillId) || 'voicing', d.actionArg || {});
          } else if (d.actionTool === 'chain' && window.Coach) {
            Coach.switchTab('chain');
          } else if (window.Coach) {
            Coach.switchTab('echo');
          }
        };
      });
    }
  }

  function renderProfileTab() {
    if (!ensureUI()) return;
    const hist = (window.Assess && Assess.getHistory) ? Assess.getHistory() : [];
    const drills = loadDrillLog();
    const prof = computeLongTermProfile(hist, drills);
    st.profileCache = prof;

    setTimeout(() => drawSixAxisRadar($cp('cpRadarCanvas'), prof.dims6), 20);

    if ($cp('cpStatsBar')) {
      $cp('cpStatsBar').innerHTML = `
        <div class="cp-stat-pill"><small>累計評測歌曲</small><b>${prof.distinctSongs} 首</b></div>
        <div class="cp-stat-pill"><small>總練琴評測</small><b>${prof.totalRuns} 次</b></div>
        <div class="cp-stat-pill"><small>專項特訓</small><b>${prof.drillCount} 次</b></div>
      `;
    }

    if ($cp('cpStrengthList')) {
      $cp('cpStrengthList').innerHTML = prof.strengths.length
        ? prof.strengths.map(s => `<div class="cp-insight-row"><span>${esc(s.text)}</span><b style="color:#34d399">${s.val} 分</b></div>`).join('')
        : '<div class="cp-insight-row"><span>完成首次陪練或一鍵測評後，系統會自動建立你的 6 大維度長期強項檔案！</span></div>';
    }

    if ($cp('cpBlindSpotList')) {
      $cp('cpBlindSpotList').innerHTML = prof.blindSpots.length
        ? prof.blindSpots.map((b, i) => `
            <div class="cp-insight-row">
              <span>${esc(b.text)}</span>
              <button type="button" class="co-btn sm warn" data-bs-idx="${i}">${esc(b.actionLabel)}</button>
            </div>
          `).join('')
        : '<div class="cp-insight-row"><span>目前未發現跨曲重複盲點，表現非常均衡！可啟動「🎭 一 Take 過」驗收實力。</span></div>';
      $cp('cpBlindSpotList').querySelectorAll('[data-bs-idx]').forEach(btn => {
        btn.onclick = () => {
          const b = prof.blindSpots[+btn.dataset.bsIdx];
          if (!b || !window.Coach) return;
          if (b.drillId === 'chain') Coach.switchTab('chain');
          else if (window.CoachDrills) {
            Coach.switchTab('drills');
            CoachDrills.openDrill(b.drillId || 'voicing');
          }
        };
      });
    }

    const songTitle = (typeof S !== 'undefined' && S && S.title) || '未命名';
    renderSprintSection(songTitle);
  }

  // 在「📊 練琴報告 → 📈 進步曲線」分頁注入跨曲檔案摘要橫幅
  function onAssessHistoryRender() {
    const tabHist = document.getElementById('asTabHistory');
    if (!tabHist) return;
    let banner = document.getElementById('cpHistBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'cpHistBanner';
      banner.className = 'cp-hist-banner';
      tabHist.insertAdjacentElement('afterbegin', banner);
    }
    const hist = (window.Assess && Assess.getHistory) ? Assess.getHistory() : [];
    const drills = loadDrillLog();
    const prof = computeLongTermProfile(hist, drills);
    const topStr = prof.strengths[0] ? `最強：${prof.strengths[0].label} (${prof.strengths[0].val})` : '待建立數據';
    const topWeak = prof.blindSpots[0] ? prof.blindSpots[0].text : '目前跨曲表現均衡！';
    banner.innerHTML = `
      <div>
        <b>🧬 個人跨曲技能畫像（共 ${prof.distinctSongs} 首 · ${prof.totalRuns} 次評測）</b> · ${esc(topStr)}<br>
        <span style="color:#fde68a">🔍 個人焦點：${esc(topWeak)}</span>
      </div>
      <div style="display:flex;gap:7px;flex-wrap:wrap">
        <button type="button" class="as-btn sm" id="cpHistOpenProfileBtn">🧬 開完整檔案 & 衝刺日程</button>
        <button type="button" class="as-btn sm primary" id="cpHistOneTakeBtn">🎭 模擬考場一 Take 過</button>
      </div>
    `;
    const b1 = document.getElementById('cpHistOpenProfileBtn');
    if (b1) b1.onclick = () => { if (window.Assess) Assess.close(); if (window.Coach) Coach.open('profile'); };
    const b2 = document.getElementById('cpHistOneTakeBtn');
    if (b2) b2.onclick = () => launchOneTakeExam(window.ExamScorer && ExamScorer.getMode() === 'comp' ? 'comp' : 'abrsm', true);
  }

  /* ==================== 8. 自動化單元測試（4 大核心驗證） ==================== */
  function runUnitTests() {
    // Test 1: 跨曲個人技能畫像（5 首歌入面 4 首左手偏重 → 準確識別重複盲點 + 6 維數值正確）
    const mockHist = [
      { id: 'h1', title: '曲A', ts: 1000, total: 82, speed: 1.0, dims: { pitch: 92, rhythm: 86, dynamics: 76, completeness: 90, fluency: 88 }, tech: { voicing: 52, articulation: 84, pedal: 88 }, arch: { heavyLhCount: 3 } },
      { id: 'h2', title: '曲B', ts: 2000, total: 80, speed: 1.0, dims: { pitch: 90, rhythm: 84, dynamics: 74, completeness: 88, fluency: 86 }, tech: { voicing: 58, articulation: 82, pedal: 86 }, arch: { heavyLhCount: 2 } },
      { id: 'h3', title: '曲C', ts: 3000, total: 84, speed: 1.0, dims: { pitch: 94, rhythm: 88, dynamics: 75, completeness: 92, fluency: 90 }, tech: { voicing: 55, articulation: 86, pedal: 90 }, arch: { heavyLhCount: 4 } },
      { id: 'h4', title: '曲D', ts: 4000, total: 83, speed: 1.0, dims: { pitch: 91, rhythm: 85, dynamics: 73, completeness: 89, fluency: 87 }, tech: { voicing: 60, articulation: 85, pedal: 89 }, arch: { heavyLhCount: 2 } },
      { id: 'h5', title: '曲E', ts: 5000, total: 91, speed: 1.0, dims: { pitch: 95, rhythm: 90, dynamics: 90, completeness: 95, fluency: 92 }, tech: { voicing: 92, articulation: 90, pedal: 92 }, arch: { heavyLhCount: 0 } }
    ];
    const p1 = computeLongTermProfile(mockHist, []);
    const ok1 = p1.distinctSongs === 5 && p1.dims6.length === 6 && p1.dims6.every(d => d.val != null)
      && p1.strengths[0].key === 'pitch'
      && p1.blindSpots.some(b => b.key === 'lh_heavy' && /最近 5 首歌有 4 首/.test(b.text));

    // Test 2: 14 天 & 30 天四期衝刺日程生成與天數守恆
    const sp14 = generateSprintSchedule({ songTitle: '阿嬤的情書', todayStr: '2026-12-01', targetDate: '2026-12-15', goal: 'abrsm_distinction', dailyMin: 30 });
    const sp30 = generateSprintSchedule({ songTitle: '阿嬤的情書', todayStr: '2026-12-01', targetDate: '2026-12-31', goal: 'comp_gold', dailyMin: 45 });
    const has4Phases = sp => [1, 2, 3, 4].every(ph => sp.days.some(d => d.phase === ph));
    const ok2 = sp14.totalDays === 14 && sp14.days.length === 14 && has4Phases(sp14)
      && sp30.totalDays === 30 && sp30.days.length === 30 && has4Phases(sp30)
      && sp14.days[sp14.days.length - 1].actionTool === 'onetake';

    // Test 3: 每日打卡進度百分比精準計算
    sp14.days[0].done = true; sp14.days[1].done = true; sp14.days[2].done = true; sp14.days[3].done = true;
    const pr = calcSprintProgress(sp14);
    const ok3 = pr.doneDays === 4 && pr.totalDays === 14 && pr.pct === Math.round(4 / 14 * 100);

    // Test 4: JSON 備份結構驗證
    const bk = buildBackupBundle();
    const ok4 = bk.version === 42 && Array.isArray(bk.history) && Array.isArray(bk.drills) && typeof bk.sprints === 'object';

    return [
      { name: '① 跨曲 6 維畫像與重複盲點（5 首中 4 首左手重）', passed: ok1, detail: `最強=${p1.strengths[0].label}(${p1.strengths[0].val}) · 盲點：「${p1.blindSpots[0]?.text.slice(0, 26)}…」` },
      { name: '② 14 天／30 天四期倒數衝刺日程生成', passed: ok2, detail: `14天四期(${sp14.phaseCounts.p1}/${sp14.phaseCounts.p2}/${sp14.phaseCounts.p3}/${sp14.phaseCounts.p4}) · 30天四期(${sp30.phaseCounts.p1}/${sp30.phaseCounts.p2}/${sp30.phaseCounts.p3}/${sp30.phaseCounts.p4})` },
      { name: '③ 每日打卡與達標進度百分比計算', passed: ok3, detail: `打卡 4/14 天 → 進度 ${pr.pct}%` },
      { name: '④ 跨機備份 JSON 打包完整性', passed: ok4, detail: `v${bk.version} 結構完整（history/drills/sprints/plans）` }
    ];
  }

  function renderUnitTestBox() {
    const box = $cp('cpTestBox');
    if (!box) return;
    const rows = runUnitTests();
    const allOk = rows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v42 技能檔案與倒數日程引擎自檢：${allOk ? '<span class="co-ok">4 / 4 全部通過 ✓</span>' : '<span class="co-err">發現異常</span>'}</b>
        <button type="button" class="co-btn sm" id="cpTestClose">收起</button>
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
    const cls = $cp('cpTestClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  return {
    GOALS,
    recordDrillResult,
    computeLongTermProfile,
    generateSprintSchedule,
    calcSprintProgress,
    buildBackupBundle,
    mergeBackupBundle,
    exportBackupJson,
    launchOneTakeExam,
    onOneTakeFinished,
    renderProfileTab,
    onAssessHistoryRender,
    runUnitTests
  };
})();
