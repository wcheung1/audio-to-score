/* Music Editor v71 哼歌轉旋律引擎（YIN 音高追蹤、穩態核心取音、0.30秒起音滑音吸收與成段八度修正） */
/* ==HUM START== */
/* 哼歌 / 唱歌 → 旋律：音高追蹤（YIN）、分音符、穩態核心定音、校音、貼音階、對齊拍子。純運算，唔掂 DOM，可以喺 Node 測試。 */
const Hum = (() => {
  const HOP_S = 0.01, WIN_S = 0.04, FMIN = 60, FMAX = 1100;
  const median = a => { if(!a.length) return NaN; const s=[...a].sort((x,y)=>x-y); const m=s.length>>1; return s.length%2?s[m]:(s[m-1]+s[m])/2; };
  const toMidi = f => 69 + 12*Math.log2(f/440);

  /* ---------- 降採樣：整數倍抽樣 + 低通濾波（大約去到 16 kHz） ---------- */
  function lowpass(M){ const N=M===1?1:8*M+1, fc=0.45/M, h=new Float32Array(N); let s=0;
    for(let n=0;n<N;n++){ const x=n-(N-1)/2; const sinc=x===0?2*fc:Math.sin(2*Math.PI*fc*x)/(Math.PI*x); const w=0.54-0.46*Math.cos(2*Math.PI*n/(N-1||1)); h[n]=sinc*w; s+=h[n]; }
    for(let n=0;n<N;n++) h[n]/=s; return h; }
  function makeDecimator(sr){
    const M=Math.max(1,Math.round(sr/16000)), h=lowpass(M), N=h.length; let buf=new Float32Array(0), pos=0; // pos = 下一個輸出對應嘅輸入位置（相對 buf）
    return { M, sr:sr/M,
      push(x){ // 回傳新嘅降採樣樣本
        const nb=new Float32Array(buf.length+x.length); nb.set(buf); nb.set(x,buf.length); buf=nb;
        const out=[]; while(pos+N<=buf.length){ let acc=0; for(let k=0;k<N;k++) acc+=buf[pos+k]*h[k]; out.push(acc); pos+=M; }
        const drop=Math.max(0,pos-N); if(drop>4096){ buf=buf.slice(drop); pos-=drop; }
        return Float32Array.from(out); } };
  }
  function decimate(x, sr){ const d=makeDecimator(sr); return {y:d.push(x), sr:d.sr}; }

  /* ---------- YIN（de Cheveigné & Kawahara 2002）---------- */
  function makeYin(sr, fMaxOpt){
    const fMax=fMaxOpt||FMAX;
    const W=Math.round(WIN_S*sr), tMin=Math.max(2,Math.floor(sr/fMax)), tMax=Math.ceil(sr/FMIN), need=W+tMax+2;
    const d=new Float32Array(tMax+2);
    function frame(x, off){
      let e=0; for(let j=0;j<W;j++){ const v=x[off+j]; e+=v*v; } const rms=Math.sqrt(e/W);
      if(rms<1e-4) return {f0:0, ap:1, rms};
      for(let t=1;t<=tMax+1;t++){ let s=0; for(let j=0;j<W;j++){ const v=x[off+j]-x[off+j+t]; s+=v*v; } d[t]=s; }
      // 累積平均正規化差異函數
      let run=0; const c=new Float32Array(tMax+2); c[0]=1;
      for(let t=1;t<=tMax+1;t++){ run+=d[t]; c[t]=run>0?d[t]*t/run:1; }
      let tau=-1; for(let t=tMin;t<=tMax;t++){ if(c[t]<0.15){ while(t+1<=tMax && c[t+1]<c[t]) t++; tau=t; break; } }
      if(tau<0){ let b=tMin; for(let t=tMin;t<=tMax;t++) if(c[t]<c[b]) b=t; tau=b; }
      // 拋物線插值
      let tf=tau; if(tau>1 && tau<=tMax){ const a=c[tau-1], b=c[tau], g=c[tau+1]; const den=a-2*b+g; if(den>0) tf=tau+0.5*(a-g)/den; }
      return {f0:sr/tf, ap:c[tau], rms};
    }
    return {W, need, frame, hop:Math.round(HOP_S*sr), sr};
  }
  /* 整段分析：回傳每 10ms 一格嘅 {t, midi(冇聲 = NaN), ap, rms} */
  function track(samples, sr, onProgress, opts={}){
    const isInst=!!opts.instrument;
    const fMax=isInst?2200:FMAX;
    const {y, sr:sr2}=decimate(samples, sr); const Y=makeYin(sr2, fMax); const out=[];
    const n=Math.max(0,Math.floor((y.length-Y.need)/Y.hop)+1);
    for(let i=0;i<n;i++){ const off=i*Y.hop; const r=Y.frame(y,off);
      out.push({t:(off+Y.W/2)/sr2, f0:r.f0, ap:r.ap, rms:r.rms});
      if(onProgress && i%500===0) onProgress(i/n); }
    return finishTrack(out, opts);
  }
  /* 即時（錄音／測試咪時）：v89 加入自動底噪追蹤 ＋ 支援鋼琴／樂器單音寬頻模式 */
  function liveTracker(sr, opts={}){
    const isInst=!!opts.instrument;
    const fMax=isInst?2200:FMAX;
    const apMax=isInst?0.36:0.30;
    const D=makeDecimator(sr); let Y=null, y=new Float32Array(0), base=0, next=0; const frames=[];
    let noiseRms=0.0006, seen=0;
    return { frames, get noiseRms(){ return noiseRms; },
      push(x){ const z=D.push(x); if(!Y) Y=makeYin(D.sr, fMax);
        const ny=new Float32Array(y.length+z.length); ny.set(y); ny.set(z,y.length); y=ny;
        const added=[];
        while(next-base+Y.need<=y.length){ const r=Y.frame(y,next-base); const f={t:(next+Y.W/2)/D.sr, f0:r.f0, ap:r.ap, rms:r.rms};
          seen++;
          if(seen<=25){ noiseRms = seen===1 ? Math.min(0.015, r.rms) : (noiseRms*0.82 + Math.min(0.015, r.rms)*0.18); }
          else if(r.rms < noiseRms){ noiseRms = noiseRms*0.88 + r.rms*0.12; }
          else if(r.rms < noiseRms*1.45 && r.ap > 0.35){ noiseRms = noiseRms*0.992 + r.rms*0.008; }
          const rmsThr = Math.max(noiseRms*(isInst?1.95:2.25), 0.00045);
          f.midi = (r.ap<apMax && r.rms>rmsThr && r.f0>FMIN && r.f0<fMax) ? toMidi(r.f0) : NaN;
          frames.push(f); added.push(f); next+=Y.hop; }
        const drop=next-base-1; if(drop>8192){ y=y.slice(drop); base+=drop; }
        return added; } };
  }
  // 判斷有冇聲：週期性（ap 細）＋ 夠大聲（v89 自動底噪門檻，正常音量數碼鋼琴亦清晰收錄）
  function finishTrack(fr, opts={}){
    const isInst=!!opts.instrument;
    const fMax=isInst?2200:FMAX;
    const apMax=isInst?0.44:0.40;
    const rs=fr.map(f=>f.rms).sort((a,b)=>a-b); const noise=rs[Math.floor(rs.length*0.1)]||0, loud=rs[Math.floor(rs.length*0.95)]||0;
    const thr=Math.max(noise*(isInst?2.1:2.6), loud*(isInst?0.038:0.052), 0.00045);
    for(const f of fr) f.midi=(f.ap<apMax && f.rms>thr && f.f0>FMIN && f.f0<fMax)?toMidi(f.f0):NaN;
    // 八度錯誤修正 1：單格跳八度
    for(let i=2;i<fr.length-2;i++){ const m=fr[i].midi; if(isNaN(m)) continue; const nb=[fr[i-2],fr[i-1],fr[i+1],fr[i+2]].map(f=>f.midi).filter(v=>!isNaN(v)); if(nb.length<3) continue;
      const md=median(nb); if(Math.abs(m-md-12)<1.4) fr[i].midi=m-12; else if(Math.abs(m-md+12)<1.4) fr[i].midi=m+12; }
    // 八度錯誤修正 2（v71）：短連續段（≤ 0.40 秒）因閉嘴輕哼泛音整段跳高／低八度 → 貼回相鄰段音域（鋼琴樂器模式保留真實跨八度跳躍）
    const allValid=fr.map(f=>f.midi).filter(v=>!isNaN(v));
    const globalMed=allValid.length>=15 ? median(allValid) : NaN;
    if(!isInst && !isNaN(globalMed)){
      let i=0;
      while(i<fr.length){
        if(isNaN(fr[i].midi)){ i++; continue; }
        let j=i; while(j<fr.length && !isNaN(fr[j].midi)) j++;
        if(j-i<=40){
          const runMed=median(fr.slice(i,j).map(f=>f.midi));
          const ctx=[];
          for(let k=Math.max(0,i-45);k<i;k++) if(!isNaN(fr[k].midi)) ctx.push(fr[k].midi);
          for(let k=j;k<Math.min(fr.length,j+45);k++) if(!isNaN(fr[k].midi)) ctx.push(fr[k].midi);
          const refMed=ctx.length>=8 ? median(ctx) : globalMed;
          if(Math.abs(runMed-refMed-12)<2.2 && Math.abs(runMed-globalMed)>8.5){
            for(let k=i;k<j;k++) fr[k].midi-=12;
          } else if(Math.abs(runMed-refMed+12)<2.2 && Math.abs(runMed-globalMed)>8.5){
            for(let k=i;k<j;k++) fr[k].midi+=12;
          }
        }
        i=j;
      }
    }
    // 5 格中位數平滑
    const sm=fr.map((f,i)=>{ if(isNaN(f.midi)) return NaN; const w=[]; for(let k=-2;k<=2;k++){ const g=fr[i+k]; if(g && !isNaN(g.midi)) w.push(g.midi); } return median(w); });
    fr.forEach((f,i)=>f.ms=sm[i]);
    // 「孤島」：一段 ≤ 6 格嘅音高同前後差好遠，而前後又係同一個音（例如節拍器嘀一聲、咳一聲）→ 當佢冇發生過
    for(let i=1;i<fr.length;i++){
      if(isNaN(fr[i].ms) || isNaN(fr[i-1].ms) || Math.abs(fr[i].ms-fr[i-1].ms)<2) continue;
      let j=i; while(j<fr.length && !isNaN(fr[j].ms) && Math.abs(fr[j].ms-fr[i-1].ms)>=2 && j-i<=6) j++;
      if(j<fr.length && j-i<=6 && !isNaN(fr[j].ms) && Math.abs(fr[j].ms-fr[i-1].ms)<1){
        for(let k=i;k<j;k++){ fr[k].ms=fr[i-1].ms+(fr[j].ms-fr[i-1].ms)*(k-i+1)/(j-i+1); fr[k].island=true; } i=j; }
    }
    return {frames:fr, thr, hop:HOP_S};
  }

  // [a,b) 入面最長一段全部喺 tol 半音範圍內嘅穩態格（一樣長就揀後面嗰段 = 唱正拉穩咗嗰段）
  function stableRun(fr, a, b, tol=0.5){
    let best={n:0, a:a, b:a, p:NaN}, i=a;
    for(let j=a;j<b;j++){
      while(i<j){
        let mn=Infinity, mx=-Infinity;
        for(let q=i;q<=j;q++){ const m=fr[q].ms; if(m<mn) mn=m; if(m>mx) mx=m; }
        if(mx-mn<=tol) break;
        i++;
      }
      const n=j-i+1;
      if(n>=best.n){ best={n, a:i, b:j+1, p:NaN}; }
    }
    if(best.n) best.p=median(fr.slice(best.a,best.b).map(f=>f.ms));
    return best;
  }

  // v71/v89 穩態核心取音：人聲自動略過頭 80–150ms 起音滑音；鋼琴／樂器模式只略過頭 20–30ms 琴槌起音，保留清晰短音！
  function settledPitch(fr, a, b, isInst){
    const L=b-a;
    if(L<=5) return { p: median(fr.slice(a,b).map(f=>f.ms)), stableRatio: 0.75 };
    const skipHead = isInst
      ? Math.min(3, Math.floor(L*0.12))
      : (L>=28 ? Math.min(15, Math.floor(L*0.28)) : L>=16 ? Math.min(10, Math.floor(L*0.25)) : Math.floor(L*0.18));
    const skipTail = isInst
      ? Math.min(3, Math.floor(L*0.10))
      : (L>=20 ? Math.min(6, Math.floor(L*0.12)) : Math.floor(L*0.08));
    const cA = Math.min(b-3, a+skipHead);
    const cB = Math.max(cA+3, b-skipTail);
    const tight = stableRun(fr, cA, cB, 0.50);
    if(tight.n>=4 && !isNaN(tight.p)) return { p: tight.p, stableRatio: Math.min(1, tight.n / Math.max(1, cB-cA)) };
    const medRun = stableRun(fr, cA, cB, 0.80);
    if(medRun.n>=4 && !isNaN(medRun.p)) return { p: medRun.p, stableRatio: Math.min(1, medRun.n / Math.max(1, cB-cA)) };
    const fullRun = stableRun(fr, a, b, 0.80);
    if(fullRun.n>=4 && !isNaN(fullRun.p)) return { p: fullRun.p, stableRatio: Math.min(1, fullRun.n / L) };
    // 後備：取後半段中位數（拉正後音高）
    const backHalf = fr.slice(a + Math.floor(L*0.35), Math.max(a + Math.floor(L*0.35) + 1, b - skipTail)).map(f=>f.ms);
    return { p: median(backHalf.length ? backHalf : fr.slice(a,b).map(f=>f.ms)), stableRatio: fullRun.n / L };
  }

  /* ---------- 分音符 ---------- */
  // v71 升級：
  // 1. 切音確認放寬至 ≥5 格 (50ms) 且新音需穩定喺 0.95 半音內，減少滑音被碎切；
  // 2. 起音滑音吸收上限放寬至 0.30 秒（覆蓋人聲頭 1/4 秒自然拉正），短音合併門檻放寬照顧快歌八分音符；
  // 3. 加入單音級八度合理性修正，攔截單粒音誤跳高／低八度。
  function segment(tr, opts={}){
    const isInst=!!opts.instrument;
    const fr=tr.frames, hop=tr.hop, MINF=opts.minFrames||(isInst?4:7); const notes=[];
    // 填補短嘅無聲位（子音、雜音），前後音高接近先填
    const v=fr.map(f=>!isNaN(f.ms));
    for(let i=0;i<fr.length;i++){ if(v[i]) continue; let j=i; while(j<fr.length && !v[j]) j++;
      if(i>0 && j<fr.length && j-i<=3 && Math.abs(fr[i-1].ms-fr[j].ms)<1) for(let k=i;k<j;k++){ v[k]=true; fr[k].ms=(fr[i-1].ms+fr[j].ms)/2; fr[k].filled=true; }
      i=j; }
    // 音量包絡（平滑）：只計有音高嘅能量，過濾節拍器漏音
    const e0=fr.map((f,i)=>{ if(f.island) return NaN;
      if(f.filled || f.ap>0.5){ const nb=[]; for(let k=-6;k<=6;k++){ const g=fr[i+k]; if(g && k && !g.filled && g.ap<=0.5) nb.push(g.rms); } if(nb.length && f.rms>0.7*median(nb)) return NaN; }
      return f.rms*Math.max(0,1-f.ap); });
    for(let i=0;i<e0.length;i++) if(isNaN(e0[i])){ let j=i; while(j<e0.length && isNaN(e0[j])) j++; const a=i>0?e0[i-1]:(e0[j]||0), b=j<e0.length?e0[j]:a; for(let k=i;k<j;k++) e0[k]=a+(b-a)*(k-i+1)/(j-i+1); i=j; }
    const env=e0.map((v,i)=>{ let s=0,c=0; for(let k=-2;k<=2;k++){ if(i+k>=0 && i+k<e0.length){ s+=e0[i+k]; c++; } } return s/c; });
    let i=0;
    while(i<fr.length){
      if(!v[i]){ i++; continue; }
      let j=i; while(j<fr.length && v[j]) j++;          // [i, j) 一句
      const cuts=[i], re=new Set(); let refStart=i, dev=0;
      for(let k=i+1;k<j;k++){
        const ref=median(fr.slice(Math.max(refStart, k-10), k).map(f=>f.ms));
        if(Math.abs(fr[k].ms-ref)>0.65){ dev++; if(dev>=5){
            let st=k-dev+1; while(st<=k-4){ const seg=fr.slice(st,k+1).map(f=>f.ms); if(Math.max(...seg)-Math.min(...seg)<0.95) break; st++; }
            if(st<=k-4){ cuts.push(st); refStart=st; dev=0; } } }
        else dev=0;
        // 同音重複：音量谷（鋼琴／樂器同音連彈再起音幅度略淺，放寬谷值偵測）
        const back=Math.max(i,k-12); let pk=0; for(let q=back;q<k;q++) pk=Math.max(pk,env[q]);
        const dipRatio=isInst?0.72:0.55, dipMin=isInst?0.66:0.50;
        if(k-refStart>=MINF && k+(isInst?4:6)<j && env[k]<dipRatio*pk){ let up=0; for(let q=k+1;q<=Math.min(j-1,k+12);q++) up=Math.max(up,env[q]);
          if(env[k]<dipMin*Math.min(pk,up) && env[k]<=Math.min(env[k-1],env[k+1])){ cuts.push(k); re.add(k); refStart=k; dev=0; } }
      }
      cuts.push(j);
      for(let c=0;c<cuts.length-1;c++){ const a=cuts[c], b=cuts[c+1]; if(b-a<1) continue;
        const L=b-a;
        const sp=settledPitch(fr, a, b, isInst);
        let lv=0; for(let q=a;q<b;q++) lv=Math.max(lv,env[q]);
        notes.push({p:sp.p, start:fr[a].t-hop/2, end:fr[b-1].t+hop/2, frames:L, level:lv, reattack:re.has(a), stable:sp.stableRatio}); }
      i=j;
    }
    // 碎片處理
    const out=[];
    for(const n of notes){
      if(n.frames>=MINF){ out.push(n); continue; }
      const prev=out[out.length-1];
      if(prev && n.start-prev.end<0.035 && Math.abs(n.p-prev.p)<1.8){ prev.end=n.end; prev.frames+=n.frames; }
    }
    // v71 起音滑音 / 衝過龍吸收（放寬至 0.30 秒，照顧頭 1/4 秒自然校準同快歌短音）
    if(opts.scoop!==false) for(let k=0;k<out.length-1;k++){ const A=out[k], Bn=out[k+1], dA=A.end-A.start, dB=Bn.end-Bn.start;
      const closeEnough = Bn.start-A.end<0.045 && !Bn.reattack && Math.abs(A.p-Bn.p)<=3.6;
      const scoopLead = dA<=0.30 && dB>=Math.max(0.16, 1.35*dA);
      const unstableGlide = dA<=0.20 && (A.stable||0)<0.68 && dB>=dA*0.95;
      if(closeEnough && (scoopLead || unstableGlide)){
        Bn.start=A.start; Bn.frames+=A.frames; Bn.reattack=A.reattack; Bn.level=Math.max(A.level,Bn.level); out.splice(k,1); k=Math.max(-1,k-2); } }
    // 收尾洩氣跌落（句尾 droop）吸收
    if(opts.scoop!==false) for(let k=1;k<out.length;k++){ const A=out[k-1], Bn=out[k], nx=out[k+1], dA=A.end-A.start, dB=Bn.end-Bn.start;
      if(Bn.start-A.end<0.04 && !Bn.reattack && Math.abs(A.p-Bn.p)<=3.5 && dB<=0.18 && dA>=Math.max(0.22, 1.8*dB) && (!nx || nx.start-Bn.end>0.07) && Bn.p<A.p){
        A.end=Bn.end; A.frames+=Bn.frames; out.splice(k,1); k--; } }
    // 同一音高、中間冇空隙又冇音量谷 → 合併
    const merged=[];
    for(const n of out){ const prev=merged[merged.length-1];
      if(prev && n.start-prev.end<0.02 && Math.abs(n.p-prev.p)<0.42 && !n.reattack){
        // 優先採用較長／較穩嗰段嘅音高（避免起頭拉偏後面）
        const pKeep = n.frames >= prev.frames*0.7 ? n.p : prev.p;
        prev.end=n.end; prev.frames+=n.frames; prev.p=pKeep;
      } else merged.push(n); }
    // v71 音符級八度合理性修正：單粒音孤立跳高／低一個八度而前後兩粒相近 → 拉返合理八度
    if(opts.fixOctave!==false && merged.length>=3){
      for(let k=0;k<merged.length;k++){
        const nb=[];
        if(k>0) nb.push(merged[k-1].p);
        if(k+1<merged.length) nb.push(merged[k+1].p);
        if(nb.length===2 && Math.abs(nb[0]-nb[1])<=6){
          const ref=(nb[0]+nb[1])/2;
          if(Math.abs((merged[k].p-12)-ref)<=4.2 && Math.abs(merged[k].p-ref)>=9.5) merged[k].p-=12;
          else if(Math.abs((merged[k].p+12)-ref)<=4.2 && Math.abs(merged[k].p-ref)>=9.5) merged[k].p+=12;
        }
      }
    }
    return merged;
  }

  /* ---------- 校音、調性、貼音階、八度、拍子 ---------- */
  const SCALES={major:[0,2,4,5,7,9,11], minor:[0,2,3,5,7,8,10,11]};
  // opts: {snap:true, octave:'auto'|整數, bpm, t0, grid(四分音符單位，0.5 = 八分), detectKey(fn), key(手動指定調)}
  function finalize(raw, opts={}){
    if(!raw.length) return {notes:[], tuning:0, key:null, octave:0};
    // 整體走音：每粒音同最近半音嘅偏差，用圓形平均（避免 ±50 音分打交）
    let sx=0, sy=0; for(const n of raw){ const w=n.end-n.start, d=n.p-Math.round(n.p); sx+=w*Math.cos(2*Math.PI*d); sy+=w*Math.sin(2*Math.PI*d); }
    const tuning=Math.atan2(sy,sx)/(2*Math.PI);           // 半音（例如 -0.3 = 低咗 30 音分）
    const ps=raw.map(n=>n.p-tuning);
    let pitches=ps.map(Math.round);
    let key=opts.key || null;
    if(!key && opts.detectKey){ key=opts.detectKey(raw.map((n,i)=>({pitch:pitches[i], start:n.start, end:n.end, velocity:80}))); }
    if(key && opts.snap!==false){
      const tonic=key.tonic, sc=new Set(SCALES[key.mode||'major'].map(x=>(x+tonic)%12));
      pitches=ps.map((p)=>{ let best=null; for(let q=Math.floor(p)-1;q<=Math.ceil(p)+1;q++) if(sc.has(((q%12)+12)%12) && (best==null || Math.abs(q-p)<Math.abs(best-p))) best=q;
        return best!=null && Math.abs(best-p)<=0.68 ? best : Math.round(p); });
    }
    // 八度：人聲自動放喺 E4–D5 附近；鋼琴／樂器單音模式保留真實彈奏八度唔亂搬！
    let oct=0; if(opts.octave==='auto' || opts.octave==null){ if(!opts.instrument){ const md=median(pitches); oct=12*Math.round((68-md)/12); } } else oct=12*opts.octave;
    const lv=raw.map(n=>n.level), lmax=Math.max(...lv)||1;
    let notes=raw.map((n,i)=>({pitch:pitches[i]+oct, start:n.start, end:n.end, velocity:Math.round(60+35*Math.min(1,n.level/lmax)), hand:'r'}));
    if(opts.bpm && opts.t0!=null){ notes=toGrid(notes, opts.bpm, opts.t0, opts.grid||0.5, opts.beats||4); }
    return {notes, tuning, key, octave:oct/12};
  }
  // 已知速度（跟節拍器錄）：起音貼最近嘅格，收尾貼格，細空隙補返（唱歌多數係連住）
  function toGrid(notes, bpm, t0, g, beats){
    const spb=60/bpm; const out=[];
    for(const n of notes){ const qs=(n.start-t0)/spb, qe=(n.end-t0)/spb; if(qe<=0) continue;
      let s=Math.max(0,Math.round(qs/g)*g), e=Math.round(qe/g)*g; if(e<=s) e=s+g;
      const prev=out[out.length-1];
      if(prev && s<=prev.qs+1e-9){ // 同上一粒撞格：唔好刪，推去下一格（太短嘅碎音先刪）
        if(n.end-n.start<0.07) continue; s=prev.qs+g; if(e<=s) e=s+g; }
      if(prev && s<prev.qe) prev.qe=s;
      out.push({...n, qs:s, qe:e}); }
    for(let i=0;i<out.length-1;i++){ const a=out[i], b=out[i+1]; const gap=b.qs-a.qe;
      if(gap>0 && gap<1 - 1e-9 && b.qs-a.qs<=4) a.qe=b.qs; }       // 少過一拍嘅空隙當連住唱
    // qs / qe（四分音符）同 start / end（秒）都以「第一小節開頭」為 0
    return out.map(n=>({...n, start:n.qs*spb, end:n.qe*spb}));
  }

  /* ---------- WAV ---------- */
  function encodeWav(x, sr){
    const buf=new ArrayBuffer(44+x.length*2), dv=new DataView(buf); const w=(o,s)=>{ for(let i=0;i<s.length;i++) dv.setUint8(o+i,s.charCodeAt(i)); };
    w(0,'RIFF'); dv.setUint32(4,36+x.length*2,true); w(8,'WAVE'); w(12,'fmt '); dv.setUint32(16,16,true); dv.setUint16(20,1,true); dv.setUint16(22,1,true);
    dv.setUint32(24,sr,true); dv.setUint32(28,sr*2,true); dv.setUint16(32,2,true); dv.setUint16(34,16,true); w(36,'data'); dv.setUint32(40,x.length*2,true);
    for(let i=0;i<x.length;i++){ const v=Math.max(-1,Math.min(1,x[i])); dv.setInt16(44+i*2, v<0?v*32768:v*32767, true); }
    return buf;
  }
  /* ---------- 篩走雜音：太短、太細聲、音高唔穩、同前後離得好遠嘅「孤島」短音 ---------- */
  // strength：0 = 關、1 = 標準、2 = 強
  function clean(segs, strength){ if(!strength || !segs.length) return {notes:segs, removed:0};
    const P=strength>=2?{minDur:0.13, lvl:0.3, iso:0.32, jump:5, stab:0.5}:{minDur:0.08, lvl:0.18, iso:0.22, jump:7, stab:0.38};
    const lv=median(segs.map(n=>n.level))||0;
    let out=segs.filter(n=>{ const d=n.end-n.start; if(d<P.minDur) return false; if(lv && n.level<P.lvl*lv && d<0.4) return false; if(n.stable!=null && n.stable<P.stab && d<0.25) return false; return true; });
    const mid=x=>(x.start+x.end)/2;
    out=out.filter((n,i,arr)=>{ const d=n.end-n.start; if(d>=P.iso) return true; const far=x=>!x || Math.abs(x.p-n.p)>=P.jump || Math.abs(mid(x)-mid(n))>1.2; return !(far(arr[i-1]) && far(arr[i+1])); });
    return {notes:out, removed:segs.length-out.length}; }
  return {track, liveTracker, segment, clean, finalize, toGrid, encodeWav, toMidi, median, settledPitch};
})();
if(typeof module!=='undefined') module.exports.Hum=Hum;
/* ==HUM END== */
