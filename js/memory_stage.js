/* ==================== v80 比賽背譜全流程過渡系統 (js/memory_stage.js) ====================
   嚴格遵循鋼琴教學「單一變量原則」——每升一關只加一樣新挑戰，徹底消除難度斷層：
     Stage 1 🏗️ 築基組塊（有輔助轆・無拍子機：4小節組塊＋全譜指法＋可按 F2 示範手）
     Stage 2 🔧 拆拐杖→加拍子機（試煉 A 無指法自由順彈・無拍子機 → 試煉 B 睇譜加拍子機 75%/85%/95%＋柔和木魚／閃光拍）
     Stage 3 🪟 三步漸隱逐組背（無拍子機：淡化 → 隔節遮 → 全遮＋三層階梯提示，預設由第 1 節順行）
     Stage 4 🔗 全曲全遮自由盲彈（無拍子機：試煉 A 合手全曲自由串連 ＋ 試煉 B 單左手全曲盲彈，彈過即解鎖變綠）
     Stage 5 ⏱️ 遮譜跟拍＋空降點（合體試煉：試煉 A 65%/75%/85% 遮譜跟拍＋木魚／閃光拍 ＋ 試煉 B 隨機空降點抽考）
     Stage 6 🏆 舞台全盲一 Take 過（100% 原速全譜拉簾一口氣盲彈到尾，直出正式比賽評分紙）
   核心保障：
     - 紅線永遠置頂清晰可見、已彈過小節即刻解鎖揭簾（零劇透後面）
     - Stage 1–5 僅於背景靜默記分（絕唔中途彈計分表打斷），達標後彈出「人手確認升級卡」
     - 隨時 1 秒退回上一級或點進度條任何一關，連錯 2 次低分溫柔建議退級鞏固
     - 每首比賽曲獨立儲存於 AppStorage (IndexedDB)，唔干擾平時練琴
   ============================================================================================ */
window.MemoryStage = (() => {
  const $ms = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const STORE_PREFIX = 'os.memStage.v76.';
  // v84 按關卡性質精準分級過關門檻（短組塊嚴格寫入乾淨肌肉記憶；全曲長跑兼顧容錯唔挫敗）
  const CHUNK_ACC = 92;        // 4 小節短組塊（Stage 1 / Stage 3 / Stage 5B）：≥92% 且最多錯 1 粒音
  const CHUNK_MAX_WRONG = 1;
  const FREE_FULL_ACC = 90;    // 全曲無拍子機自由彈（Stage 2A / Stage 4A / Stage 4B）：≥90%
  const TEMPO_FULL_ACC = 88;   // 全曲跟拍子機（Stage 2B / Stage 5A）：≥88%
  const STAGE6_ACC = 90;       // Stage 6 舞台全盲一 Take 過（100% 原速）：≥90%
  const PASS_ACC = 88;

  function isChunkCleanPass(acc, wrong) {
    return acc >= CHUNK_ACC && (wrong == null ? true : wrong <= CHUNK_MAX_WRONG);
  }

  const STAGES = [
    {
      num: 1,
      icon: '🏗️',
      short: '1 築基組塊',
      name: 'Stage 1｜築基組塊（有輔助轆・無拍子機）',
      desc: '用 4 小節組塊循環（含跨接下拍首音）＋全譜 1–5 指法練熟手勢，難段隨時按 F2 彈出示範手。',
      changes: [
        '開啟全曲 1–5 指法顯示與底部琴鍵，難段可按 F2 召喚示範手',
        '以 4 小節組塊循環（80% 速度・逐音跟練・無拍子機壓力）逐段建立肌肉記憶',
        '嚴格築基標準：每組 4 小節必須 ≥ 92% 兼最多錯 1 粒，並「真正連續過關 2 次」（失手連勝歸零強制重彈），徹底寫入無錯肌肉記憶！'
      ]
    },
    {
      num: 2,
      icon: '🔧',
      short: '2 拆拐杖＋跟拍',
      name: 'Stage 2｜拆拐杖 → 再加拍子機（先自由順彈，後鎖穩節奏）',
      desc: '嚴格單一變量：先做「🔧 試煉 A（無指法自由順彈・唔開拍子機）」，過咗關先至「🥁 試煉 B（睇譜加拍子機）」鎖穩拍子！',
      changes: [
        '保持五線譜 100% 清晰可見（唔遮譜），收起示範手、跌落音符與指法數字',
        '① 🔧 試煉 A（無拍子機）：按自己節奏由頭順彈到尾（全曲達 ≥ 90%，未達標重練），先確保唔睇數字都彈得順',
        '② 🥁 試煉 B（加入拍子機）：過咗試煉 A 先開拍子機（75% / 85% / 95% ＋ 🪵 柔和木魚／💡 靜音閃光拍，達 ≥ 88%），兩項全過先升去第 3 關遮譜！'
      ]
    },
    {
      num: 3,
      icon: '🪟',
      short: '3 三步漸隱',
      name: 'Stage 3｜三步漸隱逐組背（無拍子機・溫和過渡）',
      desc: '暫時關返拍子機專心背音！每組 4 小節由「🌤 淡化 → 🌗 隔節遮 → 🌑 全遮」溫和過渡，配三層階梯提示。',
      changes: [
        '關返拍子機回復逐音跟練，由第 1 節順行逐組三步漸隱（淡化 → 隔節遮一半 → 全遮盲彈；可切由尾倒推）',
        '配備三層階梯主動回憶提示：① 👂 聽呢節聲（靜音真琴亦放行）→ ② 🔑 閃起音 → ③ 👁 偷睇 2 秒',
        '每步要求 ≥ 92% 兼最多錯 1 粒（全遮盲彈唔偷睇先算過關）；若連衰 2 次自動退返一格遮譜穩一穩，絕唔死逼！'
      ]
    },
    {
      num: 4,
      icon: '🔗',
      short: '4 自由盲彈',
      name: 'Stage 4｜全曲全遮自由盲彈（無拍子機 ＋ 單左手）',
      desc: '唔開拍子機催逼！全譜拉簾專心由第 1 節串連到尾，完成「合手全曲自由盲彈」與「單左手全曲盲彈」兩大試煉。',
      changes: [
        '全譜拉簾遮譜，保持無拍子機（逐音跟練），按自己節奏專心接通各組 4 小節接縫位',
        '① 🎹 試煉 A：全曲全遮合手自由盲彈（全曲達 ≥ 90%）— 彈過每節即刻解鎖變綠，紅線置頂可見',
        '② 🤚 試煉 B：單左手全曲自由盲彈（全曲達 ≥ 90%）— 徹底根治上台左手空白，配三層階梯提示！'
      ]
    },
    {
      num: 5,
      icon: '⏱️',
      short: '5 遮譜跟拍',
      name: 'Stage 5｜遮譜跟拍 ＋ 空降點抽考（合體試煉）',
      desc: '已掌握「跟拍（第 2 關）」同「全曲盲彈（第 4 關）」後正式合體！支援 65%/75%/85% 階梯速度＋隨機空降點。',
      changes: [
        '① 🐢 試煉 A：全曲遮譜＋跟拍盲彈（可揀 65% / 75% / 85% 階梯速度 ＋ 🪵 柔和木魚／💡 靜音閃光拍，達 ≥ 88%）',
        '② 🪂 試煉 B：安全空降點隨機抽考（4 小節短段嚴格達 ≥ 92%、最多錯 1 粒且唔偷睇，通過 3 個安全點）',
        '兩項合體試煉全部過關，代表節奏、記憶同上台救場能力全齊，準備好最後舞台總驗收！'
      ]
    },
    {
      num: 6,
      icon: '🏆',
      short: '6 舞台全盲',
      name: 'Stage 6｜舞台全盲一 Take 過（100% 原速比賽驗收）',
      desc: '100% 原速、全譜金色舞台窗簾、1 小節預備拍、零停頓一口氣彈完整首歌，完場直出正式比賽評分紙！',
      changes: [
        '全譜拉起金色舞台窗簾，鎖定 100% 原速跟拍模式＋1 小節預備拍（支援柔和木魚或靜音閃光拍）',
        '紅線置頂帶拍、彈過每節即時解鎖顯示綠／紅結果，完場直接彈出正式比賽評分報告',
        '準確率達 ≥ 90% 即頒發「🏅 本曲比賽背譜就緒」徽章（之後隨時可返嚟抽考空降點保溫）！'
      ]
    }
  ];

  const st = {
    active: false,
    built: false,
    songKey: null,
    data: null,
    prevPrefs: null,
    peekingBars: new Map(),
    clearedBars: new Set(),
    liveBar0: -1,
    lastNotStartedWarnAt: 0,
    errStreakOnBar: new Map(),
    stallEscalationBar: new Map(),
    peekedThisPass: false,     // v84：本轉有否揭簾偷睇（僅用於 Stage 3 全遮與 Stage 5B 4小節全盲防假過關）
    s3ChunkFailStreak: 0,      // v84：Stage 3 同一組同一層連衰次數（連衰 2 次智能退一格遮譜，絕唔一下清零）
    lowAccStreak: 0,
    reviewSession: null,    // v82：重溫已過關卡時獨立追蹤本輪進度（唔會彈完首組就秒升，亦唔洗走原本成績）
    transitionTimer: null,  // v82：統一管理自動切組／切試煉計時器，手動操作時即刻清除零搶位
    pendingModal: null,
    purePillEl: null,
    hintToastEl: null,
    hintToastTimer: null,
    audioHintTimers: [],
    audioHintPlaying: false,
    audioHintPrevMute: null,
    noteFlashTimer: null
  };

  /* ==================== 一、按歌曲獨立持久化（AppStorage IndexedDB ＋ localStorage 備援） ==================== */
  function currentSongKey() {
    if (typeof S === 'undefined' || !S || !S.arr) return null;
    const title = String(S.title || 'untitled').trim().slice(0, 60);
    const bars = S.arr.totalBars || 0;
    const nCnt = (S.arr.rh ? S.arr.rh.length : 0) + (S.arr.lh ? S.arr.lh.length : 0);
    return STORE_PREFIX + `${title}__b${bars}__n${nCnt}`;
  }

  function buildSongChunks() {
    if (typeof S === 'undefined' || !S || !S.arr) return [];
    const total = Math.max(1, S.arr.totalBars || 1);
    const secs = Array.isArray(S.arr.sections) ? S.arr.sections : [];
    if (secs.length >= 2) {
      const mapped = secs
        .filter(s => s && typeof s.bar0 === 'number' && typeof s.bar1 === 'number')
        .map(s => ({
          barA: clamp(Math.round(s.bar0) + 1, 1, total),
          barB: clamp(Math.round(s.bar1) + 1, 1, total),
          label: String(s.label || '').trim() || `m${Math.round(s.bar0) + 1}–${Math.round(s.bar1) + 1}`,
          s1Hits: 0,
          s3Hits: 0
        }))
        .filter(c => c.barB >= c.barA)
        .sort((a, b) => a.barA - b.barA);
      if (mapped.length >= 2) return mapped;
    }
    const out = [];
    for (let a = 1; a <= total; a += 4) {
      const b = Math.min(total, a + 3);
      if (b === total && b === a && out.length > 0) {
        out[out.length - 1].barB = total;
        out[out.length - 1].label = `m${out[out.length - 1].barA}–${total}`;
      } else {
        out.push({ barA: a, barB: b, label: `m${a}–${b}`, s1Hits: 0, s3Hits: 0 });
      }
    }
    return out;
  }

  function extractChordCueForRange(barA, barB) {
    if (typeof S === 'undefined' || !S || !S.arr) return '';
    const chords = S.arr.chords || [];
    const seen = [];
    for (let b = barA - 1; b <= barB - 1; b++) {
      const list = chords[b] || [];
      for (const c of list) {
        if (c && c.name && !c.carried && seen[seen.length - 1] !== c.name) {
          seen.push(c.name);
        }
      }
    }
    if (seen.length) return `和聲骨架：${seen.slice(0, 4).join(' → ')}`;
    const lh = S.arr.lh || [];
    const B = S.arr.B || 4;
    const bass = [];
    for (let b = barA - 1; b <= barB - 1; b++) {
      const q0 = b * B * 4, q1 = (b + 1) * B * 4;
      const first = lh.find(n => n.s >= q0 && n.s < q1);
      if (first && typeof Core !== 'undefined' && Core.noteLabel) {
        const nm = Core.noteLabel(first.pitch, (S.arr.key && S.arr.key.fifths) || 0).replace(/\d+$/, '');
        if (bass[bass.length - 1] !== nm) bass.push(nm);
      }
    }
    return bass.length ? `左手低音走向：${bass.slice(0, 4).join(' – ')}` : `第 ${barA}–${barB} 小節樂句`;
  }

  function buildDropPoints(chunks) {
    const src = (chunks && chunks.length) ? chunks : buildSongChunks();
    let picked = src;
    if (src.length > 6) {
      picked = [];
      for (let i = 0; i < 6; i++) {
        const idx = Math.min(src.length - 1, Math.round((i * (src.length - 1)) / 5));
        if (!picked.includes(src[idx])) picked.push(src[idx]);
      }
    }
    return picked.map((ch, idx) => ({
      id: idx,
      barA: ch.barA,
      barB: Math.min(ch.barB, ch.barA + 3),
      label: `空降 m${ch.barA}`,
      cue: extractChordCueForRange(ch.barA, Math.min(ch.barB, ch.barA + 3)),
      passed: false
    }));
  }

  function createFreshSongData() {
    const chunks = buildSongChunks();
    const drops = buildDropPoints(chunks);
    return {
      title: (typeof S !== 'undefined' && S && S.title) || '未命名',
      totalBars: (typeof S !== 'undefined' && S && S.arr && S.arr.totalBars) || 1,
      stage: 1,
      highestStage: 1,
      backwardOrder: false,
      orderUserChosen: false,
      s3SchemaV78: true,
      v80Schema: true,
      v81Schema: true,
      freePractice: false,          // v83：false = 🚀 闖關／完整重走；true = 🔓 自由揀練（鎖定單組任練、絕唔自動跳走或催升級）
      stage3FreeVeil: 2,            // 自由揀練下 Stage 3 手動指定遮譜層級（0=淡化, 1=隔節遮, 2=全遮）
      stage3ReviewFullFade: true,   // 重溫 Stage 3 時預設完整重走 3 步漸隱（可一鍵切直接全遮重溫）
      metroStyle: 'soft',           // 'soft' (🪵 柔和木魚) | 'flash' (💡 靜音閃光拍)
      stage2Sub: 'free',        // 'free' (試煉 A：無指法自由順彈・無拍子機) | 'tempo' (試煉 B：睇譜跟拍鎖節奏)
      stage2FreeDone: false,
      stage2TempoDone: false,
      stage2Speed: 0.75,        // Stage 2B 睇譜跟拍階梯速度：0.75 / 0.85 / 0.95
      stage5Speed: 0.75,        // Stage 5A 遮譜跟拍階梯速度：0.65 / 0.75 / 0.85
      chunks,
      activeChunkIdx: 0,
      stage4Sub: 'both',        // 'both' (全曲合手自由盲彈) | 'left' (單左手全曲自由盲彈)
      stage4FreeBothDone: false,
      stage4LeftDone: false,
      stage5Sub: 'tempo',       // 'tempo' (遮譜跟拍盲彈) | 'drop' (安全空降點抽考)
      stage5TempoDone: false,
      dropPoints: drops,
      activeDropIdx: drops.length > 1 ? 1 : 0,
      stage6BestAcc: 0,
      graduated: false,
      updatedAt: Date.now()
    };
  }

  function loadSongData() {
    const key = currentSongKey();
    if (!key) return null;
    st.songKey = key;
    let saved = null;
    try {
      saved = window.AppStorage
        ? AppStorage.getSync(key, null)
        : JSON.parse(localStorage.getItem(key) || 'null');
    } catch (e) {}
    const fresh = createFreshSongData();
    if (saved && typeof saved === 'object' && saved.totalBars === fresh.totalBars) {
      const merged = { ...fresh, ...saved };
      if (!Array.isArray(merged.chunks) || !merged.chunks.length) merged.chunks = fresh.chunks;
      if (!Array.isArray(merged.dropPoints) || !merged.dropPoints.length) merged.dropPoints = fresh.dropPoints;
      merged.stage = clamp(merged.stage || 1, 1, 6);
      merged.highestStage = clamp(Math.max(merged.highestStage || 1, merged.stage), 1, 6);
      if (!saved.orderUserChosen && merged.chunks.every(c => (c.s3Hits || 0) === 0)) {
        merged.backwardOrder = false;
      }
      if (!saved.s3SchemaV78) {
        merged.chunks.forEach(c => { if ((c.s3Hits || 0) >= 2) c.s3Hits = 3; });
        merged.s3SchemaV78 = true;
      }
      // v80 無痛遷移：保留舊版進度，將舊 Stage 4 慢速跟拍紀錄移去新 Stage 5A，並為新 Stage 4 設預設「合手自由盲彈」
      if (!saved.v80Schema) {
        if (saved.stage4SlowDone) merged.stage5TempoDone = true;
        if (merged.stage4Sub === 'slow') merged.stage4Sub = 'both';
        if (!['soft', 'flash'].includes(merged.metroStyle)) merged.metroStyle = 'soft';
        if (![0.75, 0.85, 0.95].includes(merged.stage2Speed)) merged.stage2Speed = 0.75;
        if (![0.65, 0.75, 0.85].includes(merged.stage5Speed)) merged.stage5Speed = 0.75;
        merged.v80Schema = true;
      }
      // v81 無痛遷移：Stage 2 拆分為 2A（無拍子機自由順彈）→ 2B（睇譜跟拍鎖節奏）
      if (!saved.v81Schema) {
        const oldHits = saved.stage2Hits || 0;
        if (oldHits >= 2 || merged.stage >= 3) {
          merged.stage2FreeDone = true;
          merged.stage2TempoDone = true;
          merged.stage2Sub = 'tempo';
        } else if (oldHits === 1) {
          merged.stage2FreeDone = true;
          merged.stage2TempoDone = false;
          merged.stage2Sub = 'tempo';
        } else {
          merged.stage2FreeDone = false;
          merged.stage2TempoDone = false;
          merged.stage2Sub = 'free';
        }
        merged.v81Schema = true;
      }
      st.data = merged;
    } else {
      st.data = fresh;
    }
    return st.data;
  }

  function saveSongData() {
    if (!st.songKey || !st.data) return;
    st.data.updatedAt = Date.now();
    if (window.AppStorage) {
      AppStorage.set(st.songKey, st.data, { silent: true }).catch(() => {});
    } else {
      try { localStorage.setItem(st.songKey, JSON.stringify(st.data)); } catch (e) {}
    }
  }

  /* ==================== 二、SVG 三步漸隱窗簾 ＋ 紅線置頂 ＋ 彈過即解鎖 ＋ 三層階梯提示 ==================== */
  function showHintToast(msg, ms = 2400) {
    if (!st.hintToastEl) {
      const el = document.createElement('div');
      el.id = 'msHintToast';
      el.className = 'ms-hint-toast';
      document.body.appendChild(el);
      st.hintToastEl = el;
    }
    st.hintToastEl.textContent = msg;
    st.hintToastEl.classList.add('show');
    if (st.hintToastTimer) clearTimeout(st.hintToastTimer);
    st.hintToastTimer = setTimeout(() => {
      if (st.hintToastEl) st.hintToastEl.classList.remove('show');
    }, ms);
  }

  function clearNoteFlash() {
    if (st.noteFlashTimer) { clearTimeout(st.noteFlashTimer); st.noteFlashTimer = null; }
    document.querySelectorAll('#paper svg .ms-note-flash').forEach(el => el.classList.remove('ms-note-flash'));
  }

  function stopAudioHint() {
    for (const tid of st.audioHintTimers) clearTimeout(tid);
    st.audioHintTimers = [];
    if (st.audioHintPlaying) {
      st.audioHintPlaying = false;
      try { if (typeof sampler !== 'undefined' && sampler) sampler.releaseAll(); } catch (e) {}
      if (st.audioHintPrevMute != null) {
        try { if (typeof Tone !== 'undefined' && Tone.getDestination) Tone.getDestination().mute = st.audioHintPrevMute; } catch (e) {}
        st.audioHintPrevMute = null;
      }
      if ($ms('msAudioHintBtn')) $ms('msAudioHintBtn').classList.remove('playing');
      if ($ms('msPureAudio')) $ms('msPureAudio').classList.remove('playing');
    }
  }

  function clearCurtains() {
    for (const tid of st.peekingBars.values()) clearTimeout(tid);
    st.peekingBars.clear();
    st.clearedBars.clear();
    st.liveBar0 = -1;
    clearNoteFlash();
    stopAudioHint();
    const svg = document.querySelector('#paper svg');
    if (!svg) return;
    svg.querySelectorAll('.ms-veiled-el, .ms-dim-el, .ms-unlocked').forEach(el => {
      el.classList.remove('ms-veiled-el', 'ms-dim-el', 'ms-peeking', 'ms-unlocked');
      delete el.dataset.msBar;
    });
    const layer = svg.querySelector('#msCurtainLayer');
    if (layer) layer.remove();
  }

  function resetClearedBars() {
    st.clearedBars.clear();
    st.liveBar0 = -1;
    st.peekedThisPass = false;
    syncCurtains();
    syncPurePillRunState();
  }

  function getBarVeilMap() {
    const map = new Map();
    if (!st.active || !st.data || typeof S === 'undefined' || !S || !S.arr) return map;
    const total = S.arr.totalBars || 1;
    const stage = st.data.stage;

    // Stage 1（築基）與 Stage 2（睇譜跟拍鎖節奏）：100% 清晰睇譜，唔拉簾！
    if (stage <= 2) return map;

    if (stage === 3) {
      const chunks = st.data.chunks || [];
      const rev = (!st.data.freePractice && st.reviewSession && st.reviewSession.stage === 3) ? st.reviewSession : null;
      const applyVeilStep = (ch, stepVal) => {
        const len = ch.barB - ch.barA + 1;
        for (let b = ch.barA - 1; b <= ch.barB - 1; b++) {
          const rel = b - (ch.barA - 1);
          if (stepVal === 0) map.set(b, 'dim');
          else if (stepVal === 1) map.set(b, (len === 1 || rel % 2 === 1) ? 'full' : 'dim');
          else map.set(b, 'full');
        }
      };

      if (st.data.freePractice) {
        // 自由揀練模式：只遮目前揀中嗰組，並完全按用戶手動揀選嘅層級（0=淡化 / 1=隔節遮 / 2=全遮）！
        const ch = chunks[st.data.activeChunkIdx];
        if (ch) applyVeilStep(ch, clamp(st.data.stage3FreeVeil != null ? st.data.stage3FreeVeil : 2, 0, 2));
        return map;
      }

      if (rev) {
        // v83 重溫模式：根據本輪重溫進度渲染（預設完整重走 淡化→隔節遮→全遮，亦可切直接全遮重溫）
        const fullFade = st.data.stage3ReviewFullFade !== false;
        chunks.forEach((ch, idx) => {
          const rHits = rev.chunkHits.get(idx) || 0;
          const rDone = rev.doneChunks.has(idx);
          if (rDone) {
            for (let b = ch.barA - 1; b <= ch.barB - 1; b++) map.set(b, 'full');
          } else if (idx === st.data.activeChunkIdx) {
            applyVeilStep(ch, fullFade ? Math.min(2, rHits) : 2);
          }
        });
        return map;
      }

      chunks.forEach((ch, idx) => {
        const hits = ch.s3Hits || 0;
        if (hits >= 3) {
          for (let b = ch.barA - 1; b <= ch.barB - 1; b++) map.set(b, 'full');
        } else if (idx === st.data.activeChunkIdx) {
          applyVeilStep(ch, hits);
        }
      });
      return map;
    }

    // Stage 4（自由盲彈）、Stage 5（遮譜跟拍＋空降點）、Stage 6（舞台全盲）：全譜拉簾！
    for (let b = 0; b < total; b++) map.set(b, 'full');
    return map;
  }

  function isBlindBar(bar0) {
    if (!st.active || !st.data || bar0 == null || bar0 < 0) return false;
    if (st.clearedBars.has(bar0) || st.peekingBars.has(bar0)) return false;
    return getBarVeilMap().get(bar0) === 'full';
  }

  // v87：辨識目前係咪「嚴格盲彈起音」階段（Stage 3 第 3 步全遮、Stage 4、Stage 5B 空降點，且非自由揀練）
  // 慣性尾音滑行期間（未停手）一律免計錯；停手換氣後正式起手盲彈時，嚴格盲彈階段照計錯防亂試音！
  function isStrictBlindStart() {
    if (!st.active || !st.data || st.data.freePractice) return false;
    const d = st.data;
    if (d.stage === 4) return true;
    if (d.stage === 5 && d.stage5Sub === 'drop') return true;
    if (d.stage === 3) {
      const rev = (st.reviewSession && st.reviewSession.stage === 3) ? st.reviewSession : null;
      const fullFadeRev = d.stage3ReviewFullFade !== false;
      const curCh = (d.chunks || [])[d.activeChunkIdx];
      const curStep = rev
        ? (fullFadeRev ? Math.min(2, rev.chunkHits.get(d.activeChunkIdx) || 0) : 2)
        : Math.min(2, (curCh && curCh.s3Hits) || 0);
      return curStep >= 2;
    }
    return false;
  }

  function syncCurtains() {
    const svg = document.querySelector('#paper svg');
    if (!svg) return;

    const oldLayer = svg.querySelector('#msCurtainLayer');
    if (oldLayer) oldLayer.remove();
    svg.querySelectorAll('.ms-veiled-el, .ms-dim-el, .ms-unlocked').forEach(el => {
      el.classList.remove('ms-veiled-el', 'ms-dim-el', 'ms-peeking', 'ms-unlocked');
      delete el.dataset.msBar;
    });

    if (!st.active || !st.data) return;
    const veilMap = getBarVeilMap();
    if (!veilMap.size) return;

    const svgByBar = (window.Practice && typeof Practice.getSvgByBar === 'function')
      ? Practice.getSvgByBar()
      : null;
    if (!svgByBar || !svgByBar.size) return;

    const NS = 'http://www.w3.org/2000/svg';
    const layer = document.createElementNS(NS, 'g');
    layer.id = 'msCurtainLayer';
    const curLine = svg.querySelector('.abc-cursor');
    if (curLine && curLine.parentNode === svg) svg.insertBefore(layer, curLine);
    else svg.appendChild(layer);

    const isStage6 = st.data.stage === 6;

    for (const [bar0, mode] of veilMap.entries()) {
      if (st.clearedBars.has(bar0)) continue;
      const els = svgByBar.get(bar0);
      if (!els || !els.length) continue;
      const isDim = mode === 'dim';
      const isPeeking = st.peekingBars.has(bar0);

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const el of els) {
        if (!el || !el.classList) continue;
        el.classList.add(isDim ? 'ms-dim-el' : 'ms-veiled-el');
        el.dataset.msBar = String(bar0);
        if (isPeeking) el.classList.add('ms-peeking');
        try {
          const bb = el.getBBox();
          if (bb && bb.width > 0 && bb.height > 0) {
            if (bb.x < minX) minX = bb.x;
            if (bb.y < minY) minY = bb.y;
            if (bb.x + bb.width > maxX) maxX = bb.x + bb.width;
            if (bb.y + bb.height > maxY) maxY = bb.y + bb.height;
          }
        } catch (e) {}
      }

      if (!isFinite(minX) || maxX <= minX) continue;
      const padX = 5, padY = 6;
      const rx = Math.max(0, minX - padX);
      const ry = Math.max(0, minY - padY);
      const rw = Math.max(26, (maxX - minX) + padX * 2);
      const rh = Math.max(26, (maxY - minY) + padY * 2);

      const rect = document.createElementNS(NS, 'rect');
      rect.setAttribute('x', rx.toFixed(1));
      rect.setAttribute('y', ry.toFixed(1));
      rect.setAttribute('width', rw.toFixed(1));
      rect.setAttribute('height', rh.toFixed(1));
      rect.setAttribute('class', 'ms-veil-rect' + (isDim ? ' ms-veil-dim' : (isStage6 ? ' ms-veil-stage6' : '')) + (isPeeking ? ' ms-peeking' : ''));
      rect.dataset.msBar = String(bar0);
      layer.appendChild(rect);

      if (rw >= 46) {
        const txt = document.createElementNS(NS, 'text');
        if (isDim) {
          txt.setAttribute('x', (rx + 6).toFixed(1));
          txt.setAttribute('y', (ry + 4).toFixed(1));
          txt.setAttribute('class', 'ms-veil-label ms-veil-dim-lbl' + (isPeeking ? ' ms-peeking' : ''));
          txt.textContent = `🌤 淡化 m${bar0 + 1}`;
        } else {
          txt.setAttribute('x', (rx + rw * 0.5).toFixed(1));
          txt.setAttribute('y', (ry + rh * 0.5).toFixed(1));
          txt.setAttribute('class', 'ms-veil-label' + (isPeeking ? ' ms-peeking' : ''));
          txt.textContent = isStage6 ? `🏆 m${bar0 + 1}` : `🔒 m${bar0 + 1}`;
        }
        txt.dataset.msBar = String(bar0);
        layer.appendChild(txt);
      }
    }
    if (curLine && curLine.parentNode === svg) svg.appendChild(curLine);
  }

  function unveilClearedBarDOM(bar0) {
    const svg = document.querySelector('#paper svg');
    if (!svg) return;
    svg.querySelectorAll(`[data-ms-bar="${bar0}"]`).forEach(el => {
      el.classList.add('ms-unlocked');
    });
  }

  function isCurrentModeTempo() {
    if (!st.data) return false;
    const s = st.data.stage;
    return (s === 2 && st.data.stage2Sub === 'tempo') || s === 6 || (s === 5 && st.data.stage5Sub !== 'drop');
  }

  function onPlayheadProgress(curBar0, rangeStartBar0, rangeEndBar0, qScore, B) {
    if (!st.active || !st.data) return;
    const loB = Math.max(0, rangeStartBar0 || 0);
    const hiB = Math.max(loB, rangeEndBar0 != null ? rangeEndBar0 : ((S && S.arr && S.arr.totalBars ? S.arr.totalBars - 1 : loB)));
    let unlockedAny = false;
    if (st.data.stage >= 3) {
      let unlockUpTo = curBar0 - 1;
      if (typeof qScore === 'number' && typeof B === 'number' && B > 0) {
        const doneByQ = Math.floor((qScore + 0.05) / B) - 1;
        if (doneByQ > unlockUpTo) unlockUpTo = doneByQ;
      }
      for (let b = loB; b <= Math.min(hiB, unlockUpTo); b++) {
        if (!st.clearedBars.has(b)) {
          st.clearedBars.add(b);
          unveilClearedBarDOM(b);
          unlockedAny = true;
        }
      }
    }
    const clampedLive = clamp(curBar0, loB, hiB);
    if (clampedLive !== st.liveBar0 || unlockedAny) {
      st.liveBar0 = clampedLive;
      syncPurePillRunState();
    }
  }

  function syncPurePillRunState() {
    if (!st.active || !st.data) return;
    const d = st.data;
    const sMeta = STAGES[d.stage - 1] || STAGES[0];
    const running = !!(window.Practice && Practice.running);
    const isTempo = isCurrentModeTempo();
    const total = (typeof S !== 'undefined' && S && S.arr && S.arr.totalBars) || d.totalBars || 1;

    const lbl = $ms('msPureLabel');
    if (lbl) {
      let subTag = '';
      if (d.stage === 2) subTag = d.stage2Sub === 'tempo' ? ` ${Math.round((d.stage2Speed || 0.75) * 100)}%跟拍` : ' 拆拐杖自由';
      else if (d.stage === 4) subTag = d.stage4Sub === 'left' ? ' 單左手' : ' 合手自由';
      else if (d.stage === 5) subTag = d.stage5Sub === 'drop' ? ' 空降點' : ` ${Math.round((d.stage5Speed || 0.75) * 100)}%跟拍`;
      const freeIco = d.freePractice ? '🔓 ' : '🏆 ';
      if (running && st.liveBar0 >= 0) {
        const unl = d.stage >= 3 ? `（解鎖 ${st.clearedBars.size} 節）` : '';
        lbl.textContent = `${freeIco}${sMeta.short}${subTag} · m${st.liveBar0 + 1}/${total}${unl}`;
      } else {
        lbl.textContent = `${freeIco}${sMeta.short}${subTag}`;
      }
      const pFree = $ms('msPureFree');
      if (pFree) {
        pFree.hidden = !d.freePractice;
      }
    }

    const startBtn = $ms('msPureStart');
    if (startBtn) {
      startBtn.classList.toggle('running', running);
      startBtn.classList.toggle('pulse', !running && isTempo);
      if (running) {
        startBtn.textContent = '❚❚ 暫停';
      } else if (d.stage === 2 && d.stage2Sub === 'tempo') {
        startBtn.textContent = `▶ 開始睇譜跟拍 (${Math.round((d.stage2Speed || 0.75) * 100)}%)`;
      } else if (d.stage === 2) {
        startBtn.textContent = '▶ 開始自由順彈';
      } else if (d.stage === 4 && d.stage4Sub === 'left') {
        startBtn.textContent = '▶ 開始單左手';
      } else if (d.stage === 4) {
        startBtn.textContent = '▶ 開始自由盲彈';
      } else if (d.stage === 5 && d.stage5Sub !== 'drop') {
        startBtn.textContent = `▶ 開始 ${Math.round((d.stage5Speed || 0.75) * 100)}% 遮譜跟拍`;
      } else if (d.stage === 6) {
        startBtn.textContent = '▶ 開始一Take過';
      } else {
        startBtn.textContent = '▶ 開始';
      }
    }

    const pMetro = $ms('msPureMetro');
    if (pMetro) {
      pMetro.hidden = !isTempo;
      const isFlash = d.metroStyle === 'flash';
      pMetro.classList.toggle('flash', isFlash);
      pMetro.textContent = isFlash ? '💡 閃光拍' : '🪵 木魚拍';
    }
    const isDemo = !!(window.Practice && Practice.demoPreview);
    const pCal = $ms('msPureCal');
    if (pCal) {
      pCal.hidden = !isTempo;
      pCal.textContent = (window.Practice && Practice.formatLatencyLabel) ? Practice.formatLatencyLabel(true) : '🎯 校準';
    }
    const pDemo = $ms('msPureDemo');
    if (pDemo) {
      pDemo.hidden = !isTempo;
      pDemo.classList.toggle('on', isDemo);
      pDemo.textContent = isDemo ? '■ 停示範' : '🎧 示範';
    }
    const barCal = $ms('msCalStageBtn');
    if (barCal && window.Practice && Practice.formatLatencyLabel) {
      barCal.classList.toggle('cal-ok', !!Practice.latencyCalibrated);
      barCal.textContent = Practice.formatLatencyLabel(false);
    }
    const barDemo = $ms('msDemoStageBtn');
    if (barDemo) {
      barDemo.classList.toggle('demo-on', isDemo);
      barDemo.textContent = isDemo ? '■ 停示範・開練' : '🎧 先聽示範跟拍';
    }

    const runBtn = $ms('msStageActionBtn');
    if (runBtn) {
      if (running) {
        runBtn.textContent = '❚❚ 暫停目前練習';
      } else if (d.stage === 2 && d.stage2Sub === 'tempo') {
        runBtn.textContent = `▶ 開始睇譜跟拍（${Math.round((d.stage2Speed || 0.75) * 100)}% · 1 節預備拍）`;
      } else if (d.stage === 2) {
        runBtn.textContent = '▶ 開始無指法自由順彈（無拍子機）';
      } else if (d.stage === 4) {
        runBtn.textContent = d.stage4Sub === 'left' ? '▶ 開始單左手全曲盲彈（無拍子機）' : '▶ 開始全曲合手自由盲彈（無拍子機）';
      } else if (d.stage === 5 && d.stage5Sub !== 'drop') {
        runBtn.textContent = `▶ 開始 ${Math.round((d.stage5Speed || 0.75) * 100)}% 遮譜跟拍（1 節預備拍）`;
      } else if (d.stage === 6) {
        runBtn.textContent = '🎭 開始舞台全盲一 Take 過 (100%)';
      }
    }
  }

  function onRunStateChanged(running) {
    if (!st.active || !st.data) return;
    if (running) {
      const info = (window.Practice && Practice.getNextTargetInfo) ? Practice.getNextTargetInfo() : null;
      const rng = (window.Practice && Practice.getLoopBarRange) ? Practice.getLoopBarRange() : [0, 0];
      if (!info || info.bar <= (rng ? rng[0] : 0)) {
        st.clearedBars.clear();
        st.liveBar0 = rng ? rng[0] : 0;
        st.peekedThisPass = false;
        syncCurtains();
      }
    }
    syncPurePillRunState();
  }

  function notifyTempoNotStarted() {
    if (!st.active || !st.data) return;
    const now = performance.now();
    if (now - st.lastNotStartedWarnAt < 2300) return;
    const isFirst = st.lastNotStartedWarnAt === 0 || (now - st.lastNotStartedWarnAt > 12000);
    st.lastNotStartedWarnAt = now;

    showHintToast('⏸ 呢關係跟拍模式，仲未開始！請撳頂部綠色「▶ 開始」或按空白鍵（等 4 下預備拍）', 3600);
    const prStartBtn = $ms('prStart');
    if (prStartBtn) {
      prStartBtn.classList.add('ms-attn-pulse');
      setTimeout(() => prStartBtn.classList.remove('ms-attn-pulse'), 2800);
    }
    const pureBtn = $ms('msPureStart');
    if (pureBtn) pureBtn.classList.add('pulse');
    if (isFirst && window.VoiceCoach) {
      VoiceCoach.speak('呢關係跟拍練習，仲未開始！請先撳頂部綠色開始掣或者按空白鍵，等完預備拍先落手！', { level: 'cue' });
    }
  }

  function peekBars(bar0List, durationMs = 2000) {
    if (!st.active || !st.data) return;
    if (window.Practice && Practice.running) st.peekedThisPass = true;
    const svg = document.querySelector('#paper svg');
    for (const bar0 of bar0List) {
      if (bar0 == null || bar0 < 0) continue;
      if (st.peekingBars.has(bar0)) clearTimeout(st.peekingBars.get(bar0));
      if (svg) {
        svg.querySelectorAll(`[data-ms-bar="${bar0}"]`).forEach(el => el.classList.add('ms-peeking'));
      }
      const tid = setTimeout(() => {
        st.peekingBars.delete(bar0);
        const s2 = document.querySelector('#paper svg');
        if (s2) {
          s2.querySelectorAll(`[data-ms-bar="${bar0}"]`).forEach(el => el.classList.remove('ms-peeking'));
        }
      }, durationMs);
      st.peekingBars.set(bar0, tid);
    }
  }

  function resolveCurrentHintBar0() {
    if (window.Practice && typeof Practice.getNextTargetInfo === 'function') {
      const info = Practice.getNextTargetInfo();
      if (info && info.bar != null) return info.bar;
    }
    if (window.Practice && typeof Practice.getLoopBarRange === 'function') {
      const rng = Practice.getLoopBarRange();
      if (rng && rng.length) return rng[0];
    }
    if (st.data && st.data.chunks && st.data.chunks[st.data.activeChunkIdx]) {
      return st.data.chunks[st.data.activeChunkIdx].barA - 1;
    }
    return 0;
  }

  // Tier 1：👂 聽呢節 MIDI 聲音（靜音真琴模式下暫時放行播完呢 1 小節即恢復）
  async function playAudioHintBar(explicitBar0) {
    if (!st.active || !st.data || typeof S === 'undefined' || !S || !S.arr) return;
    if (st.audioHintPlaying) { stopAudioHint(); return; }
    const bar0 = explicitBar0 != null ? explicitBar0 : resolveCurrentHintBar0();
    const B = S.arr.B || 4;
    const s0 = bar0 * B * 4, s1 = (bar0 + 1) * B * 4;
    const info = (window.Practice && Practice.getNextTargetInfo) ? Practice.getNextTargetInfo() : null;
    const hand = (info && info.hand) || 'both';
    const spd = (info && info.speed) || 0.85;
    const bpm = (S.arr.bpm || 96) * spd;

    const list = [];
    if (hand === 'both' || hand === 'rh') {
      for (const n of (S.arr.rh || [])) if (n.s >= s0 && n.s < s1) list.push({ ...n, _h: 'RH' });
    }
    if (hand === 'both' || hand === 'lh') {
      for (const n of (S.arr.lh || [])) if (n.s >= s0 && n.s < s1) list.push({ ...n, _h: 'LH' });
    }
    if (!list.length) {
      showHintToast(`👂 第 ${bar0 + 1} 小節喺所選聲部係休止符`);
      return;
    }
    list.sort((a, b) => a.s - b.s || a.pitch - b.pitch);

    try {
      if (typeof AudioUnlock !== 'undefined') await AudioUnlock.start();
      if (typeof ensureSampler === 'function') await ensureSampler();
    } catch (e) {}
    if (typeof sampler === 'undefined' || !sampler) {
      showHintToast('⚠ 鋼琴音源載入中，請稍候再試');
      return;
    }

    let prevMute = false;
    try {
      if (typeof Tone !== 'undefined' && Tone.getDestination) {
        prevMute = !!Tone.getDestination().mute;
        if (prevMute) Tone.getDestination().mute = false;
      }
    } catch (e) {}
    st.audioHintPrevMute = prevMute;
    st.audioHintPlaying = true;
    if ($ms('msAudioHintBtn')) $ms('msAudioHintBtn').classList.add('playing');
    if ($ms('msPureAudio')) $ms('msPureAudio').classList.add('playing');

    const minS = list[0].s;
    const sw = q => (typeof window.swingQ === 'function') ? window.swingQ(q) : q;
    const qBase = sw(minS / 4);
    const spq = 60 / bpm;
    let maxEndMs = 500;

    for (const n of list) {
      const qS = sw(n.s / 4), qE = sw(n.e / 4);
      const startMs = Math.max(0, Math.round((qS - qBase) * spq * 1000)) + 40;
      const durSec = clamp((qE - qS) * spq * 0.94, 0.12, 2.2);
      const vel = clamp((n.vel || (n._h === 'RH' ? 84 : 62)) / 127, 0.25, 0.92);
      if (startMs + durSec * 1000 > maxEndMs) maxEndMs = startMs + durSec * 1000;
      const tid = setTimeout(() => {
        if (!st.audioHintPlaying) return;
        try { sampler.triggerAttackRelease(Tone.Frequency(n.pitch, 'midi').toNote(), durSec, undefined, vel); } catch (e) {}
      }, startMs);
      st.audioHintTimers.push(tid);
    }

    showHintToast(`👂 聽聲提示：第 ${bar0 + 1} 小節（聽完靠耳仔估返點彈！）`, Math.max(2200, maxEndMs + 400));
    const endTid = setTimeout(() => stopAudioHint(), Math.round(maxEndMs + 350));
    st.audioHintTimers.push(endTid);
  }

  // Tier 2：🔑 只閃一下下一粒起音
  function flashStartingNoteHint(isAuto) {
    if (!st.active || !st.data) return false;
    const info = (window.Practice && Practice.getNextTargetInfo) ? Practice.getNextTargetInfo() : null;
    if (!info || !info.targets || !info.targets.length) {
      showHintToast('🔑 撳「▶ 開始」後即可閃示下一粒起音');
      return false;
    }

    clearNoteFlash();
    const pitches = info.targets.map(t => t.pitch);
    if (window.Practice && typeof Practice.flashHintKeys === 'function') {
      Practice.flashHintKeys(pitches, 1450);
    }

    const svgByNoteId = (window.Practice && typeof Practice.getSvgByNoteId === 'function')
      ? Practice.getSvgByNoteId()
      : null;
    if (svgByNoteId) {
      for (const t of info.targets) {
        const els = svgByNoteId.get(t.id);
        if (els) els.forEach(el => { if (el && el.classList) el.classList.add('ms-note-flash'); });
      }
      st.noteFlashTimer = setTimeout(() => clearNoteFlash(), 1450);
    }

    const labels = info.targets.map(t => `${t.hand === 'RH' ? '右' : '左'} ${t.name}`).join(' ＋ ');
    const suffix = isAuto ? '（再卡先會揭簾，亦可撳 👂 聽聲提示）' : '（已於譜面及琴鍵閃亮 1.4 秒）';
    showHintToast(`🔑 下一粒起音（m${info.bar + 1}）：${labels} ${suffix}`, 2600);
    return true;
  }

  // Tier 3：👁 局部揭簾偷睇 2 秒
  function manualPeekCurrent(durationMs = 2200) {
    if (!st.active || !st.data || typeof S === 'undefined' || !S || !S.arr) return;
    const veilMap = getBarVeilMap();
    const covered = [...veilMap.keys()];
    if (!covered.length) return;
    const curBar = resolveCurrentHintBar0();
    if (veilMap.has(curBar)) {
      const near = covered.filter(b => b === curBar || b === curBar + 1);
      peekBars(near.length ? near : [curBar], durationMs);
      showHintToast(`👁 已局部揭開第 ${curBar + 1} 小節窗簾 2 秒`, 2000);
      return;
    }
    const rng = (window.Practice && Practice.getLoopBarRange) ? Practice.getLoopBarRange() : null;
    const targets = rng ? covered.filter(b => b >= rng[0] && b <= rng[1]) : covered;
    peekBars(targets.length ? targets : covered, durationMs);
    showHintToast('👁 已暫時揭開窗簾 2 秒', 2000);
  }

  function onStepHit(bar0) {
    if (bar0 == null) return;
    st.errStreakOnBar.delete(bar0);
    st.stallEscalationBar.delete(bar0);
  }

  function onPeekNeeded(bar0, reason) {
    if (!st.active || !st.data || st.data.stage < 3 || st.data.stage === 6) return;
    if (reason === 'stall') {
      const sc = (st.stallEscalationBar.get(bar0) || 0) + 1;
      st.stallEscalationBar.set(bar0, sc);
      if (sc === 1) {
        flashStartingNoteHint(true);
      } else {
        st.stallEscalationBar.set(bar0, 0);
        peekBars([bar0], 1900);
        showHintToast(`👁 第 ${bar0 + 1} 小節停頓較久，已自動揭簾偷睇 2 秒`, 2100);
      }
      return;
    }
    const cnt = (st.errStreakOnBar.get(bar0) || 0) + 1;
    st.errStreakOnBar.set(bar0, cnt);
    if (cnt === 2) {
      flashStartingNoteHint(true);
    } else if (cnt >= 4) {
      st.errStreakOnBar.set(bar0, 0);
      peekBars([bar0], 1900);
      showHintToast(`👁 第 ${bar0 + 1} 小節連錯，已自動揭簾偷睇 2 秒（亦可撳 👂 聽聲）`, 2200);
    }
  }

  /* ==================== 三、套用每個階段嘅單一變量專業配置 ==================== */
  function captureOriginalPrefsIfNeeded() {
    if (st.prevPrefs) return;
    const rollMode = document.body.classList.contains('roll-off')
      ? 'off'
      : document.body.classList.contains('roll-keys') ? 'keys' : 'on';
    const fingerMode = (typeof S !== 'undefined' && S && S.show && S.show.fingerMode) || 'smart';
    const metronome = !!(typeof S !== 'undefined' && S && S.metronome);
    const softWoodblock = !!(typeof S !== 'undefined' && S && S._softWoodblock);
    const flashOn = !!(window.TunerFlash && TunerFlash.flashOn);
    st.prevPrefs = { rollMode, fingerMode, metronome, softWoodblock, flashOn };
  }

  function restoreOriginalPrefs() {
    if (!st.prevPrefs) return;
    const { rollMode, fingerMode, metronome, softWoodblock, flashOn } = st.prevPrefs;
    st.prevPrefs = null;
    if (typeof S !== 'undefined' && S) {
      S.metronome = metronome;
      S._softWoodblock = softWoodblock;
      if ($ms('prMetro')) $ms('prMetro').checked = metronome;
      if ($ms('metro')) $ms('metro').checked = metronome;
    }
    if (window.TunerFlash && typeof TunerFlash.setFlash === 'function') TunerFlash.setFlash(flashOn);
    if (typeof window.applyFingerMode === 'function') window.applyFingerMode(fingerMode);
    if (typeof window.setRoll === 'function') window.setRoll(rollMode);
  }

  function clearTransitionTimer() {
    if (st.transitionTimer) {
      clearTimeout(st.transitionTimer);
      st.transitionTimer = null;
    }
  }

  function createReviewSession(stageNum) {
    return {
      stage: stageNum,
      chunkHits: new Map(), // idx -> 本輪重溫次數（Stage 1: 0..2；Stage 3: 0..3）
      doneChunks: new Set(),
      doneSubs: new Set(),
      doneDrops: new Set()
    };
  }

  // v83 修復「揀中間一組練完亂彈返第 1 節」：嚴格先由目前位置之後順序搵下一組未完成，到尾先環繞補前面未完成組塊！
  function findNextUnfinishedInOrder(orderIdxs, curChunkIdx, isDoneFn) {
    if (!orderIdxs || !orderIdxs.length) return -1;
    const curPos = orderIdxs.indexOf(curChunkIdx);
    const startAfter = curPos >= 0 ? curPos + 1 : 0;
    for (let p = startAfter; p < orderIdxs.length; p++) {
      if (!isDoneFn(orderIdxs[p])) return orderIdxs[p];
    }
    for (let p = 0; p < Math.max(0, curPos); p++) {
      if (!isDoneFn(orderIdxs[p])) return orderIdxs[p];
    }
    return -1;
  }

  function toggleFreePractice() {
    if (!st.data) return;
    clearTransitionTimer();
    st.data.freePractice = !st.data.freePractice;
    saveSongData();
    applyStageConfiguration(st.data.stage, {
      chunkIdx: st.data.activeChunkIdx,
      sub: st.data.stage === 2 ? st.data.stage2Sub : (st.data.stage === 4 ? st.data.stage4Sub : (st.data.stage === 5 ? st.data.stage5Sub : undefined)),
      dropIdx: st.data.stage === 5 && st.data.stage5Sub === 'drop' ? st.data.activeDropIdx : undefined,
      autoStart: false,
      keepReview: true,
      silentToast: true
    });
    showHintToast(st.data.freePractice
      ? '🔓 已開啟「自由揀練模式」：鍾意點邊關、邊組、邊層遮譜就狂練，絕唔自動跳走或催你升級！'
      : '🚀 已切回「闖關／完整重走模式」：順住全曲過關並達標自動提議升級！', 3400);
  }

  function ensureFingerMode(mode) {
    if (typeof window.applyFingerMode !== 'function') return;
    const cur = (typeof S !== 'undefined' && S && S.show) ? S.show.fingerMode : null;
    if (cur !== mode) window.applyFingerMode(mode);
  }

  function ensureRollMode(mode) {
    if (typeof window.setRoll !== 'function') return;
    const cur = document.body.classList.contains('roll-off')
      ? 'off'
      : (document.body.classList.contains('roll-keys') ? 'keys' : 'on');
    if (cur !== mode) window.setRoll(mode);
  }

  function isStageMastered(stageNum, d) {
    if (!d) return false;
    if (stageNum === 1) return Array.isArray(d.chunks) && d.chunks.length > 0 && d.chunks.every(c => (c.s1Hits || 0) >= 2);
    if (stageNum === 2) return !!(d.stage2FreeDone && d.stage2TempoDone);
    if (stageNum === 3) return Array.isArray(d.chunks) && d.chunks.length > 0 && d.chunks.every(c => (c.s3Hits || 0) >= 3);
    if (stageNum === 4) return !!(d.stage4FreeBothDone && d.stage4LeftDone);
    if (stageNum === 5) {
      const need = Math.min(3, (d.dropPoints || []).length);
      return !!d.stage5TempoDone && (d.dropPoints || []).filter(x => x.passed).length >= need;
    }
    if (stageNum === 6) return !!d.graduated;
    return false;
  }

  function resetCurrentStageProgress() {
    if (!st.data) return;
    const d = st.data;
    const s = d.stage;
    const sMeta = STAGES[s - 1] || STAGES[0];
    if (!confirm(`確定只重設「${sMeta.short}」呢一關嘅進度？（其他關卡成績會完整保留）`)) return;
    clearTransitionTimer();
    st.reviewSession = null;
    if (s === 1) {
      (d.chunks || []).forEach(c => { c.s1Hits = 0; });
      d.activeChunkIdx = 0;
    } else if (s === 2) {
      d.stage2FreeDone = false;
      d.stage2TempoDone = false;
      d.stage2Sub = 'free';
    } else if (s === 3) {
      (d.chunks || []).forEach(c => { c.s3Hits = 0; });
      d.activeChunkIdx = 0;
    } else if (s === 4) {
      d.stage4FreeBothDone = false;
      d.stage4LeftDone = false;
      d.stage4Sub = 'both';
    } else if (s === 5) {
      d.stage5TempoDone = false;
      d.stage5Sub = 'tempo';
      (d.dropPoints || []).forEach(dp => { dp.passed = false; });
    } else if (s === 6) {
      d.graduated = false;
      d.stage6BestAcc = 0;
    }
    applyStageConfiguration(s, { autoStart: false, silentToast: true });
    showHintToast(`↺ 已重設「${sMeta.short}」本關進度，由頭再練！（其他關卡紀錄已保留）`, 2600);
  }

  function setMetroStyle(style) {
    if (!st.data) return;
    st.data.metroStyle = style === 'flash' ? 'flash' : 'soft';
    saveSongData();
    if (isCurrentModeTempo()) {
      const wasRun = !!(window.Practice && Practice.running);
      applyStageConfiguration(st.data.stage, { autoStart: wasRun, keepReview: true, silentToast: true });
      showHintToast(st.data.metroStyle === 'flash'
        ? '💡 已切換：靜音閃光拍（無嘀嘀聲，純畫面邊框柔和打拍）'
        : '🪵 已切換：柔和木魚拍子聲（溫和不刺耳，靜音真琴模式下亦清晰聽見）', 2400);
    } else {
      renderUI();
    }
  }

  function applyStageConfiguration(stageNum, opts = {}) {
    if (!st.data || typeof S === 'undefined' || !S || !S.arr) return;
    clearTransitionTimer();
    if (window.Practice && Practice.demoPreview && Practice.stopTempoDemo) Practice.stopTempoDemo({ silent: true });
    const sNum = clamp(Math.round(stageNum || 1), 1, 6);
    st.data.stage = sNum;
    if (sNum > st.data.highestStage) st.data.highestStage = sNum;
    st.lowAccStreak = 0;
    st.peekedThisPass = false;
    st.s3ChunkFailStreak = 0;
    st.errStreakOnBar.clear();
    st.stallEscalationBar.clear();
    clearCurtains();

    const chunks = st.data.chunks || buildSongChunks();
    st.data.chunks = chunks;
    const total = S.arr.totalBars || 1;
    const mStyle = st.data.metroStyle === 'flash' ? 'flash' : 'soft';

    // v83 修復：自由揀練模式下唔強建重溫輪次；闖關模式下進入已過關 Stage 1–5 則建立完整重走輪次（包含 Stage 3 三步漸隱！）
    const alreadyMastered = !st.data.freePractice && sNum <= 5 && isStageMastered(sNum, st.data);
    if (alreadyMastered) {
      if (!(opts.keepReview && st.reviewSession && st.reviewSession.stage === sNum)) {
        st.reviewSession = createReviewSession(sNum);
      }
    } else {
      st.reviewSession = null;
    }
    const inReview = !!(st.reviewSession && st.reviewSession.stage === sNum);
    let prCfg = {};

    if (sNum === 1) {
      // Stage 1：築基組塊（有指法＋可 F2 示範手・無拍子機；v82 唔重覆重繪避免換組閃屏）
      ensureFingerMode('all');
      ensureRollMode('on');
      let idx = st.data.freePractice
        ? clamp(st.data.activeChunkIdx || 0, 0, Math.max(0, chunks.length - 1))
        : (inReview
            ? (chunks.findIndex((_, i) => !st.reviewSession.doneChunks.has(i)))
            : chunks.findIndex(c => (c.s1Hits || 0) < 2));
      if (idx < 0) idx = 0;
      if (opts.chunkIdx != null) idx = clamp(opts.chunkIdx, 0, chunks.length - 1);
      st.data.activeChunkIdx = idx;
      const ch = chunks[idx];
      prCfg = {
        mode: 'wait', hand: 'both', speed: 0.80, metroStyle: 'off',
        loopOn: true, loopA: ch.barA, loopB: ch.barB,
        seamOn: true, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice, fromTransition: !!opts.fromTransition
      };
    } else if (sNum === 2) {
      // Stage 2：先試煉 A（無指法自由順彈・無拍子機）→ 過關先去試煉 B（睇譜加拍子機鎖節奏）
      if (window.GhostHands && GhostHands.enabled) GhostHands.setEnabled(false, { silent: true });
      ensureFingerMode('off');
      ensureRollMode('off');
      if (opts.speed != null) {
        st.data.stage2Speed = opts.speed;
        st.data.stage2Sub = 'tempo';
      } else if (opts.sub) {
        st.data.stage2Sub = opts.sub === 'tempo' ? 'tempo' : 'free';
      } else if (inReview) {
        st.data.stage2Sub = st.reviewSession.doneSubs.has('free') ? 'tempo' : 'free';
      } else if (st.data.stage2FreeDone && !st.data.stage2TempoDone) {
        st.data.stage2Sub = 'tempo';
      } else if (!st.data.stage2FreeDone) {
        st.data.stage2Sub = 'free';
      }
      const is2Tempo = st.data.stage2Sub === 'tempo';
      const spd2 = is2Tempo ? (st.data.stage2Speed || 0.75) : 0.85;
      prCfg = {
        mode: is2Tempo ? 'tempo' : 'wait',
        hand: 'both',
        speed: spd2,
        metroStyle: is2Tempo ? mStyle : 'off',
        loopOn: false, loopA: 1, loopB: total,
        seamOn: false, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice
      };
    } else if (sNum === 3) {
      // Stage 3：三步漸隱逐組背（無拍子機：淡化 → 隔節遮 → 全遮）
      if (window.GhostHands && GhostHands.enabled) GhostHands.setEnabled(false, { silent: true });
      ensureFingerMode('off');
      ensureRollMode('off');
      const orderIdxs = st.data.backwardOrder
        ? chunks.map((_, i) => chunks.length - 1 - i)
        : chunks.map((_, i) => i);
      let idx = st.data.freePractice
        ? clamp(st.data.activeChunkIdx || 0, 0, Math.max(0, chunks.length - 1))
        : (inReview
            ? (orderIdxs.find(i => !st.reviewSession.doneChunks.has(i)) ?? orderIdxs[0] ?? 0)
            : orderIdxs.find(i => (chunks[i].s3Hits || 0) < 3));
      if (idx == null) idx = orderIdxs[0] || 0;
      if (opts.chunkIdx != null) idx = clamp(opts.chunkIdx, 0, chunks.length - 1);
      st.data.activeChunkIdx = idx;
      const ch = chunks[idx];
      prCfg = {
        mode: 'wait', hand: 'both', speed: 0.85, metroStyle: 'off',
        loopOn: true, loopA: ch.barA, loopB: ch.barB,
        seamOn: true, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice, fromTransition: !!opts.fromTransition
      };
    } else if (sNum === 4) {
      // Stage 4：全曲全遮自由盲彈（無拍子機！試煉 A 合手全曲串連 ＋ 試煉 B 單左手全曲盲彈）
      if (window.GhostHands && GhostHands.enabled) GhostHands.setEnabled(false, { silent: true });
      ensureFingerMode('off');
      ensureRollMode('off');
      if (opts.sub) st.data.stage4Sub = opts.sub;
      else if (inReview) st.data.stage4Sub = st.reviewSession.doneSubs.has('both') ? 'left' : 'both';
      else if (st.data.stage4FreeBothDone && !st.data.stage4LeftDone) st.data.stage4Sub = 'left';
      else if (!st.data.stage4FreeBothDone) st.data.stage4Sub = 'both';
      const isLeft = st.data.stage4Sub === 'left';
      prCfg = {
        mode: 'wait',
        hand: isLeft ? 'lh' : 'both',
        speed: isLeft ? 0.80 : 0.85,
        metroStyle: 'off',
        loopOn: false, loopA: 1, loopB: total,
        seamOn: false, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice
      };
    } else if (sNum === 5) {
      // Stage 5：遮譜跟拍 ＋ 空降點抽考（合體試煉！）
      if (window.GhostHands && GhostHands.enabled) GhostHands.setEnabled(false, { silent: true });
      ensureFingerMode('off');
      ensureRollMode('off');
      const drops = st.data.dropPoints || buildDropPoints(chunks);
      st.data.dropPoints = drops;
      const needDrops = Math.min(3, drops.length);
      const dropsDone = drops.filter(x => x.passed).length >= needDrops;

      if (opts.sub) st.data.stage5Sub = opts.sub;
      else if (opts.dropIdx != null || opts.randomDrop) st.data.stage5Sub = 'drop';
      else if (inReview) st.data.stage5Sub = st.reviewSession.doneSubs.has('tempo') ? 'drop' : 'tempo';
      else if (st.data.stage5TempoDone && !dropsDone) st.data.stage5Sub = 'drop';
      else if (!st.data.stage5TempoDone) st.data.stage5Sub = 'tempo';

      if (opts.speed != null) st.data.stage5Speed = opts.speed;

      if (st.data.stage5Sub === 'drop') {
        let dIdx = (opts.dropIdx != null) ? clamp(opts.dropIdx, 0, drops.length - 1) : st.data.activeDropIdx;
        if (opts.randomDrop) dIdx = pickNextRandomDropIdx(drops, dIdx, inReview ? st.reviewSession.doneDrops : null);
        st.data.activeDropIdx = clamp(dIdx || 0, 0, drops.length - 1);
        const dp = drops[st.data.activeDropIdx];
        prCfg = {
          mode: 'wait', hand: 'both', speed: 0.90, metroStyle: 'off',
          loopOn: true, loopA: dp.barA, loopB: dp.barB,
          seamOn: true, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice, fromTransition: !!opts.fromTransition
        };
        if (window.VoiceCoach && !opts.silentVoice && !opts.keepVoice) {
          VoiceCoach.speak(`安全空降點抽考！唔睇譜，直接由第 ${dp.barA} 小節落手開始！`, { level: 'cue' });
        }
      } else {
        const spd5 = st.data.stage5Speed || 0.75;
        prCfg = {
          mode: 'tempo', hand: 'both', speed: spd5, metroStyle: mStyle,
          loopOn: false, loopA: 1, loopB: total,
          seamOn: false, oneTake: false, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice
        };
      }
    } else if (sNum === 6) {
      // Stage 6：舞台全盲一 Take 過（100% 原速、全譜遮簾；v82 修復：唔會搶跑倒數，等你按開始先倒數！）
      if (window.GhostHands && GhostHands.enabled) GhostHands.setEnabled(false, { silent: true });
      ensureFingerMode('off');
      ensureRollMode('off');
      prCfg = {
        mode: 'tempo', hand: 'both', speed: 1.0, metroStyle: mStyle,
        loopOn: false, loopA: 1, loopB: total,
        seamOn: false, oneTake: true, autoStart: !!opts.autoStart, keepVoice: !!opts.keepVoice
      };
    }

    saveSongData();
    if (window.Practice && typeof Practice.configureForMemory === 'function') {
      Practice.configureForMemory(prCfg);
    }
    setTimeout(() => {
      syncCurtains();
      syncPurePillRunState();
    }, 70);
    renderUI();

    if (!opts.autoStart && !opts.silentToast) {
      const revPrefix = inReview ? '🔄 重溫模式（保留原進度，逐段順行唔秒升）· ' : '';
      if (sNum === 1 && inReview) {
        showHintToast(`${revPrefix}由第 1 組 m1–4 開始順序重溫全曲（或撳「↺ 重練本關」清零本關）`, 4200);
      } else if (sNum === 2) {
        if (st.data.stage2Sub === 'tempo') {
          const pct = Math.round((st.data.stage2Speed || 0.75) * 100);
          showHintToast(`${revPrefix}🥁 Stage 2 試煉 B（睇譜跟拍 ${pct}%）：撳綠色「▶ 開始」或空白鍵，趁仲睇住譜鎖穩全曲拍子！`, 4000);
        } else {
          showHintToast(`${revPrefix}🔧 Stage 2 試煉 A（無指法・無拍子機）：直接落鍵按自己節奏由頭順彈到尾，過關先再加拍子機！`, 4000);
        }
      } else if (sNum === 3 && inReview) {
        showHintToast(`${revPrefix}Stage 3 順序重溫全曲遮譜盲彈（或撳「↺ 重練本關」由淡化重新開始）`, 4200);
      } else if (sNum === 4) {
        const msg4 = st.data.stage4Sub === 'left'
          ? `${revPrefix}🤚 Stage 4 單左手自由盲彈（無拍子機）：直接落鍵即開跑，彈過每節窗簾自動解鎖變綠！`
          : `${revPrefix}🔗 Stage 4 全曲合手自由盲彈（無拍子機）：直接落鍵按自己節奏由頭盲彈到尾，彈過每節即刻解鎖變綠！`;
        showHintToast(msg4, 4200);
      } else if (sNum === 5 && st.data.stage5Sub !== 'drop') {
        const pct5 = Math.round((st.data.stage5Speed || 0.75) * 100);
        showHintToast(`${revPrefix}⏱️ Stage 5 遮譜跟拍（${pct5}%）：撳綠色「▶ 開始」或空白鍵，紅線置頂帶拍、彈過每節自動解鎖！`, 4200);
      } else if (sNum === 6) {
        showHintToast('🏆 Stage 6 舞台全盲總驗收（100% 原速）：準備好先撳綠色「▶ 開始一Take過」或按空白鍵，唔會搶跑！', 4200);
      }
    }
  }

  function pickNextRandomDropIdx(drops, curIdx, reviewDoneSet) {
    if (!drops || drops.length <= 1) return 0;
    const isDone = i => reviewDoneSet ? reviewDoneSet.has(i) : !!drops[i].passed;
    const unpassed = drops.map((_, i) => i).filter(i => !isDone(i) && i !== curIdx);
    const pool = unpassed.length ? unpassed : drops.map((_, i) => i).filter(i => i !== curIdx);
    return pool[Math.floor(Math.random() * pool.length)] || 0;
  }

  /* ==================== 四、自動評分追蹤 → 彈出「人手確認升級」或「溫柔退級」 ==================== */
  function getStage3OrderIdxs(d) {
    const chunks = (d && d.chunks) || [];
    return d && d.backwardOrder
      ? chunks.map((_, i) => chunks.length - 1 - i)
      : chunks.map((_, i) => i);
  }

  function jumpNextTarget() {
    if (!st.active || !st.data) return false;
    clearTransitionTimer();
    const d = st.data;
    if (d.stage === 1 || d.stage === 3) {
      const orderIdxs = d.stage === 3 ? getStage3OrderIdxs(d) : d.chunks.map((_, i) => i);
      if (!orderIdxs.length) return false;
      const pos = orderIdxs.indexOf(d.activeChunkIdx);
      const nextPos = pos >= 0 ? (pos + 1) : 0;
      if (nextPos >= orderIdxs.length) {
        const cur = d.chunks[d.activeChunkIdx];
        const msg = d.stage === 3 && d.backwardOrder
          ? `已經倒推到最頭一組（第 ${cur.barA}–${cur.barB} 小節）喇！`
          : `已經係最後一組（第 ${cur.barA}–${cur.barB} 小節）喇！`;
        if (window.VoiceCoach) VoiceCoach.speak(msg, { level: 'cue' });
        if (typeof flashT === 'function') flashT(msg);
        return true;
      }
      const nextIdx = orderIdxs[nextPos];
      const nxt = d.chunks[nextIdx];
      applyStageConfiguration(d.stage, { chunkIdx: nextIdx, autoStart: true, keepReview: true });
      const dirWord = (d.stage === 3 && d.backwardOrder) ? '倒推去上一組' : '切去下一組';
      if (window.VoiceCoach) VoiceCoach.speak(`${dirWord}，第 ${nxt.barA} 至 ${nxt.barB} 小節，準備好就開始！`, { level: 'cue' });
      return true;
    }
    if (d.stage === 5 && d.stage5Sub === 'drop') {
      applyStageConfiguration(5, { sub: 'drop', randomDrop: true, autoStart: true, keepReview: true });
      return true;
    }
    return false;
  }


  // v85 老師具體診斷語句產生器：精準講出錯幾粒音、邊一小節邊隻手出錯、搶拍／拖拍定停頓，絕唔含糊沉默！
  function describePassIssueHK(passSnap, acc, wrong, isTempo) {
    const diag = (window.VoiceCoach && typeof VoiceCoach.analyzePassForCoaching === 'function')
      ? VoiceCoach.analyzePassForCoaching(passSnap)
      : null;
    const parts = [];
    if (wrong > 0) {
      let loc = '';
      if (diag && diag.weakBar) {
        const handWord = diag.dominantErrHand === 'LH' ? '左手' : (diag.dominantErrHand === 'RH' ? '右手' : '');
        loc = `主要喺第 ${diag.weakBar} 小節${handWord}`;
      }
      parts.push(loc ? `彈錯咗 ${wrong} 粒音，${loc}` : `彈錯咗 ${wrong} 粒音`);
    } else {
      parts.push(`準確率 ${acc}%`);
    }
    if (isTempo && diag) {
      if (diag.timingTendency === 'rush') parts.push('整體有少少搶拍');
      else if (diag.timingTendency === 'drag') parts.push('節奏略慢咗少少');
    } else if (diag && diag.stalls >= 2) {
      parts.push('換小節位有少少停頓');
    }
    return parts.join('，');
  }

  function onPassFinished(passSnap, meta) {
    if (!st.active || !st.data) return { handled: false };
    clearTransitionTimer();
    const acc = meta.acc != null ? meta.acc : 0;
    const wrong = meta.wrong != null ? meta.wrong : 0;
    const didPeek = !!st.peekedThisPass;
    st.peekedThisPass = false;
    const d = st.data;
    const stage = d.stage;
    const rev = (!d.freePractice && st.reviewSession && st.reviewSession.stage === stage) ? st.reviewSession : null;

    const totalB = (typeof S !== 'undefined' && S && S.arr && S.arr.totalBars) || d.totalBars || 1;
    const rng = Array.isArray(meta.range) ? meta.range : [1, totalB];
    const isPartialLoop = !!meta.loopOn || (rng[0] > 1 || rng[1] < totalB);

    // v83 🔓 自由揀練模式（Stage 1–5）：鍾意點邊組／邊關就反覆練，絕唔自動跳走亦絕唔彈窗催升級或退級！
    if (d.freePractice && stage <= 5) {
      const isLoopStage = !!meta.loopOn;
      const scopeTxt = isLoopStage ? `第 ${rng[0]}–${rng[1]} 小節` : '全曲';
      return {
        handled: true,
        restartLoop: isLoopStage,
        resetToStart: !isLoopStage,
        feedback: `🔓 自由揀練完成（${scopeTxt} · 準確率 ${acc}%）· 隨時可再彈多次，或手動點其他組塊／關卡`,
        fbKind: acc >= PASS_ACC ? 'ok' : 'info',
        voice: acc >= PASS_ACC
          ? `自由練習準確率 ${acc} 分，彈得好穩！想再練多轉隨時繼續。`
          : `自由練習今次 ${acc} 分，唔使急，想重彈幾多次都得！`
      };
    }

    // v83 修復：全曲試煉（Stage 2A/2B、4A/4B、5A）中途若臨時開咗局部 4 小節循環補弱，只計局部特訓，絕唔誤判為全曲過關！
    const isFullSongStage = (stage === 2) || (stage === 4) || (stage === 5 && d.stage5Sub !== 'drop');
    if (isFullSongStage && isPartialLoop) {
      return {
        handled: true,
        restartLoop: !!meta.loopOn,
        resetToStart: !meta.loopOn,
        feedback: `🔁 局部特訓完成（m${rng[0]}–${rng[1]} · 準確率 ${acc}%）· 練熟後按左下「🔓 解鎖循環」彈完整首歌先算過關！`,
        fbKind: acc >= PASS_ACC ? 'ok' : 'info',
        voice: `局部第 ${rng[0]} 至 ${rng[1]} 小節今次 ${acc} 分！練熟記得解鎖循環彈晒全曲先算過關。`
      };
    }

    // 追蹤連續挫敗（連續 2 次 < 75%）→ 溫柔建議可以退返上一級鞏固
    if (acc < 75 && stage > 1 && stage <= 5) {
      st.lowAccStreak++;
      if (st.lowAccStreak >= 2) {
        st.lowAccStreak = 0;
        openConfirmModal({
          kind: 'rollback',
          targetStage: stage - 1,
          acc,
          headline: `呢關暫時有少少吃力（準確率 ${acc}%）`,
          summary: `背譜最忌硬衝令手勢變形！你可以揀退返去「${STAGES[stage - 2].short}」穩固多兩轉再挑戰，或者繼續留喺呢度慢練。`
        });
        return {
          handled: true,
          restartLoop: false,
          resetToStart: true,
          feedback: `呢關暫時有少少吃力（${acc}%），可選擇退回上一級鞏固或繼續慢練`,
          fbKind: 'info',
          voice: `今次有少少吃力，唔緊要，可以揀退返上一級鞏固下再上！`
        };
      }
    } else if (acc >= PASS_ACC) {
      st.lowAccStreak = 0;
    }

    if (stage === 1) {
      const ch = d.chunks[d.activeChunkIdx];
      if (!ch) return { handled: true, restartLoop: true };
      const orderIdxs = d.chunks.map((_, i) => i);
      const cleanS1 = isChunkCleanPass(acc, wrong);
      if (cleanS1) {
        if (rev) {
          const rHits = Math.min(2, (rev.chunkHits.get(d.activeChunkIdx) || 0) + 1);
          rev.chunkHits.set(d.activeChunkIdx, rHits);
          if (rHits >= 2) rev.doneChunks.add(d.activeChunkIdx);
          renderUI();
          if (rHits < 2) {
            return {
              handled: true,
              restartLoop: true,
              feedback: `🔄 重溫 ${ch.label} 乾淨達標 1/2（${acc}% · 錯${wrong}），連續再穩彈 1 次即進下一組！`,
              fbKind: 'ok',
              voice: `重溫第 ${ch.barA} 至 ${ch.barB} 小節乾淨過第 1 次，${acc} 分！連續再穩彈 1 次就進下一組。`
            };
          }
          const nextIdx = findNextUnfinishedInOrder(orderIdxs, d.activeChunkIdx, i => rev.doneChunks.has(i));
          if (nextIdx >= 0) {
            const nxt = d.chunks[nextIdx];
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 1) applyStageConfiguration(1, { chunkIdx: nextIdx, autoStart: true, keepReview: true, keepVoice: true, fromTransition: true });
            }, 1150);
            return {
              handled: true,
              restartLoop: false,
              pendingTransition: true,
              feedback: `🔄 重溫 ${ch.label} 連過 2/2（${acc}% · 已重溫 ${rev.doneChunks.size}/${d.chunks.length} 組）→ 下一組 ${nxt.label}`,
              fbKind: 'ok',
              voice: `重溫第 ${ch.barA} 至 ${ch.barB} 小節連過兩次！切去下一組第 ${nxt.barA} 至 ${nxt.barB} 小節！`
            };
          }
          st.reviewSession = null;
          proposeUpgrade(2, `🎉 Stage 1 全曲 ${d.chunks.length} 組組塊已經完整重溫過關（今次 ${acc}%）！要唔要返去 Stage 2 繼續？`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }

        ch.s1Hits = Math.min(2, (ch.s1Hits || 0) + 1);
        saveSongData();
        renderUI();
        const allDone = d.chunks.every(c => (c.s1Hits || 0) >= 2);
        if (allDone) {
          proposeUpgrade(2, `全曲 ${d.chunks.length} 組組塊已經全部連續 2 次乾淨達標（今次 ${acc}%）！下一步先拆走指法同示範手（唔開拍子機）自由順彈全曲，過關先再加拍子機。`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }
        if (ch.s1Hits >= 2) {
          const nextIdx = findNextUnfinishedInOrder(orderIdxs, d.activeChunkIdx, i => (d.chunks[i].s1Hits || 0) >= 2);
          if (nextIdx >= 0) {
            const nxt = d.chunks[nextIdx];
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 1) applyStageConfiguration(1, { chunkIdx: nextIdx, autoStart: true, keepVoice: true, fromTransition: true });
            }, 1150);
            return {
              handled: true,
              restartLoop: false,
              pendingTransition: true,
              feedback: `🎉 ${ch.label} 連過 2/2（${acc}% · 錯${wrong}）！自動切去下一組 ${nxt.label}`,
              fbKind: 'ok',
              voice: `第 ${ch.barA} 至 ${ch.barB} 小節連續兩次乾淨過關！自動切去下一組第 ${nxt.barA} 至 ${nxt.barB} 小節！`
            };
          }
        }
        return {
          handled: true,
          restartLoop: true,
          feedback: `✓ ${ch.label} 乾淨達標 1/2（${acc}% · 錯${wrong}），連續再穩彈 1 次即進下一組！`,
          fbKind: 'ok',
          voice: `第 ${ch.barA} 至 ${ch.barB} 小節達標第 1 次，${acc} 分！保持手感連續再穩彈 1 次就過關。`
        };
      }

      // v84 嚴格築基強制重彈：未達 ≥92% 或錯超過 1 粒 → 連勝歸零（1/2 → 0/2），強制重彈呢 4 小節！
      let hadStreak = false;
      if (rev) {
        hadStreak = (rev.chunkHits.get(d.activeChunkIdx) || 0) > 0 && !rev.doneChunks.has(d.activeChunkIdx);
        if (hadStreak) rev.chunkHits.set(d.activeChunkIdx, 0);
        renderUI();
      } else if ((ch.s1Hits || 0) === 1) {
        hadStreak = true;
        ch.s1Hits = 0;
        saveSongData();
        renderUI();
      }
      const issueS1 = describePassIssueHK(passSnap, acc, wrong, false);
      const reasonTxt = wrong > CHUNK_MAX_WRONG ? `錯咗 ${wrong} 粒（${acc}%）` : `準確率 ${acc}%（錯 ${wrong} 粒）`;
      if (hadStreak) {
        return {
          handled: true,
          restartLoop: true,
          important: true,
          feedback: `🔄 連對歸零 (0/2)！${ch.label} 今次${issueS1}（${acc}% · 標準 ≥${CHUNK_ACC}% 且最多錯 1 粒），強制重彈呢 4 小節！`,
          fbKind: 'err',
          voice: `等陣先！今次${issueS1}，連對要歸零重計，所以我哋返去第 ${ch.barA} 至 ${ch.barB} 小節再穩彈多一次！`
        };
      }
      return {
        handled: true,
        restartLoop: true,
        important: true,
        feedback: `🔁 強制重彈 ${ch.label}：今次${issueS1}（${acc}% · 標準 ≥${CHUNK_ACC}% 且最多錯 1 粒），練乾淨先過下一組！`,
        fbKind: 'info',
        voice: `今次${issueS1}，得 ${acc} 分，未達過關標準，所以要重彈一次第 ${ch.barA} 至 ${ch.barB} 小節練穩佢！`
      };
    }

    if (stage === 2) {
      const is2Tempo = d.stage2Sub === 'tempo';
      const reqS2 = is2Tempo ? TEMPO_FULL_ACC : FREE_FULL_ACC;
      if (acc >= reqS2) {
        if (rev) {
          rev.doneSubs.add(is2Tempo ? 'tempo' : 'free');
          renderUI();
          if (rev.doneSubs.has('free') && rev.doneSubs.has('tempo')) {
            st.reviewSession = null;
            proposeUpgrade(3, `🎉 Stage 2（拆拐杖自由順彈 ＋ 睇譜跟拍）完整重溫過關（今次 ${acc}%）！要唔要繼續升去 Stage 3？`);
            return { handled: true, restartLoop: false, suppressVoice: true };
          }
          const remSub = rev.doneSubs.has('free') ? 'tempo' : 'free';
          st.transitionTimer = setTimeout(() => {
            st.transitionTimer = null;
            if (st.active && st.data && st.data.stage === 2) applyStageConfiguration(2, { sub: remSub, autoStart: false, keepReview: true, keepVoice: true, silentToast: true });
          }, 950);
          return {
            handled: true,
            restartLoop: false,
            resetToStart: true,
            pendingTransition: true,
            feedback: remSub === 'tempo'
              ? `🔄 重溫試煉 A 過關（${acc}%）！已切去「🥁 試煉 B：睇譜加拍子機」，撳綠色開始掣即開跑！`
              : `🔄 重溫試煉 B 過關（${acc}%）！已切去「🔧 試煉 A：無指法自由順彈」，直接落鍵即開始！`,
            fbKind: 'ok',
            voice: remSub === 'tempo'
              ? `重溫無指法自由順彈過關喇，${acc} 分！而家切去睇譜跟拍重溫埋拍子！`
              : `重溫睇譜跟拍過關喇，${acc} 分！而家切去無指法自由順彈！`
          };
        }

        if (is2Tempo) d.stage2TempoDone = true;
        else d.stage2FreeDone = true;
        saveSongData();
        renderUI();
        if (d.stage2FreeDone && d.stage2TempoDone) {
          proposeUpgrade(3, `太叻喇！Stage 2 兩項試煉（拆拐杖自由順彈 ＋ 睇譜跟拍鎖節奏）全部過關（今次 ${acc}%）！手型同拍子都穩晒，準備好進入 Stage 3「三步漸隱」輕鬆背譜！`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }
        const remSub = d.stage2FreeDone ? 'tempo' : 'free';
        st.transitionTimer = setTimeout(() => {
          st.transitionTimer = null;
          if (st.active && st.data && st.data.stage === 2) applyStageConfiguration(2, { sub: remSub, autoStart: false, keepVoice: true, silentToast: true });
        }, 950);
        if (remSub === 'tempo') {
          return {
            handled: true,
            restartLoop: false,
            resetToStart: true,
            pendingTransition: true,
            feedback: `🎉 Stage 2 試煉 A（拆拐杖自由順彈）過關（${acc}%）！已切去「🥁 試煉 B：睇譜加拍子機」，撳綠色「▶ 開始」即鎖穩節奏！`,
            fbKind: 'ok',
            voice: `拆走指法都順彈過關喇，${acc} 分！而家加入拍子機鎖穩全曲節奏，準備好撳綠色開始掣！`
          };
        }
        return {
          handled: true,
          restartLoop: false,
          resetToStart: true,
          pendingTransition: true,
          feedback: `🎉 Stage 2 試煉 B（睇譜跟拍）過關（${acc}%）！仲差「🔧 試煉 A：無指法自由順彈」，直接落鍵即開始！`,
          fbKind: 'ok',
          voice: `睇譜跟拍過關喇，${acc} 分！仲差無指法自由順彈，準備好直接落鍵！`
        };
      }
      const issueS2 = describePassIssueHK(passSnap, acc, wrong, is2Tempo);
      if (is2Tempo) {
        return {
          handled: true,
          restartLoop: false,
          resetToStart: true,
          important: true,
          feedback: `🥁 Stage 2 試煉 B（睇譜跟拍）今次 ${acc}%（${issueS2} · 目標 ≥ ${TEMPO_FULL_ACC}%），紅線已返第 1 節，可試 75% 或轉用「💡 靜音閃光拍」再試！`,
          fbKind: 'info',
          voice: `今次睇譜跟拍 ${acc} 分，${issueS2}，未夠 ${TEMPO_FULL_ACC} 分，可以揀慢少少速度或者轉用閃光拍再試多次！`
        };
      }
      return {
        handled: true,
        restartLoop: false,
        resetToStart: true,
        important: true,
        feedback: `🔧 Stage 2 試煉 A（無指法自由順彈）今次 ${acc}%（${issueS2} · 目標 ≥ ${FREE_FULL_ACC}%），直接落鍵強制重彈多一次！`,
        fbKind: 'info',
        voice: `今次無指法自由順彈 ${acc} 分，${issueS2}，未夠 ${FREE_FULL_ACC} 分，直接落鍵再由頭穩彈多一次！`
      };
    }

    if (stage === 3) {
      const ch = d.chunks[d.activeChunkIdx];
      if (!ch) return { handled: true, restartLoop: true };
      const orderIdxs = getStage3OrderIdxs(d);
      const fullFadeRev = d.stage3ReviewFullFade !== false;
      const curH3Before = rev
        ? (fullFadeRev ? (rev.chunkHits.get(d.activeChunkIdx) || 0) : 2)
        : (ch.s3Hits || 0);
      const isFullVeilStep = curH3Before >= 2;
      const cleanS3 = isChunkCleanPass(acc, wrong);

      // v84 防假過關：最後一步「🌑 全遮盲彈」如果啱啱有揭簾偷睇過，當熱身重彈一次（唔退層）！
      if (cleanS3 && isFullVeilStep && didPeek) {
        st.s3ChunkFailStreak = 0;
        return {
          handled: true,
          restartLoop: true,
          feedback: `👁 啱啱全遮盲彈有偷睇過窗簾（今次當熱身 · ${acc}%），靠自己唔偷睇再全盲彈多 1 次即過關！`,
          fbKind: 'info',
          voice: `今次有揭簾偷睇過，當熱身！靠自己唔偷睇再全盲彈多一次就正式過關！`
        };
      }

      if (cleanS3) {
        st.s3ChunkFailStreak = 0;
        if (rev) {
          const prevHits = rev.chunkHits.get(d.activeChunkIdx) || 0;
          const newHits = fullFadeRev ? Math.min(3, prevHits + 1) : 3;
          rev.chunkHits.set(d.activeChunkIdx, newHits);
          if (newHits >= 3) rev.doneChunks.add(d.activeChunkIdx);
          renderUI();
          syncCurtains();

          if (fullFadeRev && newHits === 1) {
            return {
              handled: true,
              restartLoop: true,
              feedback: `🔄 🌗 重溫 ${ch.label} 淡化過關（1/3 · ${acc}%）→ 進入「隔節遮譜」！`,
              fbKind: 'ok',
              voice: `重溫淡化過關，${acc} 分！而家隔節遮住一半小節，試多次！`
            };
          }
          if (fullFadeRev && newHits === 2) {
            return {
              handled: true,
              restartLoop: true,
              feedback: `🔄 🌑 重溫 ${ch.label} 隔節遮過關（2/3 · ${acc}%）→ 最後「全遮盲彈」！`,
              fbKind: 'ok',
              voice: `隔節遮都過埋，${acc} 分！最後拉埋全遮盲彈一次！`
            };
          }

          const nextIdx = findNextUnfinishedInOrder(orderIdxs, d.activeChunkIdx, i => rev.doneChunks.has(i));
          if (nextIdx >= 0) {
            const nxt = d.chunks[nextIdx];
            const moveWord = d.backwardOrder ? '倒推去前面' : '進下一組';
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 3) applyStageConfiguration(3, { chunkIdx: nextIdx, autoStart: true, keepReview: true, keepVoice: true, fromTransition: true });
            }, 1200);
            return {
              handled: true,
              restartLoop: false,
              pendingTransition: true,
              feedback: `🔄 重溫 ${ch.label} 盲彈過關（${acc}% · 已重溫 ${rev.doneChunks.size}/${d.chunks.length} 組）→ 自動${moveWord} ${nxt.label}`,
              fbKind: 'ok',
              voice: `重溫第 ${ch.barA} 至 ${ch.barB} 小節盲彈過關！自動${moveWord}第 ${nxt.barA} 至 ${nxt.barB} 小節！`
            };
          }
          st.reviewSession = null;
          proposeUpgrade(4, `🎉 Stage 3 全曲 ${d.chunks.length} 組遮譜盲彈完整重溫過關（今次 ${acc}%）！要唔要升去 Stage 4？`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }

        ch.s3Hits = Math.min(3, (ch.s3Hits || 0) + 1);
        saveSongData();
        renderUI();
        syncCurtains();
        const allDone = d.chunks.every(c => (c.s3Hits || 0) >= 3);
        if (allDone) {
          proposeUpgrade(4, `太犀利！全曲 ${d.chunks.length} 組組塊已經由淡化、隔節遮到全遮全部乾淨過關（今次 ${acc}%）！下一步唔開拍子機，先全曲自由盲彈由頭串連到尾！`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }
        if (ch.s3Hits >= 3) {
          const nextIdx = findNextUnfinishedInOrder(orderIdxs, d.activeChunkIdx, i => (d.chunks[i].s3Hits || 0) >= 3);
          if (nextIdx >= 0) {
            const nxt = d.chunks[nextIdx];
            const moveWord = d.backwardOrder ? '倒推去前面' : '進下一組';
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 3) applyStageConfiguration(3, { chunkIdx: nextIdx, autoStart: true, keepVoice: true, fromTransition: true });
            }, 1250);
            return {
              handled: true,
              restartLoop: false,
              pendingTransition: true,
              feedback: `🎉 ${ch.label} 三步漸隱全過關（${acc}% · 錯${wrong}）！自動${moveWord} ${nxt.label}（先由半透明淡化開始）`,
              fbKind: 'ok',
              voice: `第 ${ch.barA} 至 ${ch.barB} 小節全遮過關！自動${moveWord}第 ${nxt.barA} 至 ${nxt.barB} 小節，先由淡化開始。`
            };
          }
        }
        if (ch.s3Hits === 1) {
          return {
            handled: true,
            restartLoop: true,
            feedback: `🌗 ${ch.label} 淡化過關（1/3 · ${acc}%）→ 進入第 2 步「隔節遮譜」（先遮一半小節）！`,
            fbKind: 'ok',
            voice: `淡化過關，${acc} 分！而家隔節遮住一半小節，試多次！`
          };
        }
        return {
          handled: true,
          restartLoop: true,
          feedback: `🌑 ${ch.label} 隔節遮過關（2/3 · ${acc}%）→ 最後第 3 步「全遮盲彈」！`,
          fbKind: 'ok',
          voice: `隔節遮都過埋，${acc} 分！最後拉埋全遮盲彈一次就過關！`
        };
      }

      // v84 智能溫和退一格：失敗 1 次強制重彈本層；同一層連續失敗 2 次自動退返一格遮譜（全遮→隔節遮、隔節遮→淡化）穩一穩！
      st.s3ChunkFailStreak++;
      const issueS3 = describePassIssueHK(passSnap, acc, wrong, false);
      if (st.s3ChunkFailStreak >= 2 && curH3Before > 0 && (!rev || fullFadeRev)) {
        st.s3ChunkFailStreak = 0;
        const stepped = Math.max(0, curH3Before - 1);
        if (rev) rev.chunkHits.set(d.activeChunkIdx, stepped);
        else { ch.s3Hits = stepped; saveSongData(); }
        renderUI();
        syncCurtains();
        const backLbl = stepped === 0 ? '🌤 半透明淡化' : '🌗 隔節遮譜';
        return {
          handled: true,
          restartLoop: true,
          important: true,
          feedback: `⏪ ${ch.label} 連續兩次未達標（${issueS3} · ${acc}%），已自動退返一格去「${backLbl}」穩固再上！`,
          fbKind: 'info',
          voice: `連錯兩次，今次${issueS3}，唔使灰心，幫你退返一格去${stepped === 0 ? '淡化' : '隔節遮'}睇穩啲再上全遮！`
        };
      }
      const stepLbl = curH3Before === 0 ? '淡化' : (curH3Before === 1 ? '隔節遮' : '全遮盲彈');
      return {
        handled: true,
        restartLoop: true,
        important: true,
        feedback: `🔁 強制重彈 ${ch.label}（${stepLbl}）：今次${issueS3}（${acc}% · 標準 ≥${CHUNK_ACC}% 且最多錯 1 粒），唔記得可先撳「👂 聽呢節聲」！`,
        fbKind: 'info',
        voice: `今次${issueS3}，未達過關標準，要重彈一次第 ${ch.barA} 至 ${ch.barB} 小節；唔記得可以先撳聽提示靠耳仔估！`
      };
    }

    if (stage === 4) {
      if (acc >= FREE_FULL_ACC) {
        if (rev) {
          rev.doneSubs.add(d.stage4Sub === 'left' ? 'left' : 'both');
          renderUI();
          if (rev.doneSubs.has('both') && rev.doneSubs.has('left')) {
            st.reviewSession = null;
            proposeUpgrade(5, `🎉 Stage 4 兩項自由盲彈完整重溫過關（今次 ${acc}%）！要唔要升去 Stage 5？`);
            return { handled: true, restartLoop: false, suppressVoice: true };
          }
          const remSub = rev.doneSubs.has('both') ? 'left' : 'both';
          const remTxt = remSub === 'left' ? '「🤚 單左手全曲自由盲彈」' : '「🎹 全曲合手自由盲彈」';
          st.transitionTimer = setTimeout(() => {
            st.transitionTimer = null;
            if (st.active && st.data && st.data.stage === 4) applyStageConfiguration(4, { sub: remSub, autoStart: false, keepReview: true, keepVoice: true, silentToast: true });
          }, 950);
          return {
            handled: true,
            restartLoop: false,
            resetToStart: true,
            pendingTransition: true,
            feedback: `🔄 重溫完成一項自由盲彈（${acc}%）！已切去${remTxt}，直接落鍵即可開始！`,
            fbKind: 'ok',
            voice: `重溫自由盲彈過關喇，${acc} 分！而家切去${remTxt}！`
          };
        }

        if (d.stage4Sub === 'left') d.stage4LeftDone = true;
        else d.stage4FreeBothDone = true;
        saveSongData();
        renderUI();
        if (d.stage4FreeBothDone && d.stage4LeftDone) {
          proposeUpgrade(5, `全曲合手自由盲彈 ＋ 單左手全曲盲彈全部過關（今次 ${acc}%）！依家可以安心合體去 Stage 5「遮譜跟拍 ＋ 安全空降點抽考」！`);
          return { handled: true, restartLoop: false, suppressVoice: true };
        }
        const remSub = d.stage4FreeBothDone ? 'left' : 'both';
        const remTxt = remSub === 'left' ? '「🤚 單左手全曲自由盲彈」' : '「🎹 全曲合手自由盲彈」';
        st.transitionTimer = setTimeout(() => {
          st.transitionTimer = null;
          if (st.active && st.data && st.data.stage === 4) applyStageConfiguration(4, { sub: remSub, autoStart: false, keepVoice: true, silentToast: true });
        }, 950);
        return {
          handled: true,
          restartLoop: false,
          resetToStart: true,
          pendingTransition: true,
          feedback: `🎉 Stage 4 完成一項自由盲彈（${acc}%）！已切去${remTxt}，直接落鍵即可開始！`,
          fbKind: 'ok',
          voice: `呢項自由盲彈過關喇，${acc} 分！仲差${remTxt}，準備好直接落鍵就可以開始！`
        };
      }
      const issueS4 = describePassIssueHK(passSnap, acc, wrong, false);
      return {
        handled: true,
        restartLoop: false,
        resetToStart: true,
        important: true,
        feedback: `🔗 Stage 4 自由盲彈今次 ${acc}%（${issueS4} · 目標 ≥ ${FREE_FULL_ACC}%），卡住隨時撳「👂 聽提示」，準備好再試！`,
        fbKind: 'info',
        voice: `今次自由盲彈 ${acc} 分，${issueS4}，未夠 ${FREE_FULL_ACC} 分，唔使急，卡住隨時可以撳聽提示，再由頭穩彈多一次！`
      };
    }

    if (stage === 5) {
      const needDrops = Math.min(3, d.dropPoints.length);
      if (d.stage5Sub === 'drop') {
        const dp = d.dropPoints[d.activeDropIdx];
        const cleanDrop = isChunkCleanPass(acc, wrong);
        if (dp && cleanDrop && didPeek) {
          return {
            handled: true,
            restartLoop: true,
            feedback: `👁 空降 m${dp.barA} 啱啱有偷睇窗簾（當熱身 · ${acc}%），靠自己唔偷睇再由第 ${dp.barA} 節直接落手一次即過！`,
            fbKind: 'info',
            voice: `剛才有揭簾偷睇過，當熱身！靠自己唔偷睇再由第 ${dp.barA} 小節落手一次！`
          };
        }
        if (dp && cleanDrop) {
          if (rev) {
            rev.doneDrops.add(d.activeDropIdx);
            const rDropCnt = rev.doneDrops.size;
            if (rDropCnt >= needDrops) rev.doneSubs.add('drop');
            renderUI();
            if (rev.doneSubs.has('drop') && rev.doneSubs.has('tempo')) {
              st.reviewSession = null;
              proposeUpgrade(6, `🎉 Stage 5 兩項合體試煉完整重溫過關（今次 ${acc}%）！準備好挑戰 Stage 6 舞台全盲總驗收？`);
              return { handled: true, restartLoop: false, suppressVoice: true };
            }
            if (rev.doneSubs.has('drop') && !rev.doneSubs.has('tempo')) {
              st.transitionTimer = setTimeout(() => {
                st.transitionTimer = null;
                if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'tempo', autoStart: false, keepReview: true, keepVoice: true });
              }, 1100);
              return {
                handled: true,
                restartLoop: false,
                resetToStart: true,
                pendingTransition: true,
                feedback: `🔄 重溫 3 個空降點過關（${acc}%）！已切去「🐢 全曲遮譜跟拍」，撳綠色開始掣即挑戰！`,
                fbKind: 'ok',
                voice: `重溫空降點全部過關！而家切去全曲遮譜跟拍，準備好撳綠色開始掣！`
              };
            }
            const nxtIdx = pickNextRandomDropIdx(d.dropPoints, d.activeDropIdx, rev.doneDrops);
            const nxtDp = d.dropPoints[nxtIdx] || d.dropPoints[0];
            showHintToast(`🪂 下一個空降點：第 ${nxtDp.barA} 小節（${nxtDp.cue}）`, 3400);
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'drop', dropIdx: nxtIdx, autoStart: true, keepReview: true, keepVoice: true, silentVoice: true, fromTransition: true });
            }, 1350);
            return {
              handled: true,
              restartLoop: false,
              pendingTransition: true,
              feedback: `🔄 重溫空降 m${dp.barA} 過關（${acc}% · ${rDropCnt}/${needDrops}）→ 下一個空降點：第 ${nxtDp.barA} 小節！`,
              fbKind: 'ok',
              voice: `空降第 ${dp.barA} 小節過關！下一個空降點：第 ${nxtDp.barA} 小節，唔睇譜直接落手！`
            };
          }

          dp.passed = true;
          saveSongData();
          renderUI();
          const passedCnt = d.dropPoints.filter(x => x.passed).length;
          if (passedCnt >= needDrops && d.stage5TempoDone) {
            proposeUpgrade(6, `Stage 5 兩項合體試煉（遮譜跟拍盲彈 ＋ ${passedCnt} 個安全空降點抽考）全部過關（今次 ${acc}%）！準備好最後「舞台全盲一 Take 過」！`);
            return { handled: true, restartLoop: false, suppressVoice: true };
          }
          if (passedCnt >= needDrops && !d.stage5TempoDone) {
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'tempo', autoStart: false, keepVoice: true });
            }, 1100);
            return {
              handled: true,
              restartLoop: false,
              resetToStart: true,
              pendingTransition: true,
              feedback: `🎉 3 個安全空降點抽考全過（${acc}%）！已切去「🐢 全曲遮譜跟拍盲彈」，撳綠色開始掣即挑戰！`,
              fbKind: 'ok',
              voice: `安全空降點抽考全過關！仲差全曲遮譜跟拍盲彈，準備好撳綠色開始掣！`
            };
          }
          const nxtIdx = pickNextRandomDropIdx(d.dropPoints, d.activeDropIdx, null);
          const nxtDp = d.dropPoints[nxtIdx] || d.dropPoints[0];
          showHintToast(`🪂 下一個空降點：第 ${nxtDp.barA} 小節（${nxtDp.cue}）`, 3400);
          st.transitionTimer = setTimeout(() => {
            st.transitionTimer = null;
            if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'drop', dropIdx: nxtIdx, autoStart: true, keepVoice: true, silentVoice: true, fromTransition: true });
          }, 1350);
          return {
            handled: true,
            restartLoop: false,
            pendingTransition: true,
            feedback: `🪂 空降 m${dp.barA} 過關（${acc}% · ${passedCnt}/${needDrops}）→ 下一個空降點：第 ${nxtDp.barA} 小節！`,
            fbKind: 'ok',
            voice: `空降第 ${dp.barA} 小節過關！下一個空降點：第 ${nxtDp.barA} 小節，唔睇譜直接落手！`
          };
        }
        const issue5B = describePassIssueHK(passSnap, acc, wrong, false);
        return {
          handled: true,
          restartLoop: true,
          important: true,
          feedback: `🔁 強制重試空降 m${dp ? dp.barA : 1}：今次${issue5B}（${acc}% · 標準 ≥${CHUNK_ACC}% 且最多錯 1 粒），再由第 ${dp ? dp.barA : 1} 節落手！`,
          fbKind: 'info',
          voice: `呢個空降點今次${issue5B}，未達過關標準，再由第 ${dp ? dp.barA : 1} 小節直接落手試多次！`
        };
      } else {
        // Stage 5A：全曲遮譜跟拍盲彈
        if (acc >= PASS_ACC) {
          if (rev) {
            rev.doneSubs.add('tempo');
            renderUI();
            if (rev.doneSubs.has('tempo') && rev.doneSubs.has('drop')) {
              st.reviewSession = null;
              proposeUpgrade(6, `🎉 Stage 5 兩項合體試煉完整重溫過關（今次 ${acc}%）！準備好挑戰 Stage 6？`);
              return { handled: true, restartLoop: false, suppressVoice: true };
            }
            const nxtIdx = pickNextRandomDropIdx(d.dropPoints, -1, rev.doneDrops);
            const nxtDp = d.dropPoints[nxtIdx] || d.dropPoints[0];
            st.transitionTimer = setTimeout(() => {
              st.transitionTimer = null;
              if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'drop', dropIdx: nxtIdx, autoStart: false, keepReview: true, keepVoice: true, silentVoice: true });
            }, 1050);
            return {
              handled: true,
              restartLoop: false,
              resetToStart: true,
              pendingTransition: true,
              feedback: `🔄 重溫全曲遮譜跟拍過關（${acc}%）！已切去「🪂 空降第 ${nxtDp.barA} 小節」！`,
              fbKind: 'ok',
              voice: `重溫遮譜跟拍過關喇，${acc} 分！而家空降第 ${nxtDp.barA} 小節，唔睇譜直接落手！`
            };
          }

          d.stage5TempoDone = true;
          saveSongData();
          renderUI();
          const passedCnt = d.dropPoints.filter(x => x.passed).length;
          if (passedCnt >= needDrops) {
            proposeUpgrade(6, `太叻喇！全曲遮譜跟拍（今次 ${acc}%）＋ 安全空降點全部過關！準備好最後「100% 原速舞台全盲一 Take 過」！`);
            return { handled: true, restartLoop: false, suppressVoice: true };
          }
          const nxtIdx = pickNextRandomDropIdx(d.dropPoints, -1, null);
          const nxtDp = d.dropPoints[nxtIdx] || d.dropPoints[0];
          st.transitionTimer = setTimeout(() => {
            st.transitionTimer = null;
            if (st.active && st.data && st.data.stage === 5) applyStageConfiguration(5, { sub: 'drop', dropIdx: nxtIdx, autoStart: false, keepVoice: true, silentVoice: true });
          }, 1050);
          return {
            handled: true,
            restartLoop: false,
            resetToStart: true,
            pendingTransition: true,
            feedback: `🎉 全曲遮譜跟拍盲彈過關（${acc}%）！已抽中「🪂 空降第 ${nxtDp.barA} 小節（${passedCnt}/${needDrops}）」！`,
            fbKind: 'ok',
            voice: `好犀利！遮譜跟拍盲彈攞到 ${acc} 分過關喇！而家試埋安全空降點：第 ${nxtDp.barA} 小節，唔睇譜直接落手！`
          };
        }
        const issue5A = describePassIssueHK(passSnap, acc, wrong, true);
        return {
          handled: true,
          restartLoop: false,
          resetToStart: true,
          important: true,
          feedback: `⏱️ 遮譜跟拍盲彈今次 ${acc}%（${issue5A} · 目標 ≥ ${TEMPO_FULL_ACC}%），紅線已返第 1 節，可試 65%/75% 或轉用閃光拍再試！`,
          fbKind: 'info',
          voice: `今次遮譜跟拍 ${acc} 分，${issue5A}，未夠 ${TEMPO_FULL_ACC} 分，可以揀慢一格速度或者轉閃光拍再試多次！`
        };
      }
    }

    if (stage === 6) {
      d.stage6BestAcc = Math.max(d.stage6BestAcc || 0, acc);
      if (acc >= STAGE6_ACC) {
        d.graduated = true;
        saveSongData();
        renderUI();
        openConfirmModal({
          kind: 'graduated',
          targetStage: 6,
          acc,
          headline: `🏅 恭喜！《${d.title}》比賽全盲總驗收過關（${acc}%）！`,
          summary: `你同阿女已經由築基組塊、睇譜跟拍、三步漸隱、全曲自由盲彈、遮譜跟拍＋空降點一路闖到 100% 原速舞台全盲一 Take 過！系統已為本曲頒發「比賽背譜就緒」徽章，比賽前隨時可以返嚟抽考空降點保溫。`
        });
        return {
          handled: false,
          voiceOverride: `恭喜晒！成首歌 100% 原速全盲一 Take 過攞到 ${acc} 分，完全準備好上比賽台喇！`
        };
      }
      saveSongData();
      renderUI();
      const issueS6 = describePassIssueHK(passSnap, acc, wrong, true);
      return {
        handled: false,
        voiceOverride: `今次舞台全盲一 Take 過攞到 ${acc} 分，${issueS6}，差少少到 ${STAGE6_ACC} 分！睇下評分紙邊幾節可以再鞏固，隨時再考過！`
      };
    }

    return { handled: false };
  }

  function proposeUpgrade(nextStageNum, reasonTxt) {
    if (window.Practice && Practice.running) Practice.stopRun(true);
    const nextMeta = STAGES[nextStageNum - 1];
    openConfirmModal({
      kind: 'upgrade',
      targetStage: nextStageNum,
      headline: `🎉 達標！準備好升級去「${nextMeta.short}」？`,
      summary: reasonTxt,
      changes: nextMeta.changes
    });
    if (window.VoiceCoach) {
      VoiceCoach.speak(`好叻呀！呢關已經達標，睇下畫面確認係咪升去第 ${nextStageNum} 關！`, { level: 'cue', important: true, allowRepeat: true });
    }
  }

  /* ==================== 五、介面建構與渲染 ==================== */
  function buildUI() {
    if (st.built) return;
    const prBar = $ms('practiceBar');
    if (!prBar) return;
    st.built = true;

    const bar = document.createElement('div');
    bar.id = 'msBar';
    bar.className = 'ms-bar';
    bar.hidden = true;
    bar.innerHTML = `
      <div class="ms-head">
        <span class="ms-title">🏆 比賽背譜全流程過渡</span>
        <span class="ms-song-badge" id="msSongBadge">Stage 1 / 6</span>
        <button type="button" class="ms-btn" id="msFreeModeBtn" title="切換模式：🚀 闖關／完整重走（自動推進＋達標人手確認） ↔ 🔓 自由揀練（鍾意點邊關、邊組、邊層遮譜就無限次狂練，絕唔自動跳走或催升級）">🚀 模式：闖關</button>
        <span style="flex:1"></span>
        <span class="ms-hint-grp" id="msHintGrp" hidden>
          <button type="button" class="ms-btn hint-audio" id="msAudioHintBtn" title="第 1 層提示（最練耳）：播放目前卡住嗰 1 小節 MIDI 聲音幫你靠耳仔回憶點彈（靜音真琴模式下亦會暫時放行）">👂 聽呢節聲</button>
          <button type="button" class="ms-btn hint-key" id="msFlashNoteBtn" title="第 2 層提示（破卡點）：唔揭簾，只喺譜面同琴鍵閃一下「下一粒起音」1.4 秒">🔑 閃起音</button>
          <button type="button" class="ms-btn" id="msPeekBtn" title="第 3 層提示（最後防線）：局部揭開呢 1 小節窗簾偷睇 2 秒">👁 偷睇 2 秒</button>
        </span>
        <button type="button" class="ms-btn" id="msStepBackBtn" title="覺得呢關太難？即刻安全退回上一級並還原輔助設定">⬅ 退回上一級</button>
        <button type="button" class="ms-btn primary" id="msManualUpgradeBtn" title="家長認為阿女已經夠熟，可隨時手動提前升去下一關">⬆ 手動升下一關</button>
        <button type="button" class="ms-btn ghost" id="msResetStageBtn" title="只清空目前呢一關進度重新練（保留其他關卡已過關紀錄）">↺ 重練本關</button>
        <button type="button" class="ms-btn ghost" id="msResetBtn" title="重設本曲全部 6 關背譜進度由 Stage 1 重新開始">↺ 重設全曲</button>
        <button type="button" class="ms-btn ghost" id="msExitBtn" title="暫時關閉比賽背譜模式（進度會自動記住，下次打開照常接續）">✕ 關閉背譜</button>
      </div>
      <div class="ms-stepper" id="msStepper"></div>
      <div class="ms-ctrl-row" id="msCtrlRow"></div>
      <div class="ms-sub-chips" id="msSubChips"></div>
      <div class="ms-struct-hint" id="msStructHint" hidden></div>
    `;
    prBar.appendChild(bar);

    if (!$ms('msPurePill')) {
      const pill = document.createElement('div');
      pill.id = 'msPurePill';
      pill.className = 'ms-pure-pill';
      pill.innerHTML = `
        <button type="button" class="ms-pure-start" id="msPureStart" title="開始或暫停目前背譜關卡（亦可按鍵盤空白鍵 Space）">▶ 開始</button>
        <span id="msPureLabel">🏆 Stage 1</span>
        <button type="button" class="ms-pure-free" id="msPureFree" hidden title="目前處於自由揀練模式（點一下切回闖關模式）">🔓 自由</button>
        <button type="button" class="ms-pure-metro" id="msPureMetro" hidden title="切換拍子機提示方式：🪵 柔和木魚聲 ↔ 💡 靜音閃光拍">🪵 木魚拍</button>
        <button type="button" class="ms-pure-cal" id="msPureCal" hidden title="跟拍敲 Middle C 校準電腦音訊＋電鋼琴延遲">🎯 校準</button>
        <button type="button" class="ms-pure-demo" id="msPureDemo" hidden title="先聽完整 MIDI＋拍子機示範，Get 到節奏感再練！">🎧 示範</button>
        <button type="button" id="msPureAudio" hidden title="聽目前呢 1 小節聲音提示">👂 聽提示</button>
        <button type="button" id="msPureFlash" hidden title="只閃一下下一粒起音">🔑 起音</button>
        <button type="button" id="msPurePeek" hidden title="局部揭簾偷睇 2 秒">👁 偷睇</button>
        <button type="button" class="ms-pure-replay" id="msPureReplay" hidden title="重播／續講剛才廣東話老師上一句點評">▶ 重聽</button>
        <button type="button" id="msPureBack">⬅ 退一級</button>
      `;
      document.body.appendChild(pill);
      st.purePillEl = pill;
      $ms('msPureStart').onclick = () => {
        if (window.VoiceCoach) VoiceCoach.unlock();
        if (!window.Practice) return;
        if (Practice.running) Practice.stopRun(false);
        else if (typeof Practice.startRun === 'function') Practice.startRun();
      };
      if ($ms('msPureReplay')) {
        $ms('msPureReplay').onclick = () => { if (window.VoiceCoach) VoiceCoach.replayLast(); };
      }
      if (window.VoiceCoach && typeof VoiceCoach.onChange === 'function') {
        VoiceCoach.onChange(() => {
          const btn = $ms('msPureReplay');
          if (!btn) return;
          const hasLast = !!VoiceCoach.lastText;
          const hasPending = !!VoiceCoach.hasPendingResume;
          btn.hidden = !hasLast;
          btn.classList.toggle('has-pending', hasPending);
          btn.textContent = hasPending ? '▶ 續講' : '▶ 重聽';
        });
      }
      $ms('msPureFree').onclick = () => toggleFreePractice();
      $ms('msPureMetro').onclick = () => {
        if (!st.data) return;
        setMetroStyle(st.data.metroStyle === 'flash' ? 'soft' : 'flash');
      };
      if ($ms('msPureCal')) {
        $ms('msPureCal').onclick = () => { if (window.Practice && Practice.openCalibrator) Practice.openCalibrator(); };
      }
      if ($ms('msPureDemo')) {
        $ms('msPureDemo').onclick = () => { if (window.Practice && Practice.toggleTempoDemo) Practice.toggleTempoDemo(); };
      }
      $ms('msPureAudio').onclick = () => playAudioHintBar();
      $ms('msPureFlash').onclick = () => flashStartingNoteHint(false);
      $ms('msPurePeek').onclick = () => manualPeekCurrent(2200);
      $ms('msPureBack').onclick = () => stepBackStage();
    }

    if (!$ms('msConfirmModal')) {
      const modal = document.createElement('div');
      modal.id = 'msConfirmModal';
      modal.className = 'ms-modal';
      modal.hidden = true;
      modal.innerHTML = `
        <div class="ms-dialog" role="dialog" aria-modal="true">
          <h3 id="msDlgTitle">🎉 準備好升級喇！</h3>
          <p id="msDlgSummary"></p>
          <div class="ms-change-box" id="msDlgChanges" hidden></div>
          <div class="ms-dialog-actions" id="msDlgActions"></div>
        </div>
      `;
      document.body.appendChild(modal);
      modal.onclick = e => { if (e.target === modal) closeConfirmModal(); };
    }

    if ($ms('msFreeModeBtn')) $ms('msFreeModeBtn').onclick = () => toggleFreePractice();
    $ms('msStepBackBtn').onclick = () => stepBackStage();
    $ms('msAudioHintBtn').onclick = () => playAudioHintBar();
    $ms('msFlashNoteBtn').onclick = () => flashStartingNoteHint(false);
    $ms('msPeekBtn').onclick = () => manualPeekCurrent(2200);
    $ms('msManualUpgradeBtn').onclick = () => {
      if (!st.data || st.data.stage >= 6) return;
      proposeUpgrade(st.data.stage + 1, '家長／老師手動確認準備好進入下一關，確認後即刻套用新設定：');
    };
    if ($ms('msResetStageBtn')) $ms('msResetStageBtn').onclick = () => resetCurrentStageProgress();
    $ms('msResetBtn').onclick = () => {
      if (!st.data) return;
      if (!confirm(`確定重設《${st.data.title}》全部 6 關嘅背譜進度，由 Stage 1 重新開始？`)) return;
      clearTransitionTimer();
      st.reviewSession = null;
      st.data = createFreshSongData();
      applyStageConfiguration(1, { autoStart: false });
    };
    $ms('msExitBtn').onclick = () => deactivate();
  }

  function openConfirmModal(cfg) {
    clearTransitionTimer();
    buildUI();
    st.pendingModal = cfg;
    const modal = $ms('msConfirmModal');
    if (!modal) return;
    $ms('msDlgTitle').textContent = cfg.headline || '確認階段切換';
    $ms('msDlgSummary').textContent = cfg.summary || '';
    const chBox = $ms('msDlgChanges');
    if (cfg.changes && cfg.changes.length) {
      chBox.hidden = false;
      chBox.innerHTML = `<b>套用後會自動幫你調整：</b><ul>${cfg.changes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    } else {
      chBox.hidden = true;
    }
    const act = $ms('msDlgActions');
    if (cfg.kind === 'upgrade') {
      act.innerHTML = `
        <button type="button" class="ms-btn ghost" id="msDlgStay">↺ 留喺而家呢級練多轉</button>
        <button type="button" class="ms-btn primary" id="msDlgConfirm">✓ 確認升去 Stage ${cfg.targetStage}</button>
      `;
      $ms('msDlgStay').onclick = () => {
        closeConfirmModal();
        if (st.data && st.data.stage <= 5 && isStageMastered(st.data.stage, st.data)) {
          st.reviewSession = createReviewSession(st.data.stage);
          renderUI();
        }
      };
      $ms('msDlgConfirm').onclick = () => {
        const tgt = cfg.targetStage;
        closeConfirmModal();
        applyStageConfiguration(tgt, { autoStart: false });
      };
    } else if (cfg.kind === 'rollback') {
      act.innerHTML = `
        <button type="button" class="ms-btn ghost" id="msDlgStay">繼續留喺呢關試多幾次</button>
        <button type="button" class="ms-btn warn" id="msDlgConfirm">⬅ 退回 Stage ${cfg.targetStage} 鞏固</button>
      `;
      $ms('msDlgStay').onclick = () => closeConfirmModal();
      $ms('msDlgConfirm').onclick = () => {
        const tgt = cfg.targetStage;
        closeConfirmModal();
        applyStageConfiguration(tgt, { autoStart: false });
      };
    } else {
      act.innerHTML = `
        <button type="button" class="ms-btn" id="msDlgDrop">🪂 抽考空降點保溫</button>
        <button type="button" class="ms-btn primary" id="msDlgConfirm">🏅 太好喇！</button>
      `;
      $ms('msDlgDrop').onclick = () => {
        closeConfirmModal();
        applyStageConfiguration(5, { sub: 'drop', randomDrop: true, autoStart: false });
      };
      $ms('msDlgConfirm').onclick = () => closeConfirmModal();
    }
    modal.hidden = false;
  }

  function closeConfirmModal() {
    st.pendingModal = null;
    if ($ms('msConfirmModal')) $ms('msConfirmModal').hidden = true;
  }

  function stepBackStage() {
    clearTransitionTimer();
    if (!st.data) return;
    if (st.data.stage <= 1) {
      if (window.VoiceCoach) VoiceCoach.speak('已經喺第一關築基組塊，慢慢練熟再升級！', { level: 'cue' });
      return;
    }
    const prev = st.data.stage - 1;
    applyStageConfiguration(prev, { autoStart: false });
    if (window.VoiceCoach) VoiceCoach.speak(`已退回第 ${prev} 關，穩陣鞏固完再上！`, { level: 'cue' });
  }

  function metroSegHTML(curStyle) {
    const isFlash = curStyle === 'flash';
    return `<span class="ms-seg" title="切換拍子機風格：柔和木魚聲（溫和唔刺耳，靜音真琴下都聽得到）或 靜音閃光拍（零噪音純視覺打拍）">
      <button type="button" class="${!isFlash ? 'on' : ''}" data-ms-metro="soft">🪵 柔和木魚</button>
      <button type="button" class="${isFlash ? 'on flash' : ''}" data-ms-metro="flash">💡 靜音閃光拍</button>
    </span>`;
  }

  function speedSegHTML(options, curVal) {
    return `<span class="ms-seg" title="揀選最適合小朋友手感嘅階梯速度">
      ${options.map(v => `<button type="button" class="${Math.abs(curVal - v) < 0.01 ? 'on' : ''}" data-ms-spd="${v}">${Math.round(v * 100)}%</button>`).join('')}
    </span>`;
  }

  function calAndDemoBtnsHTML() {
    const calTxt = (window.Practice && Practice.formatLatencyLabel) ? Practice.formatLatencyLabel(false) : '🎯 校準延遲';
    const calOk = !!(window.Practice && Practice.latencyCalibrated);
    const isDemo = !!(window.Practice && Practice.demoPreview);
    return `
      <button type="button" class="ms-btn ${calOk ? 'cal-ok' : ''}" id="msCalStageBtn" title="跟拍子機敲 Middle C 校準電腦同電鋼琴嘅時間差（永久記住，即刻更易彈出綠色準拍！）">${calTxt}</button>
      <button type="button" class="ms-btn ${isDemo ? 'demo-on' : ''}" id="msDemoStageBtn" title="先播放完整 MIDI＋拍子機示範（即使開住「🔇 淨聽真琴」亦會暫時放行），Get 到節奏感再開始練！">${isDemo ? '■ 停示範・開練' : '🎧 先聽示範跟拍'}</button>
    `;
  }

  function bindMetroAndSpeedControls(host, stageNum) {
    host.querySelectorAll('[data-ms-metro]').forEach(btn => {
      btn.onclick = () => setMetroStyle(btn.dataset.msMetro);
    });
    host.querySelectorAll('[data-ms-spd]').forEach(btn => {
      btn.onclick = () => {
        const v = +btn.dataset.msSpd;
        if (!isFinite(v)) return;
        applyStageConfiguration(stageNum, { speed: v, autoStart: false, keepReview: true, silentToast: true });
        showHintToast(`⚡ 已切換速度至 ${Math.round(v * 100)}%，撳綠色「▶ 開始」即開跑！`, 2200);
      };
    });
    const cb = $ms('msCalStageBtn');
    if (cb) cb.onclick = () => { if (window.Practice && Practice.openCalibrator) Practice.openCalibrator(); };
    const db = $ms('msDemoStageBtn');
    if (db) db.onclick = () => {
      if (!window.Practice) return;
      if (Practice.demoPreview) Practice.stopTempoDemo({ autoStartPractice: true });
      else Practice.startTempoDemo();
    };
  }

  function renderUI() {
    const bar = $ms('msBar');
    const toggleBtn = $ms('prMemBtn');
    if (toggleBtn) {
      toggleBtn.classList.toggle('on', st.active);
      toggleBtn.textContent = (st.active && st.data) ? `🏆 背譜 S${st.data.stage}/6` : '🏆 比賽背譜';
    }
    document.body.classList.toggle('ms-active', !!st.active);
    if (!bar) return;
    bar.hidden = !st.active;
    if (!st.active || !st.data) return;

    const d = st.data;
    const sMeta = STAGES[d.stage - 1] || STAGES[0];
    const badge = $ms('msSongBadge');
    if (badge) {
      badge.className = 'ms-song-badge' + (d.graduated ? ' ready' : '');
      const revTag = d.freePractice
        ? ' · 🔓 自由揀練中'
        : ((st.reviewSession && st.reviewSession.stage === d.stage) ? ' · 🔄 完整重溫中' : '');
      badge.textContent = d.graduated
        ? `🏅 已就緒（最高全盲 ${d.stage6BestAcc}%）· ${sMeta.short}${revTag}`
        : `目前進度：${sMeta.short} / 6${revTag}`;
    }
    const fmBtn = $ms('msFreeModeBtn');
    if (fmBtn) {
      fmBtn.classList.toggle('free-on', !!d.freePractice);
      fmBtn.textContent = d.freePractice ? '🔓 模式：自由揀練' : '🚀 模式：闖關';
    }
    if ($ms('msStepBackBtn')) $ms('msStepBackBtn').disabled = d.stage <= 1;
    if ($ms('msManualUpgradeBtn')) $ms('msManualUpgradeBtn').hidden = d.stage >= 6;
    const showHints = d.stage >= 3 && d.stage <= 5;
    if ($ms('msHintGrp')) $ms('msHintGrp').hidden = !showHints;

    if ($ms('msPureAudio')) $ms('msPureAudio').hidden = !showHints;
    if ($ms('msPureFlash')) $ms('msPureFlash').hidden = !showHints;
    if ($ms('msPurePeek')) $ms('msPurePeek').hidden = !showHints;
    if ($ms('msPureBack')) $ms('msPureBack').hidden = d.stage <= 1;

    const stepHost = $ms('msStepper');
    stepHost.innerHTML = STAGES.map(s => {
      const mastered = isStageMastered(s.num, d);
      const isCur = s.num === d.stage;
      const cls = isCur ? (mastered ? 'active done' : 'active') : (mastered ? 'done' : '');
      const mark = mastered ? '✓ ' : '';
      const subTxt = isCur
        ? (d.freePractice ? '🔓 自由揀練中' : (mastered ? '🔄 重溫中' : '進行中'))
        : (mastered ? '✓ 已過關（可點重溫）' : '點此跳入');
      return `<button type="button" class="ms-step ${cls}" data-ms-stage="${s.num}" title="點一下即刻切換／退回至 ${esc(s.name)}">
        <b>${mark}${s.icon} ${esc(s.short)}</b>
        <small>${subTxt}</small>
      </button>`;
    }).join('');
    stepHost.querySelectorAll('[data-ms-stage]').forEach(btn => {
      btn.onclick = () => {
        const tgt = +btn.dataset.msStage;
        if (tgt === d.stage) return;
        applyStageConfiguration(tgt, { autoStart: false });
      };
    });

    const ctrl = $ms('msCtrlRow');
    const chips = $ms('msSubChips');
    const hint = $ms('msStructHint');
    hint.hidden = true;
    const isRun = !!(window.Practice && Practice.running);

    const curRev = (!d.freePractice && st.reviewSession && st.reviewSession.stage === d.stage) ? st.reviewSession : null;
    if (d.stage === 1) {
      const doneN = curRev ? curRev.doneChunks.size : d.chunks.filter(c => (c.s1Hits || 0) >= 2).length;
      const curCh = d.chunks[d.activeChunkIdx] || d.chunks[0];
      ctrl.innerHTML = d.freePractice
        ? `<span class="ms-goal-pill">🔓 <b>Stage 1 自由揀練：</b>點下方任何一組 4 小節無限次反覆練（唔會自動跳走）· 按 <b>F2</b> 召喚示範手</span>`
        : (curRev
            ? `<span class="ms-goal-pill">🔄 <b>Stage 1 完整重溫：</b>每組 ≥ ${CHUNK_ACC}%（最多錯 1 粒）連過 2 次（已重溫 ${doneN}/${d.chunks.length} 組 · 失手連勝歸零）</span>`
            : `<span class="ms-goal-pill">🏗️ <b>Stage 1 嚴格築基：</b>每組 ≥ ${CHUNK_ACC}%（最多錯 1 粒）連過 2 次（已過 ${doneN}/${d.chunks.length} 組 · 失手歸零強制重彈）</span>`);
      chips.innerHTML = d.chunks.map((c, i) => {
        const h1 = curRev ? (curRev.chunkHits.get(i) || 0) : (c.s1Hits || 0);
        const ok = curRev ? curRev.doneChunks.has(i) : (h1 >= 2);
        const cls = i === d.activeChunkIdx ? 'cur' : (ok ? 'ok' : '');
        const pre = ok ? (curRev ? '🔄✓ ' : '✓ ') : '';
        return `<button type="button" class="ms-chip ${cls}" data-ms-ch="${i}">${pre}${esc(c.label)}${d.freePractice ? '' : ` (${h1}/2)`}</button>`;
      }).join('');
      chips.querySelectorAll('[data-ms-ch]').forEach(b => {
        b.onclick = () => applyStageConfiguration(1, { chunkIdx: +b.dataset.msCh, autoStart: false, keepReview: true });
      });
      if (curCh) {
        hint.hidden = false;
        hint.textContent = `🧠 結構記憶口訣（${curCh.label}）：${extractChordCueForRange(curCh.barA, curCh.barB)}（記住和聲骨架，比死背單粒音快三倍！）`;
      }
    } else if (d.stage === 2) {
      const is2Tempo = d.stage2Sub === 'tempo';
      const spd2 = d.stage2Speed || 0.75;
      if (is2Tempo) {
        ctrl.innerHTML = `
          <span class="ms-goal-pill">🥁 <b>Stage 2 試煉 B（睇譜加拍子機）：</b>睇住清晰五線譜跟拍達 ≥ ${PASS_ACC}%，鎖穩拍子先升去遮譜！</span>
          ${speedSegHTML([0.75, 0.85, 0.95], spd2)}
          ${metroSegHTML(d.metroStyle)}
          ${calAndDemoBtnsHTML()}
          <button type="button" class="ms-btn primary" id="msStageActionBtn">${isRun ? '❚❚ 暫停目前練習' : `▶ 開始睇譜跟拍（${Math.round(spd2 * 100)}% · 1 節預備拍）`}</button>
        `;
        bindMetroAndSpeedControls(ctrl, 2);
      } else {
        ctrl.innerHTML = `
          <span class="ms-goal-pill">🔧 <b>Stage 2 試煉 A（拆拐杖・無拍子機）：</b>無指法＋無示範手自由順彈全曲 ≥ ${FREE_FULL_ACC}%，過關先再加拍子機！</span>
          <button type="button" class="ms-btn primary" id="msStageActionBtn">${isRun ? '❚❚ 暫停目前練習' : '▶ 開始無指法自由順彈（無拍子機）'}</button>
        `;
      }
      $ms('msStageActionBtn').onclick = () => {
        if (!window.Practice) return;
        if (Practice.running) Practice.stopRun(false);
        else if (typeof Practice.startRun === 'function') Practice.startRun();
      };
      const s2FreeOk = curRev ? curRev.doneSubs.has('free') : !!d.stage2FreeDone;
      const s2TempoOk = curRev ? curRev.doneSubs.has('tempo') : !!d.stage2TempoDone;
      const s2Mark = ok => ok ? (curRev ? '🔄✓ ' : '✓ ') : '';
      chips.innerHTML = `
        <button type="button" class="ms-chip ${!is2Tempo ? 'cur' : (s2FreeOk ? 'ok' : '')}" id="msS2Free">${s2Mark(s2FreeOk)}🔧 試煉 A：無指法自由順彈（無拍子機）</button>
        <button type="button" class="ms-chip ${is2Tempo ? 'cur' : (s2TempoOk ? 'ok' : '')}" id="msS2Tempo">${s2Mark(s2TempoOk)}🥁 試煉 B：睇譜加拍子機鎖節奏 (${Math.round(spd2 * 100)}%)</button>
      `;
      $ms('msS2Free').onclick = () => applyStageConfiguration(2, { sub: 'free', autoStart: false, keepReview: true });
      $ms('msS2Tempo').onclick = () => applyStageConfiguration(2, { sub: 'tempo', autoStart: false, keepReview: true });
      hint.hidden = false;
      hint.textContent = is2Tempo
        ? `🥁 試煉 B（睇譜跟拍）：第一次跟拍建議先撳「🎯 校準延遲」跟拍敲 Middle C 消除電腦延遲，再撳「🎧 先聽示範跟拍」Get 節奏感，開彈即刻容易出晒綠色準拍！`
        : '🔧 試煉 A（先拆拐杖）：已自動收起示範手同熄走指法數字，暫時唔開拍子機！直接落鍵按自己節奏由第 1 節順彈到尾，過關先至加拍子機。';
    } else if (d.stage === 3) {
      const fullFadeRev = d.stage3ReviewFullFade !== false;
      const doneN = curRev ? curRev.doneChunks.size : d.chunks.filter(c => (c.s3Hits || 0) >= 3).length;
      const curCh = d.chunks[d.activeChunkIdx] || d.chunks[0];
      const curStep = d.freePractice
        ? clamp(d.stage3FreeVeil != null ? d.stage3FreeVeil : 2, 0, 2)
        : (curRev ? (fullFadeRev ? Math.min(2, curRev.chunkHits.get(d.activeChunkIdx) || 0) : 2) : Math.min(2, (curCh && curCh.s3Hits) || 0));
      const phaseNames = ['🌤 第1步：半透明淡化', '🌗 第2步：隔節遮譜', '🌑 第3步：全遮盲彈'];
      const phaseCls = curStep === 0 ? '' : (curStep === 1 ? 'p1' : 'p2');
      if (d.freePractice) {
        const fv = curStep;
        ctrl.innerHTML = `
          <span class="ms-goal-pill">🔓 <b>Stage 3 自由揀練：</b>任揀一組＋自由指定遮譜深度反覆練（唔會自動跳走）</span>
          <span class="ms-seg" title="手動指定遮譜深度：半透明淡化／隔節遮一半／全遮盲彈">
            <button type="button" class="${fv === 0 ? 'on' : ''}" data-ms-fveil="0">🌤 淡化</button>
            <button type="button" class="${fv === 1 ? 'on' : ''}" data-ms-fveil="1">🌗 隔節遮</button>
            <button type="button" class="${fv === 2 ? 'on' : ''}" data-ms-fveil="2">🌑 全遮</button>
          </span>
        `;
        ctrl.querySelectorAll('[data-ms-fveil]').forEach(btn => {
          btn.onclick = () => {
            d.stage3FreeVeil = +btn.dataset.msFveil;
            saveSongData();
            syncCurtains();
            renderUI();
          };
        });
      } else {
        const revFadeBtn = curRev
          ? `<button type="button" class="ms-btn ${fullFadeRev ? 'on' : ''}" id="msRevFadeBtn" title="重溫時揀完整重走 3 步漸隱，或者直接全遮快速重溫">${fullFadeRev ? '🌤 重溫：完整三步漸隱' : '🌑 重溫：直接全遮'}</button>`
          : '';
        ctrl.innerHTML = `
          <span class="ms-goal-pill">${curRev ? '🔄' : '🪟'} <b>Stage 3 ${curRev ? '完整重溫' : '三步漸隱（無拍子機）'}：</b>每步 ≥ ${CHUNK_ACC}%（最多錯 1 粒 · ${curRev ? '已重溫' : '已過'} ${doneN}/${d.chunks.length} 組）</span>
          <span class="ms-step3-phase ${phaseCls}">${phaseNames[curStep]}</span>
          ${revFadeBtn}
          <button type="button" class="ms-btn ${d.backwardOrder ? 'on' : ''}" id="msOrderBtn" title="預設由第 1 小節順行開始；按一下可切換為鋼琴家「由尾倒推」進階背譜法">${d.backwardOrder ? '🔄 順序：由尾倒推（進階）' : '➡ 順序：由第 1 節順行（預設）'}</button>
        `;
        if ($ms('msRevFadeBtn')) {
          $ms('msRevFadeBtn').onclick = () => {
            d.stage3ReviewFullFade = !(d.stage3ReviewFullFade !== false);
            saveSongData();
            syncCurtains();
            renderUI();
          };
        }
        $ms('msOrderBtn').onclick = () => {
          d.backwardOrder = !d.backwardOrder;
          d.orderUserChosen = true;
          applyStageConfiguration(3, { autoStart: false, keepReview: true });
        };
      }
      const showIdxs = d.backwardOrder ? d.chunks.map((_, i) => d.chunks.length - 1 - i) : d.chunks.map((_, i) => i);
      chips.innerHTML = showIdxs.map(i => {
        const c = d.chunks[i];
        const h3 = curRev ? (curRev.chunkHits.get(i) || 0) : (c.s3Hits || 0);
        const ok = curRev ? curRev.doneChunks.has(i) : (h3 >= 3);
        const cls = i === d.activeChunkIdx ? 'cur' : (ok ? 'ok' : 'veil');
        const ico = ok ? (curRev ? '🔄✓ ' : '🔒✓ ') : (i === d.activeChunkIdx ? (curStep === 0 ? '🌤 ' : curStep === 1 ? '🌗 ' : '🌑 ') : '');
        const cntTxt = d.freePractice ? '' : (curRev && !fullFadeRev ? (ok ? '' : ' (待重溫)') : ` (${Math.min(3, h3)}/3)`);
        return `<button type="button" class="ms-chip ${cls}" data-ms-ch3="${i}">${ico}${esc(c.label)}${cntTxt}</button>`;
      }).join('');
      chips.querySelectorAll('[data-ms-ch3]').forEach(b => {
        b.onclick = () => applyStageConfiguration(3, { chunkIdx: +b.dataset.msCh3, autoStart: false, keepReview: true });
      });
      if (curCh) {
        hint.hidden = false;
        hint.textContent = `🧠 記憶口訣（${curCh.label}）：${extractChordCueForRange(curCh.barA, curCh.barB)} · 唔記得先撳「👂 聽呢節聲」靠耳仔估，再撳「🔑 閃起音」，最後先「👁 偷睇」！`;
      }
    } else if (d.stage === 4) {
      const isLeft = d.stage4Sub === 'left';
      ctrl.innerHTML = `
        <span class="ms-goal-pill">🔗 <b>Stage 4 全曲自由盲彈（無拍子機）：</b>完成兩項全曲串連試煉（各 ≥ ${FREE_FULL_ACC}%），彈過每節即刻解鎖變綠！</span>
        <button type="button" class="ms-btn primary" id="msStageActionBtn">${isRun ? '❚❚ 暫停目前練習' : (isLeft ? '▶ 開始單左手全曲盲彈（無拍子機）' : '▶ 開始全曲合手自由盲彈（無拍子機）')}</button>
      `;
      $ms('msStageActionBtn').onclick = () => {
        if (!window.Practice) return;
        if (Practice.running) Practice.stopRun(false);
        else if (typeof Practice.startRun === 'function') Practice.startRun();
      };
      const s4BothOk = curRev ? curRev.doneSubs.has('both') : !!d.stage4FreeBothDone;
      const s4LeftOk = curRev ? curRev.doneSubs.has('left') : !!d.stage4LeftDone;
      const s4Mark = ok => ok ? (curRev ? '🔄✓ ' : '✓ ') : '';
      chips.innerHTML = `
        <button type="button" class="ms-chip ${!isLeft ? 'cur' : (s4BothOk ? 'ok' : '')}" id="msS4Both">${s4Mark(s4BothOk)}🎹 試煉 A：全曲全遮合手自由盲彈（無拍子機）</button>
        <button type="button" class="ms-chip ${isLeft ? 'cur' : (s4LeftOk ? 'ok' : '')}" id="msS4Left">${s4Mark(s4LeftOk)}🤚 試煉 B：單左手全曲自由盲彈（無拍子機）</button>
      `;
      $ms('msS4Both').onclick = () => applyStageConfiguration(4, { sub: 'both', autoStart: false, keepReview: true });
      $ms('msS4Left').onclick = () => applyStageConfiguration(4, { sub: 'left', autoStart: false, keepReview: true });
      hint.hidden = false;
      hint.textContent = isLeft
        ? '🤚 單左手自由盲彈：絕大部分上台忘譜都係左手突然空白！唔開拍子機直接落鍵，專心記清左手伴奏走向，彈完一節後面自動解鎖！'
        : '🔗 合手全曲自由盲彈：唔受拍子機催逼，按自己呼吸把之前每組 4 小節接縫位由頭串到尾；卡住隨時撳「👂 聽呢節聲」靠耳仔接返！';
    } else if (d.stage === 5) {
      const isDrop = d.stage5Sub === 'drop';
      const passedCnt = curRev ? curRev.doneDrops.size : d.dropPoints.filter(x => x.passed).length;
      const s5TempoOk = curRev ? curRev.doneSubs.has('tempo') : !!d.stage5TempoDone;
      const needCnt = Math.min(3, d.dropPoints.length);
      const spd5 = d.stage5Speed || 0.75;
      if (!isDrop) {
        ctrl.innerHTML = `
          <span class="ms-goal-pill">⏱️ <b>Stage 5 合體試煉：</b>遮譜＋跟拍盲彈（≥ ${PASS_ACC}%）＋ 隨機空降點（${passedCnt}/${needCnt}）</span>
          ${speedSegHTML([0.65, 0.75, 0.85], spd5)}
          ${metroSegHTML(d.metroStyle)}
          ${calAndDemoBtnsHTML()}
          <button type="button" class="ms-btn primary" id="msStageActionBtn">${isRun ? '❚❚ 暫停目前練習' : `▶ 開始 ${Math.round(spd5 * 100)}% 遮譜跟拍（1 節預備拍）`}</button>
        `;
        bindMetroAndSpeedControls(ctrl, 5);
        $ms('msStageActionBtn').onclick = () => {
          if (!window.Practice) return;
          if (Practice.running) Practice.stopRun(false);
          else if (typeof Practice.startRun === 'function') Practice.startRun();
        };
      } else {
        ctrl.innerHTML = `
          <span class="ms-goal-pill">🪂 <b>Stage 5 安全空降點抽考：</b>4 小節嚴格 ≥ ${CHUNK_ACC}%（最多錯 1 粒唔偷睇 · 已過 <b>${passedCnt}/${needCnt}</b> 個安全點）</span>
          <button type="button" class="ms-btn primary" id="msRandDropBtn">🎲 隨機抽下一個空降點</button>
        `;
        $ms('msRandDropBtn').onclick = () => applyStageConfiguration(5, { sub: 'drop', randomDrop: true, autoStart: true, keepReview: true });
      }
      const s5Mark = ok => ok ? (curRev ? '🔄✓ ' : '✓ ') : '';
      const dpHtml = isDrop
        ? d.dropPoints.map((dp, i) => {
            const dpOk = curRev ? curRev.doneDrops.has(i) : !!dp.passed;
            const cls = i === d.activeDropIdx ? 'cur' : (dpOk ? 'ok' : '');
            return `<button type="button" class="ms-chip ${cls}" data-ms-dp="${i}">${dpOk ? s5Mark(true) : '🪂 '}${esc(dp.label)}</button>`;
          }).join('')
        : '';
      chips.innerHTML = `
        <button type="button" class="ms-chip ${!isDrop ? 'cur' : (s5TempoOk ? 'ok' : '')}" id="msS5Tempo">${s5Mark(s5TempoOk)}🐢 試煉 A：全曲遮譜跟拍 (${Math.round(spd5 * 100)}%)</button>
        <button type="button" class="ms-chip ${isDrop ? 'cur' : (passedCnt >= needCnt ? 'ok' : '')}" id="msS5Drop">${s5Mark(passedCnt >= needCnt)}🪂 試煉 B：空降點抽考 (${passedCnt}/${needCnt})</button>
        ${dpHtml}
      `;
      $ms('msS5Tempo').onclick = () => applyStageConfiguration(5, { sub: 'tempo', autoStart: false, keepReview: true });
      $ms('msS5Drop').onclick = () => applyStageConfiguration(5, { sub: 'drop', autoStart: false, keepReview: true });
      chips.querySelectorAll('[data-ms-dp]').forEach(b => {
        b.onclick = () => applyStageConfiguration(5, { sub: 'drop', dropIdx: +b.dataset.msDp, autoStart: true, keepReview: true });
      });
      hint.hidden = false;
      if (isDrop) {
        const curDp = d.dropPoints[d.activeDropIdx] || d.dropPoints[0];
        hint.textContent = curDp
          ? `🪂 目前空降起點「第 ${curDp.barA} 小節」記憶錨點：${curDp.cue}（唔睇譜直接由第 ${curDp.barA} 節落手！）`
          : '🪂 點選任何一個安全空降點即可直接盲彈抽考！';
      } else {
        hint.textContent = `⏱️ 合體試煉：全曲遮譜跟住 ${Math.round(spd5 * 100)}% 拍子彈（紅線置頂、彈過即解鎖）；如果 65% 太疏可揀 75%/85%，怕嘀嘀聲可一鍵轉「💡 靜音閃光拍」！`;
      }
    } else if (d.stage === 6) {
      ctrl.innerHTML = `
        <span class="ms-goal-pill">🏆 <b>Stage 6 舞台全盲總驗收：</b>100% 原速、全譜金色遮簾、零停頓一口氣盲彈（達 ≥ ${STAGE6_ACC}% 頒發徽章！）</span>
        ${metroSegHTML(d.metroStyle)}
        ${calAndDemoBtnsHTML()}
        <button type="button" class="ms-btn primary" id="msStageActionBtn">${isRun ? '❚❚ 暫停驗收' : '🎭 開始舞台全盲一 Take 過 (100%)'}</button>
      `;
      bindMetroAndSpeedControls(ctrl, 6);
      $ms('msStageActionBtn').onclick = () => {
        if (!window.Practice) return;
        if (Practice.running) Practice.stopRun(false);
        else applyStageConfiguration(6, { autoStart: true, silentToast: true });
      };
      chips.innerHTML = d.graduated
        ? `<span class="ms-chip ok">🏅 本曲已通過舞台全盲驗收（最高 ${d.stage6BestAcc}%）</span>`
        : `<span style="font-size:11.5px;color:#fde68a">💡 撳「開始舞台全盲一 Take 過」，聽／睇完 4 下預備拍一口氣盲彈到尾，紅線置頂帶拍、完場直出正式評分報告！</span>`;
    }

    syncPurePillRunState();
  }

  /* ==================== 六、開關與生命週期掛接 ==================== */
  function activate() {
    if (typeof S === 'undefined' || !S || !S.arr) {
      alert('請先打開一首比賽樂譜，再開啟「🏆 比賽背譜」全流程過渡模式！');
      return;
    }
    if (window.VoiceCoach) VoiceCoach.unlock();
    if (window.Practice && !Practice.active) Practice.open();
    buildUI();
    captureOriginalPrefsIfNeeded();
    loadSongData();
    st.active = true;
    applyStageConfiguration(st.data.stage || 1, { autoStart: false });
  }

  function deactivate(silent) {
    if (!st.active) return;
    clearTransitionTimer();
    st.reviewSession = null;
    st.active = false;
    closeConfirmModal();
    clearCurtains();
    restoreOriginalPrefs();
    document.body.classList.remove('ms-active');
    renderUI();
    if (!silent && typeof flashT === 'function') {
      flashT('🏆 已暫時關閉比賽背譜模式（本曲進度已自動儲存，下次開返即接續）');
    }
  }

  function toggle() { st.active ? deactivate(false) : activate(); }
  function onPracticeClose() { if (st.active) deactivate(true); }
  function onScoreLoaded() {
    if (!st.active) return;
    const newKey = currentSongKey();
    if (newKey && newKey !== st.songKey) {
      loadSongData();
      applyStageConfiguration(st.data.stage || 1, { autoStart: false });
    }
  }

  return {
    get active() { return st.active; },
    get stage() { return st.data ? st.data.stage : 0; },
    get isBackward() { return !!(st.data && st.data.backwardOrder); },
    get isDropSub() { return !!(st.data && st.data.stage === 5 && st.data.stage5Sub === 'drop'); },
    get data() { return st.data; },
    STAGES,
    activate,
    deactivate,
    toggle,
    toggleFreePractice,
    stepBackStage,
    resetCurrentStageProgress,
    jumpNextTarget,
    setMetroStyle,
    applyStageConfiguration,
    playAudioHintBar,
    stopAudioHint,
    flashStartingNoteHint,
    manualPeekCurrent,
    isBlindBar,
    isStrictBlindStart,
    syncCurtains,
    resetClearedBars,
    onPlayheadProgress,
    syncLatencyBadge: syncPurePillRunState,
    onDemoStateChanged: () => syncPurePillRunState(),
    onRunStateChanged,
    notifyTempoNotStarted,
    onPassFinished,
    onStepHit,
    onPeekNeeded,
    onPracticeClose,
    onScoreLoaded,
    _test: { buildSongChunks, buildDropPoints, extractChordCueForRange, findNextUnfinishedInOrder, isStageMastered, isChunkCleanPass }
  };
})();
