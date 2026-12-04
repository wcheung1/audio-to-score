/* Music Editor v69 高階配和弦引擎（Viterbi 功能和聲與伴奏型） */
/* ==HARM START== */
/* 高階配和弦：單一主旋律 → 有變化、有延伸和弦、可以逐粒修改嘅和弦進行。純運算，唔掂 DOM，可以喺 Node 測試。
   方法：每個和弦格（半小節 / 一小節）列出幾百個候選和弦（調內、副屬、三全音代理、經過減七、借用、轉位低音、持續低音），
   用「旋律適合度（識分和弦音 / 延伸音 / 避免音）＋ 和弦功能 ＋ 低音線 ＋ 風格口味」打分，Viterbi 揀最好嘅一條路，
   再加經過和弦（V7/x、♭II7、減七）同半音下行低音。可選 ChordSeqAI 模型（MIT）幫手揀最「順耳」嘅版本。 */
const Harm = (() => {
  const A = Arranger, Q = A.Q, mod = (a, n) => ((a % n) + n) % n;
  function rng(seed){ let s=(seed>>>0)||987654321; return ()=>{ s^=s<<13; s>>>=0; s^=s>>>17; s^=s<<5; s>>>=0; return s/4294967296; }; }
  const gauss=r=>{ let u=0,v=0; while(!u) u=r(); while(!v) v=r(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v); };

  /* ---------- 和弦複雜程度（0 = 三和弦 … 3 = 11 / 13 / 變化音）---------- */
  const CPX={'':0, m:0, sus4:0.5, sus2:0.5, '7':1, m7:1, maj7:1, '6':1, m6:1, '7sus4':1, m7b5:1, dim:1, dim7:1, aug:1.2, add9:1, madd9:1,
    '9':2, m9:2, maj9:2, '6/9':2, 'm6/9':2.2, '9sus4':2, mmaj7:1.8, '7#5':2,
    '11':2.6, m11:2.6, '13':2.8, 'maj7#11':3, '7b9':2.6, '7#9':3, '7#11':3, '7b13':2.8, '13b9':3.3};
  const DOM=new Set(['7','9','13','7sus4','9sus4','7b9','7#9','7#11','7b13','7#5','13b9','11']);
  const isDom=suf=>DOM.has(suf);
  const iv=suf=>Q[suf]||Q[''];
  const pcsOf=(root,suf)=>[...new Set(iv(suf).map(i=>mod(root+i,12)))];

  /* ---------- 候選和弦（相對主音）：[標籤, 根音, 後綴, 功能, 離調程度, 解決目標] ----------
     功能：T 主 / PD 下屬 / D 屬；sec 副屬、sub 三全音代理、pdim 經過減七（要解決去目標） */
  const MAJ_T=['','add9','maj7','6','maj9','6/9','sus2'], MAJ_PD=['','add9','maj7','maj9','6','maj7#11','sus2','6/9'];
  const MIN=['m','m7','madd9','m9','m11'], MIN_PD=['m','m7','m9','m11','madd9','m6'], MIN_T=['m','m7','madd9','m9','mmaj7','m6'];
  const DOM_V=['','sus4','7','9','13','7sus4','9sus4','7b9','7b13','11'];
  const DOM_SEC=['','7','9','13','7b9','7#9','7b13','7#5','7sus4','13b9'];
  const SUB=['7','9','7#11','13'];
  const TPL={
    major:[
      ['I',0,MAJ_T,'T',0], ['ii',2,MIN_PD,'PD',0], ['iii',4,MIN,'T',0], ['IV',5,MAJ_PD,'PD',0], ['V',7,DOM_V,'D',0,0], ['vi',9,MIN_T,'T',0],
      ['viiø',11,['m7b5'],'D',0.5,0],
      ['V/ii',9,DOM_SEC,'sec',1,2], ['V/iii',11,DOM_SEC,'sec',1.3,4], ['V/IV',0,DOM_SEC,'sec',1,5], ['V/V',2,DOM_SEC,'sec',0.8,7], ['V/vi',4,DOM_SEC,'sec',0.8,9],
      ['subV',1,SUB,'sub',1.6,0], ['subV/ii',3,SUB,'sub',1.9,2], ['subV/V',8,SUB,'sub',1.6,7], ['subV/vi',10,SUB,'sub',1.7,9],
      ['#i°7',1,['dim7'],'pdim',0.9,2], ['#ii°7',3,['dim7'],'pdim',1,4], ['#iv°7',6,['dim7'],'pdim',0.9,7], ['#v°7',8,['dim7'],'pdim',1,9],
      ['iv',5,['m','m6','m7','madd9','m6/9'],'PD',0.8], ['bVI',8,['','maj7','add9','maj7#11'],'PD',1], ['bVII',10,['','add9','9','7','sus2'],'D',0.9,0],
      // 周杰倫式常用：♯ivø7 經過和弦（A → G♯m7♭5 → G，低音半音落）、增三和弦（I+ 喺 vi → I/5 嘅半音下行低音入面；V+ → I）
      ['#ivø',6,['m7b5'],'pdim',0.7,5], ['I+',0,['aug'],'T',0.8], ['V+',7,['aug'],'D',0.6,0],
      ['bIII',3,['','maj7','add9'],'T',1.3], ['iiø',2,['m7b5'],'PD',1], ['v',7,['m7','m9'],'PD',0.9,0], ['bII',1,['maj7','','maj7#11'],'PD',1.8],
    ],
    minor:[
      ['i',0,MIN_T.concat(['m6/9']),'T',0], ['iiø',2,['m7b5'],'PD',0], ['bIII',3,['','maj7','add9','maj9'],'T',0], ['iv',5,['m','m7','m9','madd9','m6','m11'],'PD',0],
      ['v',7,['m','m7'],'D',0.4], ['V',7,['','sus4','7','7b9','7b13','7sus4','7#9','13b9'],'D',0,0], ['bVI',8,['','maj7','add9','maj7#11','maj9','6'],'PD',0],
      ['bVII',10,['','add9','sus4','7','9','13'],'D',0,3], ['vii°7',11,['dim7'],'pdim',0.3,0],
      ['V/iv',0,DOM_SEC,'sec',1,5], ['V/bVI',3,DOM_SEC,'sec',1,8], ['V/V',2,DOM_SEC,'sec',0.9,7],
      ['subV',1,SUB,'sub',1.5,0], ['subV/V',8,SUB,'sub',1.6,7], ['#iv°7',6,['dim7'],'pdim',1,7],
      ['IV',5,['','add9','7','9'],'PD',0.8], ['ii',2,['m7','m9'],'PD',1], ['bII',1,['maj7','','maj7#11'],'PD',1.5], ['I',0,['','add9','maj7'],'T',1.6],
    ]};
  // 中文解釋（顯示畀用家睇）
  const DEV={dia:'調內和弦', sec:'副屬和弦', sub:'三全音代理', pdim:'經過減七', bor:'借用和弦（同名小調 / 調式互換）', ped:'持續低音（掛喺屬音上）',
    tped:'主音持續低音', lc:'半音下行低音（line cliché）', inv:'轉位低音（令低音行級進）', iiV:'ii–V 插入', sus:'掛四 → 解決', orn:'經過和弦'};

  // 和弦「骨幹音」：三和弦 + 7 度（6 和弦計 6 度、sus 計 4 / 2 度）；9、11、13 只係色彩，唔計
  const coreOf=(root,suf)=>[...new Set(iv(suf).filter(i=>i<12).map(i=>mod(root+i,12)))];
  function buildStates(key, allow){
    const mode=key.mode==='minor'?'minor':'major', out=new Map();
    const add=(st)=>{ const k=st.root+'|'+st.suf+'|'+st.bass; const o=out.get(k);
      if(!o){ st.tg=[{lab:st.lab, role:st.role, tgt:st.tgt, cat:st.cat}]; out.set(k,st); return; }
      o.tg.push({lab:st.lab, role:st.role, tgt:st.tgt, cat:st.cat}); if(st.cat<o.cat){ o.cat=st.cat; o.lab=st.lab; o.role=st.role; o.tgt=st.tgt; o.bcost=Math.min(o.bcost,st.bcost); } };
    for(const [lab,rel,sufs,role,cat,tgt] of TPL[mode]){
      const root=mod(key.tonic+rel,12);
      for(const suf of sufs){
        if(allow && !allow.has(suf)) continue;
        const I=iv(suf), third=I.find(x=>x===3||x===4), fifth=I.find(x=>x===7||x===6||x===8), sev=I.find(x=>x===10||x===11), six=I.includes(9)&&!I.includes(10)&&!I.includes(11)&&suf.startsWith('m')?9:null;
        const base={lab, rel, root, suf, role, cat, tgt:tgt==null?null:mod(key.tonic+tgt,12), cpx:CPX[suf]??1, pcs:pcsOf(root,suf), core:coreOf(root,suf)};
        add({...base, bass:root, bt:'root', bcost:0});
        if(suf==='dim7') continue;
        if(third!=null && !suf.startsWith('sus') && suf!=='7sus4' && suf!=='9sus4' && suf!=='11') add({...base, bass:mod(root+third,12), bt:'3rd', bcost:0.3});
        if(fifth!=null && !(role==='sec'&&suf==='') && !suf.includes('sus') && suf!=='11' && cat<1.2) add({...base, bass:mod(root+fifth,12), bt:'5th', bcost:1.0});
        if(sev!=null && !suf.includes('sus')) add({...base, bass:mod(root+sev,12), bt:'7th', bcost:sev===11?1.1:0.45}); // 大七度喺低音（Gmaj7/F#）同上面根音撞小二度，少用
        // 屬和弦三和弦都可以用 ♭7 做低音（例如 A/G：V 喺 IV 低音上面，之後低音落去 iii）
        if(sev==null && (lab==='V'||lab==='V/V'||lab==='V/vi'||lab==='V/IV') && (suf===''||suf==='sus4')) add({...base, bass:mod(root+10,12), bt:'7th', bcost:0.55});
        if(six!=null) add({...base, bass:mod(root+six,12), bt:'6th', bcost:0.55});
        // 持續低音：IV/V、ii7/V（屬音低音），IV/I、bVII/I（主音低音）
        if(mode==='major' && (lab==='IV'||lab==='ii') && !suf.startsWith('m7b5')) add({...base, bass:mod(key.tonic+7,12), bt:'ped', bcost:0.4, role:'D', tgt:key.tonic, lab:lab+'/V'});
        if((lab==='IV'||lab==='bVII'||lab==='iv'||lab==='V'||lab==='ii') && role!=='sec') add({...base, bass:key.tonic, bt:'tped', bcost:0.75});
      }
    }
    return [...out.values()].map((s,i)=>({...s, id:i, key:s.root+'|'+s.suf+'|'+s.bass}));
  }

  /* ---------- 風格口味 ---------- */
  const ALLOW_POP=['','m','7','maj7','m7','sus4','7sus4','sus2','add9','madd9','6','m6','dim','dim7','m7b5','9','aug'];
  const PRESETS={
    triad:{name:'三和弦（兒歌 / 聖誕歌 / 聖詩 / 古典）', tpl:0.2, cpx:0, chroma:0.3, orn:0, bassLine:0.15, variety:0.15, rate:1, stay:1.0, allow:['','m','7','dim'],
      pref:{'':.25, m:.15, '7':.05, dim:-.4}, moves:{'ii>V':.4,'IV>V':.35,'V>I':.25,'I>IV':.15,'I>V':.1,'vi>ii':.2,'V/V>V':.3,'iii>vi':.2,'vi>IV':.1}, style:{'Religious Music':.5,Pop:.3,Folk:.2}, decade:{1990:1}},
    terence:{name:'林家謙式・留白抒情', tpl:0.65, cpx:0.45, chroma:0.55, orn:0.45, bassLine:0.9, variety:0.35, rate:2, color:0.92,
      allow:['','m','maj7','m7','add9','madd9','sus2','sus4','7sus4','m9','maj9','6','m6','m7b5','7','9','7b9'],
      pref:{maj7:.32, add9:.30, m9:.24, m7:.22, sus2:.20, '7sus4':.18, m6:.16, maj9:.14, madd9:.16, '':-.06, m:-.04, '7#9':-.6, '7#11':-.4, '13b9':-.5},
      moves:{'I>V':.25,'V>vi':.35,'vi>iii':.35,'iii>IV':.35,'IV>iv':.45,'iv>I':.4,'IV>V':.35,'V>iii':.35,'ii>V':.35,'V>I':.3,'IV>iii':.4,'I>IV':.2,'V/vi>vi':.35,'V/ii>ii':.25},
      style:{Pop:.7,'R&B, Funk & Soul':.3}, decade:{2020:.7,2010:.3}},
    jay:{name:'周杰倫式・高階抒情', tpl:0.7, cpx:0.4, chroma:0.7, orn:0.55, bassLine:0.85, variety:0.35, rate:2, color:0.9,
      // 周杰倫琴譜實際用嘅和弦：三和弦、7、maj7、m7、add9、sus、6、m9、半減七、增、減七、轉位（少用 13、9sus4、7♯9 呢啲爵士和弦）
      allow:['','m','7','maj7','m7','add9','madd9','sus4','7sus4','sus2','6','m6','m9','maj9','9','m7b5','dim7','aug','mmaj7','7b9'],
      pref:{add9:.25, maj7:.25, m7:.22, sus4:-.05, '7sus4':-.02, '9sus4':-.12, madd9:.12, '6/9':-.15, m9:.06, maj9:.05, '6':0, aug:-.1, '13':-.08, '7#9':-.5, '7#11':-.3, 'maj7#11':-.15, '13b9':-.4, '11':-.15, m11:-.05, 'm6/9':-.2, '7#5':-.15, '7b13':-.1},
      moves:{'IV>V':.35,'V>iii':.4,'iii>vi':.35,'vi>ii':.15,'ii>V':.3,'V>I':.3,'I>V':.15,'V>vi':.25,'IV>iv':.4,'iv>I':.35,'vi>iii':.25,'iii>IV':.3,'IV>iii':.45,'I>iii':.1,'ii>iii':.15,'bVII>I':.2,'bVI>bVII':.3,'V/vi>vi':.4,'V/ii>ii':.3,'V/IV>IV':.3,'V/V>V':.2,'I>V/IV':.15,'IV>V/vi':.2,'iii>V/ii':.15,'#iv°7>V':.2,'#i°7>ii':.2,'iv>V':.1,'bVI>V':.1,
        // 《說了再見》學返嚟：ii → V/vi（Em → F♯ → F♯/A♯）→ vi；vi7 → I/5 → V/V/3 → iiø/3 → iii（低音 B–A–G♯–G–F♯ 半音落）；
        // V → ♯ivø7 → IV → V/4 → iii（A → G♯m7♭5 → G → A/G → F♯m）；vi → I+/♯5 → I/5 → V/V/3（line cliché）
        'ii>V/vi':.35,'vi>I':.2,'I>V/V':.25,'V/V>iiø':.45,'iiø>iii':.45,'V>#ivø':.45,'#ivø>IV':.5,'vi>I+':.45,'I+>I':.5,'I>V/vi':.2,'iiø>V':.3,'V/vi>V/V':.15},
      style:{Pop:.55,'R&B, Funk & Soul':.45}, decade:{2000:.6,2010:.4}},
    rnb:{name:'R&B / Neo-Soul', tpl:0.35, cpx:0.8, chroma:0.5, orn:0.35, bassLine:0.4, variety:0.4, rate:2, color:0.8,
      pref:{maj9:.3, m9:.3, '9':.2, '13':.2, m11:.28, '9sus4':.22, '6/9':.15, maj7:.12, m7:.12, '':-.35, m:-.35, sus4:-.2, sus2:-.1, add9:-.05, '7#9':.0, '7#11':-.1},
      moves:{'ii>V':.3,'IV>iii':.3,'iii>vi':.3,'vi>ii':.25,'IV>V':.2,'I>IV':.15}, style:{'R&B, Funk & Soul':.8,Pop:.2}, decade:{2010:.6,2000:.4}},
    jazz:{name:'爵士 Ballad', tpl:0.25, cpx:0.85, chroma:0.75, orn:0.6, bassLine:0.35, variety:0.45, rate:2, color:0.8,
      pref:{maj7:.22, m7:.22, '7':.1, '13':.2, '7b9':.2, '7#11':.15, m7b5:.2, '6/9':.18, m9:.15, maj9:.12, '7b13':.1, '':-.45, m:-.45, add9:-.25, madd9:-.2, sus2:-.3, sus4:-.2},
      moves:{'ii>V':.5,'V>I':.35,'iii>vi':.25,'vi>ii':.3,'I>vi':.15}, style:{Jazz:1}, decade:{1960:.5,2000:.5}},
    pop:{name:'流行抒情（清新）', tpl:0.55, cpx:0.3, chroma:0.25, orn:0.2, bassLine:0.5, variety:0.3, rate:2, stay:0.25, allow:ALLOW_POP,
      pref:{add9:.12, '':.1, m:.1, sus4:-.12, sus2:-.3, '7sus4':-.1, '9sus4':-.2, '6/9':-.2, maj7:.05, m7:.05, '13':-.4, '7#9':-.8, '7#11':-.6, 'maj7#11':-.5, '7b9':-.3, '13b9':-.8, m11:-.3, '11':-.3, '7#5':-.5, '7b13':-.4, 'm6/9':-.4},
      moves:{'IV>V':.25,'V>vi':.2,'vi>IV':.2,'I>V':.15,'V>I':.25}, style:{Pop:1}, decade:{2010:1}},
    cn:{name:'中國風（五聲）', tpl:0.45, cpx:0.25, chroma:0.05, orn:0.05, bassLine:0.5, variety:0.3, rate:2, stay:0.25, allow:ALLOW_POP,
      pref:{add9:.2, sus2:.22, sus4:.15, m7:.1, madd9:.1, '7':-.5, '9':-.5, '13':-.9, dim7:-.7, m7b5:-.6, '7b9':-.9, '7#9':-.9, '7#11':-.9, 'maj7#11':-.6, '6':-.2},
      moves:{'vi>IV':.2,'IV>V':.25,'V>I':.2,'vi>iii':.2,'iii>IV':.2,'V>vi':.2}, style:{Pop:.5,'World Music':.3,Folk:.2}, decade:{2000:.5,2010:.5}},
    simple:{name:'簡單（三和弦為主）', tpl:0.35, cpx:0, chroma:0, orn:0, bassLine:0.2, variety:0.2, rate:1, stay:0.6, allow:['','m','7','sus4','dim'],
      pref:{'':.3, m:.3, '7':.1}, moves:{'IV>V':.2,'V>I':.3}, style:{Pop:1}, decade:{1990:1}},
  };

  /* ---------- 旋律分析 ---------- */
  function phraseInfo(mel, B){
    const ends=[]; // 樂句尾嘅音（之後休息 ≥ 1 拍，或者長音 ≥ 1.5 拍）
    mel.forEach((n,i)=>{ const nx=mel[i+1]; if(!nx || nx.qs-n.qe>=0.99 || n.qe-n.qs>=1.5) ends.push(n); });
    return ends;
  }
  function notesIn(mel, q0, q1, B){
    const out=[]; for(const n of mel){ const a=Math.max(n.qs,q0), b=Math.min(n.qe,q1), d=b-a; if(d<=1e-6) continue;
      const on=n.qs>=q0-1e-6; const inBar=mod(n.qs,B);
      let m= !on ? 0.75 : Math.abs(n.qs-q0)<1e-6 ? 2 : Math.abs(inBar-Math.round(inBar))<1e-6 ? (Math.round(inBar)%2===0?1.35:1.1) : 0.65;
      const w=Math.pow(Math.min(d,2),0.8)*m;
      out.push({pc:mod(n.pitch,12), pitch:n.pitch, w, strong:(m>=1.1 && d>=0.7) || d>=1.4, d}); }
    return out;
  }
  // 旋律適合度：-1.3（避免音）… 1（和弦音）
  function fit(ns, st, P){
    if(!ns.length) return {f:0, w:0};
    const set=new Set(st.pcs); let sw=0, sc=0;
    const I=new Set(iv(st.suf).map(x=>mod(x,12)));
    for(const n of ns){ const rel=mod(n.pc-st.root,12); let v;
      if(set.has(n.pc)){ v=1; const core=[0,3,4,7,6,8].includes(rel)||(rel===10||rel===11)&&I.has(rel);
        if(!core) v= P.color ? 0.6+0.25*P.cpx : v+0.3*P.cpx; } // 旋律落喺延伸音（9、11、13）：色彩口味唔好俾「大和弦食晒所有音」佔便宜
      else {
        const avoid=st.pcs.some(c=>mod(n.pc-c,12)===1) || (st.bass!==st.root && mod(n.pc-st.bass,12)===1) || ((rel===3||rel===4) && !I.has(3) && !I.has(4)); // 掛留和弦唱三度 = 撞
        if(avoid) v= n.strong ? -1.3 : -0.35;
        else { const tension=[2,9].includes(rel) || (rel===5 && I.has(3)) || (rel===6 && (isDom(st.suf)||st.suf.startsWith('maj'))) || (P.color && rel===11 && I.has(4) && !I.has(10));
          v= n.strong ? (tension ? (P.color ? 0.45*P.color : -0.15+0.35*P.cpx) : -0.7) : (tension ? (P.color?0.3:0.1) : -0.05); }
      }
      // 和弦入面有粒音同長嘅旋律音撞小九度（旋律喺上、和弦音低半音嘅情況已經計咗；呢度計和弦音高半音）
      sw+=n.w; sc+=n.w*v; }
    return {f:sc/sw, w:sw};
  }

  /* ---------- 打分 ---------- */
  // 重拍音規則：span.must = 重拍（同埋和弦開始嗰下）響緊嘅旋律音；一定要係和弦骨幹音
  function mustMiss(span, st){ const c=st.core||coreOf(st.root,st.suf); let k=0; for(const pc of span.must||[]) if(!c.includes(pc)) k++; return k; }
  // 色彩音（周杰倫式）：重拍旋律音唔一定係三和弦音 —— 可以係 9、大七、6、小和弦嘅 11（延伸音），
  // 掛留 4（11 喺大和弦上面，之後落返 3）就扣多少少分；真正撞嘅音（♭9 等）照樣唔准。
  // 回傳：0 = 和弦音；正數 = 罰分；Infinity = 唔准
  function colorCost(pc, st, scale){ const c=st.core||coreOf(st.root,st.suf); if(c.includes(pc)) return 0;
    const rel=mod(pc-st.root,12), I=new Set(iv(st.suf).map(x=>mod(x,12))), maj3=I.has(4), min3=I.has(3), dom=I.has(10)&&maj3, m7b5=st.suf==='m7b5', dim=st.suf.startsWith('dim'), aug=st.suf==='aug'||st.suf==='7#5';
    if(dim||aug) return Infinity;
    if(st.bass!==st.root && mod(pc-st.bass,12)===1) return Infinity;           // 同低音撞小九度
    if(rel===2) return m7b5?0.5:0.15;                                           // 9（半減七加 9 = ø9，爵士 / 周杰倫都用）
    if(maj3 && !dom && rel===6 && scale && scale.has(pc)) return 0.4;            // ♯11（IV 和弦嘅 Lydian 色彩，例如 G 加 C♯）
    if(maj3 && !dom && rel===11) return 0.2;                                     // 大七（G 加 F♯）
    if(maj3 && rel===9) return 0.2;                                              // 6 / 13
    if((min3||m7b5) && rel===5) return 0.2;                                      // 小和弦 11
    if(min3 && !m7b5 && rel===10) return 0.15;                                   // 小和弦 ♭7
    if(min3 && rel===9) return 0.6;                                              // 小和弦 6（Dorian）
    if(maj3 && rel===5) return 0.9;                                              // 掛留 4（倚音）
    if(st.suf.startsWith('sus') && (rel===9||rel===10||rel===11&&!dom)) return 0.3;
    return Infinity; }
  function mustCost(span, st, P){ const col=P.color||0; let miss=0, pen=0;
    for(const pc of span.must||[]){ const v=col>0?colorCost(pc,st,P._scale):((st.core||coreOf(st.root,st.suf)).includes(pc)?0:Infinity); if(v===Infinity) miss++; else pen+=v*(1.6-col); }
    return {miss, pen}; }
  const mustOK=(span,st)=>mustMiss(span,st)===0;
  function unary(span, st, ctx){
    const {P, key}=ctx; const ns=span.ns;
    const mc=ctx.strict!==false?mustCost(span,st,P):{miss:0,pen:0}, miss=mc.miss;
    const {f,w}=fit(ns, st, P);
    let u=3.2*f*Math.min(1.25, 0.45+w/2.5);
    // 複雜程度：同目標差太遠扣分
    const t=P.cpx*3; u-=0.32*Math.max(0, st.cpx-t-0.6)+0.22*Math.max(0, t-0.6-st.cpx);
    u+=(P.pref[st.suf]||0);
    // 離調程度
    u-=st.cat*(1.5-1.3*P.chroma)*0.55;
    u-=st.bcost*(1.15-0.7*P.bassLine);
    // 旋律有調外音而和弦有嗰粒音：加分（例如旋律有 #5 → V/vi）
    const scale=ctx.scale; for(const n of ns) if(!scale.has(n.pc) && st.pcs.includes(n.pc)) u+=0.5*Math.min(1,n.w);
    // 調外和弦冇旋律支持（旋律冇佢嗰粒調外音）→ 扣分；離調色彩掣越高扣得越少
    if(st.cat>0){ const out=(st.core||coreOf(st.root,st.suf)).filter(pc=>!scale.has(pc)); if(out.length && !ns.some(n=>out.includes(n.pc))) u-=1.6-1.4*P.chroma; }
    if(span.first) u+= st.rel===0 && st.role==='T' && st.bt==='root' ? 1.2 : (st.lab==='vi'||st.lab==='IV'||st.lab==='bVI'||st.lab==='iv')&&st.bt==='root' ? 0.3 : st.role==='sec'||st.role==='sub'||st.role==='pdim' ? -1.5 : -0.3;
    if(span.last) u+= st.rel===0 && (st.lab==='I'||st.lab==='i') && st.bt==='root' && !isDom(st.suf) ? 3 : -2;
    else if(span.cad) u+= st.rel===0 && st.role==='T' && st.bt==='root' ? 0.55 : st.lab==='V'||st.lab==='IV/V'||st.lab==='ii/V' ? 0.35 : st.lab==='vi'||st.lab==='IV'||st.lab==='bVI' ? 0.15 : st.bt==='7th'||st.bt==='5th' ? -0.4 : 0;
    if(st.suf==='mmaj7' || st.bt==='6th') u-=0.25; // 只係半音下行低音先用
    // 低音同旋律相差半音（旋律喺低音上面小九度 / 大七度）：聽落好「濁」好撞，原曲好少咁做（maj7 和弦根音喺低音嘅大七度除外）
    for(const n of ns){ const d=mod(n.pc-st.bass,12); if(d===1) u-=(P.bassClash??1.4)*Math.min(1,n.w); else if(d===11 && !(st.bass===st.root && /^maj|^6\/9/.test(st.suf))) u-=(P.bassClash??1.4)*0.45*Math.min(1,n.w); }
    if(ctx.strict!==false && span.soft && span.soft.length){ const c=st.core||coreOf(st.root,st.suf); for(const pc of span.soft) if(!c.includes(pc)){ const v=P.color?colorCost(pc,st,P._scale):Infinity; u-= v===Infinity?1.6:0.25+v; } }
    u-=mc.pen;
    // 終止式（ii–V–I）：樂句尾前一格鍾意屬和弦（V / V7），再前一格鍾意下屬（ii / IV）
    if(span.pre1 && (st.lab==='V'||st.lab==='ii/V'||st.lab==='IV/V') && st.bt!=='5th') u+=0.3;
    if(span.pre2 && (st.lab==='ii'||st.lab==='IV'||st.lab==='iiø'||st.lab==='iv'||st.lab==='V/V')) u+=0.35;
    if(key.mode==='minor' && st.lab==='I' && !span.last) u-=1.5; // 小調入面嘅大三和弦主和弦：留返最尾先用
    if(ctx.mem) u+=memUnary(span, st, ctx);
    return u-30*miss; // 重拍音唔喺和弦入面：基本上唔准（真係冇和弦夾得晒先會揀最少撞嗰個）
  }
  const FN=s=>s.role==='sec'||s.role==='sub'||s.role==='pdim'?'D':s.role;
  function trans(a, b, ctx, sameBar){ return trans0(a,b,ctx,sameBar)+(ctx.mem?memTrans(a,b,ctx):0); }
  function trans0(a, b, ctx, sameBar){
    const {P}=ctx;
    if(a.key===b.key) return sameBar ? 0 : (P.stay||0)-(0.05+0.4*P.variety)*Math.min(1,ctx.L/2); // 跨小節停喺同一粒和弦：短小節（2/4）好正常；兒歌式（stay 高）鍾意少轉
    let v=0; const rm=mod(b.root-a.root,12);
    v+=({0:-0.05, 5:0.45, 7:0.05, 2:0.15, 10:0.1, 9:0.2, 8:0.05, 3:0.05, 4:0.05, 1:-0.15, 11:-0.1, 6:-0.45})[rm];
    // 要解決嘅和弦
    const res=(tg)=>tg.tgt!=null && (b.root===tg.tgt || (tg.role!=='pdim' && b.bass===tg.tgt && b.bt!=='root'));
    const T=a.tg.find(res);
    if(a.role==='sec'||a.role==='sub'||a.role==='pdim'){
      if(T) v+=0.95;
      else if(a.role==='sec' && rm===5) v+=0.45;                     // 落五度（連鎖副屬）
      else if(a.role==='sec' && a.tgt!=null && b.root===mod(a.tgt+9,12) ) v+=0.1; // 假終止
      else if(a.role==='pdim' && mod(b.bass-a.root,12)===1) v+=0.6;
      else if(a.role==='pdim' && mod(a.bass-b.bass,12)===1) v+=0.7;          // 低音半音落（G♯m7♭5 → G）
      else if(a.role==='sub' && rm===11) v+=0.4;
      else if(a.suf==='' && a.role==='sec') v-=1.1;
      else v-= a.role==='sec'?1.5:1.7;
    } else if(a.lab==='V' && isDom(a.suf)){
      if(b.root===ctx.key.tonic) v+=0.3; else if(b.lab==='vi'||b.lab==='bVI'||b.lab==='iii') v+=0.15; else if(FN(b)==='PD') v-=0.35; }
    if(a.suf.includes('sus') && b.root===a.root && !b.suf.includes('sus')) v+=0.5; else if(a.suf.includes('sus') && b.suf.includes('sus')) v-=0.3;
    if(a.bt==='ped' && b.root===ctx.key.tonic) v+=0.4;
    // 功能進行
    const fa=FN(a), fb=FN(b);
    v+=({'T>PD':0.2,'PD>D':0.3,'D>T':0.35,'T>D':0.05,'PD>T':0.1,'D>PD':-0.25,'T>T':0,'PD>PD':0.05,'D>D':-0.05})[fa+'>'+fb]||0;
    if(b.role==='sec'||b.role==='sub'){ if((a.suf.startsWith('m7')||a.suf==='m9'||a.suf==='m11'||a.suf==='m') && mod(a.root-b.root,12)===7) v+=0.35; } // 相關 ii–V
    v+=(P.moves[a.lab+'>'+b.lab]||0);
    // ii–V–I（所有口味都適用）：ii / IV → V，V → I
    if(b.lab==='V' && (a.lab==='ii'||a.lab==='IV'||a.lab==='iiø'||a.lab==='V/V')) v+=0.3;
    // 低音線
    let d=mod(b.bass-a.bass,12); if(d>6) d-=12; const ad=Math.abs(d);
    if(ad===1||ad===2) v+=0.12+(d<0?0.38*P.bassLine:0.08);
    else if(ad===0) v+=0.08*P.bassLine;
    else if(ad===5) v+=0.04; else if(ad===6) v-=0.3;
    if(a.root===b.root && a.suf!==b.suf && (d===-1||d===-2) && a.bass!==b.bass) v+=0.45*P.bassLine; // line cliché
    if((a.bt==='7th'||a.bt==='6th') && !(d===-1||d===-2)) v-=0.8;
    if(a.bt==='5th' && ad>2) v-=0.6;
    if(b.bt==='5th' && ad>2 && !(a.root===b.root)) v-=0.6;
    if(b.bt==='tped' && ad!==0) v-=0.5;
    if(sameBar) v-=0.2; // 同一小節入面轉和弦要有理由
    // 共同音
    let ct=0; for(const p of a.pcs.slice(0,4)) if(b.pcs.includes(p)) ct++; v+=0.04*ct;
    return v;
  }

  /* ---------- 主程式 ---------- */
  /* ---------- 歌庫：由有左右手嘅原譜學「呢段旋律配咩和弦、左手點彈」（全部用相對主音記低，可以轉調用）---------- */
  const tri3=suf=>/^m7b5|^dim/.test(suf)?'d':/^aug|#5/.test(suf)?'a':/^sus|7sus|9sus/.test(suf)?'s':/^m(?!aj)/.test(suf)?'m':'M';
  function slotFeat(mel, q0, q1, t){ const h=Array(12).fill(0); let strong=-1;
    for(const n of mel){ const ov=Math.min(n.qe,q1)-Math.max(n.qs,q0); if(ov>1e-6) h[mod(n.pitch-t,12)]+=ov; if(n.qs<=q0+1e-6 && n.qe>q0+1e-6) strong=mod(n.pitch-t,12); }
    const sm=h.reduce((a,b)=>a+b,0)||1; return {h:h.map(x=>+(x/sm).toFixed(3)), strong}; }
  // src = {mel, lh, chords:[{q0,q1,root,suf,bass}], segs:[{q0,q1,key}], B, title}
  function learnSong(src){ const L=src.B%2===0&&src.B>=4?src.B/2:src.B, ent=[]; const end=Math.max(0,...src.mel.map(n=>n.qe), ...src.chords.map(c=>c.q1));
    const keyAt=q=>(src.segs.find(g=>q>=g.q0-1e-6 && q<g.q1-1e-6)||src.segs[0]).key, chAt=q=>src.chords.find(c=>c.q0<=q+1e-6 && c.q1>q+1e-6);
    let prev=null;
    for(let q=0;q<end-1e-6;q+=L){ const key=keyAt(q), t=key.tonic, c=chAt(q); if(!c){ prev=null; continue; }
      const f=slotFeat(src.mel,q,q+L,t), fp=slotFeat(src.mel,q-L,q,t), fn=slotFeat(src.mel,q+L,q+2*L,t);
      const ch={r:mod(c.root-t,12), suf:c.suf, b:mod(c.bass-t,12)};
      const ln=(src.lh||[]).filter(n=>n.qs>=q-1e-6 && n.qs<q+L-1e-6); let fig=null;
      if(ln.length){ const bp=Math.min(...ln.map(n=>n.pitch)); fig={bp, ns:ln.map(n=>({dq:+(n.qs-q).toFixed(3), d:+Math.max(0.1,Math.min(n.qe-n.qs,2*L)).toFixed(3), iv:n.pitch-bp, deg:mod(n.pitch-c.root,12)}))}; }
      ent.push({f:f.h, s:f.strong, fp:fp.h, fn:fn.h, sn:fn.strong, half:Math.round(mod(q,src.B)/L), ch, prev, fig, mode:key.mode||'major'});
      prev=ch.r+'|'+ch.suf+'|'+ch.b; }
    return {title:src.title||'', B:src.B, L, v:1, ent}; }
  function memOf(profile){ if(!profile || !profile.songs || !profile.songs.length) return null; if(profile._mem) return profile._mem;
    const ent=[].concat(...profile.songs.map(s=>s.ent||[])), big=new Map();
    for(const e of ent){ if(!e.prev) continue; const k=e.ch.r+'|'+e.ch.suf+'|'+e.ch.b; let m=big.get(e.prev); if(!m){ m=new Map(); big.set(e.prev,m); } m.set(k,(m.get(k)||0)+1); }
    const M={ent, big}; Object.defineProperty(profile,'_mem',{value:M, enumerable:false, configurable:true}); return M; }
  const cos12=(a,b)=>{ let s=0,x=0,y=0; for(let i=0;i<12;i++){ s+=a[i]*b[i]; x+=a[i]*a[i]; y+=b[i]*b[i]; } return x&&y?s/Math.sqrt(x*y):0; };
  const MEM_MAX=6.2;
  function memMatch(M, mel, q0, q1, L, B, key){ const t=key.tonic, f=slotFeat(mel,q0,q1,t), fp=slotFeat(mel,q0-L,q0,t), fn=slotFeat(mel,q1,q1+L,t), half=Math.round(mod(q0,B)/L);
    const sc=[]; for(const e of M.ent){ const s=2.2*cos12(f.h,e.f)+0.9*cos12(fp.h,e.fp)+0.9*cos12(fn.h,e.fn)+(f.strong>=0&&f.strong===e.s?1.2:0)+(fn.strong>=0&&fn.strong===e.sn?0.4:0)+(half===e.half?0.3:0)+(e.mode===(key.mode||'major')?0.3:-1); sc.push({e,s}); }
    sc.sort((a,b)=>b.s-a.s); return sc.slice(0,12); }
  function memDist(ctx, span){ if(span._md!==undefined) return span._md; const M=ctx.mem; if(!M){ span._md=null; return null; }
    const top=memMatch(M, ctx.mel, span.q0, span.q1, ctx.L, ctx.B, ctx.key); if(!top.length){ span._md=null; return null; }
    const best=top[0].s, dist=new Map(); let tot=0;
    for(const {e,s} of top){ const w=Math.exp(4*(s-best)); tot+=w; const k=e.ch.r+'|'+e.ch.suf+'|'+e.ch.b; dist.set(k,(dist.get(k)||0)+w); }
    for(const [k,v] of dist) dist.set(k,v/tot); span._md={dist, conf:Math.max(0,Math.min(1,best/MEM_MAX)), top}; return span._md; }
  function memUnary(span, st, ctx){ const md=memDist(ctx, span); if(!md) return 0; const t=ctx.key.tonic, r=mod(st.root-t,12), b=mod(st.bass-t,12), k=r+'|'+st.suf+'|'+b;
    let p=md.dist.get(k)||0, p2=0, p3=0; for(const [kk,v] of md.dist){ const [r2,s2,b2]=kk.split('|'); if(+r2===r){ p3+=v; if(tri3(s2)===tri3(st.suf) && +b2===b) p2+=v; } }
    return (ctx.P.mem||0)*md.conf*md.conf*(3*p+1.4*p2+0.5*p3); }
  function memTrans(a, b, ctx){ const M=ctx.mem; if(!M) return 0; const t=ctx.key.tonic, ka=mod(a.root-t,12)+'|'+a.suf+'|'+mod(a.bass-t,12), kb=mod(b.root-t,12)+'|'+b.suf+'|'+mod(b.bass-t,12);
    const m=M.big.get(ka); if(!m) return 0; let tot=0; for(const v of m.values()) tot+=v; return (ctx.P.mem||0)*0.6*((m.get(kb)||0)/tot); }
  function prepare(melIn, o){
    const key=o.key, B=o.B, P={...PRESETS[o.preset||'jay'], ...(o.P||{})};
    const mel=melIn.map(n=>({pitch:n.pitch, qs:n.qs, qe:n.qe})).filter(n=>n.qe>n.qs).sort((a,b)=>a.qs-b.qs);
    const endQ=Math.max(...mel.map(n=>n.qe)), bars=Math.max(1,Math.ceil(endQ/B-1e-9));
    let per;
    if(o.slotQ){ per=Math.max(1,Math.round(B/o.slotQ)); }
    else { per=o.rate==null||o.rate==='auto' ? P.rate : +o.rate; if(B%2) per=Math.min(per,1); if(per===4 && B!==4) per=2; per=Math.max(1,Math.min(4,per)); }
    const L=B/per, spans=[];
    for(let b=0;b<bars;b++) for(let k=0;k<per;k++) spans.push({q0:b*B+k*L, q1:b*B+(k+1)*L, bar:b});
    const ends=phraseInfo(mel,B);
    // 重拍：每小節第一拍；4/4 第三拍都係（次強拍）；6/8、12/8 每個附點四分音符拍頭
    const strong=o.strongQ || (B===4?[0,2]:(o.compound&&B===6)?[0,3]:[0]);
    const soundAt=t=>{ let hit=null; for(const n of mel){ if(n.qs<=t+1e-6 && n.qe>t+1e-6){ if(!hit || n.qs>hit.qs) hit=n; } } return hit; };
    spans.forEach((s,i)=>{ s.ns=notesIn(mel,s.q0,s.q1,B); s.first=i===0; s.last=i===spans.length-1; s.cad=ends.some(n=>n.qs>=s.q0-1e-6 && n.qs<s.q1-1e-6);
      const must=new Set(), soft=new Set();
      for(const sq of strong){ const t=s.bar*B+sq; if(t>=s.q0-1e-6 && t<s.q1-1e-6){ const n=soundAt(t); if(n) must.add(mod(n.pitch,12)); } }
      const n0=soundAt(s.q0); if(n0 && !must.has(mod(n0.pitch,12))) soft.add(mod(n0.pitch,12));
      // 長音（≥ 1 拍）唔理喺邊度開始都要夾
      for(const n of mel){ if(n.qs>=s.q0-1e-6 && n.qs<s.q1-1e-6 && Math.min(n.qe,s.q1)-n.qs>=1-1e-6) soft.add(mod(n.pitch,12)); }
      for(const pc of must) soft.delete(pc);
      s.must=[...must]; s.soft=[...soft]; });
    spans.forEach((s,i)=>{ if(s.cad||s.last){ if(spans[i-1]&&!spans[i-1].cad) spans[i-1].pre1=true; if(spans[i-2]&&!spans[i-2].cad&&!(spans[i-1]&&spans[i-1].cad)) spans[i-2].pre2=true; } });
    const states=buildStates(key, P.allow?new Set(P.allow):null);
    const scale=new Set((key.mode==='minor'?[0,2,3,5,7,8,10,11]:[0,2,4,5,7,9,11]).map(i=>(i+key.tonic)%12));
    P._scale=scale;
    const mem=o.profile?memOf(o.profile):null; if(mem && P.mem==null) P.mem=4;
    if(mem){ // 歌庫入面用過嘅和弦（例如 Em9、A/G、Daug/A#）都加入候選
      const seen=new Set(states.map(s=>s.key)), tmp={states, key};
      for(const e of mem.ent){ const st=stateFor(tmp, mod(e.ch.r+key.tonic,12), e.ch.suf, mod(e.ch.b+key.tonic,12)); if(!seen.has(st.key)){ seen.add(st.key); st.id=states.length; states.push(st); } } }
    return {mel, key, B, P, per, L, spans, states, scale, bars, strongQ:strong, strict:o.strict!==false, allow:P.allow?new Set(P.allow):null, mem};
  }
  function viterbi(ctx, opt={}){
    const {spans, states}=ctx, N=spans.length, r=rng(opt.seed||1), K=opt.K||70;
    const lock=opt.lock||[]; // lock[i] = state 或 null
    const cand=[], U=[];
    for(let i=0;i<N;i++){
      let list;
      if(lock[i]) list=[{st:lock[i], u:unary(spans[i],lock[i],ctx)+50}];
      else { list=states.map(st=>({st, u:unary(spans[i],st,ctx)+(opt.noise?opt.noise*gauss(r):0)-(opt.avoid&&opt.avoid[i]&&opt.avoid[i].has(st.key)?opt.avoidW||0.7:0)}));
        list.sort((a,b)=>b.u-a.u); list=list.slice(0,K); }
      cand.push(list); }
    const sc=[cand[0].map(c=>c.u)], bk=[cand[0].map(()=>-1)];
    const tc=ctx.tcache||(ctx.tcache=new Map());
    const T=(a,b,sb)=>{ if(a.id==null||b.id==null) return trans(a,b,ctx,sb); const k=(a.id*4096+b.id)*2+(sb?1:0); let v=tc.get(k); if(v===undefined){ v=trans(a,b,ctx,sb); tc.set(k,v); } return v; };
    for(let i=1;i<N;i++){ const sameBar=spans[i].bar===spans[i-1].bar; const row=[], br=[];
      for(const c of cand[i]){ let best=-1e9, bi=0;
        cand[i-1].forEach((p,j)=>{ const v=sc[i-1][j]+T(p.st,c.st,sameBar); if(v>best){ best=v; bi=j; } });
        row.push(best+c.u); br.push(bi); }
      sc.push(row); bk.push(br); }
    let j=sc[N-1].reduce((a,x,k,arr)=>x>arr[a]?k:a,0); const path=[];
    const total=sc[N-1][j];
    for(let i=N-1;i>=0;i--){ path.unshift(cand[i][j].st); j=bk[i][j]; }
    return {path, total};
  }
  // 一條路嘅總分（用嚟同 AI 分數一齊比較）
  function pathScore(ctx, path){
    let s=0; for(let i=0;i<path.length;i++){ s+=unary(ctx.spans[i],path[i],ctx); if(i) s+=trans(path[i-1],path[i],ctx,ctx.spans[i].bar===ctx.spans[i-1].bar); } return s; }

  // 重複嘅旋律小節 → 用返同一組和弦（變化度高就唔一定）
  function repeatBars(ctx, path, r){
    const {spans, B, mel, per}=ctx; if(ctx.P.variety>0.65) return path;
    const sig=b=>mel.filter(n=>n.qs>=b*B-1e-9 && n.qs<(b+1)*B-1e-9).map(n=>(n.qs-b*B).toFixed(2)+':'+n.pitch).join(',');
    const sigs=Array.from({length:ctx.bars},(_,b)=>sig(b)); const out=path.slice();
    // 只係抄「成句」重複（前一小節或者後一小節都一樣），唔會因為兩個相鄰小節旋律一樣就抄，免得打斷原本嘅和弦進行
    for(let b=1;b<ctx.bars-1;b++){ if(!sigs[b] || sigs[b].split(',').length<2) continue; const a=sigs.indexOf(sigs[b]);
      if(a<0 || b-a<2) continue; const phrase=(sigs[b+1]&&sigs[b+1]===sigs[a+1]) || (sigs[b-1]&&sigs[b-1]===sigs[a-1]); if(!phrase) continue;
      if(r()>ctx.P.variety*0.8) for(let k=0;k<per;k++) out[b*per+k]=out[a*per+k]; }
    return out;
  }
  // 一條路 → 和弦事件（同一小節入面相同就合併）
  function toEvents(ctx, path){
    const ev=[];
    path.forEach((st,i)=>{ const s=ctx.spans[i]; const last=ev[ev.length-1];
      if(last && last.st.key===st.key && last.bar===s.bar){ last.q1=s.q1; return; }
      ev.push({q0:s.q0, q1:s.q1, bar:s.bar, st}); });
    return ev;
  }

  /* ---------- 經過和弦：喺長和弦最後一拍加 V7/x、♭II7、減七或者 ii–V ---------- */
  function ornament(ctx, ev, r, amount){
    if(amount<=0.02) return ev;
    const {key, mel, B}=ctx, out=[];
    const mk=(root,suf,bass,role,lab,tgt,dev)=>{ const pcs=pcsOf(root,suf); return {root,suf,bass,role,lab,tgt,pcs,core:coreOf(root,suf),bt:bass===root?'root':'3rd',bcost:0,cat:1,cpx:CPX[suf]??1,
      key:root+'|'+suf+'|'+bass, tg:[{lab,role,tgt,cat:1}], orn:true, dev}; };
    for(let i=0;i<ev.length;i++){
      const e=ev[i], nx=ev[i+1]; out.push(e);
      if(!nx || e.locked || nx.locked) continue;
      const len=e.q1-e.q0; if(len<2-1e-6) continue;
      if(nx.bar===e.bar && r()>0.25) continue; // 多數喺小節線前先加
      if(e.st.role==='sec'||e.st.role==='sub'||e.st.role==='pdim'||e.st.orn) continue;
      const R=nx.st.root, tMinor=nx.st.suf.startsWith('m')&&!nx.st.suf.startsWith('maj');
      if(nx.st.role!=='T' && nx.st.role!=='PD' && nx.st.lab!=='V') continue;
      if(mod(e.st.root-R,12)===7 && isDom(e.st.suf)) continue; // 已經係 V → 目標
      const q1=e.q1, opts=[];
      const sp1={q0:q1-1, q1, ns:notesIn(mel,q1-1,q1,B)};
      const sec=['V/'+nx.st.lab];
      opts.push({st:mk(mod(R+7,12), tMinor?'7b9':'7', mod(R+7,12),'sec','V/'+nx.st.lab,R,'sec'), len:1, w:0.35});
      opts.push({st:mk(mod(R+7,12), tMinor?'7b9':'7', mod(R+11,12),'sec','V/'+nx.st.lab,R,'sec'), len:1, w:0.25+0.35*ctx.P.bassLine});
      opts.push({st:mk(mod(R+1,12), '7', mod(R+1,12),'sub','subV/'+nx.st.lab,R,'sub'), len:1, w:0.05+0.3*ctx.P.chroma});
      opts.push({st:mk(mod(R+11,12),'dim7', mod(R+11,12),'pdim','°7→'+nx.st.lab,R,'pdim'), len:1, w:0.25});
      if(len>=4-1e-6 && B===4){ const sp2={q0:q1-2,q1:q1-1,ns:notesIn(mel,q1-2,q1-1,B)};
        const ii=mk(mod(R+2,12), tMinor?'m7b5':'m7', mod(R+2,12),'PD','ii/'+nx.st.lab,null,'iiV'), V=mk(mod(R+7,12), tMinor?'7b9':'7', mod(R+7,12),'sec','V/'+nx.st.lab,R,'iiV');
        opts.push({pair:[ii,V], sp2, len:2, w:0.2+0.2*ctx.P.cpx}); }
      let best=null;
      const pcAt=t=>{ let hit=null; for(const n of mel) if(n.qs<=t+1e-6 && n.qe>t+1e-6 && (!hit||n.qs>hit.qs)) hit=n; return hit?mod(hit.pitch,12):null; };
      for(const o of opts){
        let s;
        const chs=o.pair||[o.st];
        if(ctx.allow && chs.some(c=>!ctx.allow.has(c.suf))) continue;
        if(ctx.strict!==false){ // 經過和弦開始嗰下嘅旋律音都要係和弦音
          const t0=q1-o.len; let ok=true; chs.forEach((c,k)=>{ const pc=pcAt(t0+k); if(pc!=null && !c.core.includes(pc)) ok=false; }); if(!ok) continue; }
        if(o.pair){ const f1=fit(o.sp2.ns,o.pair[0],ctx.P), f2=fit(sp1.ns,o.pair[1],ctx.P); if(f1.w&&f1.f<0.35 || f2.w&&f2.f<0.35) continue; s=(f1.f+f2.f)/2+o.w; }
        else { const f=fit(sp1.ns,o.st,ctx.P); if(f.w && f.f<0.4) continue; s=f.f+o.w;
          let d=mod(o.st.bass-e.st.bass,12); if(d>6) d-=12; let d2=mod(nx.st.bass-o.st.bass,12); if(d2>6) d2-=12; if(Math.abs(d2)<=2) s+=0.2; if(Math.abs(d)<=2) s+=0.1; }
        // 前一個和弦喺嗰拍嘅旋律都要 OK（唔好為咗加經過和弦而唔夾）
        s+=(r()-0.5)*0.5;
        if(!best||s>best.s) best={...o, s};
      }
      const p=amount*0.85; if(!best || r()>p*Math.min(1,best.s)) continue;
      if(best.pair){ if(len-2<1) continue; e.q1=q1-2; out.push({q0:q1-2,q1:q1-1,bar:e.bar,st:best.pair[0],orn:true}); out.push({q0:q1-1,q1,bar:e.bar,st:best.pair[1],orn:true}); }
      else { e.q1=q1-1; out.push({q0:q1-1,q1,bar:e.bar,st:best.st,orn:true}); }
    }
    return out;
  }

  /* ---------- 版本 ---------- */
  const VERSIONS=[
    {id:'std', zh:'推介', d:{}},
    {id:'soft', zh:'優雅（含蓄）', d:{cpx:-0.2, chroma:-0.25, orn:-0.2}},
    {id:'bold', zh:'大膽（多離調）', d:{cpx:+0.25, chroma:+0.35, orn:+0.3, variety:+0.3}},
    {id:'alt', zh:'另一個諗法', d:{variety:+0.2}, noise:0.3},
    {id:'tpl', zh:'經典進行（4-3-6-2-5-1 等）', d:{tpl:+0.6, orn:-0.15}},
  ];
  const clamp01=x=>Math.max(0,Math.min(1,x));
  /* ---------- 經典和弦進行範本（用 C 大調 / A 小調寫；每粒 = 半小節；自動移去而家個調）----------
     周杰倫同華語流行曲成日重用幾套進行：每個樂句試吓套落去，夾旋律（重拍音規則照用）先用，用咗就喺解釋度話你知 */
  const TEMPLATES=[
    {id:'k436', zh:'4-3-6-2-5-1（周杰倫最愛）', mode:'major', s:'F F | Em Am | Dm G | C C'},
    {id:'k4536', zh:'4-5-3-6-2-5-1', mode:'major', s:'F G | Em Am | Dm G | C C'},
    {id:'k4536s', zh:'4-5-3-6（帶副屬 VI7）', mode:'major', s:'F G | Em A7 | Dm G7 | C C'},
    {id:'canon', zh:'卡農（低音級進落）', mode:'major', s:'C G/B | Am Em/G | F C/E | Dm7 G'},
    {id:'k1645', zh:'1-6-4-5', mode:'major', s:'C C | Am Am | F F | G G'},
    {id:'k6415', zh:'6-4-1-5', mode:'major', s:'Am Am | F F | C C | G G'},
    {id:'k1564', zh:'1-5-6-4', mode:'major', s:'C C | G G | Am Am | F F'},
    {id:'k4321', zh:'4-3-2-1（級進落）', mode:'major', s:'F F | Em Em | Dm Dm | C C'},
    {id:'k1345', zh:'1-3-4-5', mode:'major', s:'C C | Em Em | F F | G G'},
    {id:'lc', zh:'半音下行低音（6 → 1+/♯5 → 1/5 → V/V/3）', mode:'major', s:'Am Am | Caug/G# Caug/G# | C/G C/G | D/F# D/F#'},
    {id:'sy1', zh:'《說了再見》主歌：4-3-6-2-V/vi-6-1/5-V/V/3-iiø/3', mode:'major', s:'F F6 | Em7 Am | Dm9 E | Am7 C/G | D/F# Dm7b5/F | Em Am7 | Dm G7 | C C'},
    {id:'sy2', zh:'《說了再見》副歌：2-5-♯ivø-4-5/4-3-6', mode:'major', s:'Dm Dm | G F#m7b5 | F G/F | Em Am | Dm E | Am7 C/G | D/F# Dm7b5/F | Em Am'},
    {id:'m1', zh:'小調 i-VI-VII-III', mode:'minor', s:'Am Am | F F | G G | C C'},
    {id:'m2', zh:'小調 i-iv-V-i', mode:'minor', s:'Am Am | Dm Dm | E E | Am Am'},
    {id:'m3', zh:'小調低音級進落（i-i/♭7-VI-V）', mode:'minor', s:'Am Am/G | F F | E E | Am Am'},
  ];
  function tplStates(ctx, T){ const off=T.mode==='minor'?mod(ctx.key.tonic-9,12):mod(ctx.key.tonic,12);
    let list=T.s.split(/\s+/).filter(x=>x && x!=='|').map(t=>A.parseChord(t)); if(list.some(c=>!c)) return null;
    if(ctx.per===1) list=list.filter((_,i)=>i%2===0); else if(ctx.per!==2) return null;
    return list.map(c=>stateFor(ctx, mod(c.root+off,12), c.suf, mod((c.bass??c.root)+off,12))); }
  // 喺 Viterbi 揀咗嘅路上面，逐段試套範本：夾得過（加埋口味分）先用；用加權區間排程揀唔重疊嘅最好組合
  const triQ=suf=>/^m7b5|^dim/.test(suf)?'d':/^aug|#5/.test(suf)?'a':/^sus|7sus|9sus/.test(suf)?'s':/^m(?!aj)/.test(suf)?'m':'M';
  function applyTemplates(ctx, path, w, skip){
    if(!w) return {path, used:[]};
    const vcache=new Map();
    const variantsOf=st=>{ let v=vcache.get(st.key); if(v) return v; const q=triQ(st.suf);
      v=ctx.states.filter(x=>x.root===st.root && x.bass===st.bass && triQ(x.suf)===q && (q!=='d'||x.suf===st.suf)); if(!v.some(x=>x.key===st.key)) v.push(st); vcache.set(st.key,v); return v; };
    const N=path.length, sp=ctx.spans, mode=ctx.key.mode==='minor'?'minor':'major';
    const U=(i,st)=>unary(sp[i],st,ctx), Tr=(a,b,i)=>trans(a,b,ctx,sp[i].bar===sp[i-1].bar);
    const free=(i0,i1)=>{ let s=0; for(let i=i0;i<i1;i++){ s+=U(i,path[i]); if(i>i0) s+=Tr(path[i-1],path[i],i); } return s; };
    const byEnd=new Map();
    for(const T of TEMPLATES){ if(T.mode!==mode || (skip && skip.has(T.id))) continue; const full=tplStates(ctx,T); if(!full) continue;
      const vars=[full]; if(full.length>=16) vars.push(full.slice(0,full.length/2), full.slice(full.length/2));
      for(const sts of vars){ const L=sts.length;
        for(let i0=0;i0+L<=N;i0+=ctx.per){ let s=0, ok=true; const pick=[];
          // 範本定根音、大細三和弦同低音；每格自己揀最夾旋律嘅色彩（G → Gmaj7 / G6 / Gadd9…）
          for(let k=0;k<L;k++){ let bestSt=null, bu=-1e9; for(const v of variantsOf(sts[k])){ const u=U(i0+k,v); if(u>bu){ bu=u; bestSt=v; } }
            if(bu<-15){ ok=false; break; } pick.push(bestSt); s+=bu; if(k) s+=Tr(pick[k-1],pick[k],i0+k); }
          if(!ok) continue; const gain=s-free(i0,i0+L)+w*L;
          if(gain>0){ const c={i0, i1:i0+L, sts:pick, gain, T}; if(!byEnd.has(c.i1)) byEnd.set(c.i1,[]); byEnd.get(c.i1).push(c); } } } }
    const best=Array(N+1).fill(0), pick=Array(N+1).fill(null);
    for(let i=1;i<=N;i++){ best[i]=best[i-1]; for(const c of byEnd.get(i)||[]){ const v=best[c.i0]+c.gain; if(v>best[i]){ best[i]=v; pick[i]=c; } } }
    const out=path.slice(), used=[]; let i=N; while(i>0){ const c=pick[i]; if(c && best[i]!==best[i-1]){ for(let k=0;k<c.sts.length;k++) out[c.i0+k]=c.sts[k]; used.push({q0:sp[c.i0].q0, q1:sp[c.i1-1].q1, id:c.T.id, zh:c.T.zh}); i=c.i0; } else i--; }
    return {path:out, used:used.reverse()}; }
  function harmonize(melIn, o){
    const out=[]; const avoid=[];
    const base=prepare(melIn,o);
    const vers=o.versions||(base.mem?[{id:'mem', zh:'歌庫風格（照學咗嘅原曲配法）', d:{tpl:-1, orn:-1}}, ...VERSIONS]:VERSIONS);
    vers.forEach((V,vi)=>{
      const P={...base.P}; for(const k in V.d) P[k]=clamp01(P[k]+V.d[k]);
      const ctx={...base, P}; const r=rng((o.seed||11)+vi*7919);
      const lock=(o.locks||[]).length? base.spans.map(s=>{ const l=o.locks.find(e=>e.q0<s.q1-1e-6 && e.q1>s.q0+1e-6); return l?l.st:null; }):[];
      let {path}=viterbi(ctx,{seed:(o.seed||11)+vi*31, noise:(V.noise||0)+(o.noise||0), avoid, avoidW:vi?0.55:0, lock});
      // 經典進行範本（鎖住咗嘅和弦唔郁）
      const tp=lock.some(Boolean)?{path, used:[]}:applyTemplates(ctx, path, P.tpl||0, o.tplSkip); path=tp.path;
      path.forEach((st,i)=>{ (avoid[i]=avoid[i]||new Set()).add(st.key); });
      let ev=toEvents(ctx, repeatBars(ctx,path,r));
      if(o.locks && o.locks.length) ev=mergeLocks(ev, o.locks);
      ev=ornament(ctx, ev, r, P.orn);
      out.push({id:V.id, zh:V.zh, events:finish(ctx, ev), score:pathScore(ctx,path), path, P, templates:tp.used});
    });
    return {versions:out, ctx:base};
  }
  // 中途轉調：segs=[{q0,q1,key}]，每段用自己個調配，再駁返埋（例如 D 大調 → 升半音去 E♭）
  function harmonizeKeys(melIn, o, segs){
    segs=(segs||[]).filter(g=>g.q1>g.q0+1e-6); if(segs.length<2) return harmonize(melIn,o);
    const B=o.B||4, parts=[];
    for(const g of segs){ const m=melIn.filter(n=>n.qs>=g.q0-1e-6 && n.qs<g.q1-1e-6).map(n=>({...n, qs:n.qs-g.q0, qe:Math.min(n.qe,g.q1)-g.q0}));
      if(!m.length) continue; const db=Math.round(g.q0/B), o2={...o, key:g.key};
      let locks=(o.locks||[]).filter(l=>l.q0>=g.q0-1e-6 && l.q0<g.q1-1e-6);
      if(locks.length){ const c=prepare(m,o2); locks=locks.map(l=>({q0:l.q0-g.q0, q1:Math.min(l.q1,g.q1)-g.q0, bar:l.bar-db, st:stateFor(c,l.st.root,l.st.suf,l.st.bass)})); }
      o2.locks=locks; parts.push({g, db, r:harmonize(m,o2)}); }
    if(!parts.length) return harmonize(melIn,o);
    const sh=(e,p)=>({...e, q0:e.q0+p.g.q0, q1:e.q1+p.g.q0, bar:e.bar+p.db, key:p.g.key});
    const versions=parts[0].r.versions.map((v,vi)=>({id:v.id, zh:v.zh, P:v.P,
      events:parts.flatMap(p=>p.r.versions[vi].events.map(e=>sh(e,p))),
      templates:parts.flatMap(p=>(p.r.versions[vi].templates||[]).map(t=>({...t, q0:t.q0+p.g.q0, q1:t.q1+p.g.q0}))),
      score:parts.reduce((a,p)=>a+p.r.versions[vi].score,0)}));
    return {versions, ctx:parts[0].r.ctx, parts}; }
  function mergeLocks(ev, locks){
    const out=[];
    for(const e of ev){ let segs=[[e.q0,e.q1]];
      for(const l of locks) segs=segs.flatMap(([a,b])=> l.q1<=a+1e-6||l.q0>=b-1e-6 ? [[a,b]] : [[a,Math.min(b,l.q0)],[Math.max(a,l.q1),b]].filter(([x,y])=>y-x>1e-6));
      for(const [a,b] of segs) out.push({...e, q0:a, q1:b}); }
    for(const l of locks) out.push({q0:l.q0, q1:l.q1, bar:l.bar, st:l.st, locked:true});
    return out.sort((a,b)=>a.q0-b.q0);
  }
  /* ---------- 級數（羅馬數字）---------- */
  const RN=['I','♭II','II','♭III','III','IV','♯IV','V','♭VI','VI','♭VII','VII'];
  function roman(key, root, suf, bare){
    const rel=mod(root-key.tonic,12); let r=RN[rel];
    const minor=suf.startsWith('m')&&!suf.startsWith('maj'), dim=suf==='dim'||suf==='dim7'||suf==='m7b5';
    if(minor||dim) r=r.toLowerCase().replace('♭','♭').replace('♯','♯');
    if(bare) return r;
    if(suf==='dim') return r+'°'; if(suf==='dim7') return r+'°7'; if(suf==='m7b5') return r+'ø7'; if(suf==='aug') return r+'+';
    const tail=minor? suf.slice(1).replace(/^maj7$/,'(maj7)') : suf;
    return r+tail;
  }
  // 決定每粒和弦嘅顯示標籤 / 手法
  function finish(ctx, ev){
    return ev.map((e,i)=>{ const st=e.st, nx=ev[i+1];
      let tg=st.tg[0]; if(nx){ const m=st.tg.find(t=>t.tgt!=null && (nx.st.root===t.tgt)); if(m) tg=m; }
      let dev= st.dev || (tg.role==='sec'?'sec':tg.role==='sub'?'sub':tg.role==='pdim'?'pdim':tg.cat>0?'bor':'dia');
      const pv=ev[i-1];
      if(st.bt==='ped') dev='ped'; else if(st.bt==='tped') dev='tped';
      else if(pv && pv.st.root===st.root && pv.st.bass!==st.bass && mod(st.bass-pv.st.bass,12)>=10) dev='lc';
      else if(st.bt!=='root' && dev==='dia') dev='inv';
      if(st.suf.includes('sus') && nx && nx.st.root===st.root) dev='sus';
      // 顯示用級數：副屬 / 代理 / 減七 寫埋佢帶去邊度
      const key=ctx.key; let rn=roman(key, st.root, st.suf);
      if(nx && (dev==='sec'||dev==='sub'||dev==='pdim'||dev==='iiV') && (nx.st.root===tg.tgt || mod(nx.st.root-st.root,12)===5 || mod(nx.st.root-st.root,12)===11 || mod(nx.st.root-st.root,12)===1)){
        const tr=roman(key, nx.st.root, nx.st.suf, true), dq=isDom(st.suf)?st.suf.replace(/sus4|sus/,''):'7';
        if(dev==='sec' || (dev==='iiV' && isDom(st.suf))) rn = nx.st.root===key.tonic && mod(nx.st.root-st.root,12)===5 ? roman(key,st.root,st.suf) : 'V'+(dq==='7'||dq===''?'7':dq)+'/'+tr;
        else if(dev==='sub') rn='subV'+(dq||'7')+'/'+tr;
        else if(dev==='pdim') rn=roman(key, st.root, st.suf)+'→'+tr; }
      return {q0:e.q0, q1:e.q1, bar:e.bar, root:st.root, suf:st.suf, bass:st.bass, lab:tg.lab, rn, dev, orn:!!e.orn, locked:!!e.locked, st}; });
  }

  // 任何時間段嘅重拍音（編輯 / 手動配用）
  function Harm_must(ctx, e){ const B=ctx.B, strong=ctx.strongQ||(B===4?[0,2]:[0]), mel=ctx.mel, must=new Set(), soft=new Set();
    const at=t=>{ let hit=null; for(const n of mel) if(n.qs<=t+1e-6 && n.qe>t+1e-6 && (!hit||n.qs>hit.qs)) hit=n; return hit; };
    for(let b=Math.floor(e.q0/B); b*B<e.q1-1e-6; b++) for(const sq of strong){ const t=b*B+sq; if(t>=e.q0-1e-6 && t<e.q1-1e-6){ const n=at(t); if(n) must.add(mod(n.pitch,12)); } }
    const n0=at(e.q0); if(n0 && !must.has(mod(n0.pitch,12))) soft.add(mod(n0.pitch,12));
    return {must:[...must], soft:[...soft]}; }
  /* ---------- 單粒和弦嘅其他選擇（編輯用）---------- */
  function alternatives(ctx, evs, idx, n=16){
    const e=evs[idx], pv=evs[idx-1], nx=evs[idx+1];
    const span={q0:e.q0, q1:e.q1, ns:notesIn(ctx.mel,e.q0,e.q1,ctx.B), first:idx===0, last:idx===evs.length-1, cad:false};
    const P=ctx.P; const seen=new Set();
    const fe=Harm_must(ctx, e); span.must=fe.must; span.soft=fe.soft;
    const list=ctx.states.map(st=>{ let s=unary(span,st,ctx); if(pv) s+=trans(pv.st,st,ctx,pv.bar===e.bar); if(nx) s+=trans(st,nx.st,ctx,nx.bar===e.bar); return {st,s}; })
      .sort((a,b)=>b.s-a.s);
    // 同一個根音 + 低音最多出兩個（唔好成版都係 D9、D13、D7b9…），等選擇多啲唔同方向
    const out=[], cnt=new Map(); for(const x of list){ const k=x.st.key; if(seen.has(k)) continue; seen.add(k);
      const g=x.st.root+'/'+x.st.bass; const c=cnt.get(g)||0; if(c>=2 && x.st.key!==e.st.key) continue; cnt.set(g,c+1); out.push(x); if(out.length>=n) break; }
    if(!out.some(x=>x.st.key===e.st.key)) out.unshift({st:e.st, s:null});
    return out;
  }
  // 自由輸入嘅和弦 → state（就算唔喺候選表入面）
  function stateFor(ctx, root, suf, bass){
    const hit=ctx.states.find(s=>s.root===root && s.suf===suf && s.bass===bass); if(hit) return hit;
    const pcs=pcsOf(root,suf); const I=iv(suf);
    const rel=mod(root-ctx.key.tonic,12);
    let bt='root'; if(bass!==root){ const x=mod(bass-root,12); bt=(x===3||x===4)?'3rd':(x===7||x===6||x===8)?'5th':(x===10||x===11)?'7th':'ped'; }
    const sameRoot=ctx.states.find(s=>s.root===root && s.suf===suf) || ctx.states.find(s=>s.root===root);
    const tg=sameRoot?sameRoot.tg:[{lab:'?',role:'T',tgt:null,cat:1}];
    return {lab:tg[0].lab, rel, root, suf, bass, role:tg[0].role, tgt:tg[0].tgt, cat:tg[0].cat, cpx:CPX[suf]??1, pcs, core:coreOf(root,suf), bt, bcost:0.3, tg, key:root+'|'+suf+'|'+bass, custom:true};
  }

  /* ---------- 伴奏型（配和弦用）：清楚、唔濁 ----------
     原則：低音喺 D2–D3（38–50），唔會再低；和弦音放喺 C3 以上、旋律以下（最少隔小三度）；
     最多 3–4 粒音；3 度唔放喺 C3 以下（低音區音程限制）；換和弦時揀最近嘅轉位（聲部進行）。 */
  const PATTERNS={
    none:{zh:'唔加伴奏（淨係寫和弦名）'},
    rolled:{zh:'🌊 琶音和弦 rolled（每粒和弦由低至高掃一下）'},
    rolledBeat:{zh:'🌊 琶音和弦 rolled（每拍掃一下）'},
    oompah:{zh:'嘭–恰（低音＋後拍和弦，兒歌 / 進行曲）'},
    alberti:{zh:'分解 do–so–mi–so（1-5-3-5，阿爾貝蒂低音）'},
    b1585:{zh:'分解 do–so–do–so（1-5-8-5）'},
    arp:{zh:'琶音 1-5-8-10（抒情）'},
    block:{zh:'柱式和弦（每拍一下，低音只喺拍頭）'},
    hold:{zh:'長音和弦（每粒和弦按一下）'},
    // 《說了再見》原版鋼琴譜（v1）左手：每半小節 8 分音符 1–5–[8+10]–5
    jay8:{zh:'周杰倫式分解 1-5-[8+10]-5（8 分音符，第三下兩粒一齊）', mood:'抒情'},
    q1585:{zh:'四分音符分解 1-5-8-5（慢、留白）', mood:'抒情'},
    // 網上鋼琴版（Piano score from online）左手：八度長低音、八度跳、切分八度
    octHalf:{zh:'八度長低音（每半小節按一下，最留白）', mood:'抒情'},
    octBounce:{zh:'八度跳 1-8（四分音符）', mood:'抒情'},
    syncOct:{zh:'切分八度 1-8-·-1（拍頭、半拍、後半拍）', mood:'推進'},
    arp16:{zh:'16 分音符琶音上落 1-5-8-10-12-10-8-5（激昂）', mood:'激昂'},
    pop8:{zh:'流行 8 分柱式（低音 1、3 拍＋8 分和弦，激昂）', mood:'激昂'},
    s332:{zh:'3-3-2 切分（流行 / 搖滾抒情）', mood:'推進'},
    bossa:{zh:'Bossa Nova（低音 1–5 ＋ 切分和弦）', mood:'輕鬆'},
    offbeat:{zh:'Off beat 拍子（低音打拍頭、和弦打後半拍「嘭–恰」）', mood:'推進'},
    stab:{zh:'動態「鋤」Chord（重拍大力、切分短促，副歌用）', mood:'激昂'},
    learned:{zh:'📚 學返歌庫原曲嘅左手型（要先「學習」有左右手嘅譜）', mood:'原曲'},
    cello:{zh:'大提琴 / 低音聲部：每拍 1–5（屬和弦用 3 度、樂段尾八度落）', mood:'低音', bassOnly:true},
  };
  // 大提琴（或者低音結他）伴奏：一拍一粒，拍頭彈根音（G2–F♯3 之間），之後彈五度；屬功能和弦（V、V/V…）彈三度（導音），
  // 樂段尾 V → I 嘅 V 最後一拍跌落低八度；中段終止 = 根音 + 休止；最尾一小節 = 根音兩次。
  function cello(events, o){ const B=o.B, beat=o.beatQ||1, key=o.key||{tonic:0,mode:'major'}, out=[], nb=Math.ceil(Math.max(0,...events.map(e=>e.q1))/B-1e-9);
    const lo=o.lo??43, hi=lo+11, inR=pc=>{ for(let p=lo;p<=hi;p++) if(mod(p,12)===pc) return p; return lo; };
    const rel=pc=>mod(pc-key.tonic,12), isMaj=suf=>!/^m(?!aj)|^dim|^m7b5|^sus/.test(suf);
    const domFn=e=>isMaj(e.suf) && (key.mode==='major'?[7,2,4,9,11]:[7,2,0,5]).includes(rel(e.root)) && !(key.mode==='minor'&&rel(e.root)===7&&/^m/.test(e.suf));
    const tonic=e=>rel(e.root)===0;
    const at=q=>events.find(e=>e.q0<=q+1e-6 && e.q1>q+1e-6);
    for(let q=0;q<nb*B-1e-6;q+=beat){ const e=at(q); if(!e) continue; const bar=Math.floor(q/B+1e-9), k=Math.round((q-bar*B)/beat), nPer=Math.round(B/beat);
      const fifthBass=mod(e.bass-e.root,12)===7, rootPc=fifthBass?e.root:e.bass, r=inR(rootPc);
      const tones=coreOf(e.root,e.suf), third=tones.find(pc=>[3,4].includes(mod(pc-e.root,12))), fifth=tones.find(pc=>[6,7,8].includes(mod(pc-e.root,12)));
      const upPc=domFn(e)&&third!=null?third:(fifth??third??e.root); let up=r+mod(upPc-r,12); if(up===r) up+=12;
      const j=Math.round((q-Math.max(e.q0,bar*B))/beat);   // 呢粒和弦開始之後第幾拍
      const last=bar===nb-1, nextBar=at((bar+1)*B), nextB=bar+1;
      const sectionEnd=b=>b===nb-1 || (b+1)%16===0 || (b>=16 && b%8===0);
      let p;
      if(last && tonic(e)) p=r;                                                     // 最尾：根音
      else if(!last && tonic(e) && (bar+1)%16===0 && k===nPer-1){ continue; }        // 中段樂段尾：根音 + 休止
      else if(k===nPer-1 && j>0 && nextBar && tonic(nextBar) && !tonic(e) && rel(e.root)===7 && sectionEnd(nextB)) p=r-12;   // V → I 樂段尾：八度落
      else p=(k===0||j%2===0)?r:up;
      out.push({pitch:p, qs:q, qe:q+beat*0.95, vel:j===0?72:62, hand:'l'}); }
    return out; }
  // 去雜音：伴奏音同時響緊嘅旋律音相差半音（小二度 / 大七度 / 小九度）就好刺耳 → 換做同一粒和弦入面唔撞嘅音，冇得換就唔彈（低音唔郁）
  function declash(out, mel, events){ const res=[];
    const evAt=q=>events.find(e=>e.q0<=q+1e-6 && e.q1>q+1e-6);
    const evLow=new Map(); for(const n of out){ const e=evAt(n.qs); if(e) evLow.set(e, Math.min(evLow.get(e)??999, n.pitch)); }
    for(const n of out){ const ms=mel.filter(m=>m.qs<n.qe-1e-6 && m.qe>n.qs+1e-6 && Math.abs(m.pitch-n.pitch)<26);
      const bad=p=>ms.some(m=>{ const d=Math.abs(m.pitch-p)%12; return d===1||d===11; }) || ms.some(m=>p>=m.pitch-1);
      if(!bad(n.pitch)){ res.push(n); continue; }
      const e=evAt(n.qs), isBass=e && n.pitch===evLow.get(e) && mod(n.pitch,12)===mod(e.bass,12);
      if(isBass){ res.push(n); continue; }
      if(!e) continue; const tones=coreOf(e.root,e.suf); let best=null;
      for(let d=1; d<=7 && best==null; d++) for(const p of [n.pitch-d, n.pitch+d]) if(tones.includes(mod(p,12)) && !bad(p) && !out.some(x=>x!==n && x.pitch===p && Math.abs(x.qs-n.qs)<1e-6)){ best=p; break; }
      if(best!=null) res.push({...n, pitch:best}); }
    return res; }
  // 學返原曲左手型：每半小節搵歌庫入面最似（旋律 + 和弦種類）嗰格，將嗰格嘅左手音型搬落而家嘅和弦
  function learnedAcc(events, mel, o){ const M=memOf(o.profile); if(!M || !M.ent.some(e=>e.fig)) return accomp0(events, mel, {...o, pattern:'jay8'});
    const B=o.B, L=B%2===0&&B>=4?B/2:B, key=o.key||{tonic:0,mode:'major'}, out=[];
    const nearPc=(pc,ref)=>{ let best=null; for(let p=ref-6;p<=ref+6;p++) if(mod(p,12)===pc && (best==null||Math.abs(p-ref)<Math.abs(best-ref))) best=p; return best; };
    for(const e of events){ const tones=coreOf(e.root,e.suf), th=tones.find(pc=>[3,4].includes(mod(pc-e.root,12))), fi=tones.find(pc=>[6,7,8].includes(mod(pc-e.root,12))), sv=tones.find(pc=>[9,10,11].includes(mod(pc-e.root,12)));
      for(let q=Math.floor(e.q0/L+1e-9)*L; q<e.q1-1e-6; q+=L){ const a=Math.max(q,e.q0), b=Math.min(q+L,e.q1); if(b<=a+1e-6) continue;
        const top=memMatch(M, mel, q, q+L, L, B, key).filter(x=>x.e.fig); if(!top.length) continue; const tq=tri3(e.suf), slash=e.bass!==e.root;
        const pick=top.find(x=>tri3(x.e.ch.suf)===tq && (x.e.ch.b!==x.e.ch.r)===slash) || top.find(x=>tri3(x.e.ch.suf)===tq) || top[0];
        const E=pick.e, f=E.fig, bassDeg=mod(E.ch.b-E.ch.r,12), bp=Math.max(33,Math.min(57,nearPc(e.bass,f.bp)));
        const mapPc=n=>{ if(n.iv===0 || (bassDeg && n.deg===bassDeg)) return e.bass; const d=n.deg; if(d===0) return e.root; if(d===3||d===4) return th??mod(e.root+d,12); if(d>=6&&d<=8) return fi??mod(e.root+7,12); if(d===10||d===11) return sv??e.root; return mod(e.root+d,12); };
        for(const n of f.ns){ const t=q+n.dq; if(t<a-1e-6 || t>=b-1e-6) continue; const pc=mapPc(n); const p=nearPc(pc, bp+n.iv); if(p==null) continue;
          out.push({pitch:p, qs:t, qe:Math.min(t+n.d, e.q1, t+2*L), vel:n.iv===0?70:54, hand:'l'}); } } }
    return out; }
  // 搶拍（off beat）：喺小節線換嘅和弦，伴奏提早半拍入（和弦名照寫喺拍頭）
  function anticipate(events, B, amt=0.5){ const ev=events.map(e=>({...e}));
    for(let i=1;i<ev.length;i++){ const e=ev[i], p=ev[i-1]; if(Math.abs(mod(e.q0,B))>1e-6 || p.q1-p.q0<2*amt+1e-6 || Math.abs(p.q1-e.q0)>1e-6) continue; p.q1-=amt; e.q0-=amt; }
    return ev; }
  // 樂句空位加小句（copy & paste）：旋律長音 / 休止 ≥ 2 拍嗰度，加一句固定形狀嘅小句（8 分 – 8 分 – 4 分，由高至低行和弦音），
  // 同一句「套」落每粒和弦：形狀一樣、音跟和弦變，所以即興都似設計好
  function fills(events, melIn, o){ const B=o.B, beat=o.beatQ||1, mel=melIn.slice().sort((a,b)=>a.qs-b.qs), out=[], end=events.length?events[events.length-1].q1:0;
    const shape=o.shape||[[0,0.5],[0.5,0.5],[1,1]]; const need=shape[shape.length-1][0]+shape[shape.length-1][1];
    const evAt=q=>events.find(e=>e.q0<=q+1e-6 && e.q1>q+1e-6);
    let lastQ=-1e9;
    for(let i=0;i<mel.length;i++){ const n=mel[i], nx=mel[i+1], gapEnd=nx?nx.qs:end;
      let q=Math.ceil((n.qs+beat-1e-6)/beat)*beat; if(q+need>gapEnd+1e-6 || q-lastQ<B-1e-6) continue;
      const e=evAt(q); if(!e) continue; const held=n.qe>q+1e-6, top=(held?n.pitch-3:Math.min(n.pitch, nx?nx.pitch:n.pitch)-1);
      const tones=pcsOf(e.root,e.suf); const cand=[]; for(let p=Math.min(top,79);p>=Math.max(55,top-14);p--) if(tones.includes(mod(p,12))) cand.push(p);
      if(cand.length<shape.length) continue;
      shape.forEach(([dq,d],k)=>{ const t=q+dq, ek=evAt(t)||e, tk=pcsOf(ek.root,ek.suf); let p=cand[k]; if(!tk.includes(mod(p,12))){ const alt=cand.find(x=>x<=cand[Math.max(0,k-1)] && tk.includes(mod(x,12))); if(alt!=null) p=alt; }
        out.push({pitch:p, qs:t, qe:Math.min(t+d, gapEnd), vel:k===0?60:54, hand:'l', fill:true}); });
      lastQ=q; }
    return out; }
  function accomp(events, melIn, o){
    if(o.pattern==='cello') return cello(events, o);
    if(o.pattern==='learned'){ const raw=learnedAcc(events, melIn, o); return o.declash===false?raw:declash(raw, melIn.slice().sort((a,b)=>a.qs-b.qs), events); }
    const raw=accomp0(events, melIn, o); return o.declash===false ? raw : declash(raw, melIn.slice().sort((a,b)=>a.qs-b.qs), events); }
  function accomp0(events, melIn, o){
    const pat=o.pattern||'alberti', B=o.B, beat=o.beatQ||1, out=[]; if(pat==='none') return out;
    const mel=melIn.slice().sort((a,b)=>a.qs-b.qs);
    const melLow=(a,b)=>{ let lo=99; for(const n of mel) if(n.qe>a+1e-6 && n.qs<b-1e-6) lo=Math.min(lo,n.pitch); return lo===99?72:lo; };
    const near=(pc,ref,lo,hi)=>{ let best=null; for(let p=lo;p<=hi;p++) if(mod(p,12)===pc && (best==null||Math.abs(p-ref)<Math.abs(best-ref))) best=p; return best; };
    let pBass=45, pUp=null;
    const N=(p,a,b,v)=>{ if(p!=null && b>a+1e-6) out.push({pitch:p, qs:a, qe:b, vel:v, hand:'l'}); };
    for(const e of events){
      const len=e.q1-e.q0; if(len<=1e-6) continue;
      const tones=coreOf(e.root,e.suf).slice(0,4);                 // 只用骨幹音：三和弦 + 7 度
      // 「伴奏彈埋色彩音」：9、11、13 都放入上面嘅和弦（低音已經有根音，上面先放 3、7、色彩音，五度最後先）
      const allPc=pcsOf(e.root,e.suf), colPcs=o.color?allPc.filter(pc=>!tones.includes(pc)):[];
      const colOrder=()=>{ const seen=new Set(), L0=[];
        for(const x of [4,3,5,10,11]) { const pc=mod(e.root+x,12); if(allPc.includes(pc) && !seen.has(pc)){ seen.add(pc); L0.push(pc); } }
        for(const pc of colPcs) if(!seen.has(pc)){ seen.add(pc); L0.push(pc); }
        for(const x of [9,2,6,8,7]){ const pc=mod(e.root+x,12); if(allPc.includes(pc) && !seen.has(pc)){ seen.add(pc); L0.push(pc); } }
        return L0.filter(pc=>pc!==mod(e.bass,12)||L0.length<=2); };
      const third=tones.find(pc=>[3,4].includes(mod(pc-e.root,12))), fifth=tones.find(pc=>[6,7,8].includes(mod(pc-e.root,12)));
      const bass=near(e.bass, pBass, 38, 50); pBass=bass;
      const ceil=Math.min(67, melLow(e.q0,e.q1)-3), floor=bass<48?Math.max(48,bass+7):bass+3;
      // 上面嘅和弦（close position）：揀同上一個最近嘅轉位；位唔夠（旋律好低）就減少音數，唔會同旋律撞
      let want=(pat==='block'||pat==='hold'||pat.startsWith('rolled'))&&!colPcs.length?tones.slice(0,4):colPcs.length?colOrder().slice(0,(pat==='block'||pat==='hold'||pat.startsWith('rolled'))?4:3):tones.slice(0,3), up=[];
      const stack=(start,w)=>{ const v=[]; let x=start-1; for(let k=0;k<w.length;k++){ x++; let t=0; while(!w.includes(mod(x,12)) && t<13){ x++; t++; } v.push(x); } return v; };
      for(let tries=0; tries<3 && !up.length; tries++){
        const cands=[]; for(let st=floor; st<=ceil; st++){ if(!want.includes(mod(st,12))) continue; const v=stack(st,want); if(new Set(v.map(p=>mod(p,12))).size===want.length && v[v.length-1]<=ceil) cands.push(v); }
        if(cands.length) up=cands.reduce((A,Bv)=>{ const d=v=>pUp?v.reduce((t,p,i)=>t+Math.abs(p-(pUp[Math.min(i,pUp.length-1)])),0):Math.abs(v[0]-55); return d(Bv)<d(A)?Bv:A; });
        else want=colPcs.length?want.slice(0,Math.max(1,want.length-1)):want.length>2?want.filter(pc=>pc!==(mod(e.bass-e.root,12)===0?e.root:fifth)).slice(0,want.length-1):want.slice(0,1); }
      up=[...new Set(up)].sort((a,b)=>a-b); pUp=up;
      // 分解和弦用嘅音：x5 ≈ 低音上面五度嘅和弦音；x3 = 另一粒和弦音（低音低過 C3 就放高八度做 10 度，唔會濁）
      const pick=(ref,lo,hi,excl)=>{ let best=null; for(let p=lo;p<=hi;p++){ const pc=mod(p,12); if(!tones.includes(pc)||excl.includes(pc)) continue; if(best==null||Math.abs(p-ref)<Math.abs(best-ref)) best=p; } return best; };
      const p5=pick(bass+7,bass+5,bass+9,[mod(bass,12)]) ?? pick(bass+7,bass+3,bass+11,[mod(bass,12)]) ?? bass+12;
      const p3b=(bass<48?pick(bass+16,bass+13,bass+19,[mod(bass,12),mod(p5,12)]):pick(bass+4,bass+3,bass+11,[mod(bass,12),mod(p5,12)])) ?? p5+5;
      const p8=bass+12;
      // 色彩音（9 → 7 → 6）代替分解和弦入面嘅八度：1-5-9-10、1-5-7-10，一聽就知加咗色彩
      const cpc=colPcs.length?([2,11,10,9].map(x=>mod(e.root+x,12)).find(pc=>allPc.includes(pc)&&pc!==mod(bass,12))):null;
      const p8c=cpc==null?p8:(()=>{ let best=p8; for(let p=bass+9;p<=bass+15;p++) if(mod(p,12)===cpc){ best=p; break; } return best<=melLow(e.q0,e.q1)-2?best:p8; })();   // 冇位放（旋律太低）就照用八度
      const at=(q)=>mod(q,B);
      if(pat==='oompah'){
        for(let q=e.q0;q<e.q1-1e-6;q+=beat){ const d=Math.min(beat,e.q1-q), first=q===e.q0||Math.abs(at(q))<1e-6, mid=B===4&&Math.abs(at(q)-2)<1e-6;
          if(first) N(bass,q,q+d*0.9,74); else if(mid) N(p5-12>=36?p5-12:p5,q,q+d*0.9,66); else up.forEach(p=>N(p,q,q+d*0.6,54)); } }
      else if(pat==='hold'){ N(bass,e.q0,e.q1,72); up.forEach(p=>N(p,e.q0+0.02,e.q1,52)); }
      else if(pat==='rolled'||pat==='rolledBeat'){ // 琶音和弦：成粒和弦（低音 + 上面）一齊寫，加琶音記號，播嗰陣由低至高掃
        const step=pat==='rolled'?(e.q1-e.q0):beat; for(let q=e.q0;q<e.q1-1e-6;q+=step){ const d=Math.min(step,e.q1-q); const k0=out.length;
          N(bass,q,q+d,q===e.q0?72:64); up.forEach(p=>N(p,q,q+d,q===e.q0?54:48)); for(let k=k0;k<out.length;k++) out[k].orn='arpeggio'; } }
      else if(pat==='block'){ N(bass,e.q0,e.q1,72); for(let q=e.q0;q<e.q1-1e-6;q+=beat){ const d=Math.min(beat,e.q1-q); up.forEach(p=>N(p,q,q+d*0.85,q===e.q0?56:50)); } }
      else if(['jay8','q1585','octHalf','octBounce','syncOct','arp16','pop8','s332','bossa','offbeat','stab'].includes(pat)){
        const HB=B%2===0&&B>=4?B/2:B;                                  // 半小節（4/4 = 2 拍）；3/4 就成小節
        const p10=(()=>{ const t=p3b>p8?p3b:p3b+12; return t>p8+9?t-12:t; })(), p12=p5+12, ob=bass+12;
        const lim=(p,q,d)=>{ const top=melLow(q,q+d)-2; while(p>top && p-12>bass) p-=12; return p>top?null:p; };
        const cells=[]; // 每半小節（或者和弦開始）一格
        for(let q=e.q0;q<e.q1-1e-6;){ const nb=Math.min(e.q1, Math.floor(q/HB+1e-6)*HB+HB); cells.push([q,nb]); q=nb; }
        for(const [a,b] of cells){ const L=b-a, first=a===e.q0;
          const hit=(rel,dur,ps,v)=>{ const q=a+rel; if(q>=b-1e-6) return; const d=Math.min(dur,b-q); for(const p of ps){ const pp=p===bass?p:p===ob?(ob<=melLow(q,q+d)-3?ob:null):lim(p,q,d); if(pp!=null) N(pp,q,q+d*0.95,v); } };
          if(pat==='jay8'){ const seq=[[bass],[p5],[p8c,p10],[p5]]; for(let k=0;k*0.5<L-1e-6;k++) hit(k*0.5,0.5,seq[k%4],k===0?70:k%4===2?54:48); }
          else if(pat==='q1585'){ const seq=[[bass],[p5],[p8c],[p5]]; for(let k=0;k<L-1e-6;k++) hit(k,1,seq[k%4],k===0?70:50); }
          else if(pat==='octHalf'){ hit(0,L,[bass,ob],first?72:64); }
          else if(pat==='octBounce'){ for(let k=0;k<L-1e-6;k++) hit(k,1,[k%2?ob:bass],k===0?70:56); }
          else if(pat==='syncOct'){ hit(0,0.5,[bass],70); hit(0.5,1,[ob],56); hit(1.5,0.5,[bass],60); if(L>2) hit(2,L-2,[bass],60); }
          else if(pat==='arp16'){ const seq=[bass,p5,p8c,p10,p12,p10,p8,p5]; for(let k=0;k*0.25<L-1e-6;k++) hit(k*0.25,0.25,[seq[k%8]],k===0?68:k%4===0?54:44); }
          else if(pat==='pop8'){ hit(0,L,[bass,ob],72); for(let k=1;k*0.5<L-1e-6;k++) hit(k*0.5,0.4,up,k%2?46:52); }
          else if(pat==='s332'){ const H=[0,1.5,3].map(x=>x-mod(a,B)).filter(x=>x>=-1e-6 && x<L-1e-6); if(first && !H.some(x=>Math.abs(x)<1e-6)) H.unshift(0);
            H.forEach((x,i)=>{ const d=(H[i+1]??L)-x; hit(x,d,[bass].concat(up),i===0?70:60); }); }
          else if(pat==='bossa'){ hit(0,1.5,[bass],68); hit(1.5,0.5,[p5-12>=36?p5-12:p5],56); hit(0.5,0.5,up,46); hit(1.5,0.5,up,50); }
          else if(pat==='offbeat'){ for(let k=0;k<L-1e-6;k++){ if(k%2===0) hit(k,0.5,[k===0?bass:(p5-12>=36?p5-12:bass)],k===0?72:62); else hit(k,0.45,[bass],52); hit(k+0.5,0.4,up,k===0?56:50); } }
          else if(pat==='stab'){ // 「鋤」：拍頭成粒和弦大力短促，後半拍切分輕啲；半小節最尾嗰下推去下一粒
            const v0=first?86:78; hit(0,0.45,[bass,ob].concat(up),v0); if(L>=2-1e-6){ hit(1.5,0.35,up,60); } else if(L>=1-1e-6) hit(0.5,0.35,up,58); }
        } }
      else { // 八分音符分解
        const seq=pat==='alberti'?[bass,p5,p3b,p5]:pat==='b1585'?[bass,p5,p8c,p5]:[bass,p5,p8c,p3b+(p3b<p8?12:0),p8,p5];
        let k=0; for(let q=e.q0;q<e.q1-1e-6;q+=0.5,k++){ const d=Math.min(0.5,e.q1-q); let p=seq[k%seq.length]; const top=melLow(q,q+d)-2; if(p!==bass && p>top){ p-=12; if(p<=bass) continue; } N(p, q, q+d*0.95, k===0?70:k%2?50:56); } }
    }
    return out;
  }
  return {anticipate, fills, learnSong, memOf, memMatch, cello, colorCost, harmonizeKeys, TEMPLATES, applyTemplates, PATTERNS, accomp, PRESETS, VERSIONS, DEV, CPX, roman, coreOf, mustOK, mustFor:Harm_must, harmonize, alternatives, prepare, stateFor, notesIn, fit, unary, trans, pcsOf, buildStates, pathScore, viterbi, finish, toEvents, ornament};
})();
if(typeof module!=='undefined'){ module.exports.Harm=Harm; }
/* ==HARM END== */
