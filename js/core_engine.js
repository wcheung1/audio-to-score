/* Music Editor v69 核心音樂引擎：節拍、調性、和弦、指法、五級編排、ABC 與 MusicXML */
/* ==CORE START== */
/* 純運算部份：節拍追蹤、調性 / 和弦偵測、五級難度編排、ABC / MusicXML 輸出。唔掂 DOM，可以喺 Node 測試。 */
const Core = (() => {
  const FPS = 100;
  const NAT = {C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  const LETTERS = ['C','D','E','F','G','A','B'];
  const SHARPS = 'FCGDAEB', FLATS = 'BEADGCF';
  const MAJOR_NAMES = {'-6':'Gb','-5':'Db','-4':'Ab','-3':'Eb','-2':'Bb','-1':'F','0':'C','1':'G','2':'D','3':'A','4':'E','5':'B','6':'F#'};
  const MINOR_NAMES = {'-6':'Ebm','-5':'Bbm','-4':'Fm','-3':'Cm','-2':'Gm','-1':'Dm','0':'Am','1':'Em','2':'Bm','3':'F#m','4':'C#m','5':'G#m','6':'D#m'};
  const PC_FIFTHS = {0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1};
  const KP_MAJ = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
  const KP_MIN = [6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17];

  const LEVELS = {
    1:{name:'入門', grid:4, minVel:25, minDur:0.08, desc:'右手：單音旋律（以四分音符為主），音域收窄；左手：每小節彈一粒和弦主音。'},
    2:{name:'初級', grid:2, minVel:20, minDur:0.06, desc:'右手：單音旋律（八分音符）；左手：跟住和弦轉換彈主音。'},
    3:{name:'中級', grid:2, minVel:15, minDur:0.05, desc:'右手：旋律＋和弦轉換時加一粒和音；左手：原曲嘅低音線（單音）。'},
    4:{name:'進階', grid:2, minVel:10, minDur:0.04, desc:'右手：最多三音和弦；左手：低音＋最多兩粒和音；保留大部份織體。'},
    5:{name:'完整', grid:1, minVel:0,  minDur:0,    desc:'全部音符（AI 轉錄出嚟嘅，或者匯入樂譜原本嘅），最貼近原曲但最難彈。'}
  };

  const median = a => { if(!a.length) return 0; const s=[...a].sort((x,y)=>x-y); const m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; };
  const mod = (a,n) => ((a%n)+n)%n;

  /* ---------- 音名拼寫 ---------- */
  function keySigMap(fifths){ const m={C:0,D:0,E:0,F:0,G:0,A:0,B:0};
    if(fifths>0) for(let i=0;i<fifths;i++) m[SHARPS[i]]=1; else for(let i=0;i<-fifths;i++) m[FLATS[i]]=-1; return m; }
  // pref：調外黑鍵用 ♯（1）定 ♭（-1）為主（0 = 跟調號）；force：呢粒音指定用 ♯ / ♭ 寫（只限黑鍵，例如 F♯ ↔ G♭）
  function spell(pc, fifths, pref, force){
    pc = mod(pc,12); const ks = keySigMap(fifths); const c=[];
    for(const L of LETTERS){ const a = mod(pc-NAT[L]+6,12)-6; if(a>=-1 && a<=1) c.push({step:L, alter:a}); }
    if(force && !c.some(x=>x.alter===0)){ const x=c.find(x=>x.alter===force); if(x) return x; }
    return c.find(x=>x.alter===ks[x.step]) || c.find(x=>x.alter===0) || c.find(x=>x.alter===(pref||(fifths<0?-1:1))) || c[0];
  }
  function spellPitch(p, fifths, pref, force){ const s=spell(p,fifths,pref,force); return {step:s.step, alter:s.alter, octave:Math.floor((p-s.alter)/12)-1}; }
  function pcName(pc, fifths, pref){ const s=spell(pc,fifths,pref); return s.step+(s.alter===1?'#':s.alter===-1?'b':''); }
  function noteLabel(p, fifths, pref, force){ const s=spellPitch(p,fifths,pref,force); return s.step+(s.alter===1?'♯':s.alter===-1?'♭':'')+s.octave; }
  const accPref=arr=>arr&&arr.accPref==='flat'?-1:arr&&arr.accPref==='sharp'?1:0;
  // 每粒音自己嘅寫法：原譜帶落嚟 / ↑↓ 自動定嘅 sp，揀咗「♯ / ♭ 為主」就讓位；撳 J 改過嘅（spU）永遠優先
  const spOf=(p,m,pref)=>{ const n=(p.notes||[]).find(n=>n.pitch===m); return n&&(n.spU||!pref)?n.sp:undefined; };
  function keyName(k){ return (k.mode==='minor'?MINOR_NAMES:MAJOR_NAMES)[k.fifths]; }

  /* ---------- 調性偵測 (Krumhansl-Schmuckler) ---------- */
  function corr(a,b){ const ma=a.reduce((s,v)=>s+v,0)/12, mb=b.reduce((s,v)=>s+v,0)/12; let n=0,da=0,db=0;
    for(let i=0;i<12;i++){ n+=(a[i]-ma)*(b[i]-mb); da+=(a[i]-ma)**2; db+=(b[i]-mb)**2; } return da&&db? n/Math.sqrt(da*db):0; }
  // 搵中途轉調：每小節嘅音高分佈 → 24 個調逐小節打分（前後 2 小節一齊睇）→ Viterbi（轉調要「俾錢」）→ 短過 8 小節嘅段唔算
  function detectKeyChanges(arr){ const bs=arr.barSteps, NB=arr.totalBars; if(NB<16) return {};
    const all=arr.rh.concat(arr.lh,...(arr.parts||[]).filter(p=>!p.drum).map(p=>p.notes));
    const H=Array.from({length:NB},()=>Array(12).fill(0)); for(const n of all){ const b=Math.min(NB-1,Math.max(0,Math.floor(n.s/bs))); H[b][((n.pitch%12)+12)%12]+=Math.min(n.e-n.s,8)/4*((n.vel||70)/127+0.4); }
    const K=[]; for(let t=0;t<12;t++) for(const mode of ['major','minor']){ const prof=mode==='major'?KP_MAJ:KP_MIN; const r=[]; for(let i=0;i<12;i++) r.push(prof[mod(i-t,12)]);
      const scale=new Set((mode==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,9,10,11]).map(i=>(i+t)%12)); K.push({t,mode,r,scale}); }
    const em=Array.from({length:NB},(_,b)=>{ const h=Array(12).fill(0); for(let k=Math.max(0,b-2);k<=Math.min(NB-1,b+2);k++) for(let i=0;i<12;i++) h[i]+=H[k][i]*(k===b?1.5:1);
      const tot=h.reduce((x,y)=>x+y,0); if(tot<1e-6) return K.map(()=>0);
      return K.map(k=>{ let out=0; for(let i=0;i<12;i++) if(!k.scale.has(i)) out+=h[i]; return corr(h,k.r)-2*out/tot; }); });
    const PEN=4; let sc=em[0].slice(), back=[];
    for(let b=1;b<NB;b++){ let bi=0; for(let k=1;k<K.length;k++) if(sc[k]>sc[bi]) bi=k; const nb=[], ns=[];
      for(let k=0;k<K.length;k++){ const stay=sc[k], sw=sc[bi]-PEN; if(stay>=sw){ ns.push(stay+em[b][k]); nb.push(k); } else { ns.push(sw+em[b][k]); nb.push(bi); } } sc=ns; back.push(nb); }
    let k=0; for(let i=1;i<K.length;i++) if(sc[i]>sc[k]) k=i; const path=Array(NB); path[NB-1]=k; for(let b=NB-1;b>0;b--){ k=back[b-1][k]; path[b-1]=k; }
    const fif=k=>{ const tonicMaj=K[k].mode==='major'?K[k].t:(K[k].t+3)%12; const PCF={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1}; return PCF[tonicMaj]; };
    // 分段，短段併入前一段
    let segs=[]; for(let b=0;b<NB;b++){ const f=fif(path[b]); if(segs.length && segs[segs.length-1].f===f) segs[segs.length-1].n++; else segs.push({b, f, n:1, mode:K[path[b]].mode}); }
    let changed=true; while(changed){ changed=false; for(let i=1;i<segs.length;i++) if(segs[i].n<8){ segs[i-1].n+=segs[i].n; segs.splice(i,1); changed=true; break; }
      for(let i=1;i<segs.length;i++) if(segs[i].f===segs[i-1].f){ segs[i-1].n+=segs[i].n; segs.splice(i,1); changed=true; break; } }
    // 微調轉調位：喺前後 3 小節之內，揀「之前啲音最夾舊調、之後啲音最夾新調」嗰個小節
    const outW=(b,f)=>{ const tm=((f*7)%12+12)%12, sc=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12)); let o=0; for(let i=0;i<12;i++) if(!sc.has(i)) o+=H[b][i]; return o; };
    for(let i=1;i<segs.length;i++){ const A=segs[i-1].f, Bf=segs[i].f, c=segs[i].b; let best=c, bv=Infinity;
      for(let c2=Math.max(segs[i-1].b+1,c-3); c2<=Math.min(NB-1,c+3); c2++){ let v=0; for(let b=Math.max(0,c-4); b<Math.min(NB,c+5); b++) v+=b<c2?outW(b,A):outW(b,Bf); if(v<=bv+1e-9){ bv=v; best=c2; } }   // 一樣夾就揀後面：未需要新升降記號之前照用舊調號
      const d=best-c; segs[i].b=best; segs[i].n-=d; segs[i-1].n+=d; }
    const out={}; let prevF=arr.key.fifths;   // 第一段用返譜頭嘅調號；之後同上一段唔同先轉
    for(let i=1;i<segs.length;i++){ const sg=segs[i]; if(sg.f!==prevF) out[sg.b]={fifths:sg.f, mode:sg.mode}; prevF=sg.f; }
    return out; }
  function detectKey(notes){
    const h=Array(12).fill(0);
    for(const n of notes) h[n.pitch%12] += Math.min(n.end-n.start,2)*(0.4+n.velocity/127);
    // 樂曲多數喺主音結束：最後一粒低音加少少分
    let lastBass=null; if(notes.length){ let lastS=-Infinity; for(const n of notes) if(n.start>lastS) lastS=n.start;
      const tail=notes.filter(n=>n.start>=lastS-2); if(tail.length) lastBass=tail.reduce((a,b)=>b.pitch<a.pitch?b:a).pitch%12; }
    // 分數 = 調性輪廓相關度 − 音階外音嘅比例 + 結尾低音係主音嘅加分
    const tot=h.reduce((a,b)=>a+b,0)||1;
    let best={score:-9,tonic:0,mode:'major'};
    for(let t=0;t<12;t++) for(const mode of ['major','minor']){
      const prof=mode==='major'?KP_MAJ:KP_MIN; const r=[]; for(let i=0;i<12;i++) r.push(prof[mod(i-t,12)]);
      const scale=new Set((mode==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,9,10,11]).map(i=>(i+t)%12));
      let out=0; for(let i=0;i<12;i++) if(!scale.has(i)) out+=h[i];
      const sc=corr(h,r)-2*out/tot+(t===lastBass?0.1:0); if(sc>best.score) best={score:sc,tonic:t,mode};
    }
    const fifths = best.mode==='major'? PC_FIFTHS[best.tonic] : PC_FIFTHS[(best.tonic+3)%12];
    const k={tonic:best.tonic, mode:best.mode, fifths}; k.name=keyName(k); return k;
  }

  /* ---------- 節拍追蹤 (Ellis 2007 動態規劃) ---------- */
  function envelope(notes, N, filter){
    const e=new Float64Array(N);
    for(const n of notes){ if(filter && !filter(n)) continue; const i=Math.round(n.start*FPS); if(i>=0&&i<N) e[i]+=0.3+n.velocity/127; }
    const K=6, sig=2, k=[]; for(let j=-K;j<=K;j++) k.push(Math.exp(-0.5*(j/sig)**2));
    const s=new Float64Array(N);
    for(let i=0;i<N;i++){ if(!e[i]) continue; for(let j=-K;j<=K;j++){ const t=i+j; if(t>=0&&t<N) s[t]+=e[i]*k[j+K]; } }
    return s;
  }
  function estimatePeriod(env){
    const N=env.length; const sc=[]; let best=-1, bL=60;
    for(let L=25;L<=130;L++){
      let a=0; for(let t=0;t+L<N;t++) if(env[t]) a+=env[t]*env[t+L];
      const bpm=60*FPS/L; const w=Math.exp(-0.5*(Math.log2(bpm/110)/0.9)**2);
      sc[L]=a*w; if(sc[L]>best){best=sc[L]; bL=L;}
    }
    if(sc[bL-1]!=null && sc[bL+1]!=null){ const a=sc[bL-1],b=sc[bL],c=sc[bL+1]; const d=(a-c)/(2*(a-2*b+c)); if(isFinite(d)&&Math.abs(d)<1) return bL+d; }
    return bL;
  }
  function trackBeats(env, period, alpha=100){
    const N=env.length; let mean=0; for(const v of env) mean+=v; mean/=N||1;
    let sd=0; for(const v of env) sd+=(v-mean)**2; sd=Math.sqrt(sd/(N||1))||1;
    const cs=new Float64Array(N), bl=new Int32Array(N).fill(-1);
    const lo=Math.max(1,Math.round(period/2)), hi=Math.round(period*2);
    for(let t=0;t<N;t++){
      let best=-Infinity, bi=-1;
      for(let p=Math.max(0,t-hi); p<=t-lo; p++){ const v=cs[p]-alpha*Math.log((t-p)/period)**2; if(v>best){best=v; bi=p;} }
      cs[t]=env[t]/sd + (bi>=0?best:0); bl[t]=bi;
    }
    let start=N-1, m=-Infinity;
    for(let t=Math.max(0,N-Math.round(period)); t<N; t++) if(cs[t]>m){m=cs[t]; start=t;}
    const beats=[]; for(let t=start; t>=0; t=bl[t]) beats.push(t/FPS);
    return beats.reverse();
  }
  function extendBeats(beats, P, tMin, tMax){
    if(beats.length<3){ const b=[]; for(let t=0;t<=tMax+P;t+=P) b.push(t); if(b[0]>tMin) b.unshift(b[0]-P); return b; }
    const d=[]; for(let i=1;i<beats.length;i++) d.push(beats[i]-beats[i-1]);
    const d0=median(d.slice(0,4)), d1=median(d.slice(-4));
    while(beats[0]>tMin) beats.unshift(beats[0]-d0);
    while(beats[beats.length-1]<tMax) beats.push(beats[beats.length-1]+d1);
    return beats;
  }
  function beatMap(beats){
    const n=beats.length;
    function pos(t){
      if(t<=beats[0]) return (t-beats[0])/(beats[1]-beats[0]);
      if(t>=beats[n-1]) return n-1+(t-beats[n-1])/(beats[n-1]-beats[n-2]);
      let lo=0, hi=n-1; while(hi-lo>1){ const m=(lo+hi)>>1; if(beats[m]<=t) lo=m; else hi=m; }
      return lo+(t-beats[lo])/(beats[lo+1]-beats[lo]);
    }
    function time(b){
      if(b<=0) return beats[0]+b*(beats[1]-beats[0]);
      if(b>=n-1) return beats[n-1]+(b-(n-1))*(beats[n-1]-beats[n-2]);
      const i=Math.floor(b); return beats[i]+(b-i)*(beats[i+1]-beats[i]);
    }
    return {pos,time};
  }

  function analyze(raw, opts={}){
    const B=opts.beatsPerBar||4;
    let maxEnd=0, firstStart=Infinity; for(const n of raw){ if(n.end>maxEnd) maxEnd=n.end; if(n.start<firstStart) firstStart=n.start; }
    const N=Math.ceil((maxEnd+0.5)*FPS);
    const env=envelope(raw,N), low=envelope(raw,N,n=>n.pitch<55);
    const period = opts.bpm ? 60*FPS/opts.bpm : estimatePeriod(env);
    let beats=trackBeats(env, period);
    beats=extendBeats(beats, period/FPS, 0, maxEnd+B*period/FPS);
    const map=beatMap(beats);
    const at=(e,t)=>{ const i=Math.round(t*FPS); let m=0; for(let j=i-3;j<=i+3;j++) if(j>=0&&j<N&&e[j]>m) m=e[j]; return m; };
    const ph=Array(B).fill(0); beats.forEach((t,i)=>{ ph[i%B]+=2*at(low,t)+at(env,t); });
    const phaseAuto=ph.indexOf(Math.max(...ph));
    const phase=mod(phaseAuto+(opts.downbeatShift||0), B);
    const barStart = phase>0 ? phase-B : 0;
    const firstQ = Math.round((map.pos(firstStart)-barStart)*4)/4;
    const dropBars = Math.max(0, Math.floor(firstQ/B));
    const offset = barStart + dropBars*B;
    const d=[]; for(let i=1;i<beats.length;i++) if(beats[i]>=firstStart && beats[i]<=maxEnd) d.push(beats[i]-beats[i-1]);
    const bpm = Math.round(60/(median(d) || period/FPS));
    return {beats, B, bpm, offset, phaseAuto, key:detectKey(opts.keyNotes&&opts.keyNotes.length?opts.keyNotes:raw),
      qOf:t=>map.pos(t)-offset, tOf:q=>map.time(q+offset)};
  }

  /* ---------- 匯入樂譜（MusicXML）用：時間同拍子係固定嘅，唔使估 ---------- */
  function linearAnalysis(raw, bpm, B, key){
    const k=key||detectKey(raw.length?raw:[{pitch:60,start:0,end:1,velocity:80}]);
    return {beats:[], B, bpm, offset:0, phaseAuto:0, key:k, linear:true, qOf:t=>t*bpm/60, tOf:q=>q*60/bpm};
  }

  // 匯入樂譜嘅音符本身有準確位置（n.qs / n.qe，以四分音符計）：唔使估，三連音保留 1/3 個十六分音符嘅精度
  // 貼格：整數（十六分音符）> 1/3（三連音）> 1/2（三十二分音符）
  const frac3=x=>{ const r=Math.round(x); if(Math.abs(x-r)<0.03) return r; const r3=Math.round(x*3)/3; if(Math.abs(x-r3)<0.03) return r3; const r2=Math.round(x*2)/2; return Math.abs(x-r2)<0.06?r2:r; };
  function exactQ(an, n, g){
    if(!an.linear || n.qs==null) return null;
    let s, e;
    if(g===1){ s=frac3(n.qs*4); e=frac3(n.qe*4); } else { s=Math.round(n.qs*4/g)*g; e=Math.round(n.qe*4/g)*g; }
    s=Math.max(0,s); if(e<=s) e=s+g; return [s,e];
  }

  /* ---------- 和弦偵測 ---------- */
  const CHORD_TYPES=[
    {suf:'',iv:[0,4,7],pen:0,kind:'major'},{suf:'m',iv:[0,3,7],pen:0,kind:'minor'},
    {suf:'7',iv:[0,4,7,10],pen:0.18,kind:'dominant'},{suf:'m7',iv:[0,3,7,10],pen:0.18,kind:'minor-seventh'},
    {suf:'maj7',iv:[0,4,7,11],pen:0.2,kind:'major-seventh'},{suf:'dim',iv:[0,3,6],pen:0.2,kind:'diminished'},
    {suf:'sus4',iv:[0,5,7],pen:0.25,kind:'suspended-fourth'},
    // 流行 / 周杰倫式常見：6、m7♭5（半減七）、增、sus2、add9、7sus4、減七、m9
    {suf:'6',iv:[0,4,7,9],pen:0.22,kind:'major-sixth'},{suf:'m7b5',iv:[0,3,6,10],pen:0.2,kind:'half-diminished'},
    {suf:'aug',iv:[0,4,8],pen:0.2,kind:'augmented'},{suf:'sus2',iv:[0,2,7],pen:0.3,kind:'suspended-second'},
    {suf:'add9',iv:[0,4,7,2],pen:0.3,kind:'major'},{suf:'7sus4',iv:[0,5,7,10],pen:0.3,kind:'suspended-fourth'},
    {suf:'dim7',iv:[0,3,6,9],pen:0.25,kind:'diminished-seventh'},{suf:'m9',iv:[0,3,7,10,2],pen:0.36,kind:'minor-ninth'}];
  // 和弦根音：調內音用調性拼法；調外音喺升號調用升、其他用降（例如 C 大調入面係 Bb 唔係 A#）
  function chordRootSpell(pc, fifths, diat, suf, pref){
    if(diat.has(pc)) return spell(pc,fifths);
    if(pref){ const c=[]; for(const L of LETTERS){ const a=mod(pc-NAT[L]+6,12)-6; if(a===pref) c.push({step:L,alter:a}); } if(c.length) return c[0]; }   // 揀咗「♯ / ♭ 為主」：和弦名都跟
    // 升號調入面借用嘅大三和弦（♭VI、♭VII、♭III、♭II）用降號：D 大調寫 B♭ 唔寫 A♯
    const rel=mod(pc-mod(fifths*7,12),12), borrowed=suf!=null && fifths>=2 && [1,3,8,10].includes(rel) && !/^m(?!aj)|^dim|^m7b5/.test(suf);
    const useSharp = !borrowed && (fifths>=2 || (pc===6 && fifths>=-1));
    const c=[]; for(const L of LETTERS){ const a=mod(pc-NAT[L]+6,12)-6; if(a>=-1&&a<=1) c.push({step:L,alter:a}); }
    return c.find(x=>x.alter===0) || c.find(x=>x.alter===(useSharp?1:-1)) || c[0];
  }
  // 低音按佢同根音嘅音程拼（C7/Bb 而唔係 C7/A#）
  function spellRel(rs, interval, pc){
    const DEG={0:0,1:1,2:1,3:2,4:2,5:3,6:4,7:4,8:5,9:5,10:6,11:6};
    const L=LETTERS[(LETTERS.indexOf(rs.step)+DEG[mod(interval,12)])%7]; const a=mod(pc-NAT[L]+6,12)-6;
    return Math.abs(a)<=1 ? {step:L,alter:a} : spell(pc,0);
  }
  const accName=s=>s.step+(s.alter===1?'#':s.alter===-1?'b':'');
  function detectChords(fine, barSteps, totalBars, key){
    const tonicMaj = mod(key.fifths*7,12); const diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tonicMaj)%12));
    const out=[];
    for(let bar=0; bar<totalBars; bar++){
      const wins = barSteps===16 ? [[0,8],[8,16]] : [[0,barSteps]];
      const list=[];
      for(const [a,b] of wins){
        const S=bar*barSteps+a, E=bar*barSteps+b; const h=Array(12).fill(0); let total=0, lowest=Infinity;
        for(const n of fine){ if(n.e<=S || n.s>=E) continue; const ov=Math.min(n.e,E)-Math.max(n.s,S);
          const w=ov*(n.pitch<55?2:n.pitch<72?1:0.6)*(0.4+n.vel/127); h[n.pitch%12]+=w; total+=w; if(ov>=Math.min(2,E-S) && n.pitch<lowest) lowest=n.pitch; }
        if(total<1){ list.push(null); continue; }
        const bassPc = lowest<Infinity ? lowest%12 : -1;
        let best=null; const cands=[];
        for(let r=0;r<12;r++) for(const T of CHORD_TYPES){
          const pcs=new Set(T.iv.map(i=>(r+i)%12)); let inn=0,outw=0; for(let i=0;i<12;i++) (pcs.has(i)?inn+=h[i]:outw+=h[i]);
          // 增三和弦對稱（D+ = F♯+ = A♯+）：唔理低音，揀調內根音（主音最好）
          const rootBass = T.suf==='aug' ? (diat.has(r)?0.12*total:0)+(r===tonicMaj?0.06*total:0) : (bassPc===r?0.2*total:pcs.has(bassPc)?0.04*total:0);
          let sc=inn-0.5*outw-T.pen*total+rootBass+(diat.has(r)?0.05*total:0)+0.1*h[r];
          // 每粒和弦音都要真係響過（防止用 add9 / m9 呢啲大和弦「食晒」所有音）
          if(T.iv.length>=4 && [...pcs].some(pc=>h[pc]<0.02*total)) sc-=0.3*total;
          cands.push({sc,root:r,T,pcs}); if(!best||sc>best.sc) best={sc,root:r,T,pcs};
        }
        let bass=null; if(bassPc>=0 && bassPc!==best.root && best.pcs.has(bassPc) && h[bassPc]>0.12*total) bass=bassPc;
        const rs=chordRootSpell(best.root,key.fifths,diat,best.T.suf), bs=bass!=null?spellRel(rs,bass-best.root,bass):null;
        list.push({step:a, root:best.root, suf:best.T.suf, kind:best.T.kind, pcs:[...best.pcs], bass, rs, bs,
          name:accName(rs)+best.T.suf+(bs?'/'+accName(bs):'')});
        // 同一個和弦，第二拍低音轉咗做另一粒和弦音（例如 F♯ → F♯/A♯）：記低轉位
        if(b-a===8){ const t=S+4, lowAt=x=>{ let lo=null; for(const n of fine) if(n.s<=x && n.e>x && n.e-n.s>=2 && n.pitch<60 && (!lo||n.pitch<lo.pitch)) lo=n; return lo; };
          const l0=lowAt(S), l1=lowAt(t);
          if(l0 && l1 && l1.s===t && l1.pitch%12!==l0.pitch%12 && best.pcs.has(l1.pitch%12) && l1.pitch%12!==best.root && l1.pitch<l0.pitch+3 && Math.abs(l1.pitch-l0.pitch)<=4){
            const b2=l1.pitch%12, bs2=spellRel(rs,b2-best.root,b2); list.push({step:a+4, root:best.root, suf:best.T.suf, kind:best.T.kind, pcs:[...best.pcs], bass:b2, rs, bs:bs2, name:accName(rs)+best.T.suf+'/'+accName(bs2), inv:true}); } }
      }
      out.push(list);
    }
    // 補空：冇音嘅位置沿用上一個和弦
    let prev=null;
    for(const list of out) for(let i=0;i<list.length;i++){ if(list[i]) prev=list[i]; else if(prev) list[i]={...prev, step:i*8, carried:true}; }
    return out;
  }

  /* ---------- 反覆 / 跳轉：計出實際播放嘅小節次序（MuseScore 規則：D.C. / D.S. 之後唔再反覆，用最後一個房子）---------- */
  function playOrder(n, M){
    M=M||{}; const rs=M.rs||{}, re=M.re||{}, vt=M.volta||{}, head=M.head||{}, tail=M.tail||{}; const out=[];
    const maxV=Math.max(1,...Object.values(vt).flatMap(v=>String(v).split(/[^0-9]+/).filter(Boolean).map(Number)));
    let i=0, pass=1, start=0, jumped=false, mode=null, guard=0;
    while(i<n && guard++<20000){
      if(rs[i] && i!==start){ start=i; pass=1; }
      if(vt[i]){ const nums=String(vt[i]).split(/[^0-9]+/).filter(Boolean).map(Number), want=jumped?maxV:pass;
        if(nums.length && !nums.includes(want)){ let k=i; do{ k++; }while(k<n && !vt[k] && !re[k-1]); i=k; continue; } }
      out.push(i);
      if(re[i] && !jumped){ const times=Math.max(2,+re[i]||2); if(pass<times){ pass++; i=start; continue; } pass=1; start=i+1; }
      if(mode==='fine' && tail[i]==='fine') break;
      if(mode==='coda' && tail[i]==='tocoda'){ const c=Object.keys(head).find(b=>head[b]==='coda'); if(c!=null){ i=+c; mode=null; continue; } }
      const t=tail[i];
      if(!jumped && t && /^D[CS]/.test(t)){ jumped=true; mode=/Fine/.test(t)?'fine':/Coda/.test(t)?'coda':null;
        if(t.startsWith('DS')){ const sg=Object.keys(head).find(b=>head[b]==='segno'); i=sg!=null?+sg:0; } else i=0; start=i; pass=1; continue; }
      i++;
    }
    return out;
  }
  // 按播放次序「攤開」成首（播放、跌落音符、MIDI、音頻用）
  function unroll(arr, order){
    const bs=arr.barSteps||arr.B*4; const pick=list=>{ const out=[]; order.forEach((b,k)=>{ const d=(k-b)*bs; for(const n of list) if(n.s>=b*bs-1e-6 && n.s<(b+1)*bs-1e-6) out.push({...n, s:n.s+d, e:n.e+d}); }); return out; };
    return {rh:pick(arr.rh), lh:pick(arr.lh), parts:(arr.parts||[]).map(p=>({...p, notes:pick(p.notes)})), order, totalQ:order.length*arr.B, B:arr.B}; }
  const hasFlow=M=>!!M && ['rs','re','volta','tail'].some(k=>M[k] && Object.keys(M[k]).length);

  // 自動編曲畀嘅和弦（每小節一個 list）；唔夠小節就沿用最後一個
  function padChords(ch, totalBars){ const out=[]; let last=null;
    for(let b=0;b<totalBars;b++){ const l=(ch[b]||[]).filter(Boolean); if(l.length){ out.push(l.map(c=>({...c}))); last=l[l.length-1]; } else out.push(last?[{...last, step:0, carried:true}]:[null]); }
    return out; }

  /* ---------- 合併斷音：AI 有時將一粒長音拆成幾粒緊貼嘅短音 ---------- */
  // gap：前一粒完同後一粒開始之間最多幾秒；vr：後一粒力度要細過前一粒幾多倍先當係「斷音」（真正重彈通常力度差唔多）
  const MERGE=[null,{gap:0.03,vr:0.6},{gap:0.045,vr:0.75},{gap:0.08,vr:1.0}];
  function mergeFragments(raw, strength){
    const P=MERGE[strength|0]; if(!P) return raw.map(n=>({...n}));
    const by=new Map(); for(const n of raw){ if(!by.has(n.pitch)) by.set(n.pitch,[]); by.get(n.pitch).push({...n}); }
    const out=[];
    for(const list of by.values()){
      list.sort((a,b)=>a.start-b.start); let cur=list[0];
      for(let i=1;i<list.length;i++){ const b=list[i];
        if(b.start-cur.end<=P.gap && b.velocity<=cur.velocity*P.vr) cur.end=Math.max(cur.end,b.end);
        else { out.push(cur); cur=b; } }
      out.push(cur);
    }
    return out.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
  }

  /* ---------- 指法（Parncutt 1997 手指距離模型 + 動態規劃，每隻手分開計） ---------- */
  // [最細可行, 最細舒服, 最細放鬆, 最大放鬆, 最大舒服, 最大可行]（右手，半音，由細指去大指）
  // 按一般成年人隻手收細咗（Parncutt 原表係大手）：1-2 舒服最多 6 個半音，1-5 舒服到 11（大概一個八度）
  const PARN={'1-2':[-5,-3,1,4,6,9],'1-3':[-4,-2,3,6,8,10],'1-4':[-3,-1,5,8,10,12],'1-5':[-1,1,7,9,11,13],
    '2-3':[1,1,1,2,3,5],'2-4':[1,1,3,4,5,7],'2-5':[2,2,5,6,8,9],'3-4':[1,1,1,2,2,4],'3-5':[1,1,3,4,5,7],'4-5':[1,1,1,2,3,5]};
  const isBlackPc=p=>[1,3,6,8,10].includes(mod(p,12));
  function pairCost(f1,p1,f2,p2){
    // v73：同指大跳代價隨距離遞增，防止大跳時「1指硬跳去1指」錯誤擊敗自然嘅 1→5 或 5→1
    if(f1===f2) return p1===p2?0.3:Math.min(18, 5.5 + 0.65*Math.abs(p2-p1));
    let a=f1,b=f2,d=p2-p1; if(a>b){ const t=a; a=b; b=t; d=-d; }
    const [minP,minC,minR,maxR,maxC,maxP]=PARN[a+'-'+b], k=a===1?1:2; let c=0;
    if(d>maxC) c+=2*(d-maxC); if(d<minC) c+=2*(minC-d);
    if(d>maxR) c+=k*(d-maxR); if(d<minR) c+=k*(minR-d);
    if(d>maxP||d<minP) c+=10;
    if(a===1 && d<0) c+=2;               // 拇指穿過（或手指跨過拇指）
    return c;
  }
  function combos(k){ const out=[]; const rec=(start,acc)=>{ if(acc.length===k){ out.push(acc.slice()); return; } for(let f=start;f<=5;f++){ acc.push(f); rec(f+1,acc); acc.pop(); } }; rec(1,[]); return out; }
  const COMBOS=[[],combos(1),combos(2),combos(3),combos(4),combos(5)];
  // sps = 每個十六分音符幾多秒（用嚟計手有幾多時間移動）
  // Beam search：狀態記住「所有仲按住緊嘅音同佢哋用緊邊隻手指」，新音唔可以用佔用中嘅手指、唔可以打交叉；
  // 如果點都做唔到，就當彈手鬆開咗仲按住嘅音（靠踏板延音），有少少代價。
  // v73 原譜錨點鎖定 ＋ 長休止抬手換把位 ＋ 裝飾音銜接指法引擎（Anchor-Locked Beam Search DP）
  function anchorFingerOf(n){
    if(typeof n.fingerUser==='number' && n.fingerUser>=1 && n.fingerUser<=5) return n.fingerUser;
    if(n.fingerUser==='none') return null;
    if(typeof n.finger0==='number' && n.finger0>=1 && n.finger0<=5) return n.finger0;
    return null;
  }
  function assignFingers(notes, left, sps=0.15){
    if(!notes.length) return;
    const P=n=>left?-n.pitch:n.pitch; // 左手鏡像：當右手計
    const evs=groupByStart(notes).map(([s,g])=>{ const ns=g.slice().sort((a,b)=>P(a)-P(b)); return {s, ns:ns.slice(0,5), extra:ns.slice(5)}; });
    const local=(ev,fs,anchors,strict)=>{ let c=0; for(let i=0;i<ev.ns.length;i++){ const n=ev.ns[i], p=n.pitch;
        if(isBlackPc(p)){ if(fs[i]===1) c+=1.5; if(fs[i]===5) c+=0.8; }
        if(fs[i]===4) c+=0.2;
        else if(ev.ns.length===1 && anchors[i]==null){
          // 細微人體工學破平手權重：孤立單音／重複單音優先選自然穩定嘅 2/3 指，唔再純因排序預設贏晒俾拇指 1
          if(fs[i]===1) c+=0.08; else if(fs[i]===5) c+=0.06; else if(fs[i]===3) c+=0.01;
        }
        // 裝飾音銜接感知：若該音前附有裝飾音（例如 G5:2* → Ab5），自然銜接隨後手指唔會亂跳 5 指
        if(n.grace && n.grace.length){
          const gLast=n.grace[n.grace.length-1];
          if(gLast && gLast.pitch!=null){
            const gp=left?-gLast.pitch:gLast.pitch, gf=gLast.finger;
            if(typeof gf==='number' && gf>=1 && gf<=5) c+=0.85*pairCost(gf, gp, fs[i], P(n));
            else { const dpg=P(n)-gp; if(dpg>0 && fs[i]===1) c+=2.0; if(dpg<0 && fs[i]===5) c+=2.0; }
          }
        }
        if(!strict && anchors[i]!=null && fs[i]!==anchors[i]) c+=40;
        if(i) c+=pairCost(fs[i-1],P(ev.ns[i-1]),fs[i],P(n)); } return c; };
    const move=(A,fa0,B,fb)=>{
      // 只計已經放開咗嘅音點樣移去新音（仲按住嘅音由 holdCost 處理）
      const keep=A.ns.map((n,j)=>n.e<=B.s?j:-1).filter(j=>j>=0); if(!keep.length) return 0;
      const an=keep.map(j=>A.ns[j]), fa=keep.map(j=>fa0[j]);
      const lo=pairCost(fa[0],P(an[0]),fb[0],P(B.ns[0]));
      const hi=pairCost(fa[fa.length-1],P(an[an.length-1]),fb[fb.length-1],P(B.ns[B.ns.length-1]));
      let m=(lo+hi)/2; const dt=(B.s-A.s)*sps;
      // 斷音（staccato）提早離鍵提供額外換手空間
      const effEnd=Math.max(...an.map(n=>n.s + (n.e-n.s)*(n.stacc?0.45:1)));
      const free=(B.s-effEnd)*sps;
      // v73 根源修復：長休止（≥0.55秒）鋼琴手會完整抬手換把位，徹底免除跨休止手掌拉扯罰分，絕唔再為遷就下一句而扭曲前句指法！
      if(free>=0.55) return 0;
      if(free>=0.32){ const w=0.24*(0.55-free)/0.23; return Math.min(m*w, 2.0); }
      if(free>=0.16){
        const prevDur=Math.max(...an.map(n=>n.e-n.s));
        return Math.min(m*0.45, prevDur>=6?2.6:3.8);
      }
      m*=Math.min(2,Math.max(0.8,0.25/Math.max(dt,0.05)));
      return Math.min(m,12);
    };
    const holdCost=(held,ev,fs)=>{ // 回傳 null = 做唔到
      if(held.length+fs.length>5) return null;
      const used=new Set(held.map(h=>h.f)); for(const f of fs) if(used.has(f)) return null;
      const all=held.map(h=>({p:h.p,f:h.f})).concat(ev.ns.map((n,j)=>({p:P(n),f:fs[j]}))).sort((x,y)=>x.p-y.p);
      let c=0; for(let i=1;i<all.length;i++){ if(all[i].f<=all[i-1].f) return null; c+=0.7*pairCost(all[i-1].f,all[i-1].p,all[i].f,all[i].p); }
      return c;
    };
    const K=64; let beam=null;
    for(let i=0;i<evs.length;i++){
      const ev=evs[i];
      const anchors=ev.ns.map(anchorFingerOf);
      let cands=COMBOS[ev.ns.length], strict=false;
      if(anchors.some(a=>a!=null)){
        const exact=cands.filter(fs=>fs.every((f,j)=>anchors[j]==null || f===anchors[j]));
        if(exact.length){ cands=exact; strict=true; }
      }
      const next=new Map();
      const push=(st)=>{ const sig=st.fs.join('')+'|'+st.sound.map(h=>h.p+':'+h.f).join(','); const o=next.get(sig); if(!o||st.cost<o.cost) next.set(sig,st); };
      for(const fs of cands){
        const base=local(ev,fs,anchors,strict);
        if(!beam){ push({fs,cost:base,back:null,rel:[],sound:ev.ns.map((n,j)=>({p:P(n),f:fs[j],e:n.e,n}))}); continue; }
        for(const prev of beam){
          const held=prev.sound.filter(h=>h.e>ev.s);
          const mv=move(evs[i-1],prev.fs,ev,fs);
          const hc=holdCost(held,ev,fs);
          const newS=ev.ns.map((n,j)=>({p:P(n),f:fs[j],e:n.e,n}));
          if(hc!==null) push({fs,cost:prev.cost+base+mv+hc,back:prev,rel:[],sound:held.concat(newS)});
          else push({fs,cost:prev.cost+base+mv+4*held.length,back:prev,rel:held.map(h=>h.n),sound:newS});
        }
      }
      beam=[...next.values()].sort((a,b)=>a.cost-b.cost).slice(0,K);
    }
    let st=beam[0];
    for(let i=evs.length-1;i>=0;i--){
      evs[i].ns.forEach((n,j)=>{
        if(n.fingerUser==='none'){ n.finger=null; n.fingerSrc='none'; n.fingerKey=false; }
        else if(typeof n.fingerUser==='number' && n.fingerUser>=1 && n.fingerUser<=5){ n.finger=n.fingerUser; n.fingerSrc='user'; n.fingerKey=true; }
        else if(typeof n.finger0==='number' && n.finger0>=1 && n.finger0<=5){ n.finger=n.finger0; n.fingerSrc='orig'; n.fingerKey=true; }
        else { n.finger=st.fs[j]; n.fingerSrc='ai'; n.fingerKey=false; }
      });
      evs[i].extra.forEach(n=>{
        const a=anchorFingerOf(n);
        n.finger=a; n.fingerSrc=typeof n.fingerUser==='number'?'user':(typeof n.finger0==='number'?'orig':'none'); n.fingerKey=!!a;
      });
      for(const n of st.rel) n.lift=Math.min(n.lift??Infinity, evs[i].s); // 呢度要鬆手（用踏板延音）
      st=st.back;
    }
    // 標記「智能重點提示（fingerKey）」：樂句起音、長休止後換把位、穿指／跨指、同指換音、大跳移位、新和弦手型
    let prevEv=null, prevEnd=-999, lastShownIdx=-99, refP=null;
    for(let i=0;i<evs.length;i++){
      const ev=evs[i], ns=ev.ns;
      const curEnd=Math.max(...ns.map(n=>n.e));
      const hasPinned=ns.some(n=>n.fingerSrc==='orig'||n.fingerSrc==='user');
      const curMain=ns[ns.length-1], prevMain=prevEv?prevEv.ns[prevEv.ns.length-1]:null;
      if(hasPinned){
        lastShownIdx=i; refP=P(curMain);
      } else if(ns.some(n=>n.fingerSrc==='ai' && n.finger)){
        let isKey=false;
        if(i===0) isKey=true; // 開頭首音
        else if(ev.s - prevEnd >= 4) isKey=true; // 休止至少一拍後新樂句起音
        else if(prevMain && prevMain.finger && curMain.finger){
          const dp=P(curMain)-P(prevMain), df=curMain.finger-prevMain.finger;
          if((dp>0 && df<0) || (dp<0 && df>0)) isKey=true; // 穿指（拇指穿過）或跨指
          else if(df===0 && curMain.pitch!==prevMain.pitch) isKey=true; // 同指連續換音（斷奏移位）
          else if(Math.abs(dp)>=5 && Math.abs(dp - df*1.75)>=2.8) isKey=true; // 四度以上大跳移把位
          else if(ns.length>=2 && (prevEv.ns.length<2 || ns.map(x=>x.pitch).join(',')!==prevEv.ns.map(x=>x.pitch).join(',')) && (i-lastShownIdx>=2)) isKey=true; // 新和弦手型
          else if(i-lastShownIdx>=8 && refP!=null && Math.abs(P(curMain)-refP)>=3) isKey=true; // 長句適度提醒
        }
        if(isKey){
          for(const n of ns) if(n.fingerSrc==='ai' && n.finger) n.fingerKey=true;
          lastShownIdx=i; refP=P(curMain);
        }
      }
      prevEv=ev; prevEnd=Math.max(prevEnd, curEnd);
    }
  }
  // 一隻手同一時間最多跨 12 個半音（一個八度）、最多 5 粒音；超出嘅移俾另一隻手，冇可能就標記做彈唔到
  function balanceHands(rh, lh, span=12){
    const by=list=>{ const m=new Map(); for(const n of list){ if(!m.has(n.s)) m.set(n.s,[]); m.get(n.s).push(n); } return m; };
    const fits=(grp,p)=>{ const ps=grp.map(n=>n.pitch).concat(p); return grp.length<5 && Math.max(...ps)-Math.min(...ps)<=span; };
    const R=by(rh), Lm=by(lh), out={rh:[],lh:[],dropped:[]};
    for(const [s,g] of R){ const top=Math.max(...g.map(n=>n.pitch)); g.sort((a,b)=>b.pitch-a.pitch);
      g.forEach((n,i)=>{ if(n.pitch>=top-span && i<5) return; const lg=Lm.get(s)||[];
        // 太高嘅音唔好塞俾左手（低音譜會疊好多加線）
        if(n.pitch<64 && fits(lg,n.pitch)){ n.moved=true; lg.push(n); Lm.set(s,lg); } else n.unplayable=true; }); }
    for(const [s,g] of Lm){ const lo=Math.min(...g.map(n=>n.pitch)); g.sort((a,b)=>a.pitch-b.pitch);
      g.forEach((n,i)=>{ if(n.pitch<=lo+span && i<5) return; if(n.moved){ n.unplayable=true; return; } const rg=(R.get(s)||[]).filter(x=>!x.moved && !x.unplayable);
        if(fits(rg,n.pitch)){ n.toRight=true; rg.push(n); } else n.unplayable=true; }); }
    for(const g of R.values()) for(const n of g) if(!n.moved) (n.unplayable?out.dropped:out.rh).push(n);
    for(const g of Lm.values()) for(const n of g) if(n.toRight) out.rh.push(n); else (n.unplayable?out.dropped:out.lh).push(n);
    for(const n of [...out.rh,...out.lh,...out.dropped]){ delete n.moved; delete n.toRight; }
    return out;
  }
  // 測試用：檢查指法有冇物理上做唔到嘅地方
  function fingerCheck(notes, left, sps=0.15){
    const P=n=>left?-n.pitch:n.pitch; let heldClash=0, cross=0, fastStretch=0;
    const evs=groupByStart(notes.filter(n=>n.finger));
    for(let i=0;i<evs.length;i++){ const [s,g]=evs[i];
      const sounding=notes.filter(n=>n.finger && n.s<s && Math.min(n.e,n.lift??Infinity)>s);
      for(const n of g){ if(sounding.some(h=>h.finger===n.finger)) heldClash++; }
      const all=sounding.concat(g).sort((a,b)=>P(a)-P(b)); for(let k=1;k<all.length;k++) if(all[k].pitch!==all[k-1].pitch && all[k].finger<=all[k-1].finger) cross++;
      if(i){ const [ps,pg]=evs[i-1]; const dt=(s-ps)*sps; if(dt<0.2){ const a=pg.reduce((x,y)=>P(y)>P(x)?y:x), b=g.reduce((x,y)=>P(y)>P(x)?y:x); if(pairCost(a.finger,P(a),b.finger,P(b))>=10) fastStretch++; } }
    }
    return {heldClash, cross, fastStretch};
  }

  /* ---------- 編排 ---------- */
  function groupByStart(notes){ const m=new Map(); for(const n of notes){ if(!m.has(n.s)) m.set(n.s,[]); m.get(n.s).push(n); } return [...m.entries()].sort((a,b)=>a[0]-b[0]); }
  function skyline(qn, minPitch=55){
    const mel=[];
    for(const [s,g] of groupByStart(qn)){
      const top=g.reduce((a,b)=>b.pitch>a.pitch?b:a);
      if(top.pitch<minPitch) continue;
      const last=mel[mel.length-1];
      if(last && top.s<last.e && top.pitch<last.pitch-4 && (top.s-last.s<8 || top.pitch<last.pitch-12)) continue;
      if(mel.length>=4 && top.pitch<median(mel.slice(-8).map(n=>n.pitch))-10) continue;
      const ly0=(g.find(n=>n.ly)||{}).ly;
      mel.push({pitch:top.pitch, s, e:top.e, vel:top.vel, rd:top.rd, t0:top.t0, ly:ly0?ly0.slice():undefined});
    }
    for(let i=0;i<mel.length-1;i++) mel[i].e=Math.min(mel[i].e, mel[i+1].s);
    return mel.filter(n=>n.e>n.s);
  }
  function cleanHand(notes){
    const seen=new Map(); const out=[];
    for(const n of notes.sort((a,b)=>a.s-b.s||a.pitch-b.pitch)){ const k=n.s+':'+n.pitch; if(seen.has(k)){ const prev=seen.get(k); if(n.ly && !prev.ly) prev.ly=n.ly.slice(); continue; } const c={...n, ly:n.ly?n.ly.slice():undefined}; seen.set(k,c); out.push(c); }
    const byP=new Map(); for(const n of out){ if(!byP.has(n.pitch)) byP.set(n.pitch,[]); byP.get(n.pitch).push(n); }
    for(const arr of byP.values()) for(let i=0;i<arr.length-1;i++) if(arr[i].e>arr[i+1].s) arr[i].e=arr[i+1].s;
    return out.filter(n=>n.e>n.s);
  }

  function arrange(raw, an, level, opts={}){
    const L=LEVELS[level]; const B=an.B, barSteps=B*4; const split=opts.split??60; const key=opts.key||an.key;
    const qs=(t,g)=>Math.max(0, Math.round(an.qOf(t)*4/g)*g);
    // 量化：起音貼近八分音符位就歸去八分音符位；長音嘅收尾歸去八分 / 四分音符位，減少碎音同連音線
    const quant=(n,g)=>{
      const ex=exactQ(an,n,g); if(ex) return {pitch:n.pitch, s:ex[0], e:ex[1], vel:n.velocity, rd:n.end-n.start, t0:n.start, hand:n.hand, art:n.art, slur:n.slur, bow:n.bow, dyn0:n.dyn0, v2:n.v2, ly:n.ly, orn:n.orn, grace:n.grace, finger0:n.finger0, fingerUser:n.fingerUser, sp:n.sp, cautAcc:n.cautAcc, hpS:n.hpS, hpE:n.hpE};
      const qs4=Math.max(0,an.qOf(n.start)*4), qe4=Math.max(0,an.qOf(n.end)*4);
      let s=Math.round(qs4/g)*g;
      if(g===1){ const ev=2*Math.round(qs4/2); if(Math.abs(qs4-ev)<=0.6) s=ev; }
      let e=Math.round(qe4/g)*g;
      if(e-s>=3){ const e2=2*Math.round(qe4/2); if(e2>s) e=e2; }
      if(e-s>=6){ const e4=4*Math.round(qe4/4); if(e4>s && Math.abs(qe4-e4)<=1.2) e=e4; }
      if(e<=s) e=s+g; return {pitch:n.pitch, s, e, vel:n.velocity, rd:n.end-n.start, t0:n.start, hand:n.hand, art:n.art, slur:n.slur, bow:n.bow, dyn0:n.dyn0, ly:n.ly, orn:n.orn, grace:n.grace, finger0:n.finger0, fingerUser:n.fingerUser, sp:n.sp, cautAcc:n.cautAcc, hpS:n.hpS, hpE:n.hpE}; };
    const fine=raw.map(n=>quant(n,1));
    let totalSteps=Math.max(0,Math.ceil((opts.minQ||0)*4)); for(const n of fine) if(n.e>totalSteps) totalSteps=n.e;
    const totalBars=Math.max(1, Math.ceil(totalSteps/barSteps));
    const chords=opts.chords ? padChords(opts.chords, totalBars) : detectChords(fine, barSteps, totalBars, key);
    const qn=raw.filter(n=>n.velocity>=L.minVel && (n.end-n.start)>=L.minDur).map(n=>quant(n,L.grid));
    const mel=skyline(qn);
    let rh=[], lh=[];
    const chordAt=step=>{ const bar=Math.floor(step/barSteps); const list=chords[bar]||[]; const pos=step-bar*barSteps; let c=null; for(const x of list) if(x && x.step<=pos) c=x; return c; };

    if(!raw.length){} else if(level<=2){
      // 旋律收窄音域
      const md=median(mel.map(n=>n.pitch)); let sh=0; while(md+sh>76) sh-=12; while(md+sh<62) sh+=12;
      rh=mel.map(n=>{ let p=n.pitch+sh; while(p>84) p-=12; while(p<57) p+=12; return {...n,pitch:p,vel:82,syn:true}; });
      // 左手主音
      for(let bar=0; bar<totalBars; bar++){
        const list=(chords[bar]||[]).filter(Boolean);
        const ents = level===1 ? list.slice(0,1).map(c=>({...c,step:0})) : list.filter((c,i)=>i===0||c.root!==list[i-1].root);
        ents.forEach((c,i)=>{ let p=48+c.root; if(p>55) p-=12;
          const s=bar*barSteps+c.step, e=bar*barSteps+(i+1<ents.length?ents[i+1].step:barSteps); lh.push({pitch:p,s,e,vel:62,syn:true}); });
      }
    } else if(level===3){
      rh=mel.map(n=>({...n}));
      // 和弦轉換時加一粒和音
      for(let bar=0; bar<totalBars; bar++) for(const c of (chords[bar]||[])){
        if(!c) continue; const st=bar*barSteps+c.step; const m=mel.find(n=>n.s===st); if(!m) continue;
        for(let k=3;k<=9;k++){ const p=m.pitch-k; if(p>=55 && c.pcs.includes(p%12)){ rh.push({pitch:p,s:m.s,e:m.e,vel:m.vel*0.8,syn:true}); break; } }
      }
      // 低音線
      const melSet=new Set(mel.map(n=>n.s+':'+n.pitch));
      const lowCand=qn.filter(n=>n.pitch<split && !melSet.has(n.s+':'+n.pitch));
      // 每拍最多一粒低音（取該拍最低嗰粒，對齊拍點）
      const byBeat=new Map(); for(const n of lowCand){ const b=Math.floor(n.s/4); const c=byBeat.get(b); if(!c || n.pitch<c.pitch) byBeat.set(b,n); }
      const bass=[...byBeat.entries()].sort((a,b)=>a[0]-b[0]).map(([b,n])=>({...n,s:b*4,e:Math.max(n.e,b*4+4)}));
      for(let i=0;i<bass.length-1;i++) bass[i].e=Math.min(bass[i].e,bass[i+1].s);
      lh=bass.filter(n=>n.e>n.s);
      for(let bar=0; bar<totalBars; bar++){ const S=bar*barSteps, E=S+barSteps;
        if(!lh.some(n=>n.s<E && n.e>S)){ const c=(chords[bar]||[])[0]; if(c){ let p=48+c.root; if(p>55) p-=12; lh.push({pitch:p,s:S,e:E,vel:60,syn:true}); } } }
    } else {
      const melSet=new Set(mel.map(n=>n.s+':'+n.pitch));
      const melAt=new Map(mel.map(n=>[n.s,n]));
      const rest=qn.filter(n=>!melSet.has(n.s+':'+n.pitch));
      rh=mel.map(n=>({...n}));
      const rhC=rest.filter(n=>n.pitch>=split), lhC=rest.filter(n=>n.pitch<split);
      if(level===4){
        const rhStarts=new Set(rhC.map(n=>n.s));
        for(let bar=0; bar<totalBars; bar++) for(const c of (chords[bar]||[])){
          if(!c) continue; const st=bar*barSteps+c.step; const m=melAt.get(st); if(!m || rhStarts.has(st)) continue;
          for(let k=3;k<=9;k++){ const p=m.pitch-k; if(p>=55 && c.pcs.includes(p%12)){ rh.push({pitch:p,s:m.s,e:m.e,vel:m.vel*0.8,syn:true}); break; } }
        }
        for(const [s,g] of groupByStart(rhC)){ const m=melAt.get(s); const top=m?m.pitch:Math.max(...g.map(n=>n.pitch))+1;
          g.filter(n=>n.pitch<top && n.pitch>=top-12).sort((a,b)=>b.pitch-a.pitch).slice(0, m?2:3).forEach(n=>rh.push({...n})); }
        for(const [s,g] of groupByStart(lhC)){ const lo=Math.min(...g.map(n=>n.pitch));
          g.filter(n=>n.pitch<=lo+12).sort((a,b)=>a.pitch-b.pitch).slice(0,3).forEach(n=>lh.push({...n})); }
      } else if(qn.length && qn.every(n=>n.hand)){
        // 匯入嘅樂譜本身已經分好左右手：照跟原譜
        rh=qn.filter(n=>n.hand==='r').map(n=>({...n})); lh=qn.filter(n=>n.hand==='l').map(n=>({...n}));
      } else {
        rhC.forEach(n=>rh.push({...n}));
        for(const [s,g] of groupByStart(lhC)){ const lo=Math.min(...g.map(n=>n.pitch));
          for(const n of g){ if(n.pitch>lo+14 && n.pitch>=52) rh.push({...n}); else lh.push({...n}); } }
      }
    }
    const cap=totalBars*barSteps, sps=60/an.bpm/4;
    rh=cleanHand(rh.map(n=>({...n,e:Math.min(n.e,cap)}))); lh=cleanHand(lh.map(n=>({...n,e:Math.min(n.e,cap)})));
    const keepHands=level===5 && qn.length && qn.every(n=>n.hand);
    const bal=keepHands?{rh,lh,dropped:[]}:balanceHands(rh,lh); rh=cleanHand(bal.rh); lh=cleanHand(bal.lh);
    if(level===5){ for(const n of bal.dropped){ n.finger=null; (n.pitch>=split?rh:lh).push(n); } rh=cleanHand(rh); lh=cleanHand(lh); }
    if(level<5) for(const n of rh.concat(lh)) delete n.v2;   // 簡化版本一隻手一個聲部就夠
    assignFingers(rh.filter(n=>!n.unplayable),false,sps); assignFingers(lh.filter(n=>!n.unplayable),true,sps);
    // ---- 記譜用時值：短音同下一粒音之間嘅細空隙補返（唔好成版碎休止符），真係好短促嘅就標斷音 ----
    // （匯入嘅樂譜唔使：休止符係原譜寫明嘅）
    if(!an.linear) for(const hand0 of [rh,lh]) for(const vv of [false,true]){ const hand=hand0.filter(n=>!!n.v2===vv);   // 第二聲部分開計
      const starts=[...new Set(hand.map(n=>n.s))].sort((a,b)=>a-b);
      for(const n of hand){ const nx=starts.find(t=>t>n.s); if(nx==null) continue;
        if(n.e<nx && nx-n.e<=4 && nx-n.s<=8) n.e=nx; }
    }
    // ---- 譜面符號偵測（力度、重音、斷音、踏板）----
    const pedal=(opts.pedal||[]).map(x=>({down:Math.max(0,2*Math.round(an.qOf(x.start)*2)), up:Math.max(0,2*Math.round(an.qOf(x.end)*2))})).filter(x=>x.up>x.down);
    const pedalAt=st=>pedal.some(x=>x.down<=st && st<x.up);
    for(const hand of [rh,lh]){
      const real=hand.filter(n=>!n.syn); const vs=real.map(n=>n.vel).sort((a,b)=>a-b);
      const sd=Math.sqrt(vs.reduce((a,v)=>a+(v-median(vs))**2,0)/(vs.length||1)), p75=vs[Math.floor(vs.length*0.75)]||0;
      for(const n of real){
        const near=real.filter(x=>x!==n && Math.abs(x.s-n.s)<=8); const mean=near.length?near.reduce((a,x)=>a+x.vel,0)/near.length:n.vel;
        n.accent = near.length>=3 && n.vel>=mean+Math.max(14,1.5*sd) && n.vel>=p75;
        if(n.art){ n.accent=!!n.art.accent; n.stacc=!!n.art.stacc; continue; }   // 匯入樂譜有寫就照跟
        const notated=(n.e-n.s)*sps; n.stacc = n.rd!=null && (n.e-n.s)>=2 && n.rd<0.45*notated && n.rd<0.22 && !pedalAt(n.s);
      }
    }
    // 力度：每小節平均力度同全曲中位數比較（相對值，因為錄音音量會影響 AI 估計），有遲滯避免跳嚟跳去
    // 標準 MIDI 力度大約：pp 33、p 49、mp 64、mf 80、f 96、ff 112；先將全曲整體音量拉近中間一半（錄音大細聲唔同）
    const allV=fine.map(n=>n.vel).sort((a,b)=>a-b), medV=median(allV), shiftV=(64-medV)*0.5;
    const DYN=['pp','p','mp','mf','f','ff'], CUT=[41,56,72,88,104];
    const dyn=Array(totalBars).fill(null); let curD=-1;
    for(let b=0;b<totalBars;b++){
      const ns=fine.filter(n=>n.s>=b*barSteps && n.s<(b+1)*barSteps); if(!ns.length) continue;
      const z=ns.reduce((a,n)=>a+n.vel,0)/ns.length+shiftV; let lv=CUT.findIndex(c=>z<c); if(lv<0) lv=5;
      const clear = curD<0 || (lv>curD ? z>=CUT[lv-1]+4 : lv<curD ? z<CUT[lv]-4 : false);
      if(clear){ dyn[b]=DYN[lv]; curD=lv; }
    }
    for(const n of rh.concat(lh)) n.id=++NOTE_ID;
    const arr={rh, lh, chords, dyn, pedal, B, barSteps, totalBars, minBars:totalBars, bpm:an.bpm, key, level, slurs:[]};
    if(opts.meter && opts.meter.beats*4/opts.meter.beatType===B) arr.meter=opts.meter;   // 例如 6/8：排法同 3/4 一樣，但譜面寫 6/8
    layoutBars(arr);
    return arr;
  }
  /* ---------- v96 變拍號小節邊界輔助（100% 向下相容單一拍號樂譜） ---------- */
  function barLen(arr, b){
    if(arr && arr.barLens && b>=0 && b<arr.barLens.length && arr.barLens[b]>0) return arr.barLens[b];
    return (arr && arr.barSteps) || ((arr && arr.B ? arr.B : 4)*4);
  }
  function barStart(arr, b){
    if(arr && arr.barOffs && b>=0 && b<arr.barOffs.length) return arr.barOffs[b];
    const bs=(arr && arr.barSteps) || ((arr && arr.B ? arr.B : 4)*4);
    return b*bs;
  }
  function totalStepsOf(arr){
    if(arr && arr.barOffs && arr.totalBars<arr.barOffs.length) return arr.barOffs[arr.totalBars];
    return (arr.totalBars||1)*((arr.barSteps)||((arr.B||4)*4));
  }
  function barOfStep(arr, s){
    if(arr && arr.barOffs && arr.barLens && arr.barLens.length){
      const n=arr.totalBars||arr.barLens.length;
      let lo=0, hi=n-1, hit=0;
      while(lo<=hi){ const mid=(lo+hi)>>1; if(arr.barOffs[mid]<=s+1e-6){ hit=mid; lo=mid+1; } else hi=mid-1; }
      const b0=arr.barOffs[hit]||0, len=arr.barLens[hit]||arr.barSteps||16;
      return {bar:hit, b0, pos:s-b0, len};
    }
    const bs=(arr && arr.barSteps) || ((arr && arr.B ? arr.B : 4)*4);
    const bar=Math.max(0, Math.floor(s/bs+1e-6));
    return {bar, b0:bar*bs, pos:s-bar*bs, len:bs};
  }
  function makeBarOffsets(barLens, totalBars, fallbackSteps){
    if(!barLens || !barLens.length) return null;
    const lens=[], offs=[0];
    let lastL=fallbackSteps||16;
    for(let i=0;i<totalBars;i++){
      const L=(i<barLens.length && barLens[i]>0)?barLens[i]:lastL;
      lens.push(L); lastL=L; offs.push(offs[offs.length-1]+L);
    }
    return {lens, offs};
  }
  let NOTE_ID=0;
  // 由音符清單重新排小節（編輯之後都用呢個；v96 支援中途轉拍號 barLens 與原譜顯式 8va）
  function layoutBars(arr, keepBars){
    const barSteps=arr.barSteps=arr.B*4;
    if(arr.barLens && arr.barLens.length){
      if(!keepBars){
        let maxE=1; for(const n of arr.rh.concat(arr.lh,...(arr.parts||[]).map(p=>p.notes))) if(n.e>maxE) maxE=n.e;
        let tot=0, nb=0;
        const lastL=arr.barLens[arr.barLens.length-1]||barSteps;
        while(tot<maxE-1e-6 || nb<Math.max(arr.minBars||1, arr.barLens.length)){
          tot+=(nb<arr.barLens.length?arr.barLens[nb]:lastL); nb++;
        }
        arr.totalBars=nb;
      }
      const bm=makeBarOffsets(arr.barLens, arr.totalBars, barSteps);
      arr.barLens=bm.lens; arr.barOffs=bm.offs;
      arr.totalQ=bm.offs[arr.totalBars]/4;
    } else {
      delete arr.barOffs;
      if(!keepBars){ let maxE=1; for(const n of arr.rh.concat(arr.lh,...(arr.parts||[]).map(p=>p.notes))) if(n.e>maxE) maxE=n.e;
        arr.totalBars=Math.max(arr.minBars||1,Math.ceil(maxE/barSteps)); }
      arr.totalQ=arr.totalBars*arr.B;
    }
    const totalBars=arr.totalBars, bLens=arr.barLens||null;
    const v1=l=>l.filter(n=>!n.v2), v2=l=>l.filter(n=>n.v2);
    arr.rhBars=buildVoice(v1(arr.rh), barSteps, totalBars, bLens); arr.lhBars=buildVoice(v1(arr.lh), barSteps, totalBars, bLens);
    arr.rh2Bars=arr.rh.some(n=>n.v2)?buildVoice(v2(arr.rh), barSteps, totalBars, bLens):null;
    arr.lh2Bars=arr.lh.some(n=>n.v2)?buildVoice(v2(arr.lh), barSteps, totalBars, bLens):null;
    const ottAll=arr.ottavas||[];
    const rhOtt=ottAll.filter(o=>(o.staff||1)===1 && o.dir==='up');
    const lhOtt=ottAll.filter(o=>(o.staff||1)===2 && o.dir==='down');
    markOttava(arr.rhBars,'up',rhOtt,arr); markOttava(arr.lhBars,'down',lhOtt,arr);
    if(arr.rh2Bars) markOttava(arr.rh2Bars,'up',rhOtt,arr); if(arr.lh2Bars) markOttava(arr.lh2Bars,'down',lhOtt,arr);
    let last=null; const chordMarks=(arr.chords||[]).map(list=>list.map(c=>{ if(!c) return null; const show=c.name!==last; last=c.name; return show?c:null; }));
    for(let b=0;b<totalBars;b++) for(const c of chordMarks[b]||[]){ if(!c) continue; const bars=arr.rhBars[b]; const p=bars.find(x=>x.pos===c.step && !x.tiedFrom) || (c.step===0?bars[0]:null)
      || bars.find(x=>x.pos<=c.step && c.step<x.pos+x.d) || bars.find(x=>x.pos>c.step); if(p) p.sym=c; }
    for(const pt of (arr.parts||[])) pt.bars=buildVoice(pt.notes, barSteps, totalBars, bLens);
    return arr;
  }
  // 改拍號：音符位置唔變，重新分小節；和弦同力度跟住搬
  function rebar(arr, B){
    const old=arr.barSteps; const dynAt=[]; (arr.dyn||[]).forEach((d,b)=>{ if(d) dynAt.push([barStart(arr,b),d]); });
    delete arr.timeChanges; delete arr.barLens; delete arr.barOffs;
    if(arr.minBars) arr.minBars=Math.ceil(arr.minBars*old/(B*4));
    arr.B=B; arr.barSteps=B*4; delete arr.meter; let maxE=1; for(const n of arr.rh.concat(arr.lh,...(arr.parts||[]).map(p=>p.notes))) if(n.e>maxE) maxE=n.e;
    arr.totalBars=Math.max(arr.minBars||1,Math.ceil(maxE/arr.barSteps));
    const fine=arr.rh.concat(arr.lh).map(n=>({pitch:n.pitch,s:n.s,e:n.e,vel:n.vel||70}));
    arr.chords=detectChords(fine, arr.barSteps, arr.totalBars, arr.key);
    arr.dyn=Array(arr.totalBars).fill(null); for(const [st,d] of dynAt){ const b=Math.floor(st/arr.barSteps); if(b<arr.totalBars && !arr.dyn[b]) arr.dyn[b]=d; }
    return layoutBars(arr, true);
  }

  /* ---------- 分部：一種樂器一行五線譜 ---------- */
  function arrangePart(raw, an, level, totalBars, B, program=-1, isDrum=false){
    const L=LEVELS[level], barSteps=B*4, cap=totalBars*barSteps;
    const artOf=n=>n.art?{stacc:!!n.art.stacc||undefined, accent:!!n.art.accent||undefined, orn:n.orn}:(n.orn?{orn:n.orn}:{});   // 匯入樂譜嘅跳音、重音、裝飾音都保留
    const quant0=n=>{ const ly=n.ly?n.ly.slice():undefined; const ex=exactQ(an,n,L.grid); if(ex) return {pitch:n.pitch, s:ex[0], e:Math.min(ex[1],cap), vel:n.velocity, ly, slur:n.slur, bow:n.bow, grace:n.grace, sp:n.sp, hpS:n.hpS, hpE:n.hpE};
      const qs4=Math.max(0,an.qOf(n.start)*4), qe4=Math.max(0,an.qOf(n.end)*4);
      let s=Math.round(qs4/L.grid)*L.grid; if(L.grid===1){ const ev=2*Math.round(qs4/2); if(Math.abs(qs4-ev)<=0.6) s=ev; }
      if(isDrum) return {pitch:n.pitch, s, e:Math.min(s+Math.max(2,L.grid),cap), vel:n.velocity};
      let e=Math.round(qe4/L.grid)*L.grid; if(e-s>=3){ const e2=2*Math.round(qe4/2); if(e2>s) e=e2; }
      if(e<=s) e=s+L.grid; return {pitch:n.pitch, s, e:Math.min(e,cap), vel:n.velocity, ly, slur:n.slur, bow:n.bow, grace:n.grace, sp:n.sp, hpS:n.hpS, hpE:n.hpE}; };
    const quant=n=>Object.assign(quant0(n), artOf(n));
    let ns=raw.filter(n=>n.velocity>=L.minVel && (isDrum || (n.end-n.start)>=L.minDur)).map(quant).filter(n=>n.s<cap);
    const med=median(ns.map(n=>n.pitch));
    const guitarLike=program>=24 && program<=31; // 結他記譜慣例：高八度寫喺高音譜（treble-8）
    const clef=isDrum ? 'perc' : (guitarLike && med>=40 ? 'treble-8' : med<55 ? 'bass' : 'treble');
    if(level<=3 && !isDrum){ // 簡單級別：同一時間淨係一粒音（高音譜取最高、低音譜取最低；鼓譜保留同時敲擊）
      const by=groupByStart(ns); ns=by.map(([s,g])=>{ const best=g.reduce((a,b)=>(clef==='bass'?b.pitch<a.pitch:b.pitch>a.pitch)?b:a);
        const ly0=(g.find(n=>n.ly)||{}).ly; return (ly0 && !best.ly)?{...best, ly:ly0.slice()}:best; });
      for(let i=0;i<ns.length-1;i++) ns[i].e=Math.min(ns[i].e,ns[i+1].s);
    }
    ns=cleanHand(ns.filter(n=>n.e>n.s));
    if(!isDrum && !an.linear){   // 匯入嘅樂譜（MusicXML）唔好自動填補休止符，確保音符同歌詞位置 100% 準確
      const starts=[...new Set(ns.map(n=>n.s))].sort((a,b)=>a-b);
      for(const n of ns){ const nx=starts.find(t=>t>n.s); if(nx!=null && n.e<nx && nx-n.e<=4 && nx-n.s<=8) n.e=nx; }
    }
    for(const n of ns) if(n.id==null) n.id=++NOTE_ID;   // 每粒音要有 id：編輯（揀音、跳音、複製貼上）靠佢認
    return {notes:ns, bars:buildVoice(ns, barSteps, totalBars), clef};
  }

  /* ---------- 樂譜化：分小節、拆時值、連音線 ---------- */
  // 一粒音可唔可以用單一時值寫：唔跨拍中間（4/4 嘅第 3 拍），常見切分音（八分–四分–八分等）照寫
  function aligned(pos,d,barSteps){
    const half=barSteps===16?8:barSteps;
    const noMid=(pos<half)===(pos+d<=half) || pos>=half;
    const inBeat=Math.floor(pos/4)===Math.floor((pos+d-1)/4);
    switch(d){
      case 16: return pos===0 && barSteps===16;
      case 12: return pos===0 || (barSteps===16 && pos===4);
      case 8:  return pos%8===0 || (barSteps===12 && pos%4===0) || (barSteps===16 && pos===4);
      case 6:  return (pos%4===0 || pos%4===2) && noMid;
      case 4:  return pos%4===0 || (pos%2===0 && noMid);
      case 3:  return (pos%4===0 || pos%4===1) && noMid;
      case 2:  return pos%2===0 || inBeat;
      default: return true;
    }
  }
  function splitDur(pos,len,barSteps,rest){
    if(rest && pos===0 && len===barSteps) return [barSteps];
    const out=[];
    while(len>0){ for(const d of [16,12,8,6,4,3,2,1]){ if(d<=len && d<=barSteps && aligned(pos,d,barSteps)){ out.push(d); pos+=d; len-=d; break; } } }
    return out;
  }
  function buildVoice(notes, barSteps, totalBars, barLens){
    const bm=makeBarOffsets(barLens, totalBars, barSteps);
    const end=bm?bm.offs[totalBars]:totalBars*barSteps;
    const barInfoAt=x=>{
      if(!bm){ const bar=Math.min(totalBars-1, Math.max(0, Math.floor(x/barSteps+EPS))); return {bar, b0:bar*barSteps, bLen:barSteps}; }
      let lo=0, hi=totalBars-1, hit=0;
      while(lo<=hi){ const mid=(lo+hi)>>1; if(bm.offs[mid]<=x+EPS){ hit=mid; lo=mid+1; } else hi=mid-1; }
      return {bar:hit, b0:bm.offs[hit], bLen:bm.lens[hit]};
    };
    const events=[]; let cur=0;
    const groups=groupByStart(notes);
    groups.forEach(([s,g],i)=>{
      if(s<cur) return;
      if(s>cur) events.push({s:cur,d:s-cur,rest:true});
      const next=i+1<groups.length?groups[i+1][0]:end;
      const e=Math.min(Math.max(...g.map(n=>n.e)), next, end);
      if(e<=s) return;
      events.push({s,d:e-s,pitches:[...new Set(g.map(n=>n.pitch))].sort((a,b)=>a-b),notes:g}); cur=e;
    });
    if(cur<end) events.push({s:cur,d:end-cur,rest:true});
    const W=tupletWindows(events, barSteps, bm);
    const bars=Array.from({length:totalBars},()=>[]);
    for(const ev of events){
      const pieces=[]; let s=ev.s; const evEnd=ev.s+ev.d;
      while(s<evEnd-EPS){
        const bi=barInfoAt(s), bar=bi.bar, b0=bi.b0, bLen=bi.bLen;
        const w=W.find(w=>w.start<=s+EPS && s<w.start+w.len-EPS);
        if(w){
          const segEnd=Math.min(evEnd, w.start+w.len, b0+bLen); let k=Math.round((segEnd-s)/w.unit);
          while(k>0){ const take=w.unit===0.5?[6,4,3,2,1].find(x=>x<=k):w.slotN===1?[4,3,2,1].find(x=>x<=k):Math.min(k,2); const nd=take*w.slotN;
            pieces.push({bar,pos:s-b0,d:take*w.unit,nd,tup:w,rest:!!ev.rest,pitches:ev.pitches,notes:ev.notes}); s+=take*w.unit; k-=take; }
          s=segEnd; continue;
        }
        const nextW=W.filter(w=>w.start>s+EPS).reduce((m,w)=>Math.min(m,w.start),Infinity);
        const segEnd=Math.min(evEnd, b0+bLen, nextW), pos=Math.round(s-b0), take=Math.round(segEnd-s);
        let p=pos; for(const d of splitDur(pos,take,bLen,ev.rest)){ pieces.push({bar,pos:p,d,rest:!!ev.rest,pitches:ev.pitches,notes:ev.notes}); p+=d; }
        s=segEnd;
      }
      pieces.forEach((p,i)=>{ if(!p.rest){ p.tie=i<pieces.length-1; p.tiedFrom=i>0; p.only=pieces.length===1; } if(bars[p.bar]) bars[p.bar].push(p); });
    }
    for(const w of W){ if(w.p===1){ bars.flat().forEach(p=>{ if(p.tup===w) delete p.tup; }); continue; }
      const ps=bars.flat().filter(p=>p.tup===w); if(ps.length){ ps[0].tupN=ps.length; ps[ps.length-1].tupEnd=true; } }
    return bars;
  }
  /* ---------- 三連音：搵出邊啲拍要寫成三連音 ---------- */
  // 一拍（4 格十六分音符）入面所有邊界都係 4/3 嘅倍數 → 三連八分音符；半拍入面係 2/3 嘅倍數 → 三連十六分音符；
  // 一拍入面係 2/3 嘅倍數 → 六連十六分音符；半小節（8 格）入面係 8/3 嘅倍數 → 三連四分音符；
  // 一拍入面係 1/2 嘅倍數 → 三十二分音符（唔係連音，p=q=1）。其他奇怪位置就貼返最近嘅十六分音符。
  const EPS=1e-6, isInt=x=>Math.abs(x-Math.round(x))<1e-6;
  function tupletWindows(events, barSteps, bm){
    const W=[];
    const bInfo=x=>{
      if(!bm){ const bar=Math.floor(x/barSteps); return {b0:bar*barSteps, bLen:barSteps}; }
      let lo=0, hi=bm.lens.length-1, hit=0;
      while(lo<=hi){ const mid=(lo+hi)>>1; if(bm.offs[mid]<=x+EPS){ hit=mid; lo=mid+1; } else hi=mid-1; }
      return {b0:bm.offs[hit], bLen:bm.lens[hit]};
    };
    for(let pass=0; pass<2; pass++){
      const bounds=[...new Set(events.flatMap(ev=>[ev.s, ev.s+ev.d]).map(x=>Math.round(x*6)/6))].sort((a,b)=>a-b);
      const odd=bounds.filter(x=>!isInt(x)); if(!odd.length) return W;
      const inside=(a,len)=>bounds.filter(y=>y>a+EPS && y<a+len-EPS);
      const multOf=(a,len,u)=>inside(a,len).every(y=>isInt((y-a)/u));
      const covered=x=>W.some(w=>w.start<x && x<w.start+w.len);
      for(const x of odd){ if(covered(x)) continue; const bi=bInfo(x), b0=bi.b0, bLen=bi.bLen, rel=x-b0;
        const free=(a,len)=>a-b0+len<=bLen && !W.some(w=>w.start<a+len-EPS && w.start+w.len>a+EPS);
        const A8=b0+Math.floor(rel/8)*8, A4=b0+Math.floor(rel/4)*4, A2=b0+Math.floor(rel/2)*2;
        if(free(A8,8) && multOf(A8,8,8/3)) W.push({start:A8,len:8,unit:8/3,slotN:4,p:3,q:2});
        else if(free(A4,4) && multOf(A4,4,4/3)) W.push({start:A4,len:4,unit:4/3,slotN:2,p:3,q:2});
        else if(free(A2,2) && multOf(A2,2,2/3) && bounds.some(y=>Math.abs(y-(A4+2))<EPS)) W.push({start:A2,len:2,unit:2/3,slotN:1,p:3,q:2});
        else if(free(A4,4) && multOf(A4,4,2/3)) W.push({start:A4,len:4,unit:2/3,slotN:1,p:6,q:4});
        else if(free(A4,4) && multOf(A4,4,0.5)) W.push({start:A4,len:4,unit:0.5,slotN:0.5,p:1,q:1});
      }
      // 寫唔到嘅位置：貼去最近嘅十六分音符（只影響譜面，唔影響播放）
      const bad=odd.filter(x=>!covered(x)); if(!bad.length) return W;
      const fix=x=>{ const r=Math.round(x*6)/6; return bad.some(b=>Math.abs(b-r)<EPS)?Math.round(r):x; };
      for(const ev of events){ const a=fix(ev.s), b=fix(ev.s+ev.d); ev.s=a; ev.d=b-a; }
      for(let i=events.length-1;i>=0;i--) if(events[i].d<=EPS) events.splice(i,1);
    }
    return W;
  }

  /* ---------- 譜面符號（每個音符片段要加咩） ---------- */
  const SHOW_DEFAULT={chords:true,dyn:true,accent:true,stacc:true,pedal:true,expr:true,cautAcc:true,finger:true,fingerMode:'smart',ottava:true,level:true,barnum:'line'};
  function fingerModeOf(show){
    if(show && ['smart','all','orig','off'].includes(show.fingerMode)) return show.fingerMode;
    return (show && show.finger) ? 'all' : 'off';
  }
  function noteShowsFinger(n, fMode){
    if(!n || !n.finger || n.fingerUser==='none' || fMode==='off') return false;
    if(fMode==='all') return true;
    if(fMode==='orig') return n.fingerSrc==='orig' || n.fingerSrc==='user';
    return n.fingerSrc==='orig' || n.fingerSrc==='user' || !!n.fingerKey;
  }
  function pieceMarks(p, bar, arr, show, isRH){
    const m={}; if(p.rest) { if(isRH && show.dyn && p.pos===0 && arr.dyn[bar]) m.dyn=arr.dyn[bar]; return m; }
    const ns=p.notes||[];
    if(isRH && show.dyn && p.pos===0 && arr.dyn[bar]) m.dyn=arr.dyn[bar];
    const nd=!p.tiedFrom && ns.find(n=>n.dynMark); if(show.dyn && nd) m.dyn = nd.dynMark==='none' ? undefined : nd.dynMark;
    if(!p.tiedFrom){
      if(show.accent && ns.some(n=>n.accent)) m.accent=true;
      if(show.stacc && p.only && ns.length && ns.every(n=>n.stacc)) m.stacc=true;
      const fMode=fingerModeOf(show);
      if(fMode!=='off'){
        const fMap=new Map(), fs=[];
        for(const pt of p.pitches){ const n=ns.find(x=>x.pitch===pt); if(noteShowsFinger(n, fMode)){ fs.push(n.finger); fMap.set(pt, n.finger); } }
        if(fs.length){ m.fingers=fs; m.fingerMap=fMap; }
      }
    }
    if(!isRH && show.pedal && arr.pedal.length){ const a=barStart(arr,bar)+p.pos, b=a+p.d;
      if(arr.pedal.some(x=>x.up>=a && x.up<b)) m.pedUp=true; if(arr.pedal.some(x=>x.down>=a && x.down<b)) m.pedDown=true; }
    return m;
  }

  /* ---------- 8va / 8vb：好高（或好低）嘅一段音寫低（高）一個八度，免得加線疊到好高 ---------- */
  function markOttava(bars, dir, explicitSpans, arr){
    const flat=bars.flat(); const isNote=p=>!p.rest && p.pitches && p.pitches.length;
    for(const p of flat){ delete p.ott; delete p.ottS; delete p.ottE; }
    if(explicitSpans && explicitSpans.length && arr){
      for(const sp of explicitSpans){
        const hit=[];
        for(const p of flat){
          if(!isNote(p)) continue;
          const absS=barStart(arr, p.bar)+p.pos;
          if(absS>=sp.s0-0.12 && absS<sp.s1-0.04) hit.push(p);
        }
        if(hit.length){
          hit.forEach(p=>p.ott=dir);
          hit[0].ottS=true;
          hit[hit.length-1].ottE=true;
        }
      }
      return;
    }
    const cand=p=> dir==='up' ? Math.min(...p.pitches)>=77 : Math.max(...p.pitches)<=43;
    const deep=p=> dir==='up' ? Math.max(...p.pitches)>=88 : Math.min(...p.pitches)<=31;
    const ok=new Map(); let chain=[];
    const flush=()=>{ const all=chain.every(cand); chain.forEach(p=>ok.set(p,all)); chain=[]; };
    for(const p of flat){ if(!isNote(p)) continue; chain.push(p); if(!p.tie) flush(); } flush();
    let run=[];
    const worth=()=>{ const d=run.filter(deep).length; return d>=2 || (d===1 && run.length>=3) || run.some(p=>dir==='up'?Math.max(...p.pitches)>=93:Math.min(...p.pitches)<=26); };
    const close=()=>{ if(run.length && worth()){ run.forEach(p=>p.ott=dir); run[0].ottS=true; run[run.length-1].ottE=true; } run=[]; };
    for(const p of flat){ if(!isNote(p)) continue; if(ok.get(p)) run.push(p); else close(); } close();
  }

  /* ---------- ABC 輸出 ---------- */
  // 分行：counts[第幾行] = 呢行要幾多小節（用家逐行調）；fixed = 成份譜每行幾多小節；都冇就按每小節音符密度自動排
  function lineBreaks(arr,width,fixed,counts,forced,hide){
    counts=counts||{}; forced=forced||new Set(); hide=hide||new Set(); const n=arr.totalBars, lines=[];
    const room=i=>{ let k=1; while(i+k<n && !forced.has(i+k)) k++; return k; };   // 轉調嘅小節一定喺新一行開始
    const visParts=(arr.parts||[]).filter((pt,idx)=>!pt.hidden && !hide.has('P'+idx));
    const showRH=!hide.has('RH'), showLH=!hide.has('LH');
    const noPiano=(visParts.length>0 && !arr.rh.length && !arr.lh.length && !arr.showPiano) || (!showRH && !showLH);
    const hasLabels=visParts.length>0;
    const maxPerLine=Math.min(8, Math.max(4, Math.round(width/130)));
    const wOf=i=>{
      const all=[];
      if(!noPiano){
        if(showRH){ all.push(arr.rhBars[i]); if(arr.rh2Bars) all.push(arr.rh2Bars[i]||[]); }
        if(showLH){ all.push(arr.lhBars[i]); if(arr.lh2Bars) all.push(arr.lh2Bars[i]||[]); }
      }
      for(const pt of visParts) all.push(pt.bars[i]||[]);
      if(!all.length) return 60;
      const nonRest=all.map(b=>(b||[]).filter(p=>p&&!p.rest).length);
      const maxNotes=Math.max(...nonRest, 0);
      if(maxNotes===0) return 46;   // 全休止小節可以排密啲，唔好浪費空間
      const dens=Math.max(...all.map(b=>(b||[]).length));
      const acc=all.flat().reduce((s,p)=>s+(p&&p.pitches?p.pitches.length:0),0)/Math.max(1,all.length);
      return 34+dens*16+acc*1.6;
    };
    let i=0, li=0;
    while(i<n){ const want=+counts[li]||fixed;
      if(want>0){ const k=Math.min(want,n-i,room(i)); lines.push(Array.from({length:k},(_,j)=>i+j)); i+=k; li++; continue; }
      const cur=[]; let used=(li===0?95:32)+(hasLabels?52:0);
      while(i<n){ const w=wOf(i); if(cur.length && (used+w>width || cur.length>=maxPerLine || forced.has(i))) break; cur.push(i); used+=w; i++; }
      lines.push(cur); li++; }
    return lines;
  }
  // ABC 時值（L:1/16）：1 = 十六分音符；0.5 = 三十二分音符（c/）；1.5 = 附點十六分音符（c3/2）
  const lenStr=nd=>nd===1?'':nd===0.5?'/':nd===1.5?'3/2':nd===0.75?'3/4':nd===0.25?'/4':String(nd);
  // 譜號：arr.clefs = {RH:{小節:'bass'}, LH:{…}, P0:{…}}；冇寫就用預設（右手高音、左手低音、樂器自己嗰個）
  function clefAt(arr, v, b){ const pt=/^P\d+$/.test(v)?(arr.parts||[])[+v.slice(1)]:null; let c=v==='RH'?'treble':v==='LH'?'bass':((pt&&(pt.drum?'perc':pt.clef))||'treble');
    const C=(arr.clefs||{})[v]||{}; for(const k of Object.keys(C).map(Number).sort((x,y)=>x-y)){ if(k<=b) c=C[k]; else break; } return c; }
  const clefChanges=arr=>{ const out=new Set(); for(const v in (arr.clefs||{})) for(const k in arr.clefs[v]) if(+k>0) out.add(+k); return out; };
  function toABC(arr, o={}){
    // 中途轉調：o.keyChanges = {小節: {fifths, mode}}；每小節開頭轉返嗰度嘅調號
    const KC=o.keyChanges||{}, kcBars=Object.keys(KC).map(Number).filter(b=>b>0 && b<arr.totalBars).sort((a,b)=>a-b);
    const keyAt=b=>{ let k=arr.key; for(const x of kcBars){ if(x<=b) k={...arr.key, ...KC[x]}; else break; } return k; };
    let f=arr.key.fifths, ks=keySigMap(f);
    const setKey=b=>{ const nf=keyAt(b).fifths; if(nf!==f){ f=nf; ks=keySigMap(f); } };
    // 轉調要連埋譜號寫（abcjs 嘅 [K:] 冇寫 clef 會變返高音譜號）
    const keyTag=(b,v)=>KC[b] && b>0 ? `[K:${keyName(keyAt(b))} clef=${clefAt(arr,v,b)}] ` : '';
    const hasCC=v=>Object.keys((arr.clefs||{})[v]||{}).some(k=>+k>0);
    const vTag=(id,v,b)=>hasCC(v)?`[V:${id} clef=${clefAt(arr,v,b)}] `:`[V:${id}] `;
    // 歌詞：n.ly = ['第一段', '第二段'…]，字尾有「-」= 同下一粒音連字
    const lySyl=t=>String(t).trim().replace(/\s+/g,'~').replace(/[*_|\\%]/g,'').replace(/-(?=.)/g,'‐');
    const lyLines=(barsList)=>{ const ps=barsList.flat().filter(p=>!p.rest); let nv=0; for(const p of ps) for(const n of (p.notes||[])) if(n.ly) nv=Math.max(nv, n.ly.length);
      let out=''; for(let v=0;v<nv;v++){ let w='', any=false;
        for(const p of ps){ let t='*'; if(!p.tiedFrom){ const n=(p.notes||[]).find(n=>n.ly && n.ly[v]); if(n){ t=lySyl(n.ly[v])||'*'; any=true; } } w+=t+(t.endsWith('-')?'':' '); }
        if(any) out+='w: '+w.trim()+'\n'; } return out; };
    const PREF=accPref(arr);
    const noteStr=(p,acc,force,forceShow=false)=>{ const sp=spellPitch(p,f,PREF,force); const id=sp.step+sp.octave; const cur=(id in acc)?acc[id]:ks[sp.step]; let pre='';
      if(sp.alter!==cur || forceShow){ pre=sp.alter===1?'^':sp.alter===-1?'_':'='; acc[id]=sp.alter; }
      let s=sp.octave>=5?sp.step.toLowerCase():sp.step; if(sp.octave>=6) s+="'".repeat(sp.octave-5); if(sp.octave<=3) s+=','.repeat(4-sp.octave); return pre+s; };
    const show={...SHOW_DEFAULT,...(o.show||{})};
    // 轉咗調嘅段落：和弦名用嗰段嘅調嚟拼（E♭ 大調寫 A♭，唔寫 G♯）
    const symName=c=>{ if(c.root==null || !c.name || (!accPref(arr) && (!kcBars.length || f===arr.key.fifths))) return c.name; const tm=mod(f*7,12), diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12));
      const an=x=>x.step+(x.alter===1?'#':x.alter===-1?'b':''), rs=chordRootSpell(c.root,f,diat,c.suf,accPref(arr)), bs=c.bass!=null&&c.bass!==c.root?spellRel(rs,mod(c.bass-c.root,12),c.bass):null;
      return an(rs)+c.name.replace(/^[A-G][#b]?/,'').replace(/\/[A-G][#b]?$/,'')+(bs?'/'+an(bs):''); };
    const slurA=new Set((arr.slurs||[]).map(x=>x.a)), slurB=new Set((arr.slurs||[]).map(x=>x.b));
    const hpA=new Map((arr.hairpins||[]).map(x=>[x.a,x.t])), hpB=new Map((arr.hairpins||[]).map(x=>[x.b,x.t]));
    // 支援完整小節／單音＋休止漸強漸弱（如第 4、10、18 小節）：將 hairpinSpans 映射到 RH 對應起訖片段（含休止符）
    const spanA=new Map(), spanB=new Map();
    if((arr.hairpinSpans||[]).length && arr.rhBars){
      const allP=[]; arr.rhBars.forEach((ps,bi)=>{ const b0=barStart(arr,bi); for(const p of ps) allP.push({p, s:b0+p.pos, e:b0+p.pos+p.d}); });
      for(const sp of arr.hairpinSpans){
        const p0=allP.find(x=>x.s>=sp.s0-0.1 && x.s<sp.s1+0.1); if(!p0) continue;
        let p1=allP.filter(x=>x.s>=p0.s && x.s<sp.s1-0.05).pop();
        if(!p1 || p1.p===p0.p){ const idx=allP.indexOf(p0); if(idx>=0 && idx+1<allP.length && allP[idx+1].s<=sp.s1+0.1) p1=allP[idx+1]; }
        if(p1 && p1.p!==p0.p){ spanA.set(p0.p, sp.t); spanB.set(p1.p, sp.t); }
      }
    }
    // v54 表情與速度文字（Andantino, cantabile, dolce, cresc., sub., broader…）：映射到對應譜行片段（支援音符與休止符）
    const exprMap=new Map();
    if(show.expr && (arr.exprs||[]).length){
      for(const [stfNum, barsList] of [[1, arr.rhBars], [2, arr.lhBars]]){
        if(!barsList) continue;
        const allP=[]; barsList.forEach((ps,bi)=>{ const b0=barStart(arr,bi); for(const p of ps) allP.push({p, s:b0+p.pos, e:b0+p.pos+p.d}); });
        for(const ex of arr.exprs){
          if((ex.staff||1)!==stfNum || !ex.text) continue;
          const hit=allP.find(x=>Math.abs(x.s-ex.s)<0.5) || allP.find(x=>x.s>=ex.s-0.1) || allP[allP.length-1];
          if(hit){ if(!exprMap.has(hit.p)) exprMap.set(hit.p,[]); exprMap.get(hit.p).push(ex); }
        }
      }
    }
    const escQ=s=>String(s||'').replace(/["\r\n%]/g,"'");
    const MK=o.marks||{}, HEAD=MK.head||{}, TAIL=MK.tail||{}, REP=MK.re||{};
    const TAILTXT={fine:'!fine!', tocoda:'"^To Coda"', DC:'"^D.C."', DCalFine:'"^D.C. al Fine"', DCalCoda:'"^D.C. al Coda"', DS:'"^D.S."', DSalFine:'"^D.S. al Fine"', DSalCoda:'"^D.S. al Coda"'};
    const ORN={fermata:'!fermata!', tenuto:'!tenuto!', marcato:'!marcato!', trill:'!trill!', mordent:'!mordent!', turn:'!turn!', arpeggio:'!arpeggio!'};
    const cMap = o.celloMap || null;
    const celloInfoOf = (p, bar, voice) => {
      if (!cMap || cMap.voice !== voice || !p || p.rest || p.tiedFrom) return { code: '', bow: '' };
      const ns = p.notes || [];
      const codes = [];
      let bow = '';
      const collect = hit => {
        if (!hit) return;
        if (cMap.showCodes && hit.fullCode && !codes.includes(hit.fullCode)) codes.push(hit.fullCode);
        if (cMap.showBowMarks && !bow && hit.bowStart !== false && (hit.bow === 'down' || hit.bow === 'up')) bow = hit.bow;
      };
      for (const n of ns) {
        let hit = (n && n.id != null && cMap.byId) ? cMap.byId.get(n.id) : null;
        if (!hit && cMap.byBarPos && n) hit = cMap.byBarPos.get(`${voice}|${bar}|${Math.round(p.pos || 0)}|${n.pitch}`);
        collect(hit);
      }
      if (!codes.length && !bow && cMap.byBarPos && p.pitches && p.pitches.length) {
        collect(cMap.byBarPos.get(`${voice}|${bar}|${Math.round(p.pos || 0)}|${p.pitches[0]}`));
      }
      return { code: codes.slice(0, 2).join('/'), bow };
    };
    const TC=arr.timeChanges||{}, MC=arr.midClefs||{};
    const barStr=(pieces,bar,isRH,base,map,voice,sub,clefSt)=>{ const acc={}; let out='';
      const firstP=pieces[0], lastP=pieces[pieces.length-1];
      const barMcs=(!sub && MC[voice] && MC[voice][bar]) ? MC[voice][bar] : null;
      let mcPtr=0;
      for(const p of pieces){ const len=lenStr(p.nd??p.d);
        if(p.pos%4===0 && out) out+=' ';
        if(barMcs && clefSt){
          while(mcPtr<barMcs.length && barMcs[mcPtr].pos<=p.pos+0.05){
            const ncf=barMcs[mcPtr++].clef;
            if(ncf && ncf!==clefSt.cur){ out+=`[K:clef=${ncf}] `; clefSt.cur=ncf; }
          }
        }
        const tok0=out.length;
        if(p.tupN) out+=`(${p.tup.p}:${p.tup.q}:${p.tupN}`;
        if(!p.rest && !p.tiedFrom && (p.notes||[]).some(n=>slurA.has(n.id))) out+='(';
        if(p.sym && show.chords && !sub) out+='"'+symName(p.sym)+'"';
        if(isRH && !sub && p===firstP && HEAD[bar]) out+=HEAD[bar]==='segno'?'!segno!':'!coda!';
        if(isRH && !sub && p===firstP && (arr.sections||[]).length){ const _sc=arr.sections.find(s=>s.bar0===bar); if(_sc && _sc.label) out+='"^['+escQ(_sc.label)+']"'; }
        if(isRH && !sub && p===lastP){ if(TAIL[bar]) out+=TAILTXT[TAIL[bar]]||''; if(REP[bar] && +REP[bar]>2) out+='"^×'+(+REP[bar])+'"'; }
        if(isRH && !sub){
          if(spanB.has(p)) out+=spanB.get(p)==='>'?'!diminuendo)!':'!crescendo)!';
          if(spanA.has(p)) out+=spanA.get(p)==='>'?'!diminuendo(!':'!crescendo(!';
        }
        if(!p.rest && !p.tiedFrom){ const ns=p.notes||[];
          if(!(isRH && !sub && (arr.hairpinSpans||[]).length)){
            for(const n of ns){ if(hpB.has(n.id)) out+=hpB.get(n.id)==='>'?'!diminuendo)!':'!crescendo)!'; }
            for(const n of ns){ if(hpA.has(n.id)) out+=hpA.get(n.id)==='>'?'!diminuendo(!':'!crescendo(!'; }
          }
          const orn=ns.map(n=>n.orn).find(Boolean); if(orn && ORN[orn]) out+=ORN[orn]; }
        const m=pieceMarks(p,bar,arr,sub?{...show,pedal:false}:show,isRH && !sub);
        if(m.pedUp) out+='"_*"'; if(m.pedDown) out+='"_Ped."';
        if(!sub && exprMap.has(p)){ for(const ex of exprMap.get(p)) if(ex.place==='above') out+='"^'+escQ(ex.text)+'"'; }
        if(m.dyn) out+='!'+m.dyn+'!';
        if(!sub && exprMap.has(p)){ for(const ex of exprMap.get(p)) if(ex.place!=='above') out+='"_'+escQ(ex.text)+'"'; }
        // 第二聲部嘅休止符隱形；但三連音入面嘅要顯示（abcjs 唔接受隱形休止符開頭嘅三連音）
        if(p.rest){ out+=(sub&&!p.tup?'x':'z')+len; if(map && !sub) map.push({s:base+tok0,e:base+out.length,piece:p,voice,bar}); continue; }
        if(m.accent) out+='!>!'; if(m.stacc) out+='.'; const cInf=!sub?celloInfoOf(p,bar,voice):{code:'',bow:''}; if(cInf.bow) out+=(cInf.bow==='down'?'!downbow!':'!upbow!'); if(cInf.code) out+='"^'+escQ(cInf.code)+'"'; else if(m.fingers) out+=m.fingers.map(f=>'!'+f+'!').join('');
        const ott=show.ottava && p.ott, sh=ott?(p.ott==='up'?-12:12):0;
        if(ott && p._os) out+=p.ott==='up'?'"^8va"':'"_8vb"';
        if(ott && p._oe && !p._os) out+=p.ott==='up'?'"^┐"':'"_┘"';
        const grList=!p.tiedFrom && (p.notes||[]).map(n=>n.grace).find(g=>g&&g.length);
        if(grList){ const ga={...acc};
          const gf=fingerModeOf(show)!=='off' && grList.map(g=>g.finger).find(Boolean);
          if(gf && !(m.fingers && m.fingers.length===1 && m.fingers[0]===gf)) out+='!'+gf+'!';
          out+='{'+(grList[0].slash!==false?'/':'')+grList.map(g=>noteStr(g.pitch+sh,ga,g.sp)).join('')+'}'; }
        const ns=p.pitches.map(x=>{ const nObj=!p.tiedFrom && (p.notes||[]).find(z=>z.pitch===x); return noteStr(x+sh,acc,spOf(p,x,PREF), !!(show.cautAcc!==false && nObj && nObj.cautAcc)); }); out+=(ns.length>1?'['+ns.join('')+']':ns[0])+len+(p.tie?'-':'');
        if(!p.tie && (p.notes||[]).some(n=>slurB.has(n.id))) out+=')';
        if(map) map.push({s:base+tok0,e:base+out.length,piece:p,voice,bar}); }
      return out; };
    // 每行開頭 / 結尾都要有 8va 記號（一段跨行嘅 8va 會喺下一行重新標）
    const lineMarks=(bars,ln)=>{ const ps=ln.flatMap(i=>bars[i]).filter(p=>p.ott);
      ps.forEach((p,k)=>{ const prev=ps[k-1], next=ps[k+1];
        p._os = p.ottS || !prev || !sameRun(prev,p,ln,bars); p._oe = p.ottE || !next || !sameRun(p,next,ln,bars); }); };
    const sameRun=(a,b,ln,bars)=>{ const seq=ln.flatMap(i=>bars[i]); const ia=seq.indexOf(a), ib=seq.indexOf(b);
      for(let k=ia+1;k<ib;k++){ const q=seq[k]; if(!q.rest && !q.ott) return false; } return !a.ottE; };
    const tcBars=Object.keys(TC).map(Number).filter(b=>b>0 && b<arr.totalBars);
    const hasExplicitLines=!!(o.lineCounts && Object.keys(o.lineCounts).length);
    const forcedBreaks=hasExplicitLines ? new Set(kcBars) : new Set([...kcBars, ...tcBars, ...clefChanges(arr)]);
    const lines=lineBreaks(arr, o.width||900, o.barsPerLine||0, o.lineCounts, forcedBreaks, o.hide); o.lines=lines;
    const esc=s=>String(s||'').replace(/[\r\n%]/g,' ');
    let abc=`X:1\nT:${esc(o.title||'未命名')}\n`;
    if(o.workSubtitle) abc+=`T:${esc(o.workSubtitle)}\n`;
    if(o.composer) abc+=`C:${esc(o.composer)}\n`;
    if(o.subtitle && show.level) abc+=`C:${esc(o.subtitle)}\n`;
    if(show.barnum==='all') abc+='%%barnumbers 1\n'; else if(show.barnum==='line') abc+='%%barnumbers 0\n';
    // 自己加嘅鼓（user）會用敲擊樂譜表（perc）顯示；自動編曲嘅鼓只係播放
    // o.hide：呢次唔印嘅譜行（例如匯出 PDF 淨係要大提琴：{'RH','LH'}；大提琴 + 鋼琴右手：{'LH'}）
    const HIDE=o.hide||new Set(), showRH=!HIDE.has('RH'), showLH=!HIDE.has('LH');
    const parts=(arr.parts||[]).filter(p=>!p.hidden && !HIDE.has('P'+arr.parts.indexOf(p))), vname=s=>String(s).replace(/["\r\n]/g,'');
    const pianoName=parts.length?' name="鋼琴" snm="琴"':'';
    const noPiano=(parts.length>0 && !arr.rh.length && !arr.lh.length && !arr.showPiano) || (!showRH && !showLH); // 全部樂器都獨立一行就唔使空白鋼琴譜
    const R2=!!arr.rh2Bars, L2=!!arr.lh2Bars;
    const meter=arr.meter?arr.meter.beats+'/'+arr.meter.beatType:arr.B+'/4';
    abc+=`M:${meter}\nL:1/16\nQ:${arr.swing?'"Swing" ':''}1/4=${arr.bpm}\n%%score ${parts.map((p,i)=>'(P'+i+')').join(' ')}${noPiano?'':showRH&&showLH?` {${R2?'(RH RH2)':'RH'} | ${L2?'(LH LH2)':'LH'}}`:showRH?` ${R2?'(RH RH2)':'RH'}`:` ${L2?'(LH LH2)':'LH'}`}\n`;
    parts.forEach((pt,i)=>{ abc+=`V:P${i} clef=${pt.drum?'perc':clefAt(arr,'P'+arr.parts.indexOf(pt),0)} name="${vname(pt.label)}" snm="${vname(pt.short||'')}"\n`; });
    const cR=clefAt(arr,'RH',0), cL=clefAt(arr,'LH',0);
    if(!noPiano) abc+=(showRH?`V:RH clef=${cR}${pianoName}${R2?' stem=up':''}\n${R2?`V:RH2 clef=${cR} stem=down\n`:''}`:'')+(showLH?`V:LH clef=${cL}${showRH?'':pianoName}${L2?' stem=up':''}\n${L2?`V:LH2 clef=${cL} stem=down\n`:''}`:'');
    abc+=`K:${keyName(arr.key)}\n`;
    // 鼓（GM 音高）→ 敲擊樂譜表位置：[音名, 係咪用 ✕ 符頭]
    const DRUM_POS={35:['F',0],36:['F',0],37:['c',1],38:['c',0],40:['c',0],39:['c',1],41:['A',0],43:['G',0],45:['d',0],47:['d',0],48:['e',0],50:['e',0],
      42:['g',1],44:['D',1],46:['g',1],49:['a',1],57:['a',1],52:['a',1],55:['a',1],51:['f',1],53:['f',1],59:['f',1],54:['g',1],56:['f',0]};
    const partBar=(pieces,bar,base,voice,pt)=>{ const acc={}; let out=''; const map=o.map;
      for(const p of pieces){ const len=lenStr(p.nd??p.d); if(p.pos%4===0 && out) out+=' '; const tok0=out.length;
        if(p.tupN) out+=`(${p.tup.p}:${p.tup.q}:${p.tupN}`;
        if(p.rest){ out+='z'+len; if(map && voice) map.push({s:base+tok0,e:base+out.length,piece:p,voice,bar}); continue; }
        if(!p.tiedFrom){ const ns=p.notes||[]; for(const n of ns) if(hpB.has(n.id)) out+=hpB.get(n.id)==='>'?'!diminuendo)!':'!crescendo)!';   // 其他樂器都畫漸強 / 漸弱
          for(const n of ns) if(hpA.has(n.id)) out+=hpA.get(n.id)==='>'?'!diminuendo(!':'!crescendo(!'; }
        if(!p.tiedFrom){ const ns=p.notes||[]; const orn=ns.map(n=>n.orn).find(Boolean); if(orn && ORN[orn]) out+=ORN[orn];
          if(ns.some(n=>n.accent)) out+='!>!'; if(p.only && ns.length && ns.every(n=>n.stacc)) out+='.'; const cInfP=celloInfoOf(p,bar,voice); if(cInfP.bow) out+=(cInfP.bow==='down'?'!downbow!':'!upbow!'); if(cInfP.code) out+='"^'+escQ(cInfP.code)+'"'; }
        let ns;
        if(pt && pt.drum){ const ds=p.pitches.map(m=>DRUM_POS[m]||['c',0]); if(ds.every(d=>d[1])) out+='!style=x!'; ns=[...new Set(ds.map(d=>d[0]))]; }
        else { const grList=!p.tiedFrom && (p.notes||[]).map(n=>n.grace).find(g=>g&&g.length);
          if(grList){ const ga={...acc}; out+='{'+(grList[0].slash!==false?'/':'')+grList.map(g=>noteStr(g.pitch,ga,g.sp)).join('')+'}'; }
          ns=p.pitches.map(x=>noteStr(x,acc,spOf(p,x,PREF))); }
        out+=(ns.length>1?'['+ns.join('')+']':ns[0])+len+(p.tie?'-':'');
        if(map && voice) map.push({s:base+tok0,e:base+out.length,piece:p,voice,bar}); }
      return out; };
    // 小節線：反覆開始 |:、反覆結束 :|、兩樣都有 :|:、雙縱線 ||、終止線 |]；第一 / 第二房子 [1 [2
    const RS=MK.rs||{}, VT=MK.volta||{}, BL=MK.bl||{}, NB=arr.totalBars;
    const vtag=b=>VT[b]?'['+String(VT[b]).replace(/[^0-9,.]/g,'')+' ':'';
    const mid=b=>{ const r=REP[b], st=RS[b+1]; return (r&&st?':|:':r?':|':st?'|:':BL[b]==='final'?'|]':BL[b]==='double'?'||':'|'); };
    const lineEnd=b=>REP[b]?':|':(b===NB-1||BL[b]==='final')?'|]':BL[b]==='double'?'||':'|';
    const lineStart=b=>RS[b]?'|: '+vtag(b):VT[b]?'|'+vtag(b):'';
    lines.forEach((ln,li)=>{
      const end=' '+lineEnd(ln[ln.length-1])+'\n';
      const sep=k=>{ const b=ln[k-1], t=mid(b); return ' '+(t==='|:'&&REP[b]?':|:':t)+(VT[ln[k]]?vtag(ln[k]):' '); };
      const timeTag=b=>(TC[b] && b>0)?`[M:${TC[b].beats}/${TC[b].beatType}] `:'';
      parts.forEach((pt,i)=>{ const vid='P'+arr.parts.indexOf(pt); abc+=(pt.drum?`[V:P${i}] `:vTag('P'+i,vid,ln[0]))+keyTag(ln[0],vid)+lineStart(ln[0]); ln.forEach((b,k)=>{ if(k) abc+=sep(k); setKey(b); abc+=timeTag(b)+partBar(pt.bars[b]||[], b, abc.length, vid, pt); }); abc+=end;
        if(!pt.drum) abc+=lyLines(ln.map(b=>pt.bars[b]||[])); });
      if(!noPiano) for(const [v,bars] of [['RH',arr.rhBars],['RH2',arr.rh2Bars],['LH',arr.lhBars],['LH2',arr.lh2Bars]]){
        if(!bars || (v[0]==='R'?!showRH:!showLH)) continue; const sub=v.endsWith('2'); const baseV=v.slice(0,2);
        lineMarks(bars,ln);
        const clefSt={cur:clefAt(arr,baseV,ln[0])};
        abc+=vTag(v,baseV,ln[0])+(sub?'':keyTag(ln[0],baseV))+lineStart(ln[0]);
        ln.forEach((i,k)=>{
          if(k) abc+=sep(k);
          setKey(i);
          if(TC[i] && i>0) abc+=timeTag(i);
          if(k && !sub){
            const barCf=clefAt(arr,baseV,i);
            if(barCf && barCf!==clefSt.cur){ abc+=`[K:clef=${barCf}] `; clefSt.cur=barCf; }
          }
          abc+=barStr(bars[i],i,v[0]==='R',abc.length,o.map,baseV,sub,clefSt);
        });
        abc+=end;
        if(!sub) abc+=lyLines(ln.map(i=>bars[i]||[]));
      }
    });
    return abc;
  }

  /* ---------- MusicXML 輸出 ---------- */
  function toMusicXML(arr, o={}){
    let f=arr.key.fifths; const PREF=accPref(arr);
    const swingXml=arr.swing?`<direction placement="above"><direction-type><words>Swing</words></direction-type><sound><swing><first>${Math.round(arr.swing*100)}</first><second>${100-Math.round(arr.swing*100)}</second><swing-type>eighth</swing-type></swing></sound></direction>`:'';
    const KC=o.keyChanges||{}, kcBars=Object.keys(KC).map(Number).filter(b=>b>0 && b<arr.totalBars).sort((a,b)=>a-b);
    const keyAt=b=>{ let k=arr.key; for(const x of kcBars){ if(x<=b) k={...arr.key, ...KC[x]}; else break; } return k; };
    // 每行幾多小節（自己設定過先寫）：<print new-system="yes"/>，MuseScore 會跟，下次匯入都會讀返
    const SYS=new Set((o.systems||[]).slice(1).map(l=>l[0]));
    const measHead=m=>{ f=keyAt(m).fifths; let x=SYS.has(m)?'<print new-system="yes"/>':''; if(KC[m] && m>0){ const k=keyAt(m); x+=`<attributes><key><fifths>${k.fifths}</fifths><mode>${k.mode||'major'}</mode></key></attributes>`; } return x; };
    // 歌詞：<lyric number="1"><syllabic>begin/middle/end/single</syllabic><text>…</text></lyric>
    const lyState={}; const lyricXml=(p,vk)=>{ if(p.rest || p.tiedFrom) return ''; let x=''; const nv=Math.max(0,...(p.notes||[]).map(n=>n.ly?n.ly.length:0));
      for(let v=0;v<nv;v++){ const n=(p.notes||[]).find(n=>n.ly && n.ly[v]); if(!n) continue; let t=String(n.ly[v]).trim(); const hy=t.endsWith('-'); if(hy) t=t.slice(0,-1); if(!t) continue;
        const k=vk+':'+v, prev=!!lyState[k]; lyState[k]=hy; x+=`<lyric number="${v+1}"><syllabic>${prev?(hy?'middle':'end'):(hy?'begin':'single')}</syllabic><text>${esc(t)}</text></lyric>`; }
      return x; };
    // 裝飾音 / 表情
    const ornXml=p=>{ const o2=(p.notes||[]).map(n=>n.orn).find(Boolean); if(!o2 || p.tiedFrom) return '';
      return ({fermata:'<fermata type="upright"/>', tenuto:'<articulations><tenuto/></articulations>', marcato:'<articulations><strong-accent type="up"/></articulations>', trill:'<ornaments><trill-mark/></ornaments>',
        mordent:'<ornaments><mordent/></ornaments>', turn:'<ornaments><turn/></ornaments>', arpeggio:'<arpeggiate/>'})[o2]||''; };
    // 反覆、房子、Segno / Coda / D.C. / D.S. / Fine
    const MK=o.marks||{}, RS=MK.rs||{}, RE=MK.re||{}, VT=MK.volta||{}, BL=MK.bl||{}, HD=MK.head||{}, TL=MK.tail||{}, NB=arr.totalBars;
    const voltaEnd=b=>{ let k=b; while(k+1<NB && !VT[k+1] && !RE[k]) k++; return k; };
    const voltaOf=m=>{ for(const b in VT){ if(+b<=m && voltaEnd(+b)>=m) return +b; } return null; };
    const TXT={fine:'Fine', tocoda:'To Coda', DC:'D.C.', DCalFine:'D.C. al Fine', DCalCoda:'D.C. al Coda', DS:'D.S.', DSalFine:'D.S. al Fine', DSalCoda:'D.S. al Coda'};
    const SND={fine:'fine="yes"', tocoda:'tocoda="coda"', DC:'dacapo="yes"', DCalFine:'dacapo="yes"', DCalCoda:'dacapo="yes"', DS:'dalsegno="segno"', DSalFine:'dalsegno="segno"', DSalCoda:'dalsegno="segno"'};
    const xmlLeft=(m,part)=>{ let x=''; const v=voltaOf(m);
      if(RS[m] || (v===m)){ x+=`<barline location="left">${RS[m]?'<bar-style>heavy-light</bar-style>':''}${v===m?`<ending number="${String(VT[m]).replace(/[^0-9,]/g,'').replace(/\./g,',')}" type="start"/>`:''}${RS[m]?'<repeat direction="forward"/>':''}</barline>`; }
      if(!part && HD[m]) x+=`<direction placement="above"><direction-type>${HD[m]==='segno'?'<segno/>':'<coda/>'}</direction-type><sound ${HD[m]==='segno'?'segno="segno"':'coda="coda"'}/></direction>`;
      if(!part && (arr.sections||[]).length){ const _sc=arr.sections.find(s=>s.bar0===m); if(_sc && _sc.label) x+=`<direction placement="above"><direction-type><rehearsal enclosure="rectangle">${esc(_sc.label)}</rehearsal></direction-type></direction>`; }
      return x; };
    const xmlRight=(m,part)=>{ let x=''; const v=voltaOf(m), ve=v!=null && voltaEnd(v)===m;
      if(!part && TL[m]) x+=`<direction placement="above"><direction-type><words>${TXT[TL[m]]}</words></direction-type><sound ${SND[TL[m]]}/></direction>`;
      const style=RE[m]?'light-heavy':(m===NB-1||BL[m]==='final')?'light-heavy':BL[m]==='double'?'light-light':null;
      if(style||ve) x+=`<barline location="right">${style?`<bar-style>${style}</bar-style>`:''}${ve?`<ending number="${String(VT[v]).replace(/[^0-9,]/g,'')}" type="${RE[m]?'stop':'discontinue'}"/>`:''}${RE[m]?`<repeat direction="backward"${+RE[m]>2?` times="${+RE[m]}"`:''}/>`:''}</barline>`;
      return x; };
    const TYPE={0.5:['32nd',0],1:['16th',0],1.5:['16th',1],2:['eighth',0],3:['eighth',1],4:['quarter',0],6:['quarter',1],8:['half',0],12:['half',1],16:['whole',0]};
    const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const harmony=c=>{ const r=c.rs||spell(c.root,f,PREF); let x=`<harmony><root><root-step>${r.step}</root-step>${r.alter?`<root-alter>${r.alter}</root-alter>`:''}</root><kind text="${esc(c.suf)}">${c.kind}</kind>`;
      if(c.bass!=null){ const b=c.bs||spell(c.bass,f); x+=`<bass><bass-step>${b.step}</bass-step>${b.alter?`<bass-alter>${b.alter}</bass-alter>`:''}</bass>`; } return x+'</harmony>'; };
    const show={...SHOW_DEFAULT,...(o.show||{})};
    const slurA=new Set((arr.slurs||[]).map(x=>x.a)), slurB=new Set((arr.slurs||[]).map(x=>x.b));
    const dir=(inner,staff,place)=>`<direction placement="${place}"><direction-type>${inner}</direction-type>${staff?`<staff>${staff}</staff>`:''}</direction>`;
    // 漸強 / 漸弱（wedge）：開始嗰粒音前面寫 crescendo / diminuendo，最後嗰粒音前面寫 stop
    const hpA=new Map((arr.hairpins||[]).map(x=>[x.a,x.t])), hpB=new Map((arr.hairpins||[]).map(x=>[x.b,x.t]));
    const spXmlA=new Map(), spXmlB=new Map();
    if((arr.hairpinSpans||[]).length && arr.rhBars){
      const allP=[]; arr.rhBars.forEach((ps,bi)=>{ const b0=barStart(arr,bi); for(const p of ps) allP.push({p, s:b0+p.pos}); });
      for(const sp of arr.hairpinSpans){
        const p0=allP.find(x=>x.s>=sp.s0-0.1 && x.s<sp.s1+0.1); if(!p0) continue;
        let p1=allP.filter(x=>x.s>=p0.s && x.s<sp.s1-0.05).pop();
        if(!p1 || p1.p===p0.p){ const idx=allP.indexOf(p0); if(idx>=0 && idx+1<allP.length && allP[idx+1].s<=sp.s1+0.1) p1=allP[idx+1]; }
        if(p1){ spXmlA.set(p0.p, sp.t); spXmlB.set(p1.p, sp.t); }
      }
    }
    const wedge=(p,staff)=>{ let w='';
      if(staff===1 && (arr.hairpinSpans||[]).length){
        if(spXmlB.has(p)) w+=dir('<wedge type="stop"/>',1,'below');
        if(spXmlA.has(p)) w+=dir(`<wedge type="${spXmlA.get(p)==='>'?'diminuendo':'crescendo'}"/>`,1,'below');
        return w;
      }
      if(p.rest || p.tiedFrom) return ''; const ns=p.notes||[];
      if(ns.some(n=>hpB.has(n.id))) w+=dir('<wedge type="stop"/>',staff,'below');
      const a=ns.find(n=>hpA.has(n.id)); if(a) w+=dir(`<wedge type="${hpA.get(a.id)==='>'?'diminuendo':'crescendo'}"/>`,staff,'below'); return w; };
    // v54 表情與速度文字無損匯出
    const exprXmlMap=new Map();
    if((arr.exprs||[]).length){
      for(const [stfNum, barsList] of [[1, arr.rhBars], [2, arr.lhBars]]){
        if(!barsList) continue;
        const allP=[]; barsList.forEach((ps,bi)=>{ const b0=barStart(arr,bi); for(const p of ps) allP.push({p, s:b0+p.pos}); });
        for(const ex of arr.exprs){
          if((ex.staff||1)!==stfNum || !ex.text) continue;
          const hit=allP.find(x=>Math.abs(x.s-ex.s)<0.5) || allP.find(x=>x.s>=ex.s-0.1) || allP[allP.length-1];
          if(hit){ if(!exprXmlMap.has(hit.p)) exprXmlMap.set(hit.p,[]); exprXmlMap.get(hit.p).push(ex); }
        }
      }
    }
    // divisions = 24（一粒四分音符 = 24），三連音同三十二分音符先可以用整數表示；1 格十六分音符 = 6
    const DV=n=>Math.round(n*6);
    const tm=p=>p.tup&&p.tup.p>1?`<time-modification><actual-notes>${p.tup.p}</actual-notes><normal-notes>${p.tup.q}</normal-notes></time-modification>`:'';
    const tupN=p=>p.tup&&p.tup.p>1?(p.tupN?'<tuplet type="start" bracket="yes"/>':'')+(p.tupEnd?'<tuplet type="stop"/>':''):'';
    const piece=(p,voice,staff,bar,sub)=>{
      const [type,dot]=TYPE[p.nd??p.d]||['16th',0]; const mk=sub?{}:pieceMarks(p,bar,arr,show,staff===1); let pre=sub?'':wedge(p,staff);
      if(!sub && exprXmlMap.has(p)){ for(const ex of exprXmlMap.get(p)) if(ex.place==='above') pre+=dir(`<words font-style="italic">${esc(ex.text)}</words>`,staff,'above'); }
      if(mk.dyn) pre+=dir(`<dynamics><${mk.dyn}/></dynamics>`,staff,'below');
      if(!sub && exprXmlMap.has(p)){ for(const ex of exprXmlMap.get(p)) if(ex.place!=='above') pre+=dir(`<words font-style="italic">${esc(ex.text)}</words>`,staff,'below'); }
      if(mk.pedUp) pre+=dir('<pedal type="stop" line="no"/>',staff,'below');
      if(mk.pedDown) pre+=dir('<pedal type="start" line="no"/>',staff,'below');
      // 8va：音高照寫實際音高，octave-shift 話俾樂譜軟件知要顯示低一個八度（8vb 相反）
      const ott=show.ottava && p.ott && !p.rest; let post='';
      if(ott && p.ottS) pre+=dir(`<octave-shift type="${p.ott==='up'?'down':'up'}" size="8"/>`,staff,p.ott==='up'?'above':'below');
      if(ott && p.ottE) post=dir('<octave-shift type="stop" size="8"/>',staff,p.ott==='up'?'above':'below');
      const hide=sub?' print-object="no"':'';
      if(p.rest){ if(p.pos===0 && p.d===barLen(arr,bar)) return pre+`<note${hide}><rest measure="yes"/><duration>${DV(p.d)}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`;
        const tn=tupN(p); return pre+`<note${hide}><rest/><duration>${DV(p.d)}</duration><voice>${voice}</voice><type>${type}</type>${dot?'<dot/>':''}${tm(p)}<staff>${staff}</staff>${tn?`<notations>${tn}</notations>`:''}</note>`; }
      const grList=!p.tiedFrom && (p.notes||[]).map(n=>n.grace).find(g=>g&&g.length);
      const grXml=grList?grList.map(g=>{ const gs=spellPitch(g.pitch,f,PREF,g.sp); const gnt=g.finger?`<notations><technical><fingering>${g.finger}</fingering></technical></notations>`:''; return `<note><grace${g.slash!==false?' slash="yes"':''}/><pitch><step>${gs.step}</step>${gs.alter?`<alter>${gs.alter}</alter>`:''}<octave>${gs.octave}</octave></pitch><voice>${voice}</voice><type>eighth</type><staff>${staff}</staff>${gnt}</note>`; }).join(''):'';
      return pre+grXml+p.pitches.map((m,i)=>{ const sp=spellPitch(m,f,PREF,spOf(p,m,PREF));
        const ties=(p.tiedFrom?'<tie type="stop"/>':'')+(p.tie?'<tie type="start"/>':'');
        let nt=(p.tiedFrom?'<tied type="stop"/>':'')+(p.tie?'<tied type="start"/>':'');
        if(i===0 && (mk.accent||mk.stacc)) nt+=`<articulations>${mk.accent?'<accent/>':''}${mk.stacc?'<staccato/>':''}</articulations>`;
        if(i===0 && !p.tiedFrom && (p.notes||[]).some(n=>slurA.has(n.id))) nt+='<slur type="start" number="1"/>';
        if(i===0 && !p.tie && (p.notes||[]).some(n=>slurB.has(n.id))) nt+='<slur type="stop" number="1"/>';
        const fn=(p.notes||[]).find(x=>x.pitch===m); const expFg=(mk.fingerMap && mk.fingerMap.get(m)) || (fingerModeOf(show)==='off' && fn && (fn.fingerSrc==='orig'||fn.fingerSrc==='user') ? fn.finger : null); if(expFg) nt+=`<technical><fingering>${expFg}</fingering></technical>`;
        if(i===0) nt+=tupN(p)+ornXml(p);
        const lyr=i===0?lyricXml(p, staff+':'+voice):'';
        const accXml=(!p.tiedFrom && fn && fn.cautAcc)?`<accidental>${sp.alter===1?'sharp':sp.alter===-1?'flat':'natural'}</accidental>`:'';
        return `<note>${i?'<chord/>':''}<pitch><step>${sp.step}</step>${sp.alter?`<alter>${sp.alter}</alter>`:''}<octave>${sp.octave}</octave></pitch><duration>${DV(p.d)}</duration>${ties}<voice>${voice}</voice><type>${type}</type>${dot?'<dot/>':''}${accXml}${tm(p)}${sub!=null?`<stem>${sub?'down':'up'}</stem>`:''}<staff>${staff}</staff>${nt?`<notations>${nt}</notations>`:''}${lyr}</note>`;
      }).join('')+post;
    };
    const clefXml=(c,num)=>`<clef${num?` number="${num}"`:''}>${c==='bass'?'<sign>F</sign><line>4</line>':c==='alto'?'<sign>C</sign><line>3</line>':c==='tenor'?'<sign>C</sign><line>4</line>':c==='perc'?'<sign>percussion</sign>':'<sign>G</sign><line>2</line>'+(c==='treble-8'?'<clef-octave-change>-1</clef-octave-change>':'')}</clef>`;
    const clefCh=(v,m,num)=>m>0 && ((arr.clefs||{})[v]||{})[m]!=null && clefAt(arr,v,m)!==clefAt(arr,v,m-1) ? clefXml(clefAt(arr,v,m),num) : '';
    const TCX=arr.timeChanges||{}, MCX=arr.midClefs||{};
    const timeEl=m=>{ if(m>0 && TCX[m]) return `<time><beats>${TCX[m].beats}</beats><beat-type>${TCX[m].beatType}</beat-type></time>`; return arr.meter?`<time><beats>${arr.meter.beats}</beats><beat-type>${arr.meter.beatType}</beat-type></time>`:`<time><beats>${arr.B}</beats><beat-type>4</beat-type></time>`; };
    const parts=(arr.parts||[]);   // 包含爵士鼓在內嘅所有分部都寫入 MusicXML（MuseScore 同本網頁開到完整總譜）
    const DRUM_XML={35:['F',4,'','Acoustic Bass Drum'],36:['F',4,'','Bass Drum'],37:['C',5,'x','Side Stick'],38:['C',5,'','Acoustic Snare'],40:['C',5,'','Electric Snare'],
      41:['A',4,'','Low Floor Tom'],42:['G',5,'x','Closed Hi-Hat'],43:['G',4,'','High Floor Tom'],44:['D',4,'x','Pedal Hi-Hat'],45:['D',5,'','Low Tom'],
      46:['G',5,'x','Open Hi-Hat'],47:['D',5,'','Low-Mid Tom'],48:['E',5,'','Hi-Mid Tom'],49:['A',5,'x','Crash Cymbal'],50:['E',5,'','High Tom'],
      51:['F',5,'x','Ride Cymbal'],57:['A',5,'x','Crash Cymbal 2']};
    const noPianoX=parts.length>0 && !arr.rh.length && !arr.lh.length && !arr.showPiano;   // 冇鋼琴（例如只有大提琴 / 多樂器分部）就唔寫空白鋼琴譜
    // 音量：MusicXML 標準 <volume>（0–100，MuseScore 讀得）：最大聲嗰種 = 100，其他按 dB 比例
    const pDb=arr.pianoVol??0, maxDb=Math.max(noPianoX?-99:pDb, ...parts.map(p=>p.vol??-6)), volPct=db=>Math.max(0,Math.min(100,Math.round(100*Math.pow(10,(db-maxDb)/20))));
    // 呢個 app 自己嘅設定（Swing、音量、♯/♭、播邊啲、PDF 印邊啲…）：寫喺 <miscellaneous>，其他軟件會略過，匯返入嚟就全部還原
    const ME={app:'music-editor', v:1, swing:arr.swing||0, pianoVol:pDb, accPref:arr.accPref||'auto', parts:parts.map((p,i)=>({id:'X'+i, label:p.label, inst:p.inst||null, drum:!!p.drum, vol:p.vol??-6, hidden:!!p.hidden})), ...(o.appSettings||{})};
    let xCh=2;
    const plist=parts.map((pt,i)=>{
      if(pt.drum){
        const used=[...new Set((pt.notes||[]).map(n=>n.pitch))].sort((a,b)=>a-b); if(!used.length) used.push(36,38,42);
        const si=used.map(m=>`<score-instrument id="X${i}-I${m}"><instrument-name>${esc((DRUM_XML[m]||['C',5,'','Drum'])[3])}</instrument-name></score-instrument>`).join('');
        const mi=used.map(m=>`<midi-instrument id="X${i}-I${m}"><midi-channel>10</midi-channel><midi-program>1</midi-program><midi-unpitched>${m+1}</midi-unpitched><volume>${volPct(pt.vol??-6)}</volume></midi-instrument>`).join('');
        return `<score-part id="X${i}"><part-name>${esc(pt.label)}</part-name>${si}${mi}</score-part>`;
      }
      if(xCh===10) xCh=11; const ch=Math.min(16,xCh++);
      return `<score-part id="X${i}"><part-name>${esc(pt.label)}</part-name><score-instrument id="X${i}-I1"><instrument-name>${esc(pt.label)}</instrument-name></score-instrument><midi-instrument id="X${i}-I1"><midi-channel>${ch}</midi-channel><midi-program>${(pt.program||0)+1}</midi-program><volume>${volPct(pt.vol??-6)}</volume></midi-instrument></score-part>`;
    }).join('');
    const movXml=o.workSubtitle?`<movement-title>${esc(o.workSubtitle)}</movement-title>`:'';
    const compXml=o.composer?`<creator type="composer">${esc(o.composer)}</creator>`:'';
    let x=`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n<score-partwise version="3.1"><work><work-title>${esc(o.title||'未命名')}</work-title></work>${movXml}<identification>${compXml}<encoding><software>Music Editor v54</software></encoding><miscellaneous><miscellaneous-field name="music-editor-settings">${esc(JSON.stringify(ME))}</miscellaneous-field></miscellaneous></identification><part-list>${plist}${noPianoX?'':'<score-part id="P1"><part-name>Piano</part-name><score-instrument id="P1-I1"><instrument-name>Acoustic Grand Piano</instrument-name></score-instrument><midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>1</midi-program><volume>'+volPct(pDb)+'</volume></midi-instrument></score-part>'}</part-list>\n`;
    const plain=(p,staff,isDrum)=>{ const [type,dot]=TYPE[p.nd??p.d]||['16th',0]; const tn=tupN(p);
      if(p.rest) return p.pos===0 && p.d===barLen(arr,p.bar) ? `<note><rest measure="yes"/><duration>${DV(p.d)}</duration><voice>1</voice></note>` : `<note><rest/><duration>${DV(p.d)}</duration><voice>1</voice><type>${type}</type>${dot?'<dot/>':''}${tm(p)}${tn?`<notations>${tn}</notations>`:''}</note>`;
      const wpre=wedge(p,0); const ns0=p.notes||[], st0=!p.tiedFrom && p.only && ns0.length && ns0.every(n=>n.stacc), ac0=!p.tiedFrom && ns0.some(n=>n.accent);
      const artX=(st0||ac0)?`<articulations>${ac0?'<accent/>':''}${st0?'<staccato/>':''}</articulations>`:'';
      if(isDrum){
        return wpre+p.pitches.map((m,i)=>{ const dm=DRUM_XML[m]||['C',5,'','Drum']; const nt=(i?'':tn+artX);
          return `<note>${i?'<chord/>':''}<unpitched><display-step>${dm[0]}</display-step><display-octave>${dm[1]}</display-octave></unpitched><duration>${DV(p.d)}</duration><instrument id="${staff}-I${m}"/><voice>1</voice><type>${type}</type>${dot?'<dot/>':''}${tm(p)}${dm[2]?`<notehead>${dm[2]}</notehead>`:''}${nt?`<notations>${nt}</notations>`:''}</note>`; }).join('');
      }
      const grList=!p.tiedFrom && (p.notes||[]).map(n=>n.grace).find(g=>g&&g.length);
      const grXml=grList?grList.map(g=>{ const gs=spellPitch(g.pitch,f,PREF,g.sp); return `<note><grace${g.slash!==false?' slash="yes"':''}/><pitch><step>${gs.step}</step>${gs.alter?`<alter>${gs.alter}</alter>`:''}<octave>${gs.octave}</octave></pitch><voice>1</voice><type>eighth</type></note>`; }).join(''):'';
      return wpre+grXml+p.pitches.map((m,i)=>{ const sp=spellPitch(m,f,PREF,spOf(p,m,PREF)); const ties=(p.tiedFrom?'<tie type="stop"/>':'')+(p.tie?'<tie type="start"/>':''); const nt=(p.tiedFrom?'<tied type="stop"/>':'')+(p.tie?'<tied type="start"/>':'')+(i?'':tn+ornXml(p)+artX);
        return `<note>${i?'<chord/>':''}<pitch><step>${sp.step}</step>${sp.alter?`<alter>${sp.alter}</alter>`:''}<octave>${sp.octave}</octave></pitch><duration>${DV(p.d)}</duration>${ties}<voice>1</voice><type>${type}</type>${dot?'<dot/>':''}${tm(p)}${nt?`<notations>${nt}</notations>`:''}${i?'':lyricXml(p,'part'+staff)}</note>`; }).join(''); };
    parts.forEach((pt,i)=>{
      x+=`<part id="X${i}">\n`;
      for(let m=0;m<arr.totalBars;m++){
        x+=`<measure number="${m+1}">`+(pt.drum?'':measHead(m));
        const pv='P'+arr.parts.indexOf(pt);
        if(m===0) x+=`<attributes><divisions>24</divisions><key><fifths>${pt.drum?0:f}</fifths><mode>${pt.drum?'major':arr.key.mode}</mode></key>${timeEl(0)}${clefXml(pt.drum?'perc':clefAt(arr,pv,0))}</attributes>`;
        else { const tmX=TCX[m]?timeEl(m):''; const cc=!pt.drum?clefCh(pv,m):''; if(tmX||cc) x+=`<attributes>${tmX}${cc}</attributes>`; }
        if(m===0 && i===0 && noPianoX) x+=`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${arr.bpm}</per-minute></metronome></direction-type><sound tempo="${arr.bpm}"/></direction>`+swingXml;
        x+=xmlLeft(m,true);
        for(const p of (pt.bars[m]||[])) x+=plain(p, 'X'+i, !!pt.drum);
        x+=xmlRight(m,true);
        x+='</measure>\n';
      }
      x+='</part>\n';
    });
    if(noPianoX) return x+'</score-partwise>\n';
    x+='<part id="P1">\n';
    for(let m=0;m<arr.totalBars;m++){
      x+=`<measure number="${m+1}">`+measHead(m);
      if(m===0) x+=`<attributes><divisions>24</divisions><key><fifths>${f}</fifths><mode>${arr.key.mode}</mode></key>${timeEl(0)}<staves>2</staves>${clefXml(clefAt(arr,'RH',0),1)}${clefXml(clefAt(arr,'LH',0),2)}</attributes><direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${arr.bpm}</per-minute></metronome></direction-type><sound tempo="${arr.bpm}"/></direction>`+swingXml;
      { const tmX=(m>0 && TCX[m])?timeEl(m):''; const cc=clefCh('RH',m,1)+clefCh('LH',m,2); if(tmX||cc) x+=`<attributes>${tmX}${cc}</attributes>`; }
      const R2=arr.rh2Bars, L2=arr.lh2Bars, back=`<backup><duration>${DV(barLen(arr,m))}</duration></backup>`;
      x+=xmlLeft(m);
      const rhMcs=(MCX.RH && MCX.RH[m])||[]; let rhMcI=0;
      for(const p of arr.rhBars[m]){ while(rhMcI<rhMcs.length && rhMcs[rhMcI].pos<=p.pos+0.05){ x+=`<attributes>${clefXml(rhMcs[rhMcI++].clef,1)}</attributes>`; } if(p.sym && show.chords) x+=harmony(p.sym); x+=piece(p,1,1,m,R2?false:undefined); }
      if(R2){ x+=back; for(const p of R2[m]) x+=piece(p,2,1,m,true); }
      x+=back;
      const lhMcs=(MCX.LH && MCX.LH[m])||[]; let lhMcI=0;
      for(const p of arr.lhBars[m]){ while(lhMcI<lhMcs.length && lhMcs[lhMcI].pos<=p.pos+0.05){ x+=`<attributes>${clefXml(lhMcs[lhMcI++].clef,2)}</attributes>`; } x+=piece(p,5,2,m,L2?false:undefined); }
      if(L2){ x+=back; for(const p of L2[m]) x+=piece(p,6,2,m,true); }
      x+=xmlRight(m);
      x+='</measure>\n';
    }
    return x+'</part></score-partwise>\n';
  }

  /* ---------- 示範曲：歡樂頌（貝多芬，公有領域），加入人性化嘅節奏誤差 ---------- */
  function demoNotes(){
    const mel=[ // [音高, 拍數]
      [76,1],[76,1],[77,1],[79,1],[79,1],[77,1],[76,1],[74,1],[72,1],[72,1],[74,1],[76,1],[76,1.5],[74,.5],[74,2],
      [76,1],[76,1],[77,1],[79,1],[79,1],[77,1],[76,1],[74,1],[72,1],[72,1],[74,1],[76,1],[74,1.5],[72,.5],[72,2],
      [74,1],[74,1],[76,1],[72,1],[74,1],[76,.5],[77,.5],[76,1],[72,1],[74,1],[76,.5],[77,.5],[76,1],[74,1],[72,1],[74,1],[67,2],
      [76,1],[76,1],[77,1],[79,1],[79,1],[77,1],[76,1],[74,1],[72,1],[72,1],[74,1],[76,1],[74,1.5],[72,.5],[72,2]];
    const ch=['C','G','C','G','C','G','C','G C','G','C','G','C G','C','G','C','G C'];
    const ROOT={C:36,G:43};
    const tOf=b=>0.6+b*0.62+0.04*Math.sin(b/3.1);
    let seed=7; const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647-0.5; };
    const notes=[]; let b=0;
    for(const [p,d] of mel){ const s=tOf(b)+rnd()*0.03; notes.push({pitch:p,start:s,end:tOf(b+d)-0.03+rnd()*0.03,velocity:Math.round(88+rnd()*16)}); b+=d; }
    ch.forEach((c,bar)=>{ const parts=c.split(' ');
      parts.forEach((name,k)=>{ const r=ROOT[name]; const pat=[r,r+7,r+12,r+7,r,r+7,r+12,r+7]; const n=parts.length===1?8:4;
        for(let i=0;i<n;i++){ const bb=bar*4+k*2+i*0.5; const s=tOf(bb)+rnd()*0.025; notes.push({pitch:pat[i],start:s,end:tOf(bb+0.5)+0.05,velocity:Math.round(58+rnd()*14)}); } }); });
    return notes.sort((a,b)=>a.start-b.start);
  }

  return {barStart, barLen, barOfStep, totalStepsOf, detectKeyChanges, playOrder, unroll, hasFlow, lineBreaks, LEVELS, SHOW_DEFAULT, analyze, linearAnalysis, arrange, arrangePart, layoutBars, rebar, detectChords, nextId:()=>++NOTE_ID, spell, chordRootSpell, spellRel, mergeFragments, assignFingers, fingerCheck, balanceHands, toABC, toMusicXML, clefAt, detectKey, spellPitch, noteLabel, pcName, keyName, MAJOR_NAMES, MINOR_NAMES, demoNotes};
})();
if(typeof module!=='undefined') module.exports=Core;
/* ==CORE END== */
