/* ==================== v65 Apple Pencil 專業手寫批註系統 (js/annotator.js) ====================
   支援：
   1. 鋼筆（pen）、壓感／速度粗幼毛筆（brush）、半透明螢光筆（highlighter）、物件橡皮擦（eraser）、音樂符號印章（stamp）與可拖移文字貼紙（text）
   2. 12 色調色盤 ＋ 自訂 6–8 支常用快捷筆槽（自動儲存於 localStorage）＋ 80 步 Undo / Redo
   3. Apple Pencil 防手掌誤觸分離（Pencil-Only Ink）：pen 寫字、touch 手指照常捲動／翻頁
   4. 以「五線譜系統行 (sysIdx) ＋ 歸一化座標」錨定：主畫面、琴架全螢幕（捲動／半頁／整頁／雙頁並排）與 PDF 匯出 100% 精準同步
   5. 依曲目自動儲存至本機 IndexedDB（附 localStorage 自動備援），重開曲目自動還原
   ============================================================================================= */
window.Annotator = (() => {
  const $a = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const DB_NAME = 'os_annotations_v1';
  const DB_STORE = 'sheets';
  const LS_PREFIX = 'os.annot.v65.';
  const LS_SLOTS  = 'os.annot.slots.v65';
  const LS_PENCIL = 'os.annot.pencilOnly.v65';

  // 12 色專業教師調色盤
  const PALETTE_12 = [
    { name: '紅筆（糾錯）', hex: '#ef4444' },
    { name: '藍筆（指法）', hex: '#2563eb' },
    { name: '墨黑（原譜）', hex: '#111827' },
    { name: '翠綠（達標）', hex: '#10b981' },
    { name: '橙色（留意）', hex: '#f97316' },
    { name: '紫色（樂理）', hex: '#8b5cf6' },
    { name: '桃紅（重點）', hex: '#ec4899' },
    { name: '天藍（呼吸）', hex: '#0ea5e9' },
    { name: '螢光黃',       hex: '#facc15' },
    { name: '螢光綠',       hex: '#4ade80' },
    { name: '咖啡棕',       hex: '#92400e' },
    { name: '石板灰',       hex: '#64748b' }
  ];

  const DEFAULT_SLOTS = [
    { tool: 'pen',         color: '#ef4444', size: 2.6, label: '紅筆' },
    { tool: 'pen',         color: '#2563eb', size: 2.4, label: '藍筆' },
    { tool: 'brush',       color: '#111827', size: 4.0, label: '毛筆' },
    { tool: 'highlighter', color: '#facc15', size: 16,  label: '黃螢光' },
    { tool: 'highlighter', color: '#4ade80', size: 16,  label: '綠螢光' },
    { tool: 'pen',         color: '#8b5cf6', size: 2.6, label: '紫筆' }
  ];

  // 常用鋼琴老師音樂符號印章
  const STAMPS = [
    { id: 'breath', txt: 'V',      sub: '呼吸口', size: 18, italic: false },
    { id: 'eyes',   txt: '👓',     sub: '睇清楚', size: 20, italic: false },
    { id: 'pp',     txt: 'pp',     sub: '極弱',   size: 16, italic: true  },
    { id: 'p',      txt: 'p',      sub: '弱',     size: 16, italic: true  },
    { id: 'mf',     txt: 'mf',     sub: '中強',   size: 16, italic: true  },
    { id: 'f',      txt: 'f',      sub: '強',     size: 16, italic: true  },
    { id: 'cresc',  txt: 'cresc.', sub: '漸強',   size: 14, italic: true  },
    { id: 'dim',    txt: 'dim.',   sub: '漸弱',   size: 14, italic: true  },
    { id: 'ped',    txt: 'Ped.',   sub: '踩踏板', size: 15, italic: true  },
    { id: 'pedoff', txt: '✳',      sub: '放踏板', size: 16, italic: false },
    { id: 'accent', txt: '>',      sub: '重音',   size: 20, italic: false },
    { id: 'circle', txt: '◯',      sub: '圈重點', size: 24, italic: false },
    { id: 'arrow',  txt: '→',      sub: '推進',   size: 20, italic: false },
    { id: 'star',   txt: '★',      sub: '關鍵點', size: 18, italic: false }
  ];

  const st = {
    built: false,
    active: false,          // 批註筆盒開啟中
    tool: 'pen',            // 'pen' | 'brush' | 'highlighter' | 'eraser' | 'stamp' | 'text'
    color: '#ef4444',
    size: 2.6,
    activeSlot: 0,
    slots: (() => {
      try {
        const s = JSON.parse(localStorage.getItem(LS_SLOTS) || 'null');
        return (Array.isArray(s) && s.length >= 4 && s.length <= 8) ? s : DEFAULT_SLOTS.map(x => ({ ...x }));
      } catch (e) { return DEFAULT_SLOTS.map(x => ({ ...x })); }
    })(),
    selectedStamp: STAMPS[0],
    pencilOnly: (() => { try { return localStorage.getItem(LS_PENCIL) === '1'; } catch (e) { return false; } })(),

    songKey: '',
    items: [],              // [{ id, kind:'stroke'|'stamp'|'text', tool, color, size, alpha, sysIdx, pts:[{x,y,p}], x, y, text, italic }]
    undoStack: [],
    redoStack: [],

    drawing: null,          // 目前繪製中筆畫（main、stand 或 pdf）
    erasing: false,
    draggingSticker: null,
    dbPromise: null,
    extCtx: null            // v66 原生 PDF 閱讀器外部上下文：{ songKey, getStageEl, pageSelector }
  };

  /* ==================== 一、純演算法核心（序列化、筆指分離路由、物件橡皮擦碰撞判定，可單測） ==================== */
  function routePointerInput(pointerType, pencilOnly, modeActive) {
    const pt = String(pointerType || 'mouse').toLowerCase();
    if (!modeActive) {
      // 未打開批註列時，如果用家開咗 Pencil-Only 並直接用 Apple Pencil 觸碰畫布，仍容許快寫（僅限已掛載時）
      return 'ignore';
    }
    if (pencilOnly) {
      if (pt === 'touch') return 'scroll'; // 手指觸控一律放行捲動／翻頁，絕唔誤畫！
      return 'draw';                       // Apple Pencil ('pen') 或滑鼠 ('mouse') 正常書寫
    }
    return 'draw';
  }

  function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-9) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
    const cx = ax + t * dx, cy = ay + t * dy;
    return (px - cx) * (px - cx) + (py - cy) * (py - cy);
  }

  function hitTestItem(item, px, py, radiusNorm = 0.022) {
    // px, py 為該系統或全頁歸一化座標 [0..1]
    const r = Math.max(0.012, radiusNorm);
    const rSq = r * r;
    if (!item) return false;
    if (item.kind === 'stamp' || item.kind === 'text') {
      const hitW = item.kind === 'text' ? Math.max(0.06, (String(item.text || '').length * 0.016)) : 0.04;
      const hitH = 0.14;
      return Math.abs(px - item.x) <= hitW && Math.abs(py - item.y) <= hitH;
    }
    if (item.kind === 'stroke' && Array.isArray(item.pts) && item.pts.length) {
      if (item.pts.length === 1) {
        const dx = px - item.pts[0].x, dy = py - item.pts[0].y;
        return dx * dx + dy * dy <= rSq;
      }
      for (let i = 1; i < item.pts.length; i++) {
        const a = item.pts[i - 1], b = item.pts[i];
        if (pointToSegmentDistSq(px, py, a.x, a.y, b.x, b.y) <= rSq) return true;
      }
    }
    return false;
  }

  function serializeItems(items) {
    return JSON.stringify((items || []).map(it => {
      if (it.kind === 'stroke') {
        return {
          id: it.id, kind: 'stroke', tool: it.tool, color: it.color, size: it.size,
          sysIdx: it.sysIdx,
          pts: (it.pts || []).map(pt => [
            Math.round(pt.x * 10000) / 10000,
            Math.round(pt.y * 10000) / 10000,
            Math.round((pt.p ?? 0.5) * 100) / 100
          ])
        };
      }
      return {
        id: it.id, kind: it.kind, color: it.color, size: it.size,
        sysIdx: it.sysIdx,
        x: Math.round((it.x || 0) * 10000) / 10000,
        y: Math.round((it.y || 0) * 10000) / 10000,
        text: it.text || '',
        italic: !!it.italic
      };
    }));
  }

  function deserializeItems(rawJson) {
    try {
      const arr = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
      if (!Array.isArray(arr)) return [];
      return arr.filter(Boolean).map(it => {
        if (it.kind === 'stroke') {
          const pts = Array.isArray(it.pts) ? it.pts.map(pt => Array.isArray(pt) ? { x: pt[0], y: pt[1], p: pt[2] ?? 0.5 } : pt) : [];
          return { id: it.id || ('an_' + Math.random().toString(36).slice(2, 8)), kind: 'stroke', tool: it.tool || 'pen', color: it.color || '#ef4444', size: it.size || 2.6, sysIdx: it.sysIdx ?? -1, pts };
        }
        return { id: it.id || ('an_' + Math.random().toString(36).slice(2, 8)), kind: it.kind || 'stamp', color: it.color || '#ef4444', size: it.size || 16, sysIdx: it.sysIdx ?? -1, x: it.x || 0, y: it.y || 0, text: it.text || '', italic: !!it.italic };
      });
    } catch (e) { return []; }
  }

  function computeBrushWidth(baseSize, pressure, velocityPxPerMs, isPen) {
    const base = Math.max(1, baseSize || 3.5);
    if (isPen && typeof pressure === 'number' && pressure > 0 && Math.abs(pressure - 0.5) > 0.02) {
      return clamp(base * (0.45 + pressure * 1.45), 1.0, base * 2.2);
    }
    // 滑鼠或無壓感筆：慢筆粗、快筆細（自然毛筆表現）
    const speedFactor = clamp(1.35 - (velocityPxPerMs || 0) * 0.42, 0.5, 1.45);
    return clamp(base * speedFactor, 1.0, base * 1.8);
  }

  /* ==================== 二、本機 IndexedDB + localStorage 持久化 ==================== */
  function openDB() {
    if (st.dbPromise) return st.dbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    st.dbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: 'key' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
    return st.dbPromise;
  }

  function currentSongKey() {
    if (st.extCtx && st.extCtx.songKey) return st.extCtx.songKey;
    if (typeof S === 'undefined' || !S || !S.arr) return '';
    const t = String(S.title || 'untitled').trim().toLowerCase().slice(0, 48);
    const bars = S.arr.totalBars || 0;
    const f = (S.arr.key && S.arr.key.fifths) || 0;
    return `${t}|b${bars}|k${f}`;
  }

  async function saveCurrentSong() {
    const key = st.songKey || currentSongKey();
    if (!key) return;
    const dataStr = serializeItems(st.items);
    try { localStorage.setItem(LS_PREFIX + key, dataStr); } catch (e) {}
    const db = await openDB();
    if (!db) return;
    try {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put({ key, data: dataStr, updatedAt: Date.now() });
    } catch (e) {}
  }

  async function loadForCurrentSong() {
    const key = currentSongKey();
    st.songKey = key;
    st.undoStack = [];
    st.redoStack = [];
    if (!key) { st.items = []; redrawAll(); return; }

    let found = null;
    const db = await openDB();
    if (db) {
      found = await new Promise(resolve => {
        try {
          const tx = db.transaction(DB_STORE, 'readonly');
          const req = tx.objectStore(DB_STORE).get(key);
          req.onsuccess = () => resolve(req.result ? req.result.data : null);
          req.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      });
    }
    if (!found) {
      try { found = localStorage.getItem(LS_PREFIX + key); } catch (e) {}
    }
    st.items = found ? deserializeItems(found) : [];
    redrawAll();
    updateStatUI();
  }

  function pushUndo() {
    st.undoStack.push(serializeItems(st.items));
    if (st.undoStack.length > 80) st.undoStack.shift();
    st.redoStack = [];
    updateUndoUI();
  }

  function undo() {
    if (!st.undoStack.length) return;
    st.redoStack.push(serializeItems(st.items));
    st.items = deserializeItems(st.undoStack.pop());
    saveCurrentSong();
    redrawAll();
    updateUndoUI();
    updateStatUI('↺ 已復原上一步批註');
  }

  function redo() {
    if (!st.redoStack.length) return;
    st.undoStack.push(serializeItems(st.items));
    st.items = deserializeItems(st.redoStack.pop());
    saveCurrentSong();
    redrawAll();
    updateUndoUI();
    updateStatUI('↻ 已重做批註');
  }

  function clearAll() {
    if (!st.items.length) return;
    if (!confirm(`確定清除呢份樂譜全部 ${st.items.length} 項手寫批註與貼紙？（仍可按復原救返）`)) return;
    pushUndo();
    st.items = [];
    saveCurrentSong();
    redrawAll();
    updateStatUI('🧹 已清除本曲全部批註');
  }

  /* ==================== 三、系統行座標幾何對應（#paper 主畫面 & 琴架全螢幕共用） ==================== */
  function getMainSystemBoxes() {
    const paper = $a('paper');
    const svg = paper && paper.querySelector('svg');
    if (!paper || !svg) return { paperRect: null, boxes: [] };
    const pr = paper.getBoundingClientRect();
    const lines = (typeof S !== 'undefined' && S && S.lines) || [];
    const boxes = [];
    lines.forEach((_, li) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      svg.querySelectorAll('.abcjs-l' + li).forEach(el => {
        if (el.classList && el.classList.contains('abc-cursor')) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        x0 = Math.min(x0, r.left - pr.left);
        y0 = Math.min(y0, r.top - pr.top);
        x1 = Math.max(x1, r.right - pr.left);
        y1 = Math.max(y1, r.bottom - pr.top);
      });
      if (isFinite(x0) && x1 > x0 && y1 > y0) {
        // 寬度統一對齊紙面有效譜寬，垂直上下留 14px 緩衝方便寫於五線譜上方／下方
        boxes.push({
          sysIdx: li,
          x: Math.max(0, x0 - 6),
          y: Math.max(0, y0 - 16),
          w: Math.max(20, (x1 - x0) + 12),
          h: Math.max(30, (y1 - y0) + 32)
        });
      }
    });
    return { paperRect: pr, boxes };
  }

  function localPointFromMainPx(px, py) {
    const { paperRect, boxes } = getMainSystemBoxes();
    if (!paperRect || paperRect.width <= 0 || paperRect.height <= 0) return { sysIdx: -1, x: 0, y: 0 };
    // 找最近垂直系統行
    let best = null, bestDist = Infinity;
    for (const b of boxes) {
      const cy = b.y + b.h / 2;
      const d = (py >= b.y && py <= b.y + b.h) ? 0 : Math.abs(py - cy);
      if (d < bestDist) { bestDist = d; best = b; }
    }
    if (best && bestDist <= 42) {
      return {
        sysIdx: best.sysIdx,
        x: (px - best.x) / best.w,
        y: (py - best.y) / best.h
      };
    }
    return { sysIdx: -1, x: px / paperRect.width, y: py / paperRect.height };
  }

  function mainPxFromItemPoint(sysIdx, nx, ny, paperRect, boxes) {
    if (sysIdx >= 0) {
      const b = boxes.find(z => z.sysIdx === sysIdx);
      if (b) return { x: b.x + nx * b.w, y: b.y + ny * b.h, boxW: b.w, boxH: b.h };
    }
    return { x: nx * paperRect.width, y: ny * paperRect.height, boxW: paperRect.width, boxH: paperRect.height };
  }

  /* ==================== 四、高清 Canvas 筆畫繪製（主畫面 / 琴架 / PDF 匯出共用） ==================== */
  function drawStrokeOnCtx(ctx, item, mapPtFn, scaleMult = 1) {
    const pts = item.pts || [];
    if (!pts.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = item.color || '#ef4444';
    ctx.fillStyle = item.color || '#ef4444';
    if (item.tool === 'highlighter') {
      ctx.globalAlpha = 0.34;
    } else {
      ctx.globalAlpha = 0.96;
    }

    const mapped = pts.map(pt => ({ ...mapPtFn(pt.x, pt.y), p: pt.p ?? 0.5 }));
    if (mapped.length === 1) {
      const r = Math.max(1, ((item.size || 2.6) * scaleMult) / 2);
      ctx.beginPath();
      ctx.arc(mapped[0].x, mapped[0].y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (item.tool === 'brush') {
      for (let i = 1; i < mapped.length; i++) {
        const a = mapped[i - 1], b = mapped[i];
        const w = Math.max(1, (item.size || 4) * (0.45 + ((a.p + b.p) / 2) * 1.4) * scaleMult);
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = Math.max(1, (item.size || 2.6) * scaleMult);
      ctx.beginPath();
      ctx.moveTo(mapped[0].x, mapped[0].y);
      for (let i = 1; i < mapped.length - 1; i++) {
        const mx = (mapped[i].x + mapped[i + 1].x) / 2;
        const my = (mapped[i].y + mapped[i + 1].y) / 2;
        ctx.quadraticCurveTo(mapped[i].x, mapped[i].y, mx, my);
      }
      const last = mapped[mapped.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStampOrTextOnCtx(ctx, item, mapPtFn, scaleMult = 1) {
    const pos = mapPtFn(item.x, item.y);
    ctx.save();
    const fSz = Math.round((item.size || 16) * scaleMult);
    ctx.font = `${item.italic ? 'italic ' : ''}700 ${fSz}px "Times New Roman", "PingFang HK", "Microsoft JhengHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (item.kind === 'text') {
      const m = ctx.measureText(item.text || '');
      const padX = 6 * scaleMult, padY = 4 * scaleMult;
      const bw = m.width + padX * 2, bh = fSz * 1.35 + padY;
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeStyle = 'rgba(15,23,42,0.22)';
      ctx.lineWidth = 1 * scaleMult;
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(pos.x - bw / 2, pos.y - bh / 2, bw, bh, 5 * scaleMult) : ctx.rect(pos.x - bw / 2, pos.y - bh / 2, bw, bh);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = item.color || '#ef4444';
    ctx.fillText(item.text || '', pos.x, pos.y);
    ctx.restore();
  }

  // 供 index.html PDF 匯出呼叫：將對應系統行嘅全部手寫筆畫、螢光筆、印章與文字貼紙直接畫上 3x 高清 PDF Canvas！
  function renderOntoPdfSystemCanvas(canvas, sysIdx) {
    if (!canvas || !st.items.length) return;
    const matched = st.items.filter(it => it.sysIdx === sysIdx);
    if (!matched.length) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const scaleMult = Math.max(1.2, W / 780);
    const mapFn = (lx, ly) => ({ x: lx * W, y: ly * H });
    for (const it of matched) {
      if (it.kind === 'stroke') drawStrokeOnCtx(ctx, it, mapFn, scaleMult);
      else drawStampOrTextOnCtx(ctx, it, mapFn, scaleMult);
    }
  }

  /* ==================== 五、主畫面 #paper 批註圖層掛載與互動 ==================== */
  function ensureMainLayer() {
    const paper = $a('paper');
    if (!paper) return null;
    let layer = $a('anMainLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'anMainLayer';
      layer.className = 'an-layer';
      layer.innerHTML = '<canvas class="an-canvas"></canvas><div class="an-stickers"></div>';
      paper.appendChild(layer);
      bindSurfacePointerEvents(layer, 'main');
    } else if (layer.parentElement !== paper) {
      paper.appendChild(layer);
    }
    layer.classList.toggle('active', st.active);
    layer.classList.toggle('pencil-only', st.pencilOnly);
    return layer;
  }

  function redrawMainLayer() {
    const layer = ensureMainLayer();
    const paper = $a('paper');
    if (!layer || !paper) return;
    const { paperRect, boxes } = getMainSystemBoxes();
    if (!paperRect || paperRect.width <= 0 || paperRect.height <= 0) return;

    const cv = layer.querySelector('.an-canvas');
    const stHost = layer.querySelector('.an-stickers');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(paperRect.width), h = Math.round(paperRect.height);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // 繪製全部筆畫（含進行中筆畫）
    const drawList = st.drawing && st.drawing.surface === 'main' ? st.items.concat([st.drawing.item]) : st.items;
    for (const it of drawList) {
      if (it.kind !== 'stroke') continue;
      drawStrokeOnCtx(ctx, it, (lx, ly) => mainPxFromItemPoint(it.sysIdx, lx, ly, paperRect, boxes), 1);
    }

    // 繪製印章與可拖移文字貼紙 DOM（支援直接拖動與雙擊改字！）
    stHost.innerHTML = '';
    for (const it of st.items) {
      if (it.kind !== 'stamp' && it.kind !== 'text') continue;
      const pos = mainPxFromItemPoint(it.sysIdx, it.x, it.y, paperRect, boxes);
      const el = document.createElement('div');
      el.className = 'an-sticker' + (it.kind === 'stamp' ? ' stamp-only' : '');
      el.dataset.aid = it.id;
      el.style.left = pos.x.toFixed(1) + 'px';
      el.style.top = pos.y.toFixed(1) + 'px';
      el.style.color = it.color || '#ef4444';
      el.style.fontSize = (it.size || 16) + 'px';
      if (it.italic) el.style.fontStyle = 'italic';
      el.textContent = it.text || '';
      bindStickerEvents(el, it, 'main');
      stHost.appendChild(el);
    }
  }

  /* ==================== 六、琴架全螢幕模式批註同步掛載 ==================== */
  function ensureStandLayer() {
    const stage = $a('stStage');
    if (!stage) return null;
    if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
    let layer = $a('anStandLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'anStandLayer';
      layer.className = 'an-layer';
      layer.innerHTML = '<canvas class="an-canvas"></canvas><div class="an-stickers"></div>';
      stage.appendChild(layer);
      bindSurfacePointerEvents(layer, 'stand');
    } else if (layer.parentElement !== stage) {
      stage.appendChild(layer);
    }
    layer.classList.toggle('active', st.active);
    layer.classList.toggle('pencil-only', st.pencilOnly);
    return layer;
  }

  function getStandSystemBoxes() {
    const stage = $a('stStage');
    if (!stage) return { stageRect: null, boxes: [] };
    const sr = stage.getBoundingClientRect();
    const boxes = [];
    stage.querySelectorAll('.stand-sys[data-sysidx]').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      boxes.push({
        sysIdx: +el.dataset.sysidx,
        x: r.left - sr.left + stage.scrollLeft,
        y: r.top - sr.top + stage.scrollTop,
        w: r.width,
        h: r.height
      });
    });
    return { stageRect: { width: Math.max(stage.scrollWidth, sr.width), height: Math.max(stage.scrollHeight, sr.height) }, boxes };
  }

  function redrawStandLayer() {
    const ov = $a('standOverlay');
    if (!ov || ov.hidden) return;
    const layer = ensureStandLayer();
    const stage = $a('stStage');
    if (!layer || !stage) return;
    const { stageRect, boxes } = getStandSystemBoxes();
    if (!stageRect || !boxes.length) return;

    layer.style.width = stageRect.width + 'px';
    layer.style.height = stageRect.height + 'px';
    const cv = layer.querySelector('.an-canvas');
    const stHost = layer.querySelector('.an-stickers');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(stageRect.width), h = Math.round(stageRect.height);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const visibleSys = new Map(boxes.map(b => [b.sysIdx, b]));
    const drawList = st.drawing && st.drawing.surface === 'stand' ? st.items.concat([st.drawing.item]) : st.items;
    for (const it of drawList) {
      if (it.kind !== 'stroke' || !visibleSys.has(it.sysIdx)) continue;
      const b = visibleSys.get(it.sysIdx);
      drawStrokeOnCtx(ctx, it, (lx, ly) => ({ x: b.x + lx * b.w, y: b.y + ly * b.h }), 1);
    }

    stHost.innerHTML = '';
    for (const it of st.items) {
      if ((it.kind !== 'stamp' && it.kind !== 'text') || !visibleSys.has(it.sysIdx)) continue;
      const b = visibleSys.get(it.sysIdx);
      const el = document.createElement('div');
      el.className = 'an-sticker' + (it.kind === 'stamp' ? ' stamp-only' : '');
      el.dataset.aid = it.id;
      el.style.left = (b.x + it.x * b.w).toFixed(1) + 'px';
      el.style.top = (b.y + it.y * b.h).toFixed(1) + 'px';
      el.style.color = it.color || '#ef4444';
      el.style.fontSize = (it.size || 16) + 'px';
      if (it.italic) el.style.fontStyle = 'italic';
      el.textContent = it.text || '';
      bindStickerEvents(el, it, 'stand');
      stHost.appendChild(el);
    }
  }

  /* ==================== 六-B、v66 原生 PDF 閱讀器批註圖層同步掛載 ==================== */
  function ensurePdfLayer() {
    if (!st.extCtx || typeof st.extCtx.getStageEl !== 'function') return null;
    const stage = st.extCtx.getStageEl();
    if (!stage) return null;
    if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
    let layer = $a('anPdfLayer');
    if (!layer) {
      layer = document.createElement('div');
      layer.id = 'anPdfLayer';
      layer.className = 'an-layer';
      layer.innerHTML = '<canvas class="an-canvas"></canvas><div class="an-stickers"></div>';
      stage.appendChild(layer);
      bindSurfacePointerEvents(layer, 'pdf');
    } else if (layer.parentElement !== stage) {
      stage.appendChild(layer);
    }
    layer.classList.toggle('active', st.active);
    layer.classList.toggle('pencil-only', st.pencilOnly);
    return layer;
  }

  function getPdfPageBoxes() {
    if (!st.extCtx || typeof st.extCtx.getStageEl !== 'function') return { stageRect: null, boxes: [] };
    const stage = st.extCtx.getStageEl();
    if (!stage) return { stageRect: null, boxes: [] };
    const sr = stage.getBoundingClientRect();
    const sel = st.extCtx.pageSelector || '.sp-pdf-page[data-sysidx]';
    const boxes = [];
    stage.querySelectorAll(sel).forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      boxes.push({
        sysIdx: +el.dataset.sysidx,
        x: r.left - sr.left + stage.scrollLeft,
        y: r.top - sr.top + stage.scrollTop,
        w: r.width,
        h: r.height
      });
    });
    return {
      stageRect: { width: Math.max(stage.scrollWidth, sr.width), height: Math.max(stage.scrollHeight, sr.height) },
      boxes
    };
  }

  function redrawPdfLayer() {
    if (!st.extCtx) return;
    const layer = ensurePdfLayer();
    if (!layer) return;
    const { stageRect, boxes } = getPdfPageBoxes();
    if (!stageRect || !boxes.length) return;

    layer.style.width = stageRect.width + 'px';
    layer.style.height = stageRect.height + 'px';
    const cv = layer.querySelector('.an-canvas');
    const stHost = layer.querySelector('.an-stickers');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(stageRect.width), h = Math.round(stageRect.height);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const visibleMap = new Map(boxes.map(b => [b.sysIdx, b]));
    const drawList = st.drawing && st.drawing.surface === 'pdf' ? st.items.concat([st.drawing.item]) : st.items;
    for (const it of drawList) {
      if (it.kind !== 'stroke' || !visibleMap.has(it.sysIdx)) continue;
      const b = visibleMap.get(it.sysIdx);
      drawStrokeOnCtx(ctx, it, (lx, ly) => ({ x: b.x + lx * b.w, y: b.y + ly * b.h }), 1);
    }

    stHost.innerHTML = '';
    for (const it of st.items) {
      if ((it.kind !== 'stamp' && it.kind !== 'text') || !visibleMap.has(it.sysIdx)) continue;
      const b = visibleMap.get(it.sysIdx);
      const el = document.createElement('div');
      el.className = 'an-sticker' + (it.kind === 'stamp' ? ' stamp-only' : '');
      el.dataset.aid = it.id;
      el.style.left = (b.x + it.x * b.w).toFixed(1) + 'px';
      el.style.top = (b.y + it.y * b.h).toFixed(1) + 'px';
      el.style.color = it.color || '#ef4444';
      el.style.fontSize = (it.size || 16) + 'px';
      if (it.italic) el.style.fontStyle = 'italic';
      el.textContent = it.text || '';
      bindStickerEvents(el, it, 'pdf');
      stHost.appendChild(el);
    }
  }

  function redrawAll() {
    if (st.extCtx) {
      redrawPdfLayer();
      return;
    }
    redrawMainLayer();
    redrawStandLayer();
  }

  /* ==================== 七、PointerEvent 筆指分離繪製、橡皮擦、貼紙拖移 ==================== */
  function pointForSurface(e, surface) {
    if (surface === 'pdf') {
      if (!st.extCtx || typeof st.extCtx.getStageEl !== 'function') return null;
      const stage = st.extCtx.getStageEl();
      if (!stage) return null;
      const sr = stage.getBoundingClientRect();
      const px = e.clientX - sr.left + stage.scrollLeft;
      const py = e.clientY - sr.top + stage.scrollTop;
      const { boxes } = getPdfPageBoxes();
      let best = null, bestD = Infinity;
      for (const b of boxes) {
        const inside = px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
        const d = inside ? 0 : Math.hypot(px - (b.x + b.w / 2), py - (b.y + b.h / 2));
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) return null;
      return { px, py, sysIdx: best.sysIdx, x: (px - best.x) / best.w, y: (py - best.y) / best.h };
    }
    if (surface === 'stand') {
      const stage = $a('stStage');
      if (!stage) return null;
      const sr = stage.getBoundingClientRect();
      const px = e.clientX - sr.left + stage.scrollLeft;
      const py = e.clientY - sr.top + stage.scrollTop;
      const { boxes } = getStandSystemBoxes();
      let best = null, bestD = Infinity;
      for (const b of boxes) {
        const inside = px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h;
        const d = inside ? 0 : Math.hypot(px - (b.x + b.w / 2), py - (b.y + b.h / 2));
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) return null;
      return { px, py, sysIdx: best.sysIdx, x: (px - best.x) / best.w, y: (py - best.y) / best.h };
    }
    const paper = $a('paper');
    if (!paper) return null;
    const pr = paper.getBoundingClientRect();
    const px = e.clientX - pr.left;
    const py = e.clientY - pr.top;
    const loc = localPointFromMainPx(px, py);
    return { px, py, ...loc };
  }

  function eraseAtPoint(loc) {
    let removed = false;
    const keep = [];
    for (const it of st.items) {
      if (it.sysIdx === loc.sysIdx && hitTestItem(it, loc.x, loc.y, 0.028)) {
        if (!removed) pushUndo();
        removed = true;
        continue;
      }
      keep.push(it);
    }
    if (removed) {
      st.items = keep;
      saveCurrentSong();
      redrawAll();
      updateStatUI('🧽 物件橡皮擦已刪除筆畫');
    }
  }

  function bindStickerEvents(el, item, surface) {
    el.addEventListener('pointerdown', e => {
      if (!st.active) return;
      const route = routePointerInput(e.pointerType, st.pencilOnly, st.active);
      if (route !== 'draw') return;
      e.stopPropagation();
      if (st.tool === 'eraser') {
        e.preventDefault();
        pushUndo();
        st.items = st.items.filter(x => x.id !== item.id);
        saveCurrentSong();
        redrawAll();
        updateStatUI('🧽 已刪除印章／文字貼紙');
        return;
      }
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      st.draggingSticker = { item, surface, moved: false, startX: e.clientX, startY: e.clientY, pid: e.pointerId };
    });
    el.addEventListener('pointermove', e => {
      const dg = st.draggingSticker;
      if (!dg || dg.item.id !== item.id) return;
      if (Math.hypot(e.clientX - dg.startX, e.clientY - dg.startY) > 4) dg.moved = true;
      if (!dg.moved) return;
      const loc = pointForSurface(e, surface);
      if (!loc) return;
      item.sysIdx = loc.sysIdx;
      item.x = loc.x;
      item.y = loc.y;
      redrawAll();
    });
    el.addEventListener('pointerup', e => {
      const dg = st.draggingSticker;
      if (!dg || dg.item.id !== item.id) return;
      st.draggingSticker = null;
      if (dg.moved) {
        saveCurrentSong();
        updateStatUI('✓ 已更新貼紙位置');
      } else if (item.kind === 'text') {
        const edited = prompt('編輯文字貼紙內容（留空刪除）：', item.text || '');
        if (edited === null) return;
        pushUndo();
        if (!edited.trim()) st.items = st.items.filter(x => x.id !== item.id);
        else { item.text = edited.trim(); item.color = st.color; }
        saveCurrentSong();
        redrawAll();
      }
    });
  }

  function bindSurfacePointerEvents(layer, surface) {
    layer.addEventListener('pointerdown', e => {
      if (e.button === 2) return;
      const route = routePointerInput(e.pointerType, st.pencilOnly, st.active);
      if (route !== 'draw') return; // touch + pencilOnly -> 放行瀏覽器捲動與翻頁！
      if (e.target && e.target.closest && e.target.closest('.an-sticker')) return;

      const loc = pointForSurface(e, surface);
      if (!loc) return;
      e.preventDefault();

      if (st.tool === 'eraser') {
        st.erasing = true;
        try { layer.setPointerCapture(e.pointerId); } catch (_) {}
        eraseAtPoint(loc);
        return;
      }

      if (st.tool === 'stamp') {
        const smp = st.selectedStamp || STAMPS[0];
        pushUndo();
        st.items.push({
          id: 'an_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
          kind: 'stamp',
          color: st.color,
          size: smp.size || 18,
          italic: !!smp.italic,
          sysIdx: loc.sysIdx,
          x: loc.x,
          y: loc.y,
          text: smp.txt
        });
        saveCurrentSong();
        redrawAll();
        updateStatUI(`🔖 已蓋印章「${smp.txt} ${smp.sub}」`);
        return;
      }

      if (st.tool === 'text') {
        const txt = prompt('輸入手寫課堂文字貼紙（例如：左手輕啲、呢度漸慢、換 3 指）：', '');
        if (!txt || !txt.trim()) return;
        pushUndo();
        st.items.push({
          id: 'an_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
          kind: 'text',
          color: st.color,
          size: 14,
          italic: false,
          sysIdx: loc.sysIdx,
          x: loc.x,
          y: loc.y,
          text: txt.trim()
        });
        saveCurrentSong();
        redrawAll();
        updateStatUI('📝 已加入文字貼紙（可隨時拖移位置或點擊改字）');
        return;
      }

      // 鋼筆 / 毛筆 / 螢光筆開始書寫
      try { layer.setPointerCapture(e.pointerId); } catch (_) {}
      const isPen = e.pointerType === 'pen';
      const p0 = computeBrushWidth(1, e.pressure, 0.4, isPen);
      const strokeItem = {
        id: 'an_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
        kind: 'stroke',
        tool: st.tool,
        color: st.color,
        size: st.size,
        sysIdx: loc.sysIdx,
        pts: [{ x: loc.x, y: loc.y, p: isPen && e.pressure > 0 ? e.pressure : 0.5 }]
      };
      st.drawing = {
        surface,
        pid: e.pointerId,
        isPen,
        lastPx: loc.px,
        lastPy: loc.py,
        lastT: performance.now(),
        item: strokeItem
      };
      if (surface === 'pdf') redrawPdfLayer(); else if (surface === 'stand') redrawStandLayer(); else redrawMainLayer();
    });

    layer.addEventListener('pointermove', e => {
      if (st.erasing && st.tool === 'eraser') {
        const loc = pointForSurface(e, surface);
        if (loc) eraseAtPoint(loc);
        return;
      }
      const dr = st.drawing;
      if (!dr || dr.surface !== surface || dr.pid !== e.pointerId) return;
      e.preventDefault();
      const loc = pointForSurface(e, surface);
      if (!loc) return;

      const now = performance.now();
      const distPx = Math.hypot(loc.px - dr.lastPx, loc.py - dr.lastPy);
      if (distPx < 1.5) return;
      const dt = Math.max(1, now - dr.lastT);
      const vel = distPx / dt;
      // 同一筆畫保持喺同一個系統行基準座標，防止跨邊界瞬間跳位
      let lx = loc.x, ly = loc.y;
      if (loc.sysIdx !== dr.item.sysIdx) {
        if (surface === 'main') {
          const { paperRect, boxes } = getMainSystemBoxes();
          const b = boxes.find(z => z.sysIdx === dr.item.sysIdx);
          if (b) { lx = (loc.px - b.x) / b.w; ly = (loc.py - b.y) / b.h; }
        } else if (surface === 'pdf') {
          const { boxes } = getPdfPageBoxes();
          const b = boxes.find(z => z.sysIdx === dr.item.sysIdx);
          if (b) { lx = (loc.px - b.x) / b.w; ly = (loc.py - b.y) / b.h; }
        } else {
          const { boxes } = getStandSystemBoxes();
          const b = boxes.find(z => z.sysIdx === dr.item.sysIdx);
          if (b) { lx = (loc.px - b.x) / b.w; ly = (loc.py - b.y) / b.h; }
        }
      }
      const normP = (dr.isPen && e.pressure > 0 && Math.abs(e.pressure - 0.5) > 0.02)
        ? e.pressure
        : clamp(0.82 - vel * 0.28, 0.22, 0.92);

      dr.item.pts.push({ x: lx, y: ly, p: normP });
      dr.lastPx = loc.px; dr.lastPy = loc.py; dr.lastT = now;
      if (surface === 'pdf') redrawPdfLayer(); else if (surface === 'stand') redrawStandLayer(); else redrawMainLayer();
    });

    const endDraw = e => {
      if (st.erasing) { st.erasing = false; return; }
      const dr = st.drawing;
      if (!dr || dr.surface !== surface) return;
      st.drawing = null;
      if (dr.item.pts.length) {
        pushUndo();
        st.items.push(dr.item);
        saveCurrentSong();
        redrawAll();
        updateStatUI();
      }
    };
    layer.addEventListener('pointerup', endDraw);
    layer.addEventListener('pointercancel', endDraw);
  }

  /* ==================== 八、浮動專業筆盒 UI ==================== */
  function buildToolbar() {
    if (st.built) return;
    st.built = true;
    const bar = document.createElement('div');
    bar.id = 'anBar';
    bar.className = 'an-bar';
    bar.hidden = true;
    bar.innerHTML = `
      <div class="an-row">
        <div class="an-slots" id="anPenSlots" title="6–8 支自訂快捷筆槽：點一下切換，改色／粗幼會自動記落該筆槽"></div>
        <button type="button" class="an-btn on" id="anToolPen" title="清晰鋼筆">✒️ 鋼筆</button>
        <button type="button" class="an-btn" id="anToolBrush" title="壓感／速度粗幼毛筆（支援 Apple Pencil 力度）">🖌️ 毛筆</button>
        <button type="button" class="an-btn" id="anToolHigh" title="半透明螢光筆（絕唔遮蓋五線譜黑音符）">🖍️ 螢光</button>
        <button type="button" class="an-btn" id="anToolErase" title="物件橡皮擦：一劃刪除整條筆畫、印章或貼紙">🧽 橡皮擦</button>
        <button type="button" class="an-btn" id="anToolStamp" title="鋼琴老師常用音樂符號印章（呼吸 V、眼鏡、強弱、踏板…）">🔖 印章</button>
        <button type="button" class="an-btn" id="anToolText" title="點五線譜加入可拖移文字貼紙">🔤 文字</button>
        <button type="button" class="an-btn" id="anUndo" title="復原 (Ctrl+Z)" disabled>↶</button>
        <button type="button" class="an-btn" id="anRedo" title="重做 (Ctrl+Y)" disabled>↷</button>
        <button type="button" class="an-btn danger" id="anClear" title="清除本曲全部批註">🗑</button>
        <button type="button" class="an-btn" id="anClose">✓ 完成</button>
      </div>
      <div class="an-row">
        <div class="an-colors" id="anColors"></div>
        <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:#cbd5e1">粗幼
          <input type="range" id="anSize" min="1.2" max="24" step="0.4" value="2.6" style="width:76px;accent-color:#1fb58f">
          <b id="anSizeVal" style="min-width:26px;font-size:11.5px">2.6</b>
        </label>
        <label class="an-pill-chk ${st.pencilOnly ? 'on' : ''}" title="iPad Apple Pencil 防手掌誤觸：開啟後只用觸控筆寫字，手指觸控自動變捲動／翻頁！">
          <input type="checkbox" id="anPencilOnly" ${st.pencilOnly ? 'checked' : ''}> ✏️ 僅筆寫・手指翻頁
        </label>
        <span class="an-stat" id="anStat">準備好批註</span>
      </div>
      <div class="an-stamp-pop" id="anStampPop" hidden></div>
    `;
    document.body.appendChild(bar);

    renderSlots();
    renderColors();
    renderStamps();

    $a('anToolPen').onclick = () => selectTool('pen');
    $a('anToolBrush').onclick = () => selectTool('brush');
    $a('anToolHigh').onclick = () => selectTool('highlighter');
    $a('anToolErase').onclick = () => selectTool('eraser');
    $a('anToolStamp').onclick = () => selectTool('stamp');
    $a('anToolText').onclick = () => selectTool('text');
    $a('anUndo').onclick = undo;
    $a('anRedo').onclick = redo;
    $a('anClear').onclick = clearAll;
    $a('anClose').onclick = () => setActive(false);

    $a('anSize').oninput = e => {
      st.size = +e.target.value || 2.6;
      $a('anSizeVal').textContent = st.size.toFixed(1);
      syncCurrentSlot();
    };
    $a('anPencilOnly').onchange = e => {
      st.pencilOnly = !!e.target.checked;
      try { localStorage.setItem(LS_PENCIL, st.pencilOnly ? '1' : '0'); } catch (_) {}
      e.target.closest('.an-pill-chk').classList.toggle('on', st.pencilOnly);
      ensureMainLayer();
      ensureStandLayer();
      ensurePdfLayer();
      updateStatUI(st.pencilOnly ? '✏️ 已開啟筆指分離：Apple Pencil 寫字，手指照常捲動／翻頁' : '👆 觸控筆與手指均可書寫');
    };

    window.addEventListener('keydown', e => {
      if (!st.active) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
      else if (e.code === 'Escape') { setActive(false); }
    });
  }

  function persistSlots() {
    try { localStorage.setItem(LS_SLOTS, JSON.stringify(st.slots)); } catch (e) {}
  }

  function syncCurrentSlot() {
    if (['pen', 'brush', 'highlighter'].includes(st.tool) && st.slots[st.activeSlot]) {
      st.slots[st.activeSlot].tool = st.tool;
      st.slots[st.activeSlot].color = st.color;
      st.slots[st.activeSlot].size = st.size;
      persistSlots();
      renderSlots();
    }
  }

  function renderSlots() {
    const host = $a('anPenSlots');
    if (!host) return;
    const iconOf = t => t === 'brush' ? '🖌' : t === 'highlighter' ? '🖍' : '✒';
    host.innerHTML = st.slots.map((sl, i) => `
      <button type="button" class="an-slot ${i === st.activeSlot && ['pen', 'brush', 'highlighter'].includes(st.tool) ? 'on' : ''}" data-sli="${i}" title="筆槽 ${i + 1}（${sl.tool} · ${sl.size}px）">
        <span>${iconOf(sl.tool)}</span>
        <i class="an-slot-dot" style="background:${sl.color}"></i>
      </button>
    `).join('') + (st.slots.length < 8 ? '<button type="button" class="an-slot" id="anAddSlot" title="新增自訂快捷筆槽（最多 8 支）">＋</button>' : '');

    host.querySelectorAll('[data-sli]').forEach(btn => {
      btn.onclick = () => {
        const i = +btn.dataset.sli;
        const sl = st.slots[i];
        if (!sl) return;
        st.activeSlot = i;
        st.tool = sl.tool;
        st.color = sl.color;
        st.size = sl.size;
        syncToolUI();
      };
    });
    const addBtn = host.querySelector('#anAddSlot');
    if (addBtn) {
      addBtn.onclick = () => {
        if (st.slots.length >= 8) return;
        st.slots.push({ tool: ['pen', 'brush', 'highlighter'].includes(st.tool) ? st.tool : 'pen', color: st.color, size: st.size, label: '自訂' });
        st.activeSlot = st.slots.length - 1;
        persistSlots();
        renderSlots();
      };
    }
  }

  function renderColors() {
    const host = $a('anColors');
    if (!host) return;
    host.innerHTML = PALETTE_12.map(c =>
      `<button type="button" class="an-swatch ${c.hex === st.color ? 'on' : ''}" data-hex="${c.hex}" style="background:${c.hex}" title="${c.name}"></button>`
    ).join('');
    host.querySelectorAll('.an-swatch').forEach(b => {
      b.onclick = () => {
        st.color = b.dataset.hex;
        host.querySelectorAll('.an-swatch').forEach(x => x.classList.toggle('on', x.dataset.hex === st.color));
        syncCurrentSlot();
      };
    });
  }

  function renderStamps() {
    const host = $a('anStampPop');
    if (!host) return;
    host.innerHTML = STAMPS.map((sp, i) =>
      `<button type="button" class="an-stamp-chip ${sp.id === st.selectedStamp.id ? 'on' : ''}" data-sti="${i}" title="${sp.sub}">${esc(sp.txt)} <small style="opacity:.7">${esc(sp.sub)}</small></button>`
    ).join('');
    host.querySelectorAll('.an-stamp-chip').forEach(b => {
      b.onclick = () => {
        st.selectedStamp = STAMPS[+b.dataset.sti] || STAMPS[0];
        host.querySelectorAll('.an-stamp-chip').forEach((x, idx) => x.classList.toggle('on', idx === +b.dataset.sti));
        updateStatUI(`🔖 已揀印章「${st.selectedStamp.txt} ${st.selectedStamp.sub}」— 點五線譜任意位置即蓋印`);
      };
    });
  }

  function selectTool(tool) {
    st.tool = tool;
    if (tool === 'highlighter' && st.size < 10) st.size = 16;
    if (tool === 'pen' && st.size > 8) st.size = 2.6;
    if (tool === 'brush' && (st.size < 2.5 || st.size > 12)) st.size = 4.2;
    syncCurrentSlot();
    syncToolUI();
  }

  function syncToolUI() {
    const map = { pen: 'anToolPen', brush: 'anToolBrush', highlighter: 'anToolHigh', eraser: 'anToolErase', stamp: 'anToolStamp', text: 'anToolText' };
    Object.entries(map).forEach(([k, id]) => { if ($a(id)) $a(id).classList.toggle('on', st.tool === k); });
    if ($a('anStampPop')) $a('anStampPop').hidden = st.tool !== 'stamp';
    if ($a('anSize')) $a('anSize').value = String(st.size);
    if ($a('anSizeVal')) $a('anSizeVal').textContent = Number(st.size).toFixed(1);
    renderSlots();
    renderColors();
    updateUndoUI();
  }

  function updateUndoUI() {
    if ($a('anUndo')) $a('anUndo').disabled = st.undoStack.length === 0;
    if ($a('anRedo')) $a('anRedo').disabled = st.redoStack.length === 0;
  }

  function updateStatUI(custom) {
    const el = $a('anStat');
    if (!el) return;
    el.textContent = custom || `已存 ${st.items.length} 項批註（自動按曲目儲存）`;
  }

  function setActive(on) {
    if (on && !st.extCtx && (typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先匯入或打開一份樂譜或原版 PDF，再開啟「✏️ 手寫批註」！');
      return;
    }
    buildToolbar();
    st.active = !!on;
    if (st.active && S && S.editing && typeof Ed !== 'undefined') Ed.stop();
    if ($a('anBar')) $a('anBar').hidden = !st.active;
    if ($a('btnAnnotate')) $a('btnAnnotate').classList.toggle('on', st.active);
    if ($a('stAnnotBtn')) $a('stAnnotBtn').classList.toggle('on', st.active);
    if ($a('spAnnotBtn')) $a('spAnnotBtn').classList.toggle('on', st.active);
    ensureMainLayer();
    ensureStandLayer();
    ensurePdfLayer();
    if (st.active) {
      syncToolUI();
      if (st.songKey !== currentSongKey()) loadForCurrentSong();
      else redrawAll();
    }
  }

  function toggle() { setActive(!st.active); }

  function onScoreRender() {
    const key = currentSongKey();
    if (key !== st.songKey) {
      loadForCurrentSong();
    } else {
      setTimeout(redrawMainLayer, 30);
    }
  }

  function onStandRender() {
    setTimeout(redrawStandLayer, 30);
  }

  const topBtn = $a('btnAnnotate');
  if (topBtn) topBtn.onclick = toggle;

  return {
    get active() { return st.active; },
    get items() { return st.items; },
    hasItems: () => st.items.length > 0,
    setActive,
    toggle,
    undo,
    redo,
    clearAll,
    onScoreRender,
    onStandRender,
    onPdfRender() { setTimeout(redrawPdfLayer, 30); },
    async setExternalContext(ctx) {
      st.extCtx = ctx || null;
      await loadForCurrentSong();
      ensurePdfLayer();
      redrawPdfLayer();
    },
    async clearExternalContext() {
      st.extCtx = null;
      await loadForCurrentSong();
      redrawAll();
    },
    renderOntoPdfSystemCanvas,
    renderOntoPdfPageCanvas: renderOntoPdfSystemCanvas,
    _test: {
      routePointerInput,
      hitTestItem,
      serializeItems,
      deserializeItems,
      computeBrushWidth,
      PALETTE_12,
      STAMPS
    }
  };
})();
