/* ==================== v32 本地曲庫「彈／哼幾粒音搜譜」 (js/lib_search.js) ====================
   擴充現有「曲庫 / 網址」(#lib) 視窗，新增「🔍 彈／哼幾個音搜譜」分頁：
   1. 自動將每次開啟／匯入嘅樂譜（以及 GitHub midi/ 曲庫批量掃描）提取「相對音程指紋（Parsons Code ＋ 半音音程序列）」
      並緩存喺本地 IndexedDB（自動備援 localStorage），連同輕量樂譜快照支援一鍵直接打開。
   2. 支援多種輸入查詢（5–10 粒音即可，不論移咗咩調）：
      - 🎤 對住咪哼一段（複用現有 Hum YIN 音高追蹤與分段演算法）
      - 🎹 內建 2 個八度互動迷你琴鍵點擊
      - ⌨️ 電腦鍵盤（沿用 KeyMap）與 Web MIDI 電鋼琴即時彈奏
   3. 使用移調不變 Smith-Waterman 局部序列比對演算法（結合半音音程容錯＋Parsons Code 輪廓），
      即時排序列出最似嘅前 5 首曲目並一鍵打開。
   ============================================================================================== */
window.LibSearch = (() => {
  const DB_NAME = 'os_melody_lib_v1';
  const STORE_NAME = 'songs';
  const LS_FALLBACK_KEY = 'os.melody.lib.fallback.v1';
  const NOTE_LABELS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

  const st = {
    uiBuilt: false,
    activeTab: 'browse',   // 'browse' | 'search'
    queryPitches: [],      // 查詢輸入嘅 MIDI 音高陣列
    indexCache: [],        // 記憶體同步快取（加速即時比對）
    dbPromise: null,
    indexingBusy: false,

    // 哼唱收音狀態（複用 Hum.liveTracker + Hum.segment）
    humOn: false,
    humStream: null,
    humCtx: null,
    humNode: null,
    humTracker: null,
    humChunks: [],
    humSr: 48000,

    // MIDI 查詢支援
    midiAcc: null,
    midiBound: new WeakSet(),
    midiNames: []
  };

  const $l = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const midiName = m => NOTE_LABELS[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

  /* ==================== 1. IndexedDB (+ localStorage 備援) ==================== */
  function openDB() {
    if (st.dbPromise) return st.dbPromise;
    st.dbPromise = new Promise(resolve => {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = e => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return st.dbPromise;
  }

  async function dbGetAll() {
    const db = await openDB();
    if (!db) {
      try {
        const arr = JSON.parse(localStorage.getItem(LS_FALLBACK_KEY) || '[]');
        return Array.isArray(arr) ? arr : [];
      } catch (e) { return []; }
    }
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  async function dbPut(item) {
    const db = await openDB();
    if (!db) {
      const all = await dbGetAll();
      const idx = all.findIndex(x => x.id === item.id);
      // localStorage 空間有限，備援模式下唔存超大 xml 字串
      const slim = { ...item, xml: (item.xml && item.xml.length < 45000) ? item.xml : null };
      if (idx >= 0) all[idx] = slim; else all.push(slim);
      try { localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(all.slice(-60))); } catch (e) {}
      return;
    }
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  async function dbClear() {
    const db = await openDB();
    try { localStorage.removeItem(LS_FALLBACK_KEY); } catch (e) {}
    if (!db) return;
    return new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  /* ==================== 2. 旋律提取 & 指紋運算（Parsons Code + 相對音程序列） ==================== */
  function pitchesToFingerprint(pitches) {
    const seq = (pitches || []).filter(p => typeof p === 'number' && isFinite(p));
    if (seq.length < 2) return { intervals: [], parsons: '*' };
    const intervals = [];
    let parsons = '*';
    for (let i = 1; i < seq.length; i++) {
      const diff = clamp(Math.round(seq[i] - seq[i - 1]), -18, 18);
      intervals.push(diff);
      parsons += diff > 0 ? 'U' : diff < 0 ? 'D' : 'R';
    }
    return { intervals, parsons };
  }

  function extractSkylineFromNoteList(notes) {
    if (!notes || !notes.length) return [];
    // 按起始時間分組，每個時間點取最高音作為主旋律線（Skyline）
    const byT = new Map();
    for (const n of notes) {
      const tKey = Math.round((n.t != null ? n.t : (n.s != null ? n.s / 4 : n.start || 0)) * 24);
      const p = n.pitch != null ? n.pitch : n.midi;
      if (p == null) continue;
      const cur = byT.get(tKey);
      if (cur == null || p > cur) byT.set(tKey, p);
    }
    const keys = [...byT.keys()].sort((a, b) => a - b);
    const out = [];
    for (const k of keys) {
      out.push(byT.get(k));
      if (out.length >= 260) break; // 前 260 粒主旋律音已涵蓋整首歌主要段落與副歌
    }
    return out;
  }

  function extractCurrentScoreMelody() {
    if ((typeof S === 'undefined' || !S || !S.arr)) return [];
    const V = S.arr;
    // 優先揀人聲分部，否則右手，否則第一個有音高分部
    const parts = (V.parts || []).filter(p => !p.hidden && !p.drum && p.notes && p.notes.length);
    const voc = parts.find(p => /人聲|vocal|voice|sing|melody|主唱/i.test(p.label || ''));
    let src = voc ? voc.notes : (V.rh && V.rh.length ? V.rh : (parts.length ? parts[0].notes : V.lh || []));
    return extractSkylineFromNoteList(src);
  }

  /* ==================== 3. 移調不變局部序列比對演算法（Smith-Waterman） ==================== */
  function matchQueryToSong(qPitches, song) {
    if (!qPitches || qPitches.length < 3 || !song || !song.intervals || song.intervals.length < 2) {
      return { score: 0, offset: 0 };
    }
    const qFp = pitchesToFingerprint(qPitches);
    const Q = qFp.intervals;
    const S_iv = song.intervals;
    const n = Q.length;
    const m = S_iv.length;
    if (!n || !m) return { score: 0, offset: 0 };

    // A. 半音音程序列 Smith-Waterman 局部比對（完全移調不變，對哼唱 ±1 半音寬容）
    const GAP = -1.65;
    let prev = new Float32Array(m + 1);
    let curr = new Float32Array(m + 1);
    let bestIv = 0, bestEnd = 0;

    for (let i = 1; i <= n; i++) {
      curr.fill(0);
      const qi = Q[i - 1];
      for (let j = 1; j <= m; j++) {
        const sj = S_iv[j - 1];
        const diff = Math.abs(qi - sj);
        let sub;
        if (diff === 0) sub = 2.6;
        else if (diff === 1) sub = 1.35;          // 哼唱輕微偏半音依然得分
        else if (diff === 2 && Math.sign(qi) === Math.sign(sj)) sub = 0.35;
        else if (Math.sign(qi) === Math.sign(sj) && qi !== 0) sub = -0.35; // 方向啱但跳度有差
        else sub = -2.1;

        const v = Math.max(0, prev[j - 1] + sub, prev[j] + GAP, curr[j - 1] + GAP);
        curr[j] = v;
        if (v > bestIv) { bestIv = v; bestEnd = j; }
      }
      const tmp = prev; prev = curr; curr = tmp;
    }
    const maxIvScore = n * 2.6;
    const ivNorm = clamp(bestIv / Math.max(1e-6, maxIvScore), 0, 1);

    // B. Parsons Code 輪廓局部比對（強化對走音哼唱嘅召回率）
    const qP = qFp.parsons.slice(1);
    const sP = (song.parsons || '*').slice(1);
    let bestPar = 0;
    if (qP.length && sP.length) {
      let pPrev = new Float32Array(sP.length + 1);
      let pCurr = new Float32Array(sP.length + 1);
      for (let i = 1; i <= qP.length; i++) {
        pCurr.fill(0);
        for (let j = 1; j <= sP.length; j++) {
          const sub = qP[i - 1] === sP[j - 1] ? 2.0 : -1.2;
          const v = Math.max(0, pPrev[j - 1] + sub, pPrev[j] - 1.3, pCurr[j - 1] - 1.3);
          pCurr[j] = v;
          if (v > bestPar) bestPar = v;
        }
        const t = pPrev; pPrev = pCurr; pCurr = t;
      }
    }
    const parNorm = clamp(bestPar / Math.max(1e-6, qP.length * 2.0), 0, 1);

    // 綜合相似度（音程精準度 72% ＋ Parsons 輪廓 28%）
    const combined = Math.round(clamp((ivNorm * 0.72 + parNorm * 0.28) * 100, 0, 100));
    const offset = Math.max(0, bestEnd - n);
    return { score: combined, offset };
  }

  /* ==================== 4. 索引目前樂譜 & 批量索引 GitHub midi/ 曲庫 ==================== */
  async function refreshCache() {
    st.indexCache = await dbGetAll();
    // 若本地曲庫全空，自動放入示範曲（歡樂頌），等用家即刻試到搜譜效果！
    if (!st.indexCache.length && typeof Core !== 'undefined' && Core.demoNotes) {
      const demoSky = extractSkylineFromNoteList(Core.demoNotes().filter(n => n.pitch >= 64));
      const fp = pitchesToFingerprint(demoSky);
      const demoEntry = {
        id: 'demo::ode_to_joy',
        title: '歡樂頌（示範）',
        source: 'demo',
        midiUrl: null,
        xml: null,
        bpm: 97,
        totalBars: 16,
        noteCount: demoSky.length,
        intervals: fp.intervals,
        parsons: fp.parsons,
        updatedAt: Date.now()
      };
      await dbPut(demoEntry);
      st.indexCache = [demoEntry];
    }
    updateIndexStatUI();
  }

  async function indexCurrentScore(silent) {
    if ((typeof S === 'undefined' || !S || !S.arr)) return;
    const melody = extractCurrentScoreMelody();
    if (melody.length < 4) return;
    const fp = pitchesToFingerprint(melody);
    const title = (S.title || '未命名').trim();
    const isDemo = S.sourceLabel === '示範';
    const id = isDemo ? 'demo::ode_to_joy' : (S.midiUrl ? ('url::' + S.midiUrl) : ('local::' + title));

    let xmlSnap = null;
    if (!S.midiUrl && !isDemo && typeof Core !== 'undefined' && Core.toMusicXML) {
      try {
        const xml = Core.toMusicXML(S.arr, typeof scoreOpts === 'function' ? scoreOpts(0) : { title });
        if (xml && xml.length <= 450000) xmlSnap = xml;
      } catch (e) {}
    }

    const entry = {
      id,
      title,
      source: isDemo ? 'demo' : (S.midiUrl ? 'github' : 'local'),
      midiUrl: S.midiUrl || null,
      xml: xmlSnap,
      bpm: S.arr.bpm || 100,
      totalBars: S.arr.totalBars || 1,
      noteCount: melody.length,
      intervals: fp.intervals,
      parsons: fp.parsons,
      updatedAt: Date.now()
    };

    await dbPut(entry);
    await refreshCache();
    if (!silent) {
      setStatus(`✓ 已將《${title}》建立旋律指紋並存入本地曲庫（共 ${st.indexCache.length} 首）`);
      if (st.queryPitches.length >= 3) runSearch();
    }
  }

  async function indexGitHubRepo() {
    if (st.indexingBusy) return;
    const repoInp = $l('repoName');
    const repo = ((repoInp && repoInp.value) || (typeof guessRepo === 'function' ? guessRepo() : '') || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      alert('請先喺「網址 / GitHub 曲庫」分頁填好你嘅 GitHub repo（例如 帳號/Music-Audio-to-Score）！');
      return;
    }

    st.indexingBusy = true;
    const btn = $l('lsIndexRepoBtn');
    if (btn) btn.disabled = true;
    setStatus(`正在讀取 GitHub ${repo}/midi 目錄…`);

    try {
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/midi`);
      if (!r.ok) throw new Error(`GitHub 回覆 ${r.status}`);
      const items = (await r.json()).filter(x => x.type === 'file' && /\.(midi?|musicxml|xml|mxl)$/i.test(x.name));
      if (!items.length) throw new Error('midi 資料夾內未搵到 .mid / .musicxml 檔案');

      const existingById = new Map(st.indexCache.map(x => [x.id, x]));
      let added = 0, skipped = 0;

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const id = 'url::' + it.download_url;
        if (existingById.has(id)) { skipped++; continue; }
        setStatus(`掃描並提取指紋 (${i + 1}/${items.length})：${it.name}…`);
        try {
          const resp = await fetch(it.download_url);
          if (!resp.ok) continue;
          const buf = await resp.arrayBuffer();
          const h = new Uint8Array(buf.slice(0, 4));
          const isMidi = h[0] === 0x4d && h[1] === 0x54 && h[2] === 0x68 && h[3] === 0x64;

          let melody = [], bpm = 100, totalBars = 1, title = it.name.replace(/\.(midi?|musicxml|xml|mxl)$/i, '');
          if (isMidi && typeof Midi !== 'undefined') {
            const midi = new Midi(buf);
            bpm = Math.round((midi.header.tempos[0] && midi.header.tempos[0].bpm) || 100);
            const all = [];
            for (const tr of midi.tracks) {
              if (tr.channel === 9 || (tr.instrument && tr.instrument.percussion)) continue;
              for (const n of tr.notes) all.push({ pitch: n.midi, t: n.time });
            }
            melody = extractSkylineFromNoteList(all);
            totalBars = Math.max(1, Math.ceil(((midi.duration || 4) * bpm / 60) / 4));
          } else if (typeof musicXMLText === 'function' && typeof parseMusicXML === 'function') {
            const parsed = parseMusicXML(await musicXMLText(buf));
            if (parsed.title) title = parsed.title;
            bpm = parsed.bpm || 100;
            const trk = (parsed.tracks || []).find(t => !t.drum && t.notes && t.notes.length);
            if (trk) melody = extractSkylineFromNoteList(trk.notes);
            totalBars = Math.max(1, Math.ceil(((melody.length || 4) / 4)));
          }

          if (melody.length >= 4) {
            const fp = pitchesToFingerprint(melody);
            await dbPut({
              id,
              title,
              source: 'github',
              midiUrl: it.download_url,
              xml: null,
              bpm,
              totalBars,
              noteCount: melody.length,
              intervals: fp.intervals,
              parsons: fp.parsons,
              updatedAt: Date.now()
            });
            added++;
          }
        } catch (errOne) {
          console.warn('Skip indexing', it.name, errOne);
        }
      }

      await refreshCache();
      setStatus(`✅ GitHub 曲庫索引完成：新增 ${added} 首、已有 ${skipped} 首（總緩存 ${st.indexCache.length} 首）`);
      if (st.queryPitches.length >= 3) runSearch();
    } catch (err) {
      setStatus('掃描 GitHub 曲庫失敗：' + (err.message || err));
    } finally {
      st.indexingBusy = false;
      if (btn) btn.disabled = false;
    }
  }

  /* ==================== 5. 哼唱收音查詢（複用 Hum YIN 追蹤器） ==================== */
  async function toggleHumQuery() {
    if (st.humOn) {
      stopHumQuery(true);
      return;
    }
    if (window.MicHelper && !MicHelper.isSupported()) {
      const msg = MicHelper.unsupportedReason('哼唱搜譜') + '（你亦可以直接撳下面迷你琴鍵或電鋼琴彈幾個音搜譜）';
      setStatus('❌ ' + msg);
      alert(msg);
      return;
    }
    if (typeof Hum === 'undefined' || !Hum.liveTracker) {
      alert('找不到 Hum 音高引擎。');
      return;
    }

    try {
      const mh = await window.MicHelper.acquire({
        owner: 'lib_search',
        feature: '哼唱搜譜',
        echoCancellation: false,
        needContext: true,
        stopPrev: () => stopHumQuery(false)
      });
      const stream = mh.stream;
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const src = chain ? chain.source : ctx.createMediaStreamSource(stream);
      const feed = chain ? chain.output : src;
      const node = ctx.createScriptProcessor(2048, 1, 1);

      st.humHandle = mh;
      st.humChain = chain;
      st.humSource = src;
      st.humStream = stream;
      st.humCtx = ctx;
      st.humNode = node;
      st.humSr = ctx.sampleRate;
      st.humChunks = [];
      st.humTracker = Hum.liveTracker(ctx.sampleRate);
      st.humOn = true;

      node.onaudioprocess = ev => {
        if (!st.humOn) return;
        const ch = ev.inputBuffer.getChannelData(0);
        st.humChunks.push(new Float32Array(ch));
        let sq = 0;
        for (let i = 0; i < ch.length; i += 4) sq += ch[i] * ch[i];
        const rms = Math.sqrt(sq / (ch.length / 4));
        const pct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : clamp(Math.round(Math.pow(rms * 14, 0.65) * 100), 0, 100);
        if ($l('lsMicLvl')) $l('lsMicLvl').style.width = pct + '%';
        try { st.humTracker.push(ch); } catch (e) {}
      };
      feed.connect(node);
      mh.connectSilentSink(node);

      const btn = $l('lsHumBtn');
      if (btn) { btn.textContent = '■ 停止哼唱並搜尋'; btn.classList.add('on'); }
      setStatus('🎤 對住咪哼 5–10 粒音（例如「啦 啦 啦…」），哼完再撳一下即刻搜譜！');
    } catch (err) {
      stopHumQuery(false);
      const msg = window.MicHelper ? MicHelper.formatError(err, '哼唱搜譜') : ('開唔到咪高峰：' + (err.message || err));
      setStatus('❌ ' + msg.replace(/\n+/g, ' '));
      alert(msg);
    }
  }

  function stopHumQuery(doExtract) {
    const wasOn = st.humOn;
    st.humOn = false;
    if (st.humNode) { try { st.humNode.onaudioprocess = null; st.humNode.disconnect(); } catch (e) {} st.humNode = null; }
    if (st.humSource) { try { st.humSource.disconnect(); } catch (e) {} st.humSource = null; }
    if (st.humHandle) {
      try { st.humHandle.release(); } catch (e) {}
      st.humHandle = null; st.humStream = null; st.humCtx = null;
    } else {
      if (st.humStream) { try { st.humStream.getTracks().forEach(t => t.stop()); } catch (e) {} st.humStream = null; }
      if (st.humCtx) { try { st.humCtx.close(); } catch (e) {} st.humCtx = null; }
    }
    if ($l('lsMicLvl')) $l('lsMicLvl').style.width = '0%';
    const btn = $l('lsHumBtn');
    if (btn) { btn.textContent = '🎤 對咪哼唱搜譜'; btn.classList.remove('on'); }

    if (!wasOn || !doExtract || !st.humChunks.length) return;

    // 合併錄音並使用 Hum.track + Hum.segment 提取音符序列
    let totalLen = 0;
    for (const c of st.humChunks) totalLen += c.length;
    const mono = new Float32Array(totalLen);
    let off = 0;
    for (const c of st.humChunks) { mono.set(c, off); off += c.length; }
    st.humChunks = [];

    try {
      const tr = Hum.track(mono, st.humSr);
      let segs = Hum.segment(tr, { scoop: true });
      if (Hum.clean) segs = Hum.clean(segs, 1).notes;
      const pitches = segs.map(s => Math.round(s.p)).slice(0, 24);
      if (pitches.length < 3) {
        setStatus('偵測唔到足夠音符（最少需要 3 粒清晰哼唱音），請大聲少少再哼一次，或者直接撳下面琴鍵！');
        return;
      }
      st.queryPitches = pitches;
      renderQueryStrip();
      runSearch();
      setStatus(`✓ 辨識到 ${pitches.length} 粒哼唱音，已按移調不變相對音程完成比對！`);
    } catch (err) {
      setStatus('哼唱解析失敗：' + (err.message || err));
    }
  }

  /* ==================== 6. MIDI 與迷你琴鍵查詢輸入 ==================== */
  function pushQueryPitch(pitch) {
    if (typeof Live !== 'undefined') {
      if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
      Live.ready().then(() => {
        Live.on(pitch, 0.78);
        setTimeout(() => Live.off(pitch), 240);
      });
    }
    st.queryPitches.push(pitch);
    if (st.queryPitches.length > 24) st.queryPitches.shift();
    renderQueryStrip();
    if (st.queryPitches.length >= 3) runSearch();
  }

  function initMidiForSearch() {
    if (!navigator.requestMIDIAccess) return;
    if (st.midiAcc) { bindMidi(st.midiAcc); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.midiAcc = acc;
      acc.addEventListener('statechange', () => bindMidi(acc));
      bindMidi(acc);
    }).catch(() => {});
  }

  function bindMidi(acc) {
    const names = [];
    acc.inputs.forEach(inp => {
      names.push(inp.name || 'MIDI');
      if (!st.midiBound.has(inp)) {
        st.midiBound.add(inp);
        inp.addEventListener('midimessage', ev => {
          const libEl = $l('lib');
          if (!libEl || libEl.hidden || st.activeTab !== 'search') return;
          const d = ev.data;
          if (!d || d.length < 3) return;
          if ((d[0] & 0xf0) === 0x90 && d[2] > 0) pushQueryPitch(d[1]);
        });
      }
    });
    st.midiNames = names;
    const b = $l('lsMidiBadge');
    if (b) {
      b.textContent = names.length ? `🎹 MIDI 已連接 (${names[0]})` : '🎹 支援 MIDI / 鍵盤 / 點擊琴鍵';
      b.className = names.length ? 'ls-badge ok' : 'ls-badge';
    }
  }

  /* ==================== 7. 渲染查詢條、搜尋結果與一鍵打開 ==================== */
  function renderQueryStrip() {
    const host = $l('lsQueryNotes');
    const pEl = $l('lsQueryParsons');
    if (host) {
      if (!st.queryPitches.length) {
        host.innerHTML = '<span class="muted">喺下面迷你琴鍵、電腦鍵盤、電鋼琴 MIDI 隨手彈 5–10 粒音，或者撳「🎤 對咪哼唱搜譜」（任何調都搜到！）</span>';
      } else {
        host.innerHTML = st.queryPitches.map(p => `<span class="ls-chip">${esc(midiName(p))}</span>`).join('');
      }
    }
    if (pEl) {
      const fp = pitchesToFingerprint(st.queryPitches);
      pEl.textContent = st.queryPitches.length >= 2
        ? `Parsons 輪廓：${fp.parsons}　｜　半音音程：[${fp.intervals.map(x => (x > 0 ? '+' + x : String(x))).join(', ')}]`
        : '最少輸入 3 粒音（建議 5–10 粒音最精準）';
    }
  }

  function updateIndexStatUI() {
    const el = $l('lsIndexStat');
    if (!el) return;
    const nLocal = st.indexCache.filter(x => x.source === 'local').length;
    const nGh = st.indexCache.filter(x => x.source === 'github').length;
    el.textContent = `本地旋律指紋庫：共 ${st.indexCache.length} 首（本機開啟過 ${nLocal} 首 · GitHub 曲庫 ${nGh} 首）`;
  }

  function setStatus(msg) {
    if ($l('lsStatusMsg')) $l('lsStatusMsg').textContent = msg;
  }

  function runSearch() {
    const host = $l('lsResults');
    if (!host) return;
    if (st.queryPitches.length < 3) {
      host.innerHTML = '<div class="muted" style="padding:8px 2px">請至少彈奏或哼唱 3 粒音（建議 5–10 粒音，任何調都可準確匹配）。</div>';
      return;
    }
    if (!st.indexCache.length) {
      host.innerHTML = '<div class="muted" style="padding:8px 2px">本地指紋庫未有歌曲：請先打開一兩首歌，或撳「📥 掃描索引 GitHub 曲庫」。</div>';
      return;
    }

    const ranked = st.indexCache.map(song => {
      const m = matchQueryToSong(st.queryPitches, song);
      return { song, score: m.score, offset: m.offset };
    }).sort((a, b) => b.score - a.score || (b.song.updatedAt || 0) - (a.song.updatedAt || 0)).slice(0, 5);

    host.innerHTML = ranked.map((item, idx) => {
      const s = item.song;
      const srcTag = s.source === 'github' ? 'GitHub 曲庫' : s.source === 'demo' ? '內建示範' : '本機緩存';
      const canOpen = s.source === 'demo' || !!s.midiUrl || !!s.xml;
      return `
        <div class="ls-res-row">
          <span class="ls-res-rank">${idx + 1}</span>
          <div class="ls-res-info">
            <b>${esc(s.title)}</b>
            <small>${esc(srcTag)} · 約 ${s.bpm || 100} BPM · 匹配位置第 ${item.offset + 1} 音附近 · 指紋 ${s.noteCount || 0} 音</small>
          </div>
          <span class="ls-res-score">${item.score}% 相似</span>
          <button type="button" class="btn primary" style="padding:5px 10px;font-size:12.5px" data-open-idx="${idx}" ${canOpen ? '' : 'disabled'}>▶ 打開</button>
        </div>
      `;
    }).join('');

    host.querySelectorAll('[data-open-idx]').forEach(btn => {
      btn.onclick = () => openMatchedSong(ranked[+btn.dataset.openIdx].song);
    });
  }

  async function openMatchedSong(song) {
    if (!song) return;
    stopHumQuery(false);
    if (song.source === 'demo') {
      if ($l('lib')) $l('lib').hidden = true;
      const bDemo = $l('btnDemo');
      if (bDemo) bDemo.click();
      return;
    }
    if (song.midiUrl && typeof loadMidiUrl === 'function') {
      await loadMidiUrl(song.midiUrl);
      return;
    }
    if (song.xml && typeof loadMusicXML === 'function') {
      if ($l('lib')) $l('lib').hidden = true;
      loadMusicXML(song.xml, song.title + '.musicxml');
      return;
    }
    alert(`《${song.title}》只緩存咗指紋（檔案過大未緩存副本），請重新由電腦匯入原檔。`);
  }

  /* ==================== 8. 擴充現有 #lib 視窗 UI ==================== */
  function buildMiniPiano(host) {
    if (!host) return;
    // 2 個完整八度：C4 (60) .. B5 (83)
    const whites = [];
    for (let p = 60; p <= 83; p++) if (![1, 3, 6, 8, 10].includes(p % 12)) whites.push(p);
    const nW = whites.length;

    const wWrap = document.createElement('div');
    wWrap.className = 'ls-whites';
    const whiteIdxByPitch = new Map();
    whites.forEach((p, idx) => {
      whiteIdxByPitch.set(p, idx);
      const k = document.createElement('div');
      k.className = 'ls-wkey';
      k.textContent = p % 12 === 0 ? ('C' + (Math.floor(p / 12) - 1)) : NOTE_LABELS[p % 12];
      k.onpointerdown = ev => {
        ev.preventDefault();
        k.classList.add('hit');
        setTimeout(() => k.classList.remove('hit'), 180);
        pushQueryPitch(p);
      };
      wWrap.appendChild(k);
    });
    host.appendChild(wWrap);

    for (let p = 60; p <= 83; p++) {
      if (![1, 3, 6, 8, 10].includes(p % 12)) continue;
      const lwIdx = whiteIdxByPitch.get(p - 1);
      if (lwIdx == null) continue;
      const bk = document.createElement('div');
      bk.className = 'ls-bkey';
      const wPct = (100 / nW) * 0.64;
      const leftPct = ((lwIdx + 1) / nW) * 100 - wPct * 0.5;
      bk.style.left = leftPct.toFixed(3) + '%';
      bk.style.width = wPct.toFixed(3) + '%';
      bk.onpointerdown = ev => {
        ev.preventDefault();
        bk.classList.add('hit');
        setTimeout(() => bk.classList.remove('hit'), 180);
        pushQueryPitch(p);
      };
      host.appendChild(bk);
    }
  }

  function enhanceLibModal() {
    if (st.uiBuilt) return;
    const lib = $l('lib');
    if (!lib) return;
    const card = lib.querySelector('.card');
    if (!card) return;
    st.uiBuilt = true;

    const h2 = card.querySelector('h2');
    const footerRow = card.querySelector('#libClose') ? card.querySelector('#libClose').closest('.row') : null;

    // 將原有內容（h2 之後、footerRow 之前）包進 #libTabBrowse，100% 保留原有 DOM ID 與事件！
    const browsePane = document.createElement('div');
    browsePane.id = 'libTabBrowse';
    browsePane.className = 'ls-panel';
    const toMove = [];
    let cur = h2 ? h2.nextElementSibling : card.firstElementChild;
    while (cur && cur !== footerRow) {
      toMove.push(cur);
      cur = cur.nextElementSibling;
    }
    toMove.forEach(el => browsePane.appendChild(el));

    // 建立頂部分頁切換列
    const tabs = document.createElement('div');
    tabs.id = 'libTabs';
    tabs.className = 'ls-tabs';
    tabs.innerHTML = `
      <button type="button" class="ls-tab on" data-ltab="browse">📂 網址 / GitHub 曲庫</button>
      <button type="button" class="ls-tab" data-ltab="search">🔍 彈／哼幾個音搜譜</button>
    `;

    // 建立「彈／哼幾個音搜譜」分頁
    const searchPane = document.createElement('div');
    searchPane.id = 'libTabSearch';
    searchPane.className = 'ls-panel';
    searchPane.hidden = true;
    searchPane.innerHTML = `
      <div class="ls-query-box">
        <div class="ls-toolbar">
          <button type="button" class="btn ls-btn-hum" id="lsHumBtn" title="對住咪哼 5–10 粒音，不論移調自動搜譜">🎤 對咪哼唱搜譜</button>
          <span class="ls-meter" title="咪高峰音量"><i id="lsMicLvl"></i></span>
          <span class="ls-badge" id="lsMidiBadge">🎹 支援 MIDI / 鍵盤 / 點擊琴鍵</span>
          <span style="flex:1"></span>
          <button type="button" class="btn" id="lsBackBtn" title="刪走最後一粒音">⌫ 退一音</button>
          <button type="button" class="btn" id="lsClearQueryBtn">🧹 清空</button>
          <button type="button" class="btn primary" id="lsSearchNowBtn">🔍 搜譜</button>
        </div>

        <div class="ls-notes-strip" id="lsQueryNotes"></div>
        <div class="ls-parsons" id="lsQueryParsons">最少輸入 3 粒音（建議 5–10 粒音最精準）</div>
        <div class="ls-piano" id="lsMiniPiano"></div>
        <div class="muted" id="lsStatusMsg">支援任何移調比對：無論你用 C 調、G 調定高／低八度彈哼，都會自動搵出最似嘅 Top 5 曲目。</div>
      </div>

      <div class="ls-index-bar">
        <span id="lsIndexStat">本地旋律指紋庫：讀取中…</span>
        <span style="flex:1"></span>
        <button type="button" class="btn" style="padding:4px 9px;font-size:12px" id="lsIndexBtn" title="立即將目前打開緊嘅樂譜加入本地指紋庫">➕ 索引目前樂譜</button>
        <button type="button" class="btn" style="padding:4px 9px;font-size:12px" id="lsIndexRepoBtn" title="讀取並緩存 GitHub midi/ 資料夾內全部歌曲指紋">📥 掃描索引 GitHub 曲庫</button>
        <button type="button" class="btn" style="padding:4px 9px;font-size:12px" id="lsClearCacheBtn" title="清除本地指紋緩存">🗑 清除緩存</button>
      </div>

      <div class="ls-results" id="lsResults"></div>
    `;

    if (h2) {
      h2.insertAdjacentElement('afterend', tabs);
      tabs.insertAdjacentElement('afterend', browsePane);
      browsePane.insertAdjacentElement('afterend', searchPane);
    } else {
      card.prepend(searchPane);
      card.prepend(browsePane);
      card.prepend(tabs);
    }

    buildMiniPiano($l('lsMiniPiano'));

    tabs.querySelectorAll('.ls-tab').forEach(btn => {
      btn.onclick = () => switchLibTab(btn.dataset.ltab);
    });

    $l('lsHumBtn').onclick = toggleHumQuery;
    $l('lsBackBtn').onclick = () => {
      st.queryPitches.pop();
      renderQueryStrip();
      runSearch();
    };
    $l('lsClearQueryBtn').onclick = () => {
      st.queryPitches = [];
      renderQueryStrip();
      runSearch();
    };
    $l('lsSearchNowBtn').onclick = runSearch;
    $l('lsIndexBtn').onclick = () => indexCurrentScore(false);
    $l('lsIndexRepoBtn').onclick = indexGitHubRepo;
    $l('lsClearCacheBtn').onclick = async () => {
      if (!confirm('確定清除本地旋律指紋緩存？')) return;
      await dbClear();
      await refreshCache();
      runSearch();
      setStatus('已清除並重設本地指紋庫。');
    };

    // 關閉 #lib 視窗時確保停止咪高峰收音
    const origClose = $l('libClose');
    if (origClose) origClose.addEventListener('click', () => stopHumQuery(false));
    lib.addEventListener('click', e => { if (e.target === lib) stopHumQuery(false); });

    // 開啟 #lib 視窗時自動刷新指紋統計
    const btnLib = $l('btnLib');
    if (btnLib) btnLib.addEventListener('click', () => { refreshCache(); initMidiForSearch(); });

    // 支援電腦鍵盤喺搜譜分頁直接彈幾個音（用 KeyMap）
    window.addEventListener('keydown', e => {
      if (lib.hidden || st.activeTab !== 'search') return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace') { e.preventDefault(); $l('lsBackBtn').click(); return; }
      if (e.key === 'Escape') { stopHumQuery(false); lib.hidden = true; return; }
      if (typeof KeyMap !== 'undefined') {
        const m = KeyMap.get()[e.code];
        if (m != null && !e.repeat) {
          e.preventDefault();
          pushQueryPitch(m);
        }
      }
    });

    renderQueryStrip();
    refreshCache();
  }

  function switchLibTab(tab) {
    if (tab !== 'search' && st.humOn) stopHumQuery(false);
    st.activeTab = tab;
    const tabs = $l('libTabs');
    if (tabs) tabs.querySelectorAll('.ls-tab').forEach(b => b.classList.toggle('on', b.dataset.ltab === tab));
    if ($l('libTabBrowse')) $l('libTabBrowse').hidden = tab !== 'browse';
    if ($l('libTabSearch')) $l('libTabSearch').hidden = tab !== 'search';
    if (tab === 'search') {
      refreshCache();
      initMidiForSearch();
      renderQueryStrip();
      if (st.queryPitches.length >= 3) runSearch();
    }
  }

  function openSearchTab() {
    enhanceLibModal();
    if ($l('lib')) $l('lib').hidden = false;
    switchLibTab('search');
  }

  function onScoreLoaded() {
    // 每次載入新歌自動靜默提取並緩存旋律指紋
    setTimeout(() => { indexCurrentScore(true); }, 220);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enhanceLibModal);
  } else {
    enhanceLibModal();
  }

  return {
    openSearchTab,
    indexCurrentScore,
    onScoreLoaded,
    pitchesToFingerprint,
    matchQueryToSong,
    getIndex: () => st.indexCache.slice()
  };
})();
