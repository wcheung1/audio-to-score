/* Music Editor v69 自動編曲引擎（風格和弦進行與多樂器織體） */
/* ==ARR START== */
/* 自動編曲：旋律 → 和弦進行（Viterbi）→ 色彩和弦 / 低音線 → 各樂器伴奏型。純運算，唔掂 DOM，可以喺 Node 測試。
   時間單位：四分音符（q）。旋律輸入：[{pitch, qs, qe}]（單音）。 */
const Arranger = (() => {
  const mod=(a,n)=>((a%n)+n)%n;
  function rng(seed){ let s=(seed>>>0)||123456789; return ()=>{ s^=s<<13; s>>>=0; s^=s>>>17; s^=s<<5; s>>>=0; return s/4294967296; }; }

  /* ---------- 和弦字典：後綴 → 相對根音嘅音程 ---------- */
  const Q={'':[0,4,7], m:[0,3,7], '7':[0,4,7,10], maj7:[0,4,7,11], m7:[0,3,7,10], sus4:[0,5,7], sus2:[0,2,7], add9:[0,4,7,14], madd9:[0,3,7,14],
    m9:[0,3,7,10,14], maj9:[0,4,7,11,14], '9':[0,4,7,10,14], '7sus4':[0,5,7,10], m6:[0,3,7,9], '6':[0,4,7,9], dim:[0,3,6], m7b5:[0,3,6,10], '6/9':[0,4,7,9,14],
    // 高階延伸 / 變化和弦
    '13':[0,4,7,10,14,21], '11':[0,7,10,14,17], m11:[0,3,7,10,14,17], '9sus4':[0,5,7,10,14], '7b9':[0,4,7,10,13], '7#9':[0,4,7,10,15], '7#11':[0,4,7,10,14,18],
    '7b13':[0,4,7,10,20], '7#5':[0,4,8,10], aug:[0,4,8], dim7:[0,3,6,9], mmaj7:[0,3,7,11], 'maj7#11':[0,4,7,11,14,18], '13b9':[0,4,10,13,21], 'm6/9':[0,3,7,9,14]};
  const KIND={'':'major', m:'minor', '7':'dominant', maj7:'major-seventh', m7:'minor-seventh', sus4:'suspended-fourth', sus2:'suspended-second', add9:'major',
    madd9:'minor', m9:'minor-ninth', maj9:'major-ninth', '9':'dominant-ninth', '7sus4':'dominant', m6:'minor-sixth', '6':'major-sixth', dim:'diminished', m7b5:'half-diminished', '6/9':'major-sixth',
    '13':'dominant-13th', '11':'dominant-11th', m11:'minor-11th', '9sus4':'dominant', '7b9':'dominant', '7#9':'dominant', '7#11':'dominant', '7b13':'dominant', '7#5':'augmented-seventh',
    aug:'augmented', dim7:'diminished-seventh', mmaj7:'major-minor', 'maj7#11':'major-seventh', '13b9':'dominant-13th', 'm6/9':'minor-sixth'};

  /* ---------- 功能和弦（相對主音）---------- */
  const FUN={
    major:{ I:[0,''], ii:[2,'m'], iii:[4,'m'], IV:[5,''], V:[7,''], vi:[9,'m'], 'V/vi':[4,'7'], 'V/ii':[9,'7'], 'V/V':[2,'7'], iv:[5,'m'], bVII:[10,''], bVI:[8,''] },
    minor:{ i:[0,'m'], iv:[5,'m'], v:[7,'m'], V:[7,'7'], VI:[8,''], III:[3,''], VII:[10,''], 'ii°':[2,'dim'], IV:[5,''], 'V/III':[10,'7'] }
  };
  // 和弦進行習慣（下一個和弦嘅機率）；冇寫嘅 = 好細機會
  const T_POP={
    I:{I:.08,ii:.1,iii:.06,IV:.27,V:.24,vi:.22,'V/vi':.02,'V/V':.01},
    ii:{V:.55,IV:.08,iii:.08,vi:.06,I:.08,'V/V':.0,ii:.08},
    iii:{vi:.45,IV:.35,ii:.08,I:.04,iii:.05},
    IV:{V:.34,I:.26,ii:.08,iii:.08,vi:.1,IV:.08,iv:.03},
    V:{I:.48,vi:.26,IV:.1,iii:.06,V:.08},
    vi:{IV:.34,ii:.16,iii:.1,V:.2,I:.08,vi:.1},
    'V/vi':{vi:.85,IV:.08}, 'V/ii':{ii:.8,V:.1}, 'V/V':{V:.85,ii:.05}, iv:{I:.7,V:.15,bVII:.05}, bVII:{I:.5,IV:.3,V:.1}, bVI:{bVII:.5,V:.3,I:.15}
  };
  // 周杰倫式抒情：卡農（I–V–vi–iii–IV–I–IV–V）、4536251、副屬和弦、借用小調 iv，和弦轉得密
  const T_JAY={
    I:{V:.3,vi:.16,IV:.18,iii:.08,ii:.08,'V/vi':.08,I:.04,'V/ii':.03,bVII:.02},
    ii:{V:.55,iii:.1,I:.08,IV:.08,'V/V':.0,ii:.05},
    iii:{vi:.36,IV:.42,ii:.08,'V/ii':.06},
    IV:{V:.28,I:.2,iii:.14,iv:.12,ii:.1,IV:.06,vi:.06},
    V:{vi:.32,I:.34,iii:.16,IV:.08,'V/vi':.04},
    vi:{iii:.26,IV:.24,ii:.16,V:.14,I:.08,'V/V':.04},
    'V/vi':{vi:.9}, 'V/ii':{ii:.85,V:.05}, 'V/V':{V:.85}, iv:{I:.7,V:.15,iii:.08}, bVII:{I:.4,IV:.4}, bVI:{bVII:.5,V:.3}
  };
  // 中國風：五聲音階、vi–IV–V–I、I–V–vi–iii–IV–I–IV–V，少用屬七同副屬和弦
  const T_CN={
    I:{V:.22,vi:.24,IV:.24,iii:.12,ii:.08,I:.06},
    ii:{V:.45,vi:.15,iii:.15,IV:.1},
    iii:{vi:.45,IV:.4,ii:.1},
    IV:{V:.32,I:.26,iii:.12,vi:.14,ii:.1},
    V:{vi:.34,I:.36,iii:.12,IV:.12},
    vi:{IV:.3,iii:.18,V:.2,ii:.14,I:.12},
    'V/vi':{vi:.9}, 'V/ii':{ii:.9}, 'V/V':{V:.9}, iv:{I:.8}, bVII:{I:.5,IV:.4}, bVI:{bVII:.5,V:.4}
  };
  const T_MIN={
    i:{iv:.24,VI:.2,V:.16,VII:.14,III:.1,v:.06,i:.06,'ii°':.02},
    iv:{V:.3,i:.24,VII:.16,VI:.1,v:.08,iv:.06},
    v:{VI:.3,i:.3,iv:.2},
    V:{i:.6,VI:.25},
    VI:{VII:.3,iv:.2,III:.15,V:.15,i:.12,'ii°':.04},
    III:{VI:.3,VII:.2,iv:.25,i:.1,'V/III':.0},
    VII:{III:.35,i:.3,VI:.15,V:.1},
    'ii°':{V:.8}, IV:{V:.3,i:.4,VII:.2}, 'V/III':{III:.9}
  };
  const TRANS={pop:T_POP, jay:T_JAY, cn:T_CN};

  /* ---------- 風格 ---------- */
  const STYLES={
    ballad:{name:'流行抒情', desc:'鋼琴分解和弦＋弦樂鋪底，副歌加入低音同輕鼓。', trans:'pop', rate:2, slash:[.55,.7,.6], piano:'arp8', bass:'long', drums:'ballad', pedal:true,
      inst:{strings:true,bass:true,drums:true}, colors:{I:[['',.7],['add9',.3]], IV:[['',.6],['maj7',.4]], ii:[['m',.5],['m7',.5]], V:[['',.8],['sus4',.2]], vi:[['m',.8],['m7',.2]], iii:[['m',.7],['m7',.3]]}},
    terence:{name:'林家謙式・留白抒情', desc:'廣東歌精緻留白美學：大量 Maj7 / Add9 / sus2 與級進斜線低音，主歌鋼琴疏落留白呼吸感，副歌推入暖厚弦樂與輕柔律動（配合段落能量更出色）。', trans:'jay', rate:2, slash:[.18,.48,.25], piano:'minimal', bass:'soft', drums:'minimal', pedal:true, intro:4, outro:true,
      inst:{strings:true,bass:true,drums:true},
      colors:{I:[['maj7',.45],['add9',.35],['sus2',.2]], IV:[['maj7',.65],['add9',.25],['6',.1]], ii:[['m9',.55],['m7',.45]], iii:[['m7',.7],['madd9',.3]], V:[['7sus4',.45],['sus4',.3],['add9',.25]], vi:[['m9',.45],['m7',.35],['madd9',.2]],
        'V/vi':[['7',1]], 'V/ii':[['7',1]], 'V/V':[['9',.6],['7',.4]], iv:[['m6',.65],['m7',.35]]}},
    jay:{name:'周杰倫式・鋼琴抒情', desc:'卡農式下行低音（C–G/B–Am–Em/G–F–C/E）、maj7 / add9 / sus4 色彩、副屬和弦同借用小調 IVm；鋼琴前奏、16 分音符分解和弦，副歌弦樂＋R&B 慢鼓。', trans:'jay', rate:2, slash:[.22,.55,.3], piano:'arpOpen', bass:'long', drums:'jayBallad', pedal:true, intro:4, outro:true,
      inst:{strings:true,bass:true,drums:true},
      colors:{I:[['add9',.45],['',.3],['maj7',.25]], IV:[['maj7',.6],['add9',.25],['',.15]], ii:[['m7',.75],['m9',.25]], iii:[['m7',.6],['m',.4]], V:[['',.45],['sus4',.35],['7sus4',.2]], vi:[['m7',.45],['m',.35],['madd9',.2]],
        'V/vi':[['7',1]], 'V/ii':[['7',1]], 'V/V':[['7',.6],['',.4]], iv:[['m',.6],['m6',.4]]}},
    jaycn:{name:'周杰倫式・中國風', desc:'五聲音階和聲（vi–IV–V–I、sus2 / sus4、少用屬七），古箏琶音同滑音、笛子填空位、二胡同旋律齊奏，配輕柔鼓。', trans:'cn', rate:1, slash:[.6,.75,.5], piano:'cnArp', bass:'long', drums:'cn', pedal:true, intro:4, outro:true, penta:true,
      inst:{strings:true,bass:true,drums:true,koto:true,flute:true,erhu:true},
      colors:{I:[['add9',.45],['sus2',.25],['',.3]], IV:[['add9',.5],['',.5]], ii:[['m7',.7],['m',.3]], iii:[['m7',.6],['m',.4]], V:[['sus4',.5],['',.5]], vi:[['m7',.6],['m',.4]], iv:[['m',1]]}},
    jayrnb:{name:'周杰倫式・R&B', desc:'七和弦 / 九和弦（maj9、m9、9）、切分節奏、電鋼琴同低音結他律動，R&B 鼓。', trans:'jay', rate:2, slash:[.4,.6,.5], piano:'rnbComp', bass:'rnb', drums:'rnb', pedal:false, intro:2, outro:true,
      inst:{bass:true,drums:true,epiano:true},
      colors:{I:[['maj9',.5],['maj7',.3],['6/9',.2]], IV:[['maj9',.5],['maj7',.5]], ii:[['m9',.6],['m7',.4]], iii:[['m7',1]], V:[['9',.4],['7sus4',.35],['7',.25]], vi:[['m9',.5],['m7',.5]], 'V/vi':[['7',1]], 'V/ii':[['7',1]], 'V/V':[['9',1]], iv:[['m6',.5],['m7',.5]]}},
    rock:{name:'搖滾 / 流行 8 Beat', desc:'強力和弦、8 分音符低音同鼓，直接有力。', trans:'pop', rate:1, slash:[.9,1.2,1], piano:'block8', bass:'eighths', drums:'rock', pedal:false,
      inst:{bass:true,drums:true,guitar:true}, colors:{V:[['',.8],['sus4',.2]]}},
    waltz:{name:'華爾茲（3/4）', desc:'低音＋兩下和弦（嘭–恰–恰）。', trans:'pop', rate:1, slash:[.8,1.2,.9], piano:'waltz', bass:'one', drums:'waltz', pedal:false, meter:3,
      inst:{strings:true}, colors:{V:[['',.6],['7',.4]]}},
    bossa:{name:'Bossa Nova', desc:'巴西切分節奏、maj7 / m7 / 7 和弦、尼龍結他、拍邊鼓。', trans:'pop', rate:2, slash:[1.5,1.5,1.5], piano:'bossa', bass:'bossa', drums:'bossa', pedal:false,
      inst:{bass:true,drums:true,guitar:true},
      colors:{I:[['maj7',.7],['6/9',.3]], IV:[['maj7',1]], ii:[['m7',1]], iii:[['m7',1]], V:[['7',.6],['9',.4]], vi:[['m7',1]], 'V/vi':[['7',1]], 'V/ii':[['7',1]], 'V/V':[['7',1]]}},
    classical:{name:'古典（Alberti 低音）', desc:'莫扎特式分解和弦（低–高–中–高），I–IV–V–I 功能和聲。', trans:'pop', rate:1, slash:[.6,1.2,.9], piano:'alberti', bass:'none', drums:'none', pedal:false,
      inst:{}, colors:{V:[['',.6],['7',.4]]}},
  };
  const INSTR={ // 樂器 → GM 音色、中文名、音域
    piano:{program:0, name:'Piano accompaniment', zh:'鋼琴伴奏'},
    strings:{program:48, name:'String section', zh:'弦樂', lo:50, hi:69, vol:-11},
    bass:{program:33, name:'Bass', zh:'低音結他', lo:28, hi:50, vol:-3},
    drums:{program:0, drum:true, name:'Drums', zh:'鼓', vol:-7},
    guitar:{program:24, name:'Acoustic guitar', zh:'木結他', lo:40, hi:67, vol:-8},
    epiano:{program:4, name:'Electric piano', zh:'電鋼琴', lo:52, hi:72, vol:-7},
    koto:{program:107, name:'Zither', zh:'古箏', lo:55, hi:88, vol:-6},
    flute:{program:75, name:'Pan flute', zh:'笛子', lo:67, hi:93, vol:-7},
    erhu:{program:110, name:'Fiddle', zh:'二胡', lo:55, hi:88, vol:-9},
  };

  // 小調嘅色彩和弦（抒情：Am7、Fmaj7、Dm7、E7sus4…）
  const MINOR_COLORS={
    terence:{i:[['m9',.45],['m7',.35],['madd9',.2]], iv:[['m9',.5],['m7',.5]], VI:[['maj7',.7],['add9',.3]], III:[['maj7',.5],['add9',.5]], VII:[['sus4',.45],['add9',.35],['',.2]], V:[['7sus4',.5],['7',.35],['',.15]], v:[['m7',1]]},
    jay:{i:[['m',.4],['m7',.35],['madd9',.25]], iv:[['m7',.6],['m',.4]], VI:[['maj7',.6],['',.4]], III:[['add9',.4],['',.6]], VII:[['',.6],['sus4',.4]], V:[['7',.5],['7sus4',.3],['',.2]], v:[['m7',1]]},
    jaycn:{i:[['m',.5],['m7',.5]], iv:[['m7',.5],['m',.5]], VI:[['add9',.5],['',.5]], III:[['',.6],['sus2',.4]], VII:[['sus4',.5],['',.5]], v:[['m7',1]]},
    jayrnb:{i:[['m9',.5],['m7',.5]], iv:[['m9',.5],['m7',.5]], VI:[['maj9',.5],['maj7',.5]], III:[['maj7',1]], VII:[['7sus4',.5],['',.5]], V:[['7',.6],['9',.4]], v:[['m7',1]]},
    ballad:{i:[['m',.7],['m7',.3]], VI:[['',.6],['maj7',.4]], V:[['',.5],['7',.5]]},
    bossa:{i:[['m7',1]], iv:[['m7',1]], VI:[['maj7',1]], III:[['maj7',1]], V:[['7',1]], VII:[['7',1]]},
  };
  /* ---------- 指定和弦進行（預設以 C 大調 / A 小調寫，用嘅時候移去目標調）---------- */
  const PROGS={
    terenceMinimal:{name:'林家謙式留白：Cmaj7–G/B–Am9–Em7/G–Fmaj7–Fm6–Dm9–G7sus4', bars:'Cmaj7 G/B | Am9 Em7/G | Fmaj7 Cadd9/E | Dm9 G7sus4 | Cmaj7 G/B | Am7 Gm7 C9 | Fmaj7 Fm6 | Dm7 G9sus4'},
    terenceFloat:{name:'廣東歌空氣感：Fmaj7–G6–Em7–Am9–Dm9–G7sus4–Cmaj7', bars:'Fmaj7 | G6 | Em7 | Am9 | Dm9 | G7sus4 | Cmaj7 | Csus2 C'},
    jayCanon:{name:'周杰倫式卡農：C–G/B–Am–Em/G–F–C/E–Dm7–G', bars:'Cadd9 G/B | Am7 Em7/G | Fmaj7 C/E | Dm7 G7sus4'},
    jayIVm:{name:'抒情＋借用 IVm：C–Em/B–Am–Am/G–F–Fm–C/E–G', bars:'Cadd9 | Em7/B | Am7 | Am7/G | Fmaj7 | Fm6 | C/E | Gsus4 G'},
    royal:{name:'4536251：F–G–Em–Am–Dm–G–C', bars:'Fmaj7 G | Em7 Am7 | Dm7 G7 | Cadd9 C'},
    cn:{name:'中國風：Am–F–G–C（vi–IV–V–I）', bars:'Am | F | G | C | Am | Fadd9 | Gsus4 G | Am'},
    pop1564:{name:'流行 1–5–6–4：C–G–Am–F', bars:'C | G | Am | F'},
    doowop:{name:'1–6–4–5：C–Am–F–G', bars:'C | Am | F | G'},
    minorBallad:{name:'小調抒情：Am–F–C–G', bars:'Am | F | C | G'},
    minorCad:{name:'小調：Am–Dm–E7–Am', bars:'Am | Dm | E7 | Am'},
    rnb:{name:'R&B：Fmaj9–Em7–Dm9–G9', bars:'Fmaj9 | Em7 | Dm9 | G9'},
    jayCliche:{name:'半音下行（line cliché）：Am–Am(maj7)/G#–Am7/G–D/F#–F', bars:'Am | Ammaj7/G# | Am7/G | D9/F# | Fmaj7 | Em7 A7b9 | Dm9 | G7sus4 G7'},
    jayChrom:{name:'下行低音＋副屬：C–G/B–Gm/Bb–A7–Dm–Fm6…', bars:'Cadd9 | G/B | Gm7/Bb A7b9 | Dm9 Dm7/C | Bm7b5 E7b9 | Am7 Am7/G | Fmaj7 Fm6 | Cadd9/G G7sus4'},
  };
  const NOTE={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  const SUF_ALIAS={M7:'maj7',ma7:'maj7',Maj7:'maj7','Δ':'maj7','Δ7':'maj7',min:'m','-':'m',min7:'m7','-7':'m7',sus:'sus4','ø':'m7b5','ø7':'m7b5','m7-5':'m7b5',M9:'maj9',maj:'',M:'',add2:'add9',madd2:'madd9',
    '°':'dim','o':'dim','°7':'dim7','o7':'dim7','+':'aug','+5':'aug','7+5':'7#5','7+':'7#5',aug7:'7#5','m(maj7)':'mmaj7',mM7:'mmaj7',mMaj7:'mmaj7','m(M7)':'mmaj7',
    '7(b9)':'7b9','7-9':'7b9','7(#9)':'7#9','7+9':'7#9','7(#11)':'7#11','7+11':'7#11','7(b13)':'7b13','maj7(#11)':'maj7#11','M7#11':'maj7#11','9sus':'9sus4','7sus':'7sus4',
    '69':'6/9','m69':'m6/9','add11':'sus4','13(b9)':'13b9','mM9':'m9'};
  // 「C」「G/B」「Am7」「Fmaj7」「Gsus4」「Bb」「F#m7b5」「C6/9」→ {root, suf, bass}
  function parseChord(str){
    str=String(str).trim(); if(!str) return null; let body=str, slash=null;
    if(!/6\/9/.test(str) && str.includes('/')){ [body, slash]=str.split('/'); }
    else if(/6\/9\//.test(str)){ const i=str.lastIndexOf('/'); body=str.slice(0,i); slash=str.slice(i+1); }
    const m=body.match(/^([A-Ga-g])([#b♯♭]?)(.*)$/); if(!m) return null;
    const root=mod(NOTE[m[1].toUpperCase()]+(/[#♯]/.test(m[2])?1:/[b♭]/.test(m[2])?-1:0),12);
    let suf=m[3]||''; if(SUF_ALIAS[suf]!=null) suf=SUF_ALIAS[suf]; if(Q[suf]==null) suf=suf.startsWith('m')&&!suf.startsWith('maj')?'m':suf.includes('7')?'7':'';
    let bass=root; if(slash){ const b=slash.match(/^([A-Ga-g])([#b♯♭]?)$/); if(b) bass=mod(NOTE[b[1].toUpperCase()]+(/[#♯]/.test(b[2])?1:/[b♭]/.test(b[2])?-1:0),12); }
    return {root, suf, bass};
  }
  // 文字（小節用 | 分開）→ [[{root,suf,bass},…], …]；shift = 移幾多個半音
  function parseProgression(text, shift=0){
    const bars=String(text).split('|').map(b=>b.trim()).filter(Boolean).map(b=>b.split(/\s+/).map(parseChord).filter(Boolean)
      .map(c=>({root:mod(c.root+shift,12), suf:c.suf, bass:mod(c.bass+shift,12)})));
    return bars.filter(b=>b.length);
  }
  // 將和弦進行鋪滿 nBars 小節（循環）
  function expandProgression(prog, nBars, B){
    const out=[]; for(let bar=0; bar<nBars; bar++){ const cs=prog[bar%prog.length]; const L=B/cs.length;
      cs.forEach((c,k)=>out.push({q0:bar*B+k*L, q1:bar*B+(k+1)*L, bar, root:c.root, suf:c.suf, bass:c.bass, fn:'given'})); }
    return out;
  }
  /* ---------- 工具 ---------- */
  function scalePcs(key){ return (key.mode==='minor'?[0,2,3,5,7,8,10,11]:[0,2,4,5,7,9,11]).map(i=>(i+key.tonic)%12); }
  function chordPcs(root, suf){ return (Q[suf]||Q['']).map(i=>(root+i)%12); }
  function triadOf(suf){ return suf.startsWith('m')&&!suf.startsWith('maj')?'m':suf==='dim'||suf==='m7b5'?'dim':suf.startsWith('sus')||suf==='7sus4'?'sus':''; }
  const pick=(list,r)=>{ let x=r(), acc=0; for(const [v,p] of list){ acc+=p; if(x<=acc) return v; } return list[list.length-1][0]; };

  /* ---------- ① 和弦進行 ---------- */
  // slot：一個和弦嘅時間格（四分音符）；rate = 每小節幾多個和弦
  function harmonize(mel, o){
    const key=o.key, B=o.B, mode=key.mode==='minor'?'minor':'major', F=FUN[mode];
    const T=mode==='minor'?T_MIN:(TRANS[o.trans]||T_POP);
    const funcs=Object.keys(F);
    const endQ=Math.max(...mel.map(n=>n.qe)), bars=Math.max(1,Math.ceil(endQ/B-1e-9));
    const per=o.rate===2 && B%2===0 ? 2 : 1, L=B/per;
    const slots=[]; for(let b=0;b<bars;b++) for(let k=0;k<per;k++) slots.push({q0:b*B+k*L, q1:b*B+(k+1)*L, bar:b});
    const scale=new Set(scalePcs(key));
    // 樂句尾：長音（≥1.5 拍）或者之後休息 ≥ 1 拍
    const phraseEnd=new Set();
    mel.forEach((n,i)=>{ const nx=mel[i+1]; if((nx?nx.qs-n.qe>=1:true) || n.qe-n.qs>=1.5*(B===3?1:1)){ const s=slots.findIndex(s=>n.qs>=s.q0-1e-9 && n.qs<s.q1-1e-9); if(s>=0) phraseEnd.add(s); } });
    // 每格嘅「旋律適合度」
    const fit=(s, root, suf, fn)=>{
      const pcs=new Set(chordPcs(root,suf)); const tri=chordPcs(root,suf).slice(0,3);
      let sw=0, sc=0;
      for(const n of mel){ const a=Math.max(n.qs,s.q0), b=Math.min(n.qe,s.q1); if(b<=a) continue;
        const strong=Math.abs(n.qs-s.q0)<1e-6?2:Math.abs(n.qs-Math.round(n.qs))<1e-6?1.2:0.7;
        const w=Math.min(b-a,2)*strong; const pc=mod(n.pitch,12); sw+=w;
        let v; if(tri.includes(pc)) v=1; else if(pcs.has(pc)) v=0.55;
        else { const rel=mod(pc-root,12); const tension=(rel===2||rel===9||(rel===11&&!suf.startsWith('m'))||rel===5&&suf.startsWith('m'));
          v = (o.colorful && tension) ? 0.1 : (strong>=1.2 && b-a>=0.75 ? -1.1 : -0.35); }
        sc+=w*v; }
      return sw? sc/sw : 0;
    };
    const lp=(a,b)=>Math.log(((T[a]||{})[b]||0)+0.015);
    const N=slots.length; const score=[], back=[];
    for(let s=0;s<N;s++){ score.push({}); back.push({});
      for(const f of funcs){ const [r,suf]=F[f]; const root=(key.tonic+r)%12;
        let u=3*fit(slots[s],root,suf,f);
        // 調外和弦（副屬和弦、借用和弦）要有理由先用：旋律有佢嗰粒「調外音」就加分，冇就扣分
        if(['V/vi','V/ii','V/V','iv','bVII','bVI','V/III'].includes(f)){
          const pcs=chordPcs(root,suf), out=pcs.filter(pc=>!scale.has(pc));
          const has=mel.some(n=>n.qe>slots[s].q0 && n.qs<slots[s].q1 && out.includes(mod(n.pitch,12)));
          u+= has ? 0.6 : -(o.trans==='jay'?0.6:1.2) - (s===0?1:0); }
        if(f==='ii°') u-=0.8;
        if(f==='iii' && o.trans==='pop') u-=0.15;
        if(s===N-1) u+= (f==='I'||f==='i')?3:-1;
        else if(phraseEnd.has(s)) u+= (f==='I'||f==='i')?0.6:(f==='V'||f==='IV')?0.35:(f==='vi'||f==='VI')?0.2:0;
        if(s===0) u+= (f==='I'||f==='i')?1.5:(f==='vi'||f==='IV'||f==='VI')?0.3:0;
        if(s===0){ score[s][f]=u; continue; }
        let best=-1e9, bf=null;
        for(const g of funcs){
          // 同一小節入面唔轉和弦好自然；跨小節停喺同一個和弦就按習慣、再扣少少
          let v=score[s-1][g]+(g===f && slots[s].bar===slots[s-1].bar ? Math.log(0.4) : lp(g,f));
          if(g===f && slots[s].bar!==slots[s-1].bar) v-=0.3;
          if(v>best){ best=v; bf=g; } }
        score[s][f]=u+best; back[s][f]=bf; }
    }
    let cur=funcs.reduce((a,b)=>score[N-1][a]>score[N-1][b]?a:b); const seq=[cur];
    for(let s=N-1;s>0;s--){ cur=back[s][cur]; seq.unshift(cur); }
    // 重複嘅旋律小節 → 用返同一組和弦（歌曲結構一致）
    const barSig=b=>mel.filter(n=>n.qs>=b*B-1e-9 && n.qs<(b+1)*B-1e-9).map(n=>(n.qs-b*B).toFixed(2)+':'+n.pitch).join(',');
    const sigs=Array.from({length:bars},(_,b)=>barSig(b));
    for(let b=1;b<bars;b++){ if(!sigs[b] || sigs[b].split(',').length<2) continue; const a=sigs.indexOf(sigs[b]); if(a>=0 && a<b && b<bars-1)
      for(let k=0;k<per;k++) seq[b*per+k]=seq[a*per+k]; }
    return slots.map((s,i)=>({...s, fn:seq[i], root:(key.tonic+F[seq[i]][0])%12, base:F[seq[i]][1]}));
  }

  /* ---------- ② 色彩、sus4 解決、轉位低音 ---------- */
  function colorize(slots, mel, o, r){
    const st=o.style, out=[];
    const melIn=(a,b)=>mel.filter(n=>n.qe>a+1e-9 && n.qs<b-1e-9);
    for(let i=0;i<slots.length;i++){
      const s=slots[i], nx=slots[i+1];
      // 同上一格一樣 → 併埋
      if(out.length && out[out.length-1].fn===s.fn && out[out.length-1].bar===s.bar){ out[out.length-1].q1=s.q1; continue; }
      let suf=s.base;
      const list=(o.key.mode==='minor' ? (st.colorsMinor||MINOR_COLORS[o.styleId]||{}) : (st.colors||{}))[s.fn];
      if(list && !s.base.includes('7') && s.base!=='dim'){ suf=pick(list,r); if(triadOf(suf)!==triadOf(s.base) && !(triadOf(suf)==='sus')) suf=s.base; }
      if(s.base==='7' && list) suf=pick(list,r);
      // 色彩音唔可以同旋律嘅長音撞（小二度）
      const ms=melIn(s.q0,s.q1); const pcs=chordPcs(s.root,suf);
      const clash=ms.some(n=>{ if(n.qe-n.qs<0.75) return false; const pc=mod(n.pitch,12); return pcs.some(c=>mod(c-pc,12)===1||mod(pc-c,12)===1) && !pcs.includes(pc); });
      const susClash=suf.includes('sus') && ms.some(n=>{ const rel=mod(n.pitch-s.root,12); return rel===3||rel===4; });
      if(clash||susClash) suf=s.base==='7'?'7':s.base;
      // V → I：前半 sus4、後半 V（「Gsus4 → G」）
      if((s.fn==='V') && nx && (nx.fn==='I'||nx.fn==='i') && s.q1-s.q0>=2 && st.colors && st.colors.V && st.colors.V.some(([v])=>v.includes('sus')) && !susClash && !ms.some(n=>{ const rel=mod(n.pitch-s.root,12); return (rel===3||rel===4) && n.qs<(s.q0+s.q1)/2; }) && r()<0.55){
        const mid=(s.q0+s.q1)/2; out.push({...s, q1:mid, suf:'sus4'}); out.push({...s, q0:mid, suf:s.base==='7'?'7':(suf==='sus4'?'':suf)}); continue; }
      out.push({...s, suf});
    }
    // 低音（轉位）：動態規劃，鍾意級進（周杰倫式：下行級進加分）
    const [c3,c5,c7]=st.slash||[.6,.9,.7];
    const opts=out.map((c,i)=>{ const iv=Q[c.suf]||Q['']; const third=iv.find(x=>x===3||x===4), fifth=iv.includes(7)?7:iv.includes(6)?6:null, sev=iv.find(x=>x===10||x===11);
      const L=[[0,0]]; if(i>0 && i<out.length-1){ if(third!=null) L.push([third,c3]); if(fifth!=null) L.push([fifth,c5]); if(sev!=null) L.push([sev,c7]); }
      return L.map(([iv,cost])=>({pc:(c.root+iv)%12, cost})); });
    const dp=[opts[0].map(x=>({c:x.cost,b:-1}))];
    for(let i=1;i<out.length;i++){ dp.push(opts[i].map(x=>{ let best=1e9,bi=0; opts[i-1].forEach((y,j)=>{ let d=mod(x.pc-y.pc,12); if(d>6) d-=12;
          let m=d===0?0.25:Math.abs(d)<=2?0:Math.abs(d)<=4?0.3:Math.abs(d)===5?0.12:0.55;
          if(o.styleId==='jay' && (d===-1||d===-2)) m-=0.25;
          const v=dp[i-1][j].c+m; if(v<best){ best=v; bi=j; } }); return {c:best+x.cost, b:bi}; })); }
    let j=dp[dp.length-1].reduce((a,x,k,arr)=>x.c<arr[a].c?k:a,0);
    for(let i=out.length-1;i>=0;i--){ out[i].bass=opts[i][j].pc; j=dp[i][j].b; }
    return out;
  }

  /* ---------- 和弦名 ---------- */
  const SUF_DISP={mmaj7:'m(maj7)'};
  function nameChords(chs, key, spell){
    const f=key.fifths;
    return chs.map(c=>{ const rs=spell.root(c.root,f), bs=c.bass!==c.root?spell.rel(rs,c.bass-c.root,c.bass):null;
      const nm=a=>a.step+(a.alter===1?'#':a.alter===-1?'b':'');
      return {...c, rs, bs, kind:KIND[c.suf]||'major', name:nm(rs)+(SUF_DISP[c.suf]??c.suf)+(bs?'/'+nm(bs):'')}; });
  }

  /* ---------- ③ 伴奏型 ---------- */
  // 一個和弦嘅「梯」：由低音向上排和弦音（低音附近唔放三度，免得濁）
  function ladder(bass, c, top, opts={}){
    let pcs=chordPcs(c.root,c.suf); if(pcs.length>=5) pcs=pcs.filter(pc=>pc!==(c.root+7)%12); // 五個音以上：唔要五度，聲音清啲
    if(opts.penta){ const r=c.root, t=triadOf(c.suf); if(t==='') pcs.push((r+2)%12,(r+9)%12); else if(t==='m') pcs.push((r+10)%12,(r+5)%12); }
    const out=[]; let last=bass;
    for(let p=bass+1;p<=top;p++){ if(!pcs.includes(p%12)) continue;
      if(p-bass<7 && !(opts.close)) continue; if(out.length && p-last<(opts.close?2:3)) continue;
      if(p<52 && p-last<5) continue;          // 低音區音程限制：E3 以下唔放三度，唔濁
      out.push(p); last=p; if(out.length>=5) break; }
    return out;
  }
  function nearPitch(pc, ref, lo, hi){ let best=null; for(let p=lo;p<=hi;p++) if(mod(p,12)===pc && (best==null || Math.abs(p-ref)<Math.abs(best-ref))) best=p; return best; }

  function arrange(melIn, opts){
    const style=STYLES[opts.style]||STYLES.ballad, key=opts.key, B=opts.B, r=rng(opts.seed||7);
    const mel=melIn.map(n=>({pitch:n.pitch, qs:n.qs, qe:n.qe})).sort((a,b)=>a.qs-b.qs);
    const rate=opts.rate==='auto'||opts.rate==null ? (style.rate===2 && B===4 && (opts.bpm||90)<=110 ? 2 : 1) : +opts.rate;
    const ctx={key, B, trans:style.trans, rate, colorful:['terence','jay','jayrnb','bossa','jaycn'].includes(opts.style), style, styleId:opts.style};
    let chords;
    if(opts.chordList && opts.chordList.length){ // 高階配和弦（或者用家改過）嘅和弦，照用
      chords=opts.chordList.map(c=>({q0:c.q0, q1:c.q1, bar:c.bar, root:c.root, suf:c.suf, bass:c.bass, fn:c.fn||'given'}));
    } else if(opts.progression && opts.progression.length){
      const mBars=mel.length?Math.ceil(Math.max(...mel.map(n=>n.qe))/B-1e-9):0;
      chords=expandProgression(opts.progression, Math.max(mBars, opts.bars||0, mel.length?1:opts.progression.length), B);
    } else {
      const slots=harmonize(mel, ctx);
      chords=colorize(slots, mel, ctx, r);
    }
    const intro=opts.intro!=null?opts.intro:(style.intro||0), outro=opts.outro!=null?opts.outro:!!style.outro;
    const bars0=Math.max(...chords.map(c=>c.bar))+1;
    // 前奏：用最後幾個小節（多數係副歌尾）嘅和弦
    let shift=0;
    if(intro>0){ shift=intro*B; const src=chords.filter(c=>c.bar>=Math.max(0,bars0-intro));
      const minBar=Math.min(...src.map(c=>c.bar)); const pre=src.map(c=>({...c, q0:c.q0-minBar*B, q1:c.q1-minBar*B, bar:c.bar-minBar, intro:true}));
      chords=pre.concat(chords.map(c=>({...c, q0:c.q0+shift, q1:c.q1+shift, bar:c.bar+intro}))); }
    const melS=mel.map(n=>({...n, qs:n.qs+shift, qe:n.qe+shift}));
    let totalBars=Math.max(...chords.map(c=>c.bar))+1;
    // 尾奏：ii–V（或者 IV–V）再落 I，最後一個和弦長音
    if(outro){ const t=key.tonic, minor=key.mode==='minor'; const b0=totalBars;
      const seq=minor?[[5,'m7'],[7,'7'],[0,'m']]:(opts.style==='jaycn'?[[5,'add9'],[7,'sus4'],[0,'add9']]:[[5,style.colors&&style.colors.IV?'maj7':''],[7,'sus4'],[0,opts.style==='jay'||opts.style==='jayrnb'?'add9':'']]);
      chords.push({q0:b0*B, q1:b0*B+B/2, bar:b0, root:(t+seq[0][0])%12, suf:seq[0][1], bass:(t+seq[0][0])%12, fn:'out'});
      chords.push({q0:b0*B+B/2, q1:(b0+1)*B, bar:b0, root:(t+seq[1][0])%12, suf:seq[1][1], bass:(t+seq[1][0])%12, fn:'out'});
      chords.push({q0:(b0+1)*B, q1:(b0+2)*B, bar:b0+1, root:t, suf:seq[2][1], bass:t, fn:'end'});
      totalBars=b0+2; }
    // 最後一個和弦延到小節尾
    const last=chords[chords.length-1]; last.q1=Math.max(last.q1, Math.ceil(last.q1/B-1e-9)*B);
    chords=nameChords(chords, key, opts.spell);
    // 段落：有旋律嘅小節前半 = A（主歌，薄啲），後半 = B（副歌，全部樂器）
    const mBars=bars0, splitBar=intro+(mBars>=12?Math.floor(mBars/2/2)*2:0);
    const userSecs=Array.isArray(opts.sections)&&opts.sections.length?opts.sections:null;
    const energyOf=q=>{
      if(q<shift) return 'minimal';
      if(userSecs){
        const bOrig=Math.floor((q-shift)/B+1e-6);
        const hit=userSecs.find(s=>bOrig>=s.bar0 && bOrig<=s.bar1);
        if(hit && ['minimal','mid','full'].includes(hit.energy)) return hit.energy;
      }
      if(opts.build===false) return 'full';
      return q<splitBar*B?'minimal':'full';
    };
    const sectionOf=q=>{ if(q<shift) return 'intro'; const e=energyOf(q); return e==='full'?'B':e==='mid'?'M':'A'; };
    const inst={...style.inst, ...(opts.inst||{})};
    const tracks=[]; const add=(id, notes, extra={})=>{ if(notes.length) tracks.push({id, ...INSTR[id], ...extra, notes}); };
    const H=(p,qs,qe,vel,hand)=>({pitch:p, qs, qe, vel:Math.max(20,Math.min(120,Math.round(vel+(r()-0.5)*8))), hand});
    const melMinAt=(a,b)=>{ const ns=melS.filter(n=>n.qe>a && n.qs<b); return ns.length?Math.min(...ns.map(n=>n.pitch)):72; };

    /* 鋼琴（左手）*/
    const pno=[]; const pedal=[]; let pBass=48;
    for(const c of chords){ const len=c.q1-c.q0, sec=sectionOf(c.q0);
      let b=nearPitch(c.bass, pBass, 38, 50); pBass=b; // 低音唔好低過 D2（再低就濁）
      const top=Math.min(66, melMinAt(c.q0,c.q1)-2);
      const L=ladder(b, c, Math.max(top,b+14), {penta:style.penta && style.piano==='cnArp'});
      const en=energyOf(c.q0);
      const vb=en==='minimal'?54:en==='mid'?63:70;
      const pat=style.piano;
      if(c.fn==='end'){ pno.push(H(b,c.q0,c.q1,vb+4,'l')); L.slice(0,4).forEach((p,i)=>pno.push(H(p,c.q0+0.06*(i+1),c.q1,vb-4,'l'))); if(style.pedal) pedal.push({qs:c.q0+0.04, qe:c.q1}); continue; }
      if(pat==='minimal'){
        // 林家謙式留白鋼琴：minimal 疏落空氣感（低音＋泛音九度留白）、mid 溫柔分解、full 飽滿流暢琶音
        if(en==='minimal'){
          pno.push(H(b, c.q0, c.q1-0.06, vb+2, 'l'));
          const hi1=L[1]??L[0], hi2=L[2]??L[1]??L[0];
          if(hi1!=null) pno.push(H(hi1, c.q0+Math.min(1, len*0.5), c.q1-0.06, vb-5, 'l'));
          if(len>=2.5 && hi2!=null) pno.push(H(hi2, c.q0+2, c.q1-0.06, vb-8, 'l'));
          if(len>=3.5 && L[0]!=null) pno.push(H(L[0], c.q0+3, c.q1-0.06, vb-10, 'l'));
        } else if(en==='mid'){
          const step=0.5, seq=[0,1,2,3,2,3], n=Math.round(len/step);
          for(let k=0;k<n;k++){
            if(k%4===3) continue; // 刻意留白一格呼吸位
            const idx=seq[k%seq.length], p=idx===0?b:L[Math.min(L.length-1,idx-1)];
            if(p!=null) pno.push(H(p, c.q0+k*step, Math.min(c.q1, c.q0+(k+1.5)*step), idx===0?vb+4:vb-6, 'l'));
          }
        } else {
          const step=0.5, seq=[0,1,2,3,4,2,3,1], n=Math.round(len/step);
          for(let k=0;k<n;k++){
            const idx=seq[k%seq.length], p=idx===0?b:L[Math.min(L.length-1,idx-1)];
            if(p!=null) pno.push(H(p, c.q0+k*step, Math.min(c.q1, c.q0+(k+1)*step), idx===0?vb+6:vb-5-(k%2?3:0), 'l'));
          }
        }
      } else if(pat==='arp8'||pat==='arpOpen'||pat==='cnArp'){
        const step=(pat==='arpOpen' && (opts.bpm||80)<76) || pat==='cnArp' && (opts.bpm||80)<70 ? 0.25 : 0.5;
        const seq=pat==='arp8'?[0,1,2,3,2,1,2,3]:[0,1,2,3,4,3,2,1];
        const n=Math.round(len/step);
        for(let k=0;k<n;k++){ const idx=seq[k%seq.length]; const p=idx===0?b:L[Math.min(L.length-1,idx-1)]; if(p==null) continue;
          pno.push(H(p, c.q0+k*step, c.q0+(k+1)*step, idx===0?vb+6:vb-6-(k%2?4:0), 'l')); }
      } else if(pat==='block8'){
        for(let q=c.q0;q<c.q1-1e-9;q+=0.5){ pno.push(H(b,q,q+0.5,vb,'l')); pno.push(H(b+12,q,q+0.5,vb-8,'l')); }
      } else if(pat==='waltz'){
        for(let q=c.q0;q<c.q1-1e-9;q+=B){ pno.push(H(b,q,q+1,vb+4,'l')); for(const k of [1,2]) if(q+k<c.q1) L.slice(0,3).forEach(p=>pno.push(H(p,q+k,q+k+0.8,vb-12,'l'))); }
      } else if(pat==='alberti'){
        const cl=ladder(b-1, c, b+12, {close:true}); const tri=[b, cl[0]??b+4, cl[1]??b+7];
        const seq=[0,2,1,2]; let k=0; for(let q=c.q0;q<c.q1-1e-9;q+=0.5,k++) pno.push(H(tri[seq[k%4]], q, q+0.5, k%4===0?vb:vb-12, 'l'));
      } else if(pat==='bossa'){
        const hits=[[0,1.5,'b'],[1.5,0.5,'c'],[2,1.5,'b5'],[3.5,0.5,'c']];
        for(let q=c.q0;q<c.q1-1e-9;q+=4){ for(const [t,d,w] of hits){ if(q+t>=c.q1-1e-9) continue;
          if(w==='b') pno.push(H(b,q+t,q+t+d,vb,'l')); else if(w==='b5') pno.push(H(b+7<=52?b+7:b-5,q+t,q+t+d,vb-6,'l')); else L.slice(0,3).forEach(p=>pno.push(H(p,q+t,q+t+d,vb-10,'l'))); } }
      } else if(pat==='rnbComp'){
        const hits=[[0,1.5],[1.75,0.5],[2.5,1.5]];
        for(let q=c.q0;q<c.q1-1e-9;q+=4) for(const [t,d] of hits){ if(q+t>=c.q1-1e-9) continue; const e=Math.min(c.q1,q+t+d);
          if(t!==1.75) pno.push(H(b,q+t,e,vb+2,'l')); L.slice(0,3).forEach(p=>pno.push(H(p,q+t,e,vb-8,'l'))); }
      }
      if(style.pedal) pedal.push({qs:c.q0+0.04, qe:c.q1-0.04});
    }
    add('piano', pno);

    /* 低音結他 */
    if(inst.bass && style.bass!=='none'){ const bs=[]; let pv=40;
      for(const c of chords){ const sec=sectionOf(c.q0), en=energyOf(c.q0);
        if(en==='minimal' && !['rock','jayrnb','bossa'].includes(opts.style)) continue;
        if(sec==='intro') continue;
        let p=nearPitch(c.bass, pv, 31, 50); pv=p; const p5=nearPitch((c.root+7)%12, p+5, 31, 55); const len=c.q1-c.q0;
        if(style.bass==='soft'){ const bv=en==='full'?76:62; bs.push(H(p,c.q0,c.q1-0.08,bv,'')); }
        else if(style.bass==='long'){ const bv=en==='full'?84:70; bs.push(H(p,c.q0,c.q1-0.05,bv,'')); if(len>=4 && en==='full'){ bs.splice(-1,1); bs.push(H(p,c.q0,c.q0+2.5,bv,'')); bs.push(H(p,c.q0+2.5,c.q1-0.05,bv-14,'')); } }
        else if(style.bass==='eighths'){ for(let q=c.q0;q<c.q1-1e-9;q+=0.5) bs.push(H(p,q,q+0.45,q===c.q0?92:80,'')); }
        else if(style.bass==='one'){ for(let q=c.q0;q<c.q1-1e-9;q+=B) bs.push(H(p,q,q+B*0.9,84,'')); }
        else if(style.bass==='bossa'){ for(let q=c.q0;q<c.q1-1e-9;q+=4) for(const [t,d,w] of [[0,1.5,p],[1.5,0.5,p5],[2,1.5,p5],[3.5,0.5,p]]) if(q+t<c.q1-1e-9) bs.push(H(w,q+t,Math.min(c.q1,q+t+d),80,'')); }
        else if(style.bass==='rnb'){ for(let q=c.q0;q<c.q1-1e-9;q+=4) for(const [t,d,w] of [[0,0.75,p],[0.75,0.25,p+12],[1.5,0.5,p],[2.5,1,p],[3.5,0.5,p5]]) if(q+t<c.q1-1e-9) bs.push(H(w,q+t,Math.min(c.q1,q+t+d),t===0?92:72,'')); }
      }
      add('bass', bs); }

    /* 弦樂墊底（聲部進行：每個音盡量唔郁）*/
    if(inst.strings){ const ss=[]; let prev=null;
      for(const c of chords){ const sec=sectionOf(c.q0), en=energyOf(c.q0); if(en==='minimal' && (opts.style==='terence' || c.bar<intro+2)) continue;
        const pcs=chordPcs(c.root,c.suf).slice(0,4); const top=Math.max(INSTR.strings.lo+12, Math.min(INSTR.strings.hi, melMinAt(c.q0,c.q1)+4));
        let v;
        if(!prev){ v=[]; let p=INSTR.strings.lo; for(const pc of pcs.slice(0,3)){ const x=nearPitch(pc, p+4, INSTR.strings.lo, top); v.push(x); p=x; } }
        else { v=prev.map(p=>{ let best=null; for(const pc of pcs){ const x=nearPitch(pc,p,INSTR.strings.lo,top); if(best==null||Math.abs(x-p)<Math.abs(best-p)) best=x; } return best; });
          const miss=pcs.slice(0,3).filter(pc=>!v.some(p=>mod(p,12)===pc)); if(miss.length) v[v.length-1]=nearPitch(miss[0], v[v.length-1], INSTR.strings.lo, top); }
        v=[...new Set(v)].sort((a,b)=>a-b); prev=v;
        const vel=en==='full'?66:en==='mid'?52:42; for(const p of v) ss.push(H(p,c.q0,c.q1-0.02,vel,''));
      }
      add('strings', ss); }

    /* 木結他：分解（抒情）或者掃弦（搖滾 / Bossa）*/
    if(inst.guitar){ const gs=[]; let pv=45;
      for(const c of chords){ if(sectionOf(c.q0)==='intro') continue; const b=nearPitch(c.bass,pv,40,52); pv=b; const L=ladder(b,c,67,{close:true}).slice(0,5);
        if(opts.style==='rock'){ for(let q=c.q0;q<c.q1-1e-9;q+=1){ const vs=[b,...L.slice(0,4)]; vs.forEach((p,i)=>gs.push(H(p,q+i*0.02,q+0.9,q%2?68:80,''))); } }
        else if(opts.style==='bossa'){ for(let q=c.q0;q<c.q1-1e-9;q+=4) for(const t of [0,1.5,3,4.5].filter(t=>t<4)) if(q+t<c.q1) [b,...L.slice(0,3)].forEach((p,i)=>gs.push(H(p,q+t+i*0.01,Math.min(c.q1,q+t+0.9),70,''))); }
        else { const seq=[0,2,1,3,2,1]; let k=0; for(let q=c.q0;q<c.q1-1e-9;q+=0.5,k++){ const idx=seq[k%seq.length]; const p=idx===0?b:L[Math.min(L.length-1,idx)]; if(p!=null) gs.push(H(p,q,q+0.9,62,'')); } }
      }
      add('guitar', gs); }

    /* 電鋼琴：R&B 和弦 */
    if(inst.epiano){ const es=[];
      for(const c of chords){ if(sectionOf(c.q0)==='intro' && opts.style!=='jayrnb') continue; const v=ladder(nearPitch(c.root,55,50,61)-1,c,74,{close:true}).slice(0,4);
        for(let q=c.q0;q<c.q1-1e-9;q+=4) for(const [t,d] of [[0,1.25],[1.5,0.5],[2.75,1]]) if(q+t<c.q1-1e-9) v.forEach(p=>es.push(H(p,q+t,Math.min(c.q1,q+t+d),58,''))); }
      add('epiano', es); }

    /* 中國風：古箏（換和弦時五聲音階刮奏＋旋律空位琶音）、笛子（空位填句）、二胡（副歌同旋律齊奏低八度）*/
    const penta=(()=>{ const t=key.mode==='minor'?(key.tonic+3)%12:key.tonic; return [0,2,4,7,9].map(i=>(t+i)%12); })();
    const pentaRun=(start, n, dir)=>{ const out=[]; let p=start; for(let k=0;k<n;k++){ out.push(p); do{ p+=dir; }while(!penta.includes(mod(p,12))); } return out; };
    const gaps=[]; for(let i=0;i<melS.length;i++){ const a=melS[i].qe, b=i+1<melS.length?melS[i+1].qs:Math.min(melS[i].qe+4,totalBars*B); if(b-a>=1.5) gaps.push([a,b]); }
    if(intro>0) gaps.unshift([0,shift-0.5]);
    if(inst.koto){ const ks=[];
      for(const c of chords){ if(c.fn==='end') continue; const target=nearPitch(c.root, 72, 64, 84);
        if(c.q0===0 || c.bar!==(chords[chords.indexOf(c)-1]||{}).bar){ const run=pentaRun(target-12<55?target:target-12, 5, 1); run.forEach((p,i)=>ks.push(H(p,c.q0-0.25+i*0.05<0?c.q0+i*0.05:c.q0-0.25+i*0.05, c.q0+0.6, 64+i*3,''))); } }
      for(const [a,b] of gaps){ const c=chords.find(c=>c.q0<=a+1e-9 && c.q1>a)||chords[0]; let p=nearPitch(c.root,79,72,86); const run=pentaRun(p,Math.min(8,Math.floor((b-a)/0.25)),-1);
        run.forEach((x,i)=>ks.push(H(x,a+i*0.25,a+i*0.25+0.5,70-i*2,''))); }
      add('koto', ks.filter(n=>n.qs>=0)); }
    if(inst.flute){ const fs=[];
      for(const [a,b] of gaps){ if(b-a<2) continue; const c=chords.find(c=>c.q0<=a+1e-9 && c.q1>a)||chords[0]; const end=nearPitch(c.root,79,72,86);
        const run=pentaRun(end+ (r()<0.5?7:4), 4, -1).concat([end]); const dur=[0.5,0.5,0.5,0.5,Math.max(0.5,Math.min(2,b-a-2.2))];
        let q=a+0.25; run.forEach((p,i)=>{ if(q<b-0.25){ fs.push(H(mod(p,12)===mod(end,12)&&i<4?p:p,q,q+dur[i],72,'')); q+=dur[i]; } }); }
      add('flute', fs); }
    if(inst.erhu){ const es=[]; for(const n of melS){ if(sectionOf(n.qs)!=='B') continue; let p=n.pitch-12; while(p<INSTR.erhu.lo) p+=12; es.push(H(p,n.qs,n.qe,70,'')); } add('erhu', es); }

    /* 鼓 */
    if(inst.drums && style.drums!=='none'){ const ds=[]; const D=(p,q,v)=>ds.push({pitch:p, qs:q, qe:q+0.25, vel:Math.round(v+(r()-0.5)*6), hand:''});
      const lastQ=chords[chords.length-1].q1;
      for(let bar=0; bar*B<lastQ-1e-9; bar++){ const q0=bar*B, sec=sectionOf(q0), en=energyOf(q0); if(sec==='intro') continue; if(en==='minimal' && !['rock','jayrnb','bossa'].includes(opts.style)) continue;
        const endBar=(q0+B)>=lastQ-1e-9; if(endBar){ D(36,q0,100); D(49,q0,96); break; }
        const fill=((bar-intro)%4===3) && style.drums!=='waltz' && style.drums!=='bossa';
        const first=sectionOf(q0-B)!==sec || bar===intro; if(first){ D(49,q0,92); }
        const x16=k=>q0+k*0.25;
        if(B===3){ D(36,q0,90); for(const k of [4,8]) D(style.drums==='waltz'?42:38,x16(k),style.drums==='waltz'?60:70); for(let k=0;k<12;k+=2) D(42,x16(k),k%4?44:56); continue; }
        if(B!==4){ D(36,q0,90); if(B>=2) D(38,x16(4),78); for(let k=0;k<B*4;k+=2) D(42,x16(k),50); continue; }
        const P={ ballad:{k:[0,10],s:[],x:[8],h:[0,2,4,6,8,10,12,14]}, jayBallad:{k:[0,7,10],s:[8],x:[],h:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],g:[14]},
          cn:{k:[0,10],s:[],x:[8],h:[0,2,4,6,8,10,12,14]}, rnb:{k:[0,3,10],s:[4,12],x:[],h:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],o:[14]},
          minimal:en==='mid'?{k:[0],s:[],x:[8],h:[0,4,8,12]}:{k:[0,10],s:[],x:[4,12],h:[0,2,4,6,8,10,12,14]},
          rock:{k:[0,8,10],s:[4,12],x:[],h:[0,2,4,6,8,10,12,14]}, bossa:{k:[0,6,8,14],s:[],x:bar%2?[4,10]:[0,6,12],h:[0,2,4,6,8,10,12,14]} }[style.drums];
        if(!P) continue;
        const lim=fill?12:16;
        for(const k of P.k) if(k<lim) D(36,x16(k),k===0?96:84);
        for(const k of P.s) if(k<lim) D(38,x16(k),92);
        for(const k of (P.x||[])) if(k<lim) D(37,x16(k),70);
        for(const k of (P.g||[])) if(k<lim) D(38,x16(k),40);
        for(const k of P.h) if(k<lim) D((P.o||[]).includes(k)?46:42,x16(k),k%4===0?62:k%2===0?50:36);
        if(fill){ const tom=[50,50,48,48]; for(let k=12;k<16;k++) D(opts.style==='jaycn'?[45,45,43,43][k-12]:tom[k-12],x16(k),70+(k-12)*6); }
      }
      add('drums', ds); }

    /* 旋律 */
    const melody=melS.map(n=>({pitch:n.pitch, qs:n.qs, qe:n.qe, vel:84, hand:'r'}));
    return {chords, tracks, melody, pedal, totalBars, shift, intro, B};
  }
  return {STYLES, INSTR, Q, KIND, PROGS, SUF_DISP, harmonize, colorize, arrange, chordPcs, parseChord, parseProgression, expandProgression};
})();
if(typeof module!=='undefined'){ if(module.exports && module.exports.Hum) module.exports.Arranger=Arranger; else module.exports=Arranger; }
/* ==ARR END== */
