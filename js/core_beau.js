/* Music Editor v69 美化和弦引擎（色彩延伸、低音級進與副屬） */
/* ==BEAU START== */
/* 美化和弦：旋律一粒都唔郁，將而家嘅和弦一步步加靚（色彩音 7 / 9 / 11、sus4 解決、低音級進、副屬、經過減七、借用 IVm、重複樂句換和弦、副歌濃啲）。
   每一步都會檢查：重拍音一定喺和弦骨幹入面（「重拍音一定係和弦音」開咗嘅話）、加落去嘅音唔會同旋律撞半音、唔會同低音撞小九度。純運算，可以喺 Node 測試。 */
const Beau=(()=>{
  const mod=(a,n)=>((a%n)+n)%n, EPS=1e-6, H=Harm;
  const pcs=(r,s)=>H.pcsOf(r,s), core=(r,s)=>H.coreOf(r,s);
  const CPX=s=>H.CPX[s]??1;
  const triOf=s=>(s==='dim'||s==='m7b5'||s==='dim7')?'dim':(s==='aug'||s==='7#5')?'aug':(s.startsWith('sus')||/sus/.test(s))?'sus':(s.startsWith('m')&&!s.startsWith('maj'))?'m':'';
  const isDomSuf=s=>['','7','9','13','7b9','7#9','7b13','13b9'].includes(s);
  const scaleOf=key=>new Set((key.mode==='minor'?[0,2,3,5,7,8,10,11]:[0,2,4,5,7,9,11]).map(i=>mod(key.tonic+i,12)));
  const pcDist=(a,b)=>{ const d=mod(a-b,12); return Math.min(d,12-d); };
  const WHY={ext:'加色彩音', sus:'掛四解決', bass:'低音級進', sec:'副屬和弦', dom:'加屬七推返主和弦', iiV:'相關 ii–V', dim:'經過減七', bor:'借用小調 IVm', sub:'重複樂句換和弦', };

  // 色彩音候選（深淺 1 輕 / 2 中 / 3 濃），按調內功能揀
  function extCands(e, nx, key, d){ const rel=mod(e.root-key.tonic,12), t=triOf(e.suf), k=rel+'|'+e.suf, i=Math.max(0,Math.min(2,d-1));
    const T=key.mode==='minor'?{
      '0|m':[['m7','madd9'],['madd9','m7','m9'],['m9','m11','madd9','m7']], '0|m7':[[],['m9'],['m9','m11']],
      '2|dim':[['m7b5'],['m7b5'],['m7b5']], '3|':[['maj7','add9'],['maj7','add9'],['maj9','maj7','add9']],
      '5|m':[['m7'],['m7','m9'],['m9','m11','m7']], '5|m7':[[],['m9'],['m9','m11']], '7|m':[['m7'],['m7'],['m7']],
      '7|':[['7'],['7'],['7b9','7']], '7|7':[[],[],['7b9']], '8|':[['maj7','add9'],['maj7','add9'],['maj9','maj7','add9']], '8|maj7':[[],[],['maj9']],
      '10|':[['add9'],['add9'],['add9','9']] }
    :{ '0|':[['add9'],['add9','maj7','6'],['maj9','6/9','add9','maj7']], '0|maj7':[[],[],['maj9']], '0|add9':[[],[],['6/9','maj9']],
      '5|':[['add9','maj7'],['maj7','add9','6'],['maj9','maj7','add9','6/9']], '5|maj7':[[],[],['maj9']], '5|add9':[[],['maj9'],['maj9']],
      '2|m':[['m7'],['m7'],['m9','m11','m7']], '2|m7':[[],[],['m9','m11']], '4|m':[['m7'],['m7'],['m7']],
      '7|':[['7'],['9','7'],['9','13','7']], '7|7':[[],['9'],['9','13']],
      '9|m':[['m7'],['m9','m7'],['m9','m11','m7']], '9|m7':[[],['m9'],['m9','m11']], '11|dim':[['m7b5'],['m7b5'],['m7b5']] };
    if(T[k]) return T[k][i];
    // 調外大和弦，跟住去四度上（屬功能，例如 E → Am、D → G）→ 屬七
    if(t==='' && nx && mod(nx.root-e.root,12)===5 && (e.suf===''||e.suf==='7')){ const minT=triOf(nx.suf)==='m';
      return [[e.suf===''?'7':''].filter(Boolean), e.suf===''?['7']:['9'], minT?['7b9','7']:['9','13','7']][i].filter(s=>s!==e.suf); }
    if(t==='m' && e.suf==='m') return [['m7'],['m7','m6'],['m7','m6']][i];   // 借用 / 調外小和弦
    return []; }

  function make(mel, o){ const key0=o.key, B=o.B, beat=o.beatQ||1, strongQ=o.strongQ||(B===4?[0,2]:[0]), strict=o.strict!==false;
    const keyAt=o.keyAt||(()=>key0); const ms=mel.slice().sort((a,b)=>a.qs-b.qs);
    const sounding=t=>{ let hit=null; for(const n of ms){ if(n.qs>t+EPS) break; if(n.qe>t+EPS) hit=n; } return hit; };
    function must(q0,q1){ const s=new Set(); for(let b=Math.floor(q0/B+EPS); b*B<q1-EPS; b++) for(const sq of strongQ){ const t=b*B+sq; if(t>=q0-EPS && t<q1-EPS){ const n=sounding(t); if(n) s.add(mod(n.pitch,12)); } }
      // 冇重拍嘅短和弦（例如第 4 拍插嘅副屬）：開頭嗰粒音都要係和弦音
      if(!s.size){ const n=sounding(q0+EPS); if(n && n.qe-Math.max(n.qs,q0)>=beat*0.5-EPS) s.add(mod(n.pitch,12)); }
      return [...s]; }
    const over=(q0,q1)=>ms.filter(n=>n.qs<q1-EPS && n.qe>q0+EPS && Math.min(n.qe,q1)-Math.max(n.qs,q0)>=Math.min(0.25,beat/4)-EPS);
    // c = {root, suf, bass}；old = 原本嘅和弦（用嚟計邊啲係新加嘅音）
    function fits(c, q0, q1, old){ const P=pcs(c.root,c.suf), C=core(c.root,c.suf), key=keyAt(q0), sc=scaleOf(key);
      const O=old?new Set(pcs(old.root,old.suf)):new Set(), fresh=P.filter(pc=>!O.has(pc)||!sc.has(pc));
      for(const pc of must(q0,q1)) if(!(strict?C:P).includes(pc)) return false;
      const mpc=[...new Set(over(q0,q1).map(n=>mod(n.pitch,12)))];
      // 伴奏喺旋律下面：旋律高過新加嘅音半音（小九度 / 小二度，例如 Cmaj7 嘅 B 頂住旋律 C）一定撞；
      // 新加嘅音高過旋律半音 = 大七度，係色彩（Fmaj7 頂 E 旋律）；但調外嘅音（例如 A7 嘅 C♯ 對住旋律 C）兩邊都唔得
      for(const t of fresh){ if(mod(t-c.bass,12)===1 && t!==c.bass) return false;                      // 同低音撞小九度
        for(const m of mpc){ if(m===t) continue; const d=mod(m-t,12); if(d===1 || (d===11 && !sc.has(t))) return false; } }
      if(triOf(c.suf)==='sus'){ const th=[3,4].map(x=>mod(c.root+x,12)); if(mpc.some(m=>th.includes(m))) return false; }   // 掛四 / 掛二：旋律有三度就唔掛
      for(const m of mpc) if(m!==c.bass && mod(m-c.bass,12)===1) return false;                          // 旋律喺低音上面半音（小九度）
      return true; }
    return {must, over, fits, keyAt, B, beat, strongQ, ms}; }

  function run(evsIn, mel, o){
    const X=make(mel,o), B=X.B, beat=X.beat, st=o.steps||{}, D=Math.max(1,Math.min(3,o.depth||2)), log=[], keyAt=X.keyAt;
    let evs=evsIn.map(e=>({q0:e.q0, q1:e.q1, root:e.root, suf:e.suf, bass:e.bass??e.root, src:e.src, vo:e.vo, vx:e.vx})).filter(e=>e.q1>e.q0+EPS).sort((a,b)=>a.q0-b.q0);
    const end=evs.length?evs[evs.length-1].q1:0, nb=Math.ceil(end/B-EPS);
    const L=x=>({root:x.root,suf:x.suf,bass:x.bass});
    const rel=(e)=>mod(e.root-keyAt(e.q0).tonic,12);
    // 副歌（旋律最高嗰幾段）濃一級、其他照揀嘅深淺
    const depthAt=(()=>{ if(!st.sect) return ()=>D; const G=nb>=24?8:4, groups=[];
      for(let b=0;b<nb;b+=G){ const ns=X.ms.filter(n=>n.qs>=b*B-EPS && n.qs<(b+G)*B-EPS); if(!ns.length){ groups.push(null); continue; }
        groups.push(ns.reduce((t,n)=>t+n.pitch*(n.qe-n.qs),0)/ns.reduce((t,n)=>t+(n.qe-n.qs),0)); }
      const v=groups.filter(x=>x!=null).sort((a,b)=>a-b), cut=v.length>=3?v[Math.floor(v.length*0.6)]:Infinity;
      return q=>{ const g=groups[Math.floor(q/B/G+EPS)]; return g!=null && g>=cut ? Math.min(3,D+1) : D; }; })();

    /* ① 重複樂句換和弦（和弦重組）：第二次出現嘅同一句旋律，換做功能相近嘅代理和弦 */
    if(st.sub && nb>=4){ const W=2, sig=[]; for(let b=0;b<nb;b++) sig.push(X.ms.filter(n=>n.qs>=b*B-EPS && n.qs<(b+1)*B-EPS).map(n=>n.pitch+'@'+(Math.round((n.qs-b*B)*8)/8)).join(','));
      const winSig=b=>{ const s=sig.slice(b,b+W); return s.length===W && s.every(x=>x.split(',').length>=2)?s.join('|'):null; };
      const harmSig=b=>evs.filter(e=>e.q0>=b*B-EPS && e.q0<(b+W)*B-EPS).map(e=>e.root+e.suf).join(',');
      const seen=new Map(), done=new Set();
      for(let b=0;b+W<=nb;b++){ const s=winSig(b); if(!s) continue; const first=seen.get(s);
        if(first==null){ seen.set(s,b); continue; } if(b<first+W || done.has(b)) continue; if(harmSig(b)!==harmSig(first)) continue;
        for(let k=0;k<W;k++) done.add(b+k);
        const SUBM=keyAt(b*B).mode==='minor'?{'0|m':[[8,'maj7'],[3,'']], '5|m':[[2,'m7b5']], '8|':[[0,'m7'],[5,'m7']], '3|':[[0,'m7']]}
          :{'0|':[[9,'m7'],[4,'m7'],[0,'',4]], '5|':[[2,'m7'],[5,'',9]], '9|m':[[5,'maj7'],[0,'',4]], '2|m':[[5,'']], '4|m':[[0,'',4]], '9|m7':[[5,'maj7']], '2|m7':[[5,'maj7']]};
        let n=0; const inW=evs.filter(e=>e.q0>=b*B-EPS && e.q1<=(b+W)*B+EPS);
        for(const e of inW){ if(n>=2) break; const k0=rel(e)+'|'+e.suf, opts=SUBM[k0]; if(!opts) continue; const key=keyAt(e.q0);
          const idx=evs.indexOf(e), nx=evs[idx+1]; if(!nx) continue;                                   // 最尾粒唔換
          if(rel(e)===0 && nx && mod(nx.root-e.root,12)!==0 && idx>0 && mod(evs[idx-1].root-e.root,12)===7) continue;   // V → I 終止唔換
          for(const [r,suf,bsRel] of opts){ const c={root:mod(key.tonic+r,12), suf, bass:mod(key.tonic+(bsRel??r),12)};
            if(X.fits(c,e.q0,e.q1,e)){ log.push({q0:e.q0, from:[L(e)], to:[c], why:'sub', note:`第 ${first+1} 小節嗰句旋律喺度重複，第二次換做代理和弦`}); Object.assign(e,c,{src:'beau'}); n++; break; } } } } }

    /* ② 插和弦：副屬 / 屬七、經過減七、借用 IVm（都係喺前一粒和弦最尾嗰一兩拍插）*/
    if(st.sec || st.dim || st.bor){ const out=[]; let lastIns=-1e9;
      for(let i=0;i<evs.length;i++){ const p=evs[i], t=evs[i+1]; out.push(p); if(!t) continue;
        const pd=p.q1-p.q0; if(pd<2*beat-EPS) continue; const key=keyAt(t.q0), minor=key.mode==='minor', rt=mod(t.root-key.tonic,12), rp=mod(p.root-key.tonic,12), tq=triOf(t.suf), d=depthAt(t.q0);
        const len=pd>=4*beat-EPS?2*beat:beat, q=p.q1-len; if(q<=p.q0+EPS) continue;
        const tries=[];
        if(st.bor && !minor && rp===5 && triOf(p.suf)==='' && rt===0) tries.push({c:{root:p.root, suf:'m6', bass:p.bass}, why:'bor', q:p.q0+Math.round(pd/2/beat)*beat});
        const isDomOfT=mod(p.root-t.root,12)===7 && isDomSuf(p.suf);
        if(st.sec && !isDomOfT && q-lastIns>=2*B-EPS && tq!=='dim' && tq!=='sus'){
          const diaT=minor?{0:'m',3:'',5:'m',7:'',8:'',10:''}:{0:'',2:'m',4:'m',5:'',7:'',9:'m'};
          if(diaT[rt]!=null && diaT[rt]===tq && !(minor && rt===10)){ const why=rt===0?'dom':'sec', r=mod(t.root+7,12);
            if(d>=3 && len>=2*beat-EPS) tries.push({iiV:true, c:{root:mod(t.root+2,12), suf:tq==='m'?'m7b5':'m7', bass:mod(t.root+2,12)}, c2:{root:r, suf:tq==='m'?'7b9':'7', bass:r}, why:'iiV', q});
            for(const suf of (tq==='m'&&d>=3?['7b9','7']:['7'])) tries.push({c:{root:r, suf, bass:r}, why, q}); } }
        if(st.dim && mod(t.root-p.root,12)===2 && tq!=='dim') tries.push({c:{root:mod(t.root-1,12), suf:'dim7', bass:mod(t.root-1,12)}, why:'dim', q:p.q1-beat});
        for(const T of tries){ const q0=T.q; if(q0<=p.q0+EPS || q0>=p.q1-EPS) continue;
          if(T.iiV){ const mid=q0+(p.q1-q0)/2; if(!X.fits(T.c,q0,mid,null) || !X.fits(T.c2,mid,p.q1,null)) continue;
            const a={...T.c, q0, q1:mid, src:'beau', ins:true}, b2={...T.c2, q0:mid, q1:p.q1, src:'beau', ins:true}; log.push({q0, from:[L(p)], to:[L(p),T.c,T.c2], why:'iiV', tgt:L(t)});
            p.q1=q0; out.push(a,b2); lastIns=q0; break; }
          if(!X.fits(T.c,q0,p.q1,null)) continue;
          const n={...T.c, q0, q1:p.q1, src:'beau', ins:true}; log.push({q0, from:[L(p)], to:[L(p),T.c], why:T.why, tgt:L(t)}); p.q1=q0; out.push(n); if(T.why!=='bor') lastIns=q0; break; } }
      evs=out.filter(e=>e.q1>e.q0+EPS); }

    /* ③ 色彩音：7 / 9 / 11（新和弦一定包含晒原本啲音，只係加；撞旋律就唔加）*/
    if(st.ext!==false){ for(let i=0;i<evs.length;i++){ const e=evs[i], nx=evs[i+1]; const key=keyAt(e.q0), d=depthAt(e.q0);
        if(e.suf==='dim7'||triOf(e.suf)==='aug'||triOf(e.suf)==='sus') continue; const old=pcs(e.root,e.suf);
        for(const suf of extCands(e,nx,key,d)){ if(suf===e.suf || CPX(suf)<=CPX(e.suf)) continue; const P=pcs(e.root,suf); if(!old.every(pc=>P.includes(pc))) continue;
          const c={root:e.root, suf, bass:e.bass}; if(!X.fits(c,e.q0,e.q1,e)) continue;
          log.push({q0:e.q0, from:[L(e)], to:[c], why:'ext'}); e.suf=suf; if(e.src!=='beau') e.src='beau'; break; } } }

    /* ④ sus4 → 解決：屬和弦（去四度上）夠兩拍，前半掛四、後半解決 */
    if(st.sus){ const out=[]; for(let i=0;i<evs.length;i++){ const e=evs[i], nx=evs[i+1]; out.push(e);
        if(!nx || e.ins || mod(nx.root-e.root,12)!==5 || !['','7','9','13'].includes(e.suf)) continue; const len=e.q1-e.q0; if(len<2*beat-EPS) continue;
        if(mod(e.root-keyAt(e.q0).tonic,12)!==7 && len<4*beat-EPS) continue;          // 主要係 V → I（Gsus4 → G → C）；副屬要成小節先掛
        const mid=e.q0+Math.max(beat, Math.round(len/2/beat)*beat); if(mid>=e.q1-EPS) continue;
        const c={root:e.root, suf:e.suf===''?'sus4':'7sus4', bass:e.bass}; if(!X.fits(c,e.q0,mid,e)) continue;
        const a={...e, ...c, q1:mid, src:'beau'}; log.push({q0:e.q0, from:[L(e)], to:[c,L(e)], why:'sus'}); out[out.length-1]=a; out.push({...e, q0:mid, src:'beau'}); }
      evs=out; }

    /* ⑤ 低音級進：揀轉位 / slash 令低音行一步步（C – G/B – Am – Am/G – F…）；樂句頭、終止式、最頭最尾用原位 */
    if(st.bass && evs.length>=2){ const opt=evs.map((e,i)=>{ const r=e.root, I0=pcs(r,e.suf), tq=triOf(e.suf), list=[{b:r, c:0, kind:'root'}];
        const has=iv=>I0.includes(mod(r+iv,12));
        if(e.bass!==r) return [{b:e.bass, c:0, kind:'keep'}];                         // 本身已經係 slash（例如 F/G）：係刻意嘅，唔郁
        const th=has(4)?4:has(3)?3:null; if(th!=null && tq!=='dim') list.push({b:mod(r+th,12), c:tq==='m'?0.45:0.35, kind:'3rd'});
        if(has(7)) for(const dir of [1,-1]) list.push({b:mod(r+7,12), c:0.7, kind:'pass', dir});   // 經過 6/4：前後同一個方向行一步
        const sv=has(10)?10:has(11)?11:null, pb=sv!=null?mod(r+sv,12):(tq===''&&!isDomSuf(e.suf))?mod(r-1,12):tq==='m'?mod(r-2,12):null;
        // 長和弦（成小節）：前半原位、後半低音落一級（Am – Am/G、C – C/B）；短和弦：成粒用經過低音
        if(pb!=null){ if(e.q1-e.q0>=4*beat-EPS && e.bass===r) list.push({b:r, out:pb, c:0.3, kind:'split', dir:-1}); else if(sv!=null) list.push({b:pb, c:0.4, kind:'pass', dir:-1}); }   // 7 度喺低音一定要向下解決
        // 同旋律撞小九度嘅低音唔要；3 度低音又啱啱係重拍旋律音（雙三度）扣分
        const mpc=X.over(e.q0,e.q1).map(n=>mod(n.pitch,12)), mu=X.must(e.q0,e.q1);
        const ok=list.filter(o=>!mpc.some(m=>m!==o.b && mod(m-o.b,12)===1)).map(o=>({...o, c:o.c+(o.kind==='3rd'&&mu.includes(o.b)?0.3:0)}));
        const key=keyAt(e.q0), pv=evs[i-1], nx=evs[i+1];
        const cad=(nx && mod(nx.root-key.tonic,12)===0 && mod(e.root-nx.root,12)===7 && (i+2>=evs.length || Math.abs(mod(nx.q0,B))<EPS && nx.q1-nx.q0>=B-EPS)) || (pv && mod(e.root-key.tonic,12)===0 && mod(pv.root-e.root,12)===7 && Math.abs(mod(e.q0,B))<EPS && (e.q1-e.q0>=B-EPS || i===evs.length-1));
        const phraseHead=Math.abs(mod(e.q0,4*B))<EPS;
        for(const o of ok) if(o.kind!=='root' && o.kind!=='keep'){ if(i===0||i===evs.length-1||cad) o.c+=3; else if(phraseHead) o.c+=0.6; }
        return ok.length?ok:[list[0]]; });
      const stepOk=(from,to,dir)=>{ const u=mod(to-from,12); return dir>0?(u===1||u===2):(u===10||u===11); };
      const tc=(a,b,ra,rb)=>{ const ab=a.out??a.b, d=pcDist(ab,b.b); let c=d===0?(ra===rb?0:0.15):d<=2?0:d<=4?0.45:d===5?0.55:0.9;
        if(a.dir && !stepOk(ab,b.b,a.dir)) c+=50; if(b.kind==='pass' && !stepOk(ab,b.b,b.dir)) c+=50; return c; };   // 經過低音：入同出都要向同一個方向行一步
      let V=opt[0].map(o=>({s:o.c, bk:null}));
      const BK=[V];
      for(let i=1;i<evs.length;i++){ const nv=opt[i].map(o=>{ let best=Infinity, bk=0; opt[i-1].forEach((p,j)=>{ const s=V[j].s+tc(p,o,evs[i-1].root,evs[i].root); if(s<best){ best=s; bk=j; } }); return {s:best+o.c, bk}; }); V=nv; BK.push(V); }
      let j=V.reduce((bi,x,k)=>x.s<V[bi].s?k:bi,0); const pick=[]; for(let i=evs.length-1;i>=0;i--){ pick[i]=opt[i][j]; j=BK[i][j].bk; }
      // 經過低音要真係前後都一步（DP 已經保證）；改咗嘅寫入 log
      const out=[]; evs.forEach((e,i)=>{ const o=pick[i]; out.push(e);
        if(o.kind==='split'){ const mid=e.q0+Math.round((e.q1-e.q0)/2/beat)*beat, c={root:e.root, suf:e.suf, bass:o.out};
          if(!X.fits(c,mid,e.q1,e)) return; out.push({...e, ...c, q0:mid, src:'beau'}); log.push({q0:e.q0, from:[L(e)], to:[L(e),c], why:'bass'}); e.q1=mid; return; }
        if(o.b===e.bass) return; const c={root:e.root, suf:e.suf, bass:o.b};
        if(!X.fits(c,e.q0,e.q1,e)) return; log.push({q0:e.q0, from:[L(e)], to:[c], why:'bass'}); e.bass=o.b; if(e.src!=='beau') e.src='beau'; }); evs=out; }

    // 相鄰一樣嘅和弦合返做一粒
    const merged=[]; for(const e of evs){ const l=merged[merged.length-1]; if(l && l.root===e.root && l.suf===e.suf && l.bass===e.bass && Math.abs(l.q1-e.q0)<EPS) l.q1=e.q1; else merged.push(e); }
    const stats={}; for(const g of log) stats[g.why]=(stats[g.why]||0)+1;
    return {evs:merged, log:log.sort((a,b)=>a.q0-b.q0), stats}; }
  return {run, extCands, make, WHY, triOf};
})();
if(typeof module!=='undefined' && module.exports){ module.exports.Beau=Beau; }
/* ==BEAU END== */
