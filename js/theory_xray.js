/* ==================== v63 離線歌曲樂理 X 光分析室 ＋ What-If A/B 換和弦實驗室 (js/theory_xray.js) ====================
   100% 純瀏覽器離線免費運作（零外部依賴、無需 API Key）：
   1. 🎼 古典鋼琴 vs 🎹 流行／爵士雙視角自動偵測與切換分析
   2. 📈 全曲三合一互動張力心電圖（和聲張力 / 旋律張力 / 織體與力度能量 ＋ 高潮 Climax 與反差位標示）
   3. ✨ 逐小節羅馬級數與「神來之筆」偵測（借用和弦、副屬和弦、三全音代理、半音／級進下行低音、持續低音、終止式）與廣東話白話解說
   4. 🎨 旋律音色彩解剖（骨幹音 1/3/5 · 色彩延伸音 7/9/11/13 · 經過音／鄰音／倚音／懸留音）
   5. 🧪 「好和弦式」What-If A/B 換和弦試聽實驗室（原曲版 vs 平庸素顏版 vs 夢幻留白版 vs 戲劇張力／爵士版；支援一鍵套入主譜及偷師去和弦墊）
   =================================================================================================================== */
window.TheoryXray = (() => {
  const $t = id => document.getElementById(id);
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  const PCF = { 0: 0, 7: 1, 2: 2, 9: 3, 4: 4, 11: 5, 6: 6, 1: -5, 8: -4, 3: -3, 10: -2, 5: -1 };
  const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  const FLAT_NAMES  = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

  const CLASSICAL_COMPOSERS_RE = /bach|mozart|beethoven|chopin|schubert|schumann|brahms|liszt|debussy|ravel|haydn|handel|tchaikovsky|rachmanin|kabalevsky|burgm|czerny|clementi|mendelssohn|grieg|satie|scarlatti|prokofiev|bartok|bartók|shostakovich|diabelli|kuhlau|heller/i;
  const CLASSICAL_WORDS_RE = /andantino|andante|allegro|allegretto|adagio|largo|lento|presto|vivace|cantabile|dolce|broader|espress|grazioso|scherzando|maestoso|sub\.|subito|rit\.|rall\.|a\s*tempo/i;

  const CHORD_TEMPLATES = [
    { suf: '',      pcs: [0, 4, 7],       w: 1.00 },
    { suf: 'm',     pcs: [0, 3, 7],       w: 1.00 },
    { suf: '7',     pcs: [0, 4, 7, 10],   w: 0.96 },
    { suf: 'maj7',  pcs: [0, 4, 7, 11],   w: 0.96 },
    { suf: 'm7',    pcs: [0, 3, 7, 10],   w: 0.96 },
    { suf: 'dim',   pcs: [0, 3, 6],       w: 0.92 },
    { suf: 'dim7',  pcs: [0, 3, 6, 9],    w: 0.90 },
    { suf: 'm7b5',  pcs: [0, 3, 6, 10],   w: 0.90 },
    { suf: 'aug',   pcs: [0, 4, 8],       w: 0.88 },
    { suf: 'sus4',  pcs: [0, 5, 7],       w: 0.90 },
    { suf: 'sus2',  pcs: [0, 2, 7],       w: 0.90 },
    { suf: 'add9',  pcs: [0, 2, 4, 7],    w: 0.93 },
    { suf: 'madd9', pcs: [0, 2, 3, 7],    w: 0.92 },
    { suf: '6',     pcs: [0, 4, 7, 9],    w: 0.90 },
    { suf: 'm6',    pcs: [0, 3, 7, 9],    w: 0.90 },
    { suf: 'm9',    pcs: [0, 2, 3, 7, 10],w: 0.91 },
    { suf: 'maj9',  pcs: [0, 2, 4, 7, 11],w: 0.91 },
    { suf: '9',     pcs: [0, 2, 4, 7, 10],w: 0.91 },
    { suf: '7sus4', pcs: [0, 5, 7, 10],   w: 0.89 }
  ];

  function pcLabel(pc, fifths = 0) {
    return (fifths < 0 ? FLAT_NAMES : SHARP_NAMES)[mod(pc, 12)];
  }

  function keyMetaFrom(fifths = 0, mode = 'major') {
    const f = fifths || 0;
    const majPc = mod(f * 7, 12);
    const isMin = String(mode || 'major').toLowerCase() === 'minor';
    const tonic = isMin ? mod(majPc + 9, 12) : majPc;
    const name = (typeof Core !== 'undefined' && Core.keyName)
      ? Core.keyName({ fifths: f, mode: isMin ? 'minor' : 'major' })
      : (pcLabel(tonic, f) + (isMin ? 'm' : ''));
    return { fifths: f, mode: isMin ? 'minor' : 'major', isMinor: isMin, tonic, majPc, name };
  }

  function chordDisplayName(root, suf, bass, fifths = 0) {
    const rn = pcLabel(root, fifths);
    const dispSuf = (typeof Arranger !== 'undefined' && Arranger.SUF_DISP && Arranger.SUF_DISP[suf] != null)
      ? Arranger.SUF_DISP[suf]
      : (suf || '');
    const bn = (bass != null && mod(bass, 12) !== mod(root, 12)) ? ('/' + pcLabel(bass, fifths)) : '';
    return rn + dispSuf + bn;
  }

  function chordQuality(suf) {
    const s = String(suf || '');
    if (/^m7b5|^ø/.test(s)) return 'halfdim';
    if (/^dim/.test(s)) return 'dim';
    if (/^aug|#5/.test(s)) return 'aug';
    if (/^m(?!aj)/.test(s)) return 'minor';
    if (/^sus|^7sus|^9sus/.test(s)) return 'sus';
    if (/^(7|9|11|13)/.test(s)) return 'dom';
    return 'major';
  }

  function chordHasExtension(suf) {
    return /(maj7|maj9|add9|madd9|m9|m11|sus2|sus4|7sus4|6\/9|9|11|13|m6|6)/.test(String(suf || ''));
  }

  function chordPcsOf(root, suf) {
    if (typeof Arranger !== 'undefined' && Arranger.chordPcs) {
      return Arranger.chordPcs(mod(root, 12), suf || '');
    }
    const tpl = CHORD_TEMPLATES.find(t => t.suf === (suf || '')) || CHORD_TEMPLATES[0];
    return tpl.pcs.map(i => mod(root + i, 12));
  }

  /* ==================== 一、精準逐小節和弦與低音抽取 ==================== */
  function detectChordFromNotes(notes, fifths, forcedBassPc) {
    if (!notes.length) return null;
    const weights = new Float32Array(12);
    let minPitch = 999, bassPc = null;
    for (const n of notes) {
      const pc = mod(n.pitch, 12);
      const durW = Math.max(1, (n.e || (n.s + 4)) - n.s);
      const handW = n._hand === 'LH' ? 1.55 : 1.0;
      weights[pc] += durW * handW;
      if (n.pitch < minPitch) { minPitch = n.pitch; bassPc = pc; }
    }
    if (forcedBassPc != null) bassPc = mod(forcedBassPc, 12);
    const totalW = weights.reduce((a, b) => a + b, 0) || 1;
    let best = null, bestScore = -1e9;
    for (let root = 0; root < 12; root++) {
      for (const tpl of CHORD_TEMPLATES) {
        const set = new Set(tpl.pcs.map(i => mod(root + i, 12)));
        let hit = 0, miss = 0;
        for (let pc = 0; pc < 12; pc++) {
          if (set.has(pc)) hit += weights[pc];
          else miss += weights[pc];
        }
        const cov = tpl.pcs.reduce((c, i) => c + (weights[mod(root + i, 12)] > 0 ? 1 : 0), 0) / tpl.pcs.length;
        let sc = (hit - miss * 1.15) / totalW + cov * 0.42 + tpl.w * 0.12;
        if (root === bassPc) sc += 0.24;
        else if (bassPc != null && set.has(bassPc)) sc += 0.12;
        if (sc > bestScore) {
          bestScore = sc;
          best = { root, suf: tpl.suf, bass: bassPc != null ? bassPc : root };
        }
      }
    }
    if (!best) return null;
    return {
      root: best.root,
      suf: best.suf,
      bass: best.bass,
      name: chordDisplayName(best.root, best.suf, best.bass, fifths)
    };
  }

  function extractBarChords(arr, barIdx, barKey) {
    const bs = arr.barSteps || (arr.B * 4) || 16;
    const s0 = barIdx * bs, s1 = (barIdx + 1) * bs;
    const collect = (list, hand) => (list || [])
      .filter(n => n.e > s0 + 0.01 && n.s < s1 - 0.01)
      .map(n => ({ ...n, s: Math.max(s0, n.s), e: Math.min(s1, n.e), _hand: hand }));

    const rhN = collect(arr.rh, 'RH');
    const lhN = collect(arr.lh, 'LH');
    const ptN = (arr.parts || []).filter(p => !p.drum).flatMap(p => collect(p.notes, 'PT'));
    const allN = rhN.concat(lhN, ptN);

    const lowestBassInWindow = (w0, w1) => {
      const subL = lhN.filter(n => n.e > w0 + 0.01 && n.s < w1 - 0.01);
      const src = subL.length ? subL : allN.filter(n => n.e > w0 + 0.01 && n.s < w1 - 0.01);
      if (!src.length) return { midi: null, pc: null };
      const lo = src.reduce((m, n) => (n.pitch < m.pitch ? n : m), src[0]);
      return { midi: lo.pitch, pc: mod(lo.pitch, 12) };
    };

    const existing = ((arr.chords && arr.chords[barIdx]) || []).filter(c => c && !c.carried && c.root != null);
    if (existing.length) {
      const sorted = existing.slice().sort((a, b) => (a.step || 0) - (b.step || 0));
      return sorted.map((c, idx) => {
        const st0 = s0 + (c.step || 0);
        const st1 = idx + 1 < sorted.length ? (s0 + (sorted[idx + 1].step || bs)) : s1;
        const lo = lowestBassInWindow(st0, st1);
        const bassPc = c.bass != null ? mod(c.bass, 12) : (lo.pc != null ? lo.pc : mod(c.root, 12));
        return {
          step0: c.step || 0,
          step1: st1 - s0,
          root: mod(c.root, 12),
          suf: c.suf || '',
          bass: bassPc,
          bassMidi: lo.midi,
          name: chordDisplayName(c.root, c.suf || '', bassPc, barKey.fifths)
        };
      });
    }

    // 未有顯式和弦名：自動由音符偵測；若半小節處左手低音明顯轉換則切為兩個和弦！
    const half = Math.floor(bs / 2);
    const b1 = lowestBassInWindow(s0, s0 + half);
    const b2 = lowestBassInWindow(s0 + half, s1);
    const splitHalf = (bs >= 12 && b1.pc != null && b2.pc != null && b1.pc !== b2.pc && lhN.some(n => Math.abs(n.s - (s0 + half)) <= 0.5));
    if (splitHalf) {
      const n1 = allN.filter(n => n.s < s0 + half - 0.01 && n.e > s0 + 0.01);
      const n2 = allN.filter(n => n.e > s0 + half + 0.01 && n.s < s1 - 0.01);
      const c1 = detectChordFromNotes(n1, barKey.fifths, b1.pc);
      const c2 = detectChordFromNotes(n2, barKey.fifths, b2.pc);
      const out = [];
      if (c1) out.push({ step0: 0, step1: half, ...c1, bassMidi: b1.midi });
      if (c2) out.push({ step0: half, step1: bs, ...c2, bassMidi: b2.midi });
      if (out.length) return out;
    }
    const cFull = detectChordFromNotes(allN, barKey.fifths, b1.pc != null ? b1.pc : b2.pc);
    return cFull ? [{ step0: 0, step1: bs, ...cFull, bassMidi: b1.midi != null ? b1.midi : b2.midi }] : [];
  }

  /* ==================== 二、羅馬級數與神來之筆（借用／副屬／低音線／終止式） ==================== */
  function analyzeRomanNumeral(ev, nextEv, keyInfo) {
    const rel = mod(ev.root - keyInfo.tonic, 12);
    const qual = chordQuality(ev.suf);
    const isMaj = !keyInfo.isMinor;
    const isDomLike = (qual === 'major' || qual === 'dom');

    const MAJ_MAP = {
      0: ['I', true], 1: ['♭II', false], 2: ['ii', true], 3: ['♭III', false],
      4: ['iii', true], 5: ['IV', true], 6: ['♯iv°', false], 7: ['V', true],
      8: ['♭VI', false], 9: ['vi', true], 10: ['♭VII', false], 11: ['vii°', true]
    };
    const MIN_MAP = {
      0: ['i', true], 1: ['♭II', false], 2: ['ii°', true], 3: ['III', true],
      4: ['♯iii', false], 5: ['iv', true], 6: ['♯iv°', false], 7: ['v', true],
      8: ['VI', true], 9: ['♯vi°', false], 10: ['VII', true], 11: ['vii°', true]
    };

    const baseTbl = isMaj ? MAJ_MAP : MIN_MAP;
    let [rnBase, diatDeg] = baseTbl[rel] || ['?', false];
    let isBorrowed = false, isSecDom = false, isTritoneSub = false, secTarget = '';

    // 大小寫依實際和弦屬性校正
    const rawNum = rnBase.replace(/[°+]/g, '');
    if (qual === 'minor') rnBase = rawNum.toLowerCase();
    else if (qual === 'dim' || qual === 'halfdim') rnBase = rawNum.toLowerCase() + (qual === 'halfdim' ? 'ø' : '°');
    else if (qual === 'aug') rnBase = rawNum.toUpperCase() + '+';
    else rnBase = rawNum.toUpperCase();

    // 1. 偵測副屬和弦（Secondary Dominant）：大三／屬七和弦，根音向下一純五度（+5 半音）解決去下一個和弦，且自身非本調自然大屬和弦
    if (nextEv && isDomLike && rel !== 7 && mod(ev.root + 5, 12) === mod(nextEv.root, 12)) {
      const nextRel = mod(nextEv.root - keyInfo.tonic, 12);
      const nextBase = (baseTbl[nextRel] && baseTbl[nextRel][0]) || '';
      if (nextRel !== 0 && nextBase) {
        const tgtQ = chordQuality(nextEv.suf);
        secTarget = tgtQ === 'minor' ? nextBase.toLowerCase().replace(/°/g, '') : nextBase.toUpperCase().replace(/°/g, '');
        if (!(isMaj && rel === 0 && nextRel === 5)) { // I → IV 唔當副屬（除非有小七度 I7 → IV）
          isSecDom = true;
        } else if (qual === 'dom') {
          isSecDom = true;
        }
      }
    }
    // 2. 偵測三全音代理（Tritone Sub）：屬七和弦根音向下半音（-1 半音）解決去下一個和弦
    if (!isSecDom && nextEv && qual === 'dom' && mod(ev.root - 1, 12) === mod(nextEv.root, 12)) {
      isTritoneSub = true;
      const nextRel = mod(nextEv.root - keyInfo.tonic, 12);
      secTarget = (baseTbl[nextRel] && baseTbl[nextRel][0]) || 'I';
    }

    // 3. 偵測借用和弦（Modal Interchange）
    if (!isSecDom && !isTritoneSub) {
      if (isMaj) {
        if ((rel === 5 && qual === 'minor') || rel === 8 || rel === 10 || rel === 3 || rel === 1 || (rel === 2 && (qual === 'dim' || qual === 'halfdim'))) {
          isBorrowed = true;
        }
      } else {
        // 小調中：V / vii° 係和聲小調標準屬和弦（唔當借用）；IV 大三（多利亞借用）、I 大三（皮卡第終止）、♭II（拿坡里）屬於特色借用
        if ((rel === 5 && (qual === 'major' || qual === 'dom')) || (rel === 0 && qual === 'major') || rel === 1) {
          isBorrowed = true;
        }
      }
    }

    // 組合最終顯示羅馬級數
    const extTxt = String(ev.suf || '').replace(/^(m(?!aj)|dim|aug|m7b5)/, '');
    let invTxt = '';
    if (ev.bass != null && mod(ev.bass, 12) !== mod(ev.root, 12)) {
      const iv = mod(ev.bass - ev.root, 12);
      invTxt = (iv === 3 || iv === 4) ? '/3' : (iv === 7 ? '/5' : (iv === 10 || iv === 11 ? '/7' : ('/' + pcLabel(ev.bass, keyInfo.fifths))));
    }
    const rn = isSecDom
      ? `V${qual === 'dom' ? '7' : ''}/${secTarget}${invTxt}`
      : isTritoneSub
        ? `subV7/${secTarget}`
        : `${rnBase}${extTxt}${invTxt}`;

    return {
      rn,
      rnBase,
      degRel: rel,
      qual,
      diatonic: diatDeg && !isBorrowed && !isSecDom && !isTritoneSub,
      isBorrowed,
      isSecDom,
      isTritoneSub,
      secTarget,
      hasExt: chordHasExtension(ev.suf),
      inversion: invTxt
    };
  }

  /* ==================== 三、旋律音色彩解剖（骨幹音 / 延伸音 / 和弦外音） ==================== */
  function analyzeMelodyForBar(arr, barIdx, barEvents) {
    const bs = arr.barSteps || (arr.B * 4) || 16;
    const s0 = barIdx * bs, s1 = (barIdx + 1) * bs;
    const fifths = (arr.key && arr.key.fifths) || 0;

    // 選取該小節主旋律（若右手只有長和弦而左手有更多旋律音，如 A Little Song m5-8，自動偵測左手對話！）
    const rhB = (arr.rh || []).filter(n => n.s >= s0 - 0.01 && n.s < s1 - 0.01);
    const lhB = (arr.lh || []).filter(n => n.s >= s0 - 0.01 && n.s < s1 - 0.01);
    const rhOnsets = new Set(rhB.map(n => Math.round(n.s * 4))).size;
    const lhOnsets = new Set(lhB.map(n => Math.round(n.s * 4))).size;
    const lhIsLead = lhOnsets >= 3 && lhOnsets > rhOnsets * 1.4;
    const rawList = lhIsLead ? lhB : (rhB.length ? rhB : lhB);

    // 取每個起音點最高音作單音旋律線
    const byS = new Map();
    for (const n of rawList) {
      const k = Math.round(n.s * 8);
      if (!byS.has(k) || n.pitch > byS.get(k).pitch) byS.set(k, n);
    }
    const line = [...byS.values()].sort((a, b) => a.s - b.s);

    const INTERVAL_LBL = {
      0: '根音 1', 1: '♭9 音', 2: '9 音 (add9)', 3: '小三度 ♭3', 4: '大三度 3',
      5: '11 音 / sus4', 6: '♯11 / ♭5', 7: '五度 5', 8: '♭13 / ♯5', 9: '6 / 13 音',
      10: '小七度 ♭7', 11: '大七度 maj7'
    };

    const analyzed = line.map((n, idx) => {
      const localStep = n.s - s0;
      const ev = barEvents.find(e => localStep >= e.step0 - 0.1 && localStep < e.step1 + 0.1) || barEvents[0];
      const noteName = (typeof Core !== 'undefined' && Core.noteLabel) ? Core.noteLabel(n.pitch, fifths) : pcLabel(n.pitch, fifths);
      if (!ev) {
        return { pitch: n.pitch, name: noteName, s: n.s, e: n.e, chordName: '—', intervalName: '單音', role: 'core', nctKind: '', explain: '無底層和弦' };
      }
      const iv = mod(n.pitch - ev.root, 12);
      const cPcs = new Set(chordPcsOf(ev.root, ev.suf));
      const prev = line[idx - 1], next = line[idx + 1];
      const ivName = INTERVAL_LBL[iv] || `${iv}半音`;

      // 核心骨幹（1, 3, 5 — 或減三/增三/sus 和弦自身骨幹音）
      const isCoreTriad = iv === 0 || (cPcs.has(mod(ev.root + iv, 12)) && [3, 4, 6, 7, 8].includes(iv)) || (/sus/.test(ev.suf) && (iv === 2 || iv === 5));
      if (isCoreTriad) {
        return {
          pitch: n.pitch, name: noteName, s: n.s, e: n.e, chordName: ev.name,
          intervalName: ivName, role: 'core', nctKind: '',
          explain: `${noteName} 係 ${ev.name} 嘅骨幹音（${ivName}），聽落最穩陣踏實。`
        };
      }
      // 色彩延伸音（7 / 9 / 11 / 13 / 6 且喺強拍、長音，或本身已屬於和弦延伸）
      const isExt = [2, 5, 9, 10, 11].includes(iv) && (cPcs.has(mod(ev.root + iv, 12)) || (n.e - n.s) >= 4 || (localStep % 4 === 0));
      if (isExt) {
        return {
          pitch: n.pitch, name: noteName, s: n.s, e: n.e, chordName: ev.name,
          intervalName: ivName, role: 'ext', nctKind: '',
          explain: `${noteName} 撞喺 ${ev.name} 上形成「${ivName}」色彩延伸，帶出高級夢幻、留白或爵士呼吸感！`
        };
      }
      // 和弦外音分類（經過音 / 鄰音 / 倚音 / 懸留音）
      let nctKind = '和弦外音';
      let nctWhy = '短暫離開和弦骨幹製造張力再回落解決。';
      if (prev && prev.pitch === n.pitch && next && Math.abs(next.pitch - n.pitch) <= 2) {
        nctKind = '懸留音 (Sus)';
        nctWhy = '由上一個音延留落嚟再級進解決，充滿渴望與溫柔拉扯感。';
      } else if (prev && next) {
        const d1 = n.pitch - prev.pitch, d2 = next.pitch - n.pitch;
        if (Math.abs(d1) <= 2 && Math.abs(d2) <= 2 && (d1 * d2 > 0)) {
          nctKind = '經過音 (Pass)';
          nctWhy = '喺兩粒骨幹音之間順滑級進橋接，令旋律如歌流暢。';
        } else if (Math.abs(d1) <= 2 && Math.abs(d2) <= 2 && prev.pitch === next.pitch) {
          nctKind = '鄰音 (Neigh)';
          nctWhy = '輕輕裝飾上下鄰音再折返，增添細膩表情。';
        } else if (Math.abs(d1) >= 3 && Math.abs(d2) <= 2) {
          nctKind = '倚音 (Appogg)';
          nctWhy = '跳進撞出不協和張力再級進解決，係抒情曲最揪心嘅淚點寫法！';
        }
      }
      return {
        pitch: n.pitch, name: noteName, s: n.s, e: n.e, chordName: ev.name,
        intervalName: `${nctKind}`, role: 'nct', nctKind,
        explain: `${noteName} 喺 ${ev.name} 上擔任「${nctKind}」（${ivName}）：${nctWhy}`
      };
    });

    return {
      leadHand: lhIsLead ? 'LH' : 'RH',
      voiceDialogue: lhIsLead ? 'lh_lead' : (rhOnsets >= 2 && lhOnsets >= 2 ? 'balanced' : 'rh_lead'),
      rhCount: rhB.length,
      lhCount: lhB.length,
      notes: analyzed
    };
  }

  /* ==================== 四、全曲總體 X 光分析（張力曲線 ＋ 曲式 ＋ 流行套路） ==================== */
  function analyzeScore(arr, keyCh = {}, meta = {}) {
    if (!arr) return null;
    const totalBars = Math.max(1, arr.totalBars || 1);
    const B = arr.B || 4, bs = arr.barSteps || B * 4;
    const rootKey = keyMetaFrom((arr.key && arr.key.fifths) || 0, (arr.key && arr.key.mode) || 'major');

    const keyAtBar = b => {
      let cur = rootKey;
      const kbs = Object.keys(keyCh || {}).map(Number).filter(x => x > 0 && x <= b).sort((a, c) => a - c);
      if (kbs.length) {
        const last = keyCh[kbs[kbs.length - 1]];
        if (last) cur = keyMetaFrom(last.fifths, last.mode || rootKey.mode);
      }
      return cur;
    };

    // 1. 抽取每小節和弦事件並展平時間軸
    const rawEventsPerBar = [];
    const flatEvents = [];
    for (let b = 0; b < totalBars; b++) {
      const k = keyAtBar(b);
      const evs = extractBarChords(arr, b, k);
      rawEventsPerBar.push({ bar: b, key: k, evs });
      evs.forEach((e, idx) => flatEvents.push({ ...e, bar: b, idxInBar: idx, key: k }));
    }

    // 2. 標註羅馬級數、借用、副屬、三全音代理
    for (let i = 0; i < flatEvents.length; i++) {
      const cur = flatEvents[i];
      const nxt = flatEvents[i + 1] || null;
      const rnInfo = analyzeRomanNumeral(cur, nxt, cur.key);
      Object.assign(cur, rnInfo);
    }

    // 3. 跨小節低音線條偵測（半音下行 Line Cliché / 級進下行 / 持續低音 Pedal Point）
    const bassTagsByBar = Array.from({ length: totalBars }, () => []);
    const addBassTag = (b, tag) => {
      if (!bassTagsByBar[b].some(x => x.badge === tag.badge)) bassTagsByBar[b].push(tag);
    };
    // 半音下行（至少連續 3 個和弦低音每次 -1 半音）
    for (let i = 0; i < flatEvents.length - 2; i++) {
      let run = 1;
      while (i + run < flatEvents.length && mod(flatEvents[i + run - 1].bass - flatEvents[i + run].bass, 12) === 1) run++;
      if (run >= 3) {
        const seqTxt = flatEvents.slice(i, i + run).map(e => pcLabel(e.bass, e.key.fifths)).join(' → ');
        for (let k = i; k < i + run; k++) {
          addBassTag(flatEvents[k].bar, {
            kind: 'bass', badge: '半音下行低音',
            title: `Line Cliché 半音下行（${seqTxt}）`,
            explain: `低音一路半音滑落（${seqTxt}），好似慢慢往下沉嘅情感漩渦，係古典同流行抒情曲最經典嘅高級張力寫法！`
          });
        }
        i += run - 1;
      }
    }
    // 級進下行（3+ 連續低音每次下降 1 或 2 半音）
    for (let i = 0; i < flatEvents.length - 2; i++) {
      let run = 1;
      while (i + run < flatEvents.length) {
        const d = mod(flatEvents[i + run - 1].bass - flatEvents[i + run].bass, 12);
        if (d === 1 || d === 2) run++; else break;
      }
      if (run >= 3) {
        const seqTxt = flatEvents.slice(i, i + run).map(e => pcLabel(e.bass, e.key.fifths)).join(' → ');
        for (let k = i; k < i + run; k++) {
          if (!bassTagsByBar[flatEvents[k].bar].some(x => x.badge === '半音下行低音')) {
            addBassTag(flatEvents[k].bar, {
              kind: 'bass', badge: '級進下行低音',
              title: `級進低音線條（${seqTxt}）`,
              explain: `低音好似行樓梯咁順滑往下走（${seqTxt}），透過轉位斜線和弦令平凡進行聽落連貫又高級！`
            });
          }
        }
        i += run - 1;
      }
    }
    // 持續低音 Pedal Point（連續 3+ 不同和弦共用同一低音）
    for (let i = 0; i < flatEvents.length - 2; i++) {
      let run = 1;
      const roots = new Set([flatEvents[i].root]);
      while (i + run < flatEvents.length && flatEvents[i + run].bass === flatEvents[i].bass) {
        roots.add(flatEvents[i + run].root);
        run++;
      }
      if (run >= 3 && roots.size >= 2) {
        const bp = pcLabel(flatEvents[i].bass, flatEvents[i].key.fifths);
        for (let k = i; k < i + run; k++) {
          addBassTag(flatEvents[k].bar, {
            kind: 'bass', badge: '持續低音',
            title: `持續低音 Pedal Point（${bp}）`,
            explain: `上方和聲不斷變化，但低音死守住「${bp}」唔郁，累積出強大嘅懸念同電影配樂般嘅定力。`
          });
        }
        i += run - 1;
      }
    }

    // 4. 全曲旋律音域與力度基準（供計算 0..100 三合一張力曲線）
    const allMelPitches = (arr.rh || []).concat(arr.lh || []).map(n => n.pitch);
    const minP = allMelPitches.length ? Math.min(...allMelPitches) : 60;
    const maxP = allMelPitches.length ? Math.max(...allMelPitches) : 72;
    const pitchSpan = Math.max(12, maxP - minP);

    const bars = [];
    for (let b = 0; b < totalBars; b++) {
      const barKey = rawEventsPerBar[b].key;
      const evs = flatEvents.filter(e => e.bar === b);
      const s0 = b * bs, s1 = (b + 1) * bs;
      const melAna = analyzeMelodyForBar(arr, b, evs);

      // 整理該小節所有「神來之筆」Magic Moments
      const magic = [...bassTagsByBar[b]];
      const addM = m => { if (!magic.some(x => x.badge === m.badge)) magic.push(m); };

      if (b > 0 && keyCh && keyCh[b]) {
        addM({
          kind: 'classical', badge: `轉調→${barKey.name}`,
          title: `轉調進入 ${barKey.name}`,
          explain: `呢個小節正式切換去 ${barKey.name}，將成首歌嘅色彩同情緒一次過拉入全新層次。`
        });
      }

      for (const ev of evs) {
        if (ev.isBorrowed) {
          addM({
            kind: 'borrowed', badge: `借用 ${ev.rn}`,
            title: `借用和弦 ${ev.name}（${ev.rn}）`,
            explain: `刻意從同名${barKey.isMinor ? '大調／調式' : '小調'}借入 ${ev.name}（${ev.rn}），打破單調嘅調內色彩，即時帶出微酸、懷舊或電影級揪心感！`
          });
        }
        if (ev.isSecDom) {
          addM({
            kind: 'secdom', badge: `副屬 ${ev.rn}`,
            title: `副屬和弦 ${ev.name}（${ev.rn}）`,
            explain: `${ev.name} 暫時扮演下一個和弦（${ev.secTarget}）嘅屬和弦，產生一股強烈「被磁力拉住向前推」嘅推進張力！`
          });
        }
        if (ev.isTritoneSub) {
          addM({
            kind: 'secdom', badge: `三全音代理`,
            title: `三全音代理 ${ev.name}（${ev.rn}）`,
            explain: `用相差三全音嘅屬七和弦代替傳統 V7，令低音以半音滑落解決，充滿高級爵士味。`
          });
        }
        if (ev.hasExt && !ev.isBorrowed && !ev.isSecDom) {
          addM({
            kind: 'color', badge: `色彩 ${ev.suf}`,
            title: `高階色彩延伸 ${ev.name}`,
            explain: `喺基本三和弦加入 ${ev.suf} 延伸音，保留原本功能同時柔化棱角，營造廣東歌／現代抒情嘅空氣留白感。`
          });
        }
      }

      // 終止式偵測（睇小節結尾或 4 小節樂句尾，或跨小節 V → I / V → vi）
      const lastEv = evs[evs.length - 1];
      const nextBarEv = flatEvents.find(e => e.bar === b + 1);
      const isPhraseEnd = ((b + 1) % 4 === 0) || b === totalBars - 1;
      if (lastEv) {
        const prevEvSameOrPrev = evs.length >= 2 ? evs[evs.length - 2] : flatEvents.filter(e => e.bar === b - 1).pop();
        if (isPhraseEnd && lastEv.degRel === 7 && (lastEv.qual === 'major' || lastEv.qual === 'dom')) {
          addM({
            kind: 'cadence', badge: '半終止 (V)',
            title: `半終止 Half Cadence（停喺 ${lastEv.rn}）`,
            explain: `樂句暫時停喺屬和弦 ${lastEv.name}（${lastEv.rn}），好似講嘢留咗個問號懸念，吸引聽眾期待下一句嘅回答。`
          });
        } else if (prevEvSameOrPrev && prevEvSameOrPrev.degRel === 7 && (prevEvSameOrPrev.qual === 'major' || prevEvSameOrPrev.qual === 'dom')) {
          if (lastEv.degRel === 0) {
            addM({
              kind: 'cadence', badge: '正格終止',
              title: `正格終止 Authentic Cadence（${prevEvSameOrPrev.rn} → ${lastEv.rn}）`,
              explain: `由屬和弦 ${prevEvSameOrPrev.name} 穩穩返屋企落到主和弦 ${lastEv.name}，張力徹底釋放，帶來圓滿落地感。`
            });
          } else if ((lastEv.degRel === 9 && !barKey.isMinor) || (lastEv.degRel === 8 && barKey.isMinor)) {
            addM({
              kind: 'cadence', badge: '偽終止',
              title: `偽終止 Deceptive Cadence（${prevEvSameOrPrev.rn} → ${lastEv.rn}）`,
              explain: `聽眾以為要返主和弦收尾，作曲家卻突然拐入 ${lastEv.name}（${lastEv.rn}），製造意猶未盡、情感延長嘅驚喜！`
            });
          }
        }
      }

      // 古典聲部對話偵測（左手接手唱主旋律！）
      if (melAna.voiceDialogue === 'lh_lead') {
        addM({
          kind: 'classical', badge: '左手主唱對話',
          title: '聲部對話：左手接手主旋律',
          explain: '右手轉為長和弦輕輕墊底，改由左手擔起歌唱主旋律，營造雙聲部一問一答嘅立體層次！'
        });
      }

      // 計算三合一張力分數（0..100）
      // (a) 和聲張力
      let harmT = 22;
      for (const ev of evs) {
        if (ev.degRel === 7 || ev.degRel === 11) harmT += 26;
        else if (ev.degRel === 5 || ev.degRel === 2) harmT += 14;
        else if (ev.degRel === 9 || ev.degRel === 4) harmT += 10;
        if (ev.isBorrowed) harmT += 22;
        if (ev.isSecDom || ev.isTritoneSub) harmT += 26;
        if (ev.qual === 'dim' || ev.qual === 'halfdim' || ev.qual === 'aug') harmT += 22;
        if (ev.hasExt) harmT += 8;
        if (ev.inversion) harmT += 6;
      }
      if (evs.length >= 2) harmT += 12; // 加快和聲節奏推升張力
      if (bassTagsByBar[b].some(x => x.badge === '半音下行低音')) harmT += 16;
      harmT = clamp(Math.round(harmT), 10, 100);

      // (b) 旋律張力（音高高度＋最大音程跳躍）
      const mNotes = melAna.notes;
      let melT = 20;
      if (mNotes.length) {
        const peakP = Math.max(...mNotes.map(n => n.pitch));
        const avgP = mNotes.reduce((a, n) => a + n.pitch, 0) / mNotes.length;
        let maxLeap = 0;
        for (let i = 1; i < mNotes.length; i++) maxLeap = Math.max(maxLeap, Math.abs(mNotes[i].pitch - mNotes[i - 1].pitch));
        const hNorm = (peakP * 0.6 + avgP * 0.4 - minP) / pitchSpan;
        const nctRatio = mNotes.filter(n => n.role === 'nct').length / mNotes.length;
        melT = clamp(Math.round(18 + hNorm * 62 + Math.min(20, maxLeap * 2.2) + nctRatio * 12), 10, 100);
      }

      // (c) 織體與力度能量（密度＋實際速度/力度＋漸強漸弱線）
      const barAllNotes = (arr.rh || []).concat(arr.lh || []).filter(n => n.s >= s0 - 0.01 && n.s < s1 - 0.01);
      const avgVel = barAllNotes.length ? (barAllNotes.reduce((a, n) => a + (n.vel || 64), 0) / barAllNotes.length) : 50;
      const density = barAllNotes.length / Math.max(1, B);
      let wedgeBoost = 0;
      for (const hp of (arr.hairpinSpans || [])) {
        if (s0 >= hp.s0 - 2 && s0 <= hp.s1 + 2) {
          const frac = clamp((s0 - hp.s0) / Math.max(4, hp.s1 - hp.s0), 0, 1);
          wedgeBoost += hp.t === '<' ? (10 + frac * 26) : -(8 + frac * 14);
        }
      }
      const barExprs = (arr.exprs || []).filter(ex => ex.s >= s0 - 2 && ex.s < s1);
      const hasSubP = barExprs.some(ex => /sub\.?|subito/i.test(ex.text || '')) && avgVel <= 55;
      const hasCrescW = barExprs.some(ex => /cresc/i.test(ex.text || ''));
      if (hasCrescW && wedgeBoost <= 0) wedgeBoost += 14;

      const energyT = clamp(Math.round(((avgVel - 24) / 88) * 65 + Math.min(26, density * 7.5) + wedgeBoost), 10, 100);
      const overallT = clamp(Math.round(harmT * 0.38 + melT * 0.34 + energyT * 0.28), 10, 100);

      bars.push({
        bar: b,
        bar1: b + 1,
        key: barKey,
        events: evs,
        primaryChord: evs.map(e => e.name).join(' → ') || '—',
        primaryRn: evs.map(e => e.rn).join(' → ') || '—',
        magic,
        melody: melAna,
        exprs: barExprs.map(e => e.text),
        hasSubP,
        tension: { harm: harmT, mel: melT, energy: energyT, overall: overallT },
        isClimax: false,
        isContrastDrop: false
      });
    }

    // 5. 標出全曲最高潮 Climax 與戲劇情緒反差位 Contrast Drop（如高潮後突弱 p sub.）
    const maxOver = Math.max(...bars.map(b => b.tension.overall));
    const climaxBars = [];
    const contrastBars = [];
    for (let i = 0; i < bars.length; i++) {
      if (bars[i].tension.overall >= maxOver - 4 && bars[i].tension.overall >= 58) {
        bars[i].isClimax = true;
        climaxBars.push(bars[i].bar1);
      }
      if (i > 0) {
        const drop = bars[i - 1].tension.energy - bars[i].tension.energy;
        const overDrop = bars[i - 1].tension.overall - bars[i].tension.overall;
        if (bars[i].hasSubP || (drop >= 24 && bars[i - 1].tension.energy >= 58) || overDrop >= 26) {
          bars[i].isContrastDrop = true;
          contrastBars.push(bars[i].bar1);
          bars[i].magic.push({
            kind: 'classical', badge: '🎭 戲劇反差突弱',
            title: `情緒反差抽空（第 ${bars[i].bar1} 小節）`,
            explain: `啱啱喺第 ${bars[i - 1].bar1} 小節將情緒推到高位，呢度突然收細音量抽空（${bars[i].hasSubP ? 'p/pp sub.' : '能量急降'}），令聽眾耳朵一震，係大師級張力對比手法！`
          });
        }
      }
    }

    // 6. 偵測流行套路骨架（Pop Progressions）與古典曲式（Form & Sequences）
    const popPatterns = detectPopProgressions(bars, rootKey);
    const classicalForm = detectClassicalForm(arr, bars);

    // 7. 自動判斷預設視角（古典鋼琴 vs 流行／爵士）
    const compStr = String(meta.composer || (typeof S !== 'undefined' && S.composer) || '');
    const exprAll = (arr.exprs || []).map(e => e.text || '').join(' ');
    const hasDrums = (arr.parts || []).some(p => p.drum && (p.notes || []).length);
    const hasLyrics = (arr.rh || []).some(n => n.ly && n.ly.some(Boolean));
    let clsScore = 0;
    if (CLASSICAL_COMPOSERS_RE.test(compStr)) clsScore += 4;
    if (CLASSICAL_WORDS_RE.test(exprAll)) clsScore += 2;
    if (!hasDrums && !hasLyrics && !arr.swing) clsScore += 1;
    if (bars.some(b => b.melody.voiceDialogue === 'lh_lead')) clsScore += 1;
    if (arr.swing || hasDrums || popPatterns.length >= 2) clsScore -= 3;
    const perspectiveAuto = clsScore >= 2 ? 'classical' : 'pop';

    // 彙整旋律音色彩統計
    const allM = bars.flatMap(b => b.melody.notes);
    const extPct = allM.length ? Math.round((allM.filter(n => n.role === 'ext').length / allM.length) * 100) : 0;
    const nctPct = allM.length ? Math.round((allM.filter(n => n.role === 'nct').length / allM.length) * 100) : 0;
    const magicCount = bars.reduce((a, b) => a + b.magic.length, 0);

    return {
      title: meta.title || (typeof S !== 'undefined' && S.title) || '未命名',
      composer: compStr,
      key: rootKey,
      totalBars,
      B,
      perspectiveAuto,
      bars,
      climaxBars,
      contrastBars,
      popPatterns,
      classicalForm,
      stats: { magicCount, extPct, nctPct, melodyCount: allM.length }
    };
  }

  function detectPopProgressions(bars, rootKey) {
    // 把每小節主和弦嘅級數序列抽出來比對經典流行套路
    const degSeq = bars.map(b => b.events[0] ? { bar1: b.bar1, deg: b.events[0].degRel, qual: b.events[0].qual, rn: b.events[0].rn } : null);
    const found = [];
    const seen = new Set();
    const addPat = (name, barA, barB, desc) => {
      const k = `${name}:${barA}`;
      if (seen.has(k)) return;
      seen.add(k);
      found.push({ name, barA, barB, desc });
    };

    for (let i = 0; i < degSeq.length; i++) {
      const slice = degSeq.slice(i, i + 7);
      const ds = slice.map(x => (x ? x.deg : -1));
      if (!rootKey.isMinor) {
        if (ds.slice(0, 4).join(',') === '0,7,9,5') addPat('流行萬能 1–5–6–4', i + 1, i + 4, 'I → V → vi → IV：最有共鳴、最易唱嘅黃金流行進行');
        if (ds.slice(0, 4).join(',') === '0,9,5,7') addPat('經典 1–6–4–5', i + 1, i + 4, 'I → vi → IV → V：溫馨懷舊抒情骨架');
        if (ds.slice(0, 4).join(',') === '5,7,4,9') addPat('華語王道 4536', i + 1, Math.min(bars.length, i + 7), 'IV → V → iii → vi（4536251）：周杰倫／廣東歌副歌最常引發共鳴嘅推進');
        if (ds.slice(0, 4).join(',') === '9,5,0,7') addPat('情感 6–4–1–5', i + 1, i + 4, 'vi → IV → I → V：帶少少憂鬱又開闊嘅副歌骨架');
        if (ds.slice(0, 3).join(',') === '2,7,0') addPat('爵士 ii–V–I', i + 1, i + 3, 'ii → V → I：最順滑自然嘅功能歸屬終止');
      } else {
        if (ds.slice(0, 4).join(',') === '0,8,3,10') addPat('小調流行 i–VI–III–VII', i + 1, i + 4, '深情電影感小調循環，常見於抒情搖滾同廣東歌');
        if (ds.slice(0, 3).join(',') === '0,5,7') addPat('古典小調 i–iv–V', i + 1, i + 3, '正統小調功能和聲推進');
      }
      // 借用 IV → iv（大調內 5 major -> 5 minor）
      if (!rootKey.isMinor && slice[0] && slice[1] && slice[0].deg === 5 && slice[0].qual === 'major' && slice[1].deg === 5 && slice[1].qual === 'minor') {
        addPat('揪心 IV → iv 借用', i + 1, i + 2, '大四級轉小四級，瞬間由溫暖變微酸心痛（林家謙／周杰倫招牌手法）');
      }
    }
    if (bars.some(b => b.magic.some(m => m.badge === '半音下行低音'))) {
      const b0 = bars.find(b => b.magic.some(m => m.badge === '半音下行低音')).bar1;
      const b1 = bars.slice().reverse().find(b => b.magic.some(m => m.badge === '半音下行低音')).bar1;
      addPat('半音下行低音線', b0, b1, `第 ${b0}–${b1} 小節低音持續半音下滑，層層收緊情緒張力`);
    }
    return found;
  }

  function detectClassicalForm(arr, bars) {
    // 以 4 小節為基本樂句（若總長 ≤ 8 則 2 小節）比較旋律輪廓相似度，自動識別 A – B – A' – Coda 等古典曲式！
    const n = bars.length;
    const unit = n >= 12 ? 4 : Math.max(2, Math.floor(n / 2));
    const phrases = [];
    for (let b = 0; b < n; b += unit) {
      let end = Math.min(n - 1, b + unit - 1);
      if (n - 1 - end === 1) end = n - 1; // 尾多 1 小節併入最後樂句（如 17 小節 → 1–4, 5–8, 9–12, 13–17）
      const ps = bars.slice(b, end + 1).flatMap(x => x.melody.notes.map(z => z.pitch));
      const ivs = [];
      for (let i = 1; i < ps.length; i++) ivs.push(Math.sign(ps[i] - ps[i - 1]));
      phrases.push({ bar0: b, bar1: end, ps, ivs, hasLhLead: bars.slice(b, end + 1).some(x => x.melody.voiceDialogue === 'lh_lead'), hasContrast: bars.slice(b, end + 1).some(x => x.isContrastDrop) });
      if (end === n - 1) break;
    }

    const simContour = (a, b) => {
      const L = Math.min(a.length, b.length, 10);
      if (L < 3) return 0;
      let hit = 0;
      for (let i = 0; i < L; i++) if (a[i] === b[i]) hit++;
      return hit / L;
    };

    const labels = [];
    const proto = []; // [{ letter, ivs }]
    let nextCode = 65; // 'A'
    phrases.forEach((ph, idx) => {
      if (idx === phrases.length - 1 && phrases.length >= 4 && ph.hasContrast) {
        labels.push('Coda');
        ph.tag = 'Coda 尾聲';
        ph.desc = '反差收尾段，呼應主題並慢慢收束情緒';
        return;
      }
      let match = null;
      for (const pr of proto) {
        if (simContour(ph.ivs, pr.ivs) >= 0.65 && !ph.hasLhLead) { match = pr; break; }
      }
      if (match) {
        const t = match.letter + "'";
        labels.push(t);
        ph.tag = `${t} 再現變化`;
        ph.desc = `再現 ${match.letter} 段旋律動機並加入新和聲／力度變化`;
      } else {
        const lt = String.fromCharCode(nextCode++);
        proto.push({ letter: lt, ivs: ph.ivs });
        labels.push(lt);
        ph.tag = `${lt} 段`;
        ph.desc = ph.hasLhLead ? '對比段：左手接手主旋律對話' : (idx === 0 ? '呈示主題，建立全曲調性與氣氛' : '展開新動機或對比情緒');
      }
    });

    const formStr = labels.join(' – ');
    const formType = labels.length >= 3 && labels[0] === 'A' && labels[2].startsWith('A')
      ? `三段體（${formStr}）`
      : labels.length === 2 ? `二段體（${formStr}）` : `樂句結構（${formStr}）`;

    return { formType, formStr, phrases };
  }

  /* ==================== 五、「好和弦式」What-If A/B 換和弦改編實驗室 ==================== */
  function buildWhatIfVariants(arr, barStart, barEnd, report) {
    const b0 = clamp(barStart, 0, report.totalBars - 1);
    const b1 = clamp(barEnd, b0, report.totalBars - 1);
    const slice = report.bars.slice(b0, b1 + 1);
    const keyInfo = slice[0].key;
    const f = keyInfo.fifths;
    const isMin = keyInfo.isMinor;

    // 抽取每個小節主和弦作基礎骨架
    const origChords = slice.map(b => {
      const e = b.events[0] || { root: keyInfo.tonic, suf: isMin ? 'm' : '', bass: keyInfo.tonic };
      return {
        bar: b.bar,
        root: e.root,
        suf: e.suf || '',
        bass: e.bass != null ? e.bass : e.root,
        name: chordDisplayName(e.root, e.suf || '', e.bass, f),
        changed: false
      };
    });

    // 1. 平庸素顏版（降維對照：全部簡化成最基本調內原位三和弦，拿走借用／延伸／轉位低音）
    const diatMap = isMin
      ? { 0: 'm', 2: 'dim', 3: '', 5: 'm', 7: 'm', 8: '', 10: '' }
      : { 0: '', 2: 'm', 4: 'm', 5: '', 7: '', 9: 'm', 11: 'dim' };
    const nearestDiatRoot = pc => {
      const rel = mod(pc - keyInfo.tonic, 12);
      if (rel in diatMap) return { root: mod(pc, 12), suf: diatMap[rel] };
      const fallbackRel = isMin ? ([1, 4, 6].includes(rel) ? 5 : 0) : ([1, 3].includes(rel) ? 2 : ([6, 8].includes(rel) ? 5 : 7));
      return { root: mod(keyInfo.tonic + fallbackRel, 12), suf: diatMap[fallbackRel] };
    };
    const plainChords = origChords.map(c => {
      const nr = nearestDiatRoot(c.root);
      const name = chordDisplayName(nr.root, nr.suf, nr.root, f);
      return {
        bar: c.bar, root: nr.root, suf: nr.suf, bass: nr.root, name,
        changed: (name !== c.name)
      };
    });

    // 2. 夢幻留白改編版（林家謙／現代抒情：maj7 / add9 / m9 / sus2 / 7sus4 ＋ 級進斜線低音）
    const dreamyChords = origChords.map((c, idx) => {
      const rel = mod(c.root - keyInfo.tonic, 12);
      const q = chordQuality(c.suf);
      let newSuf = c.suf;
      if (q === 'major' || q === 'dom') {
        if (rel === 0) newSuf = 'maj7';
        else if (rel === 5) newSuf = 'maj7';
        else if (rel === 7) newSuf = '7sus4';
        else newSuf = 'add9';
      } else if (q === 'minor') {
        newSuf = (rel === 2 || rel === 9 || rel === 0) ? 'm9' : 'm7';
      }
      // 嘗試加級進轉位低音（若下一小節根音相差 3–4 半音，用三音作過渡斜線低音）
      let newBass = c.root;
      const nxt = origChords[idx + 1];
      if (nxt && idx > 0) {
        const thirdPc = mod(c.root + (q === 'minor' ? 3 : 4), 12);
        const dToNext = Math.min(mod(thirdPc - nxt.root, 12), mod(nxt.root - thirdPc, 12));
        if (dToNext === 1 || dToNext === 2) newBass = thirdPc;
      }
      const name = chordDisplayName(c.root, newSuf, newBass, f);
      return { bar: c.bar, root: c.root, suf: newSuf, bass: newBass, name, changed: name !== c.name };
    });

    // 3. 戲劇張力／爵士改編版（注入借用 IV→iv6 / 副屬推進 / 三全音代理 / 屬九）
    const dramaticChords = origChords.map((c, idx) => {
      const rel = mod(c.root - keyInfo.tonic, 12);
      const q = chordQuality(c.suf);
      const nxt = origChords[idx + 1];
      let newRoot = c.root, newSuf = c.suf, newBass = c.bass;

      if (!isMin && rel === 5 && q === 'major' && idx > 0) {
        // 經典借用小調四級 IV → iv6（揪心神來之筆）
        newSuf = 'm6'; newBass = newRoot;
      } else if (nxt && idx === origChords.length - 2 && mod(nxt.root - keyInfo.tonic, 12) === 0) {
        // 尾二小節轉屬和弦推力（V9 或三全音代理 ♭II7）
        newRoot = mod(keyInfo.tonic + 7, 12);
        newSuf = '9';
        newBass = newRoot;
      } else if (nxt && idx > 0 && mod(c.root, 12) !== mod(nxt.root, 12) && idx % 2 === 1) {
        // 注入指向下一小節嘅副屬七和弦（V7/next）
        newRoot = mod(nxt.root + 7, 12);
        newSuf = '7';
        newBass = newRoot;
      } else if (q === 'minor') {
        newSuf = 'm9';
      } else if (q === 'major') {
        newSuf = 'maj9';
      }
      const name = chordDisplayName(newRoot, newSuf, newBass, f);
      return { bar: c.bar, root: newRoot, suf: newSuf, bass: newBass, name, changed: name !== c.name };
    });

    return [
      {
        id: 'orig', cls: 'v-orig', title: '🎯 原曲版（作曲家原作）', feel: 'orig',
        chords: origChords,
        why: '忠實還原原譜旋律同原本左手和聲織體。建議先聽一次原曲，再撳隔籬「平庸素顏版」比較前後魔力差距！'
      },
      {
        id: 'plain', cls: 'v-plain', title: '🧱 平庸素顏版（降維對照）', feel: 'plain',
        chords: plainChords,
        why: '刻意拆走轉位低音、七／九度延伸同離調借用，降維成最普通嘅原位三和弦。一聽對比即刻明白原曲神來之筆嘅價值！'
      },
      {
        id: 'dreamy', cls: 'v-dreamy', title: '☁️ 夢幻留白改編（林家謙式）', feel: 'dreamy',
        chords: dreamyChords,
        why: '保留原曲和聲骨架，升級加入 maj7 / add9 / m9 / 7sus4 與級進斜線低音，營造香港流行曲嘅溫柔呼吸感與透明留白。'
      },
      {
        id: 'dramatic', cls: 'v-dramatic', title: '🔥 戲劇張力／爵士改編', feel: 'dramatic',
        chords: dramaticChords,
        why: '加入小調借用（iv6）、副屬七和弦推力（V7/x）同九和弦色彩，令成句張力明顯放大、電影戲劇感瞬間拉滿！'
      }
    ];
  }

  /* ==================== 六、互動試聽與套用改編 ==================== */
  let built = false;
  let openFlag = false;
  let activeTab = 'overview';
  let curPerspective = 'auto'; // 'auto' | 'pop' | 'classical'
  let curReport = null;
  let selBarIdx = 0;
  let labStartBar = 0;
  let labLenBars = 4;
  let labVariants = [];
  let previewTimers = [];
  let playingVariantId = null;

  function setStat(msg) {
    const el = $t('txStat');
    if (el) el.textContent = msg;
  }

  let previewDoneResolver = null;
  function _finishPreviewPromise(cancelled) {
    if (previewDoneResolver) {
      const fn = previewDoneResolver;
      previewDoneResolver = null;
      try { fn({ cancelled: !!cancelled }); } catch (e) {}
    }
  }
  function stopPreview() {
    previewTimers.forEach(t => clearTimeout(t));
    previewTimers = [];
    playingVariantId = null;
    if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}
    document.querySelectorAll('#txLabCards .tx-var-card.playing').forEach(x => x.classList.remove('playing'));
    if ($t('txLabStopBtn')) $t('txLabStopBtn').disabled = true;
    _finishPreviewPromise(true);
  }

  function voiceForAccomp(ch) {
    const pcs = chordPcsOf(ch.root, ch.suf);
    let bass = 36 + mod(ch.bass != null ? ch.bass : ch.root, 12);
    if (bass < 40) bass += 12;
    const out = [bass];
    let cur = 54;
    for (const pc of pcs.slice(0, 4)) {
      let p = 48 + mod(pc, 12);
      while (p < cur - 2) p += 12;
      while (p > 70) p -= 12;
      if (!out.includes(p)) out.push(p);
      cur = Math.max(cur, p);
    }
    return out.sort((a, b) => a - b);
  }

  async function auditionSingleNoteOverChord(pitch, chordEv) {
    stopPreview();
    AudioUnlock.kick();
    await ensureSampler();
    if (!sampler) return;
    const now = Tone.now() + 0.04;
    if (chordEv) {
      const vp = voiceForAccomp(chordEv);
      vp.forEach((p, i) => {
        try { sampler.triggerAttackRelease(Tone.Frequency(p, 'midi').toNote(), 1.3, now + i * 0.02, i === 0 ? 0.45 : 0.34); } catch (e) {}
      });
    }
    try { sampler.triggerAttackRelease(Tone.Frequency(pitch, 'midi').toNote(), 1.2, now + 0.08, 0.82); } catch (e) {}
  }

  async function auditionBarRange(b0, b1, variant, opts = {}) {
    if (!S || !S.arr) return;
    stopPreview();
    stopAll();
    AudioUnlock.kick();
    await ensureSampler();
    if (!sampler) return;

    const a = S.arr, bs = a.barSteps || 16, B = a.B || 4;
    const spStep = (60 / (a.bpm || 88)) / 4;
    const sStart = b0 * bs, sEnd = (b1 + 1) * bs;
    const now0 = Tone.now() + 0.08;
    const nm = p => Tone.Frequency(p, 'midi').toNote();

    playingVariantId = variant ? variant.id : 'bar';
    if ($t('txLabStopBtn')) $t('txLabStopBtn').disabled = false;
    if (variant) {
      const card = document.querySelector(`#txLabCards .tx-var-card[data-vid="${variant.id}"]`);
      if (card) card.classList.add('playing');
    }

    // 1. 忠實播放原曲右手旋律（或原曲版連埋原本左手）
    const rhNotes = (a.rh || []).filter(n => n.s >= sStart - 0.01 && n.s < sEnd - 0.01);
    for (const n of rhNotes) {
      const dt = (n.s - sStart) * spStep;
      const dur = Math.max(0.12, (Math.min(n.e, sEnd) - n.s) * spStep * 0.94);
      try { sampler.triggerAttackRelease(nm(n.pitch), dur, now0 + dt, Math.min(0.92, (n.vel || 82) / 105)); } catch (e) {}
    }

    if (!variant || variant.id === 'orig') {
      const lhNotes = (a.lh || []).filter(n => n.s >= sStart - 0.01 && n.s < sEnd - 0.01);
      for (const n of lhNotes) {
        const dt = (n.s - sStart) * spStep;
        const dur = Math.max(0.12, (Math.min(n.e, sEnd) - n.s) * spStep * 0.94);
        try { sampler.triggerAttackRelease(nm(n.pitch), dur, now0 + dt, Math.min(0.76, (n.vel || 65) / 110)); } catch (e) {}
      }
    } else {
      // 播放該改編方案對應嘅左手伴奏織體（旋律完全唔郁！）
      const beatSec = 60 / (a.bpm || 88);
      variant.chords.forEach((ch, bi) => {
        const barT = now0 + bi * B * beatSec;
        const vp = voiceForAccomp(ch);
        if (variant.feel === 'plain') {
          // 素顏平板柱式三和弦
          vp.slice(0, 3).forEach(p => {
            try { sampler.triggerAttackRelease(nm(p), beatSec * (B - 0.2), barT, 0.44); } catch (e) {}
          });
        } else if (variant.feel === 'dreamy') {
          // 夢幻留白疏落分解
          try { sampler.triggerAttackRelease(nm(vp[0]), beatSec * (B - 0.15), barT, 0.52); } catch (e) {}
          if (vp[1]) try { sampler.triggerAttackRelease(nm(vp[1]), beatSec * 2.8, barT + beatSec * 0.5, 0.38); } catch (e) {}
          if (vp[2]) try { sampler.triggerAttackRelease(nm(vp[2]), beatSec * 2.2, barT + beatSec * 1.5, 0.36); } catch (e) {}
          if (vp[3]) try { sampler.triggerAttackRelease(nm(vp[3]), beatSec * 1.6, barT + beatSec * 2.5, 0.34); } catch (e) {}
        } else {
          // 戲劇張力／爵士飽滿層次
          vp.forEach((p, pi) => {
            try { sampler.triggerAttackRelease(nm(p), beatSec * 2.1, barT + pi * 0.025, pi === 0 ? 0.58 : 0.40); } catch (e) {}
          });
          if (B >= 3) {
            vp.slice(1).forEach((p, pi) => {
              try { sampler.triggerAttackRelease(nm(p), beatSec * 1.8, barT + beatSec * 2 + pi * 0.02, 0.36); } catch (e) {}
            });
          }
        }
      });
    }

    const totMs = Math.round((b1 - b0 + 1) * B * (60 / (a.bpm || 88)) * 1000) + 420;
    if (opts && opts.waitEnd) {
      return new Promise(resolve => {
        previewDoneResolver = resolve;
        previewTimers.push(setTimeout(() => {
          previewTimers = [];
          playingVariantId = null;
          if (typeof sampler !== 'undefined' && sampler) try { sampler.releaseAll(); } catch (e) {}
          document.querySelectorAll('#txLabCards .tx-var-card.playing').forEach(x => x.classList.remove('playing'));
          if ($t('txLabStopBtn')) $t('txLabStopBtn').disabled = true;
          _finishPreviewPromise(false);
        }, totMs));
      });
    }
    previewTimers.push(setTimeout(() => stopPreview(), totMs));
    return { durationMs: totMs, cancelled: false };
  }

  function applyVariantToMainScore(variant) {
    if (!S || !S.arr || !variant || variant.id === 'orig') return;
    stopPreview();
    Ed.snap();
    const a = S.arr, bs = a.barSteps || 16;
    const b0 = variant.chords[0].bar, b1 = variant.chords[variant.chords.length - 1].bar;
    const s0 = b0 * bs, s1 = (b1 + 1) * bs;

    // 保留右手旋律 100% 唔郁，只更新指定小節區間嘅和弦名與左手伴奏
    a.lh = (a.lh || []).filter(n => n.s < s0 - 0.01 || n.s >= s1 - 0.01);
    a.chords = a.chords || [];
    const f = (a.key && a.key.fifths) || 0;
    const diat = new Set([0, 2, 4, 5, 7, 9, 11].map(i => mod(i + mod(f * 7, 12), 12)));

    for (const ch of variant.chords) {
      const b = ch.bar, st0 = b * bs;
      const rs = Core.chordRootSpell(ch.root, f, diat, ch.suf);
      const bsSp = (ch.bass != null && mod(ch.bass, 12) !== mod(ch.root, 12))
        ? Core.spellRel(rs, mod(ch.bass - ch.root, 12), ch.bass)
        : null;
      a.chords[b] = [{
        step: 0, root: ch.root, suf: ch.suf,
        kind: (Arranger.KIND && Arranger.KIND[ch.suf]) || 'major',
        pcs: chordPcsOf(ch.root, ch.suf),
        bass: bsSp ? mod(ch.bass, 12) : null,
        rs, bs: bsSp,
        name: ch.name.replace(/♯/g, '#').replace(/♭/g, 'b')
      }];

      const vp = voiceForAccomp(ch);
      if (variant.feel === 'dreamy') {
        a.lh.push({ id: Core.nextId(), pitch: vp[0], s: st0, e: st0 + bs, vel: 58 });
        if (vp[1]) a.lh.push({ id: Core.nextId(), pitch: vp[1], s: st0 + 4, e: st0 + bs, vel: 52 });
        if (vp[2]) a.lh.push({ id: Core.nextId(), pitch: vp[2], s: st0 + 8, e: st0 + bs, vel: 50 });
      } else {
        for (const p of vp.slice(0, 3)) {
          a.lh.push({ id: Core.nextId(), pitch: p, s: st0, e: st0 + Math.min(8, bs), vel: 60 });
          if (bs > 8) a.lh.push({ id: Core.nextId(), pitch: p, s: st0 + 8, e: st0 + bs, vel: 56 });
        }
      }
    }

    Ed.changed();
    refreshAnalysis();
    setStat(`✓ 已將「${variant.title}」套用到主樂譜第 ${b0 + 1}–${b1 + 1} 小節（原曲右手旋律完整保留；隨時可按 Ctrl+Z 復原）！`);
  }

  function sendVariantToSongcraftPads(variant) {
    if (!variant || !variant.chords || !variant.chords.length) return;
    stopPreview();
    if (!window.Songcraft || !Songcraft.loadExternalChords) {
      alert('找不到流行作曲工作台模組。');
      return;
    }
    const chList = variant.chords.map(c => ({ root: c.root, suf: c.suf, bass: c.bass, name: c.name }));
    const tonic = curReport ? curReport.key.majPc : 0;
    const bpm = (S && S.arr && S.arr.bpm) || 84;
    const feel = variant.feel === 'dreamy' ? 'minimal' : (variant.feel === 'dramatic' ? 'arp' : 'pop');
    close();
    Songcraft.loadExternalChords(chList, { tonic, bpm, feel, sourceLabel: `${curReport ? curReport.title : '樂譜'} · ${variant.title}` });
  }

  /* ==================== 七、UI 建構、張力 Canvas 繪製與渲染 ==================== */
  function buildUI() {
    if (built) return;
    built = true;
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'txDlg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="tx-card">
        <div class="tx-head">
          <h2>🔬 歌曲樂理 X 光分析室 <span class="tx-badge">v64 好和弦式導賞</span></h2>
          <div class="tx-tabs">
            <button type="button" class="tx-tab on" id="txTabOverview">📈 全曲 X 光與旋律解剖</button>
            <button type="button" class="tx-tab" id="txTabLab">🧪 What-If A/B 換和弦實驗室</button>
            <button type="button" class="tx-tab" id="txTabNarrator">🎬 互動導賞課堂</button>
          </div>
          <span style="flex:1"></span>
          <button type="button" class="tx-btn" id="txClose">✕ 關閉</button>
        </div>

        <div class="tx-stat" id="txStat">100% 離線樂理 X 光分析：一眼睇穿全曲張力曲線、羅馬級數、借用／副屬／低音線條與旋律色彩，仲可以即時做「好和弦式」What-If A/B 換和弦對比！</div>

        <div class="tx-bar">
          <label>分析視角
            <select id="txPerspective">
              <option value="auto">🤖 自動偵測視角</option>
              <option value="pop">🎹 流行／爵士視角（套路骨架／色彩延伸）</option>
              <option value="classical">🎼 古典鋼琴視角（曲式／聲部對話／終止式）</option>
            </select>
          </label>
          <span id="txAutoPerspBadge" class="tx-badge">偵測中</span>
          <span style="flex:1"></span>
          <button type="button" class="tx-btn" id="txRefresh">↺ 重新掃描樂譜</button>
        </div>

        <!-- TAB 1: 全曲 X 光總覽 -->
        <div class="tx-pane" id="txPaneOverview">
          <div class="tx-summary-grid" id="txSummaryCards"></div>
          <div class="tx-form-strip" id="txFormStrip"></div>

          <div class="tx-canvas-box">
            <div class="tx-canvas-hd">
              <b>📈 全曲三合一張力心電圖（點擊圖上任何小節即定位分析與試聽）</b>
              <span class="tx-legend">
                <span><i style="background:#f43f5e"></i>和聲張力</span>
                <span><i style="background:#38bdf8"></i>旋律張力</span>
                <span><i style="background:#10b981"></i>織體／力度能量</span>
                <span>🔥 最高潮 · 🎭 情緒反差</span>
              </span>
            </div>
            <canvas id="txTensionCanvas"></canvas>
          </div>

          <div class="tx-bar-grid" id="txBarGrid"></div>

          <div class="tx-detail-split">
            <div class="tx-detail-box" id="txBarDetail"></div>
            <div class="tx-detail-box" id="txMelodyAnatomy"></div>
          </div>
        </div>

        <!-- TAB 2: What-If A/B 換和弦實驗室 -->
        <div class="tx-pane" id="txPaneLab" hidden>
          <div class="tx-bar">
            <label>實驗起始小節
              <input type="number" id="txLabStart" min="1" value="1" style="width:60px">
            </label>
            <label>比較長度
              <select id="txLabLen">
                <option value="1">單小節（1 小節微調）</option>
                <option value="4" selected>完整樂句（4 小節對比）</option>
              </select>
            </label>
            <button type="button" class="tx-btn" id="txLabStopBtn" disabled>■ 停止試聽</button>
            <span style="font-size:12px;color:#94a3b8">💡 旋律 100% 唔郁，一撳 A/B 聽「原曲 vs 平庸素顏 vs 夢幻留白 vs 戲劇張力」嘅分別！</span>
          </div>
          <div class="tx-lab-grid" id="txLabCards"></div>
        </div>

        <!-- TAB 3: v64 互動導賞課堂（由 js/theory_narrator.js 渲染與驅動） -->
        <div class="tx-pane" id="txPaneNarrator" hidden></div>
      </div>
    `;
    document.body.appendChild(modal);

    const setTab = tab => {
      activeTab = tab;
      [['overview', 'txTabOverview', 'txPaneOverview'], ['lab', 'txTabLab', 'txPaneLab'], ['narrator', 'txTabNarrator', 'txPaneNarrator']].forEach(([t, bt, pn]) => {
        if ($t(bt)) $t(bt).classList.toggle('on', t === tab);
        if ($t(pn)) $t(pn).hidden = t !== tab;
      });
      if (tab === 'overview') setTimeout(drawTensionCanvas, 20);
      if (tab === 'lab') renderLab();
      if (tab === 'narrator' && window.TheoryNarrator) TheoryNarrator.mount($t('txPaneNarrator'), curReport, effectivePerspective());
    };
    $t('txTabOverview').onclick = () => setTab('overview');
    $t('txTabLab').onclick = () => setTab('lab');
    if ($t('txTabNarrator')) $t('txTabNarrator').onclick = () => setTab('narrator');
    $t('txClose').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };
    $t('txPerspective').onchange = e => { curPerspective = e.target.value; renderOverview(); if (activeTab === 'narrator' && window.TheoryNarrator) TheoryNarrator.onContextChange(curReport, effectivePerspective()); };
    $t('txRefresh').onclick = () => { refreshAnalysis(); setStat('↺ 已重新掃描目前樂譜並更新所有樂理 X 光分析。'); };
    $t('txLabStart').onchange = () => {
      if (!curReport) return;
      labStartBar = clamp((+$t('txLabStart').value || 1) - 1, 0, curReport.totalBars - 1);
      $t('txLabStart').value = labStartBar + 1;
      renderLab();
    };
    $t('txLabLen').onchange = () => {
      labLenBars = +$t('txLabLen').value || 4;
      renderLab();
    };
    $t('txLabStopBtn').onclick = stopPreview;

    $t('txTensionCanvas').onclick = e => {
      if (!curReport || !curReport.bars.length) return;
      const r = e.currentTarget.getBoundingClientRect();
      const padL = 34, padR = 16, plotW = Math.max(10, r.width - padL - padR);
      const x = e.clientX - r.left - padL;
      const idx = clamp(Math.floor((x / plotW) * curReport.bars.length), 0, curReport.bars.length - 1);
      selectBar(idx, true);
    };

    window.addEventListener('keydown', e => {
      if (!openFlag) return;
      if (e.code === 'Escape') { e.preventDefault(); stopPreview(); close(); }
    });
  }

  function effectivePerspective() {
    if (!curReport) return 'pop';
    return curPerspective === 'auto' ? curReport.perspectiveAuto : curPerspective;
  }

  function drawTensionCanvas() {
    const cv = $t('txTensionCanvas');
    if (!cv || !curReport || !curReport.bars.length) return;
    const w = cv.clientWidth || 780, h = cv.clientHeight || 178;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const bars = curReport.bars, n = bars.length;
    const padL = 34, padR = 16, padT = 24, padB = 24;
    const plotW = Math.max(20, w - padL - padR), plotH = Math.max(20, h - padT - padB);
    const xOf = i => padL + ((i + 0.5) / n) * plotW;
    const yOf = val => padT + (1 - clamp(val, 0, 100) / 100) * plotH;

    // 水平輔助格線
    g.strokeStyle = 'rgba(148,163,184,0.14)';
    g.fillStyle = '#64748b';
    g.font = '10px ui-monospace,monospace';
    for (const v of [25, 50, 75, 100]) {
      const y = yOf(v);
      g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
      g.fillText(String(v), 6, y + 3);
    }

    // 選中小節底色柱
    const bw = plotW / n;
    g.fillStyle = 'rgba(56,189,248,0.15)';
    g.fillRect(padL + selBarIdx * bw, padT, bw, plotH);

    // 畫三條張力曲線
    const drawCurve = (getter, color, width) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      bars.forEach((b, i) => {
        const x = xOf(i), y = yOf(getter(b));
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
      g.fillStyle = color;
      bars.forEach((b, i) => {
        g.beginPath();
        g.arc(xOf(i), yOf(getter(b)), i === selBarIdx ? 4.2 : 2.5, 0, Math.PI * 2);
        g.fill();
      });
    };

    drawCurve(b => b.tension.energy, '#10b981', 2);
    drawCurve(b => b.tension.mel,    '#38bdf8', 2);
    drawCurve(b => b.tension.harm,   '#f43f5e', 2.4);

    // 標出小節編號、最高潮 🔥 與反差位 🎭
    g.textAlign = 'center';
    bars.forEach((b, i) => {
      const x = xOf(i);
      if (n <= 24 || i % 2 === 0 || i === selBarIdx) {
        g.fillStyle = i === selBarIdx ? '#7dd3fc' : '#94a3b8';
        g.font = i === selBarIdx ? 'bold 10.5px ui-monospace,monospace' : '10px ui-monospace,monospace';
        g.fillText('m' + b.bar1, x, h - 7);
      }
      if (b.isClimax) {
        g.font = '12px sans-serif';
        g.fillText('🔥', x, Math.max(14, yOf(Math.max(b.tension.harm, b.tension.mel, b.tension.energy)) - 7));
      } else if (b.isContrastDrop) {
        g.font = '12px sans-serif';
        g.fillText('🎭', x, Math.max(14, yOf(b.tension.energy) - 7));
      }
    });
    g.textAlign = 'left';
  }

  function renderOverview() {
    if (!curReport) return;
    const persp = effectivePerspective();
    const badge = $t('txAutoPerspBadge');
    if (badge) {
      badge.textContent = persp === 'classical'
        ? `🎼 古典鋼琴視角${curPerspective === 'auto' ? '（自動偵測）' : ''}`
        : `🎹 流行／爵士視角${curPerspective === 'auto' ? '（自動偵測）' : ''}`;
    }

    // 1. 摘要卡
    const sumBox = $t('txSummaryCards');
    const climTxt = curReport.climaxBars.length ? curReport.climaxBars.map(x => 'm' + x).join('、') : '平穩抒情';
    const contTxt = curReport.contrastBars.length ? curReport.contrastBars.map(x => 'm' + x).join('、') : '平順過渡';
    sumBox.innerHTML = `
      <div class="tx-sum-card">
        <small>調性與規模</small>
        <b>${esc(curReport.key.name)} 調 · ${curReport.totalBars} 小節</b>
        <span>${curReport.composer ? '作曲：' + esc(curReport.composer) : '偵測拍號 ' + curReport.B + '/4'}</span>
      </div>
      <div class="tx-sum-card">
        <small>情緒高潮與反差位</small>
        <b>🔥 高潮 ${esc(climTxt)}</b>
        <span>🎭 反差抽空：${esc(contTxt)}</span>
      </div>
      <div class="tx-sum-card">
        <small>神來之筆偵測</small>
        <b>共捕捉 ${curReport.stats.magicCount} 處樂理亮點</b>
        <span>含借用和弦、副屬推進、低音線條與終止式</span>
      </div>
      <div class="tx-sum-card">
        <small>旋律色彩指紋</small>
        <b>延伸音 ${curReport.stats.extPct}% · 外音 ${curReport.stats.nctPct}%</b>
        <span>${curReport.stats.extPct >= 20 ? '高級色彩豐富（印象派／林家謙感）' : '骨幹清晰紮實、流暢好聽'}</span>
      </div>
    `;

    // 2. 曲式 / 流行套路橫帶
    const fStrip = $t('txFormStrip');
    if (persp === 'classical') {
      const cf = curReport.classicalForm;
      fStrip.innerHTML = `<b>🎼 古典曲式骨架：${esc(cf.formType)}</b>` +
        cf.phrases.map(p => `<span class="tx-form-pill" data-jump="${p.bar0}" title="${esc(p.desc)}">${esc(p.tag)} (m${p.bar0 + 1}–${p.bar1 + 1})</span>`).join('');
    } else {
      const pp = curReport.popPatterns;
      fStrip.innerHTML = `<b>🎹 偵測到嘅流行／爵士套路：</b>` +
        (pp.length
          ? pp.map(p => `<span class="tx-form-pill" data-jump="${p.barA - 1}" title="${esc(p.desc)}">${esc(p.name)} (m${p.barA}–${p.barB})</span>`).join('')
          : '<span style="color:#94a3b8">自由原創和聲走向（點擊下方任意小節睇詳細羅馬級數，或去 What-If 實驗室試流行改編！）</span>');
    }
    fStrip.querySelectorAll('[data-jump]').forEach(el => {
      el.onclick = () => selectBar(+el.dataset.jump, true);
    });

    // 3. 逐小節卡片格陣
    const grid = $t('txBarGrid');
    grid.innerHTML = curReport.bars.map(b => {
      const tags = b.magic.slice(0, 2).map(m => `<span class="tx-mtag tx-m-${m.kind}">${esc(m.badge)}</span>`).join('');
      return `<div class="tx-bcell ${b.bar === selBarIdx ? 'sel' : ''} ${b.isClimax ? 'is-climax' : ''} ${b.isContrastDrop ? 'is-contrast' : ''}" data-bi="${b.bar}">
        <div class="tx-bcell-top"><span>m${b.bar1}</span><span>張力 ${b.tension.overall}${b.isClimax ? ' 🔥' : b.isContrastDrop ? ' 🎭' : ''}</span></div>
        <div class="tx-bcell-ch">${esc(b.primaryChord)}</div>
        <div class="tx-bcell-rn">${esc(b.primaryRn)}</div>
        ${tags ? `<div class="tx-magic-tags">${tags}</div>` : ''}
      </div>`;
    }).join('');
    grid.querySelectorAll('.tx-bcell').forEach(el => {
      el.onclick = () => selectBar(+el.dataset.bi, true);
    });

    renderSelectedBarDetail();
    drawTensionCanvas();
  }

  function renderSelectedBarDetail() {
    if (!curReport || !curReport.bars[selBarIdx]) return;
    const b = curReport.bars[selBarIdx];
    const det = $t('txBarDetail');
    const ana = $t('txMelodyAnatomy');

    const reasons = [];
    if (b.magic.length) {
      for (const m of b.magic) reasons.push(`<li><b>${esc(m.title)}</b>：${esc(m.explain)}</li>`);
    } else if (b.events.length) {
      const e0 = b.events[0];
      const degDesc = e0.degRel === 0 ? '建立調性主心骨，聽落最穩定踏實'
        : e0.degRel === 7 ? '屬和弦張力位，推動聽眾期待下一個解決'
        : e0.degRel === 5 ? '下屬和弦開闊溫暖，拉開情緒空間'
        : e0.degRel === 9 || e0.degRel === 8 ? '關係副和弦，帶出溫柔內斂嘅情感過渡'
        : '過渡和聲，流暢銜接前後樂句';
      reasons.push(`<li><b>調內基礎和聲 ${esc(e0.name)}（${esc(e0.rn)}）</b>：${degDesc}。</li>`);
    }
    if (b.exprs.length) {
      reasons.push(`<li><b>原譜表情指示</b>：標示「${esc(b.exprs.join('、'))}」，配合本小節張力（和聲 ${b.tension.harm} · 旋律 ${b.tension.mel} · 能量 ${b.tension.energy}）塑造氣氛。</li>`);
    }

    det.innerHTML = `
      <h3>
        <span>🔍 第 ${b.bar1} 小節解碼：${esc(b.primaryChord)}（${esc(b.primaryRn)}）</span>
        <span>
          <button type="button" class="tx-btn" id="txPlayBarBtn" style="padding:3px 8px;font-size:11.5px">▶ 試聽此節</button>
          <button type="button" class="tx-btn sky" id="txGoLabBtn" style="padding:3px 8px;font-size:11.5px">🧪 攞呢段去 What-If 換和弦</button>
        </span>
      </h3>
      <ul class="tx-explain-list">${reasons.join('')}</ul>
    `;
    if ($t('txPlayBarBtn')) $t('txPlayBarBtn').onclick = () => auditionBarRange(b.bar, b.bar, null);
    if ($t('txGoLabBtn')) $t('txGoLabBtn').onclick = () => {
      labStartBar = b.bar;
      if ($t('txLabStart')) $t('txLabStart').value = labStartBar + 1;
      $t('txTabLab').click();
    };

    // 旋律音色彩解剖面板
    const mNotes = b.melody.notes;
    ana.innerHTML = `
      <h3>
        <span>🎨 第 ${b.bar1} 小節旋律音色彩解剖（主旋律：${b.melody.leadHand === 'LH' ? '左手對話' : '右手'}）</span>
        <span style="font-size:11px;color:#94a3b8">點任何粒音即試聽撞色</span>
      </h3>
      <div class="tx-mel-pills">
        ${mNotes.length
          ? mNotes.map((n, i) => `<button type="button" class="tx-npill tx-role-${n.role}" data-mni="${i}" title="${esc(n.explain)}"><b>${esc(n.name)}</b><small>${esc(n.intervalName)}</small></button>`).join('')
          : '<span style="font-size:12px;color:#64748b">本小節為休止符或延續音。</span>'}
      </div>
      <div id="txMelHint" style="font-size:12px;color:#cbd5e1;line-height:1.45;margin-top:4px">
        ${mNotes.length ? esc(mNotes[0].explain) : ''}
      </div>
      <div style="font-size:11px;color:#94a3b8;display:flex;gap:10px;flex-wrap:wrap">
        <span>🟢 綠底 = 骨幹音 (1/3/5 穩定)</span>
        <span>🟣 紫底 = 色彩延伸 (7/9/11/13 高級)</span>
        <span>🟡 黃底 = 和弦外音 (經過／倚音張力)</span>
      </div>
    `;
    ana.querySelectorAll('.tx-npill').forEach(btn => {
      btn.onclick = () => {
        const n = mNotes[+btn.dataset.mni];
        if (!n) return;
        const hEl = $t('txMelHint');
        if (hEl) hEl.textContent = n.explain;
        const ev = b.events[0] || null;
        auditionSingleNoteOverChord(n.pitch, ev);
      };
    });
  }

  function selectBar(idx, playAudio) {
    if (!curReport || !curReport.bars.length) return;
    selBarIdx = clamp(idx, 0, curReport.bars.length - 1);
    document.querySelectorAll('#txBarGrid .tx-bcell').forEach((el, i) => el.classList.toggle('sel', i === selBarIdx));
    renderSelectedBarDetail();
    drawTensionCanvas();
    if (playAudio) auditionBarRange(selBarIdx, selBarIdx, null);
  }

  function renderLab() {
    if (!curReport || !S || !S.arr) return;
    const b0 = clamp(labStartBar, 0, curReport.totalBars - 1);
    const b1 = clamp(b0 + labLenBars - 1, b0, curReport.totalBars - 1);
    if ($t('txLabStart')) { $t('txLabStart').max = curReport.totalBars; $t('txLabStart').value = b0 + 1; }
    labVariants = buildWhatIfVariants(S.arr, b0, b1, curReport);

    const host = $t('txLabCards');
    host.innerHTML = labVariants.map((v, idx) => `
      <div class="tx-var-card ${v.cls}" data-vid="${v.id}">
        <div class="tx-var-hd">
          <b>${esc(v.title)}</b>
          <span style="font-size:11px;color:#94a3b8">m${b0 + 1}${b1 > b0 ? '–' + (b1 + 1) : ''}</span>
        </div>
        <div class="tx-var-chords">
          ${v.chords.map(c => `<span class="tx-vch ${c.changed ? 'changed' : ''}">m${c.bar + 1}: ${esc(c.name)}</span>`).join('')}
        </div>
        <div class="tx-var-why">${esc(v.why)}</div>
        <div class="tx-var-acts">
          <button type="button" class="tx-btn sky" data-vplay="${idx}">▶ 試聽對比</button>
          ${v.id !== 'orig' ? `<button type="button" class="tx-btn primary" data-vapply="${idx}" title="保持原曲右手旋律，只將此組和弦與左手伴奏套入主樂譜（可用 Ctrl+Z 復原）">✓ 套用到主譜</button>` : ''}
          <button type="button" class="tx-btn" data-vpads="${idx}" title="將呢組和弦直接送去流行作曲工作台和弦墊，方便你自己即興寫新歌！">🎹 偷師去和弦墊</button>
        </div>
      </div>
    `).join('');

    host.querySelectorAll('[data-vplay]').forEach(btn => {
      btn.onclick = () => auditionBarRange(b0, b1, labVariants[+btn.dataset.vplay]);
    });
    host.querySelectorAll('[data-vapply]').forEach(btn => {
      btn.onclick = () => applyVariantToMainScore(labVariants[+btn.dataset.vapply]);
    });
    host.querySelectorAll('[data-vpads]').forEach(btn => {
      btn.onclick = () => sendVariantToSongcraftPads(labVariants[+btn.dataset.vpads]);
    });
  }

  function refreshAnalysis() {
    if (!S || !S.arr) return null;
    curReport = analyzeScore(S.arr, S.keyCh || {}, { title: S.title, composer: S.composer });
    if (selBarIdx >= curReport.totalBars) selBarIdx = 0;
    if (labStartBar >= curReport.totalBars) labStartBar = 0;
    if (openFlag) {
      renderOverview();
      if (activeTab === 'lab') renderLab();
      if (window.TheoryNarrator && $t('txPaneNarrator')) TheoryNarrator.onContextChange(curReport, effectivePerspective());
    }
    return curReport;
  }

  function open(tab) {
    if (!S || !S.arr) {
      alert('請先匯入任何一首流行或古典五線譜（或者載入示範曲），再打開「🔬 歌曲樂理 X 光室」！');
      return;
    }
    buildUI();
    if (tab) activeTab = tab;
    curPerspective = 'auto';
    if ($t('txPerspective')) $t('txPerspective').value = 'auto';
    openFlag = true;
    $t('txDlg').hidden = false;
    refreshAnalysis();
    [['overview', 'txTabOverview', 'txPaneOverview'], ['lab', 'txTabLab', 'txPaneLab'], ['narrator', 'txTabNarrator', 'txPaneNarrator']].forEach(([t, bt, pn]) => {
      if ($t(bt)) $t(bt).classList.toggle('on', t === activeTab);
      if ($t(pn)) $t(pn).hidden = t !== activeTab;
    });
    setTimeout(() => {
      if (activeTab === 'overview') drawTensionCanvas();
      else if (activeTab === 'lab') renderLab();
      else if (activeTab === 'narrator' && window.TheoryNarrator) TheoryNarrator.mount($t('txPaneNarrator'), curReport, effectivePerspective());
    }, 25);
  }

  function close() {
    if (window.TheoryNarrator) TheoryNarrator.stopClassroom();
    stopPreview();
    openFlag = false;
    if ($t('txDlg')) $t('txDlg').hidden = true;
  }

  function focusBarVisual(barIdx) {
    if (!curReport || !curReport.bars.length) return;
    selBarIdx = clamp(barIdx, 0, curReport.bars.length - 1);
    document.querySelectorAll('#txBarGrid .tx-bcell').forEach((el, i) => el.classList.toggle('sel', i === selBarIdx));
    if (typeof window.ensureSystemView === 'function' && S && S.arr) {
      try { window.ensureSystemView(selBarIdx, { force: true }); } catch (e) {}
    }
    if (typeof highlight === 'function' && S && S.arr) {
      try { highlight(selBarIdx * (S.arr.B || 4)); } catch (e) {}
    }
  }

  ['btnTheoryXrayLearn', 'btnTheoryXrayCreate'].forEach(id => {
    const b = $t(id);
    if (b) b.onclick = () => open('overview');
  });

  return {
    open,
    close,
    get isOpen() { return openFlag; },
    analyzeScore,
    analyzeCurrentScore: () => refreshAnalysis(),
    buildWhatIfVariants,
    auditionBarRange,
    stopPreview,
    focusBarVisual,
    getReport: () => curReport,
    getPerspective: () => effectivePerspective(),
    setStatusText: setStat,
    _test: {
      keyMetaFrom,
      analyzeRomanNumeral,
      analyzeScore,
      buildWhatIfVariants,
      detectPopProgressions,
      detectClassicalForm
    }
  };
})();
