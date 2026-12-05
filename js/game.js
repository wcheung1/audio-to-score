/* ==================== v30 真·鋼琴瀑布流遊戲模式 (js/game.js) ====================
   沉浸式 60fps 互動鋼琴音遊（完全相容 v29 全部功能）：
   1. 直接遊玩現有樂譜，遊戲內即時切換 Lv1–Lv5 難度、右手／左手／雙手、0.5x–1.5x 速度
   2. 四大輸入源：Web MIDI 電鋼琴（零延遲）、電腦鍵盤（沿用 KeyMap）、觸控螢幕多指撳琴鍵、真鋼琴咪高峰收音
   3. 三大玩法：
      - 傳統音遊（Classic）：PERFECT ±65ms / GOOD ±130ms / MISS，Combo 連擊、火花粒子特效、分數條
      - 競速挑戰（Speedrun）：連擊越高越快，由 1.0x 平滑加速至 1.35x 挑戰極限反應
      - 極限生存（Survival）：5 粒心血條，漏音／連錯扣血、連擊回血、爆笑中文稱號評級
   4. 結算畫面（S/A/B/C/D 評級、Max Combo、準確率、各判定數目）＋ localStorage 按歌名與難度儲存個人最高分排行榜
   5. 零計時器 / 音頻洩漏：Esc 隨時乾淨退出並釋放 rAF、咪高峰串流與所有琴聲
   =================================================================================== */
window.PianoGame = (() => {
  const LB_KEY = 'os.game.leaderboard.v1';
  const SPEED_OPTS = [0.5, 0.6, 0.75, 0.85, 0.9, 1.0, 1.1, 1.25, 1.35, 1.5];
  const MODE_META = {
    classic:  { name: '傳統音遊', icon: '🎹', desc: 'PERFECT ±65ms / GOOD ±130ms / MISS，享受流暢連擊與粒子火花！' },
    speedrun: { name: '競速挑戰', icon: '⚡', desc: '隨住連擊數上升，速度由 1.0x 逐步加速到 1.35x，考驗極限反應！' },
    survival: { name: '極限生存', icon: '❤️', desc: '只有 5 粒心！漏音或連錯扣血、連對 12 粒回血，撐到最後拎爆笑稱號！' }
  };

  const PERFECT_MS = 65;
  const GOOD_MS = 130;
  const MISS_MS = 145;
  const LEAD_IN_SEC = 2.2;
  const LOOKAHEAD_SEC = 2.55; // 瀑布流畫面顯示未來幾秒音符

  const st = {
    open: false,
    phase: 'lobby',          // 'lobby' | 'countdown' | 'playing' | 'paused' | 'result'
    mode: 'classic',         // 'classic' | 'speedrun' | 'survival'
    level: 3,                // 1..5
    hand: 'both',            // 'both' | 'rh' | 'lh'
    baseSpeed: 1.0,          // 0.5 .. 1.5
    curSpeed: 1.0,
    peakSpeed: 1.0,
    lastSpeedBannerStep: 0,
    playSound: true,         // 撳鍵／MIDI 出聲
    guideSound: false,       // 淡聲保留原譜導引音
    showKeyLabels: true,     // 琴鍵顯示電腦鍵盤對應與音名
    octTolerant: false,      // 真琴咪高峰八度寬容

    // 樂譜譜面資料
    songTitle: '未命名',
    bpm: 100,
    totalDuration: 10,
    notes: [],               // 可玩音符：[{id, pitch, hand, t, endT, dur, vel, status, hitAt, judge}]
    accomp: [],              // 伴奏手自動播放音符：[{pitch, t, dur, vel, played}]
    keyLo: 48,
    keyHi: 83,

    // 實時遊戲狀態
    songTime: -LEAD_IN_SEC,
    lastFrameTs: 0,
    rafId: 0,
    countdownTimers: [],

    score: 0,
    combo: 0,
    maxCombo: 0,
    perfect: 0,
    good: 0,
    miss: 0,
    wrong: 0,
    hp: 5,
    maxHp: 5,
    wrongStreak: 0,
    healCounter: 0,
    survived: true,

    // 視覺特效陣列（60fps Canvas）
    particles: [],           // [{x, y, vx, vy, life, maxLife, color, size}]
    rings: [],               // [{x, y, r, maxR, life, maxLife, color}]
    popups: [],              // [{x, y, text, sub, color, life, maxLife, scale}]
    laneFlashes: new Map(),  // pitch -> {color, alpha}
    pressedKeys: new Map(),  // pitch -> {color, until}
    damageFlash: 0,          // 0..1 扣血紅邊閃爍
    healFlash: 0,            // 0..1 回血綠邊閃爍
    comboPulse: 0,           // 0..1 Combo 放大彈跳

    // 琴鍵幾何快取（觸控精準命中用）
    keyRects: [],            // [{pitch, isBlack, x, y, w, h}]
    kbY: 0,
    kbH: 130,
    canvasW: 800,
    canvasH: 600,

    // 多輸入追蹤
    heldKbCodes: new Set(),
    activePointers: new Map(), // pointerId -> pitch
    midiAcc: null,
    midiInputs: [],
    midiBound: new WeakSet(),
    heldMidi: new Set(),

    // 真鋼琴咪高峰收音引擎
    micOn: false,
    micSens: 55,
    micStream: null,
    micCtx: null,
    micAnalyser: null,
    micTimer: 0,
    micFreqBuf: null,
    micTimeBuf: null,
    micPrevE: new Float32Array(128),
    micHold: new Uint8Array(128),
    micCool: new Float64Array(128),

    // HUD 節流快取（避免 60fps 重複寫 DOM）
    hudCache: { score: -1, combo: -1, acc: -1, spd: '', hp: -1, prog: -1 }
  };

  let uiBuilt = false;
  const $g = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const isBlackPitch = p => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
  const noteName = p => (typeof Core !== 'undefined' && (typeof S !== 'undefined' && S) && S.arr) ? Core.noteLabel(p, S.arr.key.fifths) : ('MIDI ' + p);

  /* ==================== 1. 本地排行榜（localStorage 按歌名＋難度） ==================== */
  function loadLeaderboard() {
    try {
      const raw = localStorage.getItem(LB_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveLeaderboard(arr) {
    try {
      localStorage.setItem(LB_KEY, JSON.stringify(arr.slice(0, 200)));
    } catch (e) {}
  }

  function recordScore(entry) {
    const lb = loadLeaderboard();
    const sameBucket = lb.filter(x => x.song === entry.song && x.level === entry.level && x.mode === entry.mode);
    const prevBest = sameBucket.length ? Math.max(...sameBucket.map(x => x.score)) : -1;
    const isNewRecord = entry.score > prevBest && entry.score > 0;
    lb.push(entry);
    lb.sort((a, b) => b.score - a.score || b.ts - a.ts);
    saveLeaderboard(lb);
    return { isNewRecord, prevBest: prevBest >= 0 ? prevBest : 0 };
  }

  function getTopForSong(song, level) {
    const lb = loadLeaderboard();
    return lb
      .filter(x => x.song === song && (level == null || x.level === level))
      .sort((a, b) => b.score - a.score || b.ts - a.ts)
      .slice(0, 6);
  }

  function fmtShortDate(ts) {
    const d = new Date(ts || Date.now());
    const pad = n => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /* ==================== 2. 評級與爆笑稱號生成器 ==================== */
  function computeGradeAndTitle(acc, survived, mode, maxCombo, totalNotes) {
    let grade = 'D';
    if (!survived) {
      grade = acc >= 65 ? 'C' : 'D';
    } else if (acc >= 94 && st.miss <= Math.max(1, Math.floor(totalNotes * 0.02))) {
      grade = 'S';
    } else if (acc >= 85) {
      grade = 'A';
    } else if (acc >= 72) {
      grade = 'B';
    } else if (acc >= 56) {
      grade = 'C';
    } else {
      grade = 'D';
    }

    let funnyTitle = '';
    if (mode === 'survival') {
      if (!survived) {
        funnyTitle = acc >= 60 ? '🚑 差啲入 ICU（差少少頂得住！）' : acc >= 35 ? '💥 節拍殺手（琴鍵請求支援）' : '🥋 再練十年（鋼琴表示好痛）';
      } else if (grade === 'S' && st.hp === st.maxHp) {
        funnyTitle = '👑 巴赫點讚（滿血無傷通關！）';
      } else if (grade === 'S' || grade === 'A') {
        funnyTitle = '🔥 鋼琴戰神（極限生存王者）';
      } else if (st.hp === 1) {
        funnyTitle = '😅 絲血反殺（留返一滴血過關！）';
      } else {
        funnyTitle = '🛡️ 鋼鐵指尖（穩陣頂到尾）';
      }
    } else if (mode === 'speedrun') {
      if (grade === 'S' && st.peakSpeed >= 1.3) funnyTitle = '🚀 鍵盤冒煙（極速 1.35x 封神！）';
      else if (grade === 'S' || grade === 'A') funnyTitle = '⚡ 手速起飛（閃電觸鍵大師）';
      else if (grade === 'B') funnyTitle = '🏎️ 飄移鋼琴手（加速位仲有得衝）';
      else if (grade === 'C') funnyTitle = '🌀 節拍殺手（太快隻手打結）';
      else funnyTitle = '🐢 再練十年（建議先用慢速熱身）';
    } else {
      if (grade === 'S') funnyTitle = st.miss === 0 ? '🏆 巴赫點讚（Full Combo 大師！）' : '✨ 蕭邦附體（神級手感）';
      else if (grade === 'A') funnyTitle = '🎯 人肉節拍器（穩如泰山）';
      else if (grade === 'B') funnyTitle = '🎵 潛力鋼琴家（再練兩次就 A！）';
      else if (grade === 'C') funnyTitle = '💥 節拍殺手（節奏有少少調皮）';
      else funnyTitle = '🥋 再練十年（降速至 0.75x 會順好多）';
    }
    return { grade, funnyTitle };
  }

  /* ==================== 3. 由現有樂譜建立譜面（支援 Lv1–Lv5 切換） ==================== */
  function getArrangementForLevel(lv) {
    if ((typeof S === 'undefined' || !S || !S.arr)) return null;
    if (lv === S.level || S.scratch || !S.raw || !S.an || typeof Core === 'undefined') {
      return S.arr;
    }
    try {
      const o = {
        split: (S.opts && S.opts.split) || 60,
        key: S.opts && S.opts.key,
        pedal: S.pedal || [],
        meter: S.arr.meter || null
      };
      return Core.arrange(S.raw, S.an, lv, o);
    } catch (e) {
      return S.arr;
    }
  }

  function buildChart() {
    const arr = getArrangementForLevel(st.level);
    if (!arr) return false;

    st.songTitle = ((typeof S !== 'undefined' && S) && S.title) || '未命名';
    st.bpm = arr.bpm || 100;
    const spq = 60 / st.bpm;

    let rh = (arr.rh || []).slice();
    let lh = (arr.lh || []).slice();
    if (!rh.length && !lh.length && arr.parts && arr.parts.length) {
      const firstPart = arr.parts.find(p => !p.hidden && !p.drum && p.notes && p.notes.length);
      if (firstPart) rh = firstPart.notes.slice();
    }

    const wantRH = st.hand === 'both' || st.hand === 'rh';
    const wantLH = st.hand === 'both' || st.hand === 'lh';

    const playList = [];
    const accList = [];
    let nid = 1;
    let maxEnd = 0;

    const pushNotes = (list, handTag, isPlayable) => {
      for (const n of list) {
        const t = (n.s / 4) * spq;
        const endT = Math.max(t + 0.12, (n.e / 4) * spq);
        const dur = endT - t;
        if (endT > maxEnd) maxEnd = endT;
        if (isPlayable) {
          playList.push({
            id: nid++,
            pitch: n.pitch,
            hand: handTag,
            t,
            endT,
            dur,
            vel: clamp((n.vel || 78) / 127, 0.25, 1.0),
            status: 'pending', // 'pending' | 'hit' | 'miss'
            judge: null
          });
        } else {
          accList.push({
            pitch: n.pitch,
            t,
            dur: clamp(dur, 0.12, 2.2),
            vel: clamp((n.vel || 65) / 127, 0.2, 0.85),
            played: false
          });
        }
      }
    };

    pushNotes(rh, 'RH', wantRH);
    pushNotes(lh, 'LH', wantLH);

    // 若所選單手完全冇音，自動退回另一隻手避免空場
    if (!playList.length && accList.length) {
      st.hand = 'both';
      if ($g('gmHandSel')) $g('gmHandSel').value = 'both';
      return buildChart();
    }

    playList.sort((a, b) => a.t - b.t || a.pitch - b.pitch);
    accList.sort((a, b) => a.t - b.t || a.pitch - b.pitch);

    st.notes = playList;
    st.accomp = accList;
    st.totalDuration = Math.max(2, maxEnd + 1.2);

    // 計算合適嘅鋼琴鍵盤顯示範圍（對齊完整八度 C..B，兼顧 iPad 觸控寬度）
    const allP = playList.map(n => n.pitch).concat(accList.map(n => n.pitch));
    if (allP.length) {
      let lo = Math.min(...allP);
      let hi = Math.max(...allP);
      lo = Math.max(24, Math.floor((lo - 2) / 12) * 12);
      hi = Math.min(107, Math.ceil((hi + 3) / 12) * 12 - 1);
      while (hi - lo < 35) {
        if (lo > 36) lo -= 12;
        if (hi - lo < 35 && hi < 95) hi += 12;
        if (lo <= 36 && hi >= 95) break;
      }
      st.keyLo = lo;
      st.keyHi = hi;
    } else {
      st.keyLo = 48;
      st.keyHi = 83;
    }

    computeKeyGeometry();
    return playList.length > 0;
  }

  /* ==================== 4. 鍵盤幾何與 HiDPI Canvas 配置 ==================== */
  function sizeCanvas() {
    const canvas = $g('gmCanvas');
    if (!canvas) return;
    const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight - 60 };
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    st.canvasW = w;
    st.canvasH = h;
    st.kbH = clamp(Math.round(h * 0.24), 98, 152);
    st.kbY = h - st.kbH;
    computeKeyGeometry();
  }

  function computeKeyGeometry() {
    const whites = [];
    for (let p = st.keyLo; p <= st.keyHi; p++) {
      if (!isBlackPitch(p)) whites.push(p);
    }
    const nW = Math.max(1, whites.length);
    const kw = st.canvasW / nW;
    const kh = st.kbH;
    const bw = kw * 0.62;
    const bh = kh * 0.62;
    const y0 = st.kbY;

    const rects = [];
    const whiteX = new Map();
    whites.forEach((p, idx) => {
      const x = idx * kw;
      whiteX.set(p, x);
      rects.push({ pitch: p, isBlack: false, x, y: y0, w: kw, h: kh });
    });

    for (let p = st.keyLo; p <= st.keyHi; p++) {
      if (!isBlackPitch(p)) continue;
      const leftW = whiteX.get(p - 1);
      if (leftW == null) continue;
      rects.push({ pitch: p, isBlack: true, x: leftW + kw - bw * 0.5, y: y0, w: bw, h: bh });
    }
    st.keyRects = rects;
  }

  function keyRectOf(pitch) {
    // 優先精確匹配；若超高／超低則夾喺最邊鍵
    for (const r of st.keyRects) if (r.pitch === pitch) return r;
    if (!st.keyRects.length) return null;
    return pitch < st.keyLo ? st.keyRects[0] : st.keyRects[st.keyRects.length - 1];
  }

  function pitchAtCanvasPoint(x, y) {
    if (y < st.kbY - 12) return null;
    // 先檢查黑鍵（疊喺白鍵上面）
    for (const r of st.keyRects) {
      if (r.isBlack && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.pitch;
    }
    for (const r of st.keyRects) {
      if (!r.isBlack && x >= r.x && x <= r.x + r.w && y >= r.y - 12 && y <= r.y + r.h) return r.pitch;
    }
    return null;
  }

  /* ==================== 5. 特效粒子 & 判定回饋 ==================== */
  function spawnHitEffects(pitch, judge, hand) {
    const kr = keyRectOf(pitch);
    if (!kr) return;
    const cx = kr.x + kr.w * 0.5;
    const cy = st.kbY;

    const isPerf = judge === 'PERFECT';
    const isGood = judge === 'GOOD';
    const mainCol = isPerf ? '#fde047' : isGood ? '#34d399' : '#f87171';
    const secCol = hand === 'LH' ? '#a78bfa' : '#22d3ee';

    st.laneFlashes.set(pitch, { color: isPerf ? '#fde047' : isGood ? secCol : '#ef4444', alpha: isPerf ? 0.62 : 0.44 });

    if (isPerf || isGood) {
      st.rings.push({ x: cx, y: cy, r: 6, maxR: isPerf ? 54 : 38, life: 0, maxLife: 0.34, color: mainCol });
      const count = isPerf ? 18 : 10;
      for (let i = 0; i < count; i++) {
        if (st.particles.length >= 180) st.particles.shift();
        const ang = -Math.PI * (0.1 + Math.random() * 0.8);
        const spd = (isPerf ? 120 : 80) + Math.random() * 190;
        st.particles.push({
          x: cx + (Math.random() - 0.5) * kr.w * 0.6,
          y: cy - 2,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 35,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.28,
          color: i % 3 === 0 ? secCol : mainCol,
          size: isPerf ? (2.5 + Math.random() * 3.2) : (2 + Math.random() * 2.2)
        });
      }
    }

    st.popups.push({
      x: clamp(cx, 70, st.canvasW - 70),
      y: cy - 36,
      text: isPerf ? 'PERFECT!' : isGood ? 'GOOD' : 'MISS',
      sub: isPerf ? '+300' : isGood ? '+150' : '',
      color: mainCol,
      life: 0,
      maxLife: 0.68,
      scale: isPerf ? 1.15 : 0.95
    });
  }

  function spawnBannerPopup(text, color) {
    st.popups.push({
      x: st.canvasW * 0.5,
      y: st.kbY * 0.36,
      text,
      sub: '',
      color: color || '#fde047',
      life: 0,
      maxLife: 1.15,
      scale: 1.35
    });
  }

  /* ==================== 6. 核心輸入判定（MIDI / 鍵盤 / 觸控 / 咪高峰） ==================== */
  function pitchMatches(played, target) {
    if (played === target) return true;
    if (st.octTolerant && (played % 12 === target % 12)) return true;
    return false;
  }

  function onNoteInput(pitch, velocity, isDown, source) {
    if (!st.open) return;

    const canPlayKeySnd = st.playSound && source !== 'mic'
      && !(window.MidiSoundPref && MidiSoundPref.muteComputerMidi)
      && (source !== 'midi' || !window.MidiSoundPref || MidiSoundPref.midiEcho);
    if (!isDown) {
      st.pressedKeys.delete(pitch);
      if (source !== 'mic' && typeof Live !== 'undefined') Live.off(pitch);
      return;
    }

    // 發聲（接駁電鋼琴 MIDI 時自動跟隨全域 MIDI 回音／靜音設定，絕唔疊聲）
    if (canPlayKeySnd && typeof Live !== 'undefined') {
      Live.ready().then(() => Live.on(pitch, clamp(velocity || 0.82, 0.2, 1.0)));
    }

    if (st.phase !== 'playing') {
      st.pressedKeys.set(pitch, { color: '#38bdf8', until: performance.now() + 260 });
      return;
    }

    // 計算有效判定視窗（毫秒換算成目前歌曲時間）
    const curSpd = Math.max(0.4, st.curSpeed);
    const perfWinSong = (PERFECT_MS / 1000) * curSpd;
    const goodWinSong = (GOOD_MS / 1000) * curSpd;
    const searchWinSong = (MISS_MS / 1000) * curSpd;

    let best = null, bestAbs = Infinity;
    for (const n of st.notes) {
      if (n.status !== 'pending') continue;
      if (n.t < st.songTime - searchWinSong) continue;
      if (n.t > st.songTime + searchWinSong) break;
      if (!pitchMatches(pitch, n.pitch)) continue;
      const absDiff = Math.abs(n.t - st.songTime);
      if (absDiff < bestAbs) {
        best = n;
        bestAbs = absDiff;
      }
    }

    if (best) {
      const dtMs = (bestAbs / curSpd) * 1000;
      const judge = dtMs <= PERFECT_MS ? 'PERFECT' : (dtMs <= GOOD_MS ? 'GOOD' : 'GOOD');
      best.status = 'hit';
      best.judge = judge;

      st.combo++;
      if (st.combo > st.maxCombo) st.maxCombo = st.combo;
      st.comboPulse = 1.0;
      st.wrongStreak = 0;

      const mult = 1 + Math.min(2.0, Math.floor(st.combo / 10) * 0.15);
      if (judge === 'PERFECT') {
        st.perfect++;
        st.score += Math.round(300 * mult);
      } else {
        st.good++;
        st.score += Math.round(150 * mult);
      }

      st.pressedKeys.set(best.pitch, { color: judge === 'PERFECT' ? '#fde047' : '#34d399', until: performance.now() + 260 });
      if (pitch !== best.pitch) st.pressedKeys.set(pitch, { color: '#34d399', until: performance.now() + 240 });
      spawnHitEffects(best.pitch, judge, best.hand);

      // 競速挑戰：隨連擊平滑加速 1.0x -> 1.35x
      if (st.mode === 'speedrun') {
        const targetSpd = clamp(1.0 + Math.floor(st.combo / 5) * 0.035, 1.0, 1.35);
        if (targetSpd > st.curSpeed + 0.001) {
          st.curSpeed = Math.round(targetSpd * 1000) / 1000;
          if (st.curSpeed > st.peakSpeed) st.peakSpeed = st.curSpeed;
          const step5 = Math.floor((st.curSpeed - 1.0) / 0.05 + 1e-4);
          if (step5 > st.lastSpeedBannerStep && st.curSpeed >= 1.05) {
            st.lastSpeedBannerStep = step5;
            spawnBannerPopup(`⚡ 競速加速 ${st.curSpeed.toFixed(2)}x！`, '#c084fc');
          }
        }
      }

      // 極限生存：連對 12 粒回 +1 心
      if (st.mode === 'survival' && st.hp < st.maxHp) {
        st.healCounter++;
        if (st.healCounter >= 12) {
          st.healCounter = 0;
          st.hp = Math.min(st.maxHp, st.hp + 1);
          st.healFlash = 0.85;
          spawnBannerPopup('💚 連擊回血 +1 ❤️', '#34d399');
        }
      }

      syncHud(false);
      return;
    }

    // 錯鍵（附近冇對應目標音）
    st.wrong++;
    st.pressedKeys.set(pitch, { color: '#ef4444', until: performance.now() + 300 });
    st.laneFlashes.set(pitch, { color: '#ef4444', alpha: 0.36 });

    if (st.mode === 'survival') {
      st.wrongStreak++;
      st.healCounter = 0;
      if (st.wrongStreak >= 2) {
        st.wrongStreak = 0;
        applySurvivalDamage('連錯扣血 -1 ❤️');
      }
    }
    syncHud(false);
  }

  function applySurvivalDamage(reasonText) {
    if (st.mode !== 'survival' || st.phase !== 'playing') return;
    st.hp = Math.max(0, st.hp - 1);
    st.damageFlash = 0.95;
    st.healCounter = 0;
    if (reasonText) spawnBannerPopup(`💔 ${reasonText}`, '#f87171');
    syncHud(false);
    if (st.hp <= 0) {
      st.survived = false;
      finishGame(true);
    }
  }

  /* ==================== 7. 60fps 主迴圈與 Canvas 繪製 ==================== */
  function startLoop() {
    stopLoop();
    st.lastFrameTs = performance.now();
    const step = now => {
      st.rafId = requestAnimationFrame(step);
      const dt = clamp((now - st.lastFrameTs) / 1000, 0.001, 0.05);
      st.lastFrameTs = now;
      updateSimulation(dt, now);
      renderCanvas(now);
    };
    st.rafId = requestAnimationFrame(step);
  }

  function stopLoop() {
    if (st.rafId) {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    }
  }

  function updateSimulation(dt, now) {
    // 清理過期亮鍵
    for (const [p, o] of st.pressedKeys.entries()) {
      if (o.until && now > o.until && !st.heldMidi.has(p)) st.pressedKeys.delete(p);
    }

    // 淡出閃光、粒子、波紋、浮動文字
    if (st.damageFlash > 0) st.damageFlash = Math.max(0, st.damageFlash - dt * 2.2);
    if (st.healFlash > 0) st.healFlash = Math.max(0, st.healFlash - dt * 1.9);
    if (st.comboPulse > 0) st.comboPulse = Math.max(0, st.comboPulse - dt * 4.5);

    for (const [p, f] of st.laneFlashes.entries()) {
      f.alpha -= dt * 2.4;
      if (f.alpha <= 0.01) st.laneFlashes.delete(p);
    }
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const pt = st.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) { st.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 420 * dt; // 重力弧線火花
    }
    for (let i = st.rings.length - 1; i >= 0; i--) {
      const rg = st.rings[i];
      rg.life += dt;
      if (rg.life >= rg.maxLife) { st.rings.splice(i, 1); continue; }
      rg.r = 6 + (rg.maxR - 6) * (rg.life / rg.maxLife);
    }
    for (let i = st.popups.length - 1; i >= 0; i--) {
      const pp = st.popups[i];
      pp.life += dt;
      if (pp.life >= pp.maxLife) { st.popups.splice(i, 1); continue; }
      pp.y -= 36 * dt;
    }

    if (st.phase !== 'playing') return;

    // 推進音樂時間（支援競速挑戰無縫平滑變速）
    st.songTime += dt * st.curSpeed;

    // 觸發伴奏手自動播放（及可選導引音）
    if (typeof sampler !== 'undefined' && sampler) {
      for (const a of st.accomp) {
        if (!a.played && a.t <= st.songTime) {
          a.played = true;
          try {
            const dur = clamp(a.dur / Math.max(0.5, st.curSpeed), 0.12, 2.0);
            sampler.triggerAttackRelease(Tone.Frequency(a.pitch, 'midi').toNote(), dur, undefined, a.vel * 0.78);
          } catch (e) {}
        }
      }
      if (st.guideSound) {
        for (const n of st.notes) {
          if (!n._guided && n.t <= st.songTime) {
            n._guided = true;
            try {
              const dur = clamp(n.dur / Math.max(0.5, st.curSpeed), 0.1, 1.4);
              sampler.triggerAttackRelease(Tone.Frequency(n.pitch, 'midi').toNote(), dur, undefined, n.vel * 0.22);
            } catch (e) {}
          }
        }
      }
    }

    // MISS 偵測
    const missCutSong = st.songTime - (MISS_MS / 1000) * Math.max(0.4, st.curSpeed);
    let missedAny = false;
    for (const n of st.notes) {
      if (n.status !== 'pending') continue;
      if (n.t < missCutSong) {
        n.status = 'miss';
        n.judge = 'MISS';
        st.miss++;
        st.combo = 0;
        st.healCounter = 0;
        missedAny = true;
        spawnHitEffects(n.pitch, 'MISS', n.hand);

        if (st.mode === 'speedrun' && st.curSpeed > 1.0) {
          st.curSpeed = Math.max(1.0, Math.round((st.curSpeed - 0.05) * 100) / 100);
          st.lastSpeedBannerStep = Math.floor((st.curSpeed - 1.0) / 0.05 + 1e-4);
        }
        if (st.mode === 'survival') {
          applySurvivalDamage('');
          if (st.phase !== 'playing') return;
        }
      } else {
        break;
      }
    }
    if (missedAny) syncHud(false);

    // 進度條更新
    const progPct = clamp(Math.round(((st.songTime + LEAD_IN_SEC) / (st.totalDuration + LEAD_IN_SEC)) * 100), 0, 100);
    if (progPct !== st.hudCache.prog) {
      st.hudCache.prog = progPct;
      if ($g('gmHudProgressFill')) $g('gmHudProgressFill').style.width = progPct + '%';
    }

    // 檢查歌曲是否完結
    if (st.songTime >= st.totalDuration) {
      st.survived = true;
      finishGame(false);
    }
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function renderCanvas(now) {
    const canvas = $g('gmCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = canvas.width / Math.max(1, st.canvasW);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = st.canvasW, H = st.canvasH, kbY = st.kbY, kbH = st.kbH;
    ctx.clearRect(0, 0, W, H);

    // 1. 舞台背景與垂直八度格線
    const bgGrad = ctx.createLinearGradient(0, 0, 0, kbY);
    bgGrad.addColorStop(0, '#050811');
    bgGrad.addColorStop(0.7, '#0b1224');
    bgGrad.addColorStop(1, '#111d38');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, kbY);

    for (const kr of st.keyRects) {
      if (!kr.isBlack) {
        const isC = kr.pitch % 12 === 0;
        ctx.strokeStyle = isC ? 'rgba(56,189,248,0.19)' : 'rgba(148,163,184,0.05)';
        ctx.lineWidth = isC ? 1.2 : 1;
        ctx.beginPath();
        ctx.moveTo(kr.x, 0);
        ctx.lineTo(kr.x, kbY);
        ctx.stroke();
      }
      // 擊中光束柱（Lane Beam）
      const lf = st.laneFlashes.get(kr.pitch);
      if (lf) {
        const beam = ctx.createLinearGradient(0, kbY - 240, 0, kbY);
        beam.addColorStop(0, 'rgba(0,0,0,0)');
        beam.addColorStop(1, lf.color);
        ctx.save();
        ctx.globalAlpha = lf.alpha * 0.42;
        ctx.fillStyle = beam;
        ctx.fillRect(kr.x, kbY - 240, kr.w, 240);
        ctx.restore();
      }
    }

    // 水平拍線（隨曲速平滑下落）
    const spq = 60 / (st.bpm || 100);
    const visSec = LOOKAHEAD_SEC * Math.max(0.65, st.curSpeed);
    const pxPerSec = kbY / visSec;
    const firstBeat = Math.floor(Math.max(0, st.songTime) / spq);
    const lastBeat = Math.ceil((st.songTime + visSec) / spq);
    for (let b = firstBeat; b <= lastBeat; b++) {
      const bt = b * spq;
      const y = kbY - (bt - st.songTime) * pxPerSec;
      if (y < 0 || y > kbY) continue;
      const isBar = b % 4 === 0;
      ctx.strokeStyle = isBar ? 'rgba(148,163,184,0.18)' : 'rgba(148,163,184,0.06)';
      ctx.lineWidth = isBar ? 1.2 : 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // 2. 背景中央大字 Combo 顯示
    if (st.combo >= 3 && st.phase === 'playing') {
      ctx.save();
      const sc = 1 + st.comboPulse * 0.22;
      ctx.translate(W * 0.5, kbY * 0.34);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 62px -apple-system,BlinkMacSystemFont,sans-serif';
      ctx.fillStyle = st.combo >= 30 ? 'rgba(250,204,21,0.34)' : 'rgba(56,189,248,0.28)';
      ctx.fillText(String(st.combo), 0, 0);
      ctx.font = '800 15px -apple-system,BlinkMacSystemFont,sans-serif';
      ctx.fillStyle = 'rgba(226,232,240,0.38)';
      ctx.fillText('COMBO', 0, 38);
      ctx.restore();
    }

    // 3. 伴奏手（暗色半透明背景塊，唔會同要彈嘅手撈亂）
    for (const a of st.accomp) {
      if (a.t + a.dur < st.songTime - 0.1 || a.t > st.songTime + visSec) continue;
      const kr = keyRectOf(a.pitch);
      if (!kr) continue;
      const yBot = kbY - (a.t - st.songTime) * pxPerSec;
      const yTop = kbY - (a.t + a.dur - st.songTime) * pxPerSec;
      const bh = Math.max(8, yBot - yTop);
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#94a3b8';
      roundRectPath(ctx, kr.x + 2, yTop, Math.max(4, kr.w - 4), bh, 5);
      ctx.fill();
      ctx.restore();
    }

    // 4. 瀑布流主音符塊（發光漸層圓角方塊）
    const incomingHighlight = new Map(); // pitch -> color（落到判定線附近高亮琴鍵提示）
    for (const n of st.notes) {
      if (n.endT < st.songTime - 0.22) continue;
      if (n.t > st.songTime + visSec) break;
      const kr = keyRectOf(n.pitch);
      if (!kr) continue;

      const yBot = kbY - (n.t - st.songTime) * pxPerSec;
      const yTop = kbY - (n.endT - st.songTime) * pxPerSec;
      const hBlock = Math.max(12, yBot - yTop);
      const pad = kr.isBlack ? 1.5 : 2.2;
      const bx = kr.x + pad;
      const bw = Math.max(5, kr.w - pad * 2);

      // 即將落到判定線（0.18s 內）提示琴鍵
      if (n.status === 'pending' && n.t - st.songTime <= 0.18 && n.t - st.songTime >= -0.08) {
        incomingHighlight.set(n.pitch, n.hand === 'LH' ? '#a78bfa' : '#22d3ee');
      }

      ctx.save();
      if (n.status === 'hit') {
        ctx.globalAlpha = 0.26;
      } else if (n.status === 'miss') {
        ctx.globalAlpha = 0.32;
      }

      const grad = ctx.createLinearGradient(bx, yTop, bx, yBot);
      if (n.status === 'miss') {
        grad.addColorStop(0, '#991b1b');
        grad.addColorStop(1, '#ef4444');
      } else if (n.hand === 'LH') {
        grad.addColorStop(0, kr.isBlack ? '#7c3aed' : '#6366f1');
        grad.addColorStop(1, kr.isBlack ? '#a78bfa' : '#60a5fa');
      } else {
        grad.addColorStop(0, kr.isBlack ? '#0284c7' : '#0891b2');
        grad.addColorStop(1, kr.isBlack ? '#38bdf8' : '#34d399');
      }

      roundRectPath(ctx, bx, yTop, bw, hBlock, 6);
      ctx.fillStyle = grad;
      ctx.fill();

      // 底部高光邊（更容易睇清起音判定點）
      if (n.status === 'pending') {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.fillRect(bx + 2, yBot - 3.5, Math.max(2, bw - 4), 2.5);
      }

      // 夠闊嘅音符塊印上音名
      if (bw >= 18 && hBlock >= 18 && n.status === 'pending') {
        ctx.fillStyle = '#04121d';
        ctx.font = '800 11px -apple-system,BlinkMacSystemFont,sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(noteName(n.pitch).replace(/\d+$/, ''), bx + bw * 0.5, yBot - 5);
      }
      ctx.restore();
    }

    // 5. 發光判定線（Glowing Judgement Line）
    ctx.save();
    const jGrad = ctx.createLinearGradient(0, kbY - 8, 0, kbY + 3);
    jGrad.addColorStop(0, 'rgba(56,189,248,0)');
    jGrad.addColorStop(0.65, st.mode === 'speedrun' && st.curSpeed >= 1.15 ? 'rgba(192,132,252,0.85)' : 'rgba(56,189,248,0.88)');
    jGrad.addColorStop(1, '#ffffff');
    ctx.fillStyle = jGrad;
    ctx.fillRect(0, kbY - 6, W, 7);
    ctx.restore();

    // 6. 波紋與粒子火花
    for (const rg of st.rings) {
      const a = 1 - rg.life / rg.maxLife;
      ctx.save();
      ctx.globalAlpha = a * 0.8;
      ctx.strokeStyle = rg.color;
      ctx.lineWidth = 2.6 * a;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    for (const pt of st.particles) {
      const a = 1 - pt.life / pt.maxLife;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 7. 互動鋼琴琴鍵（白鍵 -> 黑鍵）
    const kbLabels = (st.showKeyLabels && typeof KeyMap !== 'undefined') ? KeyMap.labels() : new Map();

    // 白鍵
    for (const kr of st.keyRects) {
      if (kr.isBlack) continue;
      const pressed = st.pressedKeys.get(kr.pitch);
      const inc = incomingHighlight.get(kr.pitch);
      const g = ctx.createLinearGradient(0, kr.y, 0, kr.y + kr.h);
      if (pressed) {
        g.addColorStop(0, pressed.color);
        g.addColorStop(1, '#e2e8f0');
      } else if (inc) {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.72, '#e0f2fe');
        g.addColorStop(1, inc);
      } else {
        g.addColorStop(0, '#f8fafc');
        g.addColorStop(0.88, '#e2e8f0');
        g.addColorStop(1, '#cbd5e1');
      }
      ctx.fillStyle = g;
      ctx.fillRect(kr.x + 0.5, kr.y, kr.w - 1, kr.h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(kr.x + 0.5, kr.y, kr.w - 1, kr.h);

      // C 音標記與電腦鍵盤標籤
      if (kr.w >= 14) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        if (kr.pitch % 12 === 0) {
          ctx.fillStyle = '#0284c7';
          ctx.font = '800 11px -apple-system,BlinkMacSystemFont,sans-serif';
          ctx.fillText('C' + (Math.floor(kr.pitch / 12) - 1), kr.x + kr.w * 0.5, kr.y + kr.h - 5);
        } else if (st.showKeyLabels && kr.w >= 20) {
          ctx.fillStyle = '#64748b';
          ctx.font = '600 10px -apple-system,BlinkMacSystemFont,sans-serif';
          ctx.fillText(noteName(kr.pitch).replace(/\d+$/, ''), kr.x + kr.w * 0.5, kr.y + kr.h - 5);
        }
        const kLab = kbLabels.get(kr.pitch);
        if (kLab && kr.w >= 16) {
          ctx.fillStyle = '#0f172a';
          ctx.font = '700 10px ui-monospace,Menlo,monospace';
          ctx.fillText(kLab.split(' ')[0], kr.x + kr.w * 0.5, kr.y + kr.h - 20);
        }
      }
    }

    // 黑鍵
    for (const kr of st.keyRects) {
      if (!kr.isBlack) continue;
      const pressed = st.pressedKeys.get(kr.pitch);
      const inc = incomingHighlight.get(kr.pitch);
      const g = ctx.createLinearGradient(0, kr.y, 0, kr.y + kr.h);
      if (pressed) {
        g.addColorStop(0, '#0f172a');
        g.addColorStop(1, pressed.color);
      } else if (inc) {
        g.addColorStop(0, '#1e293b');
        g.addColorStop(1, inc);
      } else {
        g.addColorStop(0, '#1e293b');
        g.addColorStop(0.85, '#090d16');
        g.addColorStop(1, '#334155');
      }
      roundRectPath(ctx, kr.x, kr.y, kr.w, kr.h, 3);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1;
      ctx.stroke();

      const kLab = kbLabels.get(kr.pitch);
      if (kLab && kr.w >= 13) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = '#bae6fd';
        ctx.font = '700 9.5px ui-monospace,Menlo,monospace';
        ctx.fillText(kLab.split(' ')[0], kr.x + kr.w * 0.5, kr.y + kr.h - 6);
      }
    }

    // 8. 浮動判定文字
    for (const pp of st.popups) {
      const a = 1 - Math.pow(pp.life / pp.maxLife, 1.5);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(20 * pp.scale)}px -apple-system,BlinkMacSystemFont,sans-serif`;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.lineWidth = 4;
      ctx.strokeText(pp.text, pp.x, pp.y);
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
      if (pp.sub) {
        ctx.font = '700 12px -apple-system,BlinkMacSystemFont,sans-serif';
        ctx.fillStyle = '#e2e8f0';
        ctx.fillText(pp.sub, pp.x, pp.y + 18);
      }
      ctx.restore();
    }

    // 9. 扣血／回血螢幕邊框閃爍
    if (st.damageFlash > 0.01) {
      ctx.save();
      ctx.strokeStyle = `rgba(239,68,68,${(st.damageFlash * 0.65).toFixed(3)})`;
      ctx.lineWidth = 18;
      ctx.strokeRect(0, 0, W, H);
      ctx.restore();
    }
    if (st.healFlash > 0.01) {
      ctx.save();
      ctx.strokeStyle = `rgba(52,211,153,${(st.healFlash * 0.55).toFixed(3)})`;
      ctx.lineWidth = 14;
      ctx.strokeRect(0, 0, W, H);
      ctx.restore();
    }
  }

  /* ==================== 8. HUD 同步 & 遊戲流程控制 ==================== */
  function calcAccuracy() {
    const judged = st.perfect + st.good + st.miss;
    if (!judged) return 100;
    return clamp(Math.round(((st.perfect + st.good * 0.72) / judged) * 100), 0, 100);
  }

  function syncHud(force) {
    const acc = calcAccuracy();
    const spdStr = st.curSpeed.toFixed(2).replace(/\.00$/, '.0') + 'x';
    if (force || st.score !== st.hudCache.score) {
      st.hudCache.score = st.score;
      if ($g('gmHudScore')) $g('gmHudScore').textContent = st.score.toLocaleString();
    }
    if (force || st.combo !== st.hudCache.combo) {
      st.hudCache.combo = st.combo;
      if ($g('gmHudCombo')) $g('gmHudCombo').textContent = String(st.combo);
    }
    if (force || acc !== st.hudCache.acc) {
      st.hudCache.acc = acc;
      if ($g('gmHudAcc')) $g('gmHudAcc').textContent = acc + '%';
    }
    if (force || spdStr !== st.hudCache.spd) {
      st.hudCache.spd = spdStr;
      if ($g('gmHudSpeed')) $g('gmHudSpeed').textContent = spdStr;
    }
    if ($g('gmHudHearts')) {
      $g('gmHudHearts').hidden = st.mode !== 'survival';
      if (force || st.hp !== st.hudCache.hp) {
        st.hudCache.hp = st.hp;
        let html = '';
        for (let i = 0; i < st.maxHp; i++) {
          html += i < st.hp ? '<span>❤️</span>' : '<span class="lost">❤️</span>';
        }
        $g('gmHudHearts').innerHTML = html;
      }
    }
  }

  function clearCountdown() {
    for (const tid of st.countdownTimers) clearTimeout(tid);
    st.countdownTimers = [];
    if ($g('gmCountdown')) $g('gmCountdown').hidden = true;
  }

  function resetRunState() {
    st.songTime = -LEAD_IN_SEC;
    st.curSpeed = st.mode === 'speedrun' ? 1.0 : st.baseSpeed;
    st.peakSpeed = st.curSpeed;
    st.lastSpeedBannerStep = 0;
    st.score = 0;
    st.combo = 0;
    st.maxCombo = 0;
    st.perfect = 0;
    st.good = 0;
    st.miss = 0;
    st.wrong = 0;
    st.hp = st.maxHp;
    st.wrongStreak = 0;
    st.healCounter = 0;
    st.survived = true;
    st.particles = [];
    st.rings = [];
    st.popups = [];
    st.laneFlashes.clear();
    st.pressedKeys.clear();
    st.damageFlash = 0;
    st.healFlash = 0;
    st.hudCache = { score: -1, combo: -1, acc: -1, spd: '', hp: -1, prog: -1 };
    for (const n of st.notes) { n.status = 'pending'; n.judge = null; n._guided = false; }
    for (const a of st.accomp) { a.played = false; }
    if ($g('gmHudProgressFill')) $g('gmHudProgressFill').style.width = '0%';
    syncHud(true);
  }

  async function startGame() {
    if (!buildChart()) {
      alert('目前樂譜搵唔到音符，請先匯入樂譜或撳「示範」！');
      return;
    }
    if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
    if (typeof ensureSampler === 'function') await ensureSampler();

    clearCountdown();
    resetRunState();

    if ($g('gmLobby')) $g('gmLobby').hidden = true;
    if ($g('gmResult')) $g('gmResult').hidden = true;
    if ($g('gmPauseModal')) $g('gmPauseModal').hidden = true;
    if ($g('gmSongName')) $g('gmSongName').textContent = `${MODE_META[st.mode].icon} ${st.songTitle} (Lv${st.level})`;

    sizeCanvas();
    st.phase = 'countdown';
    startLoop();

    const cdEl = $g('gmCountdown');
    const labels = [
      { t: '3', sub: `${MODE_META[st.mode].name} · Lv${st.level} · ${st.curSpeed}x` },
      { t: '2', sub: '準備就緒…' },
      { t: '1', sub: '睇實發光判定線！' },
      { t: 'GO!', sub: '' }
    ];
    labels.forEach((item, idx) => {
      const tid = setTimeout(() => {
        if (!st.open || st.phase !== 'countdown') return;
        if (cdEl) {
          cdEl.hidden = false;
          cdEl.innerHTML = `<div>${esc(item.t)}${item.sub ? `<small>${esc(item.sub)}</small>` : ''}</div>`;
        }
        if (idx === 3) {
          st.phase = 'playing';
          st.lastFrameTs = performance.now();
          const hideTid = setTimeout(() => { if (cdEl) cdEl.hidden = true; }, 420);
          st.countdownTimers.push(hideTid);
        }
      }, idx * 650);
      st.countdownTimers.push(tid);
    });
  }

  function pauseGame() {
    if (st.phase !== 'playing' && st.phase !== 'countdown') return;
    clearCountdown();
    st.phase = 'paused';
    if (typeof Live !== 'undefined') Live.allOff();
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}
    if ($g('gmPauseModal')) $g('gmPauseModal').hidden = false;
  }

  function resumeGame() {
    if (st.phase !== 'paused') return;
    if ($g('gmPauseModal')) $g('gmPauseModal').hidden = true;
    st.phase = 'playing';
    st.lastFrameTs = performance.now();
  }

  function openLobby() {
    clearCountdown();
    st.phase = 'lobby';
    if (typeof Live !== 'undefined') Live.allOff();
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}
    if ($g('gmPauseModal')) $g('gmPauseModal').hidden = true;
    if ($g('gmResult')) $g('gmResult').hidden = true;
    if ($g('gmLobby')) $g('gmLobby').hidden = false;
    syncLobbyUI();
  }

  function finishGame(isSurvivalKO) {
    clearCountdown();
    st.phase = 'result';
    if (typeof Live !== 'undefined') Live.allOff();
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}

    const acc = calcAccuracy();
    const { grade, funnyTitle } = computeGradeAndTitle(acc, !isSurvivalKO, st.mode, st.maxCombo, st.notes.length);

    const rec = {
      song: st.songTitle,
      level: st.level,
      mode: st.mode,
      hand: st.hand,
      score: st.score,
      acc,
      maxCombo: st.maxCombo,
      grade,
      title: funnyTitle,
      ts: Date.now()
    };
    const { isNewRecord } = recordScore(rec);

    // 填充結算畫面
    const gEl = $g('gmResGrade');
    if (gEl) {
      gEl.textContent = grade;
      gEl.className = 'gm-grade-circle g-' + grade;
    }
    if ($g('gmResTitle')) $g('gmResTitle').textContent = funnyTitle;
    if ($g('gmResNewRec')) $g('gmResNewRec').hidden = !isNewRecord;
    if ($g('gmResScore')) $g('gmResScore').textContent = st.score.toLocaleString();
    if ($g('gmResAcc')) $g('gmResAcc').textContent = acc + '%';
    if ($g('gmResCombo')) $g('gmResCombo').textContent = String(st.maxCombo);
    if ($g('gmResPerf')) $g('gmResPerf').textContent = String(st.perfect);
    if ($g('gmResGood')) $g('gmResGood').textContent = String(st.good);
    if ($g('gmResMiss')) $g('gmResMiss').textContent = String(st.miss);
    if ($g('gmResWrong')) $g('gmResWrong').textContent = String(st.wrong);
    if ($g('gmResExtra')) {
      if (st.mode === 'speedrun') $g('gmResExtra').textContent = `最高 ${st.peakSpeed.toFixed(2)}x`;
      else if (st.mode === 'survival') $g('gmResExtra').textContent = isSurvivalKO ? '💀 血量歸零' : `剩餘 ${st.hp}/${st.maxHp} ❤️`;
      else $g('gmResExtra').textContent = `Lv${st.level} · ${st.baseSpeed}x`;
    }

    renderLeaderboardList($g('gmResLbList'), st.songTitle, st.level);
    if ($g('gmResult')) $g('gmResult').hidden = false;
  }

  function renderLeaderboardList(host, song, level) {
    if (!host) return;
    const rows = getTopForSong(song, level);
    if (!rows.length) {
      host.innerHTML = `<div style="font-size:12px;color:#94a3b8;padding:4px 2px">暫未有《${esc(song)}》Lv${level} 紀錄，快啲創下第一個最高分！</div>`;
      return;
    }
    host.innerHTML = rows.map((r, i) => `
      <div class="gm-lb-item">
        <span class="gm-lb-rank">#${i + 1}</span>
        <span>${esc((MODE_META[r.mode] || MODE_META.classic).icon)} ${esc((MODE_META[r.mode] || MODE_META.classic).name)} · ${esc(fmtShortDate(r.ts))}</span>
        <span class="gm-lb-sc">${r.score.toLocaleString()}</span>
        <span style="color:#34d399;font-weight:700">${r.acc}%</span>
        <span style="color:#fde047;font-weight:800">${esc(r.grade)}</span>
      </div>
    `).join('');
  }

  /* ==================== 9. Web MIDI & 真鋼琴咪高峰收音 ==================== */
  function initMIDI() {
    const badge = $g('gmMidiStat');
    if (!navigator.requestMIDIAccess) {
      if (badge) { badge.textContent = '🎹 MIDI：不支援（可用鍵盤 / 觸控 / 咪）'; badge.className = 'gm-badge'; }
      return;
    }
    if (st.midiAcc) { refreshMidi(); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.midiAcc = acc;
      acc.addEventListener('statechange', refreshMidi);
      refreshMidi();
    }).catch(() => {
      if (badge) { badge.textContent = '🎹 MIDI：未授權'; badge.className = 'gm-badge'; }
    });
  }

  function refreshMidi() {
    if (!st.midiAcc) return;
    const names = [];
    st.midiAcc.inputs.forEach(inp => {
      names.push(inp.name || 'MIDI 鍵盤');
      if (!st.midiBound.has(inp)) {
        st.midiBound.add(inp);
        inp.addEventListener('midimessage', handleMidiMsg);
      }
    });
    st.midiInputs = names;
    const badge = $g('gmMidiStat');
    if (!badge) return;
    if (names.length) {
      badge.textContent = '🎹 MIDI 已連接：' + names[0];
      badge.className = 'gm-badge ok';
    } else {
      badge.textContent = '🎹 MIDI：未接駁（可用電腦鍵盤 / 觸控 / 咪）';
      badge.className = 'gm-badge';
    }
  }

  function handleMidiMsg(ev) {
    if (!st.open) return;
    const d = ev.data;
    if (!d || d.length < 2) return;
    const status = d[0] & 0xf0;
    const pitch = d[1];
    const vel = d.length > 2 ? d[2] : 0;
    if (status === 0x90 && vel > 0) {
      st.heldMidi.add(pitch);
      onNoteInput(pitch, vel / 127, true, 'midi');
    } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
      st.heldMidi.delete(pitch);
      onNoteInput(pitch, 0, false, 'midi');
    }
  }

  async function startMic() {
    const btn = $g('gmMicBtn');
    if (window.MicHelper && !MicHelper.isSupported()) {
      alert(MicHelper.unsupportedReason('鋼琴遊戲真琴收音'));
      return;
    }
    try {
      if (btn) btn.textContent = '🎙 開咪中…';
      const mh = await window.MicHelper.acquire({
        owner: 'game',
        feature: '鋼琴遊戲真琴收音',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopMic
      });
      const stream = mh.stream;
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const src = chain ? chain.source : ctx.createMediaStreamSource(stream);
      const feed = chain ? chain.output : src;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0.22;
      feed.connect(analyser);
      mh.connectSilentSink(analyser);

      st.micHandle = mh;
      st.micChain = chain;
      st.micNoiseTracker = window.MicHelper ? MicHelper.createNoiseTracker() : null;
      st.micSource = src;
      st.micStream = stream;
      st.micCtx = ctx;
      st.micAnalyser = analyser;
      st.micFreqBuf = new Float32Array(analyser.frequencyBinCount);
      st.micTimeBuf = new Float32Array(analyser.fftSize);
      st.micPrevE.fill(0);
      st.micHold.fill(0);
      st.micCool.fill(0);
      st.micOn = true;

      if (btn) { btn.textContent = '🎙 真琴收音：開'; btn.classList.add('on'); }
      if ($g('gmOctTolChk') && !st.octTolerant) {
        st.octTolerant = true;
        $g('gmOctTolChk').checked = true;
      }
      if (st.micTimer) clearInterval(st.micTimer);
      st.micTimer = setInterval(micTick, 36);
    } catch (err) {
      stopMic();
      alert(window.MicHelper ? MicHelper.formatError(err, '鋼琴遊戲真琴收音') : ('開唔到咪高峰：' + (err.message || err)));
    }
  }

  function stopMic() {
    st.micOn = false;
    if (st.micTimer) { clearInterval(st.micTimer); st.micTimer = 0; }
    if (st.micSource) { try { st.micSource.disconnect(); } catch (e) {} st.micSource = null; }
    if (st.micHandle) {
      try { st.micHandle.release(); } catch (e) {}
      st.micHandle = null;
      st.micStream = null;
      st.micCtx = null;
    } else {
      if (st.micStream) {
        try { st.micStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        st.micStream = null;
      }
      if (st.micCtx) {
        try { st.micCtx.close(); } catch (e) {}
        st.micCtx = null;
      }
    }
    st.micAnalyser = null;
    if ($g('gmMicBtn')) { $g('gmMicBtn').textContent = '🎙 真琴收音：關'; $g('gmMicBtn').classList.remove('on'); }
    if ($g('gmMicLvl')) $g('gmMicLvl').style.width = '0%';
  }

  function micTick() {
    if (!st.micOn || !st.micAnalyser || !st.micCtx || !st.open) return;
    if (st.micCtx.state === 'suspended') { try { st.micCtx.resume().catch(() => {}); } catch (e) {} }
    const an = st.micAnalyser;
    const sr = st.micCtx.sampleRate;
    const binHz = sr / an.fftSize;
    an.getFloatTimeDomainData(st.micTimeBuf);
    an.getFloatFrequencyData(st.micFreqBuf);

    let sumSq = 0;
    const tb = st.micTimeBuf;
    for (let i = 0; i < tb.length; i += 4) sumSq += tb[i] * tb[i];
    const rms = Math.sqrt(sumSq / (tb.length / 4));
    const lvlPct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : clamp(Math.round(Math.pow(rms * 14, 0.65) * 100), 0, 100);
    if ($g('gmMicLvl')) $g('gmMicLvl').style.width = lvlPct + '%';

    const nt = st.micNoiseTracker ? st.micNoiseTracker.update(rms, st.micFreqBuf) : { noiseRms: 0.001, specDb: -76 };
    const sensNorm = clamp((st.micSens - 15) / 80, 0, 1);
    const minRms = Math.max(nt.noiseRms * (3.1 - sensNorm * 1.65), 0.00045);
    const dbFloor = clamp(nt.specDb + (19 - sensNorm * 11), -92, -38);
    if (rms < minRms) {
      st.micHold.fill(0);
      st.micPrevE.fill(0);
      return;
    }

    const fb = st.micFreqBuf;
    const maxBin = fb.length - 2;
    const binE = f => {
      const idx = Math.round(f / binHz);
      if (idx < 2 || idx >= maxBin) return 0;
      const db = Math.max(fb[idx - 1], fb[idx], fb[idx + 1]);
      return db < dbFloor ? 0 : Math.pow(10, (db - dbFloor) / 20);
    };

    const noteE = new Float32Array(128);
    let maxE = 0;
    for (let m = 36; m <= 96; m++) {
      const f0 = 440 * Math.pow(2, (m - 69) / 12);
      const e1 = binE(f0);
      if (e1 <= 0) continue;
      const sc = e1 + Math.min(e1, binE(f0 * 2)) * 0.45 + Math.min(e1, binE(f0 * 3)) * 0.2;
      noteE[m] = sc;
      if (sc > maxE) maxE = sc;
    }
    if (maxE < 1.2) { st.micHold.fill(0); return; }

    const cands = [];
    for (let m = 36; m <= 96; m++) {
      const e = noteE[m];
      if (e < maxE * 0.30 || e < 1.35) continue;
      if (e < noteE[m - 1] * 1.05 || e < noteE[m + 1] * 1.05) continue;
      if (m >= 48 && noteE[m - 12] > e * 0.72) continue;
      cands.push({ m, e });
    }
    cands.sort((a, b) => b.e - a.e);
    const activeSet = new Set(cands.slice(0, 4).map(x => x.m));
    const now = performance.now();

    for (let m = 36; m <= 96; m++) {
      if (activeSet.has(m)) {
        st.micHold[m] = Math.min(8, st.micHold[m] + 1);
        const rise = noteE[m] > st.micPrevE[m] * 1.25 || st.micHold[m] === 2;
        if (st.micHold[m] >= 2 && rise && now > st.micCool[m]) {
          st.micCool[m] = now + 220;
          onNoteInput(m, clamp(rms * 10, 0.35, 1), true, 'mic');
        }
      } else {
        st.micHold[m] = 0;
      }
      st.micPrevE[m] = st.micPrevE[m] * 0.6 + noteE[m] * 0.4;
    }
  }

  /* ==================== 10. 鍵盤與觸控事件處理 ==================== */
  function updateKbBaseLabel() {
    if (!$g('gmKbBase') || typeof KeyMap === 'undefined') return;
    const m = KeyMap.get().KeyA;
    $g('gmKbBase').textContent = 'A=' + (m != null ? noteName(m) : '—');
  }

  function onKey(e, isDown) {
    if (!st.open) return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    if (isDown) {
      if (e.code === 'Escape') {
        e.preventDefault();
        close();
        return true;
      }
      if (e.code === 'Space') {
        if (st.phase === 'playing' || st.phase === 'countdown') { e.preventDefault(); pauseGame(); return true; }
        if (st.phase === 'paused') { e.preventDefault(); resumeGame(); return true; }
        return true;
      }
      if (e.code === 'Minus' || e.code === 'Equal') {
        if (typeof KeyMap !== 'undefined') {
          e.preventDefault();
          KeyMap.shift(e.code === 'Minus' ? -12 : 12);
          updateKbBaseLabel();
          return true;
        }
      }
      if (typeof KeyMap !== 'undefined') {
        const m = KeyMap.get()[e.code];
        if (m != null) {
          e.preventDefault();
          if (e.repeat || st.heldKbCodes.has(e.code)) return true;
          st.heldKbCodes.add(e.code);
          onNoteInput(m, 0.85, true, 'kb');
          return true;
        }
      }
      return true; // 遊戲開啟期間攔截未處理鍵，防止觸發主頁編輯快捷鍵
    } else {
      if (!st.heldKbCodes.has(e.code)) return false;
      st.heldKbCodes.delete(e.code);
      if (typeof KeyMap !== 'undefined') {
        const m = KeyMap.get()[e.code];
        if (m != null) onNoteInput(m, 0, false, 'kb');
      }
      return true;
    }
  }

  window.addEventListener('keyup', e => {
    if (st.open) onKey(e, false);
  });

  function bindCanvasTouch(canvas) {
    const getPt = ev => {
      const r = canvas.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    canvas.addEventListener('pointerdown', ev => {
      if (!st.open) return;
      if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
      const pt = getPt(ev);
      const p = pitchAtCanvasPoint(pt.x, pt.y);
      if (p == null) return;
      ev.preventDefault();
      try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
      st.activePointers.set(ev.pointerId, p);
      onNoteInput(p, 0.88, true, 'touch');
    });
    canvas.addEventListener('pointermove', ev => {
      if (!st.open || !st.activePointers.has(ev.pointerId)) return;
      const pt = getPt(ev);
      const nextP = pitchAtCanvasPoint(pt.x, pt.y);
      const prevP = st.activePointers.get(ev.pointerId);
      if (nextP !== prevP) {
        if (prevP != null) onNoteInput(prevP, 0, false, 'touch');
        if (nextP != null) {
          st.activePointers.set(ev.pointerId, nextP);
          onNoteInput(nextP, 0.85, true, 'touch');
        } else {
          st.activePointers.delete(ev.pointerId);
        }
      }
    });
    const endPtr = ev => {
      const prevP = st.activePointers.get(ev.pointerId);
      if (prevP != null) {
        st.activePointers.delete(ev.pointerId);
        onNoteInput(prevP, 0, false, 'touch');
      }
    };
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);
  }

  /* ==================== 11. 建立全螢幕遊戲介面 ==================== */
  function buildUI() {
    if (uiBuilt) return;
    uiBuilt = true;

    const spdOptions = SPEED_OPTS.map(v => `<option value="${v}" ${v === 1 ? 'selected' : ''}>${v}x</option>`).join('');
    const lvOptions = [1, 2, 3, 4, 5].map(l => {
      const nm = (typeof Core !== 'undefined' && Core.LEVELS && Core.LEVELS[l]) ? Core.LEVELS[l].name : '';
      return `<option value="${l}">Lv${l} ${nm}</option>`;
    }).join('');

    const ov = document.createElement('div');
    ov.id = 'gameOverlay';
    ov.className = 'gm-ov';
    ov.hidden = true;
    ov.innerHTML = `
      <div class="gm-topbar" id="gmTopBar">
        <span class="gm-song-title" id="gmSongName">🎮 鋼琴瀑布流</span>
        <div class="gm-hud-pills">
          <div class="gm-stat score"><small>SCORE</small><b id="gmHudScore">0</b></div>
          <div class="gm-stat combo"><small>COMBO</small><b id="gmHudCombo">0</b></div>
          <div class="gm-stat acc"><small>ACCURACY</small><b id="gmHudAcc">100%</b></div>
          <div class="gm-stat speed"><small>SPEED</small><b id="gmHudSpeed">1.0x</b></div>
          <div class="gm-hearts" id="gmHudHearts" hidden></div>
        </div>
        <div class="gm-top-right">
          <button type="button" class="gm-btn sm" id="gmPauseBtn" title="暫停遊戲（Space）">❚❚ 暫停</button>
          <button type="button" class="gm-btn sm" id="gmRestartBtn" title="重新開始本局">↺ 重玩</button>
          <button type="button" class="gm-btn sm" id="gmSettingsBtn" title="返去遊戲設定大廳">⚙ 玩法設定</button>
          <button type="button" class="gm-btn sm danger" id="gmExitBtn" title="退出遊戲模式（Esc）">✕ 退出</button>
        </div>
        <div class="gm-progress"><i id="gmHudProgressFill"></i></div>
      </div>

      <div class="gm-stage">
        <canvas id="gmCanvas"></canvas>
        <div class="gm-countdown" id="gmCountdown" hidden></div>

        <!-- 開始大廳 & 設定 -->
        <div class="gm-modal" id="gmLobby">
          <div class="gm-card">
            <div class="gm-card-head">
              <h2>🎮 <span id="gmLobbyTitle">鋼琴瀑布流遊戲模式</span></h2>
              <button type="button" class="gm-btn sm danger" id="gmLobbyCloseBtn">✕ 退出（Esc）</button>
            </div>

            <div class="gm-modes" id="gmModeGrid">
              <button type="button" class="gm-mode-card on" data-mode="classic">
                <b>🎹 傳統音遊</b>
                <span>${esc(MODE_META.classic.desc)}</span>
              </button>
              <button type="button" class="gm-mode-card" data-mode="speedrun">
                <b>⚡ 競速挑戰</b>
                <span>${esc(MODE_META.speedrun.desc)}</span>
              </button>
              <button type="button" class="gm-mode-card" data-mode="survival">
                <b>❤️ 極限生存</b>
                <span>${esc(MODE_META.survival.desc)}</span>
              </button>
            </div>

            <div class="gm-opts-row">
              <label>難度 <select id="gmLevelSel">${lvOptions}</select></label>
              <label>演奏手 <select id="gmHandSel">
                <option value="both">雙手全彈</option>
                <option value="rh">只彈右手（左手自動伴奏）</option>
                <option value="lh">只彈左手（右手自動伴奏）</option>
              </select></label>
              <label>速度 <select id="gmSpeedSel">${spdOptions}</select></label>
              <label><input type="checkbox" id="gmSoundChk" checked> 琴鍵出聲</label>
              <label title="輕聲保留原譜導引音"><input type="checkbox" id="gmGuideChk"> 原音提示</label>
              <label><input type="checkbox" id="gmKeyLabChk" checked> 顯示鍵位</label>
            </div>

            <div class="gm-opts-row">
              <span class="gm-badge" id="gmMidiStat">🎹 MIDI：偵測中…</span>
              <button type="button" class="gm-btn sm" id="gmKbOctDn" title="電腦鍵盤降八度（快捷鍵 -）">−八度</button>
              <button type="button" class="gm-btn sm" id="gmKbOctUp" title="電腦鍵盤升八度（快捷鍵 =）">+八度</button>
              <span class="gm-badge" id="gmKbBase">A=C4</span>
              <button type="button" class="gm-btn sm" id="gmMicBtn">🎙 真琴收音：關</button>
              <label>靈敏度 <input type="range" id="gmMicSens" min="15" max="95" value="55"></label>
              <span class="gm-meter"><i id="gmMicLvl"></i></span>
              <label title="真琴收音偶爾出現八度泛音時可開啟"><input type="checkbox" id="gmOctTolChk"> 八度寬容</label>
            </div>

            <div class="gm-lb-box">
              <div class="gm-lb-head">
                <span>🏆 本曲本難度個人最高分排行榜</span>
                <button type="button" class="gm-btn sm danger" id="gmLbClearBtn">清除本曲紀錄</button>
              </div>
              <div class="gm-lb-list" id="gmLbList"></div>
            </div>

            <div class="gm-actions-foot">
              <button type="button" class="gm-btn primary big" id="gmStartBtn">▶ 開始挑戰！</button>
            </div>
          </div>
        </div>

        <!-- 暫停視窗 -->
        <div class="gm-modal" id="gmPauseModal" hidden>
          <div class="gm-card" style="width:min(420px,92vw);text-align:center">
            <h2 style="margin:4px 0">❚❚ 遊戲暫停</h2>
            <p style="margin:0;color:#94a3b8;font-size:13.5px">抖一抖手指，隨時按 Space 繼續！</p>
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">
              <button type="button" class="gm-btn primary big" id="gmResumeBtn">▶ 繼續遊戲</button>
              <button type="button" class="gm-btn" id="gmPauseRestartBtn">↺ 重新挑戰本局</button>
              <button type="button" class="gm-btn" id="gmPauseLobbyBtn">⚙ 返回玩法設定</button>
              <button type="button" class="gm-btn danger" id="gmPauseExitBtn">✕ 退出遊戲模式</button>
            </div>
          </div>
        </div>

        <!-- 結算畫面 -->
        <div class="gm-modal" id="gmResult" hidden>
          <div class="gm-card">
            <div class="gm-res-hero">
              <div class="gm-grade-circle" id="gmResGrade">S</div>
              <div class="gm-res-mid">
                <div class="gm-res-funny"><span id="gmResTitle">巴赫點讚</span><span class="gm-res-new" id="gmResNewRec" hidden>🏆 新紀錄！</span></div>
                <div class="gm-res-bigscore" id="gmResScore">0</div>
                <div style="font-size:12.5px;color:#94a3b8;margin-top:3px" id="gmResExtra"></div>
              </div>
            </div>

            <div class="gm-res-grid">
              <div class="gm-res-cell"><small>準確率</small><b id="gmResAcc" style="color:#34d399">100%</b></div>
              <div class="gm-res-cell"><small>MAX COMBO</small><b id="gmResCombo" style="color:#fde047">0</b></div>
              <div class="gm-res-cell"><small>PERFECT</small><b id="gmResPerf" style="color:#38bdf8">0</b></div>
              <div class="gm-res-cell"><small>GOOD</small><b id="gmResGood" style="color:#4ade80">0</b></div>
              <div class="gm-res-cell"><small>MISS</small><b id="gmResMiss" style="color:#f87171">0</b></div>
              <div class="gm-res-cell"><small>錯鍵</small><b id="gmResWrong" style="color:#fb923c">0</b></div>
            </div>

            <div class="gm-lb-box">
              <div class="gm-lb-head"><span>🏆 個人排行榜（本曲目前難度）</span></div>
              <div class="gm-lb-list" id="gmResLbList"></div>
            </div>

            <div class="gm-actions-foot">
              <button type="button" class="gm-btn" id="gmResLobbyBtn">⚙ 換難度 / 玩法</button>
              <button type="button" class="gm-btn primary big" id="gmResRetryBtn">↺ 再玩一次</button>
              <button type="button" class="gm-btn danger" id="gmResExitBtn">✕ 退出</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(ov);

    bindCanvasTouch($g('gmCanvas'));

    // 綁定大廳玩法切換
    $g('gmModeGrid').querySelectorAll('.gm-mode-card').forEach(btn => {
      btn.onclick = () => {
        st.mode = btn.dataset.mode;
        $g('gmModeGrid').querySelectorAll('.gm-mode-card').forEach(b => b.classList.toggle('on', b.dataset.mode === st.mode));
        if ($g('gmSpeedSel')) {
          $g('gmSpeedSel').disabled = st.mode === 'speedrun';
          if (st.mode === 'speedrun') $g('gmSpeedSel').value = '1';
        }
      };
    });

    $g('gmLevelSel').onchange = e => {
      st.level = +e.target.value || 3;
      buildChart();
      renderLeaderboardList($g('gmLbList'), st.songTitle, st.level);
    };
    $g('gmHandSel').onchange = e => { st.hand = e.target.value; buildChart(); };
    $g('gmSpeedSel').onchange = e => { st.baseSpeed = +e.target.value || 1.0; };
    $g('gmSoundChk').onchange = e => { st.playSound = e.target.checked; };
    $g('gmGuideChk').onchange = e => { st.guideSound = e.target.checked; };
    $g('gmKeyLabChk').onchange = e => { st.showKeyLabels = e.target.checked; };
    $g('gmOctTolChk').onchange = e => { st.octTolerant = e.target.checked; };

    $g('gmKbOctDn').onclick = () => { if (typeof KeyMap !== 'undefined') { KeyMap.shift(-12); updateKbBaseLabel(); } };
    $g('gmKbOctUp').onclick = () => { if (typeof KeyMap !== 'undefined') { KeyMap.shift(12); updateKbBaseLabel(); } };
    $g('gmMicBtn').onclick = () => st.micOn ? stopMic() : startMic();
    $g('gmMicSens').oninput = e => { st.micSens = +e.target.value; };

    $g('gmLbClearBtn').onclick = () => {
      if (!confirm(`確定清除《${st.songTitle}》喺遊戲模式嘅最高分紀錄？`)) return;
      saveLeaderboard(loadLeaderboard().filter(x => x.song !== st.songTitle));
      renderLeaderboardList($g('gmLbList'), st.songTitle, st.level);
    };

    $g('gmStartBtn').onclick = startGame;
    $g('gmLobbyCloseBtn').onclick = close;
    $g('gmPauseBtn').onclick = () => st.phase === 'paused' ? resumeGame() : pauseGame();
    $g('gmRestartBtn').onclick = startGame;
    $g('gmSettingsBtn').onclick = openLobby;
    $g('gmExitBtn').onclick = close;

    $g('gmResumeBtn').onclick = resumeGame;
    $g('gmPauseRestartBtn').onclick = startGame;
    $g('gmPauseLobbyBtn').onclick = openLobby;
    $g('gmPauseExitBtn').onclick = close;

    $g('gmResRetryBtn').onclick = startGame;
    $g('gmResLobbyBtn').onclick = openLobby;
    $g('gmResExitBtn').onclick = close;

    let rsTimer = null;
    window.addEventListener('resize', () => {
      if (!st.open) return;
      clearTimeout(rsTimer);
      rsTimer = setTimeout(sizeCanvas, 120);
    });
  }

  function syncLobbyUI() {
    st.songTitle = ((typeof S !== 'undefined' && S) && S.title) || '未命名';
    if ($g('gmLobbyTitle')) $g('gmLobbyTitle').textContent = `${st.songTitle} — 鋼琴瀑布流遊戲`;
    if ($g('gmSongName')) $g('gmSongName').textContent = `🎮 ${st.songTitle}`;
    if ($g('gmLevelSel')) {
      $g('gmLevelSel').value = String(st.level);
      $g('gmLevelSel').disabled = !!((typeof S !== 'undefined' && S) && (S.scratch || !S.raw));
    }
    if ($g('gmHandSel')) $g('gmHandSel').value = st.hand;
    if ($g('gmSpeedSel')) {
      $g('gmSpeedSel').value = String(st.baseSpeed);
      $g('gmSpeedSel').disabled = st.mode === 'speedrun';
    }
    updateKbBaseLabel();
    renderLeaderboardList($g('gmLbList'), st.songTitle, st.level);
  }

  /* ==================== 12. 開關與徹底資源清理（零洩漏） ==================== */
  function open() {
    if ((typeof S === 'undefined' || !S || !S.arr)) {
      alert('請先打開一份樂譜（匯入 MIDI／MusicXML、上載音頻扒譜，或者撳頂部「示範」），再進入遊戲模式！');
      return;
    }
    buildUI();

    // 先暫停主畫面或其他模式，避免雙重出聲或資源爭搶
    if (typeof S !== 'undefined' && S && S.playing && typeof pause === 'function') pause();
    if (window.Practice && Practice.active) Practice.close();
    if (window.Follower && Follower.active) Follower.close();
    if (typeof S !== 'undefined' && S && S.editing && typeof Ed !== 'undefined') Ed.stop();

    st.level = ((typeof S !== 'undefined' && S) && S.level) || 3;
    st.open = true;
    st.phase = 'lobby';
    const ov = $g('gameOverlay');
    if (ov) ov.hidden = false;

    buildChart();
    sizeCanvas();
    syncLobbyUI();
    initMIDI();
    openLobby();
    startLoop();

    // 嘗試進入原生全螢幕（iPad Safari 唔支援時會自動維持滿版 overlay）
    try {
      if (ov && ov.requestFullscreen && !document.fullscreenElement) {
        ov.requestFullscreen().catch(() => {});
      }
    } catch (e) {}
  }

  function close() {
    if (!st.open) return;
    st.open = false;
    st.phase = 'lobby';

    // 嚴格清理所有計時器、rAF、音頻、咪高峰與鍵盤狀態，確保零洩漏
    clearCountdown();
    stopLoop();
    stopMic();
    st.heldKbCodes.clear();
    st.activePointers.clear();
    st.heldMidi.clear();
    st.pressedKeys.clear();
    st.particles = [];
    st.rings = [];
    st.popups = [];
    if (typeof Live !== 'undefined') Live.allOff();
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}

    const ov = $g('gameOverlay');
    if (ov) ov.hidden = true;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
  }

  function bindTopButton() {
    const btn = $g('btnGame');
    if (btn) btn.onclick = open;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindTopButton);
  } else {
    bindTopButton();
  }

  return {
    get openState() { return st.open; },
    open,
    close,
    startGame,
    pauseGame,
    resumeGame,
    onKey,
    getLeaderboard: loadLeaderboard
  };
})();
