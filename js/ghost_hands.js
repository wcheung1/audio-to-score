/* ==================== v72 半透明俯視導引雙手 ＋ 琴鍵 1–5 指法直顯 (js/ghost_hands.js) ====================
   雙層開關・按需召喚・家長喺旁邊隨時一鍵彈出／收起：
   1. 琴鍵 1–5 指法直顯：將當前／待彈音符嘅 1–5 指法清晰印喺對應鋼琴鍵與指尖上，支援一鍵補齊全譜 1–5 指法。
   2. 半透明俯視導引雙手（Ghost Hands）：
      - 由上而下俯視鋼琴鍵，顯示半透明左手（天藍）與右手（翡翠綠）五指輪廓與手掌
      - 精準模擬「穿指（Thumb-Under：拇指喺掌底陰影穿過）」與「跨指（Finger-Over：中／無名指喺上方越過拇指）」上下圖層與過渡動畫，並顯示「⤵ 穿指 / ⤴ 跨指」小標籤
   3. 雙重快速控制（2 態即時開關：一按彈出 ↔ 再按收回全螢幕）：
      - 電腦鍵盤快捷鍵：F2 或 `（左上角 Esc 正下方波浪鍵）或 Alt+H（絕唔會同電腦鍵盤彈琴撞鍵或誤觸錯音！）
      - iPad / 平板側邊 Fast Key：畫面右側中段半透明浮動「👐 示範手」膠囊，就算開住 99% 全螢幕純淨模式都可以 1 篤彈出精簡底部示範手、再 1 篤即刻收返全螢幕！
   4. 全場景通用：主畫面播放、🎯 陪練模式（逐音／跟拍）及 🎓 AI 鋼琴教練「示範模仿／倒推串連」全線支援！
   ========================================================================================================= */
window.GhostHands = (() => {
  const $gh = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
  const smoothstep = t => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

  const LS_MODE = 'os.ghMode.v72'; // 'hands' | 'keys'

  const st = {
    enabled: false,        // Layer 1（關：乾淨全螢幕） ↔ Layer 2（開：導引雙手＋1-5指法直顯）
    peekActive: false,     // 喺 pure-mode / roll-off 下按需召喚出底部精簡示範鍵盤區
    mode: (() => {
      try {
        const m = localStorage.getItem(LS_MODE);
        return (m === 'keys' || m === 'hands') ? m : 'hands';
      } catch (e) { return 'hands'; }
    })(),
    fabEl: null,
    toastEl: null,
    toastTimer: null,
    animState: new Map()
  };

  /* ==================== 一、純數學指法與穿指／跨指分析引擎（可獨立單測） ==================== */
  function groupStepsByBeat(notes) {
    if (!notes || !notes.length) return [];
    const byQ = new Map();
    for (const n of notes) {
      if (n == null || n.pitch == null) continue;
      const q = (n.q != null) ? n.q : (n.s / 4);
      const e = (n.e != null) ? ((n.q != null) ? n.e : (n.e / 4)) : (q + 0.5);
      const k = Math.round(q * 96);
      if (!byQ.has(k)) byQ.set(k, { q, e, notes: [] });
      const grp = byQ.get(k);
      if (e > grp.e) grp.e = e;
      grp.notes.push({
        pitch: n.pitch,
        finger: (n.finger >= 1 && n.finger <= 5) ? n.finger : null,
        q,
        e
      });
    }
    const steps = [...byQ.values()].sort((a, b) => a.q - b.q);
    for (const sp of steps) {
      sp.notes.sort((a, b) => a.pitch - b.pitch);
    }
    return steps;
  }

  function detectTransitionTech(hand, curNotes, nextNotes) {
    if (!curNotes || !curNotes.length || !nextNotes || !nextNotes.length) return null;
    const isRH = hand === 'RH';
    if (curNotes.length > 2 || nextNotes.length > 2) return null;
    const a = isRH ? curNotes[curNotes.length - 1] : curNotes[0];
    const b = isRH ? nextNotes[nextNotes.length - 1] : nextNotes[0];
    if (!a || !b || !a.finger || !b.finger) return null;
    const dp = b.pitch - a.pitch;
    if (isRH) {
      if (a.finger >= 2 && b.finger === 1 && dp > 0 && dp <= 6) {
        return { type: 'tuck', fromFinger: a.finger, toFinger: 1, fromPitch: a.pitch, toPitch: b.pitch, label: `⤵ 穿指 (1穿過${a.finger})` };
      }
      if (a.finger === 1 && b.finger >= 2 && dp < 0 && dp >= -6) {
        return { type: 'cross', fromFinger: 1, toFinger: b.finger, fromPitch: a.pitch, toPitch: b.pitch, label: `⤴ 跨指 (${b.finger}跨過1)` };
      }
    } else {
      if (a.finger >= 2 && b.finger === 1 && dp < 0 && dp >= -6) {
        return { type: 'tuck', fromFinger: a.finger, toFinger: 1, fromPitch: a.pitch, toPitch: b.pitch, label: `⤵ 穿指 (1穿過${a.finger})` };
      }
      if (a.finger === 1 && b.finger >= 2 && dp > 0 && dp <= 6) {
        return { type: 'cross', fromFinger: 1, toFinger: b.finger, fromPitch: a.pitch, toPitch: b.pitch, label: `⤴ 跨指 (${b.finger}跨過1)` };
      }
    }
    return null;
  }

  function inferFallbackFinger(hand, pitch, idx, total) {
    const isRH = hand === 'RH';
    if (total <= 1) return 3;
    if (isRH) return clamp(1 + Math.round((idx / Math.max(1, total - 1)) * 4), 1, 5);
    return clamp(5 - Math.round((idx / Math.max(1, total - 1)) * 4), 1, 5);
  }

  function analyzeHandState(notes, qNow, hand, opts = {}) {
    const steps = groupStepsByBeat(notes);
    if (!steps.length) return null;

    let curIdx = -1;
    let prevIdx = -1;
    let nextIdx = -1;

    if (opts.waitTargetQ != null) {
      curIdx = steps.findIndex(sp => Math.abs(sp.q - opts.waitTargetQ) < 0.04);
      if (curIdx < 0) curIdx = steps.findIndex(sp => sp.q >= opts.waitTargetQ - 0.04);
      if (curIdx >= 0) {
        prevIdx = curIdx > 0 ? curIdx - 1 : -1;
        nextIdx = curIdx + 1 < steps.length ? curIdx + 1 : -1;
      }
    } else {
      for (let i = 0; i < steps.length; i++) {
        const sp = steps[i];
        if (sp.q <= qNow + 0.02 && qNow < sp.e + 0.02) {
          curIdx = i;
        } else if (sp.e <= qNow + 0.02) {
          prevIdx = i;
        } else if (sp.q > qNow + 0.02 && nextIdx < 0) {
          nextIdx = i;
          break;
        }
      }
      if (curIdx >= 0) {
        prevIdx = curIdx > 0 ? curIdx - 1 : -1;
        nextIdx = curIdx + 1 < steps.length ? curIdx + 1 : -1;
      }
    }

    const curStep = curIdx >= 0 ? steps[curIdx] : null;
    const prevStep = prevIdx >= 0 ? steps[prevIdx] : null;
    const nextStep = nextIdx >= 0 ? steps[nextIdx] : null;

    if (!curStep) {
      const distPrev = prevStep ? (qNow - prevStep.e) : 99;
      const distNext = nextStep ? (nextStep.q - qNow) : 99;
      if (distPrev > 2.2 && distNext > 2.2) return null;
    }

    const normalizeNotes = sp => {
      if (!sp) return [];
      return sp.notes.map((n, i) => ({
        pitch: n.pitch,
        finger: n.finger || inferFallbackFinger(hand, n.pitch, i, sp.notes.length)
      }));
    };

    const activeNotes = normalizeNotes(curStep);
    const prevNotes = normalizeNotes(prevStep);
    const nextNotes = normalizeNotes(nextStep);

    let tech = null;
    let techProg = 0;

    if (curStep && nextStep && (nextStep.q - curStep.q) <= 2.5) {
      const upcomingTech = detectTransitionTech(hand, activeNotes, nextNotes);
      if (upcomingTech) {
        tech = upcomingTech;
        if (opts.waitTargetQ != null) {
          techProg = 0.42;
        } else {
          const span = Math.max(0.18, nextStep.q - curStep.q);
          const ratio = (qNow - curStep.q) / span;
          techProg = ratio > 0.35 ? smoothstep((ratio - 0.35) / 0.65) : 0.08;
        }
      }
    }
    if (!tech && prevStep && curStep && (curStep.q - prevStep.q) <= 2.5) {
      const justTech = detectTransitionTech(hand, prevNotes, activeNotes);
      if (justTech) {
        const elapsed = Math.max(0, qNow - curStep.q);
        if (elapsed <= 0.45 || opts.waitTargetQ != null) {
          tech = { ...justTech, landed: true };
          techProg = 1.0;
        }
      }
    }
    if (!tech && !curStep && prevStep && nextStep && (nextStep.q - prevStep.e) <= 1.6) {
      const gapTech = detectTransitionTech(hand, prevNotes, nextNotes);
      if (gapTech) {
        tech = gapTech;
        const gSpan = Math.max(0.1, nextStep.q - prevStep.e);
        techProg = smoothstep((qNow - prevStep.e) / gSpan);
      }
    }

    let glideRatio = 0;
    let anchorNotes = activeNotes;
    if (!curStep) {
      if (prevStep && nextStep && (nextStep.q - prevStep.e) <= 2.2) {
        glideRatio = smoothstep((qNow - prevStep.e) / Math.max(0.1, nextStep.q - prevStep.e));
        anchorNotes = glideRatio < 0.5 ? prevNotes : nextNotes;
      } else if (nextStep && (nextStep.q - qNow) <= 2.2) {
        anchorNotes = nextNotes;
      } else if (prevStep) {
        anchorNotes = prevNotes;
      }
    }

    return {
      hand,
      active: !!curStep,
      activeNotes,
      anchorNotes,
      prevNotes,
      nextNotes,
      glideRatio,
      tech,
      techProg
    };
  }

  /* ==================== 二、俯視鋼琴雙手幾何與 Canvas 2D 繪製 ==================== */
  function getKeyRectFromMap(pos, pitch) {
    if (!pos) return null;
    if (pos instanceof Map) {
      const kr = pos.get(pitch);
      return kr ? { x: kr.x, w: kr.w, black: !!kr.isBlack } : null;
    }
    const k = pos[pitch];
    return k ? { x: k.x, w: k.w, black: !!k.black } : null;
  }

  function estimateWhiteWidth(pos) {
    if (!pos) return 24;
    if (pos instanceof Map) {
      for (const kr of pos.values()) if (!kr.isBlack && kr.w > 4) return kr.w;
      return 20;
    }
    for (const k of Object.values(pos)) if (k && !k.black && k.w > 4) return k.w;
    return 24;
  }

  function keyTipCoord(kr, top, kbH, fingerNum) {
    const cx = kr.x + kr.w * 0.5;
    if (kr.black) {
      return { x: cx, y: top + kbH * (fingerNum === 1 ? 0.50 : 0.40), black: true };
    }
    const yRatio = fingerNum === 1 ? 0.80 : fingerNum === 5 ? 0.76 : 0.67;
    return { x: cx, y: top + kbH * yRatio, black: false };
  }

  function computeFiveFingerLayout(handState, pos, top, kbH, ww) {
    const isRH = handState.hand === 'RH';
    const pressedMap = new Map();
    for (const n of (handState.active ? handState.activeNotes : handState.anchorNotes)) {
      const kr = getKeyRectFromMap(pos, n.pitch);
      if (kr) pressedMap.set(n.finger, { ...keyTipCoord(kr, top, kbH, n.finger), pitch: n.pitch, pressed: handState.active });
    }
    if (!pressedMap.size) return null;

    const relOffsetWW = isRH
      ? { 1: -1.35, 2: -0.25, 3: 0.72, 4: 1.65, 5: 2.55 }
      : { 1: 1.35, 2: 0.25, 3: -0.72, 4: -1.65, 5: -2.55 };

    let sumBase = 0, cnt = 0;
    for (const [f, pt] of pressedMap.entries()) {
      sumBase += pt.x - relOffsetWW[f] * ww;
      cnt++;
    }
    const palmCenterX = sumBase / Math.max(1, cnt);
    const hasBlack = [...pressedMap.values()].some(pt => pt.black);
    const palmLift = hasBlack ? -kbH * 0.10 : 0;

    const fingers = {};
    for (let f = 1; f <= 5; f++) {
      if (pressedMap.has(f)) {
        fingers[f] = { ...pressedMap.get(f), finger: f };
      } else {
        const restX = palmCenterX + relOffsetWW[f] * ww;
        const restY = top + kbH * (f === 1 ? 0.85 : f === 5 ? 0.81 : 0.74) + palmLift;
        fingers[f] = { x: restX, y: restY, black: false, pressed: false, finger: f };
      }
    }

    let thumbUnder = false;
    let fingerOver = 0;
    let arrow = null;

    if (handState.tech && !handState.tech.landed && handState.techProg > 0.02) {
      const tk = handState.tech;
      const tgtKr = getKeyRectFromMap(pos, tk.toPitch);
      if (tgtKr) {
        const tgtPt = keyTipCoord(tgtKr, top, kbH, tk.toFinger);
        const p = handState.techProg;
        if (tk.type === 'tuck') {
          thumbUnder = true;
          const startX = fingers[1].x;
          const startY = fingers[1].y;
          fingers[1].x = lerp(startX, tgtPt.x, p * 0.88);
          fingers[1].y = lerp(startY, tgtPt.y + kbH * 0.06, p * 0.85);
          fingers[1].tucking = true;
          arrow = { x0: startX, y0: startY, x1: tgtPt.x, y1: tgtPt.y, kind: 'tuck', label: tk.label };
        } else if (tk.type === 'cross') {
          fingerOver = tk.toFinger;
          const cf = fingers[tk.toFinger];
          const startX = cf.x;
          const startY = cf.y;
          cf.x = lerp(startX, tgtPt.x, p * 0.86);
          cf.y = lerp(startY, tgtPt.y, p * 0.86) - Math.sin(p * Math.PI) * kbH * 0.14;
          cf.crossing = true;
          arrow = { x0: startX, y0: startY, x1: tgtPt.x, y1: tgtPt.y, kind: 'cross', label: tk.label };
        }
      }
    }

    const palmY = top + kbH * 1.04 + palmLift;
    const knuckleY = top + kbH * 0.90 + palmLift;
    const knuckleOffsets = isRH
      ? { 1: -1.10, 2: -0.32, 3: 0.38, 4: 1.05, 5: 1.68 }
      : { 1: 1.10, 2: 0.32, 3: -0.38, 4: -1.05, 5: -1.68 };

    const knuckles = {};
    for (let f = 1; f <= 5; f++) {
      knuckles[f] = {
        x: palmCenterX + knuckleOffsets[f] * ww,
        y: f === 1 ? (top + kbH * 0.97 + palmLift) : (knuckleY + (f === 5 ? kbH * 0.04 : f === 3 ? -kbH * 0.02 : 0))
      };
    }

    return {
      hand: handState.hand,
      palmX: palmCenterX,
      palmY,
      ww,
      fingers,
      knuckles,
      thumbUnder,
      fingerOver,
      arrow,
      tech: handState.tech
    };
  }

  function smoothLayout(canvasKey, hand, targetLayout) {
    const k = canvasKey + ':' + hand;
    if (!targetLayout) {
      st.animState.delete(k);
      return null;
    }
    const prev = st.animState.get(k);
    if (!prev) {
      st.animState.set(k, JSON.parse(JSON.stringify(targetLayout)));
      return targetLayout;
    }
    const alpha = 0.34;
    const out = {
      ...targetLayout,
      palmX: lerp(prev.palmX, targetLayout.palmX, alpha),
      palmY: lerp(prev.palmY, targetLayout.palmY, alpha),
      fingers: {},
      knuckles: {}
    };
    for (let f = 1; f <= 5; f++) {
      out.fingers[f] = {
        ...targetLayout.fingers[f],
        x: lerp(prev.fingers[f].x, targetLayout.fingers[f].x, alpha),
        y: lerp(prev.fingers[f].y, targetLayout.fingers[f].y, alpha)
      };
      out.knuckles[f] = {
        x: lerp(prev.knuckles[f].x, targetLayout.knuckles[f].x, alpha),
        y: lerp(prev.knuckles[f].y, targetLayout.knuckles[f].y, alpha)
      };
    }
    st.animState.set(k, out);
    return out;
  }

  function drawKeyFingerBadges(ctx, handState, pos, top, kbH) {
    if (!handState) return;
    const isRH = handState.hand === 'RH';
    const notesToMark = handState.active ? handState.activeNotes : handState.anchorNotes;
    const baseFill = isRH ? '#059669' : '#2563eb';
    const borderCol = isRH ? '#a7f3d0' : '#bfdbfe';

    for (const n of notesToMark) {
      const kr = getKeyRectFromMap(pos, n.pitch);
      if (!kr) continue;
      const pt = keyTipCoord(kr, top, kbH, n.finger);
      const rad = clamp(kr.w * (kr.black ? 0.48 : 0.34), 6.5, 11.5);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = handState.active ? baseFill : 'rgba(15, 23, 42, 0.72)';
      ctx.fill();
      ctx.lineWidth = handState.active ? 1.8 : 1.2;
      ctx.strokeStyle = borderCol;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(rad * 1.25)}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n.finger), pt.x, pt.y + 0.5);
      ctx.restore();
    }
  }

  function drawSingleFinger(ctx, kn, tip, fNum, style, isUnderShadow, isOverLift) {
    const dx = tip.x - kn.x;
    const dy = tip.y - kn.y;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const ang = Math.atan2(dy, dx);
    const widthScale = fNum === 1 ? 1.12 : fNum === 5 ? 0.78 : 0.92;
    const baseW = clamp(style.ww * 0.44 * widthScale, 7, 15);
    const tipW = baseW * 0.78;

    ctx.save();
    ctx.translate(kn.x, kn.y);
    ctx.rotate(ang);

    ctx.beginPath();
    ctx.moveTo(0, -baseW * 0.5);
    ctx.lineTo(len, -tipW * 0.5);
    ctx.arc(len, 0, tipW * 0.5, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(0, baseW * 0.5);
    ctx.arc(0, 0, baseW * 0.5, Math.PI / 2, -Math.PI / 2);
    ctx.closePath();

    if (isUnderShadow) {
      ctx.fillStyle = style.underFill;
      ctx.strokeStyle = style.underStroke;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 2]);
    } else if (isOverLift) {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 3;
      ctx.fillStyle = style.activeFill;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.0;
    } else if (tip.pressed) {
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = 8;
      ctx.fillStyle = style.activeFill;
      ctx.strokeStyle = style.activeStroke;
      ctx.lineWidth = 1.8;
    } else {
      ctx.fillStyle = style.idleFill;
      ctx.strokeStyle = style.idleStroke;
      ctx.lineWidth = 1.1;
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const badgeR = clamp(baseW * (tip.pressed || isOverLift || tip.tucking ? 0.68 : 0.52), 5.5, 10.5);
    ctx.save();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = (tip.pressed || isOverLift || tip.tucking) ? style.badgeFill : style.idleBadgeFill;
    ctx.fill();
    ctx.lineWidth = (tip.pressed || isOverLift || tip.tucking) ? 1.8 : 1.0;
    ctx.strokeStyle = (tip.pressed || isOverLift || tip.tucking) ? '#ffffff' : style.idleStroke;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(badgeR * 1.25)}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(fNum), tip.x, tip.y + 0.5);
    ctx.restore();
  }

  function drawPalm(ctx, layout, style, top, kbH, W) {
    const isRH = layout.hand === 'RH';
    const k1 = layout.knuckles[1];
    const k2 = layout.knuckles[2];
    const k5 = layout.knuckles[5];
    const wristY = top + kbH + 14;
    const wristHalf = clamp(layout.ww * 1.45, 22, 52);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(layout.palmX - wristHalf, wristY);
    if (isRH) {
      ctx.quadraticCurveTo(k1.x - layout.ww * 0.25, layout.palmY, k1.x, k1.y);
      ctx.lineTo(k2.x, k2.y);
      ctx.lineTo(layout.knuckles[3].x, layout.knuckles[3].y);
      ctx.lineTo(layout.knuckles[4].x, layout.knuckles[4].y);
      ctx.lineTo(k5.x, k5.y);
      ctx.quadraticCurveTo(k5.x + layout.ww * 0.3, layout.palmY, layout.palmX + wristHalf, wristY);
    } else {
      ctx.quadraticCurveTo(k5.x - layout.ww * 0.3, layout.palmY, k5.x, k5.y);
      ctx.lineTo(layout.knuckles[4].x, layout.knuckles[4].y);
      ctx.lineTo(layout.knuckles[3].x, layout.knuckles[3].y);
      ctx.lineTo(k2.x, k2.y);
      ctx.lineTo(k1.x, k1.y);
      ctx.quadraticCurveTo(k1.x + layout.ww * 0.25, layout.palmY, layout.palmX + wristHalf, wristY);
    }
    ctx.closePath();
    ctx.fillStyle = style.palmFill;
    ctx.strokeStyle = style.idleStroke;
    ctx.lineWidth = 1.3;
    ctx.fill();
    ctx.stroke();

    const lblX = clamp(layout.palmX, 24, Math.max(24, (W || 600) - 24));
    const lblY = Math.min(top + kbH - 9, layout.palmY - kbH * 0.06);
    ctx.fillStyle = isRH ? 'rgba(6, 78, 59, 0.84)' : 'rgba(30, 58, 138, 0.84)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(lblX - 18, lblY - 7.5, 36, 15, 7) : ctx.rect(lblX - 18, lblY - 7.5, 36, 15);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10.5px "PingFang HK","Microsoft JhengHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isRH ? '右手' : '左手', lblX, lblY + 0.5);
    ctx.restore();
  }

  function drawTechArrowAndBadge(ctx, layout, style, top, W) {
    const ar = layout.arrow;
    if (!ar) return;
    ctx.save();
    const midX = (ar.x0 + ar.x1) * 0.5;
    const arcLift = ar.kind === 'cross' ? -22 : 12;
    const midY = Math.min(ar.y0, ar.y1) + arcLift;

    ctx.beginPath();
    ctx.moveTo(ar.x0, ar.y0);
    ctx.quadraticCurveTo(midX, midY, ar.x1, ar.y1);
    ctx.strokeStyle = ar.kind === 'tuck' ? '#fbbf24' : '#f472b6';
    ctx.lineWidth = 2.2;
    ctx.setLineDash(ar.kind === 'tuck' ? [4, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(ar.x1, ar.y1, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = ar.kind === 'tuck' ? '#fbbf24' : '#f472b6';
    ctx.fill();

    const txt = ar.label;
    ctx.font = '700 11px "PingFang HK","Microsoft JhengHei",sans-serif';
    const tw = ctx.measureText(txt).width + 14;
    const bx = clamp(midX - tw * 0.5, 6, Math.max(6, W - tw - 6));
    const by = Math.max(4, top - 24);
    ctx.fillStyle = ar.kind === 'tuck' ? 'rgba(146, 64, 14, 0.92)' : 'rgba(131, 24, 67, 0.92)';
    ctx.strokeStyle = ar.kind === 'tuck' ? '#fcd34d' : '#f9a8d4';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, tw, 20, 10) : ctx.rect(bx, by, tw, 20);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + tw * 0.5, by + 10.5);
    ctx.restore();
  }

  function drawTranslucentHand(ctx, layout, top, kbH, W) {
    if (!layout) return;
    const isRH = layout.hand === 'RH';
    const style = isRH ? {
      ww: layout.ww,
      palmFill: 'rgba(16, 185, 129, 0.24)',
      palmText: 'rgba(209, 250, 229, 0.92)',
      idleFill: 'rgba(52, 211, 153, 0.28)',
      idleStroke: 'rgba(167, 243, 208, 0.58)',
      idleBadgeFill: 'rgba(6, 78, 59, 0.68)',
      activeFill: 'rgba(52, 211, 153, 0.68)',
      activeStroke: '#ecfdf5',
      badgeFill: '#059669',
      glow: 'rgba(52, 211, 153, 0.85)',
      underFill: 'rgba(217, 119, 6, 0.44)',
      underStroke: '#fde68a'
    } : {
      ww: layout.ww,
      palmFill: 'rgba(59, 130, 246, 0.24)',
      palmText: 'rgba(219, 234, 254, 0.92)',
      idleFill: 'rgba(96, 165, 250, 0.28)',
      idleStroke: 'rgba(191, 219, 254, 0.58)',
      idleBadgeFill: 'rgba(30, 58, 138, 0.68)',
      activeFill: 'rgba(96, 165, 250, 0.68)',
      activeStroke: '#eff6ff',
      badgeFill: '#2563eb',
      glow: 'rgba(96, 165, 250, 0.85)',
      underFill: 'rgba(217, 119, 6, 0.44)',
      underStroke: '#fde68a'
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, Math.max(0, top - 34), W, kbH + 40);
    ctx.clip();

    if (layout.thumbUnder) {
      drawSingleFinger(ctx, layout.knuckles[1], layout.fingers[1], 1, style, true, false);
    }

    drawPalm(ctx, layout, style, top, kbH, W);

    for (let f = 1; f <= 5; f++) {
      if (f === 1 && layout.thumbUnder) continue;
      if (f === layout.fingerOver) continue;
      drawSingleFinger(ctx, layout.knuckles[f], layout.fingers[f], f, style, false, false);
    }

    if (layout.fingerOver >= 2 && layout.fingerOver <= 5) {
      const f = layout.fingerOver;
      drawSingleFinger(ctx, layout.knuckles[f], layout.fingers[f], f, style, false, true);
    }

    ctx.restore();
    drawTechArrowAndBadge(ctx, layout, style, top, W);
  }

  /* ==================== 三、主畫面底部琴鍵與 AI 鋼琴教練渲染入口 ==================== */
  function ensureAllFingers() {
    if (typeof S === 'undefined' || !S || !S.arr || typeof Core === 'undefined') return;
    const a = S.arr;
    const sps = 60 / (a.bpm || 100) / 4;
    const rhMiss = (a.rh || []).some(n => !n.finger && n.fingerUser !== 'none');
    const lhMiss = (a.lh || []).some(n => !n.finger && n.fingerUser !== 'none');
    if (rhMiss && a.rh && a.rh.length) Core.assignFingers(a.rh.slice(), false, sps);
    if (lhMiss && a.lh && a.lh.length) Core.assignFingers(a.lh.slice(), true, sps);
  }

  function drawOnMainRoll(ctx, q, pos, top, kbH, W, H) {
    if (!st.enabled || typeof S === 'undefined' || !S || !S.arr) return;
    ensureAllFingers();
    const V = (S.mode === 'score' && typeof PV === 'function') ? PV() : S.arr;
    const prCtx = (window.Practice && Practice.active && typeof Practice.getCurrentWaitContext === 'function')
      ? Practice.getCurrentWaitContext()
      : null;

    const wantRH = !prCtx || prCtx.hand === 'both' || prCtx.hand === 'rh';
    const wantLH = !prCtx || prCtx.hand === 'both' || prCtx.hand === 'lh';
    const waitOpts = (prCtx && prCtx.mode === 'wait' && prCtx.waitQ != null)
      ? { waitTargetQ: prCtx.waitQ }
      : {};
    const qUse = (prCtx && prCtx.mode === 'wait' && prCtx.waitQ != null) ? prCtx.waitQ : q;

    const ww = estimateWhiteWidth(pos);
    const lhState = wantLH ? analyzeHandState(V.lh || [], qUse, 'LH', waitOpts) : null;
    const rhState = wantRH ? analyzeHandState(V.rh || [], qUse, 'RH', waitOpts) : null;

    if (st.mode === 'keys') {
      if (lhState) drawKeyFingerBadges(ctx, lhState, pos, top, kbH);
      if (rhState) drawKeyFingerBadges(ctx, rhState, pos, top, kbH);
      return;
    }

    if (lhState) {
      const lLayout = smoothLayout('main', 'LH', computeFiveFingerLayout(lhState, pos, top, kbH, ww));
      drawTranslucentHand(ctx, lLayout, top, kbH, W);
    } else {
      st.animState.delete('main:LH');
    }
    if (rhState) {
      const rLayout = smoothLayout('main', 'RH', computeFiveFingerLayout(rhState, pos, top, kbH, ww));
      drawTranslucentHand(ctx, rLayout, top, kbH, W);
    } else {
      st.animState.delete('main:RH');
    }
  }

  function drawOnCoachCanvas(ctx, targets, qNow, kMap, kbY, kbH, W, H, canvasId) {
    if (!st.enabled || !targets || !targets.length) return;
    const ww = estimateWhiteWidth(kMap);
    const lhNotes = targets.filter(t => t.hand === 'LH');
    const rhNotes = targets.filter(t => t.hand !== 'LH');

    const lhState = lhNotes.length ? analyzeHandState(lhNotes, qNow, 'LH') : null;
    const rhState = rhNotes.length ? analyzeHandState(rhNotes, qNow, 'RH') : null;

    if (st.mode === 'keys') {
      if (lhState) drawKeyFingerBadges(ctx, lhState, kMap, kbY, kbH);
      if (rhState) drawKeyFingerBadges(ctx, rhState, kMap, kbY, kbH);
      return;
    }

    const cid = canvasId || 'coach';
    if (lhState) {
      const lLayout = smoothLayout(cid, 'LH', computeFiveFingerLayout(lhState, kMap, kbY, kbH, ww));
      drawTranslucentHand(ctx, lLayout, kbY, kbH, W);
    } else {
      st.animState.delete(cid + ':LH');
    }
    if (rhState) {
      const rLayout = smoothLayout(cid, 'RH', computeFiveFingerLayout(rhState, kMap, kbY, kbH, ww));
      drawTranslucentHand(ctx, rLayout, kbY, kbH, W);
    } else {
      st.animState.delete(cid + ':RH');
    }
  }

  /* ==================== 四、按需召喚控制（電腦快捷鍵 ＋ iPad 側邊 Fast Key） ==================== */
  function isCoachModalOpen() {
    const cm = $gh('coachModal');
    return !!(cm && !cm.hidden);
  }

  function showToast(msg) {
    if (!st.toastEl) {
      const el = document.createElement('div');
      el.id = 'ghToast';
      el.className = 'gh-toast';
      document.body.appendChild(el);
      st.toastEl = el;
    }
    st.toastEl.textContent = msg;
    st.toastEl.classList.add('show');
    if (st.toastTimer) clearTimeout(st.toastTimer);
    st.toastTimer = setTimeout(() => {
      if (st.toastEl) st.toastEl.classList.remove('show');
    }, 1500);
  }

  function syncAllButtons() {
    const on = st.enabled;
    if (st.fabEl) {
      const hasScore = !!(typeof S !== 'undefined' && S && S.arr);
      const inStandOrPdf = !!document.querySelector('.stand-ov:not([hidden]), .sp-ov:not([hidden]), .gm-ov:not([hidden])');
      st.fabEl.hidden = (!hasScore && !isCoachModalOpen()) || inStandOrPdf;
      st.fabEl.classList.toggle('on', on);
      const txtEl = st.fabEl.querySelector('.gh-fab-txt');
      if (txtEl) txtEl.textContent = on ? '收起' : '示範手';
      st.fabEl.title = on
        ? '點一下即刻收起導引雙手，變返全螢幕睇譜（電腦快捷鍵：F2 或 `）'
        : '點一下即刻彈出半透明俯視導引雙手＋1–5指法（電腦快捷鍵：F2 或 `）';
    }
    const rBtn = $gh('btnGhostRoll');
    if (rBtn) {
      rBtn.classList.toggle('on', on);
      rBtn.textContent = on ? (st.mode === 'keys' ? '👐 指法：琴鍵' : '👐 示範手：開') : '👐 示範手：關';
    }
    const pBtn = $gh('prGhostBtn');
    if (pBtn) {
      pBtn.classList.toggle('on', on);
      pBtn.textContent = on ? '👐 示範手：開' : '👐 示範手 (F2)';
    }
    ['coEchoHandsBtn', 'coChainHandsBtn'].forEach(id => {
      const b = $gh(id);
      if (b) {
        b.classList.toggle('on', on);
        b.textContent = on ? '👐 示範手：開' : '👐 示範手：關';
      }
    });
    const fBtn = $gh('prAllFingersBtn');
    if (fBtn && typeof S !== 'undefined' && S && S.show) {
      const isAll = S.show.fingerMode === 'all';
      fBtn.classList.toggle('on', isAll);
      fBtn.textContent = isAll ? '🖐️ 全曲1–5指法：開' : '🖐️ 補齊譜面1–5';
    }
  }

  function setEnabled(want, opts = {}) {
    const next = !!want;
    if (next && typeof S !== 'undefined' && S && S.arr) {
      ensureAllFingers();
      if (typeof window.kbFitScore === 'function') window.kbFitScore(false);
    }
    st.enabled = next;
    st.animState.clear();

    const inCoach = isCoachModalOpen();
    if (!inCoach) {
      if (next) {
        const needPeek = document.body.classList.contains('pure-mode') || document.body.classList.contains('roll-off');
        if (needPeek) {
          st.peekActive = true;
          document.body.classList.add('gh-peek');
        }
      } else {
        st.peekActive = false;
        document.body.classList.remove('gh-peek');
      }
      setTimeout(() => {
        try { if (typeof window.sizeCanvas === 'function') window.sizeCanvas(); } catch (e) {}
        if (window.Practice && Practice.active && Practice.running && typeof window.ensureSystemView === 'function') {
          const pc = Practice.getCurrentWaitContext ? Practice.getCurrentWaitContext() : null;
          if (pc && pc.bar != null) window.ensureSystemView(pc.bar, { force: true });
        }
      }, 35);
    } else if (window.Coach && typeof Coach.redrawActiveStage === 'function') {
      Coach.redrawActiveStage();
    }

    syncAllButtons();
    if (!opts.silent) {
      if (next) {
        showToast(st.peekActive ? '👐 示範手已彈出 · 再按 F2 / ` 或側邊掣收回全螢幕' : '👐 俯視導引雙手已開啟（1–5指法＋穿指跨指）');
      } else {
        showToast('📖 已收起示範手，回復乾淨全螢幕睇譜');
      }
    }
  }

  function toggleQuick() {
    if (typeof S === 'undefined' || !S || !S.arr) {
      showToast('請先打開一份樂譜再召喚示範手');
      return;
    }
    setEnabled(!st.enabled);
  }

  function cycleMode() {
    st.mode = st.mode === 'hands' ? 'keys' : 'hands';
    try { localStorage.setItem(LS_MODE, st.mode); } catch (e) {}
    if (!st.enabled) setEnabled(true, { silent: true });
    syncAllButtons();
    if (isCoachModalOpen() && window.Coach && Coach.redrawActiveStage) Coach.redrawActiveStage();
    showToast(st.mode === 'hands' ? '👐 已切換：俯視半透明雙手＋1–5指法' : '🔢 已切換：只顯示琴鍵 1–5 數字');
  }

  function toggleAllSheetFingers() {
    if (typeof S === 'undefined' || !S || !S.arr) return;
    const isAll = S.show && S.show.fingerMode === 'all';
    const nextMode = isAll ? 'smart' : 'all';
    if (typeof window.applyFingerMode === 'function') {
      window.applyFingerMode(nextMode);
    }
    syncAllButtons();
    showToast(nextMode === 'all' ? '🖐️ 已於五線譜每一粒音顯示 1–5 指法' : '🖐️ 已切換回重點指法提示');
  }

  function buildSideFab() {
    if (st.fabEl) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'ghSideFab';
    btn.className = 'gh-side-fab';
    btn.hidden = true;
    btn.innerHTML = '<span class="gh-fab-ico">👐</span><span class="gh-fab-txt">示範手</span>';
    btn.onclick = ev => {
      ev.preventDefault();
      ev.stopPropagation();
      toggleQuick();
    };
    document.body.appendChild(btn);
    st.fabEl = btn;
    syncAllButtons();
  }

  function bindHotkeysAndUI() {
    buildSideFab();

    const rBtn = $gh('btnGhostRoll');
    if (rBtn) {
      rBtn.onclick = ev => {
        ev.preventDefault();
        if (ev.shiftKey) cycleMode();
        else toggleQuick();
      };
    }

    window.addEventListener('keydown', e => {
      const tg = e.target;
      const typing = !!(tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable));
      if (typing) return;

      const isUniversalKey = (e.code === 'F2' && !e.ctrlKey && !e.metaKey && !e.altKey)
        || (e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey)
        || (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyH');

      let isPlainH = false;
      if (!isUniversalKey && e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const kbPianoActive = (window.Practice && Practice.active)
          || (typeof S !== 'undefined' && S && S.editing)
          || (typeof PlayMode !== 'undefined' && PlayMode.open)
          || (typeof KbRec !== 'undefined' && KbRec.shown)
          || (window.Songcraft && Songcraft.isOpen);
        if (!kbPianoActive) isPlainH = true;
      }

      if (!isUniversalKey && !isPlainH) return;
      if (e.repeat) { e.preventDefault(); e.stopPropagation(); return; }
      if (!isCoachModalOpen() && typeof window.hasOpenOverlay === 'function' && window.hasOpenOverlay()) return;

      e.preventDefault();
      e.stopImmediatePropagation();
      toggleQuick();
    }, true);

    const mo = new MutationObserver(() => syncAllButtons());
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'], childList: true });
    syncAllButtons();
  }

  function onScoreReady() {
    syncAllButtons();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindHotkeysAndUI);
  else bindHotkeysAndUI();

  return {
    get enabled() { return st.enabled; },
    get mode() { return st.mode; },
    get peekActive() { return st.peekActive; },
    setEnabled,
    toggleQuick,
    cycleMode,
    ensureAllFingers,
    toggleAllSheetFingers,
    drawOnMainRoll,
    drawOnCoachCanvas,
    syncAllButtons,
    onScoreReady,
    _test: {
      groupStepsByBeat,
      detectTransitionTech,
      analyzeHandState,
      computeFiveFingerLayout
    }
  };
})();
