/* ==================== v27 AI 鋼琴陪練核心 (js/practice.js) ====================
   支援：
   1. 逐音跟練 (Wait Mode) & 跟拍陪練 (Tempo Mode, 0.25x–1.25x + 預備拍)
   2. 分手練習：合手 / 只練右手（左手自動播）/ 只練左手（右手自動播）
   3. A-B 分段循環（輸入框或譜上直接點選）+ 自動遞增速 (+5%)
   4. 三大輸入源：Web MIDI 電鋼琴 / 電腦鍵盤＋螢幕琴鍵 / 真鋼琴咪高峰收音 (FFT 多音偵測)
   5. 實時五線譜錯音標紅・對音標綠・薄弱小節統計與「一鍵重練薄弱小節」
   ================================================================================ */
window.Practice = (() => {
  const SPEED_OPTS = [0.25, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15, 1.2, 1.25];
  const EPS = 1e-4;

  const st = {
    active: false,        // 陪練面板開啟中
    running: false,       // 正在跟練中
    mode: 'wait',         // 'wait' | 'tempo'
    waitFlow: 'smart',    // 'smart'（智能容錯跟進） | 'flow'（順流不停頓） | 'strict'（嚴格死等）
    strictGrace: (()=>{ try{ return localStorage.getItem('os.prStrictGrace')==='1'; }catch(e){ return false; } })(), // v70：預設寬鬆裝飾音（彈裝飾音變綠唔計錯，跳過直彈正音亦過關）；剔選則為考級嚴格模式
    hand: 'both',         // 'both' | 'rh' | 'lh'
    speed: 1.0,
    countIn: true,
    autoPure: (()=>{ try{ const v=localStorage.getItem('os.prAutoPure'); return v===null?true:v==='1'; }catch(e){ return true; } })(),
    _pureByStart: false,        // 跟拍模式預備拍 1 小節
    guideSound: false,    // 跟拍模式是否細聲保留引導音
    loopOn: false,
    loopA: 1,             // 1-indexed bar
    loopB: 4,             // 1-indexed bar
    pickABStep: 0,        // 0 = off, 1 = waiting A, 2 = waiting B
    autoSpeed: false,     // 每次達標循環自動 +5%
    // v61 三合一智能分段循環練法（自主浮動快控 / 智能副駕駛建議 / 自動組塊闖關）
    chunkCtrl: (()=>{ try{ const v=localStorage.getItem('os.prChunkCtrl'); return ['copilot','manual','ladder'].includes(v)?v:'copilot'; }catch(e){ return 'copilot'; } })(),
    chunkSize: (()=>{ try{ const v=localStorage.getItem('os.prChunkSize'); return ['auto','2','4','8'].includes(v)?v:'4'; }catch(e){ return '4'; } })(),
    seamNote: (()=>{ try{ const v=localStorage.getItem('os.prSeamNote'); return v===null?true:v==='1'; }catch(e){ return true; } })(),
    midiQuickCtrl: (()=>{ try{ const v=localStorage.getItem('os.prMidiQuick'); return v===null?true:v==='1'; }catch(e){ return true; } })(),
    ladder: { stages: [], stageIdx: 0, streak: 0, mastered: false },
    copilot: { curChunkIdx: -1, chunkErr: 0, chunkStall: 0, stepEnteredAt: 0, pending: null, pendingStepsLeft: 0, dismissTimer: null },
    autoReport: true,     // 完成一段／全曲後自動彈出五維評測報告
    kbInput: true,        // 電腦鍵盤彈奏開關
    midiSound: (typeof window !== 'undefined' && window.MidiSoundPref) ? window.MidiSoundPref.midiEcho : false, // v75 同步全域永久設定（預設關，防電鋼琴疊聲）
    octTolerant: false,   // 八度寬容（真琴咪高峰收音建議開）
    micOn: false,
    micSens: (window.MicHelper && MicHelper.isMobile()) ? 68 : 55,
    micChain: null,
    micNoiseTracker: null,
    micTargetHold: new Uint8Array(128),
    micTargetPrevE: new Float32Array(128),
    micLastWrongAt: 0,
    micChordOnsetAt: 0,
    micChordStepId: -1,
    mcal: { open: false, running: false, mode: 'scale', phase: 'idle', raf: 0, handle: null, chain: null, analyser: null, freqBuf: null, timeBuf: null, startedAt: 0, quietRmsList: [], quietNoteBuckets: [], noiseRms: 0.001, noiseNoteDb: [], noteIdx: 0, noteHold: 0, noteSamples: [], captured: [], waitQuietUntil: 0 },          // 15..95（越高越靈敏）

    // 樂譜目標結構
    steps: [],            // Wait mode steps: [{q, bar, targets:[{id,pitch,hand,q,e}], accomp:[{pitch,q,e,vel}]}]
    tempoNotes: [],       // Tempo mode notes: [{id, pitch, hand, q, e, bar, status, dtMs}]
    allAccomp: [],        // 伴奏手嘅全部音（Wait mode 喺每步間觸發用）
    stepIdx: 0,           // Wait mode 目前步數
    hitInStep: new Set(), // Wait mode 目前步已彈啱嘅 pitch
    hitGraceInStep: new Set(), // v70：目前步已命中嘅裝飾音 pitch
    lastGraceHitAt: 0,    // v70：防裝飾音尾音或重複觸發誤判
    stepHadErr: false,    // Wait mode 目前步曾彈錯過
    stepWrongCount: 0,    // 目前步連續彈錯次數
    lookaheadTrail: [],   // 最近彈奏音高軌跡（供智能容錯自動追譜）
    lastStepAdvanceAt: 0, // 防止前一步尾音誤判成下一步錯音
    prevStepPitches: new Set(),
    waitDisplayQ: null,   // Wait mode 畫面停留位置（拍）
    accompTimers: [],     // Wait mode 中途伴奏排程

    // 鍵盤與視覺標記
    activeKeys: new Map(),
    heldKeys: new Set(),  // v85：精準追蹤物理按住中嘅琴鍵，鬆開手即可自動續講被中斷嘅老師說話 // pitch -> {color, until}
    heldKbCodes: new Set(),
    heldMidi: new Set(),
    noteMarks: new Map(),  // noteId -> 'wait'|'ok'|'err'|'fixed'|'timing'
    svgByNoteId: new Map(),// noteId -> [svgElem,...]
    svgByBar: new Map(),   // bar (0-indexed) -> [svgElem,...]
    barErrors: new Map(),  // bar (0-indexed) -> error count (cumulative in session)
    passHit: 0,
    passTotal: 0,
    passWrong: 0,
    stats: { hit: 0, wrong: 0, miss: 0, streak: 0, maxStreak: 0, loops: 0 },
    eventLog: [],          // 整節陪練詳細演奏紀錄
    passEvents: [],        // 今次輪次（單段或全曲）演奏紀錄（供 v28/v38 報告）
    activeHitEvents: new Map(), // pitch -> 最近命中事件（供 NoteOff 計算實際保持時值 heldMs）
    pedalEvents: [],       // 整節 MIDI CC64 延音踏板紀錄
    passPedalEvents: [],   // 今次輪次 MIDI CC64 延音踏板紀錄
    pedalDown: false,
    passStartAt: 0,
    passSkips: 0,
    lastPassSnapshot: null,
    oneTakeExam: null,     // v42 模擬考場一 Take 過狀態：{ goalMode:'abrsm'|'comp', autoPdf:true }

    // 預備拍狀態
    countingIn: false,
    inTransition: false,
    startGuard: null,
    lastOverrun: null,
    lastAnyKeyDownAt: 0,
    demoPreview: false,
    _demoPrevMute: null,
    latencyOffsetMs: (() => { try { const v = parseInt(localStorage.getItem('os.tempoLatencyMs.v86') || '0', 10); return isFinite(v) ? Math.max(-150, Math.min(450, v)) : 0; } catch (e) { return 0; } })(),
    latencyCalibrated: (() => { try { return localStorage.getItem('os.tempoLatencyCalibrated.v86') === '1'; } catch (e) { return false; } })(),
    cal: { open: false, running: false, B: 4, bpm: 84, spq: 0.71, totalBeats: 16, samples: [], tappedBeats: new Set(), loop: null, clickSynth: null, prevBpm: 90, prevTicks: 0, prevDestMute: null },
    countInTimers: [],
    countInSynth: null,

    // MIDI
    midiAcc: null,
    midiInputs: [],
    midiBound: new WeakSet(),

    // 真鋼琴咪高峰收音引擎
    micStream: null,
    micCtx: null,
    micAnalyser: null,
    micRaf: 0,
    micFreqBuf: null,
    micTimeBuf: null,
    micPrevEnergy: new Float32Array(128),
    micHoldFrames: new Uint8Array(128),
    micCooldown: new Float64Array(128),
    micDetected: [],
    micRms: 0
  };

  let countInEl = null;
  let uiBuilt = false;
  let lastScoreSig = '';

  const $p = id => document.getElementById(id);
  const esc = s => String(s || '').replace(/[<&"]/g, c => ({ '<': '&lt;', '&': '&amp;', '"': '&quot;' }[c]));
  const noteName = p => (typeof Core !== 'undefined' && S.arr) ? Core.noteLabel(p, S.arr.key.fifths) : ('MIDI ' + p);
  const effQ = q => (typeof window.swingQ === 'function') ? window.swingQ(q) : q;
  const activeSwing = () => (S && S.arr && S.arr.swing && !(S.arr.meter && S.arr.meter.beatType === 8)) ? S.arr.swing : 0;

  /* ==================== 1. 建立 UI ==================== */
  function buildUI() {
    if (uiBuilt) return;
    const host = $p('practiceBar');
    if (!host) return;
    uiBuilt = true;

    const spdOptions = SPEED_OPTS.map(v => `<option value="${v}" ${v === 1 ? 'selected' : ''}>${Math.round(v * 100)}%</option>`).join('');

    host.innerHTML = `
      <div class="pr-onetake-banner" id="prOneTakeBanner" hidden>
        <span id="prOneTakeTxt">🎭 模擬考場「一 Take 過」驗收進行中 · 嚴格原速 100% · 不設逐音等待與重彈提示 · 完場直接出正式評分紙 PDF</span>
        <button type="button" class="pr-btn danger" id="prOneTakeAbortBtn">✕ 結束考場模擬</button>
      </div>
      <div class="pr-row">
        <div class="pr-grp">
          <button type="button" class="pr-btn primary" id="prStart" title="開始 / 暫停陪練（快捷鍵 Space）">▶ 開始陪練</button>
          <button type="button" class="pr-btn" id="prRestart" title="由起點（或 A 小節）重頭練（快捷鍵 R）">↺ 重頭練</button>
        </div>
        <div class="pr-grp">
          <label title="逐音跟練：彈啱晒目前嘅音先跳去下一粒；跟拍陪練：跟住節拍器同速度實時比對">模式
            <select id="prMode">
              <option value="wait">逐音跟練（Wait Mode）</option>
              <option value="tempo">跟拍陪練（Tempo Mode）</option>
            </select>
          </label>
          <label title="分手練：另一隻手會自動幫你伴奏">練邊隻手
            <select id="prHand">
              <option value="both">合手練習</option>
              <option value="rh">只練右手（左手自動播）</option>
              <option value="lh">只練左手（右手自動播）</option>
            </select>
          </label>
          <label title="慢練速度（0.25x 至 1.25x）">速度
            <select id="prSpeed">${spdOptions}</select>
          </label>
          <label id="prCountInWrap" title="跟拍開始前先打 1 小節預備拍"><input type="checkbox" id="prCountIn" checked> 預備拍</label>
          <label id="prMetroWrap" title="跟拍陪練開啟節拍器"><input type="checkbox" id="prMetro" checked> 節拍器</label>
          <button type="button" class="pr-btn" id="prCalBtn" title="跟拍子機敲 Middle C 校準電腦音訊＋電鋼琴 MIDI 來回延遲（永久記住，解決不斷橙／紅問題）">🎯 校準延遲</button>
          <button type="button" class="pr-btn" id="prDemoTempoBtn" title="先播放完整 MIDI 鋼琴＋拍子機示範（即使開住「🔇 淨聽真琴」亦會暫時放行，Get 到節奏感即停即練！）">🎧 聽示範跟拍</button>
          <label id="prWaitFlowWrap" title="逐音跟練錯音處理（v55）：智能多音追譜（只喺近距離 ≤2 小節內，連續對中 2–4 粒音先會追譜；防誤揩琴鍵及防重彈回頭亂跳）、順流不停頓（彈中下 1 粒即推進）、嚴格原位等待（絕唔自動跳走）">錯音處理
            <select id="prWaitFlow">
              <option value="smart" selected>🧠 智能多音追譜（≤2小節防亂跳）</option>
              <option value="flow">🌊 順流不停頓（下1粒即過）</option>
              <option value="strict">🔒 嚴格原位等待（絕唔跳）</option>
            </select>
          </label>
          <label id="prStrictGraceWrap" title="v70 裝飾音判定：預設唔勾（寬鬆模式）＝彈中裝飾音即變綠唔計錯，跳過直接彈正音一樣過關；勾選（考級嚴格模式）＝必須先彈前面粒裝飾音再落正音先過關"><input type="checkbox" id="prStrictGrace"> ✨ 嚴格裝飾音</label>
          <button type="button" class="pr-btn" id="prPrevStep" title="退回上一粒音重練（快捷鍵 ←）">◀ 上一音</button>
          <button type="button" class="pr-btn" id="prSkipStep" title="跳過目前呢粒音（標記漏彈並前進，快捷鍵 →）">⏭ 跳過</button>
          <label id="prGuideWrap" title="跟拍時細聲保留原譜引導音（唔開就靜音你練緊嗰隻手）"><input type="checkbox" id="prGuide"> 提示音</label>
          <span class="pr-badge ok" id="prSwingBadge" hidden title="已偵測 Swing 搖擺曲目：陪練節拍與評測會自動以長–短搖擺拍點判定，唔會誤判拖拍！">🎷 Swing 67%</span>
          <label id="prAutoPureWrap" title="一按「▶ 開始陪練」即自動收起頂部控制版面、假琴鍵同下面綠條（99% 全螢幕睇譜）；按空白鍵暫停或點右下角浮動掣即彈返出嚟"><input type="checkbox" id="prAutoPure"> 📺 開始自動收起介面</label>
        </div>
        <span style="flex:1"></span>
        <button type="button" class="pr-btn danger" id="prClose" title="退出陪練模式">✕ 退出陪練</button>
      </div>

      <div class="pr-row">
        <div class="pr-grp">
          <label title="喺 A 至 B 小節之間不斷重複練"><input type="checkbox" id="prLoopOn"> 🔁 A-B 循環</label>
          <label>由第 <input type="number" id="prLoopA" min="1" value="1"> 小節</label>
          <label>至第 <input type="number" id="prLoopB" min="1" value="4"> 小節</label>
          <button type="button" class="pr-btn" id="prPickAB" title="撳完之後直接喺下面五線譜撳兩個小節嚟設定 A 同 B">📍 譜上點選 A/B</button>
          <label title="每次成功練完一段（準確率 ≥ 85%）自動加速 +5%，慢慢練到原速"><input type="checkbox" id="prAutoSpd"> 📈 自動遞增速 (+5%)</label>
        </div>
        <div class="pr-grp">
          <label title="v61 分段肌肉記憶練法：智能副駕駛（發現錯音／卡頓時於句尾溫柔提議循環）、自主快控（全螢幕左下浮動掣隨時手動 Loop／下一段／合併）、自動組塊闖關（1–4 連對 3 次 → 5–8 連對 3 次 → 合併 1–8 自動推進）">分段練法
            <select id="prChunkCtrl">
              <option value="copilot">💡 智能副駕駛建議</option>
              <option value="manual">🖐️ 自主浮動快控</option>
              <option value="ladder">🤖 自動組塊闖關</option>
            </select>
          </label>
          <label title="每個肌肉記憶組塊嘅小節數（自動 = 跟隨流行作曲工作台段落，未分段則每 4 小節）">組塊
            <select id="prChunkSize">
              <option value="4">4 小節</option>
              <option value="2">2 小節</option>
              <option value="8">8 小節</option>
              <option value="auto">自動分段</option>
            </select>
          </label>
          <label title="專業鋼琴跨接法則：每次循環練習自動多彈埋下一小節第 1 拍（接縫音），徹底消除第 4 節去第 5 節停頓感"><input type="checkbox" id="prSeamOn" checked> 🔗 跨接下拍首音</label>
          <label title="免離鍵手勢（僅於全曲無超低音時自動生效）：按電鋼琴最底 A0 = 立即重彈本段；B0 = 確認副駕駛建議或開關本段循環"><input type="checkbox" id="prMidiCtrlOn" checked> 🎹 琴鍵快控(A0/B0)</label>
        </div>
        <div class="pr-grp">
          <button type="button" class="pr-btn warn" id="prWeakGo" title="自動揀出錯音最多嘅薄弱小節，設成 A-B 循環並即時重練" disabled>🔥 一鍵重練薄弱小節</button>
          <button type="button" class="pr-btn" id="prAllFingersBtn" title="一鍵喺五線譜每一粒音顯示／收起全部 1–5 指法數字">🖐️ 補齊譜面1–5</button>
          <button type="button" class="pr-btn" id="prGhostBtn" title="v72 按需彈出／收起半透明俯視導引雙手＋琴鍵 1–5 指法（電腦快捷鍵：F2 或 ~ (&#96;)；iPad 可篤右側浮動掣）">👐 示範手 (F2)</button>
          <button type="button" class="pr-btn" id="prMemBtn" title="v76 比賽背譜 6 階段全流程過渡：築基→拆拐杖→遮譜→照妖鏡→空降點→舞台全盲（按歌曲獨立記進度，自動達標由你人手確認升級，隨時退級！）">🏆 比賽背譜</button>
          <button type="button" class="pr-btn" id="prReportBtn" title="查看五維度練琴評測報告、Top 5 薄弱小節同進步曲線">📊 練琴報告</button>
          <button type="button" class="pr-btn" id="prPolishBtn" title="AI 一鍵修音：將啱啱練琴演奏自動修復錯音、微調節奏並加上音樂廳殘響匯出">✨ AI 修音</button>
          <label title="完成全曲後自動彈出五維練琴評測報告（開啟 A-B 循環時會喺背景更新紀錄，唔會打斷循環）"><input type="checkbox" id="prAutoReport" checked> 自動報告</label>
          <button type="button" class="pr-btn" id="prClearErr" title="清除目前對錯標記同薄弱小節統計">🧹 清除統計</button>
        </div>
      </div>

      <div class="pr-row">
        <div class="pr-grp">
          <span class="pr-badge" id="prMidiStat" title="插上 USB MIDI 線 / 電鋼琴會自動偵測">🎹 MIDI：偵測中…</span>
          <label title="外接電鋼琴彈奏時，電腦要唔要同步出鋼琴聲（全模式通用並永久記住；有內置喇叭嘅電鋼琴建議保持唔勾）"><input type="checkbox" id="prMidiSnd"> MIDI 回音</label>
          <button type="button" class="pr-btn" id="prMuteMidiBtn" title="一鍵靜音全部電腦 MIDI 琴聲（只留廣東話老師旁白＋你部真鋼琴聲，跨所有模式生效並永久記住）">🎹 電腦MIDI：開</button>
        </div>
        <div class="pr-grp">
          <label title="直接用電腦鍵盤（A S D F… 白鍵、W E T Y U 黑鍵）或撳下面螢幕琴鍵跟練"><input type="checkbox" id="prKbOn" checked> ⌨️ 電腦鍵盤</label>
          <button type="button" class="pr-btn" id="prKbOctDn" title="電腦鍵盤降一個八度（快捷鍵 -）">−八度</button>
          <button type="button" class="pr-btn" id="prKbOctUp" title="電腦鍵盤升一個八度（快捷鍵 =）">+八度</button>
          <span class="pr-badge" id="prKbBase">A=C4</span>
        </div>
        <div class="pr-grp">
          <button type="button" class="pr-btn" id="prMicBtn" title="開咪聽真鋼琴／數碼鋼琴彈奏（v90 內置鋼琴指紋校準＋三重防雜音閘＋7–8 音和弦驗證！）">🎙 真琴收音：關</button>
          <button type="button" class="pr-btn" id="prMicCalBtn" title="15 秒校準房間底噪同你部數碼鋼琴嘅專屬音色指紋（校準後撞枱、咳聲、講嘢都會自動過濾唔再變紅！）">🎹 校準琴聲</button>
          <label title="v89 數碼前置放大（附防爆音限幅）：iPad／手機預設 6x，太細聲可揀 8x–12x，太大聲揀 1x–4x">放大
            <select id="prMicGain">
              <option value="1">1x 原聲</option>
              <option value="2.5">2.5x 電腦</option>
              <option value="4">4x</option>
              <option value="6">6x 平板</option>
              <option value="8">8x 強</option>
              <option value="10">10x 超強</option>
              <option value="12">12x 極強</option>
            </select>
          </label>
          <label title="向右拉越靈敏，環境有雜音就向左拉低啲">靈敏度 <input type="range" id="prMicSens" min="15" max="95" value="65"></label>
          <span class="pr-mic-meter" title="咪高峰即時音量"><i id="prMicLvl"></i></span>
          <span class="pr-mic-notes" id="prMicNotes">—</span>
          <label title="真琴收音偶爾會將泛音高／低八度：開咗就只要音名啱都當命中"><input type="checkbox" id="prOctTol"> 八度寬容</label>
        </div>
        <div class="pr-grp">
          <label title="v62 廣東話鋼琴老師語音旁白：一落手彈琴即刻靜音讓路，絕唔蓋過琴聲！">老師旁白
            <select id="prVoiceMode">
              <option value="coach">👩‍🏫 廣東話點評</option>
              <option value="cue">🗣️ 簡短指令</option>
              <option value="off">🔇 靜音</option>
            </select>
          </label>
          <select id="prVoiceSel" title="揀選香港廣東話老師語音（iPad 推薦 Sinji/Siri；Windows Edge 推薦 HiuGaai/HiuMaan）" style="max-width:138px"></select>
          <select id="prVoiceRate" title="老師講話語速">
            <option value="0.9">0.9x 慢</option>
            <option value="1.02" selected>1.0x 標準</option>
            <option value="1.15">1.15x 爽快</option>
          </select>
          <button type="button" class="pr-btn" id="prVoiceTest" title="試聽一把廣東話老師聲，同時喺 iPad 解鎖語音發聲">🔊 試聽</button>
          <button type="button" class="pr-btn" id="prVoiceReplay" title="重播／續講剛才廣東話老師上一句點評（如彈琴中斷咗可隨時撳呢度聽返）">▶ 重聽上句</button>
        </div>
      </div>

      <div class="pr-hud">
        <span class="pr-target" id="prTarget">準備好：撳「▶ 開始陪練」，或者直接喺五線譜撳想由邊粒音開始練。</span>
        <span class="pr-fb info" id="prFb">支援電鋼琴 MIDI、電腦鍵盤、螢幕琴鍵及真琴收音</span>
        <span class="pr-stats">
          <span class="st-ok">命中 <b id="prStatHit">0</b></span>
          <span class="st-err">錯音 <b id="prStatWrong">0</b></span>
          <span>準確率 <b id="prStatAcc">—</b></span>
          <span>連對 <b id="prStatStreak">0</b></span>
          <span id="prStatLoopWrap" hidden>循環 <b id="prStatLoop">0</b></span>
        </span>
      </div>
      <div class="pr-ladder-row" id="prLadderRow" hidden>
        <div class="pr-ladder-stages" id="prLadderStages"></div>
        <span class="pr-ladder-stars" id="prLadderStars"></span>
        <span class="pr-ladder-goal" id="prLadderGoal"></span>
      </div>
      <div class="pr-weak-wrap" id="prWeakList" hidden></div>
    `;

    // 綁定事件
    $p('prStart').onclick = () => st.running ? stopRun(false) : startRun();
    $p('prRestart').onclick = () => restartRun();
    $p('prClose').onclick = () => close();
    if ($p('prAutoPure')) {
      $p('prAutoPure').checked = !!st.autoPure;
      $p('prAutoPure').onchange = e => {
        st.autoPure = !!e.target.checked;
        try { localStorage.setItem('os.prAutoPure', st.autoPure ? '1' : '0'); } catch (_) {}
      };
    }
    if ($p('prOneTakeAbortBtn')) {
      $p('prOneTakeAbortBtn').onclick = () => {
        st.oneTakeExam = null;
        syncOneTakeUI();
        stopRun(false);
        setFeedback('已退出模擬考場一 Take 過模式，恢復日常陪練。', 'info');
      };
    }

    $p('prMode').onchange = e => {
      const was = st.running;
      if (was) stopRun(false);
      st.mode = e.target.value;
      syncModeUI();
      rebuildTargets();
      if (was) startRun();
    };
    $p('prWaitFlow').onchange = e => {
      st.waitFlow = e.target.value;
      st.lookaheadTrail = [];
      const tip = st.waitFlow === 'smart'
        ? '🧠 v55 智能多音追譜已啟用：只喺 2 小節內連續對中 2–4 粒音先自動追譜，防誤揩琴鍵及防重彈亂飛'
        : st.waitFlow === 'flow'
          ? '🌊 順流不停頓已啟用：彈錯後彈中緊接下一粒音即時前進（同樣限 2 小節內防亂跳）'
          : '🔒 嚴格原位等待已啟用：紅線必定停喺原位等你彈啱（或按 → 跳過），最啱慢慢重彈糾錯';
      setFeedback(tip, 'info');
    };
    if ($p('prStrictGrace')) {
      $p('prStrictGrace').checked = !!st.strictGrace;
      $p('prStrictGrace').onchange = e => {
        st.strictGrace = !!e.target.checked;
        try { localStorage.setItem('os.prStrictGrace', st.strictGrace ? '1' : '0'); } catch (_) {}
        setFeedback(st.strictGrace
          ? '✨ 嚴格裝飾音（考級模式）已啟用：遇到裝飾音必須先彈裝飾音再緊接落正音'
          : '✨ 寬鬆裝飾音（預設）已啟用：彈裝飾音即時變綠唔計錯，跳過直接彈正音亦照樣過關', 'info');
      };
    }
    $p('prPrevStep').onclick = () => stepPrevWait();
    $p('prSkipStep').onclick = () => skipCurrentWaitStep(true);
    $p('prHand').onchange = e => {
      const was = st.running;
      if (was) stopRun(false);
      st.hand = e.target.value;
      rebuildTargets();
      if (was) startRun();
    };
    $p('prSpeed').onchange = e => setPracticeSpeed(+e.target.value);
    $p('prCountIn').onchange = e => { st.countIn = e.target.checked; };
    $p('prMetro').onchange = e => {
      S.metronome = e.target.checked;
      if ($p('metro')) $p('metro').checked = S.metronome;
      if (st.running && st.mode === 'tempo') {
        const q = curQ();
        pause();
        buildPart();
        seekQ(q);
        play();
      }
    };
    $p('prGuide').onchange = e => {
      st.guideSound = e.target.checked;
      if (st.running && st.mode === 'tempo') {
        applyPracticeMute();
        const q = curQ();
        pause();
        buildPart();
        seekQ(q);
        play();
      }
    };

    $p('prLoopOn').onchange = e => {
      st.loopOn = e.target.checked;
      clampLoopBars();
      rebuildTargets();
      paintScoreMarks();
      updateStatsUI();
    };
    $p('prLoopA').onchange = () => {
      st.loopA = Math.max(1, Math.round(+$p('prLoopA').value || 1));
      if (st.loopB < st.loopA) st.loopB = st.loopA;
      st.loopOn = true;
      $p('prLoopOn').checked = true;
      clampLoopBars();
      rebuildTargets();
      paintScoreMarks();
    };
    $p('prLoopB').onchange = () => {
      st.loopB = Math.max(1, Math.round(+$p('prLoopB').value || 1));
      if (st.loopB < st.loopA) st.loopA = st.loopB;
      st.loopOn = true;
      $p('prLoopOn').checked = true;
      clampLoopBars();
      rebuildTargets();
      paintScoreMarks();
    };
    $p('prPickAB').onclick = () => {
      if (st.pickABStep > 0) {
        setPickAB(0);
      } else {
        setPickAB(1);
        setFeedback('📍 請喺下面五線譜撳【起始小節 A】嘅任何一粒音或休止符', 'info');
      }
    };
    $p('prAutoSpd').onchange = e => { st.autoSpeed = e.target.checked; };

    $p('prWeakGo').onclick = () => practiceWeakest();
    buildFloatingQuickUI();
    if ($p('prChunkCtrl')) {
      $p('prChunkCtrl').value = st.chunkCtrl;
      $p('prChunkCtrl').onchange = e => {
        st.chunkCtrl = e.target.value || 'copilot';
        try { localStorage.setItem('os.prChunkCtrl', st.chunkCtrl); } catch (_) {}
        dismissCopilotToast();
    if (window.VoiceCoach) VoiceCoach.stop(true);
        if (st.chunkCtrl === 'ladder') {
          initChunkLadder(true);
        } else {
          syncLadderUI();
          syncFloatDockUI();
        }
        const msg = st.chunkCtrl === 'ladder'
          ? '🤖 自動組塊闖關已啟動：1–4 連對 3 次 → 5–8 連對 3 次 → 自動合併 1–8，全程免離鍵！'
          : st.chunkCtrl === 'copilot'
            ? '💡 智能副駕駛已啟用：直線彈琴時如某段錯音或卡頓過多，句尾會溫柔提議循環重練'
            : '🖐️ 自主浮動快控模式：全螢幕左下角隨時一鍵重彈、鎖定循環、跳下段或合併上段';
        setFeedback(msg, 'info');
      };
    }
    if ($p('prChunkSize')) {
      $p('prChunkSize').value = st.chunkSize;
      $p('prChunkSize').onchange = e => {
        st.chunkSize = e.target.value || '4';
        try { localStorage.setItem('os.prChunkSize', st.chunkSize); } catch (_) {}
        if (st.chunkCtrl === 'ladder') initChunkLadder(true);
        else syncFloatDockUI();
      };
    }
    if ($p('prSeamOn')) {
      $p('prSeamOn').checked = !!st.seamNote;
      $p('prSeamOn').onchange = e => {
        st.seamNote = !!e.target.checked;
        try { localStorage.setItem('os.prSeamNote', st.seamNote ? '1' : '0'); } catch (_) {}
        if (st.loopOn) { rebuildTargets(); paintScoreMarks(); syncFloatDockUI(); }
      };
    }
    if ($p('prMidiCtrlOn')) {
      $p('prMidiCtrlOn').checked = !!st.midiQuickCtrl;
      $p('prMidiCtrlOn').onchange = e => {
        st.midiQuickCtrl = !!e.target.checked;
        try { localStorage.setItem('os.prMidiQuick', st.midiQuickCtrl ? '1' : '0'); } catch (_) {}
      };
    }
    if (window.VoiceCoach) {
      const syncVoiceUI = () => {
        const vm = $p('prVoiceMode'), vs = $p('prVoiceSel'), vr = $p('prVoiceRate'), fv = $p('prFlVoice');
        if (vm) vm.value = VoiceCoach.mode;
        if (vr) vr.value = String(VoiceCoach.rate);
        if (vs) {
          const list = VoiceCoach.voices || [];
          const opts = ['<option value="">自動揀最佳粵語聲</option>'].concat(
            list.map(v => {
              const shortNm = String(v.name || '').replace(/^Microsoft\s+/i, '').replace(/\s+Online\s*\(Natural\)/i, ' (自然)').slice(0, 26);
              return `<option value="${esc(v.voiceURI)}">${esc(shortNm)} [${esc(v.lang)}]</option>`;
            })
          );
          vs.innerHTML = opts.join('');
          vs.value = VoiceCoach.voiceURI || '';
        }
        if (fv) {
          const muted = VoiceCoach.mode === 'off';
          fv.classList.toggle('on', !muted);
          fv.textContent = muted ? '🔇 靜音' : (VoiceCoach.mode === 'coach' ? '👩‍🏫 老師聲' : '🗣️ 指令聲');
        }
        const hasPending = !!VoiceCoach.hasPendingResume;
        const hasLast = !!VoiceCoach.lastText;
        const rBar = $p('prVoiceReplay');
        if (rBar) {
          rBar.disabled = !hasLast;
          rBar.classList.toggle('has-pending', hasPending);
          rBar.textContent = hasPending ? '▶ 續講上句' : '▶ 重聽上句';
        }
        const rFl = $p('prFlVoiceReplay');
        if (rFl) {
          rFl.hidden = !hasLast;
          rFl.classList.toggle('has-pending', hasPending);
          rFl.textContent = hasPending ? '▶ 續講' : '▶ 重聽';
        }
      };
      VoiceCoach.onChange(syncVoiceUI);
      VoiceCoach.refreshVoices();
      syncVoiceUI();
      if ($p('prVoiceMode')) {
        $p('prVoiceMode').onchange = e => {
          VoiceCoach.unlock();
          VoiceCoach.setMode(e.target.value);
          const m = VoiceCoach.mode;
          setFeedback(m === 'off' ? '🔇 已靜音老師旁白' : m === 'cue' ? '🗣️ 已切換為廣東話簡短指令（彈琴時自動靜音讓路）' : '👩‍🏫 已啟用廣東話老師完整點評（每段結束給予技巧建議）', 'info');
        };
      }
      if ($p('prVoiceSel')) {
        $p('prVoiceSel').onchange = e => {
          VoiceCoach.unlock();
          VoiceCoach.setVoiceURI(e.target.value);
          VoiceCoach.testVoice();
        };
      }
      if ($p('prVoiceRate')) {
        $p('prVoiceRate').onchange = e => {
          VoiceCoach.setRate(e.target.value);
        };
      }
      if ($p('prVoiceTest')) {
        $p('prVoiceTest').onclick = () => {
          const r = VoiceCoach.testVoice();
          if (!VoiceCoach.hasSpeechAPI()) {
            setFeedback('⚠ 呢個瀏覽器唔支援語音朗讀，將只顯示老師字幕提示', 'info');
          } else if (!r.isCantonese) {
            setFeedback('💡 未偵測到系統香港粵語聲，已自動用中文語音；iPad 可喺設定→輔助使用→朗讀內容下載粵語，Windows 推薦用 Edge', 'info');
          }
        };
      }
      if ($p('prVoiceReplay')) {
        $p('prVoiceReplay').onclick = () => {
          if (!VoiceCoach.replayLast()) setFeedback('暫時未有上一句老師點評可重播', 'info');
        };
      }
    }
    if ($p('prAllFingersBtn')) $p('prAllFingersBtn').onclick = () => { if (window.GhostHands) GhostHands.toggleAllSheetFingers(); };
    if ($p('prGhostBtn')) $p('prGhostBtn').onclick = () => { if (window.GhostHands) GhostHands.toggleQuick(); };
    if ($p('prMemBtn')) $p('prMemBtn').onclick = () => { if (window.MemoryStage) MemoryStage.toggle(); };
    if (window.GhostHands && GhostHands.syncAllButtons) GhostHands.syncAllButtons();
    if ($p('prReportBtn')) $p('prReportBtn').onclick = () => { if (window.Assess) Assess.openReportFromPractice(); };
    if ($p('prPolishBtn')) $p('prPolishBtn').onclick = () => { if (window.Masterclass) Masterclass.open('polish'); };
    if ($p('prAutoReport')) $p('prAutoReport').onchange = e => { st.autoReport = e.target.checked; };
    if ($p('prCalBtn')) $p('prCalBtn').onclick = () => openCalibrator();
    if ($p('prDemoTempoBtn')) $p('prDemoTempoBtn').onclick = () => toggleTempoDemo();
    syncLatencyUI();
    $p('prClearErr').onclick = () => {
      st.barErrors.clear();
      st.noteMarks.clear();
      st.stats = { hit: 0, wrong: 0, miss: 0, streak: 0, maxStreak: 0, loops: 0 };
      st.eventLog = [];
      st.passEvents = [];
      st.pedalEvents = [];
      st.passPedalEvents = [];
      st.activeHitEvents.clear();
      st.passSkips = 0;
      st.lastPassSnapshot = null;
      st.lookaheadTrail = [];
      st.stepWrongCount = 0;
      paintScoreMarks();
      updateStatsUI();
      renderWeakBars();
      setFeedback('已清除錯音紀錄同譜面標記', 'info');
    };

    $p('prKbOn').onchange = e => { st.kbInput = e.target.checked; };
    $p('prMidiSnd').checked = !!st.midiSound;
    $p('prMidiSnd').onchange = e => {
      st.midiSound = e.target.checked;
      if (window.MidiSoundPref) MidiSoundPref.setMidiEcho(st.midiSound);
    };
    if ($p('prMuteMidiBtn')) {
      $p('prMuteMidiBtn').onclick = () => { if (window.MidiSoundPref) MidiSoundPref.toggleMuteComputerMidi(); };
    }
    if (window.MidiSoundPref) {
      MidiSoundPref.onChange(cfg => { st.midiSound = !!cfg.midiEcho; });
      MidiSoundPref.syncUI();
    }
    $p('prOctTol').onchange = e => { st.octTolerant = e.target.checked; };
    $p('prKbOctDn').onclick = () => { KeyMap.shift(-12); updateKbBaseUI(); };
    $p('prKbOctUp').onclick = () => { KeyMap.shift(12); updateKbBaseUI(); };

    $p('prMicBtn').onclick = () => st.micOn ? stopMic() : startMic();
    if ($p('prMicCalBtn')) {
      $p('prMicCalBtn').onclick = () => openMicCalibrator();
      syncPianoCalUI();
      if (window.MicHelper && MicHelper.onPianoProfileChange) MicHelper.onPianoProfileChange(syncPianoCalUI);
    }
    if ($p('prMicSens')) $p('prMicSens').value = String(st.micSens);
    $p('prMicSens').oninput = e => { st.micSens = +e.target.value; };
    if ($p('prMicGain') && window.MicHelper) {
      const syncPrGain = g => {
        const sel = $p('prMicGain');
        if (!sel) return;
        const sv = String(g);
        if ([...sel.options].some(o => o.value === sv)) sel.value = sv;
      };
      syncPrGain(MicHelper.getPreampGain());
      MicHelper.onPreampChange(syncPrGain);
      $p('prMicGain').onchange = e => {
        const g = MicHelper.setPreampGain(+e.target.value);
        if (st.micOn) setFeedback(`🎙 數碼前置放大已調至 ${g}x（自動防爆音＋底噪追蹤運作中）`, 'info');
      };
    }

    syncModeUI();
    updateKbBaseUI();
  }

  function syncSwingUI() {
    const b = $p('prSwingBadge');
    if (!b) return;
    const sw = activeSwing();
    b.hidden = !sw;
    if (sw) b.textContent = `🎷 Swing ${Math.round(sw * 100)}%（搖擺判定）`;
  }

  function syncModeUI() {
    syncSwingUI();
    const isTempo = st.mode === 'tempo';
    if ($p('prCountInWrap')) $p('prCountInWrap').hidden = !isTempo;
    if ($p('prMetroWrap')) $p('prMetroWrap').hidden = !isTempo;
    if ($p('prCalBtn')) $p('prCalBtn').hidden = !isTempo;
    if ($p('prDemoTempoBtn')) $p('prDemoTempoBtn').hidden = !isTempo;
    if ($p('prGuideWrap')) $p('prGuideWrap').hidden = !isTempo;
    if ($p('prWaitFlowWrap')) $p('prWaitFlowWrap').hidden = isTempo;
    if ($p('prStrictGraceWrap')) $p('prStrictGraceWrap').hidden = isTempo;
    if ($p('prPrevStep')) $p('prPrevStep').hidden = isTempo;
    if ($p('prSkipStep')) $p('prSkipStep').hidden = isTempo;
  }

  function updateKbBaseUI() {
    if (!$p('prKbBase')) return;
    const m = KeyMap.get().KeyA;
    $p('prKbBase').textContent = 'A=' + (m != null ? noteName(m) : '—');
  }

  function setPickAB(step) {
    st.pickABStep = step;
    document.body.classList.toggle('pr-pick-ab', step > 0);
    const btn = $p('prPickAB');
    if (!btn) return;
    btn.classList.toggle('on', step > 0);
    btn.textContent = step === 1 ? '📍 揀緊 A 小節…' : step === 2 ? '📍 揀緊 B 小節…' : '📍 譜上點選 A/B';
  }

  function setPracticeSpeed(v) {
    v = Math.max(0.25, Math.min(1.25, Math.round(v * 100) / 100));
    st.speed = v;
    S.speed = v;
    if ($p('spd')) $p('spd').textContent = v + 'x';
    const sel = $p('prSpeed');
    if (sel) {
      const sv = String(v);
      if (![...sel.options].some(o => Math.abs(+o.value - v) < 0.001)) {
        sel.add(new Option(Math.round(v * 100) + '%', sv));
      }
      const match = [...sel.options].find(o => Math.abs(+o.value - v) < 0.001);
      if (match) sel.value = match.value;
    }
    if (S.arr && S.mode === 'score') {
      try { Tone.Transport.bpm.value = S.arr.bpm * S.speed; } catch (e) {}
    }
  }

  function clampLoopBars() {
    const maxB = (S.arr && S.arr.totalBars) || 1;
    st.loopA = Math.max(1, Math.min(maxB, st.loopA || 1));
    st.loopB = Math.max(st.loopA, Math.min(maxB, st.loopB || maxB));
    if ($p('prLoopA')) { $p('prLoopA').max = maxB; $p('prLoopA').value = st.loopA; }
    if ($p('prLoopB')) { $p('prLoopB').max = maxB; $p('prLoopB').value = st.loopB; }
  }

  function setFeedback(text, kind) {
    const el = $p('prFb');
    if (!el) return;
    el.textContent = text;
    el.className = 'pr-fb ' + (kind || 'info');
  }

  function showCountInBanner(txt, sub) {
    if (!countInEl) {
      countInEl = document.createElement('div');
      countInEl.className = 'pr-countin';
      document.body.appendChild(countInEl);
    }
    countInEl.hidden = false;
    countInEl.innerHTML = `${esc(txt)}${sub ? `<small>${esc(sub)}</small>` : ''}`;
  }
  function hideCountInBanner() {
    if (countInEl) countInEl.hidden = true;
  }

  /* ==================== 2. 掃描樂譜建立目標時間軸 & SVG 索引 ==================== */
  function scoreSignature() {
    if (!S.arr) return '';
    return [S.title, S.arr.totalBars, S.arr.B, S.arr.rh.length, S.arr.lh.length, (S.arr.parts || []).length, S.level].join('|');
  }

  function getHandSourceLists() {
    if (!S.arr) return { rh: [], lh: [], extra: [] };
    const V = S.arr;
    let rh = (V.rh || []).slice();
    let lh = (V.lh || []).slice();
    const parts = (V.parts || []).filter(p => !p.hidden && !p.drum);
    // 如果份譜冇鋼琴左右手（例如得單行獨奏或人聲旋律），自動將第一條有音嘅旋律當右手練
    if (!rh.length && !lh.length && parts.length) {
      rh = (parts[0].notes || []).slice();
    }
    return { rh, lh, extra: parts };
  }


  /* ==================== v61 三合一智能組塊循環練法（自主快控 / 副駕駛建議 / 自動闖關） ==================== */
  function buildChunkGroups(totalBars, sizeOpt, sections) {
    const n = Math.max(1, totalBars || 1);
    if (sizeOpt === 'auto' && Array.isArray(sections) && sections.length >= 2) {
      const sorted = sections
        .filter(s => s && typeof s.bar0 === 'number' && typeof s.bar1 === 'number')
        .map(s => ({
          barA: Math.max(1, Math.min(n, Math.round(s.bar0) + 1)),
          barB: Math.max(1, Math.min(n, Math.round(s.bar1) + 1)),
          label: String(s.label || '').trim()
        }))
        .filter(s => s.barB >= s.barA)
        .sort((a, b) => a.barA - b.barA);
      if (sorted.length >= 2) return sorted;
    }
    const sz = Math.max(2, Math.min(8, parseInt(sizeOpt, 10) || 4));
    const groups = [];
    for (let a = 1; a <= n; a += sz) {
      const b = Math.min(n, a + sz - 1);
      if (b === n && b === a && groups.length > 0) {
        groups[groups.length - 1].barB = n;
      } else {
        groups.push({ barA: a, barB: b, label: `m${a}–${b}` });
      }
    }
    return groups;
  }

  function buildChunkLadder(totalBars, sizeOpt, sections) {
    const groups = buildChunkGroups(totalBars, sizeOpt, sections);
    const stages = [];
    if (!groups.length) return stages;
    stages.push({
      barA: groups[0].barA,
      barB: groups[0].barB,
      kind: 'chunk',
      goal: 3,
      label: `m${groups[0].barA}–${groups[0].barB}`
    });
    for (let i = 1; i < groups.length; i++) {
      const g = groups[i];
      stages.push({
        barA: g.barA,
        barB: g.barB,
        kind: 'chunk',
        goal: 3,
        label: `m${g.barA}–${g.barB}`
      });
      stages.push({
        barA: groups[0].barA,
        barB: g.barB,
        kind: 'combine',
        goal: 2,
        label: `🔗 合併 m${groups[0].barA}–${g.barB}`
      });
    }
    return stages;
  }

  function advanceChunkLadderState(ladState, accPct, wrongCount) {
    const next = {
      stages: ladState.stages || [],
      stageIdx: ladState.stageIdx || 0,
      streak: ladState.streak || 0,
      mastered: !!ladState.mastered
    };
    const cur = next.stages[next.stageIdx];
    if (!cur) return { state: next, outcome: 'none', message: '' };
    const clean = cur.kind === 'combine' ? (accPct >= 90 && wrongCount <= 2) : (accPct >= 92 && wrongCount <= 1);
    if (!clean) {
      const had = next.streak;
      next.streak = 0;
      return {
        state: next,
        outcome: 'reset',
        message: had > 0
          ? `🔄 今次準確率 ${accPct}%（錯 ${wrongCount}），連勝歸零重計（0/${cur.goal}）——穩住再練多一次！`
          : `🔁 今次準確率 ${accPct}%（錯 ${wrongCount}），繼續循環【${cur.label}】直到順暢！`
      };
    }
    next.streak++;
    if (next.streak < cur.goal) {
      return {
        state: next,
        outcome: 'streak',
        message: `⭐ 達標！（${next.streak}/${cur.goal} 連勝 · ${accPct}%），保持手感再彈 ${cur.goal - next.streak} 次就過關！`
      };
    }
    if (next.stageIdx + 1 < next.stages.length) {
      next.stageIdx++;
      next.streak = 0;
      const ns = next.stages[next.stageIdx];
      return {
        state: next,
        outcome: 'stage_up',
        message: `🎉 過關！自動推進至下一關【${ns.label}】（需連勝 ${ns.goal} 次）！`
      };
    }
    next.mastered = true;
    return {
      state: next,
      outcome: 'mastered',
      message: `🏆 全曲自動組塊闖關全部通關！肌肉記憶已經穩固建立！`
    };
  }

  function currentChunkList() {
    const maxB = (S.arr && S.arr.totalBars) || 1;
    const secs = (S.arr && S.arr.sections) || [];
    return buildChunkGroups(maxB, st.chunkSize, secs);
  }

  function currentActiveBar1() {
    if (st.mode === 'wait' && st.steps[st.stepIdx]) return st.steps[st.stepIdx].bar + 1;
    if (S.arr) {
      const q = toScoreQ(curQ());
      return Math.max(1, Math.min(S.arr.totalBars || 1, Math.floor(q / (S.arr.B || 4) + EPS) + 1));
    }
    return 1;
  }

  function findChunkForBar1(bar1) {
    const chunks = currentChunkList();
    let idx = chunks.findIndex(c => bar1 >= c.barA && bar1 <= c.barB);
    if (idx < 0) idx = 0;
    return { chunks, idx, chunk: chunks[idx] || { barA: 1, barB: Math.min(4, (S.arr && S.arr.totalBars) || 1), label: 'm1–4' } };
  }

  function getLoopBarRange() {
    if (!st.active || !st.loopOn || !S.arr) return null;
    const maxB = Math.max(1, S.arr.totalBars || 1);
    const a = Math.max(0, Math.min(maxB - 1, (st.loopA || 1) - 1));
    let b = Math.max(a, Math.min(maxB - 1, (st.loopB || maxB) - 1));
    if (st.seamNote && b + 1 < maxB) b = b + 1;
    return [a, b];
  }

  function applyLoopRange(barA, barB, opts = {}) {
    if (!S.arr) return;
    const maxB = S.arr.totalBars || 1;
    st.loopA = Math.max(1, Math.min(maxB, Math.round(barA)));
    st.loopB = Math.max(st.loopA, Math.min(maxB, Math.round(barB)));
    st.loopOn = opts.loopOn != null ? !!opts.loopOn : true;
    if ($p('prLoopOn')) $p('prLoopOn').checked = st.loopOn;
    if ($p('prLoopA')) $p('prLoopA').value = st.loopA;
    if ($p('prLoopB')) $p('prLoopB').value = st.loopB;
    dismissCopilotToast();

    const wasRunning = st.running;
    stopRun(true, !!opts.keepVoice);
    st.noteMarks.clear();
    st.stepIdx = 0;
    st.hitInStep.clear();
    st.passHit = 0; st.passWrong = 0;
    st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = 0;
    rebuildTargets();
    paintScoreMarks();
    syncLadderUI();
    syncFloatDockUI();
    if (typeof window.ensureSystemView === 'function') {
      window.ensureSystemView(st.loopA - 1, { force: true, loopRange: getLoopBarRange() });
    }
    if (opts.autoStart || wasRunning) {
      startRun({ armGuard: !!opts.fromTransition });
    }
  }

  function initChunkLadder(activateNow) {
    if (!S.arr) return;
    const maxB = S.arr.totalBars || 1;
    const secs = (S.arr && S.arr.sections) || [];
    st.ladder.stages = buildChunkLadder(maxB, st.chunkSize, secs);
    st.ladder.stageIdx = 0;
    st.ladder.streak = 0;
    st.ladder.mastered = false;
    if (activateNow && st.ladder.stages.length) {
      const s0 = st.ladder.stages[0];
      applyLoopRange(s0.barA, s0.barB, { loopOn: true, autoStart: st.running });
    } else {
      syncLadderUI();
      syncFloatDockUI();
    }
  }

  function syncLadderUI() {
    const row = $p('prLadderRow');
    if (!row) return;
    const show = st.active && st.chunkCtrl === 'ladder' && st.ladder.stages.length > 0;
    row.hidden = !show;
    if (!show) return;
    const stHost = $p('prLadderStages');
    const starHost = $p('prLadderStars');
    const goalHost = $p('prLadderGoal');
    const cur = st.ladder.stages[st.ladder.stageIdx] || st.ladder.stages[0];
    if (stHost) {
      stHost.innerHTML = st.ladder.stages.map((sg, idx) => {
        const cls = (idx < st.ladder.stageIdx || st.ladder.mastered) ? 'done' : (idx === st.ladder.stageIdx ? 'cur' : '');
        return `<button type="button" class="pr-lstage ${cls} ${sg.kind === 'combine' ? 'combine' : ''}" data-lidx="${idx}">${idx < st.ladder.stageIdx || st.ladder.mastered ? '✓ ' : ''}${esc(sg.label)}</button>`;
      }).join('');
      stHost.querySelectorAll('.pr-lstage').forEach(btn => {
        btn.onclick = () => {
          const i = +btn.dataset.lidx;
          if (!st.ladder.stages[i]) return;
          st.ladder.stageIdx = i;
          st.ladder.streak = 0;
          st.ladder.mastered = false;
          const sg = st.ladder.stages[i];
          applyLoopRange(sg.barA, sg.barB, { loopOn: true, autoStart: st.running });
        };
      });
    }
    if (starHost && cur) {
      starHost.innerHTML = Array.from({ length: cur.goal }, (_, i) => `<span class="${st.ladder.streak > i || st.ladder.mastered ? 'lit' : ''}">★</span>`).join('');
    }
    if (goalHost && cur) {
      const seamTxt = (st.seamNote && cur.barB < ((S.arr && S.arr.totalBars) || 1)) ? `＋m${cur.barB + 1}首音` : '';
      goalHost.textContent = st.ladder.mastered
        ? '🏆 全曲闖關完成！'
        : `目前關卡：${cur.label}${seamTxt}（連對 ${st.ladder.streak}/${cur.goal} 次自動晉級）`;
    }
  }

  function buildFloatingQuickUI() {
    if (!$p('prFloatDock')) {
      const dock = document.createElement('div');
      dock.id = 'prFloatDock';
      dock.className = 'pr-float-dock';
      dock.innerHTML = `
        <span class="pr-fl-badge" id="prFlBadge">📖 全曲</span>
        <button type="button" class="pr-fl-btn" id="prFlReplay" title="立即由目前段落開頭重彈（或按電鋼琴最底鍵 A0）">↺ 重彈</button>
        <button type="button" class="pr-fl-btn" id="prFlToggleLoop" title="一鍵鎖定／解鎖目前組塊循環練習（或按電鋼琴 B0）">🔁 循環本段</button>
        <button type="button" class="pr-fl-btn" id="prFlNextChunk" title="跳去下一組 4 小節並循環（例 1–4 → 5–8）">⏭ 下段</button>
        <button type="button" class="pr-fl-btn" id="prFlCombine" title="合併上一段一齊循環串連肌肉記憶（例 5–8 → 1–8）">🔗 合併上段</button>
        <button type="button" class="pr-fl-btn" id="prFlVoice" title="一鍵開關廣東話老師語音旁白">👩‍🏫 老師聲</button>
        <button type="button" class="pr-fl-btn" id="prFlVoiceReplay" hidden title="重播／續講剛才老師未講完或上一句嘅廣東話點評">▶ 重聽</button>
        <button type="button" class="pr-fl-btn" id="prFlMuteMidi" title="一鍵靜音電腦 MIDI 琴聲（只留廣東話老師旁白＋真鋼琴聲）">🎹 MIDI聲</button>
      `;
      document.body.appendChild(dock);

      $p('prFlReplay').onclick = () => quickReplayCurrentChunk();
      $p('prFlToggleLoop').onclick = () => quickToggleCurrentChunkLoop();
      $p('prFlNextChunk').onclick = () => quickJumpNextChunk();
      $p('prFlCombine').onclick = () => quickCombinePrevChunk();
      $p('prFlVoice').onclick = () => { if (window.VoiceCoach) VoiceCoach.toggleMute(); };
      if ($p('prFlVoiceReplay')) $p('prFlVoiceReplay').onclick = () => { if (window.VoiceCoach) VoiceCoach.replayLast(); };
      $p('prFlMuteMidi').onclick = () => { if (window.MidiSoundPref) MidiSoundPref.toggleMuteComputerMidi(); };
      if (window.MidiSoundPref) MidiSoundPref.syncUI();
    }
    if (!$p('prCopilotToast')) {
      const toast = document.createElement('div');
      toast.id = 'prCopilotToast';
      toast.className = 'pr-copilot-toast';
      toast.hidden = true;
      toast.innerHTML = `
        <span class="pr-cp-msg" id="prCopilotMsg"></span>
        <button type="button" class="pr-cp-yes" id="prCopilotAccept">🔁 循環</button>
      `;
      document.body.appendChild(toast);

      $p('prCopilotAccept').onclick = () => acceptCopilotSuggestion();
    }
  }

  function syncFloatDockUI() {
    const badge = $p('prFlBadge');
    const tog = $p('prFlToggleLoop');
    const nxt = $p('prFlNextChunk');
    const comb = $p('prFlCombine');
    if (!badge || !S.arr) return;
    const maxB = S.arr.totalBars || 1;
    const [bA, bB] = rangeBars();
    const seamTxt = (st.loopOn && st.seamNote && bB < maxB) ? `+m${bB + 1}①` : '';
    if (st.chunkCtrl === 'ladder' && st.ladder.stages.length) {
      const cur = st.ladder.stages[st.ladder.stageIdx] || st.ladder.stages[0];
      badge.textContent = `🤖 ${cur.label}${seamTxt} ★${st.ladder.streak}/${cur.goal}`;
    } else if (st.loopOn) {
      badge.textContent = `🔁 m${bA}–${bB}${seamTxt}`;
    } else {
      const { chunk } = findChunkForBar1(currentActiveBar1());
      badge.textContent = `📖 m${chunk.barA}–${chunk.barB}`;
    }
    if (tog) {
      tog.classList.toggle('on', st.loopOn);
      tog.textContent = st.loopOn ? '🔓 解鎖循環' : '🔁 循環本段';
    }
    if (nxt) {
      if (window.MemoryStage && MemoryStage.active) {
        if (MemoryStage.stage === 3 && MemoryStage.isBackward) {
          nxt.textContent = '⏮ 倒推下組';
          nxt.disabled = st.loopOn && bA <= 1;
        } else if (MemoryStage.stage === 5 && MemoryStage.isDropSub) {
          nxt.textContent = '🎲 抽空降點';
          nxt.disabled = false;
        } else {
          nxt.textContent = '⏭ 下段';
          nxt.disabled = st.loopOn && bB >= maxB;
        }
      } else {
        nxt.textContent = '⏭ 下段';
        nxt.disabled = st.loopOn && bB >= maxB;
      }
    }
    if (comb) comb.disabled = !st.loopOn || bA <= 1;
  }

  function quickReplayCurrentChunk() {
    if (!st.active || !S.arr) return;
    if (st.loopOn) {
      applyLoopRange(st.loopA, st.loopB, { loopOn: true, autoStart: true });
      setFeedback(`↺ 重彈第 ${st.loopA}–${st.loopB} 小節`, 'info');
      if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('replay', { barA: st.loopA, barB: st.loopB }), { level: 'cue' });
    } else {
      const { chunk } = findChunkForBar1(currentActiveBar1());
      const q0 = (chunk.barA - 1) * S.arr.B;
      if (st.mode === 'wait') {
        const idx = st.steps.findIndex(s => s.q >= q0 - 0.02);
        if (idx >= 0) enterWaitStep(idx, true);
      } else {
        seekQ(toPlayQ(q0));
      }
      if (typeof window.ensureSystemView === 'function') {
        window.ensureSystemView(chunk.barA - 1, { force: true, loopRange: [chunk.barA - 1, chunk.barB - 1] });
      }
      setFeedback(`↺ 跳回本段第 ${chunk.barA} 小節重彈`, 'info');
      if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('replay', { barA: chunk.barA, barB: chunk.barB }), { level: 'cue' });
    }
  }

  function quickToggleCurrentChunkLoop() {
    if (!st.active || !S.arr) return;
    if (st.loopOn) {
      const curB1 = currentActiveBar1();
      st.loopOn = false;
      if ($p('prLoopOn')) $p('prLoopOn').checked = false;
      if (st.chunkCtrl === 'ladder') {
        st.chunkCtrl = 'manual';
        if ($p('prChunkCtrl')) $p('prChunkCtrl').value = 'manual';
        syncLadderUI();
      }
      const qKeep = (curB1 - 1) * S.arr.B;
      rebuildTargets(qKeep);
      paintScoreMarks();
      syncFloatDockUI();
      setFeedback('🔓 已解鎖循環，恢復全曲順彈', 'info');
      if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('loop_off'), { level: 'cue' });
    } else {
      const { chunk } = findChunkForBar1(currentActiveBar1());
      applyLoopRange(chunk.barA, chunk.barB, { loopOn: true, autoStart: true });
      setFeedback(`🔁 已鎖定循環第 ${chunk.barA}–${chunk.barB} 小節（前面小節保持鎖定可見）`, 'ok');
      if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('loop_on', chunk), { level: 'cue' });
    }
  }

  function quickJumpNextChunk() {
    if (!st.active || !S.arr) return;
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.jumpNextTarget === 'function') {
      if (MemoryStage.jumpNextTarget()) return;
    }
    const chunks = currentChunkList();
    if (!chunks.length) return;
    const curEnd = st.loopOn ? st.loopB : findChunkForBar1(currentActiveBar1()).chunk.barB;
    const nextCh = chunks.find(c => c.barA > curEnd) || chunks[chunks.length - 1];
    applyLoopRange(nextCh.barA, nextCh.barB, { loopOn: true, autoStart: true });
    setFeedback(`⏭ 已切入下一組循環：第 ${nextCh.barA}–${nextCh.barB} 小節`, 'ok');
    if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('next_chunk', nextCh), { level: 'cue' });
  }

  function quickCombinePrevChunk() {
    if (!st.active || !S.arr) return;
    const chunks = currentChunkList();
    const curA = st.loopOn ? st.loopA : findChunkForBar1(currentActiveBar1()).chunk.barA;
    const curB = st.loopOn ? st.loopB : findChunkForBar1(currentActiveBar1()).chunk.barB;
    const prevCh = chunks.filter(c => c.barB < curA).pop();
    if (!prevCh) {
      setFeedback('已經由第 1 小節開始，無需再向前合併', 'info');
      return;
    }
    applyLoopRange(prevCh.barA, curB, { loopOn: true, autoStart: true });
    setFeedback(`🔗 已合併串連：第 ${prevCh.barA}–${curB} 小節一齊循環強化肌肉記憶！`, 'ok');
    if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('combine', { barA: prevCh.barA, barB: curB }), { level: 'cue' });
  }

  function showCopilotSuggestion(chunk, errCnt, stallCnt) {
    if (st.chunkCtrl !== 'copilot' || st.loopOn || st.oneTakeExam) return;
    dismissCopilotToast();
    st.copilot.pending = chunk;
    st.copilot.pendingStepsLeft = 2; // 只要直接繼續彈落去 2 步就會自動收起，無需撳任何「繼續」掣！
    const toast = $p('prCopilotToast');
    const msgEl = $p('prCopilotMsg');
    const yesBtn = $p('prCopilotAccept');
    if (!toast || !msgEl) return;
    const reasons = [];
    if (errCnt > 0) reasons.push(`錯${errCnt}`);
    if (stallCnt > 0) reasons.push(`卡${stallCnt}`);
    msgEl.textContent = `💡 m${chunk.barA}–${chunk.barB}${reasons.length ? '（' + reasons.join('·') + '）' : ''}`;
    if (yesBtn) yesBtn.textContent = `🔁 循環 m${chunk.barA}–${chunk.barB}`;
    toast.hidden = false;
    if (window.VoiceCoach && st.mode === 'wait') {
      VoiceCoach.speak(VoiceCoach.buildActionCue('copilot', chunk), { level: 'cue' });
    }
    st.copilot.dismissTimer = setTimeout(() => dismissCopilotToast(), 7500);
  }

  function acceptCopilotSuggestion() {
    const ch = st.copilot.pending;
    dismissCopilotToast();
    if (!ch) return;
    applyLoopRange(ch.barA, ch.barB, { loopOn: true, autoStart: true });
    setFeedback(`🔁 已按副駕駛建議鎖定循環第 ${ch.barA}–${ch.barB} 小節！`, 'ok');
    if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('replay', ch), { level: 'cue' });
  }

  function dismissCopilotToast() {
    if (st.copilot.dismissTimer) { clearTimeout(st.copilot.dismissTimer); st.copilot.dismissTimer = null; }
    st.copilot.pending = null;
    st.copilot.pendingStepsLeft = 0;
    const toast = $p('prCopilotToast');
    if (toast) toast.hidden = true;
  }

  function copilotTrackProgress(bar1, hadErr, stallDetected) {
    if (st.chunkCtrl !== 'copilot' || st.loopOn || !st.running || st.oneTakeExam) return;
    const { chunks, idx } = findChunkForBar1(bar1);
    if (st.copilot.curChunkIdx < 0) {
      st.copilot.curChunkIdx = idx;
      st.copilot.chunkErr = 0;
      st.copilot.chunkStall = 0;
    } else if (idx > st.copilot.curChunkIdx) {
      const prevChunk = chunks[st.copilot.curChunkIdx];
      if (prevChunk && (st.copilot.chunkErr >= 2 || st.copilot.chunkStall >= 2 || (st.copilot.chunkErr >= 1 && st.copilot.chunkStall >= 1))) {
        showCopilotSuggestion(prevChunk, st.copilot.chunkErr, st.copilot.chunkStall);
      }
      st.copilot.curChunkIdx = idx;
      st.copilot.chunkErr = 0;
      st.copilot.chunkStall = 0;
    } else if (idx < st.copilot.curChunkIdx) {
      st.copilot.curChunkIdx = idx;
      st.copilot.chunkErr = 0;
      st.copilot.chunkStall = 0;
    }
    if (hadErr) st.copilot.chunkErr++;
    if (stallDetected) st.copilot.chunkStall++;
  }

  function scoreUsesLowestKeys() {
    if (!S.arr) return false;
    const all = (S.arr.rh || []).concat(S.arr.lh || []);
    return all.some(n => n.pitch <= 24);
  }

  function rangeBars() {
    const maxB = (S.arr && S.arr.totalBars) || 1;
    if (st.loopOn) return [Math.max(1, st.loopA), Math.min(maxB, st.loopB)];
    return [1, maxB];
  }

  function rebuildTargets(keepPositionQ) {
    st.steps = [];
    st.tempoNotes = [];
    st.allAccomp = [];
    if (!S.arr) return;

    clampLoopBars();
    const B = S.arr.B || 4;
    const [bA, bB] = rangeBars();
    const maxB = (S.arr && S.arr.totalBars) || 1;
    const hasSeam = !!(st.loopOn && st.seamNote && bB < maxB);
    const qMin = (bA - 1) * B - EPS;
    const qMax = hasSeam ? (bB * B + 0.12) : (bB * B - EPS);

    const { rh, lh } = getHandSourceLists();
    const wantRH = st.hand === 'both' || st.hand === 'rh';
    const wantLH = st.hand === 'both' || st.hand === 'lh';

    const targetRaw = [];
    const accompRaw = [];

    for (const n of rh) {
      const q = n.s / 4, e = n.e / 4;
      if (q < qMin || q >= qMax) continue;
      const bar = Math.floor(q / B + EPS);
      const gList = Array.isArray(n.grace) ? n.grace.filter(g => g && g.pitch != null).map(g => ({ pitch: g.pitch, slash: g.slash !== false })) : [];
      const item = { id: n.id, pitch: n.pitch, hand: 'RH', q, e, bar, vel: n.vel || 75, finger: n.finger || null, stacc: !!n.stacc, orn: n.orn || null, grace: gList };
      if (wantRH) targetRaw.push(item); else accompRaw.push(item);
    }
    for (const n of lh) {
      const q = n.s / 4, e = n.e / 4;
      if (q < qMin || q >= qMax) continue;
      const bar = Math.floor(q / B + EPS);
      const gList = Array.isArray(n.grace) ? n.grace.filter(g => g && g.pitch != null).map(g => ({ pitch: g.pitch, slash: g.slash !== false })) : [];
      const item = { id: n.id, pitch: n.pitch, hand: 'LH', q, e, bar, vel: n.vel || 65, finger: n.finger || null, stacc: !!n.stacc, orn: n.orn || null, grace: gList };
      if (wantLH) targetRaw.push(item); else accompRaw.push(item);
    }

    targetRaw.sort((a, b) => a.q - b.q || a.pitch - b.pitch);
    accompRaw.sort((a, b) => a.q - b.q || a.pitch - b.pitch);
    st.allAccomp = accompRaw;
    syncSwingUI();

    // 1. 建立 Tempo Mode 音符清單
    st.tempoNotes = targetRaw.map(n => ({ ...n, status: 'pending', dtMs: null }));

    // 2. 建立 Wait Mode 步驟清單（同一拍點起音嘅目標音合併成一步和弦）
    const byQ = new Map();
    for (const n of targetRaw) {
      const key = Math.round(n.q * 192);
      if (!byQ.has(key)) byQ.set(key, { q: n.q, bar: n.bar, targets: [], accomp: [] });
      byQ.get(key).targets.push(n);
    }
    const steps = [...byQ.values()].sort((a, b) => a.q - b.q);
    for (const sp of steps) {
      sp.accomp = accompRaw.filter(a => Math.abs(a.q - sp.q) < 0.02);
      const gp = [];
      for (const t of sp.targets) {
        if (t.grace && t.grace.length) {
          for (const g of t.grace) {
            if (!gp.includes(g.pitch)) gp.push(g.pitch);
          }
        }
      }
      sp.gracePitches = gp;
    }
    st.steps = steps;

    if (keepPositionQ != null && st.steps.length) {
      const idx = st.steps.findIndex(s => s.q >= keepPositionQ - 0.02);
      st.stepIdx = idx >= 0 ? idx : 0;
    } else {
      st.stepIdx = 0;
    }
    st.hitInStep.clear();
    st.hitGraceInStep.clear();
    st.stepHadErr = false;

    if (!st.steps.length) {
      setTargetPrompt(`第 ${bA}–${bB} 小節喺「${st.hand === 'lh' ? '左手' : st.hand === 'rh' ? '右手' : '呢段'}」搵唔到音符，請轉返另一隻手或者改範圍。`);
    } else if (st.mode === 'wait') {
      st.waitDisplayQ = st.steps[st.stepIdx].q;
      updateWaitPrompt();
    } else {
      st.waitDisplayQ = null;
      setTargetPrompt(`跟拍陪練就緒：第 ${bA}–${bB} 小節（共 ${st.tempoNotes.length} 粒音）· 撳「▶ 開始陪練」`);
    }
  }

  function indexScoreSvg() {
    st.svgByNoteId.clear();
    st.svgByBar.clear();
    const eg = S.visual && S.visual.engraver;
    if (!eg || !S.abcMap) return;

    for (const sg of eg.staffgroups) {
      for (const v of sg.voices) {
        for (const c of v.children) {
          const ae = c.abcelem;
          if (!ae || ae.startChar == null || !c.elemset || !c.elemset.length) continue;
          const m = S.abcMap.find(x => ae.startChar < x.e && ae.endChar > x.s);
          if (!m) continue;

          if (!st.svgByBar.has(m.bar)) st.svgByBar.set(m.bar, []);
          const bArr = st.svgByBar.get(m.bar);
          for (const el of c.elemset) if (el && el.classList) bArr.push(el);

          if (m.piece.rest) continue; // v57：連音線延續符頭（tiedFrom）一併納入，命中時整組連音一齊變綠！
          const notes = m.piece.notes || [];
          for (const n of notes) {
            if (n.id == null) continue;
            if (!st.svgByNoteId.has(n.id)) st.svgByNoteId.set(n.id, []);
            const arr = st.svgByNoteId.get(n.id);
            for (const el of c.elemset) if (el && el.classList) arr.push(el);
          }
        }
      }
    }
  }

  function paintScoreMarks() {
    if (!S.visual) return;
    document.querySelectorAll('#paper .pr-wait,#paper .pr-ok,#paper .pr-err,#paper .pr-fixed,#paper .pr-timing,#paper .pr-loop-dim')
      .forEach(el => el.classList.remove('pr-wait', 'pr-ok', 'pr-err', 'pr-fixed', 'pr-timing', 'pr-loop-dim'));

    if (!st.active) return;

    if (st.loopOn) {
      const [bA, bB] = rangeBars();
      const seamEls = new Set();
      if (st.seamNote) {
        for (const tn of st.tempoNotes) {
          if (tn.bar + 1 > bB) {
            const se = st.svgByNoteId.get(tn.id);
            if (se) for (const x of se) seamEls.add(x);
          }
        }
      }
      for (const [bar, els] of st.svgByBar.entries()) {
        if (bar + 1 < bA || bar + 1 > bB) {
          for (const el of els) if (!seamEls.has(el)) el.classList.add('pr-loop-dim');
        }
      }
    }

    for (const [id, kind] of st.noteMarks.entries()) {
      const els = st.svgByNoteId.get(id);
      if (!els) continue;
      const cls = 'pr-' + kind;
      for (const el of els) el.classList.add(cls);
    }

    if (st.mode === 'wait' && st.steps[st.stepIdx]) {
      const cur = st.steps[st.stepIdx];
      let firstEl = null;
      for (const t of cur.targets) {
        const els = st.svgByNoteId.get(t.id);
        if (!els) continue;
        const m = st.noteMarks.get(t.id);
        const cls = (m === 'err') ? 'pr-err' : (st.hitInStep.has(t.pitch) ? 'pr-ok' : 'pr-wait');
        for (const el of els) {
          el.classList.remove('pr-wait', 'pr-ok', 'pr-err', 'pr-fixed');
          el.classList.add(cls);
          if (!firstEl) firstEl = el;
        }
      }
      if (st.running) {
        if (typeof window.ensureSystemView === 'function') window.ensureSystemView(cur.bar, { q: cur.q });
        else if (firstEl) scrollElemIntoView(firstEl);
      }
    }
    if (window.MemoryStage && MemoryStage.active) MemoryStage.syncCurtains();
  }

  function scrollElemIntoView(el) {
    const wrap = $p('scoreWrap');
    if (!wrap || !el || !el.getBoundingClientRect) return;
    const r = el.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    if (r.height && (r.top < wr.top + 24 || r.bottom > wr.bottom - 24)) {
      wrap.scrollBy({ top: r.top - wr.top - wr.height * 0.28, behavior: 'smooth' });
    }
  }

  function setTargetPrompt(html) {
    const el = $p('prTarget');
    if (el) el.innerHTML = html;
  }

  function updateWaitPrompt() {
    const cur = st.steps[st.stepIdx];
    if (!cur) {
      setTargetPrompt('🎉 已完成全部音符！');
      return;
    }
    const blind = isCurrentBarBlind(cur.bar);
    const guardActive = !!(st.startGuard && st.startGuard.active && st.stepIdx === 0);
    if (blind) {
      setTargetPrompt(guardActive
        ? `🔒 準備好唔睇譜由第 ${cur.bar + 1} 小節起音開彈（慣性尾音自動略過・可撳 👂 聽提示）`
        : `🔒 第 ${cur.bar + 1} 小節（${st.stepIdx + 1}/${st.steps.length}）盲彈中（唔記得可撳 👂 聽呢節聲 或 🔑 閃起音）`);
      return;
    }
    const need = cur.targets.map(t => {
      const done = st.hitInStep.has(t.pitch);
      const gPrefix = (t.grace && t.grace.length)
        ? t.grace.map(g => {
            const gHit = st.hitGraceInStep.has(g.pitch);
            const gTxt = `✨${noteName(g.pitch)}→`;
            return gHit ? `<span style="color:#6ee7b7;text-decoration:line-through">${esc(gTxt)}</span>` : `<span style="color:#fbbf24">${esc(gTxt)}</span>`;
          }).join('')
        : '';
      const tag = (t.hand === 'RH' ? '右' : '左') + ' ' + noteName(t.pitch) + (t.finger ? `(${t.finger})` : '');
      return gPrefix + (done ? `<span style="color:#6ee7b7;text-decoration:line-through">${esc(tag)}</span>` : `<span>${esc(tag)}</span>`);
    }).join(' ＋ ');
    setTargetPrompt(guardActive
      ? `🎯 準備好由第 ${cur.bar + 1} 小節起音開彈（彈啱第 1 粒先開始計分）：${need}`
      : `第 ${cur.bar + 1} 小節（${st.stepIdx + 1}/${st.steps.length}）等待：${need}`);
  }

  /* ==================== 3. 開始 / 暫停 / 重頭 / A-B 循環 ==================== */
  function clearAccompTimers() {
    for (const t of st.accompTimers) clearTimeout(t);
    st.accompTimers = [];
  }
  function clearCountInTimers() {
    for (const t of st.countInTimers) clearTimeout(t);
    st.countInTimers = [];
    st.countingIn = false;
    if (st.countInSynth) { try { st.countInSynth.dispose(); } catch (e) {} st.countInSynth = null; }
    hideCountInBanner();
  }

  function applyPracticeMute() {
    S._prMute = new Set();
    if (!st.active || st.mode !== 'tempo' || st.guideSound) return;
    if (st.hand === 'both') { S._prMute.add('RH'); S._prMute.add('LH'); }
    else if (st.hand === 'rh') { S._prMute.add('RH'); }
    else if (st.hand === 'lh') { S._prMute.add('LH'); }
  }


  /* ==================== v86 拍子延遲校準器（Middle C 對拍）＋ 示範跟拍預聽引擎 ==================== */
  function latencyOffsetQ() {
    if (!S.arr || !st.latencyOffsetMs) return 0;
    const spq = 60 / Math.max(20, (S.arr.bpm || 90) * (st.speed || 1));
    return (st.latencyOffsetMs / 1000) / spq;
  }

  function setLatencyOffsetMs(ms, persist = true) {
    const v = Math.max(-150, Math.min(450, Math.round(Number(ms) || 0)));
    st.latencyOffsetMs = v;
    if (persist) {
      try {
        localStorage.setItem('os.tempoLatencyMs.v86', String(v));
        localStorage.setItem('os.tempoLatencyCalibrated.v86', '1');
      } catch (e) {}
      st.latencyCalibrated = true;
    }
    syncLatencyUI();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.syncLatencyBadge === 'function') {
      MemoryStage.syncLatencyBadge();
    }
  }

  function formatLatencyLabel(shortVer) {
    const ms = st.latencyOffsetMs || 0;
    const sign = ms > 0 ? '+' : '';
    if (!st.latencyCalibrated && ms === 0) return shortVer ? '🎯 校準' : '🎯 校準延遲';
    return shortVer ? `🎯 ${sign}${ms}ms` : `🎯 延遲 ${sign}${ms}ms`;
  }

  function syncLatencyUI() {
    const b = $p('prCalBtn');
    if (b) {
      b.classList.toggle('calibrated', !!st.latencyCalibrated);
      b.textContent = formatLatencyLabel(false);
    }
    const db = $p('prDemoTempoBtn');
    if (db) {
      db.classList.toggle('on', !!st.demoPreview);
      db.textContent = st.demoPreview ? '■ 停示範・開練' : '🎧 聽示範跟拍';
    }
    const sl = $p('prCalSlider');
    if (sl) sl.value = String(st.latencyOffsetMs || 0);
    const sv = $p('prCalVal');
    if (sv) {
      const ms = st.latencyOffsetMs || 0;
      sv.textContent = `${ms > 0 ? '+' : ''}${ms} ms`;
    }
  }

  // ---- 示範跟拍預聽（播原譜 MIDI ＋ 拍子機，暫時放行「🔇 淨聽真琴」，停咗即刻還原！） ----
  async function startTempoDemo() {
    if (!S.arr) return;
    if (st.cal.open) closeCalibrator();
    stopRun(true);
    AudioUnlock.kick();
    await ensureSampler();

    let prevMute = false;
    try {
      if (typeof Tone !== 'undefined' && Tone.getDestination) {
        prevMute = !!Tone.getDestination().mute;
        if (prevMute) Tone.getDestination().mute = false;
      }
    } catch (e) {}
    st._demoPrevMute = prevMute;
    st.demoPreview = true;

    if (S.mode !== 'score') setMode('score', true);
    S._prMute = new Set(); // 示範時左右手 MIDI 全開！
    if ($p('prMetro')) {
      S.metronome = !!$p('prMetro').checked;
      if ($p('metro')) $p('metro').checked = S.metronome;
    }
    const [bA] = rangeBars();
    const startQ = toPlayQ((bA - 1) * S.arr.B);
    S.speed = st.speed;
    buildPart();
    seekQ(startQ);
    highlight(startQ);
    syncLatencyUI();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onDemoStateChanged === 'function') {
      MemoryStage.onDemoStateChanged(true);
    }
    await play();
    setFeedback(`🎧 示範跟拍播放中（${Math.round(st.speed * 100)}% 速度 · MIDI＋拍子機）：聽熟節奏感後撳「■ 停示範・開練」或按空白鍵即刻開練！`, 'info');
  }

  function stopTempoDemo(opts = {}) {
    if (!st.demoPreview) return;
    st.demoPreview = false;
    if (S.playing) pause();
    try { if (typeof sampler !== 'undefined' && sampler) sampler.releaseAll(); } catch (e) {}
    if (st._demoPrevMute != null) {
      try {
        if (typeof Tone !== 'undefined' && Tone.getDestination) {
          Tone.getDestination().mute = !!st._demoPrevMute;
        }
      } catch (e) {}
      st._demoPrevMute = null;
    }
    if (S.arr) {
      const [bA] = rangeBars();
      const startQ = toPlayQ((bA - 1) * S.arr.B);
      try { seekQ(startQ); highlight(startQ); } catch (e) {}
      if (typeof window.ensureSystemView === 'function') {
        window.ensureSystemView(bA - 1, { force: true, loopRange: getLoopBarRange() });
      }
    }
    syncLatencyUI();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onDemoStateChanged === 'function') {
      MemoryStage.onDemoStateChanged(false);
    }
    if (opts.autoStartPractice) {
      setTimeout(() => { if (st.active) startRun(); }, 80);
    } else if (!opts.silent) {
      setFeedback('🎧 已停止示範跟拍（已恢復原本 MIDI 靜音設定），準備好撳綠色「▶ 開始」落手彈！', 'ok');
    }
  }

  function toggleTempoDemo() {
    if (st.demoPreview) stopTempoDemo({ autoStartPractice: false });
    else startTempoDemo();
  }

  // ---- Middle C 拍子延遲互動校準器 ----
  function ensureCalModal() {
    if ($p('prCalModal')) return $p('prCalModal');
    const modal = document.createElement('div');
    modal.id = 'prCalModal';
    modal.className = 'pr-cal-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="pr-cal-card" role="dialog" aria-modal="true">
        <div class="pr-cal-head">
          <h3>🎯 拍子延遲校準（跟拍敲 Middle C）</h3>
          <button type="button" class="pr-btn" id="prCalClose">✕ 關閉</button>
        </div>
        <p class="pr-cal-desc">
          電腦播拍子聲 → 耳仔聽到 → 電鋼琴彈落去傳返電腦，通常會有 <b>80–250ms</b> 時間差，未校準好易全部變橙色拖拍！<br>
          按「<b>▶ 開始校準</b>」後，先聽 1 小節預備拍，再跟住拍子每拍喺電鋼琴敲 <b>Middle C (C4)</b>（3 小節共 12 拍，敲其他鍵或按下面按鈕都得）。
        </p>
        <div class="pr-cal-beats" id="prCalBeats"></div>
        <div class="pr-cal-phase" id="prCalPhase">準備好撳「▶ 開始校準」跟拍敲 Middle C</div>
        <button type="button" class="pr-cal-pad" id="prCalPad">🎹 敲電鋼琴 Middle C (C4) ／ 或按鍵盤 C / 空白鍵 ／ 或點呢度打拍</button>
        <div class="pr-cal-taps" id="prCalTaps"></div>
        <div class="pr-cal-result" id="prCalResult" hidden></div>
        <div class="pr-cal-manual">
          <span>手動微調補償：</span>
          <input type="range" id="prCalSlider" min="-100" max="450" step="5" value="0">
          <b id="prCalVal">0 ms</b>
          <button type="button" class="pr-btn" id="prCalZero" title="重設延遲補償為 0ms">重設 0ms</button>
        </div>
        <div class="pr-cal-actions">
          <button type="button" class="pr-btn primary" id="prCalStartBtn">▶ 開始校準（敲 Middle C）</button>
          <button type="button" class="pr-btn" id="prCalDemoBtn" title="播一次完整 MIDI＋拍子機，等你 Get 到節奏感先開始練">🎧 聽 MIDI 跟拍示範</button>
          <button type="button" class="pr-btn primary" id="prCalGoPracticeBtn" hidden>▶ 即刻開始跟拍練習</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.onclick = e => { if (e.target === modal) closeCalibrator(); };
    $p('prCalClose').onclick = () => closeCalibrator();
    $p('prCalStartBtn').onclick = () => st.cal.running ? stopCalibrationRun(true) : startCalibrationRun();
    $p('prCalPad').onpointerdown = e => { e.preventDefault(); if (st.cal.running) onCalibrateTap(60, 'screen'); };
    $p('prCalSlider').oninput = e => setLatencyOffsetMs(+e.target.value, true);
    $p('prCalZero').onclick = () => {
      setLatencyOffsetMs(0, true);
      if ($p('prCalResult')) $p('prCalResult').hidden = true;
    };
    $p('prCalDemoBtn').onclick = () => {
      closeCalibrator();
      startTempoDemo();
    };
    $p('prCalGoPracticeBtn').onclick = () => {
      closeCalibrator();
      startRun();
    };
    return modal;
  }

  function renderCalBeatDots(B, activeIdx) {
    const host = $p('prCalBeats');
    if (!host) return;
    if (host.children.length !== B) {
      host.innerHTML = Array.from({ length: B }, (_, i) => `<div class="pr-cal-dot">${i + 1}</div>`).join('');
    }
    [...host.children].forEach((el, i) => {
      el.classList.toggle('on', i === activeIdx);
      el.classList.toggle('downbeat', i === 0 && i === activeIdx);
    });
  }

  function openCalibrator() {
    if (!S.arr) return;
    stopTempoDemo({ silent: true });
    stopRun(true);
    ensureCalModal();
    const B = S.arr.B || 4;
    st.cal.open = true;
    st.cal.running = false;
    st.cal.B = B;
    renderCalBeatDots(B, -1);
    if ($p('prCalTaps')) $p('prCalTaps').innerHTML = '';
    if ($p('prCalResult')) {
      if (st.latencyCalibrated) {
        const ms = st.latencyOffsetMs || 0;
        $p('prCalResult').hidden = false;
        $p('prCalResult').innerHTML = `目前延遲補償：<b>${ms > 0 ? '+' : ''}${ms} ms</b>（可按「▶ 開始校準」重新敲 Middle C 測量，或先按「🎧 聽 MIDI 跟拍示範」熱身）`;
      } else {
        $p('prCalResult').hidden = true;
      }
    }
    if ($p('prCalPhase')) $p('prCalPhase').textContent = `準備好撳「▶ 開始校準」，聽 1 小節預備拍後每拍敲 Middle C (C4)（共 ${B * 3} 拍）`;
    if ($p('prCalStartBtn')) $p('prCalStartBtn').textContent = '▶ 開始校準（敲 Middle C）';
    if ($p('prCalGoPracticeBtn')) $p('prCalGoPracticeBtn').hidden = !st.latencyCalibrated;
    syncLatencyUI();
    $p('prCalModal').hidden = false;
  }

  function closeCalibrator() {
    if (!st.cal.open) return;
    stopCalibrationRun(true);
    st.cal.open = false;
    if ($p('prCalModal')) $p('prCalModal').hidden = true;
  }

  async function startCalibrationRun() {
    if (!S.arr) return;
    stopCalibrationRun(true);
    AudioUnlock.kick();
    try { await Tone.start(); } catch (e) {}

    const B = S.arr.B || 4;
    const rawBpm = Math.round((S.arr.bpm || 90) * (st.speed || 0.75));
    const calBpm = Math.max(60, Math.min(120, rawBpm || 84));
    const spq = 60 / calBpm;
    const totalBars = 4; // 第 1 小節預備熱身 + 第 2–4 小節正式採樣
    const totalBeats = B * totalBars;

    st.cal.running = true;
    st.cal.B = B;
    st.cal.bpm = calBpm;
    st.cal.spq = spq;
    st.cal.totalBeats = totalBeats;
    st.cal.samples = [];
    st.cal.tappedBeats = new Set();
    st.cal.prevBpm = T().bpm.value;
    st.cal.prevTicks = T().ticks;
    st.cal.prevDestMute = null;

    const isFlash = !!(window.TunerFlash && TunerFlash.flashOn && !S.metronome);
    const useWoodblock = !isFlash && (!!S._softWoodblock || (window.MidiSoundPref && MidiSoundPref.muteComputerMidi)) && typeof window.playSoftWoodblock === 'function';
    if (!isFlash && !useWoodblock) {
      try {
        if (typeof Tone !== 'undefined' && Tone.getDestination) {
          st.cal.prevDestMute = !!Tone.getDestination().mute;
          if (st.cal.prevDestMute) Tone.getDestination().mute = false;
        }
      } catch (e) {}
      st.cal.clickSynth = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 }, volume: -6 }).toDestination();
    }

    if ($p('prCalTaps')) $p('prCalTaps').innerHTML = '';
    if ($p('prCalResult')) $p('prCalResult').hidden = true;
    if ($p('prCalStartBtn')) $p('prCalStartBtn').textContent = '■ 停止校準';
    if ($p('prCalPhase')) $p('prCalPhase').textContent = `🎧 預備小節（${calBpm} BPM）… 先聽穩拍子，下個「1」開始敲 Middle C！`;

    try { T().stop(); } catch (e) {}
    if (part) try { part.mute = true; } catch (e) {}
    if (metroLoop) try { metroLoop.mute = true; } catch (e) {}
    T().ticks = 0;
    T().bpm.value = calBpm;

    st.cal.loop = new Tone.Loop(time => {
      if (!st.cal.running) return;
      const beat = Math.round(T().getTicksAtTime(time) / T().PPQ);
      if (beat >= totalBeats) {
        Tone.Draw.schedule(() => {
          if (st.cal.running) finishCalibrationRun();
        }, time + spq * 0.45);
        return;
      }
      const inBar = beat % B;
      const barNum = Math.floor(beat / B) + 1;
      if (useWoodblock) {
        window.playSoftWoodblock(inBar === 0, time);
      } else if (st.cal.clickSynth) {
        try { st.cal.clickSynth.triggerAttackRelease(inBar === 0 ? 'C6' : 'G5', '32n', time); } catch (e) {}
      }
      Tone.Draw.schedule(() => {
        if (!st.cal.running) return;
        renderCalBeatDots(B, inBar);
        if (isFlash && window.TunerFlash) TunerFlash.pulseBeat(inBar === 0);
        const phaseEl = $p('prCalPhase');
        if (phaseEl) {
          if (barNum === 1) {
            phaseEl.textContent = `🎧 第 1 小節預備拍：${inBar + 1} / ${B}（下個「1」開始每拍敲 Middle C！）`;
          } else {
            phaseEl.textContent = `🎹 第 ${barNum - 1}/3 校準小節：跟拍敲 Middle C（已採樣 ${st.cal.samples.length} / ${B * 3} 拍）`;
          }
        }
      }, time);
    }, '4n').start(0);

    T().start('+0.06');
  }

  function onCalibrateTap(pitch, source) {
    if (!st.cal.open || !st.cal.running) return;
    const rawQ = T().ticks / T().PPQ;
    const B = st.cal.B || 4;
    const spq = st.cal.spq || 0.7;
    const totalBeats = st.cal.totalBeats || (B * 4);

    const pad = $p('prCalPad');
    if (pad) {
      pad.classList.add('hit');
      setTimeout(() => pad.classList.remove('hit'), 110);
    }

    // 預備小節內嘅熱身敲擊只閃燈，唔計入延遲統計
    if (rawQ < B - 0.35) {
      if ($p('prCalPhase')) $p('prCalPhase').textContent = `👍 收到熱身敲擊（${pitch === 60 ? 'Middle C' : noteName(pitch)}）！下個「1」正式開始採樣`;
      return;
    }

    // 喺 [B, totalBeats - 1] 入面搵最合理嘅目標拍 k（容許 -160ms 至 +480ms，避免高延遲或快歌 wrap-around！）
    let bestK = -1, bestErrMs = 0, bestScore = Infinity;
    for (let k = B; k < totalBeats; k++) {
      const errMs = (rawQ - k) * spq * 1000;
      if (errMs >= -160 && errMs <= 480) {
        const sc = Math.abs(errMs - 110);
        if (sc < bestScore) {
          bestScore = sc;
          bestK = k;
          bestErrMs = Math.round(errMs);
        }
      }
    }
    if (bestK < 0 || st.cal.tappedBeats.has(bestK)) return;
    st.cal.tappedBeats.add(bestK);
    st.cal.samples.push(bestErrMs);

    const host = $p('prCalTaps');
    if (host) {
      const chip = document.createElement('span');
      chip.className = 'pr-cal-chip' + (Math.abs(bestErrMs) > 360 ? ' warn' : '');
      const kLabel = pitch === 60 ? 'C4' : noteName(pitch);
      chip.textContent = `#${st.cal.samples.length} ${kLabel} ${bestErrMs > 0 ? '+' : ''}${bestErrMs}ms`;
      host.appendChild(chip);
    }
    if ($p('prCalPhase')) {
      $p('prCalPhase').textContent = `🎹 收到 ${pitch === 60 ? 'Middle C' : noteName(pitch)}（${bestErrMs > 0 ? '+' : ''}${bestErrMs}ms）· 已採樣 ${st.cal.samples.length} / ${B * 3} 拍`;
    }
  }

  function stopCalibrationRun(aborted) {
    if (st.cal.loop) {
      try { st.cal.loop.stop(); st.cal.loop.dispose(); } catch (e) {}
      st.cal.loop = null;
    }
    if (st.cal.clickSynth) {
      try { st.cal.clickSynth.dispose(); } catch (e) {}
      st.cal.clickSynth = null;
    }
    if (st.cal.prevDestMute != null) {
      try { if (typeof Tone !== 'undefined' && Tone.getDestination) Tone.getDestination().mute = !!st.cal.prevDestMute; } catch (e) {}
      st.cal.prevDestMute = null;
    }
    if (st.cal.running) {
      st.cal.running = false;
      try { T().stop(); } catch (e) {}
      if (part) try { part.mute = false; } catch (e) {}
      if (metroLoop) try { metroLoop.mute = false; } catch (e) {}
      if (typeof st.cal.prevBpm === 'number' && isFinite(st.cal.prevBpm)) {
        try { T().bpm.value = st.cal.prevBpm; } catch (e) {}
      }
      if (typeof st.cal.prevTicks === 'number' && isFinite(st.cal.prevTicks)) {
        try { T().ticks = st.cal.prevTicks; } catch (e) {}
      }
    }
    renderCalBeatDots(st.cal.B || 4, -1);
    if ($p('prCalStartBtn')) $p('prCalStartBtn').textContent = '▶ 重新校準（敲 Middle C）';
    if (aborted && $p('prCalPhase') && st.cal.open) {
      $p('prCalPhase').textContent = '已停止校準（可隨時再按「▶ 重新校準」）';
    }
  }

  function finishCalibrationRun() {
    const raw = (st.cal.samples || []).slice().sort((a, b) => a - b);
    stopCalibrationRun(false);
    const resEl = $p('prCalResult');
    if (raw.length < 4) {
      if ($p('prCalPhase')) $p('prCalPhase').textContent = `⚠ 只收到 ${raw.length} 下敲擊（最少需要 4 拍），請再按一次「▶ 重新校準」`;
      if (resEl) {
        resEl.hidden = false;
        resEl.innerHTML = '未收到足夠拍點：請確保電鋼琴 USB MIDI 已連接（或直接按鍵盤 C / 空白鍵 / 畫面綠色按鈕跟拍敲擊）。';
      }
      return;
    }
    // 剔除極端異常值（去頭尾 15% ＋ 中位數 ±95ms 濾波）
    const mid = raw[Math.floor(raw.length / 2)];
    let clean = raw.filter(x => Math.abs(x - mid) <= 95);
    if (clean.length < 3) clean = raw.slice(1, raw.length - 1);
    if (!clean.length) clean = raw;
    const avgMs = Math.round(clean.reduce((a, b) => a + b, 0) / clean.length);
    const spreadMs = Math.round(clean.reduce((a, b) => a + Math.abs(b - avgMs), 0) / clean.length);

    setLatencyOffsetMs(avgMs, true);
    const sign = avgMs > 0 ? '+' : '';
    const qualTxt = spreadMs <= 28 ? '極穩（專業級）' : (spreadMs <= 50 ? '良好' : '略飄（可重測一次更準）');
    if ($p('prCalPhase')) $p('prCalPhase').textContent = `✅ 校準完成！已自動套用延遲補償 ${sign}${avgMs} ms`;
    if (resEl) {
      resEl.hidden = false;
      resEl.innerHTML = `
        <b>✅ 校準成功！系統來回延遲 = ${sign}${avgMs} ms</b>（採用 ${clean.length}/${raw.length} 拍 · 穩定度 ±${spreadMs} ms · ${qualTxt}）<br>
        已自動永久儲存並套用去所有跟拍模式（Stage 2B / Stage 5A / Stage 6 / 普通跟拍）！<br>
        💡 <b>建議下一步：</b>先按「<b>🎧 聽 MIDI 跟拍示範</b>」聽幾小節 Get 返個節奏感，再按「<b>▶ 即刻開始跟拍練習</b>」就會彈出好多綠色準拍！
      `;
    }
    if ($p('prCalGoPracticeBtn')) $p('prCalGoPracticeBtn').hidden = false;
    if (window.VoiceCoach) {
      VoiceCoach.speak(`校準完成！已幫你補償 ${Math.abs(avgMs)} 毫秒延遲。建議先聽幾小節示範跟拍，Get 到節奏感再正式開練！`, { level: 'cue', important: true });
    }
  }


  /* ==================== v87 起音解鎖守衛 ＋ 慣性衝過第 5–6 節尾音濾波器 ==================== */
  function isCurrentBarBlind(bar0) {
    return !!(window.MemoryStage && MemoryStage.active && typeof MemoryStage.isBlindBar === 'function' && MemoryStage.isBlindBar(bar0));
  }

  function buildOverrunStepsAfterBar(prevBarB, hadSeam) {
    const steps = [];
    const pitchSet = new Set();
    if (!S.arr) return { steps, pitchSet };
    const B = S.arr.B || 4;
    const maxB = S.arr.totalBars || 1;
    if (prevBarB >= maxB) return { steps, pitchSet };

    const qMin = prevBarB * B + (hadSeam ? 0.12 : -EPS);
    const qMax = Math.min(maxB, prevBarB + 2.5) * B + EPS;
    const { rh, lh } = getHandSourceLists();
    const raw = [];
    for (const n of rh) {
      const q = n.s / 4;
      if (q >= qMin && q < qMax) raw.push({ q, pitch: n.pitch });
    }
    for (const n of lh) {
      const q = n.s / 4;
      if (q >= qMin && q < qMax) raw.push({ q, pitch: n.pitch });
    }
    raw.sort((a, b) => a.q - b.q || a.pitch - b.pitch);
    for (const item of raw) {
      pitchSet.add(item.pitch);
      const last = steps[steps.length - 1];
      if (last && Math.abs(item.q - last.q) <= 0.05) {
        last.pitches.add(item.pitch);
      } else {
        steps.push({ q: item.q, pitches: new Set([item.pitch]) });
      }
    }
    return { steps, pitchSet };
  }

  function captureOverrunFromCurrentRange() {
    if (!S.arr || st.mode !== 'wait') {
      st.lastOverrun = null;
      return;
    }
    const [, bB] = rangeBars();
    const maxB = S.arr.totalBars || 1;
    const hadSeam = !!(st.loopOn && st.seamNote && bB < maxB);
    const { steps, pitchSet } = buildOverrunStepsAfterBar(bB, hadSeam);
    st.lastOverrun = {
      at: performance.now(),
      prevBarB: bB,
      steps,
      pitchSet,
      cursor: 0
    };
  }

  function matchOverrunStep(ov, pitch) {
    if (!ov || !ov.steps || !ov.steps.length) return -1;
    const hi = Math.min(ov.steps.length - 1, (ov.cursor || 0) + 2);
    for (let k = ov.cursor || 0; k <= hi; k++) {
      for (const p of ov.steps[k].pitches) {
        if (pitchMatches(pitch, p)) return k;
      }
    }
    return -1;
  }

  function armStartNoteGuard() {
    if (st.mode !== 'wait' || !st.steps.length) {
      st.startGuard = null;
      return;
    }
    const now = performance.now();
    const ov = (st.lastOverrun && (now - st.lastOverrun.at) < 12000) ? st.lastOverrun : null;
    const strictBlind = !!(window.MemoryStage && MemoryStage.active && typeof MemoryStage.isStrictBlindStart === 'function' && MemoryStage.isStrictBlindStart());
    st.startGuard = {
      active: true,
      armedAt: now,
      hadPause: false,
      strictBlindStart: strictBlind,
      overrun: ov ? { steps: ov.steps, pitchSet: ov.pitchSet, cursor: ov.cursor || 0 } : null,
      ignoredCount: 0
    };
    updateWaitPrompt();
  }

  async function startRun(runOpts) {
    if (!S.arr) { alert('請先匯入樂譜、上載音頻或撳「示範」。'); return; }
    if (st.cal.open) closeCalibrator();
    if (st.demoPreview) stopTempoDemo({ silent: true });
    AudioUnlock.kick();
    await ensureSampler();
    clearCountInTimers();
    clearAccompTimers();

    if (S.mode !== 'score') setMode('score', true);
    if (!st.steps.length) rebuildTargets();
    if (!st.steps.length) return;

    if (window.VoiceCoach) VoiceCoach.unlock();
    st.inTransition = false;
    // v82 修復：Stage 6 舞台全盲重考時，不論撳頂部開始掣、陪練開始掣定空白鍵，都自動重新掛上正式比賽「一 Take 過」標記！
    if (window.MemoryStage && MemoryStage.active && MemoryStage.stage === 6 && !st.oneTakeExam) {
      st.oneTakeExam = { goalMode: 'comp', autoPdf: true };
      st.autoReport = true;
      st.countIn = true;
      syncOneTakeUI();
    }
    st.running = true;
    document.body.classList.add('pr-running');
    st.copilot.curChunkIdx = -1;
    st.copilot.chunkErr = 0;
    st.copilot.chunkStall = 0;
    st.copilot.stepEnteredAt = performance.now();
    updateStartBtn();
    syncFloatDockUI();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onRunStateChanged === 'function') MemoryStage.onRunStateChanged(true);
    if (typeof window.syncPureFloatDot === 'function') window.syncPureFloatDot();
    if (st.autoPure && typeof window.setPureMode === 'function') {
      st._pureByStart = true;
      window.setPureMode(true);
    }

    if (st.mode === 'wait') {
      if (S.playing) pause();
      S._prMute = new Set();
      if (st.stepIdx >= st.steps.length || st.stepIdx === 0) {
        st.stepIdx = 0;
        st.noteMarks.clear();
        st.passHit = 0; st.passTotal = st.tempoNotes.length; st.passWrong = 0;
        st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
      } else if (!st.passStartAt) {
        st.passStartAt = performance.now();
      }
      const wantsGuard = !!(runOpts && runOpts.armGuard && st.stepIdx === 0);
      if (wantsGuard) {
        armStartNoteGuard();
        enterWaitStep(st.stepIdx, false);
      } else {
        st.startGuard = null;
        enterWaitStep(st.stepIdx, true);
        setFeedback(st.waitFlow === 'strict' ? '🔒 嚴格逐音跟練：彈啱高亮琴鍵前進（或按 → 跳過）' : '🎯 逐音跟練進行中：彈啱即推進；即使彈錯繼續彈後面亦會自動追譜唔會棘死', 'info');
      }
    } else {
      applyPracticeMute();
      const [bA] = rangeBars();
      const startQ = toPlayQ((bA - 1) * S.arr.B);
      for (const tn of st.tempoNotes) {
        tn.status = 'pending';
        tn.dtMs = null;
        st.noteMarks.delete(tn.id);
      }
      st.passHit = 0; st.passTotal = st.tempoNotes.length; st.passWrong = 0;
      st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
      paintScoreMarks();

      if ($p('prMetro')) {
        S.metronome = !!$p('prMetro').checked;
        if ($p('metro')) $p('metro').checked = S.metronome;
      }
      S.speed = st.speed;
      buildPart();
      seekQ(startQ);
      highlight(startQ);

      if (window.VoiceCoach && typeof VoiceCoach.cancelPendingResume === 'function') VoiceCoach.cancelPendingResume();
      if (st.countIn) {
        runCountIn(songStartAudioTime => {
          if (!st.running || !st.active || st.mode !== 'tempo') return;
          play(songStartAudioTime);
          setFeedback('🎵 跟拍陪練進行中：跟住節拍彈！', 'info');
        });
      } else {
        await play();
        setFeedback('🎵 跟拍陪練進行中：跟住節拍彈！', 'info');
      }
    }
  }

  function runCountIn(onDone) {
    clearCountInTimers();
    st.countingIn = true;
    const B = S.arr.B || 4;
    const beatSec = 60 / (S.arr.bpm * st.speed);
    const beatMs = beatSec * 1000;
    const isSilentFlash = !!(window.TunerFlash && TunerFlash.flashOn && !S.metronome);
    const useWoodblock = !isSilentFlash && !!S._softWoodblock && typeof window.playSoftWoodblock === 'function';
    const click = (!isSilentFlash && !useWoodblock)
      ? new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 }, volume: -6 }).toDestination()
      : null;
    st.countInSynth = click;

    // v86 音訊時鐘精準對齊預備拍：將預備拍 1–4 同歌曲第 1 拍排喺同一條 WebAudio 時間線上，徹底消除 Beat 4→Beat 1 100ms 斷拍！
    const rawCtx = (typeof Tone !== 'undefined' && Tone.getContext) ? (Tone.getContext().rawContext || Tone.getContext()._context) : null;
    const lookAhead = (typeof Tone !== 'undefined' && Tone.getContext && typeof Tone.getContext().lookAhead === 'number') ? Tone.getContext().lookAhead : 0.1;
    const t0 = rawCtx ? (rawCtx.currentTime + Math.max(0.08, lookAhead)) : null;
    const songStartT = t0 != null ? (t0 + B * beatSec) : undefined;
    const modeTag = isSilentFlash ? '💡 閃光預備拍' : (useWoodblock ? '🪵 柔和木魚預備拍' : '預備拍');

    for (let i = 0; i < B; i++) {
      const beatT = t0 != null ? (t0 + i * beatSec) : null;
      if (beatT != null) {
        if (useWoodblock) window.playSoftWoodblock(i === 0, beatT);
        else if (click) try { click.triggerAttackRelease(i === 0 ? 'C6' : 'G5', '32n', beatT); } catch (e) {}
      }
      const delayMs = beatT != null ? Math.max(0, Math.round((beatT - rawCtx.currentTime) * 1000)) : Math.round(i * beatMs);
      const tid = setTimeout(() => {
        if (!st.countingIn) return;
        showCountInBanner(String(i + 1), `${modeTag}（${Math.round(st.speed * 100)}% 速度）`);
        if (window.TunerFlash && TunerFlash.flashOn) TunerFlash.pulseBeat(i === 0);
        if (beatT == null) {
          if (useWoodblock) window.playSoftWoodblock(i === 0);
          else if (click) try { click.triggerAttackRelease(i === 0 ? 'C6' : 'G5', '32n'); } catch (e) {}
        }
      }, delayMs);
      st.countInTimers.push(tid);
    }

    const startLeadMs = songStartT != null
      ? Math.max(40, Math.round((songStartT - rawCtx.currentTime - Math.max(0.06, lookAhead * 0.85)) * 1000))
      : Math.round(B * beatMs);
    const hideBannerMs = songStartT != null
      ? Math.max(startLeadMs, Math.round((songStartT - rawCtx.currentTime) * 1000))
      : Math.round(B * beatMs);

    const endTid = setTimeout(() => {
      if (!st.countingIn) return;
      st.countingIn = false;
      onDone(songStartT);
    }, startLeadMs);
    st.countInTimers.push(endTid);

    const hideTid = setTimeout(() => {
      hideCountInBanner();
      if (st.countInSynth === click) st.countInSynth = null;
      if (click) try { click.dispose(); } catch (e) {}
    }, hideBannerMs);
    st.countInTimers.push(hideTid);
  }

  function stopRun(silent, keepVoice) {
    clearCountInTimers();
    clearAccompTimers();
    st.heldKeys.clear();
    st.startGuard = null;
    st.inTransition = false;
    st.running = false;
    document.body.classList.remove('pr-running');
    updateStartBtn();
    syncFloatDockUI();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onRunStateChanged === 'function') MemoryStage.onRunStateChanged(false);
    if (typeof window.syncPureFloatDot === 'function') window.syncPureFloatDot();
    if (S.playing) pause();
    if (!silent && st._pureByStart && typeof window.setPureMode === 'function') {
      st._pureByStart = false;
      window.setPureMode(false);
    }
    if (silent) {
      if (!keepVoice && window.VoiceCoach) VoiceCoach.stop(false);
    } else {
      setFeedback('已暫停陪練（按 Space 繼續）', 'info');
      if (window.VoiceCoach && VoiceCoach.mode === 'coach' && st.passEvents.length >= 6) {
        const diag = VoiceCoach.analyzePassForCoaching({ events: st.passEvents });
        const tip = VoiceCoach.buildTechniqueTipHK(diag, { acc: Math.round((st.passHit / Math.max(1, st.passHit + st.passWrong)) * 100), speed: st.speed });
        if (tip) VoiceCoach.speak(tip, { level: 'coach' });
      }
    }
  }

  function restartRun() {
    const was = st.running;
    stopRun(true);
    st.noteMarks.clear();
    st.stepIdx = 0;
    st.hitInStep.clear();
    st.stepHadErr = false;
    st.passHit = 0; st.passWrong = 0;
    st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = 0;
    rebuildTargets();
    paintScoreMarks();
    if (was || st.active) startRun();
  }

  function updateStartBtn() {
    const b = $p('prStart');
    if (!b) return;
    b.classList.toggle('running', st.running);
    b.classList.toggle('primary', !st.running);
    b.textContent = st.running ? '❚❚ 暫停陪練' : '▶ 開始陪練';
  }

  function enterWaitStep(idx, playAccompNow) {
    clearAccompTimers();
    st.stepIdx = idx;
    st.hitInStep.clear();
    st.hitGraceInStep.clear();
    st.stepHadErr = false;
    st.stepWrongCount = 0;
    st.lookaheadTrail = [];
    const cur = st.steps[idx];
    if (!cur) return;

    st.waitDisplayQ = cur.q;
    const nowEws = performance.now();
    const prevStep = idx > 0 ? st.steps[idx - 1] : null;
    const dqStep = prevStep ? Math.max(0.5, effQ(cur.q) - effQ(prevStep.q)) : 1;
    const expStepMs = dqStep * (60000 / Math.max(20, ((S.arr && S.arr.bpm) || 90) * (st.speed || 1)));
    const dynStallMs = Math.max(3000, expStepMs * 2.15 + 750);
    const stallFlag = !!(st.running && idx > 0 && st.copilot.stepEnteredAt > 0 && (nowEws - st.copilot.stepEnteredAt) > dynStallMs);
    st.copilot.stepEnteredAt = nowEws;
    copilotTrackProgress(cur.bar + 1, false, stallFlag);
    if (stallFlag && window.MemoryStage && MemoryStage.active) MemoryStage.onPeekNeeded(cur.bar, 'stall');
    if (st.running && window.MemoryStage && MemoryStage.active && typeof MemoryStage.onPlayheadProgress === 'function') {
      const [rbA, rbB] = rangeBars();
      MemoryStage.onPlayheadProgress(cur.bar, rbA - 1, rbB - 1);
    }
    highlight(toPlayQ(cur.q));
    updateWaitPrompt();
    paintScoreMarks();
    syncFloatDockUI();

    if (cur.targets.length && typeof window.kbEnsureVisible === 'function') {
      const curPs = cur.targets.map(t => t.pitch).concat(cur.gracePitches || []);
      const futurePs = st.steps.slice(idx + 1, idx + 36).map(sp => sp.targets.map(t => t.pitch).concat(sp.gracePitches || []));
      try { window.kbEnsureVisible(curPs, futurePs); } catch (e) {}
    }

    if (playAccompNow && cur.accomp.length && sampler) {
      const spq = 60 / (S.arr.bpm * st.speed);
      for (const a of cur.accomp) {
        try {
          const dur = Math.max(0.12, Math.min(2.0, (a.e - a.q) * spq));
          sampler.triggerAttackRelease(Tone.Frequency(a.pitch, 'midi').toNote(), dur, undefined, Math.min(0.85, (a.vel || 65) / 127));
        } catch (e) {}
      }
    }
  }

  function scheduleBetweenAccomp(qFrom, qTo) {
    if (!sampler || st.hand === 'both') return;
    const spq = 60 / (S.arr.bpm * st.speed);
    const mids = st.allAccomp.filter(a => a.q > qFrom + 0.02 && a.q < qTo - 0.02);
    for (const a of mids) {
      const delayMs = Math.max(10, Math.round((effQ(a.q) - effQ(qFrom)) * spq * 1000));
      const tid = setTimeout(() => {
        if (!st.running) return;
        try {
          const dur = Math.max(0.12, Math.min(1.8, (effQ(a.e) - effQ(a.q)) * spq));
          sampler.triggerAttackRelease(Tone.Frequency(a.pitch, 'midi').toNote(), dur, undefined, Math.min(0.8, (a.vel || 62) / 127));
        } catch (e) {}
      }, delayMs);
      st.accompTimers.push(tid);
    }
  }

  function buildPassSnapshot(completed) {
    const [bA, bB] = rangeBars();
    const events = st.passEvents.length ? st.passEvents.slice() : st.eventLog.slice();
    return {
      source: 'practice',
      completed: !!completed,
      title: (S && S.title) || '未命名',
      mode: st.mode,
      hand: st.hand,
      speed: st.speed,
      loopOn: st.loopOn,
      range: [bA, bB],
      bpm: (S && S.arr && S.arr.bpm) || 100,
      B: (S && S.arr && S.arr.B) || 4,
      swing: activeSwing(),
      meterBeatType: (S && S.arr && S.arr.meter && S.arr.meter.beatType) || 4,
      totalBars: (S && S.arr && S.arr.totalBars) || 1,
      dyn: (S && S.arr && S.arr.dyn) ? S.arr.dyn.slice() : [],
      skips: st.passSkips || 0,
      targets: st.tempoNotes.map(n => ({
        id: n.id, pitch: n.pitch, hand: n.hand, q: n.q, e: n.e, bar: n.bar, vel: n.vel || 75, stacc: !!n.stacc, orn: n.orn || null
      })),
      chords: (S && S.arr && S.arr.chords) ? S.arr.chords : [],
      pedalEvents: st.passPedalEvents.length ? st.passPedalEvents.slice() : st.pedalEvents.slice(),
      stats: { ...st.stats, passHit: st.passHit, passWrong: st.passWrong, passTotal: st.tempoNotes.length },
      barErrors: Object.fromEntries(st.barErrors),
      events,
      ts: Date.now()
    };
  }

  function finishPass() {
    captureOverrunFromCurrentRange();
    st.startGuard = null;
    const acc = Math.round((st.passHit / Math.max(1, st.passHit + st.passWrong)) * 100);
    st.stats.loops++;

    let msg = `🎉 完成呢段！今次準確率 ${acc}%`;
    let speedBumpedTo = null;
    if (st.loopOn && st.autoSpeed && acc >= 85 && st.speed < 1.25 - 1e-4) {
      const nextSpd = Math.min(1.25, Math.round((st.speed + 0.05) * 100) / 100);
      setPracticeSpeed(nextSpd);
      speedBumpedTo = nextSpd;
      msg += ` → 自動遞增速至 ${Math.round(nextSpd * 100)}%！`;
    }
    setFeedback(msg, 'ok');
    updateStatsUI();
    renderWeakBars();

    const passSnap = buildPassSnapshot(true);
    st.lastPassSnapshot = passSnap;
    const shouldAutoReport = !!(window.Assess && st.autoReport && passSnap.events.length > 0);

    let memVoiceOverride = null;
    if (window.MemoryStage && MemoryStage.active) {
      if (typeof MemoryStage.onPlayheadProgress === 'function') {
        const [rbA, rbB] = rangeBars();
        MemoryStage.onPlayheadProgress(rbB, rbA - 1, rbB - 1);
      }
      const memRes = MemoryStage.onPassFinished(passSnap, {
        acc,
        wrong: st.passWrong,
        loopOn: st.loopOn,
        range: rangeBars(),
        mode: st.mode,
        hand: st.hand,
        speed: st.speed,
        oneTake: !!st.oneTakeExam
      });
      if (memRes && memRes.voiceOverride) memVoiceOverride = memRes.voiceOverride;
      if (memRes && memRes.handled) {
        // Stage 1–5：背景靜默更新五維評測與進步曲線（絕唔自動彈出計分表打斷背譜節奏，隨時可手動撳「📊 練琴報告」查看）
        if (window.Assess && passSnap.events.length > 0) {
          Assess.onPracticePassDone(passSnap, { autoOpen: false, fromLoop: st.loopOn });
        }
        if (memRes.feedback) setFeedback(memRes.feedback, memRes.fbKind || 'ok');
        if (memRes.restartLoop) {
          if (st.mode === 'wait') {
            st.running = false;
            st.inTransition = true;
            const tid = setTimeout(() => {
              st.inTransition = false;
              if (!st.active) return;
              st.running = true;
              document.body.classList.add('pr-running');
              st.noteMarks.clear();
              st.passHit = 0; st.passWrong = 0;
              st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
              if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.resetClearedBars === 'function') MemoryStage.resetClearedBars();
              armStartNoteGuard();
              enterWaitStep(0, false);
              updateStartBtn();
            }, 720);
            st.accompTimers.push(tid);
          } else {
            const [bA] = rangeBars();
            const startQ = toPlayQ((bA - 1) * S.arr.B);
            for (const tn of st.tempoNotes) { tn.status = 'pending'; tn.dtMs = null; st.noteMarks.delete(tn.id); }
            st.passHit = 0; st.passWrong = 0;
            st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
            paintScoreMarks();
            seekQ(startQ);
            highlight(startQ);
          }
        } else if (memRes.resetToStart) {
          stopRun(true, true);
          st.noteMarks.clear();
          st.stepIdx = 0;
          st.hitInStep.clear();
          st.hitGraceInStep.clear();
          st.stepHadErr = false;
          st.passHit = 0; st.passWrong = 0;
          st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = 0;
          rebuildTargets();
          if (S.arr) {
            const [rbA] = rangeBars();
            const startQ0 = toPlayQ((rbA - 1) * S.arr.B);
            try { seekQ(startQ0); highlight(startQ0); } catch (e) {}
            if (typeof window.ensureSystemView === 'function') {
              window.ensureSystemView(rbA - 1, { force: true, loopRange: getLoopBarRange() });
            }
          }
          if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.resetClearedBars === 'function') {
            MemoryStage.resetClearedBars();
          }
          paintScoreMarks();
          if (memRes.feedback) setTargetPrompt(memRes.feedback);
          if (memRes.pendingTransition) st.inTransition = true;
        } else if (memRes.pendingTransition) {
          stopRun(true, true);
          st.inTransition = true;
        }
        if (memRes.voice && !memRes.suppressVoice && window.VoiceCoach) {
          VoiceCoach.speak(memRes.voice, { level: 'cue', important: memRes.important !== false, allowRepeat: true });
        }
        return;
      }
    }

    if (st.loopOn && st.chunkCtrl === 'ladder' && st.ladder.stages.length && !st.oneTakeExam) {
      const curLadStage = st.ladder.stages[st.ladder.stageIdx] || { barA: st.loopA, barB: st.loopB, goal: 3 };
      const ladRes = advanceChunkLadderState(st.ladder, acc, st.passWrong);
      st.ladder = ladRes.state;
      setFeedback(ladRes.message, ladRes.outcome === 'reset' ? 'err' : 'ok');
      if (window.VoiceCoach) {
        const line = VoiceCoach.buildPassCoaching(passSnap, {
          acc, speed: st.speed, loopOn: true,
          barA: curLadStage.barA, barB: curLadStage.barB,
          ladderOutcome: ladRes.outcome,
          streak: st.ladder.streak,
          goal: curLadStage.goal,
          nextStage: st.ladder.stages[st.ladder.stageIdx]
        });
        if (line) VoiceCoach.speak(line, { level: 'cue', important: true, allowRepeat: true });
      }
      syncLadderUI();
      syncFloatDockUI();
      if (window.Assess && passSnap.events.length > 0) {
        Assess.onPracticePassDone(passSnap, { autoOpen: false, fromLoop: true });
      }
      if (ladRes.outcome === 'mastered') {
        stopRun(true);
        if (window.Assess && st.autoReport && passSnap.events.length > 0) {
          Assess.onPracticePassDone(passSnap, { autoOpen: true, fromLoop: false });
        }
        return;
      }
      const nextStage = st.ladder.stages[st.ladder.stageIdx];
      if (ladRes.outcome === 'stage_up' && nextStage) {
        st.running = false;
        st.inTransition = true;
        const tid = setTimeout(() => {
          st.inTransition = false;
          if (!st.active) return;
          applyLoopRange(nextStage.barA, nextStage.barB, { loopOn: true, autoStart: true, fromTransition: true, keepVoice: true });
        }, (window.VoiceCoach && VoiceCoach.mode !== 'off') ? 1350 : 900);
        st.accompTimers.push(tid);
        return;
      }
      if (st.mode === 'wait') {
        st.running = false;
        st.inTransition = true;
        const tid = setTimeout(() => {
          st.inTransition = false;
          if (!st.active) return;
          st.running = true;
          document.body.classList.add('pr-running');
          st.noteMarks.clear();
          st.passHit = 0; st.passWrong = 0;
          st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
          armStartNoteGuard();
          enterWaitStep(0, false);
          updateStartBtn();
        }, 650);
        st.accompTimers.push(tid);
      } else {
        const [bA] = rangeBars();
        const startQ = toPlayQ((bA - 1) * S.arr.B);
        for (const tn of st.tempoNotes) { tn.status = 'pending'; tn.dtMs = null; st.noteMarks.delete(tn.id); }
        st.passHit = 0; st.passWrong = 0;
        st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
        paintScoreMarks();
        seekQ(startQ);
      }
      return;
    }

    if (st.loopOn) {
      if (window.VoiceCoach) {
        const [rbA, rbB] = rangeBars();
        const line = VoiceCoach.buildPassCoaching(passSnap, {
          acc, speed: st.speed, loopOn: true, barA: rbA, barB: rbB,
          loops: st.stats.loops, speedBumpedTo
        });
        if (line) VoiceCoach.speak(line, { level: 'cue', important: true, allowRepeat: true });
      }
      // v68 修正：A-B 循環期間唔會強行叫停彈出報告（只喺背景同步數據俾「📊 練琴報告」隨時查看），讓循環同自動遞增速順暢運作！
      if (window.Assess && passSnap.events.length > 0) {
        Assess.onPracticePassDone(passSnap, { autoOpen: false, fromLoop: true });
      }
      if (st.mode === 'wait') {
        st.running = false;
        st.inTransition = true;
        const tid = setTimeout(() => {
          st.inTransition = false;
          if (!st.active) return;
          st.running = true;
          st.noteMarks.clear();
          st.passHit = 0; st.passWrong = 0;
          st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
          armStartNoteGuard();
          enterWaitStep(0, false);
          updateStartBtn();
        }, 700);
        st.accompTimers.push(tid);
      } else {
        const [bA] = rangeBars();
        const startQ = toPlayQ((bA - 1) * S.arr.B);
        for (const tn of st.tempoNotes) { tn.status = 'pending'; tn.dtMs = null; st.noteMarks.delete(tn.id); }
        st.passHit = 0; st.passWrong = 0;
        st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = performance.now();
        paintScoreMarks();
        seekQ(startQ);
      }
    } else {
      stopRun(true, !!memVoiceOverride);
      setTargetPrompt(`🎉 練習完成！命中 ${st.stats.hit}、錯音 ${st.stats.wrong}、準確率 ${calcOverallAcc()}%`);
      if (window.VoiceCoach) {
        if (memVoiceOverride) {
          VoiceCoach.speak(memVoiceOverride, { level: 'cue', important: true, allowRepeat: true });
        } else {
          const [rbA, rbB] = rangeBars();
          const line = VoiceCoach.buildPassCoaching(passSnap, { acc, speed: st.speed, loopOn: false, barA: rbA, barB: rbB });
          if (line) VoiceCoach.speak(line, { level: 'cue', important: true, allowRepeat: true });
        }
      }
      const otMeta = st.oneTakeExam ? { ...st.oneTakeExam } : null;
      if (otMeta) {
        st.oneTakeExam = null;
        syncOneTakeUI();
      }
      if (window.Assess && (passSnap.events.length > 0 || otMeta)) {
        Assess.onPracticePassDone(passSnap, { autoOpen: otMeta ? true : st.autoReport, fromLoop: false, oneTakeExam: otMeta });
      }
    }
  }

  /* ==================== 4. 實時音符判定引擎 ==================== */
  function pitchMatches(played, target) {
    if (played === target) return true;
    if (st.octTolerant && (played % 12 === target % 12)) return true;
    return false;
  }

  function recordBarError(bar) {
    st.barErrors.set(bar, (st.barErrors.get(bar) || 0) + 1);
    renderWeakBars();
  }

  function markKeyVisual(pitch, color, ms) {
    st.activeKeys.set(pitch, { color, until: performance.now() + (ms || 420) });
  }

  function onInput(pitch, velocity, isDown, source) {
    if (!st.active) return;
    if (!isDown) {
      st.activeKeys.delete(pitch);
      st.heldKeys.delete(pitch);
      const activeEv = st.activeHitEvents.get(pitch);
      if (activeEv && activeEv.tOff == null) {
        const nowOff = performance.now();
        activeEv.tOff = nowOff;
        activeEv.heldMs = Math.max(15, Math.round(nowOff - activeEv.t));
        st.activeHitEvents.delete(pitch);
      }
      if (window.VoiceCoach && typeof VoiceCoach.onKeyRelease === 'function') {
        VoiceCoach.onKeyRelease(st.heldKeys.size, { isTempoPlaying: st.running && st.mode === 'tempo' });
      }
      return;
    }

    const now = performance.now();
    const dtPrevKey = st.lastAnyKeyDownAt ? (now - st.lastAnyKeyDownAt) : 99999;
    st.lastAnyKeyDownAt = now;

    if (source !== 'mic') st.heldKeys.add(pitch);
    if (st.inTransition) {
      // 切換緩衝期內若仲順勢彈緊第 5–6 節尾音，同步推進尾音游標並靜默略過（唔計錯、唔打斷老師！）
      if (st.lastOverrun) {
        const mIdx = matchOverrunStep(st.lastOverrun, pitch);
        if (mIdx >= 0) st.lastOverrun.cursor = mIdx;
      }
      markKeyVisual(pitch, '#facc15', 200);
      return;
    }

    if (!st.running) {
      if (st.mode === 'wait' && st.steps.length) {
        const firstStep = st.steps[st.stepIdx] || st.steps[0];
        const hitsStart = firstStep && (
          firstStep.targets.some(t => pitchMatches(pitch, t.pitch)) ||
          (firstStep.gracePitches || []).some(gp => pitchMatches(pitch, gp))
        );
        // v68：只要準確彈中起音目標，即使極輕柔 pp 落鍵亦正常啟動；僅攔截極輕（<0.04）雜訊或非目標鍵誤揩
        const tooFaint = (source === 'midi' && velocity < 0.04);
        if (!hitsStart || tooFaint) {
          markKeyVisual(pitch, '#facc15', 300);
          const blind0 = firstStep && isCurrentBarBlind(firstStep.bar);
          const want0 = firstStep ? firstStep.targets.map(t => noteName(t.pitch)).join(' + ') : '';
          setFeedback(blind0
            ? `⏸ 尚未開始盲彈（略過 ${noteName(pitch)}）：請直接彈第 ${firstStep.bar + 1} 小節起音開波（唔記得可撳 👂 聽提示）`
            : `⏸ 未開始陪練（略過誤觸 ${noteName(pitch)}）：請彈起音 ${want0} 或撳「▶ 開始陪練」`, 'info');
          return;
        }
        startRun();
      } else {
        markKeyVisual(pitch, '#facc15', 350);
        setFeedback('⏸ 跟拍模式尚未開始：請按「▶ 開始陪練」（或頂部綠色「▶ 開始」／空白鍵）等預備拍完先落手！', 'info');
        if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.notifyTempoNotStarted === 'function') {
          MemoryStage.notifyTempoNotStarted();
        }
        return;
      }
    }
    if (st.countingIn) return;

    // v87 起音解鎖守衛 ＋ 慣性衝過第 5–6 節尾音濾波器（解決循環重開時順勢彈埋後面小節被當第 1 粒音連錯！）
    if (st.mode === 'wait' && st.startGuard && st.startGuard.active && st.stepIdx === 0 && st.steps.length) {
      const g = st.startGuard;
      const firstStep = st.steps[0];
      if (dtPrevKey >= 750) g.hadPause = true;

      if (source === 'midi' && velocity > 0 && velocity < 0.08) {
        markKeyVisual(pitch, '#facc15', 180);
        return;
      }

      const hitsStart = !!(firstStep && (
        firstStep.targets.some(t => pitchMatches(pitch, t.pitch)) ||
        (firstStep.gracePitches || []).some(gp => pitchMatches(pitch, gp))
      ));
      const ovIdx = g.overrun ? matchOverrunStep(g.overrun, pitch) : -1;
      const curBar1 = firstStep ? (firstStep.bar + 1) : st.loopA;

      if (!g.hadPause) {
        // 雙手仲未停低換氣（連珠炮滑行緊第 5–6 節）：
        // 1) 若吻合第 5–6 節原譜尾音序 → 即使咁啱同第 1 節起音同音高，一樣判為慣性尾音唔誤開波！
        // 2) 若唔係本組起音 → 一律判為慣性尾音略過，絕唔計錯音、唔標紅、唔打斷老師！
        if (ovIdx >= 0) {
          g.overrun.cursor = ovIdx;
          g.ignoredCount++;
          markKeyVisual(pitch, '#facc15', 220);
          setFeedback(`🌊 偵測到慣性順彈後面小節（已略過 ${g.ignoredCount} 音・唔計錯）：停半秒換氣，再由第 ${curBar1} 小節起音開彈！`, 'info');
          return;
        }
        if (!hitsStart) {
          g.ignoredCount++;
          markKeyVisual(pitch, '#facc15', 220);
          setFeedback(`🌊 略過慣性尾音 ${noteName(pitch)}（唔計錯音）：準備好彈第 ${curBar1} 小節起音即開始計今轉！`, 'info');
          return;
        }
        // 彈中本組起音且唔屬後面尾音序 → 即刻解鎖開彈！
        st.startGuard = null;
        st.passStartAt = now;
      } else {
        // 雙手已經停低換氣（>= 0.75 秒），準備正式開新轉：
        if (hitsStart) {
          st.startGuard = null;
          st.passStartAt = now;
        } else if (!g.strictBlindStart) {
          // 睇譜階段（Stage 1、Stage 3 淡化／隔節遮、自由揀練、普通 A-B 循環）：必須彈啱起音先計今轉第 1 下！
          g.ignoredCount++;
          markKeyVisual(pitch, '#facc15', 280);
          const blind0 = firstStep && isCurrentBarBlind(firstStep.bar);
          const want0 = firstStep ? firstStep.targets.map(t => noteName(t.pitch)).join(' + ') : '';
          setFeedback(blind0
            ? `🎯 請先彈啱第 ${curBar1} 小節起音先開始計今轉（剛才 ${noteName(pitch)} 唔計錯音，可撳 🔑 閃起音）`
            : `🎯 等緊第 ${curBar1} 小節起音（${want0}）先開始計今轉第一下（剛才 ${noteName(pitch)} 唔計錯音）`, 'info');
          return;
        } else {
          // 嚴格盲彈階段（Stage 3 全遮、Stage 5B 空降點）：已經停低換氣後正式起手記錯，照計入盲彈錯音防亂試鍵！
          st.startGuard = null;
          st.passStartAt = now;
        }
      }
      // 成功解鎖後，若是單手伴奏模式補播本拍伴奏音
      if (firstStep && firstStep.accomp && firstStep.accomp.length && sampler && st.hand !== 'both') {
        const spqA = 60 / (S.arr.bpm * st.speed);
        for (const a of firstStep.accomp) {
          try {
            const durA = Math.max(0.12, Math.min(2.0, (a.e - a.q) * spqA));
            sampler.triggerAttackRelease(Tone.Frequency(a.pitch, 'midi').toNote(), durA, undefined, Math.min(0.85, (a.vel || 65) / 127));
          } catch (e) {}
        }
      }
    }

    if (window.VoiceCoach) {
      VoiceCoach.bargeIn({ heldCount: st.heldKeys.size });
      if (source === 'mic' && typeof VoiceCoach.onKeyRelease === 'function') {
        VoiceCoach.onKeyRelease(st.heldKeys.size, { isTempoPlaying: st.running && st.mode === 'tempo' });
      }
    }

    if (st.mode === 'wait') {
      handleWaitInput(pitch, velocity, source, now);
    } else {
      handleTempoInput(pitch, velocity, source, now);
    }
    updateStatsUI();
  }

  function markSkippedStepsAsMissed(fromIdx, toExclusiveIdx, now) {
    let skippedCount = 0;
    for (let si = fromIdx; si < toExclusiveIdx && si < st.steps.length; si++) {
      const sp = st.steps[si];
      let anyMissedInStep = false;
      for (const t of sp.targets) {
        if (si === fromIdx && st.hitInStep.has(t.pitch)) continue;
        st.noteMarks.set(t.id, 'err');
        st.stats.miss++;
        st.stats.wrong++;
        st.passWrong++;
        anyMissedInStep = true;
        const evMiss = { t: now, mode: 'wait', bar: sp.bar, q: t.q, hand: t.hand, target: t.pitch, targetId: t.id, expectedVel: t.vel || 75, played: null, vel: 0, ok: false, miss: true, stepIdx: si, source: 'skip' };
        st.eventLog.push(evMiss);
        st.passEvents.push(evMiss);
      }
      if (anyMissedInStep) {
        recordBarError(sp.bar);
        skippedCount++;
      }
    }
    if (skippedCount > 0) st.passSkips += skippedCount;
    return skippedCount;
  }

  function revokeFalseWrongEvent(trailItem) {
    // 若上一粒其實係跳去後面小節嘅正確音，撤回剛才誤計落舊步驟嘅一次錯音紀錄，避免雙重扣分
    if (!trailItem || !trailItem.errEv) return;
    const ev = trailItem.errEv;
    trailItem.errEv = null;
    const idx1 = st.eventLog.lastIndexOf(ev);
    if (idx1 >= 0) st.eventLog.splice(idx1, 1);
    const idx2 = st.passEvents.lastIndexOf(ev);
    if (idx2 >= 0) st.passEvents.splice(idx2, 1);
    if (st.stats.wrong > 0) st.stats.wrong--;
    if (st.passWrong > 0) st.passWrong--;
    const curC = st.barErrors.get(ev.bar) || 0;
    if (curC > 0) {
      if (curC === 1) st.barErrors.delete(ev.bar);
      else st.barErrors.set(ev.bar, curC - 1);
      renderWeakBars();
    }
  }

  function stepPrevWait() {
    if (!st.active || st.mode !== 'wait' || !st.steps.length) return;
    if (!st.running) startRun();
    const prevIdx = Math.max(0, st.stepIdx - 1);
    const sp = st.steps[prevIdx];
    if (sp) {
      for (const t of sp.targets) st.noteMarks.delete(t.id);
    }
    enterWaitStep(prevIdx, false);
    setFeedback(`◀ 已退回第 ${st.steps[prevIdx].bar + 1} 小節重彈`, 'info');
    updateStatsUI();
  }

  function skipCurrentWaitStep(manual) {
    if (!st.active || st.mode !== 'wait' || !st.steps.length) return;
    st.startGuard = null;
    if (!st.running) startRun();
    const cur = st.steps[st.stepIdx];
    if (!cur) return;
    const now = performance.now();
    markSkippedStepsAsMissed(st.stepIdx, st.stepIdx + 1, now);
    st.stats.streak = 0;
    st.prevStepPitches = new Set(cur.targets.map(t => t.pitch));
    st.lastStepAdvanceAt = now;
    const nextIdx = st.stepIdx + 1;
    if (nextIdx >= st.steps.length) {
      paintScoreMarks();
      updateStatsUI();
      finishPass();
    } else {
      scheduleBetweenAccomp(cur.q, st.steps[nextIdx].q);
      enterWaitStep(nextIdx, true);
      if (manual) setFeedback(`⏭ 已跳過第 ${cur.bar + 1} 小節呢粒音（已標紅）`, 'info');
      updateStatsUI();
    }
  }

  function commitLookaheadRecovery(hitStepIdx, matchedNotes, now) {
    // hitStepIdx 係最近一粒音命中嘅目標步；matchedNotes = [{ stepIdx, target, item }]（按 stepIdx 遞增排列）
    matchedNotes.sort((a, b) => a.stepIdx - b.stepIdx);
    const firstHitStep = matchedNotes[0].stepIdx;
    const skippedSteps = markSkippedStepsAsMissed(st.stepIdx, firstHitStep, now);

    // 撤回剛才誤計做錯音嘅前導確認音，改記為正確命中
    for (const mn of matchedNotes) {
      revokeFalseWrongEvent(mn.item);
    }

    // 將前面已連續對中嘅所有確認步驟（firstHitStep .. hitStepIdx - 1）標綠並寫入紀錄
    const preHitSteps = [...new Set(matchedNotes.filter(m => m.stepIdx < hitStepIdx).map(m => m.stepIdx))].sort((a, b) => a - b);
    for (const si of preHitSteps) {
      const sp = st.steps[si];
      const hitPitches = new Set(matchedNotes.filter(m => m.stepIdx === si).map(m => m.target.pitch));
      for (const t of sp.targets) {
        if (hitPitches.has(t.pitch)) {
          st.noteMarks.set(t.id, 'ok');
          st.stats.hit++;
          st.passHit++;
          st.stats.streak++;
          if (st.stats.streak > st.stats.maxStreak) st.stats.maxStreak = st.stats.streak;
          const mn = matchedNotes.find(m => m.stepIdx === si && m.target.pitch === t.pitch);
          const evOk = { t: mn.item.now, mode: 'wait', bar: sp.bar, q: t.q, hand: t.hand, target: t.pitch, targetId: t.id, expectedVel: t.vel, played: mn.item.pitch, vel: mn.item.vel, ok: true, retry: false, stepIdx: si, source: mn.item.source };
          st.eventLog.push(evOk); st.passEvents.push(evOk);
        } else {
          st.noteMarks.set(t.id, 'err');
        }
      }
    }

    // 處理當前剛彈中嘅 hitStepIdx
    const targetStep = st.steps[hitStepIdx];
    const hitNowList = matchedNotes.filter(m => m.stepIdx === hitStepIdx);
    const curHitSet = new Set();
    for (const mn of hitNowList) {
      curHitSet.add(mn.target.pitch);
      markKeyVisual(mn.target.pitch, '#10b981', 500);
      if (mn.item.pitch !== mn.target.pitch) markKeyVisual(mn.item.pitch, '#10b981', 500);
      st.stats.hit++;
      st.passHit++;
      st.stats.streak++;
      if (st.stats.streak > st.stats.maxStreak) st.stats.maxStreak = st.stats.streak;
      for (const t of targetStep.targets) {
        if (t.pitch === mn.target.pitch) st.noteMarks.set(t.id, 'ok');
      }
      const evOk = { t: mn.item.now, tOff: null, heldMs: null, mode: 'wait', bar: targetStep.bar, q: mn.target.q, hand: mn.target.hand, target: mn.target.pitch, targetId: mn.target.id, expectedVel: mn.target.vel, stacc: !!mn.target.stacc, orn: mn.target.orn || null, played: mn.item.pitch, vel: mn.item.vel, ok: true, retry: false, stepIdx: hitStepIdx, source: mn.item.source };
      st.eventLog.push(evOk); st.passEvents.push(evOk); st.activeHitEvents.set(mn.item.pitch, evOk);
    }

    const confirmedSteps = new Set(matchedNotes.map(m => m.stepIdx)).size;
    const allDone = targetStep.targets.every(t => curHitSet.has(t.pitch));
    const skippedBarsTxt = `第 ${targetStep.bar + 1} 小節`;
    if (allDone) {
      st.prevStepPitches = new Set(targetStep.targets.map(t => t.pitch));
      st.lastStepAdvanceAt = now;
      const nextIdx = hitStepIdx + 1;
      if (nextIdx >= st.steps.length) {
        paintScoreMarks();
        finishPass();
      } else {
        scheduleBetweenAccomp(targetStep.q, st.steps[nextIdx].q);
        enterWaitStep(nextIdx, true);
        setFeedback(`↪ 連續對中 ${confirmedSteps} 步，自動銜接至${skippedBarsTxt}（略過 ${skippedSteps} 步已標紅）`, 'info');
      }
    } else {
      enterWaitStep(hitStepIdx, true);
      for (const p of curHitSet) st.hitInStep.add(p);
      for (const t of targetStep.targets) {
        if (curHitSet.has(t.pitch)) st.noteMarks.set(t.id, 'ok');
      }
      const rem = targetStep.targets.filter(t => !st.hitInStep.has(t.pitch)).map(t => noteName(t.pitch)).join('、');
      setFeedback(`↪ 連續對中 ${confirmedSteps} 步，自動追去${skippedBarsTxt}！仲爭：${rem}`, 'info');
      updateWaitPrompt();
      paintScoreMarks();
    }
  }

  // v55 近距離連續多音智能追譜引擎：
  // 1. 嚴格鎖定近距離窗口（最多前方 2 小節 / 10 步），絕唔會由第 5 小節突然飛去第 10 小節！
  // 2. 分級連續確認（唔跳音嚴格遞增）：近跳 1–2 步需連中 2 步、中跳 3–5 步需連中 3 步、較遠 6–10 步需連中 4 步！
  // 3. 回頭重彈偵測（Self-Correction Guard）：若連續幾粒音其實係你返轉頭重彈前幾拍／本小節開頭，絕唔誤跳去後面重複樂句！
  function groupTrailEvents(items, chordMs = 145) {
    const groups = [];
    for (const it of items) {
      const last = groups[groups.length - 1];
      if (last && (it.now - last.t0) <= chordMs) {
        last.items.push(it);
        last.t1 = it.now;
      } else {
        groups.push({ t0: it.now, t1: it.now, items: [it] });
      }
    }
    return groups;
  }

  function matchGroupToStep(group, stepIdx) {
    const sp = st.steps[stepIdx];
    if (!sp) return null;
    const matched = [];
    const usedPitch = new Set();
    for (const item of group.items) {
      const t = sp.targets.find(tt => !usedPitch.has(tt.pitch) && pitchMatches(item.pitch, tt.pitch));
      if (t) {
        usedPitch.add(t.pitch);
        matched.push({ stepIdx, target: t, item });
      }
    }
    return matched.length ? matched : null;
  }

  function matchesRecentBackwardPhrase(tailGroups) {
    const m = tailGroups.length;
    if (m < 2 || st.stepIdx <= 0) return false;
    const backStart = Math.max(0, st.stepIdx - 6);
    for (let s0 = backStart; s0 < st.stepIdx; s0++) {
      if (s0 + m - 1 >= st.steps.length) continue;
      let ok = true;
      for (let j = 0; j < m; j++) {
        if (!matchGroupToStep(tailGroups[j], s0 + j)) { ok = false; break; }
      }
      if (ok) return true;
    }
    return false;
  }

  function tryLookaheadRecover(pitch, velocity, source, now) {
    if (st.waitFlow === 'strict') return false;
    const cur = st.steps[st.stepIdx];
    if (!cur) return false;

    const curItem = { pitch, vel: velocity, source, now, errEv: null };
    const MAX_JUMP_STEPS = 10;
    const MAX_JUMP_BARS = 2;

    // 只保留最近 4.5 秒內嘅誤觸／前導軌跡（最多 12 粒音供 3–4 音連續確認）
    st.lookaheadTrail = st.lookaheadTrail.filter(x => now - x.now <= 4500).slice(-12);

    // 計算嚴格近距離上限（唔超過 +10 步，亦絕唔超過前方 2 個小節）
    let maxLook = st.stepIdx;
    for (let k = st.stepIdx + 1; k <= Math.min(st.steps.length - 1, st.stepIdx + MAX_JUMP_STEPS); k++) {
      if (st.steps[k].bar - cur.bar > MAX_JUMP_BARS) break;
      maxLook = k;
    }
    if (maxLook <= st.stepIdx) return false;

    // 1. 「🌊 順流不停頓」模式：單粒命中緊接下一步（stepIdx + 1），即時推進（但首音未開始時仍要防誤觸）
    if (st.waitFlow === 'flow' && !(st.stepIdx === 0 && st.passHit === 0)) {
      const nextStep = st.steps[st.stepIdx + 1];
      if (nextStep) {
        const hitNext = nextStep.targets.find(t => pitchMatches(pitch, t.pitch));
        if (hitNext) {
          commitLookaheadRecovery(st.stepIdx + 1, [{ stepIdx: st.stepIdx + 1, target: hitNext, item: curItem }], now);
          return true;
        }
      }
    }

    // 把歷史軌跡＋當前音壓縮成「按時間先後嘅觸鍵組（和弦同拍歸一組，唔會當成連續 2 步）」
    const allItems = st.lookaheadTrail.concat([curItem]);
    const groups = groupTrailEvents(allItems, 145);

    // 2. 緊鄰下一步（stepIdx + 1..+2）多音和弦即時確認
    if (!(st.stepIdx === 0 && st.passHit === 0) && groups.length >= 1) {
      const lastGrp = groups[groups.length - 1];
      if (lastGrp.items.length >= 2) {
        const chordMax = Math.min(maxLook, st.stepIdx + 2);
        for (let k = st.stepIdx + 1; k <= chordMax; k++) {
          const sp = st.steps[k];
          if (sp.targets.length < 2) continue;
          const mList = matchGroupToStep(lastGrp, k);
          if (mList && mList.length >= 2 && mList.some(m => m.item === curItem)) {
            const curSet = new Set(cur.targets.map(t => t.pitch));
            const newDistinct = mList.filter(m => !curSet.has(m.target.pitch)).length;
            if (newDistinct >= 1) {
              commitLookaheadRecovery(k, mList, now);
              return true;
            }
          }
        }
      }
    }

    // 3. 分級嚴格連續多音確認（Strict Contiguous Multi-Note Sequence Matching）：
    //    • 距離 1–2 步：至少連續對中 2 步（曲頭首音未開始時提高至 3 步防開局誤觸）
    //    • 距離 3–5 步（限 1 小節內）：至少連續對中 3 步
    //    • 距離 6–10 步（限 2 小節內）：至少連續對中 4 步
    const atVeryStart = (st.stepIdx === 0 && st.passHit === 0);
    const maxLen = Math.min(4, groups.length);
    for (let reqLen = maxLen; reqLen >= 2; reqLen--) {
      const tail = groups.slice(-reqLen);
      let gapTooLong = false;
      for (let j = 1; j < tail.length; j++) {
        if (tail[j].t0 - tail[j - 1].t1 > 2600) { gapTooLong = true; break; }
      }
      if (gapTooLong) continue;

      // 保護：如果呢串連續音其實匹配啱啱彈過嘅回頭樂句（玩家返轉頭重彈糾錯），絕唔向前亂跳！
      if (matchesRecentBackwardPhrase(tail)) {
        st._backwardHintAt = now;
        return false;
      }

      for (let kStart = st.stepIdx + 1; kStart <= maxLook; kStart++) {
        const delta = kStart - st.stepIdx;
        const barDelta = st.steps[kStart].bar - cur.bar;
        const needed = atVeryStart ? Math.max(3, delta <= 5 ? 3 : 4)
          : (delta <= 2 ? 2 : (delta <= 5 && barDelta <= 1 ? 3 : 4));
        if (reqLen < needed) continue;
        if (kStart + reqLen - 1 >= st.steps.length) continue;
        if (st.steps[kStart + reqLen - 1].bar - cur.bar > MAX_JUMP_BARS + 1) continue;

        const allMatched = [];
        let ok = true;
        for (let j = 0; j < reqLen; j++) {
          const mStep = matchGroupToStep(tail[j], kStart + j);
          if (!mStep) { ok = false; break; }
          allMatched.push(...mStep);
        }
        if (ok && allMatched.some(m => m.item === curItem)) {
          commitLookaheadRecovery(kStart + reqLen - 1, allMatched, now);
          return true;
        }
      }
    }

    return false;
  }

  function handleWaitInput(pitch, velocity, source, now) {
    const cur = st.steps[st.stepIdx];
    if (!cur) return;

    // v70 裝飾音前導合法音判定：彈中附屬於目前步驟嘅裝飾音即時變綠並穩停等正音，絕唔當錯音！
    const graceList = cur.gracePitches || [];
    const matchedGrace = graceList.find(gp => !st.hitGraceInStep.has(gp) && pitchMatches(pitch, gp));
    if (matchedGrace != null) {
      st.hitGraceInStep.add(matchedGrace);
      st.lastGraceHitAt = now;
      st.lookaheadTrail = [];
      markKeyVisual(matchedGrace, '#34d399', 420);
      if (pitch !== matchedGrace) markKeyVisual(pitch, '#34d399', 420);
      const wantMain = cur.targets.filter(t => !st.hitInStep.has(t.pitch)).map(t => noteName(t.pitch)).join(' + ');
      setFeedback(`✨ 裝飾音命中（${noteName(matchedGrace)}）→ 緊接落正音 ${wantMain}！`, 'ok');
      updateWaitPrompt();
      return;
    }
    if (graceList.some(gp => st.hitGraceInStep.has(gp) && pitchMatches(pitch, gp)) && (now - st.lastGraceHitAt < 260)) {
      markKeyVisual(pitch, '#34d399', 260);
      return;
    }

    const matchedTarget = cur.targets.find(t => !st.hitInStep.has(t.pitch) && pitchMatches(pitch, t.pitch));
    if (matchedTarget) {
      // 考級嚴格模式：必須先彈啱附屬裝飾音再落正音
      if (st.strictGrace && matchedTarget.grace && matchedTarget.grace.length) {
        const missingGr = matchedTarget.grace.filter(g => !st.hitGraceInStep.has(g.pitch));
        if (missingGr.length) {
          markKeyVisual(pitch, '#f59e0b', 500);
          const gNames = missingGr.map(g => noteName(g.pitch)).join('、');
          setFeedback(`✨ 嚴格裝飾音模式：呢粒音前面有裝飾音 ${gNames}，請先快速輕彈 ${gNames} 再落正音 ${noteName(matchedTarget.pitch)}！`, 'timing');
          return;
        }
      }
      st.lookaheadTrail = [];
      st.stepWrongCount = 0;
      st.hitInStep.add(matchedTarget.pitch);
      markKeyVisual(matchedTarget.pitch, '#10b981', 500);
      if (pitch !== matchedTarget.pitch) markKeyVisual(pitch, '#10b981', 500);

      st.stats.hit++;
      st.passHit++;
      st.stats.streak++;
      if (st.stats.streak > st.stats.maxStreak) st.stats.maxStreak = st.stats.streak;
      for (const t of cur.targets) {
        if (t.pitch === matchedTarget.pitch) st.noteMarks.set(t.id, st.stepHadErr ? 'fixed' : 'ok');
      }
      const evOk = { t: now, tOff: null, heldMs: null, mode: 'wait', bar: cur.bar, q: matchedTarget.q, hand: matchedTarget.hand, target: matchedTarget.pitch, targetId: matchedTarget.id, expectedVel: matchedTarget.vel, stacc: !!matchedTarget.stacc, orn: matchedTarget.orn || null, played: pitch, vel: velocity, ok: true, retry: st.stepHadErr, stepIdx: st.stepIdx, source };
      st.eventLog.push(evOk); if (st.eventLog.length > 4000) st.eventLog.splice(0, st.eventLog.length - 4000);
      st.passEvents.push(evOk); if (source !== 'mic') st.activeHitEvents.set(pitch, evOk);

      const allDone = cur.targets.every(t => st.hitInStep.has(t.pitch));
      if (allDone) {
        if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onStepHit === 'function') MemoryStage.onStepHit(cur.bar);
        if (st.copilot.pending) {
          st.copilot.pendingStepsLeft = (st.copilot.pendingStepsLeft || 1) - 1;
          if (st.copilot.pendingStepsLeft <= 0) dismissCopilotToast();
        }
        st.prevStepPitches = new Set(cur.targets.map(t => t.pitch));
        st.lastStepAdvanceAt = now;
        const nextIdx = st.stepIdx + 1;
        if (nextIdx >= st.steps.length) {
          paintScoreMarks();
          finishPass();
        } else {
          setFeedback(`✓ 正確！（連對 ${st.stats.streak}）`, 'ok');
          scheduleBetweenAccomp(cur.q, st.steps[nextIdx].q);
          enterWaitStep(nextIdx, true);
        }
      } else {
        const rem = cur.targets.filter(t => !st.hitInStep.has(t.pitch)).map(t => noteName(t.pitch)).join('、');
        setFeedback(`✓ 啱咗 ${noteName(matchedTarget.pitch)}，仲爭：${rem}`, 'ok');
        updateWaitPrompt();
        paintScoreMarks();
      }
      return;
    }

    if (cur.targets.some(t => pitchMatches(pitch, t.pitch))) {
      markKeyVisual(pitch, '#10b981', 300);
      return;
    }
    if (now - st.lastStepAdvanceAt < 220 && [...st.prevStepPitches].some(p => pitchMatches(pitch, p))) {
      return;
    }
    // 防誤揩琴鍵守衛（Ghost-Touch Filter）：電鋼琴極輕力（MIDI 力度 < 15）誤觸非目標音，直接略過唔計錯亦唔觸發跳譜！
    if (source === 'midi' && velocity > 0 && velocity < 0.12) {
      markKeyVisual(pitch, '#facc15', 220);
      return;
    }

    // v55 智能多音追譜（限 2 小節內＋連續多音確認＋防回頭重彈誤跳）
    st._backwardHintAt = 0;
    if (tryLookaheadRecover(pitch, velocity, source, now)) {
      return;
    }

    const isBackReplay = (st._backwardHintAt === now);

    // 彈錯音（暫留入前瞻軌跡，若之後連續彈中後面 2–4 粒音就會自動追上並撤回誤判）
    st.stepHadErr = true;
    st.stepWrongCount++;
    st.stats.wrong++;
    st.passWrong++;
    st.stats.streak = 0;
    recordBarError(cur.bar);
    if (!isBackReplay) copilotTrackProgress(cur.bar + 1, true, false);
    if (!isBackReplay && window.MemoryStage && MemoryStage.active) MemoryStage.onPeekNeeded(cur.bar, 'err');
    markKeyVisual(pitch, isBackReplay ? '#f59e0b' : '#ef4444', 650);

    for (const t of cur.targets) {
      if (!st.hitInStep.has(t.pitch)) st.noteMarks.set(t.id, 'err');
    }
    paintScoreMarks();

    const wantStr = cur.targets.filter(t => !st.hitInStep.has(t.pitch)).map(t => noteName(t.pitch)).join(' + ');
    if (isBackReplay) {
      setFeedback(`🔄 偵測到你重彈緊前幾粒音，紅線停喺第 ${cur.bar + 1} 小節等你接返上嚟（目標：${wantStr}）`, 'info');
    } else {
      const hint = st.waitFlow === 'strict'
        ? '（可按 ⏭ 跳過）'
        : (st.stepWrongCount >= 2 ? ' · 連續彈對後面 2–3 粒音會自動銜接，或重彈目標音' : '');
      setFeedback(`✕ 彈錯：你彈咗 ${noteName(pitch)}（目標：${wantStr}）${hint}`, 'err');
    }
    const evErr = { t: now, mode: 'wait', bar: cur.bar, q: cur.q, hand: cur.targets[0]?.hand || 'RH', target: cur.targets[0]?.pitch, targetId: cur.targets[0]?.id, expectedVel: cur.targets[0]?.vel || 75, played: pitch, vel: velocity, ok: false, extra: false, retry: true, stepIdx: st.stepIdx, source };
    st.eventLog.push(evErr); st.passEvents.push(evErr);
    if (st.waitFlow !== 'strict') {
      st.lookaheadTrail.push({ pitch, vel: velocity, source, now, errEv: evErr });
      if (st.lookaheadTrail.length > 14) st.lookaheadTrail.shift();
    }
  }

  function handleTempoInput(pitch, velocity, source, now) {
    if (!S.arr) return;
    const spq = 60 / (S.arr.bpm * st.speed);
    const qNow = toScoreQ(curQ()) - latencyOffsetQ();
    const winQ = Math.min(0.45 / spq, 1.0);

    let best = null, bestAbs = Infinity;
    for (const tn of st.tempoNotes) {
      if (tn.status !== 'pending') continue;
      if (!pitchMatches(pitch, tn.pitch)) continue;
      const dq = qNow - effQ(tn.q);
      if (Math.abs(dq) <= winQ && Math.abs(dq) < bestAbs) {
        best = tn;
        bestAbs = Math.abs(dq);
      }
    }

    if (best) {
      const dtSec = (qNow - effQ(best.q)) * spq;
      const dtMs = Math.round(dtSec * 1000);
      best.dtMs = dtMs;
      st.stats.hit++;
      st.passHit++;
      st.stats.streak++;
      if (st.stats.streak > st.stats.maxStreak) st.stats.maxStreak = st.stats.streak;

      if (Math.abs(dtMs) <= 145) {
        best.status = 'ok';
        st.noteMarks.set(best.id, 'ok');
        markKeyVisual(best.pitch, '#10b981', 380);
        setFeedback(`✓ 準拍！${noteName(best.pitch)}（連對 ${st.stats.streak}）`, 'ok');
      } else if (dtMs < 0) {
        best.status = 'early';
        st.noteMarks.set(best.id, 'timing');
        markKeyVisual(best.pitch, '#f59e0b', 420);
        setFeedback(`⏱ 搶拍 ${Math.abs(dtMs)}ms（${noteName(best.pitch)} 早咗少少）`, 'timing');
      } else {
        best.status = 'late';
        st.noteMarks.set(best.id, 'timing');
        markKeyVisual(best.pitch, '#f59e0b', 420);
        setFeedback(`⏱ 拖拍 +${dtMs}ms（${noteName(best.pitch)} 遲咗少少）`, 'timing');
      }
      const evTOk = { t: now, tOff: null, heldMs: null, mode: 'tempo', bar: best.bar, q: best.q, hand: best.hand, target: best.pitch, targetId: best.id, expectedVel: best.vel, stacc: !!best.stacc, orn: best.orn || null, played: pitch, dtMs, vel: velocity, ok: true, source };
      st.eventLog.push(evTOk); if (st.eventLog.length > 4000) st.eventLog.splice(0, st.eventLog.length - 4000);
      st.passEvents.push(evTOk); if (source !== 'mic') st.activeHitEvents.set(pitch, evTOk);
      paintScoreMarks();
      return;
    }

    // v70 跟拍模式裝飾音判定：若剛才彈中緊接正音前面嘅合法裝飾音，即時變綠通過，絕唔當多彈／錯音！
    const graceHitNote = st.tempoNotes.find(tn => {
      if (!tn.grace || !tn.grace.length) return false;
      const dq = qNow - effQ(tn.q);
      if (dq < -Math.max(0.85, winQ * 1.4) || dq > 0.25) return false;
      return tn.grace.some(g => pitchMatches(pitch, g.pitch));
    });
    if (graceHitNote) {
      markKeyVisual(pitch, '#34d399', 360);
      setFeedback(`✨ 裝飾音命中（${noteName(pitch)} → ${noteName(graceHitNote.pitch)}）！`, 'ok');
      return;
    }

    const curBar = Math.max(0, Math.min((S.arr.totalBars || 1) - 1, Math.floor(qNow / (S.arr.B || 4))));
    if (window.MemoryStage && MemoryStage.active) MemoryStage.onPeekNeeded(curBar, 'err');
    st.stats.wrong++;
    st.passWrong++;
    st.stats.streak = 0;
    recordBarError(curBar);
    markKeyVisual(pitch, '#ef4444', 550);

    const near = st.tempoNotes.find(tn => tn.status === 'pending' && Math.abs(effQ(tn.q) - qNow) < 0.6);
    if (near) st.noteMarks.set(near.id, 'err');
    paintScoreMarks();

    setFeedback(`✕ 彈錯：你彈咗 ${noteName(pitch)}${near ? `（附近目標：${noteName(near.pitch)}）` : ''}`, 'err');
    const evTErr = { t: now, mode: 'tempo', bar: curBar, q: near ? near.q : qNow, hand: near ? near.hand : (pitch >= 60 ? 'RH' : 'LH'), target: near ? near.pitch : null, targetId: near ? near.id : null, expectedVel: near ? near.vel : 75, played: pitch, dtMs: null, vel: velocity, ok: false, extra: !near, source };
    st.eventLog.push(evTErr); st.passEvents.push(evTErr);
  }

  /* ==================== 5. 每幀更新（Tempo 漏音偵測 + A-B 循環 + 提示） ==================== */
  function tick(qPlay) {
    if (!st.active || !S.arr) return;

    const now = performance.now();
    for (const [p, o] of st.activeKeys.entries()) {
      if (o.until && now > o.until) st.activeKeys.delete(p);
    }

    if (st.demoPreview && S.arr && S.playing) {
      const qDemo = toScoreQ(curQ());
      const [, dbB] = rangeBars();
      const endDemoQ = dbB * S.arr.B + 0.35;
      if (qDemo >= endDemoQ) {
        stopTempoDemo({ silent: true });
        setFeedback('🎧 示範跟拍播完喇！Get 到節奏感就撳綠色「▶ 開始」落手彈！', 'ok');
        if (window.VoiceCoach) VoiceCoach.speak('示範播完喇，Get 到個拍子感就可以撳綠色開始掣落手彈！', { level: 'cue', important: true });
      }
      return;
    }

    if (!st.running || st.mode !== 'tempo' || st.countingIn) return;

    const spq = 60 / (S.arr.bpm * st.speed);
    const qScore = toScoreQ(curQ()) - latencyOffsetQ();
    const missAfterQ = Math.min(0.45 / spq, 1.0);
    let dirty = false;

    for (const tn of st.tempoNotes) {
      if (tn.status === 'pending' && qScore - effQ(tn.q) > missAfterQ) {
        tn.status = 'miss';
        st.stats.miss++;
        st.stats.wrong++;
        st.passWrong++;
        st.stats.streak = 0;
        st.noteMarks.set(tn.id, 'err');
        recordBarError(tn.bar);
        const evMiss = { t: now, mode: 'tempo', bar: tn.bar, q: tn.q, hand: tn.hand, target: tn.pitch, targetId: tn.id, expectedVel: tn.vel, played: null, ok: false, miss: true };
        st.eventLog.push(evMiss); st.passEvents.push(evMiss);
        dirty = true;
      }
    }

    const nextUp = st.tempoNotes.find(tn => tn.status === 'pending' && effQ(tn.q) >= qScore - 0.15);
    if (nextUp) {
      setTargetPrompt(`第 ${nextUp.bar + 1} 小節・下個音：${nextUp.hand === 'RH' ? '右' : '左'} ${noteName(nextUp.pitch)}${nextUp.finger ? `(${nextUp.finger})` : ''}`);
      if (typeof window.kbEnsureVisible === 'function' && S.kb && (nextUp.pitch < S.kb.lo || nextUp.pitch > S.kb.hi)) {
        const upIdx = st.tempoNotes.indexOf(nextUp);
        const fut = st.tempoNotes.slice(upIdx + 1, upIdx + 40).map(x => [x.pitch]);
        try { window.kbEnsureVisible([nextUp.pitch], fut); } catch (e) {}
      }
    }

    if (dirty) {
      paintScoreMarks();
      updateStatsUI();
    }

    const [bA, bB] = rangeBars();
    if (window.MemoryStage && MemoryStage.active && typeof MemoryStage.onPlayheadProgress === 'function') {
      const B = (S.arr && S.arr.B) || 4;
      const curBar0 = Math.max(bA - 1, Math.min(bB - 1, Math.floor(qScore / B + 1e-6)));
      MemoryStage.onPlayheadProgress(curBar0, bA - 1, bB - 1, qScore, B);
    }
    const maxB = (S.arr && S.arr.totalBars) || 1;
    const endQ = bB * S.arr.B;
    const hasSeam = !!(st.loopOn && st.seamNote && bB < maxB);
    const cutoff = st.loopOn ? (hasSeam ? endQ + 0.55 : endQ - 0.03) : (endQ + 0.25);
    if (qScore >= cutoff) {
      finishPass();
    }
  }

  function displayQ() {
    if (!st.active) return null;
    if (st.mode === 'wait' && st.waitDisplayQ != null) return toPlayQ(st.waitDisplayQ);
    if (st.mode === 'tempo' && st.running && !st.countingIn && !st.demoPreview && st.latencyOffsetMs && S.arr) {
      const [bA] = rangeBars();
      const startPlayQ = toPlayQ((bA - 1) * S.arr.B);
      return Math.max(startPlayQ, curQ() - latencyOffsetQ());
    }
    return null;
  }

  function keyHighlights() {
    if (!st.active) return null;
    const map = new Map();

    if (st.mode === 'wait' && st.steps[st.stepIdx]) {
      for (const gp of (st.steps[st.stepIdx].gracePitches || [])) {
        map.set(gp, st.hitGraceInStep.has(gp) ? '#34d399' : '#fbbf24');
      }
      for (const t of st.steps[st.stepIdx].targets) {
        if (st.hitInStep.has(t.pitch)) {
          map.set(t.pitch, '#10b981');
        } else {
          map.set(t.pitch, t.hand === 'RH' ? '#22d3ee' : '#818cf8');
        }
      }
    } else if (st.mode === 'tempo' && st.running && S.arr) {
      const qNow = toScoreQ(curQ());
      for (const tn of st.tempoNotes) {
        const tq = effQ(tn.q);
        if (tn.status === 'pending' && tq >= qNow - 0.15 && tq <= qNow + 0.5) {
          map.set(tn.pitch, tn.hand === 'RH' ? '#22d3ee' : '#818cf8');
        }
      }
    }

    for (const [p, o] of st.activeKeys.entries()) {
      map.set(p, o.color);
    }
    return map;
  }

  /* ==================== 6. 薄弱小節統計與一鍵重練 ==================== */
  function calcOverallAcc() {
    const denom = st.stats.hit + st.stats.wrong;
    return denom ? Math.round((st.stats.hit / denom) * 100) : 100;
  }

  function updateStatsUI() {
    if ($p('prStatHit')) $p('prStatHit').textContent = st.stats.hit;
    if ($p('prStatWrong')) $p('prStatWrong').textContent = st.stats.wrong;
    if ($p('prStatAcc')) $p('prStatAcc').textContent = (st.stats.hit + st.stats.wrong) ? (calcOverallAcc() + '%') : '—';
    if ($p('prStatStreak')) $p('prStatStreak').textContent = st.stats.streak;
    if ($p('prStatLoopWrap')) {
      $p('prStatLoopWrap').hidden = !st.loopOn;
      if ($p('prStatLoop')) $p('prStatLoop').textContent = st.stats.loops;
    }
  }

  function renderWeakBars() {
    const wrap = $p('prWeakList');
    const btn = $p('prWeakGo');
    if (!wrap || !btn) return;
    const entries = [...st.barErrors.entries()].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    btn.disabled = !entries.length;
    if (!entries.length) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    wrap.hidden = false;
    const top = entries.slice(0, 8);
    wrap.innerHTML = `<span>🔥 薄弱小節（撳一下即刻重點循環重練）：</span>` +
      top.map(([b, c]) => `<button type="button" class="pr-weak-pill" data-bar="${b + 1}">第 ${b + 1} 小節（${c} 錯）</button>`).join('');
    wrap.querySelectorAll('.pr-weak-pill').forEach(el => {
      el.onclick = () => focusWeakRange(+el.dataset.bar, +el.dataset.bar);
    });
  }

  function focusWeakRange(barA, barB, opts) {
    if (!S.arr) return;
    if (!st.active) open();
    const o = opts || {};
    if (o.mode && (o.mode === 'wait' || o.mode === 'tempo')) {
      st.mode = o.mode;
      if ($p('prMode')) $p('prMode').value = o.mode;
      syncModeUI();
    }
    if (o.hand && (o.hand === 'both' || o.hand === 'rh' || o.hand === 'lh')) {
      st.hand = o.hand;
      if ($p('prHand')) $p('prHand').value = o.hand;
    }
    if (typeof o.speed === 'number' && isFinite(o.speed)) {
      setPracticeSpeed(o.speed);
    }
    const maxB = (S.arr && S.arr.totalBars) || 1;
    st.loopA = Math.max(1, Math.min(maxB, barA));
    st.loopB = Math.max(st.loopA, Math.min(maxB, barB));
    st.loopOn = true;
    if ($p('prLoopOn')) $p('prLoopOn').checked = true;
    clampLoopBars();
    st.noteMarks.clear();
    st.passEvents = [];
    st.passSkips = 0;
    rebuildTargets();
    paintScoreMarks();
    if (o.autoStart !== false) startRun();
    const handTxt = st.hand === 'rh' ? ' · 只練右手' : st.hand === 'lh' ? ' · 只練左手' : '';
    const spdTxt = st.speed !== 1 ? ` · ${Math.round(st.speed * 100)}% 速度` : '';
    setFeedback(`🔥 集中重練薄弱段：第 ${st.loopA}${st.loopB > st.loopA ? '–' + st.loopB : ''} 小節${handTxt}${spdTxt}（循環已開啟）`, 'info');
    if (window.VoiceCoach) VoiceCoach.speak(VoiceCoach.buildActionCue('weakest', { barA: st.loopA, barB: st.loopB }), { level: 'cue' });
  }

  function syncOneTakeUI() {
    const on = !!st.oneTakeExam;
    const bn = $p('prOneTakeBanner');
    if (bn) bn.hidden = !on;
    ['prMode', 'prSpeed', 'prLoopOn', 'prLoopA', 'prLoopB', 'prGuide'].forEach(id => {
      const el = $p(id);
      if (el) el.disabled = on;
    });
  }

  function startOneTakeExam(opts) {
    if (!S.arr) {
      alert('請先打開一份樂譜，再啟動模擬考場「一 Take 過」驗收！');
      return;
    }
    const o = opts || {};
    if (!st.active) open();
    stopRun(true, !!o.keepVoice);

    // 強制設定考場條件：Tempo Mode（無逐音等待）、100% 原速、全曲（關閉 A-B 循環）、關閉提示音、1 小節預備拍、完場自動出報告
    const { rh, lh } = getHandSourceLists();
    st.mode = 'tempo';
    st.hand = (rh.length && lh.length) ? 'both' : (rh.length ? 'rh' : 'lh');
    st.speed = 1.0;
    st.loopOn = false;
    st.guideSound = false;
    st.countIn = true;
    st.autoReport = true;
    st.oneTakeExam = {
      goalMode: o.goalMode === 'comp' ? 'comp' : 'abrsm',
      autoPdf: o.autoPdf !== false
    };

    if ($p('prMode')) $p('prMode').value = 'tempo';
    if ($p('prHand')) $p('prHand').value = st.hand;
    if ($p('prSpeed')) $p('prSpeed').value = '1';
    if ($p('prLoopOn')) $p('prLoopOn').checked = false;
    if ($p('prGuide')) $p('prGuide').checked = false;
    if ($p('prCountIn')) $p('prCountIn').checked = true;
    if ($p('prAutoReport')) $p('prAutoReport').checked = true;
    setPracticeSpeed(1.0);
    syncModeUI();
    syncOneTakeUI();

    const lbl = st.oneTakeExam.goalMode === 'comp' ? '🏆 鋼琴比賽舞台模擬（100 分制）' : '🎓 ABRSM 考場模擬（30 分制）';
    const txtEl = document.getElementById('prOneTakeTxt');
    if (txtEl) txtEl.textContent = `🎭 ${lbl}「一 Take 過」進行中 · 嚴格原速 100% · 不可停頓重彈 · 完場直接出正式評分紙 PDF`;

    st.noteMarks.clear();
    st.barErrors.clear();
    st.passEvents = [];
    st.passPedalEvents = [];
    st.activeHitEvents.clear();
    st.passSkips = 0;
    rebuildTargets();
    if (S.arr) {
      const startQ0 = toPlayQ(0);
      try { seekQ(startQ0); highlight(startQ0); } catch (e) {}
      if (typeof window.ensureSystemView === 'function') {
        window.ensureSystemView(0, { force: true, loopRange: getLoopBarRange() });
      }
    }
    paintScoreMarks();
    syncFloatDockUI();
    if (o.autoStart !== false) {
      startRun();
      setFeedback(`🎭 模擬考場一 Take 過開始！聽完 1 小節預備拍即一口氣彈完整首曲，完場直接出評分紙！`, 'info');
    } else {
      setFeedback(`🏆 舞台全盲一 Take 過已就緒（100% 原速）：撳綠色「▶ 開始」或空白鍵即開始 1 節預備拍！`, 'info');
    }
  }

  function practiceWeakest() {
    const entries = [...st.barErrors.entries()].filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]);
    if (!entries.length) {
      setFeedback('目前未有錯音小節，表現好穩！', 'ok');
      return;
    }
    const worstBar = entries[0][0] + 1;
    const maxB = (S.arr && S.arr.totalBars) || 1;
    let a = worstBar, b = worstBar;
    if (a > 1 && (st.barErrors.get(a - 2) || 0) > 0) a--;
    if (b < maxB && (st.barErrors.get(b) || 0) > 0) b++;
    if (b < maxB && b - a < 2 && (st.barErrors.get(b) || 0) > 0) b++;
    focusWeakRange(a, b);
  }

  /* ==================== 7. 譜上點選（設定 A-B 或跳到任意音開始練） ==================== */
  function onScoreClick(el, ev) {
    if (!st.active || !S.arr || !S.abcMap) return false;
    const sc = el && el.startChar;
    if (sc == null) return false;
    const m = S.abcMap.find(x => sc < x.e && el.endChar > x.s);
    if (!m) return false;
    const bar1 = m.bar + 1;

    if (st.pickABStep === 1) {
      st.loopA = bar1;
      if (st.loopB < bar1) st.loopB = bar1;
      clampLoopBars();
      setPickAB(2);
      setFeedback(`📍 已揀起點 A = 第 ${bar1} 小節，而家請撳【結束小節 B】`, 'info');
      return true;
    }
    if (st.pickABStep === 2) {
      if (bar1 < st.loopA) { st.loopB = st.loopA; st.loopA = bar1; }
      else { st.loopB = bar1; }
      st.loopOn = true;
      if ($p('prLoopOn')) $p('prLoopOn').checked = true;
      clampLoopBars();
      setPickAB(0);
      rebuildTargets();
      paintScoreMarks();
      setFeedback(`🔁 已設定循環：第 ${st.loopA}–${st.loopB} 小節，撳「▶ 開始陪練」就開始！`, 'ok');
      return true;
    }

    const clickQ = (m.piece.tiedFrom && m.piece.notes && m.piece.notes.length) ? (m.piece.notes[0].s / 4) : (((Core.barStart ? Core.barStart(S.arr, m.bar) : m.bar * S.arr.barSteps) + m.piece.pos) / 4);
    if (st.running && st.passEvents.length > 0) st.passSkips++;
    if (st.mode === 'wait') {
      if (st.loopOn && (bar1 < st.loopA || bar1 > st.loopB)) {
        st.loopOn = false;
        if ($p('prLoopOn')) $p('prLoopOn').checked = false;
        rebuildTargets(clickQ);
      } else {
        const idx = st.steps.findIndex(s => s.q >= clickQ - 0.02);
        if (idx >= 0) st.stepIdx = idx;
      }
      enterWaitStep(st.stepIdx, st.running);
      setFeedback(`已跳到第 ${bar1} 小節開始逐音跟練`, 'info');
      return true;
    } else {
      const pq = toPlayQ(clickQ);
      seekQ(pq);
      highlight(pq);
      for (const tn of st.tempoNotes) {
        if (tn.q >= clickQ - 0.02) { tn.status = 'pending'; st.noteMarks.delete(tn.id); }
      }
      paintScoreMarks();
      setFeedback(`已跳到第 ${bar1} 小節`, 'info');
      return true;
    }
  }

  /* ==================== 8. Web MIDI API 輸入 ==================== */
  function initMIDI() {
    const badge = $p('prMidiStat');
    if (!navigator.requestMIDIAccess) {
      if (badge) {
        const isIOS = !!(window.MicHelper && MicHelper.isIOS());
        badge.textContent = isIOS ? '🎹 iPad 直連 MIDI 教學 ⓘ' : '🎹 MIDI：此瀏覽器唔支援（請用 Chrome / Edge）';
        badge.className = 'pr-badge';
        badge.style.cursor = 'pointer';
        badge.title = '點一下查看 iPad / Android 免電腦直連數碼鋼琴 MIDI 步驟';
        badge.onclick = () => {
          alert(
            '🎹 免電腦直連數碼鋼琴 MIDI 教學：\n\n' +
            '【iPad / iPhone】\n' +
            'Apple Safari（包括 iOS 版 Chrome/Edge）封鎖咗 Web MIDI。只要喺 App Store 下載免費 App「Web MIDI Browser」，喺裡面打開本網頁，再用 USB-C 轉接線直插數碼鋼琴 USB-B（或喺 App 內連藍牙 MIDI），即可 100% 精準辨認 10 隻手指、零雜音！\n\n' +
            '【Android 手機／平板】\n' +
            '直接用 Android 版 Google Chrome 開本網頁：\n' +
            '• 有線：用 USB-C OTG 轉接線直插數碼鋼琴 USB-B（如有彈出 USB 通知，揀「MIDI」）。\n' +
            '• 無線藍牙：先裝免費 App「MIDI BLE Connect」連上數碼鋼琴藍牙 MIDI，再返 Chrome 開本網頁即自動認到！'
          );
        };
      }
      return;
    }
    if (st.midiAcc) { refreshMidiInputs(); return; }
    navigator.requestMIDIAccess().then(acc => {
      st.midiAcc = acc;
      acc.addEventListener('statechange', refreshMidiInputs);
      refreshMidiInputs();
    }).catch(() => {
      if (badge) { badge.textContent = '🎹 MIDI：未授權（可用電腦鍵盤 / 螢幕琴鍵）'; badge.className = 'pr-badge'; }
    });
  }

  function refreshMidiInputs() {
    if (!st.midiAcc) return;
    const names = [];
    st.midiAcc.inputs.forEach(inp => {
      names.push(inp.name || 'MIDI 裝置');
      if (!st.midiBound.has(inp)) {
        st.midiBound.add(inp);
        inp.addEventListener('midimessage', handleMidiMessage);
      }
    });
    st.midiInputs = names;
    const badge = $p('prMidiStat');
    if (!badge) return;
    if (names.length) {
      badge.textContent = '🎹 已連接：' + names[0] + (names.length > 1 ? ` 等 ${names.length} 部` : '');
      badge.className = 'pr-badge ok';
    } else {
      badge.textContent = '🎹 MIDI：未接駁（可用電腦鍵盤 / 螢幕琴鍵）';
      badge.className = 'pr-badge';
    }
  }

  function handleMidiMessage(ev) {
    if (!st.active) return;
    if (st.mcal && st.mcal.open) {
      if (isDown && !e.repeat && e.code === 'Escape') { e.preventDefault(); closeMicCalibrator(); return true; }
      return true;
    }
    if (st.cal && st.cal.open) {
      const cd = ev.data;
      if (cd && cd.length >= 3 && (cd[0] & 0xf0) === 0x90 && cd[2] > 0) {
        if (st.cal.running) onCalibrateTap(cd[1], 'midi');
      }
      return;
    }
    if (typeof window.hasOpenOverlay === 'function' && window.hasOpenOverlay()) return;
    if (window.PianoGame && PianoGame.active) return;
    if (window.Songcraft && Songcraft.isCapturingMIDI && Songcraft.isCapturingMIDI()) return;
    const d = ev.data;
    if (!d || d.length < 2) return;
    const status = d[0] & 0xf0;
    const pitch = d[1];
    const vel = d.length > 2 ? d[2] : 0;

    if (status === 0x90 && vel > 0) {
      if (st.midiQuickCtrl && (pitch === 21 || pitch === 23) && !scoreUsesLowestKeys()) {
        if (pitch === 21) { quickReplayCurrentChunk(); return; }
        if (pitch === 23) {
          if (st.copilot.pending) acceptCopilotSuggestion();
          else quickToggleCurrentChunkLoop();
          return;
        }
      }
      st.heldMidi.add(pitch);
      const allowMidiSnd = st.midiSound && !(window.MidiSoundPref && MidiSoundPref.muteComputerMidi);
      if (allowMidiSnd) {
        ensureSampler().then(() => {
          if (sampler) try { if (typeof window.setPianoLiveBrightness === 'function') window.setPianoLiveBrightness(vel / 127); sampler.triggerAttack(Tone.Frequency(pitch, 'midi').toNote(), Tone.immediate(), Math.max(0.15, vel / 127)); } catch (e) {}
        });
      }
      onInput(pitch, vel / 127, true, 'midi');
    } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
      st.heldMidi.delete(pitch);
      if (st.midiSound && sampler) {
        try { sampler.triggerRelease(Tone.Frequency(pitch, 'midi').toNote(), Tone.immediate()); } catch (e) {}
      }
      onInput(pitch, 0, false, 'midi');
    } else if (status === 0xb0 && pitch === 64) {
      // 紀錄外接 MIDI 電鋼琴延音踏板訊號（CC64）
      const down = vel >= 64;
      if (down !== st.pedalDown && st.running && !st.countingIn && S.arr) {
        st.pedalDown = down;
        const qCur = st.mode === 'wait'
          ? ((st.steps[st.stepIdx] && st.steps[st.stepIdx].q) || 0)
          : toScoreQ(curQ());
        const B = S.arr.B || 4;
        const barCur = Math.max(0, Math.min((S.arr.totalBars || 1) - 1, Math.floor(qCur / B + EPS)));
        const pe = { t: performance.now(), q: qCur, bar: barCur, val: vel, down };
        st.pedalEvents.push(pe); if (st.pedalEvents.length > 2000) st.pedalEvents.splice(0, st.pedalEvents.length - 2000);
        st.passPedalEvents.push(pe);
      } else {
        st.pedalDown = down;
      }
    }
  }

  /* ==================== 9. 電腦鍵盤輸入 ==================== */
  function onKey(e, isDown) {
    if (!st.active) return false;
    if (st.cal && st.cal.open) {
      if (isDown && !e.repeat) {
        if (e.code === 'Escape') { e.preventDefault(); closeCalibrator(); return true; }
        if (st.cal.running && (e.code === 'Space' || e.code === 'KeyC' || e.code === 'KeyA' || e.code === 'Enter')) {
          e.preventDefault();
          onCalibrateTap(60, 'kb');
          return true;
        }
      }
      return true;
    }
    if ((typeof window.hasOpenOverlay === 'function' && window.hasOpenOverlay()) || document.querySelector('.modal:not([hidden])') || (typeof PlayMode !== 'undefined' && PlayMode.open)) return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    if (isDown) {
      if (e.code === 'Escape') {
        if (st.pickABStep > 0) { setPickAB(0); setFeedback('已取消點選 A/B', 'info'); return true; }
        close();
        return true;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (st.demoPreview) stopTempoDemo({ autoStartPractice: true });
        else st.running ? stopRun(false) : startRun();
        return true;
      }
      if (st.mode === 'wait' && e.code === 'ArrowRight') {
        e.preventDefault();
        skipCurrentWaitStep(true);
        return true;
      }
      if (st.mode === 'wait' && e.code === 'ArrowLeft') {
        e.preventDefault();
        stepPrevWait();
        return true;
      }
      if (e.code === 'KeyR' && !st.kbInput) {
        e.preventDefault();
        restartRun();
        return true;
      }
      if (st.kbInput && (e.code === 'Minus' || e.code === 'Equal')) {
        e.preventDefault();
        KeyMap.shift(e.code === 'Minus' ? -12 : 12);
        updateKbBaseUI();
        return true;
      }
      if (!st.kbInput) return false;

      const m = KeyMap.get()[e.code];
      if (m == null) return false;
      e.preventDefault();
      if (e.repeat || st.heldKbCodes.has(e.code)) return true;
      st.heldKbCodes.add(e.code);
      AudioUnlock.kick();
      Live.ready().then(() => {
        if (st.heldKbCodes.has(e.code)) Live.on(m, 0.8);
      });
      onInput(m, 0.8, true, 'kb');
      return true;
    } else {
      if (!st.heldKbCodes.has(e.code)) return false;
      st.heldKbCodes.delete(e.code);
      const m = KeyMap.get()[e.code];
      if (m != null) {
        Live.off(m);
        onInput(m, 0, false, 'kb');
      }
      return true;
    }
  }

  window.addEventListener('keyup', e => {
    if (st.active) onKey(e, false);
  });

  /* ==================== 10. v90 鋼琴音色＋底噪校準精靈 ＋ 三重防雜音閘 ＋ 7–8 音和弦驗證 ==================== */
  const MCAL_SCALE_NOTES = [
    { m: 60, lbl: 'C4 (Do)' }, { m: 62, lbl: 'D4 (Re)' }, { m: 64, lbl: 'E4 (Mi)' },
    { m: 65, lbl: 'F4 (Fa)' }, { m: 67, lbl: 'G4 (Sol)' }, { m: 69, lbl: 'A4 (La)' },
    { m: 71, lbl: 'B4 (Ti)' }, { m: 72, lbl: 'C5 (高Do)' }
  ];
  const MCAL_WIDE_NOTES = [
    { m: 36, lbl: 'C2 (超低)' }, { m: 43, lbl: 'G2 (低音)' }, { m: 48, lbl: 'C3 (低Do)' },
    { m: 55, lbl: 'G3' }, { m: 60, lbl: 'C4 (中央Do)' }, { m: 64, lbl: 'E4' },
    { m: 67, lbl: 'G4' }, { m: 72, lbl: 'C5' }, { m: 84, lbl: 'C6 (高音)' }
  ];

  function syncPianoCalUI() {
    const btn = $p('prMicCalBtn');
    if (!btn || !window.MicHelper) return;
    const prof = MicHelper.getPianoProfile();
    btn.classList.toggle('calibrated', !!prof);
    btn.textContent = prof ? '🎹 琴聲已校準 ✓' : '🎹 校準琴聲';
  }

  function ensureMicCalModal() {
    if ($p('prMicCalModal')) return $p('prMicCalModal');
    const modal = document.createElement('div');
    modal.id = 'prMicCalModal';
    modal.className = 'pr-mcal-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="pr-mcal-card" role="dialog" aria-modal="true">
        <div class="pr-mcal-head">
          <h3>🎹 鋼琴音色與房間底噪校準（防雜音誤判）</h3>
          <button type="button" class="pr-btn" id="prMcalClose">✕ 關閉</button>
        </div>
        <p class="pr-mcal-desc">
          校準只需 <b>15 秒</b>：① 先靜默 2.5 秒掃描房間每個頻率嘅冷氣／環境底噪；② 再按平時正常音量喺數碼鋼琴逐粒彈音階，讓系統記低你部琴專屬嘅「尖針泛音指紋」——之後撞枱、咳聲、講嘢都會被自動隔走，唔再當錯音！
        </p>
        <div class="pr-mcal-modes">
          <button type="button" id="prMcalModeScale" class="on">⚡ 快速校準（推薦）<br><small style="font-weight:400;opacity:.85">Do Re Mi Fa Sol La Ti Do（C4–C5，8 粒音）</small></button>
          <button type="button" id="prMcalModeWide">🎹 全音域校準（C2–C6）<br><small style="font-weight:400;opacity:.85">跨八度 9 粒音，精準量度平板低音／高音特性</small></button>
        </div>
        <div class="pr-mcal-stage">
          <div class="pr-mcal-big" id="prMcalBig">準備好按「▶ 開始校準」</div>
          <div class="pr-mcal-sub" id="prMcalSub">開始後先保持安靜 2.5 秒，跟住跟畫面逐粒彈你部數碼鋼琴</div>
          <div class="pr-mcal-meter-row">
            <span>咪高峰音量</span>
            <span class="pr-mcal-bar"><i id="prMcalLvl"></i></span>
            <span id="prMcalRmsTxt">—</span>
          </div>
          <div class="pr-mcal-meter-row">
            <span>琴聲尖銳度</span>
            <span class="pr-mcal-bar sharp"><i id="prMcalSharp"></i></span>
            <span id="prMcalSharpTxt">—</span>
          </div>
        </div>
        <div class="pr-mcal-chips" id="prMcalChips"></div>
        <div class="pr-mcal-summary" id="prMcalSummary" hidden></div>
        <div class="pr-mcal-actions">
          <button type="button" class="pr-btn" id="prMcalSkipNote" hidden title="如果部琴唔方便彈呢粒音，可跳過並繼續下一粒">⏭ 跳過呢粒</button>
          <button type="button" class="pr-btn" id="prMcalClear" title="清除目前儲存嘅鋼琴校準指紋">↺ 重設校準</button>
          <button type="button" class="pr-btn primary" id="prMcalStartBtn">▶ 開始 15 秒校準</button>
          <button type="button" class="pr-btn primary" id="prMcalDoneBtn" hidden>✓ 完成並開始收音練琴</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.onclick = e => { if (e.target === modal) closeMicCalibrator(); };
    $p('prMcalClose').onclick = () => closeMicCalibrator();
    $p('prMcalModeScale').onclick = () => setMicCalMode('scale');
    $p('prMcalModeWide').onclick = () => setMicCalMode('wide');
    $p('prMcalStartBtn').onclick = () => st.mcal.running ? stopMicCalRun(true) : startMicCalRun();
    $p('prMcalSkipNote').onclick = () => advanceMicCalNote(true);
    $p('prMcalClear').onclick = () => {
      if (window.MicHelper) MicHelper.clearPianoProfile();
      syncPianoCalUI();
      if ($p('prMcalSummary')) $p('prMcalSummary').hidden = true;
      if ($p('prMcalSub')) $p('prMcalSub').textContent = '已清除舊校準指紋，可隨時重新按「▶ 開始 15 秒校準」';
    };
    $p('prMcalDoneBtn').onclick = () => {
      closeMicCalibrator();
      if (!st.micOn) startMic();
    };
    return modal;
  }

  function setMicCalMode(mode) {
    if (st.mcal.running) return;
    st.mcal.mode = mode === 'wide' ? 'wide' : 'scale';
    if ($p('prMcalModeScale')) $p('prMcalModeScale').classList.toggle('on', st.mcal.mode === 'scale');
    if ($p('prMcalModeWide')) $p('prMcalModeWide').classList.toggle('on', st.mcal.mode === 'wide');
    renderMicCalChips();
  }

  function getMicCalList() {
    return st.mcal.mode === 'wide' ? MCAL_WIDE_NOTES : MCAL_SCALE_NOTES;
  }

  function renderMicCalChips() {
    const host = $p('prMcalChips');
    if (!host) return;
    const list = getMicCalList();
    host.innerHTML = list.map((it, idx) => {
      const done = st.mcal.captured && st.mcal.captured[idx];
      const cur = st.mcal.running && st.mcal.phase === 'notes' && st.mcal.noteIdx === idx;
      const cls = cur ? 'cur' : (done ? 'ok' : '');
      return `<span class="pr-mcal-chip ${cls}">${done ? '✓ ' : ''}${it.lbl}</span>`;
    }).join('');
  }

  function openMicCalibrator() {
    if (!window.MicHelper || !MicHelper.isSupported()) {
      alert(window.MicHelper ? MicHelper.unsupportedReason('鋼琴校準') : '此瀏覽器唔支援咪高峰');
      return;
    }
    stopRun(true);
    stopMic();
    ensureMicCalModal();
    st.mcal.open = true;
    st.mcal.running = false;
    st.mcal.phase = 'idle';
    st.mcal.captured = [];
    renderMicCalChips();
    const prof = MicHelper.getPianoProfile();
    if ($p('prMcalSummary')) {
      if (prof) {
        $p('prMcalSummary').hidden = false;
        $p('prMcalSummary').innerHTML = `✅ <b>已載入你部數碼鋼琴校準指紋</b>（${prof.mode === 'wide' ? 'C2–C6 全音域' : 'Do–Do 快速'} · 採樣 ${prof.notesCount} 音 · 建議放大 ${prof.recommendedGain}x · 針尖門檻 ${prof.minPromDb.toFixed(1)} dB）<br>隨時可按「▶ 開始 15 秒校準」喺新房間重新校準，或者直接開始收音練琴！`;
      } else {
        $p('prMcalSummary').hidden = true;
      }
    }
    if ($p('prMcalBig')) $p('prMcalBig').textContent = prof ? '🎹 已有鋼琴校準指紋' : '準備好按「▶ 開始 15 秒校準」';
    if ($p('prMcalSub')) $p('prMcalSub').textContent = '開始後先保持安靜 2.5 秒掃描房間底噪，跟住正常音量逐粒彈鋼琴';
    if ($p('prMcalStartBtn')) $p('prMcalStartBtn').textContent = prof ? '▶ 重新校準（15 秒）' : '▶ 開始 15 秒校準';
    if ($p('prMcalSkipNote')) $p('prMcalSkipNote').hidden = true;
    if ($p('prMcalDoneBtn')) $p('prMcalDoneBtn').hidden = !prof;
    $p('prMicCalModal').hidden = false;
  }

  function closeMicCalibrator() {
    if (!st.mcal.open) return;
    stopMicCalRun(true);
    st.mcal.open = false;
    if ($p('prMicCalModal')) $p('prMicCalModal').hidden = true;
  }

  async function startMicCalRun() {
    stopMicCalRun(true);
    try {
      const mh = await window.MicHelper.acquire({
        owner: 'practice_cal',
        feature: '鋼琴校準收音',
        echoCancellation: false,
        needContext: true,
        stopPrev: () => stopMicCalRun(true)
      });
      const ctx = mh.ctx;
      const chain = mh.buildPreampChain ? mh.buildPreampChain(ctx) : null;
      const feed = chain ? chain.output : ctx.createMediaStreamSource(mh.stream);
      const an = ctx.createAnalyser();
      an.fftSize = 8192;
      an.smoothingTimeConstant = 0.20;
      feed.connect(an);
      mh.connectSilentSink(an);

      const list = getMicCalList();
      st.mcal.running = true;
      st.mcal.phase = 'quiet';
      st.mcal.handle = mh;
      st.mcal.chain = chain;
      st.mcal.analyser = an;
      st.mcal.freqBuf = new Float32Array(an.frequencyBinCount);
      st.mcal.timeBuf = new Float32Array(an.fftSize);
      st.mcal.startedAt = performance.now();
      st.mcal.quietRmsList = [];
      st.mcal.quietNoteBuckets = Array.from({ length: 128 }, () => []);
      st.mcal.noiseRms = 0.001;
      st.mcal.noiseNoteDb = new Array(128).fill(-85);
      st.mcal.noteIdx = 0;
      st.mcal.noteHold = 0;
      st.mcal.noteSamples = [];
      st.mcal.captured = new Array(list.length).fill(null);
      st.mcal.waitQuietUntil = 0;

      if ($p('prMcalStartBtn')) $p('prMcalStartBtn').textContent = '■ 停止校準';
      if ($p('prMcalDoneBtn')) $p('prMcalDoneBtn').hidden = true;
      if ($p('prMcalSummary')) $p('prMcalSummary').hidden = true;
      if ($p('prMcalBig')) $p('prMcalBig').textContent = '🤫 請保持安靜（2.5 秒）…';
      if ($p('prMcalSub')) $p('prMcalSub').textContent = '正掃描房間冷氣、風扇與咪高峰逐頻底噪，請先唔好彈琴';
      renderMicCalChips();
      micCalLoop();
    } catch (err) {
      stopMicCalRun(true);
      const msg = window.MicHelper ? MicHelper.formatError(err, '鋼琴校準收音') : ('開唔到咪高峰：' + (err.message || err));
      if ($p('prMcalSub')) $p('prMcalSub').textContent = '❌ ' + msg.replace(/\n+/g, ' ');
      alert(msg);
    }
  }

  function stopMicCalRun(aborted) {
    if (st.mcal.raf) { cancelAnimationFrame(st.mcal.raf); st.mcal.raf = 0; }
    if (st.mcal.chain) { try { st.mcal.chain.disconnect(); } catch (e) {} st.mcal.chain = null; }
    if (st.mcal.handle) { try { st.mcal.handle.release(); } catch (e) {} st.mcal.handle = null; }
    st.mcal.analyser = null;
    st.mcal.running = false;
    if ($p('prMcalLvl')) $p('prMcalLvl').style.width = '0%';
    if ($p('prMcalSharp')) $p('prMcalSharp').style.width = '0%';
    if ($p('prMcalSkipNote')) $p('prMcalSkipNote').hidden = true;
    if ($p('prMcalStartBtn')) $p('prMcalStartBtn').textContent = '▶ 重新校準（15 秒）';
    if (aborted && st.mcal.open && st.mcal.phase !== 'done') {
      st.mcal.phase = 'idle';
      if ($p('prMcalBig')) $p('prMcalBig').textContent = '已停止校準';
    }
  }

  function advanceMicCalNote(skipped) {
    if (!st.mcal.running || st.mcal.phase !== 'notes') return;
    const list = getMicCalList();
    if (!skipped && st.mcal.noteSamples.length) {
      const sArr = st.mcal.noteSamples;
      const avgRms = sArr.reduce((a, x) => a + x.rms, 0) / sArr.length;
      const avgProm = sArr.reduce((a, x) => a + x.prom, 0) / sArr.length;
      const avgH2 = sArr.reduce((a, x) => a + x.h2DiffDb, 0) / sArr.length;
      const avgH3 = sArr.reduce((a, x) => a + x.h3DiffDb, 0) / sArr.length;
      st.mcal.captured[st.mcal.noteIdx] = {
        midi: list[st.mcal.noteIdx].m,
        rms: avgRms,
        prom: avgProm,
        h2DiffDb: avgH2,
        h3DiffDb: avgH3
      };
    }
    st.mcal.noteIdx++;
    st.mcal.noteHold = 0;
    st.mcal.noteSamples = [];
    st.mcal.waitQuietUntil = performance.now() + 260;

    if (st.mcal.noteIdx >= list.length) {
      finishMicCalRun();
      return;
    }
    const nxt = list[st.mcal.noteIdx];
    renderMicCalChips();
    if ($p('prMcalBig')) $p('prMcalBig').textContent = `🎹 請彈：${nxt.lbl}`;
    if ($p('prMcalSub')) $p('prMcalSub').textContent = `正常音量彈穩 ${nxt.lbl}（約半秒），系統自動認到就會跳下一粒！`;
  }

  function finishMicCalRun() {
    const valid = (st.mcal.captured || []).filter(Boolean);
    const noiseRms = st.mcal.noiseRms || 0.001;
    const noiseNoteDb = st.mcal.noiseNoteDb ? st.mcal.noiseNoteDb.slice() : new Array(128).fill(-85);
    const mode = st.mcal.mode;
    stopMicCalRun(false);
    st.mcal.phase = 'done';
    renderMicCalChips();

    if (valid.length < 3) {
      if ($p('prMcalBig')) $p('prMcalBig').textContent = '⚠ 採樣音數唔夠（最少 3 粒）';
      if ($p('prMcalSub')) $p('prMcalSub').textContent = '請調高旁邊「放大」至 8x–10x 再按「▶ 重新校準」試多次';
      return;
    }

    const rmsList = valid.map(x => x.rms).sort((a, b) => a - b);
    const promList = valid.map(x => x.prom).sort((a, b) => a - b);
    const medPianoRms = rmsList[rmsList.length >> 1];
    const p25Prom = promList[Math.floor(promList.length * 0.25)] || 12;
    const minPromDb = Math.max(7.8, Math.min(13.5, Math.round((p25Prom * 0.56) * 10) / 10));

    // 計算分區泛音比（用於 7–8 音和弦高八度／五度碰撞辨識）
    const calcReg = arr => arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : -8;
    const h2Low = calcReg(valid.filter(x => x.midi <= 54).map(x => x.h2DiffDb));
    const h2Mid = calcReg(valid.filter(x => x.midi > 54 && x.midi <= 72).map(x => x.h2DiffDb));
    const h2Hi = calcReg(valid.filter(x => x.midi > 72).map(x => x.h2DiffDb));
    const h3Mid = calcReg(valid.map(x => x.h3DiffDb));

    // 按實測音量微調建議前置放大（目標：正常彈奏 RMS 落喺 ~0.045–0.14 之間最穩）
    const curGain = window.MicHelper ? MicHelper.getPreampGain() : 6;
    let recGain = curGain;
    if (medPianoRms < 0.018 && curGain < 12) recGain = Math.min(12, Math.round(curGain * 1.5 * 2) / 2);
    else if (medPianoRms > 0.26 && curGain > 1) recGain = Math.max(1, Math.round(curGain * 0.7 * 2) / 2);
    const allowedGains = [1, 2.5, 4, 6, 8, 10, 12];
    recGain = allowedGains.reduce((best, g) => Math.abs(g - recGain) < Math.abs(best - recGain) ? g : best, curGain);

    const snrDb = Math.round(20 * Math.log10(Math.max(1.2, medPianoRms / Math.max(0.0002, noiseRms))));
    const profile = {
      v: 90,
      mode,
      notesCount: valid.length,
      noiseRms,
      noiseNoteDb,
      pianoRms: medPianoRms,
      minPromDb,
      h2RatioDb: { low: h2Low, mid: h2Mid, hi: h2Hi },
      h3RatioDb: h3Mid,
      recommendedGain: recGain,
      snrDb,
      calibratedAt: Date.now()
    };
    if (window.MicHelper) {
      MicHelper.savePianoProfile(profile);
      if (recGain !== curGain) MicHelper.setPreampGain(recGain);
    }
    syncPianoCalUI();

    if ($p('prMcalBig')) $p('prMcalBig').textContent = '✅ 鋼琴音色與底噪校準完成！';
    if ($p('prMcalSub')) $p('prMcalSub').textContent = '系統已記低你部數碼鋼琴指紋，撞枱、咳聲同環境雜音都會自動過濾！';
    if ($p('prMcalSummary')) {
      $p('prMcalSummary').hidden = false;
      $p('prMcalSummary').innerHTML = `
        <b>🎹 校準報告：</b>成功記錄 ${valid.length} 粒琴鍵指紋（琴聲信噪比 <b>+${snrDb} dB</b> · 針尖門檻 <b>${minPromDb.toFixed(1)} dB</b> · 前置放大 <b>${recGain}x</b>）<br>
        🛡️ 已開啟三重防雜音閘（逐頻扣底噪＋針尖形狀＋泛音檢定）及 <b>7–8 音雙手和弦譜面驗證</b>！
      `;
    }
    if ($p('prMcalDoneBtn')) $p('prMcalDoneBtn').hidden = false;
    if (window.VoiceCoach) {
      VoiceCoach.speak('鋼琴音色同底噪校準完成！而家撞枱同咳聲都會自動過濾，可以安心開咪練琴喇！', { level: 'cue', important: true });
    }
  }

  function micCalLoop() {
    if (!st.mcal.running || !st.mcal.analyser || !st.mcal.handle) return;
    st.mcal.raf = requestAnimationFrame(micCalLoop);

    const an = st.mcal.analyser;
    const ctx = st.mcal.handle.ctx;
    if (ctx && ctx.state === 'suspended') { try { ctx.resume().catch(() => {}); } catch (e) {} }
    const sr = ctx.sampleRate;
    const binHz = sr / an.fftSize;
    an.getFloatTimeDomainData(st.mcal.timeBuf);
    an.getFloatFrequencyData(st.mcal.freqBuf);

    let sq = 0;
    const tb = st.mcal.timeBuf;
    for (let i = 0; i < tb.length; i += 4) sq += tb[i] * tb[i];
    const rms = Math.sqrt(sq / (tb.length / 4));
    const lvlPct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : Math.min(100, Math.round(rms * 400));
    if ($p('prMcalLvl')) $p('prMcalLvl').style.width = lvlPct + '%';
    if ($p('prMcalRmsTxt')) $p('prMcalRmsTxt').textContent = `${lvlPct}%`;

    const now = performance.now();
    if (st.mcal.phase === 'quiet') {
      const elapsed = now - st.mcal.startedAt;
      const rem = Math.max(0, (2500 - elapsed) / 1000);
      st.mcal.quietRmsList.push(rms);
      const fb = st.mcal.freqBuf;
      const maxBin = fb.length - 2;
      for (let m = 36; m <= 96; m++) {
        const f0 = 440 * Math.pow(2, (m - 69) / 12);
        const idx = Math.round(f0 / binHz);
        if (idx >= 2 && idx < maxBin) {
          const db = Math.max(fb[idx - 1], fb[idx], fb[idx + 1]);
          if (isFinite(db)) st.mcal.quietNoteBuckets[m].push(db);
        }
      }
      if ($p('prMcalBig')) $p('prMcalBig').textContent = `🤫 保持安靜掃描底噪… ${rem.toFixed(1)}s`;
      if ($p('prMcalSharp')) $p('prMcalSharp').style.width = `${Math.min(100, Math.round((elapsed / 2500) * 100))}%`;
      if ($p('prMcalSharpTxt')) $p('prMcalSharpTxt').textContent = `${Math.min(100, Math.round((elapsed / 2500) * 100))}%`;

      if (elapsed >= 2500) {
        const qr = st.mcal.quietRmsList.slice().sort((a, b) => a - b);
        st.mcal.noiseRms = qr.length ? (qr[Math.floor(qr.length * 0.85)] || 0.001) : 0.001;
        for (let m = 36; m <= 96; m++) {
          const b = st.mcal.quietNoteBuckets[m].sort((a, c) => a - c);
          st.mcal.noiseNoteDb[m] = b.length ? b[Math.floor(b.length * 0.85)] : -85;
        }
        st.mcal.phase = 'notes';
        st.mcal.noteIdx = 0;
        st.mcal.noteHold = 0;
        st.mcal.noteSamples = [];
        const first = getMicCalList()[0];
        renderMicCalChips();
        if ($p('prMcalBig')) $p('prMcalBig').textContent = `🎹 請彈：${first.lbl}`;
        if ($p('prMcalSub')) $p('prMcalSub').textContent = `底噪掃描完成！而家請用正常音量彈實 ${first.lbl}（約半秒）`;
        if ($p('prMcalSkipNote')) $p('prMcalSkipNote').hidden = false;
      }
      return;
    }

    if (st.mcal.phase === 'notes') {
      if (now < st.mcal.waitQuietUntil) return;
      const list = getMicCalList();
      const target = list[st.mcal.noteIdx];
      if (!target) return;
      const sample = MicHelper.sampleCalibrationNote(st.mcal.freqBuf, st.mcal.timeBuf, sr, an.fftSize, target.m, st.mcal.noiseNoteDb, st.mcal.noiseRms);
      const contrast = sample.shape ? Math.max(0, Math.min(35, sample.shape.peakContrast)) : 0;
      if ($p('prMcalSharp')) $p('prMcalSharp').style.width = `${Math.round((contrast / 30) * 100)}%`;
      if ($p('prMcalSharpTxt')) $p('prMcalSharpTxt').textContent = `${Math.round(contrast)} dB`;

      if (sample.status === 'noise') {
        st.mcal.noteHold = 0;
        if ($p('prMcalSub')) $p('prMcalSub').textContent = `🛡️ 偵測到非琴聲雜音（已自動過濾），請彈數碼鋼琴 ${target.lbl}`;
        return;
      }
      if (sample.status === 'hit') {
        st.mcal.noteHold++;
        st.mcal.noteSamples.push(sample);
        if ($p('prMcalSub')) $p('prMcalSub').textContent = `✨ 認到 ${target.lbl} 琴聲（尖銳度 +${Math.round(sample.prom)} dB）… 鎖定中`;
        if (st.mcal.noteHold >= 5) {
          advanceMicCalNote(false);
        }
      } else if (sample.status === 'quiet') {
        if (st.mcal.noteHold > 0) st.mcal.noteHold = Math.max(0, st.mcal.noteHold - 1);
      }
    }
  }

  async function startMic() {
    const btn = $p('prMicBtn');
    try {
      if (st.mcal && st.mcal.open) closeMicCalibrator();
      if (window.MicHelper && !MicHelper.isSupported()) {
        const msg = MicHelper.unsupportedReason('陪練真琴收音');
        setFeedback('❌ ' + msg, 'err');
        alert(msg);
        return;
      }
      if (btn) btn.textContent = '🎙 開咪中…';
      const mh = await window.MicHelper.acquire({
        owner: 'practice',
        feature: '陪練真琴收音',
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
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0.20;
      feed.connect(analyser);
      mh.connectSilentSink(analyser);

      st.micHandle = mh;
      st.micChain = chain;
      st.micSource = src;
      st.micStream = stream;
      st.micCtx = ctx;
      st.micAnalyser = analyser;
      st.micFreqBuf = new Float32Array(analyser.frequencyBinCount);
      st.micTimeBuf = new Float32Array(analyser.fftSize);
      st.micNoiseTracker = window.MicHelper ? MicHelper.createNoiseTracker() : null;
      st.micPrevEnergy.fill(0);
      st.micHoldFrames.fill(0);
      st.micCooldown.fill(0);
      st.micTargetHold.fill(0);
      st.micTargetPrevE.fill(0);
      st.micLastWrongAt = 0;
      st.micChordOnsetAt = 0;
      st.micChordStepId = -1;
      st.micStartedAt = performance.now();
      st.micPeakSeen = 0;
      st.micSilenceWarned = false;
      st.micOn = true;

      if (btn) { btn.textContent = '🎙 真琴收音：開'; btn.classList.add('on'); }
      if ($p('prOctTol') && !st.octTolerant) {
        st.octTolerant = true;
        $p('prOctTol').checked = true;
      }
      const gCur = window.MicHelper ? MicHelper.getPreampGain() : 1;
      const hasCal = !!(window.MicHelper && MicHelper.getPianoProfile());
      const calHint = hasCal ? '已套用琴聲指紋＋防雜音閘' : '防雜音閘運作中（建議先撳「🎹 校準琴聲」15 秒更準！）';
      setFeedback(`🎙 真琴收音已開（${gCur}x 放大 · ${calHint}）`, 'info');
      micLoop();
    } catch (err) {
      console.error(err);
      stopMic();
      const msg = window.MicHelper ? MicHelper.formatError(err, '陪練真琴收音') : ('開唔到咪高峰：' + (err.message || err));
      setFeedback('❌ ' + msg.replace(/\n+/g, ' '), 'err');
      alert(msg);
    }
  }

  function stopMic() {
    st.micOn = false;
    if (st.micRaf) { cancelAnimationFrame(st.micRaf); st.micRaf = 0; }
    if (st.micChain) { try { st.micChain.disconnect(); } catch (e) {} st.micChain = null; }
    if (st.micSource) { try { st.micSource.disconnect(); } catch (e) {} st.micSource = null; }
    st.micNoiseTracker = null;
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
    if ($p('prMicBtn')) { $p('prMicBtn').textContent = '🎙 真琴收音：關'; $p('prMicBtn').classList.remove('on'); }
    if ($p('prMicLvl')) $p('prMicLvl').style.width = '0%';
    if ($p('prMicNotes')) { $p('prMicNotes').textContent = '—'; $p('prMicNotes').classList.remove('noise-blocked'); }
  }

  // 取得目前樂譜預期要彈嘅目標音（支援單音以至 7–8 音雙手大合手和弦！）
  function getActiveExpectedMicTargets() {
    if (!st.active || !S.arr) return { stepKey: -1, pitches: [], upcomingPitches: new Set() };
    const upcoming = new Set();
    if (st.mode === 'wait' && st.steps.length) {
      const idx = Math.max(0, Math.min(st.steps.length - 1, st.stepIdx || 0));
      const cur = st.steps[idx];
      const pitches = cur ? cur.targets.map(t => t.pitch) : [];
      if (cur && cur.gracePitches) cur.gracePitches.forEach(gp => upcoming.add(gp));
      for (let k = idx; k <= Math.min(st.steps.length - 1, idx + 2); k++) {
        for (const t of st.steps[k].targets) upcoming.add(t.pitch);
      }
      return { stepKey: idx, pitches, upcomingPitches: upcoming };
    }
    if (st.mode === 'tempo' && st.running && !st.countingIn && st.tempoNotes.length) {
      const spq = 60 / Math.max(20, (S.arr.bpm || 90) * (st.speed || 1));
      const qNow = toScoreQ(curQ()) - latencyOffsetQ();
      const winQ = Math.min(0.32 / spq, 0.85);
      const near = [];
      for (const tn of st.tempoNotes) {
        if (tn.status !== 'pending') continue;
        const dq = effQ(tn.q) - qNow;
        if (Math.abs(dq) <= winQ) {
          near.push(tn.pitch);
          upcoming.add(tn.pitch);
        } else if (dq > 0 && dq <= winQ * 2.4) {
          upcoming.add(tn.pitch);
        }
      }
      const uniqueNear = [...new Set(near)];
      return { stepKey: Math.floor(qNow * 4), pitches: uniqueNear, upcomingPitches: upcoming };
    }
    return { stepKey: -1, pitches: [], upcomingPitches: upcoming };
  }

  function micLoop() {
    if (!st.micOn || !st.micAnalyser || !st.micCtx) return;
    st.micRaf = requestAnimationFrame(micLoop);

    if (st.micCtx.state === 'suspended') {
      try { st.micCtx.resume().catch(() => {}); } catch (e) {}
    }

    const an = st.micAnalyser;
    const sr = st.micCtx.sampleRate;
    an.getFloatTimeDomainData(st.micTimeBuf);
    an.getFloatFrequencyData(st.micFreqBuf);

    const exp = getActiveExpectedMicTargets();
    const isBigChord = exp.pitches.length >= 4;

    const res = window.MicHelper && MicHelper.analyzePianoFrame
      ? MicHelper.analyzePianoFrame(st.micFreqBuf, st.micTimeBuf, sr, an.fftSize, {
          noiseTracker: st.micNoiseTracker,
          sens: st.micSens,
          bigChord: isBigChord
        })
      : null;
    if (!res) return;

    const rms = res.rms;
    st.micRms = rms;
    if (rms > (st.micPeakSeen || 0)) st.micPeakSeen = rms;
    const lvlPct = window.MicHelper ? MicHelper.levelPctFromRms(rms) : Math.min(100, Math.round(rms * 400));
    if ($p('prMicLvl')) $p('prMicLvl').style.width = lvlPct + '%';

    if (!st.micSilenceWarned && st.micStartedAt && (performance.now() - st.micStartedAt) > 4500 && (st.micPeakSeen || 0) < 0.0004) {
      st.micSilenceWarned = true;
      setFeedback('⚠ 咪高峰已開但訊號極微：可將「放大」調去 8x–12x 或撳「🎹 校準琴聲」；如用 iPad 接住 USB／藍牙請先拔除', 'info');
    }

    const notesEl = $p('prMicNotes');
    if (res.rejected === 'silent') {
      st.micHoldFrames.fill(0);
      st.micPrevEnergy.fill(0);
      st.micTargetHold.fill(0);
      st.micTargetPrevE.fill(0);
      if (notesEl) { notesEl.textContent = '（靜音）'; notesEl.classList.remove('noise-blocked'); }
      return;
    }

    // 撞枱、咳聲、拍手、吹氣、講嘢雜音 → 直接攔截！絕唔送去 onInput()，絕唔染紅份譜！
    if (!res.isPiano) {
      st.micHoldFrames.fill(0);
      st.micTargetHold.fill(0);
      if (notesEl) {
        const lbl = res.rejected === 'thump' ? '🛡️ 隔走撞擊聲' : (res.rejected === 'breath' ? '🛡️ 隔走氣聲/咳' : '🛡️ 雜音已過濾');
        notesEl.textContent = lbl;
        notesEl.classList.add('noise-blocked');
      }
      return;
    }
    if (notesEl) notesEl.classList.remove('noise-blocked');

    const now = performance.now();
    const noteScore = res.noteScore;
    const noteRawE = res.noteRawE;
    const noteProm = res.noteProm;
    const maxRawE = res.maxRawE || 1;
    const maxScore = res.maxScore || 1;
    const vel = Math.min(1, Math.max(0.25, rms * 10));
    const shown = [];

    // ===== 通道 A：譜面引導多音和弦驗證（解除 4 音上限！支援 2–10 音雙手大合手和弦！） =====
    let chordMatchedAny = false;
    let chordEnergyRatio = 0;
    const expSet = new Set(exp.pitches);
    const expPcSet = new Set(exp.pitches.map(p => ((p % 12) + 12) % 12));

    if (exp.pitches.length > 0 && st.active) {
      if (exp.stepKey !== st.micChordStepId) {
        st.micChordStepId = exp.stepKey;
        st.micChordOnsetAt = 0;
        st.micTargetHold.fill(0);
      }

      // 計算「屬於目標和弦音類」嘅總能量比例，防止亂拍雜音騙過大合手驗證
      let onChordSum = 0, offChordSum = 0;
      for (let m = 36; m <= 96; m++) {
        const e = noteRawE[m];
        if (e <= 0) continue;
        const pc = ((m % 12) + 12) % 12;
        // 目標音本身或其純五度（第 3 泛音）皆屬和弦合法共振
        let belongs = expPcSet.has(pc);
        if (!belongs) {
          for (const tp of exp.pitches) {
            if (m === tp + 12 || m === tp + 19 || m === tp + 24 || m === tp + 28) { belongs = true; break; }
          }
        }
        if (belongs) onChordSum += e;
        else offChordSum += e;
      }
      chordEnergyRatio = (onChordSum + offChordSum) > 0 ? (onChordSum / (onChordSum + offChordSum)) : 0;

      const minRel = exp.pitches.length >= 4 ? 0.08 : (exp.pitches.length >= 2 ? 0.14 : 0.24);
      const minPromTarget = Math.max(5.8, (res.promThr || 9.2) * (exp.pitches.length >= 4 ? 0.65 : 0.78));
      const verifiedInStep = new Set();

      for (const tp of exp.pitches) {
        // 如開啟八度寬容，同步檢查目標音上下八度能量
        let bestE = noteRawE[tp] || 0;
        let bestProm = noteProm[tp] || 0;
        if (st.octTolerant) {
          for (const sh of [-12, 12]) {
            const m2 = tp + sh;
            if (m2 >= 36 && m2 <= 96 && noteRawE[m2] > bestE) {
              bestE = noteRawE[m2];
              bestProm = Math.max(bestProm, noteProm[m2]);
            }
          }
        }

        const hitNow = bestE >= Math.max(0.75, maxRawE * minRel) && bestProm >= minPromTarget;
        if (hitNow) {
          st.micTargetHold[tp] = Math.min(10, st.micTargetHold[tp] + 1);
          shown.push(noteName(tp));
          const isNewOnset = bestE > st.micTargetPrevE[tp] * 1.18 || st.micTargetHold[tp] === 2;
          if (st.micTargetHold[tp] >= 2) verifiedInStep.add(tp);
          if (st.micTargetHold[tp] >= 2 && isNewOnset && now > st.micCooldown[tp]) {
            st.micCooldown[tp] = now + 230;
            if (!st.micChordOnsetAt) st.micChordOnsetAt = now;
            chordMatchedAny = true;
            onInput(tp, vel, true, 'mic');
          }
        } else {
          st.micTargetHold[tp] = 0;
        }
        st.micTargetPrevE[tp] = st.micTargetPrevE[tp] * 0.55 + bestE * 0.45;
      }

      // 大合手和弦（4–10 粒同時落鍵）泛音遮蔽救援：
      // 當 ≥65% 嘅目標音已直接驗證命中（例如 7 音中已直接認到 5 音、8 音中認到 6 音），
      // 且整體頻譜和弦吻合度 ≥55%、冇明顯強錯音干擾 → 自動補確認被低音泛音遮蔽嘅 1–2 粒內聲部！
      if (st.mode === 'wait' && st.running && exp.pitches.length >= 4 && chordEnergyRatio >= 0.55) {
        const curStepObj = st.steps[st.stepIdx];
        if (curStepObj && curStepObj.targets.length >= 4) {
          const hitCnt = curStepObj.targets.filter(t => st.hitInStep.has(t.pitch) || verifiedInStep.has(t.pitch)).length;
          const needDirect = Math.ceil(curStepObj.targets.length * 0.65);
          // 確認唔存在強勁嘅和弦外錯音峰值
          let maxOffScore = 0;
          for (let m = 36; m <= 96; m++) {
            const pc = ((m % 12) + 12) % 12;
            if (!expPcSet.has(pc) && noteScore[m] > maxOffScore) maxOffScore = noteScore[m];
          }
          if (hitCnt >= needDirect && maxOffScore < maxRawE * 0.52 && (now - (st.micChordOnsetAt || now)) <= 520) {
            for (const t of curStepObj.targets) {
              if (!st.hitInStep.has(t.pitch) && now > st.micCooldown[t.pitch]) {
                st.micCooldown[t.pitch] = now + 260;
                chordMatchedAny = true;
                onInput(t.pitch, vel, true, 'mic');
              }
            }
          }
        }
      }
    }

    // ===== 通道 B：非目標音／錯音（極嚴格雙重守衛，杜絕雜音或殘響將成份譜變紅！） =====
    const cands = [];
    const nonTargetPromReq = (res.promThr || 9.2) + 3.2;
    for (let m = 36; m <= 96; m++) {
      if (expSet.has(m)) continue;
      const e = noteScore[m];
      if (e < maxScore * 0.42 || e < 1.8) continue;
      if (noteProm[m] < nonTargetPromReq) continue;
      if (e < noteScore[m - 1] * 1.12 || e < noteScore[m + 1] * 1.12) continue;
      if (m >= 48 && noteRawE[m - 12] > e * 0.62) continue;
      if (m >= 55 && noteRawE[m - 19] > e * 0.72) continue;
      // 如果係目前預期和弦音嘅泛音（高八度／十二度／雙八度），絕唔當錯音！
      let isExpHarmonic = false;
      for (const tp of exp.pitches) {
        if (m === tp + 12 || m === tp + 19 || m === tp + 24 || m === tp + 28) { isExpHarmonic = true; break; }
      }
      if (isExpHarmonic) continue;
      cands.push({ m, e });
    }
    cands.sort((a, b) => b.e - a.e);
    // 自由模式最多顯示 4 音；陪練運行中每幀最多容許 1 粒極確定嘅非目標音，防滿江紅！
    const topNonTarget = cands.slice(0, st.running ? 1 : 4);
    const activeNonSet = new Set(topNonTarget.map(x => x.m));

    for (let m = 36; m <= 96; m++) {
      if (expSet.has(m)) continue;
      if (activeNonSet.has(m)) {
        st.micHoldFrames[m] = Math.min(12, st.micHoldFrames[m] + 1);
        shown.push(noteName(m));
        const isUpcoming = exp.upcomingPitches.has(m);
        const needHold = isUpcoming ? 2 : 3; // 錯音必須連續穩定 3 幀 (~50ms) 先算真彈錯！
        const riseRatio = isUpcoming ? 1.25 : 1.45;
        const rise = noteScore[m] > st.micPrevEnergy[m] * riseRatio || st.micHoldFrames[m] === needHold;
        const wrongThrottleOk = isUpcoming || (!chordMatchedAny && (now - (st.micLastWrongAt || 0)) >= 450);
        if (st.micHoldFrames[m] >= needHold && rise && now > st.micCooldown[m] && wrongThrottleOk) {
          st.micCooldown[m] = now + (isUpcoming ? 240 : 420);
          if (!isUpcoming) st.micLastWrongAt = now;
          onInput(m, vel, true, 'mic');
        }
      } else {
        st.micHoldFrames[m] = 0;
      }
      st.micPrevEnergy[m] = st.micPrevEnergy[m] * 0.65 + noteScore[m] * 0.35;
    }

    if (notesEl) {
      const uniq = [...new Set(shown)];
      notesEl.textContent = uniq.length ? uniq.slice(0, 5).join(' ') : '—';
    }
  }

  /* ==================== 11. 開關陪練模式 & 生命週期 ==================== */
  function open() {
    if (!S.arr) {
      alert('請先匯入樂譜、上載音頻，或者撳頂部「示範」開一首歌再試陪練！');
      return;
    }
    buildUI();
    if (window.VoiceCoach) VoiceCoach.unlock();
    if (S.editing && typeof Ed !== 'undefined') Ed.stop();
    if (S.playing) pause();

    st.active = true;
    document.body.classList.add('practicing');
    const bar = $p('practiceBar');
    if (bar) bar.hidden = false;
    if ($p('btnPractice')) $p('btnPractice').classList.add('on');

    if (document.body.classList.contains('roll-off') && !document.body.classList.contains('pure-mode') && typeof setRoll === 'function') {
      setRoll('on');
    }

    st.speed = Math.max(0.25, Math.min(1.25, S.speed || 1));
    setPracticeSpeed(st.speed);

    const maxB = S.arr.totalBars || 1;
    if (lastScoreSig !== scoreSignature()) {
      lastScoreSig = scoreSignature();
      st.loopA = 1;
      st.loopB = Math.min(4, maxB);
      st.loopOn = false;
      if ($p('prLoopOn')) $p('prLoopOn').checked = false;
      st.barErrors.clear();
      st.noteMarks.clear();
      st.stats = { hit: 0, wrong: 0, miss: 0, streak: 0, maxStreak: 0, loops: 0 };
      st.eventLog = [];
    }
    clampLoopBars();
    if (typeof window.kbFitScore === 'function') window.kbFitScore(false);
    indexScoreSvg();
    rebuildTargets();
    paintScoreMarks();
    updateStatsUI();
    renderWeakBars();
    if (st.chunkCtrl === 'ladder' && !st.ladder.stages.length) initChunkLadder(false);
    syncLadderUI();
    syncFloatDockUI();
    initMIDI();
    setTimeout(() => { try { sizeCanvas(); } catch (e) {} }, 60);
  }

  function close() {
    st.lastOverrun = null;
    st.startGuard = null;
    if (st.mcal && st.mcal.open) closeMicCalibrator();
    if (st.cal && st.cal.open) closeCalibrator();
    if (st.demoPreview) stopTempoDemo({ silent: true });
    stopRun(true);
    stopMic();
    setPickAB(0);
    st.oneTakeExam = null;
    syncOneTakeUI();
    st.active = false;
    st.waitDisplayQ = null;
    st.activeKeys.clear();
    S._prMute = new Set();
    if (st._pureByStart && typeof window.setPureMode === 'function') {
      st._pureByStart = false;
      window.setPureMode(false);
    }
    dismissCopilotToast();
    if (window.MemoryStage && MemoryStage.onPracticeClose) MemoryStage.onPracticeClose();
    document.body.classList.remove('practicing', 'pr-running');
    if ($p('practiceBar')) $p('practiceBar').hidden = true;
    if ($p('btnPractice')) $p('btnPractice').classList.remove('on');
    paintScoreMarks();
    if (S.arr) buildPart();
    setTimeout(() => { try { sizeCanvas(); } catch (e) {} }, 60);
  }

  function toggle() {
    st.active ? close() : open();
  }

  function onScoreRender() {
    if (!st.active) return;
    indexScoreSvg();
    const sig = scoreSignature();
    if (sig !== lastScoreSig) {
      lastScoreSig = sig;
      stopRun(true);
      st.barErrors.clear();
      st.noteMarks.clear();
      st.loopA = 1;
      st.loopB = Math.min(4, (S.arr && S.arr.totalBars) || 1);
      clampLoopBars();
      rebuildTargets();
      renderWeakBars();
    }
    paintScoreMarks();
    if (st.running && typeof window.ensureSystemView === 'function') {
      const curB = (st.mode === 'wait' && st.steps[st.stepIdx])
        ? st.steps[st.stepIdx].bar
        : Math.max(0, Math.floor(toScoreQ(curQ()) / ((S.arr && S.arr.B) || 4)));
      setTimeout(() => { if (st.active && st.running) window.ensureSystemView(curB, { force: true }); }, 35);
    }
  }

  // 與底部主速度掣同步
  ['spdDown', 'spdUp'].forEach(id => {
    const el = $p(id);
    if (el) el.addEventListener('click', () => {
      if (st.active) setTimeout(() => setPracticeSpeed(S.speed), 10);
    });
  });

  // 綁定頂部按鈕
  const btn = $p('btnPractice');
  if (btn) btn.onclick = toggle;

  return {
    get active() { return st.active; },
    get running() { return st.running; },
    get mode() { return st.mode; },
    open,
    close,
    toggle,
    startRun,
    stopRun,
    restartRun,
    onInput,
    onKey,
    onScoreClick,
    onScoreRender,
    tick,
    displayQ,
    keyHighlights,
    focusWeakRange,
    startOneTakeExam,
    startRun,
    stopRun,
    openCalibrator,
    closeCalibrator,
    openMicCalibrator,
    closeMicCalibrator,
    startTempoDemo,
    stopTempoDemo,
    toggleTempoDemo,
    get demoPreview() { return !!st.demoPreview; },
    get latencyOffsetMs() { return st.latencyOffsetMs || 0; },
    get latencyCalibrated() { return !!st.latencyCalibrated; },
    setLatencyOffsetMs,
    formatLatencyLabel,
    getSvgByBar: () => st.svgByBar,
    getSvgByNoteId: () => st.svgByNoteId,
    flashHintKeys(pitches, ms = 1450) {
      for (const p of (pitches || [])) markKeyVisual(p, '#facc15', ms);
    },
    getNextTargetInfo() {
      if (!S.arr) return null;
      if (st.mode === 'wait' && st.steps.length) {
        const cur = st.steps[st.stepIdx] || st.steps[0];
        if (!cur) return null;
        const rem = cur.targets.filter(t => !st.hitInStep.has(t.pitch));
        const list = rem.length ? rem : cur.targets;
        return {
          bar: cur.bar,
          q: cur.q,
          hand: st.hand,
          speed: st.speed,
          targets: list.map(t => ({ id: t.id, pitch: t.pitch, hand: t.hand, name: noteName(t.pitch), finger: t.finger || null }))
        };
      }
      if (st.tempoNotes.length) {
        const qNow = toScoreQ(curQ());
        const nextTn = st.tempoNotes.find(tn => tn.status === 'pending' && effQ(tn.q) >= qNow - 0.15) || st.tempoNotes[0];
        if (!nextTn) return null;
        const sameBeat = st.tempoNotes.filter(tn => tn.status === 'pending' && Math.abs(tn.q - nextTn.q) < 0.04);
        return {
          bar: nextTn.bar,
          q: nextTn.q,
          hand: st.hand,
          speed: st.speed,
          targets: sameBeat.map(t => ({ id: t.id, pitch: t.pitch, hand: t.hand, name: noteName(t.pitch), finger: t.finger || null }))
        };
      }
      return null;
    },
    configureForMemory(cfg) {
      if (!S.arr) return;
      const o = cfg || {};
      if (!st.active) open();
      stopRun(true, !!o.keepVoice);
      if (o.metroStyle === 'flash') {
        S._softWoodblock = false;
        S.metronome = false;
        if ($p('prMetro')) $p('prMetro').checked = false;
        if ($p('metro')) $p('metro').checked = false;
        if (window.TunerFlash && typeof TunerFlash.setFlash === 'function') TunerFlash.setFlash(true);
      } else if (o.metroStyle === 'soft') {
        S._softWoodblock = true;
        S.metronome = true;
        if ($p('prMetro')) $p('prMetro').checked = true;
        if ($p('metro')) $p('metro').checked = true;
        if (window.TunerFlash && typeof TunerFlash.setFlash === 'function') TunerFlash.setFlash(false);
      } else if (o.metroStyle === 'off') {
        S._softWoodblock = false;
        S.metronome = false;
        if ($p('prMetro')) $p('prMetro').checked = false;
        if ($p('metro')) $p('metro').checked = false;
        if (window.TunerFlash && typeof TunerFlash.setFlash === 'function') TunerFlash.setFlash(false);
      }
      if (o.oneTake) {
        startOneTakeExam({ goalMode: 'comp', autoPdf: true, autoStart: !!o.autoStart, keepVoice: !!o.keepVoice });
        return;
      }
      st.oneTakeExam = null;
      syncOneTakeUI();
      if (o.mode === 'wait' || o.mode === 'tempo') {
        st.mode = o.mode;
        if ($p('prMode')) $p('prMode').value = st.mode;
      }
      if (o.hand === 'both' || o.hand === 'rh' || o.hand === 'lh') {
        st.hand = o.hand;
        if ($p('prHand')) $p('prHand').value = st.hand;
      }
      if (typeof o.speed === 'number' && isFinite(o.speed)) {
        setPracticeSpeed(o.speed);
        if ($p('prSpeed')) {
          const sv = String(o.speed);
          if ([...$p('prSpeed').options].some(opt => opt.value === sv)) $p('prSpeed').value = sv;
        }
      }
      if (o.seamOn != null) {
        st.seamNote = !!o.seamOn;
        if ($p('prSeamOn')) $p('prSeamOn').checked = st.seamNote;
      }
      const maxB = S.arr.totalBars || 1;
      st.loopOn = !!o.loopOn;
      st.loopA = Math.max(1, Math.min(maxB, Math.round(o.loopA || 1)));
      st.loopB = Math.max(st.loopA, Math.min(maxB, Math.round(o.loopB || maxB)));
      if ($p('prLoopOn')) $p('prLoopOn').checked = st.loopOn;
      if ($p('prLoopA')) $p('prLoopA').value = st.loopA;
      if ($p('prLoopB')) $p('prLoopB').value = st.loopB;
      syncModeUI();
      st.noteMarks.clear();
      st.stepIdx = 0;
      st.hitInStep.clear();
      st.passHit = 0; st.passWrong = 0;
      st.passEvents = []; st.passPedalEvents = []; st.activeHitEvents.clear(); st.passSkips = 0; st.passStartAt = 0;
      rebuildTargets();
      if (S.arr) {
        const startQ0 = toPlayQ((st.loopA - 1) * S.arr.B);
        try { seekQ(startQ0); highlight(startQ0); } catch (e) {}
      }
      paintScoreMarks();
      syncFloatDockUI();
      if (typeof window.ensureSystemView === 'function') {
        window.ensureSystemView(st.loopA - 1, { force: true, loopRange: getLoopBarRange() });
      }
      if (o.autoStart) startRun({ armGuard: !!o.fromTransition });
    },
    setPracticeSpeed,
    syncSwingUI,
    getLoopBarRange,
    getCurrentWaitContext() {
      const cur = st.steps[st.stepIdx] || null;
      return {
        mode: st.mode,
        hand: st.hand,
        running: st.running,
        waitQ: (st.mode === 'wait' && cur) ? cur.q : null,
        bar: cur ? cur.bar : null
      };
    },
    _v61Test: { buildChunkGroups, buildChunkLadder, advanceChunkLadderState },
    getSessionData() {
      const liveSnap = buildPassSnapshot(false);
      return {
        title: S.title,
        mode: st.mode,
        hand: st.hand,
        speed: st.speed,
        loopOn: st.loopOn,
        range: rangeBars(),
        stats: { ...st.stats },
        barErrors: Object.fromEntries(st.barErrors),
        events: st.eventLog.slice(),
        currentPass: liveSnap,
        lastPass: st.lastPassSnapshot
      };
    }
  };
})();
