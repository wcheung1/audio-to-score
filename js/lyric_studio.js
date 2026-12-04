/* ==================== v59 廣東歌 0243 協音引擎 ＋ 專業填詞工作台 (js/lyric_studio.js) ====================
   獨立模組，100% 離線免費核心 ＋ 可選 DeepSeek V4.1 Flash (deepseek-flash) 協音填詞助手：
   1. 旋律自動轉廣東話 0243 聲調碼（Viterbi DP 樂句級映射）＋ 音高走向（↗/→/↘）＋ 國語四聲建議 ＋ 氣口停頓（V）
   2. 內建 ~1992 常用粵語流行填詞漢字 0243＋韻母字典與 298 組 2 字詩意詞庫：
      - 實時綠／黃／紅燈「拗音／倒字」檢測與原因解釋
      - 每句句尾押韻自動分組彩色高亮
      - 點選任何一格即時顯示同 0243 聲調碼＋同韻母離線替代字詞快選
   3. 可選 DeepSeek AI 協音填詞／換詞（API Key 只存本機 localStorage 並可一鍵清除，絕不寫死喺程式碼）
   4. 與主五線譜、簡譜及 MusicXML / PDF（n.ly[0..3]）100% 雙向無損同步
   ======================================================================================================== */
window.LyricStudio = (() => {
  const $l = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;

  const AI_STORE_KEY = 'os.lyricStudio.ai';
  const DEFAULT_AI_BASE = 'https://api.deepseek.com/chat/completions';
  const DEFAULT_AI_MODEL = 'deepseek-flash';

  const CODE_ORDER = ['0', '2', '4', '3'];
  const CODE_TO_RANK = { '0': 0, '2': 1, '4': 2, '3': 3 };
  const CODE_DESC = {
    '0': '0 低降（第4聲・如零／人／情）',
    '2': '2 低平／低升（第5–6聲・如二／夢／你）',
    '4': '4 中平／高升（第2–3聲・如四／愛／海）',
    '3': '3 高平（第1聲・如三／心／星）'
  };

  const RHYME_GROUP_MAP = {
    aa:'aa', a:'aa', e:'e', o:'o', i:'i', ei:'i', yu:'yu', u:'u',
    oi:'oi', aai:'aai', ai:'ai', ui:'ui', eoi:'eoi', ou:'ou', au:'au', aau:'aau', iu:'iu', eu:'iu',
    an:'an', eon:'an', aan:'aan', in:'in', un:'un', on:'on', yun:'yun',
    am:'am', aam:'aam', im:'im', m:'am', ng:'ng',
    ing:'ing', eng:'ing', ong:'ong', oeng:'oeng', oe:'oeng', ung:'ung', ang:'ang', aang:'ang',
    at:'at', eot:'at', aat:'aat', it:'it', ut:'ut', ot:'ot', yut:'yut',
    ap:'ap', aap:'aap', ip:'ip', ik:'ik', ek:'ik', ok:'ok', oek:'oek', uk:'uk', ak:'ak', aak:'ak'
  };
  const RHYME_LABEL = {
    aa:'aa 花韻', e:'e 夜韻', o:'o 歌韻', i:'i 詩韻', yu:'yu 雨韻', u:'u 湖韻',
    oi:'oi 愛韻', aai:'aai 界韻', ai:'ai 世韻', ui:'ui 回韻', eoi:'eoi 淚韻',
    ou:'ou 高韻', au:'au 秋韻', aau:'aau 交韻', iu:'iu 遙韻',
    an:'an 真韻', aan:'aan 山韻', in:'in 天韻', un:'un 門韻', on:'on 岸韻', yun:'yun 緣韻',
    am:'am 心韻', aam:'aam 三韻', im:'im 甜韻', ing:'ing 星韻', ong:'ong 光韻', oeng:'oeng 香韻',
    ung:'ung 風韻', ang:'ang 生韻', ng:'ng 午韻',
    at:'at 一韻(入)', aat:'aat 發韻(入)', it:'it 別韻(入)', ut:'ut 活韻(入)', ot:'ot 渴韻(入)', yut:'yut 月韻(入)',
    ap:'ap 濕韻(入)', aap:'aap 答韻(入)', ip:'ip 葉韻(入)',
    ik:'ik 色韻(入)', ok:'ok 落韻(入)', oek:'oek 著韻(入)', uk:'uk 哭韻(入)', ak:'ak 黑韻(入)'
  };
  const RHYME_COLORS = [
    ['rgba(16,185,129,.22)', '#6ee7b7'],
    ['rgba(56,189,248,.22)', '#7dd3fc'],
    ['rgba(244,114,182,.22)', '#f9a8d4'],
    ['rgba(251,191,36,.22)', '#fde68a'],
    ['rgba(167,139,250,.22)', '#c4b5fd'],
    ['rgba(251,146,60,.22)', '#fdba74'],
    ['rgba(45,212,191,.22)', '#99f6e4'],
    ['rgba(248,113,113,.22)', '#fca5a5']
  ];

  // 壓縮精選粵語流行填詞字典（100% 離線）
  const RAW_DICT_STR = "花faa1 家gaa1 他taa1 她taa1 沙saa1 差caa1 加gaa1 嘉gaa1 誇kwaa1 媽maa1 爸baa1 疤baa1 巴baa1 瓜gwaa1 鴉aa1 丫aa1 茶caa4 霞haa4 華waa4 拿naa4 麻maa4 牙ngaa4 芽ngaa4 查caa4 爬paa4 琶baa4 瑕haa4 斜ce4 假gaa2 把baa2 打daa2 灑saa2 耍saa2 啞aa2 寡gwaa2 馬maa5 雅ngaa5 瓦ngaa5 怕paa3 化faa3 掛gwaa3 嫁gaa3 架gaa3 價gaa3 跨kwaa3 炸zaa3 詐zaa3 亞aa3 霸baa3 夏haa6 下haa6 話waa6 畫waa6 那naa5 罷baa6 些se1 車ce1 遮ze1 奢ce1 爹de1 蛇se4 邪ce4 爺je4 寫se2 捨se2 者ze2 姐ze2 且ce2 扯ce2 野je5 惹je5 也jaa5 借ze3 卸se3 瀉se3 蔗ze3 夜je6 謝ze6 射se6 社se6 歌go1 哥go1 多do1 波bo1 初co1 拖to1 科fo1 窩wo1 坡po1 梳so1 疏so1 蔬so1 蹉co1 苛ho1 河ho4 何ho4 荷ho4 和wo4 禾wo4 羅lo4 魔mo4 磨mo4 婆po4 鵝ngo4 蛾ngo4 哦ngo4 駝to4 陀to4 傻so4 可ho2 火fo2 果gwo2 鎖so2 所so2 左zo2 躲do2 朵do2 妥to2 夥fo2 楚co2 阻zo2 頗po2 我ngo5 坐co5 裸lo5 禍wo6 過gwo3 錯co3 破po3 課fo3 貨fo3 個go3 播bo3 賀ho6 座zo6 助zo6 墮do6 惰do6 餓ngo6 臥ngo6 大daai6 詩si1 思si1 絲si1 私si1 師si1 知zi1 之zi1 枝zi1 脂zi1 支zi1 痴ci1 癡ci1 依ji1 衣ji1 醫ji1 伊ji1 悲bei1 飛fei1 非fei1 微mei4 希hei1 稀hei1 欺hei1 機gei1 基gei1 肌gei1 期kei4 姿zi1 資zi1 滋zi1 時si4 詞ci4 辭ci4 慈ci4 遲ci4 池ci4 持ci4 馳ci4 兒ji4 而ji4 疑ji4 移ji4 遺wai4 宜ji4 儀ji4 眉mei4 皮pei4 疲pei4 奇kei4 祈kei4 棋kei4 旗kei4 離lei4 璃lei4 黎lai4 只zi2 止zi2 紙zi2 指zi2 紫zi2 子zi2 仔zai2 死sei2 始ci2 此ci2 史si2 使sai2 矢ci2 喜hei2 起hei2 己gei2 幾gei2 紀gei2 比bei2 彼bei2 你nei5 美mei5 尾mei5 未mei6 味mei6 里lei5 理lei5 李lei5 履lei5 似ci5 市si5 耳ji5 以ji5 已ji5 倚ji2 椅ji2 意ji3 志zi3 至zi3 致zi3 置zi3 試si3 四sei3 次ci3 刺ci3 賜ci3 記gei3 寄gei3 既gei3 氣hei3 棄hei3 戲hei3 秘bei3 臂bei3 避bei6 備bei6 被bei6 是si6 事si6 字zi6 自zi6 地dei6 二ji6 易ji6 異ji6 義ji6 議ji5 治zi6 示si6 視si6 誓sai6 利lei6 淚leoi6 累leoi6 書syu1 舒syu1 輸syu1 虛heoi1 居geoi1 豬zyu1 珠zyu1 朱zyu1 於jyu1 區keoi1 驅keoi1 須seoi1 需seoi1 吹ceoi1 追zeoi1 推teoi1 如jyu4 餘jyu4 魚jyu4 愚jyu4 娛jyu4 途tou4 除ceoi4 徐ceoi4 隨ceoi4 誰seoi4 垂seoi4 渠keoi4 主zyu2 煮zyu2 處cyu3 暑syu2 鼠syu2 許heoi2 舉geoi2 取ceoi2 水seoi2 嘴zeoi2 旅leoi5 侶leoi5 女neoi5 語jyu5 雨jyu5 羽jyu5 宇jyu5 與jyu5 予jyu5 乳jyu5 聚zeoi6 序zeoi6 緒seoi5 去heoi3 句geoi3 據geoi3 著zoek6 注zyu3 駐zyu3 鑄zyu3 醉zeoi3 最zeoi3 碎seoi3 歲seoi3 稅seoi3 退teoi3 趣ceoi3 脆ceoi3 遇jyu6 寓jyu6 預jyu6 癒jyu6 樹syu6 住zyu6 柱cyu5 類leoi6 罪zeoi6 睡seoi6 瑞seoi6 懼geoi6 具geoi6 巨geoi6 距keoi5 夫fu1 膚fu1 呼fu1 枯fu1 孤gu1 姑gu1 估gu2 烏wu1 污wu1 乎fu4 湖wu4 胡wu4 壺wu4 弧wu4 狐wu4 無mou4 扶fu4 符fu4 浮fau4 塗tou4 苦fu2 虎fu2 古gu2 鼓gu2 股gu2 故gu3 固gu3 顧gu3 富fu3 副fu3 付fu6 負fu6 父fu6 附fu6 婦fu5 舞mou5 武mou5 午ng5 五ng5 護wu6 互wu6 戶wu6 霧mou6 暮mou6 慕mou6 墓mou6 務mou6 開hoi1 哀oi1 埃oi1 該goi1 胎toi1 猜caai1 災zoi1 栽zoi1 腮soi1 來loi4 台toi4 檯toi4 苔toi4 才coi4 材coi4 財coi4 裁coi4 孩haai4 呆ngoi4 海hoi2 改goi2 彩coi2 採coi2 踩caai2 宰zoi2 載zoi3 凱hoi2 鎧hoi2 矮ai2 愛oi3 蓋goi3 概koi3 慨koi3 再zoi3 賽coi3 菜coi3 曬saai3 在zoi6 待doi6 代doi6 袋doi6 內noi6 耐noi6 奈noi6 外ngoi6 害hoi6 礙ngoi6 街gaai1 佳gaai1 階gaai1 皆gaai1 乖gwaai1 歪waai1 齋zaai1 懷waai4 埋maai4 排paai4 牌paai4 鞋haai4 涯ngaai4 捱ngaai4 柴caai4 解gaai2 擺baai2 拐gwaai2 買maai5 奶naai5 界gaai3 介gaai3 戒gaai3 怪gwaai3 快faai3 塊faai3 帶daai3 戴daai3 太taai3 態taai3 派paai3 債zaai3 嘆taan3 壞waai6 賣maai6 邁maai6 賴laai6 敗baai6 拜baai3 西sai1 低dai1 妻cai1 淒cai1 棲cai1 溪kai1 雞gai1 梯tai1 批pai1 威wai1 揮fai1 輝fai1 歸gwai1 規kwai1 虧kwai1 擠zai1 危ngai4 迷mai4 泥nai4 齊cai4 圍wai4 違wai4 維wai4 為wai6 葵kwai4 攜kwai4 提tai4 題tai4 啼tai4 霓ngai4 謎mai4 底dai2 抵dai2 睇tai2 體tai2 洗sai2 啟kai2 毀wai2 鬼gwai2 軌gwai2 詭gwai2 米mai5 禮lai5 蟻ngai5 偉wai5 緯wai5 萎wai2 細sai3 世sai3 勢sai3 替tai3 計gai3 繼gai3 季gwai3 貴gwai3 桂gwai3 制zai3 際zai3 祭zai3 砌cai3 契kai3 費fai3 廢fai3 肺fai3 閉bai3 蔽bai3 慰wai3 畏wai3 餵wai3 帝dai3 諦dai3 第dai6 弟dai6 遞dai6 麗lai6 例lai6 勵lai6 厲lai6 位wai6 衛wai6 胃wai6 惠wai6 慧wai6 逝sai6 滯zai6 幣bai6 弊bai6 愧kwai3 偽ngai6 藝ngai6 系hai6 係hai6 灰fui1 杯bui1 催ceoi1 魁fui1 恢fui1 煨wui1 回wui4 徊wui4 陪pui4 培pui4 賠pui4 梅mui4 媒mui4 煤mui4 枚mui4 悔fui3 賄fui2 每mui5 滿mun5 配pui3 佩pui3 背bui3 輩bui3 貝bui3 半bun3 會wui5 繪kui2 晦fui3 匯wui6 妹mui6 昧mui6 倍pui5 高gou1 糕gou1 刀dou1 都dou1 騷sou1 蘇sou1 粗cou1 操cou1 遭zou1 租zou1 鋪pou1 褒bou1 滔tou1 濤tou4 勞lou4 牢lou4 毛mou4 逃tou4 桃tou4 陶tou4 徒tou4 圖tou4 豪hou4 毫hou4 袍pou4 曹cou4 槽cou4 好hou2 早zou2 倒dou2 島dou2 禱tou2 討tou2 土tou2 草cou2 掃sou2 數sou2 補bou2 保bou2 寶bou2 普pou2 譜pou2 稿gou2 賭dou2 老lou5 腦nou5 惱nou5 抱pou5 道dou6 到dou3 報bou3 布bou3 訴sou3 素sou3 套tou3 吐tou3 告gou3 奧ou3 澳ou3 懊ou3 燥cou3 躁cou3 醋cou3 耗hou3 靠kaau3 路lou6 露lou6 度dou6 渡dou6 導dou6 步bou6 部bou6 做zou6 造zou6 帽mou6 冒mou6 傲ngou6 號hou6 浩hou6 暴bou6 秋cau1 抽cau1 收sau1 修sau1 羞sau1 休jau1 憂jau1 優jau1 幽jau1 丘jau1 偷tau1 週zau1 洲zau1 舟zau1 溝kau1 勾ngau1 兜dau1 流lau4 留lau4 樓lau4 頭tau4 投tau4 愁sau4 酬cau4 仇sau4 籌cau4 求kau4 球kau4 由jau4 游jau4 遊jau4 油jau4 柔jau4 郵jau4 牛ngau4 謀mau4 眸mau4 手sau2 守sau2 首sau2 走zau2 酒zau2 久gau2 九gau2 狗gau2 口hau2 否fau2 丑cau2 醜cau2 斗dau2 抖dau2 朽jau2 有jau5 友jau5 偶ngau5 柳lau5 紐nau5 厚hau5 後hau6 夠gau3 構gau3 救gau3 究gau3 透tau3 秀sau3 繡sau3 瘦sau3 獸sau3 臭cau3 奏zau3 鬥dau3 扣kau3 幼jau3 就zau6 舊gau6 受sau6 壽sau6 售sau6 候hau6 又jau6 右jau6 誘jau5 漏lau6 陋lau6 豆dau6 逗dau6 謬mau6 袖zau6 交gaau1 郊gaau1 膠gaau1 包baau1 胞baau1 拋paau1 抄caau1 敲haau1 凹aau1 巢caau4 嘲zaau1 茅maau4 貓maau1 撓naau4 淆ngaau4 巧haau2 考haau2 炒caau2 吵caau2 找zaau2 爪zaau2 飽baau2 跑paau2 搞gaau2 攪gaau2 咬ngaau5 卯maau5 教gaau3 較gaau3 覺gok3 孝haau3 炮paau3 泡paau3 豹paau3 罩zaau3 拗aau3 效haau6 校haau6 貌maau6 鬧naau6 爆baau3 掉diu6 消siu1 宵siu1 銷siu1 蕭siu1 燒siu1 飄piu1 漂piu1 標biu1 焦ziu1 招ziu1 朝ziu1 超ciu1 腰jiu1 邀jiu1 妖jiu1 囂hiu1 挑tiu1 驕giu1 嬌giu1 遙jiu4 搖jiu4 謠jiu4 潮ciu4 條tiu4 調diu6 橋kiu4 喬kiu4 苗miu4 描miu4 聊liu4 遼liu4 饒jiu4 小siu2 少siu2 曉hiu2 表biu2 鳥niu5 秒miu5 渺miu5 了liu5 擾jiu2 笑siu3 照ziu3 叫giu3 跳tiu3 票piu3 要jiu3 俏ciu3 肖ciu3 釣diu3 吊diu3 竅kiu3 耀jiu6 曜jiu6 妙miu6 廟miu6 料liu6 療liu4 兆siu6 召ziu6 真zan1 珍zan1 新san1 身san1 伸san1 親can1 分fan1 紛fan1 婚fan1 昏fan1 根gan1 跟gan1 斤gan1 巾gan1 因jan1 恩jan1 欣jan1 軍gwan1 君gwan1 均gwan1 春ceon1 賓ban1 奔ban1 津zeon1 吞tan1 瘟wan1 溫wan1 昆kwan1 坤kwan1 人jan4 仁jan4 神san4 晨san4 辰san4 塵can4 陳can4 臣san4 雲wan4 魂wan4 群kwan4 裙kwan4 文man4 紋man4 聞man4 民man4 貧pan4 頻pan4 銀ngan4 痕han4 純seon4 唇seon4 巡ceon4 旬ceon4 秦ceon4 勤kan4 芹kan4 盆pun4 緊gan2 肯hang2 懇han2 很han2 品ban2 本bun2 滾gwan2 粉fan2 準zeon2 准zeon2 診can2 枕zam2 忍jan5 引jan5 隱jan2 敏man5 近gan6 允wan5 盡zeon6 盾teon5 印jan3 信seon3 訊seon3 迅seon3 進zeon3 晉zeon3 鎮zan3 震zan3 振zan3 襯can3 趁can3 訓fan3 困kwan3 奮fan5 寸cyun3 瞬seon3 認jing6 陣zan6 運wan6 韻wan6 暈wan4 問man6 恨han6 混wan6 慎san6 順seon6 潤jeon6 份fan6 笨ban6 山saan1 間gaan1 關gwaan1 彎waan1 灣waan1 單daan1 丹daan1 翻faan1 返faan1 班baan1 斑baan1 攀paan1 餐caan1 刪saan1 栓saan1 艱gaan1 奸gaan1 慳haan1 難naan4 還waan4 環waan4 殘caan4 彈taan4 壇taan4 煩faan4 凡faan4 繁faan4 帆faan4 顏ngaan4 閒haan4 欄laan4 蘭laan4 攔laan4 蠻maan4 簡gaan2 揀gaan2 反faan2 板baan2 版baan2 產caan2 剷caan2 坦taan2 盞zaan2 斬zaam2 眼ngaan5 晚maan5 懶laan5 散saan3 燦caan3 盼paan3 炭taan3 讚zaan3 慣gwaan3 幻waan6 患waan6 綻zaan6 泛faan3 販faan3 慢maan6 萬maan6 漫maan6 但daan6 蛋daan6 誕daan3 飯faan6 犯faan6 範faan6 辦baan6 扮baan6 限haan6 站zaam6 雁ngaan6 天tin1 先sin1 鮮sin1 仙sin1 邊bin1 編bin1 鞭bin1 千cin1 遷cin1 牽hin1 煙jin1 肩gin1 堅gin1 偏pin1 篇pin1 顛din1 巔din1 煎zin1 尖zim1 宣syun1 軒hin1 年nin4 前cin4 連lin4 蓮lin4 憐lin4 眠min4 綿min4 弦jin4 賢jin4 然jin4 燃jin4 延jin4 田tin4 填tin4 甜tim4 錢cin4 纏cin4 全cyun4 傳cyun4 船syun4 懸jyun4 緣jyun4 原jyun4 源jyun4 圓jyun4 完jyun4 園jyun4 權kyun4 拳kyun4 泉cyun4 點dim2 典din2 展zin2 剪zin2 淺cin2 顯hin2 險him2 檢gim2 臉lim5 演jin2 遠jyun5 暖nyun5 軟jyun5 短dyun2 轉zyun2 選syun2 捲gyun2 犬hyun2 免min5 勉min5 染jim5 見gin3 建gin3 健gin6 片pin3 騙pin3 變bin3 遍bin3 線sin3 箭zin3 戰zin3 厭jim3 欠him3 獻hin3 憲hin3 勸hyun3 券gyun3 戀lyun2 算syun3 斷dyun6 串cyun3 面min6 電din6 殿din6 現jin6 練lin6 煉lin6 便bin6 辨bin6 辯bin6 善sin6 羨sin6 賤zin6 漸zim6 念nim6 願jyun6 院jyun6 亂lyun6 段dyun6 倦gyun6 縣jyun6 心sam1 深sam1 今gam1 金gam1 音jam1 陰jam1 侵cam1 針zam1 斟zam1 森sam1 甘gam1 柑gam1 三saam1 衫saam1 參caam1 貪taam1 擔daam1 堪ham1 添tim1 謙him1 簽cim1 尋cam4 沉cam4 淋lam4 林lam4 臨lam4 琴kam4 禽kam4 擒kam4 吟jam4 藍laam4 男naam4 南naam4 談taam4 潭taam4 譚taam4 含ham4 函ham4 涵ham4 鹹haam4 銜haam4 潛cim4 鹽jim4 嚴jim4 嫌jim4 飲jam2 感gam2 敢gam2 減gaam2 審sam2 凜lam5 怎zam2 慘caam2 閃sim2 淡daam6 暗am3 禁gam3 浸zam3 滲sam3 探taam3 喊haam3 鑑gaam3 監gaam1 店dim3 佔zim3 劍gim3 甚sam6 任jam6 暫zaam6 憾ham6 陷haam6 艦laam6 驗jim6 艷jim6 星sing1 聲sing1 升sing1 青cing1 清cing1 輕hing1 傾king1 稱cing1 兄hing1 冰bing1 兵bing1 丁ding1 叮ding1 經ging1 驚ging1 京ging1 精zing1 晶zing1 晴cing4 聽ting1 廳ting1 英jing1 櫻jing1 應jing1 嬰jing1 征zing1 蒸zing1 貞zing1 興hing3 馨hing1 情cing4 城sing4 成sing4 誠sing4 承sing4 程cing4 呈cing4 名ming4 明ming4 鳴ming4 冥ming4 停ting4 庭ting4 廷ting4 靈ling4 零ling4 齡ling4 凌ling4 聆ling4 寧ning4 平ping4 評ping4 瓶ping4 憑pang4 迎jing4 盈jing4 形jing4 型jing4 刑jing4 凝jing4 仍jing4 繩sing4 影jing2 景ging2 警ging2 境ging2 醒sing2 請cing2 頂ding2 整zing2 井zeng2 餅beng2 領ling5 嶺ling5 永wing5 泳wing6 靜zing6 淨zing6 性sing3 聖sing3 勝sing3 姓sing3 正zing3 證zing3 政zing3 敬ging3 鏡geng3 徑ging3 映jing2 慶hing3 拼ping3 聘ping3 命ming6 定ding6 盛sing6 剩sing6 並bing6 病beng6 令ling6 另ling6 竟ging2 勁ging6 競ging6 鄭zeng6 光gwong1 方fong1 荒fong1 慌fong1 窗coeng1 江gong1 剛gong1 鋼gong1 崗gong1 康hong1 糠hong1 蒼cong1 倉cong1 滄cong1 湯tong1 當dong1 幫bong1 邦bong1 裝zong1 妝zong1 莊zong1 桑song1 喪song3 忘mong4 忙mong4 茫mong4 亡mong4 盲maang4 王wong4 黃wong4 皇wong4 狂kwong4 房fong4 防fong4 旁pong4 龐pong4 堂tong4 唐tong4 糖tong4 藏cong4 床cong4 航hong4 行hang4 狼long4 廊long4 郎long4 降gong3 講gong2 港gong2 廣gwong2 綁bong2 榜bong2 擋dong2 黨dong2 躺tong2 訪fong2 仿fong2 紡fong2 爽song2 往wong5 網mong5 朗long5 莽mong5 放fong3 抗kong3 況fong3 曠kwong3 礦kwong3 燙tong3 檔dong3 創cong3 葬zong3 壯zong3 望mong6 浪long6 撞zong6 狀zong6 巷hong6 傍bong6 臟zong6 蕩dong6 旺wong6 香hoeng1 鄉hoeng1 傷soeng1 商soeng1 雙soeng1 霜soeng1 相soeng1 箱soeng1 湘soeng1 槍coeng1 張zoeng1 章zoeng1 彰zoeng1 央joeng1 秧joeng1 疆goeng1 薑goeng1 腔hong1 長coeng4 場coeng4 腸coeng4 常soeng4 嘗soeng4 償soeng4 牆coeng4 強koeng4 祥coeng4 詳coeng4 翔coeng4 陽joeng4 洋joeng4 羊joeng4 揚joeng4 楊joeng4 涼loeng4 良loeng4 梁loeng4 糧loeng4 娘noeng4 想soeng2 賞soeng2 掌zoeng2 響hoeng2 享hoeng2 搶coeng2 獎zoeng2 蔣zoeng2 兩loeng5 養joeng5 仰joeng5 氧joeng5 向hoeng3 唱coeng3 暢coeng3 帳zoeng3 脹zoeng3 障zoeng3 醬zoeng3 像zoeng6 象zoeng6 上soeng6 尚soeng6 亮loeng6 量loeng6 諒loeng6 樣joeng6 讓joeng6 丈zoeng6 仗zoeng6 釀joeng6 風fung1 楓fung1 封fung1 峰fung1 瘋fung1 豐fung1 空hung1 中zung1 終zung1 鐘zung1 忠zung1 衷zung1 東dung1 冬dung1 通tung1 衝cung3 充cung1 聰cung1 蔥cung1 鬆sung1 胸hung1 兇hung1 工gung1 功gung1 攻gung1 宮gung1 弓gung1 公gung1 翁jung1 擁jung2 宗zung1 蹤zung1 棕zung1 同tung4 童tung4 銅tung4 瞳tung4 紅hung4 虹hung4 鴻hung4 雄hung4 熊hung4 從cung4 重cung4 蟲cung4 崇sung4 濃nung4 農nung4 容jung4 融jung4 溶jung4 榕jung4 龍lung4 籠lung4 隆lung4 窮kung4 逢fung4 縫fung6 蒙mung4 矇mung4 懂dung2 總zung2 種zung2 腫zung2 恐hung2 孔hung2 統tung2 桶tung2 寵cung2 湧jung2 勇jung5 攏lung5 痛tung3 凍dung3 送sung3 控hung3 縱zung3 眾zung3 銃cung3 碰pung3 貢gung3 弄lung6 夢mung6 動dung6 洞dung6 共gung6 用jung6 頌zung6 誦zung6 鳳fung6 奉fung6 仲zung6 生sang1 燈dang1 登dang1 增zang1 憎zang1 爭zang1 睜zang1 崩bang1 繃bang1 烹paang1 撐caang1 更gang3 耕gang1 坑haang1 僧zang1 轟gwang1 能nang4 曾cang4 層cang4 朋pang4 棚paang4 恆hang4 衡hang4 藤tang4 騰tang4 疼tang4 盟mang4 萌mang4 彭paang4 等dang2 省saang2 梗gang2 冷laang5 猛maang5 凳dang3 贈zang6 硬ngaang6 幸hang6 杏hang6 孟maang6 鄧dang6 般bun1 搬bun1 歡fun1 寬fun1 官gun1 觀gun1 冠gun3 端dyun1 酸syun1 孫syun1 尊zyun1 村cyun1 穿cyun1 川cyun1 圈hyun1 喧hyun1 冤jyun1 淵jyun1 門mun4 瞞mun4 盤pun4 團tyun4 存cyun4 玄jyun4 援jyun4 管gun2 館gun2 款fun2 碗wun2 伴bun6 損syun2 緩wun6 判pun3 喚wun6 換wun6 貫gun3 灌gun3 罐gun3 眷gyun3 怨jyun3 叛bun6 悶mun6 玩wun6 篆syun6 一jat1 失sat1 哭huk1 黑haak1 色sik1 識sik1 息sik1 惜sik1 昔sik1 熄sik1 刻hak1 得dak1 德dak1 北bak1 不bat1 筆bat1 畢bat1 必bit1 逼bik1 壁bik1 激gik1 擊gik1 極gik6 急gap1 吸kap1 泣jap1 濕sap1 執zap1 七cat1 出ceot1 屈wat1 忽fat1 骨gwat1 屋uk1 曲kuk1 束cuk1 觸zuk1 祝zuk1 築zuk1 福fuk1 幅fuk1 覆fuk1 縮suk1 宿suk1 叔suk1 竹zuk1 足zuk1 速cuk1 續zuk6 綠luk6 獨duk6 讀duk6 局guk6 熟suk6 屬suk6 木muk6 目muk6 浴juk6 玉juk6 欲juk6 肉juk6 逐zuk6 濁zuk6 說syut3 雪syut3 缺kyut3 決kyut3 血hyut3 角gok3 各gok3 確kok3 殼hok3 託tok3 拓tok3 索sok3 節zit3 折zit3 哲zit3 切cai3 撤cit3 設cit3 鐵tit3 貼tip3 客haak3 拍paak3 百baak3 柏baak3 拆caak3 策caak3 冊caak3 發faat3 法faat3 察caat3 擦caat3 殺saat3 剎saat3 八baat3 塔taap3 踏daap6 答daap3 搭daap3 壓aat3 接zip3 頁jip6 葉jip6 業jip6 蝶dip6 疊dip6 俠hap6 狹haap6 合hap6 盒hap6 十sap6 拾sap6 習zaap6 集zaap6 入jap6 立lap6 粒lap1 月jyut6 越jyut6 悅jyut6 閱jyut6 日jat6 逸jat6 落lok6 樂lok6 諾nok6 薄bok6 泊bok6 學hok6 幕mok6 漠mok6 寞mok6 寂zik6 夕zik6 席zik6 籍zik6 直zik6 值zik6 植zik6 食sik6 蝕sik6 力lik6 歷lik6 別bit6 絕zyut6 滅mit6 熱jit6 裂lit6 烈lit6 列lit6 潔git3 結git3 傑git6 活wut6 末mut6 沒mut6 奪dyut6 達daat6 白baak6 帛baak6 實sat6 密mat6 蜜mat6 物mat6 勿mat6 佛fat6 罰fat6 核wat6 突dat6 述seot6 術seot6 律leot6 率leot6 的dik1 着zoek6 呢ne1 吧baa6 嗎maa3 啊aa3 呀aa3 啦laa1 囉lo1 嘛maa3 呵ho1 唏hei1 唉aai1 喂wai3 唔m4 冇mou5 咗zo2 喺hai2 嘅ge3 啲di1 咁gam3 乜mat1 咩me1 嚟lai4 搵wan2 俾bei2 畀bei2 亦jik6 卻koek3 若joek6 倘tong2 雖seoi1 或waak6 及kap6 將zoeng1 給kap1 某mau5 哪naa5 這ze2 吻man5 憶jik1 看hon3 摸mo2 寒hon4 雷leoi4 岸ngon6 谷guk1 惡ok3 辣laat6 宙zau6 傘saan3 鈴ling4 髮faat3 腳goek3 劫gip3 石sek6 翼jik6 匙si4 芒mong4 默mak6 爛laan6 惘mong5 徬pong4 徨wong4 掙zang1 扎zaat3 徘pui4 猶jau4 豫jyu6 釋sik1 恕syu3 跌dit3 凋diu1 顫zin3 握aak1 挽waan5 織zik1 迴wui4 盪dong6 嘩waa1 特dak6 複fuk1 雜zaap6 弱joek6 澀sap3 澈cit3 模mou4 糊wu4 爍soek3 璀ceoi2 璨caan3 瀚hon6 粹seoi3 摯zi3 赤cek3 悉sik1 陌mak6 彷fong2 彿fat1 宛jyun2 逞cing2 協hip3 拒keoi5 對deoi3 甦sou1 隊deoi6 裡leoi5 裏leoi5 佢keoi5 慮leoi6 麼mo1 們mun4 昨zok6 其kei4 劃waak6 悄ciu2 駛sai2 咖gaa3 啡fe1 滴dik6 眶kwaang1 旋syun4 灘taan1 案on3 擇zaak6 蹟zik1 跡zik1 岔caa3 格gaak3 劇kek6 銘ming4 緬min5 安on1 醺fan1 溺nik6 淪leon4 脫tyut3 約joek3 億jik1 六luk6 隻zek3 棵po1";
  const POETIC_2_STR = "一世 一切 一生 世界 主角 也許 交錯 人生 人間 今天 仍然 仰望 低語 依然 依稀 依舊 依賴 信任 倒影 假裝 停格 停留 停靠 傾聽 傾訴 共鳴 其實 再次 再見 冰冷 冷漠 凋零 凝望 凝結 出發 分手 初夏 別人 別離 到底 刻畫 勇敢 勇氣 午夜 原來 可惜 告別 呼吸 呼喊 命運 喧嘩 回憶 回眸 回音 回頭 因為 堅強 夕陽 夜空 夢中 夢裡 大家 大雨 奇蹟 奏響 奔跑 如今 如果 妥協 孤單 孤島 孤獨 守望 守護 安慰 家園 寂寞 寒冬 對白 尾聲 已經 平凡 平行 幸福 序幕 彷彿 彼岸 從此 微光 微笑 微醺 微雨 微風 心事 心動 心底 心痛 心碎 心聲 心跳 心頭 忘掉 快樂 悲傷 情深 情節 愛海 懷緬 或許 所以 所有 承擔 抗拒 抵達 拼圖 挽留 接受 描繪 擁抱 擦肩 擦過 放手 故事 散場 散步 方向 旅途 旋律 早安 明天 星光 星河 星空 春日 昨日 時光 時間 晚安 晚霞 晚風 暖陽 暗淡 曾經 月光 月色 未來 枯萎 模糊 此刻 歲月 歸來 每天 永遠 沉溺 沉默 沒有 治癒 流星 流浪 流淚 浩瀚 浪漫 浪花 浮現 海岸 海浪 消失 淚光 深刻 深夜 深愛 深秋 清晨 清澈 渺小 溫暖 溫柔 溶化 漂泊 漫步 漫長 無盡 煙花 熄滅 熟悉 燃燒 燈塔 爬起 片刻 特別 牽手 狂熱 獨白 珍惜 璀璨 甜蜜 生命 甦醒 留白 疏離 痛苦 盛開 目光 目送 直到 相伴 相守 相愛 相擁 真摯 眷戀 眼前 眼神 瞬間 短暫 碎片 秘密 究竟 空氣 空間 穿越 答案 節奏 簡單 純粹 細雨 細雪 終於 終點 結局 綻放 緊握 線索 編織 繁華 翻湧 聆聽 背影 脆弱 自己 自由 花海 苦澀 荒涼 萬千 落幕 親吻 親密 記起 謝謝 譜寫 赤誠 起點 跌倒 跨越 跳動 身影 身邊 軌跡 轉身 迴盪 退散 逃避 透明 逞強 遠去 遠方 選擇 遺忘 遺憾 釋放 重播 重生 重聚 重逢 重遇 銘記 錯過 長夜 閃爍 陌生 陶醉 雖然 難道 霜降 青春 靠近 面對 顫抖 風雨 飄蕩 飛翔 飛舞 餘溫 鬆開 黃昏 黎明 黑夜";

  // v69 廣東歌常用多音字（破音字）多讀音表：填啱其中一個正音即通過協音，唔再無辜亮紅燈！
  const POLYPHONES_STR = "長coeng4,zoeng2 樂lok6,ngok6 重cung4,zung6,cung5 行hang4,haang4,hong4,hang6 好hou2,hou3 數sou2,sou3,sok3 調diu6,tiu4 為wai6,wai4 覺gok3,gaau3 還waan4,waai4 朝ziu1,ciu4 彈taan4,daan6 傳cyun4,zyun6 轉zyun2,zyun3 相soeng1,soeng3 當dong1,dong3 分fan1,fan6 看hon3,hon1 教gaau3,gaau1 切cit3,cai3 差caa1,caai1,ci1 應jing1,jing3 落lok6,laai6 露lou6,lau6 著zoek6,zyu3,zoek3 和wo4,wo6 少siu2,siu3 處cyu3,cyu2 度dou6,dok6 假gaa2,gaa3 倒dou2,dou3 禁gam3,gam1 擔daam1,daam3 降gong3,hong4 強koeng4,koeng5 量loeng6,loeng4 中zung1,zung3 種zung2,zung3 空hung1,hung3 更gang3,gang1 省saang2,sing2 難naan4,naan6 散saan3,saan2 間gaan1,gaan3 監gaam1,gaam3 任jam6,jam4 稱cing1,can3 興hing3,hing1 便bin6,pin4 鮮sin1,sin2 喪song3,song1 藏cong4,zong6 背bui3,bui6 挑tiu1,tiu5 要jiu3,jiu1 漂piu1,piu3 旋syun4,syun6 塞sak1,coi3 率leot6,seot1 說syut3,seoi3 曲kuk1,huk1 宿suk1,sau3 似ci5,ci4 曾cang4,zang1 沒mut6,mou4 校haau6,gaau3 惡ok3,wu3 薄bok6,pok3 模mou4,mou2 磨mo4,mo6 縫fung6,fung4 蒙mung4,mung1 累leoi6,leoi5 載zoi3,zoi2 寧ning4,ning6 屏ping4,bing2 暈wan4,wan6 泊bok6,paak3 盛sing6,sing4 衝cung1,cung3 埋maai4,maai1 劃waak6,waak3 參caam1,sam1 乘sing4,sing6 供gung1,gung3 冠gun1,gun3 創cong3,cong1 喝hot3,ho3 塞sak1,coi3 奔ban1,ban3 奇kei4,gei1 宿suk1,sau3 彈taan4,daan6 折zit3,sit6 掙zang1,zaang6 散saan3,saan2 數sou2,sou3 漂piu1,piu3 泊bok6,paak3";

  const CHAR_INFO = new Map();
  const CHAR_READINGS = new Map();
  const BY_CODE = { '0': [], '2': [], '4': [], '3': [] };
  const BY_CODE_RHYME = new Map();
  const BY_2CODE = new Map();

  (function initDict() {
    const TONE_MAP = { '4': '0', '5': '2', '6': '2', '2': '4', '3': '4', '1': '3' };
    const seenByCode = { '0': new Set(), '2': new Set(), '4': new Set(), '3': new Set() };
    const seenByCR = new Map();

    function makeInfo(ch, syll, toneNum) {
      const jp = syll + toneNum;
      const code = TONE_MAP[String(toneNum)] || '4';
      const rank = CODE_TO_RANK[code];
      let fin = syll;
      if (syll !== 'm' && syll !== 'ng') {
        const fm = syll.match(/^(?:ng|gw|kw|[bpmfdtnlgkhwzcsj])?(.*)$/);
        fin = (fm && fm[1]) ? fm[1] : syll;
      }
      const rhyme = RHYME_GROUP_MAP[fin] || fin;
      const entering = /[ptk]$/.test(syll);
      return { ch, jp, tone: toneNum, code, rank, rhyme, entering };
    }

    function addReading(ch, syll, toneNum, preferPrimary) {
      const info = makeInfo(ch, syll, toneNum);
      let list = CHAR_READINGS.get(ch);
      if (!list) {
        list = [];
        CHAR_READINGS.set(ch, list);
      }
      if (!list.some(x => x.jp === info.jp)) {
        if (preferPrimary) list.unshift(info);
        else list.push(info);
      }
      if (!CHAR_INFO.has(ch) || preferPrimary) CHAR_INFO.set(ch, list[0]);
      if (!seenByCode[info.code].has(ch)) {
        seenByCode[info.code].add(ch);
        BY_CODE[info.code].push(ch);
      }
      const crk = info.code + '|' + info.rhyme;
      if (!seenByCR.has(crk)) seenByCR.set(crk, new Set());
      if (!seenByCR.get(crk).has(ch)) {
        seenByCR.get(crk).add(ch);
        if (!BY_CODE_RHYME.has(crk)) BY_CODE_RHYME.set(crk, []);
        BY_CODE_RHYME.get(crk).push(ch);
      }
    }

    const re = /([^\s])([a-z]+)([1-6])/g;
    let m;
    while ((m = re.exec(RAW_DICT_STR)) !== null) {
      addReading(m[1], m[2], +m[3], false);
    }
    // 掛載多音字全部正音讀法
    for (const token of POLYPHONES_STR.split(/\s+/)) {
      if (!token || token.length < 3) continue;
      const ch = token[0];
      const parts = token.slice(1).split(',');
      parts.forEach((rawJp, idx) => {
        const pm = rawJp.match(/^([a-z]+)([1-6])$/);
        if (pm) addReading(ch, pm[1], +pm[2], idx === 0 && !CHAR_INFO.has(ch));
      });
    }
    for (const w of POETIC_2_STR.split(' ')) {
      if (w.length !== 2) continue;
      const aList = CHAR_READINGS.get(w[0]) || [];
      const bList = CHAR_READINGS.get(w[1]) || [];
      if (!aList.length || !bList.length) continue;
      const seenK2 = new Set();
      for (const a of aList) {
        for (const b of bList) {
          const k2 = a.code + b.code;
          if (seenK2.has(k2)) continue;
          seenK2.add(k2);
          if (!BY_2CODE.has(k2)) BY_2CODE.set(k2, []);
          BY_2CODE.get(k2).push(w);
        }
      }
    }
  })();

  function lookupChar(ch) {
    if (!ch) return null;
    const c = String(ch).trim()[0];
    return c ? (CHAR_INFO.get(c) || null) : null;
  }

  function lookupCharReadings(ch) {
    if (!ch) return [];
    const c = String(ch).trim()[0];
    return c ? ((CHAR_READINGS.get(c) || []).slice()) : [];
  }

  /* ==================== 一、旋律自動轉廣東話 0243 聲調碼（Viterbi DP） ==================== */
  function mapPhraseTo0243(pitches) {
    const n = pitches.length;
    if (!n) return [];
    const IDEAL = [0.0, 2.4, 5.0, 7.8]; // 0, 2, 4, 3 相對音高目標（半音）
    const minP = Math.min(...pitches), maxP = Math.max(...pitches);
    const span = maxP - minP;
    const relH = p => {
      if (span <= 0.01) return 4.8; // 全句平音 → 置中偏 4
      if (span <= 4) return 2.2 + ((p - minP) / Math.max(1, span)) * 3.4; // 窄音域 → 集中喺 2..4 之間
      return ((p - minP) / span) * 8.0;
    };

    const dp = Array.from({ length: n }, () => [1e9, 1e9, 1e9, 1e9]);
    const bk = Array.from({ length: n }, () => [0, 0, 0, 0]);

    for (let t = 0; t < 4; t++) {
      const d = relH(pitches[0]) - IDEAL[t];
      dp[0][t] = 0.35 * d * d;
    }

    for (let i = 1; i < n; i++) {
      const dSemi = pitches[i] - pitches[i - 1];
      const rh = relH(pitches[i]);
      for (let t = 0; t < 4; t++) {
        const unary = 0.30 * (rh - IDEAL[t]) * (rh - IDEAL[t]);
        let best = 1e9, bestP = 0;
        for (let pt = 0; pt < 4; pt++) {
          const dt = t - pt;
          let trans = 0;
          // 嚴厲懲罰旋律同聲調方向相反！
          if (dSemi >= 2 && dt < 0) trans += 28 + Math.abs(dt) * 10;
          else if (dSemi <= -2 && dt > 0) trans += 28 + Math.abs(dt) * 10;
          else if (dSemi === 0) {
            trans += dt === 0 ? 0 : (Math.abs(dt) === 1 ? 5.5 : 18);
          } else if (Math.abs(dSemi) === 1) {
            const sgn = dSemi > 0 ? 1 : -1;
            if (dt === 0 || dt === sgn) trans += 0.4;
            else if (dt === -sgn) trans += 9;
            else trans += 7;
          } else {
            const targetDt = dSemi > 0 ? Math.min(3, Math.max(1, Math.round(dSemi / 2.6))) : Math.max(-3, Math.min(-1, Math.round(dSemi / 2.6)));
            trans += Math.abs(dt - targetDt) * 2.2;
            if (dt === 0) trans += Math.abs(dSemi) >= 4 ? 10 : 4.5;
          }
          const c = dp[i - 1][pt] + unary + trans;
          if (c < best) { best = c; bestP = pt; }
        }
        dp[i][t] = best;
        bk[i][t] = bestP;
      }
    }

    let curT = 0;
    for (let t = 1; t < 4; t++) if (dp[n - 1][t] < dp[n - 1][curT]) curT = t;
    const ranks = new Array(n);
    for (let i = n - 1; i >= 0; i--) {
      ranks[i] = curT;
      curT = bk[i][curT];
    }

    return ranks.map((rk, i) => {
      const dSemi = i === 0 ? 0 : (pitches[i] - pitches[i - 1]);
      const arrow = i === 0 ? '•' : (dSemi >= 5 ? '⬆' : dSemi >= 1 ? '↗' : dSemi <= -5 ? '⬇' : dSemi <= -1 ? '↘' : '→');
      const mando = i === 0
        ? (rk >= 3 ? '一聲' : rk === 0 ? '三聲' : '一/二聲')
        : (dSemi >= 3 ? '二聲/一聲' : dSemi <= -3 ? '四聲/三聲' : dSemi === 0 ? '一聲/四聲' : dSemi > 0 ? '二聲' : '四聲');
      return {
        code: CODE_ORDER[rk],
        rank: rk,
        dSemi,
        arrow,
        mando
      };
    });
  }

  /* ==================== 二、廣東話實時「拗音／倒字」檢測與押韻分析（v69 支援多音字最優選讀） ==================== */
  function scoreSingleTransition(prevInfo, info, dp, stepGap, tgtCode) {
    const tgtRank = CODE_TO_RANK[tgtCode] ?? 2;
    let status = 'ok';
    let reason = `協音自然（${info.jp} · ${info.code}聲）`;

    if (!prevInfo) {
      const diff = Math.abs(info.rank - tgtRank);
      if (diff >= 3) {
        status = 'err';
        reason = `句首音區落差過大：旋律建議「${tgtCode}」聲，填咗「${info.code}」聲（${info.jp}）`;
      } else if (diff === 2) {
        status = 'warn';
        reason = `句首略偏：旋律建議「${tgtCode}」聲，目前為「${info.code}」聲（可唱但微調更順）`;
      }
    } else if (stepGap === 1) {
      const dt = info.rank - prevInfo.rank;
      if (dp >= 2 && dt < 0) {
        status = 'err';
        reason = `嚴重拗音倒字：旋律升 +${dp} 半音，但「${prevInfo.ch}(${prevInfo.code})→${info.ch}(${info.code})」聲調向下跌！建議改「${tgtCode}」聲`;
      } else if (dp <= -2 && dt > 0) {
        status = 'err';
        reason = `嚴重拗音倒字：旋律跌 ${dp} 半音，但「${prevInfo.ch}(${prevInfo.code})→${info.ch}(${info.code})」聲調向上升！建議改「${tgtCode}」聲`;
      } else if (Math.abs(dp) <= 1) {
        if (Math.abs(dt) >= 2) {
          status = 'err';
          reason = `拗音警告：旋律幾乎平音（${dp >= 0 ? '+' : ''}${dp}半音），但「${prevInfo.ch}(${prevInfo.code})→${info.ch}(${info.code})」聲調跳幅過大`;
        } else if (Math.abs(dt) === 1) {
          const gentleUp = dp === 1 && dt === 1;
          const gentleDn = dp === -1 && dt === -1;
          if (gentleUp || gentleDn) {
            status = 'ok';
            reason = `半音微移協音自然（${info.jp} · ${info.code}聲）`;
          } else {
            status = 'warn';
            reason = `微調可唱：旋律平音但聲調差一級（${prevInfo.code}→${info.code}），可改「${prevInfo.code}」聲更貼`;
          }
        }
      } else if (dt === 0 && Math.abs(dp) >= 3) {
        if (Math.abs(dp) >= 5) {
          status = 'err';
          reason = `拗音警告：旋律大跳 ${dp > 0 ? '+' : ''}${dp} 半音，但兩字同為「${info.code}」聲，建議改「${tgtCode}」聲`;
        } else {
          status = 'warn';
          reason = `微調可唱：旋律跳 ${dp > 0 ? '+' : ''}${dp} 半音但兩字同為「${info.code}」聲，改「${tgtCode}」聲更順口`;
        }
      } else if (Math.abs(dp) >= 6 && Math.abs(dt) === 1 && Math.abs(info.rank - tgtRank) >= 2) {
        status = 'warn';
        reason = `微調可唱：大跳音程配 1 級聲調差，改用「${tgtCode}」聲更飽滿`;
      }
    } else {
      const diff = Math.abs(info.rank - tgtRank);
      if (diff >= 3) { status = 'err'; reason = `音高落差過大：建議「${tgtCode}」聲，目前「${info.code}」聲`; }
      else if (diff === 2) { status = 'warn'; reason = `略偏目標「${tgtCode}」聲，可微調`; }
    }
    const pen = (status === 'err' ? 100 : status === 'warn' ? 10 : 0) + Math.abs(info.rank - tgtRank) * 0.25;
    return { status, reason, pen };
  }

  function evaluateCantopopPhrase(pitches, target0243, chars) {
    // pitches: number[], target0243: ('0'|'2'|'4'|'3')[], chars: string[]
    // v69：使用輕量 Viterbi DP 自動為多音字揀選最協音正音，杜絕破音字誤亮紅燈！
    const n = pitches.length;
    const out = new Array(n);
    const cjkIdx = [];
    const cjkReadings = [];

    for (let i = 0; i < n; i++) {
      const raw = String(chars[i] || '').trim();
      if (!raw) {
        out[i] = { status: 'empty', info: null, allReadings: [], reason: '' };
        continue;
      }
      if (!CJK_RE.test(raw[0])) {
        out[i] = { status: 'ok', info: null, allReadings: [], reason: '非中文字（英文／音節）' };
        continue;
      }
      const readings = lookupCharReadings(raw[0]);
      if (!readings.length) {
        out[i] = { status: 'unknown', info: null, allReadings: [], reason: '字典未收錄此字，請自行聽旋律核對' };
        continue;
      }
      cjkIdx.push(i);
      cjkReadings.push(readings);
    }

    const m = cjkIdx.length;
    if (!m) return out;

    const dpCost = [];
    const dpBack = [];
    const dpMeta = [];

    for (let k = 0; k < m; k++) {
      const slotI = cjkIdx[k];
      const reads = cjkReadings[k];
      const tgtCode = target0243[slotI] || '4';
      const rowC = [], rowB = [], rowM = [];

      if (k === 0) {
        for (let r = 0; r < reads.length; r++) {
          const ev = scoreSingleTransition(null, reads[r], 0, 1, tgtCode);
          rowC.push(ev.pen + r * 0.01);
          rowB.push(-1);
          rowM.push(ev);
        }
      } else {
        const prevSlotI = cjkIdx[k - 1];
        const prevReads = cjkReadings[k - 1];
        const dpPitch = pitches[slotI] - pitches[prevSlotI];
        const stepGap = slotI - prevSlotI;
        for (let r = 0; r < reads.length; r++) {
          let bestC = 1e9, bestPr = 0, bestEv = null;
          for (let pr = 0; pr < prevReads.length; pr++) {
            const ev = scoreSingleTransition(prevReads[pr], reads[r], dpPitch, stepGap, tgtCode);
            const tot = dpCost[k - 1][pr] + ev.pen + r * 0.01;
            if (tot < bestC) { bestC = tot; bestPr = pr; bestEv = ev; }
          }
          rowC.push(bestC);
          rowB.push(bestPr);
          rowM.push(bestEv);
        }
      }
      dpCost.push(rowC);
      dpBack.push(rowB);
      dpMeta.push(rowM);
    }

    let curR = 0;
    for (let r = 1; r < dpCost[m - 1].length; r++) {
      if (dpCost[m - 1][r] < dpCost[m - 1][curR]) curR = r;
    }
    const chosen = new Array(m);
    for (let k = m - 1; k >= 0; k--) {
      chosen[k] = curR;
      curR = dpBack[k][curR];
    }

    for (let k = 0; k < m; k++) {
      const slotI = cjkIdx[k];
      const reads = cjkReadings[k];
      const rIdx = chosen[k];
      const info = reads[rIdx];
      const ev = dpMeta[k][rIdx];
      let reason = ev.reason;
      if (reads.length > 1) {
        const altStr = reads.filter((_, j) => j !== rIdx).map(x => `${x.jp}(${x.code}聲)`).join('／');
        reason += ` · 多音字已選「${info.jp}」，另讀：${altStr}`;
      }
      out[slotI] = { status: ev.status, info, allReadings: reads, polyphone: reads.length > 1, reason };
    }
    return out;
  }

  function analyzeRhymes(phraseList) {
    // 找出每句最後一個有填寫且字典收錄嘅漢字韻母（優先採用協音檢選定嘅多音字讀音）並分組上色
    const counts = new Map();
    const ends = phraseList.map(ph => {
      for (let i = ph.slots.length - 1; i >= 0; i--) {
        const sl = ph.slots[i];
        const ch = String(sl.text || '').trim();
        if (!ch) continue;
        const info = (sl.eval && sl.eval.info) || lookupChar(ch[0]);
        if (info) {
          counts.set(info.rhyme, (counts.get(info.rhyme) || 0) + 1);
          return { ch: info.ch, rhyme: info.rhyme, label: RHYME_LABEL[info.rhyme] || info.rhyme };
        }
        return null;
      }
      return null;
    });
    const groupOrder = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const colorMap = new Map();
    groupOrder.forEach((rg, idx) => {
      const letter = String.fromCharCode(65 + (idx % 26));
      colorMap.set(rg, { letter, bg: RHYME_COLORS[idx % RHYME_COLORS.length][0], fg: RHYME_COLORS[idx % RHYME_COLORS.length][1], count: counts.get(rg) });
    });
    return ends.map(e => e ? { ...e, ...colorMap.get(e.rhyme) } : null);
  }

  /* ==================== 三、狀態管理與旋律抽句 ==================== */
  let built = false;
  let openFlag = false;
  let curVoice = 'RH';
  let curVerse = 0;
  let curLang = 'yue'; // 'yue' | 'zh' | 'en'
  let phraseGapSteps = 4; // 4 = 1 拍休止分句
  let phrases = []; // [{ idx, bar0, bar1, slots: [{ gIdx, bar, s, e, pitch, noteName, jpText, code0243, rank, arrow, mando, breathAfter, text, noteRef, eval }] }]
  let flatSlots = [];
  let selGlobalIdx = -1;
  let playTimers = [];
  let isPlaying = false;

  function setStat(msg) {
    const el = $l('lsStat');
    if (el) el.textContent = msg;
  }

  function pitchedVoiceList() {
    const a = S && S.arr;
    const out = [];
    if (!a) return out;
    (a.parts || []).forEach((p, i) => {
      if (!p.drum && !p.hidden && (p.notes || []).length) out.push({ k: 'P' + i, label: p.label || ('樂器 ' + (i + 1)), notes: p.notes });
    });
    if ((a.rh || []).length) out.push({ k: 'RH', label: '鋼琴右手（主旋律）', notes: a.rh });
    if ((a.lh || []).length) out.push({ k: 'LH', label: '鋼琴左手', notes: a.lh });
    return out;
  }

  function pickDefaultVoice() {
    const vs = pitchedVoiceList();
    if (!vs.length) return 'RH';
    const voc = vs.find(v => /人聲|vocal|voice|sing|melody|主唱/i.test(v.label));
    if (voc) return voc.k;
    const rh = vs.find(v => v.k === 'RH');
    return (rh || vs[0]).k;
  }

  function extractPhrasesFromScore() {
    phrases = [];
    flatSlots = [];
    if (!S.arr) return;
    const vs = pitchedVoiceList();
    const vObj = vs.find(v => v.k === curVoice) || vs[0];
    if (!vObj || !vObj.notes.length) return;
    curVoice = vObj.k;

    const bs = S.arr.barSteps || (S.arr.B * 4) || 16;
    const fifths = (S.arr.key && S.arr.key.fifths) || 0;
    const secStarts = new Set((S.arr.sections || []).map(s => s.bar0));

    // 按起音時間分組（同拍和弦取最高音作為旋律主音，同簡譜完全對齊）
    const byS = new Map();
    for (const n of vObj.notes) {
      const k = Math.round(n.s * 12);
      if (!byS.has(k)) byS.set(k, []);
      byS.get(k).push(n);
    }
    const groups = [...byS.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => {
      g.sort((a, b) => b.pitch - a.pitch);
      const top = g[0];
      const lyHolder = g.find(x => x.ly && x.ly[curVerse]) || top;
      const existingLy = (lyHolder && lyHolder.ly && lyHolder.ly[curVerse]) ? String(lyHolder.ly[curVerse]).trim() : '';
      return {
        s: top.s,
        e: Math.max(...g.map(x => x.e)),
        pitch: top.pitch,
        bar: Math.floor(top.s / bs + 1e-6),
        notes: g,
        text: existingLy
      };
    });

    // 自動分句（依據休止空隙 >= phraseGapSteps、段落起點、或超過 12 粒音於最大停頓分句）
    let curGrp = [];
    const pushPhrase = () => {
      if (!curGrp.length) return;
      const ps = curGrp.map(x => x.pitch);
      const mapped = mapPhraseTo0243(ps);
      const pIdx = phrases.length;
      const slots = curGrp.map((g, i) => {
        const slot = {
          gIdx: flatSlots.length,
          pIdx,
          inIdx: i,
          bar: g.bar,
          s: g.s,
          e: g.e,
          pitch: g.pitch,
          noteName: Core.noteLabel(g.pitch, fifths),
          code0243: mapped[i].code,
          rank: mapped[i].rank,
          dSemi: mapped[i].dSemi,
          arrow: mapped[i].arrow,
          mando: mapped[i].mando,
          breathAfter: false,
          text: g.text,
          notes: g.notes,
          eval: { status: 'empty', info: null, reason: '' }
        };
        if (i < curGrp.length - 1 && (curGrp[i + 1].s - g.e) >= 2) slot.breathAfter = true;
        flatSlots.push(slot);
        return slot;
      });
      phrases.push({
        idx: pIdx,
        bar0: slots[0].bar,
        bar1: slots[slots.length - 1].bar,
        slots
      });
      curGrp = [];
    };

    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      if (curGrp.length) {
        const prev = curGrp[curGrp.length - 1];
        const gap = g.s - prev.e;
        const barJump = g.bar !== prev.bar && secStarts.has(g.bar);
        const tooLong = curGrp.length >= 12 && (gap >= 1 || g.bar !== prev.bar);
        const hardCap = curGrp.length >= 16;
        if (gap >= phraseGapSteps || barJump || tooLong || hardCap) {
          pushPhrase();
        }
      }
      curGrp.push(g);
    }
    pushPhrase();

    if (selGlobalIdx < 0 || selGlobalIdx >= flatSlots.length) {
      selGlobalIdx = flatSlots.length ? 0 : -1;
    }
    reEvaluateAll();
  }

  function reEvaluateAll() {
    for (const ph of phrases) {
      const pitches = ph.slots.map(s => s.pitch);
      const t0243 = ph.slots.map(s => s.code0243);
      const chars = ph.slots.map(s => s.text);
      const res = (curLang === 'yue')
        ? evaluateCantopopPhrase(pitches, t0243, chars)
        : chars.map(t => ({ status: String(t || '').trim() ? 'ok' : 'empty', info: lookupChar(t), reason: curLang === 'zh' ? '國語模式（參考上方四聲建議）' : '英文音節模式' }));
      ph.slots.forEach((s, i) => { s.eval = res[i]; });
    }
  }

  /* ==================== 四、離線協音字庫查詢 ==================== */
  function getOfflineCandidates(targetCode, rhymeFilter, searchQ) {
    const q = String(searchQ || '').trim().toLowerCase();
    let pool = [];
    if (rhymeFilter && rhymeFilter !== 'all') {
      const list = BY_CODE_RHYME.get(targetCode + '|' + rhymeFilter) || [];
      pool = list.slice();
    } else {
      pool = (BY_CODE[targetCode] || []).slice();
    }
    if (q) {
      pool = pool.filter(ch => {
        if (ch.includes(q)) return true;
        const rds = CHAR_READINGS.get(ch) || [];
        return rds.some(inf => inf.jp.includes(q) || inf.rhyme.includes(q));
      });
    }
    // 過濾太冷門前優先展示常用詞（原序已經按高頻排列），最多 70 字保持流暢
    return pool.slice(0, 72);
  }

  function getTwoCharSuggestions(gIdx) {
    if (gIdx < 0 || gIdx >= flatSlots.length) return [];
    const cur = flatSlots[gIdx];
    const nxt = flatSlots[gIdx + 1];
    if (!nxt || nxt.pIdx !== cur.pIdx) return [];
    const k2 = cur.code0243 + nxt.code0243;
    return (BY_2CODE.get(k2) || []).slice(0, 18);
  }

  /* ==================== 五、可選 DeepSeek AI 協音填詞／換詞 ==================== */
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
    if (!k) throw new Error('請貼上你的 DeepSeek 或 OpenAI 相容 API Key');
    const payload = JSON.stringify({ apiKey: k, baseUrl: u, model: m });
    try {
      sessionStorage.removeItem(AI_STORE_KEY);
      localStorage.removeItem(AI_STORE_KEY);
      (sessionOnly ? sessionStorage : localStorage).setItem(AI_STORE_KEY, payload);
    } catch (e) {
      throw new Error('無法寫入本機瀏覽器儲存空間');
    }
    return { apiKey: k, baseUrl: u, model: m, persist: sessionOnly ? 'session' : 'local' };
  }

  function clearAiConfig() {
    try { sessionStorage.removeItem(AI_STORE_KEY); } catch (e) {}
    try { localStorage.removeItem(AI_STORE_KEY); } catch (e) {}
  }

  function maskKey(k) {
    if (!k) return '未設定（離線模式）';
    if (k.length <= 10) return '已設定 (***)';
    return `${k.slice(0, 6)}...${k.slice(-4)}`;
  }

  function normalizeEndpoint(u) {
    const s = validateApiEndpoint(u).replace(/\/+$/, '');
    return s.endsWith('/chat/completions') ? s : (s + '/chat/completions');
  }

  async function callOpenAiCompatJson(systemPrompt, userPrompt) {
    const cfg = loadAiConfig();
    if (!cfg.apiKey) {
      throw new Error('尚未設定本機 AI API Key（此功能為可選：貼入 DeepSeek sk- 金鑰並按「儲存」即可使用，或繼續 100% 免費使用離線 0243 字庫）');
    }
    const endpoint = normalizeEndpoint(cfg.baseUrl);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + cfg.apiKey
      },
      body: JSON.stringify({
        model: cfg.model || DEFAULT_AI_MODEL,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`AI API HTTP ${resp.status}：${txt.slice(0, 220) || resp.statusText}`);
    }
    const data = await resp.json();
    const raw = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    const cleaned = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) return JSON.parse(m[0]);
      throw new Error('AI 回應無法解析為 JSON');
    }
  }

  async function aiGenerateFullDraft() {
    if (!phrases.length) { alert('目前樂譜未有主旋律音符。'); return; }
    const theme = ($l('lsAiTheme').value || '').trim() || '都市夜景與細膩心事';
    const mood = ($l('lsAiMood').value || '').trim() || '溫柔、留白、治癒';
    const style = ($l('lsAiStyle').value || '').trim() || '林家謙／香港流行詩意';
    const langLbl = curLang === 'yue' ? '香港廣東話（嚴格遵守 0243 粵語協音，不可拗音倒字）' : curLang === 'zh' ? '華語國語（繁體中文，貼合旋律起伏）' : 'English lyrics (match syllable count)';

    const spec = phrases.map((ph, idx) => {
      const codes = ph.slots.map(s => s.code0243 + (s.breathAfter ? '(V)' : '')).join('');
      const arrows = ph.slots.map(s => s.arrow).join('');
      return `第${idx + 1}句（共${ph.slots.length}字，第${ph.bar0 + 1}-${ph.bar1 + 1}小節）：0243碼=[${codes}]，旋律走向=[${arrows}]`;
    }).join('\n');

    const sys = '你係一位香港頂尖流行曲填詞人（精通廣東歌 0243 協音、押韻、林夕／黃偉文／林家謙詞風）。你必須嚴格按照每句指定字數同 0243 聲調碼填詞，絕唔可以多字或少字，亦唔可以拗音。只輸出合法 JSON。';
    const usr = `請為以下旋律創作整份歌詞草稿：
- 語言要求：${langLbl}
- 歌曲主題：${theme}
- 情緒關鍵字：${mood}
- 參考風格：${style}
- 總句數：${phrases.length} 句

【每句字數、氣口(V)與 0243 聲調碼規格】
${spec}

【廣東話 0243 對應】0=陽平(第4聲,如零/人/情)，2=陽去陽上(第5-6聲,如二/夢/你)，4=陰去陰上(第2-3聲,如四/愛/海)，3=陰平(第1聲,如三/心/星)。每兩句或每四句句尾請盡量押同韻。

請嚴格回傳 JSON：
{
  "lines": ["第1句剛好指定字數", "第2句..."],
  "rhyme_note": "簡短說明押韻設計（繁體中文）"
}`;

    const btn = $l('lsAiGenFull');
    btn.disabled = true;
    setStat('🤖 正在呼叫 DeepSeek AI 按 0243 協音規格創作全曲歌詞草稿…');
    try {
      const res = await callOpenAiCompatJson(sys, usr);
      const lines = Array.isArray(res.lines) ? res.lines : [];
      if (!lines.length) throw new Error('AI 未回傳任何歌詞句');
      lines.forEach((line, idx) => {
        const ph = phrases[idx];
        if (!ph) return;
        const toks = tokenizeForLang(line);
        ph.slots.forEach((sl, j) => { sl.text = toks[j] || ''; });
      });
      reEvaluateAll();
      renderPhrases();
      renderSidePanel();
      if ($l('lsAiOutNote')) $l('lsAiOutNote').textContent = res.rhyme_note ? ('💡 AI 註解：' + res.rhyme_note) : '';
      setStat('✨ DeepSeek AI 協音歌詞草稿已填入！系統已即時跑完離線 0243 拗音檢測，紅燈位置可點選一鍵換詞。');
    } catch (err) {
      setStat('⚠ AI 填詞未能完成：' + (err.message || err));
      alert(err.message || String(err));
    } finally {
      btn.disabled = false;
    }
  }

  async function aiSuggestForSelection(scope) {
    if (selGlobalIdx < 0 || !flatSlots[selGlobalIdx]) {
      alert('請先喺左邊點選你想換詞嘅一格或一句。');
      return;
    }
    const sl = flatSlots[selGlobalIdx];
    const ph = phrases[sl.pIdx];
    const theme = ($l('lsAiTheme').value || '').trim() || '細膩流行抒情';
    const mood = ($l('lsAiMood').value || '').trim() || '溫柔自然';
    const curLineTxt = ph.slots.map(s => s.text || '□').join('');
    const codes = ph.slots.map(s => s.code0243).join('');
    const langLbl = curLang === 'yue' ? '香港廣東話（嚴格 0243 協音）' : curLang === 'zh' ? '華語國語' : 'English';

    let usr = '';
    if (scope === 'line') {
      usr = `請幫呢一句歌詞構思 5 個「啱音又啱意」嘅替換版本：
- 語言：${langLbl}
- 主題／情緒：${theme} / ${mood}
- 該句字數：必須剛好 ${ph.slots.length} 字（英文為 ${ph.slots.length} 音節）
- 該句 0243 聲調碼：[${codes}]
- 目前句子：${curLineTxt}
請回傳純 JSON：{"suggestions":[{"text":"剛好${ph.slots.length}字句子","why":"簡短說明點解啱音同好聽"}]}（剛好 5 個）`;
    } else {
      const hasNext = sl.inIdx + 1 < ph.slots.length;
      const targetLen = hasNext ? 2 : 1;
      const targetCodes = hasNext ? (sl.code0243 + ph.slots[sl.inIdx + 1].code0243) : sl.code0243;
      const curPiece = hasNext ? ((sl.text || '□') + (ph.slots[sl.inIdx + 1].text || '□')) : (sl.text || '□');
      usr = `呢句歌詞嘅第 ${sl.inIdx + 1}${hasNext ? '–' + (sl.inIdx + 2) : ''} 字出現拗音或想換得更有詩意：
- 語言：${langLbl}
- 整句上下文：${curLineTxt}（0243碼：[${codes}]）
- 需要替換嘅位置：「${curPiece}」（字數：必須剛好 ${targetLen} 字；目標 0243 碼：[${targetCodes}]）
- 問題診斷：${sl.eval && sl.eval.reason ? sl.eval.reason : '想換更貼題詩意詞語'}
- 主題／情緒：${theme} / ${mood}
請給出 5 個「啱音又啱意」嘅 ${targetLen} 字替換建議，回傳純 JSON：{"suggestions":[{"text":"剛好${targetLen}字","why":"粵語聲調與意境說明"}]}`;
    }

    const btn = $l(scope === 'line' ? 'lsAiReplaceLine' : 'lsAiReplaceSlot');
    btn.disabled = true;
    setStat('🤖 正在向 DeepSeek 索取 5 個啱音又啱意嘅替換建議…');
    try {
      const res = await callOpenAiCompatJson('你係香港專業流行曲填詞人，精通廣東話 0243 協音。嚴格輸出純 JSON。', usr);
      const sugs = Array.isArray(res.suggestions) ? res.suggestions.slice(0, 5) : [];
      if (!sugs.length) throw new Error('AI 未回傳替換建議');
      renderAiSuggestions(sugs, scope, sl.pIdx, sl.inIdx);
      setStat(`✨ 已取得 ${sugs.length} 個 AI 協音建議，點一下任何一個即刻套用！`);
    } catch (err) {
      setStat('⚠ AI 換詞未能完成：' + (err.message || err));
      alert(err.message || String(err));
    } finally {
      btn.disabled = false;
    }
  }

  function renderAiSuggestions(sugs, scope, pIdx, inIdx) {
    const box = $l('lsAiSugBox');
    if (!box) return;
    box.innerHTML = sugs.map((sg, i) => `
      <div class="ls-ai-sug-item" data-sgi="${i}" title="點一下即刻替換入填詞格">
        <div><b>${esc(sg.text || '')}</b><br><small>${esc(sg.why || '')}</small></div>
        <span class="ls-pill info">套用</span>
      </div>
    `).join('');
    box.querySelectorAll('.ls-ai-sug-item').forEach(el => {
      el.onclick = () => {
        const sg = sugs[+el.dataset.sgi];
        const ph = phrases[pIdx];
        if (!sg || !ph) return;
        const toks = tokenizeForLang(sg.text || '');
        if (scope === 'line') {
          ph.slots.forEach((s, j) => { if (toks[j] != null) s.text = toks[j]; });
        } else {
          toks.forEach((tk, off) => { if (ph.slots[inIdx + off]) ph.slots[inIdx + off].text = tk; });
        }
        reEvaluateAll();
        renderPhrases();
        renderSidePanel();
        setStat(`✓ 已套用 AI 建議「${sg.text}」並即時完成 0243 協音覆核！`);
      };
    });
  }

  function tokenizeForLang(str) {
    let raw;
    if (typeof Jianpu !== 'undefined' && Jianpu.tokenizeLyrics) {
      raw = Jianpu.tokenizeLyrics(str);
    } else {
      raw = String(str || '').replace(/[\s，。！？、；：（）「」『』,.!?;:()]/g, '').split('');
    }
    // v68 修正：將「_」轉為空白佔位格（一字多音延音），唔再把底線符號印落五線譜！
    return raw.map(t => (t === '_' ? '' : t));
  }

  /* ==================== 六、旋律試聽（高亮同步） ==================== */
  function stopPreview() {
    playTimers.forEach(t => clearTimeout(t));
    playTimers = [];
    isPlaying = false;
    if (sampler) try { sampler.releaseAll(); } catch (e) {}
    document.querySelectorAll('#lsPhrasesHost .ls-cell.playing').forEach(x => x.classList.remove('playing'));
    if ($l('lsStopPlay')) $l('lsStopPlay').disabled = true;
  }

  async function playSlots(slotsToPlay) {
    if (!slotsToPlay || !slotsToPlay.length) return;
    stopPreview();
    stopAll();
    AudioUnlock.kick();
    await ensureSampler();
    if (!sampler) return;
    isPlaying = true;
    if ($l('lsStopPlay')) $l('lsStopPlay').disabled = false;

    const bpm = (S.arr && S.arr.bpm) || 88;
    const spq = 60 / bpm;
    const sw = q => (typeof window.swingQ === 'function') ? window.swingQ(q) : q;
    const q0 = sw(slotsToPlay[0].s / 4);
    const now0 = Tone.now() + 0.08;

    slotsToPlay.forEach((sl, idx) => {
      const qs = sw(sl.s / 4), qe = sw(sl.e / 4);
      const dtSec = Math.max(0, (qs - q0) * spq);
      const durSec = Math.max(0.14, (qe - qs) * spq * 0.92);
      try {
        sampler.triggerAttackRelease(Tone.Frequency(sl.pitch, 'midi').toNote(), durSec, now0 + dtSec, 0.78);
      } catch (e) {}
      const tid = setTimeout(() => {
        document.querySelectorAll('#lsPhrasesHost .ls-cell.playing').forEach(x => x.classList.remove('playing'));
        const el = document.querySelector(`#lsPhrasesHost .ls-cell[data-gi="${sl.gIdx}"]`);
        if (el) {
          el.classList.add('playing');
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }, Math.round(dtSec * 1000));
      playTimers.push(tid);
      if (idx === slotsToPlay.length - 1) {
        playTimers.push(setTimeout(() => stopPreview(), Math.round((dtSec + durSec + 0.25) * 1000)));
      }
    });
  }

  /* ==================== 七、雙向同步寫回五線譜與簡譜 ==================== */
  function writeLyricsToScore() {
    if (!S.arr || !flatSlots.length) {
      alert('目前未有可寫入嘅旋律音符。');
      return;
    }
    Ed.snap();
    let written = 0;
    for (const sl of flatSlots) {
      const txt = String(sl.text || '').trim();
      for (const n of sl.notes) {
        if (n.ly) {
          n.ly[curVerse] = '';
          if (n.ly.every(x => !x)) delete n.ly;
        }
      }
      if (txt && sl.notes[0]) {
        const targetN = sl.notes[0];
        targetN.ly = targetN.ly || [];
        while (targetN.ly.length <= curVerse) targetN.ly.push('');
        targetN.ly[curVerse] = txt;
        written++;
      }
    }
    S.dirty = true;
    renderScore();
    setStat(`✓ 已將第 ${curVerse + 1} 段共 ${written} 字寫回五線譜與簡譜（支援匯出 MusicXML / 簡譜 PDF，亦可 Ctrl+Z 復原）！`);
  }

  function buildPlainExportText() {
    const rhymes = analyzeRhymes(phrases);
    const lines = [`《${(S && S.title) || '未命名'}》— 填詞與 0243 協音稿（第 ${curVerse + 1} 段）`, ''];
    phrases.forEach((ph, idx) => {
      const txt = ph.slots.map(s => (s.text || '□') + (s.breathAfter ? ' / ' : '')).join('');
      const codes = ph.slots.map(s => s.code0243).join('');
      const rh = rhymes[idx] ? `  [${rhymes[idx].letter}韻: ${rhymes[idx].label}]` : '';
      lines.push(`(${idx + 1}) [m${ph.bar0 + 1}–${ph.bar1 + 1}] ${txt}${rh}`);
      lines.push(`    0243: ${codes}`);
    });
    return lines.join('\n') + '\n';
  }

  /* ==================== 八、UI 建構與渲染 ==================== */
  function buildUI() {
    if (built) return;
    built = true;
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'lsDlg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="ls-card">
        <div class="ls-head">
          <h2>✍️ 填詞與 0243 協音室 <span class="ls-badge">v59 Lyric Studio</span></h2>
          <span style="flex:1"></span>
          <button type="button" class="ls-btn" id="lsPlayAll" title="由頭試聽整段主旋律（同步亮格核對咬字）">▶ 試聽旋律</button>
          <button type="button" class="ls-btn" id="lsStopPlay" disabled>■ 停</button>
          <button type="button" class="ls-btn" id="lsCopyTxt" title="複製歌詞連同 0243 碼">📋 複製</button>
          <button type="button" class="ls-btn" id="lsExportTxt" title="下載純文字填詞與 0243 稿 (.txt)">⬇ 匯出稿</button>
          <button type="button" class="ls-btn primary" id="lsWriteScore" title="將填好嘅歌詞同步寫入主五線譜、簡譜與 MusicXML">✓ 寫回五線譜與簡譜</button>
          <button type="button" class="ls-btn" id="lsClose">✕ 關閉</button>
        </div>

        <div class="ls-stat" id="lsStat">100% 離線廣東歌 0243 協音檢測：上方藍／綠／橙數字係每粒音嘅 0243 建議聲調碼，填字即時亮綠／黃／紅燈檢查有冇拗音倒字！</div>

        <div class="ls-toolbar">
          <label>主旋律聲部 <select id="lsVoice"></select></label>
          <label>歌詞段落
            <select id="lsVerse">
              <option value="0">第 1 段</option>
              <option value="1">第 2 段</option>
              <option value="2">第 3 段</option>
              <option value="3">第 4 段</option>
            </select>
          </label>
          <label>語言模式
            <select id="lsLang">
              <option value="yue" selected>🇭🇰 廣東話 0243 協音</option>
              <option value="zh">🇹🇼 國語四聲參考</option>
              <option value="en">🇬🇧 英文音節</option>
            </select>
          </label>
          <label title="相鄰音之間休止幾耐就自動分開做新一句">分句停頓
            <select id="lsPhraseGap">
              <option value="2">半拍（短句）</option>
              <option value="4" selected>1 拍（標準）</option>
              <option value="6">1.5 拍</option>
              <option value="8">2 拍（長句）</option>
            </select>
          </label>
          <button type="button" class="ls-btn" id="lsRefresh" title="由目前樂譜重新讀取音符與歌詞">↺ 重讀樂譜</button>
        </div>

        <div class="ls-body">
          <div class="ls-main">
            <div class="ls-summary" id="lsScoreSummary"></div>
            <div class="ls-paste-bar">
              <textarea id="lsPasteInput" placeholder="一次過貼上整段歌詞（中文自動逐字對齊，底線 _ 代表空一粒音做一字多音，標點自動略過）…"></textarea>
              <button type="button" class="ls-btn primary" id="lsPasteApply">📝 整段填入</button>
            </div>
            <div class="ls-phrases" id="lsPhrasesHost"></div>
          </div>

          <div class="ls-side">
            <!-- 離線 0243 協音字庫 -->
            <div class="ls-panel">
              <h3>📚 離線 0243 協音字庫 <span style="font-size:11px;color:#7ff0cf;font-weight:500">100% 免費離線</span></h3>
              <div class="ls-sel-box" id="lsSelInfo">點選左邊任何一格，即時睇 0243 聲調分析、拗音原因同替代字詞。</div>
              <div class="ls-dict-controls">
                <select id="lsToneFilter" title="按 0243 聲調碼篩選">
                  <option value="auto">跟選中格 0243 碼</option>
                  <option value="0">0 低降（人/情/零）</option>
                  <option value="2">2 低平（夢/夜/你）</option>
                  <option value="4">4 中平（愛/海/四）</option>
                  <option value="3">3 高平（心/星/三）</option>
                </select>
                <select id="lsRhymeFilter" title="按廣東話韻母篩選">
                  <option value="all">全部韻母</option>
                </select>
                <input type="text" id="lsDictSearch" placeholder="搜字/粵拼…" style="width:92px">
              </div>
              <div class="ls-dict-grid" id="lsDictResults"></div>
            </div>

            <!-- 可選 DeepSeek AI 協音填詞助手 -->
            <div class="ls-panel">
              <h3>🤖 DeepSeek AI 協音助手 <span id="lsAiKeyStat" style="font-size:11px;color:#94a3b8;font-weight:500">未設定</span></h3>
              <div class="ls-ai-grid">
                <input type="password" id="lsAiKey" placeholder="貼上 DeepSeek sk-... 金鑰（可選）">
                <input type="text" id="lsAiModel" placeholder="deepseek-flash" value="deepseek-flash">
                <input type="text" id="lsAiBase" placeholder="https://api.deepseek.com/chat/completions" style="grid-column:1/-1">
              </div>
              <label style="font-size:11.5px;color:#cbd5e1;display:inline-flex;align-items:center;gap:5px;cursor:pointer;margin-bottom:4px" title="建議開啟：金鑰只暫存於目前分頁，關閉瀏覽器即自動清除（公用電腦／iPad 最安全）">
                <input type="checkbox" id="lsAiSessionOnly" checked> 🔒 僅限本次分頁（關閉瀏覽器自動清走金鑰・推薦）
              </label>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button type="button" class="ls-btn" id="lsAiSaveKey">🔑 儲存本機金鑰</button>
                <button type="button" class="ls-btn danger" id="lsAiClearKey">🗑 清除金鑰</button>
              </div>
              <div class="ls-sec-note">🔒 完全可選：強制加密 HTTPS 連線；預設僅存本次分頁記憶體（關閉即清），絕唔寫死喺程式或上載 GitHub。</div>

              <div class="ls-ai-grid" style="margin-top:4px">
                <input type="text" id="lsAiTheme" placeholder="主題（例：深夜坐港鐵諗起舊愛）">
                <input type="text" id="lsAiMood" placeholder="情緒（例：留白、微酸、治癒）">
                <input type="text" id="lsAiStyle" placeholder="參考詞風（例：林家謙／林夕）" style="grid-column:1/-1">
              </div>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                <button type="button" class="ls-btn ai" id="lsAiGenFull">✨ AI 按 0243 寫全曲草稿</button>
                <button type="button" class="ls-btn" id="lsAiReplaceLine">🔄 AI 換呢句（5選）</button>
                <button type="button" class="ls-btn warn" id="lsAiReplaceSlot">🔧 AI 換呢粒／詞（5選）</button>
              </div>
              <div id="lsAiOutNote" style="font-size:11.5px;color:#7ff0cf"></div>
              <div class="ls-ai-sug" id="lsAiSugBox"></div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    // 填充韻母篩選選單
    const rf = $l('lsRhymeFilter');
    Object.entries(RHYME_LABEL).forEach(([k, lbl]) => {
      rf.innerHTML += `<option value="${k}">${esc(lbl)}</option>`;
    });

    // 綁定事件
    $l('lsClose').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };
    $l('lsVoice').onchange = e => { curVoice = e.target.value; extractPhrasesFromScore(); renderAll(); };
    $l('lsVerse').onchange = e => { curVerse = +e.target.value || 0; extractPhrasesFromScore(); renderAll(); };
    $l('lsLang').onchange = e => { curLang = e.target.value || 'yue'; reEvaluateAll(); renderAll(); };
    $l('lsPhraseGap').onchange = e => { phraseGapSteps = +e.target.value || 4; extractPhrasesFromScore(); renderAll(); };
    $l('lsRefresh').onclick = () => { extractPhrasesFromScore(); renderAll(); setStat('↺ 已由目前樂譜重新同步音符與歌詞。'); };

    $l('lsPasteApply').onclick = () => {
      const txt = $l('lsPasteInput').value || '';
      const toks = tokenizeForLang(txt);
      if (!toks.length) return;
      const startAt = selGlobalIdx >= 0 ? selGlobalIdx : 0;
      toks.forEach((tk, i) => {
        if (flatSlots[startAt + i]) flatSlots[startAt + i].text = tk;
      });
      reEvaluateAll();
      renderAll();
      setStat(`📝 已由第 ${startAt + 1} 格開始填入 ${toks.length} 字並即時完成 0243 拗音檢測！`);
    };

    $l('lsPlayAll').onclick = () => playSlots(flatSlots);
    $l('lsStopPlay').onclick = stopPreview;
    $l('lsWriteScore').onclick = writeLyricsToScore;
    $l('lsCopyTxt').onclick = () => {
      const t = buildPlainExportText();
      try { navigator.clipboard.writeText(t); setStat('📋 已複製歌詞＋0243 聲調碼到剪貼簿！'); } catch (e) { alert(t); }
    };
    $l('lsExportTxt').onclick = () => {
      const t = buildPlainExportText();
      const url = URL.createObjectURL(new Blob([t], { type: 'text/plain;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = ((S && S.title) || 'lyrics').replace(/[\\/:*?"<>|]/g, '_') + '_0243填詞稿.txt';
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 500);
      setStat('⬇ 已下載純文字填詞與 0243 協音稿 (.txt)。');
    };

    $l('lsToneFilter').onchange = renderDictResults;
    $l('lsRhymeFilter').onchange = renderDictResults;
    $l('lsDictSearch').oninput = renderDictResults;

    $l('lsAiSaveKey').onclick = () => {
      try {
        const sessOnly = $l('lsAiSessionOnly') ? $l('lsAiSessionOnly').checked : true;
        const c = saveAiConfig($l('lsAiKey').value, $l('lsAiBase').value, $l('lsAiModel').value, sessOnly);
        $l('lsAiKey').value = '';
        syncAiKeyUI();
        setStat(`🔑 已安全儲存 AI 金鑰（${maskKey(c.apiKey)} · ${c.persist === 'session' ? '僅限本次分頁' : '本機記住'} · 模型 ${c.model}）`);
      } catch (e) {
        alert(e.message || String(e));
      }
    };
    $l('lsAiClearKey').onclick = () => {
      clearAiConfig();
      $l('lsAiKey').value = '';
      syncAiKeyUI();
      setStat('🗑 已徹底清除本機儲存嘅 AI API Key（保持 100% 離線模式）。');
    };
    $l('lsAiGenFull').onclick = aiGenerateFullDraft;
    $l('lsAiReplaceLine').onclick = () => aiSuggestForSelection('line');
    $l('lsAiReplaceSlot').onclick = () => aiSuggestForSelection('slot');

    window.addEventListener('keydown', e => {
      if (!openFlag) return;
      if (e.code === 'Escape') { e.preventDefault(); if (isPlaying) stopPreview(); else close(); }
    });
  }

  function syncAiKeyUI() {
    const cfg = loadAiConfig();
    if ($l('lsAiBase')) $l('lsAiBase').value = cfg.baseUrl;
    if ($l('lsAiModel')) $l('lsAiModel').value = cfg.model;
    if ($l('lsAiSessionOnly')) $l('lsAiSessionOnly').checked = (cfg.persist !== 'local');
    if ($l('lsAiKeyStat')) {
      $l('lsAiKeyStat').textContent = cfg.apiKey ? (`✓ ${maskKey(cfg.apiKey)} (${cfg.persist === 'session' ? '分頁暫存' : '本機記住'})`) : '未設定（離線）';
      $l('lsAiKeyStat').style.color = cfg.apiKey ? '#6ee7b7' : '#94a3b8';
    }
  }

  function renderSummary() {
    const box = $l('lsScoreSummary');
    if (!box) return;
    let filled = 0, okC = 0, warnC = 0, errC = 0;
    for (const sl of flatSlots) {
      if (String(sl.text || '').trim()) {
        filled++;
        if (sl.eval.status === 'ok') okC++;
        else if (sl.eval.status === 'warn') warnC++;
        else if (sl.eval.status === 'err') errC++;
      }
    }
    const pct = filled ? Math.round(((okC + warnC * 0.5) / filled) * 100) : 0;
    box.innerHTML = `
      <span>共 <b>${phrases.length}</b> 句 · <b>${flatSlots.length}</b> 粒旋律音（已填 <b>${filled}</b> 字）</span>
      <span class="ls-pill ok">🟢 協音 ${okC}</span>
      <span class="ls-pill warn">🟡 微調 ${warnC}</span>
      <span class="ls-pill err">🔴 拗音 ${errC}</span>
      ${filled && curLang === 'yue' ? `<span class="ls-pill info">0243 協音度 ${pct}%</span>` : ''}
    `;
  }

  function renderPhrases() {
    const host = $l('lsPhrasesHost');
    if (!host) return;
    renderSummary();
    if (!phrases.length) {
      host.innerHTML = '<div style="padding:24px;text-align:center;color:#64748b">目前樂譜喺所選聲部未有音符 — 請先匯入樂譜、載入示範曲或喺流行作曲工作台錄一段旋律。</div>';
      return;
    }
    const rhymes = analyzeRhymes(phrases);
    const curPhIdx = (selGlobalIdx >= 0 && flatSlots[selGlobalIdx]) ? flatSlots[selGlobalIdx].pIdx : -1;

    host.innerHTML = phrases.map((ph, pIdx) => {
      const codes = ph.slots.map(s => s.code0243).join('');
      const rh = rhymes[pIdx];
      const rhHtml = rh
        ? `<span class="ls-rhyme-tag" style="background:${rh.bg};color:${rh.fg}">${rh.letter}韻 · ${esc(rh.label)}（${esc(rh.ch)}）</span>`
        : '<span class="ls-rhyme-empty" style="font-size:11px;color:#64748b">句尾未押韻</span>';

      const cellsHtml = ph.slots.map(sl => {
        const stCls = sl.eval.status === 'ok' ? 'st-ok' : sl.eval.status === 'warn' ? 'st-warn' : sl.eval.status === 'err' ? 'st-err' : '';
        const foot = sl.eval.status === 'err'
          ? `拗音(${sl.eval.info ? sl.eval.info.code : '?'})`
          : sl.eval.status === 'warn'
            ? `微調(${sl.eval.info ? sl.eval.info.code : '?'})`
            : sl.eval.info ? `${sl.eval.info.code}·${sl.eval.info.rhyme}` : (curLang === 'zh' ? sl.mando : '');
        const topCode = curLang === 'yue'
          ? `<span class="ls-c-0243 ls-t${sl.code0243}">${sl.code0243}</span>`
          : `<span class="ls-c-0243 ls-t4" style="font-size:9.5px;padding:0 3px">${esc(curLang === 'zh' ? sl.mando.slice(0, 2) : '♪')}</span>`;
        return `<div class="ls-cell ${stCls} ${sl.gIdx === selGlobalIdx ? 'sel' : ''}" data-gi="${sl.gIdx}" title="${esc(sl.eval.reason || ('建議 0243=' + sl.code0243))}">
          <div class="ls-cell-top"><span class="ls-c-arrow">${sl.arrow}</span>${topCode}</div>
          <div class="ls-c-pitch">${esc(sl.noteName)}</div>
          <input type="text" data-ginp="${sl.gIdx}" value="${esc(sl.text)}" maxlength="12" autocomplete="off">
          <div class="ls-cell-foot">${esc(foot)}</div>
        </div>${sl.breathAfter ? '<span class="ls-breath" title="樂句氣口／微停頓">V</span>' : ''}`;
      }).join('') + '<span class="ls-breath" title="句尾換氣位">V</span>';

      return `<div class="ls-phrase ${pIdx === curPhIdx ? 'sel-line' : ''}" data-pi="${pIdx}">
        <div class="ls-ph-head">
          <b>第 ${pIdx + 1} 句</b>
          <span>m${ph.bar0 + 1}–${ph.bar1 + 1}（${ph.slots.length} 字）</span>
          ${curLang === 'yue' ? `<span class="ls-ph-code">0243: ${codes}</span>` : ''}
          ${rhHtml}
          <span style="flex:1"></span>
          <button type="button" class="ls-btn" data-playph="${pIdx}" style="padding:3px 8px;font-size:11.5px">▶ 聽呢句</button>
        </div>
        <div class="ls-cells">${cellsHtml}</div>
      </div>`;
    }).join('');

    host.querySelectorAll('[data-playph]').forEach(btn => {
      btn.onclick = () => {
        const ph = phrases[+btn.dataset.playph];
        if (ph) playSlots(ph.slots);
      };
    });

    host.querySelectorAll('.ls-cell').forEach(cell => {
      cell.onclick = () => {
        const gi = +cell.dataset.gi;
        if (selGlobalIdx !== gi) {
          selGlobalIdx = gi;
          host.querySelectorAll('.ls-cell.sel').forEach(x => x.classList.remove('sel'));
          cell.classList.add('sel');
          host.querySelectorAll('.ls-phrase.sel-line').forEach(x => x.classList.remove('sel-line'));
          const pCard = cell.closest('.ls-phrase');
          if (pCard) pCard.classList.add('sel-line');
          renderSidePanel();
        }
      };
    });

    host.querySelectorAll('input[data-ginp]').forEach(inp => {
      let composing = false;
      inp.addEventListener('compositionstart', () => { composing = true; });
      inp.addEventListener('compositionend', () => {
        composing = false;
        commitInputValue(+inp.dataset.ginp, inp.value, true);
      });
      inp.onfocus = () => {
        selGlobalIdx = +inp.dataset.ginp;
        host.querySelectorAll('.ls-cell.sel').forEach(x => x.classList.remove('sel'));
        const cell = inp.closest('.ls-cell');
        if (cell) cell.classList.add('sel');
        renderSidePanel();
      };
      inp.oninput = () => {
        if (composing) return;
        commitInputValue(+inp.dataset.ginp, inp.value, false);
      };
      inp.onkeydown = e => {
        const gi = +inp.dataset.ginp;
        if (e.key === 'ArrowRight' || (e.key === 'Enter' && !composing)) {
          e.preventDefault();
          focusSlot(gi + 1);
        } else if (e.key === 'ArrowLeft' || (e.key === 'Backspace' && !inp.value)) {
          e.preventDefault();
          focusSlot(gi - 1);
        }
      };
    });
  }

  function updatePhraseDomInPlace(pIdx) {
    const host = $l('lsPhrasesHost');
    if (!host) return;
    const ph = phrases[pIdx];
    if (!ph) return;
    const rhymes = analyzeRhymes(phrases);
    renderSummary();
    // 更新每句押韻標籤（因為改句尾字可能影響同韻分組）
    phrases.forEach((p, idx) => {
      const pEl = host.querySelector(`.ls-phrase[data-pi="${idx}"]`);
      if (!pEl) return;
      const rh = rhymes[idx];
      const tag = pEl.querySelector('.ls-rhyme-tag, .ls-rhyme-empty');
      if (tag) {
        if (rh) {
          tag.className = 'ls-rhyme-tag';
          tag.style.background = rh.bg;
          tag.style.color = rh.fg;
          tag.textContent = `${rh.letter}韻 · ${rh.label}（${rh.ch}）`;
        } else {
          tag.className = 'ls-rhyme-empty';
          tag.style.background = '';
          tag.style.color = '#64748b';
          tag.textContent = '句尾未押韻';
        }
      }
    });
    // 原地更新本句各格嘅協音顏色燈與底部字樣（唔重建 input，iPad 虛擬鍵盤唔會彈走、光標唔會亂跳！）
    for (const sl of ph.slots) {
      const cell = host.querySelector(`.ls-cell[data-gi="${sl.gIdx}"]`);
      if (!cell) continue;
      cell.classList.remove('st-ok', 'st-warn', 'st-err');
      if (sl.eval.status === 'ok') cell.classList.add('st-ok');
      else if (sl.eval.status === 'warn') cell.classList.add('st-warn');
      else if (sl.eval.status === 'err') cell.classList.add('st-err');
      cell.title = sl.eval.reason || ('建議 0243=' + sl.code0243);
      const foot = sl.eval.status === 'err'
        ? `拗音(${sl.eval.info ? sl.eval.info.code : '?'})`
        : sl.eval.status === 'warn'
          ? `微調(${sl.eval.info ? sl.eval.info.code : '?'})`
          : sl.eval.info ? `${sl.eval.info.code}·${sl.eval.info.rhyme}` : (curLang === 'zh' ? sl.mando : '');
      const fEl = cell.querySelector('.ls-cell-foot');
      if (fEl) fEl.textContent = foot;
    }
  }

  function commitInputValue(gi, rawVal, autoAdvance) {
    if (!flatSlots[gi]) return;
    const val = String(rawVal || '').trim();
    if (curLang !== 'en' && val.length > 1 && [...val].every(c => CJK_RE.test(c))) {
      // 用戶喺一格入面貼咗或輸入法打出多粒中文字 → 自動順延填入後面格！
      const chars = [...val];
      chars.forEach((ch, off) => { if (flatSlots[gi + off]) flatSlots[gi + off].text = ch; });
      reEvaluateAll();
      renderPhrases();
      focusSlot(Math.min(flatSlots.length - 1, gi + chars.length));
      return;
    }
    flatSlots[gi].text = val;
    reEvaluateAll();
    updatePhraseDomInPlace(flatSlots[gi].pIdx);
    renderSidePanel();
    if (autoAdvance && val && gi + 1 < flatSlots.length) {
      focusSlot(gi + 1);
    }
  }

  function focusSlot(gi, keepPos) {
    if (gi < 0 || gi >= flatSlots.length) return;
    selGlobalIdx = gi;
    renderSidePanel();
    const inp = document.querySelector(`#lsPhrasesHost input[data-ginp="${gi}"]`);
    if (inp) {
      inp.focus();
      if (!keepPos) inp.select();
    }
  }

  function renderSidePanel() {
    const box = $l('lsSelInfo');
    if (!box) return;
    const sl = selGlobalIdx >= 0 ? flatSlots[selGlobalIdx] : null;
    if (!sl) {
      box.innerHTML = '點選左邊任何一格，即時睇 0243 聲調分析、拗音原因同離線協音字庫。';
      renderDictResults();
      return;
    }
    const badge = sl.eval.status === 'ok' ? '<span class="ls-pill ok">🟢 協音自然</span>'
      : sl.eval.status === 'warn' ? '<span class="ls-pill warn">🟡 微調可唱</span>'
      : sl.eval.status === 'err' ? '<span class="ls-pill err">🔴 拗音倒字</span>'
      : '<span class="ls-pill info">待填字</span>';

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
        <b>第 ${sl.pIdx + 1} 句第 ${sl.inIdx + 1} 字（m${sl.bar + 1} · ${esc(sl.noteName)}）</b>
        ${badge}
      </div>
      <div>建議 0243：<b>${esc(CODE_DESC[sl.code0243])}</b> ｜ 走向：<b>${sl.arrow}</b>（國語：${esc(sl.mando)}）</div>
      ${sl.text ? `<div style="margin-top:3px">目前填字：<b>${esc(sl.text)}</b>${sl.eval.info ? `（${sl.eval.info.jp} · ${sl.eval.info.code}聲 · ${esc(RHYME_LABEL[sl.eval.info.rhyme] || sl.eval.info.rhyme)}）` : ''}${(sl.eval.allReadings && sl.eval.allReadings.length > 1) ? `<div style="margin-top:2px;font-size:11.5px;color:#7dd3fc">🔀 多音字全部正音：${sl.eval.allReadings.map(r => `${r.jp}(${r.code}聲)`).join(' / ')}</div>` : ''}</div>` : ''}
      ${sl.eval.reason ? `<div style="margin-top:3px;color:${sl.eval.status === 'err' ? '#fca5a5' : sl.eval.status === 'warn' ? '#fcd34d' : '#8fe9ce'}">${esc(sl.eval.reason)}</div>` : ''}
    `;
    renderDictResults();
  }

  function renderDictResults() {
    const box = $l('lsDictResults');
    if (!box) return;
    const sl = selGlobalIdx >= 0 ? flatSlots[selGlobalIdx] : null;
    const tf = $l('lsToneFilter') ? $l('lsToneFilter').value : 'auto';
    const targetCode = tf === 'auto' ? (sl ? sl.code0243 : '4') : tf;
    const rf = $l('lsRhymeFilter') ? $l('lsRhymeFilter').value : 'all';
    const sq = $l('lsDictSearch') ? $l('lsDictSearch').value : '';

    const w2 = (tf === 'auto' && rf === 'all' && !sq && sl) ? getTwoCharSuggestions(sl.gIdx) : [];
    const singles = getOfflineCandidates(targetCode, rf, sq);

    let h = '';
    if (w2.length) {
      h += `<div style="width:100%;font-size:11px;color:#7dd3fc;margin-bottom:2px">✨ 2 字協音詞快選（${sl.code0243}${flatSlots[sl.gIdx + 1].code0243}）：</div>`;
      h += w2.map(w => `<button type="button" class="ls-word-chip w2" data-pick2="${esc(w)}">${esc(w)}</button>`).join('');
    }
    h += `<div style="width:100%;font-size:11px;color:#94a3b8;margin-top:${w2.length ? '6px' : '0'}">單字快選（0243=${targetCode} 聲${rf !== 'all' ? ' · ' + (RHYME_LABEL[rf] || rf) : ''}）：</div>`;
    if (!singles.length) {
      h += '<span style="font-size:12px;color:#64748b">此篩選條件下未有字詞，可轉「全部韻母」試試。</span>';
    } else {
      h += singles.map(ch => {
        const rds = CHAR_READINGS.get(ch) || [];
        const inf = rds.find(r => r.code === targetCode && (rf === 'all' || r.rhyme === rf)) || rds.find(r => r.code === targetCode) || rds[0] || CHAR_INFO.get(ch);
        const polyNote = rds.length > 1 ? '（多音字：' + rds.map(r => r.jp).join('/') + '）' : '';
        return `<button type="button" class="ls-word-chip" data-pick1="${esc(ch)}" title="${inf ? inf.jp + ' · ' + (RHYME_LABEL[inf.rhyme] || inf.rhyme) + polyNote : ''}">${esc(ch)}<small>${inf ? inf.rhyme : ''}</small></button>`;
      }).join('');
    }
    box.innerHTML = h;

    box.querySelectorAll('[data-pick1]').forEach(btn => {
      btn.onclick = () => {
        if (selGlobalIdx < 0 || !flatSlots[selGlobalIdx]) return;
        flatSlots[selGlobalIdx].text = btn.dataset.pick1;
        reEvaluateAll();
        renderPhrases();
        focusSlot(Math.min(flatSlots.length - 1, selGlobalIdx + 1));
      };
    });
    box.querySelectorAll('[data-pick2]').forEach(btn => {
      btn.onclick = () => {
        if (selGlobalIdx < 0 || !flatSlots[selGlobalIdx]) return;
        const w = btn.dataset.pick2;
        if (flatSlots[selGlobalIdx]) flatSlots[selGlobalIdx].text = w[0];
        if (flatSlots[selGlobalIdx + 1]) flatSlots[selGlobalIdx + 1].text = w[1];
        reEvaluateAll();
        renderPhrases();
        focusSlot(Math.min(flatSlots.length - 1, selGlobalIdx + 2));
      };
    });
  }

  function renderAll() {
    renderPhrases();
    renderSidePanel();
  }

  function open() {
    if (!S.arr) {
      alert('請先匯入樂譜、打開示範曲或用流行作曲工作台錄一段旋律，再打開「✍️ 填詞與 0243 協音室」。');
      return;
    }
    buildUI();
    const vs = pitchedVoiceList();
    const sel = $l('lsVoice');
    sel.innerHTML = vs.map(v => `<option value="${esc(v.k)}">${esc(v.label)}</option>`).join('');
    if (!vs.some(v => v.k === curVoice)) curVoice = pickDefaultVoice();
    sel.value = curVoice;
    $l('lsVerse').value = String(curVerse);
    $l('lsLang').value = curLang;
    $l('lsPhraseGap').value = String(phraseGapSteps);

    syncAiKeyUI();
    extractPhrasesFromScore();
    openFlag = true;
    $l('lsDlg').hidden = false;
    renderAll();
  }

  function close() {
    stopPreview();
    openFlag = false;
    if ($l('lsDlg')) $l('lsDlg').hidden = true;
  }

  const triggerBtn = $l('btnLyricStudio');
  if (triggerBtn) triggerBtn.onclick = open;

  return {
    open,
    close,
    get isOpen() { return openFlag; },
    lookupChar,
    lookupCharReadings,
    mapPhraseTo0243,
    evaluateCantopopPhrase,
    analyzeRhymes,
    _dictSize: () => CHAR_INFO.size,
    _polyphoneCount: () => [...CHAR_READINGS.values()].filter(v => v.length > 1).length,
    _poeticSize: () => POETIC_2_STR.split(' ').length
  };
})();
