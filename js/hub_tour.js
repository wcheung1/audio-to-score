/* ==================== v67 使用者導航與互動引導系統 (js/hub_tour.js) ====================
   從使用者真實需求出發，四大核心 UX 升級：
   1. 🏠 情境任務主控台（Home Hub）：5 大目標場景 → 乾淨子任務牆（每項寫明做乜用＋適合情況＋一鍵啟動＋🧭 聚光燈導覽）
   2. 🔍 口語搜功能指令列（Ctrl+K / 頂部搜尋掣）：輸入地道廣東話口語（拗音、裁切、升 key、蘋果筆、4小節、好和弦…）即搵即開
   3. 🧭 現場互動聚光燈導覽（Spotlight Tour）：針對 8 大工作區首次自動 3–4 步亮燈帶路（可勾選唔再自動彈），每頁右上角常駐「🧭 呢頁點用？」隨時重播
   4. 🚪 友善無死胡同引導（No-Score Friendly Card）：未載入樂譜撳任何功能絕唔再彈冷冰冰 alert，改為提供「示範曲即玩／匯入樂譜／開原版 PDF／去歌單揀歌」並自動接續打開目標功能
   ====================================================================================== */
window.HubTour = (() => {
  const $h = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const LS_TOUR_SEEN = 'os.v67.toursSeen';

  /* ==================== 一、5 大情境任務與全功能語意索引 ==================== */
  const CATEGORIES = [
    {
      id: 'practice',
      ico: '🎹',
      title: '我要練琴／備戰考級',
      desc: '接上電鋼琴或咪高峰跟譜練琴：組塊循環強化肌肉記憶、廣東話老師語音指導、ABRSM 30 分考級模擬評測。',
      tags: ['逐音陪練', '組塊闖關', '廣東話老師', 'AI 教練', '考級評測']
    },
    {
      id: 'stand',
      ico: '📖',
      title: '我要上琴架睇譜／上堂抄筆記',
      desc: '把 iPad 變成 Piascore 級電子譜架：免掃譜直接開原版 PDF、裁切白邊、Apple Pencil 寫筆記、多曲歌單與調音器。',
      tags: ['原版 PDF 閱讀', 'Apple Pencil 批註', '雙頁琴架', '考級歌單', '調音/閃光拍']
    },
    {
      id: 'create',
      ico: '✨',
      title: '我要作曲／填詞／錄 Demo',
      desc: '由零寫流行歌：段落積木升 Key、林家謙式留白編曲、和弦墊 Loop 錄譜、廣東歌 0243 協音填詞、清唱混音與 DAW 工程包。',
      tags: ['流行作曲工作台', '0243 填詞室', '真人清唱混音', 'DAW 工程包', '哼歌寫譜']
    },
    {
      id: 'theory',
      ico: '🔬',
      title: '我要學樂理／拆解好歌',
      desc: '好似睇 YouTube「好和弦」咁拆解任何流行或古典譜：張力心電圖、神來之筆和弦、What-If A/B 換和弦與廣東話互動上堂。',
      tags: ['樂理 X 光室', 'What-If 換和弦', '互動導賞課堂', 'Chord AI', '自動編曲']
    },
    {
      id: 'score',
      ico: '🎼',
      title: '我要掃譜／執譜／印譜',
      desc: '匯入掃譜或錄音扒譜、修改音高指法與連音線、貼歌詞睇簡譜、匯出帶手寫批註嘅高清 PDF 或製作演奏 MV。',
      tags: ['匯入樂譜/MIDI', '音頻轉譜', '編輯譜/補指法', '簡譜歌詞', '匯出 PDF/MV']
    }
  ];

  const FEATURES = [
    // --- 1. 練琴／考級 ---
    {
      id: 'memory_stage', cat: 'practice', icon: '🏆', title: '比賽背譜 6 階段全流程（遮譜盲彈＋空降點抽考）',
      fit: '比賽背譜從零到上台', needsScore: true, tourId: null,
      desc: 'v87 起音守衛＋延遲校準＋6 關：築基→2A 拆拐杖無拍子機→2B 睇譜加拍子機→三步漸隱→4A/4B 全曲自由盲彈＋單左手→5A/5B 遮譜跟拍＋空降點→原速舞台全盲；達標人手確認、隨時退級！',
      keywords: '背譜 盲彈 比賽 遮譜 窗簾 倒推 慢速 單左手 空降點 升級 退級 阿女',
      run: () => { if (window.MemoryStage) MemoryStage.activate(); }
    },
    {
      id: 'ghost_hands', cat: 'practice', icon: '👐', title: '俯視導引雙手＋琴鍵 1–5 指法（F2 / ` 一鍵彈出）',
      fit: '拆穿指・跨指難段神器', needsScore: true, tourId: null,
      desc: '按需召喚半透明俯視雙手與 1–5 指尖標示，清晰展示穿指（拇指掌底穿過）與跨指動作；再按 F2 / ` 或 iPad 右側浮動掣即收回全螢幕！',
      keywords: '示範手 手影 雙手 俯視 穿指 跨指 指法 1-5 f2 快捷鍵 ipad 側邊 阿女 家長',
      run: () => { if (window.GhostHands) GhostHands.toggleQuick(); }
    },
    {
      id: 'practice_main', cat: 'practice', icon: '🎯', title: '陪練模式（組塊循環＋廣東話老師）',
      fit: '日常練琴首選', needsScore: true, tourId: 'practice',
      desc: '支援 Roland 電鋼琴 MIDI 與收音：三合一分段組塊循環（1–4 → 5–8 → 1–8）、防亂跳多音追譜、循環防收埋鎖定與廣東話老師語音點評。',
      keywords: '練琴 陪練 wait tempo 4小節 組塊 循環 loop 廣東話 老師 語音 旁白 肌肉記憶 防亂跳 A0 B0 跨接 roland midi',
      run: () => { if (window.Practice) Practice.open(); }
    },
    {
      id: 'practice_ladder', cat: 'practice', icon: '🤖', title: '自動組塊闖關（1–4 → 5–8 → 1–8）',
      fit: '開新歌神器', needsScore: true, tourId: 'practice',
      desc: '自動拆成 4 小節組塊並加上跨接下一小節首音：1–4 連對 3 次 → 自動跳 5–8 → 自動合併 1–8，全程免離鍵！',
      keywords: '自動 闖關 開新歌 1-4 5-8 1-8 合併 連對 肌肉記憶 分段',
      run: () => {
        if (window.Practice) {
          Practice.open();
          setTimeout(() => {
            const sel = $h('prChunkCtrl');
            if (sel) { sel.value = 'ladder'; sel.dispatchEvent(new Event('change')); }
          }, 80);
        }
      }
    },
    {
      id: 'ai_coach', cat: 'practice', icon: '🎓', title: 'AI 鋼琴教練（每日課表＋倒推串連）',
      fit: '針對弱點特訓', needsScore: true, tourId: null,
      desc: '依你嘅練習弱點自動排 10/15/30 分鐘課表，附 Listen & Echo 示範模仿、倒推串連同 3 連過關階梯。',
      keywords: '教練 課表 倒推 模仿 echo 弱點 特訓',
      run: () => { const b = $h('btnCoach'); if (b) b.click(); }
    },
    {
      id: 'assess_exam', cat: 'practice', icon: '🏆', title: '一鍵五維測評與 ABRSM 考級評分',
      fit: '考前驗收', needsScore: true, tourId: null,
      desc: '上載自己彈琴嘅錄音／影片／MIDI，對照樂譜輸出音準、節奏、流暢、表現力五維報告與 ABRSM 30 分評分紙 PDF。',
      keywords: '測評 評分 abrsm 考級 30分 報告 錄音 驗收',
      run: () => { const b = $h('btnAssess'); if (b) b.click(); }
    },
    {
      id: 'game_mode', cat: 'practice', icon: '🎮', title: '鋼琴瀑布流遊戲模式',
      fit: '輕鬆娛樂視奏', needsScore: true, tourId: null,
      desc: '似 Synthesia 嘅音遊瀑布流：支援經典、競速與極限模式，接電鋼琴即時打分衝榜。',
      keywords: '遊戲 瀑布流 音遊 synthesia 娛樂',
      run: () => { const b = $h('btnGame'); if (b) b.click(); }
    },

    // --- 2. 琴架睇譜／抄筆記 ---
    {
      id: 'native_pdf', cat: 'stand', icon: '📄', title: '直接打開原版 PDF 電子譜（免掃譜）',
      fit: '複雜原版譜必用', needsScore: false, tourId: 'pdf_reader',
      desc: '唔使等 OMR 掃譜直接高清睇原版 PDF！支援自動裁切白邊、雙頁並排、半頁可拖分隔線、頁面重排隱藏、紙面跳轉鈕與 Apple Pencil 批註。',
      keywords: 'pdf 原版 電子譜 裁切 白邊 crop 跳頁 跳轉 d.s. coda 重排 封面 piascore 免掃譜',
      run: () => { const inp = $h('fileNativePdf'); if (inp) inp.click(); }
    },
    {
      id: 'pencil_annot', cat: 'stand', icon: '✏️', title: 'Apple Pencil 手寫批註與印章筆盒',
      fit: '上堂抄老師筆記', needsScore: true, tourId: 'annotator',
      desc: '鋼筆、壓感毛筆、螢光筆、12 色筆槽、呼吸／眼鏡／踏板印章、可拖文字貼紙與「僅筆寫・手指翻頁」防誤觸，仲可一併印落 PDF！',
      keywords: '蘋果筆 apple pencil 手寫 批註 筆記 螢光筆 毛筆 橡皮擦 印章 貼紙 防誤觸 僅筆寫',
      run: () => { if (window.Annotator) Annotator.setActive(true); }
    },
    {
      id: 'stand_mode', cat: 'stand', icon: '🖥️', title: '琴架全螢幕看譜（雙頁／半頁／護眼）',
      fit: 'iPad 放琴架看譜', needsScore: true, tourId: null,
      desc: '大字無干擾全螢幕看譜：支援五線譜／簡譜、橫屏雙頁並排、可拖動半頁預載、純白／羊皮紙／夜間反白三種紙色及 AI 聽聲自動翻頁。',
      keywords: '琴架 全螢幕 雙頁 半頁 分隔線 護眼 羊皮紙 夜間 反白 自動翻頁 踏板',
      run: () => { if (window.Follower) Follower.openStandMode(); }
    },
    {
      id: 'setlist_mgr', cat: 'stand', icon: '📚', title: '考級／演出歌單（Setlist）＋ 多曲分頁',
      fit: '管理多首曲目', needsScore: false, tourId: 'setlist',
      desc: '建立 ABRSM 考級或演出歌單，混排互動 MusicXML 同原版 PDF，拖拉排序、置頂、標籤、書籤、頂部多曲分頁切換及 IMSLP 快搜。',
      keywords: '歌單 setlist 分頁 tabs 考級 演出 排序 置頂 封存 書籤 imslp 古典譜',
      run: () => { if (window.SetlistPdf) SetlistPdf.openSetlistModal(); }
    },
    {
      id: 'cello_guide', cat: 'practice', icon: '🎻', title: '大提琴出貓轉換器 ＋ 實時 4 弦指板亮燈',
      fit: '大提琴初學／快速上手神器', needsScore: false, tourId: null,
      desc: '左側直向 A-D-G-C 指板 ＋ 👐 立體半透明 Ghost 手指 ＋ 🎻 指板重疊微斜 Ghost 琴弓大箭嘴 ＋ ✨ 霓虹閃耀實時音 ＋ 下方未來 4 音排隊，可選譜面與 PDF 印出 ∏/V！',
      keywords: '大提琴 cello 出貓 指板 貼紙 把位 c弦 g弦 d弦 a弦 弦名 指號 巴赫 音準 四弦 ghost fingers bow 上弓 下弓 弓法',
      run: () => { if (window.CelloGuide) CelloGuide.open(); }
    },
    {
      id: 'tuner_tool', cat: 'stand', icon: '🎚️', title: '±1 cent 半音調音器',
      fit: '檢查鋼琴／樂器音準', needsScore: false, tourId: null,
      desc: '精準 YIN 指針調音器：即時顯示音名、Hz 與音分偏差（±5 cents 亮綠燈），支援 A4 = 438–444 Hz 與播放基準音。',
      keywords: '調音 調音器 tuner 音準 cents 走音 440 442',
      run: () => { if (window.TunerFlash) TunerFlash.openTuner(); }
    },
    {
      id: 'flash_metro', cat: 'stand', icon: '💡', title: '切換靜音視覺閃光節拍器',
      fit: '戴耳筒／演出睇拍', needsScore: false, tourId: null,
      desc: '唔出聲，只喺畫面邊框按拍號柔和閃動金／綠強拍與淡藍弱拍，即時開關。',
      keywords: '閃光 節拍器 視覺 無聲 拍子',
      run: () => { if (window.TunerFlash) { TunerFlash.toggleFlash(); showToast(TunerFlash.flashOn ? '💡 視覺閃光節拍器已開啟' : '💡 視覺閃光節拍器已關閉'); } }
    },

    // --- 3. 作曲／填詞／錄 Demo ---
    {
      id: 'songcraft_ws', cat: 'create', icon: '✨', title: '流行作曲工作台（段落／和弦墊／留白編曲）',
      fit: '寫新歌・改編必用', needsScore: false, tourId: 'songcraft',
      desc: 'Intro/Verse/Chorus 段落積木、最後副歌一鍵升 Key、林家謙式留白編曲、和弦墊 Loop 用電鋼琴多 Take 拼接與 A/B 快照版本庫。',
      keywords: '作曲 流行 段落 積木 升key 副歌 林家謙 留白 和弦墊 chord pads loop take 拼接 快照 a/b',
      run: () => { if (window.Songcraft) Songcraft.open('arr'); }
    },
    {
      id: 'lyric_0243', cat: 'create', icon: '✍️', title: '廣東歌 0243 協音與專業填詞室',
      fit: '廣東／國語填詞防拗音', needsScore: true, tourId: 'lyric_studio',
      desc: '旋律自動轉 0243 聲調碼與氣口、近 2,000 字離線粵語字典實時綠／紅燈抓拗音倒字與押韻高亮，仲支援可選 DeepSeek AI 寫詞換詞！',
      keywords: '填詞 廣東歌 0243 協音 拗音 倒字 押韻 韻腳 歌詞 deepseek ai',
      run: () => { if (window.LyricStudio) LyricStudio.open(); }
    },
    {
      id: 'vocal_singer', cat: 'create', icon: '🗣️', title: '人聲唱出歌詞（網頁即唱 ＋ OpenUtau / SynthV AI 歌聲）',
      fit: '唱出歌詞／校歌領唱', needsScore: true, tourId: 'demo_mixer',
      desc: '純網頁離線即時用童聲／女聲／男聲唱出樂譜上嘅英文與中文歌詞，亦可一鍵匯出俾免費 OpenUtau / SynthV 再匯入真人感 AI 歌聲跟譜同步播！',
      keywords: '唱歌 歌詞唱 人聲唱 校歌 領唱 vocal singer openutau synthv ai歌手 唱歌詞 英文歌 卡拉ok',
      run: () => { if (window.VocalSinger) VocalSinger.openPopover(); else if (window.DemoMixer) DemoMixer.open('vocal'); }
    },
    {
      id: 'demo_mixer', cat: 'create', icon: '🎙️', title: '唱作人 Demo 錄音室與迷你混音台',
      fit: '疊錄清唱＋做專業 Demo', needsScore: true, tourId: 'demo_mixer',
      desc: '戴耳筒跟伴奏錄真人清唱（支援預備拍、延遲校準與 Punch-in 分段重錄）、每軌音量/Pan/殘響、一鍵人聲避讓與母帶潤色。',
      keywords: '錄音 清唱 vocal demo 混音 混音台 mixer pan reverb 殘響 避讓 ducking punch',
      run: () => { if (window.DemoMixer) DemoMixer.open('vocal'); }
    },
    {
      id: 'daw_export', cat: 'create', icon: '🎛️', title: '匯出專業 DAW 工程包（Logic / Cubase / SynthV）',
      fit: '交接專業 DAW 編曲', needsScore: true, tourId: 'demo_mixer',
      desc: '一鍵打包帶段落標記嘅多軌 MIDI、Synthesizer V 單軌人聲歌詞譜、分軌 WAV Stems、清唱原檔與 0243 結構摘要 ZIP。',
      keywords: 'daw logic cubase synthesizer v synthv stems 分軌 工程包 匯出 zip midi marker',
      run: () => { if (window.DemoMixer) DemoMixer.open('daw'); }
    },
    {
      id: 'hum_melody', cat: 'create', icon: '🎤', title: '哼歌變五線譜',
      fit: '突然有靈感即哼即記', needsScore: false, tourId: null,
      desc: 'v71 升級：Tuner 即時音分準星、播基準音 (Do)、0.30 秒起音滑音穩態取音、成段八度防誤跳與手動揀調重算。',
      keywords: '哼歌 唱歌 靈感 轉譜 旋律',
      run: () => { const b = $h('btnHum'); if (b) b.click(); }
    },
    {
      id: 'kb_record', cat: 'create', icon: '⌨️', title: '電鋼琴 MIDI / 鍵盤即時錄譜',
      fit: '直接彈入新樂譜', needsScore: false, tourId: null,
      desc: '用 Roland USB 電鋼琴或電腦鍵盤跟拍子機即時彈出新歌，或者開空白譜由零寫起。',
      keywords: '電鋼琴 錄譜 新樂譜 空白譜 midi 寫譜',
      run: () => { const b = $h('btnKb'); if (b) b.click(); }
    },

    // --- 4. 學樂理／拆解好歌 ---
    {
      id: 'theory_xray', cat: 'theory', icon: '🔬', title: '歌曲樂理 X 光室（張力曲線＋神來之筆）',
      fit: '睇穿任何歌點解好聽', needsScore: true, tourId: 'theory_xray',
      desc: '100% 離線古典／流行雙視角拆解：三合一張力心電圖、逐小節羅馬級數、借用／副屬／半音低音／終止式與旋律音色彩解剖！',
      keywords: '樂理 x光 分析 張力 曲線 羅馬級數 借用 副屬 低音線 終止式 旋律 延伸音 古典 曲式',
      run: () => { if (window.TheoryXray) TheoryXray.open('overview'); }
    },
    {
      id: 'whatif_lab', cat: 'theory', icon: '🧪', title: 'What-If A/B 換和弦試聽實驗室',
      fit: '「好和弦式」耳朵偷師', needsScore: true, tourId: 'theory_xray',
      desc: '保留原曲旋律唔郁，一撳比較「原曲 vs 平庸素顏版 vs 夢幻留白版 vs 戲劇張力版」，聽到鍾意仲可以一鍵套入主譜或偷師去和弦墊！',
      keywords: 'what-if 換和弦 a/b 對比 素顏 夢幻 改編 reharmonization 好和弦 偷師',
      run: () => { if (window.TheoryXray) TheoryXray.open('lab'); }
    },
    {
      id: 'narrator_class', cat: 'theory', icon: '🎬', title: '「好和弦式」廣東話互動導賞課堂',
      fit: '邊播邊講學樂理', needsScore: true, tourId: 'theory_xray',
      desc: '免費離線或可選 DeepSeek 深度導賞：廣東話老師逐段講解＋自動鋼琴 A/B 示範（絕唔疊聲）、偷師小測驗與一鍵匯出圖文 PDF／Markdown 筆記！',
      keywords: '好和弦 導賞 課堂 邊播邊講 廣東話 測驗 筆記 markdown pdf deepseek 監製',
      run: () => { if (window.TheoryXray) TheoryXray.open('narrator'); }
    },
    {
      id: 'chord_ai_scan', cat: 'theory', icon: '🎸', title: '音頻和弦分析（似 Chord AI）',
      fit: '聽歌即知用咩和弦', needsScore: false, tourId: null,
      desc: '上載 MP3 / M4A / 影片，AI 聽出原曲每一拍嘅和弦名稱跟住播。',
      keywords: 'chord ai 分析和弦 聽歌 扒和弦',
      run: () => { const b = $h('btnScan'); if (b) b.click(); }
    },
    {
      id: 'auto_arrange', cat: 'theory', icon: '🎼', title: '高階配和弦與自動編曲（周杰倫／林家謙風格）',
      fit: '一鍵幫旋律配伴奏', needsScore: true, tourId: null,
      desc: '幫單音旋律自動配上流行、林家謙式留白、周杰倫式抒情／中國風／R&B 全套鋼琴、弦樂、低音與鼓伴奏。',
      keywords: '配和弦 自動編曲 周杰倫 林家謙 中國風 r&b 伴奏',
      run: () => { const b = $h('btnArr'); if (b) b.click(); }
    },

    // --- 5. 掃譜／執譜／印譜 ---
    {
      id: 'import_mxml', cat: 'score', icon: '🎼', title: '匯入 MusicXML / MIDI 樂譜',
      fit: '開已掃好嘅互動譜', needsScore: false, tourId: null,
      desc: '開啟 .musicxml / .mxl / .mid（完整支援 6_Scan_to_Score.bat 雙引擎掃譜與 AI 校對檔，保留雙手高音譜號、指法、表情字與副標題）。',
      keywords: '匯入 開譜 musicxml midi mxl 掃譜 打開',
      run: () => { const inp = $h('fileMidi'); if (inp) inp.click(); }
    },
    {
      id: 'audio_transcribe', cat: 'score', icon: '🎵', title: '上載錄音／影片 AI 轉五線譜',
      fit: '錄音扒鋼琴譜', needsScore: false, tourId: null,
      desc: '上載 MP3 / M4A / WAV / MP4，瀏覽器離線用 Google Magenta AI 轉錄成五線譜與 MIDI。',
      keywords: '音頻 錄音 mp3 m4a mp4 扒譜 轉譜 ai 轉錄',
      run: () => { const inp = $h('fileAudio'); if (inp) inp.click(); }
    },
    {
      id: 'edit_score', cat: 'score', icon: '✎', title: '編輯譜（改音／改指法／連音線／表情字）',
      fit: '精細執譜必用', needsScore: true, tourId: null,
      desc: '似 MuseScore 咁直接改音高、時值、手改指法（Alt+1~5）、一鍵辨別與合併連音線、加提醒性臨時記號與表情字（支援 Roland 電鋼琴直寫）。',
      keywords: '編輯 改譜 改音 指法 補指法 連音線 圓滑線 臨時記號 表情字 副標題',
      run: () => { const b = $h('btnEdit'); if (b) b.click(); }
    },
    {
      id: 'fill_fingers', cat: 'score', icon: '🖐️', title: '一鍵補齊全曲 1–5 指法（保留原譜錨點）',
      fit: '極速標齊指法', needsScore: true, tourId: null,
      desc: '鎖定原譜已有指法錨點，一秒補齊全曲每一粒音嘅 1–5 指法並自動防雙聲部重疊。',
      keywords: '指法 補齊 1-5 錨點 重疊',
      run: () => { const b = $h('btnFillAllFingers'); if (b) b.click(); }
    },
    {
      id: 'jianpu_align', cat: 'score', icon: '🔢', title: '簡譜預覽與整篇歌詞對齊',
      fit: '睇 1 2 3 4 簡譜印 PDF', needsScore: true, tourId: null,
      desc: '一鍵切換 1 2 3 4 簡譜、貼上整篇歌詞逐格對齊並匯出簡譜 PDF。',
      keywords: '簡譜 數字譜 歌詞 對齊 pdf',
      run: () => { const b = $h('btnJianpu'); if (b) b.click(); }
    },
    {
      id: 'export_pdf', cat: 'score', icon: '🖨️', title: '匯出高清五線譜 PDF（支援印出手寫批註）',
      fit: '列印或分享樂譜', needsScore: true, tourId: null,
      desc: '自訂紙張、留白、每行小節數、顯示和弦名及勾選「手寫批註：一併印出」，先預覽再下載 PDF。',
      keywords: '匯出 pdf 列印 五線譜 印譜 手寫批註',
      run: () => { const b = document.querySelector('[data-exp="pdf"]'); if (b) b.click(); }
    },
    {
      id: 'mv_studio', cat: 'score', icon: '🎬', title: '製作鋼琴演奏 MV 短片（16:9 / 9:16）',
      fit: '出片放 YouTube / IG', needsScore: true, tourId: null,
      desc: '匯出特效瀑布流＋發光 88 鍵＋同步五線譜／卡拉 OK 歌詞短片。',
      keywords: 'mv 短片 影片 youtube ig reels 瀑布流 卡拉ok',
      run: () => { if (window.MvStudio) MvStudio.open(); }
    },
    {
      id: 'report_view', cat: 'practice', icon: '📊', title: '查看五維度練琴報告與進步曲線',
      fit: '追蹤練琴表現', needsScore: true, tourId: null,
      desc: '檢視音準、節奏、力度、完整性、流暢表現雷達圖、ABRSM 評分與歷史進步曲線。',
      keywords: '報告 練琴報告 雷達圖 進步曲線',
      run: () => { if (window.Assess) Assess.openReportFromPractice(); }
    },
    {
      id: 'auto_follow', cat: 'stand', icon: '📖', title: 'AI 聽聲自動翻頁（Score Following）',
      fit: '雙手免掂螢幕追譜', needsScore: true, tourId: null,
      desc: '透過咪高峰或電鋼琴 MIDI 實時追蹤你彈到邊一小節，自動平滑上捲保持預覽下兩行譜。',
      keywords: '自動翻頁 聽聲翻頁 score following 追譜',
      run: () => { const b = $h('btnFollower'); if (b) b.click(); }
    },
    {
      id: 'chord_harmonize', cat: 'theory', icon: '🎹', title: '配和弦（四層可控美化＋歌庫風格）',
      fit: '幫主旋律配靚和弦', needsScore: true, tourId: null,
      desc: '原譜一粒音都唔郁，自動配和弦、四層漸進美化、怪和弦診斷及學習多首原曲風格。',
      keywords: '配和弦 美化和弦 轉位 歌庫',
      run: () => { const b = $h('btnChord'); if (b) b.click(); }
    },
    {
      id: 'masterclass_align', cat: 'create', icon: '🎻', title: '大師課原曲逐小節精準對齊',
      fit: '對照原曲錄音練 Rubato', needsScore: true, tourId: null,
      desc: '用 DTW 將名家或原曲錄音逐小節對齊樂譜，點小節精準播兼睇速度／力度曲線。',
      keywords: '大師課 對齊 原曲 rubato dtw',
      run: () => { const b = $h('btnMasterclass'); if (b) b.click(); }
    },
    {
      id: 'ai_polish', cat: 'create', icon: '✨', title: 'AI 演奏修音與音質美化',
      fit: '修錯音＋音樂廳殘響', needsScore: true, tourId: null,
      desc: 'MIDI 演奏無損修錯音、拉正節奏與加音樂廳殘響，亦支援真實錄音美化匯出。',
      keywords: '修音 美化 殘響 reverb 降噪',
      run: () => { const b = $h('btnPolish'); if (b) b.click(); }
    },
    {
      id: 'parts_mgr', cat: 'score', icon: '🎻', title: '樂器／分部管理',
      fit: '多樂器總譜與音量平衡', needsScore: true, tourId: null,
      desc: '新增、刪除或修改樂器譜行，設定各自音色與音量。',
      keywords: '樂器 分部 總譜 弦樂 大提琴 小提琴',
      run: () => { const b = $h('btnParts'); if (b) b.click(); }
    }
  ];

  /* ==================== 二、8 大核心工作區「聚光燈互動導覽」步驟定義 ==================== */
  const TOURS = {
    practice: {
      name: '陪練模式（組塊循環＋廣東話老師）',
      headerSel: '#practiceBar .pr-row',
      steps: [
        { sel: '#prChunkCtrl', title: '① 揀你嘅分段肌肉記憶練法', body: '推薦預設「💡 智能副駕駛」：順彈出錯時會溫柔提議循環；開新歌可揀「🤖 自動組塊闖關」自動跑 1–4 → 5–8 → 1–8，而且循環期間絕唔會收埋前面小節！' },
        { sel: '#prVoiceMode', title: '② 開啟廣東話鋼琴老師旁白', body: '老師會喺你彈完一段或過關時用自然香港廣東話提點兼分析左右手弱點；只要你手指一落琴鍵即刻自動靜音讓路，絕唔蓋過琴聲！' },
        { sel: '#prStart', title: '③ 撳「開始陪練」（全螢幕免離鍵）', body: '按開始即自動收起介面俾你 99% 全螢幕睇譜；左下角有半透明浮動快控「↺ 重彈 / 🔁 循環 / ⏭ 下段 / 🔗 合併」，亦可用電鋼琴最底 A0 / B0 鍵操控！' }
      ]
    },
    annotator: {
      name: 'Apple Pencil 手寫批註筆盒',
      headerSel: '#anBar .an-row',
      steps: [
        { sel: '#anPenSlots', title: '① 6–8 支常用快捷筆槽與 12 色', body: '點筆槽即刻換常用紅筆、藍筆、壓感毛筆或半透明螢光筆；轉色或改粗幼會自動記落該筆槽。' },
        { sel: '#anToolStamp', title: '② 音樂符號印章與文字貼紙', body: '撳「🔖 印章」可一撳蓋上呼吸口 V、眼鏡提醒 👓、強弱或踏板記號；撳「🔤 文字」可貼上隨時拖移嘅課堂文字貼紙。' },
        { sel: '#anPencilOnly', title: '③ iPad 防手掌誤觸：僅筆寫・手指翻頁', body: '用 Apple Pencil 必勾呢粒掣！開啟後觸控筆專責寫字，手指掃螢幕則自動維持捲動與翻頁，絕唔畫花份譜；匯出五線譜 PDF 仲可以一併印出筆記！' }
      ]
    },
    songcraft: {
      name: '流行作曲工作台',
      headerSel: '#scDlg .sc-head',
      steps: [
        { sel: '#scTabArr', title: '① 段落積木軌與最後副歌升 Key', body: '幫首歌切好 Intro / Verse / Chorus 段落色塊，支援複製段落到尾、上下對調、最後副歌一鍵升 Key，並按段落能量做林家謙式留白編曲！' },
        { sel: '#scTabPads', title: '② 和弦墊 ＋ Loop 多 Take 即興拼接', body: '撳和弦墊（或鍵盤 1–8）試高階和弦＋睇下一步推薦；開 Loop 錄音用電鋼琴連彈幾圈 Take 1/2/3，再逐小節揀最好嗰段拼接寫入主譜！' },
        { sel: '#scTabSnap', title: '③ A/B 靈感版本庫', body: '改歌前隨時存個快照（如副歌 A 版 / B 版 / 留白版），釘選 A 與 B 後一鍵即時切換試聽比較，唔怕改爛好草稿！' }
      ]
    },
    lyric_studio: {
      name: '廣東歌 0243 協音填詞室',
      headerSel: '#lsDlg .ls-head',
      steps: [
        { sel: '#lsPhrasesHost', title: '① 旋律自動轉 0243 聲調碼與氣口', body: '每粒音上方已算好 0243 建議碼（0 低降 / 2 低平 / 4 中平 / 3 高平）與音高箭咀；直接逐格打廣東詞即刻亮綠／黃／紅燈話你知有冇拗音倒字！' },
        { sel: '#lsDictResults', title: '② 100% 離線 0243 協音字庫', body: '點選左邊任何一格（特別係紅燈拗音字），右邊即刻列出同聲調碼＋同韻母嘅單字同 2 字詩意詞，一點即換字！' },
        { sel: '#lsAiGenFull', title: '③ 可選 DeepSeek AI 填詞 ＋ 寫回樂譜', body: '貼入你本機 DeepSeek 金鑰可按 0243 寫草稿或換紅燈詞；填好後按右上角「✓ 寫回五線譜與簡譜」即時同步五線譜、簡譜 PDF 與 MusicXML！' }
      ]
    },
    theory_xray: {
      name: '歌曲樂理 X 光室與互動導賞',
      headerSel: '#txDlg .tx-head',
      steps: [
        { sel: '#txTensionCanvas', title: '① 三合一張力心電圖與神來之筆', body: '紅藍綠三條線一眼睇穿全曲和聲張力、旋律爬升同力度能量，點擊圖上任何小節即跳轉睇羅馬級數、借用／副屬和弦與旋律延伸音解剖！' },
        { sel: '#txTabLab', title: '② What-If A/B 換和弦實驗室', body: '保留原曲旋律唔郁，一撳對比聽「平庸素顏版 vs 原曲 vs 夢幻留白 vs 戲劇張力」，鍾意仲可以一鍵套入主譜或偷師去和弦墊！' },
        { sel: '#txTabNarrator', title: '③ 「好和弦式」廣東話互動導賞課堂', body: '按「▶ 自動上堂」由廣東話老師邊播邊講兼做 A/B 示範（絕唔疊聲），學完仲有偷師小測驗同圖文 PDF／Markdown 筆記匯出！' }
      ]
    },
    demo_mixer: {
      name: '唱作人 Demo 錄音室與混音台',
      headerSel: '#dmDlg .dm-head',
      steps: [
        { sel: '#dmTabVocal', title: '① 真人清唱參考軌與分段重錄', body: '戴耳筒跟住伴奏錄自己把聲，支援預備拍、毫秒延遲校準同 Punch-in 只重錄某幾小節，播樂譜時精準同步跟隨。' },
        { sel: '#dmTabMix', title: '② 迷你混音台與一鍵「人聲避讓」', body: '每條軌獨立推音量／左右聲像／殘響；開咗「🎙 人聲避讓」後，有人聲嘅段落伴奏會自動輕收 2.5 dB 讓位，匯出 WAV/MP3 同步生效！' },
        { sel: '#dmTabDaw', title: '③ 專業 DAW 橋接一鍵工程包', body: '一鍵匯出包含帶段落標記 MIDI、Synthesizer V 人聲歌詞譜、分軌 WAV Stems 同 0243 摘要嘅完整 .zip，直接拖入 Logic Pro / Cubase 開混！' }
      ]
    },
    setlist: {
      name: '考級／演出歌單（Setlist）',
      headerSel: '#slDlg .sl-head',
      steps: [
        { sel: '#slListCol', title: '① 建立多個考級／演出歌單', body: '可以分開管理「ABRSM 考級」「鋼琴演出」「常練曲目」，舊歌單仲可以封存收起唔阻位。' },
        { sel: '#slAddCurrentBtn', title: '② 混排互動譜與原版 PDF', body: '撳「＋ 加入目前開啟嘅譜」或「📄 匯入原版 PDF 入歌單」，同一份歌單可混排兩種譜，拖拉排序後喺頂部多曲分頁同琴架一鍵切歌！' },
        { sel: '#slImslpGo', title: '③ 書籤與 IMSLP 古典譜快搜', body: '下方仲可以幫曲目加小節／頁碼書籤，或直接輸入曲名去 IMSLP 免費搵公有領域古典 PDF。' }
      ]
    },
    pdf_reader: {
      name: '原版 PDF 電子譜閱讀器',
      headerSel: '#spTopBar',
      steps: [
        { sel: '#spModeSeg', title: '① 單頁／雙頁並排／半頁／四頁重排', body: '大尺吋 iPad 推薦用「📖 雙頁並排」或「📑 半頁翻頁（可拖分隔線）」；「▦ 四頁縮圖」可重排頁序或隱藏空白封面頁！' },
        { sel: '#spCropToggle', title: '② 自動裁切白邊放大五線譜', body: '一撳「🪄 自動偵測白邊裁切」切走四周多餘白邊（可套用全本或奇偶頁），喺平板上五線譜即刻大一截！' },
        { sel: '#spJumpToggle', title: '③ 紙面跳轉鈕 ＋ Apple Pencil 批註', body: '撳「↪ 貼跳轉鈕」可喺 D.S. / Coda 位置貼飛頁膠囊；撳「✏️ 批註」即刻用 v65 Apple Pencil 抄筆記並匯出帶批註嘅新 PDF！' }
      ]
    }
  };

  /* ==================== 三、純演算法：口語模糊搜尋 ＋ 導覽已讀記憶（可單測） ==================== */
  function searchFeaturesLogic(query, list = FEATURES) {
    const raw = String(query || '').trim().toLowerCase();
    if (!raw) return list.slice(0, 10);
    const tokens = raw.split(/[\s,，、/+]+/).filter(Boolean);
    const scored = [];
    for (const f of list) {
      const hay = `${f.title} ${f.desc} ${f.fit} ${f.keywords}`.toLowerCase();
      let sc = 0;
      let matchedAll = true;
      for (const tk of tokens) {
        if (f.title.toLowerCase().includes(tk)) sc += 30;
        else if (f.keywords.toLowerCase().includes(tk)) sc += 20;
        else if (hay.includes(tk)) sc += 10;
        else matchedAll = false;
      }
      if (sc > 0) scored.push({ f, sc: sc + (matchedAll ? 40 : 0) });
    }
    scored.sort((a, b) => b.sc - a.sc);
    return scored.map(x => x.f);
  }

  function loadSeenTours() {
    try {
      const o = JSON.parse(localStorage.getItem(LS_TOUR_SEEN) || '{}');
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return {}; }
  }
  function markTourSeen(tourId, noAuto = true) {
    const m = loadSeenTours();
    m[tourId] = noAuto ? 1 : 0;
    try { localStorage.setItem(LS_TOUR_SEEN, JSON.stringify(m)); } catch (e) {}
  }
  function shouldAutoRunTour(tourId) {
    const m = loadSeenTours();
    return !m[tourId];
  }

  function computeSpotlightCardPos(targetRect, cardW, cardH, vw, vh) {
    const pad = 12;
    if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
      return { left: Math.max(pad, Math.round((vw - cardW) / 2)), top: Math.max(pad, Math.round((vh - cardH) / 2)) };
    }
    const spaceBelow = vh - targetRect.bottom - pad;
    const spaceAbove = targetRect.top - pad;
    let top;
    if (spaceBelow >= cardH + 14) top = targetRect.bottom + 14;
    else if (spaceAbove >= cardH + 14) top = targetRect.top - cardH - 14;
    else top = Math.max(pad, Math.min(vh - cardH - pad, targetRect.bottom + 10));
    let left = targetRect.left + (targetRect.width - cardW) / 2;
    left = Math.max(pad, Math.min(vw - cardW - pad, left));
    return { left: Math.round(left), top: Math.round(top) };
  }

  /* ==================== 四、UI 狀態與通用動作啟動（含無死胡同引導） ==================== */
  let uiBuilt = false;
  let activeHubCat = null;
  let qsResultsList = [];
  let qsSelIdx = 0;
  let pendingFeatureAfterScore = null;
  let activeTour = null; // { id, stepIdx, steps }

  function hasLoadedScore() {
    return typeof S !== 'undefined' && S && !!S.arr;
  }

  function showToast(msg) {
    const ts = $h('tstat');
    if (ts) ts.textContent = msg;
  }

  function launchFeature(feat, withTour = false) {
    if (!feat) return;
    closeHomeHub();
    closeQuickSearch();
    if (feat.needsScore && !hasLoadedScore()) {
      openNoScoreDialog(feat, withTour);
      return;
    }
    try { feat.run(); } catch (e) { console.error(e); }
    if (withTour && feat.tourId) {
      setTimeout(() => startTour(feat.tourId, true), 260);
    } else if (feat.tourId) {
      setTimeout(() => maybeAutoTour(feat.tourId), 320);
    }
  }

  function openNoScoreDialog(feat, withTour) {
    buildAllUI();
    pendingFeatureAfterScore = { feat, withTour: !!withTour, ts: Date.now() };
    if ($h('noScoreTitle')) $h('noScoreTitle').textContent = `未有樂譜喎！想點樣開始用「${feat.title}」？`;
    if ($h('noScoreDesc')) $h('noScoreDesc').textContent = '你可以即刻用內置示範曲試玩呢個功能，或者匯入自己嘅樂譜，載入完成會自動幫你直入目標頁面：';
    $h('noScoreDlg').hidden = false;
  }

  function closeNoScoreDialog() {
    if ($h('noScoreDlg')) $h('noScoreDlg').hidden = true;
  }

  function resumePendingFeatureIfAny() {
    if (!pendingFeatureAfterScore || !hasLoadedScore()) return;
    const age = Date.now() - (pendingFeatureAfterScore.ts || 0);
    const { feat, withTour } = pendingFeatureAfterScore;
    pendingFeatureAfterScore = null;
    closeNoScoreDialog();
    if (age > 90000) return; // 逾時 90 秒唔再自動亂跳
    setTimeout(() => launchFeature(feat, withTour), 180);
  }

  /* ==================== 五、建構四大介面（Home Hub、Command Palette、Spotlight Tour、No-Score Dialog） ==================== */
  function buildAllUI() {
    if (uiBuilt) return;
    uiBuilt = true;

    // 1. 🏠 情境任務主控台 (#hubDlg)
    const hub = document.createElement('div');
    hub.id = 'hubDlg';
    hub.className = 'modal';
    hub.hidden = true;
    hub.innerHTML = `
      <div class="hub-card">
        <div class="hub-head">
          <h2>🏠 你而家想做啲乜？ <span class="hub-ver">v67 情境導航</span></h2>
          <span class="hub-score-pill" id="hubScorePill">未載入樂譜</span>
          <span style="flex:1"></span>
          <button type="button" class="hub-btn" id="hubClose">✕ 關閉</button>
        </div>

        <div class="hub-search-row">
          <input type="text" id="hubSearchInline" placeholder="🔍 直接打口語搵功能（例：拗音、裁切白邊、蘋果筆、4小節、好和弦、升 key、調音…）">
        </div>

        <div class="hub-cat-grid" id="hubCatGrid"></div>

        <div class="hub-sub-view" id="hubSubView" hidden>
          <div class="hub-sub-hd">
            <button type="button" class="hub-btn" id="hubBackBtn">◀ 返回五大情境</button>
            <div>
              <b id="hubSubTitle" style="font-size:16px;color:#f8fafc"></b>
              <div id="hubSubDesc" style="font-size:12px;color:#94a3b8"></div>
            </div>
          </div>
          <div class="hub-sub-grid" id="hubSubGrid"></div>
        </div>
      </div>
    `;
    document.body.appendChild(hub);

    $h('hubClose').onclick = closeHomeHub;
    hub.onclick = e => { if (e.target === hub) closeHomeHub(); };
    $h('hubBackBtn').onclick = () => showHubCategories();
    $h('hubSearchInline').oninput = e => {
      const q = (e.target.value || '').trim();
      if (!q) {
        if (activeHubCat) showHubCategory(activeHubCat);
        else showHubCategories();
        return;
      }
      const hits = searchFeaturesLogic(q);
      $h('hubCatGrid').hidden = true;
      $h('hubSubView').hidden = false;
      $h('hubSubTitle').textContent = `🔍 搜尋「${q}」結果（共 ${hits.length} 項）`;
      $h('hubSubDesc').textContent = '點一下即刻進入，撳「🧭 點用？」會邊開邊用聚光燈教你撳邊粒掣';
      renderSubCards(hits);
    };

    // 2. 🔍 口語搜功能指令列 (#qsDlg)
    const qs = document.createElement('div');
    qs.id = 'qsDlg';
    qs.className = 'modal';
    qs.hidden = true;
    qs.innerHTML = `
      <div class="qs-card">
        <div class="qs-top">
          <input type="text" id="qsInput" placeholder="🔍 打口語即搵功能（例：拗音、蘋果筆、裁切、4小節、好和弦、DAW…）" autocomplete="off">
          <button type="button" class="hub-btn" id="qsClose">Esc</button>
        </div>
        <div class="qs-chips">
          <span>熱門：</span>
          ${['4小節', '廣東話', '蘋果筆', '裁切', '好和弦', '0243', '升key', '調音', '歌單', 'pdf'].map(w => `<button type="button" class="qs-chip" data-qsc="${w}">${w}</button>`).join('')}
        </div>
        <div class="qs-results" id="qsResults"></div>
      </div>
    `;
    document.body.appendChild(qs);

    $h('qsClose').onclick = closeQuickSearch;
    qs.onclick = e => { if (e.target === qs) closeQuickSearch(); };
    $h('qsInput').oninput = () => { qsSelIdx = 0; renderQuickSearchResults(); };
    $h('qsInput').onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); qsSelIdx = Math.min(Math.max(0, qsResultsList.length - 1), qsSelIdx + 1); renderQuickSearchResults(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); qsSelIdx = Math.max(0, qsSelIdx - 1); renderQuickSearchResults(); }
      else if (e.key === 'Enter' && qsResultsList[qsSelIdx]) { e.preventDefault(); launchFeature(qsResultsList[qsSelIdx], false); }
      else if (e.key === 'Escape') { e.preventDefault(); closeQuickSearch(); }
    };
    qs.querySelectorAll('[data-qsc]').forEach(b => {
      b.onclick = () => { $h('qsInput').value = b.dataset.qsc; qsSelIdx = 0; renderQuickSearchResults(); $h('qsInput').focus(); };
    });

    // 3. 🧭 聚光燈互動導覽 (#tourOverlay)
    const tourOv = document.createElement('div');
    tourOv.id = 'tourOverlay';
    tourOv.className = 'tour-ov';
    tourOv.hidden = true;
    tourOv.innerHTML = `
      <div class="tour-ring" id="tourRing"></div>
      <div class="tour-card" id="tourCard">
        <div class="tour-card-hd">
          <span class="tour-step-badge" id="tourStepBadge">第 1 / 3 步</span>
          <button type="button" class="hub-btn" id="tourSkip" style="padding:3px 8px;font-size:11.5px">✕ 跳過</button>
        </div>
        <h4 id="tourTitle">導覽標題</h4>
        <p id="tourBody">說明文字</p>
        <div class="tour-foot">
          <label style="font-size:11.5px;color:#94a3b8;display:inline-flex;align-items:center;gap:5px;cursor:pointer">
            <input type="checkbox" id="tourNoAuto" checked> 以後唔再自動彈
          </label>
          <span style="display:inline-flex;gap:6px">
            <button type="button" class="hub-btn" id="tourPrev">◀ 上一步</button>
            <button type="button" class="hub-btn primary" id="tourNext">下一步 ▶</button>
          </span>
        </div>
      </div>
    `;
    document.body.appendChild(tourOv);

    $h('tourSkip').onclick = () => finishTour(true);
    $h('tourPrev').onclick = () => { if (activeTour && activeTour.stepIdx > 0) { activeTour.stepIdx--; renderTourStep(); } };
    $h('tourNext').onclick = () => {
      if (!activeTour) return;
      if (activeTour.stepIdx + 1 < activeTour.steps.length) {
        activeTour.stepIdx++;
        renderTourStep();
      } else {
        finishTour(true);
      }
    };
    window.addEventListener('resize', () => { if (activeTour) renderTourStep(); });

    // 4. 🚪 友善無死胡同引導卡 (#noScoreDlg)
    const nsd = document.createElement('div');
    nsd.id = 'noScoreDlg';
    nsd.className = 'modal';
    nsd.hidden = true;
    nsd.innerHTML = `
      <div class="ns-card">
        <h3 id="noScoreTitle">未有樂譜喎！想點樣開始？</h3>
        <p id="noScoreDesc">揀以下任何一種方式載入樂譜，系統會即刻自動幫你進入剛才揀嘅功能：</p>
        <div class="ns-grid">
          <button type="button" class="ns-opt rec" id="noScoreDemo">
            <b>▶ 用內置示範曲即刻試玩</b>
            <small>1 秒載入《歡樂頌》示範譜並自動打開呢個功能</small>
          </button>
          <button type="button" class="ns-opt" id="noScoreImport">
            <b>🎼 匯入我嘅 MusicXML / MIDI</b>
            <small>揀電腦／iPad 入面嘅樂譜檔，載入後自動打開</small>
          </button>
          <button type="button" class="ns-opt" id="noScorePdf">
            <b>📄 直接打開原版 PDF 電子譜</b>
            <small>免 OMR 掃譜直接睇原版 PDF、裁切白邊與手寫批註</small>
          </button>
          <button type="button" class="ns-opt" id="noScoreSetlist">
            <b>📚 去歌單（Setlist）揀歌</b>
            <small>打開之前儲存喺本機歌單嘅考級或演出曲目</small>
          </button>
        </div>
        <div style="display:flex;justify-content:flex-end">
          <button type="button" class="hub-btn" id="noScoreClose">先返去睇下</button>
        </div>
      </div>
    `;
    document.body.appendChild(nsd);

    $h('noScoreClose').onclick = () => { pendingFeatureAfterScore = null; closeNoScoreDialog(); };
    nsd.onclick = e => { if (e.target === nsd) { pendingFeatureAfterScore = null; closeNoScoreDialog(); } };
    $h('noScoreDemo').onclick = () => {
      closeNoScoreDialog();
      const b = $h('btnDemo');
      if (b) b.click();
    };
    $h('noScoreImport').onclick = () => {
      closeNoScoreDialog();
      const inp = $h('fileMidi');
      if (!inp) return;
      let picked = false;
      const onChg = () => { picked = true; };
      inp.addEventListener('change', onChg, { once: true });
      const onFocusBack = () => {
        setTimeout(() => {
          if (!picked && !hasLoadedScore()) pendingFeatureAfterScore = null;
        }, 700);
      };
      window.addEventListener('focus', onFocusBack, { once: true });
      inp.click();
    };
    $h('noScorePdf').onclick = () => {
      pendingFeatureAfterScore = null;
      closeNoScoreDialog();
      const inp = $h('fileNativePdf');
      if (inp) inp.click();
    };
    $h('noScoreSetlist').onclick = () => {
      pendingFeatureAfterScore = null;
      closeNoScoreDialog();
      if (window.SetlistPdf) SetlistPdf.openSetlistModal();
    };
  }

  /* ==================== 六、Home Hub 與 Command Palette 渲染 ==================== */
  function showHubCategories() {
    activeHubCat = null;
    $h('hubCatGrid').hidden = false;
    $h('hubSubView').hidden = true;
    $h('hubCatGrid').innerHTML = CATEGORIES.map(c => {
      const cnt = FEATURES.filter(f => f.cat === c.id).length;
      return `<button type="button" class="hub-cat" data-c="${c.id}">
        <div class="hub-cat-top">
          <span class="hub-cat-ico">${c.ico}</span>
          <span class="hub-cat-cnt">${cnt} 項功能 →</span>
        </div>
        <h3>${esc(c.title)}</h3>
        <p>${esc(c.desc)}</p>
        <div class="hub-cat-tags">${c.tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>
      </button>`;
    }).join('');
    $h('hubCatGrid').querySelectorAll('.hub-cat').forEach(btn => {
      btn.onclick = () => showHubCategory(btn.dataset.c);
    });
  }

  function showHubCategory(catId) {
    const c = CATEGORIES.find(x => x.id === catId);
    if (!c) { showHubCategories(); return; }
    activeHubCat = catId;
    $h('hubCatGrid').hidden = true;
    $h('hubSubView').hidden = false;
    $h('hubSubTitle').textContent = `${c.ico} ${c.title}`;
    $h('hubSubDesc').textContent = c.desc;
    const list = FEATURES.filter(f => f.cat === catId);
    renderSubCards(list);
  }

  function renderSubCards(list) {
    const host = $h('hubSubGrid');
    if (!host) return;
    if (!list.length) {
      host.innerHTML = '<div style="grid-column:1/-1;padding:24px;text-align:center;color:#64748b">搵唔到相符功能，可以試下換簡單啲嘅口語字眼（例如「練琴」「填詞」「PDF」「和弦」）。</div>';
      return;
    }
    host.innerHTML = list.map((f, idx) => `
      <div class="hub-task-card">
        <div class="hub-task-hd">
          <b>${f.icon} ${esc(f.title)}</b>
          <span class="hub-task-fit">${esc(f.fit)}</span>
        </div>
        <div class="hub-task-desc">${esc(f.desc)}</div>
        <div class="hub-task-acts">
          <button type="button" class="hub-btn primary" data-hgo="${idx}">▶ 立即進入</button>
          ${f.tourId ? `<button type="button" class="hub-btn sky" data-htour="${idx}" title="打開呢個功能並即時用聚光燈 3 步教你撳邊粒掣">🧭 點用？</button>` : ''}
        </div>
      </div>
    `).join('');
    host.querySelectorAll('[data-hgo]').forEach(b => {
      b.onclick = () => launchFeature(list[+b.dataset.hgo], false);
    });
    host.querySelectorAll('[data-htour]').forEach(b => {
      b.onclick = () => launchFeature(list[+b.dataset.htour], true);
    });
  }

  function openHomeHub(catId) {
    buildAllUI();
    if ($h('hubSearchInline')) $h('hubSearchInline').value = '';
    const pill = $h('hubScorePill');
    if (pill) {
      pill.textContent = hasLoadedScore()
        ? `🎼 目前樂譜：${(S && S.title) || '未命名'}（${S.arr.totalBars || 0} 小節）`
        : '📂 未載入樂譜（揀任何功能都可先用示範曲即玩）';
    }
    $h('hubDlg').hidden = false;
    if (catId) showHubCategory(catId);
    else showHubCategories();
  }

  function closeHomeHub() {
    if ($h('hubDlg')) $h('hubDlg').hidden = true;
  }

  function renderQuickSearchResults() {
    const q = ($h('qsInput') && $h('qsInput').value) || '';
    qsResultsList = searchFeaturesLogic(q);
    qsSelIdx = Math.min(qsSelIdx, Math.max(0, qsResultsList.length - 1));
    const host = $h('qsResults');
    if (!host) return;
    if (!qsResultsList.length) {
      host.innerHTML = '<div style="padding:18px;text-align:center;color:#64748b;font-size:13px">未搵到匹配功能 — 試下打「練琴」「拗音」「裁切」「好和弦」「蘋果筆」</div>';
      return;
    }
    const catName = id => (CATEGORIES.find(c => c.id === id) || {}).title || '';
    host.innerHTML = qsResultsList.map((f, i) => `
      <div class="qs-item ${i === qsSelIdx ? 'sel' : ''}" data-qsi="${i}">
        <div class="qs-item-l">
          <b>${f.icon} ${esc(f.title)}</b>
          <small>${esc(f.desc)}</small>
        </div>
        <span class="qs-item-cat">${esc(catName(f.cat).replace(/^我要/, ''))}</span>
      </div>
    `).join('');
    host.querySelectorAll('.qs-item').forEach(el => {
      el.onclick = () => launchFeature(qsResultsList[+el.dataset.qsi], false);
    });
  }

  function openQuickSearch() {
    buildAllUI();
    closeHomeHub();
    qsSelIdx = 0;
    $h('qsDlg').hidden = false;
    $h('qsInput').value = '';
    renderQuickSearchResults();
    setTimeout(() => { if ($h('qsInput')) $h('qsInput').focus(); }, 20);
  }

  function closeQuickSearch() {
    if ($h('qsDlg')) $h('qsDlg').hidden = true;
  }

  /* ==================== 七、聚光燈互動導覽執行與自動掛載「🧭 呢頁點用？」 ==================== */
  function startTour(tourId, manualForce = false) {
    const def = TOURS[tourId];
    if (!def || !def.steps || !def.steps.length) return;
    buildAllUI();
    if (!manualForce && !shouldAutoRunTour(tourId)) return;
    // 只篩選出畫面目前真正存在且可見嘅步驟（否則退後到浮動中央說明）
    const validSteps = def.steps.map(st => ({ ...st }));
    activeTour = { id: tourId, name: def.name, stepIdx: 0, steps: validSteps };
    if ($h('tourNoAuto')) $h('tourNoAuto').checked = true;
    $h('tourOverlay').hidden = false;
    renderTourStep();
  }

  function renderTourStep() {
    if (!activeTour) return;
    const step = activeTour.steps[activeTour.stepIdx];
    if (!step) { finishTour(false); return; }
    const ring = $h('tourRing'), card = $h('tourCard');
    const el = step.sel ? document.querySelector(step.sel) : null;
    const vw = window.innerWidth, vh = window.innerHeight;
    let rect = null;
    if (el) {
      try {
        const r0 = el.getBoundingClientRect();
        if (r0.width > 4 && r0.height > 4 && (r0.top < 12 || r0.bottom > vh - 12)) {
          el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
        }
      } catch (e) {}
      const r = el.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) rect = r;
    }

    if (rect) {
      ring.style.display = '';
      ring.style.left = Math.max(2, rect.left - 5) + 'px';
      ring.style.top = Math.max(2, rect.top - 5) + 'px';
      ring.style.width = (rect.width + 10) + 'px';
      ring.style.height = (rect.height + 10) + 'px';
    } else {
      ring.style.display = 'none';
    }

    $h('tourStepBadge').textContent = `🧭 ${activeTour.name} · 第 ${activeTour.stepIdx + 1} / ${activeTour.steps.length} 步`;
    $h('tourTitle').textContent = step.title;
    $h('tourBody').textContent = step.body;
    $h('tourPrev').disabled = activeTour.stepIdx === 0;
    $h('tourNext').textContent = (activeTour.stepIdx + 1 < activeTour.steps.length) ? '下一步 ▶' : '✓ 識用喇！';

    const cardRect = card.getBoundingClientRect();
    const pos = computeSpotlightCardPos(rect, cardRect.width || 360, cardRect.height || 180, vw, vh);
    card.style.left = pos.left + 'px';
    card.style.top = pos.top + 'px';
  }

  function finishTour(savePref) {
    if (activeTour && savePref) {
      const noAuto = $h('tourNoAuto') ? $h('tourNoAuto').checked : true;
      markTourSeen(activeTour.id, noAuto);
    }
    activeTour = null;
    if ($h('tourOverlay')) $h('tourOverlay').hidden = true;
  }

  function maybeAutoTour(tourId) {
    if (!TOURS[tourId]) return;
    injectTourReplayBadges();
    if (shouldAutoRunTour(tourId)) startTour(tourId, false);
  }

  function injectTourReplayBadges() {
    Object.entries(TOURS).forEach(([tid, def]) => {
      if (!def.headerSel) return;
      const hd = document.querySelector(def.headerSel);
      if (!hd || hd.querySelector(`.tour-replay-chip[data-tid="${tid}"]`)) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tour-replay-chip';
      btn.dataset.tid = tid;
      btn.title = `重播「${def.name}」3 步聚光燈教學`;
      btn.textContent = '🧭 呢頁點用？';
      btn.onclick = ev => { ev.stopPropagation(); startTour(tid, true); };
      hd.appendChild(btn);
    });
  }

  /* ==================== 八、無侵入式自動掛載（空白頁快啟、頂部攔截無死胡同、Ctrl+K） ==================== */
  function bindTriggersAndHooks() {
    buildAllUI();

    if ($h('btnHomeHub')) $h('btnHomeHub').onclick = () => openHomeHub();
    if ($h('btnQuickSearch')) $h('btnQuickSearch').onclick = () => openQuickSearch();
    if ($h('btnEmptyOpenHub')) $h('btnEmptyOpenHub').onclick = () => openHomeHub();

    document.querySelectorAll('.empty-hub-btn[data-hubcat]').forEach(btn => {
      btn.onclick = () => openHomeHub(btn.dataset.hubcat);
    });

    // 全域 Ctrl+K / Cmd+K 快速口語搜功能 ＋ Esc 關閉聚光燈導覽／Home Hub／引導卡
    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if ($h('qsDlg') && !$h('qsDlg').hidden) closeQuickSearch();
        else openQuickSearch();
        return;
      }
      if (e.key === 'Escape') {
        if (activeTour) { e.preventDefault(); e.stopPropagation(); finishTour(true); return; }
        if ($h('noScoreDlg') && !$h('noScoreDlg').hidden) { e.preventDefault(); pendingFeatureAfterScore = null; closeNoScoreDialog(); return; }
        if ($h('hubDlg') && !$h('hubDlg').hidden) { e.preventDefault(); closeHomeHub(); return; }
      }
    }, true);

    // 攔截需要樂譜嘅頂部按鈕：未載入樂譜時改彈「友善無死胡同引導卡」，而非冷冰冰 alert！
    const guardMap = {
      btnPractice: 'practice_main',
      btnTheoryXrayLearn: 'theory_xray',
      btnTheoryXrayCreate: 'theory_xray',
      btnLyricStudio: 'lyric_0243',
      btnDemoMixer: 'demo_mixer',
      btnAnnotate: 'pencil_annot',
      btnStandMode: 'stand_mode',
      btnCoach: 'ai_coach',
      btnAssess: 'assess_exam',
      btnReport: 'report_view',
      btnFollower: 'auto_follow',
      btnGame: 'game_mode',
      btnEdit: 'edit_score',
      btnChord: 'chord_harmonize',
      btnMasterclass: 'masterclass_align',
      btnPolish: 'ai_polish',
      btnParts: 'parts_mgr',
      btnFillAllFingers: 'fill_fingers',
      btnEditFingers: 'edit_score',
      btnJianpu: 'jianpu_align',
      btnArr: 'auto_arrange',
      btnMvStudio: 'mv_studio'
    };
    Object.entries(guardMap).forEach(([btnId, featId]) => {
      const el = $h(btnId);
      const feat = FEATURES.find(f => f.id === featId);
      if (!el || !feat) return;
      el.addEventListener('click', ev => {
        if (!hasLoadedScore()) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          openNoScoreDialog(feat, false);
        } else if (feat.tourId) {
          setTimeout(() => maybeAutoTour(feat.tourId), 320);
        }
      }, true); // capture phase!
    });

    // 定期或 DOM 出現新工作區時注入「🧭 呢頁點用？」重播掣
    const mo = new MutationObserver(() => injectTourReplayBadges());
    mo.observe(document.body, { childList: true, subtree: false });
    injectTourReplayBadges();
  }

  function onScoreLoaded() {
    resumePendingFeatureIfAny();
    injectTourReplayBadges();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindTriggersAndHooks);
  else bindTriggersAndHooks();

  return {
    openHomeHub,
    closeHomeHub,
    openQuickSearch,
    closeQuickSearch,
    startTour,
    finishTour,
    onScoreLoaded,
    _test: {
      CATEGORIES,
      FEATURES,
      TOURS,
      searchFeaturesLogic,
      computeSpotlightCardPos
    }
  };
})();
