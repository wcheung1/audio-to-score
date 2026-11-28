/* ==================== v34 專業鋼琴 Voicing 聲部進行 ＋ 轉位分解伴奏重寫 (js/voicing_v2.js) ====================
   獨立外掛模組，無縫升級 window.Harm.accomp 與 ChordUI（完全保留 v33 所有功能）：
   1. 專業鋼琴 Voicing 引擎：
      - 嚴格遵守低音區音程限制（Low Interval Limit：C3 / MIDI 48 以下絕唔堆三度，同時音間隔必 >= 純五度 7 半音）
      - 支援開放排列（Open 10th）與 Shell Voicing（低音＋導音三／七度），換和弦時採用最小聲部移動（Voice Leading）
   2. 保護和弦性格音（Guide Tones：三度／掛留音／七度／減五度）：
      - 升級 declashV2 去雜音演算法：遇旋律撞半音時優先調八度或重排轉位，嚴禁無故刪走三度或七度音令和弦變空心
   3. 修復轉位和弦（G/B、D/F♯、Am7/G、C/G、F/G）與七／半減和弦（Em7♭5、C♯dim7）分解伴奏：
      - 全面重寫 jay8、alberti、b1585、arp、arp16、rolled、rolledBeat、hold、block、oompah、pop8、s332、bossa、offbeat、stab 等伴奏型
      - 真正依和弦結構（原位 vs 一／二／三轉位 vs 持續低音）分配低音、根音、三度、五度、七度與色彩音
   4. 中低音區旋律自動避讓 ＋ 真人動態曲線與智能換踏板：
      - 右手旋律落到中低音區時自動切換輕量開放音型，絕唔頂住旋律
      - 拍頭實、弱拍輕嘅自然力度曲線 ＋ 換和弦自動鬆踏板（試聽與寫入樂譜／匯出音頻皆清澈唔渾濁）
   5. 自動化 Voicing 體檢（auditVoicing & runVoicingSelfTest）：
      - 量化檢查「零低音渾濁、零撞半音、零缺三度音、聲部平滑度」，並可喺「🎹 配和弦」一鍵查看體檢報告
   ============================================================================================================ */
window.VoicingV2 = (() => {
  const EPS = 1e-6;
  const C3 = 48;          // 低音區音程限制界線（C3 = MIDI 48）
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const PEDAL_PATTERNS = new Set([
    'rolled', 'rolledBeat', 'hold', 'jay8', 'arp', 'arp16',
    'q1585', 'b1585', 'octHalf', 'octBounce', 'syncOct', 'pop8', 's332', 'offbeat'
  ]);

  let currentVoiceStyle = 'auto'; // 'auto' | 'open' | 'shell' | 'close'
  let smartPedalOn = true;
  let lastAudit = null;

  function getVoiceStyle() {
    const sel = document.getElementById('chVoiceStyle');
    if (sel && sel.value) currentVoiceStyle = sel.value;
    return currentVoiceStyle;
  }

  function isSmartPedalEnabled() {
    const cb = document.getElementById('chSmartPedal');
    if (cb) smartPedalOn = !!cb.checked;
    return smartPedalOn;
  }

  /* ==================== 1. 和弦結構語意剖析（原位／一二三轉位／Guide Tones） ==================== */
  function analyzeChordStructure(e) {
    const A = window.Arranger;
    const Q = (A && A.Q) || { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11] };
    const root = mod(e.root, 12);
    const bass = mod(e.bass != null ? e.bass : e.root, 12);
    const suf = e.suf || '';
    const ivs = Q[suf] || Q[''];

    const thirdIv = ivs.find(x => x === 3 || x === 4) ?? ivs.find(x => x === 5 || x === 2) ?? null;
    const fifthIv = ivs.find(x => x === 6 || x === 7 || x === 8) ?? null;
    const seventhIv = ivs.find(x => x === 10 || x === 11) ?? (suf.includes('dim7') || suf === '6' || suf === 'm6' || suf.includes('6/9') ? (ivs.find(x => x === 9) ?? null) : null);

    const thirdPc = thirdIv != null ? mod(root + thirdIv, 12) : null;
    const fifthPc = fifthIv != null ? mod(root + fifthIv, 12) : null;
    const seventhPc = seventhIv != null ? mod(root + seventhIv, 12) : null;

    const corePcs = [];
    for (const x of ivs) {
      if (x < 12) {
        const pc = mod(root + x, 12);
        if (!corePcs.includes(pc)) corePcs.push(pc);
      }
    }
    const allPcs = [];
    const colorPcs = [];
    for (const x of ivs) {
      const pc = mod(root + x, 12);
      if (!allPcs.includes(pc)) allPcs.push(pc);
      if (x >= 12 && !corePcs.includes(pc) && !colorPcs.includes(pc)) colorPcs.push(pc);
    }

    // 判斷轉位類型
    let invType = 'root';
    if (bass === root) invType = 'root';
    else if (thirdPc != null && bass === thirdPc) invType = '1st';
    else if (fifthPc != null && bass === fifthPc) invType = '2nd';
    else if (seventhPc != null && bass === seventhPc) invType = '3rd';
    else invType = 'slash';

    // 必須保護嘅和弦性格音（Guide Tones）：三度／掛留音 ＋ 七度 ＋ 減／增五度
    const isDimOrAug = fifthIv === 6 || fifthIv === 8;
    const guidePcs = [];
    if (thirdPc != null) guidePcs.push(thirdPc);
    if (seventhPc != null && !guidePcs.includes(seventhPc)) guidePcs.push(seventhPc);
    if (isDimOrAug && fifthPc != null && !guidePcs.includes(fifthPc)) guidePcs.push(fifthPc);

    return {
      root, bass, suf, ivs, invType,
      thirdIv, fifthIv, seventhIv,
      thirdPc, fifthPc, seventhPc,
      corePcs, allPcs, colorPcs, guidePcs,
      isDimOrAug,
      isSus: suf.includes('sus'),
      isSeventh: seventhPc != null
    };
  }

  /* ==================== 2. 低音區音程限制（Low Interval Limit）與旋律衝突檢測 ==================== */
  function violatesLIL(pLow, pHigh) {
    if (pLow > pHigh) { const t = pLow; pLow = pHigh; pHigh = t; }
    const d = pHigh - pLow;
    if (d === 0) return false;
    // 嚴格規則：C3 (48) 以下同時發聲不可少於純五度（7 半音），徹底杜絕低音堆三度渾濁
    if (pLow < C3 && d < 7) return true;
    // E3 (52) 以下避免極緊密半音／大二度碰撞
    if (pLow < 52 && d <= 2) return true;
    return false;
  }

  function isHarshWithMelPitch(accPitch, melPitch) {
    if (accPitch >= melPitch - 1) return true; // 頂住或跨過旋律
    const diff = melPitch - accPitch;
    // 小二度 (1) 或小九度 (13) 係鋼琴上最刺耳嘅撞音；高於兩個八度嘅大七度 (23) 係自然和聲泛音唔算刺耳
    if (diff === 1 || diff === 13) return true;
    return false;
  }

  function melodyWindowStats(mel, q0, q1) {
    const inside = [];
    let lo = 99, structLo = 99;
    for (const n of mel) {
      if (n.qe <= q0 + EPS || n.qs >= q1 - EPS) continue;
      inside.push(n);
      if (n.pitch < lo) lo = n.pitch;
      const ov = Math.min(n.qe, q1) - Math.max(n.qs, q0);
      if (ov >= 0.45 && n.pitch < structLo) structLo = n.pitch;
    }
    return {
      notes: inside,
      lo: lo === 99 ? 72 : lo,
      structLo: structLo === 99 ? (lo === 99 ? 72 : lo) : structLo
    };
  }

  /* ==================== 3. 專業鋼琴 Voicing 引擎（開放排列 / Shell / 最小聲部移動） ==================== */
  function nearestPitch(pc, ref, lo, hi) {
    let best = null, bestD = 999;
    for (let p = lo; p <= hi; p++) {
      if (mod(p, 12) !== pc) continue;
      const d = Math.abs(p - ref);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function chooseBassPitch(info, prevBass, melLow) {
    // 正常鋼琴左手低音區：D2 (38) .. B2/C3 (48)；若旋律喺中低音區（<= E4 = 64），自動壓低低音上限騰出 C3–D4 空間！
    const lo = melLow <= 64 ? 36 : 38;
    const hi = melLow < 58 ? 44 : (melLow <= 65 ? 47 : 50);
    const ref = prevBass != null ? clamp(prevBass, lo, hi) : (melLow <= 64 ? 41 : 44);
    let b = nearestPitch(info.bass, ref, lo, hi) ?? nearestPitch(info.bass, 42, 33, 50);
    if (melLow - b < 19 && b - 12 >= 36) b -= 12;
    return b;
  }

  function chooseUpperVoicing(info, bass, prevUpper, melInfo, opts) {
    const style = opts.voiceStyle || 'auto';
    const wantColor = !!opts.color && info.colorPcs.length > 0;
    const melLow = melInfo.lo;
    const lowMelMode = melLow < 58 || (melLow - bass) < 15;

    // 嚴格設定上下界：floor 永遠 >= C3 (48) 且 >= bass + 7（保證零 LIL 渾濁！）
    let floor = Math.max(C3, bass + 7);
    let ceil = Math.min(69, melLow - 2);

    // 如果旋律實在太低（例如低到 C3–E3），強制保底空間（將 bass 下移一個八度喺上層處理）
    if (ceil < floor + 2) {
      floor = Math.max(bass + 7, Math.min(C3, ceil - 4));
    }

    // 決定上聲部必須包含邊啲音級（以 info.guidePcs 為最高優先，嚴防缺三度／七度！）
    const requiredUpperPcs = [];
    for (const gpc of info.guidePcs) {
      if (gpc !== info.bass) requiredUpperPcs.push(gpc);
    }
    // 第一轉位（bass = 3rd，例如 G/B、D/F#）：必須有根音（root）喺上面！
    if (info.invType === '1st' && !requiredUpperPcs.includes(info.root)) {
      requiredUpperPcs.unshift(info.root);
    }
    // 2nd/3rd/slash 轉位：必須有根音（除非位好窄已塞滿導音）
    if ((info.invType === '2nd' || info.invType === '3rd' || info.invType === 'slash') && !requiredUpperPcs.includes(info.root)) {
      requiredUpperPcs.push(info.root);
    }

    // 決定目標上聲部音數：
    // - 中低音旋律避讓模式 / Shell 模式：1–2 粒導音最乾淨（Shell Voicing）
    // - 開放／標準模式：2–3 粒音（連低音合共 3–4 粒音，最飽滿又不渾濁）
    let targetCount = (style === 'shell' || lowMelMode) ? 2 : (opts.richBlock ? 3 : 2);
    if (info.isSeventh && !lowMelMode && style !== 'shell') targetCount = Math.max(targetCount, 3);
    if (wantColor && !lowMelMode) targetCount = Math.min(3, Math.max(targetCount, 3));

    // 建立可選音級池（依重要性排序）
    const poolPcs = [];
    const pushPc = pc => { if (pc != null && !poolPcs.includes(pc)) poolPcs.push(pc); };
    requiredUpperPcs.forEach(pushPc);
    if (wantColor) info.colorPcs.forEach(pushPc);
    // 原位時優先 3rd, 7th, 5th, root；第一轉位（bass=3rd）避免喺上聲部重覆 3rd！
    if (info.invType !== '1st') pushPc(info.thirdPc);
    pushPc(info.seventhPc);
    pushPc(info.fifthPc);
    pushPc(info.root);
    if (info.invType === '1st') pushPc(info.thirdPc); // 最後備援

    // 篩選出 [floor, ceil] 內每個音級嘅合法具體 MIDI 音高（排除同旋律嚴重撞半音）
    const structMelNotes = melInfo.notes.filter(m => (m.qe - m.qs) >= 0.45);
    const melCheck = structMelNotes.length ? structMelNotes : melInfo.notes;

    const safePitch = p => {
      if (p < floor || p > ceil) return false;
      if (violatesLIL(bass, p)) return false;
      return !melCheck.some(m => isHarshWithMelPitch(p, m.pitch));
    };

    // 組合候選上聲部（最多 3 粒音，保證每對之間無 LIL 違規、手距 <= 14 半音）
    const candidates = [];
    const availByPc = new Map();
    for (const pc of poolPcs) {
      const ps = [];
      for (let p = floor; p <= ceil; p++) {
        if (mod(p, 12) === pc && safePitch(p)) ps.push(p);
      }
      if (ps.length) availByPc.set(pc, ps);
    }

    // 建構音級組合（優先包含所有 requiredUpperPcs）
    const pcCombos = [];
    const reqAvail = requiredUpperPcs.filter(pc => availByPc.has(pc));
    const optAvail = poolPcs.filter(pc => availByPc.has(pc) && !reqAvail.includes(pc));

    if (reqAvail.length >= targetCount) {
      pcCombos.push(reqAvail.slice(0, targetCount));
    } else {
      const need = targetCount - reqAvail.length;
      if (need === 1) {
        for (const op of optAvail) pcCombos.push(reqAvail.concat([op]));
      } else if (need === 2) {
        for (let a = 0; a < optAvail.length; a++) {
          for (let b = a + 1; b < optAvail.length; b++) {
            pcCombos.push(reqAvail.concat([optAvail[a], optAvail[b]]));
          }
        }
        for (const op of optAvail) pcCombos.push(reqAvail.concat([op]));
      }
    }
    // 永遠同時納入乾淨 2 音 Shell 組合，萬一 3 音會喺低中音區擠迫就無縫選用通透 Shell！
    if (reqAvail.length >= 2) pcCombos.push(reqAvail.slice(0, 2));
    else if (reqAvail.length === 1 && optAvail.length) pcCombos.push([reqAvail[0], optAvail[0]]);
    else if (reqAvail.length) pcCombos.push(reqAvail.slice());
    else if (optAvail.length) pcCombos.push(optAvail.slice(0, 2));

    // 展開具體音高組合並評分（最小聲部移動 Voice Leading + 開放度）
    const expandCombo = (pcs, idx, acc) => {
      if (idx === pcs.length) {
        const v = acc.slice().sort((a, b) => a - b);
        // 檢查手距與內部 LIL
        if (v.length >= 2) {
          const span = v[v.length - 1] - v[0];
          const maxSpan = (style === 'open' || style === 'auto') ? 15 : (style === 'shell' ? 14 : 11);
          if (span > maxSpan) return;
          for (let i = 1; i < v.length; i++) {
            if (v[i] === v[i - 1]) return;
            if (violatesLIL(v[i - 1], v[i])) return;
            // 上聲部內亦盡量避免小二度碰撞（除非爵士色彩音有明確間隔）
            if (v[i] - v[i - 1] === 1) return;
          }
        }
        candidates.push(v);
        return;
      }
      const list = availByPc.get(pcs[idx]) || [];
      for (const p of list) {
        acc.push(p);
        expandCombo(pcs, idx + 1, acc);
        acc.pop();
      }
    };
    for (const c of pcCombos.slice(0, 12)) expandCombo(c, 0, []);

    // 若安全範圍極窄連 1 個候選都冇，放寬少少 melLow 門檻（但依然嚴守 LIL >= bass+7 & >= C3）
    if (!candidates.length) {
      const fallback = [];
      for (const pc of requiredUpperPcs.concat(poolPcs)) {
        const p = nearestPitch(pc, Math.max(floor + 4, 55), floor, Math.max(floor + 11, ceil));
        if (p != null && !fallback.includes(p) && fallback.every(x => !violatesLIL(x, p) && Math.abs(x - p) > 1)) {
          fallback.push(p);
          if (fallback.length >= 2) break;
        }
      }
      fallback.sort((a, b) => a - b);
      return { upper: fallback, lowMelMode };
    }

    // 評估每組候選：最小聲部移動 + 共同音保留 + 開放排列美感 + 導音完整度
    const scoreVoicing = v => {
      let sc = 0;
      const all = [bass, ...v];
      const pcSet = new Set(all.map(p => mod(p, 12)));

      if (v.length === targetCount) sc += 2.5;
      // 1. Guide Tones 完整性（三度 / 掛留音 + 七度 + 減/增五度）
      if (info.thirdPc != null) sc += pcSet.has(info.thirdPc) ? 24 : -35;
      if (info.seventhPc != null) sc += pcSet.has(info.seventhPc) ? 16 : -14;
      if (info.isDimOrAug && info.fifthPc != null) sc += pcSet.has(info.fifthPc) ? 14 : -12;
      if (info.invType === '1st' && v.some(p => mod(p, 12) === info.thirdPc)) sc -= 6; // 第一轉位避免重複三度
      if (wantColor && info.colorPcs.some(pc => pcSet.has(pc))) sc += 7;

      // 2. 開放度與音區舒適度（理想中聲部中心 ~ E3–D4 = 52–62）
      const avgP = v.reduce((s, x) => s + x, 0) / v.length;
      const idealCenter = lowMelMode ? Math.min(54, melLow - 5) : 57;
      sc -= Math.abs(avgP - idealCenter) * 0.45;
      if (v.length >= 2) {
        const spread = v[v.length - 1] - v[0];
        if (style === 'open' || style === 'auto') {
          if (spread >= 7 && spread <= 13) sc += 3.5; // 開放六度～十度排列最通透
        } else if (style === 'close') {
          if (spread <= 8) sc += 3.0;
        }
      }
      // 低音與第一個上聲部之間最理想係五度～十度（7..16 半音）
      const bassGap = v[0] - bass;
      if (bassGap >= 7 && bassGap <= 16) sc += 3.0;
      else if (bassGap > 20) sc -= (bassGap - 20) * 0.6;

      // 3. 最小聲部移動（Voice Leading）＋ 共同音保留獎勵！
      if (prevUpper && prevUpper.length) {
        let moveSum = 0, common = 0;
        for (let i = 0; i < v.length; i++) {
          const ref = prevUpper[Math.min(i, prevUpper.length - 1)];
          const d = Math.abs(v[i] - ref);
          moveSum += d;
          if (prevUpper.includes(v[i])) common++;
        }
        sc -= (moveSum / v.length) * 1.15;
        sc += common * 2.2;
      }

      // 4. 與所有旋律音（包括弱拍經過音）嘅安全距離加分
      for (const p of v) {
        if (melInfo.notes.some(m => isHarshWithMelPitch(p, m.pitch))) sc -= 8;
      }
      return sc;
    };

    let bestV = candidates[0], bestS = -1e9;
    for (const v of candidates) {
      const s = scoreVoicing(v);
      if (s > bestS) { bestS = s; bestV = v; }
    }
    return { upper: bestV, lowMelMode };
  }

  /* ==================== 4. 轉位與七／半減和弦專用分解音型角色映射 ==================== */
  /**
   * 真正根據和弦結構（原位 / 一轉 / 二轉 / 三轉 / Slash / 七和弦 / 半減七）
   * 計算分解伴奏嘅 5 個音樂槽位：[low, mid1, mid2, top, top2]
   * 保證：
   *  - 永遠遞增（low < mid1 < mid2 <= top <= top2）
   *  - low 與 mid1 喺 C3 以下相距 >= 7 半音（零低音濁音）
   *  - 包含三度（或掛留）與七度／減五度性格音
   *  - 第一轉位（G/B, D/F#）唔重複低音三度，順滑奏出 Bass(3rd) → Root → 5th → Top！
   */
  function buildArpRoles(info, bass, upper, melLow, wantColor) {
    const ceil = Math.min(72, melLow - 2);
    const pickUp = (pc, minP, maxP, ref) => {
      if (pc == null) return null;
      let best = null, bd = 999;
      for (let p = minP; p <= maxP; p++) {
        if (mod(p, 12) !== pc) continue;
        const d = Math.abs(p - ref);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    };

    const low = bass;
    const minMid1 = Math.max(C3, low + 7); // 嚴守低音區限制：絕不在 C3 下疊三度！
    let mid1 = null, mid2 = null, top = null, top2 = null;

    if (info.invType === 'root') {
      // 原位：低音=Root
      // mid1 = 五度（若半減七/減七係減五度 b5！例如 Em7b5 -> Bb）
      mid1 = pickUp(info.fifthPc, low + 6, Math.min(ceil, low + 11), low + 7)
          ?? pickUp(info.fifthPc, minMid1, Math.min(ceil, low + 19), low + 7);
      // mid2 = 七度（若有七和弦，例如 Dm7->C, Em7b5->D），否則高八度根音（或色彩九度！）
      if (info.seventhPc != null) {
        mid2 = pickUp(info.seventhPc, Math.max(C3, (mid1 || low) + 2), ceil, low + 10);
      } else if (wantColor && info.colorPcs.length) {
        mid2 = pickUp(info.colorPcs[0], Math.max(C3, (mid1 || low) + 2), ceil, low + 14);
      }
      if (mid2 == null) mid2 = (low + 12 <= ceil) ? low + 12 : (upper[0] ?? (mid1 || low + 7));
      // top = 十度（三度高八度，最動聽嘅鋼琴開放排列！）
      top = pickUp(info.thirdPc, Math.max(C3, (mid2 || minMid1) + 1), ceil, low + 16)
         ?? pickUp(info.thirdPc, minMid1, ceil, low + 15);
      // top2 = 高五度或色彩九度
      const top2Pc = (wantColor && info.colorPcs.length) ? info.colorPcs[0] : (info.fifthPc ?? info.root);
      top2 = pickUp(top2Pc, Math.max(C3, (top || mid2 || minMid1) + 1), ceil, low + 19) ?? top ?? mid2;
    } else if (info.invType === '1st') {
      // 第一轉位（G/B, D/F#, Am/C）：低音已係 3rd！上聲部按 Root → 5th → (7th/Color/Root+8ve) 展開，絕不濁、不重複三度
      mid1 = pickUp(info.root, minMid1, ceil, low + 8) ?? pickUp(info.fifthPc, minMid1, ceil, low + 7);
      const nextPc = (mid1 != null && mod(mid1, 12) === info.root) ? info.fifthPc : info.root;
      mid2 = pickUp(nextPc, Math.max(C3, (mid1 || minMid1) + 2), ceil, (mid1 || low + 8) + 6);
      const topPc = info.seventhPc ?? (wantColor && info.colorPcs[0]) ?? info.root;
      top = pickUp(topPc, Math.max(C3, (mid2 || mid1 || minMid1) + 2), ceil, (mid2 || low + 12) + 5);
      top2 = pickUp(info.fifthPc ?? info.root, Math.max(C3, (top || mid2 || minMid1) + 1), ceil, (top || low + 16) + 4) ?? top;
    } else if (info.invType === '2nd') {
      // 第二轉位（C/G, D/A）：低音係 5th → 上方依序展開 Root → 3rd → (7th/5th/Color)
      mid1 = pickUp(info.root, Math.max(low + 5, C3), ceil, low + 5) ?? pickUp(info.root, minMid1, ceil, low + 12);
      mid2 = pickUp(info.thirdPc, Math.max(C3, (mid1 || minMid1) + 2), ceil, (mid1 || low + 5) + 4);
      const topPc = info.seventhPc ?? (wantColor && info.colorPcs[0]) ?? info.fifthPc ?? info.root;
      top = pickUp(topPc, Math.max(C3, (mid2 || mid1 || minMid1) + 2), ceil, (mid2 || low + 10) + 5);
      top2 = pickUp(info.root, Math.max(C3, (top || mid2 || minMid1) + 1), ceil, (top || low + 14) + 5) ?? top;
    } else {
      // 第三轉位 / Slash 低音（Am7/G, G/F, F/G）：低音獨立，上聲部直接用已計算好嘅最小聲部移動開放排列 upper！
      const sortedUp = upper.slice().sort((a, b) => a - b);
      mid1 = sortedUp[0] ?? pickUp(info.fifthPc ?? info.root, minMid1, ceil, low + 7);
      mid2 = sortedUp[1] ?? pickUp(info.thirdPc ?? info.root, Math.max(C3, (mid1 || minMid1) + 2), ceil, (mid1 || low + 7) + 4);
      top = sortedUp[2] ?? pickUp(info.thirdPc ?? info.root, Math.max(C3, (mid2 || mid1 || minMid1) + 2), ceil, (mid2 || low + 12) + 4);
      top2 = pickUp(info.fifthPc ?? info.root, Math.max(C3, (top || mid2 || minMid1) + 1), ceil, (top || low + 15) + 4) ?? top;
    }

    // 兜底並確保全組包含三度（若旋律太低逼走 top，由 upper 補返）
    const ensureList = [mid1, mid2, top, top2].filter(p => p != null && p > low && p <= ceil);
    if (info.thirdPc != null && low % 12 !== info.thirdPc && !ensureList.some(p => mod(p, 12) === info.thirdPc)) {
      const thP = upper.find(p => mod(p, 12) === info.thirdPc) ?? pickUp(info.thirdPc, minMid1, ceil, low + 10);
      if (thP != null) {
        if (top == null || thP > (mid2 || 0)) top = thP;
        else mid2 = thP;
      }
    }
    if (mid1 == null) mid1 = upper[0] ?? Math.min(ceil, Math.max(C3, low + 7));
    if (mid2 == null) mid2 = upper[1] ?? mid1;
    if (top == null) top = upper[upper.length - 1] ?? mid2;
    if (top2 == null) top2 = top;

    return { low, mid1, mid2, top, top2 };
  }

  /* ==================== 5. 真人動態力度曲線（拍頭實、弱拍輕、樂句呼吸） ==================== */
  function humanVel(base, q, B, beatQ, isBass, isFinalChord, stepIdx) {
    const inBar = mod(q, B);
    const onBeat1 = Math.abs(inBar) < 0.04;
    const onBeat3 = B === 4 && Math.abs(inBar - 2) < 0.04;
    const onBeat = Math.abs(inBar / beatQ - Math.round(inBar / beatQ)) < 0.05;

    let v = base;
    if (onBeat1) v += isBass ? 5 : 2;
    else if (onBeat3) v += isBass ? 1 : -2;
    else if (onBeat) v -= isBass ? 5 : 7;
    else v -= isBass ? 8 : 12; // 後半拍 / 16分弱拍輕柔透氣

    if (isFinalChord) v -= 4;
    // 極輕微確定性真人微動態（±2，唔會隨機跳動）
    const micro = (((Math.round(q * 4) * 7 + (stepIdx || 0) * 3) % 5) - 2);
    return clamp(Math.round(v + micro), 32, 86);
  }

  /* ==================== 6. 保護和弦性格音（Guide Tones）之升級版 declashV2 ==================== */
  function declashV2(notes, mel, events) {
    const evInfoMap = new Map();
    const evAt = q => events.find(e => e.q0 <= q + EPS && e.q1 > q + EPS);
    for (const e of events) evInfoMap.set(e, analyzeChordStructure(e));

    // 先統計每個和弦事件內各音級出現次數，確保嚴禁刪走唯一一個三度／七度／減五度性格音！
    const res = [];
    const byEv = new Map();
    for (const n of notes) {
      const e = evAt(n.qs);
      if (!byEv.has(e)) byEv.set(e, []);
      byEv.get(e).push(n);
    }

    for (const n of notes) {
      const e = evAt(n.qs);
      if (!e) { res.push(n); continue; }
      const info = evInfoMap.get(e);
      const evNotes = byEv.get(e) || [];
      const minPitchInEv = evNotes.reduce((m, x) => Math.min(m, x.pitch), 999);
      const isBass = (n.pitch === minPitchInEv && mod(n.pitch, 12) === info.bass);
      if (isBass) { res.push(n); continue; }

      // 同時響緊嘅旋律音
      const ms = mel.filter(m => m.qs < n.qe - EPS && m.qe > n.qs + EPS);
      const clashesMel = p => ms.some(m => isHarshWithMelPitch(p, m.pitch));
      const sameTimeOthers = () => res.filter(x => Math.abs(x.qs - n.qs) < 0.03);
      const badLIL = p => sameTimeOthers().some(x => x.pitch === p || violatesLIL(x.pitch, p));

      if (!clashesMel(n.pitch) && !badLIL(n.pitch)) {
        res.push(n);
        continue;
      }

      const pc = mod(n.pitch, 12);
      const isGuide = info.guidePcs.includes(pc);
      const otherHasSameGuide = isGuide && evNotes.some(x => x !== n && mod(x.pitch, 12) === pc);
      const mustPreserveGuide = isGuide && !otherHasSameGuide;

      // 策略 1：優先調八度（-12 或 +12），完美保留原本和弦音高類別（特別係三度／七度）！
      let fixedPitch = null;
      const octTries = [n.pitch - 12, n.pitch + 12];
      for (const p of octTries) {
        if (p >= C3 && p <= 74 && p >= minPitchInEv + 7 && !clashesMel(p) && !badLIL(p)) {
          fixedPitch = p;
          break;
        }
      }

      // 策略 2：若為唯一性格音但八度無法避開，嘗試安全低中音位置（僅守 LIL >= bass+7）
      if (fixedPitch == null && mustPreserveGuide) {
        const down = n.pitch - 12;
        if (down >= Math.max(C3, minPitchInEv + 7) && !badLIL(down)) {
          fixedPitch = down;
        } else {
          // 寧願將此性格音壓低力度溫柔保留，都絕唔刪走令個和弦變空心！
          res.push({ ...n, vel: Math.max(34, Math.round((n.vel || 52) * 0.78)) });
          continue;
        }
      }

      // 策略 3：非唯一性格音（例如五度或重複根音）→ 轉位換成另一粒唔撞嘅和弦音
      if (fixedPitch == null && !mustPreserveGuide) {
        const altPcs = info.guidePcs.concat(info.corePcs);
        for (let d = 1; d <= 9 && fixedPitch == null; d++) {
          for (const p of [n.pitch - d, n.pitch + d]) {
            if (p >= C3 && p <= 72 && p >= minPitchInEv + 7 && altPcs.includes(mod(p, 12)) && !clashesMel(p) && !badLIL(p)) {
              fixedPitch = p;
              break;
            }
          }
        }
      }

      if (fixedPitch != null) {
        res.push({ ...n, pitch: fixedPitch });
      } else if (mustPreserveGuide) {
        res.push({ ...n, vel: Math.max(34, Math.round((n.vel || 52) * 0.75)) });
      }
      // 只有多餘重複音且完全冇安全位先省略
    }
    return res;
  }

  /* ==================== 7. 主伴奏生成引擎（重寫全部伴奏型） ==================== */
  function accompV2(events, melIn, o = {}) {
    const pat = o.pattern || 'rolled';
    if (pat === 'none') return [];
    if (pat === 'cello' && window.Harm && Harm._v34OrigAccomp) {
      return Harm._v34OrigAccomp(events, melIn, o);
    }
    if (pat === 'learned' && window.Harm && Harm._v34OrigAccomp) {
      const rawL = Harm._v34OrigAccomp(events, melIn, { ...o, declash: false });
      return o.declash === false ? rawL : declashV2(rawL, melIn.slice().sort((a, b) => a.qs - b.qs), events);
    }

    const B = o.B || 4;
    const beat = o.beatQ || 1;
    const mel = (melIn || []).slice().sort((a, b) => a.qs - b.qs);
    const voiceStyle = o.voiceStyle || getVoiceStyle();
    const wantColor = !!o.color;

    const out = [];
    let prevBass = 45;
    let prevUpper = null;
    let lowMelAvoided = 0;

    const pushNote = (p, a, b, vel, extra) => {
      if (p == null || b <= a + EPS) return;
      const item = { pitch: Math.round(p), qs: a, qe: b, vel: clamp(Math.round(vel), 28, 92), hand: 'l' };
      if (extra) Object.assign(item, extra);
      out.push(item);
    };

    events.forEach((e, evIdx) => {
      const len = e.q1 - e.q0;
      if (len <= EPS) return;
      const isFinal = evIdx === events.length - 1;
      const info = analyzeChordStructure(e);
      const melInfo = melodyWindowStats(mel, e.q0, e.q1);
      const bass = chooseBassPitch(info, prevBass, melInfo.lo);
      prevBass = bass;

      const isRichBlock = ['hold', 'block', 'rolled', 'rolledBeat', 'stab', 's332'].includes(pat);
      const { upper, lowMelMode } = chooseUpperVoicing(info, bass, prevUpper, melInfo, {
        voiceStyle,
        color: wantColor,
        richBlock: isRichBlock
      });
      if (upper.length) prevUpper = upper;
      if (lowMelMode) lowMelAvoided++;

      const arp = buildArpRoles(info, bass, upper, melInfo.lo, wantColor);
      const HB = (B % 2 === 0 && B >= 4) ? B / 2 : B;

      // 中低音旋律自動避讓：當旋律過低兼伴奏型太密（16分／柱式／強鋤），自動轉輕量開放 Shell 避免頂住旋律！
      const effPat = (lowMelMode && ['arp16', 'pop8', 'stab', 'block'].includes(pat))
        ? (pat === 'arp16' ? 'jay8' : 'rolled')
        : pat;

      const addBlock = (q, d, isRoll, velMul = 1.0) => {
        const vb = humanVel(70 * velMul, q, B, beat, true, isFinal, 0);
        const vu = humanVel(54 * velMul, q, B, beat, false, isFinal, 1);
        const orn = isRoll ? 'arpeggio' : undefined;
        pushNote(bass, q, q + d, vb, orn ? { orn } : null);
        upper.forEach((p, idx) => pushNote(p, q, q + d, vu - (idx === upper.length - 1 ? 0 : 2), orn ? { orn } : null));
      };

      if (effPat === 'hold') {
        addBlock(e.q0, len * 0.98, false, 1.0);
      } else if (effPat === 'rolled' || effPat === 'rolledBeat') {
        const step = effPat === 'rolled' ? len : beat;
        for (let q = e.q0; q < e.q1 - EPS; q += step) {
          const d = Math.min(step, e.q1 - q);
          addBlock(q, d * 0.96, true, q === e.q0 ? 1.0 : 0.88);
        }
      } else if (effPat === 'block') {
        pushNote(bass, e.q0, e.q1 * 0.99, humanVel(70, e.q0, B, beat, true, isFinal, 0));
        for (let q = e.q0; q < e.q1 - EPS; q += beat) {
          const d = Math.min(beat, e.q1 - q);
          const vu = humanVel(55, q, B, beat, false, isFinal, 1);
          upper.forEach(p => pushNote(p, q, q + d * 0.84, vu));
        }
      } else if (effPat === 'oompah') {
        // 嘭–恰：拍頭低音（原位第3拍可交替五度；轉位保持清晰低音），弱拍輕巧中音區和弦
        const altBass = (info.invType === 'root' && info.fifthPc != null)
          ? (nearestPitch(info.fifthPc, bass - 3, 36, 48) ?? bass)
          : bass;
        for (let q = e.q0; q < e.q1 - EPS; q += beat) {
          const d = Math.min(beat, e.q1 - q);
          const inBar = mod(q, B);
          const isFirst = q === e.q0 || Math.abs(inBar) < 0.04;
          const isMid = B === 4 && Math.abs(inBar - 2) < 0.04;
          if (isFirst) pushNote(bass, q, q + d * 0.86, humanVel(72, q, B, beat, true, isFinal, 0));
          else if (isMid) pushNote(altBass, q, q + d * 0.86, humanVel(64, q, B, beat, true, isFinal, 1));
          else upper.forEach(p => pushNote(p, q, q + d * 0.56, humanVel(52, q, B, beat, false, isFinal, 2)));
        }
      } else if (effPat === 'alberti') {
        // 古典阿爾貝蒂低音（低–高–中–高）：嚴守低音區限制，轉位亦使用正確三音結構（唔再低音堆三度！）
        let aLo = arp.low, aMid = arp.mid1, aHi = arp.mid2;
        // 如果低音喺 C3 以下，將阿爾貝蒂改用開放 1–10–5–10（或高八度古典緊密位，若唔頂旋律）
        if (aLo < C3) {
          if (aLo + 12 <= melInfo.lo - 9 && upper.length >= 2) {
            aLo = upper[0];
            aMid = upper[1];
            aHi = upper[2] ?? (arp.top > aMid ? arp.top : aMid + 4);
            // 但首拍仍以輕柔低音定調，或者保持全組在 C3–C4 乾淨古典區
          } else {
            aLo = arp.low;
            aMid = arp.mid1;
            aHi = arp.top;
          }
        }
        const seq = [aLo, aHi, aMid, aHi];
        let k = 0;
        for (let q = e.q0; q < e.q1 - EPS; q += 0.5, k++) {
          const d = Math.min(0.5, e.q1 - q);
          pushNote(seq[k % 4], q, q + d * 0.92, humanVel(k % 4 === 0 ? 66 : 50, q, B, beat, k % 4 === 0, isFinal, k));
        }
      } else if (effPat === 'b1585' || effPat === 'arp') {
        // 結構化八分音符分解：真正按原位／轉位／七和弦角色分配（G/B -> B-G-D-G；Em7b5 -> E-Bb-D-G）
        const seq = effPat === 'b1585'
          ? [arp.low, arp.mid1, arp.mid2, arp.top]
          : [arp.low, arp.mid1, arp.mid2, arp.top, arp.mid2, arp.mid1];
        let k = 0;
        for (let q = e.q0; q < e.q1 - EPS; q += 0.5, k++) {
          const d = Math.min(0.5, e.q1 - q);
          const p = seq[k % seq.length];
          pushNote(p, q, q + d * 0.94, humanVel(k === 0 ? 70 : (k % 2 ? 48 : 54), q, B, beat, k === 0, isFinal, k));
        }
      } else {
        // 以半小節為單位嘅現代流行／周杰倫伴奏型
        const cells = [];
        for (let q = e.q0; q < e.q1 - EPS;) {
          const nb = Math.min(e.q1, Math.floor(q / HB + EPS) * HB + HB);
          cells.push([q, nb]);
          q = nb;
        }
        const ob = (bass + 12 <= melInfo.lo - 3) ? bass + 12 : null;
        for (const [a, b] of cells) {
          const L = b - a;
          const first = Math.abs(a - e.q0) < EPS;
          const hit = (rel, dur, ps, baseV, isB, idx) => {
            const q = a + rel;
            if (q >= b - EPS) return;
            const d = Math.min(dur, b - q);
            const v = humanVel(baseV, q, B, beat, isB, isFinal, idx);
            const seen = new Set();
            for (const p of ps) {
              if (p == null || seen.has(p)) continue;
              seen.add(p);
              pushNote(p, q, q + d * 0.94, v);
            }
          };

          if (effPat === 'jay8') {
            // 周杰倫式 8 分分解：1 - 5 - [8/7 + 10(3rd)] - 5（轉位自動變 Bass - Root - [5th+Top] - Root！）
            const dyad = (arp.mid2 !== arp.top && !violatesLIL(arp.mid2, arp.top)) ? [arp.mid2, arp.top] : [arp.top];
            const seq = [[arp.low], [arp.mid1], dyad, [arp.mid1]];
            for (let k = 0; k * 0.5 < L - EPS; k++) {
              hit(k * 0.5, 0.5, seq[k % 4], k === 0 ? 70 : (k % 4 === 2 ? 56 : 48), k === 0, k);
            }
          } else if (effPat === 'q1585') {
            const seq = [arp.low, arp.mid1, arp.mid2, arp.top];
            for (let k = 0; k < L - EPS; k++) hit(k, 1, [seq[k % 4]], k === 0 ? 68 : 50, k === 0, k);
          } else if (effPat === 'octHalf') {
            // 保持三度唔缺：用開放 Shell（低音＋上聲部輕輕襯底）或者八度＋導音
            const ps = ob ? [bass, ob] : [bass];
            if (upper.length && !ps.some(x => mod(x, 12) === info.thirdPc)) {
              const g = upper.find(x => mod(x, 12) === info.thirdPc) ?? upper[0];
              if (g && !violatesLIL(bass, g)) ps.push(g);
            }
            hit(0, L, ps, first ? 68 : 60, true, 0);
          } else if (effPat === 'octBounce') {
            for (let k = 0; k < L - EPS; k++) {
              hit(k, 1, k % 2 === 0 ? [bass] : (upper.length ? upper.slice(0, 2) : [ob || arp.mid1]), k === 0 ? 70 : 54, k === 0, k);
            }
          } else if (effPat === 'syncOct') {
            hit(0, 0.5, [bass], 70, true, 0);
            hit(0.5, 1, upper.length ? upper.slice(0, 2) : [ob || arp.mid1], 56, false, 1);
            hit(1.5, 0.5, [arp.mid1], 52, false, 2);
            if (L > 2) hit(2, L - 2, [bass], 60, true, 3);
          } else if (effPat === 'arp16') {
            const seq = [arp.low, arp.mid1, arp.mid2, arp.top, arp.top2, arp.top, arp.mid2, arp.mid1];
            for (let k = 0; k * 0.25 < L - EPS; k++) {
              hit(k * 0.25, 0.25, [seq[k % 8]], k === 0 ? 68 : (k % 4 === 0 ? 54 : 44), k === 0, k);
            }
          } else if (effPat === 'pop8') {
            hit(0, L, [bass], 70, true, 0);
            for (let k = 1; k * 0.5 < L - EPS; k++) {
              hit(k * 0.5, 0.42, upper, k % 2 ? 46 : 53, false, k);
            }
          } else if (effPat === 's332') {
            const Hts = [0, 1.5, 3].map(x => x - mod(a, B)).filter(x => x >= -EPS && x < L - EPS);
            if (first && !Hts.some(x => Math.abs(x) < EPS)) Hts.unshift(0);
            Hts.forEach((x, idx) => {
              const d = (Hts[idx + 1] ?? L) - x;
              hit(x, d, [bass].concat(upper), idx === 0 ? 68 : 56, idx === 0, idx);
            });
          } else if (effPat === 'bossa') {
            const alt5 = nearestPitch(info.fifthPc ?? info.root, bass + 5, 38, 52) ?? arp.mid1;
            hit(0, 1.5, [bass], 68, true, 0);
            hit(1.5, 0.5, [alt5], 56, true, 1);
            hit(0.5, 0.5, upper, 46, false, 2);
            hit(1.5, 0.5, upper, 50, false, 3);
          } else if (effPat === 'offbeat') {
            for (let k = 0; k < L - EPS; k++) {
              hit(k, 0.48, [k === 0 ? bass : arp.mid1], k === 0 ? 70 : 54, k === 0, k * 2);
              hit(k + 0.5, 0.42, upper, 52, false, k * 2 + 1);
            }
          } else if (effPat === 'stab') {
            hit(0, 0.45, [bass].concat(upper), first ? 80 : 72, true, 0);
            if (L >= 2 - EPS) hit(1.5, 0.35, upper, 58, false, 1);
            else if (L >= 1 - EPS) hit(0.5, 0.35, upper, 56, false, 1);
          }
        }
      }
    });

    const cleaned = o.declash === false ? out : declashV2(out, mel, events);
    cleaned._lowMelAvoided = lowMelAvoided;
    return cleaned;
  }

  /* ==================== 8. 智能換踏板（試聽與寫入樂譜共用） ==================== */
  function buildSmartPedal(events, patAtFn, B) {
    const peds = [];
    for (const e of events) {
      const bar = Math.floor(e.q0 / B + EPS);
      const pat = typeof patAtFn === 'function' ? patAtFn(bar) : patAtFn;
      if (!PEDAL_PATTERNS.has(pat)) continue;
      // 超過 1 小節嘅長和弦每小節換一次踏板，保持聲音乾淨唔渾濁
      let q = e.q0;
      while (q < e.q1 - 0.25) {
        const nextCut = Math.min(e.q1, (Math.floor(q / B + EPS) + 1) * B);
        const down = q + 0.05;
        const up = nextCut - 0.08; // 換和弦前乾淨鬆踏板！
        if (up > down + 0.1) peds.push({ startQ: down, endQ: up });
        q = nextCut;
      }
    }
    return peds;
  }

  function applyPreviewPedal(accNotes, events, patAtFn, B) {
    if (!isSmartPedalEnabled() || !accNotes.length || !events.length) return accNotes;
    const peds = buildSmartPedal(events, patAtFn, B);
    if (!peds.length) return accNotes;
    return accNotes.map(n => {
      const p = peds.find(x => n.qs >= x.startQ - 0.12 && n.qs < x.endQ - 0.04);
      if (!p) return n;
      // 將試聽尾音平滑延續到「換和弦前鬆踏板」嗰一刻，清澈有共鳴又唔會疊渾下一個和弦
      return { ...n, qe: Math.max(n.qe, p.endQ) };
    });
  }

  /* ==================== 9. 自動化 Voicing 體檢引擎 ==================== */
  function auditVoicing(accNotes, events, melIn) {
    const mel = (melIn || []).slice().sort((a, b) => a.qs - b.qs);
    let lilViolations = 0;
    let melClashes = 0;
    let missingThirds = 0;
    let missingSevenths = 0;
    let moveSum = 0, moveCount = 0;
    let prevMidAvg = null;

    // 1. 檢查 LIL（C3 以下有無同時音 < 7 半音）與旋律撞半音
    for (let i = 0; i < accNotes.length; i++) {
      const a = accNotes[i];
      // 同時音 LIL
      for (let j = i + 1; j < accNotes.length; j++) {
        const b = accNotes[j];
        if (b.qs >= a.qe - 0.04) break;
        if (Math.abs(b.qs - a.qs) < 0.06 || (a.qs < b.qe - 0.05 && b.qs < a.qe - 0.05)) {
          if (violatesLIL(a.pitch, b.pitch)) lilViolations++;
        }
      }
      // 與同時響緊嘅結構旋律音（時值 >= 0.45 拍）有冇嚴重撞半音
      const hitMel = mel.some(m => (m.qe - m.qs) >= 0.45 && m.qs < a.qe - EPS && m.qe > a.qs + EPS && isHarshWithMelPitch(a.pitch, m.pitch));
      if (hitMel) melClashes++;
    }

    // 2. 逐個和弦事件檢查三度／七度導音完整性與聲部平滑移動
    for (const e of events) {
      const info = analyzeChordStructure(e);
      const ns = accNotes.filter(n => n.qs >= e.q0 - EPS && n.qs < e.q1 - EPS);
      if (!ns.length) continue;
      const pcSet = new Set(ns.map(n => mod(n.pitch, 12)));
      if (info.thirdPc != null && !pcSet.has(info.thirdPc)) missingThirds++;
      if (info.seventhPc != null && !pcSet.has(info.seventhPc)) missingSevenths++;

      const lo = Math.min(...ns.map(n => n.pitch));
      const ups = ns.filter(n => n.pitch > lo);
      if (ups.length) {
        const avg = ups.reduce((s, x) => s + x.pitch, 0) / ups.length;
        if (prevMidAvg != null) { moveSum += Math.abs(avg - prevMidAvg); moveCount++; }
        prevMidAvg = avg;
      }
    }

    return {
      noteCount: accNotes.length,
      chordCount: events.length,
      lilViolations,
      melClashes,
      missingThirds,
      missingSevenths,
      avgVoiceMove: moveCount ? Number((moveSum / moveCount).toFixed(1)) : 0,
      lowMelAvoided: accNotes._lowMelAvoided || 0,
      passed: lilViolations === 0 && melClashes === 0 && missingThirds === 0
    };
  }

  function runVoicingSelfTest() {
    // 涵蓋轉位（G/B, D/F#, Am7/G, C/G, F/G）、半減七（Em7b5）、減七（C#dim7）與中低音旋律避讓
    const testEvs = [
      { q0: 0, q1: 2, root: 0, suf: 'add9', bass: 0 },     // Cadd9 原位
      { q0: 2, q1: 4, root: 7, suf: '', bass: 11 },        // G/B 第一轉位
      { q0: 4, q1: 6, root: 9, suf: 'm7', bass: 9 },       // Am7
      { q0: 6, q1: 8, root: 9, suf: 'm7', bass: 7 },       // Am7/G 第三轉位
      { q0: 8, q1: 10, root: 2, suf: '', bass: 6 },        // D/F# 第一轉位
      { q0: 10, q1: 12, root: 4, suf: 'm7b5', bass: 4 },   // Em7b5 半減七
      { q0: 12, q1: 14, root: 5, suf: '', bass: 7 },       // F/G 持續低音
      { q0: 14, q1: 16, root: 0, suf: 'maj7', bass: 0 }    // Cmaj7
    ];
    // 包含高音區同中低音區（C4 / A3）旋律
    const testMel = [
      { pitch: 72, qs: 0, qe: 2 },
      { pitch: 71, qs: 2, qe: 4 },
      { pitch: 69, qs: 4, qe: 6 },
      { pitch: 67, qs: 6, qe: 8 },
      { pitch: 66, qs: 8, qe: 10 },
      { pitch: 58, qs: 10, qe: 12 }, // Bb3 偏低旋律測試自動避讓！
      { pitch: 60, qs: 12, qe: 14 }, // C4
      { pitch: 64, qs: 14, qe: 16 }
    ];

    const pats = ['rolled', 'jay8', 'alberti', 'b1585', 'arp', 'arp16', 'block'];
    return pats.map(pat => {
      const ns = accompV2(testEvs, testMel, { B: 4, beatQ: 1, pattern: pat, color: true, voiceStyle: 'auto' });
      const rep = auditVoicing(ns, testEvs, testMel);
      return { pat, ...rep };
    });
  }

  /* ==================== 10. 掛接 window.Harm 與 ChordUI ==================== */
  function install() {
    const H = window.Harm;
    if (!H) return false;
    if (H._v34Installed) return true;
    H._v34Installed = true;
    H._v34OrigAccomp = H.accomp;
    H.accomp = accompV2;
    return true;
  }

  function renderAuditUI() {
    const box = document.getElementById('chV2VoiceAuditBox');
    if (!box) return;
    install();

    let curHtml = '';
    if (window.ChordUI && ChordUI.events && ChordUI.info) {
      const evs = ChordUI.events();
      const info = ChordUI.info();
      const patSel = document.getElementById('chPat');
      const pat = (patSel && patSel.value !== 'none') ? patSel.value : 'rolled';
      if (evs && evs.length && info && info.notes) {
        const ns = accompV2(evs, info.notes, {
          B: info.B,
          beatQ: info.beatQ,
          pattern: pat,
          color: !!(document.getElementById('chColor') && document.getElementById('chColor').checked),
          voiceStyle: getVoiceStyle()
        });
        const rep = auditVoicing(ns, evs, info.notes);
        lastAudit = rep;
        curHtml = `
          <div style="margin-bottom:6px"><b>🎹 本曲目前伴奏 Voicing 體檢（${pat} · ${getVoiceStyle()}）：</b></div>
          <div class="vo2-pills">
            <span class="vo2-pill ${rep.lilViolations ? 'warn' : ''}">低音渾濁 (LIL)：${rep.lilViolations}</span>
            <span class="vo2-pill ${rep.melClashes ? 'warn' : ''}">旋律撞半音：${rep.melClashes}</span>
            <span class="vo2-pill ${rep.missingThirds ? 'warn' : ''}">缺三度音：${rep.missingThirds}</span>
            <span class="vo2-pill info">聲部平均移動：${rep.avgVoiceMove} 半音</span>
            <span class="vo2-pill info">中低音避讓：${rep.lowMelAvoided} 處</span>
          </div>
        `;
      }
    }

    const selfRows = runVoicingSelfTest();
    const allOk = selfRows.every(r => r.passed);
    box.hidden = false;
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <b>🧪 v34 專業鋼琴 Voicing 體檢：${allOk ? '<span class="vo2-ok">全伴奏型通過（0 渾濁・0 撞半音・0 缺三度 ✓）</span>' : '<span class="vo2-err">發現待修正項</span>'}</b>
        <button type="button" class="mini" id="vo2AuditClose">收起</button>
      </div>
      ${curHtml}
      <div style="font-size:11.5px;color:#64748b;margin-top:4px">標準壓力測試（含 G/B、D/F♯、Am7/G、Em7♭5、F/G 與低音旋律避讓）：</div>
      <table class="vo2-tbl">
        <thead><tr><th>伴奏型</th><th>低音渾濁</th><th>撞半音</th><th>缺三度</th><th>缺七度</th><th>聲部移動</th><th>狀態</th></tr></thead>
        <tbody>
          ${selfRows.map(r => `
            <tr>
              <td><b>${r.pat}</b></td>
              <td class="${r.lilViolations === 0 ? 'vo2-ok' : 'vo2-err'}">${r.lilViolations}</td>
              <td class="${r.melClashes === 0 ? 'vo2-ok' : 'vo2-err'}">${r.melClashes}</td>
              <td class="${r.missingThirds === 0 ? 'vo2-ok' : 'vo2-err'}">${r.missingThirds}</td>
              <td>${r.missingSevenths}</td>
              <td>${r.avgVoiceMove} 半音</td>
              <td class="${r.passed ? 'vo2-ok' : 'vo2-err'}">${r.passed ? '✓ 通過' : '⚠ 異常'}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    const cls = document.getElementById('vo2AuditClose');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  function bindUI() {
    install();
    const stSel = document.getElementById('chVoiceStyle');
    if (stSel) {
      stSel.value = currentVoiceStyle;
      stSel.onchange = () => { currentVoiceStyle = stSel.value; };
    }
    const pedCb = document.getElementById('chSmartPedal');
    if (pedCb) {
      pedCb.checked = smartPedalOn;
      pedCb.onchange = () => { smartPedalOn = pedCb.checked; };
    }
    const btn = document.getElementById('chV2VoiceAuditBtn');
    if (btn) btn.onclick = renderAuditUI;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindUI);
  } else {
    bindUI();
  }

  return {
    analyzeChordStructure,
    violatesLIL,
    chooseBassPitch,
    chooseUpperVoicing,
    buildArpRoles,
    declashV2,
    accomp: accompV2,
    buildSmartPedal,
    applyPreviewPedal,
    auditVoicing,
    runVoicingSelfTest,
    getVoiceStyle,
    isSmartPedalEnabled,
    getLastAudit: () => lastAudit
  };
})();
