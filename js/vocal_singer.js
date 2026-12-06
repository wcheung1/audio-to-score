/* ============================================================================
 *  Music Editor v99 — VocalSinger（純網頁「🗣️ 歌詞唱出來」共振峰人聲引擎）
 *  完全離線、零外部依賴、Windows / Mac / iPad Safari 全支援：
 *  - 自訂 Rosenberg 聲門脈衝波（PeriodicWave）＋自然揉弦（Vibrato）＋輕柔氣息
 *  - 4 路並聯聲道共振峰濾波器（F1–F4）＋雙母音平滑滑移（Diphthongs）
 *  - 子音起音（擦音 s/sh/f/th/h、爆破音 p/b/t/d/k/g、鼻音流音 m/n/l/r/w/y）與尾音收口
 *  - 內建英文歌詞發音辭典（含常用英文詞彙與 HKUGA 校歌全曲音節）＋英文規則 G2P
 *  - 支援中文／粵語漢字母音與聲母對應（配合 LyricStudio 與內建字表）
 *  - 支援多聲部和聲合唱（結尾和弦自動分聲部柔化疊唱）與離線 WAV/MP3 渲染
 * ============================================================================ */
window.VocalSinger = (() => {
  'use strict';

  const LS_KEY = 'me_vocal_singer_v99';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const midiToHz = m => 440 * Math.pow(2, (m - 69) / 12);

  // 聲音預設：共振峰比例（scale）、音高微調、氣息量、揉弦深度
  const VOICE_PRESETS = {
    choir: { label: '👧 童聲 / 女高音（校歌推薦）', scale: 1.15, breath: 0.045, vibCents: 11, vibHz: 5.4, bright: 1.12 },
    alto:  { label: '👩 溫暖女聲（流行抒情）',     scale: 1.03, breath: 0.055, vibCents: 15, vibHz: 5.2, bright: 1.00 },
    tenor: { label: '👨 溫暖男聲（低沉渾厚）',     scale: 0.85, breath: 0.040, vibCents: 13, vibHz: 5.0, bright: 0.90 },
  };

  // 15 組標準聲學母音共振峰表 [F1, F2, F3, F4] (Hz) 與相對能量 [g1, g2, g3, g4]
  const VOWELS = {
    AA: { f: [730, 1090, 2440, 3400], g: [1.00, 0.72, 0.24, 0.12] }, // father / smart / hard / are / star
    AE: { f: [660, 1720, 2410, 3500], g: [0.95, 0.78, 0.28, 0.14] }, // and / that / at / cat
    AH: { f: [620, 1220, 2500, 3450], g: [0.98, 0.68, 0.22, 0.11] }, // but / us / love / young / sub / won
    AO: { f: [570,  840, 2410, 3300], g: [1.00, 0.65, 0.18, 0.10] }, // all / small / wrong / for / more
    EH: { f: [530, 1840, 2480, 3500], g: [0.92, 0.82, 0.30, 0.14] }, // help / get / when / where / there / ne
    ER: { f: [490, 1350, 1690, 3250], g: [0.92, 0.70, 0.36, 0.12] }, // learn / work / world / cern / ter / der
    IH: { f: [390, 1990, 2550, 3550], g: [0.85, 0.82, 0.30, 0.14] }, // with / in / is / will / dis / live / it
    IY: { f: [275, 2290, 3010, 3700], g: [0.78, 0.88, 0.34, 0.16] }, // we / teach / be / see / me / ly
    OW: { f: [450,  880, 2450, 3300], g: [0.96, 0.60, 0.18, 0.09] }, // grow / know / gol / go / no / so
    UH: { f: [440, 1020, 2240, 3280], g: [0.94, 0.62, 0.20, 0.10] }, // hood / good / could / would / look
    UW: { f: [305,  870, 2240, 3250], g: [0.92, 0.52, 0.16, 0.09] }, // to / you / through / school / fu / stu
    // 雙母音：從 start 平滑滑移至 end
    AY: { f: [710, 1180, 2450, 3450], end: [340, 2150, 2850, 3600], g: [0.98, 0.78, 0.26, 0.12] }, // I / kind / guide / bright / right / dy
    EY: { f: [500, 1880, 2520, 3500], end: [310, 2220, 2920, 3650], g: [0.92, 0.84, 0.30, 0.14] }, // shape / ate / share / neigh / day / way
    AW: { f: [700, 1180, 2420, 3400], end: [360,  860, 2280, 3250], g: [0.98, 0.70, 0.22, 0.10] }, // now / our / ours / out / down
    OY: { f: [540,  860, 2400, 3300], end: [320, 2180, 2880, 3600], g: [0.95, 0.72, 0.24, 0.11] }, // boy / joy / voice
    YUW:{ f: [310, 2200, 2850, 3550], end: [310,  880, 2260, 3250], g: [0.88, 0.68, 0.22, 0.10] }, // you / fu / ture / ma-ture / new
  };

  // 子音聲學特徵表（起音 onset / 尾音 coda）
  const CONSONANTS = {
    s:  { kind: 'fric', freq: 5800, q: 3.0, dur: 0.052, gain: 0.22 },
    z:  { kind: 'fric', freq: 5200, q: 2.8, dur: 0.044, gain: 0.15 },
    sh: { kind: 'fric', freq: 2900, q: 2.0, dur: 0.060, gain: 0.24 },
    ch: { kind: 'fric', freq: 3300, q: 2.4, dur: 0.050, gain: 0.25 },
    f:  { kind: 'fric', freq: 4200, q: 1.4, dur: 0.046, gain: 0.16 },
    v:  { kind: 'fric', freq: 3600, q: 1.5, dur: 0.036, gain: 0.11 },
    th: { kind: 'fric', freq: 4400, q: 1.3, dur: 0.046, gain: 0.15 },
    h:  { kind: 'asp',  freq: 2200, q: 1.0, dur: 0.050, gain: 0.14 },
    p:  { kind: 'plos', freq: 1400, q: 1.4, dur: 0.024, gain: 0.22, f2: 800  },
    b:  { kind: 'plos', freq: 1100, q: 1.3, dur: 0.020, gain: 0.16, f2: 850  },
    t:  { kind: 'plos', freq: 3900, q: 2.2, dur: 0.026, gain: 0.24, f2: 1800 },
    d:  { kind: 'plos', freq: 2600, q: 1.8, dur: 0.022, gain: 0.16, f2: 1750 },
    k:  { kind: 'plos', freq: 2400, q: 2.0, dur: 0.028, gain: 0.22, f2: 1500 },
    g:  { kind: 'plos', freq: 1800, q: 1.6, dur: 0.022, gain: 0.16, f2: 1450 },
    j:  { kind: 'fric', freq: 2900, q: 2.2, dur: 0.042, gain: 0.18 },
    m:  { kind: 'nas',  f: [280,  950, 2200], dur: 0.055 },
    n:  { kind: 'nas',  f: [290, 1450, 2450], dur: 0.050 },
    ng: { kind: 'nas',  f: [300, 1250, 2350], dur: 0.055 },
    l:  { kind: 'liq',  f: [360, 1080, 2550], dur: 0.048 },
    r:  { kind: 'liq',  f: [380, 1280, 1650], dur: 0.052 },
    w:  { kind: 'liq',  f: [310,  760, 2250], dur: 0.058 },
    y:  { kind: 'liq',  f: [290, 2250, 2950], dur: 0.052 },
  };

  // 精選英文歌曲常用詞彙與音節發音辭典（涵蓋 HKUGA 校歌全曲 140 音節＋數百常見歌曲英文詞）
  // 格式：word -> [onset, vowel, coda]
  const EN_DICT = {
    // --- HKUGA Primary School School Song 全曲音節 ---
    we: ['w','IY',''], are: ['','AA','r'], small: ['s','AO','l'], but: ['b','AH','t'],
    smart: ['s','AA','t'], love: ['l','AH','v'], to: ['t','UW',''], learn: ['l','ER','n'],
    and: ['','AE','n'], "we'll": ['w','IH','l'], well: ['w','EH','l'], work: ['w','ER','k'],
    hard: ['h','AA','d'], young: ['y','AH','ng'], kind: ['k','AY','n'], will: ['w','IH','l'],
    grow: ['g','OW',''], with: ['w','IH','th'], a: ['','AH',''], gol: ['g','OW','l'],
    den: ['d','EH','n'], heart: ['h','AA','t'], through: ['th','UW',''], sub: ['s','AH','b'],
    jects: ['j','EH','s'], that: ['th','AE','t'], you: ['y','YUW',''], teach: ['t','IY','ch'],
    in: ['','IH','n'], quire: ['k','AY','r'], dis: ['d','IH','s'], cern: ['s','ER','n'],
    stu: ['s','AH',''], dy: ['d','IY',''], ing: ['','IH','ng'], i: ['','AY',''],
    help: ['h','EH','p'], us: ['','AH','s'], cre: ['k','IY',''], ate: ['','EY','t'],
    when: ['w','EH','n'], won: ['w','AH','n'], der: ['d','ER',''], where: ['w','EH','r'],
    our: ['','AW','r'], star: ['s','AA','r'], guide: ['g','AY','d'], there: ['th','EH','r'],
    shape: ['sh','EY','p'], brigh: ['b','AY',''], bright: ['b','AY','t'], ter: ['t','ER',''],
    fu: ['f','YUW',''], ture: ['ch','ER',''], the: ['th','AH',''], world: ['w','ER','l'],
    is: ['','IH','z'], ours: ['','AW','z'], share: ['sh','EH','r'], now: ['n','AW',''],
    all: ['','AO','l'], ma: ['m','AH',''], know: ['n','OW',''], what: ['w','AH','t'],
    right: ['r','AY','t'], wrong: ['r','AO','ng'], ne: ['n','EH',''], ver: ['v','ER',''],
    for: ['f','AO','r'], get: ['g','EH','t'], school: ['s','UW','l'], live: ['l','AY','v'],
    ly: ['l','IY',''], neigh: ['n','EY',''], bour: ['b','ER',''], hood: ['h','UH','d'],

    // --- 常見歌曲／兒歌／流行曲英文詞 ---
    me: ['m','IY',''], my: ['m','AY',''], be: ['b','IY',''], by: ['b','AY',''],
    so: ['s','OW',''], go: ['g','OW',''], no: ['n','OW',''], do: ['d','UW',''],
    he: ['h','IY',''], she: ['sh','IY',''], they: ['th','EY',''], this: ['th','IH','s'],
    his: ['h','IH','z'], her: ['h','ER',''], your: ['y','AO','r'], their: ['th','EH','r'],
    it: ['','IH','t'], its: ['','IH','s'], on: ['','AA','n'], of: ['','AH','v'],
    at: ['','AE','t'], up: ['','AH','p'], out: ['','AW','t'], down: ['d','AW','n'],
    day: ['d','EY',''], way: ['w','EY',''], say: ['s','EY',''], stay: ['s','EY',''],
    play: ['p','EY',''], may: ['m','EY',''], night: ['n','AY','t'], light: ['l','AY','t'],
    sky: ['s','AY',''], fly: ['f','AY',''], high: ['h','AY',''], try: ['t','AY',''],
    cry: ['k','AY',''], time: ['t','AY','m'], shine: ['sh','AY','n'], mine: ['m','AY','n'],
    fine: ['f','AY','n'], life: ['l','AY','f'], dream: ['d','IY','m'], sing: ['s','IH','ng'],
    song: ['s','AO','ng'], long: ['l','AO','ng'], strong: ['s','AO','ng'], friend: ['f','EH','n'],
    friends: ['f','EH','z'], hand: ['h','AE','n'], stand: ['s','AE','n'], land: ['l','AE','n'],
    one: ['w','AH','n'], two: ['t','UW',''], three: ['th','IY',''], four: ['f','AO','r'],
    five: ['f','AY','v'], come: ['k','AH','m'], home: ['h','OW','m'], hope: ['h','OW','p'],
    hold: ['h','OW','l'], gold: ['g','OW','l'], old: ['','OW','l'], cold: ['k','OW','l'],
    blue: ['b','UW',''], true: ['t','UW',''], new: ['n','YUW',''], moon: ['m','UW','n'],
    sun: ['s','AH','n'], fun: ['f','AH','n'], run: ['r','AH','n'], joy: ['j','OY',''],
    boy: ['b','OY',''], voice: ['v','OY','s'], peace: ['p','IY','s'], sweet: ['s','IY','t'],
    free: ['f','IY',''], see: ['s','IY',''], tree: ['t','IY',''], feel: ['f','IY','l'],
    good: ['g','UH','d'], look: ['l','UH','k'], book: ['b','UH','k'], could: ['k','UH','d'],
    would: ['w','UH','d'], should: ['sh','UH','d'], have: ['h','AE','v'], has: ['h','AE','z'],
    can: ['k','AE','n'], man: ['m','AE','n'], back: ['b','AE','k'], happy: ['h','AE','p'],
    la: ['l','AA',''], da: ['d','AA',''], na: ['n','AA',''], oh: ['','OW',''],
    ooh: ['','UW',''], ah: ['','AA',''], yeah: ['y','EH',''], hey: ['h','EY',''],
    yes: ['y','EH','s'], let: ['l','EH','t'], best: ['b','EH','s'], rest: ['r','EH','s'],
    bless: ['b','EH','s'], grace: ['g','EY','s'], praise: ['p','EY','z'], thank: ['th','AE','k'],
    god: ['g','AA','d'], lord: ['l','AO','d'], king: ['k','IH','ng'], bring: ['b','IH','ng'],
    take: ['t','EY','k'], make: ['m','EY','k'], wake: ['w','EY','k'], give: ['g','IH','v'],
    smile: ['s','AY','l'], child: ['ch','AY','l'], mind: ['m','AY','n'], find: ['f','AY','n'],
    wind: ['w','IH','n'], rain: ['r','EY','n'], pain: ['p','EY','n'], name: ['n','EY','m'],
    same: ['s','EY','m'], flame: ['f','EY','m'], more: ['m','AO','r'], door: ['d','AO','r'],
    call: ['k','AO','l'], fall: ['f','AO','l'], tall: ['t','AO','l'], walk: ['w','AO','k'],
    talk: ['t','AO','k'], far: ['f','AA','r'], car: ['k','AA','r'], arm: ['','AA','m'],
    warm: ['w','AO','m'], earth: ['','ER','th'], birth: ['b','ER','th'], word: ['w','ER','d'],
    bird: ['b','ER','d'], turn: ['t','ER','n'], burn: ['b','ER','n'], eyes: ['','AY','z'],
    here: ['h','IY','r'], near: ['n','IY','r'], dear: ['d','IY','r'], fear: ['f','IY','r'],
    year: ['y','IY','r'], clear: ['k','IY','r'], tear: ['t','IY','r'], hear: ['h','IY','r'],
    care: ['k','EH','r'], dare: ['d','EH','r'], fair: ['f','EH','r'], air: ['','EH','r'],
    still: ['s','IH','l'], fill: ['f','IH','l'], hill: ['h','IH','l'], till: ['t','IH','l'],
    if: ['','IH','f'], big: ['b','IH','g'], little: ['l','IH','l'], think: ['th','IH','k'],
    drink: ['d','IH','k'], wish: ['w','IH','sh'], kiss: ['k','IH','s'], miss: ['m','IH','s'],
    from: ['f','AH','m'], some: ['s','AH','m'], done: ['d','AH','n'], none: ['n','AH','n'],
    just: ['j','AH','s'], must: ['m','AH','s'], trust: ['t','AH','s'], touch: ['t','AH','ch'],
    much: ['m','AH','ch'], such: ['s','AH','ch'], up: ['','AH','p'], cup: ['k','AH','p'],
    not: ['n','AA','t'], got: ['g','AA','t'], hot: ['h','AA','t'], stop: ['s','AA','p'],
    top: ['t','AA','p'], drop: ['d','AA','p'], rock: ['r','AA','k'], clock: ['k','AA','k'],
    you: ['y','YUW',''], your: ['y','AO','r'], "you're": ['y','AO','r'], "don't": ['d','OW','t'],
    "can't": ['k','AE','t'], "won't": ['w','OW','t'], "i'm": ['','AY','m'], "i'll": ['','AY','l'],
    "it's": ['','IH','s'], "that's": ['th','AE','s'], "let's": ['l','EH','s'],
  };

  // 常見中文／廣東歌漢字簡易發音表（令中文歌詞都唱出唔同韻母同聲母，唔再淨係「呀」）
  const ZH_PHON = {
    我:['ng','AO',''], 你:['n','IY',''], 妳:['n','IY',''], 他:['t','AA',''], 她:['t','AA',''], 佢:['k','ER',''],
    的:['d','IH',''], 嘅:['g','EH',''], 在:['z','AY',''], 喺:['h','AY',''], 是:['sh','IY',''], 係:['h','AY',''],
    不:['b','AH','t'], 唔:['m','UH',''], 了:['l','OW',''], 咗:['z','AO',''], 人:['y','AH','n'], 心:['s','AH','m'],
    愛:['','AY',''], 夢:['m','UH','ng'], 天:['t','IY','n'], 地:['d','IY',''], 風:['f','UH','ng'], 雨:['y','UW',''],
    花:['f','AA',''], 月:['y','UW','t'], 星:['s','IH','ng'], 光:['g','AO','ng'], 海:['h','OY',''], 山:['sh','AA','n'],
    水:['sh','UW',''], 火:['f','AO',''], 雲:['w','AH','n'], 雪:['s','UW','t'], 夜:['y','EH',''], 日:['y','AH','t'],
    年:['n','IY','n'], 時:['sh','IY',''], 分:['f','AH','n'], 秒:['m','IY',''], 路:['l','OW',''], 家:['g','AA',''],
    情:['ch','IH','ng'], 意:['y','IY',''], 笑:['s','IY',''], 哭:['h','UH','k'], 淚:['l','ER',''], 痛:['t','UH','ng'],
    想:['s','AO','ng'], 念:['n','IY','m'], 記:['g','EY',''], 忘:['m','AO','ng'], 等:['d','AH','ng'], 待:['d','OY',''],
    走:['z','AW',''], 來:['l','OY',''], 去:['h','ER',''], 飛:['f','EY',''], 唱:['ch','AO','ng'], 歌:['g','AO',''],
    聲:['s','IH','ng'], 音:['y','AH','m'], 樂:['l','AO','k'], 曲:['k','UH','k'], 詞:['ch','IY',''], 詩:['sh','IY',''],
    美:['m','EY',''], 好:['h','OW',''], 真:['z','AH','n'], 善:['sh','IY','n'], 遠:['y','UW','n'], 近:['g','AH','n'],
    高:['g','OW',''], 低:['d','AY',''], 大:['d','AY',''], 小:['s','IY',''], 多:['d','AO',''], 少:['sh','IY',''],
    一:['y','AH','t'], 二:['y','IY',''], 三:['s','AA','m'], 四:['s','EY',''], 五:['ng','UH',''], 六:['l','UH','k'],
    七:['ch','AH','t'], 八:['b','AA','t'], 九:['g','AW',''], 十:['sh','AH','p'], 百:['b','AA','k'], 千:['ch','IY','n'],
    萬:['m','AA','n'], 無:['m','OW',''], 有:['y','AW',''], 會:['w','UW',''], 要:['y','IY',''], 可:['h','AO',''],
    以:['y','IY',''], 為:['w','AY',''], 因:['y','AH','n'], 所:['s','AO',''], 但:['d','AA','n'], 如:['y','UW',''],
    果:['g','AO',''], 若:['y','AO','k'], 只:['z','IY',''], 都:['d','OW',''], 也:['y','AA',''], 又:['y','AW',''],
    再:['z','OY',''], 見:['g','IY','n'], 說:['sh','UW','t'], 講:['g','AO','ng'], 聽:['t','IH','ng'], 看:['h','AO','n'],
    望:['m','AO','ng'], 牽:['h','IY','n'], 手:['sh','AW',''], 抱:['p','OW',''], 緊:['g','AH','n'], 暖:['n','UW','n'],
    冷:['l','AA','ng'], 春:['ch','AH','n'], 夏:['h','AA',''], 秋:['ch','AW',''], 冬:['d','UH','ng'], 學:['h','AO','k'],
    校:['h','AW',''], 同:['t','UH','ng'], 伴:['b','UW','n'], 友:['y','AW',''], 師:['sh','IY',''], 生:['s','AA','ng'],
    活:['w','UW','t'], 長:['ch','AO','ng'], 成:['s','IH','ng'], 功:['g','UH','ng'], 世:['s','AY',''], 界:['g','AY',''],
    永:['w','IH','ng'], 遠:['y','UW','n'], 希:['h','EY',''], 亮:['l','AO','ng'], 明:['m','IH','ng'], 白:['b','AA','k'],
    黑:['h','AH','k'], 紅:['h','UH','ng'], 藍:['l','AA','m'], 綠:['l','UH','k'], 金:['g','AH','m'], 銀:['ng','AH','n'],
    阿:['','AA',''], 嬤:['m','AA',''], 媽:['m','AA',''], 爸:['b','AA',''], 兒:['y','IY',''], 女:['n','ER',''],
    啦:['l','AA',''], 呀:['y','AA',''], 啊:['','AA',''], 哦:['','OW',''], 呢:['n','EH',''], 嗎:['m','AA',''],
  };

  // 將任何英文音節／中文字解析為 { onset, vowel, coda }
  function textToPhoneme(rawText, fallbackVowel = 'AA') {
    const raw = String(rawText || '').trim();
    if (!raw || raw === '_' || raw === '-') return { onset: '', vowel: fallbackVowel || 'AA', coda: '', isMelisma: true };

    // 1. 漢字處理（先查內建漢字表，再試 LyricStudio 粵拼，最後依 Unicode 穩定分佈）
    if (/[\u4e00-\u9fff]/.test(raw)) {
      const ch = raw.match(/[\u4e00-\u9fff]/)[0];
      if (ZH_PHON[ch]) {
        const [on, vw, cd] = ZH_PHON[ch];
        return { onset: on, vowel: vw, coda: cd, isMelisma: false };
      }
      // 嘗試透過字形 hash 給出自然且穩定嘅韻母（偏開闊 AA/AO/EH/OW/IY/UW）
      const zhPool = ['AA', 'AO', 'IY', 'UW', 'EH', 'OW', 'AY', 'AH'];
      const zhOns = ['l', 'm', 'n', 's', 'h', 'w', 'y', ''];
      const code = ch.charCodeAt(0);
      return { onset: zhOns[code % zhOns.length], vowel: zhPool[(code >> 3) % zhPool.length], coda: '', isMelisma: false };
    }

    // 2. 英文音節處理
    const clean = raw.toLowerCase().replace(/^[^a-z']+|[^a-z']+$/g, '');
    if (!clean) return { onset: '', vowel: fallbackVowel || 'AA', coda: '', isMelisma: true };
    if (EN_DICT[clean]) {
      const [on, vw, cd] = EN_DICT[clean];
      return { onset: on, vowel: vw, coda: cd, isMelisma: false };
    }

    // 規則式英文 G2P 後備（支援任意未收錄英文詞／音節）
    let s = clean.replace(/'/g, '');
    let onset = '';
    const onMatch = s.match(/^(str|spr|spl|thr|shr|sch|ch|sh|th|ph|wh|qu|kn|wr|bl|br|cl|cr|dr|fl|fr|gl|gr|pl|pr|sc|sk|sl|sm|sn|sp|st|sw|tr|tw|[bcdfghjklmnpqrstvwxyz])/);
    if (onMatch && onMatch[0].length < s.length) {
      const o0 = onMatch[0];
      s = s.slice(o0.length);
      if (o0 === 'ph') onset = 'f';
      else if (o0 === 'wh') onset = 'w';
      else if (o0 === 'qu') onset = 'k';
      else if (o0 === 'kn') onset = 'n';
      else if (o0 === 'wr') onset = 'r';
      else if (o0 === 'sch' || o0 === 'shr') onset = 'sh';
      else if (o0 === 'thr') onset = 'th';
      else if (o0.startsWith('ch') || o0.startsWith('sh') || o0.startsWith('th')) onset = o0.slice(0, 2);
      else if (o0[0] === 'c') onset = /^[eiy]/.test(s) ? 's' : 'k';
      else if (o0[0] === 'q') onset = 'k';
      else if (o0[0] === 'x') onset = 'z';
      else onset = o0[0];
    }

    let coda = '';
    const silentE = s.length >= 3 && s.endsWith('e') && !/[aeiouy]e$/.test(s);
    const workS = silentE ? s.slice(0, -1) : s;
    const cdMatch = workS.match(/(ng|nd|nt|st|sh|ch|th|ck|ld|lt|mp|nk|sk|sp|[bcdfghjklmnpqrstvwxz]+)$/);
    let vPart = workS;
    if (cdMatch && cdMatch[0].length < workS.length) {
      const c0 = cdMatch[0];
      vPart = workS.slice(0, -c0.length);
      if (c0.includes('ng')) coda = 'ng';
      else if (c0.endsWith('sh')) coda = 'sh';
      else if (c0.endsWith('ch')) coda = 'ch';
      else if (c0.endsWith('th')) coda = 'th';
      else if (c0.endsWith('ck')) coda = 'k';
      else if (c0.endsWith('s') || c0.endsWith('z')) coda = c0.slice(-1);
      else coda = c0[0];
    }

    let vowel = 'AH';
    if (/^(igh|ie|ye|uy)/.test(vPart) || (silentE && vPart === 'i')) vowel = 'AY';
    else if (/^(ee|ea|ei|ey)/.test(vPart) || (silentE && vPart === 'e')) vowel = 'IY';
    else if (/^(oo|ou|ew|ue|ui)/.test(vPart)) vowel = vPart.startsWith('ou') ? 'AW' : 'UW';
    else if (/^(ai|ay|eigh)/.test(vPart) || (silentE && vPart === 'a')) vowel = 'EY';
    else if (/^(oa|ow)/.test(vPart) || (silentE && vPart === 'o')) vowel = vPart === 'ow' && !coda ? 'OW' : (vPart === 'ow' ? 'AW' : 'OW');
    else if (/^(oi|oy)/.test(vPart)) vowel = 'OY';
    else if (/^(au|aw|al)/.test(vPart)) vowel = 'AO';
    else if (coda === 'r' && /^[eiu]/.test(vPart)) vowel = 'ER';
    else if (coda === 'r' && vPart === 'a') vowel = 'AA';
    else if (coda === 'r' && vPart === 'o') vowel = 'AO';
    else if (vPart.startsWith('a')) vowel = coda === 'l' ? 'AO' : 'AE';
    else if (vPart.startsWith('e')) vowel = 'EH';
    else if (vPart.startsWith('i')) vowel = 'IH';
    else if (vPart.startsWith('o')) vowel = 'AA';
    else if (vPart.startsWith('u')) vowel = silentE ? 'YUW' : 'AH';
    else if (vPart.startsWith('y')) vowel = 'IY';

    return { onset, vowel, coda, isMelisma: false };
  }

  /* ==================== 狀態與持久化 ==================== */
  const state = {
    enabled: false,
    voice: 'choir',
    volDb: 2.0,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (saved) {
      if (typeof saved.enabled === 'boolean') state.enabled = saved.enabled;
      if (saved.voice && VOICE_PRESETS[saved.voice]) state.voice = saved.voice;
      if (isFinite(+saved.volDb)) state.volDb = clamp(+saved.volDb, -12, 9);
    }
  } catch (e) {}
  function savePref() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }

  /* ==================== Web Audio 聲門波與雜訊快取 ==================== */
  const waveCache = new WeakMap();
  const noiseCache = new WeakMap();
  const activeStops = new Set();

  function getGlottalWave(ctx) {
    if (waveCache.has(ctx)) return waveCache.get(ctx);
    // Rosenberg / LF 風格聲門脈衝波：基頻飽滿、諧波自然平滑衰減，唔會刺耳
    const N = 40;
    const real = new Float32Array(N);
    const imag = new Float32Array(N);
    for (let k = 1; k < N; k++) {
      // 平滑 -10dB/oct 衰減＋輕微奇偶諧波溫暖比例
      const amp = Math.pow(k, -1.18) * (k === 1 ? 1.0 : (k === 2 ? 0.92 : 0.85));
      imag[k] = -amp;
    }
    const w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    waveCache.set(ctx, w);
    return w;
  }

  function getNoiseBuffer(ctx) {
    if (noiseCache.has(ctx)) return noiseCache.get(ctx);
    const sr = ctx.sampleRate || 44100;
    const len = Math.floor(sr * 1.2);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    // 輕微粉紅化（soft white/pink）雜訊，擦音同氣息更柔和似真人
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99 * b0 + w * 0.055;
      b1 = 0.96 * b1 + w * 0.095;
      b2 = 0.85 * b2 + w * 0.25;
      d[i] = clamp(b0 + b1 + b2 + w * 0.35, -1, 1);
    }
    noiseCache.set(ctx, buf);
    return buf;
  }

  function getRawCtx() {
    if (typeof Tone === 'undefined' || !Tone.context) return null;
    return Tone.context.rawContext || Tone.context._context || (Tone.getContext && Tone.getContext().rawContext) || null;
  }

  function getLiveDestination() {
    // 若 DemoMixer 就緒，接入其 vocal 通道（自動享有空間混響與母帶潤色）；否則直連 Tone destination
    if (window.DemoMixer && typeof DemoMixer.getChannelInput === 'function') {
      const ch = DemoMixer.getChannelInput('vocal');
      if (ch) return ch.input || ch._gainNode || ch;
    }
    if (typeof Tone !== 'undefined' && Tone.getDestination) {
      const dst = Tone.getDestination();
      return dst.input || dst._gainNode || dst;
    }
    const ctx = getRawCtx();
    return ctx ? ctx.destination : null;
  }

  /* ==================== 核心：合成單粒「唱出歌詞」嘅音符 ==================== */
  function triggerNote(midi, durSec, time, vel = 0.8, syllable = '', prevVowel = 'AA', opts = {}) {
    const ctx = opts.ctx || getRawCtx();
    const dest = opts.dest || getLiveDestination();
    if (!ctx || !dest) return null;

    const preset = VOICE_PRESETS[state.voice] || VOICE_PRESETS.choir;
    const ph = textToPhoneme(syllable, prevVowel || 'AA');
    const vw = VOWELS[ph.vowel] || VOWELS.AA;
    const onC = ph.onset ? CONSONANTS[ph.onset] : null;
    const cdC = (!opts.harmony && ph.coda) ? CONSONANTS[ph.coda] : null;

    const t0 = Math.max(ctx.currentTime, isFinite(time) ? time : ctx.currentTime);
    const dur = clamp(isFinite(durSec) ? durSec : 0.35, 0.07, 8.0);
    const hz = midiToHz(midi);
    const dbGain = Math.pow(10, (state.volDb || 0) / 20);
    const masterAmp = clamp((vel || 0.8) * 0.42 * dbGain * (opts.gainMult || 1.0), 0.02, 0.95);

    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(masterAmp, t0);
    try { outGain.connect(dest); } catch (e) {
      try { Tone.connect(outGain, dest); } catch (_) { return null; }
    }

    const cleanupNodes = [outGain];
    const stopFns = [];

    // 1. 起音無聲擦音 / 爆破音 / 氣音（只在主旋律第一音觸發，避免和弦多音疊擦音）
    let vowelDelay = 0;
    if (!opts.harmony && !ph.isMelisma && onC && (onC.kind === 'fric' || onC.kind === 'plos' || onC.kind === 'asp')) {
      const cDur = Math.min(onC.dur, dur * 0.28);
      const cStart = Math.max(ctx.currentTime, t0 - cDur * 0.65);
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = getNoiseBuffer(ctx);
      const nFlt = ctx.createBiquadFilter();
      nFlt.type = onC.kind === 'asp' ? 'bandpass' : (onC.freq >= 4500 ? 'highpass' : 'bandpass');
      nFlt.frequency.setValueAtTime(onC.freq, cStart);
      nFlt.Q.setValueAtTime(onC.q || 1.8, cStart);
      const nEnv = ctx.createGain();
      nEnv.gain.setValueAtTime(0.0001, cStart);
      nEnv.gain.linearRampToValueAtTime(onC.gain * 0.85, cStart + cDur * 0.28);
      nEnv.gain.exponentialRampToValueAtTime(0.0001, cStart + cDur);
      nSrc.connect(nFlt); nFlt.connect(nEnv); nEnv.connect(outGain);
      nSrc.start(cStart, Math.random() * 0.4);
      nSrc.stop(cStart + cDur + 0.015);
      cleanupNodes.push(nSrc, nFlt, nEnv);
      stopFns.push(() => { try { nSrc.stop(); } catch (e) {} });
      vowelDelay = Math.min(cDur * 0.35, 0.022);
    }

    // 2. 聲門主震盪源（帶自然音高微滑入＋柔和延遲揉弦）
    const vStart = t0 + vowelDelay;
    const vDur = Math.max(0.05, dur - vowelDelay);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(getGlottalWave(ctx));
    // 輕微人聲自然起音（低 ~18 cents 迅速滑上正音，更似真人張口）
    osc.frequency.setValueAtTime(hz * (ph.isMelisma ? 0.996 : 0.989), vStart);
    osc.frequency.exponentialRampToValueAtTime(hz, vStart + Math.min(0.038, vDur * 0.25));

    // 自然揉弦 LFO（長音 > 0.28 秒先漸入）
    let vibOsc = null, vibGain = null;
    if (vDur >= 0.26) {
      vibOsc = ctx.createOscillator();
      vibGain = ctx.createGain();
      vibOsc.type = 'sine';
      vibOsc.frequency.setValueAtTime(preset.vibHz, vStart);
      const vibHzDepth = hz * (Math.pow(2, preset.vibCents / 1200) - 1);
      vibGain.gain.setValueAtTime(0.0001, vStart);
      vibGain.gain.setValueAtTime(0.0001, vStart + Math.min(0.20, vDur * 0.35));
      vibGain.gain.linearRampToValueAtTime(vibHzDepth, vStart + Math.min(0.42, vDur * 0.65));
      vibOsc.connect(vibGain);
      vibGain.connect(osc.frequency);
      vibOsc.start(vStart);
      vibOsc.stop(vStart + vDur + 0.09);
      cleanupNodes.push(vibOsc, vibGain);
      stopFns.push(() => { try { vibOsc.stop(); } catch (e) {} });
    }

    // 主聲道源匯流（聲門波＋少量柔和氣息雜訊）
    const sourceBus = ctx.createGain();
    const atk = Math.min(0.028, vDur * 0.20);
    const rel = Math.min(0.065, Math.max(0.028, vDur * 0.18));
    sourceBus.gain.setValueAtTime(0.0001, vStart);
    sourceBus.gain.linearRampToValueAtTime(1.0, vStart + atk);
    sourceBus.gain.setValueAtTime(0.92, vStart + Math.max(atk, vDur - rel));
    sourceBus.gain.exponentialRampToValueAtTime(0.0001, vStart + vDur + 0.055);
    osc.connect(sourceBus);

    // 輕微人聲氣息層（令高音同長音唔似機械蜂鳴）
    const brSrc = ctx.createBufferSource();
    brSrc.buffer = getNoiseBuffer(ctx);
    brSrc.loop = true;
    const brGain = ctx.createGain();
    brGain.gain.setValueAtTime(preset.breath, vStart);
    brSrc.connect(brGain);
    brGain.connect(sourceBus);
    brSrc.start(vStart, Math.random() * 0.5);
    brSrc.stop(vStart + vDur + 0.08);
    cleanupNodes.push(osc, sourceBus, brSrc, brGain);
    stopFns.push(() => { try { osc.stop(); } catch (e) {} try { brSrc.stop(); } catch (e) {} });

    // 3. 四路並聯聲道共振峰濾波器（F1, F2, F3, F4）
    const sc = preset.scale;
    const qs = [6.5, 9.5, 13.0, 15.0];
    const nasOrLiq = (!opts.harmony && !ph.isMelisma && onC && (onC.kind === 'nas' || onC.kind === 'liq')) ? onC : null;
    const glideDur = nasOrLiq ? Math.min(nasOrLiq.dur, vDur * 0.30) : (onC && onC.f2 ? Math.min(0.036, vDur * 0.18) : 0);

    for (let i = 0; i < 4; i++) {
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass';
      const targetF = clamp(vw.f[i] * sc, 180, 4800);
      const startF = (nasOrLiq && i < 3)
        ? clamp(nasOrLiq.f[i] * sc, 180, 4600)
        : (i === 1 && onC && onC.f2 ? clamp(onC.f2 * sc, 300, 3600) : targetF);

      flt.Q.setValueAtTime(qs[i], vStart);
      if (glideDur > 0.005 && Math.abs(startF - targetF) > 15) {
        flt.frequency.setValueAtTime(startF, vStart);
        flt.frequency.exponentialRampToValueAtTime(targetF, vStart + glideDur);
      } else {
        flt.frequency.setValueAtTime(targetF, vStart);
      }

      // 雙母音（如 kind / guide / shape / now / grow / you）平滑滑向第二母音共振峰
      if (vw.end && i < 4 && vDur >= 0.14) {
        const endF = clamp(vw.end[i] * sc, 180, 4800);
        const holdT = vStart + Math.max(glideDur + 0.02, vDur * 0.42);
        const endT = vStart + vDur * 0.90;
        if (endT > holdT + 0.02) {
          flt.frequency.setValueAtTime(targetF, holdT);
          flt.frequency.exponentialRampToValueAtTime(endF, endT);
        }
      }

      const fg = ctx.createGain();
      const bBoost = i >= 2 ? preset.bright : 1.0;
      // 高音區（>C5）自動略柔化 F3/F4 避免尖刺
      const hiSoft = (midi > 74 && i >= 2) ? 0.78 : 1.0;
      fg.gain.setValueAtTime((vw.g[i] || 0.15) * bBoost * hiSoft * 1.85, vStart);

      sourceBus.connect(flt);
      flt.connect(fg);
      fg.connect(outGain);
      cleanupNodes.push(flt, fg);
    }

    // 4. 尾音收口子音（只在夠長音符 >= 0.24 秒尾端輕點，令 smart / heart / us / learn 咬字更分明）
    if (cdC && vDur >= 0.24) {
      const cEnd = vStart + vDur - 0.01;
      if (cdC.kind === 'fric' || cdC.kind === 'plos') {
        const cDur = Math.min(cdC.dur * 0.85, 0.045);
        const c0 = Math.max(vStart + 0.06, cEnd - cDur);
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = getNoiseBuffer(ctx);
        const cFlt = ctx.createBiquadFilter();
        cFlt.type = cdC.freq >= 4500 ? 'highpass' : 'bandpass';
        cFlt.frequency.setValueAtTime(cdC.freq, c0);
        cFlt.Q.setValueAtTime(cdC.q || 2.0, c0);
        const cEnv = ctx.createGain();
        cEnv.gain.setValueAtTime(0.0001, c0);
        cEnv.gain.linearRampToValueAtTime(cdC.gain * 0.52, c0 + cDur * 0.35);
        cEnv.gain.exponentialRampToValueAtTime(0.0001, c0 + cDur);
        cSrc.connect(cFlt); cFlt.connect(cEnv); cEnv.connect(outGain);
        cSrc.start(c0, Math.random() * 0.4);
        cSrc.stop(c0 + cDur + 0.015);
        cleanupNodes.push(cSrc, cFlt, cEnv);
        stopFns.push(() => { try { cSrc.stop(); } catch (e) {} });
      }
    }

    osc.start(vStart);
    osc.stop(vStart + vDur + 0.09);

    // 追蹤活躍節點（只於即時播放追蹤，離線渲染唔使）
    if (!opts.ctx) {
      const token = {
        stop() {
          try {
            const now = ctx.currentTime;
            outGain.gain.cancelScheduledValues(now);
            outGain.gain.setTargetAtTime(0.0001, now, 0.015);
          } catch (e) {}
          setTimeout(() => {
            stopFns.forEach(fn => fn());
            cleanupNodes.forEach(nd => { try { nd.disconnect(); } catch (e) {} });
          }, 55);
          activeStops.delete(token);
        }
      };
      activeStops.add(token);
      osc.onended = () => {
        activeStops.delete(token);
        cleanupNodes.forEach(nd => { try { nd.disconnect(); } catch (e) {} });
      };
    }

    return ph.vowel;
  }

  function releaseAll() {
    for (const tok of [...activeStops]) tok.stop();
    activeStops.clear();
  }

  /* ==================== 偵測歌詞聲部與歌曲狀態 ==================== */
  function countLyricsInNotes(notes) {
    let c = 0;
    for (const n of (notes || [])) {
      if (n.ly && n.ly.some(x => x && String(x).trim() && String(x).trim() !== '_')) c++;
    }
    return c;
  }

  function getLyricTargetInfo(arr) {
    if (!arr) return { kind: 'none', count: 0 };
    const parts = arr.parts || [];
    // 優先搵帶有歌詞嘅非鼓分部（例如校歌嘅 P0 Voice）
    let bestIdx = -1, bestCnt = 0;
    parts.forEach((p, i) => {
      if (p.drum) return;
      const c = countLyricsInNotes(p.notes);
      if (c > bestCnt) { bestCnt = c; bestIdx = i; }
    });
    if (bestIdx >= 0) return { kind: 'part', partIndex: bestIdx, key: 'P' + bestIdx, label: parts[bestIdx].label || '人聲', count: bestCnt };
    // 次選：鋼琴右手帶歌詞
    const rhCnt = countLyricsInNotes(arr.rh);
    if (rhCnt > 0) return { kind: 'rh', key: 'RH', label: '鋼琴右手旋律', count: rhCnt };
    // 再次選：雖未填詞但明確標為 Voice/人聲嘅分部
    const vIdx = parts.findIndex(p => !p.drum && (p.notes || []).length && /voice|vocal|人聲|主唱|旋律/i.test(p.label || p.name || ''));
    if (vIdx >= 0) return { kind: 'part', partIndex: vIdx, key: 'P' + vIdx, label: parts[vIdx].label || '人聲', count: 0 };
    return { kind: 'none', count: 0 };
  }

  function isPartSung(partIndex, arr) {
    if (!state.enabled) return false;
    if (window.DemoMixer && typeof DemoMixer.hasActiveVocalTrack === 'function' && DemoMixer.hasActiveVocalTrack()) return false;
    const info = getLyricTargetInfo(arr);
    return info.kind === 'part' && info.partIndex === partIndex;
  }

  function isRhSung(arr) {
    if (!state.enabled) return false;
    if (window.DemoMixer && typeof DemoMixer.hasActiveVocalTrack === 'function' && DemoMixer.hasActiveVocalTrack()) return false;
    const info = getLyricTargetInfo(arr);
    return info.kind === 'rh';
  }

  // 快速試聽 3 粒音示範句（即時試童聲 / 女聲 / 男聲）
  async function previewDemo() {
    try {
      if (typeof AudioUnlock !== 'undefined') AudioUnlock.kick();
      if (typeof Tone !== 'undefined' && Tone.start) await Tone.start();
    } catch (e) {}
    releaseAll();
    const ctx = getRawCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.04;
    const demo = [
      { m: 69, d: 0.30, w: 'We' },
      { m: 70, d: 0.30, w: 'are' },
      { m: 72, d: 0.68, w: 'smart' },
    ];
    let cur = t0;
    for (const x of demo) {
      triggerNote(x.m, x.d, cur, 0.88, x.w, 'AA');
      cur += x.d + 0.03;
    }
  }

  /* ==================== 底欄按鈕與快速彈窗 UI ==================== */
  function syncButtonUI() {
    const btn = document.getElementById('btnVocalSing');
    if (!btn) return;
    const arr = (typeof S !== 'undefined') ? S.arr : null;
    const info = getLyricTargetInfo(arr);
    const hasAiAudio = !!(window.DemoMixer && typeof DemoMixer.hasActiveVocalTrack === 'function' && DemoMixer.hasActiveVocalTrack());

    if (hasAiAudio) {
      btn.innerHTML = '🎤<span class="mtxt"> AI歌聲：開</span>';
      btn.style.background = 'rgba(16,185,129,.35)';
      btn.style.borderColor = 'rgba(167,243,208,.75)';
      btn.style.color = '#ecfdf5';
      btn.style.fontWeight = '700';
    } else if (state.enabled) {
      btn.innerHTML = '🗣️<span class="mtxt"> 歌詞唱：開</span>';
      btn.style.background = 'rgba(56,189,248,.34)';
      btn.style.borderColor = 'rgba(186,230,253,.75)';
      btn.style.color = '#f0f9ff';
      btn.style.fontWeight = '700';
    } else {
      btn.innerHTML = info.count > 0 ? '🗣️<span class="mtxt"> 歌詞唱</span>' : '🗣️<span class="mtxt"> 人聲唱</span>';
      btn.style.background = 'rgba(0,0,0,.2)';
      btn.style.borderColor = info.count > 0 ? 'rgba(186,230,253,.45)' : 'transparent';
      btn.style.color = '#e6fff7';
      btn.style.fontWeight = '';
    }
  }

  function applyToggle(on) {
    state.enabled = !!on;
    savePref();
    if (!state.enabled) releaseAll();
    syncButtonUI();
    if (typeof S !== 'undefined' && S.arr) {
      const was = S.playing;
      if (was && typeof pause === 'function') pause();
      if (typeof buildPart === 'function') buildPart();
      if (was && typeof play === 'function') play();
    }
  }

  function drawPop() {
    const box = document.getElementById('vocalPop');
    if (!box) return;
    const arr = (typeof S !== 'undefined') ? S.arr : null;
    const info = getLyricTargetInfo(arr);
    const hasAiAudio = !!(window.DemoMixer && typeof DemoMixer.hasActiveVocalTrack === 'function' && DemoMixer.hasActiveVocalTrack());
    const escH = s => String(s || '').replace(/[<&"]/g, c => ({ '<': '&lt;', '&': '&amp;', '"': '&quot;' }[c]));

    const statusLine = hasAiAudio
      ? '<div style="font-size:12px;color:#059669;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:5px 7px;margin:6px 0">🎤 <b>已掛載匯入真人／AI 歌聲檔</b>，按 ▶ 播放即同步伴唱！</div>'
      : (info.count > 0
        ? `<div style="font-size:12px;color:#0369a1;background:#f0f9ff;border:1px solid #bae6fd;border-radius:6px;padding:5px 7px;margin:6px 0">已偵測到 <b>${escH(info.label)}</b>（${info.count} 粒歌詞音節）</div>`
        : '<div style="font-size:12px;color:#64748b;margin:6px 0">目前樂譜未見歌詞，開啟後仍可以人聲母音領唱；或先貼上歌詞。</div>');

    const optsHtml = Object.entries(VOICE_PRESETS)
      .map(([k, v]) => `<option value="${k}" ${state.voice === k ? 'selected' : ''}>${v.label}</option>`)
      .join('');

    box.innerHTML = `
      <b>🗣️ 人聲歌詞唱出來（v99 雙引擎）</b>
      ${statusLine}
      <div style="border-top:1px solid #e2e8f0;padding-top:6px;margin-top:6px">
        <div style="font-size:11.5px;font-weight:700;color:#334155;margin-bottom:4px">方案 1｜純網頁離線即唱（電子共振峰人聲）</div>
        <div class="mrow">
          <label style="cursor:pointer;font-weight:600"><input type="checkbox" id="vsEnableChk" ${state.enabled ? 'checked' : ''}> 啟用網頁即時唱出歌詞</label>
          <button type="button" class="mini" id="vsPreviewBtn" title="試聽 3 粒音示範效果">🔊 試聽</button>
        </div>
        <div class="mrow">
          <span style="font-size:12px">聲線</span>
          <select id="vsVoiceSel" style="flex:1;padding:3px 5px;border:1px solid #cbd5e1;border-radius:5px;font-size:12px">${optsHtml}</select>
        </div>
        <div class="mrow">
          <span style="font-size:12px">音量</span>
          <input type="range" id="vsVolRng" min="-9" max="8" step="0.5" value="${state.volDb}" style="flex:1">
          <span id="vsVolVal" style="font-size:11.5px;min-width:40px;text-align:right">${state.volDb >= 0 ? '+' : ''}${state.volDb.toFixed(1)}dB</span>
        </div>
      </div>
      <div style="border-top:1px solid #e2e8f0;padding-top:7px;margin-top:8px">
        <div style="font-size:11.5px;font-weight:700;color:#334155;margin-bottom:5px">方案 2｜OpenUtau / SynthV 真人級 AI 歌聲</div>
        <div class="mrow" style="flex-wrap:wrap;gap:5px">
          <button type="button" class="mini" id="vsExpSynthV" style="flex:1;font-weight:600" title="匯出單軌乾淨人聲歌詞 MusicXML，直接拖入免費 OpenUtau 或 Synthesizer V 生成真人感歌聲">⬇ 匯出給 OpenUtau/SynthV</button>
        </div>
        <div class="mrow" style="margin-top:5px">
          <button type="button" class="mini" id="vsImpAudio" style="flex:1;background:#ecfdf5;border-color:#6ee7b7;color:#065f46;font-weight:600" title="將 OpenUtau / SynthV 輸出嘅 WAV/MP3 人聲檔匯入，同步跟住份譜紅線播">📂 匯入 AI 歌聲 / 混音台…</button>
        </div>
      </div>
      <div class="mrow" style="justify-content:flex-end;margin-top:8px">
        <button type="button" class="mini" id="vsClosePop">✓ 完成</button>
      </div>
    `;

    const chk = document.getElementById('vsEnableChk');
    if (chk) chk.onchange = () => { applyToggle(chk.checked); drawPop(); };
    const pv = document.getElementById('vsPreviewBtn');
    if (pv) pv.onclick = () => previewDemo();
    const sel = document.getElementById('vsVoiceSel');
    if (sel) sel.onchange = () => { state.voice = sel.value; savePref(); previewDemo(); };
    const rng = document.getElementById('vsVolRng');
    if (rng) rng.oninput = () => {
      state.volDb = clamp(+rng.value || 0, -12, 9);
      const vv = document.getElementById('vsVolVal');
      if (vv) vv.textContent = `${state.volDb >= 0 ? '+' : ''}${state.volDb.toFixed(1)}dB`;
      savePref();
    };
    const expBtn = document.getElementById('vsExpSynthV');
    if (expBtn) expBtn.onclick = () => {
      box.hidden = true;
      if (window.DemoMixer && typeof DemoMixer.exportSynthVOnly === 'function') DemoMixer.exportSynthVOnly();
      else if (window.DemoMixer) DemoMixer.open('daw');
    };
    const impBtn = document.getElementById('vsImpAudio');
    if (impBtn) impBtn.onclick = () => {
      box.hidden = true;
      if (window.DemoMixer) DemoMixer.open('vocal');
    };
    const cls = document.getElementById('vsClosePop');
    if (cls) cls.onclick = () => { box.hidden = true; };
  }

  function openPopover() {
    const box = document.getElementById('vocalPop');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    const mp = document.getElementById('mutePop');
    if (mp) mp.hidden = true;
    drawPop();
    box.hidden = false;
  }

  function initUI() {
    const btn = document.getElementById('btnVocalSing');
    const box = document.getElementById('vocalPop');
    if (!btn || !box) return;
    btn.onclick = e => { e.stopPropagation(); openPopover(); };
    document.addEventListener('click', e => {
      if (!box.hidden && !box.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
        box.hidden = true;
      }
    });
    syncButtonUI();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI);
  else setTimeout(initUI, 0);

  return {
    isEnabled: () => state.enabled,
    setEnabled: applyToggle,
    getVoice: () => state.voice,
    setVoice: v => { if (VOICE_PRESETS[v]) { state.voice = v; savePref(); } },
    getVolume: () => state.volDb,
    setVolume: db => { state.volDb = clamp(+db || 0, -12, 9); savePref(); },
    textToPhoneme,
    getLyricTargetInfo,
    isPartSung,
    isRhSung,
    triggerNote,
    releaseAll,
    previewDemo,
    openPopover,
    syncButtonUI,
    onScoreLoaded: () => { releaseAll(); syncButtonUI(); },
  };
})();
