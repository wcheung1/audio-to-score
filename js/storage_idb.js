/* ==================== v69 統一 IndexedDB 大容量儲存引擎 (js/storage_idb.js) ====================
   解決瀏覽器 localStorage 約 5 MB 容量上限問題，無痛升級：
   1. 將大型資料（流行作曲 A/B 快照、多曲風格歌庫、五維評測歷史、教練特訓與衝刺紀錄）存入 IndexedDB（可達數百 MB）
   2. 啟動時自動將舊有 localStorage 大型資料無痛遷移至 IndexedDB，寫入成功後自動釋放舊 localStorage 空間
   3. 提供同步記憶體快取（getSync）＋ 非同步完整讀取（getAsync），現有模組零改動延遲、離線即開即用
   4. 若極少數環境停用 IndexedDB（如無痕模式限制），自動優雅降級至 localStorage 並提示備份
   ================================================================================================ */
window.AppStorage = (() => {
  const DB_NAME = 'MusicEditorBigStore';
  const DB_VER = 1;
  const STORE = 'kv';
  const BIG_PREFIXES = ['os.songcraft.snaps.', 'os.memStage.v76.'];
  const BIG_KEYS = new Set([
    'os.styleLib',
    'os.assess.history.v1',
    'os.coach.drills.v1',
    'os.coach.sprints.v1'
  ]);

  const cache = new Map();
  const readyCbs = new Set();
  let db = null;
  let idbOk = false;
  let hydrated = false;
  let _quotaWarned = false;

  function isBigKey(k) {
    if (!k) return false;
    if (BIG_KEYS.has(k)) return true;
    return BIG_PREFIXES.some(p => k.startsWith(p));
  }

  function safeParse(raw, fallback) {
    if (raw == null) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VER);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(STORE)) {
            d.createObjectStore(STORE, { keyPath: 'k' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
      } catch (e) {
        reject(e);
      }
    });
  }

  function idbGetAll(database) {
    return new Promise((resolve, reject) => {
      try {
        const tx = database.transaction(STORE, 'readonly');
        const store = tx.objectStore(STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      } catch (e) { reject(e); }
    });
  }

  function idbPut(database, key, val) {
    return new Promise((resolve, reject) => {
      try {
        const tx = database.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ k: key, v: val, updatedAt: Date.now() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
      } catch (e) { reject(e); }
    });
  }

  function idbDelete(database, key) {
    return new Promise((resolve, reject) => {
      try {
        const tx = database.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      } catch (e) { reject(e); }
    });
  }

  function notifyReady() {
    hydrated = true;
    for (const fn of readyCbs) {
      try { fn(); } catch (e) {}
    }
  }

  // 啟動即刻載入 IndexedDB 全量快取，並將舊有 localStorage 大型資料無痛遷移入 IndexedDB
  const readyPromise = (async () => {
    try {
      db = await openDB();
      idbOk = true;
      const rows = await idbGetAll(db);
      for (const row of rows) {
        if (row && typeof row.k === 'string') {
          // 若在啟動極早期已有同步寫入，保留較新嘅記憶體值
          if (!cache.has(row.k)) cache.set(row.k, row.v);
        }
      }
      // 掃描舊 localStorage 大型鍵值，無痛遷移並釋放 localStorage 空間
      const migrateKeys = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && isBigKey(k)) migrateKeys.push(k);
        }
      } catch (e) {}

      for (const k of migrateKeys) {
        try {
          const raw = localStorage.getItem(k);
          if (raw == null) continue;
          const parsed = safeParse(raw, null);
          if (parsed == null) continue;
          if (!cache.has(k)) {
            cache.set(k, parsed);
            await idbPut(db, k, parsed);
          }
          // 已安全落盤至 IndexedDB，清走舊 localStorage 釋放 5MB 空間！
          localStorage.removeItem(k);
        } catch (e) {}
      }
    } catch (e) {
      idbOk = false;
      db = null;
    } finally {
      notifyReady();
    }
    return idbOk;
  })();

  function getSync(key, fallback = null) {
    if (cache.has(key)) return cache.get(key);
    try {
      const raw = localStorage.getItem(key);
      if (raw != null) {
        const parsed = safeParse(raw, fallback);
        cache.set(key, parsed);
        if (idbOk && db && isBigKey(key)) {
          idbPut(db, key, parsed).then(() => {
            try { localStorage.removeItem(key); } catch (_) {}
          }).catch(() => {});
        }
        return parsed;
      }
    } catch (e) {}
    return fallback;
  }

  async function getAsync(key, fallback = null) {
    await readyPromise;
    return getSync(key, fallback);
  }

  async function set(key, value, opts = {}) {
    cache.set(key, value);
    await readyPromise;
    if (idbOk && db) {
      try {
        await idbPut(db, key, value);
        if (!opts.keepLocal) {
          try { localStorage.removeItem(key); } catch (_) {}
        }
        return true;
      } catch (err) {
        console.warn('AppStorage IndexedDB write failed, falling back to localStorage:', err);
      }
    }
    // 備援降級至 localStorage
    const fallbackVal = (typeof opts.fallbackTransform === 'function') ? opts.fallbackTransform(value) : value;
    try {
      localStorage.setItem(key, JSON.stringify(fallbackVal));
      return true;
    } catch (e) {
      if (!_quotaWarned && !opts.silent) {
        _quotaWarned = true;
        setTimeout(() => alert('⚠ 瀏覽器儲存空間不足，未能保存部分資料。建議先匯出 JSON 備份，再清理舊紀錄。'), 60);
      }
      throw e;
    }
  }

  async function remove(key) {
    cache.delete(key);
    try { localStorage.removeItem(key); } catch (e) {}
    await readyPromise;
    if (idbOk && db) {
      try { await idbDelete(db, key); } catch (e) {}
    }
  }

  function onReady(fn) {
    if (typeof fn !== 'function') return;
    if (hydrated) { try { fn(); } catch (e) {} }
    else readyCbs.add(fn);
  }

  async function getStats() {
    await readyPromise;
    let usageBytes = null, quotaBytes = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? null;
        quotaBytes = est.quota ?? null;
      }
    } catch (e) {}
    return {
      backend: idbOk ? 'IndexedDB' : 'localStorage',
      keysCount: cache.size,
      usageBytes,
      quotaBytes
    };
  }

  return {
    get ready() { return readyPromise; },
    get isIndexedDB() { return idbOk; },
    get isHydrated() { return hydrated; },
    getSync,
    getAsync,
    set,
    remove,
    onReady,
    getStats
  };
})();
