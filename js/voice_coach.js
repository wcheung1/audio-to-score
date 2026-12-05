/* ==================== v62 廣東話老師語音旁白陪練 (js/voice_coach.js) ====================
   100% 離線免費（瀏覽器原生 Web Speech API zh-HK 廣東話神經語音），零外部依賴：
   1. 四條黃金法則：
      - 絕唔喺彈緊琴嗰陣出聲：一落鍵彈琴即時 bargeIn() 靜音讓路
      - 簡短自然香港廣東話口語（1–3 秒講重點，唔長氣）
      - 三檔模式：🔇 靜音 / 🗣️ 簡短指令 / 👩‍🏫 完整老師點評
      - 同步浮動老師字幕條（戴住電鋼琴耳筒聽唔到平板喇叭都一眼睇清指示）
   2. 智能技巧診斷（analyzePassForCoaching）：
      - 精準找出最薄弱小節與左右手錯誤比例、跟拍搶拍／拖拍傾向、停頓卡頓位，自動組裝對症下藥嘅廣東話老師指導語
   ======================================================================================== */
window.VoiceCoach = (() => {
  const $v = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  const STORE_MODE = 'os.prVoiceMode';
  const STORE_URI  = 'os.prVoiceURI';
  const STORE_RATE = 'os.prVoiceRate';

  const st = {
    mode: (() => {
      try {
        const v = localStorage.getItem(STORE_MODE);
        return ['off', 'cue', 'coach'].includes(v) ? v : 'coach';
      } catch (e) { return 'coach'; }
    })(),
    voiceURI: (() => { try { return localStorage.getItem(STORE_URI) || ''; } catch (e) { return ''; } })(),
    rate: (() => {
      try {
        const v = parseFloat(localStorage.getItem(STORE_RATE) || '1.02');
        return isFinite(v) ? clamp(v, 0.8, 1.3) : 1.02;
      } catch (e) { return 1.02; }
    })(),
    lastNonOffMode: 'coach',
    voices: [],
    unlocked: false,
    speaking: false,
    lastSpokeText: '',
    lastSpokeAt: 0,
    lastSpokenAny: '',      // v85：永遠記低最後一句老師點評，俾畫面「▶ 重聽」掣隨時重播
    speakGen: 0,            // 單調遞增編號，防止舊語音 cancel 回調誤蓋新語音狀態
    speakDeferTimer: null,
    speakFallbackTimer: null,
    activeUtterance: null,  // { text, important, finished, autoResumedOnce, startedAt }
    pendingResume: null,    // { text, interruptedAt, keysSinceInterrupt }（彈琴中斷後鬆手自動續講！）
    resumeTimer: null,
    lastHeldCount: 0,
    captionTimer: null,
    listeners: new Set()
  };
  if (st.mode !== 'off') st.lastNonOffMode = st.mode;

  function hasSpeechAPI() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  /* ==================== 一、香港廣東話語音自動優選 ==================== */
  function scoreCantoneseVoice(v) {
    if (!v) return -1;
    const lang = String(v.lang || '').toLowerCase().replace('_', '-');
    const name = String(v.name || '').toLowerCase();
    let sc = 0;
    if (lang === 'zh-hk' || lang.startsWith('yue')) sc += 100;
    else if (name.includes('cantonese') || name.includes('hong kong') || name.includes('粵') || name.includes('廣東') || name.includes('香港')) sc += 95;
    else if (lang === 'zh-tw') sc += 30;
    else if (lang.startsWith('zh')) sc += 15;
    else return -1;

    // 優先自然神經語音（Windows Edge HiuGaai / HiuMaan / WanLung；Apple iPad/Mac Sinji / Siri / Enhanced）
    if (/hiugaai|hiumaan|wanlung/.test(name)) sc += 35;
    if (/natural|online|neural|enhanced|premium|siri/.test(name)) sc += 25;
    if (/sinji|sin-ji/.test(name)) sc += 22;
    if (v.localService) sc += 4;
    return sc;
  }

  function refreshVoices() {
    if (!hasSpeechAPI()) return [];
    let list = [];
    try { list = window.speechSynthesis.getVoices() || []; } catch (e) { list = []; }
    const scored = list
      .map(v => ({ v, score: scoreCantoneseVoice(v) }))
      .filter(x => x.score >= 0)
      .sort((a, b) => b.score - a.score || a.v.name.localeCompare(b.v.name));
    st.voices = scored.map(x => x.v);
    if (st.voiceURI && !st.voices.some(v => v.voiceURI === st.voiceURI)) {
      st.voiceURI = '';
    }
    notifyListeners();
    return st.voices;
  }

  function pickVoice() {
    if (!st.voices.length) refreshVoices();
    if (st.voiceURI) {
      const hit = st.voices.find(v => v.voiceURI === st.voiceURI);
      if (hit) return hit;
    }
    return st.voices[0] || null;
  }

  function isCantoneseVoice(v) {
    if (!v) return false;
    const lang = String(v.lang || '').toLowerCase().replace('_', '-');
    const name = String(v.name || '').toLowerCase();
    return lang === 'zh-hk' || lang.startsWith('yue') || /cantonese|hong kong|hiugaai|hiumaan|wanlung|sinji|粵|廣東|香港/.test(name);
  }

  if (hasSpeechAPI()) {
    refreshVoices();
    try { window.speechSynthesis.addEventListener('voiceschanged', refreshVoices); }
    catch (e) { try { window.speechSynthesis.onvoiceschanged = refreshVoices; } catch (_) {} }
  }

  function unlock() {
    if (st.unlocked || !hasSpeechAPI()) return;
    st.unlocked = true;
    try {
      const u = new SpeechSynthesisUtterance('');
      u.volume = 0;
      u.lang = 'zh-HK';
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  /* ==================== 二、浮動老師字幕條（靜默視覺同步） ==================== */
  function ensureCaptionEl() {
    if (typeof document === 'undefined' || !document.body) return null;
    let el = $v('prVoiceCaption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'prVoiceCaption';
      el.className = 'pr-voice-caption';
      el.hidden = true;
      document.body.appendChild(el);
    }
    return el;
  }

  function showCaption(text, durationMs = 4200, opts = {}) {
    const el = ensureCaptionEl();
    if (!el) return;
    if (st.captionTimer) { clearTimeout(st.captionTimer); st.captionTimer = null; }
    const interrupted = !!opts.interrupted;
    const mutedPreview = !!opts.mutedPreview;
    const safeTxt = String(text).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
    const tagHtml = interrupted
      ? '<span class="pr-vc-tag">⏸ 鬆手自動續講</span>'
      : (mutedPreview ? '<span class="pr-vc-tag">🔇 靜音字幕</span>' : '');
    const btnLbl = interrupted ? '▶ 續講' : (mutedPreview ? '▶ 播呢句' : '▶ 重聽');
    el.classList.toggle('interrupted', interrupted);
    el.innerHTML = `<span class="pr-vc-ico">👩‍🏫</span>${tagHtml}<span class="pr-vc-txt">${safeTxt}</span><button type="button" class="pr-vc-play" id="prVcReplayBtn" title="點一下即刻重播／續講剛才老師呢句說話">${btnLbl}</button>`;
    const rbtn = el.querySelector('#prVcReplayBtn');
    if (rbtn) {
      rbtn.onclick = e => {
        e.stopPropagation();
        replayLast();
      };
    }
    el.hidden = false;
    st.captionTimer = setTimeout(() => { el.hidden = true; }, Math.max(2200, durationMs));
  }

  function hideCaption() {
    if (st.captionTimer) { clearTimeout(st.captionTimer); st.captionTimer = null; }
    const el = $v('prVoiceCaption');
    if (el) el.hidden = true;
  }


  /* ==================== 三、粵語正音預處理 ＋ 香港樂手夾英文精簡和弦讀法（字幕與發音分離） ==================== */
  const ROMAN_DIGIT_HK = {
    'I': '一', 'II': '二', 'III': '三', 'IV': '四', 'V': '五', 'VI': '六', 'VII': '七',
    'i': '一', 'ii': '二', 'iii': '三', 'iv': '四', 'v': '五', 'vi': '六', 'vii': '七'
  };

  function spellNoteNameHK(letter, acc) {
    let out = String(letter || '').toUpperCase();
    if (acc === '#' || acc === '♯') out += ' sharp';
    else if (acc === 'b' || acc === '♭') out += ' flat';
    return out;
  }

  function chordToSpokenHK(sym) {
    // 香港樂手夾英文精簡讀法：Dm7 → D minor 7、Cmaj7 → C major 7、F#m7 → F sharp minor 7、C/E → C on E
    const raw = String(sym || '').trim();
    if (!raw) return '';
    let body = raw, slash = '';
    if (!/6\/9$/.test(raw) && raw.includes('/')) {
      const idx = raw.lastIndexOf('/');
      const after = raw.slice(idx + 1);
      if (/^[A-G][#b♯♭]?$/.test(after)) {
        body = raw.slice(0, idx);
        slash = after;
      }
    }
    const m = body.match(/^([A-G])([#b♯♭]?)(.*)$/);
    if (!m) return raw;
    const rootSpoken = spellNoteNameHK(m[1], m[2]);
    let q = (m[3] || '').trim();
    let qSpoken = '';
    if (q) {
      if (/^(?:maj9|M9|Δ9)$/.test(q)) qSpoken = 'major 9';
      else if (/^(?:maj7#11|M7#11)$/.test(q)) qSpoken = 'major 7 sharp 11';
      else if (/^(?:maj7|M7|Δ7|Δ)$/.test(q)) qSpoken = 'major 7';
      else if (/^(?:m\(maj7\)|mmaj7|mM7)$/.test(q)) qSpoken = 'minor major 7';
      else if (/^(?:m7b5|m7♭5|ø7|ø)$/.test(q)) qSpoken = 'half diminished';
      else if (/^(?:m11)$/.test(q)) qSpoken = 'minor 11';
      else if (/^(?:m9)$/.test(q)) qSpoken = 'minor 9';
      else if (/^(?:m7)$/.test(q)) qSpoken = 'minor 7';
      else if (/^(?:m6\/9)$/.test(q)) qSpoken = 'minor 6 9';
      else if (/^(?:m6)$/.test(q)) qSpoken = 'minor 6';
      else if (/^(?:madd9)$/.test(q)) qSpoken = 'minor add 9';
      else if (/^(?:m)$/.test(q)) qSpoken = 'minor';
      else if (/^(?:7sus4|7sus)$/.test(q)) qSpoken = '7 sus 4';
      else if (/^(?:9sus4|9sus)$/.test(q)) qSpoken = '9 sus 4';
      else if (/^(?:sus4|sus)$/.test(q)) qSpoken = 'sus 4';
      else if (/^(?:sus2)$/.test(q)) qSpoken = 'sus 2';
      else if (/^(?:add9)$/.test(q)) qSpoken = 'add 9';
      else if (/^(?:dim7|°7|o7)$/.test(q)) qSpoken = 'diminished 7';
      else if (/^(?:dim|°|o)$/.test(q)) qSpoken = 'diminished';
      else if (/^(?:aug|\+)$/.test(q)) qSpoken = 'augmented';
      else if (/^(?:6\/9)$/.test(q)) qSpoken = '6 9';
      else if (/^7b9$|^7♭9$/.test(q)) qSpoken = '7 flat 9';
      else if (/^7#9$|^7♯9$/.test(q)) qSpoken = '7 sharp 9';
      else if (/^7#11$|^7♯11$/.test(q)) qSpoken = '7 sharp 11';
      else if (/^7b13$|^7♭13$/.test(q)) qSpoken = '7 flat 13';
      else if (/^7#5$|^7\+5$/.test(q)) qSpoken = '7 sharp 5';
      else if (/^13b9$|^13♭9$/.test(q)) qSpoken = '13 flat 9';
      else if (/^(?:6|7|9|11|13)$/.test(q)) qSpoken = q;
      else qSpoken = q.replace(/#/g, ' sharp ').replace(/♯/g, ' sharp ').replace(/b/g, ' flat ').replace(/♭/g, ' flat ');
    }
    let out = qSpoken ? `${rootSpoken} ${qSpoken}` : rootSpoken;
    if (slash) {
      const sm = slash.match(/^([A-G])([#b♯♭]?)$/);
      if (sm) out += ' on ' + spellNoteNameHK(sm[1], sm[2]);
    }
    return out;
  }

  function romanTokenToNumberHK(tok) {
    const m = String(tok || '').trim().match(/^([b♭#♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)/);
    if (!m) return null;
    const pre = (m[1] === 'b' || m[1] === '♭') ? '降' : (m[1] === '#' || m[1] === '♯') ? '升' : '';
    const num = ROMAN_DIGIT_HK[m[2]];
    return num ? (pre + num) : null;
  }

  function romanToSpokenHK(rn) {
    const raw = String(rn || '').trim();
    if (!raw) return '';
    const sec = raw.match(/^(?:sub)?(V)(7|9|13)?\/([b♭#♯]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i))$/);
    if (sec) {
      const isSub = raw.startsWith('sub');
      const tgt = romanTokenToNumberHK(sec[3]) || sec[3];
      const q = sec[2] ? ('五' + sec[2]) : '五級';
      return isSub ? `去${tgt}級嘅三全音代理` : `去${tgt}級嘅${q}`;
    }
    if (/^iv6$/i.test(raw) && raw[0] === 'i') return '借用 minor 四級 6';
    if (raw === 'iv' || raw === 'ivm' || raw === 'IVm' || raw === 'IVm6') return raw.endsWith('6') ? '借用 minor 四級 6' : '借用 minor 四級';
    if (/^[b♭]VI(?:maj7|add9)?$/.test(raw)) return '降六級';
    if (/^[b♭]VII(?:add9|7|9)?$/.test(raw)) return '降七級';
    if (/^[b♭]III(?:maj7)?$/.test(raw)) return '降三級';

    const m = raw.match(/^([b♭#♯]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/);
    if (!m) return raw;
    const pre = (m[1] === 'b' || m[1] === '♭') ? '降' : (m[1] === '#' || m[1] === '♯') ? '升' : '';
    const deg = ROMAN_DIGIT_HK[m[2]];
    const isLower = m[2] === m[2].toLowerCase();
    const rest = m[3] || '';
    if (/ø|m7b5/.test(rest)) return `半減${pre}${deg}級`;
    if (/°7|dim7/.test(rest)) return `減七${pre}${deg}級`;
    if (/°|dim/.test(rest)) return `減${pre}${deg}級`;
    if (/\+|aug/.test(rest)) return `增${pre}${deg}級`;
    if (/maj7/.test(rest)) return `${pre}${deg}級 major 7`;
    if (/^7sus4$/.test(rest)) return `${pre}${deg}級 7 sus 4`;
    if (/^7$/.test(rest)) return `${pre}${deg}七`;
    if (isLower && (m[2] === 'iv' || m[2] === 'i' || m[2] === 'v')) return `minor ${pre}${deg}級${rest ? ' ' + rest : ''}`;
    return `${pre}${deg}級`;
  }

  function prepareCantoneseTTS(text) {
    let s = String(text || '').trim();
    if (!s) return '';

    // 1. 保護本身正音係「蛋(daan6)」嘅詞，絕唔誤改做「壇」
    const protectWords = [
      '彈性速度', '彈性', '彈力', '反彈', '彈跳', '彈開', '彈弓',
      '子彈', '炸彈', '彈出視窗', '彈窗', '彈出報告', '彈返出嚟', '彈返轉頭'
    ];
    const placeholders = [];
    protectWords.forEach((w, idx) => {
      if (s.includes(w)) {
        const tok = `§§P${idx}§§`;
        placeholders.push([tok, w]);
        s = s.split(w).join(tok);
      }
    });

    // 2. 副屬／借用和弦語法
    s = s.replace(/\b(?:sub)?V(?:7|9|13)?\/[b♭#♯]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)\b/g, m => romanToSpokenHK(m));
    s = s.replace(/\bIVm6\b/g, '借用 minor 四級 6').replace(/\bIVm\b/g, '借用 minor 四級');

    // 3. 連續羅馬數字進行（如 I–V–vi–IV、ii–V–I、IV → V → iii → vi）：轉成精簡「一五六四」「二五一」講法（兼容所有舊版 iPad Safari，唔用 lookbehind）
    const rnUnit = '(?:[b♭#♯]?(?:VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(?:maj7|m7b5|7sus4|dim7|°7|ø7|°|ø|\\+|7|6)?)';
    const rnChainRe = new RegExp(`(^|[^A-Za-z])(${rnUnit}(?:\\s*(?:→|–|—|-)\\s*${rnUnit}){1,7})(?![A-Za-z])`, 'g');
    s = s.replace(rnChainRe, (_, pre, full) => {
      const parts = full.split(/\s*(?:→|–|—|-)\s*/).filter(Boolean);
      const nums = parts.map(romanTokenToNumberHK);
      if (nums.every(Boolean)) return pre + nums.join('');
      return pre + parts.map(romanToSpokenHK).join(' 去 ');
    });

    // 4. 單個羅馬級數（避免誤傷 iPad / AI / MIDI / V4）
    s = s.replace(/(^|[^A-Za-z0-9])([b♭#♯]?(?:VII|VI|IV|III|II|vii|vi|iv|iii|ii)(?:maj7|m7b5|7sus4|dim7|°7|ø7|°|ø|7|6)?)(?![A-Za-z0-9])/g, (_, pre, m) => pre + romanToSpokenHK(m));
    s = s.replace(/(^|[^A-Za-z0-9])((?:I|V|i|v)(?:7|maj7|ø7|°7))(?![A-Za-z0-9])/g, (_, pre, m) => pre + romanToSpokenHK(m));

    // 5. 香港樂手夾英文和弦讀法（Dm7 → D minor 7, Cmaj7 → C major 7, C/E → C on E, F#m7 → F sharp minor 7）
    const chordRe = /(^|[^A-Za-z])([A-G](?:[#b♯♭]?)(?:maj9|maj7#11|maj7|M7|m\(maj7\)|mmaj7|m7b5|m7♭5|m11|m9|m7|m6\/9|m6|madd9|m|7sus4|9sus4|sus4|sus2|add9|dim7|dim|aug|6\/9|7b9|7#9|7#11|7b13|7#5|13b9|13|11|9|7|6|°7|°|ø7|ø|\+)?(?:\/[A-G][#b♯♭]?)?)(?![A-Za-z0-9])/g;
    s = s.replace(chordRe, (match, pre, sym) => {
      if (sym.length <= 1) return match;
      if (/^[A-G][#b♯♭]?[0-58]$/.test(sym)) {
        const nm = sym.match(/^([A-G])([#b♯♭]?)([0-58])$/);
        return nm ? `${pre}${spellNoteNameHK(nm[1], nm[2])} ${nm[3]}` : match;
      }
      return pre + chordToSpokenHK(sym);
    });

    // 6. 表情與力度記號口語化
    s = s.replace(/\bpp\s*sub\.?/gi, '突然極輕')
      .replace(/\bp\s*sub\.?/gi, '突然轉輕')
      .replace(/\b(?:pp)\b/g, '極輕')
      .replace(/\b(?:ff)\b/g, '極強')
      .replace(/\b(?:mf)\b/g, '中強')
      .replace(/\b(?:mp)\b/g, '中輕')
      .replace(/\bbroader\b/gi, '漸寬放慢')
      .replace(/\bcresc\.?/gi, '漸強')
      .replace(/\brit\.?/gi, '漸慢')
      .replace(/\s*→\s*/g, ' 去 ');

    // 7. 廣東話正音修正：音樂語境「彈」讀第四聲「壇」(taan4)；重複語境「重」讀第四聲「從」(cung4)
    s = s.replace(/重(彈|新|複|覆|練|播|來|計|頭|試)/g, '從$1');
    s = s.replace(/彈/g, '壇');

    // 8. 還原保護詞
    for (const [tok, orig] of placeholders) {
      s = s.split(tok).join(orig);
    }
    return s;
  }

  /* ==================== 三、核心發聲與即時讓路（Barge-In） ==================== */
  let _pendingSpeakDone = null;
  let _pendingSpeakTimer = null;

  function _resolvePendingSpeak(cancelled) {
    if (_pendingSpeakTimer) { clearTimeout(_pendingSpeakTimer); _pendingSpeakTimer = null; }
    if (_pendingSpeakDone) {
      const fn = _pendingSpeakDone;
      _pendingSpeakDone = null;
      try { fn({ cancelled: !!cancelled }); } catch (e) {}
    }
  }

  function clearSpeakTimers() {
    if (st.speakDeferTimer) { clearTimeout(st.speakDeferTimer); st.speakDeferTimer = null; }
    if (st.speakFallbackTimer) { clearTimeout(st.speakFallbackTimer); st.speakFallbackTimer = null; }
  }

  function clearResumeTimer() {
    if (st.resumeTimer) { clearTimeout(st.resumeTimer); st.resumeTimer = null; }
  }

  function cancelPendingResume() {
    clearResumeTimer();
    if (st.pendingResume) {
      st.pendingResume = null;
      notifyListeners();
    }
  }

  function stop(clearCaptionNow = false) {
    st.speakGen++;
    clearSpeakTimers();
    clearResumeTimer();
    st.speaking = false;
    st.activeUtterance = null;
    st.pendingResume = null;
    if (hasSpeechAPI()) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    _resolvePendingSpeak(true);
    if (clearCaptionNow) hideCaption();
    notifyListeners();
  }

  function speakAsync(text, opts = {}) {
    const clean = String(text || '').trim();
    if (!clean) return Promise.resolve({ cancelled: false, spoken: false });
    _resolvePendingSpeak(true);

    const forceVoice = !!opts.force;
    const silentMode = (!forceVoice && st.mode === 'off') || !hasSpeechAPI();
    const estMs = Math.min(18000, Math.max(2400, Math.round(clean.length * (silentMode ? 110 : 210) / clamp(opts.rate || st.rate || 1.02, 0.8, 1.3))));
    showCaption(clean, estMs + 800);

    if (silentMode) {
      return new Promise(resolve => {
        _pendingSpeakDone = r => resolve({ ...r, spoken: false });
        _pendingSpeakTimer = setTimeout(() => _resolvePendingSpeak(false), Math.min(4800, estMs));
      });
    }

    return new Promise(resolve => {
      _pendingSpeakDone = r => resolve({ ...r, spoken: true });
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(prepareCantoneseTTS(clean));
        const v = pickVoice();
        if (v) u.voice = v;
        u.lang = (v && v.lang) ? v.lang : 'zh-HK';
        u.rate = clamp(opts.rate || st.rate || 1.02, 0.8, 1.3);
        u.pitch = 1.02;
        u.volume = 0.94;
        u.onstart = () => { st.speaking = true; };
        u.onend = () => { st.speaking = false; _resolvePendingSpeak(false); };
        u.onerror = () => { st.speaking = false; _resolvePendingSpeak(false); };
        st.speaking = true;
        // 安全超時：防止部分瀏覽器遺失 onend 導致課堂卡住
        _pendingSpeakTimer = setTimeout(() => { st.speaking = false; _resolvePendingSpeak(false); }, estMs + 4500);
        window.speechSynthesis.speak(u);
      } catch (e) {
        st.speaking = false;
        _resolvePendingSpeak(false);
      }
    });
  }

  function bargeIn(meta = {}) {
    // v85 升級黃金法則：彈琴即刻讓路唔蓋過琴聲；但若被中斷嘅係重要老師點評／重彈原因，
    // 唔會丟走句說話——保留字幕同「▶ 續講」掣，等你鬆開琴鍵停低約 1 秒即自動續講！
    clearResumeTimer();
    st.lastHeldCount = Math.max(1, meta.heldCount || 1);

    const synthBusy = hasSpeechAPI() && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
    if (st.speaking || st.speakDeferTimer || synthBusy) {
      const cur = st.activeUtterance;
      st.speakGen++;
      clearSpeakTimers();
      st.speaking = false;
      if (hasSpeechAPI()) {
        try { window.speechSynthesis.cancel(); } catch (e) {}
      }
      _resolvePendingSpeak(true);

      if (cur && !cur.finished && cur.important && !cur.autoResumedOnce) {
        st.pendingResume = {
          text: cur.text,
          interruptedAt: Date.now(),
          keysSinceInterrupt: 1
        };
        showCaption(cur.text, 10500, { interrupted: true });
        notifyListeners();
      } else if (cur && cur.text) {
        showCaption(cur.text, 3200, { interrupted: false });
      }
      return;
    }

    if (st.pendingResume) {
      st.pendingResume.keysSinceInterrupt = (st.pendingResume.keysSinceInterrupt || 0) + 1;
      // 若學生已經連續彈緊新一段（>=4 粒鍵），代表係有意識繼續練琴，取消自動打擾但保留「▶ 重聽」掣隨時重播
      if (st.pendingResume.keysSinceInterrupt >= 4) {
        st.pendingResume = null;
        notifyListeners();
      }
    }
  }

  function onKeyRelease(heldCount, meta = {}) {
    st.lastHeldCount = Math.max(0, heldCount || 0);
    if (st.lastHeldCount > 0) {
      clearResumeTimer();
      return;
    }
    if (!st.pendingResume || st.mode === 'off' || meta.isTempoPlaying) {
      clearResumeTimer();
      return;
    }
    const age = Date.now() - st.pendingResume.interruptedAt;
    if (age > 20000 || (st.pendingResume.keysSinceInterrupt || 0) >= 4) {
      st.pendingResume = null;
      notifyListeners();
      return;
    }
    clearResumeTimer();
    st.resumeTimer = setTimeout(() => {
      st.resumeTimer = null;
      if (!st.pendingResume || st.lastHeldCount > 0 || st.mode === 'off' || st.speaking) return;
      if (window.Practice && Practice.running && Practice.mode === 'tempo') return;
      const txt = st.pendingResume.text;
      st.pendingResume = null;
      notifyListeners();
      speak(txt, { level: 'cue', important: true, isResume: true, allowRepeat: true });
    }, 950);
  }

  function speak(text, opts = {}) {
    const clean = String(text || '').trim();
    if (!clean) return false;
    const minLevel = opts.level || 'cue'; // 'cue' | 'coach'
    const isImportant = !!opts.important;

    st.lastSpokenAny = clean;

    if (!opts.force) {
      if (st.mode === 'off') {
        if (isImportant) showCaption(clean, Math.min(8500, Math.max(3600, clean.length * 220)), { mutedPreview: true });
        notifyListeners();
        return false;
      }
      if (minLevel === 'coach' && st.mode !== 'coach') return false;
    }

    const now = Date.now();
    if (!opts.force && !opts.allowRepeat && !opts.isResume && clean === st.lastSpokeText && (now - st.lastSpokeAt) < 1500) {
      return false;
    }
    st.lastSpokeText = clean;
    st.lastSpokeAt = now;

    clearSpeakTimers();
    clearResumeTimer();
    if (!opts.isResume) st.pendingResume = null;

    const estMs = Math.min(9500, Math.max(3200, clean.length * 235));
    showCaption(clean, estMs + 1400, { interrupted: false });

    _resolvePendingSpeak(true);
    const gen = ++st.speakGen;
    st.activeUtterance = {
      text: clean,
      important: isImportant,
      finished: false,
      autoResumedOnce: !!opts.isResume,
      startedAt: now
    };
    notifyListeners();

    if (!hasSpeechAPI()) return false;

    const startSpeech = () => {
      if (gen !== st.speakGen) return;
      try {
        if (window.speechSynthesis.paused) window.speechSynthesis.resume();
        const u = new SpeechSynthesisUtterance(prepareCantoneseTTS(clean));
        const v = pickVoice();
        if (v) u.voice = v;
        u.lang = (v && v.lang) ? v.lang : 'zh-HK';
        u.rate = clamp(opts.rate || st.rate || 1.02, 0.8, 1.3);
        u.pitch = 1.02;
        u.volume = 0.94;
        u.onstart = () => {
          if (gen !== st.speakGen) return;
          st.speaking = true;
        };
        u.onend = () => {
          if (gen !== st.speakGen) return;
          st.speaking = false;
          if (st.speakFallbackTimer) { clearTimeout(st.speakFallbackTimer); st.speakFallbackTimer = null; }
          if (st.activeUtterance) st.activeUtterance.finished = true;
          st.pendingResume = null;
          notifyListeners();
        };
        u.onerror = () => {
          if (gen !== st.speakGen) return;
          st.speaking = false;
          if (st.speakFallbackTimer) { clearTimeout(st.speakFallbackTimer); st.speakFallbackTimer = null; }
        };
        st.speaking = true;
        st.speakFallbackTimer = setTimeout(() => {
          if (gen !== st.speakGen) return;
          st.speaking = false;
          if (st.activeUtterance) st.activeUtterance.finished = true;
          notifyListeners();
        }, estMs + 4200);
        window.speechSynthesis.speak(u);
      } catch (e) {
        if (gen === st.speakGen) st.speaking = false;
      }
    };

    try {
      const needCancel = window.speechSynthesis.speaking || window.speechSynthesis.pending;
      if (needCancel) {
        window.speechSynthesis.cancel();
        // 避免 Chrome / Edge 同步 cancel + speak 吞聲 bug，延遲 35ms 發聲最穩陣
        st.speakDeferTimer = setTimeout(() => {
          st.speakDeferTimer = null;
          startSpeech();
        }, 35);
      } else {
        startSpeech();
      }
      return true;
    } catch (e) {
      st.speaking = false;
      return false;
    }
  }

  function replayLast() {
    unlock();
    const txt = (st.pendingResume && st.pendingResume.text) || st.lastSpokenAny || st.lastSpokeText;
    if (!txt) return false;
    st.pendingResume = null;
    clearResumeTimer();
    notifyListeners();
    return speak(txt, { force: true, allowRepeat: true, level: 'cue', important: false });
  }

  /* ==================== 四、廣東話口語老師指令與技巧診斷引擎（純函數，可單測） ==================== */
  function fmtRangeHK(barA, barB) {
    const a = Math.max(1, Math.round(barA || 1));
    const b = Math.max(a, Math.round(barB || a));
    return a === b ? `第 ${a} 小節` : `第 ${a} 至 ${b} 小節`;
  }

  function analyzePassForCoaching(passSnap) {
    const evs = (passSnap && Array.isArray(passSnap.events)) ? passSnap.events : [];
    const barErrCount = new Map();
    let rhErr = 0, lhErr = 0;
    const timingDts = [];
    let stalls = 0;
    let lastT = null;
    let lastQ = null;
    const bpmEff = Math.max(20, ((passSnap && passSnap.bpm) || 90) * ((passSnap && passSnap.speed) || 1));
    const msPerBeat = 60000 / bpmEff;

    for (const ev of evs) {
      if (!ev) continue;
      if (ev.ok === false) {
        const b1 = (typeof ev.bar === 'number' ? ev.bar : 0) + 1;
        barErrCount.set(b1, (barErrCount.get(b1) || 0) + 1);
        if (ev.hand === 'LH') lhErr++;
        else if (ev.hand === 'RH') rhErr++;
      } else if (ev.ok === true) {
        if (typeof ev.dtMs === 'number' && isFinite(ev.dtMs)) timingDts.push(ev.dtMs);
        if (ev.mode === 'wait' && typeof ev.t === 'number') {
          if (lastT != null) {
            const dq = (lastQ != null && typeof ev.q === 'number') ? Math.max(0.5, ev.q - lastQ) : 1;
            const expMs = dq * msPerBeat;
            const stallThr = Math.max(3000, expMs * 2.15 + 750);
            if ((ev.t - lastT) > stallThr) stalls++;
          }
          lastT = ev.t;
          if (typeof ev.q === 'number') lastQ = ev.q;
        }
      }
    }

    let weakBar = null, weakErrs = 0;
    for (const [b1, cnt] of barErrCount.entries()) {
      if (cnt > weakErrs) { weakErrs = cnt; weakBar = b1; }
    }

    const avgDtMs = timingDts.length >= 4
      ? Math.round(timingDts.reduce((a, x) => a + x, 0) / timingDts.length)
      : 0;
    const timingTendency = avgDtMs <= -95 ? 'rush' : (avgDtMs >= 95 ? 'drag' : 'steady');

    const dominantErrHand = (lhErr >= 2 && lhErr >= rhErr * 1.4) ? 'LH'
      : (rhErr >= 2 && rhErr >= lhErr * 1.4) ? 'RH'
      : (rhErr + lhErr > 0 ? 'both' : null);

    return {
      weakBar,
      weakErrs,
      rhErr,
      lhErr,
      dominantErrHand,
      avgDtMs,
      timingTendency,
      stalls
    };
  }

  function buildTechniqueTipHK(diag, ctx = {}) {
    const tips = [];
    const speedPct = Math.round((ctx.speed || 1) * 100);
    const acc = typeof ctx.acc === 'number' ? ctx.acc : 100;

    if (diag.weakBar && diag.weakErrs >= 2) {
      if (diag.dominantErrHand === 'LH') {
        tips.push(`第 ${diag.weakBar} 小節左手出錯最多，建議先單獨練順左手兩次再合手。`);
      } else if (diag.dominantErrHand === 'RH') {
        tips.push(`第 ${diag.weakBar} 小節右手有啲唔穩，睇定指法再慢少少彈。`);
      } else {
        tips.push(`第 ${diag.weakBar} 小節合手銜接有少少卡住，可以重點睇實嗰兩拍。`);
      }
    } else if (diag.timingTendency === 'rush') {
      tips.push('整體有少少趕拍，放鬆膊頭跟實拍子機呼吸會更穩。');
    } else if (diag.timingTendency === 'drag') {
      tips.push(speedPct > 70
        ? `節奏有啲慢半拍，可以試下調慢到 ${Math.max(55, speedPct - 10)}% 練順再加速。`
        : '節奏略慢咗少少，雙眼可以提早半拍望定下一粒音。');
    } else if (diag.stalls >= 2) {
      tips.push('換小節位有啲停頓，記得提早半拍準備好下一組手位。');
    } else if (acc < 75 && speedPct > 65) {
      tips.push(`建議將速度放慢去 ${Math.max(55, speedPct - 15)}%，練到零錯再加速最有效。`);
    }
    return tips[0] || '';
  }

  function buildActionCue(kind, ctx = {}) {
    const rng = fmtRangeHK(ctx.barA, ctx.barB);
    const startBar = `第 ${Math.max(1, Math.round(ctx.barA || 1))} 小節`;
    switch (kind) {
      case 'replay':
        return `好，返去${startBar}，重新彈多次。`;
      case 'loop_on':
        return `鎖定循環${rng}，練順為止。`;
      case 'loop_off':
        return '解鎖循環，順住成首繼續彈。';
      case 'next_chunk':
        return `去下一組，${rng}，準備好就開始。`;
      case 'combine':
        return `合併${rng}，將兩段連起嚟練。`;
      case 'weakest':
        return `集中重練${rng}，放慢少少彈穩佢。`;
      case 'copilot':
        return `${rng}有少少唔順，要返去循環可以按循環掣或者最底粒 B0 鍵。`;
      case 'start_loop':
        return `${rng}，準備好就可以開波。`;
      default:
        return '';
    }
  }

  function buildPassCoaching(passSnap, ctx = {}, modeOpt) {
    const mode = modeOpt || st.mode;
    if (mode === 'off') return '';
    const acc = typeof ctx.acc === 'number' ? Math.round(ctx.acc) : 100;
    const rng = fmtRangeHK(ctx.barA, ctx.barB);
    const diag = analyzePassForCoaching(passSnap);
    const tip = (mode === 'coach') ? buildTechniqueTipHK(diag, { acc, speed: ctx.speed }) : '';

    // 1. 自動組塊闖關模式
    if (ctx.ladderOutcome) {
      if (ctx.ladderOutcome === 'mastered') {
        return '太犀利喇！全曲組塊闖關全部通關，隻手已經建立咗肌肉記憶！';
      }
      if (ctx.ladderOutcome === 'stage_up' && ctx.nextStage) {
        const nr = fmtRangeHK(ctx.nextStage.barA, ctx.nextStage.barB);
        return ctx.nextStage.kind === 'combine'
          ? `過關！而家合併${nr}，順住連貫彈落去！`
          : `過關！好順暢，而家落${nr}，準備好就開始。`;
      }
      if (ctx.ladderOutcome === 'streak') {
        const left = Math.max(1, (ctx.goal || 3) - (ctx.streak || 1));
        return `好呀！連對 ${ctx.streak} 次，再穩陣彈多 ${left} 次就過關！`;
      }
      // reset
      const backBar = `第 ${Math.max(1, Math.round(ctx.barA || 1))} 小節`;
      if (mode === 'coach' && tip) {
        return `${tip} 我哋返去${backBar}再試一次。`;
      }
      return `唔緊要，返去${backBar}慢少少再試一次。`;
    }

    // 2. 一般 A-B 循環模式
    if (ctx.loopOn) {
      if (ctx.speedBumpedTo) {
        return `彈得好順！準確率 ${acc}%，自動幫你提速去 ${Math.round(ctx.speedBumpedTo * 100)}% 再嚟！`;
      }
      if (acc >= 92) {
        return (ctx.loops || 0) >= 3
          ? `好熟手喇！準確率 ${acc}%，隨時可以按左下角跳去下一段。`
          : `好順暢，準確率 ${acc}%，再練多一次鞏固手感！`;
      }
      const backBar = `第 ${Math.max(1, Math.round(ctx.barA || 1))} 小節`;
      return (mode === 'coach' && tip)
        ? `${tip} 返去${backBar}重彈一次。`
        : `返去${backBar}，慢少少再彈一次。`;
    }

    // 3. 全曲完成總結
    if (acc >= 92) {
      return (mode === 'coach' && tip)
        ? `完成喇！全曲準確率 ${acc}%，彈得好好。${tip}`
        : `完成喇！全曲準確率 ${acc}%，表現好出色！`;
    }
    if (mode === 'coach' && tip) {
      return `彈完喇，今次準確率 ${acc}%。${tip}`;
    }
    return `練習完成，今次準確率 ${acc}%，可以按重練薄弱小節再鞏固。`;
  }

  /* ==================== 五、設定變更與訂閱 ==================== */
  function setMode(m) {
    if (!['off', 'cue', 'coach'].includes(m)) return;
    st.mode = m;
    if (m !== 'off') st.lastNonOffMode = m;
    try { localStorage.setItem(STORE_MODE, m); } catch (e) {}
    if (m === 'off') stop(true);
    notifyListeners();
  }

  function toggleMute() {
    if (st.mode === 'off') {
      setMode(st.lastNonOffMode || 'coach');
      unlock();
      speak('廣東話老師旁白已開啟。', { force: true, level: 'cue' });
    } else {
      setMode('off');
    }
    return st.mode;
  }

  function setVoiceURI(uri) {
    st.voiceURI = String(uri || '');
    try { localStorage.setItem(STORE_URI, st.voiceURI); } catch (e) {}
    notifyListeners();
  }

  function setRate(r) {
    st.rate = clamp(parseFloat(r) || 1.02, 0.8, 1.3);
    try { localStorage.setItem(STORE_RATE, String(st.rate)); } catch (e) {}
    notifyListeners();
  }

  function testVoice() {
    unlock();
    const v = pickVoice();
    const sample = isCantoneseVoice(v)
      ? '你好，我係你嘅廣東話鋼琴陪練老師。第 1 至 4 小節慢慢彈順，準備好就開始啦！'
      : '你好，目前瀏覽器未偵測到香港廣東話語音，暫用中文語音提示。準備好就開始練琴啦！';
    speak(sample, { force: true, level: 'cue' });
    return { voice: v, isCantonese: isCantoneseVoice(v) };
  }

  function onChange(fn) {
    if (typeof fn === 'function') st.listeners.add(fn);
  }
  function notifyListeners() {
    for (const fn of st.listeners) { try { fn(); } catch (e) {} }
  }

  return {
    get mode() { return st.mode; },
    get rate() { return st.rate; },
    get voiceURI() { return st.voiceURI; },
    get voices() { return st.voices; },
    get hasPendingResume() { return !!st.pendingResume; },
    get lastText() { return (st.pendingResume && st.pendingResume.text) || st.lastSpokenAny || st.lastSpokeText || ''; },
    hasSpeechAPI,
    refreshVoices,
    pickVoice,
    isCantoneseVoice,
    unlock,
    speak,
    speakAsync,
    stop,
    bargeIn,
    onKeyRelease,
    cancelPendingResume,
    replayLast,
    setMode,
    toggleMute,
    setVoiceURI,
    setRate,
    testVoice,
    onChange,
    fmtRangeHK,
    analyzePassForCoaching,
    buildTechniqueTipHK,
    buildActionCue,
    buildPassCoaching,
    prepareCantoneseTTS,
    chordToSpokenHK,
    romanToSpokenHK
  };
})();
