/* ==================== v32 內置「❓ 功能說明」指南彈窗 (js/guide.js) ====================
   獨立模組，零侵入現有功能：
   - 隨時喺頂部撳「❓ 功能說明」打開，支援關鍵字即時搜尋、分類篩選同「🚀 即刻打開呢個功能」一鍵直達
   - 完整涵蓋 v1–v32 所有網頁功能、7 個本機 .bat 批次檔用途、GitHub 上載必傳清單與常見疑難排解
   ====================================================================================== */
window.UserGuide = (() => {
  const CATS = [
    { id: 'all',      label: '🌟 全部功能' },
    { id: 'practice', label: '🎯 練琴與評測 (v27–29)' },
    { id: 'fun',      label: '🎮 遊戲與 MV (v30/32)' },
    { id: 'audio',    label: '🎻 對齊、修音與 7 號工具 (v31)' },
    { id: 'score',    label: '🎼 扒譜、寫譜、簡譜與搜譜' },
    { id: 'deploy',   label: '☁️ GitHub 上載與疑難排解' }
  ];

  const ITEMS = [
    {
      cat: 'practice',
      ver: 'v57 新增',
      verCls: 'new',
      title: '🔗 連音線延續符頭同步變綠 ＋ 編輯譜一秒辨別／轉換連音線與圓滑線',
      where: '「🎯 陪練模式」／「🎨 寫譜與創作 ▾ → ✎ 編輯譜 → 連音線」',
      summary: '修復陪練模式彈中連音線時「第一粒變綠、第二粒仲係黑色」令人誤以為漏彈嘅顯示 Bug，並升級編輯譜即時辨別連音線 vs 圓滑線及一鍵無損轉換（連同掃譜局部和弦連音線修復）！',
      steps: [
        '陪練連音線視覺同步：彈中任何連音線長音時，第一粒音同後面所有連住嘅延續符頭會同步一齊變綠（等待時亦會一齊高亮），一眼睇清呢粒係只需撳一次拉長嘅連音線。',
        '編輯譜 1 秒辨別連音線 vs 圓滑線：入「✎ 編輯譜」撳第一粒音——如果兩粒音一齊變藍＋上方寫「🔗 連音線（延音長音，陪練只彈一次）」即係真連音線；如果淨係第一粒變藍＋寫「⚠ 同音圓滑線」即係兩粒獨立音。',
        '一鍵將誤認嘅同音圓滑線轉成連音線：撳中第一粒音直接撳藍色編輯列「連音線」（或按鍵盤 +），系統會自動合併成單一長音並清走衝突嘅同音圓滑線（同時保住外層樂句大圓滑線）！'
      ],
      tip: '6_Scan_to_Score.bat 亦同步強化咗局部和弦同音 Slur→Tie 修復，減少掃譜將連音線誤認做圓滑線嘅機會。',
      keywords: '連音線 圓滑線 tie slur 黑色 綠色 陪練 延音 合併 編輯譜 掃譜 v57',
      action: null
    },
    {
      cat: 'practice',
      ver: 'v56 新增',
      verCls: 'new',
      title: '📜 雙手大譜表「整行＋預覽下一行」智能自動捲譜',
      where: '「🎯 陪練模式」（逐音／跟拍）及「▶ 播放」自動生效',
      summary: '徹底解決彈完一行後下一行左手被切走、要等左手有音先肯捲動嘅問題！以完整大譜表橫行（左右手一體）為單位提前捲譜，並自動將已彈完兩行以上嘅舊譜收上去。',
      steps: [
        '左右手整行綁定：系統直接計算每行完整大譜表（高音譜＋低音譜連同休止符、指法、力度與加線），就算下一行左手全休止或未有音符，都保證左右手一齊完整顯示。',
        '提前預覽下一行：當你進入某一行時，自動將畫面捲到「當前橫行＋下一橫行（左右手全齊）」完整可見，提早睇定下一行左右手要彈咩音。',
        '自動清理舊譜：喺 iPad 全螢幕顯示三行或以上時，最多只保留上一行作參照，已彈完嘅上兩行自動向上捲走；底部亦加大留白，最後一行左手絕唔會被底邊或浮動掣遮住。'
      ],
      tip: '無論係逐音跟練、跟拍陪練定普通播放，以及按開始自動進入 iPad 全螢幕純淨模式後，都會自動套用智能整行捲譜！',
      keywords: '捲譜 自動捲動 翻頁 下一行 左手 切走 看譜 視奏 預覽 橫行 大譜表 全螢幕 v56',
      action: null
    },
    {
      cat: 'practice',
      ver: 'v55 新增',
      verCls: 'new',
      title: '🧠 陪練防亂跳多音追譜引擎 ＋ 雙聲部指法防重疊 ＋ 一鍵改指法入口',
      where: '「🎯 陪練模式 → 錯音處理」／「⚙ 樂譜與指法 ▾ → ✎ 手動改指法」',
      summary: '徹底解決陪練彈錯音／重彈糾錯／開局誤揩琴鍵導致紅線飛去幾小節後一片紅海嘅問題，並自動將雙聲部重疊指法（如第 3 節左手 1 與 3）整齊分開！',
      steps: [
        '陪練多音確認防亂跳：開局未按開始前誤揩非目標琴鍵唔再誤啟動；極輕誤觸自動略過；返轉頭重彈前幾粒音糾錯時會偵測回頭樂句、穩停原位等你接上；真係跳過咗音時，只會喺近距離 ≤2 小節內按距離連續對中 2–4 粒音先平滑追譜，絕唔亂飛遠處！',
        '雙聲部指法自動分開：當同一隻手拆成兩條聲部（如《A Little Song》第 3 節左手上聲部 G4 連音＋下聲部 E4），系統會自動將重疊嘅指法數字整齊上下排開，主畫面、PDF 匯出同琴架全螢幕同步生效。',
        '一鍵改指法入口：喺頂部「⚙ 樂譜與指法 ▾ → ② 譜面與指法」直接撳「✎ 手動改指法」（或「🎨 寫譜與創作 ▾ → ✎ 編輯譜」），點任何一粒音即可用上方「指法」選單或按鍵盤 Alt+1~5 改指。'
      ],
      tip: '想完全禁止自動跳譜、逐粒慢慢重彈磨練時，可以喺陪練列「錯音處理」揀「🔒 嚴格原位等待（絕唔跳）」。',
      keywords: '陪練 亂跳 飛走 紅海 多音追譜 防誤觸 重彈 回頭 雙聲部 指法重疊 手動改指法 Alt v55',
      action: null
    },
    {
      cat: 'audio',
      ver: 'v54 新增',
      verCls: 'new',
      title: '🎭 演奏表現力引擎 ＋ 表情／副標題／提醒臨時記號全還原 ＋ 左右手獨立強弱',
      where: '「⚙ 樂譜與指法 ▾ → 副標題／譜面符號 ▾」／「✎ 編輯譜 → 提醒 ♯♮♭ · 表情字」',
      summary: '100% 呈現並可編輯副標題、所有表情與速度文字（Andantino、cantabile、dolce、cresc.、sub.、broader…）同提醒性臨時記號（如調內 ♯／♮），更升級左右手獨立強弱軌道同演奏表現力引擎，匯出 MusicXML 完全無損！',
      steps: [
        '匯入任何帶有表情字、副標題或提醒性臨時記號嘅 MusicXML（例如《A Little Song》v3 修正版），系統會自動喺譜面畫出副標題、所有表情字同提醒性 ♯／♮（如第 14 節左手 F♯、第 4 節右手還原 D♮）。',
        '撳播放即可聽出全新演奏表現力：左右手獨立強弱分層（如第 5 節左手 mf cantabile 溫暖歌唱、右手 p 輕托和弦；第 13 節突然跌落右手 p／左手 pp sub.）、dolce 柔和濾波音色，以及第 15–17 節 broader 自然寬廣放慢收尾！',
        '想自己改字或加記號？喺「⚙ 樂譜與指法 ▾」改「副標題」，或入「✎ 編輯譜」揀音符用「表情字」選單加入預設／自訂表情、用「提醒 ♯♮♭」開關提醒記號；匯出 MusicXML 會完整保留作曲家、副標題、表情字同所有提醒記號。'
      ],
      tip: '喺「⚙ 樂譜與指法 ▾ → 譜面符號 ▾」可以隨時開關「表情／速度字」同「提醒臨時記號」顯示；陪練跟拍時為確保節拍評分公平，會自動維持穩定節拍。',
      keywords: '副標題 表情字 速度文字 Andantino cantabile dolce cresc sub broader rit 提醒臨時記號 左右手獨立強弱 表現力 無損匯出 v54',
      action: null
    },
    {
      cat: 'score',
      ver: 'v53 新增',
      verCls: 'new',
      title: '👁️ AI 視覺校對官原生支援 DeepSeek V4.1 Flash (deepseek-flash) ＋ Gemini 雙通道',
      where: '電腦本機 6_Scan_to_Score.bat → AI 視覺校對選單（2 / 3 / 4）',
      summary: '除咗免費離線雙引擎防污染融合（v52）外，AI 視覺校對官現已原生接入 DeepSeek V4.1 Flash（deepseek-flash）並保留 Gemini Vision；貼上金鑰按前綴自動識別供應商，純 Python 標準庫零額外安裝！',
      steps: [
        '雙擊 6_Scan_to_Score.bat 揀選樂譜 PDF 或圖片 → 辨識引擎按 Enter 用預設「1 = 🧠 雙引擎智能融合」。',
        '問係咪啟用「v53 可選 AI 視覺校對官」時：按 Enter（1）保持 100% 免費離線；揀「2」使用已存金鑰校對；揀「3」首次設定或切換本機金鑰。',
        '貼上金鑰即自動識別：sk- 開頭自動切換 DeepSeek V4.1 Flash（deepseek-flash）；AIza 開頭自動切換 Google Gemini Vision（gemini-2.5-flash），亦可按 m／c 自訂模型或 OpenAI 相容端點。',
        '完成後自動產出「*_AI校對版.musicxml」同標明供應商／模型嘅「*_AI校對修改清單.txt」，寫回前全經五道結構守衛把關，唔合格小節自動回退！'
      ],
      tip: '🔒 安全提示：API Key 只儲存在本機電腦 tools/.omr_ai_key.local.json，已列入 .gitignore 保護，同步上 GitHub 時絕對唔會外洩；隨時可喺 6 號工具選「4」一鍵清除所有本機金鑰。',
      keywords: 'DeepSeek deepseek-flash V4.1 Flash Gemini Vision AI 視覺校對 6_Scan_to_Score API Key sk- AIza 結構守衛 安全 gitignore v53',
      action: null
    },
    {
      cat: 'score',
      ver: 'v52 新增',
      verCls: 'new',
      title: '🎼 雙手高音譜號初始匯入修復 ＋ 雙引擎掃譜防污染強化',
      where: '匯入 MusicXML ／ 6_Scan_to_Score.bat 雙引擎智能融合',
      summary: '修復第 1 小節左手高音譜號（或右手低音譜號）匯入顯示問題，並升級本機雙引擎離線融合演算法，全面攔截跨和弦假連結線、保護三音和弦全體連結線、過濾鉛筆雜訊假強弱並補抓遺漏速度與表情！',
      steps: [
        '雙手高音譜號原樣呈現：匯入像 Kabalevsky《A Little Song》呢類第 1 小節左手用高音譜號嘅樂譜時，左手會自動以高音譜號清晰顯示，唔再變低音譜號疊滿上加線，匯出 MusicXML 亦完全一致。',
        '雙引擎防污染融合（6_Scan_to_Score.bat）：由 Audiveris 轉移連結線前會驗證 homr 骨幹時間軸係咪真正相鄰同音，徹底杜絕跨越中間和弦誤貼假連結線。',
        '優先完成 homr 和弦 Slur→Tie 修復，再由 Audiveris 補漏；同時過濾 Audiveris 喺損壞聲部或鉛筆雜訊位誤認嘅假 pp/p，並從版面文字自動搶救遺漏嘅速度（如 c.88）與表情記號（如 mf cantabile）。'
      ],
      tip: '切換新曲目時亦會自動清除上一首歌嘅譜號設定，確保唔會串譜。',
      keywords: '高音譜號 低音譜號 初始譜號 雙引擎 融合 防污染 連結線 強弱 掃譜 v52',
      action: null
    },
    {
      cat: 'practice',
      ver: 'v51 新增',
      verCls: 'new',
      title: '📺 陪練開始自動全螢幕 ＋ 精簡分組頂欄 ＋ 電鋼琴 MIDI 直接寫譜',
      where: '頂部「📂 開譜 / 錄音 ▾」「🎹 練習與測評 ▾」「🎨 寫譜與創作 ▾」「⚙ 樂譜與指法 ▾」',
      summary: '頂部所有功能按用途整潔分組收合、樂譜設定變成一鍵展開抽屜；陪練一按開始自動收起上下全部 bar；接上 Roland 等 USB 電鋼琴更可直接喺「新樂譜／編輯譜」彈琴寫五線譜！',
      steps: [
        '陪練自動全螢幕：入「🎯 陪練模式」設好速度同模式，確認勾選「📺 開始自動收起介面」（預設已開），一按「▶ 開始陪練」即自動隱藏上下全部 bar；按空白鍵暫停或點右下角「▴ 展開底欄」即刻彈返出嚟。',
        '頂部精簡收合：平時畫面只有一條極簡頂欄；需要調速度、Swing、動態對比或補齊全部指法時，撳「⚙ 樂譜與指法 ▾」即展開 3 組設定，撳入面「✨ 補齊全部指法」一鍵幫全曲每粒音加上 1–5 指法！',
        '用數碼鋼琴寫新五線譜：揀「📂 開譜 / 錄音 ▾ → 📄 新樂譜」建空白譜，編輯列見到綠色「🎹 已連接：F701…」即可直接彈電鋼琴逐粒寫音（同時按幾粒自動寫和弦）；如果想跟拍子機即時雙手錄譜，揀「🎨 寫譜與創作 ▾ → ⌨️ 電鋼琴 / 鍵盤錄譜」。'
      ],
      tip: '用 Roland 電鋼琴喇叭彈琴寫譜時，可以保持「出聲 / 電腦出聲」唔剔選，避免電腦同電鋼琴同時出雙重聲。',
      keywords: '自動收起 全螢幕 分組 頂欄 抽屜 電鋼琴 MIDI 寫譜 編輯譜 錄譜 補齊全部指法 v51',
      action: null
    },
    {
      cat: 'score',
      ver: 'v50 新增',
      verCls: 'new',
      title: '🖐️ 原譜錨點鎖定智能補指法 ＋ 四種顯示模式 ＋ 手動微調',
      where: '「譜面符號 ▾ → 指法」／「✎ 編輯譜 → 指法（Alt+1–5）」',
      summary: '匯入附有指法嘅琴譜（如考級譜）自動顯示原譜指法並將其鎖定為錨點，由人體工學動態規劃演算法為未標記嘅音符智能補齊最順手嘅左右手 1–5 指法！',
      steps: [
        '匯入任何帶有指法嘅 MusicXML（例如 The Cheshire Cat 修正版），系統會自動顯示原譜指法並鎖定為錨點，順手推算其餘音符。',
        '撳頂部「譜面符號 ▾ → 指法」一鍵切換四種模式：①「原譜＋智能重點提示（推薦預設）」只喺換把位／穿指／跨指／新樂句關鍵位補提示；②「原譜＋全曲逐音補齊」每粒音都有 1–5；③「只顯示原譜指法」；④「唔顯示」。',
        '想按自己手掌大細微調？撳「✎ 編輯譜」揀中任何一粒音（和弦可先撳下方音名揀單粒），用工具列「指法」選單或按鍵盤 Alt+1–5 手動改指，相鄰音符會即刻自動重新銜接；Alt+0 可還原智能推算。'
      ],
      tip: '原譜指法、手動改過嘅指法同所選顯示模式喺匯出 MusicXML 同 PDF 時都會完整保留！',
      keywords: '指法 手指 1 2 3 4 5 錨點 智能補指法 穿指 跨指 換把位 編輯譜 Alt fingering',
      action: null
    },
    {
      cat: 'audio',
      ver: 'v49 新增',
      verCls: 'new',
      title: '🎹 專業鋼琴動態聲學引擎（5 dB 階梯＋力度音色濾波＋3 檔對比）',
      where: '控制列「動態對比」選單（演奏廳標準／教學誇張對比／夜間輕柔）',
      summary: '以專業鋼琴每級 5 dB 等距聲學階梯（ppp 至 fff 達 35 dB）結合「力度聯動音色低通濾波器（弱音暖厚、強音明亮）」，令大細聲同漸強漸弱線喺電腦同 iPad 喇叭都聽落極度分明！',
      steps: [
        '匯入任何帶強弱記號（pp/p/mp/mf/f/ff）或漸強漸弱線（< / >）嘅樂譜（如 The Cheshire Cat）。',
        '喺頂部控制列「動態對比」揀檔位：預設「演奏廳標準（5 dB/級）」最自然；如果用電腦細喇叭想聽得更誇張分明，揀「教學誇張對比（6 dB/級）」；夜深練琴揀「夜間輕柔（2.8 dB/級）」。',
        '撳播放或匯出 WAV／MP3，即可聽到弱音如羊毛氈輕觸般暖柔、漸強線逐音打開亮度、強音同重音清脆爆發嘅真實三角琴動態！'
      ],
      tip: '同時配備 iPad 陪練純淨模式（底部綠條最右「▾ 收起底欄」）＋ 防破音限幅器，無論 ff 重音定 pp 弱音都清晰唔破音。',
      keywords: '動態 大細聲 分貝 5dB ppp fff 漸強 漸弱 濾波器 音色 演奏廳 教學 夜間 dynProfile',
      action: null
    },
    {
      cat: 'practice',
      ver: 'v42 新增',
      verCls: 'new',
      title: '🧬 長期鋼琴技能檔案 ＋ 📅 考前衝刺日程 ＋ 🎭 一 Take 過模擬考場',
      where: '「🎓 AI 鋼琴教練 → 🧬 檔案 & 考前衝刺」／「📊 練琴報告 → 📈 進步曲線」',
      summary: '跨曲綜合你彈過所有歌曲嘅 6 維技能畫像、自動點出跨曲重複盲點，並提供 14/30 天四期倒數衝刺日程與嚴格 100% 原速模擬考場「一 Take 過」驗收。',
      steps: [
        '打開「🎓 AI 鋼琴教練」切換去「🧬 檔案 & 考前衝刺」分頁。',
        '睇 6 大長期維度雷達圖（音準、節奏均勻、Voicing、奏法時值、踏板、舞台連貫）、最強優勢同跨曲重複盲點；可一鍵匯出／匯入 .json 跨機備份。',
        '喺倒數衝刺區輸入目標日期（或撳 14 天／30 天預設）同目標等級（ABRSM Distinction／比賽金獎），自動生成四期每日練琴計畫並每日打卡推進度。',
        '撳「🎭 啟動一 Take 過考場驗收」，以 100% 嚴格原速不中斷跑完整首曲，完場自動出正式考級／比賽評分紙 PDF。'
      ],
      tip: '每次做完陪練評測或五大專項特訓都會自動累積入個人長期檔案，彈得越多首，AI 越準確捉到你嘅長期個人演奏習慣！',
      keywords: '技能檔案 profile 6維 跨曲 盲點 備份 json 衝刺日程 倒數 14天 30天 打卡 一Take過 模擬考場 考級 比賽',
      action: { label: '🧬 開啟技能檔案 & 衝刺日程', fn: () => { if (window.Coach) Coach.open('profile'); } }
    },
    {
      cat: 'practice',
      ver: 'v41 升級',
      verCls: 'new',
      title: '🎓 AI 鋼琴教練（課表＋示範模仿＋倒推 3 連＋🔥 五大專項特訓館）',
      where: '頂部「🎓 AI 鋼琴教練」／「📊 練琴報告」頁腳',
      summary: '根據評測報告自動生成 10／15／30 分鐘課表，內建示範模仿、倒推 3 連過關，以及 v41 全新「🔥 五大專項實時特訓館」（Voicing 平衡儀表、附點節奏變體三關、±25ms 雙手齊整指針、切分踏板 CC64 腳燈與樂句動態弧線跟彈）。',
      steps: [
        '撳頂部「🎓 AI 鋼琴教練」（或睇完練琴報告直接撳左下「🎓 AI 鋼琴教練」）。',
        '揀今日可用時間（10 / 15 / 30 分鐘），跟住「熱身 → 專項攻克 → 倒推串連 → 驗收」順序撳「▶ 去練」。',
        '🎧 示範模仿（Listen & Echo）：先聽睇教練示範強弱曲線與亮鍵，1 小節預備拍後即場模仿重彈，即時睇音準／節奏／強弱相似度與過關燈號。',
        '🧱 倒推串連＋3 連過關：長難段由最後 1 小節練起，連續 3 次 ≥ 90% 且零停頓先自動向前加長 1 小節並爬升速度階梯（60%→75%→90%→100%）。'
      ],
      tip: '支援電鋼琴 USB MIDI（如 Roland F701）、電腦鍵盤、點擊螢幕琴鍵與真琴收音；中途失手會友善重計 3 粒星連勝，真正練出肌肉記憶。',
      keywords: '教練 coach 課表 示範模仿 Listen Echo 倒推串連 Backward Chaining 3連過關 階梯提速 補短板',
      action: { label: '🚀 開啟 AI 鋼琴教練', fn: () => { if (window.Coach) Coach.open('plan'); } }
    },
    {
      cat: 'practice',
      ver: 'v43 升級',
      verCls: 'new',
      title: '🎯 AI 陪練模式（唔卡死追譜＋🎷 Swing 搖擺節奏自動辨識與評測）',
      where: '頂部「🎯 陪練模式」',
      summary: '聽住你喺真鋼琴或電鋼琴彈琴，五線譜即時標色：橙黃＝等待中、綠＝彈啱、紅＝彈錯／漏音、深橙＝錯後修正、黃＝搶拍／拖拍。',
      steps: [
        '先開任何一首歌（匯入 MIDI／MusicXML 或先撳「示範」試玩）。',
        '撳頂部「🎯 陪練模式」打開深綠色陪練列。',
        '電鋼琴直接插 USB MIDI 線；真鋼琴就撳「🎙 真琴收音：關」轉做「開」並調較靈敏度。',
        '逐音跟練預設開啟「🧠 智能跟進（唔卡死）」：彈錯標紅後如果你繼續彈後面嘅音，紅線會自動追去你而家彈緊嗰度；亦可切換「🌊 順流不停頓」或「🔒 嚴格死等」，並用「◀ 上一音 / ⏭ 跳過」（← / → 鍵）隨時跳轉。'
      ],
      tip: '真琴開咪記得用 1_Open_Web.bat 或 GitHub Pages (https://) 開網頁，否則瀏覽器唔准開咪；系統會自動開啟「八度寬容」減少泛音誤判。',
      keywords: '陪練 錯音 標紅 顏色 真琴 咪高峰 MIDI 分手 A-B 循環 逐音 跟拍',
      action: { label: '🚀 開啟陪練模式', fn: () => { if (window.Practice) Practice.open(); } }
    },
    {
      cat: 'practice',
      ver: 'v39 完成',
      verCls: 'new',
      title: '📊 練琴報告（三模式評分＋考官／評審評語＋表現曲線＋評分紙 PDF）',
      where: '頂部「📊 練琴報告」／陪練完成自動彈出',
      summary: '支援日常陪練、ABRSM 考級（30 分制＋中英雙語考官評語）同比賽評判（四段藝術點評＋亮點樂句表揚）；並附樂句弧線分析、可點擊跳練嘅「左右手力度曲線」與「BPM＋踏板時間軸」，以及「📄 匯出評分紙 PDF」。',
      steps: [
        '陪練完成一段或全曲後會自動彈出（亦可隨時撳「📊 練琴報告」查看）。',
        '點擊「Top 5 薄弱小節」入面任何一小節，即刻帶你跳返陪練做 A-B 循環重練。',
        '切換考級制睇中英雙語五項考官評語、切換比賽制睇四段評判點評同亮點樂句；點擊左右手力度／BPM 曲線任何一小節即刻跳返陪練重練，並可撳「📄 匯出評分紙 PDF」下載正式 A4 評分紙。',
        '切換「📈 進步曲線」分頁，按歌名睇每次總分折線圖，並支援匯出 CSV／JSON。'
      ],
      tip: '覺得自己刻意漸慢有感情（Rubato）被扣分？喺雷達圖下面可即時切換「浪漫彈性寬鬆」或「標準 Rubato 寬容」重新計分。',
      keywords: '報告 雷達圖 五維 總分 老師 點評 薄弱小節 Rubato 進步曲線 折線圖',
      action: { label: '🚀 睇練琴報告', fn: () => { if (window.Assess) Assess.openReportFromPractice(); } }
    },
    {
      cat: 'practice',
      ver: 'v28',
      verCls: 'new',
      title: '🏆 一鍵錄音／影片測評',
      where: '頂部「🏆 一鍵測評」',
      summary: '用手機拍低或錄低自己彈琴嘅 MP3／M4A／WAV／MP4（或 MIDI），對照目前打開嘅樂譜直接打分並出五維報告。',
      steps: [
        '先喺主頁打開對應嘅標準參考樂譜。',
        '撳頂部「🏆 一鍵測評」，拖入你彈琴嘅錄音、影片或 MIDI 檔。',
        '揀比對聲部（合手／右手／左手）同小節範圍，撳「🚀 開始一鍵五維評測」。',
        '亦可匯入本機 tools/assess_perf.py 產出嘅離線深度報告 JSON。'
      ],
      tip: '全部運算喺瀏覽器本機完成，你嘅錄音／影片唔會上載去任何伺服器。',
      keywords: '測評 錄音 影片 mp3 mp4 wav m4a 打分 上載 離線 assess_perf',
      action: { label: '🚀 開啟一鍵測評', fn: () => { if (window.Assess) Assess.openUpload(); } }
    },
    {
      cat: 'practice',
      ver: 'v29',
      verCls: 'new',
      title: '📖 AI 聽聲自動翻頁 ＋ 🖥️ 琴架全螢幕看譜',
      where: '頂部「📖 自動翻頁」／「🖥️ 琴架全螢幕」',
      summary: '擺 iPad 或手提電腦喺鋼琴架上面彈琴，系統聽聲或收 MIDI 即時追譜並提前翻頁，雙手完全唔使掂螢幕。',
      steps: [
        '撳頂部「🖥️ 琴架全螢幕」進入大字無干擾介面（或在主畫面撳「📖 自動翻頁」）。',
        '揀睇「🎼 五線譜」或「🔢 簡譜＋歌詞」，再揀翻頁模式（琴架最推薦「📑 半頁預載」）。',
        '揀「提前 2 拍」，撳「🎙 開始聽聲翻頁」即可雙手直接彈琴。',
        '停手傾計時會自動「🔇 靜音鎖定」；想由中途開始彈，直接撳譜上任何一小節即重新對齊。'
      ],
      tip: '亦支援藍牙翻頁踏板及鍵盤左右方向鍵／PageUp／PageDown，並有夜間護眼模式同隱藏工具列掣。',
      keywords: '自動翻頁 追譜 score following 琴架 全螢幕 半頁預載 iPad 平板 靜音鎖定',
      action: { label: '🚀 開啟琴架全螢幕', fn: () => { if (window.Follower) Follower.openStandMode(); } }
    },
    {
      cat: 'fun',
      ver: 'v30',
      verCls: 'new',
      title: '🎮 真·鋼琴瀑布流遊戲模式',
      where: '頂部「🎮 遊戲模式」',
      summary: '將目前樂譜變成 60fps 霓虹互動鋼琴音遊，支援 MIDI 電鋼琴、電腦鍵盤、觸控螢幕撳鍵同真鋼琴收音。',
      steps: [
        '打開任何一首歌，撳頂部「🎮 遊戲模式」進入全螢幕大廳。',
        '揀三大玩法：「🎹 傳統音遊（PERFECT/GOOD/MISS）」、「⚡ 競速挑戰（越連擊越快，最高 1.35x）」或「❤️ 極限生存（5 粒心血條＋爆笑稱號）」。',
        '可即場切換 Lv1–Lv5 難度、雙手／單手（另一隻手自動伴奏）與速度。',
        '撳「▶ 開始挑戰！」開玩；按 Space 暫停、按 Esc 隨時退出並查看本地最高分排行榜。'
      ],
      tip: '平板用家可以直接多指喺底部發光琴鍵撳同滑鍵，電腦鍵盤沿用原本 KeyMap 設定（- / = 轉八度）。',
      keywords: '遊戲 瀑布流 音遊 DeepPiano combo 競速 生存 血條 排行榜 稱號',
      action: { label: '🚀 進入遊戲模式', fn: () => { if (window.PianoGame) PianoGame.open(); } }
    },
    {
      cat: 'fun',
      ver: 'v32',
      verCls: 'new',
      title: '🎬 演奏 MV 特效短片製作室',
      where: '頂部「🎬 製作 MV」／「匯出 ▾ → 製作演奏 MV…」',
      summary: '一鍵將你嘅樂譜同演奏做成 16:9（YouTube）或 9:16（Reels / Shorts / 抖音 / WhatsApp）帶尾焰粒子、發光 88 鍵同卡拉 OK 歌詞嘅 MV 短片。',
      steps: [
        '打開樂譜（有歌詞更正！），撳頂部「🎬 製作 MV」。',
        '揀畫面比例（橫度 16:9 或直度 9:16）、主題風格（霓虹極光／浪漫星空／溫暖木紋音樂廳／極簡純白）同上方譜面（簡譜卡拉 OK／滾動五線譜／純瀑布流）。',
        '揀音軌：樂譜合成三角琴聲、原曲錄音（支援大師對齊）或階段五修音後音軌。',
        '撳「▶ 即時預覽 MV」睇效果，滿意後撳「🎬 一鍵匯出 MV 短片」生成兼下載。'
      ],
      tip: '整 IG Reels / Shorts 建議揀「直度 9:16」＋ 錄副歌 8–16 小節，幾十秒就出到超靚成品！',
      keywords: 'MV 短片 影片 匯出 YouTube Reels Shorts 抖音 WhatsApp 9:16 16:9 卡拉OK 特效',
      action: { label: '🚀 開啟 MV 製作室', fn: () => { if (window.MvStudio) MvStudio.open(); } }
    },
    {
      cat: 'audio',
      ver: 'v31',
      verCls: 'new',
      title: '🎻 大師課模式：真實原曲逐小節精準對齊',
      where: '頂部「🎻 精準對齊原曲」',
      summary: '用 DTW 演算法將原曲或名家演奏錄音逐小節精準對齊樂譜，從此「原曲」模式撳邊小節就由最準嗰一秒開始播，紅線緊貼 Rubato 唔甩拍。',
      steps: [
        '先開樂譜，撳頂部「🎻 精準對齊原曲」。',
        '拖入原曲或鋼琴家演奏嘅 MP3／M4A／WAV，撳「🚀 開始 DTW 逐小節對齊」。',
        '完成後下方會畫出「速度對比曲線（BPM）」同「力度對比曲線」，撳任何一小節即刻由嗰度播原曲。',
        '匯出 MusicXML 時會自動永久保存對齊表，下次匯入自動還原。'
      ],
      tip: '亦支援用 7_Audio_Align_and_Fix.bat (Python) 做超高精度對齊，再匯入 .align.json。',
      keywords: '大師課 對齊 原曲 DTW 甩拍 Rubato 速度曲線 力度曲線 alignMap',
      action: { label: '🚀 開啟大師對齊', fn: () => { if (window.Masterclass) Masterclass.open('align'); } }
    },
    {
      cat: 'audio',
      ver: 'v31',
      verCls: 'new',
      title: '✨ AI 一鍵修音 ＋ 真實錄音音質美化',
      where: '頂部「✨ AI 修音」／陪練列「✨ AI 修音」',
      summary: '幫你嘅 MIDI 演奏無損修復錯音、微調節奏兼加音樂廳殘響；或者幫真實鋼琴錄音做降噪、暖聲 EQ、立體聲殘響同響度標準化。',
      steps: [
        '撳頂部「✨ AI 修音」，揀「✨ AI MIDI 修音」或「🎚️ 真實錄音美化」分頁。',
        'MIDI 修音可讀取剛才陪練紀錄、AI 原始轉錄、上載 MIDI 或「● 即場錄一段」。',
        '拉動三個滑桿（錯音修復強度、節奏微調拉正、力度平滑＋音樂廳殘響），撳 A/B 掣前後對比試聽。',
        '滿意後一鍵匯出完美版 MP3／WAV／MIDI（仲可直接交俾「🎬 製作 MV」當音軌！）。'
      ],
      tip: '真實錄音美化同時有純瀏覽器即用版，以及雙擊即用嘅 Windows 本機深度版 7_Audio_Align_and_Fix.bat。',
      keywords: '修音 美化 錯音修復 節奏拉正 殘響 Reverb EQ 降噪 響度 匯出 MP3 WAV',
      action: { label: '🚀 開啟 AI 修音', fn: () => { if (window.Masterclass) Masterclass.open('polish'); } }
    },
    {
      cat: 'score',
      ver: 'v46 新增',
      verCls: 'new',
      title: '👁️ 掃譜雙引擎融合 (v45) ＋ 可選 AI 視覺校對官 (v46)',
      where: '電腦項目資料夾雙擊「6_Scan_to_Score.bat」→ 匯入網頁',
      summary: '免費離線雙引擎融合（homr 音高／轉譜號／裝飾倚音 ＋ Audiveris 速度／Swing／強弱／連結線）；更可按需啟用 Gemini Vision AI 視覺校對，逐頁對照原圖自動捉錯兼有嚴格結構守衛！',
      steps: [
        '將 PDF 或手機影相嘅樂譜拖落「6_Scan_to_Score.bat」（或雙擊揀檔），引擎揀預設「1 = 🧠 雙引擎智能融合」。',
        '提示是否啟用「v46 可選 AI 視覺校對官」時：直接按 Enter = 100% 免費離線；揀「2」則啟用 Gemini Vision 逐頁對原圖覆核（首次會引導貼上你的 Gemini API Key，可於 aistudio.google.com/apikey 免費申請）。',
        'AI 校對專門核對臨時轉譜號走音、漏掉嘅裝飾倚音 (<grace>)、升降記號、切分連結線同 Swing／速度；每小節寫回前必須通過「嚴格結構守衛」（XML 合法、拍數 100% 守恆、全曲連結線成對閉合），唔合格即自動回退保留原小節，絕唔會整爛份譜。',
        '完成後喺 midi 資料夾會見到「*_AI校對版.musicxml」同易讀嘅「*_AI校對修改清單.txt」，喺網頁撳「匯入 MIDI / 樂譜」即刻播同練！'
      ],
      tip: '🔒 安全提示：你的 Gemini API Key 只會儲存喺你本機電腦 tools/.gemini_api_key.local.json，已經加入 .gitignore 保護，同步上 GitHub 時絕對唔會外洩；隨時可喺 6 號工具選「4」一鍵清除本機金鑰。',
      keywords: '掃譜 OMR PDF 影相 6_Scan_to_Score 雙引擎 融合 AI 視覺校對 Gemini Vision API Key 安全 gitignore 裝飾音 轉譜號 結構守衛',
      action: null
    },
    {
      cat: 'audio',
      ver: 'v31 本機',
      verCls: 'warn',
      title: '💻 7_Audio_Align_and_Fix.bat（本機 7 號工具）與 1–6 號工具',
      where: '電腦項目資料夾內雙擊 .bat',
      summary: 'Windows 本機批次檔清單，7 號工具專門負責高精度 Python 錄音對齊同專業降噪母帶美化。',
      steps: [
        '1_Open_Web.bat：開本機小伺服器打開網頁（開咪同用 AI 模型必用，唔使裝 Python）。',
        '2_Install_HQ_Tool.bat：安裝高質 AI 扒譜同 7 號工具所需嘅獨立 Python 環境（只裝一次）。',
        '3_HQ_Transcribe.bat：高質離線歌曲扒譜（純鋼琴／抽鋼琴／任何樂器／6 聲部分部／清唱）。',
        '5_Install_Scan_Tool.bat & 6_Scan_to_Score.bat（v52 雙引擎防污染融合 ＋ v53 可選 DeepSeek V4.1 Flash / Gemini Vision AI 視覺校對）：PDF／手機相掃描變 MusicXML＋MIDI。',
        '7_Audio_Align_and_Fix.bat：揀 [1] 輸出 .align.json 俾網頁匯入做大師對齊；揀 [2] 幫真實錄音做頻譜降噪、暖聲 EQ、音樂廳殘響同跑音修補。'
      ],
      tip: '唔想裝 Python 嘅話，網頁版已經內建咗純瀏覽器版對齊同修音，照樣即開即用！',
      keywords: '7_Audio_Align_and_Fix bat 批次檔 audio_pro python 工具 安裝 轉錄 掃描',
      action: null
    },
    {
      cat: 'score',
      ver: 'v32',
      verCls: 'new',
      title: '🔍 本地曲庫「彈／哼幾粒音搜譜」',
      where: '頂部「曲庫 / 網址」→「🔍 彈／哼幾個音搜譜」',
      summary: '唔記得歌名淨係記得幾句旋律？對住咪哼或隨手彈 5–10 粒音，不論移咗咩調，即時由本地同 GitHub 曲庫搵出最似嘅 Top 5 曲目。',
      steps: [
        '撳頂部「曲庫 / 網址」，切換去「🔍 彈／哼幾個音搜譜」分頁。',
        '平時開過嘅歌會自動入庫；如果想搜尋你 GitHub 嘅 midi 資料夾，撳一次「📥 掃描索引 GitHub 曲庫」。',
        '撳「🎤 對咪哼唱搜譜」哼幾粒音再按停，或者直接喺迷你琴鍵／電腦鍵盤／MIDI 電鋼琴彈 5–10 粒音。',
        '下面會即時按相似度排序列出最似嘅 5 首歌，撳「▶ 打開」即可直接載入！'
      ],
      tip: '採用移調不變相對音程（Parsons Code ＋ 半音音程），無論你用 C 調定 G 調唱高唱低都一樣搜到。',
      keywords: '搜譜 搵歌 旋律 哼歌 曲庫 GitHub Parsons 指紋 IndexedDB',
      action: { label: '🚀 開啟旋律搜譜', fn: () => { if (window.LibSearch) LibSearch.openSearchTab(); } }
    },
    {
      cat: 'score',
      ver: '核心',
      verCls: '',
      title: '🔢 簡譜預覽 ＋ 整篇歌詞對齊 ＋ 簡譜 PDF',
      where: '控制列「🔢 簡譜 / 歌詞」',
      summary: '用 1 2 3 4 簡譜睇人聲旋律，成篇歌詞一次過貼上去，再用「後移／前移／拆連音」微調對齊，支援匯出純簡譜 PDF 同 MusicXML。',
      steps: [
        '先開一首歌，撳控制列「🔢 簡譜 / 歌詞」。',
        '喺上方文字框貼上成篇歌詞，撳「📥 由頭填入」。',
        '揀任何一粒音，按 Space 後移一格、Backspace 前移一格；見到連音線想填字直接雙擊拆開。',
        '對齊完撳「💾 儲存 MusicXML（含歌詞）」備份，或撳「📄 匯出簡譜 PDF」。'
      ],
      tip: '對好咗嘅歌詞會自動同步落五線譜、琴架全螢幕簡譜，同埋「🎬 製作 MV」嘅卡拉 OK 逐字歌詞！',
      keywords: '簡譜 歌詞 對齊 PDF 連音 1234 人聲',
      action: { label: '🚀 開啟簡譜／歌詞', fn: () => { const b = document.getElementById('btnJianpu'); if (b) b.click(); } }
    },
    {
      cat: 'score',
      ver: 'v36 完成',
      verCls: 'new',
      title: '🎹 配和弦 v36（旋律感知 AI＋多曲風格歌庫＋四層美化＋診斷）',
      where: '控制列按鈕群',
      summary: '幫單旋律配出專業和弦同伴奏（原譜唔郁）、用 8 種風格一鍵自動編曲，或好似 MuseScore 咁逐粒改譜加符號。',
      steps: [
        '🎹 配和弦（v33–36 全階段完成）：樂句終止骨架＋專業 Voicing＋Lv0–Lv3 四層可控美化＋一鍵診斷；v36 更升級旋律感知 ChordSeqAI（先過濾骨幹音與終止式，再自動補做低音級進轉位）同「多曲風格統計歌庫」（學幾首原曲抽進行與色彩統計，直接套落全新歌曲）。',
        '🎼 自動編曲：只取旋律，用流行抒情／周杰倫式／中國風／R&B／Bossa 等風格自動編成首多樂器合奏。',
        '🎸 和弦分析：上載一首原曲 MP3，似 Chord AI 咁即時聽出每拍和弦同調性。',
        '✎ 編輯譜：改音高（↑↓）、時值（3–7）、框選複製貼上（Ctrl+C/V）、加反覆記號、漸強漸弱同每行小節數。'
      ],
      tip: '改完譜記得用「匯出 ▾ → MusicXML」儲低，會連埋歌詞、Swing、音量、大師對齊表 100% 還原。',
      keywords: '配和弦 美化 自動編曲 編輯譜 和弦分析 哼歌 新樂譜 扒譜 Lv1 Lv5 難度',
      action: { label: '🚀 開啟配和弦', fn: () => { const b = document.getElementById('btnChord'); if (b) b.click(); } }
    },
    {
      cat: 'deploy',
      ver: '必睇',
      verCls: 'warn',
      title: '☁️ 上載去 GitHub Pages（俾 iPad／手機隨時開）',
      where: 'GitHub Public Repo 根目錄',
      summary: '由 v27 起功能已模組化，唔可以再淨係上載 index.html！一定要連埋 js 同 css 資料夾一齊拖上去。',
      steps: [
        '喺 GitHub 開一個 Public repo（例如 Music-Audio-to-Score），進入「Add file → Upload files」。',
        '打開電腦檔案總管，同時揀選：index.html、js 資料夾、css 資料夾、models 資料夾、midi 資料夾（連同 README.md／docs）。',
        '直接成批拖入瀏覽器上載框（唔好用 choose your files，嗰個揀唔到資料夾），等全部出齊按「Commit changes」。',
        'Settings → Pages → Source 揀 Deploy from a branch (main / root) → Save，等 1–2 分鐘打開網址並按 Ctrl+F5。'
      ],
      tip: '所有 .bat 檔同 tools 資料夾只係電腦本機用，唔使上載去 GitHub（上載咗亦冇害）。',
      keywords: 'GitHub Pages 上載 upload js css models midi iPad 404 更新',
      action: null
    },
    {
      cat: 'deploy',
      ver: '排錯',
      verCls: 'warn',
      title: '🛠️ 常見問題快速排錯（冇聲／開唔到咪／更新冇反應）',
      where: '電腦與 iPad 常用排錯',
      summary: '遇到 iPad 冇聲、咪高峰用唔到或者更新完見唔到新按鈕，跟下面四招即刻解決。',
      steps: [
        '開唔到咪或讀唔到 AI 模型：唔好直接雙擊 index.html（file://），請改為雙擊 1_Open_Web.bat 開本機伺服器，或用 GitHub Pages 的 https:// 網址。',
        'iPad／iPhone 撳掣冇琴聲：先撳底部「🔊 測試聲音」，並檢查機身側面靜音掣／控制中心「鐘仔」有冇開咗靜音模式。',
        '更新完仲見唔到新掣：瀏覽器緩存咗舊版，電腦請按 Ctrl + F5 強制重新整理；iPad 可關咗分頁再開過。',
        '雙擊 .bat 黑視窗一閃即走或被 Windows 攔截：先喺 .zip 按右鍵 → 內容 → 剔「解除封鎖」再解壓；見到藍色保護提示撳「其他資訊 → 仍要執行」。'
      ],
      tip: '項目資料夾內附有完整詳細版《Music Editor v32 保姆級教學.docx》，隨時可用 Word 打開細閱。',
      keywords: '冇聲 靜音 iPad 咪高峰 權限 緩存 F5 解除封鎖 排錯 bug',
      action: null
    }
  ];

  const st = {
    uiBuilt: false,
    cat: 'all',
    query: ''
  };

  const $d = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  function buildUI() {
    if (st.uiBuilt) return;
    st.uiBuilt = true;

    const modal = document.createElement('div');
    modal.id = 'guideModal';
    modal.className = 'gd-modal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="gd-card" role="dialog" aria-modal="true" aria-label="Music Editor v32 功能說明指南">
        <div class="gd-head">
          <div class="gd-head-top">
            <div>
              <h2>❓ Music Editor v57 功能說明與操作速查</h2>
              <div class="gd-head-sub">搵唔到某個功能點玩？打關鍵字搜尋或撳分類，每張卡都附有步驟同「一鍵直達」按鈕。</div>
            </div>
            <button type="button" class="gd-btn" id="gdClose">✕ 關閉（Esc）</button>
          </div>
          <div class="gd-search-row">
            <div class="gd-search-wrap">
              <input type="text" id="gdSearchInput" placeholder="搜尋功能關鍵字，例如：錯音、翻頁、MV、7號、GitHub、遊戲、簡譜、咪…">
              <button type="button" id="gdClearSearch" title="清除搜尋">✕</button>
            </div>
            <span class="gd-count" id="gdCountBadge">共 ${ITEMS.length} 項說明</span>
          </div>
          <div class="gd-tabs" id="gdCatTabs">
            ${CATS.map(c => `<button type="button" class="gd-tab ${c.id === 'all' ? 'on' : ''}" data-cat="${c.id}">${esc(c.label)}</button>`).join('')}
          </div>
        </div>

        <div class="gd-body">
          <div class="gd-grid" id="gdCardList"></div>
        </div>

        <div class="gd-foot">
          <span>💡 完整圖文手冊已隨壓縮包附上：<b>Music Editor v32 保姆級教學.docx</b>（所有新舊功能皆收錄）</span>
          <button type="button" class="gd-btn" id="gdFootClose">知道，關閉</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const closeFn = () => close();
    $d('gdClose').onclick = closeFn;
    $d('gdFootClose').onclick = closeFn;
    modal.onclick = e => { if (e.target === modal) closeFn(); };
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !modal.hidden) { e.preventDefault(); closeFn(); }
    });

    $d('gdSearchInput').oninput = e => {
      st.query = e.target.value.trim().toLowerCase();
      renderCards();
    };
    $d('gdClearSearch').onclick = () => {
      st.query = '';
      if ($d('gdSearchInput')) { $d('gdSearchInput').value = ''; $d('gdSearchInput').focus(); }
      renderCards();
    };
    $d('gdCatTabs').querySelectorAll('.gd-tab').forEach(btn => {
      btn.onclick = () => {
        st.cat = btn.dataset.cat;
        $d('gdCatTabs').querySelectorAll('.gd-tab').forEach(b => b.classList.toggle('on', b.dataset.cat === st.cat));
        renderCards();
      };
    });

    renderCards();
  }

  function renderCards() {
    const host = $d('gdCardList');
    if (!host) return;
    const q = st.query;
    const filtered = ITEMS.filter(it => {
      if (st.cat !== 'all' && it.cat !== st.cat) return false;
      if (!q) return true;
      const hay = [it.title, it.where, it.summary, it.tip, it.keywords, ...(it.steps || [])].join(' ').toLowerCase();
      return q.split(/\s+/).every(tok => hay.includes(tok));
    });

    if ($d('gdCountBadge')) $d('gdCountBadge').textContent = `顯示 ${filtered.length} / ${ITEMS.length} 項`;

    if (!filtered.length) {
      host.innerHTML = `<div class="gd-empty">搵唔到同「${esc(st.query)}」相關嘅說明，試吓轉其他關鍵字或撳「🌟 全部功能」。</div>`;
      return;
    }

    host.innerHTML = filtered.map((it, idx) => `
      <div class="gd-item">
        <div class="gd-item-top">
          <div class="gd-item-title">${esc(it.title)}</div>
          <span class="gd-ver ${it.verCls || ''}">${esc(it.ver)}</span>
        </div>
        <div class="gd-summary">${esc(it.summary)}</div>
        <ol class="gd-steps">
          ${(it.steps || []).map(s => `<li>${esc(s)}</li>`).join('')}
        </ol>
        ${it.tip ? `<div class="gd-tip">💡 ${esc(it.tip)}</div>` : ''}
        <div class="gd-item-foot">
          <span class="gd-where">入口：${esc(it.where)}</span>
          ${it.action ? `<button type="button" class="gd-btn go" data-gd-act="${idx}">${esc(it.action.label)}</button>` : ''}
        </div>
      </div>
    `).join('');

    host.querySelectorAll('[data-gd-act]').forEach(btn => {
      btn.onclick = () => {
        const it = filtered[+btn.dataset.gdAct];
        if (it && it.action && typeof it.action.fn === 'function') {
          close();
          setTimeout(() => it.action.fn(), 30);
        }
      };
    });
  }

  function open(cat) {
    buildUI();
    if (cat && CATS.some(c => c.id === cat)) {
      st.cat = cat;
      $d('gdCatTabs').querySelectorAll('.gd-tab').forEach(b => b.classList.toggle('on', b.dataset.cat === st.cat));
    }
    renderCards();
    if ($d('guideModal')) $d('guideModal').hidden = false;
    setTimeout(() => { if ($d('gdSearchInput')) $d('gdSearchInput').focus(); }, 40);
  }

  function close() {
    if ($d('guideModal')) $d('guideModal').hidden = true;
  }

  function bindButton() {
    const b = $d('btnGuide');
    if (b) b.onclick = () => open();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindButton);
  } else {
    bindButton();
  }

  return { open, close };
})();
