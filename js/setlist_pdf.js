/* ==================== v66 考級／演出歌單 (Setlist) ＋ 頂部多曲分頁 (Tabs) ＋ 原生 PDF 電子譜架 (js/setlist_pdf.js) ====================
   與現有本地 IndexedDB 及 v65 Apple Pencil 手寫批註圖層無縫整合：
   1. 📚 考級／演出歌單（Setlist）：建立／改名／封存／還原多個歌單、曲目拖拉或按鈕排序、置頂（Pin）、標籤篩選、小節／頁碼書籤、IMSLP 古典公有譜快搜
   2. 🗂️ 頂部多曲分頁列（Tabs）：同時開啟多首 MusicXML 與原版 PDF 樂譜，一撳切換並自動保存目前小節／頁碼與批註；琴架全螢幕同步顯示「⏮ 上一首 / 下一首 ⏭」
   3. 📄 原生 PDF 直接閱讀器（免 OMR 掃譜）：動態載入 pdf.js（附離線提示）、單頁 / 橫屏雙頁並排 / 半頁翻頁（可拖分隔線）/ 四頁縮圖總覽、定速自動捲動、藍牙踏板與三種護眼紙色
   4. ✂️ PDF 白邊裁切（自動偵測＋四邊微調＋單頁／奇偶頁／全本套用）＋ 頁面重排／隱藏空白封面 ＋ 紙面自訂反覆跳轉按鈕（Page Jump）＋ Apple Pencil 手寫批註與帶批註 PDF 匯出
   ======================================================================================================================================== */
window.SetlistPdf = (() => {
  const $s = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const safeName = s => String(s || 'score').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'score';

  const DB_NAME = 'os_setlist_pdf_v1';
  const STORE_SONGS = 'songs';
  const STORE_LISTS = 'setlists';
  const LS_META_KEY = 'os.setlist.meta.v66';
  const LS_PDF_HALF = 'os.pdfHalfRatio.v66';
  const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  /* ==================== 一、純演算法核心（Setlist CRUD、Tabs 狀態機、PDF 裁切／頁序／跳轉，可單測） ==================== */
  function createSetlistInArr(lists, name) {
    const clean = String(name || '').trim() || `新歌單 ${lists.length + 1}`;
    const sl = {
      id: 'sl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
      name: clean,
      archived: false,
      itemIds: [],
      createdAt: Date.now()
    };
    return { lists: lists.concat([sl]), created: sl };
  }

  function renameSetlistInArr(lists, id, newName) {
    const nm = String(newName || '').trim();
    if (!nm) return lists;
    return lists.map(sl => sl.id === id ? { ...sl, name: nm } : sl);
  }

  function toggleArchiveSetlistInArr(lists, id) {
    return lists.map(sl => sl.id === id ? { ...sl, archived: !sl.archived } : sl);
  }

  function deleteSetlistInArr(lists, id) {
    return lists.filter(sl => sl.id !== id);
  }

  function addSongToSetlistInArr(lists, setlistId, songId) {
    return lists.map(sl => {
      if (sl.id !== setlistId) return sl;
      if (sl.itemIds.includes(songId)) return sl;
      return { ...sl, itemIds: sl.itemIds.concat([songId]) };
    });
  }

  function removeSongFromSetlistInArr(lists, setlistId, songId) {
    return lists.map(sl => sl.id === setlistId ? { ...sl, itemIds: sl.itemIds.filter(x => x !== songId) } : sl);
  }

  function reorderSetlistItemInArr(lists, setlistId, fromIdx, toIdx) {
    return lists.map(sl => {
      if (sl.id !== setlistId) return sl;
      const arr = sl.itemIds.slice();
      if (fromIdx < 0 || fromIdx >= arr.length || toIdx < 0 || toIdx >= arr.length || fromIdx === toIdx) return sl;
      const [moved] = arr.splice(fromIdx, 1);
      arr.splice(toIdx, 0, moved);
      return { ...sl, itemIds: arr };
    });
  }

  // 多曲分頁狀態機（純函數）
  function openTabInState(tabState, songMeta) {
    const tabs = (tabState.tabs || []).slice();
    const exist = tabs.findIndex(t => t.songId === songMeta.id);
    if (exist >= 0) {
      tabs[exist] = { ...tabs[exist], title: songMeta.title, kind: songMeta.kind };
      return { tabs, activeId: songMeta.id };
    }
    tabs.push({
      songId: songMeta.id,
      title: songMeta.title || '未命名',
      kind: songMeta.kind || 'score', // 'score' | 'pdf'
      lastPos: songMeta.lastPos || 0
    });
    if (tabs.length > 10) tabs.shift();
    return { tabs, activeId: songMeta.id };
  }

  function closeTabInState(tabState, songId) {
    const tabs = (tabState.tabs || []).filter(t => t.songId !== songId);
    let activeId = tabState.activeId;
    if (activeId === songId) {
      activeId = tabs.length ? tabs[tabs.length - 1].songId : null;
    }
    return { tabs, activeId };
  }

  // PDF 裁切矩形邊界正規化（top/right/bottom/left 範圍 0..0.42，保證保留最少 30% 有效譜面寬高！）
  function normalizeCropRect(crop) {
    const c = crop || {};
    let top = clamp(Number(c.top) || 0, 0, 0.42);
    let bottom = clamp(Number(c.bottom) || 0, 0, 0.42);
    let left = clamp(Number(c.left) || 0, 0, 0.42);
    let right = clamp(Number(c.right) || 0, 0, 0.42);
    if (top + bottom > 0.70) {
      const k = 0.70 / (top + bottom);
      top *= k; bottom *= k;
    }
    if (left + right > 0.70) {
      const k = 0.70 / (left + right);
      left *= k; right *= k;
    }
    return {
      top: Math.round(top * 1000) / 1000,
      right: Math.round(right * 1000) / 1000,
      bottom: Math.round(bottom * 1000) / 1000,
      left: Math.round(left * 1000) / 1000
    };
  }

  function applyCropScope(cropsMap, totalPages, curOrigPage, cropRect, scope) {
    const norm = normalizeCropRect(cropRect);
    const out = { ...(cropsMap || {}) };
    if (scope === 'page') {
      out[curOrigPage] = norm;
    } else if (scope === 'odd') {
      for (let p = 1; p <= totalPages; p += 2) out[p] = { ...norm };
    } else if (scope === 'even') {
      for (let p = 2; p <= totalPages; p += 2) out[p] = { ...norm };
    } else {
      for (let p = 1; p <= totalPages; p++) out[p] = { ...norm };
    }
    return out;
  }

  function detectAutoCropFromRgba(rgba, width, height, padFrac = 0.015) {
    if (!rgba || !width || !height) return normalizeCropRect({});
    let minX = width, maxX = -1, minY = height, maxY = -1;
    const stepX = Math.max(1, Math.floor(width / 320));
    const stepY = Math.max(1, Math.floor(height / 420));
    for (let y = 0; y < height; y += stepY) {
      for (let x = 0; x < width; x += stepX) {
        const idx = (y * width + x) * 4;
        const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
        if (rgba[idx + 3] > 20 && lum < 236) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX <= minX || maxY <= minY) return normalizeCropRect({});
    return normalizeCropRect({
      left: Math.max(0, minX / width - padFrac),
      right: Math.max(0, 1 - (maxX + 1) / width - padFrac),
      top: Math.max(0, minY / height - padFrac),
      bottom: Math.max(0, 1 - (maxY + 1) / height - padFrac)
    });
  }

  // 頁面重排與隱藏頁序重映射（pageOrder 為 1-indexed 原始頁碼陣列）
  function buildVisiblePageOrder(totalPages, pageOrder, hiddenPages) {
    const n = Math.max(0, Math.round(totalPages || 0));
    const hid = new Set(Array.isArray(hiddenPages) ? hiddenPages : []);
    let ord = Array.isArray(pageOrder) && pageOrder.length === n
      ? pageOrder.filter(p => p >= 1 && p <= n)
      : Array.from({ length: n }, (_, i) => i + 1);
    if (ord.length !== n) ord = Array.from({ length: n }, (_, i) => i + 1);
    const vis = ord.filter(p => !hid.has(p));
    return vis.length ? vis : ord;
  }

  function reorderPageOrder(pageOrder, fromIdx, toIdx) {
    const arr = pageOrder.slice();
    if (fromIdx < 0 || fromIdx >= arr.length || toIdx < 0 || toIdx >= arr.length || fromIdx === toIdx) return arr;
    const [m] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, m);
    return arr;
  }

  function resolveDisplayIdxForOrigPage(visibleOrder, targetOrigPage) {
    const idx = visibleOrder.indexOf(targetOrigPage);
    if (idx >= 0) return idx;
    return clamp(targetOrigPage - 1, 0, Math.max(0, visibleOrder.length - 1));
  }

  // 紙面自訂跳轉按鈕座標換算（歸一化 0..1 ↔ 畫布 px）
  function pxToNormCoord(px, py, w, h) {
    return {
      x: Math.round(clamp(px / Math.max(1, w), 0.03, 0.97) * 10000) / 10000,
      y: Math.round(clamp(py / Math.max(1, h), 0.03, 0.97) * 10000) / 10000
    };
  }
  function normToPxCoord(nx, ny, w, h) {
    return { x: clamp(nx, 0, 1) * w, y: clamp(ny, 0, 1) * h };
  }

  function computePdfFingerprint(fileName, byteLength, u8Sample) {
    let h = 2166136261 >>> 0;
    const feed = s => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } };
    feed(String(fileName || 'pdf') + '|' + String(byteLength || 0));
    if (u8Sample && u8Sample.length) {
      const step = Math.max(1, Math.floor(u8Sample.length / 64));
      for (let i = 0; i < u8Sample.length; i += step) { h ^= u8Sample[i]; h = Math.imul(h, 16777619) >>> 0; }
    }
    return 'pdf_' + h.toString(36) + '_' + (byteLength || 0);
  }

  /* ==================== 二、本機 IndexedDB 持久化 ==================== */
  const st = {
    dbPromise: null,
    songs: new Map(),      // songId -> songRecord { id, kind:'score'|'pdf', title, composer, tags[], pinned, bookmarks[], coverDataUrl, xmlText, pdfBytes(ArrayBuffer), totalPages, crops, pageOrder, hiddenPages, jumps[], lastPos, updatedAt }
    setlists: [],          // [{ id, name, archived, itemIds[], createdAt }]
    activeSetlistId: null,
    showArchived: false,
    tagFilter: 'all',
    searchQ: '',
    tabState: { tabs: [], activeId: null },
    dlgBuilt: false,

    // 原生 PDF 閱讀器狀態
    pdfBuilt: false,
    pdfOpen: false,
    pdfSongId: null,
    pdfDoc: null,
    pdfTotalPages: 0,
    pdfMode: 'single',     // 'single' | 'two' | 'half' | 'grid'
    pdfDisplayIdx: 0,      // index inside visibleOrder
    pdfHalfPreload: false,
    pdfHalfRatio: (() => { try { const r = parseFloat(localStorage.getItem(LS_PDF_HALF) || '0.5'); return isFinite(r) ? clamp(r, 0.25, 0.75) : 0.5; } catch (e) { return 0.5; } })(),
    pdfCropOpen: false,
    pdfJumpPlacing: false,
    pdfAutoScroll: false,
    pdfScrollSpeed: 32,    // px/sec
    pdfScrollRaf: 0,
    pdfScrollLastT: 0,
    pdfRenderToken: 0,
    pdfPageCache: new Map(), // origPage -> offscreen rendered full canvas
    pdfJsPromise: null
  };

  function openDB() {
    if (st.dbPromise) return st.dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    st.dbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_SONGS)) db.createObjectStore(STORE_SONGS, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(STORE_LISTS)) db.createObjectStore(STORE_LISTS, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return st.dbPromise;
  }

  async function dbPut(storeName, obj) {
    const db = await openDB();
    if (db) {
      await new Promise(resolve => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).put(obj);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    }
    saveLightMetaToLS();
  }

  async function dbDel(storeName, key) {
    const db = await openDB();
    if (db) {
      await new Promise(resolve => {
        try {
          const tx = db.transaction(storeName, 'readwrite');
          tx.objectStore(storeName).delete(key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) { resolve(false); }
      });
    }
    saveLightMetaToLS();
  }

  function saveLightMetaToLS() {
    try {
      const slim = {
        setlists: st.setlists,
        activeSetlistId: st.activeSetlistId,
        tabState: st.tabState
      };
      localStorage.setItem(LS_META_KEY, JSON.stringify(slim));
    } catch (e) {}
  }

  async function hydrateFromDB() {
    const db = await openDB();
    if (db) {
      const readAll = storeName => new Promise(resolve => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => resolve([]);
        } catch (e) { resolve([]); }
      });
      const [songsArr, listsArr] = await Promise.all([readAll(STORE_SONGS), readAll(STORE_LISTS)]);
      st.songs.clear();
      for (const s of songsArr) if (s && s.id) st.songs.set(s.id, s);
      if (listsArr.length) st.setlists = listsArr.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }
    try {
      const meta = JSON.parse(localStorage.getItem(LS_META_KEY) || '{}');
      if (!st.setlists.length && Array.isArray(meta.setlists)) st.setlists = meta.setlists;
      if (meta.activeSetlistId) st.activeSetlistId = meta.activeSetlistId;
      if (meta.tabState && Array.isArray(meta.tabState.tabs)) {
        st.tabState.tabs = meta.tabState.tabs.filter(t => st.songs.has(t.songId));
        st.tabState.activeId = st.songs.has(meta.tabState.activeId) ? meta.tabState.activeId : null;
      }
    } catch (e) {}

    if (!st.setlists.length) {
      const d1 = { id: 'sl_abrsm', name: 'ABRSM 考級歌單', archived: false, itemIds: [], createdAt: Date.now() };
      const d2 = { id: 'sl_daily', name: '常練曲目', archived: false, itemIds: [], createdAt: Date.now() + 1 };
      st.setlists = [d1, d2];
      st.activeSetlistId = d1.id;
      await dbPut(STORE_LISTS, d1);
      await dbPut(STORE_LISTS, d2);
    }
    if (!st.activeSetlistId || !st.setlists.some(x => x.id === st.activeSetlistId)) {
      st.activeSetlistId = st.setlists[0].id;
    }
    renderTabBar();
    syncStandSetlistUI();
  }

  /* ==================== 三、動態載入 pdf.js（附離線與狀態提示） ==================== */
  async function ensurePdfJs() {
    if (window.pdfjsLib) return window.pdfjsLib;
    if (!st.pdfJsPromise) {
      st.pdfJsPromise = (async () => {
        if (typeof loadScript === 'function') {
          await loadScript(PDFJS_URL);
        } else {
          await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = PDFJS_URL;
            s.onload = res;
            s.onerror = () => rej(new Error('無法連線載入 pdf.js 渲染引擎'));
            document.head.appendChild(s);
          });
        }
        if (!window.pdfjsLib) throw new Error('pdf.js 載入未完成');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
        return window.pdfjsLib;
      })();
    }
    try {
      return await st.pdfJsPromise;
    } catch (e) {
      st.pdfJsPromise = null;
      throw e;
    }
  }

  /* ==================== 四、MusicXML / Native PDF 曲目快照與多曲 Tabs 切換 ==================== */
  function currentScoreSongId() {
    if (typeof S === 'undefined' || !S || !S.arr) return null;
    const t = String(S.title || 'untitled').trim().toLowerCase().slice(0, 40);
    return 'xml_' + safeName(t) + '_b' + (S.arr.totalBars || 0);
  }

  async function captureCurrentScoreSong() {
    if (typeof S === 'undefined' || !S || !S.arr || typeof Core === 'undefined') return null;
    const id = currentScoreSongId();
    const prev = st.songs.get(id) || {};
    const xmlText = Core.toMusicXML(S.arr, {
      keyChanges: S.keyCh || {},
      title: S.title || '未命名',
      workSubtitle: S.workSubtitle || '',
      composer: S.composer || '',
      show: S.show,
      marks: S.marks,
      appSettings: {
        sections: S.arr.sections || [],
        fingerMode: (S.show && S.show.fingerMode) || 'smart'
      }
    });
    const curBar = Math.max(1, Math.floor(((typeof curQ === 'function' ? curQ() : 0) / (S.arr.B || 4)) + 1));
    const rec = {
      id,
      kind: 'score',
      title: S.title || '未命名',
      composer: S.composer || '',
      tags: Array.isArray(prev.tags) ? prev.tags : [],
      pinned: !!prev.pinned,
      bookmarks: Array.isArray(prev.bookmarks) ? prev.bookmarks : [],
      coverDataUrl: prev.coverDataUrl || '',
      xmlText,
      totalBars: S.arr.totalBars || 1,
      lastPos: curBar,
      updatedAt: Date.now()
    };
    st.songs.set(id, rec);
    await dbPut(STORE_SONGS, rec);
    return rec;
  }

  function saveOutgoingPosition() {
    if (st.pdfOpen && st.pdfSongId && st.songs.has(st.pdfSongId)) {
      const rec = st.songs.get(st.pdfSongId);
      rec.lastPos = st.pdfDisplayIdx;
      dbPut(STORE_SONGS, rec);
      return;
    }
    if (typeof S !== 'undefined' && S && S.arr) {
      const id = st.tabState.activeId;
      if (id && st.songs.has(id) && st.songs.get(id).kind === 'score') {
        const rec = st.songs.get(id);
        rec.lastPos = Math.max(1, Math.floor(((typeof curQ === 'function' ? curQ() : 0) / (S.arr.B || 4)) + 1));
        dbPut(STORE_SONGS, rec);
      }
    }
  }

  async function openSongById(songId, opts = {}) {
    const rec = st.songs.get(songId);
    if (!rec) return;
    saveOutgoingPosition();

    st.tabState = openTabInState(st.tabState, rec);
    saveLightMetaToLS();
    renderTabBar();

    if (rec.kind === 'pdf') {
      if (window.Follower && Follower.standOpen) Follower.closeStandMode();
      await openNativePdfRecord(rec, opts.jumpPage != null ? opts.jumpPage : null);
      syncStandSetlistUI();
      return;
    }

    // 切換至 MusicXML 曲目
    if (st.pdfOpen) await closePdfReader(true);
    if (rec.xmlText && typeof window.loadMusicXML === 'function') {
      window.loadMusicXML(rec.xmlText, rec.title + '.musicxml');
      const targetBar = opts.jumpBar != null ? opts.jumpBar : (rec.lastPos || 1);
      setTimeout(() => {
        if (S && S.arr && targetBar > 1 && typeof seekQ === 'function') {
          const q = (targetBar - 1) * (S.arr.B || 4);
          seekQ(q);
          if (typeof ensureSystemView === 'function') ensureSystemView(targetBar - 1, { force: true });
        }
        if (opts.keepStand && window.Follower && !Follower.standOpen) Follower.openStandMode();
        syncStandSetlistUI();
      }, 90);
    }
  }

  function renderTabBar() {
    const bar = $s('slTabBar');
    if (!bar) return;
    const tabs = st.tabState.tabs || [];
    if (!tabs.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    const activeSl = st.setlists.find(x => x.id === st.activeSetlistId);
    bar.innerHTML = tabs.map(t => `
      <div class="sl-tab ${t.songId === st.tabState.activeId ? 'on' : ''}" data-tid="${esc(t.songId)}" title="${esc(t.title)}（${t.kind === 'pdf' ? '原版 PDF' : '互動五線譜'}）">
        <span>${t.kind === 'pdf' ? '📄' : '🎼'}</span>
        <span class="sl-tab-lbl">${esc(t.title)}</span>
        <button type="button" class="sl-tab-x" data-tx="${esc(t.songId)}" title="關閉分頁">✕</button>
      </div>
    `).join('') +
      `<button type="button" class="sl-tab-add" id="slTabOpenMgr" title="打開歌單管理與加入更多曲目">＋ 歌單</button>` +
      (activeSl ? `<span class="sl-tab-sltag" id="slTabActiveSl" title="目前使用中嘅演出／考級歌單">📚 ${esc(activeSl.name)} (${activeSl.itemIds.length})</span>` : '');

    bar.querySelectorAll('.sl-tab').forEach(el => {
      el.onclick = ev => {
        if (ev.target && ev.target.classList.contains('sl-tab-x')) return;
        const id = el.dataset.tid;
        if (id && id !== st.tabState.activeId) openSongById(id);
        else if (id && st.songs.get(id)?.kind === 'pdf' && !st.pdfOpen) openSongById(id);
      };
    });
    bar.querySelectorAll('.sl-tab-x').forEach(btn => {
      btn.onclick = ev => {
        ev.stopPropagation();
        const id = btn.dataset.tx;
        const wasActive = st.tabState.activeId === id;
        st.tabState = closeTabInState(st.tabState, id);
        saveLightMetaToLS();
        renderTabBar();
        if (wasActive && st.tabState.activeId) openSongById(st.tabState.activeId);
      };
    });
    const addB = bar.querySelector('#slTabOpenMgr');
    if (addB) addB.onclick = openSetlistModal;
    const slTag = bar.querySelector('#slTabActiveSl');
    if (slTag) slTag.onclick = openSetlistModal;
  }

  function activeSetlistSongs() {
    const sl = st.setlists.find(x => x.id === st.activeSetlistId);
    if (!sl) return [];
    return sl.itemIds.map(id => st.songs.get(id)).filter(Boolean);
  }

  function syncStandSetlistUI() {
    const songs = activeSetlistSongs();
    const curIdx = songs.findIndex(x => x.id === st.tabState.activeId);
    const hasMulti = songs.length >= 2;
    const prevS = curIdx > 0 ? songs[curIdx - 1] : null;
    const nextS = (curIdx >= 0 && curIdx + 1 < songs.length) ? songs[curIdx + 1] : (curIdx < 0 && songs.length ? songs[0] : null);

    // 1. 琴架全螢幕頂欄 (js/follower.js)
    const nav = $s('stSetlistNav');
    if (nav) {
      nav.hidden = !hasMulti;
      if (hasMulti) {
        if ($s('stSetlistCur')) $s('stSetlistCur').textContent = `${curIdx >= 0 ? (curIdx + 1) : '—'}/${songs.length}`;
        if ($s('stPrevSong')) {
          $s('stPrevSong').disabled = !prevS;
          $s('stPrevSong').textContent = prevS ? `⏮ ${prevS.title.slice(0, 8)}` : '⏮ 上一首';
        }
        if ($s('stNextSong')) {
          $s('stNextSong').disabled = !nextS;
          $s('stNextSong').textContent = nextS ? `${nextS.title.slice(0, 8)} ⏭` : '下一首 ⏭';
        }
      }
    }
    // 2. 原生 PDF 閱讀器頂欄
    if ($s('spPrevSongBtn')) {
      $s('spPrevSongBtn').hidden = !hasMulti;
      $s('spPrevSongBtn').disabled = !prevS;
      $s('spPrevSongBtn').textContent = prevS ? `⏮ ${prevS.title.slice(0, 8)}` : '⏮ 上一首';
    }
    if ($s('spNextSongBtn')) {
      $s('spNextSongBtn').hidden = !hasMulti;
      $s('spNextSongBtn').disabled = !nextS;
      $s('spNextSongBtn').textContent = nextS ? `${nextS.title.slice(0, 8)} ⏭` : '下一首 ⏭';
    }
  }

  function stepSetlistSong(delta, keepStand = false) {
    const songs = activeSetlistSongs();
    if (!songs.length) return;
    let idx = songs.findIndex(x => x.id === st.tabState.activeId);
    if (idx < 0) idx = 0;
    else idx = clamp(idx + delta, 0, songs.length - 1);
    openSongById(songs[idx].id, { keepStand });
  }

  /* ==================== 五、考級／演出歌單管理彈窗 (#slDlg) ==================== */
  function buildSetlistModal() {
    if (st.dlgBuilt) return;
    st.dlgBuilt = true;
    const dlg = document.createElement('div');
    dlg.id = 'slDlg';
    dlg.className = 'modal';
    dlg.hidden = true;
    dlg.innerHTML = `
      <div class="sl-card">
        <div class="sl-head">
          <h2>📚 考級／演出歌單與多曲分頁 <span class="sl-badge">v66 Setlist &amp; PDF Stand</span></h2>
          <span style="flex:1"></span>
          <button type="button" class="sl-btn" id="slClose">✕ 關閉</button>
        </div>
        <div class="sl-stat" id="slStat">可將 MusicXML 互動譜與原版 PDF 電子譜混排於同一份考級／演出歌單，自由拖拉排序、置頂、篩選標籤與跳轉書籤！</div>

        <div class="sl-body">
          <div class="sl-left">
            <div style="display:flex;gap:5px">
              <input type="text" id="slNewName" class="sl-inp" placeholder="新歌單名（如 ABRSM G5）" style="flex:1;min-width:0">
              <button type="button" class="sl-btn primary" id="slCreateBtn">＋</button>
            </div>
            <label style="font-size:12px;color:#94a3b8;display:flex;align-items:center;gap:5px">
              <input type="checkbox" id="slShowArchived"> 顯示已封存舊歌單
            </label>
            <div id="slListCol" style="display:flex;flex-direction:column;gap:5px"></div>

            <div style="margin-top:auto;padding-top:10px;border-top:1px solid #263142;display:flex;flex-direction:column;gap:6px">
              <b style="font-size:12px;color:#7dd3fc">🎼 搜尋 IMSLP 古典公有譜</b>
              <div style="display:flex;gap:5px">
                <input type="text" id="slImslpInput" class="sl-inp" placeholder="例：Chopin Nocturne" style="flex:1;min-width:0">
                <button type="button" class="sl-btn sky" id="slImslpGo">搜譜</button>
              </div>
              <small style="font-size:11px;color:#64748b">喺 IMSLP 免費下載古典 PDF 後，按「📄 直接打開原版 PDF」即可即睇即寫筆記！</small>
            </div>
          </div>

          <div class="sl-right">
            <div class="sl-bar">
              <b id="slActiveTitle" style="font-size:15px;color:#f8fafc">歌單</b>
              <button type="button" class="sl-btn" id="slRenameBtn">✎ 改名</button>
              <button type="button" class="sl-btn warn" id="slArchiveBtn">📦 封存</button>
              <button type="button" class="sl-btn danger" id="slDeleteBtn">🗑 刪除</button>
              <span style="flex:1"></span>
              <button type="button" class="sl-btn primary" id="slAddCurrentBtn">＋ 加入目前開啟嘅譜</button>
              <label class="sl-btn sky" style="cursor:pointer">📄 匯入原版 PDF 入歌單<input type="file" id="slImportPdfBtn" accept=".pdf,application/pdf" hidden></label>
            </div>

            <div class="sl-bar">
              <input type="text" id="slSearchInput" class="sl-inp" placeholder="🔍 搜尋曲名／作者…" style="width:185px">
              <select id="slTagFilter" class="sl-inp"><option value="all">全部標籤</option></select>
              <span style="font-size:11.5px;color:#94a3b8;margin-left:auto">💡 拖拉曲目卡片或撳 ⬆ ⬇ 即可調整演出出場次序</span>
            </div>

            <div class="sl-bm-box">
              <b style="color:#7ff0cf">🔖 目前曲目書籤：</b>
              <input type="text" id="slBmLabel" class="sl-inp" placeholder="標籤（例：副歌 / Coda）" style="width:130px">
              <input type="number" id="slBmTarget" class="sl-inp" min="1" value="1" title="小節號（五線譜）或頁碼（原版 PDF）" style="width:58px">
              <button type="button" class="sl-btn" id="slBmAddBtn">＋ 加書籤</button>
              <div id="slBmHost" style="display:flex;flex-wrap:wrap;gap:5px;width:100%;margin-top:3px"></div>
            </div>

            <div class="sl-items" id="slItemsHost"></div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(dlg);

    $s('slClose').onclick = closeSetlistModal;
    dlg.onclick = e => { if (e.target === dlg) closeSetlistModal(); };
    $s('slCreateBtn').onclick = async () => {
      const nm = ($s('slNewName').value || '').trim();
      const res = createSetlistInArr(st.setlists, nm);
      st.setlists = res.lists;
      st.activeSetlistId = res.created.id;
      $s('slNewName').value = '';
      await dbPut(STORE_LISTS, res.created);
      renderSetlistModal();
      renderTabBar();
      if ($s('slStat')) $s('slStat').textContent = `✓ 已建立新歌單「${res.created.name}」`;
    };
    $s('slShowArchived').onchange = e => { st.showArchived = !!e.target.checked; renderSetlistModal(); };
    $s('slRenameBtn').onclick = async () => {
      const sl = st.setlists.find(x => x.id === st.activeSetlistId);
      if (!sl) return;
      const nn = prompt('修改歌單名稱：', sl.name);
      if (!nn || !nn.trim()) return;
      st.setlists = renameSetlistInArr(st.setlists, sl.id, nn);
      await dbPut(STORE_LISTS, st.setlists.find(x => x.id === sl.id));
      renderSetlistModal();
      renderTabBar();
    };
    $s('slArchiveBtn').onclick = async () => {
      const sl = st.setlists.find(x => x.id === st.activeSetlistId);
      if (!sl) return;
      st.setlists = toggleArchiveSetlistInArr(st.setlists, sl.id);
      const upd = st.setlists.find(x => x.id === sl.id);
      await dbPut(STORE_LISTS, upd);
      renderSetlistModal();
      if ($s('slStat')) $s('slStat').textContent = upd.archived ? `📦 已封存歌單「${upd.name}」（勾選「顯示已封存」可隨時還原）` : `↺ 已還原歌單「${upd.name}」`;
    };
    $s('slDeleteBtn').onclick = async () => {
      if (st.setlists.length <= 1) { alert('最少要保留一個歌單。'); return; }
      const sl = st.setlists.find(x => x.id === st.activeSetlistId);
      if (!sl || !confirm(`確定刪除歌單「${sl.name}」？（已儲存嘅樂譜檔唔會刪除）`)) return;
      st.setlists = deleteSetlistInArr(st.setlists, sl.id);
      await dbDel(STORE_LISTS, sl.id);
      st.activeSetlistId = st.setlists[0].id;
      renderSetlistModal();
      renderTabBar();
    };
    $s('slAddCurrentBtn').onclick = async () => {
      let rec = null;
      if (st.pdfOpen && st.pdfSongId) rec = st.songs.get(st.pdfSongId);
      else rec = await captureCurrentScoreSong();
      if (!rec) { alert('目前未有開啟任何五線譜或 PDF 樂譜。'); return; }
      st.setlists = addSongToSetlistInArr(st.setlists, st.activeSetlistId, rec.id);
      const sl = st.setlists.find(x => x.id === st.activeSetlistId);
      if (sl) await dbPut(STORE_LISTS, sl);
      st.tabState = openTabInState(st.tabState, rec);
      saveLightMetaToLS();
      renderSetlistModal();
      renderTabBar();
      syncStandSetlistUI();
      if ($s('slStat')) $s('slStat').textContent = `✓ 已將「${rec.title}」加入歌單「${sl ? sl.name : ''}」並快取至本機 IndexedDB！`;
    };
    $s('slImportPdfBtn').onchange = async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const rec = await ingestPdfFile(f, true);
      if (rec) {
        renderSetlistModal();
        if ($s('slStat')) $s('slStat').textContent = `✓ 已匯入原版 PDF「${rec.title}」並加入目前歌單！點「打開」即閱讀。`;
      }
    };
    $s('slSearchInput').oninput = e => { st.searchQ = (e.target.value || '').trim().toLowerCase(); renderSetlistItems(); };
    $s('slTagFilter').onchange = e => { st.tagFilter = e.target.value || 'all'; renderSetlistItems(); };
    $s('slImslpGo').onclick = () => {
      const q = ($s('slImslpInput').value || (S && S.title) || '').trim();
      const url = q ? ('https://imslp.org/wiki/Special:Search?search=' + encodeURIComponent(q)) : 'https://imslp.org/';
      window.open(url, '_blank', 'noopener');
    };
    $s('slBmAddBtn').onclick = async () => {
      const curId = st.pdfOpen ? st.pdfSongId : (st.tabState.activeId || currentScoreSongId());
      let rec = curId ? st.songs.get(curId) : null;
      if (!rec && S && S.arr) rec = await captureCurrentScoreSong();
      if (!rec) { alert('請先打開一首樂譜或 PDF，再加入書籤。'); return; }
      const target = Math.max(1, parseInt($s('slBmTarget').value, 10) || 1);
      const label = ($s('slBmLabel').value || '').trim() || (rec.kind === 'pdf' ? `P.${target}` : `第 ${target} 節`);
      rec.bookmarks = Array.isArray(rec.bookmarks) ? rec.bookmarks : [];
      rec.bookmarks.push({ id: 'bm_' + Date.now().toString(36), label, target });
      await dbPut(STORE_SONGS, rec);
      $s('slBmLabel').value = '';
      renderBookmarks();
      if ($s('slStat')) $s('slStat').textContent = `🔖 已為「${rec.title}」新增書籤「${label}」`;
    };
  }

  function renderBookmarks() {
    const host = $s('slBmHost');
    if (!host) return;
    const curId = st.pdfOpen ? st.pdfSongId : (st.tabState.activeId || currentScoreSongId());
    const rec = curId ? st.songs.get(curId) : null;
    if (!rec || !rec.bookmarks || !rec.bookmarks.length) {
      host.innerHTML = '<span style="color:#64748b;font-size:11.5px">尚未新增書籤（填名稱同小節號／頁碼按「＋ 加書籤」即可一鍵飛過去）</span>';
      return;
    }
    host.innerHTML = rec.bookmarks.map(bm => `
      <span class="sl-bm-chip" data-bmgo="${bm.target}">
        <span>🔖 ${esc(bm.label)} (${rec.kind === 'pdf' ? 'P.' : 'm'}${bm.target})</span>
        <button type="button" class="sl-tab-x" data-bmdel="${bm.id}" title="刪除書籤">✕</button>
      </span>
    `).join('');
    host.querySelectorAll('[data-bmgo]').forEach(el => {
      el.onclick = ev => {
        if (ev.target && ev.target.dataset.bmdel) return;
        const tgt = +el.dataset.bmgo;
        closeSetlistModal();
        if (rec.kind === 'pdf') openSongById(rec.id, { jumpPage: tgt });
        else openSongById(rec.id, { jumpBar: tgt });
      };
    });
    host.querySelectorAll('[data-bmdel]').forEach(btn => {
      btn.onclick = async ev => {
        ev.stopPropagation();
        rec.bookmarks = rec.bookmarks.filter(b => b.id !== btn.dataset.bmdel);
        await dbPut(STORE_SONGS, rec);
        renderBookmarks();
      };
    });
  }

  function renderSetlistModal() {
    const listCol = $s('slListCol');
    if (!listCol) return;
    const visLists = st.setlists.filter(sl => st.showArchived || !sl.archived);
    if (!visLists.some(x => x.id === st.activeSetlistId) && visLists.length) {
      st.activeSetlistId = visLists[0].id;
    }
    listCol.innerHTML = visLists.map(sl => `
      <div class="sl-list-item ${sl.id === st.activeSetlistId ? 'on' : ''} ${sl.archived ? 'archived' : ''}" data-slid="${sl.id}">
        <span>${sl.archived ? '📦 ' : '📚 '}${esc(sl.name)}</span>
        <small style="opacity:.75">${sl.itemIds.length}</small>
      </div>
    `).join('');
    listCol.querySelectorAll('.sl-list-item').forEach(el => {
      el.onclick = () => { st.activeSetlistId = el.dataset.slid; saveLightMetaToLS(); renderSetlistModal(); renderTabBar(); syncStandSetlistUI(); };
    });

    const curSl = st.setlists.find(x => x.id === st.activeSetlistId);
    if (curSl) {
      if ($s('slActiveTitle')) $s('slActiveTitle').textContent = (curSl.archived ? '📦 [已封存] ' : '📚 ') + curSl.name;
      if ($s('slArchiveBtn')) $s('slArchiveBtn').textContent = curSl.archived ? '↺ 還原歌單' : '📦 封存';
    }

    // 彙整全部標籤供篩選
    const allTags = new Set();
    for (const song of st.songs.values()) for (const tg of (song.tags || [])) if (tg) allTags.add(tg);
    const tf = $s('slTagFilter');
    if (tf) {
      const prev = st.tagFilter;
      tf.innerHTML = '<option value="all">全部標籤</option>' + [...allTags].sort().map(t => `<option value="${esc(t)}">#${esc(t)}</option>`).join('');
      tf.value = allTags.has(prev) ? prev : 'all';
      st.tagFilter = tf.value;
    }
    renderBookmarks();
    renderSetlistItems();
  }

  function renderSetlistItems() {
    const host = $s('slItemsHost');
    const curSl = st.setlists.find(x => x.id === st.activeSetlistId);
    if (!host || !curSl) return;

    let items = curSl.itemIds.map((id, orderIdx) => ({ song: st.songs.get(id), orderIdx })).filter(x => x.song);
    if (st.searchQ) {
      items = items.filter(x => (x.song.title || '').toLowerCase().includes(st.searchQ) || (x.song.composer || '').toLowerCase().includes(st.searchQ));
    }
    if (st.tagFilter !== 'all') {
      items = items.filter(x => (x.song.tags || []).includes(st.tagFilter));
    }
    // 置頂曲目優先顯示（仍保留原始次序供上下排序）
    items.sort((a, b) => (b.song.pinned ? 1 : 0) - (a.song.pinned ? 1 : 0) || a.orderIdx - b.orderIdx);

    if (!items.length) {
      host.innerHTML = '<div style="padding:22px;text-align:center;color:#64748b;font-size:13px">呢個歌單仲未有曲目 — 撳上面「＋ 加入目前開啟嘅譜」或者「📄 匯入原版 PDF 入歌單」！</div>';
      return;
    }

    host.innerHTML = items.map(({ song, orderIdx }) => {
      const cover = song.coverDataUrl
        ? `<img class="sl-cover" src="${song.coverDataUrl}" alt="cover">`
        : `<div class="sl-cover">${song.kind === 'pdf' ? '📄' : '🎼'}</div>`;
      const tagHtml = (song.tags || []).map(t => `<span class="sl-tag-chip">#${esc(t)}</span>`).join('');
      const metaSub = song.kind === 'pdf'
        ? `原版 PDF 電子譜 · 共 ${song.totalPages || '?'} 頁${(song.jumps || []).length ? ` · ${song.jumps.length} 跳轉鈕` : ''}`
        : `互動 MusicXML · ${song.totalBars || '?'} 小節${song.composer ? ' · ' + song.composer : ''}`;
      return `<div class="sl-song-row ${song.pinned ? 'pinned' : ''}" draggable="true" data-oidx="${orderIdx}" data-sid="${esc(song.id)}">
        ${cover}
        <div class="sl-song-meta">
          <b>${song.pinned ? '📌 ' : ''}${esc(song.title)}</b>
          <small>${esc(metaSub)}</small>
          <div>${tagHtml}</div>
        </div>
        <button type="button" class="sl-btn primary" data-act="open">▶ 打開</button>
        <button type="button" class="sl-btn" data-act="pin" title="置頂／取消置頂常用譜">${song.pinned ? '📌 已置頂' : '📍 置頂'}</button>
        <button type="button" class="sl-btn" data-act="tag" title="設定自訂標籤（逗號分隔）">🏷 標籤</button>
        <button type="button" class="sl-btn" data-act="up" ${orderIdx === 0 ? 'disabled' : ''}>⬆</button>
        <button type="button" class="sl-btn" data-act="dn" ${orderIdx === curSl.itemIds.length - 1 ? 'disabled' : ''}>⬇</button>
        <button type="button" class="sl-btn danger" data-act="rm" title="從歌單移除">✕</button>
      </div>`;
    }).join('');

    let dragFrom = -1;
    host.querySelectorAll('.sl-song-row').forEach(row => {
      const sid = row.dataset.sid, oidx = +row.dataset.oidx;
      row.addEventListener('dragstart', () => { dragFrom = oidx; });
      row.addEventListener('dragover', e => { e.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', async e => {
        e.preventDefault();
        row.classList.remove('drag-over');
        if (dragFrom >= 0 && dragFrom !== oidx) {
          st.setlists = reorderSetlistItemInArr(st.setlists, curSl.id, dragFrom, oidx);
          await dbPut(STORE_LISTS, st.setlists.find(x => x.id === curSl.id));
          renderSetlistItems();
          syncStandSetlistUI();
        }
        dragFrom = -1;
      });

      row.querySelectorAll('[data-act]').forEach(btn => {
        btn.onclick = async () => {
          const act = btn.dataset.act;
          const song = st.songs.get(sid);
          if (!song) return;
          if (act === 'open') { closeSetlistModal(); openSongById(sid); }
          else if (act === 'pin') {
            song.pinned = !song.pinned;
            await dbPut(STORE_SONGS, song);
            renderSetlistItems();
          } else if (act === 'tag') {
            const inp = prompt('輸入自訂標籤（用逗號分隔，例：考級, ABRSM, 古典）：', (song.tags || []).join(', '));
            if (inp === null) return;
            song.tags = inp.split(/[,，\s]+/).map(x => x.trim()).filter(Boolean).slice(0, 6);
            await dbPut(STORE_SONGS, song);
            renderSetlistModal();
          } else if (act === 'up' && oidx > 0) {
            st.setlists = reorderSetlistItemInArr(st.setlists, curSl.id, oidx, oidx - 1);
            await dbPut(STORE_LISTS, st.setlists.find(x => x.id === curSl.id));
            renderSetlistItems();
            syncStandSetlistUI();
          } else if (act === 'dn' && oidx + 1 < curSl.itemIds.length) {
            st.setlists = reorderSetlistItemInArr(st.setlists, curSl.id, oidx, oidx + 1);
            await dbPut(STORE_LISTS, st.setlists.find(x => x.id === curSl.id));
            renderSetlistItems();
            syncStandSetlistUI();
          } else if (act === 'rm') {
            st.setlists = removeSongFromSetlistInArr(st.setlists, curSl.id, sid);
            await dbPut(STORE_LISTS, st.setlists.find(x => x.id === curSl.id));
            renderSetlistModal();
            renderTabBar();
            syncStandSetlistUI();
          }
        };
      });
    });
  }

  function openSetlistModal() {
    buildSetlistModal();
    $s('slDlg').hidden = false;
    renderSetlistModal();
  }
  function closeSetlistModal() {
    if ($s('slDlg')) $s('slDlg').hidden = true;
  }

  /* ==================== 六、原生 PDF 直接閱讀器（免 OMR 掃譜：雙頁、半頁可拖、裁切、重排、跳轉、批註） ==================== */
  async function ingestPdfFile(file, addToActiveSetlist = false) {
    if (!file) return null;
    try {
      const ab = await file.arrayBuffer();
      const u8 = new Uint8Array(ab);
      const id = computePdfFingerprint(file.name, ab.byteLength, u8);
      const prev = st.songs.get(id) || {};
      let totalPages = prev.totalPages || 0;
      let coverDataUrl = prev.coverDataUrl || '';

      try {
        const pdfjs = await ensurePdfJs();
        const doc = await pdfjs.getDocument({ data: u8.slice() }).promise;
        totalPages = doc.numPages;
        if (!coverDataUrl && totalPages >= 1) {
          const pg1 = await doc.getPage(1);
          const vp = pg1.getViewport({ scale: 0.35 });
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(vp.width));
          c.height = Math.max(1, Math.round(vp.height));
          await pg1.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
          coverDataUrl = c.toDataURL('image/jpeg', 0.72);
        }
        try { doc.destroy(); } catch (_) {}
      } catch (err) {
        console.warn('PDF cover pre-extract deferred:', err);
      }

      const rec = {
        id,
        kind: 'pdf',
        title: prev.title || file.name.replace(/\.pdf$/i, ''),
        composer: prev.composer || '',
        tags: Array.isArray(prev.tags) ? prev.tags : ['PDF'],
        pinned: !!prev.pinned,
        bookmarks: Array.isArray(prev.bookmarks) ? prev.bookmarks : [],
        coverDataUrl,
        pdfBytes: ab,
        totalPages: totalPages || 1,
        crops: prev.crops || {},
        pageOrder: prev.pageOrder || null,
        hiddenPages: prev.hiddenPages || [],
        jumps: Array.isArray(prev.jumps) ? prev.jumps : [],
        lastPos: prev.lastPos || 0,
        updatedAt: Date.now()
      };
      st.songs.set(id, rec);
      await dbPut(STORE_SONGS, rec);
      if (addToActiveSetlist && st.activeSetlistId) {
        st.setlists = addSongToSetlistInArr(st.setlists, st.activeSetlistId, id);
        const sl = st.setlists.find(x => x.id === st.activeSetlistId);
        if (sl) await dbPut(STORE_LISTS, sl);
      }
      return rec;
    } catch (err) {
      alert('無法讀取 PDF 檔案：' + (err.message || err));
      return null;
    }
  }

  function buildPdfReaderUI() {
    if (st.pdfBuilt) return;
    st.pdfBuilt = true;
    const ov = document.createElement('div');
    ov.id = 'pdfReaderOverlay';
    ov.className = 'sp-ov';
    ov.hidden = true;
    ov.innerHTML = `
      <div class="sp-bar" id="spTopBar">
        <span class="sp-title" id="spTitle">原版 PDF 電子譜</span>
        <button type="button" class="sl-btn" id="spPrevSongBtn" hidden>⏮ 上一首</button>
        <button type="button" class="sl-btn" id="spNextSongBtn" hidden>下一首 ⏭</button>

        <div class="sp-seg" id="spModeSeg" title="切換閱讀版面">
          <button type="button" data-pm="single" class="on">📄 單頁</button>
          <button type="button" data-pm="two">📖 雙頁並排</button>
          <button type="button" data-pm="half">📑 半頁翻頁</button>
          <button type="button" data-pm="grid">▦ 四頁縮圖／重排</button>
        </div>

        <select id="spPaperTheme" class="sl-inp" title="三種護眼紙色（與主畫面同步）">
          <option value="white">☀️ 純白紙</option>
          <option value="sepia">📜 羊皮紙</option>
          <option value="night">🌙 夜間反白</option>
        </select>

        <button type="button" class="sl-btn" id="spCropToggle" title="自動偵測白邊裁切或手動微調四邊，最大化放大五線譜">✂️ 裁切白邊</button>
        <button type="button" class="sl-btn" id="spJumpToggle" title="點選紙面任意位置貼上自訂反覆跳轉按鈕（例如 D.S. / Coda）">↪ 貼跳轉鈕</button>
        <button type="button" class="sl-btn" id="spAnnotBtn" title="使用 v65 Apple Pencil 筆盒、印章與筆指分離手寫批註">✏️ 批註</button>

        <button type="button" class="sl-btn" id="spScrollToggle" title="定速平滑自動捲動">⏬ 自動捲動</button>
        <input type="range" id="spScrollSpd" min="10" max="110" step="2" value="32" title="自動捲動速度" style="width:66px;accent-color:#1fb58f">

        <span style="flex:1"></span>
        <button type="button" class="sl-btn primary" id="spAddSetlistBtn" title="將此 PDF 加入目前使用中嘅歌單">📚 加入歌單</button>
        <button type="button" class="sl-btn sky" id="spExportPdfBtn" title="將裁切後、重排後並疊合 Apple Pencil 批註嘅 PDF 頁面匯出下載">⬇ 匯出帶批註 PDF</button>
        <button type="button" class="sl-btn danger" id="spCloseBtn" title="關閉 PDF 閱讀器（Esc）">✕ 退出</button>
      </div>

      <div class="sp-crop-panel" id="spCropPanel" hidden>
        <button type="button" class="sl-btn primary" id="spCropAuto">🪄 自動偵測白邊裁切</button>
        <button type="button" class="sl-btn" id="spCropReset">↺ 重設零裁切</button>
        <label>套用範圍
          <select id="spCropScope" class="sl-inp">
            <option value="all" selected>套用全本</option>
            <option value="page">只套用本頁</option>
            <option value="odd">套用奇數頁</option>
            <option value="even">套用偶數頁</option>
          </select>
        </label>
        <label>上 <input type="range" id="spCropTop" min="0" max="40" value="0"><b id="spCropTopV">0%</b></label>
        <label>下 <input type="range" id="spCropBot" min="0" max="40" value="0"><b id="spCropBotV">0%</b></label>
        <label>左 <input type="range" id="spCropLeft" min="0" max="40" value="0"><b id="spCropLeftV">0%</b></label>
        <label>右 <input type="range" id="spCropRight" min="0" max="40" value="0"><b id="spCropRightV">0%</b></label>
        <button type="button" class="sl-btn primary" id="spCropApply">✓ 套用並儲存</button>
      </div>

      <div class="sp-status" id="spStatus" hidden></div>
      <div class="sp-stage" id="spStage"></div>

      <div class="sp-foot">
        <div style="display:flex;align-items:center;gap:8px">
          <button type="button" class="sl-btn" id="spPrevPage">◀ 上一頁</button>
          <span id="spPageLabel" style="font-weight:800">第 1 / 1 頁</span>
          <button type="button" class="sl-btn" id="spNextPage">下一頁 ▶</button>
        </div>
        <span id="spFootHint" style="color:#94a3b8;font-size:12px">支援藍牙翻頁踏板（PageUp / PageDown / 方向鍵）、Apple Pencil 批註及紙面跳轉按鈕</span>
      </div>
    `;
    document.body.appendChild(ov);

    $s('spCloseBtn').onclick = () => closePdfReader(false);
    $s('spPrevSongBtn').onclick = () => stepSetlistSong(-1, false);
    $s('spNextSongBtn').onclick = () => stepSetlistSong(1, false);
    $s('spPrevPage').onclick = () => turnPdfPage(-1);
    $s('spNextPage').onclick = () => turnPdfPage(1);

    $s('spModeSeg').querySelectorAll('button').forEach(btn => {
      btn.onclick = () => {
        st.pdfMode = btn.dataset.pm;
        st.pdfHalfPreload = false;
        $s('spModeSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.pm === st.pdfMode));
        renderPdfStage();
      };
    });

    $s('spPaperTheme').onchange = e => {
      const th = e.target.value;
      if (typeof window.setPaperTheme === 'function') window.setPaperTheme(th);
      syncPdfTheme(th);
    };

    $s('spCropToggle').onclick = () => {
      st.pdfCropOpen = !st.pdfCropOpen;
      $s('spCropPanel').hidden = !st.pdfCropOpen;
      $s('spCropToggle').classList.toggle('primary', st.pdfCropOpen);
      if (st.pdfCropOpen) syncCropSlidersFromCurrentPage();
    };
    ['Top', 'Bot', 'Left', 'Right'].forEach(side => {
      const inp = $s('spCrop' + side);
      inp.oninput = () => { $s('spCrop' + side + 'V').textContent = inp.value + '%'; };
    });
    $s('spCropApply').onclick = applyManualCropFromUI;
    $s('spCropAuto').onclick = autoCropCurrentPdfPage;
    $s('spCropReset').onclick = async () => {
      const rec = currentPdfRecord();
      if (!rec) return;
      const vis = currentVisiblePages();
      const origP = vis[st.pdfDisplayIdx] || 1;
      rec.crops = applyCropScope(rec.crops, st.pdfTotalPages, origP, { top: 0, right: 0, bottom: 0, left: 0 }, $s('spCropScope').value || 'all');
      await dbPut(STORE_SONGS, rec);
      syncCropSlidersFromCurrentPage();
      renderPdfStage();
      showPdfStatus('↺ 已重設白邊裁切設定。');
    };

    $s('spJumpToggle').onclick = () => {
      st.pdfJumpPlacing = !st.pdfJumpPlacing;
      if (st.pdfJumpPlacing && window.Annotator && Annotator.active) Annotator.setActive(false);
      ov.classList.toggle('jump-placing', st.pdfJumpPlacing);
      $s('spJumpToggle').classList.toggle('warn', st.pdfJumpPlacing);
      showPdfStatus(st.pdfJumpPlacing ? '↪ 跳轉鈕模式：請直接點擊 PDF 紙面想放置跳轉按鈕嘅位置！' : '');
    };
    $s('spAnnotBtn').onclick = () => {
      if (st.pdfJumpPlacing) $s('spJumpToggle').click();
      if (window.Annotator) Annotator.toggle();
    };

    $s('spScrollToggle').onclick = () => togglePdfAutoScroll();
    $s('spScrollSpd').oninput = e => { st.pdfScrollSpeed = +e.target.value || 32; };
    $s('spAddSetlistBtn').onclick = async () => {
      const rec = currentPdfRecord();
      if (!rec || !st.activeSetlistId) return;
      st.setlists = addSongToSetlistInArr(st.setlists, st.activeSetlistId, rec.id);
      const sl = st.setlists.find(x => x.id === st.activeSetlistId);
      if (sl) await dbPut(STORE_LISTS, sl);
      syncStandSetlistUI();
      renderTabBar();
      showPdfStatus(`📚 已將「${rec.title}」加入歌單「${sl ? sl.name : ''}」！`);
    };
    $s('spExportPdfBtn').onclick = exportAnnotatedNativePdf;

    // 藍牙翻頁踏板與鍵盤支援
    window.addEventListener('keydown', e => {
      if (!st.pdfOpen) return;
      const tg = e.target;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA')) return;
      if (e.code === 'PageDown' || e.code === 'ArrowRight') { e.preventDefault(); turnPdfPage(1); }
      else if (e.code === 'PageUp' || e.code === 'ArrowLeft') { e.preventDefault(); turnPdfPage(-1); }
      else if (e.code === 'Space') { e.preventDefault(); togglePdfAutoScroll(); }
      else if (e.code === 'Escape') {
        if (st.pdfJumpPlacing) $s('spJumpToggle').click();
        else closePdfReader(false);
      }
    });
  }

  function showPdfStatus(msg) {
    const el = $s('spStatus');
    if (!el) return;
    if (!msg) { el.hidden = true; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  function syncPdfTheme(th) {
    const ov = $s('pdfReaderOverlay');
    if (!ov) return;
    const t = ['white', 'sepia', 'night'].includes(th) ? th : 'white';
    ov.classList.remove('theme-white', 'theme-sepia', 'theme-night');
    ov.classList.add('theme-' + t);
    if ($s('spPaperTheme')) $s('spPaperTheme').value = t;
  }

  function currentPdfRecord() {
    return st.pdfSongId ? st.songs.get(st.pdfSongId) : null;
  }

  function currentVisiblePages() {
    const rec = currentPdfRecord();
    return buildVisiblePageOrder(st.pdfTotalPages, rec && rec.pageOrder, rec && rec.hiddenPages);
  }

  function syncCropSlidersFromCurrentPage() {
    const rec = currentPdfRecord();
    if (!rec) return;
    const vis = currentVisiblePages();
    const origP = vis[clamp(st.pdfDisplayIdx, 0, Math.max(0, vis.length - 1))] || 1;
    const c = normalizeCropRect(rec.crops && rec.crops[origP]);
    const set = (id, v) => { const pct = Math.round(v * 100); if ($s(id)) $s(id).value = String(pct); if ($s(id + 'V')) $s(id + 'V').textContent = pct + '%'; };
    set('spCropTop', c.top); set('spCropBot', c.bottom); set('spCropLeft', c.left); set('spCropRight', c.right);
  }

  async function renderRawPdfPageToOffscreen(origPageNum, scale = 2.0) {
    const key = `${origPageNum}@${scale}`;
    if (st.pdfPageCache.has(key)) return st.pdfPageCache.get(key);
    const page = await st.pdfDoc.getPage(origPageNum);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(vp.width));
    c.height = Math.max(1, Math.round(vp.height));
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    st.pdfPageCache.set(key, c);
    return c;
  }

  async function renderCroppedPdfCanvas(origPageNum, scale = 2.0) {
    const raw = await renderRawPdfPageToOffscreen(origPageNum, scale);
    const rec = currentPdfRecord();
    const c = normalizeCropRect(rec && rec.crops && rec.crops[origPageNum]);
    const sx = Math.round(c.left * raw.width);
    const sy = Math.round(c.top * raw.height);
    const sw = Math.max(20, Math.round((1 - c.left - c.right) * raw.width));
    const sh = Math.max(20, Math.round((1 - c.top - c.bottom) * raw.height));
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    out.getContext('2d').drawImage(raw, sx, sy, sw, sh, 0, 0, sw, sh);
    return out;
  }

  async function applyManualCropFromUI() {
    const rec = currentPdfRecord();
    if (!rec) return;
    const vis = currentVisiblePages();
    const origP = vis[clamp(st.pdfDisplayIdx, 0, Math.max(0, vis.length - 1))] || 1;
    const rect = normalizeCropRect({
      top: (+$s('spCropTop').value || 0) / 100,
      bottom: (+$s('spCropBot').value || 0) / 100,
      left: (+$s('spCropLeft').value || 0) / 100,
      right: (+$s('spCropRight').value || 0) / 100
    });
    const scope = $s('spCropScope').value || 'all';
    rec.crops = applyCropScope(rec.crops, st.pdfTotalPages, origP, rect, scope);
    await dbPut(STORE_SONGS, rec);
    renderPdfStage();
    showPdfStatus(`✂️ 已套用白邊裁切（上 ${Math.round(rect.top * 100)}% 下 ${Math.round(rect.bottom * 100)}% 左 ${Math.round(rect.left * 100)}% 右 ${Math.round(rect.right * 100)}%）。`);
  }

  async function autoCropCurrentPdfPage() {
    const rec = currentPdfRecord();
    if (!rec || !st.pdfDoc) return;
    const vis = currentVisiblePages();
    const origP = vis[clamp(st.pdfDisplayIdx, 0, Math.max(0, vis.length - 1))] || 1;
    showPdfStatus('🪄 正在分析樂譜墨水邊界並自動裁切四周白邊…');
    const raw = await renderRawPdfPageToOffscreen(origP, 1.25);
    const imgData = raw.getContext('2d').getImageData(0, 0, raw.width, raw.height);
    const rect = detectAutoCropFromRgba(imgData.data, raw.width, raw.height, 0.015);
    const scope = $s('spCropScope').value || 'all';
    rec.crops = applyCropScope(rec.crops, st.pdfTotalPages, origP, rect, scope);
    await dbPut(STORE_SONGS, rec);
    syncCropSlidersFromCurrentPage();
    renderPdfStage();
    showPdfStatus(`✨ 自動裁切完成（切走上 ${Math.round(rect.top * 100)}% 下 ${Math.round(rect.bottom * 100)}% 左 ${Math.round(rect.left * 100)}% 右 ${Math.round(rect.right * 100)}%）！`);
  }

  function makeInteractivePageBox(origPageNum, canvasEl, extraStyle = '') {
    const rec = currentPdfRecord();
    const box = document.createElement('div');
    box.className = 'sp-pdf-page';
    box.dataset.sysidx = String(origPageNum);
    if (extraStyle) box.style.cssText = extraStyle;
    box.appendChild(canvasEl);

    // 貼上屬於呢一頁嘅自訂跳轉按鈕（Page Jump Pills）
    const jumps = (rec && rec.jumps || []).filter(j => j.origPage === origPageNum);
    for (const jp of jumps) {
      const pill = document.createElement('div');
      pill.className = 'sp-jump-pill';
      pill.style.left = (jp.x * 100).toFixed(2) + '%';
      pill.style.top = (jp.y * 100).toFixed(2) + '%';
      pill.innerHTML = `<span>↪ ${esc(jp.label)} (P.${jp.targetOrigPage})</span><button type="button" class="sp-jump-del" title="刪除跳轉鈕">✕</button>`;
      pill.onclick = ev => {
        if (ev.target && ev.target.classList.contains('sp-jump-del')) {
          ev.stopPropagation();
          rec.jumps = (rec.jumps || []).filter(x => x.id !== jp.id);
          dbPut(STORE_SONGS, rec);
          renderPdfStage();
          return;
        }
        ev.stopPropagation();
        const vis = currentVisiblePages();
        st.pdfDisplayIdx = resolveDisplayIdxForOrigPage(vis, jp.targetOrigPage);
        st.pdfHalfPreload = false;
        renderPdfStage();
        showPdfStatus(`↪ 已飛去目標第 ${jp.targetOrigPage} 頁（${jp.label}）`);
      };
      box.appendChild(pill);
    }

    // 放置新跳轉按鈕
    box.addEventListener('click', async ev => {
      if (!st.pdfJumpPlacing || !rec) return;
      if (ev.target && ev.target.closest('.sp-jump-pill')) return;
      const r = box.getBoundingClientRect();
      const norm = pxToNormCoord(ev.clientX - r.left, ev.clientY - r.top, r.width, r.height);
      const tgtStr = prompt(`要跳去第幾頁？（輸入 1 至 ${st.pdfTotalPages}）`, '1');
      if (tgtStr === null) return;
      const targetOrigPage = clamp(parseInt(tgtStr, 10) || 1, 1, st.pdfTotalPages);
      const lbl = prompt('跳轉按鈕文字（例如：D.S. / 返 P.1 / To Coda）：', `跳去 P.${targetOrigPage}`);
      if (lbl === null) return;
      rec.jumps = Array.isArray(rec.jumps) ? rec.jumps : [];
      rec.jumps.push({
        id: 'jp_' + Date.now().toString(36),
        origPage: origPageNum,
        x: norm.x,
        y: norm.y,
        targetOrigPage,
        label: lbl.trim() || `P.${targetOrigPage}`
      });
      await dbPut(STORE_SONGS, rec);
      $s('spJumpToggle').click();
      renderPdfStage();
      showPdfStatus(`✓ 已喺第 ${origPageNum} 頁貼上跳轉按鈕「${lbl.trim() || ('P.' + targetOrigPage)}」！`);
    });

    return box;
  }

  async function renderPdfStage() {
    if (!st.pdfOpen || !st.pdfDoc) return;
    const stage = $s('spStage');
    const rec = currentPdfRecord();
    if (!stage || !rec) return;
    const myTok = ++st.pdfRenderToken;
    const vis = currentVisiblePages();
    st.pdfDisplayIdx = clamp(st.pdfDisplayIdx, 0, Math.max(0, vis.length - 1));
    stage.innerHTML = '';

    // 四頁縮圖總覽（重排頁序＋隱藏空白封面頁）
    if (st.pdfMode === 'grid') {
      const allOrd = Array.isArray(rec.pageOrder) && rec.pageOrder.length === st.pdfTotalPages
        ? rec.pageOrder.slice()
        : Array.from({ length: st.pdfTotalPages }, (_, i) => i + 1);
      const hidSet = new Set(rec.hiddenPages || []);
      const grid = document.createElement('div');
      grid.className = 'sp-grid-wrap';
      stage.appendChild(grid);
      updatePdfPageLabel(vis);

      for (let idx = 0; idx < allOrd.length; idx++) {
        if (myTok !== st.pdfRenderToken) return;
        const origP = allOrd[idx];
        const isHid = hidSet.has(origP);
        const card = document.createElement('div');
        card.className = 'sp-thumb-card' + (isHid ? ' is-hidden' : '') + (vis[st.pdfDisplayIdx] === origP ? ' cur-pg' : '');
        const cv = await renderCroppedPdfCanvas(origP, 0.75);
        if (myTok !== st.pdfRenderToken) return;
        cv.onclick = () => {
          st.pdfDisplayIdx = resolveDisplayIdxForOrigPage(vis, origP);
          st.pdfMode = 'single';
          $s('spModeSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.pm === 'single'));
          renderPdfStage();
        };
        const acts = document.createElement('div');
        acts.className = 'sp-thumb-acts';
        acts.innerHTML = `
          <span><b>#${idx + 1}</b>（原 P.${origP}）</span>
          <span style="display:flex;gap:3px">
            <button type="button" class="sl-btn" style="padding:2px 6px" data-mv="-1" ${idx === 0 ? 'disabled' : ''}>◀</button>
            <button type="button" class="sl-btn" style="padding:2px 6px" data-mv="1" ${idx === allOrd.length - 1 ? 'disabled' : ''}>▶</button>
            <button type="button" class="sl-btn ${isHid ? 'warn' : ''}" style="padding:2px 6px" data-hid="1" title="隱藏／顯示空白封面頁">${isHid ? '👁 顯示' : '🙈 隱藏'}</button>
          </span>`;
        acts.querySelectorAll('[data-mv]').forEach(btn => {
          btn.onclick = async () => {
            const d = +btn.dataset.mv;
            rec.pageOrder = reorderPageOrder(allOrd, idx, idx + d);
            await dbPut(STORE_SONGS, rec);
            renderPdfStage();
          };
        });
        acts.querySelector('[data-hid]').onclick = async () => {
          const hs = new Set(rec.hiddenPages || []);
          if (hs.has(origP)) hs.delete(origP); else if (hs.size < st.pdfTotalPages - 1) hs.add(origP);
          rec.hiddenPages = [...hs];
          await dbPut(STORE_SONGS, rec);
          renderPdfStage();
        };
        card.appendChild(cv);
        card.appendChild(acts);
        grid.appendChild(card);
      }
      return;
    }

    if (st.pdfMode === 'two') {
      const sp0 = Math.floor(st.pdfDisplayIdx / 2) * 2;
      const pL = vis[sp0], pR = vis[sp0 + 1] || null;
      const wrap = document.createElement('div');
      wrap.className = 'sp-two-wrap';
      stage.appendChild(wrap);
      const cvL = await renderCroppedPdfCanvas(pL, 1.8);
      if (myTok !== st.pdfRenderToken) return;
      wrap.appendChild(makeInteractivePageBox(pL, cvL));
      if (pR) {
        const cvR = await renderCroppedPdfCanvas(pR, 1.8);
        if (myTok !== st.pdfRenderToken) return;
        wrap.appendChild(makeInteractivePageBox(pR, cvR));
      }
      updatePdfPageLabel(vis);
      if (window.Annotator) Annotator.onPdfRender();
      return;
    }

    if (st.pdfMode === 'half') {
      const curP = vis[st.pdfDisplayIdx];
      const nextP = vis[st.pdfDisplayIdx + 1] || null;
      const wrap = document.createElement('div');
      wrap.className = 'sp-half-wrap';
      stage.appendChild(wrap);

      const topPct = Math.round(st.pdfHalfRatio * 100), botPct = 100 - topPct;
      const topPageNum = (st.pdfHalfPreload && nextP) ? nextP : curP;
      const cvTop = await renderCroppedPdfCanvas(topPageNum, 1.85);
      const cvBot = await renderCroppedPdfCanvas(curP, 1.85);
      if (myTok !== st.pdfRenderToken) return;

      const topSlot = document.createElement('div');
      topSlot.className = 'sp-half-slot' + (st.pdfHalfPreload && nextP ? ' preloaded' : '');
      topSlot.style.flex = `${topPct} 1 0`;
      topSlot.appendChild(makeInteractivePageBox(topPageNum, cvTop));

      const divBar = document.createElement('div');
      divBar.className = 'stand-half-divider draggable';
      divBar.innerHTML = st.pdfHalfPreload && nextP
        ? `<span>⬆ 已預載下頁上半（P.${nextP}）</span><span class="stand-half-grip">⋮⋮ ${topPct}% / ${botPct}%</span><span>⬇ 繼續閱讀 P.${curP} 下半</span>`
        : `<span>⬆ 第 ${curP} 頁上半</span><span class="stand-half-grip">⋮⋮ ${topPct}% / ${botPct}%</span><span>⬇ 第 ${curP} 頁下半（可上下拖動分隔線）</span>`;

      const botSlot = document.createElement('div');
      botSlot.className = 'sp-half-slot';
      botSlot.style.flex = `${botPct} 1 0`;
      const botBox = makeInteractivePageBox(curP, cvBot, `margin-top:-${Math.round(topPct * 0.95)}%`);
      botSlot.appendChild(botBox);

      let dragging = false;
      divBar.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation(); dragging = true; divBar.classList.add('dragging');
        try { divBar.setPointerCapture(e.pointerId); } catch (_) {}
      });
      divBar.addEventListener('pointermove', e => {
        if (!dragging) return;
        e.preventDefault();
        const wr = wrap.getBoundingClientRect();
        st.pdfHalfRatio = Math.round(clamp((e.clientY - wr.top) / Math.max(40, wr.height), 0.25, 0.75) * 100) / 100;
        const tp = Math.round(st.pdfHalfRatio * 100);
        topSlot.style.flex = `${tp} 1 0`;
        botSlot.style.flex = `${100 - tp} 1 0`;
        botBox.style.marginTop = `-${Math.round(tp * 0.95)}%`;
        const gp = divBar.querySelector('.stand-half-grip');
        if (gp) gp.textContent = `⋮⋮ ${tp}% / ${100 - tp}%`;
      });
      const endDrag = () => {
        if (!dragging) return;
        dragging = false; divBar.classList.remove('dragging');
        try { localStorage.setItem(LS_PDF_HALF, String(st.pdfHalfRatio)); } catch (_) {}
        if (window.Annotator) Annotator.onPdfRender();
      };
      divBar.addEventListener('pointerup', endDrag);
      divBar.addEventListener('pointercancel', endDrag);

      wrap.appendChild(topSlot);
      wrap.appendChild(divBar);
      wrap.appendChild(botSlot);
      updatePdfPageLabel(vis);
      if (window.Annotator) Annotator.onPdfRender();
      return;
    }

    // 單頁高清模式
    const curP = vis[st.pdfDisplayIdx];
    const wrap = document.createElement('div');
    wrap.className = 'sp-single-wrap';
    stage.appendChild(wrap);
    const cv = await renderCroppedPdfCanvas(curP, 2.0);
    if (myTok !== st.pdfRenderToken) return;
    wrap.appendChild(makeInteractivePageBox(curP, cv, 'width:min(940px, 100%)'));
    stage.scrollTop = 0;
    updatePdfPageLabel(vis);
    if (window.Annotator) Annotator.onPdfRender();
  }

  function updatePdfPageLabel(vis) {
    const el = $s('spPageLabel');
    if (!el) return;
    const tot = vis.length;
    if (st.pdfMode === 'two') {
      const sp0 = Math.floor(st.pdfDisplayIdx / 2) * 2;
      const pA = sp0 + 1, pB = Math.min(tot, sp0 + 2);
      el.textContent = pB > pA ? `第 ${pA}–${pB} / ${tot} 頁（雙頁）` : `第 ${pA} / ${tot} 頁`;
    } else if (st.pdfMode === 'half') {
      el.textContent = `第 ${st.pdfDisplayIdx + 1} / ${tot} 頁` + (st.pdfHalfPreload ? '（下頁上半已預載）' : '');
    } else {
      el.textContent = `第 ${st.pdfDisplayIdx + 1} / ${tot} 頁（原 P.${vis[st.pdfDisplayIdx] || 1}）`;
    }
  }

  function turnPdfPage(delta) {
    if (!st.pdfOpen || !st.pdfDoc) return;
    const vis = currentVisiblePages();
    if (!vis.length) return;
    if (st.pdfMode === 'half') {
      if (delta > 0) {
        if (!st.pdfHalfPreload && st.pdfDisplayIdx + 1 < vis.length) { st.pdfHalfPreload = true; renderPdfStage(); return; }
        st.pdfHalfPreload = false;
        st.pdfDisplayIdx = clamp(st.pdfDisplayIdx + 1, 0, vis.length - 1);
      } else {
        if (st.pdfHalfPreload) { st.pdfHalfPreload = false; renderPdfStage(); return; }
        st.pdfDisplayIdx = clamp(st.pdfDisplayIdx - 1, 0, vis.length - 1);
      }
      renderPdfStage();
      return;
    }
    const step = st.pdfMode === 'two' ? delta * 2 : delta;
    const baseIdx = st.pdfMode === 'two' ? Math.floor(st.pdfDisplayIdx / 2) * 2 : st.pdfDisplayIdx;
    const nextIdx = clamp(baseIdx + step, 0, vis.length - 1);
    if (nextIdx === st.pdfDisplayIdx) return;
    st.pdfDisplayIdx = nextIdx;
    st.pdfHalfPreload = false;
    renderPdfStage();
  }

  function togglePdfAutoScroll(forceOff) {
    if (forceOff || st.pdfAutoScroll) {
      st.pdfAutoScroll = false;
      if (st.pdfScrollRaf) { cancelAnimationFrame(st.pdfScrollRaf); st.pdfScrollRaf = 0; }
      if ($s('spScrollToggle')) { $s('spScrollToggle').classList.remove('primary'); $s('spScrollToggle').textContent = '⏬ 自動捲動'; }
      return;
    }
    st.pdfAutoScroll = true;
    st.pdfScrollLastT = performance.now();
    if ($s('spScrollToggle')) { $s('spScrollToggle').classList.add('primary'); $s('spScrollToggle').textContent = '⏸ 停捲動'; }
    const stepFn = now => {
      if (!st.pdfAutoScroll || !st.pdfOpen) return;
      const dt = Math.min(0.1, (now - st.pdfScrollLastT) / 1000);
      st.pdfScrollLastT = now;
      const stage = $s('spStage');
      if (stage) {
        const before = stage.scrollTop;
        stage.scrollTop += st.pdfScrollSpeed * dt;
        if (Math.abs(stage.scrollTop - before) < 0.2 && stage.scrollTop > 10) {
          const vis = currentVisiblePages();
          if (st.pdfDisplayIdx + 1 < vis.length) {
            turnPdfPage(1);
          } else {
            togglePdfAutoScroll(true);
            return;
          }
        }
      }
      st.pdfScrollRaf = requestAnimationFrame(stepFn);
    };
    st.pdfScrollRaf = requestAnimationFrame(stepFn);
  }

  async function openNativePdfRecord(rec, jumpOrigPage) {
    if (!rec || !rec.pdfBytes) { alert('此 PDF 紀錄缺少原始檔案資料。'); return; }
    buildPdfReaderUI();
    togglePdfAutoScroll(true);
    const ov = $s('pdfReaderOverlay');
    ov.hidden = false;
    st.pdfOpen = true;
    st.pdfSongId = rec.id;
    st.pdfPageCache.clear();
    if ($s('spTitle')) $s('spTitle').textContent = rec.title || '原版 PDF 電子譜';
    syncPdfTheme((() => { try { return localStorage.getItem('os.paperTheme.v65') || 'white'; } catch (e) { return 'white'; } })());
    showPdfStatus('⏳ 正在載入 pdf.js 渲染引擎與原版 PDF 樂譜（首次需短暫連線）…');

    try {
      const pdfjs = await ensurePdfJs();
      if (st.pdfDoc) { try { st.pdfDoc.destroy(); } catch (_) {} st.pdfDoc = null; }
      const u8 = new Uint8Array(rec.pdfBytes.slice(0));
      st.pdfDoc = await pdfjs.getDocument({ data: u8 }).promise;
      st.pdfTotalPages = st.pdfDoc.numPages;
      if (rec.totalPages !== st.pdfTotalPages) {
        rec.totalPages = st.pdfTotalPages;
        dbPut(STORE_SONGS, rec);
      }
      const vis = currentVisiblePages();
      st.pdfDisplayIdx = jumpOrigPage != null
        ? resolveDisplayIdxForOrigPage(vis, jumpOrigPage)
        : clamp(rec.lastPos || 0, 0, Math.max(0, vis.length - 1));
      st.pdfHalfPreload = false;

      if (window.Annotator && Annotator.setExternalContext) {
        await Annotator.setExternalContext({
          songKey: 'pdf|' + rec.id,
          getStageEl: () => $s('spStage'),
          pageSelector: '.sp-pdf-page[data-sysidx]'
        });
      }
      showPdfStatus('');
      syncStandSetlistUI();
      await renderPdfStage();
    } catch (err) {
      console.error(err);
      showPdfStatus('⚠ 無法載入 pdf.js（如目前完全離線且未快取過 pdf.js，請先連網開啟一次即可緩存）：' + (err.message || err));
    }
  }

  async function closePdfReader(silentSwitch) {
    togglePdfAutoScroll(true);
    if (st.pdfSongId && st.songs.has(st.pdfSongId)) {
      const rec = st.songs.get(st.pdfSongId);
      rec.lastPos = st.pdfDisplayIdx;
      dbPut(STORE_SONGS, rec);
    }
    st.pdfOpen = false;
    if ($s('pdfReaderOverlay')) $s('pdfReaderOverlay').hidden = true;
    if (window.Annotator && Annotator.clearExternalContext) {
      if (Annotator.active) Annotator.setActive(false);
      await Annotator.clearExternalContext();
    }
    if (!silentSwitch) renderTabBar();
  }

  async function exportAnnotatedNativePdf() {
    const rec = currentPdfRecord();
    if (!rec || !st.pdfDoc) return;
    showPdfStatus('🖨️ 正在合成帶裁切、重排與 Apple Pencil 手寫批註嘅 PDF 頁面…');
    try {
      if (!window.jspdf && typeof loadScript === 'function' && typeof JSPDF_URL === 'string') {
        await loadScript(JSPDF_URL);
      }
      if (!window.jspdf) throw new Error('未能載入 jsPDF 匯出引擎');
      const vis = currentVisiblePages();
      let pdf = null;
      for (let i = 0; i < vis.length; i++) {
        const origP = vis[i];
        showPdfStatus(`🖨️ 正在匯出第 ${i + 1} / ${vis.length} 頁（原 P.${origP}）…`);
        const cv = await renderCroppedPdfCanvas(origP, 2.0);
        if (window.Annotator && Annotator.renderOntoPdfPageCanvas) {
          Annotator.renderOntoPdfPageCanvas(cv, origP);
        }
        const orient = cv.width > cv.height ? 'landscape' : 'portrait';
        const wMm = orient === 'landscape' ? 297 : 210;
        const hMm = (cv.height / cv.width) * wMm;
        if (!pdf) pdf = new window.jspdf.jsPDF({ unit: 'mm', format: [wMm, hMm], orientation });
        else pdf.addPage([wMm, hMm], orientation);
        pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, wMm, hMm, undefined, 'FAST');
      }
      const fname = safeName(rec.title) + '_帶批註.pdf';
      pdf.save(fname);
      showPdfStatus(`✓ 已下載「${fname}」（共 ${vis.length} 頁，完整保留白邊裁切與所有手寫批註）！`);
    } catch (err) {
      showPdfStatus('❌ 匯出帶批註 PDF 失敗：' + (err.message || err));
      alert('匯出失敗：' + (err.message || err));
    }
  }

  /* ==================== 七、事件掛載與自動同步 ==================== */
  async function openNativePdfFile(file) {
    const rec = await ingestPdfFile(file, false);
    if (!rec) return;
    await openSongById(rec.id);
  }

  function onScoreLoaded() {
    // 當用戶喺主畫面匯入或打開新 MusicXML/MIDI 時，若歌單系統已有分頁運作，自動同步更新當前分頁標題
    if (!S || !S.arr || st.pdfOpen) return;
    const id = currentScoreSongId();
    if (!id) return;
    if (st.songs.has(id)) {
      st.tabState = openTabInState(st.tabState, st.songs.get(id));
      renderTabBar();
      syncStandSetlistUI();
    }
  }

  function bindTriggers() {
    const btnSl = $s('btnSetlist');
    if (btnSl) btnSl.onclick = openSetlistModal;
    const inpPdf = $s('fileNativePdf');
    if (inpPdf) {
      inpPdf.onchange = e => {
        const f = e.target.files[0];
        e.target.value = '';
        if (f) openNativePdfFile(f);
      };
    }
    hydrateFromDB();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTriggers);
  else bindTriggers();

  return {
    openSetlistModal,
    closeSetlistModal,
    openNativePdfFile,
    closePdfReader,
    openSongById,
    stepSetlistSong,
    syncStandSetlistUI,
    syncPdfTheme,
    onScoreLoaded,
    get isPdfOpen() { return st.pdfOpen; },
    _test: {
      createSetlistInArr,
      renameSetlistInArr,
      toggleArchiveSetlistInArr,
      deleteSetlistInArr,
      addSongToSetlistInArr,
      removeSongFromSetlistInArr,
      reorderSetlistItemInArr,
      openTabInState,
      closeTabInState,
      normalizeCropRect,
      applyCropScope,
      detectAutoCropFromRgba,
      buildVisiblePageOrder,
      reorderPageOrder,
      resolveDisplayIdxForOrigPage,
      pxToNormCoord,
      normToPxCoord,
      computePdfFingerprint
    }
  };
})();
