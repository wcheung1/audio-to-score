/* ==================== v64 「好和弦式」互動導賞課堂 ＋ 偷師小測驗 ＋ 圖文筆記 (js/theory_narrator.js) ====================
   無縫整合至「🔬 歌曲樂理 X 光分析室」第三分頁（🎬 互動導賞課堂）：
   1. 雙引擎導賞劇本：
      - 100% 免費離線引擎：依 v63 精準樂理 X 光數據自動生成地道香港廣東話「開門見山總評 → 逐段拆解 → 3 大神來之筆 A/B 對比 → 改編偷師」劇本
      - 可選 DeepSeek AI 深度模式（共用 localStorage 金鑰 os.lyricStudio.ai，預設 deepseek-flash，絕不寫死喺程式碼）：嚴格根據精準數據生成「好和弦式」網紅講稿＋3 個監製改編提案
   2. 「邊播邊講」互動示範引擎（連動 v62 VoiceCoach）：
      - 嚴格錯開講解同鋼琴示範（講完先彈、彈完先講下句，絕唔疊聲），支援「先聽平庸素顏版 → 再聽原曲版」A/B 魔力拆穿
      - 支援「▶ 自動上堂」、「⏮ 上一段 / ⏭ 下一段」、「⏸ 暫停」、小節即時高亮
   3. 「偷師小測驗」微互動：由當前樂譜真實亮點生成 3 條附即時播聲提示嘅聽覺／樂理 MCQ
   4. 一鍵匯出漂亮排版嘅可列印 HTML / PDF 圖文樂理筆記（內嵌張力曲線 SVG）同純文字 Markdown 筆記 (.md)
   ==================================================================================================================== */
window.TheoryNarrator = (() => {
  const $n = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const safeName = s => String(s || 'score').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'score';

  const AI_STORE_KEY = 'os.lyricStudio.ai';
  const DEFAULT_AI_BASE = 'https://api.deepseek.com/chat/completions';
  const DEFAULT_AI_MODEL = 'deepseek-flash';

  const DEMO_LABEL = {
    orig: '🎯 聽原曲',
    plain: '🧱 聽素顏版',
    dreamy: '☁️ 聽夢幻留白版',
    dramatic: '🔥 聽戲劇張力版'
  };
  const DEMO_VOICE_CUE = {
    plain: '我哋先聽一聽拆走晒巧思嘅平庸素顏版。',
    orig: '而家再聽返作曲家原本嘅寫法，聽下個分別！',
    dreamy: '聽下換成夢幻留白和弦之後嘅空氣感。',
    dramatic: '聽下加入借用同副屬張力之後嘅電影戲劇感。'
  };

  let hostEl = null;
  let curReport = null;
  let curPersp = 'pop';
  let curScript = null; // { source: 'offline'|'deepseek', model, introHook, cards: [...], producerTips: [...] }
  let curQuiz = [];
  let quizAnswers = new Map();

  // 播放排程狀態機
  const player = {
    state: 'idle',      // 'idle' | 'speaking' | 'demo' | 'paused'
    cardIdx: 0,
    autoPlay: false,
    voiceOn: true,
    runToken: 0,
    waitTimer: null
  };

  function setStatus(msg) {
    if (window.TheoryXray && TheoryXray.setStatusText) TheoryXray.setStatusText(msg);
  }

  /* ==================== 一、共用本機 DeepSeek 金鑰管理（支援分頁暫存 sessionStorage ＋ 強制 HTTPS） ==================== */
  function validateApiEndpoint(u) {
    const s = String(u || DEFAULT_AI_BASE).trim();
    const low = s.toLowerCase();
    if (low.startsWith('https://') || low.startsWith('http://localhost') || low.startsWith('http://127.0.0.1')) return s;
    throw new Error('為保障你的 API Key 安全，自訂 API 網址必須使用加密嘅 https://（僅本機 localhost 容許 http://）。');
  }

  function loadAiConfig() {
    for (const [store, mode] of [[sessionStorage, 'session'], [localStorage, 'local']]) {
      try {
        const raw = store.getItem(AI_STORE_KEY);
        if (!raw) continue;
        const o = JSON.parse(raw);
        if (o && String(o.apiKey || '').trim()) {
          return {
            apiKey: String(o.apiKey || '').trim(),
            baseUrl: String(o.baseUrl || '').trim() || DEFAULT_AI_BASE,
            model: String(o.model || '').trim() || DEFAULT_AI_MODEL,
            persist: mode
          };
        }
      } catch (e) {}
    }
    return { apiKey: '', baseUrl: DEFAULT_AI_BASE, model: DEFAULT_AI_MODEL, persist: 'session' };
  }

  function saveAiConfig(apiKey, baseUrl, model, sessionOnly = true) {
    const k = String(apiKey || '').trim();
    const u = validateApiEndpoint(String(baseUrl || '').trim() || DEFAULT_AI_BASE);
    const m = String(model || '').trim() || DEFAULT_AI_MODEL;
    if (!k) throw new Error('請貼上你嘅 DeepSeek (sk-...) 或 OpenAI 相容 API Key');
    const payload = JSON.stringify({ apiKey: k, baseUrl: u, model: m });
    try { sessionStorage.removeItem(AI_STORE_KEY); } catch (e) {}
    try { localStorage.removeItem(AI_STORE_KEY); } catch (e) {}
    (sessionOnly ? sessionStorage : localStorage).setItem(AI_STORE_KEY, payload);
    return { apiKey: k, baseUrl: u, model: m, persist: sessionOnly ? 'session' : 'local' };
  }

  function clearAiConfig() {
    try { sessionStorage.removeItem(AI_STORE_KEY); } catch (e) {}
    try { localStorage.removeItem(AI_STORE_KEY); } catch (e) {}
  }

  function maskKey(k) {
    if (!k) return '未設定（免費離線導賞）';
    return k.length <= 10 ? '已設定 (***)' : `${k.slice(0, 6)}...${k.slice(-4)}`;
  }

  function normalizeEndpoint(u) {
    const s = validateApiEndpoint(u).replace(/\/+$/, '');
    return s.endsWith('/chat/completions') ? s : (s + '/chat/completions');
  }

  /* ==================== 二、100% 離線「好和弦式」廣東話導賞劇本引擎（純函數，可單測） ==================== */
  function buildOfflineScript(report, persp) {
    if (!report || !report.bars || !report.bars.length) {
      return { source: 'offline', model: 'offline-engine', introHook: '', cards: [], producerTips: [] };
    }
    const n = report.totalBars;
    const isCls = persp === 'classical';
    const keyNm = report.key.name;
    const climTxt = report.climaxBars.length ? `第 ${report.climaxBars[0]} 小節` : `中後段`;
    const contTxt = report.contrastBars.length ? `，緊接喺第 ${report.contrastBars[0]} 小節突然收細抽空做情緒反差` : '';

    const cards = [];

    // 1. 開門見山總評
    const formDesc = isCls
      ? `佢採用咗「${report.classicalForm.formType}」嘅經典佈局`
      : (report.popPatterns.length
        ? `入面暗藏「${report.popPatterns.slice(0, 2).map(p => p.name).join('、')}」呢啲超洗腦流行骨架`
        : `採用咗好有個人風格嘅自由和聲走向`);
    const openerEnd = Math.min(n - 1, 3);
    const introText = `歡迎嚟到今集歌曲拆解！我哋今日一齊用樂理 X 光解構《${report.title}》。全曲係 ${keyNm} 調、共 ${n} 小節，${formDesc}。整首歌張力最高潮落喺${climTxt}${contTxt}。我哋先聽一聽頭 ${openerEnd + 1} 小節，感受下作曲家點樣一開波就定好氣氛！`;
    cards.push({
      id: 'card_intro',
      tag: '🎯 開門見山總評',
      title: `全曲氣氛藍圖（${keyNm} 調 · ${isCls ? '古典視角' : '流行視角'}）`,
      bar0: 0,
      bar1: openerEnd,
      narration: introText,
      demos: ['orig']
    });

    // 2. 逐段氣氛與和聲拆解（按古典樂句或 4 小節段落，最多 3 段保持節奏明快）
    const phrases = (report.classicalForm && report.classicalForm.phrases && report.classicalForm.phrases.length)
      ? report.classicalForm.phrases
      : Array.from({ length: Math.ceil(n / 4) }, (_, i) => ({
          bar0: i * 4, bar1: Math.min(n - 1, i * 4 + 3), tag: `第 ${i + 1} 段`, desc: '樂句推進'
        }));

    // v70：香港樂手精簡重點講法——畫面保留專業和弦摘要，口語絕唔重複報菜名（唔會同時連讀羅馬數字同每個小節和弦）
    const dedupSeq = arr => arr.filter((x, i) => x && x !== '—' && (i === 0 || x !== arr[i - 1]));
    phrases.slice(0, 4).forEach((ph, idx) => {
      const slice = report.bars.slice(ph.bar0, ph.bar1 + 1);
      const chUniq = dedupSeq(slice.map(b => b.primaryChord));
      const rnUniq = dedupSeq(slice.map(b => b.primaryRn));
      const avgT = Math.round(slice.reduce((a, b) => a + b.tension.overall, 0) / Math.max(1, slice.length));
      const moodWord = avgT >= 68 ? '張力明顯推高、推進感好強' : avgT >= 45 ? '張力溫和起伏、流動好自然' : '氣氛柔和留白、好似耳邊輕聲講故事';
      const hasLhLead = slice.some(b => b.melody.voiceDialogue === 'lh_lead');
      const colorChord = chUniq.find(c => /maj7|add9|m9|sus|dim|m7b5|\/|m6/.test(c));
      const rnShort = rnUniq.slice(0, 4).join('–');
      let extraObs;
      if (hasLhLead) {
        extraObs = '呢幾小節右手退做墊底，由左手接手唱主旋律，做到雙聲部對話效果！';
      } else if (rnUniq.length >= 3 && rnUniq.length <= 4 && !colorChord) {
        extraObs = `呢段行緊 ${rnShort} 進行，${moodWord}。`;
      } else if (colorChord && chUniq.length >= 2) {
        extraObs = `呢段由 ${chUniq[0]} 開局，重點用咗 ${colorChord} 帶出色彩，${moodWord}。`;
      } else if (chUniq.length >= 2) {
        extraObs = `呢段以 ${chUniq[0]} 去 ${chUniq[chUniq.length - 1]} 做骨架，${moodWord}。`;
      } else if (chUniq.length === 1) {
        extraObs = `呢段穩守喺 ${chUniq[0]} 和聲之上，${moodWord}。`;
      } else {
        extraObs = `呢段和聲推進簡潔，${moodWord}。`;
      }
      const badgeCh = chUniq.slice(0, 4).join(' → ');
      cards.push({
        id: 'card_ph_' + idx,
        tag: `📖 段落拆解 ${idx + 1}`,
        title: `${ph.tag || ('第 ' + (idx + 1) + ' 段')}（m${ph.bar0 + 1}–${ph.bar1 + 1}${badgeCh ? ' · ' + badgeCh : ''}）`,
        bar0: ph.bar0,
        bar1: ph.bar1,
        narration: `第 ${ph.bar0 + 1} 至 ${ph.bar1 + 1} 小節：${extraObs}聽一次原曲感受下。`,
        demos: ['orig']
      });
    });

    // 3. 全曲最精采最多 3 個「神來之筆」（自動挑唔同類型，並安排平庸素顏版 vs 原曲版 A/B 拆穿魔術！）
    const magicPool = [];
    const seenKinds = new Set();
    const priorityScore = m => {
      if (/半音下行/.test(m.badge)) return 100;
      if (m.kind === 'borrowed') return 95;
      if (m.kind === 'secdom') return 92;
      if (/反差/.test(m.badge)) return 90;
      if (/左手主唱/.test(m.badge)) return 86;
      if (m.kind === 'cadence') return 82;
      if (m.kind === 'bass') return 80;
      return 70;
    };
    for (const b of report.bars) {
      for (const m of b.magic) {
        magicPool.push({ bar: b.bar, bar1: b.bar1, bObj: b, m, sc: priorityScore(m) + b.tension.overall * 0.1 });
      }
    }
    magicPool.sort((a, b) => b.sc - a.sc);
    const pickedMagic = [];
    for (const item of magicPool) {
      const uniqKey = item.m.badge.replace(/\s*\d+/, '');
      if (seenKinds.has(uniqKey)) continue;
      if (pickedMagic.some(p => Math.abs(p.bar - item.bar) <= 1)) continue;
      seenKinds.add(uniqKey);
      pickedMagic.push(item);
      if (pickedMagic.length >= 3) break;
    }

    pickedMagic.forEach((it, idx) => {
      const b0 = Math.max(0, it.bar - (it.bar > 0 ? 1 : 0));
      const b1 = Math.min(n - 1, Math.max(it.bar, b0 + Math.min(3, n - 1 - b0)));
      cards.push({
        id: 'card_magic_' + idx,
        tag: `✨ 神來之筆 #${idx + 1}`,
        title: `${it.m.title}（第 ${it.bar1} 小節）`,
        bar0: b0,
        bar1: b1,
        narration: `呢個係全曲最精采嘅神來之筆之一，喺第 ${it.bar1} 小節：${it.m.title}！${it.m.explain} 唔信佢有幾神奇？我哋用好和弦嘅方法，先聽一次「平庸素顏版」，再聽返「原曲版」，你隻耳即刻就會聽出分別！`,
        demos: ['plain', 'orig']
      });
    });

    // 4. 改編偷師總結卡（展示夢幻留白改編 vs 原曲！）
    const climaxB0 = report.climaxBars.length ? Math.max(0, report.climaxBars[0] - 2) : 0;
    const climaxB1 = Math.min(n - 1, climaxB0 + Math.min(3, n - 1));
    cards.push({
      id: 'card_outro_reharm',
      tag: '🧪 改編偷師總結',
      title: `點樣偷師改編？（第 ${climaxB0 + 1}–${climaxB1 + 1} 小節示範）`,
      bar0: climaxB0,
      bar1: climaxB1,
      narration: `總結今日偷師重點：如果你想將呢種感覺搬入自己嘅創作，記住「張力推升加反差留白」同「保留旋律但升級底層色彩」。最後我哋試下保留第 ${climaxB0 + 1} 至 ${climaxB1 + 1} 小節原曲旋律，換成林家謙式嘅「夢幻留白版」同「戲劇張力版」聽下有咩新火花！`,
      demos: ['dreamy', 'dramatic']
    });

    // 離線監製改編提案（3 條）
    const producerTips = [
      {
        title: `提案 1：第 1–${Math.min(n, 4)} 小節加入廣東歌空氣留白`,
        bar0: 0, bar1: Math.min(n - 1, 3),
        idea: `把開頭基本三和弦升級為 ${keyNm} 調嘅 maj7 / add9 / m9，左手改用長音加高八度點綴。`,
        effect: '一開波即刻多咗一層電影旁白同微風留白感，特別適合做人聲主歌前奏。'
      },
      {
        title: `提案 2：高潮前（第 ${climaxB0 + 1}–${climaxB1 + 1} 小節）注入副屬與借用和弦`,
        bar0: climaxB0, bar1: climaxB1,
        idea: '喺高潮落腳前插入一個副屬七和弦（V7/vi 或 V7/ii），或者把大四級轉成小四級 iv6。',
        effect: '將聽眾嘅期待感拉到最盡，令最後解決嗰一刻嘅釋放感翻倍！'
      },
      {
        title: `提案 3：尾聲做「突弱抽空」動態反差`,
        bar0: Math.max(0, n - 4), bar1: n - 1,
        idea: '高潮推盡之後唔好一直大聲衝到尾，試下喺最後 4 小節突然跌落 pp sub. 兼微微放慢（broader）。',
        effect: '用極細聲嘅溫柔收尾取代傳統大聲結束，令成首歌餘韻留喺聽眾個腦度散唔走。'
      }
    ];

    return {
      source: 'offline',
      model: '離線樂理結構引擎',
      introHook: `《${report.title}》${keyNm} 調 · 共 ${cards.length} 張互動導賞卡`,
      cards,
      producerTips
    };
  }

  /* ==================== 三、可選 DeepSeek AI 深度「好和弦式」導賞生成 ==================== */
  function buildDeepSeekPayload(report, persp) {
    // 嚴格將 v63 算好嘅真實數據濃縮成防幻覺結構 JSON
    const compactBars = report.bars.map(b => ({
      bar: b.bar1,
      chords: b.primaryChord,
      roman: b.primaryRn,
      tension: b.tension.overall,
      climax: b.isClimax,
      contrastDrop: b.isContrastDrop,
      magic: b.magic.map(m => m.badge),
      leadHand: b.melody.leadHand,
      exprs: b.exprs
    }));

    const sys = [
      '你係一位好似 YouTube「好和弦（Wiwi）」咁生動有趣、極度專業嘅香港廣東話音樂導賞網紅兼流行監製。',
      '【鐵律：零幻覺規則】你必須嚴格只根據以下提供嘅真實樂理 X 光數據去解說，絕唔可以憑空捏造、更改任何小節號或和弦名！',
      '語氣要貼地、精簡嘅香港樂手夾英文廣東話（例如講整體走向用數字「一五六四進行／二五一收尾」，點出關鍵色彩和弦用「D minor 7／C major 7／C on E／去六級嘅五七」；千祈唔好逐小節報菜名重複讀晒羅馬數字同英文字母！），每張卡片講稿精簡控制喺 45–95 字（約 10–18 秒講完），適合朗讀。',
      '嚴格只回傳單一合法 JSON 物件，唔好輸出任何 Markdown 或多餘解釋。'
    ].join('\n');

    const usr = `請根據以下《${report.title}》精準樂理 X 光數據，設計一套 5–7 張「邊播邊講」互動導賞卡 ＋ 3 個「如果我係監製，我會點改編」具體提案：

【精準全曲摘要】
- 曲名：${report.title}（作曲：${report.composer || '未知'}）
- 調性：${report.key.name} 調 ｜ 總小節：${report.totalBars} 小節 ｜ 分析視角：${persp === 'classical' ? '古典鋼琴' : '流行／爵士'}
- 最高潮小節：${report.climaxBars.join(', ') || '無'} ｜ 反差突弱小節：${report.contrastBars.join(', ') || '無'}
- 旋律延伸音比例：${report.stats.extPct}% ｜ 和弦外音比例：${report.stats.nctPct}%
- 曲式／套路：${persp === 'classical' ? report.classicalForm.formType : (report.popPatterns.map(p => p.name).join('、') || '原創走向')}

【逐小節精準數據（請嚴格跟隨，切勿改動和弦或小節號）】
${JSON.stringify(compactBars)}

請嚴格回傳以下 JSON 格式（bar0 與 bar1 為 0-indexed 小節序號，範圍 0..${report.totalBars - 1}；demos 陣列只可由 "orig", "plain", "dreamy", "dramatic" 組成，例如 ["plain","orig"] 表示先播素顏版再播原曲做對比）：
{
  "intro_hook": "一句吸引人嘅開場所見金句（繁體廣東話）",
  "cards": [
    {
      "tag": "🎯 開門見山 / 📖 段落拆解 / ✨ 神來之筆 / 🧪 改編偷師",
      "title": "卡片短標題",
      "bar0": 0,
      "bar1": 3,
      "narration": "自然廣東話口語講稿（55–115字，嚴格基於數據）",
      "demos": ["orig"]
    }
  ],
  "producer_tips": [
    {
      "title": "監製改編提案標題",
      "bar0": 0,
      "bar1": 3,
      "idea": "具體換咩和弦或點改織體",
      "effect": "改完之後帶出咩新氣氛同張力效果"
    }
  ]
}`;
    return { sys, usr };
  }

  function parseDeepSeekNarratorResponse(rawText, report, fallbackScript) {
    const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let obj = null;
    try { obj = JSON.parse(cleaned); }
    catch (e) {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) obj = JSON.parse(m[0]);
    }
    if (!obj || typeof obj !== 'object') throw new Error('DeepSeek 回應無法解析為有效 JSON');
    const maxB = Math.max(0, (report.totalBars || 1) - 1);
    const validDemos = new Set(['orig', 'plain', 'dreamy', 'dramatic']);

    const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
    const cards = rawCards.filter(c => c && typeof c.narration === 'string' && c.narration.trim()).map((c, idx) => {
      const b0 = clamp(Math.round(Number(c.bar0) || 0), 0, maxB);
      const b1 = clamp(Math.round(Number(c.bar1 != null ? c.bar1 : b0)), b0, Math.min(maxB, b0 + 7));
      const dms = Array.isArray(c.demos) ? c.demos.filter(d => validDemos.has(d)).slice(0, 2) : ['orig'];
      return {
        id: 'ai_card_' + idx,
        tag: String(c.tag || `🎬 導賞 #${idx + 1}`).trim(),
        title: String(c.title || `第 ${b0 + 1}–${b1 + 1} 小節拆解`).trim(),
        bar0: b0,
        bar1: b1,
        narration: String(c.narration).trim(),
        demos: dms.length ? dms : ['orig']
      };
    });
    if (!cards.length) throw new Error('DeepSeek 未回傳有效導賞卡');

    const rawTips = Array.isArray(obj.producer_tips) ? obj.producer_tips : [];
    const producerTips = rawTips.filter(t => t && (t.idea || t.title)).slice(0, 4).map((t, i) => {
      const b0 = clamp(Math.round(Number(t.bar0) || 0), 0, maxB);
      const b1 = clamp(Math.round(Number(t.bar1 != null ? t.bar1 : Math.min(maxB, b0 + 3))), b0, maxB);
      return {
        title: String(t.title || `監製改編提案 ${i + 1}`).trim(),
        bar0: b0,
        bar1: b1,
        idea: String(t.idea || '').trim(),
        effect: String(t.effect || '').trim()
      };
    });

    return {
      source: 'deepseek',
      model: loadAiConfig().model || DEFAULT_AI_MODEL,
      introHook: String(obj.intro_hook || fallbackScript.introHook || '').trim(),
      cards,
      producerTips: producerTips.length ? producerTips : fallbackScript.producerTips
    };
  }

  async function generateDeepSeekScript() {
    if (!curReport) return;
    const cfg = loadAiConfig();
    if (!cfg.apiKey) {
      const pan = $n('tnAiPanel');
      if (pan) pan.hidden = false;
      setStatus('💡 如想升級網紅級 DeepSeek AI 深度拆解，請貼入你嘅 DeepSeek sk- 金鑰並按「儲存」；唔填金鑰一樣可免費使用離線導賞！');
      return;
    }
    stopClassroom();
    const btn = $n('tnDeepSeekBtn');
    if (btn) btn.disabled = true;
    setStatus(`🤖 正在將精準樂理 X 光數據送交 DeepSeek（${cfg.model}）撰寫「好和弦式」深度導賞與監製改編提案…`);
    try {
      const { sys, usr } = buildDeepSeekPayload(curReport, curPersp);
      const endpoint = normalizeEndpoint(cfg.baseUrl);
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + cfg.apiKey
        },
        body: JSON.stringify({
          model: cfg.model || DEFAULT_AI_MODEL,
          temperature: 0.65,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: sys },
            { role: 'user', content: usr }
          ]
        })
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(`DeepSeek API HTTP ${resp.status}：${txt.slice(0, 200) || resp.statusText}`);
      }
      const data = await resp.json();
      const rawContent = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      const fallback = buildOfflineScript(curReport, curPersp);
      curScript = parseDeepSeekNarratorResponse(rawContent, curReport, fallback);
      player.cardIdx = 0;
      renderScriptAndSide();
      setStatus(`✨ DeepSeek 深度導賞已生成（共 ${curScript.cards.length} 張互動卡 ＋ ${curScript.producerTips.length} 條監製提案）！按「▶ 自動上堂」即邊播邊講！`);
    } catch (err) {
      setStatus('⚠ DeepSeek 導賞未能完成（已保留離線導賞劇本）：' + (err.message || err));
      alert('DeepSeek 深度導賞失敗：' + (err.message || err));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ==================== 四、「偷師小測驗」微互動題庫生成器（純函數，可單測） ==================== */
  function buildQuizFromReport(report) {
    if (!report || !report.bars || !report.bars.length) return [];
    const qs = [];
    const usedBars = new Set();

    // 題型 1：從真實出現嘅「神來之筆」出題（借用 / 副屬 / 半音下行 / 反差 / 偽終止 / 左手對話）
    const magicMap = [
      { test: m => /半音下行/.test(m.badge), ans: '半音下行低音線（Line Cliché）', why: '低音持續每次降半音，令張力好似漩渦咁一步步收緊，係古典同流行抒情最經典嘅高級手法！' },
      { test: m => m.kind === 'borrowed', ans: '借用和弦（Modal Interchange）', why: '從同名小調／其他調式借入和弦，瞬間打破單調嘅調內色彩，製造微酸懷舊或揪心電影感！' },
      { test: m => m.kind === 'secdom', ans: '副屬和弦（Secondary Dominant）', why: '暫時借用目標和弦嘅屬七和弦，產生一股強烈被拉住向前推進嘅磁力張力！' },
      { test: m => /反差/.test(m.badge), ans: '高潮後戲劇突弱反差（Subito Piano）', why: '推完大漸強高潮後突然抽空變極細聲，用強烈音量反差捉實聽眾注意力！' },
      { test: m => /左手主唱/.test(m.badge), ans: '聲部對話（左手接手唱主旋律）', why: '右手退居和弦墊底、改由左手唱出旋律，做到雙聲部一問一答嘅立體層次！' },
      { test: m => /偽終止/.test(m.badge), ans: '偽終止（Deceptive Cadence）', why: '屬和弦唔落返主和弦而拐去關係副和弦，營造意猶未盡、情感延長嘅驚喜！' },
      { test: m => /半終止/.test(m.badge), ans: '半終止（Half Cadence）', why: '樂句暫時停喺屬和弦留低一個問號懸念，吸引聽眾期待下一句回答。' }
    ];
    const distractors = [
      '半音下行低音線（Line Cliché）',
      '借用和弦（Modal Interchange）',
      '副屬和弦（Secondary Dominant）',
      '高潮後戲劇突弱反差（Subito Piano）',
      '聲部對話（左手接手唱主旋律）',
      '偽終止（Deceptive Cadence）',
      '純粹不斷重複主和弦原位'
    ];

    for (const b of report.bars) {
      if (qs.length >= 2) break;
      for (const m of b.magic) {
        const hit = magicMap.find(x => x.test(m));
        if (!hit || usedBars.has(b.bar)) continue;
        usedBars.add(b.bar);
        const wrongs = distractors.filter(d => d !== hit.ans).slice(0, 3);
        const opts = [hit.ans, ...wrongs];
        // 確定性洗牌（依小節號避免每次閃跳）
        const rot = (b.bar1 + qs.length) % opts.length;
        const shuffled = opts.slice(rot).concat(opts.slice(0, rot));
        qs.push({
          id: 'q_m_' + b.bar,
          bar0: Math.max(0, b.bar - 1),
          bar1: Math.min(report.totalBars - 1, b.bar + 1),
          prompt: `聽下第 ${b.bar1} 小節附近（${b.primaryChord}），作曲家喺度用咗邊種神來之筆令氣氛即刻升呢？`,
          options: shuffled,
          correctIdx: shuffled.indexOf(hit.ans),
          explain: `正確答案係「${hit.ans}」！${hit.why}`
        });
        break;
      }
    }

    // 題型 2：旋律色彩延伸音 / 外音聽覺題
    const extBar = report.bars.find(b => !usedBars.has(b.bar) && b.melody.notes.some(n => n.role === 'ext' || n.role === 'nct'));
    if (extBar && qs.length < 3) {
      const targetN = extBar.melody.notes.find(n => n.role === 'ext') || extBar.melody.notes.find(n => n.role === 'nct');
      const isExt = targetN.role === 'ext';
      const ans = isExt ? `色彩延伸音（${targetN.intervalName}，夢幻高級）` : `和弦外音（${targetN.intervalName}，製造渴望與解決）`;
      const opts = [
        ans,
        isExt ? '單純重複和弦根音（最平穩踏實）' : '固定唔變嘅低音持續音（Pedal Point）',
        '爵士鼓過門節奏',
        '完全離調嘅無調性音群'
      ];
      qs.push({
        id: 'q_mel_' + extBar.bar,
        bar0: extBar.bar,
        bar1: extBar.bar,
        prompt: `第 ${extBar.bar1} 小節旋律入面粒「${targetN.name}」撞喺 ${targetN.chordName} 上面，佢擔任咩角色令句旋律咁有味道？`,
        options: opts,
        correctIdx: 0,
        explain: targetN.explain
      });
      usedBars.add(extBar.bar);
    }

    // 題型 3：全曲張力高潮定位題（確保任何歌都湊足 3 條！）
    if (qs.length < 3) {
      const climB = report.climaxBars.length ? report.climaxBars[0] : Math.max(1, Math.ceil(report.totalBars * 0.7));
      const ans = `第 ${climB} 小節附近（和聲／旋律張力同時推高）`;
      const d1 = `第 ${Math.max(1, climB > 4 ? 1 : report.totalBars)} 小節（開頭／尾聲平靜位）`;
      const d2 = '全曲由頭到尾完全維持同一張力唔變';
      const d3 = '休止符最多嘅靜音位置';
      const opts = [d1, ans, d2, d3];
      qs.push({
        id: 'q_climax',
        bar0: Math.max(0, climB - 2),
        bar1: Math.min(report.totalBars - 1, climB),
        prompt: `睇返三合一張力心電圖，全曲情緒推到最高點（Climax）係喺邊個區域？`,
        options: opts,
        correctIdx: 1,
        explain: `無錯！第 ${climB} 小節附近匯聚咗全曲最高嘅和聲張力、旋律音區與力度能量，作曲家會由開頭一步步鋪墊到呢個最高點再釋放！`
      });
    }

    return qs.slice(0, 3);
  }

  /* ==================== 五、嚴格錯開嘅「邊播邊講」排程狀態機 ==================== */
  function waitMs(ms, token) {
    return new Promise(resolve => {
      player.waitTimer = setTimeout(() => {
        player.waitTimer = null;
        resolve(player.runToken === token);
      }, ms);
    });
  }

  function stopClassroom() {
    player.runToken++;
    player.autoPlay = false;
    player.state = 'idle';
    if (player.waitTimer) { clearTimeout(player.waitTimer); player.waitTimer = null; }
    if (window.VoiceCoach) VoiceCoach.stop(true);
    if (window.TheoryXray) TheoryXray.stopPreview();
    syncPlayerControls();
    updateCardPhaseUI();
  }

  async function runSingleCard(idx, continueAuto) {
    if (!curScript || !curScript.cards[idx] || !curReport || !S || !S.arr) return;
    // 清除上一輪任何殘留語音與鋼琴聲
    player.runToken++;
    const myTok = player.runToken;
    if (player.waitTimer) { clearTimeout(player.waitTimer); player.waitTimer = null; }
    if (window.VoiceCoach) VoiceCoach.stop(false);
    if (window.TheoryXray) TheoryXray.stopPreview();

    player.cardIdx = idx;
    player.autoPlay = !!continueAuto;
    const card = curScript.cards[idx];

    // 高亮對應小節並捲動至卡片
    if (window.TheoryXray && TheoryXray.focusBarVisual) TheoryXray.focusBarVisual(card.bar0);
    const cardDom = document.querySelector(`#tnCardsHost .tn-card[data-cidx="${idx}"]`);
    if (cardDom) cardDom.scrollIntoView({ block: 'nearest', behavior: 'smooth' });

    // Phase 1: 廣東話老師講解（此時鋼琴 100% 靜音！）
    player.state = 'speaking';
    syncPlayerControls();
    updateCardPhaseUI('speaking');
    if (window.VoiceCoach) {
      VoiceCoach.unlock();
      const res = await VoiceCoach.speakAsync(card.narration, { force: player.voiceOn });
      if (myTok !== player.runToken || (res && res.cancelled)) return;
    } else {
      const ok = await waitMs(2200, myTok);
      if (!ok) return;
    }

    // 360ms 呼吸間隔，確保講完先落琴鍵絕唔疊聲
    if (!(await waitMs(360, myTok))) return;

    // Phase 2: 依序鋼琴示範（支援 plain → orig A/B 對比或 dreamy / dramatic 改編示範！）
    const demos = (card.demos && card.demos.length) ? card.demos : ['orig'];
    const variants = TheoryXray.buildWhatIfVariants(S.arr, card.bar0, card.bar1, curReport);

    for (let di = 0; di < demos.length; di++) {
      if (myTok !== player.runToken) return;
      const dKey = demos[di];
      const vObj = variants.find(v => v.id === dKey) || variants[0];

      // 若同一張卡有兩個對比示範（例如 plain → orig），先由老師講一句 1.5 秒過場提點，講完再彈！
      if (demos.length >= 2 && DEMO_VOICE_CUE[dKey] && window.VoiceCoach && player.voiceOn) {
        player.state = 'speaking';
        updateCardPhaseUI('speaking', DEMO_LABEL[dKey]);
        const r2 = await VoiceCoach.speakAsync(DEMO_VOICE_CUE[dKey], { force: true });
        if (myTok !== player.runToken || (r2 && r2.cancelled)) return;
        if (!(await waitMs(280, myTok))) return;
      }

      player.state = 'demo';
      updateCardPhaseUI('demo', DEMO_LABEL[dKey] || '示範彈奏');
      const pRes = await TheoryXray.auditionBarRange(card.bar0, card.bar1, dKey === 'orig' ? null : vObj, { waitEnd: true });
      if (myTok !== player.runToken || (pRes && pRes.cancelled)) return;

      if (di < demos.length - 1) {
        if (!(await waitMs(450, myTok))) return;
      }
    }

    if (myTok !== player.runToken) return;

    // 完成本卡：如喺「自動上堂」模式就自動進入下一張卡
    if (player.autoPlay && idx + 1 < curScript.cards.length) {
      if (!(await waitMs(520, myTok))) return;
      runSingleCard(idx + 1, true);
    } else {
      player.state = 'idle';
      player.autoPlay = false;
      syncPlayerControls();
      updateCardPhaseUI();
      if (idx + 1 >= curScript.cards.length) {
        setStatus('🎉 今堂互動導賞完成！可以做埋右邊 3 條「偷師小測驗」或者一鍵匯出圖文樂理筆記存檔！');
      }
    }
  }

  /* ==================== 六、圖文樂理筆記匯出（Markdown .md ＋ 內嵌 SVG 可列印 HTML / PDF） ==================== */
  function buildTensionSvgForExport(report) {
    const bars = report.bars || [];
    const n = bars.length || 1;
    const W = 760, H = 185, pL = 34, pR = 16, pT = 22, pB = 26;
    const pw = W - pL - pR, ph = H - pT - pB;
    const xOf = i => (pL + ((i + 0.5) / n) * pw).toFixed(1);
    const yOf = v => (pT + (1 - clamp(v, 0, 100) / 100) * ph).toFixed(1);
    const poly = fn => bars.map((b, i) => `${xOf(i)},${yOf(fn(b))}`).join(' ');
    const labels = bars.map((b, i) => (n <= 24 || i % 2 === 0)
      ? `<text x="${xOf(i)}" y="${H - 7}" text-anchor="middle" font-size="10" fill="#475569">m${b.bar1}</text>`
      : '').join('');
    const marks = bars.map((b, i) => b.isClimax
      ? `<text x="${xOf(i)}" y="14" text-anchor="middle" font-size="11" fill="#e11d48">★m${b.bar1}</text>`
      : b.isContrastDrop
        ? `<text x="${xOf(i)}" y="14" text-anchor="middle" font-size="11" fill="#7c3aed">▼m${b.bar1}</text>`
        : '').join('');
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px">
      <line x1="${pL}" y1="${yOf(75)}" x2="${W - pR}" y2="${yOf(75)}" stroke="#e2e8f0"/>
      <line x1="${pL}" y1="${yOf(50)}" x2="${W - pR}" y2="${yOf(50)}" stroke="#e2e8f0"/>
      <line x1="${pL}" y1="${yOf(25)}" x2="${W - pR}" y2="${yOf(25)}" stroke="#e2e8f0"/>
      <polyline fill="none" stroke="#10b981" stroke-width="2" points="${poly(b => b.tension.energy)}"/>
      <polyline fill="none" stroke="#0284c7" stroke-width="2" points="${poly(b => b.tension.mel)}"/>
      <polyline fill="none" stroke="#e11d48" stroke-width="2.5" points="${poly(b => b.tension.harm)}"/>
      ${labels}${marks}
    </svg>`;
  }

  function buildMarkdownNotes(report, script, variants) {
    const lines = [
      `# 🔬 《${report.title}》專業樂理拆解與改編筆記`,
      '',
      `- **作曲／作者**：${report.composer || '（未填）'}`,
      `- **調性與規模**：${report.key.name} 調 ｜ ${report.totalBars} 小節 ｜ ${report.B}/4 拍`,
      `- **分析視角**：${curPersp === 'classical' ? '古典鋼琴' : '流行／爵士'} ｜ **導賞引擎**：${script.model}`,
      `- **張力高潮**：${report.climaxBars.map(x => 'm' + x).join('、') || '平穩'} ｜ **反差突弱**：${report.contrastBars.map(x => 'm' + x).join('、') || '無'}`,
      `- **旋律色彩**：延伸音 ${report.stats.extPct}% · 和弦外音 ${report.stats.nctPct}%`,
      '',
      '## 一、互動導賞講稿',
      ''
    ];
    for (const c of (script.cards || [])) {
      lines.push(`### ${c.tag} — ${c.title}（m${c.bar0 + 1}–m${c.bar1 + 1}）`, '', c.narration, '');
    }
    lines.push('## 二、逐小節和弦、羅馬級數與神來之筆總表', '', '| 小節 | 和弦 | 羅馬級數 | 張力(和/旋/能) | 神來之筆與表情 |', '|---|---|---|---|---|');
    for (const b of report.bars) {
      const mTxt = b.magic.map(m => m.badge).concat(b.exprs || []).join('、') || '—';
      lines.push(`| m${b.bar1} | ${b.primaryChord} | ${b.primaryRn} | ${b.tension.harm}/${b.tension.mel}/${b.tension.energy} | ${mTxt} |`);
    }
    if (variants && variants.length) {
      lines.push('', '## 三、What-If 換和弦改編方案對照', '');
      for (const v of variants) {
        lines.push(`- **${v.title}**：\`${v.chords.map(c => c.name).join(' | ')}\` — ${v.why}`);
      }
    }
    if (script.producerTips && script.producerTips.length) {
      lines.push('', '## 四、監製級改編提案', '');
      for (const p of script.producerTips) {
        lines.push(`- **${p.title}**（m${p.bar0 + 1}–m${p.bar1 + 1}）：${p.idea} → *效果*：${p.effect}`);
      }
    }
    lines.push('', '---', '*由 Music Editor v64 歌曲樂理 X 光分析室自動產生*');
    return lines.join('\n') + '\n';
  }

  function buildPrintableHtmlNotes(report, script, variants) {
    const svg = buildTensionSvgForExport(report);
    const rows = report.bars.map(b => `<tr>
      <td><b>m${b.bar1}</b>${b.isClimax ? ' 🔥' : b.isContrastDrop ? ' 🎭' : ''}</td>
      <td><b>${esc(b.primaryChord)}</b></td>
      <td style="color:#0f766e;font-weight:700">${esc(b.primaryRn)}</td>
      <td>${b.tension.harm} / ${b.tension.mel} / ${b.tension.energy}</td>
      <td>${esc(b.magic.map(m => m.badge).concat(b.exprs || []).join(' · ') || '—')}</td>
    </tr>`).join('');
    const cardHtml = (script.cards || []).map(c => `<div class="note-card">
      <div class="nc-hd"><span>${esc(c.tag)}</span><b>${esc(c.title)}（m${c.bar0 + 1}–m${c.bar1 + 1}）</b></div>
      <p>${esc(c.narration)}</p>
    </div>`).join('');
    const varHtml = (variants || []).map(v => `<div class="v-item">
      <b>${esc(v.title)}</b>：<code>${esc(v.chords.map(c => c.name).join('  |  '))}</code>
      <p>${esc(v.why)}</p>
    </div>`).join('');
    const prodHtml = (script.producerTips || []).map(p => `<li><b>${esc(p.title)}（m${p.bar0 + 1}–m${p.bar1 + 1}）</b>：${esc(p.idea)}<br><small>效果：${esc(p.effect)}</small></li>`).join('');

    return `<!DOCTYPE html><html lang="zh-HK"><head><meta charset="utf-8"><title>《${esc(report.title)}》樂理拆解筆記</title>
<style>
  body{font-family:"PingFang HK","Microsoft JhengHei",system-ui,sans-serif;color:#1e293b;max-width:860px;margin:24px auto;padding:0 18px 40px;line-height:1.6}
  h1{margin:0 0 6px;font-size:24px;color:#0f172a}
  h2{margin:22px 0 10px;font-size:17px;color:#0f766e;border-bottom:2px solid #ccfbf1;padding-bottom:4px}
  .meta{color:#475569;font-size:13.5px;margin-bottom:14px}
  .print-bar{display:flex;gap:8px;margin-bottom:16px}
  .print-bar button{padding:7px 14px;border-radius:8px;border:1px solid #0f766e;background:#0f766e;color:#fff;font-weight:700;cursor:pointer}
  .note-card{background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #0284c7;border-radius:8px;padding:10px 13px;margin-bottom:9px}
  .nc-hd{display:flex;gap:8px;align-items:center;font-size:13.5px;margin-bottom:4px}
  .nc-hd span{background:#e0f2fe;color:#0369a1;padding:1px 7px;border-radius:999px;font-size:11.5px;font-weight:700}
  .note-card p{margin:0;font-size:13.5px}
  table{width:100%;border-collapse:collapse;font-size:12.5px}
  th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}
  th{background:#f1f5f9;color:#0f172a}
  .v-item{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 11px;margin-bottom:7px;font-size:13px}
  .v-item p{margin:4px 0 0;color:#475569;font-size:12.5px}
  code{background:#e2e8f0;padding:2px 6px;border-radius:4px;font-weight:700}
  @media print{ .print-bar{display:none} body{margin:0;max-width:none} }
</style></head><body>
  <div class="print-bar"><button onclick="window.print()">🖨️ 列印 / 另存為 PDF</button></div>
  <h1>🔬 《${esc(report.title)}》專業歌曲樂理拆解筆記</h1>
  <div class="meta">調性：<b>${esc(report.key.name)} 調</b> ｜ ${report.totalBars} 小節 ｜ ${report.B}/4 拍 ｜ 作曲：${esc(report.composer || '—')} ｜ 旋律延伸音 ${report.stats.extPct}% ｜ 導賞引擎：${esc(script.model)}</div>
  <h2>一、全曲三合一張力曲線（紅：和聲 · 藍：旋律 · 綠：能量）</h2>
  ${svg}
  <h2>二、「好和弦式」互動導賞講稿</h2>
  ${cardHtml}
  <h2>三、逐小節和弦、羅馬級數與神來之筆總表</h2>
  <table><thead><tr><th>小節</th><th>和弦</th><th>羅馬級數</th><th>張力 (和/旋/能)</th><th>神來之筆與表情</th></tr></thead><tbody>${rows}</tbody></table>
  <h2>四、What-If 換和弦改編方案對照</h2>
  ${varHtml}
  <h2>五、監製級改編提案</h2>
  <ul>${prodHtml}</ul>
</body></html>`;
  }

  function exportNotes(format) {
    if (!curReport || !curScript) return;
    const b0 = curReport.climaxBars.length ? Math.max(0, curReport.climaxBars[0] - 2) : 0;
    const b1 = Math.min(curReport.totalBars - 1, b0 + Math.min(3, curReport.totalBars - 1));
    const variants = (S && S.arr && window.TheoryXray) ? TheoryXray.buildWhatIfVariants(S.arr, b0, b1, curReport) : [];
    const nm = safeName(curReport.title);

    if (format === 'md') {
      const md = buildMarkdownNotes(curReport, curScript, variants);
      download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${nm}_樂理拆解筆記.md`);
      setStatus(`⬇ 已匯出純文字 Markdown 筆記「${nm}_樂理拆解筆記.md」！`);
      return;
    }
    const htmlDoc = buildPrintableHtmlNotes(curReport, curScript, variants);
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(htmlDoc);
      win.document.close();
      setStatus('🖨️ 已喺新分頁打開排版精美嘅圖文樂理筆記，按頂部「列印 / 另存為 PDF」即可存檔！');
    } else {
      download(new Blob([htmlDoc], { type: 'text/html;charset=utf-8' }), `${nm}_樂理圖文筆記.html`);
      setStatus(`⬇ 瀏覽器阻擋咗彈窗，已直接下載「${nm}_樂理圖文筆記.html」（雙擊打開即可列印 PDF）！`);
    }
  }

  /* ==================== 七、UI 渲染與互動掛載 ==================== */
  function mount(containerEl, report, persp) {
    if (!containerEl) return;
    hostEl = containerEl;
    curReport = report;
    curPersp = persp || 'pop';

    if (!hostEl.querySelector('.tn-shell')) {
      hostEl.innerHTML = `
        <div class="tn-shell">
          <div class="tn-bar">
            <span class="tn-mode-badge" id="tnModeBadge">📚 離線導賞劇本</span>
            <button type="button" class="tn-btn primary" id="tnPlayAuto" title="全自動由目前卡片開始：廣東話老師講解 → 鋼琴示範彈奏 → A/B 對比 → 自動落下一張">▶ 自動上堂</button>
            <button type="button" class="tn-btn" id="tnPause" disabled>⏸ 暫停</button>
            <button type="button" class="tn-btn" id="tnPrevCard" title="上一張導賞卡">⏮ 上一段</button>
            <button type="button" class="tn-btn" id="tnNextCard" title="下一張導賞卡">⏭ 下一段</button>
            <button type="button" class="tn-btn on" id="tnVoiceToggle" title="開關廣東話老師語音（關閉時仍顯示字幕並照常自動示範彈奏）">🔊 廣東話旁白：開</button>
            <span style="flex:1"></span>
            <button type="button" class="tn-btn ai" id="tnDeepSeekBtn" title="可選：送精準 X 光數據俾 DeepSeek V4.1 Flash 生成網紅級深度導賞與監製改編建議">🤖 DeepSeek 深度導賞</button>
            <button type="button" class="tn-btn" id="tnRebuildOffline" title="還原免費離線結構導賞劇本">↺ 離線劇本</button>
            <button type="button" class="tn-btn sky" id="tnExportHtmlBtn" title="打開可列印 HTML / 另存 PDF 圖文樂理筆記（含張力曲線圖）">🖨️ 圖文筆記 / PDF</button>
            <button type="button" class="tn-btn" id="tnExportMdBtn" title="下載純文字 Markdown (.md) 樂理筆記">⬇ Markdown</button>
          </div>

          <div class="tn-ai-panel" id="tnAiPanel">
            <span>🔑 DeepSeek 金鑰（可選，與填詞室共用本機 localStorage）：<b id="tnAiKeyStat" style="color:#7ff0cf">未設定</b></span>
            <input type="password" id="tnAiKey" placeholder="貼上 sk-... 金鑰" style="width:170px">
            <input type="text" id="tnAiModel" value="deepseek-flash" style="width:118px">
            <input type="text" id="tnAiBase" placeholder="https://api.deepseek.com/chat/completions" style="width:240px">
            <button type="button" class="tn-btn" id="tnAiSaveKey">💾 儲存</button>
            <button type="button" class="tn-btn danger" id="tnAiClearKey">🗑 清除</button>
          </div>

          <div class="tn-prog-wrap">
            <span id="tnProgressText">準備好：按「▶ 自動上堂」即邊播邊講！</span>
            <span class="tn-prog-track"><i class="tn-prog-fill" id="tnProgressBar"></i></span>
          </div>

          <div class="tn-split">
            <div class="tn-cards" id="tnCardsHost"></div>
            <div class="tn-side">
              <div class="tn-box">
                <h3>🎛️ 「如果我係監製，我會點改編？」</h3>
                <div id="tnProducerBox" style="display:flex;flex-direction:column;gap:7px"></div>
              </div>
              <div class="tn-box">
                <h3>🎯 偷師小測驗（學完即消化） <span id="tnQuizScore" style="font-size:11.5px;color:#7ff0cf">0/3</span></h3>
                <div id="tnQuizHost" style="display:flex;flex-direction:column;gap:8px"></div>
              </div>
            </div>
          </div>
        </div>
      `;

      $n('tnPlayAuto').onclick = () => runSingleCard(player.cardIdx || 0, true);
      $n('tnPause').onclick = stopClassroom;
      $n('tnPrevCard').onclick = () => {
        if (!curScript || !curScript.cards.length) return;
        runSingleCard(Math.max(0, player.cardIdx - 1), player.autoPlay);
      };
      $n('tnNextCard').onclick = () => {
        if (!curScript || !curScript.cards.length) return;
        runSingleCard(Math.min(curScript.cards.length - 1, player.cardIdx + 1), player.autoPlay);
      };
      $n('tnVoiceToggle').onclick = () => {
        player.voiceOn = !player.voiceOn;
        $n('tnVoiceToggle').classList.toggle('on', player.voiceOn);
        $n('tnVoiceToggle').textContent = player.voiceOn ? '🔊 廣東話旁白：開' : '🔇 廣東話旁白：關';
        if (!player.voiceOn && window.VoiceCoach) VoiceCoach.stop(false);
      };
      $n('tnDeepSeekBtn').onclick = generateDeepSeekScript;
      $n('tnRebuildOffline').onclick = () => {
        stopClassroom();
        curScript = buildOfflineScript(curReport, curPersp);
        player.cardIdx = 0;
        renderScriptAndSide();
        setStatus('↺ 已重新生成 100% 免費離線廣東話互動導賞劇本。');
      };
      $n('tnExportHtmlBtn').onclick = () => exportNotes('html');
      $n('tnExportMdBtn').onclick = () => exportNotes('md');

      $n('tnAiSaveKey').onclick = () => {
        try {
          const c = saveAiConfig($n('tnAiKey').value, $n('tnAiBase').value, $n('tnAiModel').value);
          $n('tnAiKey').value = '';
          syncAiPanelUI();
          setStatus(`🔑 已安全儲存本機 DeepSeek 金鑰（${maskKey(c.apiKey)} · ${c.model}），而家可按「🤖 DeepSeek 深度導賞」！`);
        } catch (e) { alert(e.message || String(e)); }
      };
      $n('tnAiClearKey').onclick = () => {
        clearAiConfig();
        $n('tnAiKey').value = '';
        syncAiPanelUI();
        setStatus('🗑 已清除本機 AI 金鑰，維持 100% 離線模式。');
      };
    }

    syncAiPanelUI();
    rebuildForReport(report, persp);
  }

  function syncAiPanelUI() {
    const cfg = loadAiConfig();
    if ($n('tnAiBase')) $n('tnAiBase').value = cfg.baseUrl;
    if ($n('tnAiModel')) $n('tnAiModel').value = cfg.model;
    if ($n('tnAiKeyStat')) $n('tnAiKeyStat').textContent = maskKey(cfg.apiKey);
  }

  function rebuildForReport(report, persp) {
    stopClassroom();
    curReport = report;
    curPersp = persp || 'pop';
    if (!curReport) return;
    curScript = buildOfflineScript(curReport, curPersp);
    curQuiz = buildQuizFromReport(curReport);
    quizAnswers.clear();
    player.cardIdx = 0;
    renderScriptAndSide();
    renderQuiz();
  }

  function onContextChange(report, persp) {
    if (!hostEl) return;
    rebuildForReport(report, persp);
  }

  function syncPlayerControls() {
    const busy = player.state === 'speaking' || player.state === 'demo';
    if ($n('tnPause')) $n('tnPause').disabled = !busy;
    if ($n('tnPlayAuto')) $n('tnPlayAuto').textContent = busy && player.autoPlay ? '🔄 上堂中…' : '▶ 自動上堂';
    if (curScript && curScript.cards.length) {
      const pct = Math.round(((player.cardIdx + (busy ? 0.5 : 1)) / curScript.cards.length) * 100);
      if ($n('tnProgressBar')) $n('tnProgressBar').style.width = (player.state === 'idle' && player.cardIdx === 0 ? 0 : Math.min(100, pct)) + '%';
      if ($n('tnProgressText')) {
        const curC = curScript.cards[player.cardIdx];
        const stTxt = player.state === 'speaking' ? '👩‍🏫 廣東話老師講解中…' : player.state === 'demo' ? '🎹 鋼琴自動示範彈奏中…' : '準備就緒';
        $n('tnProgressText').textContent = `${stTxt}（第 ${player.cardIdx + 1}/${curScript.cards.length} 張：${curC ? curC.title : ''}）`;
      }
    }
  }

  function updateCardPhaseUI(phase, subLabel) {
    document.querySelectorAll('#tnCardsHost .tn-card').forEach((el, idx) => {
      el.classList.toggle('active', idx === player.cardIdx && player.state !== 'idle');
      el.classList.toggle('done', idx < player.cardIdx);
      const pill = el.querySelector('.tn-phase-pill');
      if (!pill) return;
      if (idx === player.cardIdx && phase === 'speaking') {
        pill.className = 'tn-phase-pill speaking';
        pill.textContent = subLabel ? `👩‍🏫 講解：${subLabel}` : '👩‍🏫 老師講解中';
      } else if (idx === player.cardIdx && phase === 'demo') {
        pill.className = 'tn-phase-pill demo';
        pill.textContent = `🎹 示範：${subLabel || '彈奏中'}`;
      } else {
        pill.className = 'tn-phase-pill';
        pill.textContent = idx < player.cardIdx ? '✓ 已上完' : `m${curScript.cards[idx].bar0 + 1}–${curScript.cards[idx].bar1 + 1}`;
      }
    });
  }

  function renderScriptAndSide() {
    if (!curScript) return;
    const badge = $n('tnModeBadge');
    if (badge) {
      badge.classList.toggle('is-ai', curScript.source === 'deepseek');
      badge.textContent = curScript.source === 'deepseek'
        ? `🤖 DeepSeek 深度導賞（${curScript.model}）`
        : '📚 100% 離線導賞劇本';
    }

    const host = $n('tnCardsHost');
    if (host) {
      host.innerHTML = curScript.cards.map((c, idx) => {
        const demoBtns = (c.demos || ['orig']).map(dk =>
          `<button type="button" class="tn-demo-chip ${c.demos.length >= 2 ? 'ab' : ''}" data-cdemo="${idx}:${dk}">${esc(DEMO_LABEL[dk] || dk)}</button>`
        ).join('');
        return `<div class="tn-card" data-cidx="${idx}">
          <div class="tn-card-hd">
            <b>${esc(c.tag)} · ${esc(c.title)}</b>
            <span class="tn-phase-pill">m${c.bar0 + 1}–${c.bar1 + 1}</span>
          </div>
          <div class="tn-card-body">${esc(c.narration)}</div>
          <div class="tn-card-acts">
            <button type="button" class="tn-btn primary" data-cplay="${idx}" style="padding:4px 9px;font-size:11.5px">▶ 講解＋示範呢張卡</button>
            ${demoBtns}
          </div>
        </div>`;
      }).join('');

      host.querySelectorAll('[data-cplay]').forEach(btn => {
        btn.onclick = () => runSingleCard(+btn.dataset.cplay, false);
      });
      host.querySelectorAll('[data-cdemo]').forEach(btn => {
        btn.onclick = () => {
          const [ciStr, dk] = btn.dataset.cdemo.split(':');
          const c = curScript.cards[+ciStr];
          if (!c || !S || !S.arr) return;
          stopClassroom();
          const vs = TheoryXray.buildWhatIfVariants(S.arr, c.bar0, c.bar1, curReport);
          const vObj = vs.find(v => v.id === dk) || vs[0];
          TheoryXray.focusBarVisual(c.bar0);
          TheoryXray.auditionBarRange(c.bar0, c.bar1, dk === 'orig' ? null : vObj);
        };
      });
    }

    const pBox = $n('tnProducerBox');
    if (pBox) {
      pBox.innerHTML = (curScript.producerTips || []).map((p, idx) => `
        <div class="tn-prod-item">
          <b>${esc(p.title)}（m${p.bar0 + 1}–m${p.bar1 + 1}）</b>
          <p>${esc(p.idea)}</p>
          <p style="color:#7ff0cf">✨ 效果：${esc(p.effect)}</p>
          <div style="margin-top:3px">
            <button type="button" class="tn-demo-chip" data-ptry="${idx}">🧪 去 What-If 試聽呢段</button>
          </div>
        </div>
      `).join('');
      pBox.querySelectorAll('[data-ptry]').forEach(btn => {
        btn.onclick = () => {
          const p = curScript.producerTips[+btn.dataset.ptry];
          if (!p) return;
          stopClassroom();
          if ($n('txLabStart')) $n('txLabStart').value = p.bar0 + 1;
          if ($n('txLabStart')) $n('txLabStart').dispatchEvent(new Event('change'));
          if ($n('txTabLab')) $n('txTabLab').click();
        };
      });
    }
    syncPlayerControls();
  }

  function renderQuiz() {
    const host = $n('tnQuizHost');
    const scEl = $n('tnQuizScore');
    if (!host) return;
    let rightCnt = 0;
    for (const q of curQuiz) {
      if (quizAnswers.get(q.id) === q.correctIdx) rightCnt++;
    }
    if (scEl) scEl.textContent = `${rightCnt}/${curQuiz.length} 答啱`;

    host.innerHTML = curQuiz.map((q, qi) => {
      const picked = quizAnswers.has(q.id) ? quizAnswers.get(q.id) : -1;
      const optsHtml = q.options.map((op, oi) => {
        let cls = '';
        if (picked >= 0) {
          if (oi === q.correctIdx) cls = 'correct';
          else if (oi === picked) cls = 'wrong';
        }
        return `<button type="button" class="tn-q-opt ${cls}" data-qpick="${qi}:${oi}">${String.fromCharCode(65 + oi)}. ${esc(op)}</button>`;
      }).join('');
      return `<div class="tn-q-card">
        <div class="tn-q-hd">
          <span>Q${qi + 1}. ${esc(q.prompt)}</span>
          <button type="button" class="tn-demo-chip" data-qlisten="${qi}" title="即刻播呢幾小節俾你用耳聽！">🔊 聽片段</button>
        </div>
        <div class="tn-q-opts">${optsHtml}</div>
        ${picked >= 0 ? `<div class="tn-q-exp">${picked === q.correctIdx ? '✅ 答啱！' : '💡 解析：'}${esc(q.explain)}</div>` : ''}
      </div>`;
    }).join('');

    host.querySelectorAll('[data-qlisten]').forEach(btn => {
      btn.onclick = () => {
        const q = curQuiz[+btn.dataset.qlisten];
        if (!q || !window.TheoryXray) return;
        stopClassroom();
        TheoryXray.focusBarVisual(q.bar0);
        TheoryXray.auditionBarRange(q.bar0, q.bar1, null);
      };
    });
    host.querySelectorAll('[data-qpick]').forEach(btn => {
      btn.onclick = () => {
        const [qiStr, oiStr] = btn.dataset.qpick.split(':');
        const q = curQuiz[+qiStr];
        if (!q) return;
        quizAnswers.set(q.id, +oiStr);
        renderQuiz();
        if (player.voiceOn && window.VoiceCoach) {
          VoiceCoach.speak(+oiStr === q.correctIdx ? '答啱呀，你隻耳好靈！' : '差少少，睇下下面解析再聽一次就明！', { force: true, level: 'cue' });
        }
      };
    });
  }

  return {
    mount,
    onContextChange,
    stopClassroom,
    runSingleCard,
    exportNotes,
    _test: {
      buildOfflineScript,
      buildDeepSeekPayload,
      parseDeepSeekNarratorResponse,
      buildQuizFromReport,
      buildMarkdownNotes,
      buildPrintableHtmlNotes,
      normalizeEndpoint
    }
  };
})();
