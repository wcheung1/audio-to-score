/* Music Editor v69 主應用程式控制器（由 index.html 抽離瘦身） */
/* ===================== UI ===================== */
const MAGENTA_URL='https://cdn.jsdelivr.net/npm/@magenta/music@1.23.1/dist/magentamusic.js';
const CKPT='https://storage.googleapis.com/magentadata/js/checkpoints/transcription/onsets_frames_uni';
const SAL_BASE='https://tonejs.github.io/audio/salamander/';
const SAL={A0:'A0.mp3',C8:'C8.mp3'}; for(let o=1;o<=7;o++){ SAL['C'+o]='C'+o+'.mp3'; SAL['D#'+o]='Ds'+o+'.mp3'; SAL['F#'+o]='Fs'+o+'.mp3'; SAL['A'+o]='A'+o+'.mp3'; }

const $=id=>document.getElementById(id);
const S={marks:{}, keyCh:{}, layout:{bars:0, lines:{}}, play:null, raw:null, audioFile:null, title:'未命名', an:null, arr:null, level:3, counts:{},
  opts:{bpm:null,B:4,shift:0,key:null,split:60,merge:2}, mode:'score', speed:1, playing:false, label:'finger', pxq:70, metronome:false,
  visual:null, timings:[], hl:-1, kb:{lo:48,hi:83}, sourceLabel:'', workSubtitle:'', show:{...Core.SHOW_DEFAULT}, pedal:[], midiUrl:null, dynProfile:'concert'};
// 記住你嘅設定（難度、標示、譜面符號）
try{ const pr=JSON.parse(localStorage.getItem('os.prefs')||'{}'); if(pr.level) S.level=pr.level; if(pr.label) S.label=pr.label; if(pr.show){ S.show={...S.show,...pr.show}; if(!['smart','all','orig','off'].includes(pr.show.fingerMode)) S.show.fingerMode=pr.show.finger===true?'all':'smart'; S.show.finger=S.show.fingerMode!=='off'; } if(pr.composer) S.composer=pr.composer; if(pr.dynProfile && ['concert','teach','night'].includes(pr.dynProfile)) S.dynProfile=pr.dynProfile; }catch(e){}
function savePrefs(){ try{ localStorage.setItem('os.prefs',JSON.stringify({level:S.level,label:S.label,show:S.show,composer:S.composer,dynProfile:S.dynProfile})); }catch(e){} }
const audioEl=$('audio');

/* ---------- 控制項初始化 ---------- */
const levelsEl=$('levels');
for(let l=1;l<=5;l++){ const b=document.createElement('button'); b.dataset.l=l; b.innerHTML=`<b>Lv${l} ${Core.LEVELS[l].name}</b><span id="cnt${l}">—</span>`; b.onclick=()=>setLevel(l); levelsEl.appendChild(b); }
function refreshLevelUI(){ [...levelsEl.children].forEach(b=>b.classList.toggle('on', +b.dataset.l===S.level));
  $('lvdesc').innerHTML=`<b>Lv${S.level} ${Core.LEVELS[S.level].name}：</b>${Core.LEVELS[S.level].desc}`; }
refreshLevelUI();
(function(){ const ks=$('keysel'); ks.innerHTML='<option value="">自動</option>';
  for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) ks.innerHTML+=`<option value="${f}:major">${Core.MAJOR_NAMES[f]} 大調</option>`;
  for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) ks.innerHTML+=`<option value="${f}:minor">${Core.MINOR_NAMES[f].replace('m','')} 小調</option>`;
  const sp=$('split'); for(let p=48;p<=67;p++) sp.innerHTML+=`<option value="${p}" ${p===60?'selected':''}>${Core.noteLabel(p,0)}${p===60?'（中央 C）':''}</option>`;
})();

function setLevel(l){ S.level=l; refreshLevelUI(); savePrefs(); if(S.raw) rearrange(true); }
$('bpm').onchange=e=>{ const v=+e.target.value; S.opts.bpm=v>=30&&v<=260?v:null; if(S.raw||S.scratch) reanalyze(); };
$('bpmAuto').onclick=()=>{ if(S.scratch) return; S.opts.bpm=null; if(S.raw) reanalyze(); };
$('bpmHalf').onclick=()=>{ if(!S.an) return; S.opts.bpm=Math.max(30,Math.round(S.an.bpm/2)); reanalyze(); };
$('bpmDouble').onclick=()=>{ if(!S.an) return; S.opts.bpm=Math.min(260,S.an.bpm*2); reanalyze(); };
$('merge').onchange=e=>{ S.opts.merge=+e.target.value; if(S.tracks&&S.tracks.length) applyTracks(true); };
// 拍號：value 係「4/4」「2/2」「6/8」…；B = 每小節幾多個四分音符
const parseTS=v=>{ const [b,t]=String(v).split('/').map(Number); const bt=t||4; return {beats:b, beatType:bt, B:b*4/bt, meter:bt===4?null:{beats:b, beatType:bt}}; };
$('swing').onchange=e=>{ const v=+e.target.value||0; S.opts.swing=v; if(!S.arr) return;
  setTimeout(()=>{ if(window.Practice && Practice.syncSwingUI) Practice.syncSwingUI(); }, 20);
  if(S.editing||S.scratch) Ed.snap(); if(v) S.arr.swing=v; else delete S.arr.swing; S.dirty=true;
  const was=S.playing; if(was) pause(); renderScore(); buildPart(); if(was) play();
  $('tstat').textContent=!v?'Swing：熄咗，八分音符平均彈。':(S.arr.meter&&S.arr.meter.beatType===8)?'6/8 呢類拍號本身已經係三分，Swing 唔會改佢。':`Swing：每拍兩粒八分音符彈成「長–短」（${Math.round(v*100)} : ${100-Math.round(v*100)}）。撳 ▶ 聽吓。`; };
if($('dynProfile')){
  $('dynProfile').value=S.dynProfile||'concert';
  $('dynProfile').onchange=e=>{
    const v=e.target.value||'concert'; S.dynProfile=v; savePrefs();
    applyPianoVol();
    const p=Art.profile();
    if(S.arr && S.mode==='score'){ const q=curQ(), was=S.playing; if(was) pause(); buildPart(); seekQ(q); if(was) play(); }
    $('tstat').textContent=`動態對比：${p.label}（每級 ${p.stepDb} dB · 濾波 ${p.cutMin}–${Math.round(p.cutMax/1000)}k Hz）。撳 ▶ 聽吓 ppp 至 fff 層次！`;
  };
}
$('accPref').onchange=e=>{ const v=e.target.value; S.opts.accPref=v; if(!S.arr) return;
  if(S.editing||S.scratch) Ed.snap(); S.arr.accPref=v; if(S.editing||S.scratch) Ed.changed(); else { S.dirty=true; renderScore(); }
  $('tstat').textContent=v==='auto'?'升降記號：跟原譜 / 調號。':`升降記號：調外嘅黑鍵用 ${v==='flat'?'♭（例如 G♭、D♭）':'♯（例如 F♯、C♯）'} 寫；個別音可以揀咗撳 J 互換。`; };
$('timesig').onchange=e=>{ const m=parseTS(e.target.value);
  if(S.arr && ((S.editing || S.scratch) || m.B===S.arr.B)){ if(S.editing||S.scratch) Ed.snap();
    if(m.B!==S.arr.B) Core.rebar(S.arr, m.B);                   // 小節長度唔同：重新分小節
    if(m.meter) S.arr.meter=m.meter; else delete S.arr.meter;    // 2/2 ↔ 4/4：每小節一樣長，淨係改寫法
    S.opts.B=m.B; S.opts.meter=m.meter; S.opts.meterB=m.B;
    if(S.editing||S.scratch) Ed.changed(); else { S.dirty=true; renderScore(); }
    $('tstat').textContent=`拍號改咗做 ${m.beats}/${m.beatType}${m.B===S.arr.B?'（音符位置冇變）':''}。`; return; }
  S.opts.B=m.B; S.opts.meter=m.meter; S.opts.meterB=m.B; S.opts.shift=0; if(S.raw) reanalyze(); };
$('shiftL').onclick=()=>{ S.opts.shift--; if(S.raw) reanalyze(); };
$('shiftR').onclick=()=>{ S.opts.shift++; if(S.raw) reanalyze(); };
$('keysel').onchange=e=>{ const v=e.target.value; if(!v) S.opts.key=null; else { const [f,mode]=v.split(':'); const k={fifths:+f,mode}; k.name=Core.keyName(k); S.opts.key=k; }
  if((S.editing || S.scratch) && S.arr){ Ed.snap(); S.arr.key=S.opts.key||S.an.key; Ed.changed(); return; }
  if(S.raw) rearrange(true); };
$('split').onchange=e=>{ S.opts.split=+e.target.value; if(S.raw) rearrange(true); };
$('title').oninput=e=>{ S.title=e.target.value||'未命名'; };
$('title').onchange=()=>{ if(S.arr) renderScore(); };
$('composer').value=S.composer||'';
$('composer').onchange=e=>{ S.composer=e.target.value.trim(); savePrefs(); if(S.arr) renderScore(); };
if($('subtitle')){
  $('subtitle').value=S.workSubtitle||'';
  $('subtitle').oninput=e=>{ S.workSubtitle=e.target.value; };
  $('subtitle').onchange=e=>{ S.workSubtitle=e.target.value.trim(); if(S.arr) renderScore(); };
}
$('barnum').value=S.show.barnum||'line';
$('barnum').onchange=e=>{ S.show.barnum=e.target.value; savePrefs(); if(S.arr) renderScore(); };
function applyFingerMode(mode){
  S.show.fingerMode=mode||'smart';
  S.show.finger=S.show.fingerMode!=='off';
  if($('fingerMode')) $('fingerMode').value=S.show.fingerMode;
  savePrefs();
  if(S.arr){
    const sps=60/(S.arr.bpm||100)/4;
    Core.assignFingers(S.arr.rh.slice(), false, sps);
    Core.assignFingers(S.arr.lh.slice(), true, sps);
    renderScore();
  }
  const nm={smart:'原譜＋智能重點提示',all:'原譜＋全曲逐音補齊（每粒音 1–5）',orig:'只顯示原譜指法',off:'唔顯示'}[S.show.fingerMode]||S.show.fingerMode;
  $('tstat').textContent=`指法顯示：${nm}`;
  if(window.GhostHands && GhostHands.syncAllButtons) GhostHands.syncAllButtons();
}
window.applyFingerMode=applyFingerMode;
if($('fingerMode')){
  $('fingerMode').value=S.show.fingerMode||'smart';
  $('fingerMode').onchange=e=>applyFingerMode(e.target.value);
}
if($('btnFillAllFingers')){
  $('btnFillAllFingers').onclick=()=>{
    if(!S.arr){ alert('請先匯入或打開一份樂譜。'); return; }
    applyFingerMode('all');
    const total=S.arr.rh.length+S.arr.lh.length;
    $('tstat').textContent=`✨ 已保留原譜錨點並補齊全曲共 ${total} 粒音嘅 1–5 指法！`;
  };
}
if($('btnEditFingers')){
  $('btnEditFingers').onclick=()=>{
    if(!S.arr){ alert('請先匯入或打開一份樂譜。'); return; }
    if(document.body.classList.contains('ctl-open')){
      document.body.classList.remove('ctl-open');
      if($('btnCtl')) $('btnCtl').textContent='⚙ 樂譜與指法 ▾';
    }
    if(!S.editing) Ed.start();
    const ei=$('editInfo');
    if(ei) ei.textContent='✎ 改指法：點五線譜上任何一粒音（和弦可點下方音名揀單粒），再用上方「指法」選單或按 Alt+1~5 修改（Alt+0 還原智能）';
    const ef=$('edFinger');
    if(ef){ ef.style.outline='2px solid #34d399'; setTimeout(()=>{ ef.style.outline=''; }, 2200); }
  };
}
document.querySelectorAll('[data-sym]').forEach(cb=>{ cb.checked=!!S.show[cb.dataset.sym];
  cb.onchange=()=>{ S.show[cb.dataset.sym]=cb.checked; savePrefs(); if(S.arr) renderScore(); }; });
$('btnSym').onclick=e=>{ e.stopPropagation(); $('symMenu').classList.toggle('open'); };
$('symPop').onclick=e=>e.stopPropagation();
document.addEventListener('click',()=>$('symMenu').classList.remove('open'));
$('btnFocus').onclick=()=>{ document.body.classList.toggle('focus'); setTimeout(()=>{ sizeCanvas(); if(S.arr) renderScore(); },50); };
let _purePrevFocus=false;
function setPureMode(on){
  const want=!!on, was=document.body.classList.contains('pure-mode');
  if(want===was) return;
  if(want){
    _purePrevFocus=document.body.classList.contains('focus');
    document.body.classList.add('focus','pure-mode');
  } else {
    document.body.classList.remove('pure-mode');
    if(!_purePrevFocus) document.body.classList.remove('focus');
  }
  syncPureFloatDot();
  setTimeout(()=>{ try{ sizeCanvas(); }catch(e){} if(S.arr) renderScore(); }, 55);
}
function syncPureFloatDot(){
  const el=$('btnPureExpand'); if(!el) return;
  const live=!!(S.playing || (window.Practice && Practice.running));
  el.classList.toggle('live', live);
}
$('btnPureMode').onclick=()=>setPureMode(true);
$('btnPureExpand').onclick=()=>setPureMode(false);
function setPaperTheme(th){
  const t=['white','sepia','night'].includes(th)?th:'white';
  document.body.classList.remove('paper-white','paper-sepia','paper-night');
  document.body.classList.add('paper-'+t);
  if($('paperTheme')) $('paperTheme').value=t;
  try{ localStorage.setItem('os.paperTheme.v65', t); }catch(e){}
  if(window.Follower && Follower.setPaperTheme) Follower.setPaperTheme(t);
  if(window.SetlistPdf && SetlistPdf.syncPdfTheme) SetlistPdf.syncPdfTheme(t);
}
if($('paperTheme')) $('paperTheme').onchange=e=>setPaperTheme(e.target.value);
setPaperTheme((()=>{ try{ return localStorage.getItem('os.paperTheme.v65')||'white'; }catch(e){ return 'white'; } })());
window.setPaperTheme=setPaperTheme;
window.setPureMode=setPureMode;
window.syncPureFloatDot=syncPureFloatDot;
function hasOpenOverlay(){
  if(typeof PlayMode!=='undefined' && PlayMode.open) return true;
  return !!document.querySelector('.modal:not([hidden]), .as-modal:not([hidden]), .co-modal:not([hidden]), .gd-modal:not([hidden]), .mc-modal:not([hidden]), .mv-modal:not([hidden]), .ms-modal:not([hidden]), .pr-cal-modal:not([hidden]), .pr-mcal-modal:not([hidden]), .cg-ref-modal:not([hidden]), .gm-ov:not([hidden]), .stand-ov:not([hidden]), .sp-ov:not([hidden]), .tour-ov:not([hidden])');
}
window.hasOpenOverlay=hasOpenOverlay;

/* ---------- 檔案 ---------- */
$('fileAudio').onchange=e=>{ if(e.target.files[0]) pickAudio(e.target.files[0]); e.target.value=''; };
$('fileMidi').onchange=e=>{ if(e.target.files[0]) importMidi(e.target.files[0]); e.target.value=''; };
$('drop').onclick=()=>$('fileAudio').click();
['dragover','dragenter'].forEach(t=>document.addEventListener(t,e=>{ e.preventDefault(); if(!hasOpenOverlay()) $('drop').classList.add('drag'); }));
['dragleave','drop'].forEach(t=>document.addEventListener(t,e=>{ e.preventDefault(); $('drop').classList.remove('drag'); }));
document.addEventListener('drop',e=>{ if(hasOpenOverlay()) return; const f=e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if(!f) return; if(/\.(midi?|musicxml|xml|mxl)$/i.test(f.name)) importMidi(f); else pickAudio(f); });
$('btnDemo').onclick=()=>{ stopAll(); S.fixed=null; S.pedal=[]; S.midiUrl=null; S.title='歡樂頌（示範）'; $('title').value=S.title; S.sourceLabel='示範'; if(audioEl.src && audioEl.src.startsWith('blob:')) try{ URL.revokeObjectURL(audioEl.src); }catch(e){} audioEl.removeAttribute('src'); S.audioFile=null; loadRaw(Core.demoNotes()); };

function fmt(t){ t=Math.max(0,t||0); const m=Math.floor(t/60), s=Math.floor(t%60); return m+':'+String(s).padStart(2,'0'); }
function showEmpty(v){ $('empty').style.display=v?'grid':'none'; }
function busy(msg,sub){ if(msg==null){ $('busy').style.display='none'; return; } $('busy').style.display='grid'; $('busyMsg').textContent=msg; $('busySub').innerHTML=sub||''; }

async function pickAudio(file){
  stopAll();
  if(!(await playableAudio(file))){ busy('轉換音頻格式…','（例如 WhatsApp 語音 .opus）'); try{ file=bufferToWav(await decodeAny(file), file.name); }catch(e){ busy(null); alert(e.message); return; } busy(null); }
  S.audioFile=file; S.title=file.name.replace(/\.[^.]+$/,''); $('title').value=S.title;
  if(audioEl.src) URL.revokeObjectURL(audioEl.src);
  audioEl.src=URL.createObjectURL(file);
  showEmpty(true); $('job').classList.add('show'); $('jobName').textContent=file.name; $('jobDur').textContent='';
  $('btnKeep').style.display=S.raw?'':'none'; if($('btnJobAlign')) $('btnJobAlign').style.display=S.arr?'':'none';
  audioEl.onloadedmetadata=()=>{ $('jobDur').textContent='（'+fmt(audioEl.duration)+'）'; $('clipEnd').value=Math.ceil(audioEl.duration); };
}
$('btnTranscribe').onclick=()=>transcribe();
$('btnKeep').onclick=()=>{ if(!S.raw) return; showEmpty(false); $('job').classList.remove('show'); S.sourceLabel=S.sourceLabel||'MIDI'; rearrange(true); setMode('audio',true); };

/* 任何音頻 / 影片檔 → AudioBuffer。mp3、wav、m4a、aac、flac、mp4 / mov 影片入面嘅聲 → 瀏覽器自己解；
   WhatsApp 語音（.opus / .ogg，Opus 編碼）瀏覽器解唔到嘅話（例如舊 iPhone Safari）→ 用 ogg-opus-decoder（MIT）解。 */
const OPUS_URL='https://cdn.jsdelivr.net/npm/ogg-opus-decoder@1.6.14/dist/ogg-opus-decoder.min.js';
async function decodeAny(file, ac){
  const buf=await file.arrayBuffer(); const own=!ac; ac=ac||new (window.AudioContext||window.webkitAudioContext)();
  try{ return await new Promise((ok,no)=>{ const p=ac.decodeAudioData(buf.slice(0), ok, no); if(p&&p.then) p.then(ok,no); }); }
  catch(e){ const h=new Uint8Array(buf.slice(0,4)); const ogg=h[0]===0x4F&&h[1]===0x67&&h[2]===0x67&&h[3]===0x53;
    if(!ogg) throw new Error(`瀏覽器解唔到呢個檔（${file.name||''}）。試下轉做 mp3 / m4a / wav；影片要有聲軌。`);
    if(!window['ogg-opus-decoder']) await loadScript(OPUS_URL);
    const d=new window['ogg-opus-decoder'].OggOpusDecoder(); await d.ready;
    try{ const r=await d.decodeFile(new Uint8Array(buf)); if(!r.samplesDecoded) throw new Error('呢個 .ogg 唔係 Opus（例如 Vorbis），而瀏覽器又解唔到');
      const ab=ac.createBuffer(r.channelData.length, r.samplesDecoded, r.sampleRate); r.channelData.forEach((c,i)=>ab.copyToChannel(c,i)); return ab; }
    finally{ d.free(); } }
  finally{ if(own) try{ ac.close(); }catch(e){} } }
// AudioBuffer → WAV 檔（瀏覽器播唔到原檔時用，例如 Safari 播 WhatsApp .opus）
function bufferToWav(ab, name){ const ch=Math.min(2,ab.numberOfChannels), n=ab.length, sr=ab.sampleRate, out=new DataView(new ArrayBuffer(44+n*ch*2));
  const w=(o,t)=>{ for(let i=0;i<t.length;i++) out.setUint8(o+i,t.charCodeAt(i)); };
  w(0,'RIFF'); out.setUint32(4,36+n*ch*2,true); w(8,'WAVE'); w(12,'fmt '); out.setUint32(16,16,true); out.setUint16(20,1,true); out.setUint16(22,ch,true);
  out.setUint32(24,sr,true); out.setUint32(28,sr*ch*2,true); out.setUint16(32,ch*2,true); out.setUint16(34,16,true); w(36,'data'); out.setUint32(40,n*ch*2,true);
  const cs=[...Array(ch)].map((_,c)=>ab.getChannelData(c)); let o=44; for(let i=0;i<n;i++) for(let c=0;c<ch;c++){ const v=Math.max(-1,Math.min(1,cs[c][i])); out.setInt16(o,v<0?v*0x8000:v*0x7fff,true); o+=2; }
  return new File([out.buffer], (name||'audio').replace(/\.[^.]+$/,'')+'.wav', {type:'audio/wav'}); }
// 檢查 <audio> 播唔播到；播唔到就轉 WAV
function playableAudio(file){ return new Promise(res=>{ const a=new Audio(); const u=URL.createObjectURL(file); let done=false;
  const fin=ok=>{ if(done) return; done=true; URL.revokeObjectURL(u); res(ok); };
  a.onloadedmetadata=()=>fin(true); a.onerror=()=>fin(false); setTimeout(()=>fin(true),4000); a.preload='metadata'; a.src=u; }); }
async function ensurePlayable(file){ if(await playableAudio(file)) return file; return bufferToWav(await decodeAny(file), file.name); }
function loadScript(src){ return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=src; s.onload=res; s.onerror=()=>rej(new Error('載入唔到：'+src)); document.head.appendChild(s); }); }
/* ==TFBACKEND START==
   Magenta 個模型係用 TensorFlow.js 計嘅。預設用顯示卡（WebGL）；有啲電腦 / 瀏覽器 / 顯示卡驅動會出
   「Failed to compile vertex / fragment shader」。所以：先用細運算試吓邊個後端行得通，WebGL 唔得就自動轉 WASM，再唔得轉 CPU。 */
const TFWASM_BASE='https://cdn.jsdelivr.net/npm/@tensorflow/tfjs-backend-wasm@2.7.0/dist/';
const TF_ORDER=['webgl','wasm','cpu'];
const TF_NAME={webgl:'顯示卡（WebGL）', wasm:'WASM', cpu:'CPU'};
const tfBad={};                      // 呢個分頁入面試過唔得嘅後端（值 = 出錯訊息）
let ofModel=null, ofBackend=null;
// 試行幾個 O&F 真係用到嘅運算（卷積、池化、LSTM 用嘅 sigmoid/tanh/切片、clip、轉整數…），逼個後端即刻編譯 shader / 載入 kernel
async function tfProbe(tf){
  const out=tf.tidy(()=>{
    const x=tf.ones([2,16,12,1]), k=tf.ones([3,3,1,4]);
    const c=tf.maxPool(tf.relu(tf.conv2d(x,k,1,'same')),[1,2],[1,2],'same');          // 2×16×6×4
    const m=tf.matMul(c.reshape([2,16*6*4]), tf.ones([16*6*4,8]));                      // 2×8
    const g=tf.sigmoid(m.slice([0,0],[2,4])).mul(tf.tanh(m.slice([0,4],[2,4]))).add(tf.scalar(1));
    const cat=tf.concat([g,g],-1).transpose();
    return tf.clipByValue(cat,0,1).mul(tf.scalar(80)).add(tf.scalar(10)).toInt();
  });
  const v=await out.data(); out.dispose();
  if(!v.length||!isFinite(v[0])) throw new Error('測試運算結果唔正常');
}
async function useTfBackend(want){
  const tf=mm.tf;
  if(want&&want!=='auto') delete tfBad[want];                       // 你明確揀嘅，再試一次
  const order=(want&&want!=='auto')?[want,...TF_ORDER.filter(x=>x!==want)]:TF_ORDER;
  for(const name of order){
    if(tfBad[name]) continue;
    try{
      if(name==='wasm'){
        if(!(tf.wasm&&tf.wasm.setWasmPaths)){ window.tf=window.tf||tf; await loadScript(TFWASM_BASE+'tf-backend-wasm.es2017.min.js'); }
        tf.wasm.setWasmPaths(TFWASM_BASE);
      }
      if(tf.getBackend()!==name){ if(!(await tf.setBackend(name))) throw new Error('初始化唔到'); }
      await tf.ready(); await tfProbe(tf);
      return name;
    }catch(e){ tfBad[name]=String(e&&e.message||e||'唔得'); console.warn('TF 後端',name,'用唔到：',e); }
  }
  throw new Error('所有運算方式都用唔到（'+Object.keys(tfBad).map(k=>TF_NAME[k]+'：'+tfBad[k]).join('；')+'）');
}
// 係咪「運算後端」出錯（值得轉後端重試），而唔係音頻 / 設定問題
const isTfBackendError=e=>/shader|webgl|gl_|texture|kernel|not registered|backend|context lost|out of memory|GPU/i.test(String(e&&e.message||e));
/* ==TFBACKEND END== */
async function transcribe(_tries){
  if(!S.audioFile) return;
  let timer=null;
  try{
    busy('正在載入 AI 模型…','第一次要下載 Magenta Onsets and Frames 模型，之後瀏覽器會快取。');
    if(!window.mm){
      // 載入 Magenta，順手將寫死咗 0.5 嘅音符判斷門檻改成可以調（靈敏度）
      try{
        const src=await (await fetch(MAGENTA_URL)).text();
        // 每粒琴鍵可以有自己嘅門檻（高音可以調低啲，等佢唔會漏）
        const patched=src.replace('h.pianorollToNoteSequence(a,c,l)','h.pianorollToNoteSequence(a,c,l,window.__ofOnVec?s.tensor1d(window.__ofOnVec):(window.__ofOnset||.5),window.__ofFrVec?s.tensor1d(window.__ofFrVec):(window.__ofFrame||.5))');
        if(patched===src) console.warn('Magenta threshold patch not applied');
        await loadScript(URL.createObjectURL(new Blob([patched],{type:'text/javascript'})));
      }catch(e){ console.warn(e); if(!window.mm) await loadScript(MAGENTA_URL); }
    }
    const [on,fr]=$('sens').value.split(',').map(Number); window.__ofOnset=on; window.__ofFrame=fr;
    const hk=+$('sensHigh').value; // G5 以下用一般門檻，到 C6 逐步降到 × hk
    const vec=base=>Array.from({length:88},(_,i)=>{ const m=21+i, r=Math.min(1,Math.max(0,(m-79)/5)); return base*(1-(1-hk)*r); });
    window.__ofOnVec=hk<1?vec(on):null; window.__ofFrVec=hk<1?vec(fr):null;
    busy('檢查運算方式…','睇吓你部電腦用邊種方式跑 AI 最穩（顯示卡 → WASM → CPU）。');
    const be=await useTfBackend($('tfBackend')?$('tfBackend').value:'auto');
    if(ofModel&&ofBackend!==be){ try{ ofModel.dispose(); }catch(e){} ofModel=null; }   // 換咗後端，模型要重新載入
    if(be!==ofBackend||!ofModel) busy('正在載入 AI 模型…','運算方式：'+TF_NAME[be]+(be==='webgl'?'':'（較慢，一首歌建議用「分析範圍」分段轉錄）'));
    if(!ofModel){ ofModel=new mm.OnsetsAndFrames(CKPT); await ofModel.initialize(); }
    ofBackend=be;
    busy('解碼音頻…');
    const ctx=new (window.AudioContext||window.webkitAudioContext)();
    const buf=await decodeAny(S.audioFile, ctx);
    const st=Math.max(0,+$('clipStart').value||0); const en=Math.min(buf.duration, +$('clipEnd').value||buf.duration);
    if(en-st<1) throw new Error('分析範圍太短');
    const sr=buf.sampleRate, totalDur=en-st;
    // 自動切成 16 秒定長片段（16s @ 16kHz = 500 幀，避開 WASM / 長音檔 tf.split 唔整除報錯，同時防止瀏覽器卡死）
    const CHUNK=16, STEP=14.5, nCh=Math.max(1, Math.ceil(Math.max(0, totalDur-CHUNK)/STEP)+1);
    const t0=performance.now(); let curSeg=1;
    const sub=()=>`音頻長度 ${fmt(totalDur)}（分段 ${curSeg}/${nCh}）。運算方式：${TF_NAME[be]}。轉錄期間頁面可能會有少少卡，請唔好關閉。`+(be==='cpu'?'<br>CPU 好慢，建議用 3_HQ_Transcribe.bat（NVIDIA 顯示卡更快更準）。':'');
    const tick=()=>busy(`AI 轉錄中… ${fmt((performance.now()-t0)/1000)}`, sub()); tick(); timer=setInterval(tick,500);
    const raw=[];
    for(let ci=0; ci<nCh; ci++){
      curSeg=ci+1; tick();
      await new Promise(r=>setTimeout(r,30));
      const cStart=st+ci*STEP, cEnd=Math.min(en, cStart+CHUNK), validEnd=(ci===nCh-1)?en:(cStart+STEP+0.25);
      const a0=Math.floor(cStart*sr), copyLen=Math.max(1, Math.min(buf.length-a0, Math.floor((cEnd-cStart)*sr)));
      const padLen=Math.round(CHUNK*sr);   // 統一補齊至 16.0 秒，保證內部張量維度整除
      const chunkBuf=ctx.createBuffer(1, padLen, sr);
      const dst=chunkBuf.getChannelData(0);
      for(let c=0;c<buf.numberOfChannels;c++){
        const srcC=buf.getChannelData(c);
        const gain=1/buf.numberOfChannels;
        for(let k=0;k<copyLen;k++) dst[k]+=srcC[a0+k]*gain;
      }
      const ns=await ofModel.transcribeFromAudioBuffer(chunkBuf);
      for(const n of (ns.notes||[])){
        const s0=(n.startTime||0)+cStart, e0=Math.min(en, (n.endTime||0)+cStart);
        if(e0<=s0 || s0>=validEnd) continue;
        if(ci>0 && s0<cStart+0.25 && raw.some(m=>m.pitch===n.pitch && Math.abs(m.start-s0)<0.08)) continue;
        raw.push({pitch:n.pitch, start:s0, end:e0, velocity:n.velocity||80});
      }
    }
    ctx.close&&ctx.close();
    clearInterval(timer);
    raw.sort((a,b)=>a.start-b.start);
    if(!raw.length) throw new Error('AI 搵唔到任何音符（係咪無聲或者唔係旋律樂器？）');
    S.sourceLabel='AI 轉錄'; S.fixed=null; S.pedal=[]; S.midiUrl=null; busy(null); loadRaw(raw);
  }catch(err){
    clearInterval(timer); console.error(err);
    // 運算後端（WebGL shader 編譯失敗等）出錯：記低呢個後端唔得，自動轉下一個再試
    if(ofBackend && isTfBackendError(err) && !/所有運算方式都用唔到/.test(String(err&&err.message)) && (_tries||0)<3){
      tfBad[ofBackend]=String(err&&err.message||err||'唔得'); try{ ofModel&&ofModel.dispose(); }catch(e){} ofModel=null; ofBackend=null;
      busy('運算方式出錯，自動轉用另一種…', `<span class="err">${String(err.message||err).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</span>`);
      await new Promise(r=>setTimeout(r,800));
      return transcribe((_tries||0)+1);
    }
    const hint=/shader|webgl|gl_|texture|GPU|所有運算方式/i.test(String(err&&err.message||err))
      ? '呢個係你部電腦嘅瀏覽器 WebGL（顯示卡加速）出問題，唔係音頻或者操作錯誤。可以試：① 運算方式揀「WASM」；② Chrome 設定 → 系統 → 開「使用圖形加速」，再重新啟動 Chrome，並喺網址列輸入 chrome://gpu 睇 WebGL 係咪「Hardware accelerated」；③ 更新顯示卡驅動；④ 改用 3_HQ_Transcribe.bat（Python 高質轉錄，用 NVIDIA 顯示卡，更準更快）整 MIDI 再匯入。'
      : '可以試吓：縮短分析範圍、運算方式揀「WASM」，或者用 3_HQ_Transcribe.bat（Python 高質轉錄工具）整 MIDI 再匯入。';
    busy('轉錄失敗', `<span class="err">${String(err.message||err).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</span><br><br>${hint}<br><br><button class="btn" onclick="busy(null)">好</button>`);
  }
}
async function importMidi(file){
  try{
    if(/\.(musicxml|xml|mxl)$/i.test(file.name)){ await importMusicXMLFile(file); S.midiUrl=null; return; }
    importMidiBuffer(await file.arrayBuffer(), file.name); S.midiUrl=null; }
  catch(err){ console.error(err); alert('讀取檔案失敗：'+(err.message||err)); }
}
function importMidiBuffer(buf, name){
  stopAll();
  const midi=new Midi(buf); const raw=[], ped=[], tracks=[];
  for(const t of midi.tracks){ if(!t.notes.length) continue;
    const isDrum=(t.channel===9 || !!(t.instrument && t.instrument.percussion));
    const ns=t.notes.map(n=>({pitch:n.midi, start:n.time, end:n.time+Math.max(0.03,n.duration), velocity:Math.round((n.velocity||0.7)*127)}));
    raw.push(...ns);
    tracks.push({name:t.name||(isDrum?'Drums':t.instrument.name), zh:isDrum?'爵士鼓':undefined, program:isDrum?0:t.instrument.number, drum:isDrum, vol:isDrum?-6:undefined, notes:ns.sort((a,b)=>a.start-b.start)});
    // 延音踏板（CC64）：高質轉錄工具出嘅 MIDI 會有
    let down=null; for(const c of (t.controlChanges[64]||[])){ if(c.value>=0.5){ if(down==null) down=c.time; } else if(down!=null){ ped.push({start:down,end:c.time}); down=null; } }
    if(down!=null) ped.push({start:down,end:midi.duration});
  }
  if(!raw.length) throw new Error('呢個 MIDI 檔冇音符');
  raw.sort((a,b)=>a.start-b.start); ped.sort((a,b)=>a.start-b.start);
  if(!S.audioFile){ S.title=name.replace(/\.[^.]+$/,''); $('title').value=S.title; }
  S.fixed=null; S.pedal=ped; S.sourceLabel='MIDI'+(ped.length?' + 踏板':'')+(tracks.length>1?` · ${tracks.length} 種樂器`:''); loadTracks(tracks);
  // MIDI 入面嘅調號事件：中途轉調就喺譜上轉調號
  const KS=['Cb','Gb','Db','Ab','Eb','Bb','F','C','G','D','A','E','B','F#','C#'], ksig=(midi.header.keySignatures||[]).filter(k=>KS.includes(k.key)).sort((a,b)=>a.ticks-b.ticks);
  if(ksig.length>1 && S.arr && S.an){ let prev=null;
    for(const k of ksig){ const fi=Math.max(-6,Math.min(6,KS.indexOf(k.key)-7)), bar=Math.max(0,Math.floor(S.an.qOf(midi.header.ticksToSeconds(k.ticks))/S.arr.B+0.02));
      if(prev!=null && fi!==prev && bar>0) S.keyCh[bar]={fifths:fi, mode:k.scale==='minor'?'minor':'major'}; prev=fi; }
    if(Object.keys(S.keyCh).length){ renderScore(); } }
}
/* ---------- 曲庫 / 網址 ---------- */
function normUrl(u){
  u=u.trim(); const m=u.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+)$/i);
  if(m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
  if(!/^https?:/i.test(u)) return new URL(u, location.href).href;
  return u;
}
async function loadMidiUrl(u){
  try{
    busy('下載緊…'); const url=normUrl(u); const r=await fetch(url);
    if(!r.ok) throw new Error('下載唔到（HTTP '+r.status+'）');
    const buf=await r.arrayBuffer(); busy(null);
    const name=decodeURIComponent(url.split('/').pop().split('?')[0]||'MIDI');
    S.audioFile=null; audioEl.removeAttribute('src');
    // MIDI 檔頭係 "MThd"；唔係就當 MusicXML（.musicxml / .xml / .mxl）
    const h=new Uint8Array(buf.slice(0,4)); const isMidi=h[0]===0x4d&&h[1]===0x54&&h[2]===0x68&&h[3]===0x64;
    if(isMidi) importMidiBuffer(buf,name); else loadMusicXML(await musicXMLText(buf), name);
    S.midiUrl=u;
    try{ history.replaceState(null,'','?midi='+encodeURIComponent(u)); }catch(e){}
    $('lib').hidden=true;
  }catch(err){ busy(null); alert('載入失敗：'+(err.message||err)+'\n\n請檢查網址係咪啱，同埋個 repo 係咪 Public。'); }
}
function guessRepo(){
  try{ const saved=localStorage.getItem('os.repo'); if(saved) return saved; }catch(e){}
  if(/\.github\.io$/i.test(location.hostname)){ const owner=location.hostname.split('.')[0]; const repo=location.pathname.split('/').filter(Boolean)[0]; return owner+'/'+(repo&&!/\.html?$/.test(repo)?repo:owner+'.github.io'); }
  return '';
}
async function listRepo(){
  const repo=$('repoName').value.trim().replace(/^https?:\/\/github\.com\//i,'').replace(/\/+$/,''); const box=$('libList');
  if(!/^[^/\s]+\/[^/\s]+$/.test(repo)){ box.innerHTML='<span class="muted">請填「帳號/repo」，例如 willhenry/pianoscore</span>'; return; }
  try{ localStorage.setItem('os.repo',repo); }catch(e){}
  box.innerHTML='<span class="muted">讀取緊…</span>';
  try{
    const r=await fetch(`https://api.github.com/repos/${repo}/contents/midi`);
    if(r.status===404) throw new Error('搵唔到「midi」資料夾（或者個 repo 唔係 Public）');
    if(!r.ok) throw new Error('GitHub 回覆 '+r.status+'（每小時有次數限制，遲啲再試）');
    const items=(await r.json()).filter(x=>x.type==='file' && /\.(midi?|musicxml|xml|mxl)$/i.test(x.name)).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'));
    if(!items.length){ box.innerHTML='<span class="muted">midi 資料夾入面未有 .mid / .musicxml / .mxl 檔。</span>'; return; }
    box.innerHTML=''; for(const it of items){ const b=document.createElement('button'); const sc=!/\.midi?$/i.test(it.name);
      b.textContent=(sc?'𝄞  ':'♪  ')+it.name.replace(/\.(midi?|musicxml|xml|mxl)$/i,'')+(sc?'  （樂譜）':''); b.onclick=()=>loadMidiUrl(it.download_url); box.appendChild(b); }
  }catch(err){ box.innerHTML=`<span class="err">${err.message||err}</span>`; }
}
$('btnLib').onclick=()=>{ $('lib').hidden=false; if(!$('repoName').value) $('repoName').value=guessRepo(); if($('repoName').value && !$('libList').querySelector('button')) listRepo(); };
$('libClose').onclick=()=>{ $('lib').hidden=true; };
$('lib').onclick=e=>{ if(e.target===$('lib')) $('lib').hidden=true; };
$('btnUrl').onclick=()=>{ const u=$('midiUrl').value; if(u.trim()) loadMidiUrl(u); };
$('midiUrl').onkeydown=e=>{ if(e.key==='Enter') $('btnUrl').click(); };
$('btnRepo').onclick=listRepo; $('repoName').onkeydown=e=>{ if(e.key==='Enter') listRepo(); };
$('btnCopyLink').onclick=async()=>{
  if(!S.midiUrl){ $('copyMsg').textContent='而家首歌唔係由網址載入，冇得複製。'; return; }
  const link=location.origin+location.pathname+'?midi='+encodeURIComponent(S.midiUrl);
  try{ await navigator.clipboard.writeText(link); $('copyMsg').textContent='已複製！可以加入書籤。'; }catch(e){ prompt('複製呢條連結：',link); }
};
(()=>{ try{ const q=new URLSearchParams(location.search).get('midi'); if(q) setTimeout(()=>loadMidiUrl(q),300); }catch(e){} })();

/* ---------- 分析 / 編排 ---------- */
/* ---------- 多樂器 track ---------- */
const TRK_ZH={'Piano':'鋼琴','Electric piano':'電鋼琴','Keyboard (musical)':'鍵盤','Harpsichord':'古鍵琴','Celesta':'鋼片琴','Glockenspiel':'鐘琴','Music box':'音樂盒',
  'Vibraphone':'顫音琴','Marimba, xylophone':'木琴','Organ':'風琴','Hammond organ':'電風琴','Electronic organ':'電子琴','Accordion':'手風琴','Harmonica':'口琴',
  'Acoustic guitar':'木結他','Guitar':'結他','Electric guitar':'電結他','Steel guitar, slide guitar':'滑棒結他','Ukulele':'烏克麗麗','Mandolin':'曼陀林','Banjo':'班祖琴',
  'Sitar':'西塔琴','Zither':'古箏 / 齊特琴','Bass guitar':'低音結他','Double bass':'低音大提琴','Violin, fiddle':'小提琴','Cello':'大提琴','Harp':'豎琴',
  'String section':'弦樂組','Bowed string instrument':'弦樂','Orchestra':'管弦樂','Choir':'合唱','Singing':'人聲','Male singing':'男聲','Female singing':'女聲',
  'Trumpet':'小號','Trombone':'長號','French horn':'圓號','Brass instrument':'銅管','Saxophone':'色士風','Clarinet':'單簧管','Flute':'長笛',
  'Wind instrument, woodwind instrument':'木管','Bagpipes':'風笛','Synthesizer':'合成器','Steelpan':'鋼鼓','Vocals':'人聲','Vocals (melody)':'人聲旋律',
  'Bass':'低音','Other':'其他樂器','Drums':'爵士鼓','Drum Kit':'爵士鼓','Percussion':'敲擊樂','Right Hand':'鋼琴右手','Left Hand':'鋼琴左手'};
const GM_FAMILY=['鋼琴','敲擊旋律樂器','風琴','結他','低音','弦樂','合奏','銅管','簧管','笛','合成主音','合成背景','合成效果','民族樂器','敲擊','音效'];
const TRK_COLORS=['#f59e0b','#c084fc','#f472b6','#22d3ee','#a3e635','#fb7185','#fbbf24'];
function trackZh(name,program){ const n=(name||'').trim(); if(TRK_ZH[n]) return TRK_ZH[n];
  if(n && !/^(track|音軌|piano \(ai)/i.test(n)) return n; return GM_FAMILY[Math.floor((program||0)/8)]||'樂器'; }
function loadTracks(tracks, keepArr){
  S.scratch=false; $('modeSeg').querySelector('[data-mode=raw]').disabled=false;
  if(!keepArr && S.arr){ S.arr.parts=(S.arr.parts||[]).filter(p=>!p.user); delete S.arr.clefs; }
  if(!keepArr){ S.mute=new Set(); if($('btnMute')) $('btnMute').innerHTML='🎚<span class="mtxt"> 播邊啲</span>'; S.kbView=null; S.kbManual=false; S.arrMelody=null; S.chordOverride=null; S.chordB=null; S.marks={}; S.keyCh={}; S.layout={bars:S.layout.bars||0, lines:{}};
    const pi=S.pendingImport; S.pendingImport=null;   // 匯入 MusicXML：反覆記號、轉調、每行小節數照返原譜
    S.importChords=null; S.importClefs=null; S.importMidClefs=null; S.importTimeChanges=null; S.importBarLens=null; S.importOttavas=null; S.importHairpins=null; S.importExprs=null; S.importSections=null; S.alignMap=null; if(window.Masterclass) Masterclass.syncTopButtonState(); if(window.DemoMixer && typeof DemoMixer.onNewScoreLoaded==='function') DemoMixer.onNewScoreLoaded(); S.pendingApp=pi&&pi.app||null; if(pi){ if(pi.marks) S.marks=pi.marks; if(pi.keyChanges) S.keyCh=pi.keyChanges; if(pi.lineCounts) S.layout={bars:0, lines:pi.lineCounts}; if(pi.harmonies && pi.harmonies.length) S.importChords=pi.harmonies; if(pi.clefs) S.importClefs=pi.clefs; if(pi.midClefs) S.importMidClefs=pi.midClefs; if(pi.timeChanges) S.importTimeChanges=pi.timeChanges; if(pi.barLens) S.importBarLens=pi.barLens; if(pi.ottavas && pi.ottavas.length) S.importOttavas=pi.ottavas; if(pi.hairpinSpans && pi.hairpinSpans.length) S.importHairpins=pi.hairpinSpans; if(pi.exprs && pi.exprs.length) S.importExprs=pi.exprs; if(pi.sections && pi.sections.length) S.importSections=pi.sections; }
    if($('lineBars')) $('lineBars').value=String(S.layout.bars||0); }   // 新歌：唔再用之前編曲嘅旋律 / 和弦
  const activeT=tracks.filter(t=>t.notes.length);
  const isPnoT=t=>!t.drum && (/piano|鋼琴|keyboard|klavier|right hand|left hand/i.test(t.name||'') || ((t.program||0)<8 && !/vocal|sing|guitar|violin|cello|bass|drum|flute|sax|trumpet|string|other/i.test(t.name||'')));
  S.tracks=activeT.map((t,i)=>{
    const defRole=t.drum?'staff':(activeT.length>1?(isPnoT(t)?'piano':'staff'):'piano');
    return {...t, zh:t.zh||trackZh(t.name,t.program), role:t.role||defRole, color:TRK_COLORS[i%TRK_COLORS.length]};
  });
  S.opts.shift=0; showEmpty(false); $('job').classList.remove('show'); renderTrackPanel(); applyTracks(false);
  if(!keepArr && S.pendingApp) applyAppSettings(S.pendingApp); S.pendingApp=null;
  if(window.LibSearch) LibSearch.onScoreLoaded();
  if(window.VocalSinger) VocalSinger.onScoreLoaded();
}
// 「播邊啲」同「PDF 印邊啲」用樂器名記低（匯入之後次序可能唔同）
function staffKeyOf(label){ if(label==='RH'||label==='LH') return label; const i=(S.arr&&S.arr.parts||[]).findIndex(p=>p.label===label); return i>=0?'P'+i:null; }
function staffLabelOf(k){ if(k==='RH'||k==='LH') return k; const p=(S.arr&&S.arr.parts||[])[+String(k).slice(1)]; return p?p.label:null; }
function applyAppSettings(a){ if(!S.arr || !a) return;
  if(Array.isArray(a.mute)){ S.mute=new Set(a.mute.map(staffKeyOf).filter(Boolean)); if(S.mute.size) MuteUI.apply(); }
  if(Array.isArray(a.pdfHide)) S.pdfHide=new Set(a.pdfHide.map(staffKeyOf).filter(Boolean));
  if(a.metronome!=null && $('metro')){ S.metronome=!!a.metronome; $('metro').checked=S.metronome; }
  if(a.fingerMode && ['smart','all','orig','off'].includes(a.fingerMode)){ S.show.fingerMode=a.fingerMode; S.show.finger=a.fingerMode!=='off'; if($('fingerMode')) $('fingerMode').value=a.fingerMode; renderScore(); }
  if(a.jianpu && typeof Jianpu!=='undefined') Jianpu.setPrefs(a.jianpu);
  if(Array.isArray(a.sections) && a.sections.length && S.arr){ S.arr.sections=JSON.parse(JSON.stringify(a.sections)); renderScore(); }
  if(a.alignMap && Array.isArray(a.alignMap.beats) && a.alignMap.beats.length>=2){ S.alignMap=a.alignMap; if(window.Masterclass) Masterclass.syncTopButtonState(); }
  const bits=[]; if(a.swing) bits.push('Swing '+Math.round(a.swing*100)+'%'); if(a.pianoVol) bits.push('鋼琴音量 '+a.pianoVol+' dB'); if((a.parts||[]).some(p=>p.vol!==-6)) bits.push('樂器音量');
  if(a.accPref&&a.accPref!=='auto') bits.push(a.accPref==='flat'?'♭ 為主':'♯ 為主'); if(S.mute.size) bits.push('播邊啲'); if(S.pdfHide&&S.pdfHide.size) bits.push('PDF 印邊啲'); if(S.alignMap) bits.push('大師對齊表');
  if(bits.length) setTimeout(()=>{ $('tstat').textContent+=' · 還原咗設定：'+bits.join('、'); },60); }
function loadRaw(raw){ loadTracks([{name:'Piano',program:0,notes:raw}]); }
// 按每條 track 嘅角色，重新組合「鋼琴譜用嘅音符」同「分析節拍用嘅全部音符」
function applyTracks(keepPos){
  const on=S.tracks.filter(t=>t.role!=='off');
  // 「鋼琴右手（單手旋律）」：成條聲部放入鋼琴右手，唔理分手點（例如掃描出嚟只有一條「Voice」）
  S.rawOrig=S.tracks.filter(t=>t.role==='piano'||t.role==='both'||t.role==='rh').flatMap(t=>t.role==='rh'?t.notes.map(n=>(n.hand==='r'?n:(n.hand='r',n))):t.notes).sort((a,b)=>a.start-b.start);
  const mg=S.fixed?0:S.opts.merge;   // 匯入樂譜：每粒音都係準確嘅，唔使合併斷音
  S.raw=Core.mergeFragments(S.rawOrig,mg);
  S.allRaw=Core.mergeFragments(on.flatMap(t=>t.notes).sort((a,b)=>a.start-b.start),mg);
  if(!S.allRaw.length){ S.allRaw=Core.mergeFragments(S.tracks.flatMap(t=>t.notes).sort((a,b)=>a.start-b.start),mg); }
  const pitchedOn=on.filter(t=>!t.drum);
  S.keyRaw=Core.mergeFragments((pitchedOn.length?pitchedOn:S.tracks.filter(t=>!t.drum)).flatMap(t=>t.notes).sort((a,b)=>a.start-b.start),mg);
  reanalyze(keepPos);
}
function renderTrackPanel(){
  // 得一條聲部、但唔係鋼琴（例如掃描出嚟淨係一條「Voice」）都要顯示，等你改做鋼琴右手
  const many=S.tracks.length>1 || (S.tracks.length===1 && S.tracks[0].role!=='piano'); $('trkMenu').style.display=many?'':'none'; if(!many) return;
  const box=$('trkList'); box.innerHTML='';
  S.tracks.forEach((t,i)=>{
    const row=document.createElement('div'); row.className='trk';
    row.innerHTML=`<i style="background:${t.role==='off'?'#555':t.role==='piano'?'#34d399':t.role==='play'?'#8b95a1':t.color}"></i><div><input value="${t.zh.replace(/"/g,'&quot;')}" title="樂器名（可以改）"><small>${t.notes.length} 粒音${t.name&&t.name!==t.zh?' · '+t.name:''}</small></div>
      <select>${t.drum?'<option value="staff">獨立一行（鼓譜）</option>':'<option value="piano">鋼琴譜</option><option value="rh">鋼琴右手（單手旋律）</option><option value="both">鋼琴譜＋獨立一行</option><option value="staff">獨立一行</option>'}<option value="play">只播放（唔顯示）</option><option value="off">靜音＋隱藏</option></select>`;
    const sel=row.querySelector('select'); sel.value=t.role;
    sel.onchange=()=>{ if(t.role==='rh' && sel.value!=='rh') for(const n of t.notes) if(n._hand0!==undefined){ n.hand=n._hand0; } 
      if(sel.value==='rh') for(const n of t.notes) if(n._hand0===undefined) n._hand0=n.hand??null;
      t.role=sel.value; renderTrackPanel(); applyTracks(true); };
    const inp=row.querySelector('input'); inp.onchange=()=>{ t.zh=inp.value.trim()||t.zh; if(t.role==='staff'||t.role==='both') rearrange(true); };
    box.appendChild(row);
  });
}
document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{ const k=b.dataset.preset;
  for(const t of S.tracks){ if(t.drum){ t.role=(k==='split')?'staff':'play'; continue; } if(k==='piano') t.role='piano'; else if(k==='split') t.role='staff'; else t.role=/vocal|singing|人聲/i.test(t.name+t.zh)?'both':'piano'; }
  renderTrackPanel(); applyTracks(true); });
$('btnTrk').onclick=e=>{ e.stopPropagation(); $('trkMenu').classList.toggle('open'); };
$('trkPop').onclick=e=>e.stopPropagation();
document.addEventListener('click',()=>$('trkMenu').classList.remove('open'));
function reanalyze(keepPos){
  if(S.scratch){ if(S.arr && S.opts.bpm){ S.arr.bpm=S.opts.bpm; S.an=Core.linearAnalysis([], S.arr.bpm, S.arr.B, S.arr.key); $('bpm').value=S.arr.bpm; buildPart(); renderScore(); } return; }
  const q=keepPos&&S.arr?curQ():0;
  stopAll();
  if(S.dirty && !S.discardOK && !confirm('呢個改動會重新編排成份譜，你喺「編輯譜」做嘅修改會冇咗。確定繼續？')){ $('bpm').value=S.arr.bpm; return; }
  if(S.dirty) S.discardOK=true;
  const src0=S.allRaw&&S.allRaw.length?S.allRaw:S.raw;
  S.an = S.fixed ? Core.linearAnalysis(S.keyRaw&&S.keyRaw.length?S.keyRaw:src0, S.opts.bpm||S.fixed.bpm, S.opts.B, S.fixed.key) : Core.analyze(src0,{bpm:S.opts.bpm, beatsPerBar:S.opts.B, downbeatShift:S.opts.shift, keyNotes:S.keyRaw});
  $('bpm').value=S.an.bpm; $('bpm').title=S.opts.bpm?'手動設定':'自動偵測';
  $('keysel').options[0].textContent='自動（'+S.an.key.name.replace(/m$/,' 小調').replace(/^([A-G][#b]?)$/,'$1 大調')+'）';
  rearrange(false); if(q) seekQ(q);
}
// 匯入嘅 MusicXML：力度記號同圓滑線照原譜放返
function applyImportedMarks(arr){
  const all=arr.rh.concat(arr.lh);
  if(all.some(n=>n.dyn0)){ arr.dyn=arr.dyn.map(()=>null); for(const n of all) if(n.dyn0) n.dynMark=n.dyn0; }
  arr.slurs=[];
  for(const h of [arr.rh,arr.lh]){ let open=null; for(const n of h.slice().sort((a,b)=>a.s-b.s)){
    if(n.slur==='start' && !open) open=n; else if(n.slur==='stop' && open){ arr.slurs.push({a:open.id,b:n.id}); open=null; } } }
  Core.layoutBars(arr, true);
}
// 旋律來源：右手；冇右手（例如只寫咗小提琴）就用最高嗰行樂器
function melodyNotes(a){ if(a.rh.length) return a.rh; const med=p=>{ const x=p.notes.map(n=>n.pitch).sort((u,v)=>u-v); return x[x.length>>1]||0; };
  const pt=(a.parts||[]).filter(p=>!p.drum && p.notes.length).sort((x,y)=>med(y)-med(x))[0]; return pt?pt.notes:a.lh; }
// 琴鍵範圍、圖例、匯出掣（改咗樂器 / 音符之後都要更新）
function flashT(t){ $('tstat').textContent=t; }

/* ==================== v75 全域電腦 MIDI 聲音控制（淨聽真琴＋廣東話老師旁白，跨模式同步並永久記憶） ==================== */
const MidiSoundPref=(()=>{
  const LS_ECHO='os.midiEcho.v75';
  const LS_MUTE_ALL='os.muteComputerMidi.v75';
  let midiEcho=(()=>{ try{ return localStorage.getItem(LS_ECHO)==='1'; }catch(e){ return false; } })(); // 預設關閉：電鋼琴彈奏零電腦疊聲
  let muteAll=(()=>{ try{ return localStorage.getItem(LS_MUTE_ALL)==='1'; }catch(e){ return false; } })();
  const listeners=new Set();

  function applyToneMute(){
    try{
      if(typeof Tone!=='undefined' && Tone.getDestination){
        Tone.getDestination().mute = !!muteAll;
      }
    }catch(e){}
  }

  function syncUI(){
    const bm=$('btnMuteMidi');
    if(bm){
      bm.classList.toggle('muted', muteAll);
      bm.textContent = muteAll ? '🔇 淨聽真琴' : '🎹 MIDI聲：開';
      bm.title = muteAll
        ? '目前靜音全部電腦 MIDI 琴聲（只保留廣東話老師旁白同你部真鋼琴聲）；點一下恢復電腦 MIDI 播放'
        : '點一下靜音全部電腦 MIDI 琴聲（淨係聽你部真鋼琴＋廣東話老師旁白，唔會熄走老師把聲！）';
    }
    ['edMidiSnd','kbMidiSnd','scMidiSnd','prMidiSnd'].forEach(id=>{
      const el=$(id);
      if(el) el.checked = !!midiEcho;
    });
    const pmBtn=$('prMuteMidiBtn');
    if(pmBtn){
      pmBtn.classList.toggle('warn', muteAll);
      pmBtn.textContent = muteAll ? '🔇 淨聽真琴：開' : '🎹 電腦MIDI：開';
    }
    const flBtn=$('prFlMuteMidi');
    if(flBtn){
      flBtn.classList.toggle('warn-on', muteAll);
      flBtn.textContent = muteAll ? '🔇 淨聽真琴' : '🎹 MIDI聲';
    }
    for(const fn of listeners){ try{ fn({midiEcho, muteAll}); }catch(e){} }
  }

  function setMidiEcho(on){
    midiEcho=!!on;
    try{ localStorage.setItem(LS_ECHO, midiEcho?'1':'0'); }catch(e){}
    syncUI();
  }

  function setMuteComputerMidi(muted){
    muteAll=!!muted;
    try{ localStorage.setItem(LS_MUTE_ALL, muteAll?'1':'0'); }catch(e){}
    applyToneMute();
    syncUI();
    flashT(muteAll
      ? '🔇 已靜音電腦全部 MIDI 琴聲：而家淨係會聽到你部真鋼琴聲＋廣東話老師旁白！'
      : '🎹 已恢復電腦 MIDI 琴聲播放');
  }

  function toggleMuteComputerMidi(){ setMuteComputerMidi(!muteAll); }

  if($('btnMuteMidi')) $('btnMuteMidi').onclick=toggleMuteComputerMidi;
  ['edMidiSnd','kbMidiSnd'].forEach(id=>{
    const el=$(id);
    if(el){
      el.checked=midiEcho;
      el.addEventListener('change', e=>setMidiEcho(e.target.checked));
    }
  });
  applyToneMute();
  syncUI();

  return {
    get midiEcho(){ return midiEcho; },
    get muteComputerMidi(){ return muteAll; },
    setMidiEcho,
    setMuteComputerMidi,
    toggleMuteComputerMidi,
    applyToneMute,
    syncUI,
    onChange(fn){ if(typeof fn==='function') listeners.add(fn); }
  };
})();
window.MidiSoundPref=MidiSoundPref;

function refreshChrome(light){ if(!S.arr) return; document.body.classList.toggle('scratch', !!S.scratch);
  if(S.arr.accPref==null && S.opts.accPref) S.arr.accPref=S.opts.accPref; $('accPref').value=S.arr.accPref||'auto';
  if(S.arr.pianoVol==null && S.opts.pianoVol!=null) S.arr.pianoVol=S.opts.pianoVol;
  if(S.arr.swing==null && S.opts.swing) S.arr.swing=S.opts.swing; { const sw=$('swing'), v=String(S.arr.swing||0); if(![...sw.options].some(o=>o.value===v)) sw.add(new Option('Swing '+Math.round(S.arr.swing*100)+'%', v)); sw.value=v; }
  const vis=(S.arr.parts||[]).filter(p=>!p.hidden && !p.drum);
  const allP=[];
  for(const n of S.arr.rh.concat(S.arr.lh,...vis.map(p=>p.notes))){
    if(n && n.pitch!=null) allP.push(n.pitch);
    if(n && n.grace) for(const g of n.grace) if(g && g.pitch!=null) allP.push(g.pitch);
  }
  if(!allP.length) allP.push(60);
  const autoKb=computeIdealKbRange(allP);
  S.kb=(S.kbManual && S.kbView)?{...S.kbView}:{...autoKb}; kbLabel();
  $('legend').innerHTML='<span><i style="background:var(--rh)"></i>右手</span><span><i style="background:var(--lh)"></i>左手</span>'+vis.map(p=>`<span><i style="background:${p.color}"></i>${String(p.label).replace(/</g,'&lt;')}</span>`).join('');
  if(light) return;
  $('btnExport').disabled=false; $('modeSeg').querySelector('[data-mode=audio]').disabled=!audioEl.getAttribute('src');
  $('modeSeg').querySelector('[data-mode=raw]').disabled=!!S.scratch;
  if(S.mode==='audio' && !audioEl.getAttribute('src')) setMode('score',true);
  if(S.mode==='raw' && S.scratch) setMode('score',true); }
function rearrange(keepPos){
  if(S.scratch) return;   // 自己由零寫嘅譜：冇原始錄音可以重新編排
  if(S.dirty && !S.discardOK){
    if(!confirm('呢個改動會重新編排成份譜，你喺「編輯譜」做嘅修改會冇咗。\n\n（想保留修改：先撳「取消」，再用「匯出 → MusicXML」儲起佢。）\n\n確定繼續？')){
      S.level=S.arr.level; refreshLevelUI(); $('bpm').value=S.arr.bpm; return; } }
  S.discardOK=false; S.dirty=false; Ed.reset();
  const q=keepPos?curQ():0; const was=S.playing; if(was) pause();
  const userParts=((S.arr&&S.arr.parts)||[]).filter(p=>p.user);   // 自己加嘅樂器（例如大提琴）重新編排都保留
  const src=S.allRaw&&S.allRaw.length?S.allRaw:S.raw; let maxQ=0; for(const n of src){ const e=(S.an.linear&&n.qe!=null?n.qe:Math.round(S.an.qOf(n.end)*4)/4)-0.01; if(e>maxQ) maxQ=e; }
  const o={split:S.opts.split, key:S.opts.key, pedal:S.pedal, minQ:maxQ, meter:S.opts.meterB===S.opts.B && S.opts.meter!==undefined ? S.opts.meter : S.fixed&&S.fixed.meter&&S.opts.B===S.fixed.B?S.fixed.meter:null,
    chords:S.chordOverride && (S.chordB!=null ? S.chordB===S.opts.B : (S.fixed && S.opts.B===S.fixed.B)) && !S.opts.key ? S.chordOverride : null};
  const keepClefs=(S.arr&&S.arr.clefs) || (S.fixed && S.importClefs ? S.importClefs : null);
  const keepMidClefs=(S.arr&&S.arr.midClefs) || (S.fixed && S.importMidClefs ? S.importMidClefs : null);
  const keepTC=(S.arr&&S.arr.timeChanges) || (S.fixed && S.importTimeChanges ? S.importTimeChanges : null);
  const keepBL=(S.arr&&S.arr.barLens) || (S.fixed && S.importBarLens ? S.importBarLens : null);
  const keepOtt=(S.arr&&S.arr.ottavas) || (S.fixed && S.importOttavas ? S.importOttavas : null);
  for(let l=1;l<=5;l++){ const a=Core.arrange(S.raw,S.an,l,o); S.counts[l]=a.rh.length+a.lh.length; if(l===S.level) S.arr=a; $('cnt'+l).textContent=S.counts[l]+' 粒音'; }
  if(keepClefs) S.arr.clefs=JSON.parse(JSON.stringify(keepClefs));
  if(keepMidClefs) S.arr.midClefs=JSON.parse(JSON.stringify(keepMidClefs));
  let needRelayout=false;
  if(keepTC && Object.keys(keepTC).length && keepBL && keepBL.length && (!S.opts.meterB || S.opts.B===S.fixed.B)){
    S.arr.timeChanges=JSON.parse(JSON.stringify(keepTC));
    S.arr.barLens=keepBL.slice();
    S.arr.totalBars=keepBL.length;
    S.arr.minBars=keepBL.length;
    needRelayout=true;
  }
  if(keepOtt && keepOtt.length){
    S.arr.ottavas=keepOtt.map(ot=>({s0:Math.round(ot.q0*4), s1:Math.max(Math.round(ot.q0*4)+2, Math.round(ot.q1*4)), staff:ot.staff||1, dir:ot.dir||'up'}));
    needRelayout=true;
  }
  if(S.fixed && S.importHairpins && S.importHairpins.length){
    S.arr.hairpinSpans=S.importHairpins.map(h=>({s0:Math.round(h.q0*4), s1:Math.max(Math.round(h.q0*4)+2, Math.round(h.q1*4)), t:h.t, staff:h.staff||1}));
  }
  if(S.fixed && S.importExprs && S.importExprs.length){
    S.arr.exprs=S.importExprs.map(ex=>({s:Math.round(ex.q*4), staff:ex.staff||1, text:ex.text, place:ex.place||'below'}));
  } else if(!S.arr.exprs){ S.arr.exprs=[]; }
  if(S.fixed && S.importSections && S.importSections.length){ S.arr.sections=JSON.parse(JSON.stringify(S.importSections)); } else if(!S.arr.sections){ S.arr.sections=[]; }
  if(S.fixed && S.level===5) applyImportedMarks(S.arr);
  else if(needRelayout) Core.layoutBars(S.arr, true);
  S.arr.parts=(S.tracks||[]).filter(t=>t.role==='staff'||t.role==='both'||t.role==='play').map(t=>({...Core.arrangePart(Core.mergeFragments(t.notes,S.fixed||t.drum?0:S.opts.merge),S.an,t.role==='play'?5:S.level,S.arr.totalBars,S.arr.B,t.program,!!t.drum),
    label:t.zh, short:t.zh.slice(0,2), program:t.program, color:t.color, name:t.name, hidden:t.hiddenStaff??(t.role==='play'), drum:!!t.drum, vol:t.vol, inst:t.inst||undefined}));
  if(!S.raw.length && S.arr.parts.length){ const visCnt=S.arr.parts.filter(p=>!p.hidden).reduce((s,p)=>s+p.notes.length,0); $('cnt'+S.level).textContent=visCnt+' 粒音'; }
  if(userParts.length){ S.arr.parts.push(...userParts); Core.layoutBars(S.arr, !userParts.some(p=>p.notes.some(n=>n.e>S.arr.totalBars*S.arr.barSteps))); }
  linkHairpins(S.arr);
  refreshChrome(); syncTimesig();
  renderScore(); buildPart(); seekQ(q); if(was) play();
  const lyCnt=S.arr.rh.concat(S.arr.lh,...(S.arr.parts||[]).map(p=>p.notes||[])).filter(n=>n.ly&&n.ly.some(Boolean)).length;
  $('tstat').textContent=`${S.sourceLabel} · ${S.arr.key.name.replace(/m$/,' 小調').replace(/^([A-G][#b]?)$/,'$1 大調')} · ${S.arr.meter?S.arr.meter.beats+'/'+S.arr.meter.beatType:S.arr.B+'/4'} · ♩=${S.arr.bpm} · ${S.arr.totalBars} 小節`+(lyCnt?` · 歌詞 ${lyCnt} 字`:'');
  if(window.VocalSinger) VocalSinger.syncButtonUI();
}

/* ---------- 樂譜 ---------- */
// 撳譜上一粒音（唔係編輯模式）：由嗰度開始播
function seekToEl(el){ const sc=el&&el.startChar; if(sc==null||!S.abcMap) return; const m=S.abcMap.find(m=>sc<m.e && el.endChar>m.s); if(!m) return;
  const was=S.playing; const q=(Core.barStart(S.arr,m.bar)+m.piece.pos)/4; seekQ(toPlayQ(q)); highlight(toPlayQ(q)); $('fromBar').value=m.bar+1; if(was && !S.playing) play(); }
function scoreOpts(width){ return {keyChanges:S.keyCh||{}, title:S.title, workSubtitle:S.workSubtitle||'', composer:S.composer||'', subtitle:S.scratch?'':`Lv${S.level} ${Core.LEVELS[S.level].name}`, width, show:S.show, marks:S.marks, barsPerLine:S.layout.bars||0, lineCounts:S.layout.lines, celloMap:(window.CelloGuide && CelloGuide.active && (CelloGuide.showCodes || CelloGuide.showBowMarks))?CelloGuide.getScoreCodeMap():null}; }
// 播放用嘅「攤開」版本：有反覆 / 跳轉就跟播放次序，冇就係原本份譜
function PV(){ return S.play || S.arr; }
const playTotalQ=()=>S.play?S.play.totalQ:S.arr.totalQ;
// 播放位置（攤開咗）↔ 譜上位置
function toScoreQ(q){ if(!S.play) return q; const B=S.arr.B, k=Math.max(0,Math.floor(q/B)), b=S.play.order[Math.min(k,S.play.order.length-1)]; return b*B+(q-k*B); }
function toPlayQ(q){ if(!S.play) return q; const B=S.arr.B, b=Math.floor(q/B), k=S.play.order.indexOf(b); return k<0?q:k*B+(q-b*B); }
// 8va 虛線：由「8va」字一路畫到收尾嘅「┐」，兩頭對齊同一個高度
function drawOttavaLines(root){
  const NS='http://www.w3.org/2000/svg';
  const mk=(x1,y1,x2,y2,dash)=>{ const l=document.createElementNS(NS,'line'); l.setAttribute('class','ott-line');
    l.setAttribute('x1',x1); l.setAttribute('y1',y1); l.setAttribute('x2',x2); l.setAttribute('y2',y2); l.setAttribute('stroke','#111'); l.setAttribute('stroke-width','0.9');
    if(dash) l.setAttribute('stroke-dasharray','4 3'); return l; };
  root.querySelectorAll('svg').forEach(svg=>{
    svg.querySelectorAll('.ott-line').forEach(l=>l.remove());
    const texts=[...svg.querySelectorAll('text')].map(t=>({t, s:t.textContent.trim(), b:t.getBBox()}));
    for(const up of [true,false]){
      const starts=texts.filter(o=>o.s===(up?'8va':'8vb')).sort((a,c)=>a.b.x-c.b.x);
      const ends=texts.filter(o=>o.s===(up?'┐':'┘'));
      for(const st of starts){
        const same=o=>Math.abs((o.b.y+o.b.height/2)-(st.b.y+st.b.height/2))<70;
        const nextStart=starts.find(o=>o!==st && same(o) && o.b.x>st.b.x);
        const end=ends.filter(o=>!o.used && same(o) && o.b.x>st.b.x && (!nextStart || o.b.x<nextStart.b.x)).sort((a,c)=>a.b.x-c.b.x)[0];
        // 兩個字唔同高度嘅話，統一放喺較遠離五線譜嗰個高度
        let top= end ? (up?Math.min(st.b.y,end.b.y):Math.max(st.b.y,end.b.y)) : st.b.y;
        // 唔好同和弦名、踏板記號等撞埋：撞到就再推遠啲
        const xA=st.b.x, xB=end?end.b.x+end.b.width:st.b.x+st.b.width+14, h=st.b.height;
        const hit=t=>texts.some(o=>o!==st && o!==end && !/^(8v[ab]|[┐┘])$/.test(o.s) && o.b.width>0 &&
          o.b.x<xB+6 && o.b.x+o.b.width>xA-6 && o.b.y<t+h-2 && o.b.y+o.b.height>t+2);
        for(let k=0;k<4 && hit(top);k++) top+= up ? -(h+1) : (h+1);
        if(Math.abs(top-st.b.y)>0.5) st.t.setAttribute('transform',`translate(0,${top-st.b.y})`);
        const y= up ? top+st.b.height*0.38 : top+st.b.height*0.62;
        const x1=st.b.x+st.b.width+3, x2= end ? end.b.x+end.b.width*0.6 : x1+12;
        if(end){ end.used=true; end.t.style.display='none'; }
        if(x2>x1) svg.appendChild(mk(x1,y,x2,y,true));
        svg.appendChild(mk(x2,y,x2,up?y+6:y-6,false));
      }
      ends.filter(o=>!o.used).forEach(o=>o.t.style.display='none');
    }
  });
  fixFingeringCollisions(root);
  if(window.CelloGuide && CelloGuide.decorateSvg) CelloGuide.decorateSvg(root);
}
// v55 雙聲部指法防重疊引擎：當同一譜行有兩個聲部（如第 3 節左手 V:LH ＋ V:LH2）喺同拍各自標指法時，自動將上聲部指法整齊上移，杜絕數字疊埋一齊！
function fixFingeringCollisions(root){
  if(!root) return;
  const EXCL=/abcjs-(time|bar-number|ending|tuplet|title|composer|tempo|lyric|annotation|chord)/i;
  root.querySelectorAll('svg').forEach(svg=>{
    const items=[];
    svg.querySelectorAll('text').forEach(t=>{
      if(t.dataset && t.dataset.fgFixed) return;
      const s=(t.textContent||'').trim();
      if(!/^[1-5]$/.test(s)) return;
      const cls=String(t.getAttribute('class')||'');
      if(EXCL.test(cls)) return;
      if(t.closest && t.closest('.abcjs-time-signature,.abcjs-bar-number,.abcjs-ending,.abcjs-tuplet,.abcjs-title,.abcjs-composer,.abcjs-tempo,.abcjs-lyric,.abcjs-annotation,.abcjs-chord')) return;
      if(!/fingering/i.test(cls) && !(t.closest && t.closest('.abcjs-note'))) return;
      let b; try{ b=t.getBBox(); }catch(e){ return; }
      if(!b || b.width<=0 || b.height<=0) return;
      items.push({t, s, b, cx:b.x+b.width/2, cy:b.y+b.height/2, used:false});
    });
    for(let i=0;i<items.length;i++){
      if(items[i].used) continue;
      const cl=[items[i]]; items[i].used=true;
      for(let j=i+1;j<items.length;j++){
        if(items[j].used) continue;
        const a=items[i], c=items[j];
        const xTol=Math.max(11, (a.b.width+c.b.width)*0.85);
        const yTol=Math.max(11, Math.min(a.b.height, c.b.height)*0.9);
        if(Math.abs(a.cx-c.cx)<=xTol && Math.abs(a.cy-c.cy)<=yTol){
          cl.push(c); c.used=true;
        }
      }
      if(cl.length<2) continue;
      // DOM 次序中，上聲部（V:LH / V:RH）必定排喺下聲部（V:LH2 / V:RH2）之前：保留下聲部喺底，將上聲部順序整齊疊喺上面！
      const maxH=Math.max(...cl.map(x=>x.b.height));
      const stepY=Math.max(13, Math.ceil(maxH+2));
      for(let k=0;k<cl.length-1;k++){
        const dy=(cl.length-1-k)*stepY;
        const el=cl[k].t;
        const yAttr=el.getAttribute('y');
        if(yAttr!=null && yAttr!=='' && isFinite(+yAttr)){
          el.setAttribute('y', (+yAttr - dy).toFixed(2));
        } else {
          const prevTf=el.getAttribute('transform')||'';
          el.setAttribute('transform', (prevTf?prevTf+' ':'')+`translate(0,${(-dy).toFixed(2)})`);
        }
        if(el.dataset) el.dataset.fgFixed='1';
      }
      if(cl[cl.length-1].t.dataset) cl[cl.length-1].t.dataset.fgFixed='1';
    }
  });
}
function renderScore(){
  const paper=$('paper'); paper.parentElement.classList.toggle('lbedit', !!S.layoutEdit); const w=Math.max(500, Math.min(1170, paper.clientWidth||paper.parentElement.clientWidth-28));
  let so=scoreOpts(w); so.map=[]; let abc=Core.toABC(S.arr,so);
  S.abcMap=so.map; S.lines=so.lines;
  S.play=Core.hasFlow(S.marks)?Core.unroll(S.arr, Core.playOrder(S.arr.totalBars, S.marks)):null;
  S.abc=abc;
  const ropt={add_classes:true, staffwidth:w, responsive:'resize', paddingleft:0, paddingright:0, paddingtop:6,
    clickListener:(el,tn,cls,an,drag,ev)=>{ if(S.editing){ Ed.click(el,ev); return; } if(window.Practice && Practice.onScoreClick(el,ev)) return; if(window.Follower && Follower.onScoreClick(el,ev)) return; seekToEl(el); }};
  let vis; try{ vis=ABCJS.renderAbc('paper', abc, ropt)[0]; }
  catch(err){ // 安全網：繪製失敗（例如掃描錯咗嘅怪記號）→ 唔理轉調號、反覆記號再畫一次，唔好成份譜開唔到
    console.warn('樂譜繪製失敗，改用簡化版', err); so={...scoreOpts(w), keyChanges:{}, marks:{}}; so.map=[]; abc=Core.toABC(S.arr,so); S.abcMap=so.map; S.lines=so.lines; S.abc=abc;
    vis=ABCJS.renderAbc('paper', abc, ropt)[0]; setTimeout(()=>{ $('tstat').textContent='⚠ 有啲轉調 / 反覆記號畫唔到，暫時唔顯示（音符冇郁）'; },50); }
  S.visual=vis; S.hl=-1; drawOttavaLines($('paper')); makeCursor(); Ed.paint(); lineBoxes();
  buildCursorMap(vis);
  if(window.Practice) Practice.onScoreRender();
  if(window.Follower) Follower.onScoreRender();
  if(window.Annotator) Annotator.onScoreRender();
  if(window.SetlistPdf) SetlistPdf.onScoreLoaded();
  if(window.HubTour) HubTour.onScoreLoaded();
  if(window.GhostHands && GhostHands.onScoreReady) GhostHands.onScoreReady();
  if(window.MemoryStage && MemoryStage.onScoreLoaded) MemoryStage.onScoreLoaded();
  if(window.CelloGuide && CelloGuide.onScoreRender) CelloGuide.onScoreRender();
}
// 逐行調：每行右上角一個細格，打數字 = 呢行放幾多個小節
function lineBoxes(){
  const sheet=$('paper').parentElement; sheet.querySelectorAll('.lbox').forEach(x=>x.remove());
  sheet.classList.toggle('lbedit', !!(S.lines && S.layoutEdit));
  if(!S.lines || !S.layoutEdit) return; const svg=$('paper').querySelector('svg'); if(!svg) return; const sr=sheet.getBoundingClientRect();
  // 最頂：「全部行」一次過設定（之後再逐行微調）
  const all=document.createElement('label'); all.className='lbox all'; all.style.top='6px'; all.style.right='8px';
  all.innerHTML=`全部行<select>${['<option value="0">自動</option>'].concat(Array.from({length:16},(_,i)=>`<option ${S.layout.bars===i+1?'selected':''}>${i+1}</option>`)).join('')}</select>小節`;
  all.querySelector('select').onchange=e=>{ S.layout.bars=+e.target.value; S.layout.lines={}; $('lineBars').value=String(S.layout.bars); renderScore(); };
  sheet.appendChild(all);
  S.lines.forEach((ln,i)=>{ const els=[...svg.querySelectorAll('.abcjs-l'+i)].filter(e=>e.getBoundingClientRect().height>0); if(!els.length) return;
    const top=Math.min(...els.map(e=>e.getBoundingClientRect().top)), bot=Math.max(...els.map(e=>e.getBoundingClientRect().bottom));
    const box=document.createElement('label'); box.className='lbox'; box.style.top=Math.max(i?0:62,(top+bot)/2-sr.top-28)+'px'; box.style.right='8px';
    box.innerHTML=`第 ${i+1} 行<input type="number" min="1" max="16" value="${ln.length}">小節${S.layout.lines[i]?' <a href="#" title="呢行變返跟「全部行」">↺</a>':''}`;
    const inp=box.querySelector('input'); inp.onchange=()=>{ const v=Math.max(1,Math.min(16,Math.round(+inp.value)||ln.length)); S.layout.lines[i]=v; renderScore(); };
    const a=box.querySelector('a'); if(a) a.onclick=e=>{ e.preventDefault(); delete S.layout.lines[i]; renderScore(); };
    sheet.appendChild(box); }); }
$('lineBars').onchange=()=>{ S.layout.bars=+$('lineBars').value; S.layout.lines={}; if(S.arr) renderScore(); };
$('lineEdit').onchange=()=>{ S.layoutEdit=$('lineEdit').checked; if(S.arr) renderScore(); };
let lastEls=[], cursorLine=null;
function makeCursor(){
  const svg=$('paper').querySelector('svg'); if(!svg) { cursorLine=null; return; }
  cursorLine=document.createElementNS('http://www.w3.org/2000/svg','line');
  cursorLine.setAttribute('class','abc-cursor'); cursorLine.setAttribute('stroke-linecap','round');
  svg.appendChild(cursorLine);
}
// 播放紅線：用返份譜自己嘅「小節 + 拍」位置對上每粒音符嘅 x 座標（唔再靠 abcjs 嘅毫秒計時：
// abcjs 會自己展開反覆，同我哋嘅播放次序 / 速度唔一定一致，紅線就會走快咗或者跳錯位）
function buildCursorMap(vis){ S.cmap=[]; const eg=vis&&vis.engraver; if(!eg || !S.abcMap) return; const byQ=new Map();
  eg.staffgroups.forEach((sg,gi)=>{ let top=1e9, bot=-1e9; for(const st of sg.staffs){ top=Math.min(top, st.topLine); bot=Math.max(bot, st.bottomLine); }
    for(const v of sg.voices) for(const c of v.children){ const ae=c.abcelem; if(!ae || ae.startChar==null || !c.elemset || !c.elemset.length) continue;
      const m=S.abcMap.find(m=>ae.startChar<m.e && ae.endChar>m.s); if(!m || m.piece.tiedFrom) continue;
      let x=null, w=0; for(const el of (c.heads&&c.heads.length?c.heads.map(h=>h.graphelem):c.elemset)){ if(!el||!el.getBBox) continue; try{ const b=el.getBBox(); if(!b.width) continue; if(x==null||b.x<x){ x=b.x; w=b.width; } }catch(e){} }
      if(x==null) continue; const q=(Core.barStart(S.arr,m.bar)+m.piece.pos)/4, k=gi+':'+q.toFixed(4);
      let o=byQ.get(k); if(!o){ o={q, x, w, top:top-12, bot:bot+12, gi, els:[]}; byQ.set(k,o); } o.x=Math.min(o.x,x); o.els.push(...c.elemset); } });
  S.cmap=[...byQ.values()].sort((a,b)=>a.q-b.q||a.gi-b.gi);
  // 每行最右邊（行尾小節線附近）
  S.cmapEnd={}; eg.staffgroups.forEach((sg,gi)=>{ S.cmapEnd[gi]=(sg.startx||0)+(sg.w||0); }); }
function highlight(q){
  const M=S.cmap||[]; if(!M.length) return; q=toScoreQ(q);
  let lo=0, hi=M.length-1, idx=-1; while(lo<=hi){ const m=(lo+hi)>>1; if(M[m].q<=q+1e-6){ idx=m; lo=m+1; } else hi=m-1; }
  if(cursorLine){
    const ev=M[Math.max(0,idx)], nx=M[Math.max(0,idx)+1];
    if(ev){ let x=ev.x;
      if(idx>=0 && nx && nx.q>ev.q){ const f=Math.min(1,Math.max(0,(q-ev.q)/(nx.q-ev.q)));
        if(nx.gi===ev.gi) x=ev.x+(nx.x-ev.x)*f; else { const endX=S.cmapEnd[ev.gi]||ev.x+ev.w+20; x=ev.x+(Math.max(ev.x+ev.w+6,endX-8)-ev.x)*f; } }
      cursorLine.setAttribute('x1',x); cursorLine.setAttribute('x2',x); cursorLine.setAttribute('y1',ev.top); cursorLine.setAttribute('y2',ev.bot);
      cursorLine.style.display=''; } }
  if(idx!==S.hl){
    S.hl=idx; lastEls.forEach(el=>el.classList.remove('hl')); lastEls=[];
    if(idx>=0){ const qq=M[idx].q; for(const o of M) if(Math.abs(o.q-qq)<1e-6) for(const el of o.els) if(el&&el.classList){ el.classList.add('hl'); lastEls.push(el); } }
  }
  if(S.playing && S.arr){
    const barIdx=Math.max(0, Math.min((S.arr.totalBars||1)-1, Core.barOfStep(S.arr, q*4).bar));
    ensureSystemView(barIdx, { q });
  }
}
// v56 雙手大譜表「整行＋預覽下一行」智能自動捲譜引擎
// • 永遠以完整大譜表橫行（同時包埋右手＋左手，就算左手全休止冇音符都會完整計入）作單位，絕唔會淨係 show 右手而切走左手
// • 確保當前橫行＋下一橫行完整可見，並自動將已彈完兩行以前嘅舊譜向上捲走騰出視線空間（全螢幕可保留上一行作參照，上兩行自動收走）
function getScoreSystems(){
  const wrap=$('scoreWrap'), svg=$('paper') && $('paper').querySelector('svg');
  if(!wrap || !svg || !S.lines || !S.lines.length) return [];
  const wr=wrap.getBoundingClientRect(), sr=svg.getBoundingClientRect();
  if(!wr.height || !sr.height) return [];
  const vb=svg.viewBox && svg.viewBox.baseVal;
  const vbY=vb && vb.height ? vb.y : 0;
  const scaleY=(vb && vb.height) ? (sr.height / vb.height) : 1;
  const eg=S.visual && S.visual.engraver;
  const sgs=(eg && eg.staffgroups) || [];
  const scroll0=wrap.scrollTop;
  const out=[];
  S.lines.forEach((bars, li)=>{
    let top=Infinity, bot=-Infinity;
    // 1. 先由 abcjs staffgroup 讀取整行所有譜表（必包齊 RH＋LH 兩行五線譜，即使左手冇音只有休止符都完整覆蓋！）
    const sg=sgs[li];
    if(sg && sg.staffs && sg.staffs.length){
      let svgTop=Infinity, svgBot=-Infinity;
      for(const st of sg.staffs){
        if(isFinite(st.topLine)) svgTop=Math.min(svgTop, st.topLine);
        if(isFinite(st.bottomLine)) svgBot=Math.max(svgBot, st.bottomLine);
      }
      if(isFinite(svgTop) && isFinite(svgBot)){
        top=Math.min(top, sr.top + (svgTop - 26 - vbY)*scaleY - wr.top + scroll0);
        bot=Math.max(bot, sr.top + (svgBot + 34 - vbY)*scaleY - wr.top + scroll0);
      }
    }
    // 2. 再聯集該行所有 SVG 元素（含高音加線、指法、和弦名、低音力度／踏板）
    svg.querySelectorAll('.abcjs-l'+li).forEach(el=>{
      if(el.classList && el.classList.contains('abc-cursor')) return;
      const r=el.getBoundingClientRect();
      if(r.height<=0 || r.width<=0) return;
      top=Math.min(top, r.top - wr.top + scroll0 - 6);
      bot=Math.max(bot, r.bottom - wr.top + scroll0 + 8);
    });
    if(isFinite(top) && isFinite(bot) && bot>top){
      out.push({ li, bars, top, bot, h:bot-top });
    }
  });
  return out;
}
let _sysScrollState={ li:-1, target:-1, at:0 };
function ensureSystemView(barIdx, opts={}){
  const wrap=$('scoreWrap'); if(!wrap) return false;
  const systems=getScoreSystems(); if(!systems.length) return false;
  const findSysIdx=b=>{
    let idx=systems.findIndex(s=>s.bars.includes(b));
    if(idx<0){ idx=0; for(let i=0;i<systems.length;i++) if(systems[i].bars[0]<=b) idx=i; }
    return idx;
  };
  const li=findSysIdx(barIdx);
  const H=wrap.clientHeight, curScroll=wrap.scrollTop, maxScroll=Math.max(0, wrap.scrollHeight - H);
  if(H<=60 || maxScroll<=4) return false;
  const PAD_TOP=10, PAD_BOT=26;
  const curSys=systems[li];
  const nextSys=(li+1<systems.length)?systems[li+1]:null;
  const prevSys=(li>0)?systems[li-1]:null;
  const prev2Sys=(li>=2)?systems[li-2]:null;

  // v61 循環防收埋保護（Loop-Safe Viewport Pinning）：
  // 正在 A-B 循環或組塊闖關時，絕唔可以將循環範圍前面嘅小節捲走收埋喺頂部！
  const loopRange=opts.loopRange || ((window.Practice && Practice.active && Practice.getLoopBarRange) ? Practice.getLoopBarRange() : null);
  let target=curScroll;

  if(loopRange && Array.isArray(loopRange) && loopRange.length>=2){
    const startLi=findSysIdx(loopRange[0]);
    const endLi=Math.max(startLi, findSysIdx(loopRange[1]));
    const loopTop=systems[startLi].top;
    const loopBot=systems[endLi].bot;
    const loopSpan=loopBot - loopTop;
    const availH=H - PAD_TOP - PAD_BOT;

    if(loopSpan <= availH){
      // 成個循環段一次過放得落畫面：將成段 [startLi..endLi] 穩穩鎖喺畫面內，循環期間絕唔向上捲走開頭幾小節！
      const startVisible=loopTop >= curScroll + PAD_TOP - 2;
      const endVisible=loopBot <= curScroll + H - PAD_BOT + 2;
      if(!opts.force && startVisible && endVisible) return false;
      target=(startLi===0 && loopBot <= H - PAD_BOT) ? 0 : Math.max(0, loopTop - PAD_TOP);
      if(loopBot > target + H - PAD_BOT) target=loopBot - (H - PAD_BOT);
      if(loopTop < target + PAD_TOP) target=loopTop - PAD_TOP;
      target=Math.max(0, Math.min(maxScroll, Math.round(target)));
      if(Math.abs(target - curScroll) < 6) return false;
      const now=performance.now();
      if(!opts.force && Math.abs(target - _sysScrollState.target) < 8 && (now - _sysScrollState.at) < 420) return false;
      _sysScrollState={ li, target, at:now };
      wrap.scrollTo({ top:target, behavior:opts.instant?'auto':'smooth' });
      return true;
    }

    // 若循環段超長（超過成個螢幕高度）：禁止將 loop 起點之後嘅行標做 staleTop，確保循環返轉頭時即時捲返起點！
    const loopNext=(li < endLi && nextSys) ? nextSys : null;
    const twoFitL=!!(loopNext && (loopNext.bot - curSys.top) <= availH);
    const curClippedL=(curSys.top < curScroll + PAD_TOP - 2) || (curSys.bot > curScroll + H - PAD_BOT + 2);
    const nextClippedL=!!(twoFitL && loopNext.bot > curScroll + H - PAD_BOT + 2);
    if(!opts.force && !curClippedL && !nextClippedL) return false;
    target=(li===startLi && startLi===0 && (!loopNext || loopNext.bot <= H - PAD_BOT)) ? 0 : Math.max(0, curSys.top - PAD_TOP);
    if(loopNext && twoFitL && loopNext.bot > target + H - PAD_BOT) target=loopNext.bot - (H - PAD_BOT);
    if(curSys.top < target + PAD_TOP) target=curSys.top - PAD_TOP;
    target=Math.max(0, Math.min(maxScroll, Math.round(target)));
    if(Math.abs(target - curScroll) < 6) return false;
    const now=performance.now();
    if(!opts.force && Math.abs(target - _sysScrollState.target) < 8 && (now - _sysScrollState.at) < 420) return false;
    _sysScrollState={ li, target, at:now };
    wrap.scrollTo({ top:target, behavior:opts.instant?'auto':'smooth' });
    return true;
  }

  // 非循環（直線全曲模式）：保持 v56 雙手大譜表「整行＋預覽下一行＋清走上兩行舊譜」邏輯
  const twoFit=!!(nextSys && (nextSys.bot - curSys.top) <= (H - PAD_TOP - PAD_BOT));
  const threeFit=!!(prevSys && ((nextSys?nextSys.bot:curSys.bot) - prevSys.top) <= (H - PAD_TOP - PAD_BOT));

  const curClipped=(curSys.top < curScroll + PAD_TOP - 2) || (curSys.bot > curScroll + H - PAD_BOT + 2);
  const nextClipped=!!(twoFit && nextSys.bot > curScroll + H - PAD_BOT + 2);
  const isLastBarOfLine=curSys.bars.length && barIdx===curSys.bars[curSys.bars.length-1];
  const shortLookahead=!!(nextSys && !twoFit && (curSys.top > curScroll + PAD_TOP + 24 || (isLastBarOfLine && nextSys.top > curScroll + H - 90)));
  const staleTop=!!(prev2Sys && prev2Sys.bot > curScroll + 20 && curScroll < maxScroll - 4);

  if(!opts.force && !curClipped && !nextClipped && !staleTop && !shortLookahead) return false;

  if(li===0){
    if(!nextSys || nextSys.bot <= H - PAD_BOT){
      target=0;
    } else if(twoFit){
      target=Math.min(Math.max(0, curSys.top - PAD_TOP), nextSys.bot - (H - PAD_BOT));
    } else {
      target=Math.max(0, curSys.top - PAD_TOP);
    }
  } else {
    if(threeFit){
      target=Math.max(0, prevSys.top - PAD_TOP);
    } else {
      target=Math.max(0, curSys.top - PAD_TOP);
    }
  }

  if(nextSys && twoFit && nextSys.bot > target + H - PAD_BOT){
    target=nextSys.bot - (H - PAD_BOT);
  }
  if(curSys.top < target + PAD_TOP){
    target=curSys.top - PAD_TOP;
  }
  if(curSys.h <= H - PAD_TOP - PAD_BOT && curSys.bot > target + H - PAD_BOT){
    target=curSys.bot - (H - PAD_BOT);
  }
  target=Math.max(0, Math.min(maxScroll, Math.round(target)));

  if(Math.abs(target - curScroll) < 6) return false;
  const now=performance.now();
  if(!opts.force && Math.abs(target - _sysScrollState.target) < 8 && (now - _sysScrollState.at) < 480) return false;
  _sysScrollState={ li, target, at:now };
  wrap.scrollTo({ top:target, behavior:opts.instant?'auto':'smooth' });
  return true;
}
window.getScoreSystems=getScoreSystems;
window.ensureSystemView=ensureSystemView;
let rsT=null; window.addEventListener('resize',()=>{ clearTimeout(rsT); rsT=setTimeout(()=>{ sizeCanvas(); if(S.arr) renderScore(); },250); });

/* ---------- 播放 ---------- */
let sampler=null, part=null, metroLoop=null, clickSynth=null;
// v80 柔和木魚節拍聲（直連底層音訊輸出，即使開啟「🔇 淨聽真琴」靜音電腦 MIDI 琴聲時，柔和木魚拍子仍清晰準時！）
function playSoftWoodblock(isDownbeat, audioTime){
  try{
    const rawCtx=(typeof Tone!=='undefined' && Tone.getContext) ? (Tone.getContext().rawContext || Tone.getContext()._context) : null;
    if(!rawCtx) return;
    if(rawCtx.state==='suspended') rawCtx.resume().catch(()=>{});
    const t=(typeof audioTime==='number' && isFinite(audioTime)) ? Math.max(rawCtx.currentTime, audioTime) : rawCtx.currentTime;
    const osc=rawCtx.createOscillator(), flt=rawCtx.createBiquadFilter(), gain=rawCtx.createGain();
    osc.type='triangle';
    const f0=isDownbeat ? 920 : 660;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0*0.62, t+0.038);
    flt.type='bandpass'; flt.frequency.setValueAtTime(isDownbeat?1100:800, t); flt.Q.value=2.4;
    const peak=isDownbeat ? 0.24 : 0.14;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t+0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t+0.045);
    osc.connect(flt); flt.connect(gain); gain.connect(rawCtx.destination);
    osc.start(t); osc.stop(t+0.055);
  }catch(e){}
}
window.playSoftWoodblock=playSoftWoodblock;

const T=()=>Tone.Transport;
let samplerReady=null;
/* iPad / iPhone 冇聲嘅三個原因：
   1. Safari 要喺「真正嘅一撳」入面先肯開聲；以前第一下觸控如果係捲動，就永遠等唔到 → 而家每次撳都試，直到開到為止，唔會卡死。
   2. 機身靜音掣 / 控制中心嘅「靜音模式」會靜音 Web Audio（但 <audio> 照出聲，所以錄音聽到、琴聲聽唔到）
      → 播一段無聲 <audio>，同埋設定 navigator.audioSession = playback，Safari 就當係媒體播放，唔理靜音掣。
   3. 錄完音 Safari 個聲音模式仲係「通話」（細聲、行聽筒）→ 錄完設返 playback。 */
const AudioUnlock=(()=>{
  let el=null, recHolds=0;
  function silentUrl(){ const sr=8000, n=1600, b=new ArrayBuffer(44+n*2), v=new DataView(b), w=(o,t)=>{ for(let i=0;i<t.length;i++) v.setUint8(o+i,t.charCodeAt(i)); };
    w(0,'RIFF'); v.setUint32(4,36+n*2,true); w(8,'WAVE'); w(12,'fmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,sr,true); v.setUint32(28,sr*2,true); v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,'data'); v.setUint32(40,n*2,true);
    return URL.createObjectURL(new Blob([b],{type:'audio/wav'})); }
  function session(t){ try{ if(navigator.audioSession && navigator.audioSession.type!==t) navigator.audioSession.type=t; }catch(e){} }
  function holdRecord(){ recHolds++; if(iOS && el && !el.paused){ try{ el.pause(); }catch(e){} } session('play-and-record'); }
  function releaseRecord(){ recHolds=Math.max(0, recHolds-1); if(recHolds===0) session('playback'); }
  const raw=()=>{ try{ return Tone.getContext().rawContext; }catch(e){ return null; } };
  const running=()=>{ const c=raw(); return !!c && c.state==='running'; };
  const iOS=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  // 必須喺撳嘅事件入面同步咁叫（中間唔可以 await）
  function kick(){
    if(recHolds<=0 && (!navigator.audioSession || navigator.audioSession.type!=='play-and-record')) session('playback');
    if(iOS && recHolds<=0){ try{ if(!el){ el=document.createElement('audio'); el.setAttribute('playsinline',''); el.setAttribute('x-webkit-airplay','deny'); el.loop=true; el.preload='auto'; el.src=silentUrl(); }
      if(el.paused){ const p=el.play(); if(p&&p.catch) p.catch(()=>{}); } }catch(e){} }
    try{ const p=Tone.start(); if(p&&p.catch) p.catch(()=>{}); }catch(e){}
    try{ const c=raw(); if(c && c.state!=='running'){ const p=c.resume(); if(p&&p.catch) p.catch(()=>{}); } }catch(e){} }
  // 等開聲，但最多等 1.5 秒（唔好卡死）
  function start(){ kick(); if(running()) return Promise.resolve(true); return Promise.race([Tone.start().then(()=>true).catch(()=>false), new Promise(r=>setTimeout(()=>r(running()),1500))]); }
  ['pointerdown','pointerup','touchend','click','keydown'].forEach(t=>document.addEventListener(t,()=>{ if(!running() || (iOS && recHolds<=0 && (!el || el.paused))) kick(); },{capture:true, passive:true}));
  document.addEventListener('visibilitychange',()=>{ if(document.hidden){ if(el) try{ el.pause(); }catch(e){} } });
  return {kick, start, session, holdRecord, releaseRecord, running, iOS};
})();
/* ==================== v88 跨平台統一咪高峰開咪引擎（徹底解決 iPad Safari 開唔到咪／0% 無聲／互相佔用） ==================== */
window.MicHelper = (() => {
  const STORE_GAIN = 'os.micPreampGain.v89';
  let activeOwner = null; // { owner, stop }
  const activeChains = new Set();
  const gainListeners = new Set();

  function isIOS() {
    return !!(typeof AudioUnlock !== 'undefined' && AudioUnlock.iOS);
  }

  function isMobile() {
    if (isIOS()) return true;
    try { return /Android|Mobile|Tablet/i.test(navigator.userAgent || ''); } catch (e) { return false; }
  }

  let preampGain = (() => {
    const def = isMobile() ? 6.0 : 2.5;
    try {
      const v = parseFloat(localStorage.getItem(STORE_GAIN) || '');
      return (isFinite(v) && v >= 1 && v <= 12) ? v : def;
    } catch (e) { return def; }
  })();

  function getPreampGain() { return preampGain; }

  function setPreampGain(val) {
    const g = Math.max(1, Math.min(12, Math.round((Number(val) || 1) * 2) / 2));
    preampGain = g;
    try { localStorage.setItem(STORE_GAIN, String(g)); } catch (e) {}
    for (const ch of activeChains) {
      try { ch.setGain(g); } catch (e) {}
    }
    for (const fn of gainListeners) {
      try { fn(g); } catch (e) {}
    }
    return g;
  }

  function onPreampChange(fn) {
    if (typeof fn === 'function') gainListeners.add(fn);
  }

  // v89 統一自動底噪追蹤器：自動適應房間冷氣／風扇底噪，令正常音量鋼琴喺 0.5–1 米外都清晰觸發而唔誤響！
  function createNoiseTracker(opts = {}) {
    const initRms = opts.initRms || 0.0012;
    const initDb = opts.initDb != null ? opts.initDb : -76;
    let noiseRms = initRms;
    let specDb = initDb;
    let frames = 0;

    function update(rms, freqBuf) {
      frames++;
      if (frames <= 24) {
        // 開咪頭 0.4 秒快速捕捉房間底噪
        const capRms = Math.min(0.02, Math.max(0.00015, rms));
        noiseRms = frames === 1 ? capRms : (noiseRms * 0.80 + capRms * 0.20);
      } else if (rms < noiseRms) {
        // 環境變靜時較快向下貼近新底噪
        noiseRms = noiseRms * 0.86 + Math.max(0.00012, rms) * 0.14;
      } else if (rms < noiseRms * 1.48) {
        // 只於接近底噪嘅安靜段極慢向上追蹤，絕唔將長音鋼琴當底噪！
        noiseRms = noiseRms * 0.992 + rms * 0.008;
      }

      if (freqBuf && freqBuf.length > 32) {
        // 抽樣 48 個頻率點取 30 百分位當頻譜底噪（dB），抗單音與和弦峰值干擾
        const samples = [];
        const lo = Math.max(4, Math.floor(freqBuf.length * 0.01));
        const hi = Math.min(freqBuf.length - 2, Math.floor(freqBuf.length * 0.35));
        const step = Math.max(1, Math.floor((hi - lo) / 48));
        for (let i = lo; i < hi; i += step) {
          const v = freqBuf[i];
          if (isFinite(v) && v > -135 && v < 0) samples.push(v);
        }
        if (samples.length >= 8) {
          samples.sort((a, b) => a - b);
          const p30 = samples[Math.floor(samples.length * 0.30)];
          if (frames <= 24) {
            specDb = frames === 1 ? p30 : (specDb * 0.80 + p30 * 0.20);
          } else if (p30 < specDb) {
            specDb = specDb * 0.88 + p30 * 0.12;
          } else if (p30 < specDb + 6) {
            specDb = specDb * 0.985 + p30 * 0.015;
          }
        }
      }
      return { noiseRms, specDb, frames };
    }

    return {
      update,
      get noiseRms() { return noiseRms; },
      get specDb() { return specDb; },
      get frames() { return frames; }
    };
  }

  function levelPctFromRms(rms) {
    if (!rms || rms <= 1e-6) return 0;
    const db = 20 * Math.log10(rms);
    return Math.max(0, Math.min(100, Math.round(((db + 64) / 54) * 100)));
  }

  function isSupported() {
    return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  }

  function unsupportedReason(feature) {
    const feat = feature || '咪高峰收音';
    if (typeof location !== 'undefined' && location.protocol === 'file:') {
      return `你目前係直接雙擊 index.html（file://）開網頁，瀏覽器安全限制禁止${feat}！請雙擊 1_Open_Web.bat 透過本機伺服器打開（iPad 請用 https:// GitHub Pages 網址）。`;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      return isIOS()
        ? `iPad Safari 安全限制：只可以喺 https:// 網址（例如 GitHub Pages）開啟${feat}，唔可以用 http://192.168.x.x 區網 IP 打開。`
        : `瀏覽器安全限制：必須透過 https://（例如 GitHub Pages）或雙擊 1_Open_Web.bat（http://localhost）開啟先可以用${feat}。`;
    }
    return isIOS()
      ? `呢個瀏覽器暫時唔支援網頁${feat}，請喺 iPad 使用原生 Safari 並透過 https:// 網址開啟。`
      : `呢個瀏覽器暫時唔支援網頁${feat}，建議改用 Microsoft Edge、Chrome 或 Safari。`;
  }

  function formatError(err, feature) {
    const feat = feature || '咪高峰';
    const name = (err && err.name) ? String(err.name) : '';
    const rawMsg = (err && err.message) ? String(err.message) : '';
    const codeTag = name ? ` [${name}]` : '';
    const ios = isIOS();

    if (err && err._micUnsupported) return rawMsg || unsupportedReason(feat);
    if (name === 'SecurityError' || (typeof window !== 'undefined' && window.isSecureContext === false)) {
      return unsupportedReason(feat);
    }
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return ios
        ? `iPad Safari 未允許使用咪高峰${codeTag}：\n1. 喺網址列左邊點「大小 / AA」或「🎤 / 鎖頭」→「網站設定」→「麥克風」揀「允許」；\n2. 同時檢查 iPad「設定 → Safari → 麥克風」及「設定 → 私隱權與安全性 → 麥克風」已開啟，再重新整理試多次。`
        : `瀏覽器未允許使用咪高峰${codeTag}：請撳網址列左邊嘅 🔒（或右邊 🎤）→「麥克風」揀「允許」再試；如仍唔得，請檢查 Windows「設定 → 私隱權與安全性 → 麥克風」有冇開啟瀏覽器權限。`;
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return ios
        ? `iPad 暫時偵測唔到可用嘅咪高峰${codeTag}：\n1. 如果 iPad 正接住 USB-C 轉接器、電鋼琴 USB 或藍牙耳機，iPad 可能會將收音切去無咪嘅外接裝置——請先拔除 USB／暫關藍牙，試用 iPad 內置咪；\n2. 如剛開過其他錄音或通話 App，請關掉佢哋後重新整理 Safari 再試。`
        : `電腦搵唔到可用嘅咪高峰${codeTag}：請檢查咪高峰／耳筒咪有冇插好，並喺 Windows「設定 → 系統 → 音效 → 輸入」揀返正確裝置再試。`;
    }
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
      return ios
        ? `iPad 咪高峰正被其他 App 或音訊通話佔用緊${codeTag}：請先關掉背景嘅 FaceTime、Zoom、語音備忘錄等 App，再重新整理 Safari 試一次。`
        : `咪高峰正被其他程式佔用緊（例如 Zoom、Teams、WhatsApp、系統錄音機）${codeTag}：請先關閉該程式再按一次開咪。`;
    }
    if (name === 'OverconstrainedError') {
      return ios
        ? `iPad 咪高峰唔支援嚴格收音參數${codeTag}：請先拔插外接 USB／藍牙裝置，或重新整理 Safari 再試。`
        : `揀選咗嘅咪高峰搵唔到或唔支援指定參數${codeTag}：請改返「預設咪」或重新插好再試。`;
    }
    return `開唔到${feat}${codeTag}：${rawMsg || String(err)}（建議檢查瀏覽器咪高峰權限或重新整理後再試）`;
  }

  function delay(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  async function acquire(opts = {}) {
    const owner = opts.owner || 'mic';
    const feature = opts.feature || '咪高峰收音';
    if (!isSupported()) {
      const e = new Error(unsupportedReason(feature));
      e._micUnsupported = true;
      throw e;
    }

    // 自動釋放網頁內其他功能遺留嘅開咪（防止 iPad Safari 同一時間開兩個咪自鎖！）
    if (activeOwner && activeOwner.owner !== owner && typeof activeOwner.stop === 'function') {
      const prevStop = activeOwner.stop;
      activeOwner = null;
      try { prevStop(); } catch (e) {}
    }

    // 必須於點擊手勢內同步切換 iPadOS audioSession 為「邊播邊錄」，並預先建立／喚醒 AudioContext！
    if (typeof AudioUnlock !== 'undefined' && AudioUnlock.holdRecord) {
      AudioUnlock.holdRecord();
    } else if (typeof AudioUnlock !== 'undefined' && AudioUnlock.session) {
      AudioUnlock.session('play-and-record');
    }

    const needContext = opts.needContext !== false;
    let ctx = null;
    if (needContext) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        ctx = new AC();
        try { if (ctx.state !== 'running') ctx.resume().catch(() => {}); } catch (e) {}
      }
    }

    const ec = !!opts.echoCancellation;
    const devId = opts.deviceId ? String(opts.deviceId) : '';
    const tiers = [];
    if (devId) {
      tiers.push({ audio: { deviceId: { ideal: devId }, echoCancellation: ec, noiseSuppression: false, autoGainControl: false } });
    }
    tiers.push({ audio: { echoCancellation: ec, noiseSuppression: false, autoGainControl: false } });
    tiers.push({ audio: { echoCancellation: ec } });
    tiers.push({ audio: true });

    let stream = null;
    let lastErr = null;
    for (let i = 0; i < tiers.length; i++) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(tiers[i]);
        break;
      } catch (err) {
        lastErr = err;
        const n = (err && err.name) || '';
        if (n === 'NotAllowedError' || n === 'PermissionDeniedError' || n === 'SecurityError') break;
        // iPadOS 由 playback 切換去 play-and-record 時偶爾需短暫等 CoreAudio 完成切換
        if (isIOS() && i < tiers.length - 1) {
          if (typeof AudioUnlock !== 'undefined' && AudioUnlock.session) AudioUnlock.session('play-and-record');
          await delay(90);
        }
      }
    }

    if (!stream) {
      if (ctx) { try { ctx.close().catch(() => {}); } catch (e) {} }
      if (typeof AudioUnlock !== 'undefined' && AudioUnlock.releaseRecord) AudioUnlock.releaseRecord();
      else if (typeof AudioUnlock !== 'undefined' && AudioUnlock.session) AudioUnlock.session('playback');
      throw lastErr || new Error('無法開啟麥克風');
    }

    if (ctx && ctx.state !== 'running') {
      try { await ctx.resume(); } catch (e) {}
    }

    const sinks = [];
    let released = false;
    const handle = {
      stream,
      ctx,
      // v89 數碼前置放大管線：MediaStream → 55Hz 高通濾波（去風扇／踏板低頻隆隆聲）→ 前置放大 Gain (1x–12x) → 防爆音軟限幅器
      buildPreampChain(targetCtx, chainOpts = {}) {
        const c = targetCtx || ctx;
        if (!c) return null;
        const source = c.createMediaStreamSource(stream);
        const hpf = c.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = chainOpts.hpHz || 55;
        hpf.Q.value = 0.707;

        const gainNode = c.createGain();
        const initG = chainOpts.gain != null ? chainOpts.gain : preampGain;
        gainNode.gain.value = initG;

        let limiter = null;
        try {
          limiter = c.createDynamicsCompressor();
          limiter.threshold.value = -10;
          limiter.knee.value = 10;
          limiter.ratio.value = 12;
          limiter.attack.value = 0.002;
          limiter.release.value = 0.09;
        } catch (e) { limiter = null; }

        source.connect(hpf);
        hpf.connect(gainNode);
        const output = limiter ? (gainNode.connect(limiter), limiter) : gainNode;

        const chainObj = {
          source, hpf, gainNode, limiter, output,
          setGain(g) {
            try { gainNode.gain.setTargetAtTime(Math.max(1, Math.min(12, g)), c.currentTime, 0.025); }
            catch (e) { gainNode.gain.value = Math.max(1, Math.min(12, g)); }
          },
          disconnect() {
            activeChains.delete(chainObj);
            try { source.disconnect(); } catch (e) {}
            try { hpf.disconnect(); } catch (e) {}
            try { gainNode.disconnect(); } catch (e) {}
            try { if (limiter) limiter.disconnect(); } catch (e) {}
          }
        };
        if (chainOpts.followGlobal !== false) activeChains.add(chainObj);
        sinks.push(chainObj);
        return chainObj;
      },
      // WebKit / iPad Safari 必須將 AnalyserNode / ScriptProcessor 駁去靜音 Gain(0)→destination 先會實時吐出音訊！
      connectSilentSink(node) {
        if (!ctx || !node) return null;
        const g = ctx.createGain();
        g.gain.value = 0;
        node.connect(g);
        g.connect(ctx.destination);
        sinks.push(g);
        return g;
      },
      release() {
        if (released) return;
        released = true;
        for (const g of sinks) { try { g.disconnect(); } catch (e) {} }
        sinks.length = 0;
        try { stream.getTracks().forEach(t => t.stop()); } catch (e) {}
        if (ctx && ctx.state !== 'closed') {
          try { ctx.close().catch(() => {}); } catch (e) {}
        }
        if (activeOwner && activeOwner.owner === owner) activeOwner = null;
        if (typeof AudioUnlock !== 'undefined' && AudioUnlock.releaseRecord) AudioUnlock.releaseRecord();
        else if (typeof AudioUnlock !== 'undefined' && AudioUnlock.session) AudioUnlock.session('playback');
      }
    };

    activeOwner = {
      owner,
      stop: typeof opts.stopPrev === 'function' ? opts.stopPrev : () => handle.release()
    };
    return handle;
  }


  /* ==================== v90 鋼琴音色＋逐頻底噪校準檔案 ＋ 3 重防雜音閘（隔走撞枱／咳聲／講嘢） ==================== */
  const STORE_PIANO_CAL = 'os.pianoMicProfile.v90';
  const profileListeners = new Set();
  let pianoProfile = (() => {
    try {
      const raw = localStorage.getItem(STORE_PIANO_CAL);
      if (!raw) return null;
      const p = JSON.parse(raw);
      return (p && typeof p === 'object' && p.calibratedAt) ? p : null;
    } catch (e) { return null; }
  })();

  function getPianoProfile() { return pianoProfile; }

  function savePianoProfile(prof) {
    pianoProfile = prof || null;
    try {
      if (pianoProfile) localStorage.setItem(STORE_PIANO_CAL, JSON.stringify(pianoProfile));
      else localStorage.removeItem(STORE_PIANO_CAL);
    } catch (e) {}
    for (const fn of profileListeners) { try { fn(pianoProfile); } catch (e) {} }
    return pianoProfile;
  }

  function clearPianoProfile() { return savePianoProfile(null); }

  function onPianoProfileChange(fn) {
    if (typeof fn === 'function') profileListeners.add(fn);
  }

  // 輔助：計算某頻率 f 嘅「針尖峰值 (peakDb)」同「左右半音空谷中位數 (valleyDb)」，得出針尖突出度 promDb
  function measurePeakAndValley(fb, binHz, maxBin, f) {
    const idx = Math.round(f / binHz);
    if (idx < 3 || idx >= maxBin - 2) return { pk: -130, val: -130, prom: 0 };
    const pk = Math.max(fb[idx - 1], fb[idx], fb[idx + 1]);
    // 兩側空谷位於 ±3.2% ~ ±6.5% 頻率之間（夾喺相鄰半音之間嘅空隙）
    const dLo = Math.max(2, Math.round(idx * 0.032));
    const dHi = Math.max(dLo + 2, Math.round(idx * 0.065));
    const vals = [];
    for (let k = dLo; k <= dHi; k++) {
      if (idx - k >= 2) vals.push(fb[idx - k]);
      if (idx + k < maxBin) vals.push(fb[idx + k]);
    }
    if (!vals.length) return { pk, val: -120, prom: 0 };
    vals.sort((a, b) => a - b);
    const val = vals[vals.length >> 1];
    return { pk, val, prom: pk - val };
  }

  // 輔助：統計全頻譜形狀（分辨「鋼琴尖針泛音」vs「撞枱／咳聲／拍手／吹氣寬頻雜音」）
  function computeSpectrumShape(fb, binHz, maxBin) {
    const loIdx = Math.max(3, Math.floor(85 / binHz));
    const hiIdx = Math.min(maxBin - 1, Math.ceil(3500 / binHz));
    const step = Math.max(1, Math.floor((hiIdx - loIdx) / 96));
    const tonalVals = [];
    let maxDb = -130;
    for (let i = loIdx; i <= hiIdx; i += step) {
      const v = fb[i];
      if (isFinite(v) && v > -135) {
        tonalVals.push(v);
        if (v > maxDb) maxDb = v;
      }
    }
    if (tonalVals.length < 10) return { medDb: -110, p90Db: -110, maxDb: -110, peakContrast: 0, hfDb: -120, subDb: -120 };
    tonalVals.sort((a, b) => a - b);
    const medDb = tonalVals[tonalVals.length >> 1];
    const p90Db = tonalVals[Math.floor(tonalVals.length * 0.90)];

    // 同時精細掃描高音尖峰（免漏尖細泛音針）
    for (let i = loIdx; i <= hiIdx; i += 2) {
      if (fb[i] > maxDb) maxDb = fb[i];
    }

    // 氣聲／咳聲高頻帶 (3600–6500 Hz)
    const hfLo = Math.max(3, Math.floor(3600 / binHz));
    const hfHi = Math.min(maxBin - 1, Math.ceil(6500 / binHz));
    let hfSum = 0, hfCnt = 0;
    const hfStep = Math.max(1, Math.floor((hfHi - hfLo) / 36));
    for (let i = hfLo; i <= hfHi; i += hfStep) {
      if (isFinite(fb[i])) { hfSum += fb[i]; hfCnt++; }
    }
    const hfDb = hfCnt ? (hfSum / hfCnt) : -120;

    // 撞枱低頻悶響帶 (35–85 Hz)
    const subLo = Math.max(2, Math.floor(35 / binHz));
    const subHi = Math.min(maxBin - 1, Math.ceil(85 / binHz));
    let subMax = -130;
    for (let i = subLo; i <= subHi; i++) {
      if (isFinite(fb[i]) && fb[i] > subMax) subMax = fb[i];
    }

    return { medDb, p90Db, maxDb, peakContrast: maxDb - medDb, hfDb, subDb: subMax };
  }

  // v90 核心：鋼琴頻譜分析 ＋ 三重抗雜音閘（供陪練、AI教練、遊戲共用）
  function analyzePianoFrame(freqBuf, timeBuf, sr, fftSize, opts = {}) {
    const binHz = sr / fftSize;
    const maxBin = freqBuf.length - 2;
    let sumSq = 0;
    const stride = timeBuf.length > 2048 ? 4 : 2;
    for (let i = 0; i < timeBuf.length; i += stride) sumSq += timeBuf[i] * timeBuf[i];
    const rms = Math.sqrt(sumSq / (timeBuf.length / stride));

    const nt = opts.noiseTracker ? opts.noiseTracker.update(rms, freqBuf) : { noiseRms: 0.001, specDb: -76 };
    const cal = opts.profile !== undefined ? opts.profile : pianoProfile;
    const sens = opts.sens != null ? opts.sens : 65;
    const sensNorm = Math.max(0, Math.min(1, (sens - 15) / 80));

    // 結合校準檔案與實時底噪決定靜音底線
    const baseNoiseRms = cal && cal.noiseRms ? Math.max(nt.noiseRms, cal.noiseRms * 0.92) : nt.noiseRms;
    const rmsMult = 3.2 - sensNorm * 1.45; // 3.2x .. 1.75x 底噪
    let minRms = Math.max(baseNoiseRms * rmsMult, 0.00075);
    if (cal && cal.pianoRms && cal.pianoRms > baseNoiseRms * 2.5) {
      // 有校準過鋼琴正常音量：將觸發底線定喺底噪同輕彈鋼琴之間最舒服嘅安全區
      const calFloor = baseNoiseRms + (cal.pianoRms - baseNoiseRms) * (0.20 - sensNorm * 0.10);
      minRms = Math.max(minRms, Math.min(cal.pianoRms * 0.35, calFloor));
    }

    const noteScore = new Float32Array(128);
    const noteRawE = new Float32Array(128);
    const noteProm = new Float32Array(128);

    if (rms < minRms) {
      return { isPiano: false, rejected: 'silent', rms, minRms, peakContrast: 0, noteScore, noteRawE, noteProm, maxScore: 0, maxRawE: 0 };
    }

    // 第 1 重防雜音閘：頻譜形狀檢定（隔走撞枱悶響、咳聲、呼吸吹氣、拍手、翻譜沙沙聲）
    const shape = computeSpectrumShape(freqBuf, binHz, maxBin);
    const minContrast = opts.bigChord ? 11.2 : 13.0;
    if (shape.peakContrast < minContrast) {
      return { isPiano: false, rejected: 'noise', rms, minRms, peakContrast: shape.peakContrast, noteScore, noteRawE, noteProm, maxScore: 0, maxRawE: 0 };
    }
    if (shape.hfDb > shape.p90Db - 2.5 && shape.peakContrast < 19.5) {
      return { isPiano: false, rejected: 'breath', rms, minRms, peakContrast: shape.peakContrast, noteScore, noteRawE, noteProm, maxScore: 0, maxRawE: 0 };
    }
    if (shape.subDb > shape.maxDb - 1.5 && shape.peakContrast < 16.5) {
      return { isPiano: false, rejected: 'thump', rms, minRms, peakContrast: shape.peakContrast, noteScore, noteRawE, noteProm, maxScore: 0, maxRawE: 0 };
    }

    // 第 2 重防雜音閘：逐音局部針尖突出度（Peak - Flanking Valley）＋ 校準逐頻底噪扣除
    const calProm = (cal && cal.minPromDb) ? cal.minPromDb : 9.2;
    const promThr = Math.max(6.8, Math.min(14.5, calProm + (0.55 - sensNorm) * 3.8));
    const marginDb = Math.max(7.5, 17.5 - sensNorm * 8.5);
    const baseSpecFloor = Math.max(-92, Math.min(-38, Math.max(nt.specDb, shape.medDb) + marginDb));
    const calNoiseArr = (cal && Array.isArray(cal.noiseNoteDb)) ? cal.noiseNoteDb : null;

    let maxScore = 0;
    let maxRawE = 0;
    const minMidi = opts.minMidi || 36;
    const maxMidi = opts.maxMidi || 96;

    for (let m = minMidi; m <= maxMidi; m++) {
      const f0 = 440 * Math.pow(2, (m - 69) / 12);
      const calNoteFloor = (calNoiseArr && typeof calNoiseArr[m] === 'number') ? (calNoiseArr[m] + marginDb * 0.78) : -120;
      const fFloor = Math.max(baseSpecFloor, calNoteFloor);

      const h1 = measurePeakAndValley(freqBuf, binHz, maxBin, f0);
      const h2 = measurePeakAndValley(freqBuf, binHz, maxBin, f0 * 2);
      const h3 = measurePeakAndValley(freqBuf, binHz, maxBin, f0 * 3);
      const h4 = (m <= 72) ? measurePeakAndValley(freqBuf, binHz, maxBin, f0 * 4) : { pk: -130, val: -130, prom: 0 };

      const e1 = (h1.pk > fFloor && h1.prom >= promThr * 0.70) ? Math.pow(10, (h1.pk - fFloor) / 20) * Math.min(1.35, h1.prom / promThr) : 0;
      const e2 = (h2.pk > baseSpecFloor - 2 && h2.prom >= promThr * 0.60) ? Math.pow(10, (h2.pk - (baseSpecFloor - 2)) / 20) * Math.min(1.25, h2.prom / promThr) : 0;
      const e3 = (h3.pk > baseSpecFloor - 3 && h3.prom >= promThr * 0.55) ? Math.pow(10, (h3.pk - (baseSpecFloor - 3)) / 20) * Math.min(1.15, h3.prom / promThr) : 0;
      const e4 = (h4.pk > baseSpecFloor - 4 && h4.prom >= promThr * 0.55) ? Math.pow(10, (h4.pk - (baseSpecFloor - 4)) / 20) : 0;

      // 原始無壓制分數（專供陪練 7–8 音和弦驗證比對每個目標音！）
      let rawE = 0;
      if (e1 > 0) {
        rawE = e1 + Math.min(e1 * 1.4, e2) * 0.45 + Math.min(e1 * 1.2, e3) * 0.22;
      } else if (m <= 64 && e2 > 0.8 && e3 > 0.65) {
        rawE = Math.min(e2, e3) * 0.72 + Math.min(e2, e4) * 0.28;
      }
      if (rawE > 0) {
        noteRawE[m] = rawE;
        if (rawE > maxRawE) maxRawE = rawE;
      }
      noteProm[m] = Math.max(h1.prom, m <= 64 ? Math.min(h2.prom, h3.prom) : 0);

      // 第 3 重防雜音閘：鋼琴泛音一致性驗證（隔走單頻雜訊、講嘢滑音與非樂器聲）
      let harmonicOk = false;
      if (m <= 84) {
        const strongF0AndH2 = (h1.prom >= promThr && h2.prom >= promThr * 0.60 && e1 > 0 && e2 > 0);
        const strongF0AndH3 = (h1.prom >= promThr && h3.prom >= promThr * 0.60 && e1 > 0 && e3 > 0);
        const ultraSharpF0 = (h1.prom >= promThr + 7.5 && e1 > 1.4 && (h2.prom >= 4.2 || h3.prom >= 4.2));
        const bassHarmRescue = (m <= 64 && h2.prom >= promThr && h3.prom >= promThr * 0.82 && e2 > 0.9 && e3 > 0.75 && (h4.prom >= 4.5 || h1.prom >= 4.0));
        harmonicOk = strongF0AndH2 || strongF0AndH3 || ultraSharpF0 || bassHarmRescue;
      } else {
        harmonicOk = (h1.prom >= promThr + 1.2 && e1 > 0.9 && (h2.prom >= 4.5 || h1.prom >= promThr + 6.5));
      }

      if (harmonicOk && rawE > 0) {
        noteScore[m] = rawE;
        if (rawE > maxScore) maxScore = rawE;
      }
    }

    const isPiano = maxScore >= 1.15 || (opts.bigChord && maxRawE >= 1.4 && shape.peakContrast >= 12.0);
    return {
      isPiano,
      rejected: isPiano ? null : 'non_tonal',
      rms,
      minRms,
      promThr,
      peakContrast: shape.peakContrast,
      noteScore,
      noteRawE,
      noteProm,
      maxScore,
      maxRawE
    };
  }

  // 校準專用：測量單一目標琴鍵（確認係清脆鋼琴針尖而唔係雜音，同時記錄泛音比與音量）
  function sampleCalibrationNote(freqBuf, timeBuf, sr, fftSize, targetMidi, noiseNoteDb, noiseRms) {
    const binHz = sr / fftSize;
    const maxBin = freqBuf.length - 2;
    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i += 4) sumSq += timeBuf[i] * timeBuf[i];
    const rms = Math.sqrt(sumSq / (timeBuf.length / 4));
    const shape = computeSpectrumShape(freqBuf, binHz, maxBin);

    if (rms < Math.max((noiseRms || 0.001) * 2.0, 0.0007)) {
      return { status: 'quiet', rms, shape };
    }
    if (shape.peakContrast < 12.5 || (shape.hfDb > shape.p90Db - 2 && shape.peakContrast < 18)) {
      return { status: 'noise', rms, shape };
    }

    const f0 = 440 * Math.pow(2, (targetMidi - 69) / 12);
    const h1 = measurePeakAndValley(freqBuf, binHz, maxBin, f0);
    const h2 = measurePeakAndValley(freqBuf, binHz, maxBin, f0 * 2);
    const h3 = measurePeakAndValley(freqBuf, binHz, maxBin, f0 * 3);
    const nf = (noiseNoteDb && typeof noiseNoteDb[targetMidi] === 'number') ? noiseNoteDb[targetMidi] : shape.medDb;

    const strongMain = h1.prom >= 8.5 && h1.pk > nf + 9 && (h2.prom >= 5.0 || h3.prom >= 5.0 || targetMidi >= 84);
    const strongBass = targetMidi <= 58 && h2.prom >= 9.0 && h3.prom >= 7.5 && h2.pk > shape.medDb + 10;

    if (!strongMain && !strongBass) {
      return { status: 'wrong_or_weak', rms, h1, h2, h3, shape };
    }

    // 確認目標鍵真係今幀最強或次強基頻（防止彈錯音都誤過校準）
    const bestProm = strongMain ? h1.prom : Math.min(h2.prom, h3.prom);
    return {
      status: 'hit',
      rms,
      prom: bestProm,
      h1, h2, h3,
      h2DiffDb: h2.pk - h1.pk,
      h3DiffDb: h3.pk - h1.pk,
      shape
    };
  }

  return { isIOS, isMobile, isSupported, unsupportedReason, formatError, acquire, getPreampGain, setPreampGain, onPreampChange, createNoiseTracker, levelPctFromRms, getPianoProfile, savePianoProfile, clearPianoProfile, onPianoProfileChange, measurePeakAndValley, analyzePianoFrame, sampleCalibrationNote };
})();

let pianoFilter=null, pianoMakeup=null, pianoLimiter=null;
function resetPianoFilter(hz=12000){
  if(!pianoFilter) return;
  try{ const now=Tone.now(); pianoFilter.frequency.cancelScheduledValues(now); pianoFilter.frequency.setValueAtTime(hz, now); }catch(e){}
}
function setPianoLiveBrightness(vel01){
  if(!pianoFilter) return;
  try{ const hz=Art.velToCutoff(Math.max(12, Math.min(127, (vel01||0.75)*127)));
    const now=Tone.now(); pianoFilter.frequency.cancelScheduledValues(now); pianoFilter.frequency.setTargetAtTime(hz, now, 0.012); }catch(e){}
}
window.setPianoLiveBrightness=setPianoLiveBrightness;
function ensureSampler(){
  // 只載入一次；加入 v49 力度聯動音色低通濾波器（Velocity-to-Brightness LPF）＋ 補償增益 ＋ 防破音限幅器
  AudioUnlock.kick();
  if(!samplerReady) samplerReady=(async()=>{
    $('tstat').dataset.prev=$('tstat').textContent; $('tstat').textContent='載入鋼琴音色…';
    const pnoDest=(window.DemoMixer && DemoMixer.getChannelInput('piano')) || (pianoLimiter=new Tone.Limiter(-1).toDestination());
    pianoMakeup=new Tone.Gain(Tone.dbToGain(Art.profile().makeupDb)).connect(pnoDest);
    pianoFilter=new Tone.Filter({frequency:12000, type:'lowpass', rolloff:-12, Q:0.65}).connect(pianoMakeup);
    const sm=new Tone.Sampler({urls:SAL, baseUrl:SAL_BASE, release:1.1}).connect(pianoFilter);
    try{ await Tone.loaded(); }catch(e){ console.warn(e); }
    sampler=sm; applyPianoVol(); if(window.MidiSoundPref) MidiSoundPref.applyToneMute(); $('tstat').textContent=$('tstat').dataset.prev; })();
  return samplerReady;
}
// 踏板踩住期間放開嘅音會繼續響到踏板放開
function pedEnd(t){ for(const p of S.pedal) if(t>p.start && t<p.end) return p.end; return t; }
/* ---------- 其他樂器音色：FluidR3 GM 取樣（CC-BY 3.0，gleitz/midi-js-soundfonts）+ 合成鼓 ---------- */
const GM_NAMES='acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer drawbar_organ percussive_organ rock_organ church_organ reed_organ accordion harmonica tango_accordion acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics acoustic_bass electric_bass_finger electric_bass_pick fretless_bass slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2 violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani string_ensemble_1 string_ensemble_2 synth_strings_1 synth_strings_2 choir_aahs voice_oohs synth_choir orchestra_hit trumpet trombone tuba muted_trumpet french_horn brass_section synth_brass_1 synth_brass_2 soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon clarinet piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff lead_5_charang lead_6_voice lead_7_fifths lead_8_bass__lead pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic pad_7_halo pad_8_sweep fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi sitar banjo shamisen koto kalimba bagpipe fiddle shanai tinkle_bell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot'.split(' ');
const SF_BASE='https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/';
// 一套合成鼓（離線匯出音頻都用同一套）
function makeKit(out){
  const kick=new Tone.MembraneSynth({pitchDecay:0.045, octaves:6, envelope:{attack:0.001, decay:0.32, sustain:0}, volume:2}).connect(out);
  const snHP=new Tone.Filter(1400,'highpass').connect(out);
  const snare=new Tone.NoiseSynth({noise:{type:'white'}, envelope:{attack:0.001, decay:0.16, sustain:0}, volume:-8}).connect(snHP);
  const body=new Tone.MembraneSynth({pitchDecay:0.02, octaves:2, envelope:{attack:0.001, decay:0.1, sustain:0}, volume:-10}).connect(out);
  const stick=new Tone.MembraneSynth({pitchDecay:0.005, octaves:1, envelope:{attack:0.001, decay:0.04, sustain:0}, volume:-10}).connect(out);
  const hat=new Tone.MetalSynth({envelope:{attack:0.001, decay:0.04, release:0.01}, harmonicity:5.1, modulationIndex:32, resonance:6000, octaves:1.2, volume:-33}).connect(out);
  const ohat=new Tone.MetalSynth({envelope:{attack:0.001, decay:0.3, release:0.1}, harmonicity:5.1, modulationIndex:32, resonance:5000, octaves:1.5, volume:-32}).connect(out);
  const crash=new Tone.MetalSynth({envelope:{attack:0.001, decay:1.4, release:0.4}, harmonicity:5.1, modulationIndex:40, resonance:4000, octaves:1.8, volume:-30}).connect(out);
  const tom=new Tone.MembraneSynth({pitchDecay:0.03, octaves:3, envelope:{attack:0.001, decay:0.28, sustain:0}, volume:-4}).connect(out);
  const TOM={41:'F2',43:'A2',45:'C3',47:'D3',48:'E3',50:'G3'};
  return { hit(p, time, vel){ try{
    if(p===35||p===36) kick.triggerAttackRelease('C1','8n',time,vel);
    else if(p===38||p===40){ snare.triggerAttackRelease('16n',time,vel); body.triggerAttackRelease('G2','32n',time,vel*0.8); }
    else if(p===37) stick.triggerAttackRelease('A5','32n',time,vel);
    else if(p===42||p===44) hat.triggerAttackRelease('32n',time,vel);
    else if(p===46) ohat.triggerAttackRelease('8n',time,vel);
    else if(p===49||p===51||p===57||p===55) crash.triggerAttackRelease('2n',time,vel);
    else if(TOM[p]) tom.triggerAttackRelease(TOM[p],'8n',time,vel);
  }catch(e){} } };
}
function makeGM(program, lo, hi, vol, dest){
  const FLAT={'C':'C','D#':'Eb','F#':'Gb','A':'A'}; const urls={};
  for(let o=Math.max(0,Math.floor((lo-3)/12)-1); o<=Math.min(8,Math.floor((hi+3)/12)-1); o++) for(const n of ['C','D#','F#','A']) urls[n+o]=FLAT[n]+o+'.mp3';
  const sm=new Tone.Sampler({urls, baseUrl:SF_BASE+GM_NAMES[program]+'-mp3/', release:1.2, volume:vol??-6, onerror:e=>{ sm.failed=true; console.warn('音色載入唔到', GM_NAMES[program], e); }}).connect(dest);
  return sm;
}
// Swing：每拍入面嘅時間拉成「長–短」：前半拍（第一粒八分）佔 r，後半拍佔 1−r（r = 0.667 就係三連音 2 : 1）。q 以四分音符計
// 匯入嘅漸強 / 漸弱：每行譜入面，有 hpS 嘅音 → 之後第一粒有 hpE 嘅音
function linkHairpins(arr){ if((arr.hairpins||[]).length) return; const H=[];
  for(const L of [arr.rh, arr.lh, ...(arr.parts||[]).map(p=>p.notes)]){ const ns=L.slice().sort((a,b)=>a.s-b.s);
    ns.forEach((n,i)=>{ if(!n.hpS) return; const e=ns.slice(i+1).find(x=>x.hpE && x.s>n.s); if(e) H.push({a:n.id, b:e.id, t:n.hpS}); }); }
  arr.hairpins=H; }
function swingQ(q){ const a=S.arr, r=a&&a.swing; if(!r || (a.meter && a.meter.beatType===8)) return q;
  const b=Math.floor(q+1e-9), x=q-b; return b+(x<0.5?x*2*r:r+(x-0.5)*2*(1-r)); }
// 鋼琴（原生譜）音量：dB，0 = 原本；收細鋼琴就聽得清其他樂器
const pianoDb=()=>S.arr&&S.arr.pianoVol!=null?S.arr.pianoVol:0;
function applyPianoVol(){
  if(sampler && sampler.volume) sampler.volume.value=S.mode==='score'?pianoDb():0;
  if(pianoMakeup && pianoMakeup.gain){
    const mk=S.mode==='score'?Art.profile().makeupDb:0;
    try{ pianoMakeup.gain.value=Tone.dbToGain(mk); }catch(e){}
  }
}
// v49 漸強 / 漸弱：回傳「動態級數偏移」（steps，例如漸強 < 由 -0.25 級平滑推升至 +1.45 級 = +8.5 dB 兼打開音色濾波器；漸弱 > 相反）
function hairpinSteps(V){ const a=S.arr, m=new Map(); if(!a) return m;
  const spanSt=Art.profile().hairpinSteps;
  const applySpan=(tgtLists, lo, hi, t)=>{
    const span=Math.max(1, hi-lo);
    for(const T of tgtLists) for(const n of T){
      if(n.s<lo-1e-6 || n.s>hi+1e-6) continue;
      const x=Math.max(0, Math.min(1, (n.s-lo)/span));
      // 漸強由 -0.20*span 到 +0.80*span；漸弱由 +0.20*span 到 -0.80*span
      const ds=t==='>' ? (spanSt*(0.20 - x)) : (spanSt*(-0.20 + x));
      m.set(n, ds);
    }
  };
  if((a.hairpinSpans||[]).length){
    for(const sp of a.hairpinSpans) applySpan([V.rh, V.lh], sp.s0, sp.s1, sp.t);
  }
  if((a.hairpins||[]).length){
    const lists=[['RH',V.rh],['LH',V.lh],...(V.parts||[]).map((p,i)=>['P'+i,p.notes])];
    for(const h of a.hairpins){ for(const [k,L] of lists){ const As=L.filter(n=>n.id===h.a); if(!As.length) continue; const Bs=L.filter(n=>n.id===h.b);
      for(const n0 of As){ const n1=Bs.filter(x=>x.s>=n0.s).sort((x,y)=>x.s-y.s)[0]; if(!n1) continue;
        const tgt=k==='RH'||k==='LH'?[V.rh,V.lh]:[L];
        applySpan(tgt, n0.s, Math.max(n1.s, n0.s+1), h.t); } } }
  }
  return m; }
/* 自己加樂器用嘅清單：GM 音色號碼、譜號、音域（載入音色用）、顏色 */
const INSTR=[
  {id:'violin', zh:'小提琴', program:40, clef:'treble', lo:55, hi:100, mid:74, vol:-6},
  {id:'viola', zh:'中提琴', program:41, clef:'alto', lo:48, hi:88, mid:62, vol:-6},
  {id:'cello', zh:'大提琴', program:42, clef:'bass', lo:36, hi:76, mid:50, vol:-5},
  {id:'contrabass', zh:'低音大提琴', program:43, clef:'bass', lo:28, hi:60, mid:40, vol:-4},
  {id:'strings', zh:'弦樂合奏', program:48, clef:'treble', lo:36, hi:96, mid:67, vol:-8},
  {id:'flute', zh:'長笛', program:73, clef:'treble', lo:60, hi:96, mid:77, vol:-7},
  {id:'oboe', zh:'雙簧管', program:68, clef:'treble', lo:58, hi:91, mid:72, vol:-7},
  {id:'clarinet', zh:'單簧管', program:71, clef:'treble', lo:50, hi:91, mid:67, vol:-7},
  {id:'bassoon', zh:'巴松管', program:70, clef:'bass', lo:34, hi:75, mid:50, vol:-6},
  {id:'sax', zh:'色士風', program:65, clef:'treble', lo:49, hi:81, mid:65, vol:-7},
  {id:'trumpet', zh:'小號', program:56, clef:'treble', lo:54, hi:84, mid:69, vol:-8},
  {id:'horn', zh:'圓號', program:60, clef:'treble', lo:41, hi:77, mid:60, vol:-7},
  {id:'trombone', zh:'長號', program:57, clef:'bass', lo:40, hi:72, mid:53, vol:-7},
  {id:'tuba', zh:'大號', program:58, clef:'bass', lo:28, hi:58, mid:41, vol:-5},
  {id:'guitar', zh:'木結他', program:24, clef:'treble-8', lo:40, hi:84, mid:57, vol:-6},
  {id:'eguitar', zh:'電結他', program:27, clef:'treble-8', lo:40, hi:86, mid:59, vol:-7},
  {id:'bass', zh:'低音結他', program:33, clef:'bass', lo:28, hi:60, mid:40, vol:-3},
  {id:'harp', zh:'豎琴', program:46, clef:'treble', lo:36, hi:96, mid:67, vol:-5},
  {id:'epiano', zh:'電鋼琴', program:4, clef:'treble', lo:36, hi:96, mid:64, vol:-6},
  {id:'organ', zh:'風琴', program:19, clef:'treble', lo:36, hi:96, mid:64, vol:-9},
  {id:'marimba', zh:'馬林巴', program:12, clef:'treble', lo:45, hi:96, mid:72, vol:-5},
  {id:'glock', zh:'鐘琴', program:9, clef:'treble', lo:67, hi:108, mid:84, vol:-8},
  {id:'choir', zh:'合唱（啊）', program:52, clef:'treble', lo:48, hi:84, mid:67, vol:-7},
  {id:'voice', zh:'人聲（嗚）', program:53, clef:'treble', lo:48, hi:84, mid:67, vol:-7},
  {id:'dizi', zh:'笛子', program:75, clef:'treble', lo:60, hi:96, mid:79, vol:-7},
  {id:'erhu', zh:'二胡', program:110, clef:'treble', lo:55, hi:91, mid:72, vol:-8},
  {id:'guzheng', zh:'古箏', program:107, clef:'treble', lo:43, hi:91, mid:67, vol:-6},
  {id:'timpani', zh:'定音鼓', program:47, clef:'bass', lo:36, hi:57, mid:45, vol:-5},
  {id:'drums', zh:'爵士鼓', program:0, drum:true, clef:'perc', lo:35, hi:59, mid:38, vol:-6},
  {id:'piano2', zh:'鋼琴（第二行）', program:0, clef:'treble', lo:21, hi:108, mid:64, vol:-4} ];
const PART_COLORS=['#f59e0b','#a78bfa','#f472b6','#22d3ee','#fb7185','#84cc16','#e879f9','#fbbf24'];
function mkPart(id){ const I=INSTR.find(x=>x.id===id)||INSTR[0], n=(S.arr&&S.arr.parts||[]).length;
  return {user:true, inst:I.id, label:I.zh, short:I.zh.slice(0,2), name:I.id, program:I.program, clef:I.clef, drum:!!I.drum, vol:I.vol, lo:I.drum?undefined:I.lo, hi:I.drum?undefined:I.hi,
    color:PART_COLORS[n%PART_COLORS.length], notes:[], hidden:false}; }
const Inst=(()=>{
  const cache=new Map(), kits=new Map(); let verb=null;
  function bus(chKey){
    if(chKey && window.DemoMixer && DemoMixer.getChannelInput){
      const d=DemoMixer.getChannelInput(chKey);
      if(d) return d;
    }
    if(!verb){ verb=new Tone.Reverb({decay:2.4, wet:0.22}).toDestination(); }
    return verb;
  }
  return { releaseAll(){ for(const sm of cache.values()) try{ sm.releaseAll(); }catch(e){} },
    forPart(p, chKey){
      const ck=chKey || p._mixKey || null;
      if(p.drum){
        const dk=ck||'drums';
        if(!kits.has(dk)){
          const dest=(ck && window.DemoMixer && DemoMixer.getChannelInput(ck)) || Tone.getDestination();
          const kv=new Tone.Volume(p.vol??-6).connect(dest);
          kits.set(dk, Object.assign(makeKit(kv),{volume:kv.volume}));
        }
        const kit=kits.get(dk);
        if(kit.volume && p.vol!=null) kit.volume.value=p.vol;
        return kit;
      }
      if(!p.program || !p.notes.length) return null;
      // 音量唔放入 key：拉音量唔使重新載入音色，即刻生效
      const ps=p.notes.map(n=>n.pitch), lo=p.lo??Math.min(...ps), hi=p.hi??Math.max(...ps), key=(ck?ck+'|':'')+p.program+':'+lo+':'+hi;
      if(!cache.has(key)) cache.set(key, makeGM(p.program, lo, hi, p.vol, bus(ck)));
      const sm=cache.get(key); try{ sm.volume.value=p.vol??-6; }catch(e){} return sm;
    } };
})();
async function ensureParts(){
  if(!S.arr) return; const need=(S.arr.parts||[]).map((p,i)=>({p,i})).filter(x=>x.p.notes.length && (x.p.drum || x.p.program));
  if(!need.length) return;
  const prev=$('tstat').textContent; $('tstat').textContent='載入樂器音色…';
  need.forEach(x=>Inst.forPart(x.p, 'P'+x.i)); try{ await Tone.loaded(); }catch(e){ console.warn(e); }
  $('tstat').textContent=prev;
  const bad=need.filter(x=>!x.p.drum && (()=>{ const sm=Inst.forPart(x.p, 'P'+x.i); return !sm || sm.failed || sm.loaded===false; })()).map(x=>x.p);
  if(bad.length) $('tstat').textContent=`⚠ ${bad.map(p=>p.label).join('、')} 嘅音色載入唔到（要上網），暫時用鋼琴聲代替。`;
}
// v49 專業鋼琴動態聲學引擎：每級等距 5 dB 階梯（ppp–fff 35 dB）＋ 力度聯動音色低通濾波器 ＋ 三檔對比模式
const DYN_PROFILES={
  concert:{ label:'演奏廳標準（5 dB / 級 · 35 dB）', stepDb:5.0, accentSteps:0.72, hairpinSteps:1.70, cutMin:850,  cutMax:16500, makeupDb:4.5 },
  teach:  { label:'教學誇張對比（6 dB / 級 · 42 dB）', stepDb:6.0, accentSteps:0.90, hairpinSteps:2.10, cutMin:680,  cutMax:18000, makeupDb:5.5 },
  night:  { label:'夜間輕柔（2.8 dB / 級 · 20 dB）',   stepDb:2.8, accentSteps:0.45, hairpinSteps:1.10, cutMin:1400, cutMax:10500, makeupDb:0.5 }
};
const Art={
  profile(){ return DYN_PROFILES[S.dynProfile] || DYN_PROFILES.concert; },
  stacc:n=>!!n.stacc,
  end(n){ return n.stacc ? n.s/4+Math.max(0.12,Math.min((n.e-n.s)/4*0.45,0.5)) : n.e/4; },
  velToLevel(v){ return Math.max(0, Math.min(7, ((v??76)-17)/15.714)); },
  velToCutoff(v, bonusSteps=0){
    const p=this.profile();
    const lv=Math.max(0, Math.min(7.5, this.velToLevel(v)+bonusSteps));
    return Math.round(Math.min(20000, p.cutMin * Math.pow(p.cutMax/p.cutMin, Math.min(1, lv/7))));
  },
  dynSpec(n, hpStep=0, extraSteps=0, cutMult=1){
    const p=this.profile();
    const baseLv=this.velToLevel(n.vel||76);
    const accSt=n.accent ? p.accentSteps : 0;
    const lv=Math.max(-0.4, Math.min(7.4, baseLv + accSt + (hpStep||0) + (extraSteps||0)));
    // 等距分貝階梯：Level 7 (fff) = 0 dB，每降一級減 p.stepDb dB（concert=5.0 dB，teach=6.0 dB）
    const relDb=(lv - 7.0) * p.stepDb;
    const gain=Math.max(0.008, Math.min(1.0, Math.pow(10, Math.min(0, relDb)/20)));
    const cutNorm=Math.max(0, Math.min(1, lv/7.0));
    const cutoff=Math.round(Math.max(550, Math.min(20000, p.cutMin * Math.pow(p.cutMax/p.cutMin, cutNorm) * (n.accent ? 1.25 : 1) * (cutMult||1))));
    return { level:lv, db:relDb, gain, cutoff };
  },
  // MIDI 匯出用（0..1 標準 MIDI 力度，忠實保留 ppp–fff 與漸強漸弱）
  vel(n, hpStep=0){
    const baseLv=this.velToLevel(n.vel||76);
    const lv=Math.max(0, Math.min(7, baseLv + (n.accent?0.72:0) + (hpStep||0)));
    return Math.max(0.10, Math.min(1, (17 + lv*15.714)/127));
  },
  roll(list, step=0.035){ const m=new Map(), g=new Map(); for(const n of list){ if(!g.has(n.s)) g.set(n.s,[]); g.get(n.s).push(n); }
    for(const ns of g.values()){ if(ns.length<2 || !ns.some(n=>n.orn==='arpeggio')) continue; ns.sort((a,b)=>a.pitch-b.pitch).forEach((n,i)=>m.set(n,i*step)); } return m; }
};
// v54 表情與速度文字演奏引擎：支援 broader / rit. / rall. / a tempo 速度曲線、cantabile 歌唱突出、dolce 暖柔音色、純文字 cresc./dim. 漸變
function exprTempoCurve(arr){
  const list=(arr&&arr.exprs||[]).slice().sort((a,b)=>a.s-b.s);
  const totalQ=(arr&&arr.totalQ)||Math.max(4,(arr&&arr.totalBars||1)*(arr&&arr.B||4));
  const segs=[];
  for(let i=0;i<list.length;i++){
    const ex=list[i], q0=ex.s/4, t=String(ex.text||'');
    if(/\b(a\s*tempo|tempo\s*i)\b/i.test(t)){ segs.push({q0, q1:q0, m0:1, m1:1, kind:'reset'}); continue; }
    let m1=null, durQ=8;
    if(/\b(broader|allargando|largamente)\b/i.test(t)){ m1=0.82; durQ=10; }
    else if(/\b(rit\.?|ritard\.?|rall\.?|rallentando|meno\s+mosso)\b/i.test(t)){ m1=0.76; durQ=8; }
    else if(/\b(accel\.?|stringendo|pi[uù]\s+mosso)\b/i.test(t)){ m1=1.12; durQ=6; }
    if(m1!=null){
      const nxtReset=list.slice(i+1).find(x=>/\b(a\s*tempo|tempo\s*i|rit\.?|rall\.?|broader|accel\.?)\b/i.test(x.text||''));
      const qEnd=nxtReset?Math.min(nxtReset.s/4, q0+durQ):Math.min(totalQ, q0+durQ);
      segs.push({q0, q1:Math.max(q0+1, qEnd), m0:1, m1, kind:'ramp'});
    }
  }
  return segs;
}
function exprTempoMultAtQ(q, arr=S.arr){
  if(!arr || !(arr.exprs||[]).length) return 1;
  const segs=exprTempoCurve(arr); if(!segs.length) return 1;
  let mult=1;
  for(const sg of segs){
    if(q<sg.q0-1e-6) break;
    if(sg.kind==='reset'){ mult=1; continue; }
    const x=Math.max(0, Math.min(1, (q-sg.q0)/Math.max(0.5, sg.q1-sg.q0)));
    mult=sg.m0+(sg.m1-sg.m0)*x;
  }
  return mult;
}
function exprTimeMap(arr){
  const bpm=(arr&&arr.bpm)||100, spq=60/bpm;
  if(!arr || !(arr.exprs||[]).length || !exprTempoCurve(arr).length) return q=>q*spq;
  const step=0.25, maxQ=Math.ceil(((arr.totalQ||64)+4)/step)*step;
  const tbl=[0];
  for(let q=0;q<maxQ;q+=step){
    const m=exprTempoMultAtQ(q+step*0.5, arr);
    tbl.push(tbl[tbl.length-1]+(step*spq)/Math.max(0.45, m));
  }
  return q=>{
    if(q<=0) return 0;
    const f=q/step, i=Math.floor(f), frac=f-i;
    if(i>=tbl.length-1) return tbl[tbl.length-1]+(q-(tbl.length-1)*step)*spq/Math.max(0.45, exprTempoMultAtQ(q, arr));
    return tbl[i]+(tbl[i+1]-tbl[i])*frac;
  };
}
function exprNoteMods(V){
  const a=S.arr, m=new Map(); if(!a || !(a.exprs||[]).length) return m;
  const exprs=a.exprs.slice().sort((x,y)=>x.s-y.s);
  const allNotes=V.rh.concat(V.lh);
  const dynSteps=allNotes.filter(n=>n.dynMark && n.dynMark!=='none').map(n=>n.s).sort((x,y)=>x-y);
  const hpSpans=a.hairpinSpans||[];
  const ensure=n=>{ let o=m.get(n); if(!o){ o={velStep:0, cutMult:1, durMult:1}; m.set(n,o); } return o; };
  for(const ex of exprs){
    const t=String(ex.text||''), s0=ex.s, stf=ex.staff||1;
    const nxtDyn=dynSteps.find(ds=>ds>s0+4);
    const barSteps=a.barSteps||16;
    if(/\bcantabile\b/i.test(t)){
      const sEnd=nxtDyn!=null?nxtDyn:(s0+barSteps*4);
      const list=stf===2?V.lh:V.rh;
      for(const n of list){ if(n.s>=s0-1e-6 && n.s<sEnd-1e-6){ const o=ensure(n); o.velStep+=0.48; o.durMult=Math.max(o.durMult, 1.05); } }
    }
    if(/\b(dolce|tranquillo|espress(?:ivo)?)\b/i.test(t)){
      const sEnd=nxtDyn!=null?nxtDyn:(s0+barSteps*4);
      const list=stf===2?V.lh:V.rh;
      for(const n of list){ if(n.s>=s0-1e-6 && n.s<sEnd-1e-6){ const o=ensure(n); o.cutMult*=0.84; } }
    }
    if(/\b(broader|allargando|largamente)\b/i.test(t)){
      const sEnd=nxtDyn!=null?nxtDyn:(a.totalBars*barSteps+barSteps);
      for(const n of allNotes){ if(n.s>=s0-1e-6 && n.s<sEnd+1e-6){ const o=ensure(n); o.velStep+=0.20; o.durMult=Math.max(o.durMult, 1.06); } }
    }
    if(/\b(cresc|dim|decresc)\b/i.test(t)){
      const hasWedge=hpSpans.some(h=>Math.abs(h.s0-s0)<=barSteps || (s0>=h.s0-4 && s0<=h.s1+4));
      if(!hasWedge){
        const isDim=/\b(dim|decresc)/i.test(t);
        const sEnd=nxtDyn!=null?nxtDyn:Math.min(a.totalBars*barSteps, s0+barSteps*2);
        const span=Math.max(4, sEnd-s0), stSpan=Art.profile().hairpinSteps;
        for(const n of allNotes){
          if(n.s>=s0-1e-6 && n.s<=sEnd+1e-6){
            const x=Math.max(0, Math.min(1, (n.s-s0)/span));
            const o=ensure(n); o.velStep+=isDim?(stSpan*(0.15-x)):(stSpan*(-0.15+x));
          }
        }
      }
    }
  }
  return m;
}
function buildPart(){
  if(part){ part.dispose(); part=null; } if(metroLoop){ metroLoop.dispose(); metroLoop=null; }
  if(!S.arr || S.mode==='audio') return;
  const PPQ=T().PPQ; const evs=[];
  const nm=p=>Tone.Frequency(p,'midi').toNote();
  if(S.mode==='score'){ T().bpm.value=S.arr.bpm*S.speed;
    const V=PV(), mu=new Set([...(S.mute||[]), ...(S._prMute||[])]), hpMap=hairpinSteps(V), exMods=exprNoteMods(V); applyPianoVol();
    const aiMuteVoc=!!(window.DemoMixer && typeof DemoMixer.shouldMuteMidiVoice==='function' && DemoMixer.shouldMuteMidiVoice());
    const vsInfo=(window.VocalSinger && typeof VocalSinger.getLyricTargetInfo==='function') ? VocalSinger.getLyricTargetInfo(V) : {kind:'none'};
    const vsOn=!!(window.VocalSinger && VocalSinger.isEnabled() && !aiMuteVoc);
    const groups=[[(mu.has('RH')?[]:V.rh).concat(mu.has('LH')?[]:V.lh), null, true, false, -1], ...(V.parts||[]).map((p,i)=>{
      const skipForAi = aiMuteVoc && vsInfo.kind==='part' && vsInfo.partIndex===i;
      const useVs = vsOn && !mu.has('P'+i) && VocalSinger.isPartSung(i, V);
      return [(mu.has('P'+i) || skipForAi || useVs)?[]:p.notes, Inst.forPart({...p, vol:((S.arr.parts||[])[i]||p).vol}, 'P'+i), false, p.drum, i];
    })];
    const scheduleVocalNotes=(notesList)=>{
      const byS=new Map();
      for(const n of notesList){ const k=Math.round(n.s*12); if(!byS.has(k)) byS.set(k,[]); byS.get(k).push(n); }
      let prevV='AA';
      for(const [, g] of [...byS.entries()].sort((a,b)=>a[0]-b[0])){
        g.sort((a,b)=>b.pitch-a.pitch);
        const lyHolder=g.find(x=>x.ly && x.ly.some(Boolean));
        const syl=lyHolder ? String(lyHolder.ly.find(Boolean)||'') : '';
        const phNext=window.VocalSinger ? VocalSinger.textToPhoneme(syl, prevV) : {vowel:prevV};
        const gm=1/Math.sqrt(Math.max(1, g.length));
        g.forEach((n,gi)=>{
          const qRaw=n.s/4, t0=swingQ(qRaw), t1=swingQ(Art.end(n));
          const mTick=Math.round(t0*PPQ), durT=Math.max(1, Math.round((t1-t0)*PPQ));
          const sp=Art.dynSpec(n, hpMap.get(n)||0, 0, 1);
          evs.push({time:mTick+'i', _tick:mTick, isVocalSing:true, p:n.pitch, dur:durT, vel:sp.gain, syl:gi===0?syl:'', prevVowel:prevV, harmony:gi>0, gainMult:gm});
        });
        if(phNext && phNext.vowel) prevV=phNext.vowel;
      }
    };
    if(vsOn){
      (V.parts||[]).forEach((p,i)=>{ if(!mu.has('P'+i) && VocalSinger.isPartSung(i, V)) scheduleVocalNotes(p.notes||[]); });
      if(!mu.has('RH') && VocalSinger.isRhSung(V)) scheduleVocalNotes((V.rh||[]).filter(n=>n.ly && n.ly.some(Boolean)));
    }
    const pnoCutByTick=new Map();
    for(const [list, inst, ped, drum] of groups){ const rl=Art.roll(list); for(const n of list){ let e=Art.end(n);
      if(ped && !n.stacc && S.pedal.length){ const te=S.an.tOf(e), pe=pedEnd(te); if(pe>te) e=Math.max(e,S.an.qOf(pe)); }
      const off=(rl.get(n)||0)*S.arr.bpm/60, qRaw=n.s/4, t0=swingQ(qRaw), t1=swingQ(e);   // 秒 → 拍；Swing 拉長短
      const isSwOff=!!(S.arr.swing && !drum && Math.abs((qRaw-Math.floor(qRaw+1e-9))-0.5)<0.06);
      const swExtra=isSwOff ? 0.16 : 0;
      const hpSt=hpMap.get(n)||0, em=exMods.get(n);
      const exVel=em?em.velStep:0, exCut=em?em.cutMult:1, exDur=em?em.durMult:1;
      if(n.grace && n.grace.length && !drum){
        const gStepQ=0.068*S.arr.bpm/60;
        n.grace.forEach((g,gi)=>{ const gt=Math.max(0, t0+off-(n.grace.length-gi)*gStepQ), gTick=Math.round(gt*PPQ);
          const gSp=Art.dynSpec(n, hpSt, -0.35+exVel, exCut);
          if(!inst) pnoCutByTick.set(gTick, Math.max(pnoCutByTick.get(gTick)||0, gSp.cutoff));
          evs.push({time:gTick+'i', _tick:gTick, name:nm(g.pitch), p:g.pitch, dur:Math.max(1,Math.round(gStepQ*1.15*PPQ)), vel:gSp.gain, cutoff:inst?0:gSp.cutoff, inst, drum:false}); });
      }
      const mTick=Math.round((t0+off)*PPQ);
      const sp=Art.dynSpec(n, hpSt, swExtra+exVel, exCut);
      if(!inst && !drum) pnoCutByTick.set(mTick, Math.max(pnoCutByTick.get(mTick)||0, sp.cutoff));
      evs.push({time:mTick+'i', _tick:mTick, name:nm(n.pitch), p:n.pitch, dur:Math.max(1,Math.round((t1-t0)*exDur*PPQ)), vel:sp.gain, cutoff:(!inst&&!drum)?sp.cutoff:0, inst, drum}); } }
    // 同拍多音（例如和弦或左右手合奏）統一採用最高亮度截頻，避免較輕嘅低音伴奏拉暗主旋律！
    for(const ev of evs){ if(!ev.inst && !ev.drum && ev._tick!=null) ev.cutoff=pnoCutByTick.get(ev._tick)||ev.cutoff; }
    // v54 表情速度曲線事件（broader / rit. / rall. / a tempo；陪練跟拍時維持嚴格定速不干擾節拍評分）
    const tSegs=exprTempoCurve(S.arr);
    if(tSegs.length && !(window.Practice && Practice.running)){
      const totQ=playTotalQ(); let prevM=-1;
      for(let q=0;q<=totQ+0.01;q+=0.5){
        const m=Math.round(exprTempoMultAtQ(q, S.arr)*1000)/1000;
        if(m!==prevM){ evs.push({time:Math.round(q*PPQ)+'i', isTempo:true, tempoMult:m}); prevM=m; }
      }
    }
  } else { T().bpm.value=60*S.speed;
    for(const n of (S.allRaw&&S.allRaw.length?S.allRaw:S.raw)){
      const sp=Art.dynSpec({vel:n.velocity, accent:false}, 0, 0);
      evs.push({time:Math.round(n.start*PPQ)+'i', name:nm(n.pitch), dur:Math.max(1,Math.round((pedEnd(n.end)-n.start)*PPQ)), vel:sp.gain, cutoff:sp.cutoff});
    }
  }
  let lastFltTime=-1, lastFltHz=0;
  part=new Tone.Part((time,ev)=>{
    if(ev.isTempo){ try{ if(!(window.Practice && Practice.running)) T().bpm.setValueAtTime(S.arr.bpm*S.speed*ev.tempoMult, time); }catch(e){} return; }
    if(ev.isVocalSing && window.VocalSinger){ VocalSinger.triggerNote(ev.p, Tone.Ticks(ev.dur).toSeconds(), time, ev.vel, ev.syl, ev.prevVowel, {harmony:ev.harmony, gainMult:ev.gainMult}); return; }
    if(ev.drum){ ev.inst.hit(ev.p, time, ev.vel); return; }
    const inst=ev.inst&&ev.inst.loaded!==false&&!ev.inst.failed?ev.inst:sampler;
    if(inst===sampler && ev.cutoff && pianoFilter && (Math.abs(time-lastFltTime)>0.004 || ev.cutoff!==lastFltHz)){
      try{ pianoFilter.frequency.setTargetAtTime(ev.cutoff, time, 0.014); lastFltTime=time; lastFltHz=ev.cutoff; }catch(e){}
    }
    if(inst) inst.triggerAttackRelease(ev.name, Tone.Ticks(ev.dur).toSeconds(), time, ev.vel); }, evs).start(0);
  if(S.metronome && S.mode==='score'){
    if(S._softWoodblock){
      metroLoop=new Tone.Loop(time=>{ const beat=Math.round(T().getTicksAtTime(time)/T().PPQ); playSoftWoodblock(beat%S.arr.B===0, time); },'4n').start(0);
    } else {
      clickSynth=clickSynth||new Tone.Synth({oscillator:{type:'triangle'},envelope:{attack:0.001,decay:0.06,sustain:0,release:0.02},volume:-8}).toDestination();
      metroLoop=new Tone.Loop(time=>{ const beat=Math.round(T().getTicksAtTime(time)/T().PPQ); clickSynth.triggerAttackRelease(beat%S.arr.B===0?'C6':'G5','32n',time); },'4n').start(0);
    }
  }
}
function curQ(){ if(!S.arr) return 0;
  if(S.mode==='score') return T().ticks/T().PPQ;
  if(S.mode==='raw') return S.an.qOf(T().ticks/T().PPQ);
  if(window.Masterclass && Masterclass.hasAlignMap()) return Masterclass.qOfTime(audioEl.currentTime||0);
  return S.an.qOf(audioEl.currentTime||0); }
function seekQ(q){ if(!S.arr) return; q=Math.max(0,Math.min(q,S.mode==='score'?playTotalQ():S.arr.totalQ));
  if(S.mode==='audio'){ if(audioEl.getAttribute('src')) audioEl.currentTime=Math.max(0,(window.Masterclass && Masterclass.hasAlignMap())?Masterclass.timeOfQ(q):S.an.tOf(q)); }
  else { const ticks=S.mode==='score'?q*T().PPQ:Math.max(0,S.an.tOf(q))*T().PPQ; T().ticks=Math.round(ticks); if(S.mode==='score' && S.arr){ const tm=(window.Practice&&Practice.running)?1:exprTempoMultAtQ(q, S.arr); try{ T().bpm.value=S.arr.bpm*S.speed*tm; }catch(e){} } if(sampler) sampler.releaseAll(); Inst.releaseAll(); resetPianoFilter(12000); }
  if(window.VocalSinger) VocalSinger.releaseAll();
  if(window.DemoMixer) DemoMixer.syncSeek(q);
  S.hl=-1; }
async function play(startAtAudioTime){ if(!S.arr) return;
  if(S.mode==='audio'){ audioEl.playbackRate=S.speed; await audioEl.play(); }
  else { await ensureSampler(); applyPianoVol(); if(window.MidiSoundPref) MidiSoundPref.applyToneMute(); if(S.mode==='score') await ensureParts(); if(!part) buildPart(); if(typeof startAtAudioTime==='number' && isFinite(startAtAudioTime)) T().start(startAtAudioTime); else T().start(); if(S.mode==='score' && window.DemoMixer) DemoMixer.syncStart(curQ(), S.speed); }
  S.playing=true; $('btnPlay').textContent='❚❚'; syncPureFloatDot(); }
function pause(){ if(S.mode==='audio') audioEl.pause(); else { T().pause(); if(sampler) sampler.releaseAll(); Inst.releaseAll(); resetPianoFilter(12000); }
  if(window.VocalSinger) VocalSinger.releaseAll();
  if(window.DemoMixer) DemoMixer.syncPause();
  S.playing=false; $('btnPlay').textContent='▶'; syncPureFloatDot(); }
function stopAll(){ if(S.playing) pause(); if(window.VocalSinger) VocalSinger.releaseAll(); try{ T().stop(); }catch(e){} audioEl.pause(); syncPureFloatDot(); }
function setMode(m,silent){ if(m===S.mode) return; const q=curQ(); const was=S.playing; if(was) pause(); try{ T().stop(); }catch(e){}
  S.mode=m; [...$('modeSeg').children].forEach(b=>b.classList.toggle('on',b.dataset.mode===m));
  $('metro').disabled=m!=='score';
  buildPart(); seekQ(q); if(was && !silent) play(); }
$('modeSeg').onclick=e=>{ const b=e.target.closest('button'); if(b && !b.disabled) setMode(b.dataset.mode); };
$('btnPlay').onclick=()=>S.playing?pause():play();
$('fromBar').onchange=()=>{ if(!S.arr) return; const b=Math.max(1,Math.min(S.arr.totalBars, Math.round(+$('fromBar').value||1))); $('fromBar').value=b; const q=toPlayQ((b-1)*S.arr.B); seekQ(q); highlight(q); };
$('fromBar').onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); $('fromBar').onchange(); if(!S.playing) play(); } e.stopPropagation(); };
// 🎚 播邊啲：逐種樂器 / 鋼琴左右手開關（只影響「樂譜版」播放）
const MuteUI=(()=>{ S.mute=S.mute||new Set();
  function voices(){ const a=S.arr; if(!a) return []; const out=[]; const piano=a.rh.length||a.lh.length||a.showPiano||!(a.parts||[]).length;
    if(piano){ out.push(['RH','鋼琴右手']); out.push(['LH','鋼琴左手']); } (a.parts||[]).forEach((p,i)=>{ if(p.notes.length||p.user) out.push(['P'+i, p.label||('樂器 '+(i+1))]); }); return out; }
  function apply(){ const was=S.playing; if(was) pause(); buildPart(); if(was) play(); const n=S.mute.size; $('btnMute').innerHTML=n?`🎚<span class="mtxt"> 播邊啲</span>（熄 ${n}）`:'🎚<span class="mtxt"> 播邊啲</span>'; }
  function draw(){ const box=$('mutePop'), vs=voices(); const e=x=>String(x).replace(/[<&]/g,c=>({'<':'&lt;','&':'&amp;'})[c]);
    box.innerHTML='<b>播放邊啲（樂譜版）</b>'+vs.map(([k,zh])=>`<div class="mrow"><label><input type="checkbox" data-k="${k}" ${S.mute.has(k)?'':'checked'}> ${e(zh)}</label><button class="mini" data-solo="${k}" title="淨係播呢個">淨係呢個</button></div>`).join('')
      +'<div class="mrow"><button class="mini" id="muteAll">全部播</button><button class="mini" id="muteClose">✓</button></div>';
    box.querySelectorAll('[data-k]').forEach(c=>c.onchange=()=>{ if(c.checked) S.mute.delete(c.dataset.k); else S.mute.add(c.dataset.k); apply(); });
    box.querySelectorAll('[data-solo]').forEach(b=>b.onclick=()=>{ S.mute=new Set(vs.map(v=>v[0]).filter(k=>k!==b.dataset.solo)); apply(); draw(); });
    $('muteAll').onclick=()=>{ S.mute.clear(); apply(); draw(); }; $('muteClose').onclick=()=>{ box.hidden=true; }; }
  $('btnMute').onclick=e=>{ e.stopPropagation(); const box=$('mutePop'); if(box.hidden){ draw(); box.hidden=false; } else box.hidden=true; };
  document.addEventListener('pointerdown',e=>{ const box=$('mutePop'); if(!box.hidden && !e.target.closest('.mutewrap')) box.hidden=true; });
  return {apply, reset(){ S.mute=new Set(); $('btnMute').innerHTML='🎚<span class="mtxt"> 播邊啲</span>'; }, voices}; })();
// v74 零亂跳・最少移動琴鍵視窗引擎：全曲能一覽無遺就全程 0 移動；僅當音符真正超出畫面先用貪心前瞻作最少次平移（絕唔亂置中！）
function computeIdealKbRange(pitches){
  const ps=(pitches||[]).filter(p=>typeof p==='number' && isFinite(p));
  if(!ps.length) return {lo:36, hi:83};
  const mn=Math.min(...ps), mx=Math.max(...ps);
  // 留 1–2 鍵呼吸邊距並對齊乾淨 C–B 八度（最多 6–7.25 個八度，絕大多數曲目一覽全曲零移動）
  let lo=Math.max(21, Math.floor((mn-1)/12)*12);
  let hi=Math.min(108, Math.ceil((mx+2)/12)*12-1);
  while(hi-lo<47){ if(lo>21) lo=Math.max(21,lo-12); if(hi-lo<47 && hi<108) hi=Math.min(108,hi+12); if(lo<=21&&hi>=108) break; }
  if(isBlack(lo) && lo>21) lo--;
  if(isBlack(hi) && hi<108) hi++;
  return {lo, hi};
}
function kbLabel(){
  const el=$('kbRange');
  if(!el || !S.kb) return;
  el.textContent=Core.noteLabel(S.kb.lo,0)+'–'+Core.noteLabel(S.kb.hi,0);
  el.style.cursor='pointer';
  el.title='點一下即刻恢復「全曲最佳固定範圍（零左右移動）」';
}
function kbSet(lo, span, isManual=true){
  span=Math.max(24,Math.min(87,span));
  lo=Math.round(lo/12)*12;
  lo=Math.max(21,Math.min(Math.floor((108-span)/12)*12,lo));
  let hi=Math.min(108,lo+span);
  if(isBlack(lo) && lo>21) lo--;
  if(isBlack(hi) && hi<108) hi++;
  S.kb={lo, hi};
  if(isManual){ S.kbManual=true; S.kbView={...S.kb}; }
  kbLabel();
}
function kbFitScore(resetManual=false){
  if(!S.arr) return;
  if(resetManual){ S.kbManual=false; S.kbView=null; }
  if(S.kbManual && S.kbView) return;
  const vis=(S.arr.parts||[]).filter(p=>!p.hidden && !p.drum);
  const ps=[];
  for(const n of S.arr.rh.concat(S.arr.lh,...vis.map(p=>p.notes))){
    if(n && n.pitch!=null) ps.push(n.pitch);
    if(n && n.grace) for(const g of n.grace) if(g && g.pitch!=null) ps.push(g.pitch);
  }
  S.kb=computeIdealKbRange(ps);
  kbLabel();
  if(resetManual) flashT(`🎹 琴鍵已重設為全曲固定範圍 ${Core.noteLabel(S.kb.lo,0)}–${Core.noteLabel(S.kb.hi,0)}（全曲零左右移動）`);
}
const kbSpan=()=>S.kb?S.kb.hi-S.kb.lo:47;
$('kbL').onclick=()=>{ if(S.kb) kbSet(S.kb.lo-12, kbSpan(), true); };
$('kbR').onclick=()=>{ if(S.kb) kbSet(S.kb.lo+12, kbSpan(), true); };
$('kbLess').onclick=()=>{ if(S.kb){ const sp=kbSpan()-12; kbSet(S.kb.lo+6, sp, true); } };
$('kbMore').onclick=()=>{ if(S.kb){ const sp=kbSpan()+12; kbSet(S.kb.lo-6, sp, true); } };
if($('kbRange')) $('kbRange').onclick=()=>kbFitScore(true);

// v74 嚴格防亂跳：只要目標音全部喺現有 [S.kb.lo, S.kb.hi] 之內（就算啱啱貼住最左／最右邊）就絕對唔郁！
// 只有真正超出畫面時，先配合後續步驟前瞻一次移到能覆蓋最多後續小節嘅位置，將整首歌移動次數壓到最低！
function kbEnsureVisible(curPitches, futureStepPitchLists){
  if(!S.kb) return false;
  const ps=(Array.isArray(curPitches)?curPitches:[curPitches]).filter(p=>typeof p==='number' && isFinite(p));
  if(!ps.length) return false;
  const needLo=Math.min(...ps), needHi=Math.max(...ps);
  if(needLo>=S.kb.lo && needHi<=S.kb.hi) return false; // 已在畫面內，零移動！

  let sp=kbSpan();
  // 若同一拍左右手跨度本身大過目前琴鍵闊度，先適度拉闊至剛好包住兩隻手（唔會左右狂跳）
  if(needHi-needLo>sp){
    sp=Math.min(87, Math.max(sp, Math.ceil((needHi-needLo+2)/12)*12-1));
  }
  // 貪心前瞻：盡可能包住後面最多連續步驟，同時記低第一個超出視窗嘅方向（上／下）
  let winLo=needLo, winHi=needHi, breakDir=0;
  if(Array.isArray(futureStepPitchLists)){
    for(const fps of futureStepPitchLists){
      if(!fps || !fps.length) continue;
      const nLo=Math.min(winLo, ...fps), nHi=Math.max(winHi, ...fps);
      if(nHi-nLo<=sp){ winLo=nLo; winHi=nHi; }
      else { breakDir = (Math.max(...fps)>winHi) ? 1 : -1; break; }
    }
  }
  const minValidLo=Math.max(21, winHi-sp);
  const maxValidLo=Math.min(108-sp, winLo);
  let newLo;
  if(minValidLo>maxValidLo){
    newLo=Math.max(21, Math.min(108-sp, winLo));
  } else {
    // 優先揀 [minValidLo, maxValidLo] 內嘅 C 八度起點；按旋律前進方向預留空間，冇明確方向就揀最接近原位（最少移動）
    const cCands=[];
    for(let c=24; c<=108; c+=12) if(c>=minValidLo && c<=maxValidLo) cCands.push(c);
    if(cCands.length){
      if(breakDir>0) newLo=cCands[cCands.length-1];
      else if(breakDir<0) newLo=cCands[0];
      else newLo=cCands.reduce((a,b)=>Math.abs(b-S.kb.lo)<Math.abs(a-S.kb.lo)?b:a);
    } else {
      newLo = breakDir>0 ? maxValidLo : breakDir<0 ? minValidLo : Math.max(minValidLo, Math.min(maxValidLo, S.kb.lo));
    }
  }
  // 確保左右端點落喺白鍵，同時仍然 100% 包住 [needLo, needHi]
  while(isBlack(newLo) && newLo>21) newLo--;
  let newHi=Math.min(108, Math.max(needHi, newLo+sp));
  while(isBlack(newHi) && newHi<108) newHi++;
  if(newLo===S.kb.lo && newHi===S.kb.hi) return false;
  S.kb={lo:newLo, hi:newHi};
  kbLabel();
  return true;
}

function kbFollow(voice, pitch, futureStepPitchLists){
  if(!S.kb) return;
  let ps=[];
  if(Array.isArray(pitch)) ps=pitch;
  else if(typeof pitch==='number' && isFinite(pitch)) ps=[pitch];
  else {
    let c;
    if(voice==='RH') c=72; else if(voice==='LH') c=50;
    else { const pt=(S.arr.parts||[])[+String(voice).slice(1)]; const I=pt&&INSTR.find(x=>x.id===pt.inst); c=I?I.mid:(pt&&pt.clef==='bass'?50:67); }
    ps=[c];
  }
  kbEnsureVisible(ps, futureStepPitchLists);
}
window.kbFollow=kbFollow;
window.kbEnsureVisible=kbEnsureVisible;
window.kbFitScore=kbFitScore;
// 跌落音符：顯示 / 只要琴鍵 / 收埋（記住你上次揀咩）
function setRoll(m){ document.body.classList.toggle('roll-keys', m==='keys'); document.body.classList.toggle('roll-off', m==='off');
  $('btnRoll').textContent='跌落音符：'+({on:'顯示',keys:'只要琴鍵',off:'收埋'})[m]; try{ localStorage.setItem('os.roll',m); }catch(e){}
  setTimeout(()=>{ try{ sizeCanvas(); }catch(e){} if(S.arr && S.layoutEdit) lineBoxes(); },60); }
window.setRoll=setRoll;
$('btnRoll').onclick=()=>{ const cur=document.body.classList.contains('roll-off')?'off':document.body.classList.contains('roll-keys')?'keys':'on'; setRoll({on:'keys',keys:'off',off:'on'}[cur]); };
setRoll((()=>{ try{ return localStorage.getItem('os.roll')||'on'; }catch(e){ return 'on'; } })());
$('btnCtl').onclick=()=>{ const on=document.body.classList.toggle('ctl-open'); $('btnCtl').textContent=on?'⚙ 樂譜與指法 ▴':'⚙ 樂譜與指法 ▾'; setTimeout(()=>{ try{ sizeCanvas(); }catch(e){} if(S.arr) renderScore(); },50); };
// v51 頂部三大分組選單開關（撳任何一項自動收合，保持介面清爽）
[['grpFileMenu','btnGrpFile'],['grpLearnMenu','btnGrpLearn'],['grpCreateMenu','btnGrpCreate']].forEach(([mId,bId])=>{
  const m=$(mId), b=$(bId); if(!m||!b) return;
  b.onclick=e=>{ e.stopPropagation(); const willOpen=!m.classList.contains('open');
    ['grpFileMenu','grpLearnMenu','grpCreateMenu','exportMenu','symMenu','trkMenu'].forEach(id=>{ const x=$(id); if(x) x.classList.remove('open'); });
    if(willOpen) m.classList.add('open'); };
  m.querySelectorAll('.menu-pop button, .menu-pop label').forEach(el=>el.addEventListener('click',()=>setTimeout(()=>m.classList.remove('open'), 30)));
});
document.addEventListener('click',()=>['grpFileMenu','grpLearnMenu','grpCreateMenu'].forEach(id=>{ const x=$(id); if(x) x.classList.remove('open'); }));
$('btnSnd').onclick=async()=>{ AudioUnlock.kick();
  const say=t=>{ $('tstat').textContent=t; };
  try{ const sy=new Tone.Synth({volume:-8}).toDestination(); const t=Tone.now()+0.05; sy.triggerAttackRelease('C5','8n',t); sy.triggerAttackRelease('E5','8n',t+0.2); sy.triggerAttackRelease('G5','8n',t+0.4); setTimeout(()=>sy.dispose(),1500); }catch(e){}
  setTimeout(async()=>{ const ok=AudioUnlock.running();
    if(!ok){ say('聲音未開到：再撳一次「🔊 測試聲音」。'); return; }
    say('應該聽到「叮叮叮」。跟住係鋼琴聲…'); await ensureSampler(); try{ ['C4','E4','G4','C5'].forEach((n,i)=>sampler.triggerAttackRelease(n,'4n',Tone.now()+0.05+i*0.25,0.8)); }catch(e){}
    setTimeout(()=>say(AudioUnlock.iOS?'聽唔到？iPad：由右上角拉落嚟開控制中心，睇下「鐘仔」（靜音模式）有冇開、音量夠唔夠大；冇聲就關咗 Safari 個 tab 再開過。':'聽唔到？檢查電腦音量同輸出裝置（喇叭 / 耳筒）。'),1400); },400); };
$('btnRestart').onclick=()=>{ seekQ(0); $('scoreWrap').scrollTo({top:0,behavior:'smooth'}); };
document.addEventListener('keydown',e=>{ if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.target.tagName==='TEXTAREA') return;
  if(!$('jpDlg').hidden) return;
  if(window.PianoGame && PianoGame.onKey(e, true)) return;
  if(window.Practice && Practice.onKey(e, true)) return;
  if(S.editing && Ed.key(e)){ e.preventDefault(); return; }
  // 未開「編輯譜」都撳 Ctrl+A：自動開編輯模式再全選
  if(hasOpenOverlay()) return;
  if(!S.editing && S.arr && (e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey && (e.key==='a'||e.key==='A') && !isTextTarget(e.target)){ e.preventDefault(); Ed.start(); setTimeout(()=>Ed.selectAll(),60); return; }
  if(e.code==='Space'){ e.preventDefault(); S.playing?pause():play(); }
  if(e.code==='ArrowLeft') seekQ(curQ()-(S.an?.B||4)); if(e.code==='ArrowRight') seekQ(curQ()+(S.an?.B||4)); });
const SPEEDS=[0.25,0.5,0.6,0.75,0.9,1,1.25,1.5];
function setSpeed(dir){ let i=SPEEDS.indexOf(S.speed)+dir; i=Math.max(0,Math.min(SPEEDS.length-1,i)); S.speed=SPEEDS[i]; $('spd').textContent=S.speed+'x';
  if(S.mode==='audio') audioEl.playbackRate=S.speed; else if(S.arr) T().bpm.value=(S.mode==='score'?S.arr.bpm:60)*S.speed; if(window.DemoMixer) DemoMixer.syncSpeed(S.speed); }
$('spdDown').onclick=()=>setSpeed(-1); $('spdUp').onclick=()=>setSpeed(1);
$('metro').onchange=e=>{ S.metronome=e.target.checked; const was=S.playing, q=curQ(); if(was) pause(); buildPart(); seekQ(q); if(was) play(); };
$('progress').onclick=e=>{ if(!S.arr) return; const r=e.currentTarget.getBoundingClientRect(); seekQ((e.clientX-r.left)/r.width*(S.mode==='score'?playTotalQ():S.arr.totalQ)); };
audioEl.onended=()=>{ if(S.mode==='audio'){ S.playing=false; $('btnPlay').textContent='▶'; } };

/* ---------- 跌落音符 ---------- */
const cv=$('roll'), cx=cv.getContext('2d');
function sizeCanvas(){ const r=cv.getBoundingClientRect(), d=window.devicePixelRatio||1; cv.width=Math.round(r.width*d); cv.height=Math.round(r.height*d); cx.setTransform(d,0,0,d,0,0); }
window.sizeCanvas=sizeCanvas;
sizeCanvas();
$('zoomIn').onclick=()=>{ S.pxq=Math.min(220,S.pxq*1.25); }; $('zoomOut').onclick=()=>{ S.pxq=Math.max(20,S.pxq/1.25); };
const LABELS={finger:'指法',name:'音名',none:'無'};
$('names').onclick=()=>{ S.label=S.label==='finger'?'name':S.label==='name'?'none':'finger'; $('names').textContent='標示：'+LABELS[S.label]; savePrefs(); };
$('names').textContent='標示：'+LABELS[S.label];
const kbHeight=H=>{
  if(document.body.classList.contains('gh-peek')) return Math.min(142, Math.max(106, H*0.80));
  if(document.body.classList.contains('roll-keys')) return H;
  if(window.GhostHands && GhostHands.enabled) return Math.min(130, Math.max(88, H*0.44));
  return Math.min(110,Math.max(64,H*0.34));
};
const pressed=new Map(); // 撳緊嘅琴鍵（支援多指觸控）
// iPad / iPhone：第一下觸控就解鎖聲音（Safari 要喺手指放開時先肯出聲）
// （開聲由 AudioUnlock 處理：每次撳都會試，直到開到）
function keyAt(x,y){
  const W=cv.clientWidth, H=cv.clientHeight, kbH=kbHeight(H), top=H-kbH; if(y<top) return null; const pos=keyGeom(W);
  if(y<top+kbH*0.62) for(const [p,k] of Object.entries(pos)) if(k.black && x>=k.x && x<=k.x+k.w) return +p;
  for(const [p,k] of Object.entries(pos)) if(!k.black && x>=k.x && x<k.x+k.w) return +p;
  return null;
}
const midiName=p=>Tone.Frequency(p,'midi').toNote();
async function pressKey(id,p){ pressed.set(id,p); if(window.Practice && Practice.active) Practice.onInput(p,0.8,true,'screen'); await ensureSampler(); if(pressed.get(id)===p) sampler.triggerAttack(midiName(p),undefined,0.75); }
function releaseKey(id){ const p=pressed.get(id); if(p==null) return; pressed.delete(id); if(window.Practice && Practice.active) Practice.onInput(p,0,false,'screen'); if(sampler && ![...pressed.values()].includes(p)) sampler.triggerRelease(midiName(p)); }
cv.addEventListener('pointerdown',e=>{ const r=cv.getBoundingClientRect(); const p=keyAt(e.clientX-r.left,e.clientY-r.top); if(p==null) return;
  e.preventDefault(); try{ cv.setPointerCapture(e.pointerId); }catch(_){} pressKey(e.pointerId,p);
  // 編輯緊樂譜：撳琴鍵 = 將揀咗嘅休止符變做呢粒音 / 將揀咗嘅音換做呢粒音
  if(S.editing && typeof Ed!=='undefined' && Ed.sel) Ed.A.piano(p, $('edPiano').value==='add' || e.shiftKey, pressed.size>1); });
cv.addEventListener('pointermove',e=>{ if(!pressed.has(e.pointerId)) return; const r=cv.getBoundingClientRect(); const p=keyAt(e.clientX-r.left,e.clientY-r.top);
  if(p!=null && p!==pressed.get(e.pointerId)){ releaseKey(e.pointerId); pressKey(e.pointerId,p); } });
['pointerup','pointercancel','lostpointercapture'].forEach(t=>cv.addEventListener(t,e=>releaseKey(e.pointerId)));
const isBlack=p=>[1,3,6,8,10].includes(p%12);
function keyGeom(W){ const {lo,hi}=S.kb; let whites=0; for(let p=lo;p<=hi;p++) if(!isBlack(p)) whites++;
  const ww=W/whites, bw=ww*0.62; const pos={}; let wi=0;
  for(let p=lo;p<=hi;p++){ if(!isBlack(p)){ pos[p]={x:wi*ww,w:ww,black:false}; wi++; } else pos[p]={x:wi*ww-bw/2,w:bw,black:true}; }
  return pos; }
function rr(x,y,w,h,r){ r=Math.min(r,w/2,h/2); cx.beginPath(); cx.moveTo(x+r,y); cx.arcTo(x+w,y,x+w,y+h,r); cx.arcTo(x+w,y+h,x,y+h,r); cx.arcTo(x,y+h,x,y,r); cx.arcTo(x,y,x+w,y,r); cx.closePath(); }
function drawRoll(q){
  const W=cv.clientWidth, H=cv.clientHeight; if(!W||!H) return;
  const kbH=kbHeight(H), top=H-kbH; const pos=keyGeom(W);
  cx.fillStyle='#121315'; cx.fillRect(0,0,W,H);
  const active=new Map();
  if(S.arr){
    const B=S.arr.B, pxq=S.pxq;
    // 小節線同和弦名
    cx.font='600 13px system-ui,sans-serif';
    const V=S.mode==='score'?PV():S.arr, nBars=V.order?V.order.length:S.arr.totalBars;
    for(let bar=0; bar<=nBars; bar++){ const y=top-(bar*B-q)*pxq; if(y<-20||y>top) continue;
      cx.fillStyle='rgba(255,255,255,0.09)'; cx.fillRect(0,y,W,1);
      for(const c of (S.arr.chords[V.order?V.order[bar]:bar]||[])){ if(!c||c.carried) continue; const yy=top-(bar*B+c.step/4-q)*pxq; if(yy<14||yy>top) continue;
        const tw=cx.measureText(c.name).width; cx.fillStyle='rgba(0,0,0,0.55)'; rr(6,yy-20,tw+12,19,5); cx.fill(); cx.fillStyle='#e8ebef'; cx.fillText(c.name,12,yy-6); }
    }
    for(let b=Math.floor(q); b<q+top/pxq; b++){ const y=top-(b-q)*pxq; if(b%B) { cx.fillStyle='rgba(255,255,255,0.035)'; cx.fillRect(0,y,W,1); } }
    const fifths=S.arr.key.fifths;
    for(const [hand,list,col] of [...(V.parts||[]).filter(p=>!p.hidden&&!p.drum).map(p=>['p',p.notes,p.color]),['l',V.lh,'#60a5fa'],['r',V.rh,'#34d399']]){
      for(const n of list){ const s=n.s/4, e=n.e/4; if(e<q-0.02 || s>q+top/pxq) continue; const k=pos[n.pitch]; if(!k) continue;
        const y1=top-(e-q)*pxq, y0=top-(s-q)*pxq; const yTop=Math.max(-4,y1), yBot=Math.min(top,y0); if(yBot<=yTop) continue;
        const on=s<=q && q<e; if(on) active.set(n.pitch,col);
        const x=k.x+1.5, w=k.w-3;
        cx.fillStyle=on?'#ffffff':col; cx.globalAlpha=on?0.95:0.92; rr(x,yTop,w,yBot-yTop,4); cx.fill(); cx.globalAlpha=1;
        if(on){ cx.strokeStyle=col; cx.lineWidth=2; rr(x,yTop,w,yBot-yTop,4); cx.stroke(); }
        const lb = S.label==='finger' ? (n.finger?String(n.finger):'') : S.label==='name' ? Core.noteLabel(n.pitch,fifths).replace(/\d+$/,'') : '';
        if(lb && w>=13 && yBot-yTop>=16){ cx.font=`700 ${Math.min(S.label==='finger'?15:13,w*0.6)}px system-ui,sans-serif`;
          cx.fillStyle=on?'#0b3b2e':'#06231b'; cx.textAlign='center'; cx.fillText(lb,x+w/2,yBot-5); cx.textAlign='left'; }
      }
    }
  }
  // 琴鍵
  cx.fillStyle='#000'; cx.fillRect(0,top,W,kbH);
  const down=new Set(pressed.values());
  const prH=(window.Practice && Practice.active)?Practice.keyHighlights():null;
  const LET=['C','','D','','E','F','','G','','A','','B'];
  for(const [p,k] of Object.entries(pos)){ if(k.black) continue; const a=(prH&&prH.get(+p))||(down.has(+p)?'#facc15':active.get(+p));
    cx.fillStyle=a||'#f4f4f2'; cx.fillRect(k.x+0.5,top+2,k.w-1,kbH-2);
    // 白鍵底部寫音名；C 鍵加埋八度數字，中央 C (C4) 加上醒目小圓點方便一眼分辨左右手位置
    const isMidC=(+p===60);
    const lt=LET[+p%12]+(+p%12===0?(Math.floor(+p/12)-1):''); const fs=Math.max(9,Math.min(14,k.w*0.42));
    cx.font=`${+p%12===0?700:600} ${fs}px system-ui,sans-serif`; cx.fillStyle=a?'#0b2b22':(isMidC?'#0f8b6d':(+p%12===0?'#2563eb':'#6b7280'));
    cx.textAlign='center'; cx.fillText(lt,k.x+k.w/2,H-7);
    if(isMidC){ cx.beginPath(); cx.arc(k.x+k.w/2, H-fs-11, 2.8, 0, Math.PI*2); cx.fillStyle=a?'#04241b':'#0f8b6d'; cx.fill(); }
    cx.textAlign='left'; }
  for(const [p,k] of Object.entries(pos)){ if(!k.black) continue; const a=(prH&&prH.get(+p))||(down.has(+p)?'#facc15':active.get(+p));
    cx.fillStyle=a||'#1b1c1f'; rr(k.x,top+1,k.w,kbH*0.62,3); cx.fill(); }
  cx.fillStyle=S.mode==='audio'?'#f5b942':'#1fb58f'; cx.fillRect(0,top-1,W,2);
  if(window.GhostHands && GhostHands.enabled){
    GhostHands.drawOnMainRoll(cx, q, pos, top, kbH, W, H);
  }
}
function frame(){
  const prQ=(window.Practice && Practice.active)?Practice.displayQ():null;
  const q=prQ!=null?prQ:curQ();
  if(window.Practice && Practice.active) Practice.tick(q);
  if(window.DemoMixer) DemoMixer.tick(q);
  if(window.TunerFlash) TunerFlash.onFrameTick(q);
  if(window.CelloGuide && CelloGuide.active) CelloGuide.tick(q);
  drawRoll(q);
  if(S.arr){ highlight(q);
    const toT=x=>S.mode==='score'?x*60/S.arr.bpm:(S.mode==='audio' && window.Masterclass && Masterclass.hasAlignMap()?Masterclass.timeOfQ(x):S.an.tOf(x));
    const TQ=S.mode==='score'?playTotalQ():S.arr.totalQ;
    const tot=S.mode==='audio'&&audioEl.duration?audioEl.duration:toT(TQ);
    $('time').textContent=fmt(toT(q))+' / '+fmt(tot);
    $('progFill').style.width=Math.min(100,q/TQ*100)+'%';
    if(S.playing && S.mode!=='audio' && q>TQ+0.5){ pause(); seekQ(0); }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- 匯出 ---------- */
$('btnExport').onclick=e=>{ e.stopPropagation(); $('exportMenu').classList.toggle('open'); };
document.addEventListener('click',()=>$('exportMenu').classList.remove('open'));
function download(blob,name){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },1000); }
const safe=()=>(S.title||'score').replace(/[\\/:*?"<>|]/g,'_');
/* ===================== 樂譜編輯器（MuseScore 式） ===================== */
const Ed = (()=>{
  let sel=null, sel2=null, undo=[], redo=[], curDur=4;
  const hand0=v=>v==='RH'?S.arr.rh:v==='LH'?S.arr.lh:(((S.arr.parts||[])[+String(v).slice(1)])||{notes:[]}).notes;
  const hand=v=>{ const h=hand0(v); for(const n of h) if(n.id==null) n.id=Core.nextId(); return h; };
  const isVoice=v=>v==='RH'||v==='LH'||/^P\d+$/.test(v);
  const vLabel=v=>v==='RH'?'右手':v==='LH'?'左手':(((S.arr.parts||[])[+String(v).slice(1)])||{}).label||'樂器';
  const LET={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  const DUR_NAME={1:'十六分音符',2:'八分音符',3:'附點八分音符',4:'四分音符',6:'附點四分音符',8:'二分音符',12:'附點二分音符',16:'全音符'};
  const durName=d=>DUR_NAME[d]||({'1.33':'三連八分音符','2.67':'三連四分音符','0.67':'三連十六分音符','5.33':'三連二分音符','0.50':'三十二分音符','1.50':'附點十六分音符'})[d.toFixed(2)]||(Math.round(d*100)/100+'/16');
  const absStep=pc=>Core.barStart(S.arr,pc.bar)+pc.piece.pos;
  function entries(){ return (S.abcMap||[]).filter(m=>isVoice(m.voice)); }
  function voiceList(v){ return entries().filter(m=>m.voice===v && !m.piece.tiedFrom).sort((a,b)=>absStep(a)-absStep(b)); }
  function pieceOf(sl){ if(!sl) return null; const L=voiceList(sl.voice);
    if(sl.ids && sl.ids.length){ const m=L.find(m=>!m.piece.rest && (m.piece.notes||[]).some(n=>sl.ids.includes(n.id))); if(m) return m; }
    return L.find(m=>absStep(m)===sl.step) || L.filter(m=>absStep(m)<=sl.step).pop() || null; }
  function selFrom(m, keepFocus){ return {voice:m.voice, step:absStep(m), ids:m.piece.rest?[]:(m.piece.notes||[]).map(n=>n.id), focus:keepFocus??null, rest:!!m.piece.rest, restD:m.piece.d}; }
  function selNotes(sl=sel){ if(!sl||!sl.ids.length) return []; const h=hand(sl.voice); let ns=h.filter(n=>sl.ids.includes(n.id));
    if(sl.focus!=null && ns.length>1){ ns.sort((a,b)=>a.pitch-b.pitch); ns=[ns[Math.min(sl.focus,ns.length-1)]]; } return ns; }
  function snap(){ undo.push(JSON.stringify(state())); if(undo.length>200) undo.shift(); redo=[]; }
  function state(){ const a=S.arr; return {rh:a.rh, lh:a.lh, dyn:a.dyn, key:a.key, B:a.B, meter:a.meter||null, accPref:a.accPref||'auto', swing:a.swing||0, slurs:a.slurs||[], chords:a.chords, hairpins:a.hairpins||[], hairpinSpans:a.hairpinSpans||[], exprs:a.exprs||[], sections:a.sections||[], minBars:a.minBars||0, marks:S.marks, clefs:a.clefs||{},
    parts:(a.parts||[]).map(p=>({...p, bars:undefined})), showPiano:!!a.showPiano, keyCh:S.keyCh||{}}; }
  function restore(st){ const {marks, keyCh, ...rest}=st; Object.assign(S.arr, rest); S.marks=marks||{}; S.keyCh=keyCh||{}; S.arr.barSteps=st.B*4; if(st.meter) S.arr.meter=st.meter; else delete S.arr.meter; syncTimesig(); }
  function refinger(){ const sps=60/S.arr.bpm/4; for(const n of S.arr.rh.concat(S.arr.lh)) n.finger=null;
    Core.assignFingers(S.arr.rh.slice(),false,sps); Core.assignFingers(S.arr.lh.slice(),true,sps); }
  function changed(){ S.dirty=true; S.arr.rh.sort((a,b)=>a.s-b.s||a.pitch-b.pitch); S.arr.lh.sort((a,b)=>a.s-b.s||a.pitch-b.pitch);
    for(const pt of (S.arr.parts||[])) pt.notes.sort((a,b)=>a.s-b.s||a.pitch-b.pitch); if(typeof refreshChrome==='function') refreshChrome(true);
    refinger(); Core.layoutBars(S.arr); const was=S.playing; if(was) pause(); renderScore(); buildPart(); if(was) play();
    $('tstat').textContent=`${S.sourceLabel} · 已修改 · ${S.arr.key.name} · ${S.arr.meter?S.arr.meter.beats+'/'+S.arr.meter.beatType:S.arr.B+'/4'} · ♩=${S.arr.bpm} · ${S.arr.totalBars} 小節`; }
  function paint(){
    if(!S.editing || !S.visual) return;
    document.querySelectorAll('#paper .sel,#paper .sel2').forEach(e=>e.classList.remove('sel','sel2'));
    const pSel=pieceOf(sel);
    const want=[[pSel,'sel'],[pieceOf(sel2),'sel2']];
    if(sel && sel.ids && sel.ids.length && !multi){
      for(const x of entries()){
        if(x!==pSel && x.voice===sel.voice && !x.piece.rest && x.piece.tiedFrom && (x.piece.notes||[]).some(n=>sel.ids.includes(n.id))) want.push([x,'sel']);
      }
    }
    if(multi) for(const m of multi) want.push([m,'sel']);
    if(sel && sel2 && sel2.voice===sel.voice){ const a1=Math.min(sel.step,sel2.step), b1=Math.max(sel.step,sel2.step); for(const m of voiceList(sel.voice)){ const st=absStep(m); if(st>a1 && st<b1) want.push([m,'sel2']); } }
    const eg=S.visual.engraver; if(!eg) return;
    for(const sg of eg.staffgroups) for(const v of sg.voices) for(const c of v.children){
      const ae=c.abcelem; if(!ae || ae.startChar==null || !c.elemset) continue;
      for(const [m,cls] of want){ if(m && ae.startChar<m.e && ae.endChar>m.s) c.elemset.forEach(el=>el.classList && el.classList.add(cls)); }
    }
    // 和弦入面揀咗其中一粒：嗰粒符頭變橙色
    document.querySelectorAll('#paper .selhead').forEach(e=>e.classList.remove('selhead'));
    if(sel && sel.focus!=null && !multi){ const g=geoGet().find(x=>x.m===pieceOf(sel)); if(g && g.c.heads && g.c.heads.length>1){ const hs=[...g.c.heads].sort((a,b)=>a.pitch-b.pitch); const h=hs[Math.min(sel.focus,hs.length-1)]; if(h&&h.graphelem) h.graphelem.classList.add('selhead'); } }
    if(sel){ const ns=selNotes(); try{ kbFollow(sel.voice, ns.length?ns[0].pitch:null); }catch(e){} }
    info();
  }
  function info(){ chips();
    if(multi){ const ns=multiNotes(), b0=Math.min(...multi.map(x=>x.bar)), b1=Math.max(...multi.map(x=>x.bar));
      const vs=[...new Set(multi.map(x=>x.voice))].map(vLabel).join(' + ');
      $('editInfo').textContent=ns.length?`揀咗 ${vs} ${ns.length} 粒音（第 ${b0+1}${b1>b0?'–'+(b1+1):''} 小節）：Shift+→ 揀多啲、Shift+← 縮返；Ctrl+C 複製；Delete 刪、↑↓ 移調、Ctrl+↑↓ 八度`:`框選咗第 ${b0+1}${b1>b0?'–'+(b1+1):''} 小節（得休止符）：撳 Delete = 成個小節刪走`; return; }
    const m=pieceOf(sel); if(!sel||!m){ $('editInfo').textContent=addMode?'加音模式：撳五線譜上面想加音嘅位置（休止符 = 加新音；有音嘅位置 = 加做和弦；Shift+撳 = 換音）':'撳譜上任何一粒音或休止符嚟揀；喺空白位拖一個框可以揀一大拃音'; return; }
    const beat=Math.floor(m.piece.pos/4)+1, f=S.arr.key.fifths;
    const fgTag=n=>n.finger?`(${n.finger}指${n.fingerSrc==='user'?'·自訂':n.fingerSrc==='orig'?'·原譜':''})`:(n.fingerUser==='none'?'(隱藏指法)':'');
    const what=m.piece.rest?'休止符（打 A–G 加音）':selNotes().map(n=>Core.noteLabel(n.pitch,f)+fgTag(n)).join(' ');
    const d=m.piece.rest?m.piece.d:(selNotes()[0]?selNotes()[0].e-selNotes()[0].s:m.piece.d);
    let linkTag='';
    if(!m.piece.rest && sel.ids.length){
      const isTied=entries().some(x=>x.voice===sel.voice && !x.piece.rest && (x.piece.tie||x.piece.tiedFrom) && (x.piece.notes||[]).some(n=>sel.ids.includes(n.id)));
      const slurs=S.arr.slurs||[], hList=hand(sel.voice);
      const mySlurs=slurs.filter(x=>sel.ids.includes(x.a)||sel.ids.includes(x.b));
      const samePitchSlur=mySlurs.some(x=>{ const a=hList.find(n=>n.id===x.a), b=hList.find(n=>n.id===x.b); return a&&b&&a.pitch===b.pitch; });
      if(isTied) linkTag=' · 🔗 連音線（延音長音，陪練只彈一次）';
      else if(samePitchSlur) linkTag=' · ⚠ 同音圓滑線（陪練會當兩粒音！按「連音線」轉做只彈一次）';
      else if(mySlurs.length) linkTag=' · ⌒ 圓滑線';
    }
    $('editInfo').textContent=`${vLabel(sel.voice)} · 第 ${m.bar+1} 小節第 ${beat} 拍 · ${what} · ${durName(d)}${linkTag}${sel2?' → 已揀第二粒（可畫圓滑線／連音線）':''}`;
  }
  function select(m, shift){ if(!m) return;
    // Shift+撳：已經揀咗一段（或者撳另一行）→ 變成範圍選擇，幾行一齊揀（高音 + 低音譜）
    if(shift && (sel||multi)){ const live=!!(R && R.m===multi && multi), r0=curRange();
      if(r0 && (live || multi || m.voice!==sel.voice)){ const O=voiceOrder(), ix=[...r0.vs, m.voice].map(v=>O.indexOf(v)).filter(i=>i>=0);
        setRange({vs:O.slice(Math.min(...ix), Math.max(...ix)+1), lo:Math.min(r0.lo,absStep(m)), hi:Math.max(r0.hi,pEnd(m)), cur:absStep(m)<r0.lo?'lo':'hi'}); return; } }
    multi=null; R=null; if(shift && sel && m.voice===sel.voice){ sel2=selFrom(m); } else { sel=selFrom(m); sel2=null; }
    paint(); const ns=m.piece.rest?[]:(m.piece.notes||[]); if(ns.length && window.Tone){ ensureSampler().then(()=>ns.forEach(n=>sampler.triggerAttackRelease(Tone.Frequency(n.pitch,'midi').toNote(),0.4,undefined,0.7))); } }
  function click(el, ev){ if(suppress) return; lastClickAt=performance.now(); if(el && el.el_type==='clef' && ev){ clefClick(ev); return; } const sc=el&&el.startChar, ec=el&&el.endChar; if(sc==null) return;
    const m=entries().find(m=>sc<m.e && ec>m.s); if(!m) return; select(m, ev&&ev.shiftKey);
    // 撳中和弦入面其中一粒符頭 → 只揀嗰粒（Delete 就淨係刪佢）
    if(ev && !ev.shiftKey && !m.piece.rest && (m.piece.notes||[]).length>1){ const h=hitAt(ev); if(h && h.g.m===m){ const ns=[...m.piece.notes].sort((a,b)=>a.pitch-b.pitch);
        let bi=0; ns.forEach((n,i)=>{ if(Math.abs(n.pitch-h.pitch)<Math.abs(ns[bi].pitch-h.pitch)) bi=i; }); if(Math.abs(ns[bi].pitch-h.pitch)<=2){ sel.focus=bi; paint(); } } } }
  function nav(dir){ const m=pieceOf(sel); if(!m) return; multi=null; R=null; const L=voiceList(sel.voice); const i=L.findIndex(x=>x===m); const n=L[i+dir]; if(n){ sel=selFrom(n); sel2=null; paint(); scrollTo(n); } }
  function scrollTo(m){ const els=[...document.querySelectorAll('#paper .sel')]; if(els[0]) els[0].scrollIntoView({block:'nearest',behavior:'smooth'}); }
  function swapHand(){ if(!sel) return; const vs=[...new Set(entries().map(m=>m.voice))]; const v=vs.length>1?vs[(vs.indexOf(sel.voice)+1)%vs.length]:(sel.voice==='RH'?'LH':'RH'); const L=voiceList(v); const m=L.filter(x=>absStep(x)<=sel.step).pop()||L[0]; if(m){ sel=selFrom(m); sel2=null; paint(); } }
  function nearest(pc, ref){ let best=null; for(let o=1;o<=8;o++){ const p=12*o+pc; if(p<21||p>108) continue; if(best==null||Math.abs(p-ref)<Math.abs(best-ref)) best=p; } return best; }
  function letterPc(L){ const m=pieceOf(sel); const ks=keyAcc(m?keyAtBar(m.bar).fifths:S.arr.key.fifths); return (LET[L]+(ks[L]||0)+12)%12; }
  function keyAcc(f){ const m={}; const SH='FCGDAEB', FL='BEADGCF'; if(f>0) for(let i=0;i<f;i++) m[SH[i]]=1; else for(let i=0;i<-f;i++) m[FL[i]]=-1; return m; }
  function refPitch(v, step){ const h=hand(v).filter(n=>n.s<=step).sort((a,b)=>b.s-a.s); return h[0]?h[0].pitch:(v==='RH'?72:48); }
  // ---- 動作 ----
  const A={
    del(){ if(multi){ const ns=multiNotes(); if(!ns.length){ const b0=Math.min(...multi.map(x=>x.bar)), b1=Math.max(...multi.map(x=>x.bar)); multi=null; delBars(b0,b1); return; }
        snap(); for(const {v,n} of ns){ const h=hand(v); const i=h.indexOf(n); if(i>=0) h.splice(i,1); } const ids=new Set(ns.map(x=>x.n.id)); S.arr.slurs=(S.arr.slurs||[]).filter(x=>!ids.has(x.a)&&!ids.has(x.b));
        multi=null; sel=null; sel2=null; changed(); flash(`刪咗 ${ns.length} 粒音`); return; }
      const ns=selNotes(); if(!ns.length) return; snap(); const h=hand(sel.voice); for(const n of ns) h.splice(h.indexOf(n),1);
      S.arr.slurs=(S.arr.slurs||[]).filter(x=>!ns.some(n=>n.id===x.a||n.id===x.b)); sel={...sel, ids:[], rest:true, focus:null}; changed(); },
    shift(d){ const spd=n=>{ if(Math.abs(d)===1) n.sp=d>0?1:-1; };   // 好似 MuseScore：↑ 半音寫 ♯、↓ 半音寫 ♭（之後可以撳 J 互換）
      if(multi){ const ns=multiNotes(); if(!ns.length) return; snap(); for(const {n} of ns){ n.pitch=Math.max(21,Math.min(108,n.pitch+d)); spd(n); } const keep=multi; changed(); multi=remap(keep); paint(); return; }
      const ns=selNotes(); if(!ns.length) return; snap(); for(const n of ns){ n.pitch=Math.max(21,Math.min(108,n.pitch+d)); spd(n); } changed();
      ensureSampler().then(()=>ns.forEach(n=>sampler.triggerAttackRelease(Tone.Frequency(n.pitch,'midi').toNote(),0.35,undefined,0.7))); },
    dur(d){ curDur=d; markDur(); const ns=sel&&sel.ids.length?hand(sel.voice).filter(n=>sel.ids.includes(n.id)):[]; if(!ns.length) return;
      snap(); setLen(ns,d); changed(); },
    dot(){ const ns=sel&&sel.ids.length?hand(sel.voice).filter(n=>sel.ids.includes(n.id)):[]; if(!ns.length) return; const d=ns[0].e-ns[0].s;
      const nd={2:3,4:6,8:12,3:2,6:4,12:8}[d]; if(!nd) return; snap(); setLen(ns,nd); changed(); },
    stacc(){ const ns=multi?multiNotes().map(x=>x.n):selNotes(); if(!ns.length){ flash('先揀音（拖框可以一次過揀好多粒）'); return; } snap(); const on=!ns.every(n=>n.stacc); ns.forEach(n=>n.stacc=on); const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); } flash(`${on?'加咗':'取消咗'} ${ns.length} 粒音嘅跳音（播放會短啲）`); },
    accent(){ const ns=multi?multiNotes().map(x=>x.n):selNotes(); if(!ns.length) return; snap(); const on=!ns.every(n=>n.accent); ns.forEach(n=>n.accent=on); const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); } },
    tie(){
      let ns=selNotes(); if(!ns.length) return;
      const h=hand(sel.voice); let did=false; snap();
      const s2Ids=(sel2 && sel2.voice===sel.voice && sel2.ids && sel2.ids.length)?new Set(sel2.ids):null;
      for(const n of ns){
        let nx=null;
        if(s2Ids){
          const cand=h.find(x=>x!==n && s2Ids.has(x.id) && x.pitch===n.pitch);
          if(cand && cand.s>n.s) nx=cand;
        }
        if(!nx){
          const cand=h.filter(x=>x!==n && x.pitch===n.pitch && x.s>=n.s+1).sort((a,b)=>a.s-b.s)[0];
          if(cand && cand.s-n.e<=4) nx=cand;
        }
        if(nx){
          n.e=Math.max(n.e, nx.e);
          // 清理同音圓滑線並將連去 nx 嘅外層大圓滑線安全駁返落 n
          if(S.arr.slurs && S.arr.slurs.length){
            S.arr.slurs=S.arr.slurs.filter(x=>!((x.a===n.id&&x.b===nx.id)||(x.a===nx.id&&x.b===n.id)));
            for(const x of S.arr.slurs){ if(x.b===nx.id) x.b=n.id; if(x.a===nx.id) x.a=n.id; }
            S.arr.slurs=S.arr.slurs.filter(x=>x.a!==x.b);
          }
          h.splice(h.indexOf(nx),1); did=true;
        }
      }
      if(did){ sel2=null; changed(); flash('🔗 已合併為連音線（延音長音，陪練只彈一次）'); }
      else {
        undo.pop();
        const alreadyTied=entries().some(x=>x.voice===sel.voice && !x.piece.rest && (x.piece.tie||x.piece.tiedFrom) && (x.piece.notes||[]).some(n=>sel.ids.includes(n.id)));
        flash(alreadyTied?'🔗 呢粒本身已經係連音線（延音長音，陪練只彈一次）':'後面冇緊接嘅同音高音符可以連');
      }
    },
    slur(){ if(!sel||!sel2||!sel.ids.length||!sel2.ids.length){ flash('先撳第一粒音，再 Shift+撳最後一粒'); return; }
      let a=sel, b=sel2; if(b.step<a.step) [a,b]=[b,a]; const ida=a.ids[0], idb=b.ids[0]; snap();
      const ex=(S.arr.slurs||[]).findIndex(x=>x.a===ida&&x.b===idb); S.arr.slurs=S.arr.slurs||[];
      if(ex>=0) S.arr.slurs.splice(ex,1); else S.arr.slurs.push({a:ida,b:idb}); sel2=null; changed(); },
    dyn(v){ const ns=selNotes(); if(!ns.length) return; snap(); const n=ns[0];
      const DVEL={pp:33,p:48,mp:64,mf:80,f:96,ff:111};
      if(!v){ delete n.dynMark; } else if(v==='none'){ n.dynMark='none'; const m=pieceOf(sel); if(m && m.piece.pos===0) S.arr.dyn[m.bar]=null; } else n.dynMark=v;
      if(DVEL[v]){ const h=hand(sel.voice).slice().sort((a,b)=>a.s-b.s);
        for(const x of h){ if(x.s<n.s-1e-6) continue; if(x!==n && x.s>n.s+1e-6 && x.dynMark && x.dynMark!=='none') break; x.vel=DVEL[v]; }
      }
      changed(); },
    caut(){
      const ns=multi?multiNotes().map(x=>x.n):selNotes();
      if(!ns.length){ flash('先揀要切換提醒記號嘅音符'); return; }
      snap(); const on=!ns.every(n=>n.cautAcc);
      ns.forEach(n=>{ if(on) n.cautAcc=true; else delete n.cautAcc; });
      if(on && S.show.cautAcc===false){ S.show.cautAcc=true; savePrefs(); }
      const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); }
      flash(on?`已開啟 ${ns.length} 粒音嘅提醒性臨時記號（強制顯示 ♯/♭/♮）`:`已取消 ${ns.length} 粒音嘅提醒性臨時記號`);
    },
    expr(v){
      const m=pieceOf(sel); if(!m){ flash('先撳譜上任何一粒音或休止符嚟放置表情／速度文字'); return; }
      const st=absStep(m), stf=sel.voice==='LH'?2:1;
      S.arr.exprs=S.arr.exprs||[];
      if(v==='clear'){
        const before=S.arr.exprs.length;
        snap(); S.arr.exprs=S.arr.exprs.filter(x=>!((x.staff||1)===stf && Math.abs(x.s-st)<0.5));
        if(S.arr.exprs.length===before){ undo.pop(); flash('呢個位置未有表情文字'); return; }
        changed(); flash('已清除呢個位置嘅表情文字'); return;
      }
      let place='below', text='';
      if(v==='custom'){
        const inp=prompt('輸入表情或速度文字（例如：Andantino、cantabile、dolce、broader、rit.、sub.）：','');
        if(!inp || !inp.trim()) return;
        text=inp.trim();
        place=/^(andant|allegr|adagio|largo|moderato|presto|vivace|a\s*tempo)/i.test(text)?'above':'below';
      } else {
        const idx=v.indexOf(':');
        if(idx>0){ place=v.slice(0,idx); text=v.slice(idx+1); } else text=v;
      }
      if(!text) return;
      snap();
      S.arr.exprs.push({s:st, staff:stf, text, place});
      if(S.show.expr===false){ S.show.expr=true; savePrefs(); }
      changed(); flash(`已喺第 ${m.bar+1} 小節加入表情「${text}」`);
    },
    finger(v){
      const ns=multi?multiNotes().map(x=>x.n):selNotes();
      if(!ns.length){ flash('先揀要改指法嘅音符（和弦可先撳下方音名揀單一粒音）'); return; }
      snap();
      if(v==='auto'){ ns.forEach(n=>{ delete n.fingerUser; }); }
      else if(v==='none'){ ns.forEach(n=>{ n.fingerUser='none'; }); }
      else { const fv=+v; if(!(fv>=1&&fv<=5)){ undo.pop(); return; } ns.forEach(n=>{ n.fingerUser=fv; }); }
      if(S.show.fingerMode==='off' && v!=='none'){
        S.show.fingerMode='smart'; S.show.finger=true;
        if($('fingerMode')) $('fingerMode').value='smart';
        savePrefs();
      }
      const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); }
      flash(v==='auto'?`已將 ${ns.length} 粒音還原智能推算`:v==='none'?`已隱藏 ${ns.length} 粒音嘅指法`:`已鎖定指法為 ${v} 指（相鄰音符已自動重新銜接）`);
    },
    move(to){ if(multi){ const ns=multiNotes().filter(x=>x.v!==to); if(!ns.length) return; snap(); for(const {v,n} of ns){ const h=hand(v); h.splice(h.indexOf(n),1); hand(to).push(n); } multi=null; changed(); flash(`搬咗 ${ns.length} 粒音去${vLabel(to)}`); return; }
      const ns=selNotes(); if(!ns.length || sel.voice===to) return; snap(); const from=hand(sel.voice), dst=hand(to);
      for(const n of ns){ delete n.finger0; delete n.fingerUser; from.splice(from.indexOf(n),1); dst.push(n); } sel={...sel, voice:to, ids:ns.map(n=>n.id), focus:null}; changed(); },
    letter(L, add){ if(!sel) return; const pc=letterPc(L);
      if(sel.rest || !sel.ids.length){ const m=pieceOf(sel); if(!m) return; const st=absStep(m); const d=Math.min(curDur, m.piece.rest?m.piece.d:curDur);
        snap(); const n={id:Core.nextId(), pitch:nearest(pc, refPitch(sel.voice, st)), s:st, e:st+d, vel:80}; hand(sel.voice).push(n);
        sel={voice:sel.voice, step:st, ids:[n.id], focus:null}; changed(); return; }
      const ns=hand(sel.voice).filter(n=>sel.ids.includes(n.id)); if(!ns.length) return; snap();
      if(add){ const top=Math.max(...ns.map(n=>n.pitch)); let p=nearest(pc, top+6); while(p<=top) p+=12; if(p>108) p-=12;
        const n={id:Core.nextId(), pitch:p, s:ns[0].s, e:ns[0].e, vel:ns[0].vel||80, v2:ns[0].v2}; hand(sel.voice).push(n); sel.ids.push(n.id); }
      else { const tgt=selNotes(); for(const n of tgt){ n.pitch=nearest(pc, n.pitch); delete n.sp; } }
      changed(); },
    // 三連音：一拍入面嘅音（最多三個起音）放去三連音嘅位置；本身係三連音就變返普通八分 / 十六分音符
    trip(){ const ns=sel&&sel.ids.length?hand(sel.voice).filter(n=>sel.ids.includes(n.id)):[]; if(!ns.length){ flash('先揀一粒音'); return; }
      const b0=Math.floor(ns[0].s/4)*4, b1=b0+4, vv=!!ns[0].v2, h=hand(sel.voice).filter(n=>!!n.v2===vv && n.s>=b0-1e-6 && n.s<b1-1e-6);
      const isTrip=h.some(n=>Math.abs(n.s-Math.round(n.s))>1e-6 || Math.abs(n.e-Math.round(n.e))>1e-6);
      const on=[...new Set(h.map(n=>+n.s.toFixed(4)))].sort((a,b)=>a-b);
      if(!isTrip && on.length>3){ flash('一拍入面最多三粒音先可以變三連音'); return; }
      snap();
      if(isTrip){ const P=on.length<=2?[0,2]:[0,2,3]; const idx=x=>on.findIndex(o=>Math.abs(o-x)<1e-3);
        for(const n of h){ const k=idx(+n.s.toFixed(4)), s=b0+P[k]; let e=n.e;
          if(e<=b1+1e-6){ const nx=P[k+1]; e=nx!=null?b0+nx:(Math.abs(n.e-b1)<1e-3?b1:Math.min(b1,s+2)); } n.s=s; n.e=Math.max(e,s+1); } }
      else { const slot={}; let used=-1; for(const x of on){ let k=Math.max(used+1,Math.min(2,Math.round((x-b0)*3/4))); if(k>2) k=2; slot[x]=k; used=k; }
        for(const n of h){ const k=slot[+n.s.toFixed(4)]; const s=b0+k*4/3; let e=n.e;
          if(e<=b1+1e-6 || on.length===1){ const nx=on.find(x=>x>n.s+1e-6); e=nx!=null?b0+slot[nx]*4/3:(on.length===1?s+4/3:b1); } n.s=s; n.e=Math.max(e,s+4/3-1e-9); } }   // 得一粒音：好似 MuseScore 咁變做三連音第一粒，後面係休止符
      sel={...sel, step:h.length?Math.min(...h.filter(n=>sel.ids.includes(n.id)).map(n=>n.s)):sel.step}; changed(); },
    // 撳下面鋼琴琴鍵：休止符 → 變做呢粒音（之後跳去下一格）；音符 → 換做呢粒音；add = 加做和音
    // together = 同時撳緊另一粒（和弦）：加落啱啱入嗰粒音度，唔會跳去下一格
    piano(p, add, together){ if(!sel) return false;
      if(together && lastIn && performance.now()-lastIn.t<5000){ const h=hand(lastIn.voice), n0=h.find(n=>n.id===lastIn.id);
        if(n0){ if(!h.some(n=>Math.abs(n.s-n0.s)<1e-6 && n.pitch===p && !!n.v2===!!n0.v2)) h.push({id:Core.nextId(), pitch:p, s:n0.s, e:n0.e, vel:n0.vel||80, v2:n0.v2}); lastIn.t=performance.now(); changed(); return true; } }
      const m=pieceOf(sel); if(!m) return false;
      if(sel.rest || !sel.ids.length){ const st=absStep(m); const d=m.piece.rest?Math.min(curDur, m.piece.d):curDur;   // 用上面揀咗嘅時值；休止符短過佢就用休止符咁長
        snap(); const n={id:Core.nextId(), pitch:p, s:st, e:st+d, vel:80}; hand(sel.voice).push(n); const v=sel.voice; lastIn={voice:v, id:n.id, t:performance.now()}; changed();
        const L=voiceList(v), nx=L.find(x=>absStep(x)>=st+d-1e-6);
        if(nx){ sel=selFrom(nx); sel2=null; paint(); scrollTo(nx); } else { sel={voice:v, step:st, ids:[n.id], focus:null}; paint(); }
        return true; }
      const ns=hand(sel.voice).filter(n=>sel.ids.includes(n.id)); if(!ns.length) return false; snap();
      if(add){ if(!ns.some(n=>n.pitch===p)){ const n={id:Core.nextId(), pitch:p, s:ns[0].s, e:ns[0].e, vel:ns[0].vel||80, v2:ns[0].v2}; hand(sel.voice).push(n); sel.ids.push(n.id); } }
      else { const tgt=selNotes(); if(tgt.length===1) tgt[0].pitch=p; else { const h=hand(sel.voice); ns.slice(1).forEach(n=>h.splice(h.indexOf(n),1)); ns[0].pitch=p; sel.ids=[ns[0].id]; sel.focus=null; } }
      lastIn={voice:sel.voice, id:ns[0].id, t:performance.now()}; changed(); return true; },
    // 譜號：由揀咗嗰小節開始（嗰小節會喺新一行開始）
    clef(c){ const m=multi?multi[0]:pieceOf(sel); if(!m){ flash('先撳要轉譜號嗰行、嗰個小節入面任何一粒音或者休止符'); return; } setClef(m.voice, m.bar, c); },
    toggleAdd(on){ addMode=on==null?!addMode:!!on; document.body.classList.toggle('edadd',addMode); $('edAdd').classList.toggle('on',addMode); if(addMode){ boxMode=false; $('edBox').classList.remove('on'); document.body.classList.remove('edbox'); } info(); },
    toggleBox(on){ boxMode=on==null?!boxMode:!!on; document.body.classList.toggle('edbox',boxMode); $('edBox').classList.toggle('on',boxMode); if(boxMode){ addMode=false; $('edAdd').classList.remove('on'); document.body.classList.remove('edadd'); } flash(boxMode?'框選：喺譜上拖一個長方形，框住嘅音全部揀晒（iPad 用手指拖都得）':'框選關咗（滑鼠喺空白位拖框一樣得）'); },
    delNote(id){ const v=sel&&sel.voice; if(!v) return; const h=hand(v), n=h.find(x=>x.id===id); if(!n) return; snap(); h.splice(h.indexOf(n),1); sel={...sel, ids:sel.ids.filter(x=>x!==id), focus:null}; if(!sel.ids.length) sel.rest=true; changed(); },
    focusNote(id){ if(!sel) return; const ns=hand(sel.voice).filter(n=>sel.ids.includes(n.id)).sort((a,b)=>a.pitch-b.pitch); const i=ns.findIndex(n=>n.id===id); if(i>=0){ sel.focus=sel.focus===i?null:i; paint(); } },
    // 反覆 / 房子 / 跳轉（以揀咗嗰小節計）
    mark(kind){ const m=pieceOf(sel); if(!m){ flash('先撳譜上一粒音或者休止符（揀小節）'); return; } const b=m.bar; snap(); const M=S.marks=JSON.parse(JSON.stringify(S.marks||{}));
      const tog=(k,v)=>{ M[k]=M[k]||{}; if(M[k][b]===v) delete M[k][b]; else M[k][b]=v; };
      if(kind==='rs') tog('rs',1);
      else if(kind==='re'){ M.re=M.re||{}; const c=M.re[b]; if(!c) M.re[b]=2; else if(c<4) M.re[b]=c+1; else delete M.re[b]; }
      else if(/^v\d/.test(kind)) tog('volta', kind.slice(1));
      else if(kind==='double'||kind==='final') tog('bl',kind);
      else if(kind==='segno'||kind==='coda') tog('head',kind);
      else if(kind==='clear'){ for(const k in M) if(M[k]) delete M[k][b]; }
      else tog('tail',kind);
      changed(); flash(kind==='re'&&S.marks.re&&S.marks.re[b]?`第 ${b+1} 小節尾：反覆 ${S.marks.re[b]} 次`:'改咗（播放會跟反覆 / 跳轉）'); },
    orn(kind){ const ns=selNotes(); if(kind==='cresc'||kind==='dim'){ hairpin(kind==='dim'?'>':'<'); return; }
      if(!ns.length){ flash('先揀一粒音'); return; } snap();
      if(kind==='clearOrn'){ ns.forEach(n=>delete n.orn); S.arr.hairpins=(S.arr.hairpins||[]).filter(x=>!ns.some(n=>n.id===x.a||n.id===x.b)); }
      else { const on=!ns.every(n=>n.orn===kind); ns.forEach(n=>{ if(on) n.orn=kind; else delete n.orn; }); }
      changed(); },
    bars(kind, cnt){ const a=S.arr, bs=a.barSteps, m=multi?multi[0]:pieceOf(sel), m2=multi?multi[multi.length-1]:pieceOf(sel2);
      if(kind.startsWith('tr')){ const d=+kind.slice(2); snap(); transpose(d); changed(); flash(`成份譜移咗 ${d>0?'+':''}${d} 個半音（調號：${S.arr.key.name}）`); return; }
      if(!m && /^ins/.test(kind)) kind='insEnd';
      if(!m && kind!=='paste' && kind!=='insEnd'){ flash('先撳譜上一粒音或者休止符（揀小節）；想揀幾個小節：Shift+撳，或者拖一個框'); return; }
      let b0=m?Math.min(m.bar, m2?m2.bar:m.bar):0, b1=m?Math.max(m.bar, m2?m2.bar:m.bar):0; if(multi){ b0=Math.min(...multi.map(x=>x.bar)); b1=Math.max(...multi.map(x=>x.bar)); } const n=b1-b0+1;
      const shiftMarks=(from,by)=>{ shiftClefs(from,by); const M=JSON.parse(JSON.stringify(S.marks||{})); for(const k in M){ const o={}; for(const x in M[k]){ const xi=+x; if(by<0 && xi>=from && xi<from-by) continue; o[xi>=from?xi+by:xi]=M[k][x]; } M[k]=o; } S.marks=M;
        const KC={}; for(const x in (S.keyCh||{})){ const xi=+x; if(by<0 && xi>=from && xi<from-by) continue; KC[xi>=from?xi+by:xi]=S.keyCh[x]; } S.keyCh=KC;
        S.layout.lines={}; };
      const lists=()=>[a.rh, a.lh, ...(a.parts||[]).map(p=>p.notes)];
      if(kind==='insBefore'||kind==='insAfter'||kind==='insEnd'){ const c=Math.max(1,Math.min(64,Math.round(+cnt)||1)), atBar=kind==='insEnd'?a.totalBars:kind==='insBefore'?b0:b1+1, at=atBar*bs; snap();
        if(multi){ multi=null; R=null; }
        for(const L of lists()) for(const x of L){ if(x.s>=at-1e-6){ x.s+=c*bs; x.e+=c*bs; } else if(x.e>at) x.e=at; }
        while(a.chords.length<atBar) a.chords.push([null]); a.chords.splice(atBar,0,...Array.from({length:c},()=>[null]));
        if(a.dyn) a.dyn.splice(atBar,0,...Array(c).fill(null)); if(atBar<a.totalBars) shiftMarks(atBar,c); else S.layout.lines={};
        a.minBars=a.totalBars+c; const v=(m&&m.voice)||voiceOrder()[0]; changed();
        const t=voiceList(v).find(x=>x.bar===atBar); if(t){ sel=selFrom(t); sel2=null; paint(); scrollTo(t); }
        flash(`${kind==='insEnd'?'喺最尾':kind==='insBefore'?`喺第 ${atBar+1} 小節前面`:`喺第 ${atBar} 小節後面`}加咗 ${c} 個空小節（已經揀咗第一個新小節，可以直接入音）`); return; }
      if(kind==='delBar'){ if(n>=a.totalBars){ flash('唔可以刪晒全部小節'); return; } const s0=b0*bs, s1=(b1+1)*bs; snap(); multi=null;
        for(const L of lists()){ for(let i=L.length-1;i>=0;i--){ const x=L[i]; if(x.s>=s0-1e-6 && x.s<s1-1e-6){ L.splice(i,1); continue; } if(x.s>=s1-1e-6){ x.s-=n*bs; x.e-=n*bs; } else if(x.e>s0) x.e=Math.min(x.e,s0)>x.s?Math.min(x.e,s0):x.e; } }
        a.chords.splice(b0,n); if(a.dyn) a.dyn.splice(b0,n); shiftMarks(b0,-n); a.minBars=Math.max(1,a.totalBars-n); sel=sel2=null; changed(); flash(`刪咗 ${n} 個小節`); return; }
      if(kind==='copy'){ const s0=b0*bs, s1=(b1+1)*bs; const pick=L=>L.filter(x=>x.s>=s0-1e-6&&x.s<s1-1e-6).map(x=>({...keepN(x), s:x.s-s0, e:x.e-s0}));
        clipPut({kind:'bars', n, bs, rh:pick(a.rh), lh:pick(a.lh), parts:(a.parts||[]).map(p=>({inst:p.inst, label:p.label, program:p.program, clef:p.clef, drum:!!p.drum, notes:pick(p.notes)})).filter(p=>p.notes.length)});
        flash(`複製咗第 ${b0+1}${n>1?'–'+(b1+1):''} 小節（所有譜行）。揀另一小節再「貼上」，另一個視窗嘅另一首歌都得`); return; }
      if(kind==='paste'){ const o=clipGet(); if(!o){ flash('未複製嘢'); return; } pasteObj(o); return; } },
    copy(cut){ copyNotes(cut); },
    paste(){ const o=clipGet(); if(!o){ flash('未複製嘢：先揀音撳「📋 複製」'); return; } pasteObj(o); },
    keyChange(v){ const m=pieceOf(sel);
      if(v==='auto'){ snap(); const kc=Core.detectKeyChanges(S.arr); S.keyCh=kc; changed(); const n=Object.keys(kc).length;
        flash(n?`搵到 ${n} 個轉調位：`+Object.entries(kc).map(([b,k])=>`第 ${+b+1} 小節 → ${Core.keyName(k)}`).join('、')+'（唔啱可以 Ctrl+Z）':'搵唔到明顯嘅轉調（成首都係同一個調）'); return; }
      if(!m){ flash('先撳要轉調嗰個小節入面任何一粒音或者休止符'); return; }
      if(v!=='clear'){ const [f,mo]=v.split(':'); const k={fifths:+f, mode:mo};
        if(m.bar===0){ snap(); S.arr.key={...k, name:Core.keyName(k)}; changed(); flash(`譜頭調號改咗做 ${Core.keyName(k)}`); return; }
        snap(); S.keyCh={...(S.keyCh||{}), [m.bar]:k}; changed(); flash(`由第 ${m.bar+1} 小節開始轉 ${Core.keyName(k)}（呢個小節會喺新一行開始）`); return; }
      snap(); const K={...(S.keyCh||{})}; delete K[m.bar]; S.keyCh=K; changed(); flash('取消咗呢度嘅轉調'); },
    lyric(){ const m=pieceOf(sel); if(!m || m.piece.rest){ flash('先撳一粒音（唔係休止符），再撳「🎤 歌詞」'); return; } snap(); lyOpenAt(m.piece.notes[0].id); },
    lyVerse(v){ lyV=v; $('edLyV').value=String(v); if(lyOpen) lyOpenAt(lyOpen.id); },
    lyPaste(){ const m=pieceOf(sel); if(!m || m.piece.rest){ flash('先撳要開始填歌詞嗰粒音'); return; } $('lyDV').value=String(lyV);
      $('lyFrom').textContent=`由「${vLabel(sel.voice)}」第 ${m.bar+1} 小節開始`; $('lyDlg').hidden=false; setTimeout(()=>$('lyText').focus(),30); },
    undo(){ if(!undo.length) return; redo.push(JSON.stringify(state())); restore(JSON.parse(undo.pop())); changed(); },
    redo(){ if(!redo.length) return; undo.push(JSON.stringify(state())); restore(JSON.parse(redo.pop())); changed(); },
  };
  /* ---- 加音模式（似 MuseScore：撳五線譜上面嘅位置加音）、框選、和弦入面揀一粒、譜號 ---- */
  let multi=null, addMode=false, boxMode=false, geo=null, geoVis=null, lastIn=null, suppress=false, lastClickAt=0;
  const CLEF_OFF={treble:0,'treble-8':0,bass:12,alto:6,tenor:8,perc:0};
  function geoGet(){ const vis=S.visual; if(geo && geoVis===vis) return geo; geoVis=vis; geo=[]; const eg=vis&&vis.engraver; if(!eg) return geo; const ents=entries();
    const boxOf=els=>{ let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9; for(const el of els){ if(!el||!el.getBBox) continue; try{ const b=el.getBBox(); if(!b.width&&!b.height) continue; x0=Math.min(x0,b.x); y0=Math.min(y0,b.y); x1=Math.max(x1,b.x+b.width); y1=Math.max(y1,b.y+b.height); }catch(e){} } return x0>x1?null:{x0,y0,x1,y1}; };
    eg.staffgroups.forEach((sg,gi)=>{ for(const v of sg.voices) for(const c of v.children){ const ae=c.abcelem; if(!ae||ae.startChar==null||!c.elemset||!c.elemset.length) continue;
      const m=ents.find(m=>ae.startChar<m.e && ae.endChar>m.s); if(!m) continue;
      const bb=boxOf((c.heads||[]).map(h=>h.graphelem))||boxOf(c.elemset); if(!bb) continue;
      const off=(c.heads||[]).length && ae.pitches && ae.pitches[0] ? ae.pitches[0].verticalPos-ae.pitches[0].pitch : null;
      geo.push({m, gi, st:v.staff, ...bb, off, c}); } });
    return geo; }
  function svgPt(ev){ const svg=$('paper').querySelector('svg'); if(!svg||!svg.getScreenCTM()) return null; const pt=svg.createSVGPoint(); pt.x=ev.clientX; pt.y=ev.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); }
  function clefOff(g){ const same=geoGet().find(x=>x.st===g.st && x.off!=null); return same?same.off:(CLEF_OFF[Core.clefAt(S.arr, g.m.voice, g.m.bar)]??0); }
  function pitchAt(g, y){ const st=g.st, step=(st.bottomLine-st.topLine)/8, v=Math.round(2+(st.bottomLine-y)/step), d=v-clefOff(g);
    const oct=Math.floor(d/7), k=((d%7)+7)%7, L='CDEFGAB'[k], ks=keyAcc(keyAtBar(g.m.bar).fifths); return Math.max(21,Math.min(108,60+12*oct+[0,2,4,5,7,9,11][k]+(ks[L]||0))); }
  function hitAt(ev){ const p=svgPt(ev); if(!p) return null; const G=geoGet(); let best=null;
    for(const g of G){ const st=g.st, step=(st.bottomLine-st.topLine)/8, d=p.y<st.topLine?st.topLine-p.y:p.y>st.bottomLine?p.y-st.bottomLine:0; if(d>7*step) continue; if(!best||d<best.d-1e-6) best={st,d}; }
    if(!best) return null; const cand=G.filter(g=>g.st===best.st); if(!cand.length) return null;
    let g=cand.find(g=>p.x>=g.x0-3 && p.x<=g.x1+3); if(!g) g=cand.reduce((a,b)=>Math.abs((a.x0+a.x1)/2-p.x)<=Math.abs((b.x0+b.x1)/2-p.x)?a:b);
    return {g, p, pitch:pitchAt(g,p.y)}; }
  function beep(p){ ensureSampler().then(()=>{ try{ sampler.triggerAttackRelease(Tone.Frequency(p,'midi').toNote(),0.4,undefined,0.7); }catch(e){} }); }
  function addClick(ev){ const h=hitAt(ev); if(!h){ flash('撳五線譜上面（譜線附近）嘅位置'); return; } const {g,pitch}=h; multi=null; sel=selFrom(g.m); sel2=null;
    if(g.m.piece.rest || ev.shiftKey) A.piano(pitch,false);
    else { const ns=g.m.piece.notes||[], ex=ns.find(n=>n.pitch===pitch); if(ex){ sel.focus=[...ns].sort((a,b)=>a.pitch-b.pitch).indexOf(ex); paint(); } else A.piano(pitch,true); }
    beep(pitch); }
  /* 漸強 < / 漸弱 >：揀一段（撳第一粒，Shift+→ 或者 Shift+撳最後一粒；拖框都得），每行由第一粒音畫到最後一粒；
     鋼琴右手 + 左手一齊揀 = 一個記號（畫喺右手下面，兩隻手一齊跟） */
  function hairpin(t){ let spans=[];
    const r=curRange();
    if(r && (multi||sel2)){ const ents=multi||[pieceOf(sel),pieceOf(sel2)].filter(Boolean); const byV=new Map(); for(const m of ents){ if(m.piece.rest || !(m.piece.notes||[]).length) continue; if(!byV.has(m.voice)) byV.set(m.voice,[]); byV.get(m.voice).push(m); }
      if(byV.has('RH') && byV.has('LH')) byV.delete('LH');
      for(const [v,L] of byV){ L.sort((x,y)=>absStep(x)-absStep(y)); const a=L[0], b=L[L.length-1]; if(a===b) continue; spans.push([a.piece.notes[0].id, b.piece.notes[0].id]); } }
    if(!spans.length){ flash('先揀一段：撳第一粒音，再 Shift+→（或者 Shift+撳最後一粒），之後撳「'+(t==='<'?'＜ 漸強':'＞ 漸弱')+'」'); return; }
    snap(); const H=S.arr.hairpins=(S.arr.hairpins||[]); for(const [a,b] of spans){ for(let i=H.length-1;i>=0;i--) if(H[i].a===a||H[i].b===b) H.splice(i,1); H.push({a, b, t}); }
    const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); }
    flash(`加咗${t==='<'?'漸強 ＜':'漸弱 ＞'}${spans.length>1?'（'+spans.length+' 行）':''}；播放會${t==='<'?'慢慢大聲':'慢慢細聲'}。想刪：揀返嗰段撳「裝飾 / 表情 ▾ → ✕ 清除」`); }
  // ♯ ↔ ♭ 互換（例如 F♯ ↔ G♭）：只係改寫法，音高唔變
  function enh(){ const ns=multi?multiNotes().map(x=>x.n):selNotes(); const blk=ns.filter(n=>[1,3,6,8,10].includes(((n.pitch%12)+12)%12));
    if(!ns.length){ flash('先揀音（可以 Ctrl+A 全選），再撳「♯ ↔ ♭」或者 J'); return; }
    if(!blk.length){ flash('揀咗嘅都係白鍵（冇 ♯ / ♭ 可以互換）'); return; }
    const pref=S.arr.accPref==='flat'?-1:S.arr.accPref==='sharp'?1:0;
    const cur=n=>Core.spellPitch(n.pitch, keyAtBar(Math.floor(n.s/S.arr.barSteps)).fifths, pref, (n.spU||!pref)?n.sp:undefined).alter;
    const to=blk.every(n=>cur(n)===blk.map(cur)[0]) ? -cur(blk[0]) : -1;   // 全部一樣 → 換去另一邊；有 ♯ 有 ♭ → 統一做 ♭
    snap(); for(const n of blk){ n.sp=to; n.spU=true; } const keep=multi; changed(); if(keep){ multi=remap(keep); paint(); }
    flash(`${blk.length} 粒音改咗用 ${to>0?'♯':'♭'} 寫（例如 ${Core.noteLabel(blk[0].pitch, keyAtBar(Math.floor(blk[0].s/S.arr.barSteps)).fifths, pref, to)}）。成份譜：上面「升降記號」揀 ♯ / ♭ 為主`); }
  function multiNotes(){ const out=[], seen=new Set(); for(const m of multi||[]){ if(m.piece.rest) continue; const h=hand(m.voice); for(const n of (m.piece.notes||[])){ if(seen.has(n.id)) continue; const x=h.find(y=>y.id===n.id); if(x){ seen.add(n.id); out.push({v:m.voice, n:x}); } } } return out; }   // 連音線跨小節嗰粒唔好計兩次
  function remap(old){ const ids=new Set(); for(const m of old||[]) for(const n of (m.piece.notes||[])) ids.add(n.id); const ents=entries().filter(m=>!m.piece.rest && (m.piece.notes||[]).some(n=>ids.has(n.id))); return ents.length?ents:null; }
  function boxSelect(r){ const a=svgPt({clientX:Math.min(r.x0,r.x1), clientY:Math.min(r.y0,r.y1)}), b=svgPt({clientX:Math.max(r.x0,r.x1), clientY:Math.max(r.y0,r.y1)}); if(!a||!b) return;
    const hit=geoGet().filter(g=>g.x1>=a.x && g.x0<=b.x && g.y1>=a.y && g.y0<=b.y).map(g=>g.m); const uniq=[...new Set(hit)];
    R=null; if(!uniq.length){ multi=null; paint(); return; } if(uniq.length===1){ select(uniq[0]); return; }
    uniq.sort((x,y)=>x.voice<y.voice?-1:x.voice>y.voice?1:absStep(x)-absStep(y)); multi=uniq; sel=selFrom(uniq[0]); sel2=null; paint(); }
  /* ---- 範圍選擇（似 MuseScore）：Ctrl+A 全選；Shift+→ / Ctrl+→ 逐粒伸長、Shift+← 縮返；Ctrl+Shift+→ 逐個小節；Shift+撳另一行 = 幾行一齊揀 ---- */
  let R=null;   // {vs:[譜行，由上至下], lo, hi（步）, cur:'hi'|'lo' 邊一頭喺度郁, m:對應嘅 multi}
  const pEnd=m=>absStep(m)+m.piece.d;
  function voiceOrder(){ return [...new Set(entries().map(m=>m.voice))]; }
  function rangeEnts(r){ return entries().filter(m=>r.vs.includes(m.voice) && absStep(m)>=r.lo-1e-6 && absStep(m)<r.hi-1e-6)
    .sort((x,y)=>r.vs.indexOf(x.voice)-r.vs.indexOf(y.voice)||absStep(x)-absStep(y)); }
  function setRange(r, scrollEnd){ const ents=rangeEnts(r); if(!ents.length) return false; multi=ents; R={...r, cur:r.cur||'hi', m:multi};
    const first=ents.find(m=>!m.piece.tiedFrom)||ents[0]; sel=selFrom(first); sel2=null; paint();
    if(scrollEnd){ const tgt=R.cur==='lo'?ents.reduce((a,b)=>absStep(b)<absStep(a)?b:a):ents.reduce((a,b)=>absStep(b)>=absStep(a)?b:a);
      const g=geoGet().find(x=>x.m===tgt), el=g&&g.c.elemset&&g.c.elemset[0]; if(el&&el.scrollIntoView) el.scrollIntoView({block:'nearest', inline:'nearest'}); }
    return true; }
  function curRange(){ if(R && R.m===multi && multi) return R;
    if(multi && multi.length){ const vs=voiceOrder().filter(v=>multi.some(m=>m.voice===v)); return {vs, lo:Math.min(...multi.map(absStep)), hi:Math.max(...multi.map(pEnd)), cur:'hi'}; }
    const m=pieceOf(sel); if(!m) return null; const m2=(sel2&&sel2.voice===sel.voice)?pieceOf(sel2):null;
    return {vs:[sel.voice], lo:m2?Math.min(absStep(m),absStep(m2)):absStep(m), hi:m2?Math.max(pEnd(m),pEnd(m2)):pEnd(m), cur:'hi'}; }
  function extend(dir, byBar){ const r0=curRange(); if(!r0) return; const r={...r0}, bs=S.arr.barSteps, ents=entries(), total=Math.max(...ents.map(pEnd));
    const B=[...new Set(ents.filter(m=>r.vs.includes(m.voice)).flatMap(m=>[absStep(m),pEnd(m)]).map(x=>+x.toFixed(4)))].sort((a,b)=>a-b);
    const next=x=>byBar?Math.min(total,(Math.floor(x/bs+1e-6)+1)*bs):B.find(b=>b>x+1e-6);
    const prev=x=>byBar?Math.max(0,(Math.ceil(x/bs-1e-6)-1)*bs):[...B].reverse().find(b=>b<x-1e-6);
    if(dir>0){ if(r.cur==='lo'){ const n=next(r.lo); if(n!=null && n<r.hi-1e-6) r.lo=n; else { r.cur='hi'; const h=next(r.hi); if(h!=null) r.hi=h; } }
      else { const h=next(r.hi); if(h==null || h<=r.hi+1e-6){ flash('已經揀到最尾'); return; } r.hi=h; } }
    else { if(r.cur==='hi'){ const p=prev(r.hi); if(p!=null && p>r.lo+1e-6) r.hi=p; else { r.cur='lo'; const l=prev(r.lo); if(l!=null) r.lo=l; } }
      else { const l=prev(r.lo); if(l==null || l>=r.lo-1e-6){ flash('已經揀到最頭'); return; } r.lo=l; } }
    setRange(r, true); }
  function selectAll(){ const vs=voiceOrder(); if(!vs.length) return; const ents=entries(), total=Math.max(...ents.map(pEnd));
    if(setRange({vs, lo:0, hi:total, cur:'hi'})) flash(`全選咗 ${multiNotes().length} 粒音（${vs.map(vLabel).join(' + ')}）：Ctrl+C 複製，撳要貼嘅位置再 Ctrl+V`); }
  function delBars(b0,b1){ const keep=multi; multi=[...entries().filter(m=>m.bar===b0)].slice(0,1).concat(entries().filter(m=>m.bar===b1).slice(0,1)); if(multi.length<1){ multi=keep; return; } A.bars('delBar'); multi=null; }
  function shiftClefs(from,by){ const a=S.arr, C=a.clefs||{}, out={}; for(const v in C){ out[v]={}; for(const k in C[v]){ const ki=+k; if(by<0 && ki>=from && ki<from-by) continue; out[v][ki>=from&&ki>0?ki+by:ki]=C[v][k]; } } a.clefs=out; }
  function setClef(v, bar, c){ const a=S.arr; snap(); a.clefs=JSON.parse(JSON.stringify(a.clefs||{})); const C=a.clefs[v]=a.clefs[v]||{};
    if(c==='default'){ delete C[bar]; } else { C[bar]=c; const prev=bar>0?Core.clefAt({...a, clefs:{...a.clefs, [v]:Object.fromEntries(Object.entries(C).filter(([k])=>+k<bar))}}, v, bar-1):null; if(prev===c) delete C[bar]; }
    changed(); const NM={treble:'高音譜號',bass:'低音譜號',alto:'中音譜號',tenor:'次中音譜號','treble-8':'高音譜號（低八度）',default:'預設譜號'};
    flash(`${vLabel(v)}：由第 ${bar+1} 小節開始用${NM[c]||c}${bar>0?'（呢小節喺新一行開始）':''}。音高冇變，只係換寫法；Ctrl+Z 可以復原`); }
  function clefClick(ev){ const h=hitAt(ev); if(!h) return; const v=h.g.m.voice, line=geoGet().filter(x=>x.st===h.g.st), bar=Math.min(...line.map(x=>x.m.bar));
    const cur=Core.clefAt(S.arr, v, bar); setClef(v, bar, cur==='treble'||cur==='treble-8'?'bass':'treble'); }
  function chips(){ const box=$('edNotes'); if(!box) return; if(multi||!sel||sel.rest||!sel.ids.length){ box.innerHTML=''; return; }
    const f=keyAtBar(pieceOf(sel)?pieceOf(sel).bar:0).fifths, ns=hand(sel.voice).filter(n=>sel.ids.includes(n.id)).sort((a,b)=>a.pitch-b.pitch);
    if(ns.length<2 && !addMode){ box.innerHTML=''; return; }
    box.innerHTML='和弦：'+ns.map((n,i)=>`<span class="ednote ${sel.focus===i?'on':''}"><a href="#" data-f="${n.id}" title="淨係揀呢粒（再撳 = 揀返成個和弦）">${Core.noteLabel(n.pitch,f)}${n.finger?'['+n.finger+']':''}</a><a href="#" data-x="${n.id}" title="刪走呢粒">✕</a></span>`).join('')+' <small>＋加音：Shift+字母、「加音模式」撳譜、或者同時撳幾粒琴鍵</small>';
    box.querySelectorAll('[data-f]').forEach(a=>a.onclick=e=>{ e.preventDefault(); A.focusNote(+a.dataset.f); });
    box.querySelectorAll('[data-x]').forEach(a=>a.onclick=e=>{ e.preventDefault(); A.delNote(+a.dataset.x); }); }
  // 滑鼠 / 觸控：加音模式、拖框
  { const paper=$('paper'); let bx=null, rect=null;
    paper.addEventListener('pointerdown', ev=>{ if(!S.editing || (ev.button!=null && ev.button!==0)) return;
      if(ev.target.closest && ev.target.closest('.abcjs-clef') && !addMode){ ev.preventDefault(); ev.stopPropagation(); clefClick(ev); suppress=true; setTimeout(()=>suppress=false,300); return; }
      if(addMode){ ev.preventDefault(); ev.stopPropagation(); addClick(ev); suppress=true; setTimeout(()=>suppress=false,300); return; }
      const onEl=ev.target.closest && ev.target.closest('.abcjs-note,.abcjs-rest,.abcjs-chord');
      // 撳每行開頭嘅譜號 / 調號位置 → 高音 ↔ 低音譜號
      // （放手嗰陣先轉；拖嘅話就係框選）
      let clefZone=false; if(!onEl && !boxMode){ const h=hitAt(ev); if(h){ const st=h.g.st, step=(st.bottomLine-st.topLine)/8, line=geoGet().filter(x=>x.st===st), minX=Math.min(...line.map(x=>x.x0));
          clefZone=h.p.x<minX-8 && h.p.y>st.topLine-3*step && h.p.y<st.bottomLine+3*step; } }
      if(onEl && !boxMode) return; if(ev.pointerType!=='mouse' && !boxMode && !clefZone) return;
      bx={x0:ev.clientX, y0:ev.clientY, x1:ev.clientX, y1:ev.clientY, id:ev.pointerId, on:false, clef:clefZone, cx:ev.clientX, cy:ev.clientY, touch:ev.pointerType!=='mouse' && !boxMode, shift:ev.shiftKey}; }, true);
    window.addEventListener('pointermove', ev=>{ if(!bx || ev.pointerId!==bx.id) return; bx.x1=ev.clientX; bx.y1=ev.clientY; if(!bx.on && Math.hypot(bx.x1-bx.x0, bx.y1-bx.y0)<6) return;
      if(bx.touch){ bx=null; return; }   // iPad 冇開框選：手指拖 = 捲動
      bx.on=true; ev.preventDefault(); if(!rect){ rect=document.createElement('div'); rect.className='boxsel'; document.body.appendChild(rect); }
      Object.assign(rect.style,{left:Math.min(bx.x0,bx.x1)+'px', top:Math.min(bx.y0,bx.y1)+'px', width:Math.abs(bx.x1-bx.x0)+'px', height:Math.abs(bx.y1-bx.y0)+'px'}); }, {passive:false});
    const end=ev=>{ if(!bx || ev.pointerId!==bx.id) return; const b=bx; bx=null; if(rect){ rect.remove(); rect=null; }
      if(!b.on){ if(b.clef && ev.type==='pointerup'){ suppress=true; setTimeout(()=>suppress=false,300); clefClick({clientX:b.cx, clientY:b.cy}); return; }
        // 撳五線譜上面嘅空位（唔係正正撳中粒音）：揀返最近嗰格 → 可以喺度 Ctrl+V 貼上
        if(ev.type==='pointerup' && !b.touch){ const t0=performance.now(); setTimeout(()=>{ if(lastClickAt>=t0-50) return; const h=hitAt({clientX:b.cx, clientY:b.cy}); if(h) select(h.g.m, b.shift); },40); }
        return; }
      suppress=true; setTimeout(()=>suppress=false,300); boxSelect(b); };
    window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); }
  /* ---- 轉調號 ---- */
  function keyAtBar(b){ let k=S.arr.key; for(const x of Object.keys(S.keyCh||{}).map(Number).sort((p,q)=>p-q)) if(x>0 && x<=b) k={...S.arr.key, ...S.keyCh[x]}; return k; }
  /* ---- 複製 / 貼上：用系統剪貼簿（Ctrl+C / V，另一個瀏覽器都得）＋本機記錄（同一個瀏覽器另一個視窗、iPad 按鈕）---- */
  const CLIPK='os.clip'; let lastClip='', lastClipAt=0, pasteTimer=null;
  const keepN=n=>({pitch:n.pitch, s:n.s, e:n.e, vel:n.vel, orn:n.orn, grace:n.grace?n.grace.map(g=>({...g})):undefined, finger0:n.finger0, fingerUser:n.fingerUser, sp:n.sp, cautAcc:n.cautAcc, ly:n.ly?[...n.ly]:undefined, stacc:n.stacc, accent:n.accent, v2:n.v2});
  function clipPut(o){ const t=JSON.stringify({musicEditor:1, ...o}); lastClip=t; lastClipAt=Date.now(); try{ localStorage.setItem(CLIPK,t); }catch(e){}
    try{ if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).catch(()=>{}); }catch(e){} return t; }
  function clipGet(){ try{ const o=JSON.parse(localStorage.getItem(CLIPK)||'null'); return o&&o.musicEditor?o:null; }catch(e){ return null; } }
  function selRange(){ if(multi && multi.length){ const vs=[...new Set(multi.map(x=>x.voice))]; if(vs.length===1){ const endOf=x=>x.piece.rest?absStep(x)+x.piece.d:Math.max(absStep(x)+x.piece.d, ...(x.piece.notes||[]).map(n=>n.e));
        return {v:vs[0], a:Math.min(...multi.map(absStep)), b:Math.max(...multi.map(endOf))}; } return {multiVoice:true}; }
    const m=pieceOf(sel); if(!m) return null; const m2=(sel2 && sel2.voice===sel.voice)?pieceOf(sel2):null; let A1=m, B1=m2||m; if(absStep(B1)<absStep(A1)) [A1,B1]=[B1,A1];
    const endOf=x=>x.piece.rest?absStep(x)+x.piece.d:Math.max(absStep(x)+x.piece.d, ...(x.piece.notes||[]).map(n=>n.e));
    return {v:sel.voice, a:absStep(A1), b:endOf(B1)}; }
  function copyNotes(cut){ const r=selRange(), R0=curRange();
    // 揀咗幾行（例如高音 + 低音譜、鋼琴 + 大提琴）：每行嗰段一齊複製，貼嘅時候一齊貼
    if(R0 && R0.vs.length>1){ const len=R0.hi-R0.lo;
      const voices=R0.vs.map(v=>({v, label:vLabel(v), notes:hand(v).filter(n=>n.s>=R0.lo-1e-6 && n.s<R0.hi-1e-6).map(n=>({...keepN(n), s:n.s-R0.lo, e:Math.min(n.e,R0.hi)-R0.lo}))}));
      const cnt=voices.reduce((t,x)=>t+x.notes.length,0), t=clipPut({kind:'range', len, voices});
      if(cut){ snap(); for(const v of R0.vs){ const L=hand(v); for(let i=L.length-1;i>=0;i--) if(L[i].s>=R0.lo-1e-6 && L[i].s<R0.hi-1e-6) L.splice(i,1); } multi=null; R=null; changed(); }
      flash(`${cut?'剪咗':'複製咗'} ${voices.map(x=>x.label).join(' + ')} 共 ${cnt} 粒音（${+(len/4).toFixed(2)} 拍）。撳要貼嘅位置（一粒音或休止符），再 Ctrl+V /「📌 貼上」`); return t; }
    if(!r){ flash('先撳第一粒音，再 Shift+撳最後一粒，揀要複製嘅一段'); return null; } const L=hand(r.v);
    const ns=L.filter(n=>n.s>=r.a-1e-6 && n.s<r.b-1e-6).map(n=>({...keepN(n), s:n.s-r.a, e:n.e-r.a}));
    const t=clipPut({kind:'notes', len:r.b-r.a, notes:ns, from:vLabel(r.v)});
    if(cut){ snap(); for(let i=L.length-1;i>=0;i--) if(L[i].s>=r.a-1e-6 && L[i].s<r.b-1e-6) L.splice(i,1); changed(); }
    flash(`${cut?'剪咗':'複製咗'} ${ns.length} 粒音（${+((r.b-r.a)/4).toFixed(2)} 拍）。撳要貼嘅位置，再 Ctrl+V /「📌 貼上」（另一行、另一個視窗嘅另一首歌都得）`); return t; }
  function putRange(L, src, s0, len){ for(let i=L.length-1;i>=0;i--){ const n=L[i]; if(n.s>=s0-1e-6 && n.s<s0+len-1e-6) L.splice(i,1); else if(n.s<s0 && n.e>s0) n.e=s0; }
    for(const n of src) L.push({...n, id:Core.nextId(), s:n.s+s0, e:n.e+s0, ly:n.ly?[...n.ly]:undefined}); }
  function pasteObj(o){ const a=S.arr, m=pieceOf(sel);
    if(o.kind==='range'){ if(!m){ flash('先撳要貼去嘅位置（一粒音或者休止符）'); return; }
      const O=voiceOrder(), v0=sel.voice, pos=absStep(m), bar=m.bar, beat=+(m.piece.pos/4+1).toFixed(2), ids=o.voices.map(x=>x.v);
      // 原本嘅譜行呢份譜都有，而你撳嘅係其中一行 → 每行貼返落自己嗰行；否則由你撳嗰行開始，順住向下貼
      const ident=ids.includes(v0) && ids.every(v=>O.includes(v)) && new Set(ids).size===ids.length, base=O.indexOf(v0);
      const tg=o.voices.map((x,k)=>ident?x.v:O[base+k]), skip=tg.filter(t=>!t).length; snap(); const done=[]; let cnt=0;
      o.voices.forEach((x,k)=>{ const t=tg[k]; if(!t) return; putRange(hand(t), x.notes, pos, o.len); done.push(t); cnt+=x.notes.length; });
      a.minBars=Math.max(a.totalBars, Math.ceil((pos+o.len)/a.barSteps-1e-6)); changed();
      setRange({vs:voiceOrder().filter(v=>done.includes(v)), lo:pos, hi:pos+o.len, cur:'hi'});
      flash(`貼咗 ${cnt} 粒音落 ${done.map(vLabel).join(' + ')}（由第 ${bar+1} 小節第 ${beat} 拍開始）${skip?`；有 ${skip} 行冇地方貼（下面冇咁多行譜）`:''}。唔啱可以 Ctrl+Z`); return; }
    if(o.kind==='notes'){ if(!m){ flash('先撳要貼去嘅位置（一粒音或者休止符）'); return; } const v=sel.voice, pos=absStep(m), end=pos+o.len; snap();
      putRange(hand(v), o.notes, pos, o.len); a.minBars=Math.max(a.totalBars, Math.ceil(end/a.barSteps)); changed();
      const nx=voiceList(v).find(x=>absStep(x)>=end-1e-6); if(nx){ sel=selFrom(nx); sel2=null; paint(); }
      flash(`貼咗 ${o.notes.length} 粒音落「${vLabel(v)}」`); return; }
    if(o.kind==='bars'){ if(!m){ flash('先撳要貼去嗰個小節'); return; } const s0=m.bar*a.barSteps, len=o.n*o.bs; snap();
      putRange(a.rh, o.rh||[], s0, len); putRange(a.lh, o.lh||[], s0, len); const used=new Set();
      for(const cp of (o.parts||[])){ let pt=(a.parts||[]).find(p=>!used.has(p) && ((cp.inst && p.inst===cp.inst) || p.label===cp.label));
        if(!pt){ pt=INSTR.some(I=>I.id===cp.inst)?mkPart(cp.inst):Object.assign(mkPart('piano2'),{label:cp.label, short:String(cp.label).slice(0,2), program:cp.program, clef:cp.clef, drum:cp.drum, inst:undefined, lo:undefined, hi:undefined}); (a.parts=a.parts||[]).push(pt); }
        used.add(pt); putRange(pt.notes, cp.notes, s0, len); }
      a.minBars=Math.max(a.totalBars, m.bar+Math.ceil(len/a.barSteps)); changed(); flash(`貼咗 ${o.n} 個小節`); return; } }
  /* ---- 歌詞：n.ly[段] ；字尾「-」= 同下一粒音連字 ---- */
  let lyV=0, lyOpen=null, lyBusy=false;
  const lyGet=(piece,v)=>{ const n=(piece.notes||[]).find(n=>n.ly && n.ly[v]); return n?n.ly[v]:''; };
  function lySet(piece,v,t){ for(const n of (piece.notes||[])) if(n.ly){ n.ly[v]=''; if(n.ly.every(x=>!x)) delete n.ly; } if(!t) return;
    const n=(piece.notes||[])[0]; if(!n) return; n.ly=n.ly||[]; while(n.ly.length<=v) n.ly.push(''); n.ly[v]=t; }
  const lyNotes=v=>voiceList(v).filter(m=>!m.piece.rest);
  const CJK=/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/, PUN=/[\u3000-\u303f\uff00-\uffef]/;
  function lyTokens(text){ const out=[]; let w=''; const flush=()=>{ if(!w) return; if(/^_+$/.test(w)) for(const _ of w) out.push(''); else w.split(/(?<=-)/).forEach(x=>{ if(x && x!=='-') out.push(x); }); w=''; };
    for(const ch of String(text)){ if(/\s/.test(ch) || PUN.test(ch)){ flush(); continue; } if(CJK.test(ch)){ flush(); out.push(ch); continue; } w+=ch; } flush(); return out; }
  function lyApply(voice, startId, text, v){ const L=lyNotes(voice); let i=L.findIndex(x=>(x.piece.notes||[]).some(n=>n.id===startId)); if(i<0) return 0; const toks=lyTokens(text);
    toks.forEach((t,k)=>{ if(L[i+k]) lySet(L[i+k].piece, v, t); }); return toks.length; }
  function lyElOf(m){ const eg=S.visual&&S.visual.engraver; if(!eg) return null; for(const sg of eg.staffgroups) for(const vv of sg.voices) for(const c of vv.children){ const ae=c.abcelem;
      if(ae && ae.startChar!=null && ae.startChar<m.e && ae.endChar>m.s && c.elemset && c.elemset[0]) return c.elemset[0]; } return null; }
  function lyInput(){ let inp=$('lyIn'); if(inp) return inp; inp=document.createElement('input'); inp.id='lyIn'; inp.className='lyin'; inp.autocomplete='off'; inp.setAttribute('autocapitalize','off'); inp.setAttribute('autocorrect','off'); inp.spellcheck=false;
    inp.addEventListener('keydown',e=>{ if(e.isComposing || e.keyCode===229) return; e.stopPropagation();
      if(e.key===' '||e.key==='Tab'){ e.preventDefault(); lyCommit(inp.value, e.shiftKey?-1:1); }
      else if(e.key==='-'){ e.preventDefault(); lyCommit(inp.value.replace(/-+$/,'')+'-', 1); }
      else if(e.key==='Enter'){ e.preventDefault(); lyCommit(inp.value, 0); }
      else if(e.key==='Escape'){ e.preventDefault(); lyClose(); }
      else if(e.key==='Backspace' && !inp.value){ e.preventDefault(); lyCommit('', -1); } });
    // 中文輸入法：揀咗字就自動跳去下一粒音（一次打幾個字就逐粒填）
    inp.addEventListener('compositionend',()=>setTimeout(()=>{ const t=inp.value; if(t && [...t].every(ch=>CJK.test(ch)||PUN.test(ch))) lyCommit(t,1); },0));
    inp.addEventListener('blur',()=>{ if(lyOpen && !lyBusy) setTimeout(()=>{ if(lyOpen && document.activeElement!==inp && !lyBusy) lyCommit(inp.value,0); },120); });
    $('paper').parentElement.appendChild(inp); return inp; }
  function lyOpenAt(id){ const m=entries().find(x=>!x.piece.rest && (x.piece.notes||[]).some(n=>n.id===id)); if(!m){ lyClose(); return; }
    sel=selFrom(m); sel2=null; paint(); const inp=lyInput(); inp.hidden=false;
    const el=lyElOf(m), sr=$('paper').parentElement.getBoundingClientRect();
    if(el){ const r=el.getBoundingClientRect(); inp.style.left=Math.max(0,Math.min(sr.width-120, r.left-sr.left-20))+'px'; inp.style.top=(r.bottom-sr.top+22)+'px'; }
    inp.value=lyGet(m.piece,lyV); lyOpen={id, v:m.voice}; lyBusy=true; inp.focus(); inp.select(); lyBusy=false;
    $('editInfo').textContent=`歌詞（第 ${lyV+1} 段）：打字；空格 / - = 下一粒音，Shift+空格 = 上一粒，Enter = 完成`; }
  function lyCommit(text, adv){ const st=lyOpen; if(!st) return; const L=lyNotes(st.v); const i=L.findIndex(x=>(x.piece.notes||[]).some(n=>n.id===st.id)); if(i<0){ lyClose(); return; }
    const toks=lyTokens(text||''); let last=i;
    if(!toks.length) lySet(L[i].piece, lyV, ''); else { toks.forEach((t,k)=>{ if(L[i+k]){ lySet(L[i+k].piece, lyV, t); last=i+k; } }); }
    const tgt=adv>0?L[last+1]:adv<0?L[i-1]:null; const tid=tgt?tgt.piece.notes[0].id:null;
    S.dirty=true; lyBusy=true; renderScore(); lyBusy=false;
    if(tid!=null) lyOpenAt(tid); else lyClose(); }
  function lyClose(){ lyOpen=null; const inp=$('lyIn'); if(inp){ inp.hidden=true; inp.blur(); } info(); }
  $('lyCancel').onclick=()=>{ $('lyDlg').hidden=true; };
  $('lyApply').onclick=()=>{ const m=pieceOf(sel); if(!m || m.piece.rest){ $('lyDlg').hidden=true; return; } const v=+$('lyDV').value; snap();
    const n=lyApply(sel.voice, m.piece.notes[0].id, $('lyText').value, v); lyV=v; $('edLyV').value=String(v); $('lyDlg').hidden=true; S.dirty=true; renderScore(); flash(`填咗 ${n} 粒音嘅歌詞（第 ${v+1} 段）`); };
  $('lyClear').onclick=()=>{ if(!sel) return; const v=+$('lyDV').value; if(!confirm(`刪除「${vLabel(sel.voice)}」第 ${v+1} 段嘅所有歌詞？（Ctrl+Z 可以復原）`)) return; snap();
    for(const m of lyNotes(sel.voice)) lySet(m.piece, v, ''); $('lyDlg').hidden=true; S.dirty=true; renderScore(); };
  let clip=null;
  // 移調：所有音、調號、和弦名一齊移
  function transpose(d){ const a=S.arr; for(const x of a.rh.concat(a.lh,...(a.parts||[]).filter(p=>!p.drum).map(p=>p.notes))){ x.pitch=Math.max(21,Math.min(108,x.pitch+d)); if(d%12) delete x.sp; }
    if(d%12){ const PC2={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1}; const KC={}; for(const b in (S.keyCh||{})){ const k=S.keyCh[b], tm=((k.fifths*7)%12+12)%12; KC[b]={...k, fifths:PC2[((tm+d)%12+12)%12]}; } S.keyCh=KC; }
    if(d%12){ const PCF={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1}; const k=a.key; const tonicMaj=((k.fifths*7)%12+12)%12;
      const nf=PCF[((tonicMaj+d)%12+12)%12]; a.key={...k, fifths:nf}; a.key.name=Core.keyName(a.key);
      const tm=((nf*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12)), nm=x=>x.step+(x.alter===1?'#':x.alter===-1?'b':'');
      for(const list of a.chords||[]) for(const c of list||[]){ if(!c) continue; c.root=((c.root+d)%12+12)%12; if(c.bass!=null) c.bass=((c.bass+d)%12+12)%12;
        c.rs=Core.chordRootSpell(c.root,nf,diat); c.bs=c.bass!=null&&c.bass!==c.root?Core.spellRel(c.rs,((c.bass-c.root)%12+12)%12,c.bass):null; c.pcs=(c.pcs||[]).map(x=>((x+d)%12+12)%12);
        c.name=nm(c.rs)+(Arranger.SUF_DISP[c.suf]??c.suf)+(c.bs?'/'+nm(c.bs):''); } } }
  // 改時值：好似 MuseScore 咁「蓋過」後面嘅音
  function setLen(ns, d){ const h=hand(sel.voice); const s0=ns[0].s, e1=s0+d;
    for(const n of ns){ n.e=n.s+d; }
    for(const x of h.slice()){ if(ns.includes(x)) continue; if(x.s>s0 && x.s<e1){ if(x.e>e1) { x.s=e1; } else h.splice(h.indexOf(x),1); } } }
  function markDur(){ document.querySelectorAll('[data-dur]').forEach(b=>b.classList.toggle('on',+b.dataset.dur===curDur)); }
  function flash(t){ $('editInfo').textContent=t; setTimeout(info,1800); }
  function key(e){
    const k=e.key, ctrl=e.ctrlKey||e.metaKey;
    if(ctrl && (k==='z'||k==='Z') && !e.shiftKey){ A.undo(); return true; }
    // Ctrl+C / X / V：唔阻止瀏覽器，等系統剪貼簿都有一份（另一個視窗 / 另一個瀏覽器都貼得）
    if(ctrl && !e.shiftKey && (k==='c'||k==='C'||k==='x'||k==='X')){ if(sel) copyNotes(k==='x'||k==='X'); return false; }
    if(ctrl && !e.shiftKey && (k==='v'||k==='V')){ clearTimeout(pasteTimer); pasteTimer=setTimeout(()=>{ const o=clipGet(); if(o) pasteObj(o); else flash('未複製嘢'); },90); return false; }
    if(sel && !ctrl && !e.altKey && (k==='l'||k==='L')){ A.lyric(); return true; }
    if(ctrl && (k==='y'||k==='Y'||((k==='z'||k==='Z')&&e.shiftKey))){ A.redo(); return true; }
    if(k==='Escape'){ sel=sel2=null; multi=null; R=null; if(addMode) A.toggleAdd(false); paint(); return true; }
    if(!ctrl && !e.altKey && (k==='n'||k==='N')){ A.toggleAdd(); return true; }
    if(ctrl && !e.shiftKey && !e.altKey && (k==='a'||k==='A')){ selectAll(); return true; }
    if(ctrl && !e.shiftKey && !e.altKey && (k==='b'||k==='B')){ A.bars('insEnd',1); return true; }
    if(!ctrl && !e.altKey && (k==='j'||k==='J') && (sel||multi)){ enh(); return true; }
    if(!ctrl && !e.altKey && (k==='<'||k==='>') && (sel||multi)){ hairpin(k); return true; }
    if(k==='Insert' && !ctrl){ A.bars('insBefore',1); return true; }
    // Shift+→ / Ctrl+→：逐粒揀多啲（撳實就一路揀落去）；Ctrl+Shift+→：逐個小節；← 縮返
    if((k==='ArrowRight'||k==='ArrowLeft') && (e.shiftKey||ctrl) && !e.altKey && (sel||multi)){ extend(k==='ArrowRight'?1:-1, ctrl&&e.shiftKey); return true; }
    if(multi){ if(k==='Delete'||k==='Backspace'){ A.del(); return true; } if(k==='ArrowUp'||k==='ArrowDown'){ const up=k==='ArrowUp'; if(ctrl && e.shiftKey){ A.move(up?'RH':'LH'); return true; } A.shift(ctrl?(up?12:-12):(up?1:-1)); return true; } }
    if(!sel) return false;
    if(k==='ArrowLeft'){ nav(-1); return true; } if(k==='ArrowRight'){ nav(1); return true; }
    if(k==='Tab'){ swapHand(); return true; }
    if(k==='ArrowUp'||k==='ArrowDown'){ const up=k==='ArrowUp';
      if(ctrl && e.shiftKey){ A.move(up?'RH':'LH'); return true; }
      if(e.altKey){ const n=sel.ids.length; if(n>1){ sel.focus = sel.focus==null ? (up?n-1:0) : Math.max(0,Math.min(n-1,sel.focus+(up?1:-1))); paint(); } return true; }
      A.shift(ctrl?(up?12:-12):(up?1:-1)); return true; }
    if(k==='Delete'||k==='Backspace'){ A.del(); return true; }
    if(e.altKey && !ctrl && !e.shiftKey && '012345'.includes(k) && k.length===1){ A.finger(k==='0'?'auto':k); return true; }
    if('34567'.includes(k) && k.length===1 && !ctrl && !e.altKey){ A.dur({3:1,4:2,5:4,6:8,7:16}[k]); return true; }
    if(k==='.'){ A.dot(); return true; }
    if(ctrl && k==='3'){ A.trip(); return true; }
    if(k==='+'||k==='='){ A.tie(); return true; }
    if(e.shiftKey && (k==='S'||k==='s')){ A.stacc(); return true; }
    if(e.shiftKey && (k==='A'||k==='a') && sel.ids.length && !sel.rest){ A.accent(); return true; }
    if(!e.shiftKey && (k==='s'||k==='S') && sel2){ A.slur(); return true; }
    if(/^[a-gA-G]$/.test(k) && !ctrl && !e.altKey){ A.letter(k.toUpperCase(), e.shiftKey); return true; }
    return false;
  }
  function start(){ if(!S.arr) return; if(window.Practice && Practice.active) Practice.close(); S.editing=true; S.layoutEdit=true; $('lineEdit').checked=true; document.body.classList.add('editing'); $('btnEdit').classList.add('on'); markDur(); renderScore(); if(typeof ScoreMIDI!=='undefined') ScoreMIDI.init();
    if(!localStorage.getItem('os.keysSeen')){ $('keysHelp').hidden=false; try{ localStorage.setItem('os.keysSeen','1'); }catch(e){} } }
  function stop(){ lyClose(); $('lyDlg').hidden=true; if(addMode) A.toggleAdd(false); if(boxMode) A.toggleBox(false); multi=null; S.editing=false; S.layoutEdit=false; $('lineEdit').checked=false; sel=sel2=null; document.body.classList.remove('editing'); $('btnEdit').classList.remove('on'); renderScore(); }
  return {click, key, paint, start, stop, A, snap, changed, state, restore, reset(){ sel=sel2=null; multi=null; undo=[]; redo=[]; }, get multi(){ return multi; }, get addMode(){ return addMode; }, _hit:hitAt, _geo:()=>geoGet(), get sel(){ return sel; }, get curDur(){ return curDur; },
    voiceNotes:hand, vLabel, clearSel(){ sel=sel2=null; }, keyAtBar, selectAll, extend, hairpin, enh, _range:()=>R&&R.m===multi?R:null, _select:select,
    clipText(){ return Date.now()-lastClipAt<2000?lastClip:''; }, pasteFromEvent(o){ clearTimeout(pasteTimer); pasteObj(o); },
    // 揀第一格（新樂譜：一開始就可以撳琴鍵入音）
    selectFirst(v){ const vs=[...new Set(entries().map(m=>m.voice))]; const L=voiceList(v||vs[0]); if(L[0]){ sel=selFrom(L[0]); sel2=null; paint(); info(); } },
    // 揀返某粒音（鍵盤輸入之後跟住捲去嗰度）
    focusId(id){ const m=entries().find(m=>!m.piece.rest && (m.piece.notes||[]).some(n=>n.id===id)); if(!m) return; sel=selFrom(m); sel2=null; paint();
      const el=document.querySelector('#paper .sel'); if(el) el.scrollIntoView({block:'center', behavior:'auto'}); } };
})();
const isTextTarget=t=>!!t && (t.tagName==='TEXTAREA' || (t.tagName==='INPUT' && !['range','checkbox','button','radio'].includes(t.type)) || t.isContentEditable);
['copy','cut'].forEach(ev=>document.addEventListener(ev,e=>{ if(!S.editing || isTextTarget(e.target)) return; const t=Ed.clipText(); if(t && e.clipboardData){ e.clipboardData.setData('text/plain',t); e.preventDefault(); } }));
document.addEventListener('paste',e=>{ if(!S.editing || isTextTarget(e.target) || !e.clipboardData) return; let o=null; try{ o=JSON.parse(e.clipboardData.getData('text/plain')); }catch(_){}
  if(o && o.musicEditor){ e.preventDefault(); Ed.pasteFromEvent(o); } });
$('btnEdit').onclick=()=>S.editing?Ed.stop():Ed.start();
$('btnEditDone').onclick=()=>Ed.stop();
$('btnKeys').onclick=()=>{ $('keysHelp').hidden=false; };
$('keysHelp').onclick=e=>{ if(e.target===$('keysHelp')) $('keysHelp').hidden=true; };
document.querySelectorAll('[data-ed]').forEach(b=>b.onclick=()=>{ const k=b.dataset.ed, A=Ed.A;
  ({del:()=>A.del(), up:()=>A.shift(1), down:()=>A.shift(-1), oup:()=>A.shift(12), odown:()=>A.shift(-12), dot:()=>A.dot(), stacc:()=>A.stacc(), accent:()=>A.accent(),
    tie:()=>A.tie(), slur:()=>A.slur(), trip:()=>A.trip(), toR:()=>A.move('RH'), toL:()=>A.move('LH'), undo:()=>A.undo(), redo:()=>A.redo(),
    lyric:()=>A.lyric(), copy:()=>A.copy(false), cut:()=>A.copy(true), paste:()=>A.paste(), all:()=>Ed.selectAll(),
    cresc:()=>Ed.hairpin('<'), dim:()=>Ed.hairpin('>'), enh:()=>Ed.enh(), caut:()=>A.caut(),
    insB:()=>A.bars('insBefore', +$('edBarN').value), insA:()=>A.bars('insAfter', +$('edBarN').value), insE:()=>A.bars('insEnd', +$('edBarN').value)})[k](); });
$('edAdd').onclick=()=>Ed.A.toggleAdd(); $('edBox').onclick=()=>Ed.A.toggleBox();
$('edClef').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.clef(v); };
$('edKey').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.keyChange(v); };
(function(){ const sel=$('edKey'); let h='';
  for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) h+=`<option value="${f}:major">→ ${Core.MAJOR_NAMES[f]} 大調（${f>0?f+' 個 ♯':f<0?(-f)+' 個 ♭':'冇升降'}）</option>`;
  for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) h+=`<option value="${f}:minor">→ ${Core.MINOR_NAMES[f].replace('m','')} 小調</option>`;
  sel.innerHTML+=h+'<option value="clear">✕ 取消呢小節嘅轉調</option><option value="auto">🔍 自動搵轉調（成首）</option>'; })();
$('edLyV').onchange=e=>Ed.A.lyVerse(+e.target.value);
$('edLyPaste').onclick=()=>Ed.A.lyPaste();
document.querySelectorAll('[data-dur]').forEach(b=>b.onclick=()=>Ed.A.dur(+b.dataset.dur));
$('edDyn').onchange=e=>{ Ed.A.dyn(e.target.value); e.target.value=''; };
$('edFinger').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.finger(v); };
if($('edExpr')) $('edExpr').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.expr(v); };
$('edStruct').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.mark(v); };
$('edOrn').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.orn(v); };
$('edBar').onchange=e=>{ const v=e.target.value; e.target.value=''; if(v) Ed.A.bars(v); };

/* ===================== 匯入 MusicXML（.musicxml / .xml / .mxl） ===================== */
const JSZIP_URL='https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
// .mxl 係 zip 壓縮咗嘅 MusicXML；用檔案頭兩個字 "PK" 認
async function musicXMLText(buf){
  const u=new Uint8Array(buf.slice(0,2));
  if(u[0]===0x50 && u[1]===0x4b){
    if(!window.JSZip) await loadScript(JSZIP_URL);
    const zip=await JSZip.loadAsync(buf);
    let path=null; const cont=zip.file('META-INF/container.xml');
    if(cont){ const m=(await cont.async('string')).match(/full-path="([^"]+)"/); if(m) path=m[1]; }
    if(!path) path=Object.keys(zip.files).find(n=>/\.(musicxml|xml)$/i.test(n) && !/^META-INF/.test(n));
    if(!path) throw new Error('.mxl 入面搵唔到樂譜');
    return await zip.file(path).async('string');
  }
  return new TextDecoder('utf-8').decode(buf);
}
async function importMusicXMLFile(file){ loadMusicXML(await musicXMLText(await file.arrayBuffer()), file.name); }
function ensureTimesig(B, meter){ const sel=$('timesig'), v=meter&&meter.beatType!==4?meter.beats+'/'+meter.beatType:B+'/4';
  if(![...sel.options].some(o=>o.value===v)){ const o=document.createElement('option'); o.value=v; o.textContent=v; sel.appendChild(o); } sel.value=v; S.opts.meter=undefined; S.opts.meterB=undefined; S.opts.accPref=undefined; S.opts.swing=undefined; S.opts.pianoVol=undefined; S.pdfHide=null; }
function syncTimesig(){ if(S.arr){ const keep=[S.opts.meter,S.opts.meterB,S.opts.accPref,S.opts.swing,S.opts.pianoVol,S.pdfHide]; ensureTimesig(S.arr.B, S.arr.meter); [S.opts.meter,S.opts.meterB,S.opts.accPref,S.opts.swing,S.opts.pianoVol,S.pdfHide]=keep; } }
function loadMusicXML(text, name){
  const r=parseMusicXML(text);
  stopAll(); S.audioFile=null; audioEl.removeAttribute('src');
  S.title=r.title||name.replace(/\.[^.]+$/,''); $('title').value=S.title;
  S.workSubtitle=r.workSubtitle||''; if($('subtitle')) $('subtitle').value=S.workSubtitle;
  // 樂譜有寫作曲人就用；冇就用返你自己喺「作者」欄設定嘅
  let saved=''; try{ saved=JSON.parse(localStorage.getItem('os.prefs')||'{}').composer||''; }catch(e){}
  S.composer=r.composer||saved; $('composer').value=S.composer;
  S.fixed={bpm:r.bpm, key:r.key, meter:r.meter, B:r.beats}; S.opts.bpm=null; S.opts.B=r.beats; ensureTimesig(r.beats, r.meter);
  // 之前喺呢個 app 匯出嘅設定：Swing、鋼琴音量、♯/♭（樂器音量喺 track 入面）
  if(r.swing) S.opts.swing=r.swing; if(r.pianoVol!=null) S.opts.pianoVol=r.pianoVol; if(r.appSet && r.appSet.accPref && r.appSet.accPref!=='auto') S.opts.accPref=r.appSet.accPref;
  S.pedal=r.pedal||[];
  S.sourceLabel='MusicXML'+(r.tracks.length>1?` · ${r.tracks.length} 個聲部`:'')+(r.pedal&&r.pedal.length?' + 踏板':'')+(r.unrolled?' · 已展開反覆':'');
  S.level=5; refreshLevelUI();
  const fgCnt=r.tracks.reduce((sum,tr)=>sum+tr.notes.reduce((s,n)=>s+(n.finger0?1:0)+(n.grace?n.grace.filter(g=>g.finger).length:0),0),0);
  if(fgCnt>0 && S.show.fingerMode==='off'){
    S.show.fingerMode='smart'; S.show.finger=true;
    if($('fingerMode')) $('fingerMode').value='smart';
    savePrefs();
  }
  S.pendingImport={marks:r.marks, keyChanges:r.keyChanges, lineCounts:r.lineCounts, harmonies:r.harmonies, clefs:r.clefs, midClefs:r.midClefs, timeChanges:r.timeChanges, barLens:r.barLens, ottavas:r.ottavas, hairpinSpans:r.hairpinSpans, exprs:r.exprs, sections:r.sections, app:r.appSet};   // loadTracks 清咗設定之後先套用
  loadTracks(r.tracks);
  if(fgCnt>0) setTimeout(()=>{ $('tstat').textContent+=` · 原譜指法 ${fgCnt} 處（已錨點鎖定並智能補齊）`; }, 80);
  const other=r.warnings.filter(w=>!/反覆/.test(w)); if(other.length) setTimeout(()=>alert('匯入完成，不過要留意：\n\n'+other.join('\n')),50);
}
function parseMusicXML(text){
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('唔係有效嘅 MusicXML');
  if(doc.documentElement.nodeName==='score-timewise') throw new Error('暫時只支援 score-partwise（MuseScore、Audiveris 匯出嘅就係）');
  const q=(el,sel)=>el.querySelector(sel), txt=(el,sel)=>{ const x=q(el,sel); return x?x.textContent.trim():''; };
  const kids=(el,tag)=>[...el.children].filter(c=>c.nodeName===tag);
  const STEP={C:0,D:2,E:4,F:5,G:7,A:9,B:11};
  const DYN={ppp:17,pp:33,p:48,mp:64,mf:80,f:96,ff:111,fff:127,sf:108,sfz:114,fp:100};
  const workTitle=txt(doc,'work > work-title'), movTitle=txt(doc,'movement-title');
  const title=workTitle||movTitle;
  let workSubtitle=(workTitle && movTitle && movTitle!==workTitle)?movTitle:'';
  if(!workSubtitle){
    const subCand=[...doc.querySelectorAll('credit > credit-words')].map(c=>c.textContent.trim()).find(s=>s && s!==title && s.length<=70 && /\b(op\.|no\.|from\b|book\b|grade\b)/i.test(s) && !/copyright|reproduced/i.test(s));
    if(subCand) workSubtitle=subCand;
  }
  const composer=[...doc.querySelectorAll('identification > creator')].filter(c=>!c.getAttribute('type')||c.getAttribute('type')==='composer').map(c=>c.textContent.trim()).filter(Boolean).join('／');
  // 呢個 app 匯出嗰陣寫低嘅設定（Swing、音量、♯/♭…）
  let appSet=null; for(const mf of doc.querySelectorAll('identification miscellaneous-field')) if(mf.getAttribute('name')==='music-editor-settings'){ try{ appSet=JSON.parse(mf.textContent); }catch(e){} }
  const names={}; doc.querySelectorAll('part-list > score-part').forEach(sp=>{ const mp=txt(sp,'midi-instrument > midi-program'), vo=txt(sp,'midi-instrument > volume'), id=sp.getAttribute('id');
    const mine=appSet && (appSet.parts||[]).find(x=>x.id===id);
    const chs=[...sp.querySelectorAll('midi-instrument > midi-channel')].map(c=>+c.textContent.trim());
    const unpMap={}; sp.querySelectorAll('midi-instrument').forEach(mi=>{ const iid=mi.getAttribute('id'), up=txt(mi,'midi-unpitched'); if(iid && up) unpMap[iid]=Math.max(27,Math.min(87,+up-1)); });
    const pname=txt(sp,'part-name');
    const isDrum=!!(mine&&mine.drum) || chs.includes(10) || /drum|perc|爵士鼓|敲擊/i.test(pname);
    names[id]={name:pname, program:isDrum?0:+(mp||1)-1, hasProgram:!!mp, drum:isDrum, unpMap, vol:mine?mine.vol:(vo!==''&&vo!=null&&+vo>0?Math.round(20*Math.log10(+vo/100))-4:undefined), volPct:vo!==''&&vo!=null?+vo:undefined, inst:mine?mine.inst:undefined, hidden:mine?mine.hidden:undefined}; });
  let swingImp=null;
  const warn=[]; let bpm=0, fifths=null, mode='major'; const keyChange=new Set();
  // ---- 第一步：逐個聲部、逐個小節讀（位置以四分音符計，相對小節開頭）----
  const P=[...doc.querySelectorAll('score-partwise > part')].map((part,pi)=>{
    const pInfo=names[part.getAttribute('id')]||{}; let div=1, staves=1, trans=0, vel=80, pendDyn=null, time=null, partKey=null, isPerc=!!pInfo.drum;
    const M=kids(part,'measure').map(meas=>{
      const info={notes:[], ped:[], harm:[], wedges:[], dyns:[], words:[], octs:[], clefs:{}, clefEvs:[], barStyle:null, len:0, implicit:meas.getAttribute('implicit')==='yes', time:null, fwd:false, back:0, ending:null, jump:{}, key:null,
        newSys:!!q(meas,':scope > print[new-system="yes"], :scope > print[new-page="yes"]')};
      let pos=0, maxPos=0, lastStart=0; const pendGrace={}, graceSlurNums=new Set();
      const jumps=(snd)=>{ if(!snd) return; for(const k of ['dacapo','dalsegno','tocoda','fine','segno','coda']) if(snd.getAttribute(k)!=null) info.jump[k]=snd.getAttribute(k)||'yes';
        const t=snd.getAttribute('tempo'); if(t && !bpm) bpm=+t; };
      for(const el of meas.children){
        const tag=el.nodeName;
        if(tag==='attributes'){ const d=txt(el,'divisions'); if(d) div=+d; const st=txt(el,'staves'); if(st) staves=+st; if(txt(el,'clef > sign')==='percussion') isPerc=true;
          for(const cl of el.querySelectorAll(':scope > clef')){ const cn=+(cl.getAttribute('number')||1), sg=txt(cl,'sign'), ln=txt(cl,'line'), oc=+(txt(cl,'clef-octave-change')||0);
            const cf=sg==='F'?'bass':sg==='C'?(ln==='4'?'tenor':'alto'):sg==='percussion'?'perc':(oc<0?'treble-8':'treble');
            if(pos<=1e-4) info.clefs[cn]=cf;
            info.clefEvs.push({staff:cn, at:pos, clef:cf}); }
          const tr=q(el,'transpose'); if(tr) trans=(+txt(tr,'chromatic')||0)+12*(+txt(tr,'octave-change')||0);
          if(q(el,'time > beats')){ const bt=txt(el,'time > beats').split('+').reduce((a,x)=>a+(+x||0),0); time={beats:bt||4, beatType:+txt(el,'time > beat-type')||4}; info.time=time; }
          if(q(el,'key > fifths')){ const kf=+txt(el,'key > fifths'); if(fifths==null){ fifths=kf; mode=txt(el,'key > mode')||'major'; }
            info.key={fifths:kf, mode:/minor/i.test(txt(el,'key > mode'))?'minor':'major'};
            if(partKey==null) partKey=kf; else if(kf!==partKey) keyChange.add(kf); } }   // 移調樂器本身調號唔同，所以只睇同一個聲部入面有冇轉調
        else if(tag==='direction'){ const off=(+txt(el,':scope > offset')||0)/div, at=pos+off;
          jumps(q(el,'sound'));
          const pm=q(el,'metronome > per-minute'); if(pm && !bpm){ const bu=txt(el,'metronome > beat-unit'), dot=!!q(el,'metronome > beat-unit-dot');
            const k=({whole:4,half:2,quarter:1,eighth:0.5,'16th':0.25})[bu]||1; const pv=parseFloat(pm.textContent); if(isFinite(pv)&&pv>0) bpm=pv*k*(dot?1.5:1); }
          { const sw=q(el,'sound > swing'); if(sw && swingImp==null){ if(q(sw,'straight')) swingImp=0; else { const a=+txt(sw,'first')||0, b=+txt(sw,'second')||0; if(a>0&&b>0) swingImp=Math.round(a/(a+b)*1000)/1000; } } const swW=txt(el,'direction-type > words'); if(swW && swingImp==null){ if(/straight|even\s*8/i.test(swW)) swingImp=0; else if(/\bswing\b|shuffle|bounce|jazz\s*feel|搖擺/i.test(swW)) swingImp=0.667; } }
          for(const wg of el.querySelectorAll('direction-type > wedge')){ const ty=wg.getAttribute('type'); if(ty==='crescendo'||ty==='diminuendo'||ty==='stop') info.wedges.push({at, staff:+(txt(el,':scope > staff')||1), t:ty==='crescendo'?'<':ty==='diminuendo'?'>':'stop'}); }
          for(const osEl of el.querySelectorAll('direction-type > octave-shift')){ const ty=osEl.getAttribute('type'); if(ty==='down'||ty==='up'||ty==='stop') info.octs.push({at, staff:+(txt(el,':scope > staff')||1), type:ty}); }
          const dy=q(el,'dynamics'); if(dy && dy.firstElementChild && DYN[dy.firstElementChild.nodeName]){ const nm=dy.firstElementChild.nodeName, dv=DYN[nm]; vel=dv;
            const dName=/^(ppp|pp|p|mp|mf|f|ff|fff)$/.test(nm)?nm.replace('fff','ff').replace('ppp','pp'):null;
            if(dName) pendDyn=dName;
            info.dyns.push({at, val:dv, name:dName, staff:+(txt(el,':scope > staff')||1)}); }
          for(const pd of el.querySelectorAll('pedal')){ const ty=pd.getAttribute('type'); if(ty==='start'||ty==='resume') info.ped.push([at,'down']); else if(ty==='stop'||ty==='discontinue') info.ped.push([at,'up']); else if(ty==='change'){ info.ped.push([at,'up']); info.ped.push([at,'down']); } }
          if(q(el,'direction-type > segno')) info.jump.segno='yes'; if(q(el,'direction-type > coda')) info.jump.coda=info.jump.coda||'yes';
          const rhTxt=txt(el,'direction-type > rehearsal'); if(rhTxt && !info.rehearsal) info.rehearsal=rhTxt;
          const dirStaff=+(txt(el,':scope > staff')||1), dirPlace=el.getAttribute('placement')||(dy?'below':'above');
          const wordEls=[...el.querySelectorAll('direction-type > words')];
          for(const wel of wordEls){
            const w=wel.textContent.trim(); if(!w) continue;
            const isJump=/^(d\.?\s*[cs]\.?(\s|$)|da\s*capo|dal\s*segno|fine$|to\s*coda)/i.test(w);
            if(isJump && !q(el,'sound')){
              if(/^d\.?\s*c\.?(\s|$)|da\s*capo/i.test(w)) info.jump.dacapo='yes'; else if(/^d\.?\s*s\.?(\s|$)|dal\s*segno/i.test(w)) info.jump.dalsegno='yes';
              else if(/^fine$/i.test(w)) info.jump.fine='yes'; else if(/^to\s*coda/i.test(w)) info.jump.tocoda='yes';
              continue;
            }
            if(!isJump && !/^swing$/i.test(w) && w.length<=40){
              info.words.push({at, staff:dirStaff, text:w, place:dirPlace});
              if(!bpm){
                const TM=[[/\blargo\b/i,48],[/\badagio\b/i,60],[/\bandantino\b/i,88],[/\bandante\b/i,76],[/\bmoderato\b/i,100],[/\ballegretto\b/i,108],[/\ballegro\b/i,128],[/\bvivace\b/i,144],[/\bpresto\b/i,168]];
                const hit=TM.find(([re])=>re.test(w)); if(hit) bpm=hit[1];
              }
            }
          }
        }
        else if(tag==='sound') jumps(el);
        else if(tag==='harmony'){ // 和弦名（chord symbol）：配和弦嗰陣可以用返
          const rs=txt(el,'root > root-step'); if(rs){ const KM={major:'',minor:'m',augmented:'aug',diminished:'dim',dominant:'7','major-seventh':'maj7','minor-seventh':'m7','diminished-seventh':'dim7','augmented-seventh':'7#5',
              'half-diminished':'m7b5','major-minor':'mmaj7','major-sixth':'6','minor-sixth':'m6','dominant-ninth':'9','major-ninth':'maj9','minor-ninth':'m9','dominant-11th':'11','minor-11th':'m11','dominant-13th':'13','suspended-second':'sus2','suspended-fourth':'sus4'};
            const kd=q(el,'kind'), kt=kd&&kd.getAttribute('text'), kv=kd?kd.textContent.trim():'major';
            const suf=kt!=null && Arranger.Q[kt]!=null ? kt : (KM[kv]??'');
            const root=(STEP[rs]+(+txt(el,'root > root-alter')||0)+12)%12, bst=txt(el,'bass > bass-step'), bass=bst?(STEP[bst]+(+txt(el,'bass > bass-alter')||0)+12)%12:root;
            info.harm.push({q:pos+((+txt(el,':scope > offset')||0)/div), root, suf, bass}); } }
        else if(tag==='barline'){ const rp=q(el,'repeat'); if(rp){ if(rp.getAttribute('direction')==='forward') info.fwd=true; else info.back=+(rp.getAttribute('times')||2); }
          const bs=txt(el,'bar-style'); if(bs==='light-light') info.barStyle='double'; else if(bs==='light-heavy') info.barStyle='final';
          const en=q(el,'ending'); if(en){ const nums=(en.getAttribute('number')||'1').split(/[,\s]+/).map(Number).filter(Boolean); const ty=en.getAttribute('type');
            if(ty==='start') info.ending={nums, start:true}; else info.endStop=true; } }
        else if(tag==='backup'){ pos-=(+txt(el,'duration')||0)/div; if(pos<0) pos=0; }
        else if(tag==='forward'){ pos+=(+txt(el,'duration')||0)/div; maxPos=Math.max(maxPos,pos); }
        else if(tag==='note'){
          const dur=(+txt(el,':scope > duration')||0)/div; const isChord=!!q(el,':scope > chord');
          if(q(el,':scope > cue')) continue;
          const grEl=q(el,':scope > grace');
          if(grEl){
            if(q(el,':scope > pitch')){
              const gAlt=Math.round(+txt(el,'pitch > alter')||0), gMidi=12*(+txt(el,'pitch > octave')+1)+STEP[txt(el,'pitch > step')]+gAlt+trans;
              const gStaff=+(txt(el,':scope > staff')||1), gVoice=+(txt(el,':scope > voice')||1), gk=gStaff+':'+gVoice;
              for(const gsl of el.querySelectorAll('notations slur')) if(gsl.getAttribute('type')==='start') graceSlurNums.add(gsl.getAttribute('number')||'1');
              const gFgRaw=txt(el,'notations technical fingering'), gFg=gFgRaw&&/^[1-5]$/.test(gFgRaw)?+gFgRaw:undefined;
              (pendGrace[gk]=pendGrace[gk]||[]).push({pitch:gMidi, slash:grEl.getAttribute('slash')!=='no', sp:(gAlt===1||gAlt===-1)&&!trans?gAlt:undefined, finger:gFg});
            }
            continue;
          }
          const start=isChord?lastStart:pos;
          if(!q(el,':scope > rest') && (q(el,':scope > pitch') || q(el,':scope > unpitched'))){
            let alt=0, midi=38;
            if(q(el,':scope > unpitched')){
              isPerc=true;
              const iid=q(el,':scope > instrument')?.getAttribute('id');
              if(iid && pInfo.unpMap && pInfo.unpMap[iid]!=null) midi=pInfo.unpMap[iid];
              else { const ds=txt(el,'unpitched > display-step'), dox=+txt(el,'unpitched > display-octave')||5, nh=txt(el,':scope > notehead');
                const k=ds+dox+(nh==='x'?'x':'');
                midi=({F4:36,E4:35,C5:38,C5x:37,G5x:42,G5:43,A5x:49,F5x:51,D4x:44,A4:41,D5:45,E5:48})[k]||(nh==='x'?42:dox<=4?36:38); }
            } else {
              alt=Math.round(+txt(el,'pitch > alter')||0); midi=12*(+txt(el,'pitch > octave')+1)+STEP[txt(el,'pitch > step')]+alt+trans;
            }
            const staff=+(txt(el,':scope > staff')||1), voice=+(txt(el,':scope > voice')||1);
            const ties=kids(el,'tie').map(t=>t.getAttribute('type'));
            const art={stacc:!!q(el,'notations staccato, notations staccatissimo, notations spiccato'), accent:!!q(el,'notations accent')};
            const orn=q(el,'notations fermata')?'fermata':q(el,'ornaments trill-mark')?'trill':q(el,'ornaments mordent, ornaments inverted-mordent')?'mordent':q(el,'ornaments turn, ornaments inverted-turn')?'turn'
              :q(el,'articulations strong-accent')?'marcato':q(el,'articulations tenuto')?'tenuto':q(el,'notations arpeggiate')?'arpeggio':undefined;
            // 歌詞（每段一個 <lyric number="1/2/…">；syllabic begin / middle = 同下一粒音連字）
            let ly; kids(el,'lyric').forEach((L0,li)=>{ const num=Math.min(4,parseInt(L0.getAttribute('number'))||li+1), t=kids(L0,'text').map(x=>x.textContent).join(''); if(!t.trim()) return;
              const sy=txt(L0,'syllabic'); ly=ly||[]; ly[num-1]=t.trim()+((sy==='begin'||sy==='middle')?'-':''); });
            if(ly) for(let k=0;k<ly.length;k++) if(ly[k]==null) ly[k]='';
            const dy=q(el,'notations dynamics'); const noteDynVal=dy&&dy.firstElementChild&&DYN[dy.firstElementChild.nodeName]?DYN[dy.firstElementChild.nodeName]:null;
            const v=noteDynVal ?? vel;
            const sl=[...el.querySelectorAll('notations slur')].filter(x=>{ const num=x.getAttribute('number')||'1'; if(x.getAttribute('type')==='stop' && graceSlurNums.has(num)){ graceSlurNums.delete(num); return false; } return true; }).map(x=>x.getAttribute('type'));
            const fgRaw=txt(el,'notations technical fingering'); const fgNum=fgRaw&&/^[1-5]$/.test(fgRaw)?+fgRaw:undefined;
            const bowRaw=q(el,'notations technical down-bow')?'down':(q(el,'notations technical up-bow')?'up':undefined);
            const accRaw=txt(el,':scope > accidental'); const hasCautAcc=!!accRaw && !trans;
            const tup=q(el,'time-modification > actual-notes');
            const n={midi, sp:(alt===1||alt===-1)&&!trans?alt:undefined, cautAcc:hasCautAcc||undefined, qs:start, qe:start+dur, vel:Math.min(127,v), hasExplicitDyn:noteDynVal!=null, staff, voice, art, orn, bow:bowRaw, ly, finger0:fgNum, tieStop:ties.includes('stop'), tieStart:ties.includes('start'), tup:tup?+tup.textContent:0,
              slur:sl.includes('start')?'start':sl.includes('stop')?'stop':undefined};
            if(pendDyn && !isChord && !n.tieStop){ n.dyn0=pendDyn; pendDyn=null; }
            const gk=staff+':'+voice; if(!isChord && pendGrace[gk] && pendGrace[gk].length){ n.grace=pendGrace[gk]; delete pendGrace[gk]; }
            info.notes.push(n);
          }
          if(!isChord){ lastStart=pos; pos+=dur; } maxPos=Math.max(maxPos,pos);
        }
      }
      info.len=Math.max(pos,maxPos);
      // 漸強 / 漸弱：開始 = 嗰個位置或者之後第一粒音；stop = 嗰個位置嘅音，冇就係之前最後一粒
      for(const w of info.wedges){ const ns=info.notes.filter(n=>(n.staff||1)===w.staff && !n.tieStop).sort((a,b)=>a.qs-b.qs);
        if(w.t==='stop'){ const n=ns.find(n=>Math.abs(n.qs-w.at)<1e-3) || ns.filter(n=>n.qs<w.at+1e-3).pop() || ns[0]; if(n) n.hpE=true; }
        else { const n=ns.find(n=>n.qs>=w.at-1e-3); if(n) n.hpS=w.t; } }
      return info;
    });
    return {id:part.getAttribute('id'), M, staves, trans, drum:isPerc};
  });
  if(!P.length || !P[0].M.length) throw new Error('樂譜入面冇小節');
  // ---- 第二步：每個小節嘅長度（以拍號為準；弱起 / 不完整小節用實際長度）----
  const nM=Math.max(...P.map(p=>p.M.length));
  const hasTime=P.some(p=>p.M.some(m=>m.time));
  let cur=null; const nominal=[], times=[];
  for(let i=0;i<nM;i++){ const t=P.map(p=>p.M[i]&&p.M[i].time).find(Boolean); if(t) cur=t; times.push(cur||{beats:4,beatType:4}); nominal.push(cur?cur.beats*4/cur.beatType:null); }
  const content=i=>Math.max(0,...P.map(p=>p.M[i]?p.M[i].len:0));
  const L=[]; for(let i=0;i<nM;i++){ const c=content(i), nm=nominal[i];
    if(nm==null) L.push(c||4);
    // 唔夠長嘅小節：弱起、反覆記號 / D.C. 前面、最尾嗰個先當真；其他（多數係 OMR 漏音）照拍號長度，免得後面小節線全部錯位
    else if(c>0 && c<nm-1e-6 && (i===0 || i===nM-1 || P.some(p=>{ const m=p.M[i]; return m && (m.implicit || m.back || m.barStyle==='double' || m.endStop || m.jump.dacapo || m.jump.dalsegno || m.jump.fine); }) || P.some(p=>p.M[i+1]&&p.M[i+1].fwd) || P.some(p=>p.M[i-1]&&(p.M[i-1].back||p.M[i-1].barStyle==='double')))) L.push(c);
    else L.push(nm); }
  const tsChanges=new Set(times.map(t=>t.beats+'/'+t.beatType));
  // ---- 第三步：展開反覆記號（|: :|、第一 / 第二房子、D.C. / D.S. / Coda / Fine）----
  const S0=Array.from({length:nM},(_,i)=>{ const o={fwd:false,back:0,ending:null,endStop:false,jump:{}};
    for(const p of P){ const m=p.M[i]; if(!m) continue; o.fwd=o.fwd||m.fwd; o.back=Math.max(o.back,m.back); if(m.ending&&!o.ending) o.ending=m.ending; o.endStop=o.endStop||m.endStop; Object.assign(o.jump,m.jump); } return o; });
  // 房子嘅範圍：由 start 一直到 stop
  let open=null; for(const m of S0){ if(m.ending) open=m.ending.nums; if(open) m.nums=open; if(m.endStop) open=null; }
  // 房子入面有冇反覆記號（跳完 D.C. 之後唔再入有反覆嘅房子）
  for(let i=0;i<nM;i++) if(S0[i].ending){ let j=i, rep=false; while(j<nM && S0[j].nums===S0[i].nums){ if(S0[j].back) rep=true; if(S0[j].endStop) break; j++; } S0[i].endRep=rep; for(let k=i;k<=Math.min(j,nM-1);k++) S0[k].endRep=rep; }
  const order=[]; const count={}; let i=0, repStart=0, pass=1, jumped=false, guard=0;
  const segno=S0.findIndex(m=>m.jump.segno), coda=S0.findIndex((m,k)=>m.jump.coda && !m.jump.tocoda && k>0);
  while(i<nM && guard++<20000){
    const m=S0[i];
    if(m.fwd && i!==repStart){ repStart=i; pass=1; }                        // 新一段反覆
    if(m.nums && (jumped ? m.endRep : !m.nums.includes(pass))){ i++; continue; }
    if(!m.nums && order.length && order[order.length-1]<i && S0[order[order.length-1]].nums) pass=1;   // 順住行完房子（唔係跳返轉頭），返去正常
    order.push(i);
    if(jumped && m.jump.fine){ break; }
    if(jumped && m.jump.tocoda && coda>i){ i=coda; continue; }
    if(m.back && !jumped){ const c=count[i]||1; if(c<m.back){ count[i]=c+1; pass=c+1; i=repStart; continue; } count[i]=0; pass=1; repStart=i+1; }
    if(!jumped && m.jump.dacapo){ jumped=true; pass=1; i=0; continue; }
    if(!jumped && m.jump.dalsegno && segno>=0){ jumped=true; pass=1; i=segno; continue; }
    i++;
  }
  // 小節長度正常（只有第一 / 最尾小節可以短）同冇轉拍號：保留反覆記號（唔展開），播放時照跟；否則展開
  const keepRep=tsChanges.size<=1 && L.every((len,k)=>k===0 || k===nM-1 || nominal[k]==null || Math.abs(len-nominal[k])<1e-6) && S0.some(m=>m.fwd||m.back||m.ending||Object.keys(m.jump).length);
  let marks=null;
  if(keepRep){ marks={rs:{},re:{},volta:{},head:{},tail:{},bl:{}}; const hasFine=S0.some(m=>m.jump.fine), hasCoda=S0.some(m=>m.jump.tocoda);
    S0.forEach((m,k)=>{ if(m.fwd && k>0) marks.rs[k]=1; else if(m.fwd && k===0) marks.rs[0]=1; if(m.back) marks.re[k]=m.back;
      if(m.ending && m.ending.start) marks.volta[k]=m.ending.nums.join(',');
      if(m.jump.segno) marks.head[k]='segno'; else if(m.jump.coda && !m.jump.tocoda && k>0) marks.head[k]='coda';
      if(m.jump.dacapo) marks.tail[k]=hasFine?'DCalFine':hasCoda?'DCalCoda':'DC'; else if(m.jump.dalsegno) marks.tail[k]=hasFine?'DSalFine':hasCoda?'DSalCoda':'DS';
      else if(m.jump.tocoda) marks.tail[k]='tocoda'; else if(m.jump.fine) marks.tail[k]='fine'; });
    order.length=0; for(let k=0;k<nM;k++) order.push(k); }
  const blMap={}; order.forEach((k,j)=>{ const m=P[0]&&P[0].M[k]; if(m && m.barStyle==='double' && j<order.length-1) blMap[j]='double'; });
  if(Object.keys(blMap).length){ marks=marks||{rs:{},re:{},volta:{},head:{},tail:{},bl:{}}; marks.bl={...(marks.bl||{}), ...blMap}; }
  else if(order.length>nM) warn.push(`已展開反覆記號：${nM} 小節 → ${order.length} 小節`);
  // 中途轉調（用第一個唔係移調樂器嘅聲部）、每行幾多小節（<print new-system>）
  const ref=P.find(p=>!p.trans)||P[0]; const keyIn=[]; let ck=null; for(let k=0;k<nM;k++){ const m=ref.M[k]; if(m && m.key) ck=m.key; keyIn.push(ck); }
  const keyChanges={}; order.forEach((k,j)=>{ if(j===0) return; const a=keyIn[order[j-1]], b=keyIn[k]; if(b && a && b.fifths!==a.fifths) keyChanges[j]={fifths:b.fifths, mode:b.mode}; });
  // 掃描（OMR）成日將其他符號誤認做調號：轉完唔夠 4 小節又再轉、或者最尾 2 小節先轉 → 當佢係錯，唔理
  { const ks=Object.keys(keyChanges).map(Number).sort((x,y)=>x-y);
    ks.forEach((b,i)=>{ const nb=ks[i+1]; if((nb!=null && nb-b<4) || order.length-b<2) delete keyChanges[b]; });
    let cur=fifths; for(const b of Object.keys(keyChanges).map(Number).sort((x,y)=>x-y)){ if(keyChanges[b].fifths===cur) delete keyChanges[b]; else cur=keyChanges[b].fifths; } }
  let lineCounts=null; if(keepRep || order.length===nM){ const st=[0]; for(let k=1;k<nM;k++) if(ref.M[k] && ref.M[k].newSys) st.push(k);
    if(st.length>1){ lineCounts={}; st.forEach((b,i)=>{ lineCounts[i]=(st[i+1]??nM)-b; }); } }
  const off=[]; let acc=0; for(const k of order){ off.push(acc); acc+=L[k]; }
  let timeChanges=null, barLens=null;
  if(tsChanges.size>1){
    timeChanges={}; barLens=[];
    let prevSig=times[order[0]].beats+'/'+times[order[0]].beatType;
    order.forEach((k,j)=>{
      const tm=times[k]; const sig=tm.beats+'/'+tm.beatType;
      if(j>0 && sig!==prevSig){ timeChanges[j]={beats:tm.beats, beatType:tm.beatType}; prevSig=sig; }
      barLens.push(Math.max(4, Math.round(L[k]*4)));
    });
  }
  const t0=times[0], barQ=t0.beats*4/t0.beatType;
  const firstLen=L[order[0]], pick=firstLen<barQ-1e-6?barQ-firstLen:0;
  bpm=Math.round(bpm||100);
  const toSec=x=>(x+pick)*60/bpm;
  const tracks=[], pedal=[], hairpinSpans=[], exprsImp=[], rehMarks=[], ottavasImp=[];
  let clefsImp=null, midClefsImp=null;
  P.forEach((pp,pi)=>{
    const notes=[], openTie={}, partDyns=[], openW={}, openOct={};
    const clefTrack={1:'treble', 2:'bass'};
    const partClefs={RH:{}, LH:{}}, partMidClefs={RH:{}, LH:{}};
    order.forEach((k,j)=>{ const m=pp.M[k]; if(!m) return;
      const evs=(m.clefEvs && m.clefEvs.length)?m.clefEvs:Object.entries(m.clefs||{}).map(([sn,cf])=>({staff:+sn, at:0, clef:cf}));
      const barLenQ=L[k]||4;
      for(const ce of evs){
        const sNum=ce.staff, cf=ce.clef, vName=sNum===1?'RH':(sNum===2?'LH':null);
        if(!vName) continue;
        if(ce.at<=1e-4){
          if(cf!==clefTrack[sNum]) partClefs[vName][j]=cf;
          clefTrack[sNum]=cf;
        } else if(ce.at < barLenQ - 0.05){
          if(cf!==clefTrack[sNum]){
            (partMidClefs[vName][j]=partMidClefs[vName][j]||[]).push({pos:Math.round(ce.at*4), clef:cf});
            clefTrack[sNum]=cf;
          }
        } else {
          if(cf!==clefTrack[sNum]){
            partClefs[vName][j+1]=cf;
            clefTrack[sNum]=cf;
          }
        }
      }
      if(pi===0 && (m.octs||[]).length){
        for(const oc of m.octs){
          const oq=off[j]+oc.at+pick, stf=oc.staff||1;
          if(oc.type==='stop'){
            const oo=openOct[stf];
            if(oo){ ottavasImp.push({q0:oo.q0, q1:Math.max(oo.q0+0.25, oq), staff:stf, dir:oo.dir}); delete openOct[stf]; }
          } else {
            if(openOct[stf]) ottavasImp.push({q0:openOct[stf].q0, q1:Math.max(openOct[stf].q0+0.25, oq), staff:stf, dir:openOct[stf].dir});
            openOct[stf]={q0:oq, dir:oc.type==='down'?'up':'down'};
          }
        }
      }
      for(const d of (m.dyns||[])) partDyns.push({q:off[j]+d.at, val:d.val, name:d.name, staff:d.staff});
      if(pi===0) for(const w of (m.words||[])) exprsImp.push({q:off[j]+w.at+pick, staff:w.staff||1, text:w.text, place:w.place||'below'});
      if(pi===0 && m.rehearsal) rehMarks.push({bar:j, label:m.rehearsal});
      for(const w of (m.wedges||[])){
        const wq=off[j]+w.at, stf=w.staff||1;
        if(w.t==='stop'){
          const ow=openW[stf] || openW[1] || openW[2];
          if(ow){ hairpinSpans.push({q0:ow.q0+pick, q1:Math.max(ow.q0+pick+0.5, wq+pick), t:ow.t, staff:ow.staff}); delete openW[ow.staff]; }
        } else {
          if(openW[stf]) hairpinSpans.push({q0:openW[stf].q0+pick, q1:Math.max(openW[stf].q0+pick+0.5, wq+pick), t:openW[stf].t, staff:stf});
          openW[stf]={q0:wq, t:w.t, staff:stf};
        }
      }
      for(const n0 of m.notes){
        const qs=off[j]+n0.qs, qe=off[j]+n0.qe, key=n0.midi+':'+n0.staff;
        const o=openTie[key];
        if(n0.tieStop && o && Math.abs(o.qe-qs)<0.02){ o.qe=qe; if(n0.ly && !o.ly) o.ly=n0.ly; if(!n0.tieStart) delete openTie[key]; continue; }
        const n={...n0, qs, qe}; notes.push(n); if(n0.tieStart) openTie[key]=n; else delete openTie[key];
      }
      for(const [x,ty] of m.ped) pedal.push([off[j]+x,ty]);
    });
    // v54 左右手獨立強弱軌道（Per-Staff Independent Dynamics）：
    // • 同拍左右手各自標強弱（如 Bar 5 RH=p / LH=mf、Bar 13 RH=p / LH=pp）→ 兩手分層獨立控聲！
    // • 淨係 LH 標強弱（如 Bar 1 beat 3 LH=pp）→ 只套用左手，唔會拉低右手！
    // • 淨係 RH（大譜表中央）標強弱（如 Bar 9 p、或《The Cheshire Cat》全曲）→ 雙手同步套用！
    if(partDyns.length){
      partDyns.sort((a,b)=>a.q-b.q);
      const staffDyns={1:[], 2:[]};
      for(let idx=0; idx<partDyns.length; ){
        const q0=partDyns[idx].q, grp=[];
        while(idx<partDyns.length && Math.abs(partDyns[idx].q-q0)<=0.02){ grp.push(partDyns[idx]); idx++; }
        const d1=grp.find(x=>x.staff===1), d2=grp.find(x=>x.staff===2);
        if(d1 && d2){
          staffDyns[1].push({q:q0, val:d1.val}); staffDyns[2].push({q:q0, val:d2.val});
        } else if(d2){
          staffDyns[2].push({q:q0, val:d2.val});
        } else if(d1){
          staffDyns[1].push({q:q0, val:d1.val}); staffDyns[2].push({q:q0, val:d1.val});
        }
      }
      for(const n of notes){
        if(n.hasExplicitDyn) continue;
        const tl=(pp.staves>=2 && (n.staff===1||n.staff===2)) ? staffDyns[n.staff] : partDyns;
        let dv=80;
        for(const d of tl){ if(d.q<=n.qs+1e-3) dv=d.val; else break; }
        n.vel=Math.min(127, dv);
        delete n.dyn0;
      }
      for(const d of partDyns){
        if(!d.name) continue;
        const cand=notes.filter(n=>(n.staff===d.staff || pp.staves<2) && !n.tieStop && n.qs>=d.q-1e-3).sort((a,b)=>a.qs-b.qs)[0]
          || notes.filter(n=>!n.tieStop && n.qs>=d.q-1e-3).sort((a,b)=>a.qs-b.qs)[0];
        if(cand && !cand.dyn0) cand.dyn0=d.name;
      }
    }
    if(pi===0){ const endQAll=acc+pick; for(const [stfK, oo] of Object.entries(openOct)) ottavasImp.push({q0:oo.q0, q1:endQAll, staff:+stfK, dir:oo.dir}); }
    if(pp.staves>=2 && (Object.keys(partClefs.RH).length || Object.keys(partClefs.LH).length) && !clefsImp) clefsImp=partClefs;
    if(pp.staves>=2 && (Object.keys(partMidClefs.RH).length || Object.keys(partMidClefs.LH).length) && !midClefsImp) midClefsImp=partMidClefs;
    if(!notes.length) return;
    const info=names[pp.id]||{name:'Part '+(pi+1),program:0};
    tracks.push({name:info.name||('Part '+(pi+1)), program:info.program, hasProgram:info.hasProgram, drum:!!(pp.drum||info.drum), notes, staves:pp.staves, vol:info.vol, inst:info.inst, hidden:info.hidden, volPct:info.volPct});
  });
  if(!tracks.length) throw new Error('樂譜入面冇音符');
  const harmonies=[]; { const hp=P.find(pp=>pp.M.some(m=>m&&m.harm.length)); if(hp) order.forEach((k,j)=>{ const m=hp.M[k]; if(m) for(const h of m.harm) harmonies.push({...h, q:off[j]+h.q+(0)}); }); }
  // 踏板：down / up 配對
  const ped=[]; let down=null; for(const [x,ty] of pedal.sort((a,b)=>a[0]-b[0])){ if(ty==='down'){ if(down!=null && x>down) ped.push({start:toSec(down),end:toSec(x)}); down=x; } else if(down!=null){ if(x>down) ped.push({start:toSec(down),end:toSec(x)}); down=null; } }
  const B=Math.max(1,Math.min(8,Math.round(barQ)));
  if(Math.abs(B-barQ)>1e-6) warn.push(`拍號 ${t0.beats}/${t0.beatType} 唔係整數拍，小節長度用咗 ${B}/4`);
  const meter=(t0.beatType!==4 && Math.abs(B-barQ)<1e-6)?{beats:t0.beats, beatType:t0.beatType}:null;
  let out=tracks.map(t=>{
    const named=t.name && !/^(part|p)\s*\d+$/i.test(t.name);
    const isPiano=!t.drum && (t.staves>=2 || /piano|鋼琴|keyboard|klavier|pianoforte/i.test(t.name) || (!named && t.program<8));
    // 每行譜嘅主聲部 = 嗰行最細嘅聲部號碼；其他聲部（例如長音）係第二聲部
    const prim={}; for(const n of t.notes) prim[n.staff]=Math.min(prim[n.staff]??99, n.voice);
    const ns=t.notes.map(n=>{ const sec0=toSec(n.qs), sec1=toSec(n.qe), len=sec1-sec0;
      return {pitch:n.midi, start:sec0, end:n.art.stacc?sec0+Math.min(len*0.35,0.18):sec1, velocity:n.vel, art:n.art, slur:n.slur, bow:n.bow, dyn0:n.dyn0, ly:n.ly, orn:n.orn, grace:n.grace, finger0:n.finger0, sp:n.sp, cautAcc:n.cautAcc, hpS:n.hpS, hpE:n.hpE,
        qs:n.qs+pick, qe:n.qe+pick, v2:isPiano && t.staves>=2 && n.voice!==prim[n.staff] ? true : undefined,
        hand:isPiano?(t.staves>=2?(n.staff===1?'r':'l'):(n.midi>=60?'r':'l')):undefined}; });
    return {name:isPiano?'Piano':t.name, zh:isPiano?'鋼琴':(t.drum?(trackZh(t.name,0)||'爵士鼓'):trackZh(t.name,t.program)), program:t.drum?0:t.program, drum:!!t.drum, notes:ns.sort((a,b)=>a.start-b.start), role:isPiano?'piano':'staff', vol:isPiano?undefined:(t.vol??(t.drum?-6:undefined)), inst:t.inst, hiddenStaff:t.hidden, volPct:t.volPct};
  });
  // 掃描（Audiveris）認唔到鋼琴大括號：每行譜變咗一個叫「Voice」/「Part 1」嘅聲部 → 全部係通用名就當鋼琴：高音譜 = 右手、低音譜 = 左手
  { const gen=t=>!t.name || /^(voice|part|p|staff|track|instrument)\s*\d*$/i.test(String(t.name).trim());
    if(out.length>=2 && !out.some(t=>t.role==='piano') && out.every(gen)){ const med=t=>{ const ps=t.notes.map(n=>n.pitch).sort((a,b)=>a-b); return ps[ps.length>>1]??60; };
      const notes=[]; for(const t of out){ const h=med(t)>=57?'r':'l'; for(const n of t.notes){ n.hand=h; n.v2=undefined; notes.push(n); } }
      out=[{name:'Piano', zh:'鋼琴', program:0, role:'piano', notes:notes.sort((a,b)=>a.start-b.start)}]; warn.push('掃描出嚟嘅譜行冇樂器名，當咗係鋼琴（高音譜 = 右手、低音譜 = 左手）'); }
    // 成份譜得一條旋律（例如掃描出嚟叫「Voice」）→ 當鋼琴右手，咁先有旋律可以配和弦、自動編曲（「🎛 聲部」可以改返）
    else if(out.length===1 && out[0].role!=='piano' && (gen(out[0]) || /vocal|voice|sing|soprano|melody|lead|人聲|主唱|旋律|歌/i.test(String(out[0].name)))){
      out[0].role='rh'; for(const n of out[0].notes){ n.hand='r'; n.v2=undefined; } } }
  // 掃描（Audiveris）有時將某幾頁嘅鋼琴譜當咗做另外嘅聲部（例如叫「Voice」），而嗰幾個小節鋼琴就冇音：併返入鋼琴
  const pianoT=out.find(t=>t.role==='piano');
  if(pianoT && out.length>1){ const gen2=t=>!t.name || /^(voice|part|p|staff|track|instrument)\s*\d*$/i.test(String(t.name).trim());
    const barOf=q=>Math.floor((q+1e-6)/barQ), pb=new Set(pianoT.notes.map(n=>barOf(n.qs)));
    const cands=out.filter(t=>t!==pianoT && t.role!=='piano' && !t.drum && gen2(t) && t.notes.length).filter(t=>t.notes.filter(n=>pb.has(barOf(n.qs))).length<=t.notes.length*0.25);
    if(cands.length){ const med=t=>{ const ps=t.notes.map(n=>n.pitch).sort((a,b)=>a-b); return ps[ps.length>>1]; }; cands.sort((a,b)=>med(b)-med(a));
      cands.forEach((t,i)=>{ for(const n of t.notes){ n.hand=cands.length>=2?(i===0?'r':'l'):(n.pitch>=60?'r':'l'); n.v2=undefined; pianoT.notes.push(n); } });
      out=out.filter(t=>!cands.includes(t)); pianoT.notes.sort((a,b)=>a.start-b.start); warn.push(`掃描出嚟有 ${cands.length} 行譜俾當咗做其他樂器（其實係鋼琴），已經併返入鋼琴譜`); } }
  let key=null; if(fifths!=null){ key={fifths, mode:/minor/i.test(mode)?'minor':'major'}; key.name=Core.keyName(key); }
  harmonies.forEach(h=>h.q+=pick);
  // 冇 app 設定、但有標準 <volume>：鋼琴音量按佢同其他樂器嘅比例
  const pv=out.find(t=>t.role==='piano'), pianoVolImp=appSet?appSet.pianoVol:(pv&&pv.volPct>0&&pv.volPct<100?Math.round(20*Math.log10(pv.volPct/100)):undefined);
  if(swingImp==null){ const cw=[...doc.querySelectorAll('credit-words')].map(e=>e.textContent||'').join(' '); if(/\bswing\b|shuffle|搖擺/i.test(cw) && !/straight/i.test(cw)) swingImp=0.667; }
    let sectionsImp=(appSet&&Array.isArray(appSet.sections)&&appSet.sections.length)?appSet.sections:null;
  if(!sectionsImp && rehMarks.length){
    const inferT=l=>/intro|前奏/i.test(l)?'intro':/pre|導歌/i.test(l)?'pre':/chorus|副歌/i.test(l)?'chorus':/bridge|橋段/i.test(l)?'bridge':/outro|尾奏/i.test(l)?'outro':'verse';
    const inferE=t=>t==='chorus'?'full':(t==='pre'||t==='bridge')?'mid':'minimal';
    sectionsImp=rehMarks.map((rm,idx)=>{ const t=inferT(rm.label); const b1=(idx+1<rehMarks.length?rehMarks[idx+1].bar-1:order.length-1); return {id:'sec_'+(idx+1), type:t, label:rm.label, bar0:rm.bar, bar1:Math.max(rm.bar,b1), energy:inferE(t)}; });
  }
  return {appSet, swing:appSet?appSet.swing:swingImp, pianoVol:pianoVolImp, harmonies, clefs:clefsImp, midClefs:midClefsImp, timeChanges, barLens, ottavas:ottavasImp, hairpinSpans, exprs:exprsImp, sections:sectionsImp, title, workSubtitle, composer, bpm, beats:B, meter, key, tracks:out, pedal:ped, warnings:warn, measures:order.length, order, marks, keyChanges, lineCounts, unrolled:!keepRep && order.length>nM, struct:S0.map((m,i)=>({i,fwd:m.fwd,back:m.back,nums:m.nums,jump:m.jump,len:L[i]}))};
}

/* ---------- PDF：設定 + 預覽 + 下載 ---------- */
const JSPDF_URL='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
async function svgToPng(svg, scale){
  const vb=svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width>0 ? svg.viewBox.baseVal : null;
  let vx=vb?vb.x:0, vy=vb?vb.y:0;
  let w=vb?vb.width:(+svg.getAttribute('width')||svg.getBoundingClientRect().width);
  let h=vb?vb.height:(+svg.getAttribute('height')||svg.getBoundingClientRect().height);
  // 垂直用真實內容邊界（修正 abcjs oneSvgPerLine 每行 viewBox.y 累加導致行距越拉越闊、每頁只放到一行嘅問題）
  // 水平保留完整闊度再按內容邊界擴闊（確保樂器名同最右邊小節線都唔會被裁切）
  try{
    const b=svg.getBBox();
    if(b && b.width>0 && b.height>0){
      const x0=Math.min(vx, Math.floor(b.x-4));
      const x1=Math.max(vx+w, Math.ceil(b.x+b.width+10));
      const y0=Math.floor(b.y-4);
      const y1=Math.ceil(b.y+b.height+5);
      vx=x0; vy=y0; w=x1-x0; h=y1-y0;
    }
  }catch(e){}
  const isTitle=!svg.querySelector('.abcjs-staff');
  const clone=svg.cloneNode(true); clone.setAttribute('xmlns','http://www.w3.org/2000/svg');
  clone.setAttribute('viewBox',`${vx} ${vy} ${w} ${h}`); clone.setAttribute('width',w); clone.setAttribute('height',h);
  clone.querySelectorAll('.abc-cursor').forEach(n=>n.remove()); clone.querySelectorAll('.hl,.sel,.sel2').forEach(n=>n.classList.remove('hl','sel','sel2'));
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url; });
    const c=document.createElement('canvas'); c.width=Math.ceil(w*scale); c.height=Math.ceil(h*scale);
    const g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
    return {canvas:c, w, h, isTitle};
  } finally { URL.revokeObjectURL(url); }
}
const PAPER={a4:[210,297], letter:[215.9,279.4], a3:[297,420]};
function pdfSettings(){ const v=id=>$(id).value; return {format:v('pdFormat')||'staff', paper:v('pdPaper'), orient:v('pdOrient'), margin:+v('pdMarginPreset'), scale:+v('pdScale')/100,
  bars:+v('pdBars'), rows:+v('pdRows'), gap:+v('pdGap'), pageNo:v('pdPageNo'), header:v('pdHeader')==='1', chords:v('pdChords')==='1', annot:v('pdAnnot')!=='0',
  jpVoice:v('pdJpVoice'), jpKey:v('pdJpKey')||'auto', jpOct:v('pdJpOct')||'auto', jpFold:v('pdJpFold')!=='0'}; }
function pdfDefaultsFor(nStaves){
  // 按樂器行數自動揀最佳比例：獨奏 / 鋼琴 95–100%，3–4 行 80%，5–6 行 70%，7 行總譜 65%（確保 A4 紙上下可以擺到 2 行總譜！）
  const sc=nStaves>=7?'65':nStaves>=5?'70':nStaves>=3?'80':'95';
  const mg=nStaves>=3?'10':'12', gp=nStaves>=3?'5':'6';
  const ch=nStaves>=3?'0':'1';   // 多樂器總譜預設唔顯示自動估出嚟嘅和弦名（乾淨啲，隨時可揀返「顯示」）
  return {pdPaper:'a4', pdOrient:'p', pdMarginPreset:mg, pdScale:sc, pdBars:'0', pdRows:'0', pdGap:gp, pdPageNo:'c', pdHeader:'1', pdLevel:'0', pdChords:ch};
}
const pdfStoreKey=()=>$('pdFormat').value==='jianpu'?'os.pdf.v24.jianpu':(pdfStaffList().filter(([k])=>!pdfHide().has(k)).length>=3?'os.pdf.v23.multi':'os.pdf.v23.solo');
// 排版：回傳每一頁要擺邊幾行譜、喺邊個位置
async function layoutPDF(st){
  if(st.format==='jianpu') return Jianpu.layoutPDF(st);
  let [W,H]=PAPER[st.paper]; if(st.orient==='l') [W,H]=[H,W];
  const M=st.margin, M_BOTTOM=M+(st.pageNo==='off'?0:6), M_TOP=M+(st.header?4:0), contentW=W-2*M, avail=H-M_BOTTOM;
  const hide=pdfHide();
  if(pdfStaffList().every(([k])=>hide.has(k))) throw new Error('最少要印一行譜');
  const basePxW=Math.round(contentW/180*680/st.scale);
  const box=document.createElement('div'); box.style.cssText=`position:fixed;left:-30000px;top:0;width:${basePxW+320}px;background:#fff`;
  document.body.appendChild(box);
  async function renderAt(pxW){
    box.innerHTML=''; box.style.width=(pxW+320)+'px';
    const so=scoreOpts(pxW); if(st.bars){ so.barsPerLine=st.bars; so.lineCounts=null; } so.hide=hide;
    so.show={...S.show, chords:st.chords};
    if($('pdLevel').value==='0') so.subtitle='';
    ABCJS.renderAbc(box, Core.toABC(S.arr,so), {add_classes:true, staffwidth:pxW, paddingleft:6, paddingright:16, paddingtop:8, paddingbottom:10, oneSvgPerLine:true});
    drawOttavaLines(box);
    const out=[]; let _sysNo=0;
    for(const svg of box.querySelectorAll('svg')){
      const png=await svgToPng(svg,3);
      if(!png.isTitle){
        if(st.annot && window.Annotator && Annotator.hasItems()) Annotator.renderOntoPdfSystemCanvas(png.canvas, _sysNo);
        _sysNo++;
      }
      out.push(png);
    }
    return out;
  }
  try{
    let ims=await renderAt(basePxW);
    const hmm=im=>im.h*contentW/im.w;
    // 將標題 SVG 同樂譜行分開，免得標題佔咗「每頁行數」其中一行
    const splitTitle=arr=>arr.length>1 && arr[0].isTitle ? {head:arr[0], body:arr.slice(1)} : {head:null, body:arr};
    let {head, body}=splitTitle(ims);
    // 若揀咗固定「每頁 N 行」而放唔落：拉闊 pxW 重排（每行放多啲小節、依然左右滿版，唔會縮成中間幼條）
    if(st.rows>0 && body.length){
      const sample=body.slice(0, Math.min(st.rows, body.length));
      const headH=head?(hmm(head)+3):0;
      const estH=headH+sample.reduce((a,im)=>a+hmm(im),0)+(sample.length-1)*Math.min(st.gap,3);
      const room0=avail-M;
      if(estH>room0*1.04){
        const boost=Math.min(2.0, estH/room0);
        ims=await renderAt(Math.round(basePxW*boost));
        ({head, body}=splitTitle(ims));
      }
    }
    const pages=[]; let cur=[], y=M;
    if(st.rows>0){
      for(let i=0;i<body.length;){
        const grp=body.slice(i,i+st.rows); i+=grp.length;
        const firstPg=pages.length===0;
        const top=firstPg?M:M_TOP;
        const headH=firstPg&&head?(hmm(head)+3):0;
        const total=grp.reduce((a,im)=>a+hmm(im),0), room=avail-top-headH;
        let k=1, gap=st.gap;
        if(total+(grp.length-1)*gap>room){ k=Math.max(0.45,(room-(grp.length-1)*2)/total); gap=2; }
        else if(grp.length>1 && i<body.length) gap=Math.min(18,(room-total)/(grp.length-1));
        let yy=top; const pg=[];
        if(firstPg && head){ const hh=hmm(head); pg.push({im:head, x:M, y:yy, w:contentW, h:hh}); yy+=hh+3; }
        for(const im of grp){ const h=hmm(im)*k, w=contentW*k; pg.push({im, x:M+(contentW-w)/2, y:yy, w, h}); yy+=h+gap; }
        pages.push(pg);
      }
    } else {
      if(head){ const hh=hmm(head); cur.push({im:head, x:M, y:M, w:contentW, h:hh}); y=M+hh+3; }
      for(const im of body){
        let h=hmm(im), w=contentW, x=M;
        const top=pages.length?M_TOP:M; const maxH=avail-top;
        if(h>maxH){ const k=maxH/h; h=maxH; w=contentW*k; x=M+(contentW-w)/2; }
        if(!cur.length) y=top;
        if(cur.length && y+h>avail){ pages.push(cur); cur=[]; y=M_TOP; }
        cur.push({im,x,y,w,h}); y+=h+st.gap;
      }
      if(cur.length) pages.push(cur);
    }
    return {W,H,M,pages};
  } finally { box.remove(); }
}
// 頁頂細字歌名（中文都得：用畫布寫字再當圖片放入 PDF）
function textCanvas(str, px=34){ const c=document.createElement('canvas'), g=c.getContext('2d'); g.font=`${px}px "Times New Roman", "PingFang HK", "Microsoft JhengHei", serif`;
  c.width=Math.ceil(g.measureText(str).width)+8; c.height=Math.ceil(px*1.4); const g2=c.getContext('2d'); g2.font=g.font; g2.fillStyle='#777'; g2.textBaseline='middle'; g2.fillText(str,4,c.height/2); return c; }
function drawPreview(L, idx){
  const cv=$('pdCanvas'), g=cv.getContext('2d'); const k=Math.min(420/L.W, 594/L.H); cv.width=Math.round(L.W*k); cv.height=Math.round(L.H*k);
  g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.strokeStyle='#e3e7eb'; g.setLineDash([3,3]); g.strokeRect(L.M*k,L.M*k,(L.W-2*L.M)*k,(L.H-2*L.M)*k); g.setLineDash([]);
  const pg=L.pages[idx]||[]; for(const r of pg) g.drawImage(r.im.canvas, r.x*k, r.y*k, r.w*k, r.h*k);
  const st=pdfSettings(); g.fillStyle='#777'; g.font='10px sans-serif'; g.textAlign='center';
  if(st.pageNo==='c') g.fillText(`${idx+1} / ${L.pages.length}`, cv.width/2, cv.height-(L.M-3)*k*0.6-4);
  if(st.pageNo==='r'){ g.textAlign='right'; g.fillText(String(idx+1), cv.width-L.M*k, cv.height-(L.M-3)*k*0.6-4); }
  if(st.header && idx>0){ const tc=textCanvas(S.title); const hh=3.2; g.drawImage(tc, L.M*k, (L.M-hh-0.5)*k, tc.width/tc.height*hh*k, hh*k); }
  $('pdPage').textContent=`第 ${idx+1} / ${L.pages.length} 頁`;
}
let PDFL=null, PDFi=0, pdfTimer=null;
async function refreshPdfPreview(){ $('pdStatus').textContent='排版中…'; try{ PDFL=await layoutPDF(pdfSettings()); PDFi=Math.min(PDFi,PDFL.pages.length-1); drawPreview(PDFL,PDFi); $('pdStatus').textContent=`共 ${PDFL.pages.length} 頁`; }catch(e){ console.error(e); $('pdStatus').textContent='排版失敗：'+e.message; } }
// 印邊啲譜行：鋼琴右手 / 左手、每種樂器（只係 PDF 用，唔會改到份譜）
function pdfStaffList(){ const a=S.arr, out=[]; const parts=(a.parts||[]).map((p,i)=>[p,i]).filter(([p])=>!p.hidden);
  const piano=!(parts.length>0 && !a.rh.length && !a.lh.length && !a.showPiano);
  parts.forEach(([p,i])=>out.push(['P'+i, (p.label||('樂器 '+(i+1)))+(p.drum?'（鼓譜）':'')])); if(piano){ out.push(['RH','鋼琴右手（高音譜）']); out.push(['LH','鋼琴左手（低音譜）']); } return out; }
function pdfHide(){ return new Set([...document.querySelectorAll('#pdStaves input[data-k]')].filter(c=>!c.checked).map(c=>c.dataset.k)); }
function drawPdfStaves(){ const L=pdfStaffList(), box=$('pdStaves'); if(L.length<2){ box.innerHTML=''; return; }
  const valid=new Set(L.map(([k])=>k)); const keep=new Set([...(S.pdfHide||[])].filter(k=>valid.has(k)));
  if(keep.size>=L.length) keep.clear();
  const hasPiano=valid.has('RH')||valid.has('LH');
  const e=x=>String(x).replace(/[<&]/g,c=>({'<':'&lt;','&':'&amp;'})[c]);
  box.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px"><b>印邊啲樂器 / 譜行</b><span><button type="button" class="mini" id="pdAll">全選</button>'+(hasPiano?' <button type="button" class="mini" id="pdOnlyPno">只印鋼琴</button>':'')+'</span></div>'
    +L.map(([k,zh])=>`<label><input type="checkbox" data-k="${k}" ${keep.has(k)?'':'checked'}> ${e(zh)}</label>`).join('')
    +'<p class="muted" style="margin:4px 0 0">自由勾選要列入 PDF 嘅樂器（份譜本身唔會變），右邊即刻預覽。</p>';
  const sync=()=>{ S.pdfHide=pdfHide();
    if(!S._pdManualScale){ const nv=L.filter(([k])=>!S.pdfHide.has(k)).length; const d=pdfDefaultsFor(nv); $('pdScale').value=d.pdScale; if($('pdScaleV')) $('pdScaleV').textContent=d.pdScale+'%'; }
    clearTimeout(pdfTimer); pdfTimer=setTimeout(refreshPdfPreview,150); };
  box.querySelectorAll('input[data-k]').forEach(c=>c.onchange=()=>{ if(L.every(([k])=>!box.querySelector(`input[data-k="${k}"]`).checked)){ c.checked=true; $('pdStatus').textContent='最少要印一行譜'; return; } sync(); });
  $('pdAll').onclick=()=>{ box.querySelectorAll('input[data-k]').forEach(c=>c.checked=true); sync(); };
  if($('pdOnlyPno')) $('pdOnlyPno').onclick=()=>{ box.querySelectorAll('input[data-k]').forEach(c=>c.checked=(c.dataset.k==='RH'||c.dataset.k==='LH')); sync(); }; }
const PDF_IDS=['pdPaper','pdOrient','pdMarginPreset','pdScale','pdBars','pdRows','pdGap','pdPageNo','pdHeader','pdLevel','pdChords','pdAnnot','pdJpVoice','pdJpKey','pdJpOct','pdJpFold'];
function applyPdfPreset(o){ for(const [k,v] of Object.entries(o)) if($(k)) $(k).value=v; if($('pdScaleV')) $('pdScaleV').textContent=$('pdScale').value+'%'; }
function syncPdfFormatUI(){
  const isJp=$('pdFormat').value==='jianpu';
  $('pdJpBox').hidden=!isJp; $('pdStaves').hidden=isJp;
  if($('pdTip')) $('pdTip').textContent=isJp?'簡譜會印出 1 2 3 4 數字譜、高低音點、底線拍子同對齊好嘅歌詞；可以隨時調大細或每行小節數。':'多樂器總譜會自動縮小譜號比例並拉滿左右頁寬（唔會縮成中間幼條）；想再密啲可調低「譜嘅大細」或轉橫向。';
}
function loadPdfPresetForCurrentFormat(){
  const isJp=$('pdFormat').value==='jianpu';
  let defs;
  if(isJp){
    defs={pdPaper:'a4', pdOrient:'p', pdMarginPreset:'12', pdScale:'100', pdBars:'4', pdRows:'0', pdGap:'7', pdPageNo:'c', pdHeader:'1', pdLevel:'0', pdChords:'0', pdJpKey:'auto', pdJpOct:'auto', pdJpFold:'1'};
  } else {
    const nVis=pdfStaffList().filter(([k])=>!pdfHide().has(k)).length;
    defs=pdfDefaultsFor(nVis);
  }
  let saved={}; try{ saved=JSON.parse(localStorage.getItem(pdfStoreKey())||'{}'); }catch(e){}
  // 確保當前曲目嘅聲部清單有效
  if(isJp){ Jianpu.fillSelects($('pdJpVoice'), $('pdJpKey')); if(saved.pdJpVoice && ![...$('pdJpVoice').options].some(o=>o.value===saved.pdJpVoice)) delete saved.pdJpVoice; }
  applyPdfPreset({...defs, ...saved});
}
function exportPDF(forceFormat){ if(!S.arr) return;
  S._pdManualScale=false;
  drawPdfStaves();
  Jianpu.fillSelects($('pdJpVoice'), $('pdJpKey'));
  $('pdFormat').value=(forceFormat==='jianpu')?'jianpu':'staff';
  syncPdfFormatUI();
  loadPdfPresetForCurrentFormat();
  $('pdfDlg').hidden=false; PDFi=0; refreshPdfPreview(); }
$('pdFormat').onchange=()=>{ S._pdManualScale=false; syncPdfFormatUI(); loadPdfPresetForCurrentFormat(); PDFi=0; refreshPdfPreview(); };
$('pdReset').onclick=()=>{ S._pdManualScale=false;
  try{ localStorage.removeItem(pdfStoreKey()); }catch(e){}
  loadPdfPresetForCurrentFormat(); PDFi=0; refreshPdfPreview(); };
$('pdOpenJp').onclick=()=>{ $('pdfDlg').hidden=true; Jianpu.open($('pdJpVoice').value); };
PDF_IDS.forEach(id=>$(id).addEventListener('input',()=>{
  if(id==='pdScale'){ S._pdManualScale=true; if($('pdScaleV')) $('pdScaleV').textContent=$('pdScale').value+'%'; }
  try{ const o={}; PDF_IDS.forEach(k=>o[k]=$(k).value); localStorage.setItem(pdfStoreKey(),JSON.stringify(o)); }catch(e){}
  clearTimeout(pdfTimer); pdfTimer=setTimeout(refreshPdfPreview,250); }));
$('pdPrev').onclick=()=>{ if(PDFL&&PDFi>0) drawPreview(PDFL,--PDFi); };
$('pdNext').onclick=()=>{ if(PDFL&&PDFi<PDFL.pages.length-1) drawPreview(PDFL,++PDFi); };
$('pdClose').onclick=()=>{ $('pdfDlg').hidden=true; };
$('pdSave').onclick=async()=>{
  try{ $('pdStatus').textContent='製作 PDF…'; if(!window.jspdf) await loadScript(JSPDF_URL); if(!PDFL) await refreshPdfPreview();
    const st=pdfSettings(), L=PDFL; const pdf=new window.jspdf.jsPDF({unit:'mm', format:[L.W,L.H].sort((a,b)=>a-b), orientation:st.orient==='l'?'landscape':'portrait'});
    L.pages.forEach((pg,i)=>{ if(i) pdf.addPage(); for(const r of pg) pdf.addImage(r.im.canvas.toDataURL('image/png'),'PNG',r.x,r.y,r.w,r.h,undefined,'FAST'); });
    const n=L.pages.length;
    for(let i=1;i<=n;i++){ pdf.setPage(i); pdf.setFontSize(9); pdf.setTextColor(110);
      if(st.pageNo==='c') pdf.text(`${i} / ${n}`, L.W/2, L.H-L.M*0.6, {align:'center'});
      if(st.pageNo==='r') pdf.text(String(i), L.W-L.M, L.H-L.M*0.6, {align:'right'});
      if(st.header && i>1){ const tc=textCanvas(S.title); const hh=3.2; pdf.addImage(tc.toDataURL('image/png'),'PNG',L.M,L.M-hh-0.5,tc.width/tc.height*hh,hh); } }
    if(st.format==='jianpu'){
      const vn=($('pdJpVoice').selectedOptions[0]?.textContent||'簡譜').replace(/（.*）/,'');
      pdf.save(safe()+'_'+vn+'_簡譜.pdf');
    } else {
      const hid=pdfHide(), inc=pdfStaffList().filter(([k])=>!hid.has(k)).map(([,zh])=>zh.replace(/（.*）/,''));
      pdf.save(safe()+(hid.size?'_'+inc.join('+'):$('pdLevel').value==='0'?'':'_Lv'+S.level)+'.pdf');
    }
    $('pdStatus').textContent='已下載'; }
  catch(err){ console.error(err); $('pdStatus').textContent='失敗：'+(err.message||err); } };

function makeMidi(kind){
  const midi=new Midi(); midi.header.setTempo(S.arr.bpm); midi.header.timeSignatures.push({ticks:0,timeSignature:[S.arr.B,4]}); midi.header.name=S.title; midi.header.update();
  const spq=60/S.arr.bpm;
  let chN=0; const nextCh=()=>{ if(chN===9) chN++; return Math.min(15,chN++); };   // 每種樂器自己一個 MIDI 聲道（第 10 聲道留俾鼓）
  if(kind==='score'){
    const V=PV(), hpMap=hairpinSteps(V);
    for(const [name,list] of [['Right Hand',V.rh],['Left Hand',V.lh]]){ const t=midi.addTrack(); t.name=name; t.instrument.number=0; t.channel=0;
      { const rl=Art.roll(list); for(const n of list){ const nt0=swingQ(n.s/4)*spq+(rl.get(n)||0), hpSt=hpMap.get(n)||0; if(n.grace&&n.grace.length) n.grace.forEach((g,gi)=>t.addNote({midi:g.pitch, time:Math.max(0,nt0-(n.grace.length-gi)*0.068), duration:0.075, velocity:Art.vel(n,hpSt-0.35)})); t.addNote({midi:n.pitch, time:nt0, duration:(swingQ(Art.end(n))-swingQ(n.s/4))*spq, velocity:Art.vel(n,hpSt)}); } } }
    for(const p of (V.parts||[])){ const t=midi.addTrack(); t.name=p.name||'Part'; t.instrument.number=p.program||0; t.channel=p.drum?9:(chN=Math.max(chN,1), nextCh());
      const rl=Art.roll(p.notes); for(const n of p.notes) t.addNote({midi:n.pitch, time:swingQ(n.s/4)*spq+(rl.get(n)||0), duration:(swingQ(Art.end(n))-swingQ(n.s/4))*spq, velocity:Art.vel(n)}); }
  } else {
    for(const tr of (S.tracks||[]).filter(t=>t.role!=='off')){ const t=midi.addTrack(); t.name=tr.name||'Piano'; t.instrument.number=tr.program||0; t.channel=tr.drum?9:nextCh();
      for(const n of tr.notes) t.addNote({midi:n.pitch, time:n.start, duration:n.end-n.start, velocity:Math.min(1,n.velocity/127)}); } }
  return new Blob([midi.toArray()],{type:'audio/midi'});
}
function exportMusicXML(suffix){
  if(!S.arr) return;
  const lv=suffix!=null?suffix:('_Lv'+S.level);
  const appSettings={
    mute:[...(S.mute||[])].map(staffLabelOf).filter(Boolean),
    pdfHide:[...(S.pdfHide||[])].map(staffLabelOf).filter(Boolean),
    metronome:!!S.metronome,
    fingerMode:S.show.fingerMode||'smart',
    jianpu:Jianpu.getPrefs(),
    sections:(S.arr&&S.arr.sections)||[],
    alignMap:S.alignMap||null
  };
  const xml=Core.toMusicXML(S.arr,{...scoreOpts(0), appSettings, systems:(S.layout.bars||Object.keys(S.layout.lines||{}).length)?S.lines:null});
  download(new Blob([xml],{type:'application/vnd.recordare.musicxml+xml'}), safe()+lv+'.musicxml');
}
document.querySelectorAll('[data-exp]').forEach(b=>b.onclick=()=>{ if(!S.arr) return; const k=b.dataset.exp, lv='_Lv'+S.level;
  if(k==='mp3') exportMp3();
  if(k==='xml') exportMusicXML();
  if(k==='midi') download(makeMidi('score'), safe()+lv+'.mid');
  if(k==='rawmidi' && S.scratch){ alert('自己寫嘅譜冇「AI 原始轉錄」，請揀「MIDI — 樂譜版」。'); return; }
  if(k==='rawmidi') download(makeMidi('raw'), safe()+'_raw.mid');
  if(k==='abc') download(new Blob([Core.toABC(S.arr,scoreOpts(900))],{type:'text/plain'}), safe()+lv+'.abc');
  if(k==='pdf') exportPDF('staff');
  if(k==='jianpuPdf') exportPDF('jianpu');
  if(k==='wav') exportWav();
  if(k==='mv' && window.MvStudio) MvStudio.open();
  if(k==='dawZip' && window.DemoMixer) DemoMixer.exportDawProjectZip();
});
/* ---------- 匯出音頻：用 Tone.Offline 離線合成成首歌（樂譜版 + 所有樂器）---------- */
function encodeWav2(ab){
  const ch=Math.min(2,ab.numberOfChannels), n=ab.length, sr=ab.sampleRate, buf=new ArrayBuffer(44+n*ch*2), dv=new DataView(buf);
  const w=(o,t)=>{ for(let i=0;i<t.length;i++) dv.setUint8(o+i,t.charCodeAt(i)); };
  w(0,'RIFF'); dv.setUint32(4,36+n*ch*2,true); w(8,'WAVE'); w(12,'fmt '); dv.setUint32(16,16,true); dv.setUint16(20,1,true); dv.setUint16(22,ch,true);
  dv.setUint32(24,sr,true); dv.setUint32(28,sr*ch*2,true); dv.setUint16(32,ch*2,true); dv.setUint16(34,16,true); w(36,'data'); dv.setUint32(40,n*ch*2,true);
  const data=[...Array(ch)].map((_,c)=>ab.getChannelData(c)); let peak=0; for(const d of data) for(let i=0;i<n;i++) peak=Math.max(peak,Math.abs(d[i]));
  const g=peak>0.98?0.98/peak:1;
  for(let i=0,o=44;i<n;i++) for(let c=0;c<ch;c++,o+=2){ const v=Math.max(-1,Math.min(1,data[c][i]*g)); dv.setInt16(o, v<0?v*32768:v*32767, true); }
  return buf;
}
async function renderAudio(){
  if(window.DemoMixer && DemoMixer.renderMixedAudio) return await DemoMixer.renderMixedAudio();
  const V=PV(); const qToSec=exprTimeMap(S.arr), dur=qToSec(playTotalQ())+3.5, parts=V.parts||[], nm=p=>Tone.Frequency(p,'midi').toNote();
  const endQ=(n,ped)=>{ let e=Art.end(n); if(ped && !n.stacc && S.pedal.length){ const te=S.an.tOf(e), pe=pedEnd(te); if(pe>te) e=Math.max(e,S.an.qOf(pe)); } return e; };
  const buf=await Tone.Offline(async ()=>{
    const verb=new Tone.Reverb({decay:2.4, wet:0.22}).toDestination(); try{ await verb.ready; }catch(e){}
    const pnoLim=new Tone.Limiter(-1).toDestination();
    const pnoMk=new Tone.Gain(Tone.dbToGain(Art.profile().makeupDb)).connect(pnoLim);
    const pnoFlt=new Tone.Filter({frequency:12000, type:'lowpass', rolloff:-12, Q:0.65}).connect(pnoMk);
    const pno=new Tone.Sampler({urls:SAL, baseUrl:SAL_BASE, release:1.1, volume:pianoDb()}).connect(pnoFlt), hpMap=hairpinSteps(V), exMods=exprNoteMods(V);
    const ins=parts.map((p,i)=>{ if(!p.notes.length) return null; if(p.drum) return makeKit(new Tone.Volume(-6).toDestination());
      if(!p.program) return pno; const ps=p.notes.map(n=>n.pitch); return makeGM(p.program, Math.min(...ps), Math.max(...ps), ((S.arr.parts||[])[i]||p).vol, verb); });
    await Tone.loaded();
    { const pl=V.rh.concat(V.lh), rl=Art.roll(pl), cutMap=new Map(), pEvs=[];
      for(const n of pl){
        const q0Sw=swingQ(n.s/4), q1Sw=swingQ(endQ(n,true)), t0s=qToSec(q0Sw)+0.05+(rl.get(n)||0), hpSt=hpMap.get(n)||0, em=exMods.get(n);
        const exVel=em?em.velStep:0, exCut=em?em.cutMult:1, exDur=em?em.durMult:1;
        const isSwOff=!!(S.arr.swing && Math.abs((n.s/4-Math.floor(n.s/4+1e-9))-0.5)<0.06);
        if(n.grace&&n.grace.length) n.grace.forEach((g,gi)=>{
          const gt=Math.max(0.01,t0s-(n.grace.length-gi)*0.068), gSp=Art.dynSpec(n, hpSt, -0.35+exVel, exCut), bk=Math.round(gt*100);
          cutMap.set(bk, Math.max(cutMap.get(bk)||0, gSp.cutoff));
          pEvs.push({t:gt, bk, note:nm(g.pitch), dur:0.075, gain:gSp.gain});
        });
        const sp=Art.dynSpec(n, hpSt, (isSwOff?0.16:0)+exVel, exCut), bk=Math.round(t0s*100);
        cutMap.set(bk, Math.max(cutMap.get(bk)||0, sp.cutoff));
        pEvs.push({t:t0s, bk, note:nm(n.pitch), dur:Math.max(0.05,(qToSec(q1Sw)-qToSec(q0Sw))*exDur), gain:sp.gain});
      }
      pEvs.sort((a,b)=>a.t-b.t);
      let prevBk=-1;
      for(const e of pEvs){
        if(e.bk!==prevBk){ pnoFlt.frequency.setTargetAtTime(cutMap.get(e.bk)||12000, e.t, 0.014); prevBk=e.bk; }
        pno.triggerAttackRelease(e.note, e.dur, e.t, e.gain);
      }
    }
    parts.forEach((p,i)=>{ const inst=ins[i]; if(!inst) return; const rl=Art.roll(p.notes);
      for(const n of p.notes){ const q0Sw=swingQ(n.s/4), q1Sw=swingQ(Art.end(n)), t=qToSec(q0Sw)+0.05+(rl.get(n)||0), sp=Art.dynSpec(n, hpMap.get(n)||0, 0);
        if(p.drum) inst.hit(n.pitch, t, sp.gain); else inst.triggerAttackRelease(nm(n.pitch), Math.max(0.05, qToSec(q1Sw)-qToSec(q0Sw)), t, sp.gain); } });
  }, dur, 2, 44100);
  return buf.get();
}
async function exportWav(){
  if(!S.arr) return; stopAll();
  busy('合成音頻中…','將成首歌（鋼琴＋其他樂器）離線合成做 WAV。第一次要下載樂器音色，可能要等十幾秒至一分鐘。');
  try{ await AudioUnlock.start(); const ab=await renderAudio(); download(new Blob([encodeWav2(ab)],{type:'audio/wav'}), safe()+'.wav'); busy(null); }
  catch(err){ console.error(err); busy('合成失敗', `<span class="err">${String(err.message||err).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</span><br><br><button class="btn" onclick="busy(null)">好</button>`); }
}

// MP3：用 lamejs（LGPL，網頁載入）將合成好嘅音頻壓做 192 kbps MP3
const LAME_URL='https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js';
async function exportMp3(){
  if(!S.arr) return; stopAll();
  busy('合成音頻中…','先離線合成成首歌，再壓縮做 MP3。第一次要下載樂器音色同 MP3 編碼器，可能要等十幾秒至一分鐘。');
  try{ await AudioUnlock.start(); const ab=await renderAudio(); if(!window.lamejs) await loadScript(LAME_URL);
    busy('壓縮做 MP3…');
    const ch=Math.min(2,ab.numberOfChannels), sr=ab.sampleRate, enc=new lamejs.Mp3Encoder(ch, sr, 192), L=ab.getChannelData(0), Rr=ch>1?ab.getChannelData(1):null;
    let peak=0; for(let c=0;c<ch;c++){ const d=ab.getChannelData(c); for(let i=0;i<d.length;i++) peak=Math.max(peak,Math.abs(d[i])); } const g=peak>0.98?0.98/peak:1;
    const toI=(d,a,b)=>{ const o=new Int16Array(b-a); for(let i=a;i<b;i++){ const v=Math.max(-1,Math.min(1,d[i]*g)); o[i-a]=v<0?v*32768:v*32767; } return o; };
    const out=[]; const blk=1152*20;
    for(let i=0;i<L.length;i+=blk){ const e=Math.min(L.length,i+blk); const buf=ch>1?enc.encodeBuffer(toI(L,i,e),toI(Rr,i,e)):enc.encodeBuffer(toI(L,i,e)); if(buf.length) out.push(new Uint8Array(buf));
      if((i/blk)%20===0){ busy('壓縮做 MP3… '+Math.round(i/L.length*100)+'%'); await new Promise(r=>setTimeout(r,0)); } }
    const fin=enc.flush(); if(fin.length) out.push(new Uint8Array(fin));
    download(new Blob(out,{type:'audio/mpeg'}), safe()+'.mp3'); busy(null); }
  catch(err){ console.error(err); busy('匯出 MP3 失敗', `<span class="err">${String(err.message||err).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</span><br><br><button class="btn" onclick="busy(null)">好</button>`); }
}

/* ===================== 🎤 哼歌 / 唱歌 → 旋律 ===================== */
const HumUI=(()=>{
  const cv=$('hmCanvas'), g=cv.getContext('2d');
  let ctx=null, stream=null, node=null, srcNode=null, sink=null, live=null, chunks=[], recSR=48000, ts0=null;
  let state='idle', T1=0, Tc=0, spb=0.75, B=4, meter='4/4', clickTimer=null, nextClick=0, clickIdx=0, lat=0.03, startCtx=0;
  let frames=[], result=null, rec=null, recUrl=null, playTimers=[], recAudio=null, raf=0, source='mic', upFile=null, back=null;
  const PCF={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1};
  const majKey=t=>{ const k={tonic:t, mode:'major', fifths:PCF[t]}; k.name=Core.keyName(k); return k; };
  const spellFor=key=>{ const tm=((key.fifths*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12));
    return {root:(pc,f,suf)=>Core.chordRootSpell(pc,f,diat,suf), rel:(rs,iv,pc)=>Core.spellRel(rs,((iv%12)+12)%12,pc)}; };
  // 伴奏：用自動編曲引擎，按揀咗嘅風格同和弦進行生成成首（最多 5 分鐘）嘅伴奏，再逐少逐少排程播放
  async function prepBacking(bpm){
    const style=$('hmBack').value, kt=+$('hmKey').value, key=majKey(kt), pv=$('hmProg').value;
    const prog=pv==='custom'?Arranger.parseProgression($('hmProgText').value,0):Arranger.parseProgression(Arranger.PROGS[pv].bars, kt);
    if(!prog.length){ status('讀唔到你輸入嘅和弦，例如：C G/B | Am Em/G | F C/E | Dm7 G7'); return null; }
    const bars=Math.min(200, Math.ceil(300/(B*spb)));
    const res=Arranger.arrange([], {style, key, B, bpm, progression:prog, bars, intro:0, outro:false, build:false, seed:5, spell:spellFor(key)});
    await ensureSampler();
    const ev=[];
    for(const t of res.tracks){ const inst=t.id==='piano'?sampler:Inst.forPart({program:t.program, notes:t.notes, vol:t.vol, drum:t.drum});
      for(const n of t.notes){ let d=n.qe-n.qs; if(t.id==='piano'){ const pd=res.pedal.find(x=>x.qs<=n.qs+1e-6 && x.qe>n.qs); if(pd) d=Math.max(d,pd.qe-n.qs); }
        ev.push({q:n.qs, d, p:n.pitch, v:Math.min(1,n.vel/127), inst, drum:!!t.drum}); } }
    try{ await Tone.loaded(); }catch(e){}
    ev.sort((a,b)=>a.q-b.q);
    return {ev, ptr:0, chords:res.chords, key, style, pv, text:$('hmProgText').value, prog, kt, delta:0};
  }
  const NN=['C','C♯','D','E♭','E','F','F♯','G','G♯','A','B♭','B'];
  const nn=m=>NN[((Math.round(m)%12)+12)%12]+(Math.floor(Math.round(m)/12)-1);
  function status(t){ $('hmStatus').textContent=t; }
  function sizeCv(){ const r=cv.getBoundingClientRect(), d=window.devicePixelRatio||1; cv.width=Math.max(1,Math.round(r.width*d)); cv.height=Math.max(1,Math.round(r.height*d)); g.setTransform(d,0,0,d,0,0); }
  // 速度以四分音符計；6/8 = 每小節 3 個四分音符，節拍器打八分音符（每小節 6 下）
  function readSettings(){ const bpm=Math.max(40,Math.min(200,+$('hmBpm').value||80)); meter=$('hmMeter').value;
    const [bt,bu]=meter.split('/').map(Number); B=bu===8?bt/2:bt; spb=60/bpm; return bpm; }
  function beatDots(){ const n=meter==='6/8'?6:B; $('hmBeat').innerHTML=Array.from({length:n},(_,i)=>`<i${i===0?' class="down"':''}></i>`).join(''); }

  /* ---------- 揀咪、測試咪、Tuner 音分準星與基準音 (v71) ---------- */
  // 唱歌唔好開「降噪」同「自動音量」：佢哋會當長音係噪音，錄出嚟斷斷續續；回音消除只係冇戴耳筒又有伴奏先開
  function micConstraints(tier=0){
    const id=$('hmMic').value, ec=!!$('hmBack').value && !$('hmPhones').checked;
    if(tier===0) return {audio:{...(id?{deviceId:{ideal:id}}:{}), echoCancellation:ec, noiseSuppression:false, autoGainControl:false}};
    if(tier===1) return {audio:{echoCancellation:ec, noiseSuppression:false, autoGainControl:false}};
    return {audio:true};
  }
  let humMicHandle=null;
  async function getHumStream(){
    const id=$('hmMic')?$('hmMic').value:'', ec=!!($('hmBack')&&$('hmBack').value) && !($('hmPhones')&&$('hmPhones').checked);
    if(humMicHandle){ try{ humMicHandle.release(); }catch(e){} humMicHandle=null; }
    humMicHandle=await window.MicHelper.acquire({
      owner:'hum', feature:'哼歌收音', deviceId:id, echoCancellation:ec, needContext:false,
      stopPrev:()=>{ try{ stopTest(); }catch(e){} try{ release(); }catch(e){} }
    });
    return humMicHandle.stream;
  }
  let tnrSmooth=0, refOsc=null, refTimer=null;
  function updateTunerGauge(midiVal){
    const nEl=$('hmTnrNote'), ndEl=$('hmTnrNeedle'), cEl=$('hmTnrCents'), hEl=$('hmTnrHz');
    if(!nEl || !ndEl) return;
    if(midiVal==null || isNaN(midiVal)){
      nEl.textContent='—'; nEl.className='hm-tnr-note';
      ndEl.style.left='50%'; ndEl.className='hm-tnr-needle';
      if(cEl) cEl.textContent=test?'唱「噠 / 啦」試音…':(state==='count'||state==='rec'?'等緊你唱…':'撳「🎙 測試咪」或錄音即睇音準');
      if(hEl) hEl.textContent='YIN ±1 cent';
      return;
    }
    const rMidi=Math.round(midiVal), rawC=(midiVal-rMidi)*100;
    tnrSmooth = Math.abs(rawC-tnrSmooth)>35 ? rawC : (tnrSmooth*0.55 + rawC*0.45);
    const c=Math.round(tnrSmooth), absC=Math.abs(c);
    const hz=(440*Math.pow(2,(midiVal-69)/12)).toFixed(1);
    const cls = absC<=10 ? 'ok' : absC<=25 ? 'near' : 'off';
    const pct = Math.max(4, Math.min(96, 50 + (c/50)*46));
    nEl.textContent=nn(rMidi); nEl.className='hm-tnr-note '+cls;
    ndEl.style.left=pct+'%'; ndEl.className='hm-tnr-needle '+cls;
    if(cEl) cEl.textContent = absC<=10 ? `✓ 音準完美 (${c>=0?'+':''}${c}¢)` : (c>0 ? `偏高 +${c}¢` : `偏低 ${c}¢`);
    if(hEl) hEl.textContent = `${hz} Hz`;
  }
  function stopRefTone(){
    if(refTimer){ clearTimeout(refTimer); refTimer=null; }
    if(refOsc){ try{ refOsc.stop(); refOsc.disconnect(); }catch(e){} refOsc=null; }
    if($('hmRefTone')) $('hmRefTone').textContent='🔔 播基準音 (Do)';
  }
  async function playRefTone(){
    if(refOsc){ stopRefTone(); return; }
    let tonicPc=0, kLabel='C4';
    const rk=$('hmResKey') && $('hmResKey').value;
    if($('hmBack').value){ tonicPc=+$('hmKey').value||0; kLabel=NN[tonicPc]+'4'; }
    else if(rk && rk!=='auto'){ const [f,mode]=rk.split(':'); const tMaj=(((+f)*7)%12+12)%12; tonicPc=mode==='minor'?(tMaj+9)%12:tMaj; kLabel=NN[tonicPc]+'4'; }
    const midi=60+tonicPc, hz=440*Math.pow(2,(midi-69)/12);
    try{
      AudioUnlock.kick();
      if(typeof sampler!=='undefined' && sampler){
        sampler.triggerAttackRelease(Tone.Frequency(midi,'midi').toNote(), 1.35, undefined, 0.72);
        if($('hmRefTone')) $('hmRefTone').textContent=`🔊 播放中 (${kLabel})`;
        refTimer=setTimeout(()=>stopRefTone(), 1350);
        return;
      }
      ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();
      await ctx.resume();
      const osc=ctx.createOscillator(), gn=ctx.createGain();
      osc.type='triangle'; osc.frequency.value=hz;
      const now=ctx.currentTime;
      gn.gain.setValueAtTime(0.001, now);
      gn.gain.linearRampToValueAtTime(0.22, now+0.04);
      gn.gain.exponentialRampToValueAtTime(0.001, now+1.3);
      osc.connect(gn); gn.connect(ctx.destination);
      osc.start(now); osc.stop(now+1.35);
      refOsc=osc;
      if($('hmRefTone')) $('hmRefTone').textContent=`🔊 播放中 (${kLabel})`;
      refTimer=setTimeout(()=>stopRefTone(), 1350);
    }catch(e){ stopRefTone(); }
  }
  function micErr(err){ return window.MicHelper ? window.MicHelper.formatError(err, '哼歌收音') : ('開唔到咪：'+(err&&err.message||err)); }
  function micSupported(){ if(window.MicHelper ? window.MicHelper.isSupported() : (navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return true;
    status(window.MicHelper ? window.MicHelper.unsupportedReason('哼歌收音') : '呢個瀏覽器唔支援用咪。'); return false; }
  async function listMics(){ if(!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try{ const ds=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'); const sel=$('hmMic'), cur=sel.value||localStorage.getItem('os.mic')||'';
      sel.innerHTML='<option value="">預設（系統揀嗰個）</option>'+ds.filter(d=>d.deviceId && d.deviceId!=='default' && d.deviceId!=='communications').map((d,i)=>`<option value="${d.deviceId}">${(d.label||('咪 '+(i+1))).replace(/</g,'&lt;')}</option>`).join('');
      if([...sel.options].some(o=>o.value===cur)) sel.value=cur;
      if(!ds.length) $('hmMicMsg').textContent='部機搵唔到任何咪。'; }catch(e){} }
  let test=null;
  const isHumPianoMode=()=>!!($('hmInputMode') && $('hmInputMode').value==='piano');
  let recChain=null;
  async function micTest(){ if(test){ stopTest(); return; } if(!micSupported()) return; stopPreview(); stopRefTone();
    try{ ctx=ctx||new (window.AudioContext||window.webkitAudioContext)(); ctx.resume().catch(()=>{});
      const st=await getHumStream(); if(ctx.state!=='running') try{ await ctx.resume(); }catch(_){} await listMics();
      const chain=humMicHandle && humMicHandle.buildPreampChain ? humMicHandle.buildPreampChain(ctx) : null;
      const src=chain ? chain.source : ctx.createMediaStreamSource(st);
      const feed=chain ? chain.output : src;
      const an=ctx.createAnalyser(), mute=ctx.createGain(); mute.gain.value=0; an.fftSize=2048; feed.connect(an); an.connect(mute); mute.connect(ctx.destination);
      const isP=isHumPianoMode();
      const buf=new Float32Array(an.fftSize), lt=Hum.liveTracker(ctx.sampleRate, {instrument:isP});
      const tr=st.getAudioTracks()[0]; test={st, src, chain, an, mute, t0:performance.now(), peak:0, raf:0, warned:false};
      const gTxt=window.MicHelper?`${MicHelper.getPreampGain()}x 放大`:'';
      $('hmMicTest').textContent='■ 停止測試';
      $('hmMicMsg').textContent=isP
        ? `🎹 樂器單音（${gTxt}）：唔好踩踏板，右手逐粒彈試音！`
        : `用緊：${tr&&tr.label||'預設咪'}（${gTxt}）— 唱「啦」或彈單音試音`;
      updateTunerGauge(NaN);
      const loop=()=>{ if(!test) return; an.getFloatTimeDomainData(buf); let e=0; for(const v of buf) e+=v*v; const rms=Math.sqrt(e/buf.length);
        const pct=window.MicHelper?MicHelper.levelPctFromRms(rms):Math.max(0,Math.min(100,(20*Math.log10(rms+1e-9)+60)/50*100));
        $('hmLvl').style.width=pct+'%'; test.peak=Math.max(test.peak,rms);
        const fr=lt.push(buf.slice(buf.length-Math.round(ctx.sampleRate/60))); const last=fr.filter(f=>!isNaN(f.midi)).pop();
        if(last){ $('hmMicMsg').textContent=`收到聲 ✓ ${isHumPianoMode()?'你彈緊':'你唱緊'}：${nn(last.midi)}`; updateTunerGauge(last.midi); }
        else if(performance.now()-test.t0>3800 && test.peak<0.0025){
          $('hmMicMsg').textContent='⚠ 音量偏細：試下將「前置放大」調去 8x–12x，或睇下面排查步驟';
          if(!test.warned && $('hmMicHelp')){ test.warned=true; $('hmMicHelp').hidden=false; }
        }
        test.raf=requestAnimationFrame(loop); };
      loop();
    }catch(err){ console.warn(err); stopTest(); $('hmMicMsg').textContent=micErr(err); status(micErr(err)); if($('hmMicHelp')) $('hmMicHelp').hidden=false; } }
  function stopTest(){ if(!test){ $('hmMicTest').textContent='🎙 測試咪'; return; } cancelAnimationFrame(test.raf); try{ if(test.chain) test.chain.disconnect(); else test.src.disconnect(); if(test.mute) test.mute.disconnect(); }catch(e){} if(humMicHandle){ try{ humMicHandle.release(); }catch(e){} humMicHandle=null; } else { try{ test.st.getTracks().forEach(t=>t.stop()); }catch(e){} } test=null;
    $('hmMicTest').textContent='🎙 測試咪'; $('hmLvl').style.width='0'; updateTunerGauge(NaN); }
  /* ---------- 錄音 ---------- */
  async function start(){
    if(!micSupported()) return;
    stopAll(); stopPreview(); stopTest();
    const bpm=readSettings(); beatDots();
    stopRefTone();
    try{
      ctx=ctx||new (window.AudioContext||window.webkitAudioContext)(); ctx.resume().catch(()=>{});
      stream=await getHumStream(); if(ctx.state!=='running') try{ await ctx.resume(); }catch(_){} listMics();
    }catch(err){ console.warn(err); status(micErr(err)); $('hmMicMsg').textContent=micErr(err); if($('hmMicHelp')) $('hmMicHelp').hidden=false; return; }
    recSR=ctx.sampleRate; chunks=[]; ts0=null; frames=[]; result=null; $('hmResult').hidden=true; source='mic'; upFile=null;
    const isP=isHumPianoMode();
    live=Hum.liveTracker(recSR, {instrument:isP});
    recChain=humMicHandle && humMicHandle.buildPreampChain ? humMicHandle.buildPreampChain(ctx) : null;
    srcNode=recChain ? recChain.source : ctx.createMediaStreamSource(stream);
    const feedNode=recChain ? recChain.output : srcNode;
    sink=ctx.createGain(); sink.gain.value=0; sink.connect(ctx.destination);
    const onChunk=(t,x)=>{ if(state!=='count' && state!=='rec') return; if(ts0==null) ts0=t-chunks.reduce((a,c)=>a+c.length,0)/recSR; chunks.push(x); for(const f of live.push(x)) frames.push(f); };
    try{
      if(!ctx.audioWorklet) throw new Error('no worklet');
      const code=`class R extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0;this.t=0;}
        process(i){const c=i[0]&&i[0][0]; if(!c) return true; if(this.n===0) this.t=currentTime; this.b.set(c,this.n); this.n+=c.length;
          if(this.n>=2048){ this.port.postMessage({t:this.t,x:this.b.slice(0,this.n)}); this.n=0; } return true;}}
        registerProcessor('mas-rec',R);`;
      if(!HumUI._wk){ await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code],{type:'application/javascript'}))); HumUI._wk=true; }
      node=new AudioWorkletNode(ctx,'mas-rec'); node.port.onmessage=e=>onChunk(e.data.t, e.data.x);
    }catch(e){
      node=ctx.createScriptProcessor(2048,1,1); node.onaudioprocess=e=>onChunk(e.playbackTime-2048/recSR*2, e.inputBuffer.getChannelData(0).slice(0));
    }
    feedNode.connect(node); node.connect(sink);
    // 延遲補償：你聽到節拍（喇叭延遲）+ 咪收音延遲
    const tr=stream.getAudioTracks()[0]; const st=tr&&tr.getSettings?tr.getSettings():{};
    const outLat=$('hmClick').value==='light'?0.02:((ctx.outputLatency||0)+(ctx.baseLatency||0));
    lat=Math.min(0.25, outLat+(st.latency||0.01));
    back=null;
    if($('hmBack').value){ state='busy'; status('載入伴奏樂器…（第一次要等幾秒）'); await AudioUnlock.start(); back=await prepBacking(bpm);
      state='idle'; if(!back){ release(); return; } }
    // 時間線：而家 → 0.3 秒後開始預備拍 → T1 = 第一小節第一拍
    startCtx=ctx.currentTime; Tc=startCtx+0.35; const nCount=(+$('hmCount').value)*(meter==='6/8'?6:B), clickSpb=meter==='6/8'?spb/2:spb;
    T1=Tc+nCount*clickSpb; nextClick=Tc; clickIdx=0;
    if(back) back.delta=Tone.getContext().currentTime-ctx.currentTime;   // 兩個 AudioContext 嘅時間差（伴奏用 Tone 嗰個）
    state='count'; $('hmRec').hidden=true; $('hmStop').hidden=false; status('預備…跟住節拍，第一小節開始唱。唱完撳「停止」。');
    clickTimer=setInterval(()=>schedule(clickSpb), 50); schedule(clickSpb);
    cancelAnimationFrame(raf); raf=requestAnimationFrame(draw);
    HumUI.clickSpb=clickSpb; HumUI.nCount=nCount; HumUI.bpm=bpm;
  }
  function schedule(clickSpb){
    if(!ctx) return; const per=meter==='6/8'?6:B;
    while(nextClick<ctx.currentTime+0.3){
      if($('hmClick').value==='sound' && (!back || clickIdx<HumUI.nCount)){ const o=ctx.createOscillator(), a=ctx.createGain(); o.frequency.value=clickIdx%per===0?1760:1175;
        a.gain.setValueAtTime(0.0001,nextClick); a.gain.exponentialRampToValueAtTime(clickIdx<HumUI.nCount?0.5:0.3,nextClick+0.002); a.gain.exponentialRampToValueAtTime(0.0001,nextClick+0.06);
        o.connect(a); a.connect(ctx.destination); o.start(nextClick); o.stop(nextClick+0.08); }
      nextClick+=clickSpb; clickIdx++; }
    if(back && (state==='count'||state==='rec')){ const horizon=ctx.currentTime+0.6, tnow=Tone.getContext().currentTime;
      while(back.ptr<back.ev.length){ const e=back.ev[back.ptr], ht=T1+e.q*spb; if(ht>horizon) break; back.ptr++;
        const tt=ht+back.delta; if(tt<tnow) continue;
        try{ if(e.drum) e.inst.hit(e.p,tt,e.v); else e.inst.triggerAttackRelease(Tone.Frequency(e.p,'midi').toNote(), Math.max(0.05,e.d*spb), tt, e.v); }catch(err){} } }
    if(state==='count' && ctx.currentTime>=T1){ state='rec'; status(back?'錄緊…跟住伴奏唱，畫面中間係而家嘅和弦（綠色橫線 = 和弦音）。唱完撳「停止」。':'錄緊…唱完撳「停止」。'); }
    if(state==='rec' && ctx.currentTime-T1>300){ stop(); status('錄咗 5 分鐘，自動停止。'); }
  }
  function release(){ clearInterval(clickTimer); clickTimer=null; if(back){ try{ Inst.releaseAll(); sampler&&sampler.releaseAll(); }catch(e){} }
    try{ if(recChain){ recChain.disconnect(); recChain=null; } srcNode&&srcNode.disconnect(); node&&node.disconnect(); }catch(e){} if(humMicHandle){ try{ humMicHandle.release(); }catch(e){} humMicHandle=null; } else if(stream){ stream.getTracks().forEach(t=>t.stop()); } stream=null; }
  async function stop(){
    if(state!=='count' && state!=='rec') return;
    const was=state; state='busy'; release(); $('hmStop').hidden=true; $('hmRec').hidden=false;
    if(was==='count' || !chunks.length){ state='idle'; status('未開始唱就停咗，再撳「開始錄音」。'); return; }
    const n=chunks.reduce((a,c)=>a+c.length,0); const x=new Float32Array(n); let o=0; for(const c of chunks){ x.set(c,o); o+=c.length; }
    rec={x, sr:recSR, t0:(T1-ts0)+lat, bpm:HumUI.bpm, backing:back?{style:back.style, key:back.key, pv:back.pv, text:back.text, prog:back.prog, chords:back.chords}:null};
    await analyse();
  }
  async function analyse(){
    status('分析緊…'); $('hmBig').textContent=''; await new Promise(r=>setTimeout(r,30));
    const isP=isHumPianoMode();
    const tr=rec.tr||(rec.tr=Hum.track(rec.x, rec.sr, null, {instrument:isP})); frames=tr.frames; rec.segs=Hum.segment(tr,{scoop:!isP && $('hmScoop').checked, instrument:isP}); rec.t0=rec.t0raw??(rec.t0raw=rec.t0);
    setPlayer();
    if(source==='mic' && !rec.backing){ // 預備拍最後一小節已經開始唱（弱起）→ 將嗰個小節都計入去
      const barS=(meter==='6/8'?3:B)*spb; if(rec.segs.some(s=>s.start<rec.t0-0.1 && s.end>rec.t0-barS)) rec.t0-=barS; }
    state='done'; refresh(); draw();
  }
  function parseManualResKey(){
    const v=$('hmResKey') && $('hmResKey').value;
    if(!v || v==='auto') return null;
    const [fStr, mode]=v.split(':'), f=+fStr;
    const tMaj=(((f*7)%12)+12)%12, tonic=mode==='minor'?(tMaj+9)%12:tMaj;
    const k={tonic, mode:mode||'major', fifths:f}; k.name=Core.keyName(k); return k;
  }
  function refresh(){
    if(!rec || !rec.segs) return;
    const isP=isHumPianoMode();
    const oct=$('hmOct').value, manKey=parseManualResKey();
    const opts={snap:$('hmSnap').checked, octave:oct==='auto'?'auto':+oct, key:manKey, instrument:isP, detectKey:rec.backing?(()=>({...rec.backing.key})):Core.detectKey};
    const cl=Hum.clean(rec.segs, isP ? Math.min(1, +$('hmClean').value) : +$('hmClean').value); let segs=cl.notes; rec.removed=cl.removed;
    if(source==='mic'){ segs=segs.map(s=>({...s, start:s.start-rec.t0, end:s.end-rec.t0})); Object.assign(opts,{bpm:rec.bpm, t0:0, grid:+$('hmGrid').value}); }
    result=Hum.finalize(segs, opts);
    $('hmResult').hidden=!result.notes.length;
    $('hmInsRow').hidden=!(S.arr && source==='mic' && result.notes.length);
    if(!$('hmInsRow').hidden){ voiceOptions($('hmInsV'), false); if(S.scratch && !S.arr.showPiano && (S.arr.parts||[]).length && $('hmInsV').value==='RH') $('hmInsV').value='P0';
      if(Ed.sel) $('hmInsBar').value=Math.floor(Ed.sel.step/S.arr.barSteps)+1; }
    if(!result.notes.length){ status('聽唔到清楚嘅旋律：試吓大聲啲、離咪近啲，或者揀「只閃燈」再錄。'); return; }
    const k=result.key? result.key.name.replace(/m$/,' 小調').replace(/^([A-G][#b]?)$/,'$1 大調'):'';
    const c=Math.round(result.tuning*100);
    $('hmSummary').textContent=`認到 ${result.notes.length} 粒音${rec.removed?`（篩走咗 ${rec.removed} 粒雜音）`:''} · ${k} · ${Math.abs(c)<8?'音準好準':'整體'+(c>0?'偏高 ':'偏低 ')+Math.abs(c)+' 音分（已校正）'}${source==='mic'?' · ♩='+rec.bpm:''}${rec.backing?' · 伴奏：'+Arranger.STYLES[rec.backing.style].name:''}`;
    status(source==='mic'?'錄好喇。可以試聽，或者撳「用呢段旋律做樂譜」。':'分析好喇。速度會自動估；啲音變晒十六分音符或者全部好長，就喺樂譜上面撳 BPM 嘅「×2」或者「½」。');
    draw();
  }

  /* ---------- 畫面 ---------- */
  function draw(){
    const W=cv.clientWidth, H=cv.clientHeight; if(cv.width!==Math.round(W*(window.devicePixelRatio||1))) sizeCv();
    g.fillStyle='#121315'; g.fillRect(0,0,W,H);
    const recording=state==='count'||state==='rec';
    const now=recording&&ctx&&ts0!=null? ctx.currentTime-ts0 : 0;
    // 時間範圍：錄緊 = 最近 6 秒；錄完 = 全部
    let tA, tB;
    if(recording){ tB=Math.max(6,now+0.5); tA=tB-6; }
    else { const end=frames.length?frames[frames.length-1].t:6; tA=0; tB=Math.max(4,end+0.2); }
    const vis=frames.filter(f=>f.t>=tA && f.t<=tB && !isNaN(f.ms!=null?f.ms:f.midi));
    const pv=vis.map(f=>f.ms!=null&&!isNaN(f.ms)?f.ms:f.midi);
    let mid=pv.length?Hum.median(pv):60; const lo=Math.floor(mid-11), hi=lo+22;
    const X=t=>(t-tA)/(tB-tA)*W, Y=m=>H-8-(m-lo)/(hi-lo)*(H-16);
    // 音高格線（C 同 G 寫名）
    g.font='11px system-ui,sans-serif';
    for(let m=Math.ceil(lo);m<=hi;m++){ const y=Y(m); const c=((m%12)+12)%12; g.fillStyle=c===0?'rgba(255,255,255,.14)':'rgba(255,255,255,.04)'; g.fillRect(0,y,W,1);
      if(c===0||c===7){ g.fillStyle='#6b7380'; g.fillText(nn(m),4,y-2); } }
    // 伴奏和弦：而家嘅和弦音（綠色橫線）＋和弦名
    const chs=back&&recording&&ts0!=null?back.chords:(state==='done'&&rec&&rec.backing?rec.backing.chords:null);
    if(chs){ const t1=recording?T1-ts0:rec.t0, qNow=recording?(ctx.currentTime-T1)/spb:0;
      for(const c of chs){ const a=t1+c.q0*spb, b=t1+c.q1*spb; if(b<tA||a>tB) continue; const pcs=Arranger.chordPcs(c.root,c.suf);
        const xa=X(Math.max(a,tA)), xb=X(Math.min(b,tB));
        for(let m=Math.ceil(lo);m<=hi;m++){ const pc=((m%12)+12)%12; if(!pcs.includes(pc)) continue; g.fillStyle=pc===c.root?'rgba(127,240,207,.18)':'rgba(127,240,207,.08)'; g.fillRect(xa, Y(m)-2, Math.max(1,xb-xa-1), 4); }
        if(!recording){ g.fillStyle='#7ff0cf'; g.fillText(c.name, X(a)+3, H-4); } }
      if(recording){ const i=chs.findIndex(c=>c.q0<=qNow+1e-9 && c.q1>qNow), cur=chs[i], nx=i>=0?chs[i+1]:chs[0];
        $('hmChord').innerHTML=qNow<0?(nx?`<small>第一個和弦</small>${nx.name}`:''):(cur?`${cur.name}<small>下一個：${nx?nx.name:'—'}</small>`:''); }
    } else $('hmChord').innerHTML='';
    // 拍子線
    if(source==='mic' && ts0!=null){ const t1=(recording? T1-ts0 : (rec?rec.t0:T1-ts0)), cs=HumUI.clickSpb||spb, per=meter==='6/8'?6:B;
      for(let k=-HumUI.nCount; ; k++){ const t=t1+k*cs; if(t>tB) break; if(t<tA) continue; g.fillStyle=k%per===0?(k<0?'rgba(250,204,21,.35)':'rgba(248,113,113,.45)'):'rgba(255,255,255,.08)'; g.fillRect(X(t),0,1,H); } }
    // 音符方塊（分析之後）
    if(state==='done' && result && rec){ const off=source==='mic'?rec.t0:0;
      for(const n of result.notes){ const m=n.pitch-12*result.octave; const x0=X(n.start+off), x1=X(n.end+off), y=Y(m);
        g.fillStyle='rgba(52,211,153,.28)'; g.fillRect(x0,y-5,Math.max(2,x1-x0-1),10); g.fillStyle='#34d399'; g.fillRect(x0,y-5,2,10);
        if(x1-x0>18){ g.fillStyle='#d1fae5'; g.fillText(nn(n.pitch).replace(/\d+$/,''),x0+4,y-7); } } }
    // 音高軌跡
    g.fillStyle='#facc15';
    for(const f of vis){ const m=f.ms!=null&&!isNaN(f.ms)?f.ms:f.midi; g.fillRect(X(f.t)-1,Y(m)-1,2.2,2.2); }
    if(recording){ g.fillStyle='rgba(248,113,113,.9)'; g.fillRect(X(now),0,2,H);
      const last=frames.slice(-4).filter(f=>!isNaN(f.midi)); const cur=last.length?last[last.length-1].midi:NaN;
      $('hmNote').innerHTML=isNaN(cur)?'<small>（等緊你唱）</small>':`${nn(cur)}<small>${Math.round((cur-Math.round(cur))*100)>=0?'+':''}${Math.round((cur-Math.round(cur))*100)} 音分</small>`;
      updateTunerGauge(cur);
      const tt=ctx.currentTime, cs=HumUI.clickSpb||spb, per=meter==='6/8'?6:B; const k=Math.floor((tt-Tc)/cs+1e-6);
      const dots=$('hmBeat').children; for(let i=0;i<dots.length;i++) dots[i].classList.toggle('on', k>=0 && k%per===i && (tt-Tc-k*cs)<0.18);
      $('hmBig').textContent = state==='count' ? String(Math.max(1, Math.ceil((T1-tt)/cs))) : '';
      raf=requestAnimationFrame(draw);
    } else { $('hmNote').innerHTML=''; if(!test) updateTunerGauge(NaN); for(const d of $('hmBeat').children) d.classList.remove('on'); }
  }

  /* ---------- 試聽 ---------- */
  function stopPreview(){ playTimers.forEach(clearTimeout); playTimers=[]; if(typeof sampler!=='undefined' && sampler) try{ sampler.releaseAll(); }catch(e){} if(recAudio){ try{ recAudio.pause(); }catch(e){} } }
  async function preview(){
    if(!result) return; stopPreview(); stopAll(); await ensureSampler(); const t0=performance.now()+120;
    const spbP=source==='mic'?60/rec.bpm:1; const base=Math.min(...result.notes.map(n=>n.start));
    for(const n of result.notes){ const d=(n.end-n.start); playTimers.push(setTimeout(()=>sampler.triggerAttackRelease(Tone.Frequency(n.pitch,'midi').toNote(), Math.max(0.1,d*0.95), undefined, 0.75), (n.start-base)*1000+120)); }
  }
  // 錄音放大到正常音量（咪細聲都聽得清楚），最多放大 20 倍
  function normed(y){ let pk=0; for(let i=0;i<y.length;i++){ const a=Math.abs(y[i]); if(a>pk) pk=a; } const g=pk>0?Math.min(20,0.9/pk):1; if(Math.abs(g-1)<0.05) return y; const o=new Float32Array(y.length); for(let i=0;i<y.length;i++) o[i]=y[i]*g; return o; }
  function wavFile(){ // 錄音（由第一小節開始）→ WAV
    const s0=Math.max(0,Math.round(rec.t0*rec.sr)); const y=normed(rec.x.subarray(s0));
    return new File([Hum.encodeWav(y, rec.sr)], '哼歌錄音.wav', {type:'audio/wav'}); }
  function setPlayer(){ if(!rec) return; if(recUrl) URL.revokeObjectURL(recUrl);
    recUrl=URL.createObjectURL(source==='mic'?new File([Hum.encodeWav(normed(rec.x), rec.sr)],'我嘅錄音.wav',{type:'audio/wav'}):upFile); $('hmRecAudio').src=recUrl; }
  // 聽返錄音：先用 <audio>；播唔到（部份手機）就用 Web Audio 直接播
  async function playRec(){ stopPreview(); if(!rec) return; const a=$('hmRecAudio'); if(!a.src) setPlayer();
    try{ a.currentTime=0; await a.play(); recAudio=a; }
    catch(e){ console.warn(e); try{ ctx=ctx||new (window.AudioContext||window.webkitAudioContext)(); await ctx.resume(); const y=normed(rec.x); const b=ctx.createBuffer(1,y.length,rec.sr); b.copyToChannel(y,0);
        const src=ctx.createBufferSource(); src.buffer=b; src.connect(ctx.destination); src.start(); recAudio={pause(){ try{ src.stop(); }catch(_){} }}; }
      catch(e2){ status('播唔到錄音：'+(e2.message||e2)); } } }

  /* ---------- 用呢段旋律 ---------- */
  function use(){
    if(!result || !result.notes.length) return; stopPreview(); stopAll();
    const notes=result.notes.map(n=>({pitch:n.pitch, start:n.start, end:n.end, velocity:n.velocity, hand:'r', qs:n.qs, qe:n.qe}));
    if(!S.title || S.title==='未命名') { S.title='我嘅旋律'; $('title').value=S.title; }
    S.pedal=[]; S.midiUrl=null; S.sourceLabel='哼歌';
    if(source==='mic'){
      const [bt,bu]=meter.split('/').map(Number), Bq=bu===8?bt/2:bt;
      const chosenKey=parseManualResKey() || (rec.backing?rec.backing.key:null) || (result&&result.key?result.key:null);
      S.fixed={bpm:rec.bpm, key:chosenKey, B:Bq, meter:bu===8?{beats:bt,beatType:bu}:null}; S.opts.bpm=null; S.opts.B=Bq; ensureTimesig(Bq, S.fixed.meter);
      S.audioFile=wavFile();
    } else { S.fixed=null; S.opts.B=parseTS($('timesig').value).B||4; S.opts.bpm=$('hmFileBpm').checked?readSettings():null; S.audioFile=upFile; }
    if(audioEl.src) try{ URL.revokeObjectURL(audioEl.src); }catch(e){}
    audioEl.src=URL.createObjectURL(S.audioFile);
    S.level=5; refreshLevelUI();
    let chords=null;
    if(source==='mic' && rec.backing){ // 跟伴奏唱：樂譜直接用伴奏嘅和弦
      const [bt,bu]=meter.split('/').map(Number), Bq=bu===8?bt/2:bt; const r=Arranger.arrange(notes.map(n=>({pitch:n.pitch,qs:n.qs,qe:n.qe})),
        {style:rec.backing.style, key:rec.backing.key, B:Bq, bpm:rec.bpm, progression:rec.backing.prog, intro:0, outro:false, spell:spellFor(rec.backing.key)});
      chords=[]; for(const c of r.chords){ const bar=Math.floor(c.q0/Bq+1e-9); (chords[bar]=chords[bar]||[]).push({step:Math.round((c.q0-bar*Bq)*4), root:c.root, suf:c.suf, kind:c.kind,
        pcs:Arranger.chordPcs(c.root,c.suf), bass:c.bass!==c.root?c.bass:null, rs:c.rs, bs:c.bs, name:c.name}); } }
    S.arrMelody=null; S.chordOverride=chords;
    loadTracks([{name:'Vocals (melody)', zh:'人聲旋律', program:53, notes, role:'piano'}], !!chords);
    $('humDlg').hidden=true; state='idle';
  }

  /* ---------- 上載錄音檔 ---------- */
  async function upload(file){
    stopPreview(); release(); state='busy'; source='file'; upFile=file; status('讀取緊…');
    try{ ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();
      const buf=await decodeAny(file, ctx); if(!(await playableAudio(file))) upFile=bufferToWav(buf, file.name); const x=new Float32Array(buf.length);
      for(let c=0;c<buf.numberOfChannels;c++){ const d=buf.getChannelData(c); for(let i=0;i<d.length;i++) x[i]+=d[i]/buf.numberOfChannels; }
      rec={x, sr:buf.sampleRate, t0:0, bpm:null}; ts0=null; await analyse();
    }catch(err){ console.error(err); state='idle'; status('讀唔到呢個檔案：'+(err.message||err)); }
  }

  (function(){ $('hmBack').innerHTML+=Object.entries(Arranger.STYLES).map(([id,st])=>`<option value="${id}">${st.name}</option>`).join('');
    $('hmProg').innerHTML=Object.entries(Arranger.PROGS).map(([id,p])=>`<option value="${id}">${p.name}</option>`).join('')+'<option value="custom">自己輸入…</option>';
    $('hmKey').innerHTML=[0,7,2,9,4,5,10,3,8,1,6,11].map(t=>{ const k=majKey(t), m={...k,mode:'minor'}; return `<option value="${t}">${k.name} 大調 / ${Core.keyName(m).replace(/m$/,'')} 小調</option>`; }).join('');
    if($('hmResKey')){
      let rkHtml='<option value="auto">自動偵測</option>';
      for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) rkHtml+=`<option value="${f}:major">${Core.MAJOR_NAMES[f]} 大調</option>`;
      for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) rkHtml+=`<option value="${f}:minor">${Core.MINOR_NAMES[f].replace('m','')} 小調</option>`;
      $('hmResKey').innerHTML=rkHtml;
    }
    const sync=()=>{ const on=!!$('hmBack').value; document.querySelectorAll('.hmbk').forEach(e=>e.hidden=!on || (e.id==='hmProgTextL' && $('hmProg').value!=='custom'));
      if(on && $('hmBack').value==='waltz') $('hmMeter').value='3/4'; };
    $('hmBack').onchange=()=>{ const st=$('hmBack').value; if(st==='jaycn') $('hmProg').value='cn'; else if(st==='jayrnb') $('hmProg').value='rnb'; else if(st==='jay') $('hmProg').value='jayCanon'; sync(); readSettings(); beatDots(); };
    $('hmProg').onchange=sync; sync(); })();
  const openHumDlg=()=>{ $('humDlg').hidden=false; readSettings(); beatDots(); listMics(); updateTunerGauge(NaN); setTimeout(()=>{ sizeCv(); draw(); },30); };
  $('btnHum').onclick=openHumDlg;
  if($('btnEmptyHum')) $('btnEmptyHum').onclick=openHumDlg;
  if($('hmRefTone')) $('hmRefTone').onclick=playRefTone;
  if($('hmMicHelpBtn')) $('hmMicHelpBtn').onclick=()=>{ if($('hmMicHelp')) $('hmMicHelp').hidden=!$('hmMicHelp').hidden; };
  $('hmRec').onclick=start; $('hmStop').onclick=stop;
  $('hmRedo').onclick=()=>{ stopPreview(); start(); };
  $('hmClose').onclick=()=>{ stopTest(); stopRefTone(); if(state==='count'||state==='rec'){ release(); state='idle'; $('hmStop').hidden=true; $('hmRec').hidden=false; } stopPreview(); $('humDlg').hidden=true; };
  $('hmSnap').onchange=refresh; $('hmOct').onchange=refresh; $('hmGrid').onchange=refresh;
  if($('hmResKey')) $('hmResKey').onchange=refresh;
  $('hmScoop').onchange=()=>{ if(rec && rec.tr) analyse(); };
  try{ const v=localStorage.getItem('os.humClean'); if(v!=null) $('hmClean').value=v; }catch(e){}
  $('hmClean').onchange=()=>{ try{ localStorage.setItem('os.humClean',$('hmClean').value); }catch(e){} refresh(); };
  $('hmMicTest').onclick=micTest; $('hmMic').onchange=()=>{ try{ localStorage.setItem('os.mic',$('hmMic').value); }catch(e){} if(test){ stopTest(); micTest(); } };
  if($('hmInputMode')){
    try{ const im=localStorage.getItem('os.hmInputMode.v89'); if(im==='vocal'||im==='piano') $('hmInputMode').value=im; }catch(e){}
    $('hmInputMode').onchange=()=>{
      try{ localStorage.setItem('os.hmInputMode.v89',$('hmInputMode').value); }catch(e){}
      if(test){ stopTest(); micTest(); }
      else if(rec && rec.x){ rec.tr=null; analyse(); }
    };
  }
  if($('hmMicGain') && window.MicHelper){
    const syncHmGain=g=>{ const sel=$('hmMicGain'); if(!sel) return; const sv=String(g); if([...sel.options].some(o=>o.value===sv)) sel.value=sv; };
    syncHmGain(MicHelper.getPreampGain());
    MicHelper.onPreampChange(syncHmGain);
    $('hmMicGain').onchange=()=>{ MicHelper.setPreampGain(+$('hmMicGain').value); };
  }
  $('hmPhones').checked=(()=>{ try{ return localStorage.getItem('os.phones')==='1'; }catch(e){ return false; } })();
  $('hmPhones').onchange=()=>{ try{ localStorage.setItem('os.phones',$('hmPhones').checked?'1':'0'); }catch(e){} };
  $('hmPlay').onclick=preview; $('hmPlayRec').onclick=playRec; $('hmUse').onclick=use;
  // 加入而家份譜：唔取代成份譜，只係寫入揀咗嗰行（例如大提琴）由第幾小節開始
  $('hmIns').onclick=()=>{ if(!result || !result.notes.length || !S.arr) return; stopPreview(); const v=$('hmInsV').value, bar=Math.max(1,+$('hmInsBar').value||1)-1, a=S.arr, bs=a.barSteps, st0=bar*bs;
    const pt=/^P\d+$/.test(v)?a.parts[+v.slice(1)]:null, I=pt?INSTR.find(x=>x.id===pt.inst):null;
    const center=v==='RH'?71:v==='LH'?50:(I?I.mid:(pt&&pt.clef==='bass'?50:67));
    const ps=result.notes.map(n=>n.pitch).sort((x,y)=>x-y), med=ps[ps.length>>1], sh=pt&&pt.drum?0:12*Math.round((center-med)/12);
    const ns=result.notes.map(n=>{ const s0=st0+Math.round(n.qs*4); return {id:Core.nextId(), pitch:Math.max(21,Math.min(108,n.pitch+sh)), s:s0, e:Math.max(s0+1, st0+Math.round(n.qe*4)), vel:n.velocity||80}; });
    Ed.snap(); const L=Ed.voiceNotes(v), s0=Math.min(...ns.map(n=>n.s)), s1=Math.max(...ns.map(n=>n.e));
    for(let i=L.length-1;i>=0;i--){ const n=L[i]; if(n.s>=s0 && n.s<s1) L.splice(i,1); else if(n.s<s0 && n.e>s0) n.e=s0; }
    L.push(...ns); a.minBars=Math.max(a.totalBars, Math.ceil(s1/bs)); Ed.changed();
    $('humDlg').hidden=true; state='idle'; $('tstat').textContent=`加咗 ${ns.length} 粒音入「${Ed.vLabel(v)}」第 ${bar+1} 小節開始（唔啱可以 Ctrl+Z / 編輯譜「↶ 復原」）`;
    if(!S.editing) Ed.start(); };
  $('hmFile').onchange=e=>{ if(e.target.files[0]) upload(e.target.files[0]); e.target.value=''; };
  ['hmMeter','hmBpm'].forEach(id=>$(id).addEventListener('change',()=>{ readSettings(); beatDots(); }));
  window.addEventListener('resize',()=>{ if(!$('humDlg').hidden){ sizeCv(); draw(); } });
  function arrPreset(){ if(!rec || !rec.backing || source!=='mic') return undefined; const b=rec.backing;
    return {style:b.style, prog:b.pv==='custom'?'custom':b.pv, progText:b.text, intro:0}; }
  return {start, stop, upload, arrPreset, get result(){ return result; }, get rec(){ return rec; }, get state(){ return state; }, refresh};
})();

/* ==CREC START== */
/* 和弦分析（似 Chord AI）：歌曲音頻 → 常數 Q 頻譜（CQT，同 librosa 一樣嘅定義）→ BTC 模型（Bi-directional Transformer
   for Chord recognition，Park et al. ISMIR 2019，MIT）→ 每 0.093 秒一個和弦 → 平滑 → 和弦時間表。純運算部份可以喺 Node 測試。 */
const ChordRec=(()=>{
  const SR=22050, HOP=2048, NB=144, BPO=24, FMIN=32.70319566257483, CHUNK=SR*10, T=108, N=32768;
  const MEAN=-2.2279878897355596, STD=1.7191329394436938;
  const ROOTS=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const QUAL=['min','maj','dim','aug','min6','maj6','min7','minmaj7','maj7','7','dim7','hdim7','sus2','sus4'];
  const SUF={min:'m',maj:'',dim:'dim',aug:'aug',min6:'m6',maj6:'6',min7:'m7',minmaj7:'mmaj7',maj7:'maj7','7':'7',dim7:'dim7',hdim7:'m7b5',sus2:'sus2',sus4:'sus4'};
  // 0..167：root*14 + 品質；168 = X（認唔到）；169 = N（冇和弦）
  const label=i=>i===169?null:i===168?{x:true}:{root:Math.floor(i/14), suf:SUF[QUAL[i%14]], q:QUAL[i%14]};
  /* ---- FFT（radix-2，原地）---- */
  let tw=null, rev=null;
  function prepFFT(){ if(tw) return; tw={re:new Float64Array(N/2), im:new Float64Array(N/2)}; for(let i=0;i<N/2;i++){ tw.re[i]=Math.cos(-2*Math.PI*i/N); tw.im[i]=Math.sin(-2*Math.PI*i/N); }
    rev=new Uint32Array(N); const bits=Math.log2(N); for(let i=0;i<N;i++){ let r=0, x=i; for(let b=0;b<bits;b++){ r=(r<<1)|(x&1); x>>=1; } rev[i]=r; } }
  function fft(re, im){ for(let i=0;i<N;i++){ const j=rev[i]; if(j>i){ let t=re[i]; re[i]=re[j]; re[j]=t; t=im[i]; im[i]=im[j]; im[j]=t; } }
    for(let size=2; size<=N; size<<=1){ const half=size>>1, step=N/size;
      for(let i=0;i<N;i+=size) for(let j=0,k=0;j<half;j++,k+=step){ const a=i+j, b=a+half, wr=tw.re[k], wi=tw.im[k];
        const tr=re[b]*wr-im[b]*wi, ti=re[b]*wi+im[b]*wr; re[b]=re[a]-tr; im[b]=im[a]-ti; re[a]+=tr; im[a]+=ti; } } }
  /* ---- CQT 濾波器（頻域、稀疏）---- */
  let kern=null;
  function prepKernels(){ if(kern) return; prepFFT(); kern=[];
    const r=Math.pow(2,1/BPO), alpha=(r*r-1)/(r*r+1), Q=1/alpha;
    for(let k=0;k<NB;k++){ const f=FMIN*Math.pow(2,k/BPO), L=Q*SR/f, ilen=Math.floor(L);
      const re=new Float64Array(N), im=new Float64Array(N); let wsum=0;
      for(let n=-Math.floor(ilen/2); n<ilen-Math.floor(ilen/2); n++){ const w=0.5-0.5*Math.cos(2*Math.PI*(n+Math.floor(ilen/2))/ilen); wsum+=w;
        const ph=2*Math.PI*f*n/SR, idx=((n%N)+N)%N; re[idx]=w*Math.cos(ph); im[idx]=w*Math.sin(ph); }
      fft(re,im);
      // 只留大過最大值 1% 嘅係數（同 librosa sparsity 差唔多）
      let mx=0; for(let j=0;j<N;j++){ const m=re[j]*re[j]+im[j]*im[j]; if(m>mx) mx=m; }
      const idx=[], vr=[], vi=[]; for(let j=0;j<N;j++){ const m=re[j]*re[j]+im[j]*im[j]; if(m>mx*1e-4){ idx.push(j); vr.push(re[j]); vi.push(-im[j]); } } // conj
      kern.push({idx:Uint32Array.from(idx), re:Float64Array.from(vr), im:Float64Array.from(vi), scale:Math.sqrt(L)/wsum/N}); } }
  // y：22050 Hz 單聲道 → [frames][144] log 幅度（每 10 秒一段，同 BTC 原本做法一樣）
  async function features(y, onProgress){
    prepKernels(); const out=[]; const re=new Float64Array(N), im=new Float64Array(N);
    const nChunks=Math.ceil(y.length/CHUNK) || 1; let done=0;
    for(let c0=0;c0<y.length || c0===0;c0+=CHUNK){ const M=Math.min(CHUNK, y.length-c0), nf=1+Math.floor(M/HOP);
      for(let t=0;t<nf;t++){ const c=t*HOP; re.fill(0); im.fill(0);
        for(let u=-N/2; u<N/2; u++){ const s=c+u; if(s<0||s>=M) continue; re[(u+N)%N]=y[c0+s]; }
        fft(re,im); const row=new Float32Array(NB);
        for(let k=0;k<NB;k++){ const K=kern[k]; let sr=0, si=0; for(let q=0;q<K.idx.length;q++){ const j=K.idx[q]; sr+=re[j]*K.re[q]-im[j]*K.im[q]; si+=re[j]*K.im[q]+im[j]*K.re[q]; }
          row[k]=Math.log(Math.sqrt(sr*sr+si*si)*K.scale+1e-6); }
        out.push(row); }
      done++; if(onProgress) await onProgress(done/nChunks);
      if(c0+CHUNK>=y.length) break; }
    return out; }
  // 模型：每 108 格（10 秒）一段，輸出每格 170 個 logits
  async function run(feat, infer){ const L=[]; for(let t=0;t<feat.length;t+=T){ const x=new Float32Array(T*NB);
      for(let i=0;i<T;i++){ const r=feat[t+i]; for(let k=0;k<NB;k++) x[i*NB+k]=r?(r[k]-MEAN)/STD:0; }
      const lg=await infer(x); for(let i=0;i<T && t+i<feat.length;i++) L.push(lg.subarray(i*170,(i+1)*170)); }
    return L; }
  // 平滑：Viterbi，轉和弦要「俾錢」（sw），短過 0.3 秒嘅閃一閃唔會出現
  function smooth(logits, sw=4){ const n=logits.length, K=170; if(!n) return [];
    const lp=logits.map(l=>{ let m=-1e9; for(const v of l) if(v>m) m=v; let s=0; for(const v of l) s+=Math.exp(v-m); const ls=m+Math.log(s); return Float32Array.from(l,v=>v-ls); });
    let sc=Float64Array.from(lp[0]); const bk=[];
    for(let t=1;t<n;t++){ let bi=0; for(let k=1;k<K;k++) if(sc[k]>sc[bi]) bi=k; const best=sc[bi]-sw, nsc=new Float64Array(K), b=new Int16Array(K);
      for(let k=0;k<K;k++){ if(sc[k]>=best){ nsc[k]=sc[k]+lp[t][k]; b[k]=k; } else { nsc[k]=best+lp[t][k]; b[k]=bi; } } sc=nsc; bk.push(b); }
    let k=0; for(let i=1;i<K;i++) if(sc[i]>sc[k]) k=i; const path=new Int16Array(n); path[n-1]=k;
    for(let t=n-1;t>0;t--){ k=bk[t-1][k]; path[t-1]=k; } return Array.from(path); }
  const FPS=T/10;
  function segments(path){ const out=[]; let s=0; for(let i=1;i<=path.length;i++) if(i===path.length || path[i]!==path[s]){ out.push({t0:s/FPS, t1:i/FPS, id:path[s], ...(label(path[s])||{none:true})}); s=i; } return out; }
  // 估調：和弦根音 / 品質時間加權，對 24 個調嘅調內和弦
  function key(segs){ let best=null;
    for(let mode of ['major','minor']) for(let t=0;t<12;t++){ const sc=mode==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10]; const q=mode==='major'?['','m','m','','','m','dim']:['m','dim','','m','m','',''];
      let s=0; for(const g of segs){ if(g.none||g.x) continue; const d=g.t1-g.t0, rel=(g.root-t+12)%12, i=sc.indexOf(rel); if(i<0){ s-=0.5*d; continue; }
        const tri=g.suf.startsWith('m')&&!g.suf.startsWith('maj')?'m':g.suf.startsWith('dim')||g.suf==='m7b5'?'dim':''; s+= (tri===q[i]?1:0.3)*d*(i===0?1.3:1); }
      if(!best||s>best.s) best={tonic:t, mode, s}; }
    return best; }
  return {SR, features, run, smooth, segments, key, label, ROOTS, FPS};
})();
if(typeof module!=='undefined' && module.exports){ module.exports.ChordRec=ChordRec; }
/* ==CREC END== */

/* ===================== AI 模型下載（共用）===================== */
// 次序：① 同 index.html 同一個位置嘅 models 資料夾 ② 如果係 GitHub Pages：經 jsDelivr 由你個 repo 攞 ③ 公開備份網址
// 用 file:// 直接開 index.html 嘅話，瀏覽器唔准讀本機檔案 → ①② 會失敗，所以 1_Open_Web.bat 而家會開一個本機小伺服器
const ModelFetch=(()=>{
  const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  function ghCdn(rel){ const h=location.hostname, m=h.match(/^([^.]+)\.github\.io$/i); if(!m) return [];
    const repo=location.pathname.split('/').filter(Boolean)[0]; const user=m[1];
    return repo?[`https://cdn.jsdelivr.net/gh/${user}/${repo}@main/${rel}`,`https://raw.githubusercontent.com/${user}/${repo}/main/${rel}`]:[`https://cdn.jsdelivr.net/gh/${user}/${user}.github.io@main/${rel}`]; }
  async function get(rel, extra, label, onMsg){
    const urls=(location.protocol==='file:'?[]:[rel]).concat(ghCdn(rel), extra||[]); let lastErr='';
    for(const u of urls){ try{ onMsg&&onMsg(`下載${label}…`);
        const r=await fetch(u); if(!r.ok){ lastErr=r.status+' '+u; continue; }
        const total=+r.headers.get('content-length')||0; if(!r.body || !total) return await r.arrayBuffer();
        const rd=r.body.getReader(), parts=[]; let got=0;
        for(;;){ const {done,value}=await rd.read(); if(done) break; parts.push(value); got+=value.length; onMsg&&onMsg(`下載${label}… ${Math.round(got/total*100)}%`); }
        const out=new Uint8Array(got); let o=0; for(const p of parts){ out.set(p,o); o+=p.length; } return out.buffer; }
      catch(e){ lastErr=e.message+' '+u; } }
    const why=location.protocol==='file:'?'你係直接雙擊 index.html 開（file://），瀏覽器唔准網頁讀本機檔案。請用新版 1_Open_Web.bat 開（佢會開本機小伺服器），或者用 GitHub Pages 網址，或者撳「揀模型檔」自己揀。'
      :`搵唔到 ${rel}。請確認 GitHub repo 入面有 models 資料夾同呢個檔（大細楷要一樣），上載完等 1–2 分鐘再試；或者撳「揀模型檔」自己揀。`;
    throw Object.assign(new Error(why), {noModel:true, detail:lastErr}); }
  let ortP=null;
  function ensureOrt(){ if(window.ort) return Promise.resolve(); if(!ortP) ortP=new Promise((res,rej)=>{ const el=document.createElement('script'); el.src=ORT+'ort.wasm.min.js';
      el.onload=()=>{ ort.env.wasm.wasmPaths=ORT; ort.env.wasm.numThreads=1; res(); }; el.onerror=()=>{ ortP=null; rej(new Error('載入唔到 AI 引擎（onnxruntime，要上網）')); }; document.head.appendChild(el); });
    return ortP; }
  return {get, ensureOrt, ORT};
})();

/* ===================== ChordSeqAI（MIT，Petr Ivan / Student Trainee Center）：預測下一粒和弦 ===================== */
// 模型輸入：[開始, 和弦1, 和弦2, …]（最多 255 粒）＋ 風格（20 種曲風 + 8 個年代）；輸出每個位置下一粒和弦嘅機率。
// 佢嘅 1033 個和弦 token 其實係「音高集合」（唔理低音），所以我哋用 12-bit mask 對返我哋嘅和弦。
const ChordAI=(()=>{
  const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
  const MODEL='models/chordseq-conditional-small.onnx';
  const MASKS='880840440c40a40940b408c0420c20220a20620920520d20b204a05a0860460c60960810c10210a10610110910510d10310b10890490c90290a90690990590850c50250a50950d50b508d02d0ad09d0830430230a306309308b04b0ab0808408c08608108908508d08308b08088888488c88288a88688188988588d88848448c48248a48648e48148948548d48348b488c84c8cc82c8ac89c8828428c28a28628128928528d28b288a84a8ca8aa86a89a85a8da8868468c68a68168968568d684e8818418c18218a18118918518d18318b18898498a98998858458c58258a589585588d8ad8938404204a04604904304b04084884484c84284a84684e84184984584044844444c44244a44644e44144944544d44344b440c48c44c4cc42c4ac46c49c4824424c24224a24624e24124924524d24324b247240a48a44a4ca42a4aa46a41a49a45a4da4ba4864464264a646641649645648e44e4ae4814414214a14614914514d14314b14094894494c94294a94694994594854454c54254a54654954554d54354b548d44d4cd42d4ad46d4834434234a346349345340b48b44b42b4ab46b49b427497440c20c60c10c90c50c08c88c48cc8c28ca8c68c18c58c84c44cc4c24ca4c94c54cd4c8cc4cc82c42c22ca2c62c12c92c52c8ac4ac2acaaceacdac46c56c91c89c49c95c202102902502d02302882482c82182582042842442c42242a42642142942542d42342b427420c28c24c22c2ac2022422c22222a22622122922522d22322b227220a28a24a2ca22a2aa26a21a29a25a2062862462c62262a62662162962562362b624e2812412c12212a12612112912512d12312b12712092892492c92292a92692e92192992592392b92052852452c52252a52652152952552d52352b520d28d24d22d2ad26d25d2432232a321329325323320b28b24b22b2ab247227257240a20a10a90a50ad0a30ab0a88a48ac8a28aa8a68a18a98a58ad8a04a84a44ac4a24aa4a64ae4a14a94a54ad4a34ab4a8ca4ca2caaca42ac2a22aa2a62a12a92a52ad2a32ab2a8aa4aacaa2aa6aa1aa9aa5aadaa86a46a26aa6a66a16a96a56ad6a36ab6acea41a21aa1a11a91a51ad1a31a89a49a29aa9a99a05a85a45a25aa5a15a95a55ad5a35ab5a8da4dacdaada13ab3a4ba206106906306086886486286a86046846446c46246a46646146946546d46346b460c68c62c6426226a26626126926526d268a64a62a6aa66a6466266a66d66816416216a16116916516316096896496296a96856456c56256a56156956556d56b567568d6ad66d6236a36936b362b6ab648e84e44e24eace92e4ae101081881481281681181841441241a416410c18c12c1021821421221a216211219215213210a18a14a12a1aa16a11a15a13a1061461261161561011811211a11611111911511311b11091891491c91291a91691191991591391051851451251a51651151951551351b510d18d14d12d1ad1031831431231a316311315313310b18b14b12b11b15b1271409209609109909509d09309089889489c89289a89689189989589389049849449c49249a49649149949549349b497490c94c92c91c95c9029429229a296291299295293290a98a94a92a9aa96a91a99a95a90694692691695693692e9219119919519099899499299a99199059459259159559d59b592391392b9205a05105905085885485285a85685185585845445245a456451459455453450c58c54c52c56c5025825425225a25625125925525d253257250a58a54a52a5aa56a51a55a5465265165565215a15615115915515315b15095895495c95295a95695195595855455255a55655155955355b550d54d52d5ad56d59d5435235a351355353350b54b52b5ab56b51b59b55b567520d10d50d08d88d48d28da8d68d18d44d24da4d14d54d4cdacd02d42d22d12d52d0ad8ad4ad2adaad6ad1ad5ad46d26d66d56d09d59d25d1030834831830434432431435430234232236231239235233230a34a32a36a31a35a3063463163213a13113913513313093893493293693453253153553353233133533ab36b340b20b10b50b08b48b28b18b04b44b24ba4b14b54b42b22b62b12b92b52b0ab4ab2ab6ab5ab3ab46b56b36b11b51b49b59b15b55b247427227127567497257';
  const GENRES=['Rock','Folk','Pop','Soundtrack','R&B, Funk & Soul','Country','Jazz','Experimental','Religious Music','Reggae & Ska','Hip Hop','Electronic','Comedy','Metal','Blues','World Music','Disco','Classical','New Age','Darkwave'];
  const DECADES=[1950,1960,1970,1980,1990,2000,2010,2020];
  const mod=(a,n)=>((a%n)+n)%n;
  let sess=null, loading=null, byMask=null, tokChord=null;
  function masks(){ if(!byMask){ byMask=new Map(); for(let t=0;t<1033;t++) byMask.set(parseInt(MASKS.substr(t*3,3),16),t); } return byMask; }
  // 我哋嘅和弦 → token：先試七和弦（唔計 9/11/13，等 AI judge 和弦「功能」，色彩留返畀引擎），唔得就三和弦
  function token(root,suf,bass){ const I=Arranger.Q[suf]||Arranger.Q[''];
    const tries=[I.filter(i=>i<12), I.filter(i=>i<12&&i!==9), I.filter(i=>[0,3,4,5,6,7,8].includes(i)), [0,7]];
    for(const set of tries){ let m=0; for(const i of set) m|=1<<mod(root+i,12); const m2=m|(1<<mod(bass,12));
      if(masks().has(m2)) return masks().get(m2); if(masks().has(m)) return masks().get(m); }
    return -1; }
  function chordOf(t){
    if(!tokChord){ tokChord=new Map(); const order=Object.keys(Arranger.Q).sort((a,b)=>(Harm.CPX[a]??1)-(Harm.CPX[b]??1));
      for(const suf of order) for(let r=0;r<12;r++){ let m=0; for(const i of Arranger.Q[suf]) m|=1<<mod(r+i,12); const k=masks().get(m); if(k!=null && !tokChord.has(k)) tokChord.set(k,{root:r,suf}); } }
    return tokChord.get(t); }
  // preset：口味名（例如 'jay'）或者 {genre:'Religious Music', decade:1990}
  function style(preset){ const P=typeof preset==='object'&&preset ? {style:{[preset.genre]:1}, decade:{[preset.decade]:1}} : (Harm.PRESETS[preset]||Harm.PRESETS.jay), g=P.style||{Pop:1}, d=P.decade||{2010:1};
    const sg=Object.values(g).reduce((a,b)=>a+b,0)||1, sd=Object.values(d).reduce((a,b)=>a+b,0)||1;
    return GENRES.map(n=>(g[n]||0)/sg).concat(DECADES.map(n=>(d[n]||0)/sd)); }
  function loadScript(src){ return new Promise((res,rej)=>{ const el=document.createElement('script'); el.src=src; el.onload=res; el.onerror=()=>rej(new Error('載入唔到 AI 引擎（要上網）')); document.head.appendChild(el); }); }
  async function load(onMsg, file){
    if(sess) return sess;
    if(!loading) loading=(async()=>{
      onMsg&&onMsg('載入 AI 引擎…');
      await ModelFetch.ensureOrt();
      // 自己個 repo 冇模型檔都唔緊要：會用原作者 GitHub 上面嘅公開檔（MIT，固定版本）
      const buf=file ? await file.arrayBuffer() : await ModelFetch.get(MODEL, ['https://cdn.jsdelivr.net/gh/petrivan/chord-seq-ai-app@3a9776e8b6318ab1b2d44b6c1c8db48b5ebc1806/public/models/conditional_small.onnx'], ' ChordSeqAI 模型（4.8 MB，第一次先要）', onMsg);
      onMsg&&onMsg('啟動 AI…');
      sess=await ort.InferenceSession.create(new Uint8Array(buf), {executionProviders:['wasm']});
      onMsg&&onMsg(''); return sess; })();
    try{ return await loading; } catch(e){ loading=null; throw e; }
  }
  let queue=Promise.resolve();
  function logits(toks, sty){ // 一次只行一個（ORT session 唔可以同時 run）
    const job=queue.then(async()=>{ const d=new BigInt64Array(256); d[0]=1033n; toks.slice(0,254).forEach((t,i)=>{ d[i+1]=BigInt(t); });
      const out=await sess.run({'input.1':new ort.Tensor('int64',d,[1,256]), 'onnx::Gemm_1':new ort.Tensor('float32',Float32Array.from(sty),[1,28])});
      return Object.values(out)[0].data; });
    queue=job.catch(()=>{}); return job; }
  function logSoftmax(data, pos, exclude){ const V=1035, off=pos*V; let mx=-1e30;
    for(let k=0;k<1033;k++) if(k!==exclude && data[off+k]>mx) mx=data[off+k];
    let s=0; for(let k=0;k<1033;k++) if(k!==exclude) s+=Math.exp(data[off+k]-mx);
    const ls=Math.log(s); return k=>k===exclude?-Infinity:data[off+k]-mx-ls; }
  function tokens(events){ const t=[]; for(const e of events){ const k=token(e.root,e.suf,e.bass); if(k>=0 && t[t.length-1]!==k) t.push(k); } return t; }
  async function score(events, preset){ const toks=tokens(events); if(!toks.length) return {sum:0, avg:0, n:0};
    const data=await logits(toks, style(preset)); let sum=0;
    toks.forEach((t,i)=>{ sum+=logSoftmax(data,i,i?toks[i-1]:-1)(t); });
    return {sum, avg:sum/toks.length, n:toks.length}; }
  async function next(prev, preset){ const toks=tokens(prev); const data=await logits(toks, style(preset)); const pos=toks.length;
    const f=logSoftmax(data,pos,pos?toks[pos-1]:-1); const p=new Float32Array(1033); for(let k=0;k<1033;k++) p[k]=Math.exp(f(k)); return p; }
  return {load, score, next, token, chordOf, tokens, GENRES, DECADES, get ready(){ return !!sess; }};
})();

/* ===================== 🎼 自動編曲 ===================== */
const ArrUI=(()=>{
  const INST_UI=[['strings','弦樂墊底'],['bass','低音結他'],['drums','鼓'],['guitar','木結他'],['epiano','電鋼琴'],['koto','古箏'],['flute','笛子'],['erhu','二胡']];
  const PCF={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1};
  let mel=null, style='jay', seed=7;
  const keyObj=(tonic,mode)=>{ const f=mode==='minor'?PCF[(tonic+3)%12]:PCF[tonic]; const k={tonic, mode, fifths:f}; k.name=Core.keyName(k); return k; };
  const tonicOf=k=>{ const maj=((k.fifths*7)%12+12)%12; return k.mode==='minor'?(maj+9)%12:maj; };
  // 旋律：之前編過就用返原本嗰條；有「旋律」track（例如哼歌）就用佢；否則用右手最高音
  function currentMelody(){
    if(S.arrMelody) return S.arrMelody;
    if(!S.arr) return null;
    const lin=!!S.an.linear, toQ=(n,end)=>{ const v=end?n.qe:n.qs; return lin && v!=null ? v : Math.round(S.an.qOf(end?n.end:n.start)*4)/4; };
    let notes;
    let src=(S.tracks||[]).find(t=>t.isMelody || /^Vocals \(melody\)$/.test(t.name));
    if(!src && !(S.raw||[]).length && (S.tracks||[]).length){ // 冇鋼琴譜（例如合唱譜每部一行）→ 用最高音嗰個聲部做旋律
      const med=t=>{ const p=t.notes.map(n=>n.pitch).sort((a,b)=>a-b); return p[p.length>>1]||0; };
      src=(S.tracks||[]).filter(t=>!t.drum && t.notes.length).sort((a,b)=>med(b)-med(a))[0]; }
    if(src) notes=src.notes.map(n=>({pitch:n.pitch, qs:Math.max(0,toQ(n,false)), qe:Math.max(toQ(n,true), toQ(n,false)+0.25)}));
    else { let a=(S.scratch||S.dirty||!S.raw)?S.arr:Core.arrange(S.raw,S.an,5,{split:S.opts.split,key:S.opts.key,minQ:0}); if(!a.rh.length && !a.lh.length) a=S.arr; const by=new Map();   // 鋼琴冇音（例如只有一條「Voice」）→ 用其他樂器嘅旋律
      for(const n of melodyNotes(a)){ const c=by.get(n.s); if(!c||n.pitch>c.pitch) by.set(n.s,n); }
      const xs=[...by.values()].sort((x,y)=>x.s-y.s); notes=xs.map((n,i)=>({pitch:n.pitch, qs:n.s/4, qe:Math.min(n.e, xs[i+1]?xs[i+1].s:n.e)/4})); }
    notes=notes.filter(n=>n.qe>n.qs).sort((a,b)=>a.qs-b.qs);
    for(let i=0;i<notes.length-1;i++) if(notes[i].qe>notes[i+1].qs) notes[i].qe=Math.max(notes[i].qs+0.125, notes[i+1].qs);
    notes=notes.filter((n,i)=>!(i && Math.abs(n.qs-notes[i-1].qs)<1e-6));
    const k=S.arr.key; const key=keyObj(k.tonic!=null?k.tonic:tonicOf(k), k.mode);
    return {notes, bpm:S.arr.bpm, B:S.arr.B, meter:S.arr.meter||null, key, linear:lin, audio:S.audioFile, title:S.title};
  }
  function fillUI(){
    const st=Arranger.STYLES;
    $('arrStyles').innerHTML=Object.entries(st).map(([id,s])=>`<label class="${id.startsWith('jay')?'jay':''}"><input type="radio" name="arrStyle" value="${id}" ${id===style?'checked':''}><b>${s.name}</b>${s.desc}</label>`).join('');
    $('arrStyles').querySelectorAll('input').forEach(r=>r.onchange=()=>{ style=r.value; styleDefaults(); });
    const ks=$('arrKey'); ks.innerHTML='';
    for(const mode of ['major','minor']) for(let t=0;t<12;t++){ const k=keyObj(t,mode); ks.innerHTML+=`<option value="${t}:${mode}">${k.name.replace(/m$/,'')} ${mode==='minor'?'小調':'大調'}</option>`; }
    $('arrTrans').innerHTML=[-6,-5,-4,-3,-2,-1,0,1,2,3,4,5,6].map(t=>`<option value="${t}" ${t===0?'selected':''}>${t===0?'原調':(t>0?'升 ':'降 ')+Math.abs(t)+' 個半音'}</option>`).join('');
    $('arrInst').innerHTML=INST_UI.map(([id,zh])=>`<label><input type="checkbox" data-inst="${id}"> ${zh}</label>`).join('');
    $('arrProg').innerHTML='<option value="hq">🎹 高階配和弦（跟旋律、可以逐粒改）</option><option value="">自動（簡單版，跟旋律）</option>'+Object.entries(Arranger.PROGS).map(([id,p])=>`<option value="${id}">${p.name}</option>`).join('')+'<option value="custom">自己輸入…</option>';
    $('arrProg').onchange=()=>{ $('arrProgTextL').hidden=$('arrProg').value!=='custom'; hqShow(); };
  }
  function styleDefaults(){
    const s=Arranger.STYLES[style];
    document.querySelectorAll('[data-inst]').forEach(cb=>cb.checked=!!(s.inst||{})[cb.dataset.inst]);
    $('arrIntro').value='0'; $('arrOutro').checked=false; // 前奏 / 尾奏：你自己揀先加，唔會無啦啦加
    if(s.meter===3) $('arrMeter').value='3'; else if($('arrMeter').value==='3' && mel && mel.B!==3) $('arrMeter').value='';
    if($('hqPreset').options.length){ $('hqPreset').value=STYLE_PRESET[style]||'jay'; hqPresetFill(); }
  }
  function open(pre){
    if(!S.arr){ alert('先上載歌曲、匯入樂譜、哼一段旋律或者撳「示範」。'); return; }
    mel=currentMelody(); if(!mel || mel.notes.length<3){ alert('搵唔到旋律（最少要有幾粒音）。'); return; }
    if(!$('arrStyles').children.length) fillUI();
    $('arrKey').value=mel.key.tonic+':'+mel.key.mode; $('arrBpm').value=Math.round(mel.bpm); $('arrMeter').value='';
    styleDefaults(); $('arrProg').value='hq'; $('arrProgTextL').hidden=true;
    if(HQ.melRef!==mel.notes){ HQ.res=null; HQ.vers=null; HQ.melRef=mel.notes; $('hqRe').hidden=true; $('hqMsg').textContent=''; } hqRender(); 
    if(pre){ if(pre.style) ArrUI.setStyle(pre.style); if(pre.prog!=null){ $('arrProg').value=pre.prog; if(pre.progText) $('arrProgText').value=pre.progText; $('arrProgTextL').hidden=pre.prog!=='custom'; } if(pre.intro!=null) $('arrIntro').value=String(pre.intro); }
    const bars=Math.ceil(Math.max(...mel.notes.map(n=>n.qe))/mel.B);
    $('arrSrc').textContent=`旋律：${mel.notes.length} 粒音、${bars} 小節（${mel.title||'未命名'}）。揀好風格撳「生成編曲」；唔滿意可以改設定再生成，旋律唔會變。`;
    hqShow(); $('arrMsg').textContent=''; $('arrDlg').hidden=false;
  }
  function generate(){
    stopAll();
    const [t0,mode]=$('arrKey').value.split(':'); const tr=+$('arrTrans').value;
    const key=keyObj((+t0+tr+120)%12, mode);
    const B=+$('arrMeter').value || mel.B, bpm=Math.max(40,Math.min(220,+$('arrBpm').value||mel.bpm));
    const inst={}; document.querySelectorAll('[data-inst]').forEach(cb=>inst[cb.dataset.inst]=cb.checked);
    const tonicMaj=((key.fifths*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tonicMaj)%12));
    const spell={root:(pc,f)=>Core.chordRootSpell(pc,f,diat), rel:(rs,iv,pc)=>Core.spellRel(rs,((iv%12)+12)%12,pc)};
    const notes=mel.notes.map(n=>({...n, pitch:n.pitch+tr}));
    // 指定和弦進行：預設係 C 大調寫法 → 移去目標調；自己輸入嘅照寫（再加移調）
    const pv=$('arrProg').value; let progression=null, chordList=null;
    if(pv==='hq'){ // 高階配和弦：用你喺上面揀 / 改好嘅版本；設定（調、拍號、密度）變咗就重新配
      if(!HQ.res || HQ.sig!==hqInput().sig){ hqCompute(false); hqRender(); }
      chordList=HQ.vers[HQ.ver].map(e=>({q0:e.q0, q1:e.q1, bar:e.bar, root:e.root, suf:e.suf, bass:e.bass, fn:e.rn})); }
    else if(pv==='custom') progression=Arranger.parseProgression($('arrProgText').value, tr);
    else if(pv) progression=Arranger.parseProgression(Arranger.PROGS[pv].bars, ((key.fifths*7)%12+12)%12);
    if(pv && pv!=='hq' && (!progression || !progression.length)){ $('arrMsg').textContent='讀唔到你輸入嘅和弦，例如：C G/B | Am Em/G | F C/E | Dm7 G7'; return; }
    const prevSecs=(S.arr&&Array.isArray(S.arr.sections)&&S.arr.sections.length)?JSON.parse(JSON.stringify(S.arr.sections)):null;
    const res=Arranger.arrange(notes,{style, key, B, bpm, rate:$('arrRate').value, intro:+$('arrIntro').value, outro:$('arrOutro').checked, build:$('arrBuild').checked, inst, seed, spell, progression, chordList, sections:prevSecs});
    const sec=q=>q*60/bpm, mk=(n,hand)=>({pitch:n.pitch, start:sec(n.qs), end:sec(n.qe), velocity:n.vel||80, qs:n.qs, qe:n.qe, hand});
    const tracks=[{name:'Melody', zh:'旋律', program:0, role:'piano', isMelody:true, notes:res.melody.map(n=>mk(n,'r'))}];
    for(const t of res.tracks) tracks.push({name:t.name, zh:t.zh, program:t.program, drum:!!t.drum, vol:t.vol, role:t.id==='piano'?'piano':'play', notes:t.notes.map(n=>mk(n,t.id==='piano'?'l':undefined))});
    const lead=$('arrLead');
    if(lead.value) tracks.push({name:'Lead', zh:lead.options[lead.selectedIndex].text.replace(/（.*）/,''), program:+lead.value, role:'play', vol:-8, notes:res.melody.map(n=>mk({...n, vel:74}))});
    const per=[]; for(const c of res.chords){ const bar=Math.floor(c.q0/B+1e-9); (per[bar]=per[bar]||[]).push({step:Math.round((c.q0-bar*B)*4), root:c.root, suf:c.suf, kind:c.kind,
      pcs:Arranger.chordPcs(c.root,c.suf), bass:c.bass!==c.root?c.bass:null, rs:c.rs, bs:c.bs, name:c.name}); }
    const keepAudio=mel.linear && mel.audio && !tr && !res.intro && bpm===Math.round(mel.bpm) && B===mel.B;
    S.arrMelody=mel; S.chordOverride=per;
    S.fixed={bpm, key, B, meter:(B===mel.B?mel.meter:null)}; S.opts.B=B; S.opts.bpm=null; S.opts.key=null; ensureTimesig(B, S.fixed.meter); $('keysel').value='';
    S.pedal=res.pedal.map(p=>({start:sec(p.qs), end:sec(p.qe)}));
    if(!keepAudio){ S.audioFile=null; audioEl.removeAttribute('src'); }
    S.sourceLabel='自動編曲 · '+Arranger.STYLES[style].name+(pv==='hq'?' · 高階配和弦（'+HQ.res.versions[HQ.ver].zh+'）':''); S.midiUrl=null;
    if(!S.title || S.title==='未命名') { S.title='我嘅歌'; $('title').value=S.title; }
    S.level=5; refreshLevelUI(); S.dirty=false;
    loadTracks(tracks, true);
    if(prevSecs && S.arr){ const sh=res.intro||0; S.arr.sections=prevSecs.map(s=>({...s, bar0:s.bar0+sh, bar1:s.bar1+sh})); renderScore(); }
    hqStop(); hqClosePop(); $('arrDlg').hidden=true;

  }
  /* ---------- 🎹 高階配和弦（可以逐粒改）---------- */
  const HQ={res:null, vers:null, ver:0, sel:-1, inp:null, seed:11, sig:''};
  const STYLE_PRESET={terence:'terence', jay:'jay', jayrnb:'rnb', bossa:'jazz', ballad:'pop', jaycn:'cn', rock:'simple', waltz:'pop', classical:'simple'};
  const spellOf=key=>{ const tm=((key.fifths*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12));
    return {root:(pc,f,suf)=>Core.chordRootSpell(pc,f,diat,suf), rel:(rs,iv,pc)=>Core.spellRel(rs,((iv%12)+12)%12,pc)}; };
  function cName(c,key){ const sp=spellOf(key), rs=sp.root(c.root,key.fifths,c.suf), bs=c.bass!==c.root?sp.rel(rs,c.bass-c.root,c.bass):null;
    const a=x=>x.step+(x.alter===1?'#':x.alter===-1?'b':''); return a(rs)+(Arranger.SUF_DISP[c.suf]??c.suf)+(bs?'/'+a(bs):''); }
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const WHY={dia:'調內和弦：用返呢個調本身嘅和弦，加咗延伸音（add9、maj7、9…）令佢有色彩。',
    sec:'副屬和弦：借一個「屬七」和弦推去下一粒（例如 E7 → Am），有被拉住嘅感覺，周杰倫抒情歌好常用。',
    sub:'三全音代理：用相差三全音嘅屬七和弦代替原本嘅 V7，低音變成半音落去，好有爵士味。',
    pdim:'經過減七：喺兩粒和弦中間插一粒減七和弦，低音半音上行，好戲劇化。',
    bor:'借用和弦：借同名小調（或者其他調式）嘅和弦，例如大調入面用 IVm、♭VI、♭VII，帶少少憂鬱。',
    lc:'半音下行低音（line cliché）：和弦差唔多唔變，但低音一格一格咁行落去（例如 C → C/B → C/B♭ → F/A）。',
    inv:'轉位：唔用根音做低音，令低音線行級進，聽落順好多。',
    ped:'持續低音：低音停喺屬音（例如 F/G、Dm7/G），係 V 嘅「軟身」版本。', tped:'主音持續低音：上面和弦轉，低音停喺主音。',
    sus:'掛四 → 解決：先唔放三度（sus4），之後先解決返，製造期待感。', iiV:'ii–V 插入：喺長和弦尾加一個 ii–V 推去下一粒。', orn:'經過和弦。'};
  const DEVCOL=[['dia','#9aa5b1','調內'],['sec','#f08c00','副屬 / ii–V'],['sub','#9c36b5','三全音代理'],['pdim','#e03131','減七'],['bor','#1c7ed6','借用'],['lc','#2f9e44','轉位 / 下行低音'],['ped','#0c8599','持續低音'],['sus','#e6b800','掛四']];
  function hqInput(){
    const [t0,mode]=$('arrKey').value.split(':'); const tr=+$('arrTrans').value; const key=keyObj((+t0+tr+120)%12, mode);
    const B=+$('arrMeter').value || mel.B, rate=$('arrRate').value;
    return {key, B, rate, tr, notes:mel.notes.map(n=>({...n, pitch:n.pitch+tr})), sig:[key.tonic,key.mode,B,rate,tr,mel.notes.length,mel.notes[0]&&mel.notes[0].qs].join('|')}; }
  function hqOpts(){ return {preset:$('hqPreset').value, P:{cpx:+$('hqCpx').value/100, chroma:+$('hqChroma').value/100, orn:+$('hqOrn').value/100, bassLine:+$('hqBass').value/100, variety:+$('hqVar').value/100}}; }
  function hqVals(){ for(const id of ['hqCpx','hqChroma','hqOrn','hqBass','hqVar']) $(id+'V').textContent=$(id).value; }
  function hqPresetFill(){ const P=Harm.PRESETS[$('hqPreset').value]||Harm.PRESETS.jay;
    $('hqCpx').value=Math.round(P.cpx*100); $('hqChroma').value=Math.round(P.chroma*100); $('hqOrn').value=Math.round(P.orn*100); $('hqBass').value=Math.round(P.bassLine*100); $('hqVar').value=Math.round(P.variety*100); hqVals(); }
  function hqShow(){ $('hqBox').hidden=$('arrProg').value!=='hq'; if($('hqBox').hidden) hqClosePop(); }
  // 用引擎配和弦（同步，好快）；locks = 用家鎖住嘅和弦
  function hqCompute(keepLocks){
    const inp=hqInput(), o=hqOpts();
    const locks=keepLocks && HQ.vers ? HQ.vers[HQ.ver].filter(e=>e.locked).map(e=>({q0:e.q0,q1:e.q1,bar:e.bar,st:e.st})) : [];
    const res=Harm.harmonize(inp.notes, {key:inp.key, B:inp.B, rate:inp.rate, preset:o.preset, P:o.P, seed:HQ.seed, locks});
    HQ.res=res; HQ.inp=inp; HQ.sig=inp.sig; HQ.locks=locks; HQ.opts=o; if(!keepLocks) HQ.ver=0; HQ.sel=-1;
    HQ.vers=res.versions.map(v=>v.events.map(e=>({...e})));
    return res;
  }
  async function hqRun(keepLocks){
    hqStop(); hqClosePop();
    $('hqMsg').textContent='配緊…'; await new Promise(r=>setTimeout(r,20));
    const t=performance.now(); hqCompute(keepLocks);
    $('hqMsg').textContent=`配好（${Math.round(performance.now()-t)} 毫秒）。撳和弦可以改。`;
    $('hqRe').hidden=false; hqRender();
    if($('hqAI').checked){ try{ await ChordAI.load(m=>{ if(m) $('hqMsg').textContent=m; }); await hqAI(); }
      catch(e){ $('hqMsg').textContent='AI 用唔到：'+e.message; if(e.noModel) $('hqAIFileL').hidden=false; } }
  }
  // AI：幫每個版本打「順耳度」，再由多幾條候選路入面揀一條「引擎分數 + AI 分數」最高嘅做「AI 揀」版本
  async function hqAI(){
    const res=HQ.res, inp=HQ.inp, o=HQ.opts; $('hqMsg').textContent='AI 評分緊…';
    const cands=res.versions.map((v,i)=>({ev:HQ.vers[i], eng:v.score, i}));
    for(let k=0;k<8;k++){ const r=Harm.harmonize(inp.notes,{key:inp.key,B:inp.B,rate:inp.rate,preset:o.preset,P:o.P,seed:HQ.seed*7+500+k*13,locks:HQ.locks,versions:[{id:'ai',zh:'',d:{},noise:0.35}]});
      cands.push({ev:r.versions[0].events, eng:r.versions[0].score}); }
    for(const c of cands) c.ai=await ChordAI.score(c.ev, o.preset);
    const em=Math.max(...cands.map(c=>c.eng)); let best=null;
    for(const c of cands){ c.tot=(c.eng-em)+0.25*c.ai.sum; if(!best||c.tot>best.tot) best=c; }
    res.versions.forEach((v,i)=>v.ai=cands[i].ai);
    const ia=res.versions.findIndex(v=>v.id==='alt'||v.id==='ai');
    res.versions[ia]={id:'ai', zh:'AI 揀（最順耳）', events:best.ev, score:best.eng, ai:best.ai};
    HQ.vers[ia]=best.ev.map(e=>({...e}));
    $('hqMsg').textContent='AI 已經揀好「AI 揀」版本；撳和弦會見到 AI 建議（紫色 %）。'; hqRender();
  }
  function hqRelabel(){ const evs=HQ.vers[HQ.ver]; HQ.vers[HQ.ver]=Harm.finish(HQ.res.ctx, evs.map(e=>({q0:e.q0,q1:e.q1,bar:e.bar,st:e.st,orn:e.orn,locked:e.locked}))); }
  function hqRender(){
    if(!HQ.res){ $('hqOut').hidden=true; return; } $('hqOut').hidden=false;
    $('hqTabs').innerHTML=HQ.res.versions.map((v,i)=>`<button class="hqtab ${i===HQ.ver?'on':''}" data-v="${i}" title="${esc((v.templates||[]).length?'用咗嘅經典進行：'+[...new Set(v.templates.map(t=>t.zh))].join('、'):'')}">${esc(v.zh)}${v.ai?`<small>AI 順耳度 ${(Math.exp(v.ai.avg)*100).toFixed(0)}%</small>`:''}</button>`).join('');
    $('hqTabs').querySelectorAll('.hqtab').forEach(b=>b.onclick=()=>{ HQ.ver=+b.dataset.v; HQ.sel=-1; hqClosePop(); hqRender(); });
    const evs=HQ.vers[HQ.ver], key=HQ.inp.key; const nb=Math.max(...evs.map(e=>e.bar))+1; let h='';
    for(let b=0;b<nb;b++){ h+=`<div class="hqbar"><span class="hqbn">${b+1}</span>`;
      evs.forEach((e,i)=>{ if(e.bar!==b) return; h+=`<button class="hqc dev-${e.dev} ${e.locked?'lock':''} ${i===HQ.sel?'sel':''}" data-i="${i}" style="flex:${(e.q1-e.q0).toFixed(3)}" title="${esc(Harm.DEV[e.dev]||'')}"><b>${esc(cName(e,key))}</b><small>${esc(e.rn||'')}</small></button>`; });
      h+='</div>'; }
    $('hqGrid').innerHTML=h;
    $('hqGrid').querySelectorAll('.hqc').forEach(b=>b.onclick=()=>hqOpen(+b.dataset.i));
    $('hqLegend').innerHTML=DEVCOL.map(([k,c,zh])=>`<span><i style="background:${c}"></i>${zh}</span>`).join('');
    $('hqText').value=hqToText();
  }
  // 文字：每小節平均分；「.」= 延長上一粒
  function hqToText(){ const evs=HQ.vers[HQ.ver], key=HQ.inp.key, B=HQ.inp.B; const nb=Math.max(...evs.map(e=>e.bar))+1; const out=[];
    for(let b=0;b<nb;b++){ const es=evs.filter(e=>e.bar===b); if(!es.length){ out.push('.'); continue; }
      const ds=es.map(e=>Math.round((e.q1-e.q0)*4)); const g=ds.reduce((a,x)=>{ while(x){ [a,x]=[x,a%x]; } return a; });
      const toks=[]; es.forEach((e,i)=>{ toks.push(cName(e,key)); for(let k=1;k<ds[i]/g;k++) toks.push('.'); }); out.push(toks.join(' ')); }
    const lines=[]; for(let i=0;i<out.length;i+=4) lines.push(out.slice(i,i+4).join(' | ')); return lines.join(' |\n'); }
  function hqFromText(){
    const key=HQ.inp.key, B=HQ.inp.B, old=HQ.vers[HQ.ver]; const bars=$('hqText').value.split('|').map(x=>x.trim()).filter(x=>x.length);
    const evs=[]; let bad=[];
    bars.forEach((txt,b)=>{ const toks=txt.split(/\s+/).filter(Boolean); if(!toks.length) return; const L=B/toks.length; let last=null;
      toks.forEach((t,k)=>{ const q0=b*B+k*L, q1=q0+L;
        if(t==='.'||t==='-'||t==='%'){ if(last){ last.q1=q1; } return; }
        const c=Arranger.parseChord(t); if(!c){ bad.push(t); return; }
        const st=Harm.stateFor(HQ.res.ctx, c.root, c.suf, c.bass);
        if(last && last.st.key===st.key){ last.q1=q1; return; }
        last={q0, q1, bar:b, st}; evs.push(last); }); });
    if(bad.length){ $('hqMsg').textContent='讀唔到：'+bad.join(' ')+'（例子：Cmaj7 G/B Am7 E7b9/G# Fm6）'; return; }
    if(!evs.length) return;
    for(const e of evs){ const o=old.find(x=>Math.abs(x.q0-e.q0)<1e-6 && Math.abs(x.q1-e.q1)<1e-6); e.locked=!o || o.st.key!==e.st.key || o.locked; }
    HQ.vers[HQ.ver]=Harm.finish(HQ.res.ctx, evs); $('hqMsg').textContent='已經用咗你嘅文字（改過嘅和弦自動鎖住）。'; hqRender(); }

  /* 單粒和弦：試聽 / 換 / 鎖 / 拆 / 合併 */
  function hqClosePop(){ $('hqPop').hidden=true; }
  async function hqOpen(i){
    HQ.sel=i; hqRender(); const evs=HQ.vers[HQ.ver], e=evs[i], key=HQ.inp.key, B=HQ.inp.B;
    const alts=Harm.alternatives(HQ.res.ctx, evs, i, 16);
    let ai=null; if(ChordAI.ready){ try{ ai=await ChordAI.next(evs.slice(0,i), HQ.opts.preset); }catch(err){ console.warn(err); } }
    if(ai){ const top=[...ai.keys()].sort((a,b)=>ai[b]-ai[a]).slice(0,8); let added=0;
      for(const t of top){ const c=ChordAI.chordOf(t); if(!c || added>=4) continue; if(alts.some(x=>x.st.root===c.root && x.st.suf===c.suf)) continue;
        alts.push({st:Harm.stateFor(HQ.res.ctx,c.root,c.suf,c.root), s:null}); added++; } }
    const smax=Math.max(...alts.filter(a=>a.s!=null).map(a=>a.s)), smin=Math.min(...alts.filter(a=>a.s!=null).map(a=>a.s));
    const beat=x=>{ const b=x-e.bar*B; return Number.isInteger(b)?b+1:(b+1).toFixed(1); };
    let h=`<div style="display:flex;justify-content:space-between;align-items:start;gap:8px"><div><h4>${esc(cName(e,key))} <small style="font-size:12px;color:#6b7580">${esc(e.rn||'')}</small></h4>
      <div class="muted">第 ${e.bar+1} 小節・第 ${beat(e.q0)} 拍起・${+(e.q1-e.q0).toFixed(2)} 拍</div></div><button class="btn" id="hqPopX">✕</button></div>
      <div class="why">${esc(WHY[e.dev]||'')}</div>
      <div class="tools"><button class="btn" id="hqPv">▶ 聽呢粒</button><button class="btn" id="hqLock">${e.locked?'🔓 解鎖':'🔒 鎖住'}</button>
        <button class="btn" id="hqSplit" ${e.q1-e.q0<0.99?'disabled':''}>✂ 拆開兩粒</button><button class="btn" id="hqMerge" ${!(evs[i+1]&&evs[i+1].bar===e.bar)?'disabled':''}>⤵ 同下一粒合併</button></div>
      <div class="row" style="margin:4px 0 8px"><input id="hqType" placeholder="自己打，例如 E7b9/G#、Fm6、Dbmaj7#11" style="min-width:150px"><button class="btn" id="hqTypeGo">用</button></div>
      <div class="muted" style="margin-bottom:4px">其他選擇（按夾唔夾旋律同前後和弦排名${ai?'；紫色 = AI 覺得接上一粒嘅機會':''}）：</div>`;
    alts.forEach((a,k)=>{ const c={root:a.st.root,suf:a.st.suf,bass:a.st.bass}; const w=a.s==null?0:Math.max(6,Math.round((a.s-smin)/(smax-smin||1)*100));
      const rn=Harm.roman(key,c.root,c.suf); const dev=a.st.role==='sec'?'副屬':a.st.role==='sub'?'代理':a.st.role==='pdim'?'減七':a.st.bt==='ped'||a.st.bt==='tped'?'持續低音':a.st.cat>0?'借用 / 離調':a.st.bt!=='root'?'轉位':'調內';
      const p=ai?ai[ChordAI.token(c.root,c.suf,c.bass)]:null;
      h+=`<div class="hqalt ${a.st.key===e.st.key?'cur':''}" data-k="${k}"><button class="pv" data-pv="${k}">▶</button><div><b>${esc(cName(c,key))}</b> <small>${esc(rn)} · ${dev}</small></div>
        <div style="width:60px">${a.s==null?'<small>AI 建議</small>':`<div class="bar" style="width:${w}%"></div>`}</div><span class="ai">${p!=null&&p>=0.005?(p*100).toFixed(p<0.1?1:0)+'%':''}</span></div>`; });
    const pop=$('hqPop'); pop.innerHTML=h; pop.hidden=false;
    $('hqPopX').onclick=()=>{ hqClosePop(); HQ.sel=-1; hqRender(); };
    $('hqPv').onclick=()=>hqPlay(e.q0, e.q1, true);
    $('hqLock').onclick=()=>{ e.locked=!e.locked; hqRender(); hqOpen(i); };
    $('hqSplit').onclick=()=>{ const len=e.q1-e.q0, half=len>=2?Math.round(len/2):len/2, a={...e, q1:e.q0+half}, b={...e, q0:e.q0+half, locked:true}; evs.splice(i,1,a,b); hqRelabel(); hqRender(); hqOpen(i+1); };
    $('hqMerge').onclick=()=>{ const nx=evs[i+1]; e.q1=nx.q1; evs.splice(i+1,1); hqRelabel(); hqRender(); hqOpen(i); };
    const useState=st=>{ evs[i]={...e, root:st.root, suf:st.suf, bass:st.bass, st, locked:true}; hqRelabel(); hqRender(); hqPlay(e.q0, e.q1, true); hqOpen(i); };
    $('hqTypeGo').onclick=()=>{ const c=Arranger.parseChord($('hqType').value); if(!c){ $('hqType').value=''; $('hqType').placeholder='讀唔到，再試：例如 Am7/G'; return; } useState(Harm.stateFor(HQ.res.ctx,c.root,c.suf,c.bass)); };
    $('hqType').onkeydown=ev=>{ if(ev.key==='Enter') $('hqTypeGo').click(); };
    pop.querySelectorAll('.hqalt').forEach(row=>row.onclick=ev=>{ const a=alts[+row.dataset.k]; if(ev.target.dataset.pv!=null){ hqPlayChord(a.st, e); return; } useState(a.st); });
  }

  /* 試聽：用鋼琴彈旋律 + 和弦（自己排程，可以隨時停）*/
  const PV={timer:null, hl:null};
  function hqStop(){ if(PV.timer){ clearInterval(PV.timer); PV.timer=null; } if(sampler) sampler.releaseAll(); document.querySelectorAll('.hqc.play').forEach(x=>x.classList.remove('play')); }
  function voicing(c, top){ const out=[]; const nearest=(pc,lo,hi,ref)=>{ let best=null; for(let p=lo;p<=hi;p++) if(((p%12)+12)%12===pc && (best==null||Math.abs(p-ref)<Math.abs(best-ref))) best=p; return best; };
    out.push(nearest(c.bass,36,47,41));
    let pcs=Arranger.chordPcs(c.root,c.suf); pcs=[...new Set(pcs)]; if(pcs.length>=5) pcs=pcs.filter(pc=>pc!==(c.root+7)%12);
    const ceil=Math.max(60, Math.min(70, (top||72)-1)); let p=50;
    for(const pc of pcs){ if(pc===c.bass && pcs.length>3) continue; let x=p+1; while(((x%12)+12)%12!==pc) x++; if(x>ceil) x-=12; if(x<=out[0]) x+=12; out.push(x); p=Math.max(p, x-6); }
    return [...new Set(out)].sort((a,b)=>a-b); }
  async function hqPlay(q0, q1, withMel=true){
    hqStop(); await ensureSampler(); if(!sampler) return;
    const evs=HQ.vers[HQ.ver], bpm=Math.max(40,+$('arrBpm').value||mel.bpm), spq=60/bpm, list=[];
    for(const e of evs){ if(e.q1<=q0+1e-6 || e.q0>=q1-1e-6) continue; const a=Math.max(e.q0,q0), b=Math.min(e.q1,q1);
      const top=Math.min(...HQ.inp.notes.filter(n=>n.qe>a && n.qs<b).map(n=>n.pitch).concat([74]));
      voicing(e, top).forEach((p,k)=>list.push({t:(a-q0)*spq+(k?0.012*k:0), d:(b-a)*spq, p, v:k?0.42:0.55}));
      list.push({t:(a-q0)*spq, hl:evs.indexOf(e)}); }
    if(withMel) for(const n of HQ.inp.notes){ if(n.qe<=q0 || n.qs>=q1) continue; const a=Math.max(n.qs,q0); list.push({t:(a-q0)*spq, d:(Math.min(n.qe,q1)-a)*spq*0.95, p:n.pitch, v:0.8}); }
    list.sort((x,y)=>x.t-y.t); const t0=Tone.now()+0.12, w0=performance.now()+120; let k=0;
    const tick=()=>{ const now=(performance.now()-w0)/1000; while(k<list.length && list[k].t<now+0.35){ const x=list[k++];
        if(x.hl!=null){ setTimeout(()=>{ document.querySelectorAll('.hqc.play').forEach(y=>y.classList.remove('play')); const el=document.querySelector(`.hqc[data-i="${x.hl}"]`); if(el) el.classList.add('play'); }, Math.max(0,(x.t-now)*1000)); continue; }
        try{ sampler.triggerAttackRelease(Tone.Frequency(x.p,'midi').toNote(), Math.max(0.1,x.d), t0+x.t, x.v); }catch(err){} }
      if(k>=list.length && now>(list.length?list[list.length-1].t:0)+2) hqStop(); };
    tick(); PV.timer=setInterval(tick, 100);
  }
  async function hqPlayChord(st, e){ hqStop(); await ensureSampler(); if(!sampler) return; const bpm=Math.max(40,+$('arrBpm').value||mel.bpm), spq=60/bpm, t0=Tone.now()+0.08;
    const top=Math.min(...HQ.inp.notes.filter(n=>n.qe>e.q0 && n.qs<e.q1).map(n=>n.pitch).concat([74]));
    voicing(st, top).forEach((p,k)=>sampler.triggerAttackRelease(Tone.Frequency(p,'midi').toNote(), (e.q1-e.q0)*spq, t0+k*0.012, k?0.42:0.55));
    for(const n of HQ.inp.notes){ if(n.qe<=e.q0 || n.qs>=e.q1) continue; const a=Math.max(n.qs,e.q0); sampler.triggerAttackRelease(Tone.Frequency(n.pitch,'midi').toNote(), (Math.min(n.qe,e.q1)-a)*spq*0.95, t0+(a-e.q0)*spq, 0.8); } }
  function hqInit(){
    $('hqPreset').innerHTML=Object.entries(Harm.PRESETS).map(([id,p])=>`<option value="${id}">${p.name}</option>`).join('');
    $('hqPreset').onchange=hqPresetFill; for(const id of ['hqCpx','hqChroma','hqOrn','hqBass','hqVar']) $(id).oninput=hqVals;
    $('hqGo').onclick=()=>{ HQ.seed=HQ.res?Math.floor(Math.random()*1e6):11; hqRun(false); };
    $('hqRe').onclick=()=>{ HQ.seed=Math.floor(Math.random()*1e6); hqRun(true); };
    $('hqPlay').onclick=()=>{ if(HQ.res) hqPlay(0, Math.max(...HQ.vers[HQ.ver].map(e=>e.q1))); };
    $('hqStop').onclick=hqStop;
    $('hqTxtBtn').onclick=()=>{ $('hqTxtBox').hidden=!$('hqTxtBox').hidden; };
    $('hqTxtApply').onclick=hqFromText;
    $('hqCopy').onclick=()=>{ try{ navigator.clipboard.writeText($('hqText').value); $('hqMsg').textContent='已經複製。'; }catch(e){ $('hqText').select(); } };
    $('hqAI').onchange=async()=>{ if(!$('hqAI').checked) return; try{ await ChordAI.load(m=>{ $('hqMsg').textContent=m; }); $('hqMsg').textContent='AI 準備好。'; if(HQ.res) await hqAI(); }
      catch(e){ $('hqMsg').textContent='AI 用唔到：'+e.message; if(e.noModel) $('hqAIFileL').hidden=false; } };
    $('hqAIFile').onchange=async()=>{ const f=$('hqAIFile').files[0]; if(!f) return; try{ await ChordAI.load(m=>{ $('hqMsg').textContent=m; }, f); $('hqAI').checked=true; $('hqAIFileL').hidden=true; $('hqMsg').textContent='AI 準備好。'; if(HQ.res) await hqAI(); }catch(e){ $('hqMsg').textContent='模型載入唔到：'+e.message; } };
    hqPresetFill();
  }
  fillUI(); hqInit();
  $('btnArr').onclick=open; $('arrClose').onclick=()=>{ hqStop(); hqClosePop(); $('arrDlg').hidden=true; };
  $('arrGo').onclick=()=>{ seed=7; generate(); };
  $('arrAgain').onclick=()=>{ seed=Math.floor(Math.random()*1e9); generate(); };
  $('hmArr').onclick=()=>{ const pre=HumUI.arrPreset(); $('hmUse').click(); setTimeout(()=>open(pre),80); };
  return {open, generate, get melody(){ return mel; }, setStyle(s){ style=s; const r=document.querySelector(`[name=arrStyle][value="${s}"]`); if(r) r.checked=true; styleDefaults(); }};
})();
/* ===================== 🎹 配和弦（原譜唔郁，只加和弦名 / 伴奏） ===================== */
// 試聽用：自己排程（唔郁主播放器），可以隨時停
const Preview=(()=>{ let timer=null;
  function stop(){ if(timer){ clearInterval(timer); timer=null; } if(sampler) try{ sampler.releaseAll(); }catch(e){} }
  async function play(notes, bpm, onQ){ stop(); await ensureSampler(); if(!sampler || !notes.length) return;
    const spq=60/bpm, list=notes.slice().sort((a,b)=>a.qs-b.qs), q0=list[0].qs, t0=Tone.now()+0.15, w0=performance.now()+150; let k=0;
    const end=Math.max(...list.map(n=>n.qe))-q0;
    const tick=()=>{ const now=(performance.now()-w0)/1000;
      while(k<list.length && (list[k].qs-q0)*spq<now+0.4){ const n=list[k++];
        try{ sampler.triggerAttackRelease(Tone.Frequency(n.pitch,'midi').toNote(), Math.max(0.08,(n.qe-n.qs)*spq), t0+(n.qs-q0)*spq, Math.min(1,(n.vel||70)/127)); }catch(e){} }
      if(onQ) onQ(q0+now/spq); if(now>end*spq+0.8){ stop(); if(onQ) onQ(-1); } };
    tick(); timer=setInterval(tick,80); }
  return {play, stop}; })();

const ChordUI=(()=>{
  const PCF={0:0,7:1,2:2,9:3,4:4,11:5,6:6,1:-5,8:-4,3:-3,10:-2,5:-1};
  const mod=(a,n)=>((a%n)+n)%n;
  const keyObj=(tonic,mode)=>{ const f=mode==='minor'?PCF[(tonic+3)%12]:PCF[tonic]; const k={tonic, mode, fifths:f}; k.name=Core.keyName(k); return k; };
  const tonicOf=k=>{ const maj=((k.fifths*7)%12+12)%12; return k.mode==='minor'?(maj+9)%12:maj; };
  const spellOf=key=>{ const tm=((key.fifths*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12));
    return {root:(pc,f,suf)=>Core.chordRootSpell(pc,f,diat,suf), rel:(rs,iv,pc)=>Core.spellRel(rs,((iv%12)+12)%12,pc)}; };
  const nm=x=>x.step+(x.alter===1?'#':x.alter===-1?'b':'');
  const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const CH={pts:[], sel:null, backup:null, ctx:null};
  const GENRE_ZH={'Religious Music':'聖詩 / 宗教','Pop':'流行','Rock':'搖滾','Folk':'民謠','R&B, Funk & Soul':'R&B / Soul','Jazz':'爵士','Classical':'古典','Country':'鄉村','Blues':'藍調','Soundtrack':'電影配樂','Reggae & Ska':'雷鬼','Hip Hop':'Hip Hop','Electronic':'電子','World Music':'世界音樂','Disco':'Disco','New Age':'New Age','Metal':'金屬','Experimental':'實驗','Comedy':'喜劇','Darkwave':'Darkwave'};
  const QUAL=[['','大三（major）'],['m','小三（m）'],['7','屬七（7）'],['maj7','大七（maj7）'],['m7','小七（m7）'],['sus4','掛四（sus4）'],['7sus4','屬七掛四（7sus4）'],['sus2','掛二（sus2）'],['add9','加九（add9）'],['madd9','小三加九（madd9）'],['6','六（6）'],['m6','小六（m6）'],['9','屬九（9）'],['maj9','大九（maj9）'],['m9','小九（m9）'],['dim','減（dim）'],['dim7','減七（dim7）'],['m7b5','半減七（m7b5）'],['aug','增（aug）'],['7b9','7♭9'],['13','13'],
    ['6/9','六九（6/9）'],['m6/9','小六九（m6/9）'],['11','屬十一（11）'],['m11','小十一（m11）'],['9sus4','九掛四（9sus4）'],['mmaj7','小大七（m(maj7)）'],
    ['maj7#11','大七♯11（maj7♯11）'],['7#9','7♯9'],['7#11','7♯11'],['7b13','7♭13'],['7#5','增七（7♯5）'],['13b9','13♭9']];
  // 推介 / AI 出到嘅和弦種類，自己揀嗰度一定要揀得返
  const qOpts=sel=>{ const have=new Set(QUAL.map(x=>x[0])); return QUAL.concat(sel!=null && !have.has(sel)?[[sel,sel]]:[]).map(([s,z])=>`<option value="${esc(s)}">${esc(z)}</option>`).join(''); };

  /* ---- 而家份譜：旋律、調、拍號 ---- */
  function info(){
    if(!S.arr) return null;
    const lin=!!S.an.linear, toQ=(n,end)=>{ const v=end?n.qe:n.qs; return lin && v!=null ? v : Math.round(S.an.qOf(end?n.end:n.start)*8)/8; };
    let notes;
    const mt=(S.tracks||[]).find(t=>t.isMelody && !t.isAcc && t.role!=='off');
    if(mt) notes=mt.notes.map(n=>({pitch:n.pitch, qs:Math.max(0,toQ(n,false)), qe:toQ(n,true)}));
    else { let a=(S.scratch||S.dirty||!S.raw)?S.arr:Core.arrange(S.raw,S.an,5,{split:S.opts.split,key:S.opts.key,minQ:0}); if(!a.rh.length && !a.lh.length) a=S.arr; const by=new Map();   // 鋼琴冇音（例如只有一條「Voice」）→ 用其他樂器嘅旋律
      for(const n of melodyNotes(a)){ const c=by.get(n.s); if(!c||n.pitch>c.pitch) by.set(n.s,n); }
      const xs=[...by.values()].sort((x,y)=>x.s-y.s); notes=xs.map((n,i)=>({pitch:n.pitch, qs:n.s/4, qe:Math.min(n.e, xs[i+1]?xs[i+1].s:n.e)/4})); }
    notes=notes.filter(n=>n.qe>n.qs).sort((a,b)=>a.qs-b.qs);
    for(let i=0;i<notes.length-1;i++) if(notes[i].qe>notes[i+1].qs) notes[i].qe=Math.max(notes[i].qs+0.125, notes[i+1].qs);
    const k=S.arr.key, key=keyObj(k.tonic!=null?k.tonic:tonicOf(k), k.mode);
    const B=S.arr.B, m=S.arr.meter, compound=!!(m && m.beatType===8 && m.beats%3===0 && m.beats>3);
    const beatQ=compound?1.5:(m&&m.beatType===8?0.5:(m&&m.beatType===2?2:1));
    const nb=Math.max(S.arr.totalBars||0, Math.ceil(Math.max(...notes.map(n=>n.qe),B)/B-1e-9));
    const strongQ=B===4&&!compound?[0,2]:(compound&&B===6)?[0,3]:[0];
    return {notes, key, B, beatQ, beats:Math.max(1,Math.round(B/beatQ)), nb, strongQ, compound, bpm:S.arr.bpm, meterTxt:m?m.beats+'/'+m.beatType:B+'/4'};
  }
  let I=null;
  function slotQ(){ const r=$('chRate').value; return r==='beat'?I.beatQ:r==='half'?(I.B%2===0&&!I.compound?I.B/2:(I.compound?I.B/2:I.B)):I.B; }
  function curKey(){ const [t,m]=$('chKey').value.split(':'); return keyObj(+t,m); }
  // 譜入面有轉調（例如 D → E♭）而你冇自己改「調」→ 每段用返嗰段嘅調
  function segs(){ const k0=curKey(), out=[{q0:0, key:k0}];
    if(I && $('chKey').value===I.key.tonic+':'+I.key.mode){
      for(const b of Object.keys(S.keyCh||{}).map(Number).sort((x,y)=>x-y)){ if(b<=0 || b>=I.nb) continue; const kc=S.keyCh[b], m=kc.mode||k0.mode;
        const maj=((kc.fifths*7)%12+12)%12, k=keyObj(m==='minor'?(maj+9)%12:maj, m); if(k.tonic===out[out.length-1].key.tonic && k.mode===out[out.length-1].key.mode) continue; out.push({q0:b*I.B, key:k}); } }
    out.forEach((g,i)=>g.q1=i+1<out.length?out[i+1].q0:endQ()); return out; }
  function keyAt(q){ let k=curKey(); for(const g of segs()) if(q>=g.q0-1e-6) k=g.key; return k; }
  function prep(q){ const key=q==null?curKey():keyAt(q); CH.key=key;
    CH.ctx=Harm.prepare(I.notes,{key, B:I.B, preset:$('chPreset').value, slotQ:slotQ(), strict:$('chStrict').checked, strongQ:I.strongQ, compound:I.compound}); return CH.ctx; }
  const endQ=()=>I.nb*I.B;
  // 和弦轉換點 → 事件
  function events(pts=CH.pts){ const p=pts.slice().sort((a,b)=>a.q-b.q), E=endQ();
    return p.map((c,i)=>({q0:c.q, q1:i+1<p.length?p[i+1].q:E, bar:Math.floor(c.q/I.B+1e-9), root:c.root, suf:c.suf, bass:c.bass, src:c.src, tmp:c.tmp, st:Harm.stateFor(CH.ctx,c.root,c.suf,c.bass)})).filter(e=>e.q1>e.q0+1e-6); }
  function cName(c, key=(c.q0!=null?keyAt(c.q0):CH.key)){ const sp=spellOf(key), rs=sp.root(c.root,key.fifths,c.suf), bs=c.bass!==c.root?sp.rel(rs,c.bass-c.root,c.bass):null;
    return nm(rs)+(Arranger.SUF_DISP[c.suf]??c.suf)+(bs?'/'+nm(bs):''); }
  const NOTE_S=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'], NOTE_F=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const noteName=p=>(CH.key.fifths<0?NOTE_F:NOTE_S)[mod(p,12)];
  // 重拍音唔喺骨幹：用「周杰倫 / R&B / 爵士」時，9、maj7、6、11 呢啲色彩音當係故意（橙色），真係撞先係紅色
  function check(e){ const m=Harm.mustFor(CH.ctx,e), core=Harm.coreOf(e.root,e.suf), miss0=m.must.filter(pc=>!core.includes(pc));
    const P=CH.ctx&&CH.ctx.P, st=e.st||{root:e.root,suf:e.suf,bass:e.bass}; const colorOK=pc=>!!(P&&P.color) && isFinite(Harm.colorCost(pc,st,P._scale));
    return {must:m.must, miss:miss0.filter(pc=>!colorOK(pc)), col:miss0.filter(colorOK)}; }

  /* ---- 網格 ---- */
  function render(){
    const evs=events(), B=I.B, bq=I.beatQ; let h='';
    for(let b=0;b<I.nb;b++){ h+=`<div class="chbar"><div class="chbn">${b+1}</div><div class="chbeats">`;
      for(let k=0;k<I.beats;k++){ const q=b*B+k*bq, q1=q+bq;
        const strong=I.strongQ.some(sq=>Math.abs(sq-k*bq)<1e-6);
        const starts=evs.filter(e=>e.q0>=q-1e-6 && e.q0<q1-1e-6);
        const ns=I.notes.filter(n=>n.qs>=q-1e-6 && n.qs<q1-1e-6);
        const held=I.notes.find(n=>n.qs<q-1e-6 && n.qe>q+1e-6);
        const sel=CH.sel!=null && Math.abs(CH.sel-q)<1e-6;
        let chip=starts.map(e=>{ const c=check(e); return `<span class="chchip ${c.miss.length?'bad':c.col.length?'col':'ok'} src-${e.src}" title="${c.miss.length?'重拍音 '+c.miss.map(noteName).join('、')+' 唔喺呢個和弦入面':c.col.length?'重拍音 '+c.col.map(noteName).join('、')+' 係色彩音（9／maj7／6／11），故意留住嘅張力':'重拍音全部係和弦音'}">${esc(cName(e))}<small>${esc(Harm.roman(keyAt(e.q0),e.root,e.suf))}</small></span>`; }).join('');
        if(!chip){ const cur=evs.find(e=>e.q0<q-1e-6 && e.q1>q+1e-6); chip=cur?'<span class="chcont">–</span>':'<span class="chcont">＋</span>'; }
        const mel=(held&&!ns.length?`<i>(${noteName(held.pitch)})</i>`:'')+ns.map((n,i)=>`<span class="${i===0&&Math.abs(n.qs-q)<1e-6&&strong?'stg':''}">${noteName(n.pitch)}</span>`).join(' ');
        h+=`<button class="chbeat ${strong?'strong':''} ${sel?'sel':''}" data-q="${q}">${chip}<div class="chmel">${mel||'<i>休止</i>'}</div></button>`; }
      h+='</div></div>'; }
    $('chGrid').innerHTML=h; $('chGrid').style.gridTemplateColumns=`repeat(auto-fill,minmax(${Math.max(170, I.beats*78+24)}px,1fr))`;
    $('chGrid').querySelectorAll('.chbeat').forEach(b=>b.onclick=()=>openPick(+b.dataset.q));
    $('chGrid').querySelectorAll('.chbn').forEach((el,b)=>{ el.classList.add('go'); el.title=`由第 ${b+1} 小節開始試聽`; el.onclick=()=>{ $('chFrom').value=b+1; playSpan(b*I.B, endQ()); }; });
    const cks=evs.map(check), bad=cks.filter(c=>c.miss.length).length, col=cks.filter(c=>!c.miss.length&&c.col.length).length;
    $('chStat').textContent=evs.length?`${evs.length} 粒和弦${bad?`，⚠ ${bad} 粒唔夾重拍音（紅色）`:'，全部夾重拍音 ✓'}${col?`，${col} 粒用重拍色彩音（橙色）`:''}`:'未有和弦';
    if(window.BeautifyV2) BeautifyV2.onGridRender();
  }

  /* ---- 揀和弦（某一拍）---- */
  function setAt(q, c, src){ CH.pts=CH.pts.filter(p=>Math.abs(p.q-q)>1e-6); if(c) CH.pts.push({q, root:c.root, suf:c.suf, bass:c.bass??c.root, src}); }
  async function openPick(q){
    CH.sel=q; render(); prep(q); kbOpen(q);
    const evs0=events(); let e=evs0.find(x=>Math.abs(x.q0-q)<1e-6);
    // 呢一格嘅時間段：已經有和弦就用佢；冇就由呢拍開始、最多一格（唔會拖到好遠）
    const key0=CH.key;
    const evsT=e?evs0:events(CH.pts.concat([{q, root:key0.tonic, suf:'', bass:key0.tonic, tmp:true}]));
    const idx=evsT.findIndex(x=>Math.abs(x.q0-q)<1e-6); if(!e) evsT[idx].q1=Math.min(evsT[idx].q1, q+slotQ());
    const span={q0:q, q1:evsT[idx].q1, bar:Math.floor(q/I.B+1e-9)};
    const mf=Harm.mustFor(CH.ctx, span), mustTxt=mf.must.map(noteName);
    const melTxt=I.notes.filter(n=>n.qe>span.q0+1e-6 && n.qs<span.q1-1e-6).map(n=>mf.must.includes(mod(n.pitch,12))?`<b>${noteName(n.pitch)}</b>`:noteName(n.pitch)).join(' ');
    const bar=span.bar, beat=+((q-bar*I.B)/I.beatQ+1).toFixed(2);
    const P0=CH.ctx&&CH.ctx.P, okFor=(root,suf,bass,must=mf.must)=>{ const core=Harm.coreOf(root,suf), st={root,suf,bass:bass??root};
      return must.every(pc=>core.includes(pc) || (!!(P0&&P0.color) && isFinite(Harm.colorCost(pc,st,P0._scale)))); };
    const btn=(c,label,extra='')=>{ const ok=okFor(c.root,c.suf,c.bass); return `<button class="chopt ${ok?'ok':'bad'}" data-c="${c.root}|${c.suf}|${c.bass??c.root}" title="${ok?'重拍音係和弦音 ✓':'⚠ 重拍音 '+mustTxt.join('、')+' 唔喺呢個和弦'}"><b>${esc(cName({root:c.root,suf:c.suf,bass:c.bass??c.root}))}</b><small>${esc(label)}</small>${extra}</button>`; };
    // 調內和弦
    const key=CH.key, minor=key.mode==='minor';
    const DIA=minor?[[0,'m'],[2,'dim'],[3,''],[5,'m'],[7,''],[7,'7'],[8,''],[10,''],[11,'dim7']]:[[0,''],[2,'m'],[4,'m'],[5,''],[7,''],[7,'7'],[9,'m'],[11,'dim'],[2,'m7'],[5,'maj7']];
    let h=`<div style="display:flex;justify-content:space-between;gap:8px"><div><h4>第 ${bar+1} 小節・第 ${beat} 拍${I.strongQ.some(sq=>Math.abs(sq-(q-bar*I.B))<1e-6)?'（重拍）':''}</h4>
      <div class="why">旋律：${melTxt||'（休止）'}${mustTxt.length?`　<span class="muted">重拍音：<b>${mustTxt.join('、')}</b>（一定要喺和弦入面）</span>`:''}</div></div><button class="btn" id="chPopX">✕</button></div>`;
    if(e) h+=`<div class="tools">而家：<b>${esc(cName(e))}</b>　<button class="btn" id="chDel">🗑 刪除（沿用上一粒）</button></div>`;
    if(e){ const tones=Harm.coreOf(e.root,e.suf), IVN={0:'原位',3:'第一轉位（三度喺低音）',4:'第一轉位（三度喺低音）',2:'二度喺低音',5:'四度喺低音',6:'第二轉位（五度喺低音）',7:'第二轉位（五度喺低音）',8:'第二轉位（五度喺低音）',9:'六度喺低音',10:'第三轉位（七度喺低音）',11:'第三轉位（七度喺低音）'};
      h+=`<div class="chsec">轉位（同一粒和弦，換低音；低音行級進會順好多）</div><div class="chopts">`+tones.map(pc=>btn({root:e.root,suf:e.suf,bass:pc}, IVN[mod(pc-e.root,12)]||'轉位')).join('')+`</div>`;
      // 音高：某幾粒音高 / 低八度（試聽同寫入伴奏都跟）
      const pt=CH.pts.find(x=>Math.abs(x.q-q)<1e-6), vo=(pt&&pt.vo)||{}, tri=(k,cur,lab)=>`<span class="chvo"><span>${lab}</span>${[[-12,'↓8'],[0,'－'],[12,'↑8']].map(([v,t])=>`<button class="btn ${(cur||0)===v?'on':''}" data-vo="${k}" data-v="${v}">${t}</button>`).join('')}</span>`;
      const upT=Harm.coreOf(e.root,e.suf).filter(pc=>pc!==e.bass);
      h+=`<div class="chsec">音高（太低太濁就將幾粒音揀高八度；試聽同寫入伴奏都跟）</div><div class="chvos">`+tri('b',vo.b,'低音 '+noteName(e.bass))+tri('all',vo.all,'上面全部')
        +upT.map(pc=>tri('pc'+pc,(vo.pc||{})[pc],noteName(pc))).join('')+`</div>`; }
    h+=`<div class="chsec">調內和弦（${esc(key.name.replace(/m$/,' 小調').replace(/^([A-G][#b]?)$/,'$1 大調'))}）</div><div class="chopts">`+DIA.map(([r,suf])=>btn({root:mod(key.tonic+r,12),suf},Harm.roman(key,mod(key.tonic+r,12),suf))).join('')+`</div>`;
    h+=`<div class="chsec">🤖 AI 估（${esc(GENRE_ZH[$('chGenre').value]||$('chGenre').value)}・${$('chDecade').value} 年代，按你前面嘅和弦）</div><div class="chopts" id="chAIopts">${ChordAI.ready?'<span class="muted">估緊…</span>':'<button class="btn" id="chAILoad">載入 AI（約 5 MB）</button>'}</div>`;
    const alts=Harm.alternatives(CH.ctx, evsT, idx, 12);
    h+=`<div class="chsec">樂理推介（夾旋律＋接得順前後和弦）</div><div class="chopts">`+alts.filter(a=>a.s!=null).slice(0,10).map(a=>btn({root:a.st.root,suf:a.st.suf,bass:a.st.bass}, Harm.roman(key,a.st.root,a.st.suf))).join('')+`</div>`;
    // 終止式：以呢格做終點，向前放幾粒和弦
    const sq=slotQ(), CAD=minor?[['完全正格 V7 → i',[[7,'7'],[0,'m']]],['iiø7 → V7 → i',[[2,'m7b5'],[7,'7'],[0,'m']]],['iv → V7 → i',[[5,'m'],[7,'7'],[0,'m']]],['♭VI → ♭VII → i（史詩感）',[[8,''],[10,''],[0,'m']]],
        ['變格 iv → i',[[5,'m'],[0,'m']]],['畢卡第三度 V7 → I（小調收大和弦）',[[7,'7'],[0,'']]],['阻礙終止 V7 → ♭VI',[[7,'7'],[8,'']]],['半終止 iv → V（停喺 V）',[[5,'m'],[7,'']]]]
      :[['完全正格 V7 → I',[[7,'7'],[0,'']]],['ii7 → V7 → I（最常用）',[[2,'m7'],[7,'7'],[0,'']]],['IV → V → I',[[5,''],[7,''],[0,'']]],['掛四解決 V7sus4 → V7 → I',[[7,'7sus4'],[7,'7'],[0,'']]],
        ['軟身屬 IV/V → I（F/G → C）',[[5,'',7],[0,'']]],['變格（阿們）IV → I',[[5,''],[0,'']]],['小調變格 iv6 → I（借用，好溫柔）',[[5,'m6'],[0,'']]],['♭VI → ♭VII → I（勝利 / 電影感）',[[8,''],[10,''],[0,'']]],
        ['阻礙終止 V7 → vi（假結束）',[[7,'7'],[9,'m']]],['半終止 ii7 → V（停喺 V，等下一句）',[[2,'m7'],[7,'']]]];
    const cadPlace=cd=>cd.map(([r,suf,b],k)=>{ const q0=q-(cd.length-1-k)*sq; return {q:q0, root:mod(key.tonic+r,12), suf, bass:mod(key.tonic+(b??r),12)}; });
    const cadFit=pl=>pl.filter(c=>{ const sp1={q0:c.q, q1:c.q+sq, bar:Math.floor(c.q/I.B+1e-9)}; const m2=Harm.mustFor(CH.ctx,sp1).must; return !okFor(c.root,c.suf,c.bass,m2); }).length;
    h+=`<div class="chsec">終止式（以呢格做終點，向前放 2–3 粒；樂句尾 / 歌尾用）</div><div class="chopts">`+CAD.map(([zh,cd],i)=>{ const pl=cadPlace(cd); if(pl[0].q<-1e-6) return ''; const bad=cadFit(pl);
        return `<button class="chopt ${bad?'bad':'ok'}" data-cad="${i}" title="${bad?`⚠ 有 ${bad} 粒唔夾重拍音`:'全部夾重拍音 ✓'}"><b>${esc(pl.map(c=>cName(c,key)).join(' → '))}</b><small>${esc(zh)}</small></button>`; }).join('')+`</div>`;
    const sp=spellOf(key);
    h+=`<div class="chsec">自己揀</div><div class="row"><select id="chR">${[...Array(12).keys()].map(i=>{ const pc=mod(key.tonic+i,12); return `<option value="${pc}">${nm(sp.root(pc,key.fifths))}</option>`; }).join('')}</select>
      <select id="chQ">${qOpts(e&&e.suf)}</select><select id="chBs"></select><button class="btn primary" id="chUse">用</button></div>
      <div class="row"><label class="muted"><input type="checkbox" id="chNext" ${CH.autoNext!==false?'checked':''}> 揀完自動跳去下一格（AI 會再估下一粒）</label><button class="btn" id="chPv">▶ 聽呢兩小節</button></div>`;
    const pop=$('chPop'); pop.innerHTML=h; pop.hidden=false;
    if(window.BeautifyV2) BeautifyV2.onPickOpen(q, pop);
    const fillBass=()=>{ const r=+$('chR').value, suf=$('chQ').value; const tones=Harm.coreOf(r,suf), other=[...Array(12).keys()].map(i=>mod(r+i,12)).filter(pc=>!tones.includes(pc));
      $('chBs').innerHTML=`<optgroup label="轉位（和弦音）">`+tones.map(pc=>`<option value="${pc}">${pc===r?'原位（低音 '+nm(sp.root(pc,key.fifths))+'）':'低音 '+nm(sp.root(pc,key.fifths))+'（轉位）'}</option>`).join('')
        +`</optgroup><optgroup label="其他低音（例如 A/G、F/G）">`+other.map(pc=>`<option value="${pc}">低音 ${nm(sp.rel(sp.root(r,key.fifths),pc-r,pc))}</option>`).join('')+`</optgroup>`; };
    if(e){ $('chR').value=e.root; $('chQ').value=e.suf; } fillBass(); if(e) $('chBs').value=e.bass;
    $('chR').onchange=fillBass; $('chQ').onchange=fillBass;
    $('chPopX').onclick=()=>{ pop.hidden=true; CH.sel=null; kbClose(); render(); };
    if(e) $('chDel').onclick=()=>{ setAt(q,null); pop.hidden=true; CH.sel=null; render(); };
    const choose=(c)=>{ setAt(q,c,'user'); CH.autoNext=$('chNext').checked; render(); playSpan(Math.max(0,q-I.B), q+I.B);
      if(CH.autoNext){ const nq=q+slotQ(); if(nq<endQ()-1e-6) openPick(nq); else { pop.hidden=true; CH.sel=null; render(); } } else openPick(q); };
    pop.querySelectorAll('.chopt[data-c]').forEach(b=>b.onclick=()=>{ const [r,s,bs]=b.dataset.c.split('|'); choose({root:+r,suf:s,bass:+bs}); });
    pop.querySelectorAll('.chopt[data-cad]').forEach(b=>b.onclick=()=>{ const pl=cadPlace(CAD[+b.dataset.cad][1]); for(const c of pl) setAt(c.q,c,'user'); render(); playSpan(Math.max(0,pl[0].q-I.B), q+I.B); openPick(q); });
    pop.querySelectorAll('[data-vo]').forEach(b=>b.onclick=()=>{ const pt=CH.pts.find(x=>Math.abs(x.q-q)<1e-6); if(!pt) return; const k=b.dataset.vo, v=+b.dataset.v; pt.vo=pt.vo||{};
      if(k.startsWith('pc')){ pt.vo.pc=pt.vo.pc||{}; pt.vo.pc[+k.slice(2)]=v; } else pt.vo[k]=v; playSpan(q, Math.min(endQ(), q+Math.max(slotQ(), (e?e.q1:q+slotQ())-q))); openPick(q); });
    $('chUse').onclick=()=>choose({root:+$('chR').value, suf:$('chQ').value, bass:+$('chBs').value});
    $('chPv').onclick=()=>playSpan(Math.max(0,bar*I.B-I.B), (bar+1)*I.B);
    const aiBox=$('chAIopts');
    const fillAI=async()=>{ try{ const prev=events().filter(x=>x.q0<q-1e-6); const dist=await ChordAI.next(prev, aiStyle());
        let out=[];
        if(window.StyleBrain && StyleBrain.rankAiCandidatesForSpan){
          const prevE=prev[prev.length-1]; const prevSt=prevE&&prevE.st?{...prevE.st, _bar:prevE.bar}:null;
          const spObj={...span, must:mf.must, ns:Harm.notesIn(CH.ctx.mel, span.q0, span.q1, I.B)};
          out=StyleBrain.rankAiCandidatesForSpan(dist, spObj, prevSt, CH.ctx, CH.ctx.allow, 10);
        }
        if(!out.length){ const top=[...dist.keys()].sort((a,b)=>dist[b]-dist[a]).slice(0,40); const seen=new Set();
          for(const t of top){ const c=ChordAI.chordOf(t); if(!c) continue; const k=c.root+'|'+c.suf; if(seen.has(k)) continue; seen.add(k); out.push({...c, bass:c.root, p:dist[t]}); if(out.length>=10) break; } }
        aiBox.innerHTML=out.map(c=>btn(c, (c.p*100).toFixed(c.p<0.1?1:0)+'%')).join('')||'<span class="muted">AI 冇建議</span>';
        aiBox.querySelectorAll('.chopt').forEach(b=>b.onclick=()=>{ const [r,s,bs]=b.dataset.c.split('|'); choose({root:+r,suf:s,bass:+bs}); }); }
      catch(err){ aiBox.innerHTML='<span class="muted">AI 用唔到：'+esc(err.message)+'</span>'; } };
    if(ChordAI.ready) fillAI();
    else $('chAILoad').onclick=async()=>{ aiBox.innerHTML='<span class="muted">載入緊…</span>'; try{ await ChordAI.load(m=>{ if(m) aiBox.innerHTML='<span class="muted">'+esc(m)+'</span>'; }); fillAI(); }catch(err){ aiBox.innerHTML='<span class="muted">'+esc(err.message)+'</span>'; if(err.noModel) $('chAIFileL').hidden=false; } };
  }
  const aiStyle=()=>({genre:$('chGenre').value, decade:+$('chDecade').value});

  /* ---- 自動配（樂理）：你自己揀過嘅和弦唔郁 ---- */
  // 一次過配幾個版本（標準 / 柔和 / 大膽 / 另一個選擇 / 經典進行），你揀一個再逐格改
  function auto(){
    prep(); const user=events().filter(e=>e.src==='user').map(e=>({q0:e.q0,q1:Math.min(e.q1,e.q0+slotQ()),bar:e.bar,st:e.st}));
    const sg=segs();
    const res=Harm.harmonizeKeys(I.notes,{key:CH.key, B:I.B, preset:$('chPreset').value, slotQ:slotQ(), strict:$('chStrict').checked, strongQ:I.strongQ, compound:I.compound, seed:CH.seed||11, locks:user, profile:libProfile()}, sg);
    CH.keepUser=new Map(CH.pts.filter(p=>p.src==='user').map(p=>[p.q.toFixed(3),p]));
    CH.vers=res.versions; CH.verSel=Math.min(CH.verSel||0, res.versions.length-1); useVer(CH.verSel);
    const P=Harm.PRESETS[$('chPreset').value]||{}, strictTxt=$('chStrict').checked?'重拍音一定係和弦音（9、maj7、6 呢啲色彩音除外，要用「周杰倫 / R&B / 爵士」先會用）':'重拍音可以係色彩音';
    $('chMsg').textContent=`已經按樂理配好 ${res.versions.length} 個版本（${P.name||''}）：${strictTxt}${sg.length>1?`；中途轉調分 ${sg.length} 段，每段用返自己個調（${sg.map(g=>g.key.name).join(' → ')}）`:''}。上面揀版本，撳任何一格可以改（包括轉位）。`;
  }
  function useVer(vi){ const V=CH.vers&&CH.vers[vi]; if(!V) return; CH.verSel=vi; const keepUser=new Map([...(CH.keepUser||new Map()), ...CH.pts.filter(p=>p.src==='user').map(p=>[p.q.toFixed(3),p])]);
    CH.pts=[]; let last=null;
    for(const e of V.events){ const u=keepUser.get(e.q0.toFixed(3)); const c=u||{q:e.q0, root:e.root, suf:e.suf, bass:e.bass, src:'auto'};
      if(last && last.root===c.root && last.suf===c.suf && last.bass===c.bass && !u) continue; CH.pts.push({...c, q:e.q0}); last=c; }
    for(const u of keepUser.values()) if(!CH.pts.some(p=>Math.abs(p.q-u.q)<1e-6)) CH.pts.push(u);
    renderVers(); render(); }
  function renderVers(){ const box=$('chVers'); if(!CH.vers||!CH.vers.length){ box.hidden=true; return; } box.hidden=false;
    const tpl=V=>{ const m=new Map(); for(const t of V.templates||[]){ const b0=Math.floor(t.q0/I.B+1e-9)+1, b1=Math.ceil(t.q1/I.B-1e-9); if(!m.has(t.zh)) m.set(t.zh,[]); m.get(t.zh).push(b0===b1?`${b0}`:`${b0}–${b1}`); }
      return [...m].map(([zh,bs])=>`${zh}（第 ${bs.join('、')} 小節）`).join('；'); };
    box.innerHTML='<b>版本：</b>'+CH.vers.map((V,i)=>`<button class="btn ${i===CH.verSel?'primary':''}" data-v="${i}">${esc(V.zh)}</button>`).join('')
      +(()=>{ const t=tpl(CH.vers[CH.verSel]); return t?`<div class="muted" style="margin-top:4px">用咗嘅經典進行：${esc(t)}</div>`:''; })();
    box.querySelectorAll('button[data-v]').forEach(b=>b.onclick=()=>{ Preview.stop(); useVer(+b.dataset.v); }); }
  /* ---- AI 配：ChordSeqAI 按風格估每一粒，只揀夾重拍音嘅（beam search）---- */
  async function aiFill(){
    $('chMsg').textContent='載入 AI…';
    try{ await ChordAI.load(m=>{ if(m) $('chMsg').textContent=m; }); }catch(err){ $('chMsg').textContent='AI 用唔到：'+err.message; if(err.noModel) $('chAIFileL').hidden=false; return; }
    const ctx=prep(), spans=ctx.spans, sty=aiStyle(), allow=ctx.allow, key=CH.key;
    const user=new Map(CH.pts.filter(p=>p.src==='user').map(p=>[p.q.toFixed(3),p]));
    let beam=[{evs:[], lp:0}]; const cache=new Map();
    for(let i=0;i<spans.length;i++){ const sp=spans[i]; $('chMsg').textContent=`AI 配緊… ${i+1} / ${spans.length}`; if(i%4===0) await new Promise(r=>setTimeout(r,0));
      const nxt=[];
      for(const b of beam){
        const last=b.evs[b.evs.length-1], u=user.get(sp.q0.toFixed(3)); let cands=[];
        if(u){ cands=[{c:u, p:1}]; }
        else {
          const k=b.evs.map(e=>e.root+'|'+e.suf).join(';'); let dist=cache.get(k); if(!dist){ dist=await ChordAI.next(b.evs, sty); cache.set(k,dist); }
          const top=[...dist.keys()].sort((x,y)=>dist[y]-dist[x]).slice(0,150);
          for(const t of top){ const c=ChordAI.chordOf(t); if(!c || (allow && !allow.has(c.suf))) continue; cands.push({c:{root:c.root,suf:c.suf,bass:c.root}, p:dist[t]}); }
          if(last) cands.push({c:{root:last.root,suf:last.suf,bass:last.bass}, p:0.3, stay:true}); }
        const scored=[];
        for(const x of cands){ const st=Harm.stateFor(ctx,x.c.root,x.c.suf,x.c.bass);
          if(ctx.strict && !u && !Harm.mustOK(sp,st)) continue;
          // AI 機率（風格）＋ 樂理分（夾旋律、調性、終止式、同上一粒接唔接得順）
          const prevSt=last?last.st:null; let s=b.lp+Math.log(x.p+1e-6)+0.6*Harm.unary(sp,st,ctx)+(prevSt?0.4*Harm.trans(prevSt,st,ctx,prevSt&&last.bar===sp.bar):0);
          scored.push({evs:b.evs.concat([{q0:sp.q0,q1:sp.q1,bar:sp.bar,root:st.root,suf:st.suf,bass:st.bass,st}]), lp:s}); }
        if(!scored.length){ // AI 估嘅全部唔夾 → 用樂理引擎最好嘅幾粒
          const alt=ctx.states.map(st=>({st,u:Harm.unary(sp,st,ctx)})).sort((a,c)=>c.u-a.u).slice(0,3);
          for(const a of alt) scored.push({evs:b.evs.concat([{q0:sp.q0,q1:sp.q1,bar:sp.bar,root:a.st.root,suf:a.st.suf,bass:a.st.bass,st:a.st}]), lp:b.lp-4+a.u*0.3}); }
        scored.sort((x,y)=>y.lp-x.lp); nxt.push(...scored.slice(0,4)); }
      nxt.sort((x,y)=>y.lp-x.lp); const seen=new Set(); beam=[];
      for(const b of nxt){ const k=b.evs.slice(-2).map(e=>e.root+e.suf).join(','); if(seen.has(k)) continue; seen.add(k); beam.push(b); if(beam.length>=5) break; } }
    const best=beam[0]; CH.pts=[]; let last=null;
    for(const e of best.evs){ const u=user.get(e.q0.toFixed(3)); if(last && last.root===e.root && last.suf===e.suf && last.bass===e.bass && !u) continue;
      const c={q:e.q0, root:e.root, suf:e.suf, bass:e.bass, src:u?'user':'ai'}; CH.pts.push(c); last=c; }
    $('chMsg').textContent=`AI（${GENRE_ZH[sty.genre]||sty.genre}・${sty.decade} 年代）配好；佢只會喺「夾重拍音」嘅和弦入面揀。撳任何一格可以改。`; render();
  }

  /* ---- 🎹 和弦琴鍵：試聽時著燈；撳一格之後可以喺琴鍵自己砌和弦，即時認和弦 + 推介 ---- */
  let kb=null;
  function kbInit(){ if(kb) return; kb=new PianoRow($('chKbKeys'),{start:36, whiteW:22, labels:true, onDown:m=>kbTap(m), onUp:()=>{}}); kb.centerOn(55); }
  function kbMarks(acc, mel){ kbInit(); const M=new Map(); for(const p of mel) M.set(p,'#74c0fc'); for(const p of acc) M.set(p,'#f59f00'); kb.marks=M; kb.draw(); }
  function kbPlay(ps){ ensureSampler().then(()=>{ const t=Tone.now(); ps.slice().sort((a,b)=>a-b).forEach((p,i)=>{ try{ sampler.triggerAttackRelease(Tone.Frequency(p,'midi').toNote(),1.6,t+i*0.04,0.6); }catch(e){} }); }); }
  // 試聽緊：而家呢一刻響緊嘅伴奏 + 旋律
  function kbFollow(q){ if(CH.kbEdit || !CH.playNs || $('chKb').classList.contains('min')) return; const ns=CH.playNs.filter(n=>n.qs<=q+1e-6 && n.qe>q+1e-6);
    kbMarks(ns.filter(n=>n.hand==='l').map(n=>n.pitch), ns.filter(n=>n.hand!=='l').map(n=>n.pitch)); const e=events().find(x=>x.q0<=q+1e-6 && x.q1>q+1e-6); $('chKbName').textContent=e?cName(e):'—'; }
  // 撳一格：而家嗰粒和弦嘅按法（之前自己砌過就用返）
  function kbOpen(q){ kbInit(); const evs=events(), e=evs.find(x=>Math.abs(x.q0-q)<1e-6)||evs.find(x=>x.q0<=q+1e-6 && x.q1>q+1e-6); let ps=[];
    const pt=CH.pts.find(p=>Math.abs(p.q-q)<1e-6);
    if(pt && pt.vx) ps=pt.vx.slice(); else if(e){ ps=Harm.accomp([{...e}], I.notes, {B:I.B, beatQ:I.beatQ, pattern:'hold', key:CH.key, declash:false}).filter(n=>n.qs<e.q0+0.1).map(n=>n.pitch); }
    CH.kbEdit={q, set:new Set(ps)}; $('chKbEdit').hidden=false; $('chKb').classList.remove('min'); $('chKbHide').textContent='收埋琴鍵'; if(ps.length) kb.centerOn(Math.min(...ps)+10); kbRefresh(); }
  function kbClose(){ CH.kbEdit=null; $('chKbEdit').hidden=true; $('chKbName').textContent='🎹'; if(kb){ kb.marks=new Map(); kb.draw(); } }
  function kbTap(m){ if(!CH.kbEdit){ kbPlay([m]); return; } const S1=CH.kbEdit.set; if(S1.has(m)) S1.delete(m); else { S1.add(m); kbPlay([m]); } kbRefresh(); }
  const allSufs=()=>[...new Set(QUAL.map(x=>x[0]).concat(Object.keys(Arranger.Q)))];
  // 準確認和弦：你按嘅音 = 某粒和弦嘅全部音（低音 = 最低嗰粒）
  function identify(ps){ const pcs=[...new Set(ps.map(p=>mod(p,12)))]; if(pcs.length<3) return []; const bassPc=mod(Math.min(...ps),12), out=[];
    for(let r=0;r<12;r++) for(const suf of allSufs()){ const cp=[...new Set(Arranger.chordPcs(r,suf))]; if(cp.length!==pcs.length || !pcs.every(x=>cp.includes(x))) continue;
      out.push({root:r, suf, bass:bassPc, sc:(r===bassPc?2:0)-(Harm.CPX[suf]??1)-(QUAL.some(x=>x[0]===suf)?0:0.5)}); }
    return out.sort((a,b)=>b.sc-a.sc); }
  function fitsMel(root,suf,bass,must){ const P=CH.ctx&&CH.ctx.P, core=Harm.coreOf(root,suf), st={root,suf,bass}; return must.every(pc=>core.includes(pc) || (!!(P&&P.color) && isFinite(Harm.colorCost(pc,st,P._scale)))); }
  // 推介：包含你揀嘅音、夾呢格旋律（重拍音）、同前後和弦接得順；撞音嘅唔推介
  function kbCands(ps, q){ const pcs=[...new Set(ps.map(p=>mod(p,12)))], bassPc=ps.length?mod(Math.min(...ps),12):null;
    prep(q); const ctx=CH.ctx, evs0=events(), e=evs0.find(x=>x.q0<=q+1e-6 && x.q1>q+1e-6); const q1=e?Math.min(e.q1, q+Math.max(slotQ(), e.q1-e.q0)):q+slotQ();
    const span={q0:q, q1, bar:Math.floor(q/I.B+1e-9), ns:Harm.notesIn(ctx.mel,q,q1,I.B)}; const must=Harm.mustFor(ctx,span).must; span.must=must; span.soft=[];
    const prev=evs0.filter(x=>x.q0<q-1e-6).pop(), next=evs0.find(x=>x.q0>=q1-1e-6), melPcs=I.notes.filter(n=>n.qs<q1-1e-6 && n.qe>q+1e-6 && n.qe-n.qs>=0.75).map(n=>mod(n.pitch,12));
    const res=[], seen=new Set(), allow=ctx.allow, sufs=allSufs();
    // 跟「和弦用法」：三和弦模式就淨係推介三和弦 / 7；搵唔到先放寬
    for(const pass of allow?[1,2]:[2]){ if(res.length) break;
    for(let r=0;r<12;r++) for(const suf of sufs){ if(pass===1 && !allow.has(suf)) continue; const cp=[...new Set(Arranger.chordPcs(r,suf))]; if(pcs.length && !pcs.every(x=>cp.includes(x))) continue;
      const bass=bassPc!=null && cp.includes(bassPc)?bassPc:r; const k=r+'|'+suf+'|'+bass; if(seen.has(k)) continue; seen.add(k);
      if(!fitsMel(r,suf,bass,must)) continue;
      // 旋律長音同和弦音相差半音（而本身唔係和弦音）= 撞
      if(melPcs.some(m=>!cp.includes(m) && cp.some(c=>{ const d=mod(m-c,12); return d===1||d===11; }) && !(CH.ctx.P.color && isFinite(Harm.colorCost(m,{root:r,suf,bass},CH.ctx.P._scale))))) continue;
      const st=Harm.stateFor(ctx,r,suf,bass); let sc=Harm.unary(span,st,ctx); if(prev&&prev.st) sc+=Harm.trans(prev.st,st,ctx,prev.bar===span.bar); if(next&&next.st) sc+=Harm.trans(st,next.st,ctx,false);
      sc-=0.3*Math.max(0,cp.length-Math.max(3,pcs.length)); if(sc<-8) continue; res.push({root:r, suf, bass, sc}); } }
    return res.sort((a,b)=>b.sc-a.sc).slice(0,12); }
  function kbRefresh(){ const E=CH.kbEdit; if(!E) return; const q=E.q, ps=[...E.set].sort((a,b)=>a-b);
    const evs=events(), e=evs.find(x=>x.q0<=q+1e-6 && x.q1>q+1e-6), q1=e?e.q1:q+slotQ(); const mel=I.notes.filter(n=>n.qs<q1-1e-6 && n.qe>q+1e-6).map(n=>n.pitch);
    kbMarks(ps, mel); prep(q); const f=CH.key.fifths; const nn=p=>Core.noteLabel(p,f);
    const ex=identify(ps), pcs=[...new Set(ps.map(p=>mod(p,12)))];
    const semi=[]; for(const a of pcs) for(const b of pcs) if(mod(b-a,12)===1) semi.push([a,b]);
    let txt;
    if(!ps.length) txt='未有音：撳琴鍵揀 1–3 粒音，下面會推介和弦';
    else if(ex.length){ const c=ex[0], must=Harm.mustFor(CH.ctx,{q0:q,q1,bar:Math.floor(q/I.B+1e-9)}).must, ok=fitsMel(c.root,c.suf,c.bass,must);
      txt=`你按嘅係 <b>${esc(cName(c,CH.key))}</b>（${esc(Harm.roman(CH.key,c.root,c.suf))}）${ok?'　✓ 夾呢格旋律':'　⚠ 同呢格重拍旋律音撞'}${ex.length>1?`<span class="muted">　亦可以叫 ${ex.slice(1,3).map(x=>esc(cName(x,CH.key))).join('、')}</span>`:''}`; }
    else if(pcs.length>=3 && semi.length) txt=`⚠ 撞音：${semi.slice(0,2).map(([a,b])=>nn(60+a).replace(/\d+$/,'')+' 同 '+nn(60+b).replace(/\d+$/,'')).join('、')} 相差半音，唔係常見和弦`;
    else txt=`揀咗 ${ps.map(nn).join(' ')}${pcs.length<3?'：仲未夠成粒和弦，下面係包含呢幾粒音嘅推介':'：唔係標準和弦，下面係最近嘅推介'}`;
    $('chKbId').innerHTML=txt; $('chKbName').textContent=ex.length?cName(ex[0],CH.key):(ps.length?'？':'🎹');
    $('chKbUse').disabled=!ex.length; $('chKbUse').title=ex.length?`用 ${cName(ex[0],CH.key)}，而且伴奏（柱式 / 長音 / 琶音和弦）照你按嘅音彈`:'要先按成一粒和弦（3 粒音或以上）';
    const cs=kbCands(ps, q); $('chKbCandT').textContent=ps.length?'包含你揀嘅音、又夾呢格旋律嘅和弦（越前越推介；撞音嘅唔會出）':'夾呢格旋律嘅和弦（越前越推介）';
    $('chKbCands').innerHTML=cs.length?cs.map((c,i)=>`<button class="chopt ok" data-k="${c.root}|${c.suf}|${c.bass}"><b>${i<3?'★ ':''}${esc(cName(c,CH.key))}</b><small>${esc(Harm.roman(CH.key,c.root,c.suf))}</small></button>`).join(''):'<span class="muted">冇和弦可以包含晒呢幾粒音又唔撞旋律：試吓刪走一兩粒</span>';
    $('chKbCands').querySelectorAll('[data-k]').forEach(b=>{ const [r,sf,bs]=b.dataset.k.split('|'); b.onclick=()=>kbApply({root:+r, suf:sf, bass:+bs}, null); b.onmouseenter=()=>{}; }); }
  function kbApply(c, vx){ const q=CH.kbEdit?CH.kbEdit.q:CH.sel; if(q==null) return; setAt(q,c,'user'); const pt=CH.pts.find(p=>Math.abs(p.q-q)<1e-6); if(pt && vx) pt.vx=vx.slice().sort((a,b)=>a-b);
    render(); playSpan(Math.max(0,q-I.B), q+I.B); openPick(q); }

  /* ---- 📚 歌庫：學原版譜嘅和弦同左手型（v69 升級 IndexedDB 大容量儲存＋舊 localStorage 自動無痛遷移）---- */
  const LIBK='os.styleLib';
  function libGet(){
    try{
      const o = window.AppStorage ? AppStorage.getSync(LIBK, null) : JSON.parse(localStorage.getItem(LIBK)||'null');
      return o&&Array.isArray(o.songs)?o:{songs:[]};
    }catch(e){ return {songs:[]}; }
  }
  let libCache=null;
  function libSet(o){
    const payload = {songs:o.songs};
    if(window.AppStorage){
      AppStorage.set(LIBK, payload).catch(()=>{ alert('儲存唔到歌庫（瀏覽器空間唔夠？可以先「匯出」備份再刪走舊歌）'); });
    } else {
      try{ localStorage.setItem(LIBK, JSON.stringify(payload)); }catch(e){ alert('儲存唔到歌庫（瀏覽器空間唔夠？可以先「匯出」備份再刪走舊歌）'); }
    }
    libCache=null; libRender();
  }
  if(window.AppStorage){ AppStorage.onReady(()=>{ libCache=null; if($('chLibN')) libRender(); }); }
  function libProfile(){ if(!$('chUseLib').checked) return null; if(!libCache) libCache=libGet(); return libCache.songs.length?libCache:null; }
  function libRender(){ const L=libGet(); $('chLibN').textContent=L.songs.length; const box=$('chLibBox'); if(box.hidden) return;
    box.innerHTML=(L.songs.length?L.songs.map((g,i)=>`<div class="lrow"><b>${esc(g.title||'（冇名）')}</b><span class="muted">${g.ent.length} 格${g.hasLH===false?'・冇左手（只學和弦）':''}${g.date?'・'+esc(g.date):''}</span><button class="btn" data-del="${i}">✕ 刪走</button></div>`).join(''):'<div class="muted">歌庫係空嘅：匯入一份有左右手嘅原版鋼琴譜（例如周杰倫原版），再撳「📚 學習而家份譜」。</div>')
      +`<div class="lrow"><button class="btn" id="chLibExp">⬇ 匯出歌庫（.json）</button><label class="btn">⬆ 匯入歌庫<input type="file" id="chLibImp" accept=".json,application/json" hidden></label><span class="muted">歌庫存喺呢部機嘅瀏覽器；換機 / 換瀏覽器用匯出匯入。</span></div>`;
    box.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{ const L2=libGet(); L2.songs.splice(+b.dataset.del,1); libSet(L2); });
    $('chLibExp').onclick=()=>download(new Blob([JSON.stringify({musicEditorStyleLib:1, songs:libGet().songs})],{type:'application/json'}), '歌庫.json');
    $('chLibImp').onchange=async()=>{ const f=$('chLibImp').files[0]; if(!f) return; try{ const o=JSON.parse(await f.text()); if(!Array.isArray(o.songs)) throw new Error('唔係歌庫檔');
        const L2=libGet(); for(const g of o.songs){ const i=L2.songs.findIndex(x=>x.title===g.title); if(i>=0) L2.songs[i]=g; else L2.songs.push(g); } libSet(L2); $('chMsg').textContent=`匯入咗 ${o.songs.length} 首歌入歌庫。`; }catch(err){ $('chMsg').textContent='匯入唔到：'+err.message; } }; }
  function learnNow(){ const a=S.arr; if(!a){ return; } const B=I.B;
    const lh=(a.lh||[]).map(n=>({pitch:n.pitch, qs:n.s/4, qe:n.e/4}));
    const chords=[]; (a.chords||[]).forEach((list,b)=>{ const L=(list||[]).filter(Boolean); L.forEach((c,k)=>chords.push({q0:b*B+c.step/4, q1:b*B+(k+1<L.length?L[k+1].step/4:B), root:c.root, suf:c.suf, bass:c.bass??c.root})); });
    for(let i=0;i<chords.length-1;i++) chords[i].q1=Math.max(chords[i].q1, chords[i+1].q0);   // 冇寫和弦嘅小節 = 沿用上一粒
    if(!chords.length){ $('chMsg').textContent='呢份譜搵唔到和弦，學唔到。'; return; }
    const song=Harm.learnSong({mel:I.notes, lh, chords, segs:segs().map(g=>({q0:g.q0, q1:g.q1, key:g.key})), B, title:S.title});
    song.title=S.title||'未命名'; song.hasLH=lh.length>0; song.date=new Date().toISOString().slice(0,10);
    const L=libGet(), i=L.songs.findIndex(x=>x.title===song.title); if(i>=0) L.songs[i]=song; else L.songs.push(song); libSet(L);
    $('chMsg').textContent=`「${song.title}」學好咗：${song.ent.length} 格旋律 → 和弦${lh.length?'＋左手型':'（冇左手，只學和弦）'}。歌庫而家有 ${L.songs.length} 首。配和弦揀「歌庫風格」版本，伴奏型揀「📚 學返歌庫原曲嘅左手型」。`; }

  /* ---- Excel：匯出各版本和弦（mix and match）、再匯入返 ---- */
  const crcT=(()=>{ const t=new Uint32Array(256); for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; t[n]=c>>>0; } return t; })();
  const crc32=b=>{ let c=0xFFFFFFFF; for(let i=0;i<b.length;i++) c=crcT[(c^b[i])&255]^(c>>>8); return (c^0xFFFFFFFF)>>>0; };
  function zipStore(files, type){ const enc=new TextEncoder(), parts=[], cd=[]; let off=0;
    for(const f of files){ const nm=enc.encode(f.name), d=typeof f.data==='string'?enc.encode(f.data):f.data, crc=crc32(d);
      const h=new DataView(new ArrayBuffer(30)); h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(6,0x0800,true); h.setUint16(12,0x21,true); h.setUint32(14,crc,true); h.setUint32(18,d.length,true); h.setUint32(22,d.length,true); h.setUint16(26,nm.length,true);
      parts.push(new Uint8Array(h.buffer), nm, d);
      const c=new DataView(new ArrayBuffer(46)); c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(8,0x0800,true); c.setUint16(14,0x21,true); c.setUint32(16,crc,true); c.setUint32(20,d.length,true); c.setUint32(24,d.length,true); c.setUint16(28,nm.length,true); c.setUint32(42,off,true);
      cd.push(new Uint8Array(c.buffer), nm); off+=30+nm.length+d.length; }
    const cdLen=cd.reduce((t,x)=>t+x.length,0), e=new DataView(new ArrayBuffer(22)); e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true); e.setUint32(12,cdLen,true); e.setUint32(16,off,true);
    return new Blob([...parts,...cd,new Uint8Array(e.buffer)],{type}); }
  async function unzip(buf){ const u=new Uint8Array(buf), dv=new DataView(buf); let eo=-1; for(let i=u.length-22;i>=Math.max(0,u.length-70000);i--) if(dv.getUint32(i,true)===0x06054b50){ eo=i; break; }
    if(eo<0) throw new Error('唔係 Excel（.xlsx）檔'); const n=dv.getUint16(eo+10,true); let p=dv.getUint32(eo+16,true); const out={}, dec=new TextDecoder();
    for(let k=0;k<n;k++){ const meth=dv.getUint16(p+10,true), csz=dv.getUint32(p+20,true), nl=dv.getUint16(p+28,true), xl=dv.getUint16(p+30,true), cl=dv.getUint16(p+32,true), lo=dv.getUint32(p+42,true);
      const name=dec.decode(u.subarray(p+46,p+46+nl)); p+=46+nl+xl+cl;
      const ds=lo+30+dv.getUint16(lo+26,true)+dv.getUint16(lo+28,true), raw=u.subarray(ds, ds+csz);
      out[name]=async()=>{ if(meth===0) return dec.decode(raw); if(meth!==8) throw new Error('唔支援嘅壓縮');
        if(typeof DecompressionStream==='undefined'){ if(!window.JSZip) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'); const z=await JSZip.loadAsync(buf); return z.file(name).async('string'); }
        const st=new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')); return await new Response(st).text(); }; }
    return out; }
  const xesc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const colL=i=>{ let s=''; i++; while(i){ const r=(i-1)%26; s=String.fromCharCode(65+r)+s; i=Math.floor((i-1)/26); } return s; };
  function sheetXml(rows, widths){ let x='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'
      +widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('')+'</cols><sheetData>';
    rows.forEach((r,ri)=>{ x+=`<row r="${ri+1}">`; r.forEach((v,ci)=>{ if(v==null||v==='') return; const ref=colL(ci)+(ri+1), st=ri===0?' s="1"':'';
        x+=typeof v==='number'?`<c r="${ref}"${st}><v>${v}</v></c>`:`<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xesc(v)}</t></is></c>`; }); x+='</row>'; });
    return x+'</sheetData></worksheet>'; }
  function chordAt(list, q){ const e=list.find(x=>x.q0<=q+1e-6 && x.q1>q+1e-6); return e?cName(e):''; }
  async function xlsxExport(){
    const cur=events(); if(!cur.length && !(CH.vers&&CH.vers.length)){ $('chMsg').textContent='未有和弦：先撳「按樂理自動配」。'; return; }
    const vers=(CH.vers||[]).map(V=>({zh:V.zh, ev:V.events.map(e=>({q0:e.q0,q1:e.q1,root:e.root,suf:e.suf,bass:e.bass}))}));
    let step=slotQ(); const all=cur.concat(...vers.map(v=>v.ev)); if(all.some(e=>Math.abs(e.q0/step-Math.round(e.q0/step))>1e-6)) step=I.beatQ;
    const head=['小節','拍','重拍旋律音','而家揀咗',...vers.map(v=>v.zh),'我嘅混合'], rows=[head];
    for(let q=0;q<endQ()-1e-6;q+=step){ const bar=Math.floor(q/I.B+1e-9), beat=+((q-bar*I.B)/I.beatQ+1).toFixed(2);
      const on=I.notes.find(n=>n.qs<=q+1e-6 && n.qe>q+1e-6), c=chordAt(cur,q);
      rows.push([bar+1, beat, on?noteName(on.pitch):'', c, ...vers.map(v=>chordAt(v.ev,q)), c]); }
    const help=[['點樣用'],['1. 「我嘅混合」嗰欄一開始同「而家揀咗」一樣；由其他版本複製和弦過嚟，或者自己打（例如 Gmaj7、F#m7、D/F#、Em7b5/G）。'],['2. 留空 = 沿用上一粒和弦。'],
      ['3. 儲存，返去網頁「🎹 配和弦」撳「⬆ 匯入 Excel / CSV」，揀「我嘅混合」（或者任何一欄）再撳「套用」。'],['4. 唔好改「小節」同「拍」兩欄。']];
    const wb='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="和弦" sheetId="1" r:id="rId1"/><sheet name="說明" sheetId="2" r:id="rId2"/></sheets></workbook>';
    const files=[
      {name:'[Content_Types].xml', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'},
      {name:'_rels/.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
      {name:'xl/workbook.xml', data:wb},
      {name:'xl/_rels/workbook.xml.rels', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'},
      {name:'xl/styles.xml', data:'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7F1FB"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'},
      {name:'xl/worksheets/sheet1.xml', data:sheetXml(rows, head.map((h,i)=>i<2?7:i===2?12:Math.max(14,String(h).length*2.2)))},
      {name:'xl/worksheets/sheet2.xml', data:sheetXml(help, [110])} ];
    download(zipStore(files,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), (S.title||'和弦').replace(/[\\/:*?"<>|]/g,'_')+' - 配和弦.xlsx');
    $('chMsg').textContent=`匯出咗 ${rows.length-1} 行（${vers.length} 個版本＋你而家揀咗嘅）。喺「我嘅混合」嗰欄 mix and match，儲存之後撳「⬆ 匯入 Excel / CSV」。`; }
  function parseCSV(t){ const rows=[]; let row=[], f='', q=false; for(let i=0;i<t.length;i++){ const c=t[i];
      if(q){ if(c==='"'){ if(t[i+1]==='"'){ f+='"'; i++; } else q=false; } else f+=c; }
      else if(c==='"') q=true; else if(c===','||c==='\t'){ row.push(f); f=''; } else if(c==='\n'||c==='\r'){ if(c==='\r'&&t[i+1]==='\n') i++; row.push(f); rows.push(row); row=[]; f=''; } else f+=c; }
    if(f||row.length){ row.push(f); rows.push(row); } return rows; }
  async function readXlsx(buf){ const z=await unzip(buf), dp=new DOMParser(), X=t=>dp.parseFromString(t,'application/xml');
    const ss=z['xl/sharedStrings.xml']?[...X(await z['xl/sharedStrings.xml']()).getElementsByTagName('si')].map(si=>[...si.getElementsByTagName('t')].map(t=>t.textContent).join('')):[];
    const wb=X(await z['xl/workbook.xml']()), first=wb.getElementsByTagName('sheet')[0], rid=first&&(first.getAttribute('r:id')||first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
    let path='xl/worksheets/sheet1.xml'; if(rid && z['xl/_rels/workbook.xml.rels']){ const rel=[...X(await z['xl/_rels/workbook.xml.rels']()).getElementsByTagName('Relationship')].find(r=>r.getAttribute('Id')===rid); if(rel){ const tg=rel.getAttribute('Target'); path=tg.startsWith('/')?tg.slice(1):'xl/'+tg.replace(/^\.\//,''); } }
    if(!z[path]) throw new Error('搵唔到工作表');
    const rows=[]; for(const r of X(await z[path]()).getElementsByTagName('row')){ const ri=(+r.getAttribute('r')||rows.length+1)-1, out=[];
      for(const c of r.getElementsByTagName('c')){ const ref=c.getAttribute('r')||'', col=ref.replace(/\d+/g,''); let ci=0; for(const ch of col) ci=ci*26+(ch.charCodeAt(0)-64); ci--;
        const t=c.getAttribute('t'), v=c.getElementsByTagName('v')[0]; let val='';
        if(t==='s') val=ss[+(v&&v.textContent)]??''; else if(t==='inlineStr') val=[...c.getElementsByTagName('t')].map(x=>x.textContent).join(''); else val=v?v.textContent:'';
        out[ci<0?out.length:ci]=val; }
      rows[ri]=out; }
    return rows.filter(Boolean); }
  async function xlsxImport(f){ const buf=await f.arrayBuffer(); const rows=/\.csv$/i.test(f.name)||!(new Uint8Array(buf)[0]===0x50)?parseCSV(new TextDecoder().decode(buf).replace(/^﻿/,'')):await readXlsx(buf);
    const hi=rows.findIndex(r=>r && r.some(x=>String(x).trim()==='小節')); if(hi<0) throw new Error('搵唔到「小節」同「拍」欄（要用呢度匯出嘅格式）');
    const head=rows[hi].map(x=>String(x??'').trim()), cBar=head.indexOf('小節'), cBeat=head.indexOf('拍'); const cols=head.map((h,i)=>[h,i]).filter(([h,i])=>h && i!==cBar && i!==cBeat && h!=='重拍旋律音');
    const box=$('chImpBox'); const def=(cols.find(([h])=>h==='我嘅混合')||cols[cols.length-1]||[])[1];
    box.innerHTML=`用邊一欄：<select id="chImpCol">${cols.map(([h,i])=>`<option value="${i}" ${i===def?'selected':''}>${esc(h)}</option>`).join('')}</select> <button class="btn primary" id="chImpGo">套用</button>`;
    $('chImpGo').onclick=()=>{ const ci=+$('chImpCol').value; const pts=[]; let last=null, bad=0;
      for(const r of rows.slice(hi+1)){ if(!r) continue; const bar=+r[cBar], beat=+r[cBeat]; if(!(bar>=1) || !(beat>=1)) continue; const q=(bar-1)*I.B+(beat-1)*I.beatQ;
        const t=String(r[ci]??'').trim().replace(/m\(maj7\)/,'mmaj7').replace(/♯/g,'#').replace(/♭/g,'b'); if(!t || t==='-' || t==='–' || t==='.') continue;
        if(/^N\.?C\.?$/i.test(t)) { last=null; continue; }
        const c=Arranger.parseChord(t); if(!c){ bad++; continue; } if(last && last.root===c.root && last.suf===c.suf && last.bass===c.bass) continue;
        pts.push({q, root:c.root, suf:c.suf, bass:c.bass, src:'user'}); last=c; }
      if(!pts.length){ $('chMsg').textContent='嗰欄冇和弦。'; return; }
      CH.pts=pts; CH.vers=CH.vers||null; renderVers(); render(); box.innerHTML='';
      $('chMsg').textContent=`匯入咗「${head[ci]}」：${pts.length} 粒和弦${bad?`（${bad} 格讀唔明，跳咗）`:''}。撳 ▶ 試聽，或者再逐格改。`; };
    $('chMsg').textContent=`讀到 ${rows.length-hi-1} 行。揀用邊一欄，再撳「套用」。`; }

  /* ---- 伴奏、試聽、寫入 ---- */
  // 分段伴奏型：CH.segs=[{a,b,pat}]（小節，由 1 數，包埋 b）；冇寫嘅小節用全首嗰個
  CH.segs=CH.segs||[];
  function patAt(bar, gp){ let p=gp; for(const g of CH.segs) if(bar+1>=g.a && bar+1<=g.b) p=g.pat; return p; }
  function accNotes(gp){ const evs=events(), pats=new Set([gp, ...CH.segs.map(g=>g.pat)]); const out=[];
    if(gp==='cello' && !CH.segs.length) return Harm.accomp(evs, I.notes, {B:I.B, beatQ:I.beatQ, pattern:'cello', key:CH.key});
    const evA=$('chAnt').checked?Harm.anticipate(evs, I.B, I.beatQ/2):evs, color=$('chColor').checked;
    for(const pat of pats){ if(!pat || pat==='none') continue; const ns=Harm.accomp(evA, I.notes, {B:I.B, beatQ:I.beatQ, pattern:pat, key:CH.key, profile:libProfile(), color});
      for(const n of ns){ const bar=Math.floor(n.qs/I.B+1e-9); if(patAt(bar,gp)!==pat) continue; let qe=n.qe;
        for(let b=bar+1; b*I.B<qe-1e-6; b++) if(patAt(b,gp)!==pat){ qe=b*I.B; break; } out.push({...n, qe}); } }
    const res=applyVx(voiceAcc(out, evs), evs, gp);
    if($('chFill').checked && gp!=='cello'){ const top=new Map(); for(const n of res){ const k=n.qs.toFixed(2); top.set(k, Math.max(top.get(k)??0, n.pitch)); }
      for(const f of Harm.fills(evs, I.notes, {B:I.B, beatQ:I.beatQ})){ // 小句要喺伴奏上面：同一刻嘅伴奏音高過佢就唔加
        const clash=res.some(n=>n.qs<f.qe-1e-6 && n.qe>f.qs+1e-6 && (n.pitch>=f.pitch || Math.abs(n.pitch-f.pitch)%12===1 || Math.abs(n.pitch-f.pitch)%12===11)); if(!clash) res.push(f); }
      res.sort((a,b)=>a.qs-b.qs||a.pitch-b.pitch); }
    return res; }
  // 喺琴鍵自己砌嘅按法（pt.vx）：柱式 / 長音 / 琶音和弦就用返你按嘅音
  function applyVx(ns, evs, gp){ let out=ns;
    for(const e of evs){ const pt=CH.pts.find(p=>Math.abs(p.q-e.q0)<1e-6); if(!pt || !pt.vx || !pt.vx.length) continue; const pat=patAt(Math.floor(e.q0/I.B+1e-9), gp);
      if(!['hold','rolled','rolledBeat','block'].includes(pat)) continue;
      out=out.filter(n=>!(n.qs>=e.q0-1e-6 && n.qs<e.q1-1e-6)); const step=(pat==='rolledBeat'||pat==='block')?I.beatQ:(e.q1-e.q0);
      for(let q=e.q0;q<e.q1-1e-6;q+=step){ const d=Math.min(step,e.q1-q); pt.vx.forEach((p,i)=>out.push({pitch:p, qs:q, qe:q+d*(pat==='block'?0.9:1), vel:i===0?70:54, hand:'l', orn:pat.startsWith('rolled')?'arpeggio':undefined, vx:true})); } }
    return out.sort((a,b)=>a.qs-b.qs||a.pitch-b.pitch); }
  // 音高：全首（和弦音高 / 低音）＋ 每粒和弦自己嘅設定（pt.vo）
  function voiceAcc(ns, evs){ const upSh=+($('chUpSh').value||0), bSh=+($('chBassSh').value||0);
    for(const e of evs){ const pt=CH.pts.find(p=>Math.abs(p.q-e.q0)<1e-6), vo=(pt&&pt.vo)||{};
      const inE=ns.filter(n=>n.qs>=e.q0-1e-6 && n.qs<e.q1-1e-6); if(!inE.length) continue; const lo=Math.min(...inE.map(n=>n.pitch));
      for(const n of inE){ const isB=n.pitch===lo && mod(n.pitch,12)===mod(e.bass,12);
        const d=isB?bSh+(vo.b||0):upSh+(vo.all||0)+((vo.pc||{})[mod(n.pitch,12)]||0); if(d) n.pitch=Math.max(24,Math.min(100,n.pitch+d)); } }
    const seen=new Set(); return ns.filter(n=>{ const k=n.pitch+'@'+n.qs.toFixed(3); if(seen.has(k)) return false; seen.add(k); return true; }); }
  const patOpts=v=>Object.entries(Harm.PATTERNS).filter(([id])=>id!=='none').map(([id,p])=>`<option value="${id}" ${id===v?'selected':''}>${esc(p.zh)}</option>`).join('');
  function segRender(){ const box=$('chSegs');
    box.innerHTML=CH.segs.map((g,i)=>`<div class="chseg" data-i="${i}">第 <input type="number" min="1" value="${g.a}" data-k="a"> 至 <input type="number" min="1" value="${g.b}" data-k="b"> 小節 <select data-k="pat">${patOpts(g.pat)}</select><button class="btn" data-x="1" title="刪除呢段">✕</button><button class="btn" data-pv="1">▶</button></div>`).join('')||'<div class="muted">（未分段：全首用同一個伴奏型）</div>';
    box.querySelectorAll('.chseg').forEach(row=>{ const g=CH.segs[+row.dataset.i];
      row.querySelectorAll('[data-k]').forEach(el=>el.onchange=()=>{ const k=el.dataset.k; g[k]=k==='pat'?el.value:Math.max(1,Math.round(+el.value||1)); if(g.b<g.a) [g.a,g.b]=[g.b,g.a]; });
      row.querySelector('[data-x]').onclick=()=>{ CH.segs.splice(+row.dataset.i,1); segRender(); };
      row.querySelector('[data-pv]').onclick=()=>playSpan((g.a-1)*I.B, Math.min(endQ(), g.b*I.B)); }); }
  function segAuto(){ const B=I.B, nb=I.nb, L=nb>=24?8:4, groups=[];
    for(let b=0;b<nb;b+=L){ const ns=I.notes.filter(n=>n.qs>=b*B-1e-6 && n.qs<(b+L)*B-1e-6); if(!ns.length){ groups.push({b, sc:null}); continue; }
      const avg=ns.reduce((t,n)=>t+n.pitch*(n.qe-n.qs),0)/ns.reduce((t,n)=>t+(n.qe-n.qs),0); groups.push({b, sc:avg}); }
    const vals=groups.map(g=>g.sc).filter(x=>x!=null).sort((x,y)=>x-y); const cut=vals[Math.floor(vals.length*0.6)]??99;
    const lyr=I.compound||I.B===3?'arp':'jay8', hot=I.compound||I.B===3?'b1585':'pop8'; CH.segs=[]; $('chPat').value=lyr;   // 全首 = 抒情；分段只寫激昂嗰幾段同結尾
    for(const g of groups){ if(g.sc==null || g.sc<cut) continue; const a=g.b+1, b=Math.min(nb, g.b+L); const last=CH.segs[CH.segs.length-1];
      if(last && last.b===a-1) last.b=b; else CH.segs.push({a,b,pat:hot}); }
    if(nb>1){ const t=CH.segs[CH.segs.length-1]; if(t && t.b===nb){ if(t.a<nb) t.b=nb-1; else CH.segs.pop(); } CH.segs.push({a:nb,b:nb,pat:'hold'}); }
    segRender(); $('chMsg').textContent=`全首用「${Harm.PATTERNS[lyr].zh}」；旋律最高嗰 ${CH.segs.length-1} 段（多數係副歌）用「${Harm.PATTERNS[hot].zh}」；最尾一小節長音。可以逐段改。`; }
  function hl(q){ document.querySelectorAll('.chbar.play').forEach(x=>x.classList.remove('play')); if(q<0){ if(!CH.kbEdit && kb){ kb.marks=new Map(); kb.draw(); } return; } kbFollow(q); const b=Math.floor(q/I.B); const el=$('chGrid').children[b]; if(el) el.classList.add('play'); }
  function spanNotes(a, b){ const pat=$('chPat').value==='none'&&!CH.segs.length?'hold':$('chPat').value;
    let acc=accNotes(pat);
    if(window.VoicingV2 && VoicingV2.applyPreviewPedal) acc=VoicingV2.applyPreviewPedal(acc, events(), bar=>patAt(bar,pat), I.B);
    const ns=I.notes.filter(n=>n.qe>a && n.qs<b).map(n=>({pitch:n.pitch, qs:Math.max(a,n.qs), qe:Math.min(b,n.qe), vel:90}))
      .concat(acc.filter(n=>n.qe>a && n.qs<b).map(n=>({...n, qs:Math.max(a,n.qs), qe:Math.min(b,n.qe)})));
    { const bpm=+$('bpm').value||I.bpm, spq=60/bpm; rollMark(ns.filter(n=>n.orn==='arpeggio')).forEach((off,n)=>{ n.qs+=off/spq; }); }
    return ns; }
  function playSpan(a, b){ const ns=spanNotes(a,b); if(ns.length){ CH.playNs=ns; Preview.play(ns, +$('bpm').value||I.bpm, hl); } }

  /* ---- ✨ 美化和弦：Beau.run 一步步加靚；可以前後對比、返去美化前 ---- */
  const ptsSig=pts=>pts.map(p=>p.q.toFixed(3)+':'+p.root+p.suf+'/'+p.bass).sort().join(' ');
  function bzOpts(){ return {key:CH.key, keyAt, B:I.B, beatQ:I.beatQ, strongQ:I.strongQ, strict:$('chStrict').checked, depth:+$('bzDepth').value,
    steps:{ext:$('bzExt').checked, sus:$('bzSus').checked, bass:$('bzBass').checked, sec:$('bzSec').checked, dim:$('bzDim').checked, bor:$('bzBor').checked, sub:$('bzSub').checked, sect:$('bzSect').checked}}; }
  const SUF_ZH={add9:'加九 add9', madd9:'小三加九', maj7:'大七 maj7', m7:'小七 m7', '7':'屬七 7', '9':'屬九 9', '13':'13', maj9:'大九 maj9', m9:'小九 m9', m11:'小十一 m11', '6':'六 6', '6/9':'六九 6/9', m6:'小六 m6', m7b5:'半減七', '7b9':'7♭9'};
  function bzWhy(g){ const nm2=c=>cName({...c, q0:g.q0}), tg=g.tgt?nm2(g.tgt):'';
    switch(g.why){ case 'ext': return '加色彩音（'+(SUF_ZH[g.to[0].suf]||g.to[0].suf)+'）';
      case 'sus': return '掛四再解決（前半 sus4、後半還原）'; case 'bass': return g.to.length>1?'低音落一級（前半原位、後半 slash）':'轉位：低音一步步行';
      case 'sec': return '副屬和弦：帶去 '+tg; case 'dom': return '加屬七推返主和弦 '+tg; case 'iiV': return '相關 ii–V：帶去 '+tg;
      case 'dim': return '經過減七：低音半音行去 '+tg; case 'bor': return '借用小調 IVm（IV → iv → I）'; case 'sub': return g.note||'重複樂句換和弦'; }
    return g.why; }
  function beautify(){ prep(); if(!CH.pts.length){ $('bzMsg').textContent='未有和弦：先撳「🎼 按樂理自動配」、「AI 配」或者逐格揀，再美化。'; return; }
    // 撳完美化之後冇改過 → 由美化前嗰版重新做（換深淺 / 選項再撳，唔會越疊越多）
    const base=(CH.bz && CH.bz.after===ptsSig(CH.pts))?CH.bz.before:CH.pts.map(p=>({...p}));
    const res=Beau.run(events(base), I.notes, bzOpts());
    const nb={}; for(const g of res.log) nb[g.why]=(nb[g.why]||0)+1;
    if(!res.log.length){ CH.pts=base.map(p=>({...p})); render(); $('bzMsg').textContent='呢版已經好靚，冇得再加（可以試「濃」或者剔多啲選項）。'; $('bzLog').hidden=true; return; }
    const old=new Map(base.map(p=>[p.q.toFixed(3),p]));
    CH.pts=res.evs.map(e=>{ const o0=old.get(e.q0.toFixed(3)), same=o0 && o0.root===e.root && o0.suf===e.suf && o0.bass===e.bass;
      return same?{...o0}:{q:e.q0, root:e.root, suf:e.suf, bass:e.bass, src:'beau', vo:o0&&o0.root===e.root?o0.vo:undefined}; });
    CH.bz={before:base.map(p=>({...p})), after:ptsSig(CH.pts), log:res.log};
    $('chColor').checked=true; CH.sel=null; $('chPop').hidden=true; render();
    const Z={ext:'色彩音',sus:'sus4',bass:'低音',sec:'副屬',dom:'屬七',iiV:'ii–V',dim:'經過減七',bor:'借用 IVm',sub:'換和弦'};
    $('bzMsg').textContent=`美化咗 ${res.log.length} 處（${Object.entries(nb).map(([k,v])=>Z[k]+' '+v).join('、')}）。粉紅字 = 改咗嘅；「伴奏彈埋色彩音」已經開咗，試聽先聽到 9 / 11。`;
    bzLogRender(); }
  // 每粒原本嘅和弦一行：原本 → 美化後（嗰段時間入面嘅和弦），後面寫用咗咩手法
  function bzLogRender(){ const box=$('bzLog'); if(!CH.bz||!CH.bz.log.length){ box.hidden=true; return; } box.hidden=false;
    const A=events(CH.bz.before), Bv=events(), sig=e=>e.root+'|'+e.suf+'|'+e.bass, rows=[];
    for(const e of A){ const fin=Bv.filter(x=>x.q0<e.q1-1e-6 && x.q1>e.q0+1e-6), same=fin.length===1 && sig(fin[0])===sig(e); if(same) continue;
      const why=[...new Set(CH.bz.log.filter(g=>g.q0>=e.q0-1e-6 && g.q0<e.q1-1e-6).map(bzWhy))];
      rows.push({e, fin, why}); }
    box.innerHTML=`<div class="muted">改咗 ${rows.length} 粒（撳小節號碼試聽嗰兩小節）：</div>`+rows.map(({e,fin,why})=>{ const bar=Math.floor(e.q0/I.B+1e-9), beat=+((e.q0-bar*I.B)/I.beatQ+1).toFixed(2);
      return `<div><span class="go" data-b="${bar}">第 ${bar+1} 小節${beat!==1?'第 '+beat+' 拍':''}</span>：${esc(cName(e))} → <b>${fin.map(x=>esc(cName(x))).join(' → ')}</b>　<span class="muted">${esc(why.join('；'))}</span></div>`; }).join('');
    box.querySelectorAll('.go').forEach(el=>el.onclick=()=>{ const b=+el.dataset.b; $('chFrom').value=b+1; playSpan(b*I.B, Math.min(endQ(), (b+2)*I.B)); }); }
  function bzAB(){ if(!CH.bz){ $('bzMsg').textContent='未美化：先撳「✨ 美化」。'; return; }
    const a=Math.max(0,Math.min(I.nb-1,(+$('chFrom').value||1)-1))*I.B, b=Math.min(endQ(), a+4*I.B), gap=I.B, keep=CH.pts;
    let A, Bn; try{ CH.pts=CH.bz.before; A=spanNotes(a,b); } finally{ CH.pts=keep; } Bn=spanNotes(a,b).map(n=>({...n, qs:n.qs+(b-a)+gap, qe:n.qe+(b-a)+gap}));
    const ns=A.concat(Bn); if(!ns.length) return; CH.playNs=null;
    $('bzMsg').textContent=`▶ 第 ${a/I.B+1}–${b/I.B} 小節：先播「美化前」，停一停，再播「美化後」。`;
    Preview.play(ns, +$('bpm').value||I.bpm, q=>{ if(q<0){ hl(-1); return; } hl(q>=b+gap-1e-6?q-(b-a)-gap:q); }); }
  function bzBack(){ if(!CH.bz){ $('bzMsg').textContent='未美化過。'; return; } Preview.stop(); CH.pts=CH.bz.before.map(p=>({...p})); CH.bz=null; render(); bzLogRender(); $('bzMsg').textContent='返咗去美化前嘅和弦。'; }
  // 同一刻開始嘅伴奏和弦（2 粒或以上）：由低至高每粒遲 35 毫秒
  function rollMark(ns){ const m=new Map(), g=new Map(); for(const n of ns){ const k=n.qs.toFixed(3); if(!g.has(k)) g.set(k,[]); g.get(k).push(n); }
    for(const v of g.values()) if(v.length>=2) v.sort((a,b)=>a.pitch-b.pitch).forEach((n,i)=>m.set(n,i*0.035)); return m; }
  function apply(){
    if(!CH.pts.length){ $('chMsg').textContent='未有和弦：先撳「按樂理自動配」、「AI 配」或者逐格揀。'; return; }
    const cel=$('chPlace').value==='cello';
    Preview.stop(); const evs=events(), key=CH.key, B=I.B, sp=spellOf(key);
    if(!CH.backup) CH.backup={tracks:S.tracks.map(t=>({...t, notes:t.notes.map(n=>({...n}))})), chords:S.chordOverride, chordB:S.chordB};
    const per=[]; for(const e of evs){ const bar=Math.floor(e.q0/B+1e-9), k2=keyAt(e.q0), sp2=spellOf(k2); const rs=sp2.root(e.root,k2.fifths,e.suf), bs=e.bass!==e.root?sp2.rel(rs,e.bass-e.root,e.bass):null;
      (per[bar]=per[bar]||[]).push({step:Math.round((e.q0-bar*B)*4), root:e.root, suf:e.suf, kind:Arranger.KIND[e.suf]||'major', pcs:Arranger.chordPcs(e.root,e.suf), bass:bs?e.bass:null, rs, bs, name:cName(e)}); }
    const pat=cel?'cello':$('chPat').value, place=$('chPlace').value;
    const segKeep=CH.segs; if(cel) CH.segs=[];
    const markRoll=list=>{ return list; const g=new Map(); for(const n of list){ const k=(n.qs??n.s/4).toFixed(3); if(!g.has(k)) g.set(k,[]); g.get(k).push(n); } for(const v of g.values()) if(v.length>=3) v.forEach(n=>n.orn='arpeggio'); return list; };
    if(S.scratch){ // 自己寫嘅譜：直接寫入（Ctrl+Z / 編輯譜「復原」可以還原）
      Ed.snap(); const a=S.arr; a.chords=Array.from({length:a.totalBars},(_,b)=>per[b]||[]); let m2='和弦名已經寫上樂譜。';
      if(pat!=='none'||CH.segs.length){ const acc=markRoll(accNotes(pat).map(n=>({id:Core.nextId(), pitch:n.pitch, s:Math.round(n.qs*4), e:Math.max(Math.round(n.qs*4)+1, Math.round(n.qe*4)), vel:n.vel||70, orn:n.orn})));
        if(cel){ const pt=mkPart('cello'); pt.notes=acc; (a.parts=a.parts||[]).push(pt); m2+=' 加咗一行大提琴伴奏。'; }
        else if(place==='lh'){ a.lh=acc; m2+=' 左手寫咗伴奏。'; } else { const pt=mkPart('piano2'); pt.label='伴奏'; pt.short='伴'; pt.clef='bass'; pt.notes=acc; (a.parts=a.parts||[]).push(pt); m2+=' 伴奏加咗做獨立一行。'; } }
      if(!cel && window.VoicingV2 && VoicingV2.isSmartPedalEnabled && VoicingV2.isSmartPedalEnabled()){ const peds=VoicingV2.buildSmartPedal(evs, bar=>patAt(bar,pat), B); if(peds.length){ a.pedal=peds.map(p=>({down:Math.round(p.startQ*4), up:Math.round(p.endQ*4)})); S.pedal=peds.map(p=>({start:p.startQ*60/a.bpm, end:p.endQ*60/a.bpm})); } }
      CH.segs=segKeep; Ed.changed(); $('chMsg').textContent=m2; $('chDlg').hidden=true; $('chPop').hidden=true; flashT(m2+'（唔啱可以撳編輯譜「↶ 復原」）'); return; }
    let tracks=CH.backup.tracks.map(t=>({...t, notes:t.notes.map(n=>({...n}))}));
    let msg='和弦名已經寫上樂譜，原本嘅音一粒都冇郁。';
    if(pat!=='none'||CH.segs.length){
      const toSec=q=>S.an.tOf(q);
      const acc=markRoll(accNotes(pat).map(n=>({pitch:n.pitch, start:toSec(n.qs), end:toSec(n.qe), velocity:n.vel, qs:n.qs, qe:n.qe, hand:'l', orn:n.orn})));
      if(cel){ tracks.push({name:'Cello', zh:'大提琴', program:42, role:'staff', isAcc:true, notes:acc.map(n=>({...n, hand:undefined}))}); msg='和弦名已經寫上，加咗一行大提琴伴奏（原譜冇郁）。'; }
      else if(place==='lh'){
        const piano=tracks.filter(t=>t.role==='piano'||t.role==='both'||t.role==='rh');
        const handed=piano.every(t=>t.notes.every(n=>n.hand));
        if(handed){ for(const t of piano) t.notes=t.notes.filter(n=>n.hand!=='l'); tracks.push({name:'Accompaniment', zh:'伴奏（左手）', program:0, role:'piano', isAcc:true, notes:acc}); msg='和弦名已經寫上；原本左手換咗做新伴奏（右手旋律冇郁，撳「↩ 還原原譜」可以攞返原本左手）。'; }
        else { tracks.push({name:'Accompaniment', zh:'伴奏', program:0, role:'staff', isAcc:true, notes:acc}); msg='呢份譜分唔到左右手，所以伴奏加咗做獨立一行，原譜冇郁。'; }
      } else { tracks.push({name:'Accompaniment', zh:'伴奏', program:0, role:'staff', isAcc:true, notes:acc}); msg='和弦名已經寫上，伴奏加咗做獨立一行「伴奏」，原譜一粒音都冇郁。'; }
    }
    if(!cel && (pat!=='none'||CH.segs.length) && window.VoicingV2 && VoicingV2.isSmartPedalEnabled && VoicingV2.isSmartPedalEnabled()){ const peds=VoicingV2.buildSmartPedal(evs, bar=>patAt(bar,pat), B); if(peds.length) S.pedal=peds.map(p=>({start:S.an.tOf(p.startQ), end:S.an.tOf(p.endQ)})); }
    CH.segs=segKeep; S.chordOverride=per; S.chordB=B;
    loadTracks(tracks, true);
    $('chMsg').textContent=msg; $('chDlg').hidden=true; $('chPop').hidden=true;
    $('tstat').textContent=$('tstat').textContent+' · 已配和弦';
  }
  function undo(){ if(!CH.backup){ $('chMsg').textContent='未改過份譜。'; return; } Preview.stop();
    S.chordOverride=CH.backup.chords||null; S.chordB=CH.backup.chordB; const tr=CH.backup.tracks; CH.backup=null; loadTracks(tr, true); $('chMsg').textContent='已經還原返原本份譜。'; }

  function open(){
    if(!S.arr){ alert('先匯入樂譜 / MIDI、哼歌或者撳「示範」。'); return; }
    I=info(); if(!I || I.notes.length<2){ alert('搵唔到旋律。'); return; }
    if(!$('chKey').options.length){
      for(const mode of ['major','minor']) for(let t=0;t<12;t++){ const k=keyObj(t,mode); $('chKey').innerHTML+=`<option value="${t}:${mode}">${k.name.replace(/m$/,'')} ${mode==='minor'?'小調':'大調'}</option>`; }
      $('chPreset').innerHTML=['triad','pop','jay','rnb','jazz','cn'].map(id=>`<option value="${id}">${Harm.PRESETS[id].name}</option>`).join('');
      $('chGenre').innerHTML=['Religious Music','Pop','Folk','Rock','Classical','Country','Jazz','R&B, Funk & Soul','Blues','Soundtrack'].map(g=>`<option value="${g}">${GENRE_ZH[g]}</option>`).join('');
      $('chDecade').innerHTML=ChordAI.DECADES.map(d=>`<option value="${d}" ${d===2000?'selected':''}>${d}s</option>`).join('');
      $('chPat').innerHTML=Object.entries(Harm.PATTERNS).map(([id,p])=>`<option value="${id}">${p.zh}</option>`).join('');
    }
    const sig=I.notes.length+'|'+I.B+'|'+(I.notes[0]&&I.notes[0].pitch)+'|'+S.title;
    if(CH.sig!==sig){ CH.sig=sig; CH.pts=[]; CH.sel=null; CH.backup=null; CH.vers=null; CH.bz=null; $('bzLog').hidden=true; $('bzMsg').textContent=''; CH.keepUser=null; CH.verSel=0; CH.segs=[]; $('chFrom').value=1; renderVers();
      // 用返譜上面已經有嘅和弦（例如之前配過）
      $('chKey').value=I.key.tonic+':'+I.key.mode; $('chRate').value=I.B===4&&!I.compound?'half':'bar'; $('chPreset').value='triad'; $('chStrict').checked=true; $('chPat').value='rolled';
      const hasLH=(S.tracks||[]).some(t=>(t.role==='piano'||t.role==='both'||t.role==='rh') && t.notes.some(n=>n.hand==='l'));
      $('chPlace').value=hasLH?'staff':'lh';
      if(S.chordOverride){ prep(); S.chordOverride.forEach((list,b)=>(list||[]).forEach(c=>{ if(c && !c.carried) CH.pts.push({q:b*I.B+c.step/4, root:c.root, suf:c.suf, bass:c.bass??c.root, src:'user'}); })); }
      else if(S.importChords && S.importChords.length){ prep(); let last=null; for(const h of S.importChords){ if(last && last.root===h.root && last.suf===h.suf && last.bass===h.bass) continue; CH.pts.push({q:h.q, root:h.root, suf:h.suf, bass:h.bass, src:'user'}); last=h; }
        setTimeout(()=>{ $('chMsg').textContent=`用咗份譜本身寫住嘅 ${CH.pts.length} 粒和弦（藍字）；想 AI 重新配就撳「🧹 清除和弦」先。`; },0); } }
    segRender(); $('chFrom').max=I.nb; libCache=null; libRender();
    prep(); $('chInfo').textContent=`旋律 ${I.notes.length} 粒音・${I.nb} 小節・${I.meterTxt}・♩=${Math.round(I.bpm)}。灰底 = 重拍；粗體 = 重拍音（配嘅和弦一定要包含佢）。`;
    $('chMsg').textContent=''; render(); $('chDlg').hidden=false;
  }
  $('btnChord').onclick=open;
  $('arrToChord').onclick=()=>{ hqStopSafe(); $('arrDlg').hidden=true; open(); };
  function hqStopSafe(){ try{ Preview.stop(); }catch(e){} }
  $('chClose').onclick=()=>{ Preview.stop(); $('chDlg').hidden=true; $('chPop').hidden=true; };
  $('chAuto').onclick=()=>{ CH.seed=11; auto(); };
  $('chAIGo').onclick=aiFill;
  $('bzGo').onclick=beautify; $('bzAB').onclick=bzAB; $('bzBack').onclick=bzBack;
  $('chClear').onclick=()=>{ CH.pts=[]; CH.vers=null; CH.keepUser=null; $('chPop').hidden=true; renderVers(); render(); };
  for(const id of ['chKey','chPreset','chStrict']) $(id).onchange=()=>{ prep(); render(); };
  $('chRate').onchange=()=>{ prep(); render(); };
  $('chPlay').onclick=()=>playSpan(Math.max(0,Math.min(I.nb-1,(+$('chFrom').value||1)-1))*I.B, endQ());
  $('chSegAdd').onclick=()=>{ const last=CH.segs[CH.segs.length-1], a=last?Math.min(I.nb,last.b+1):1; CH.segs.push({a, b:Math.min(I.nb,a+3), pat:$('chPat').value==='none'?'jay8':$('chPat').value}); segRender(); };
  $('chSegAuto').onclick=segAuto; $('chSegClr').onclick=()=>{ CH.segs=[]; segRender(); };
  $('chXlsx').onclick=()=>xlsxExport().catch(err=>{ $('chMsg').textContent='匯出唔到：'+err.message; });
  $('chXlsxIn').onchange=async()=>{ const f=$('chXlsxIn').files[0]; $('chXlsxIn').value=''; if(f) try{ await xlsxImport(f); }catch(err){ $('chMsg').textContent='讀唔到呢個檔：'+err.message; } };
  $('chStop').onclick=()=>{ Preview.stop(); hl(-1); };
  $('chApply').onclick=apply; $('chUndo').onclick=undo;
  $('chKbHide').onclick=()=>{ const m=$('chKb').classList.toggle('min'); $('chKbHide').textContent=m?'顯示琴鍵':'收埋琴鍵'; if(!m && kb) kb.draw(); };
  $('chKbPlay').onclick=()=>{ if(CH.kbEdit) kbPlay([...CH.kbEdit.set]); };
  $('chKbClr').onclick=()=>{ if(CH.kbEdit){ CH.kbEdit.set.clear(); kbRefresh(); } };
  $('chKbUse').onclick=()=>{ if(!CH.kbEdit) return; const ps=[...CH.kbEdit.set]; const ex=identify(ps); if(ex.length) kbApply(ex[0], ps); };
  $('chLearn').onclick=learnNow; $('chLibMgr').onclick=()=>{ const b=$('chLibBox'); b.hidden=!b.hidden; libRender(); }; $('chUseLib').onchange=()=>{ libCache=null; };
  $('chCello').onclick=()=>{ if(!CH.pts.length){ if($('chPreset').value!=='triad') $('chPreset').value='triad'; auto(); } $('chPlace').value='cello'; apply(); };
  $('chAIFile').onchange=async()=>{ const f=$('chAIFile').files[0]; if(!f) return; try{ await ChordAI.load(m=>{ $('chMsg').textContent=m; }, f); $('chAIFileL').hidden=true; $('chMsg').textContent='AI 模型載入咗。'; }catch(e){ $('chMsg').textContent='模型載入唔到：'+e.message; } };
  return {open, get state(){ return CH; }, auto, aiFill, events:(p)=>events(p), info:()=>I, render, prep, keyAt, cName, slotQ, setAt, playSpan, openPick, spanNotes, endQ, hl, ptsSig, bzLogRender, _kb:{tap:m=>kbTap(m), cands:(ps,q)=>kbCands(ps,q), identify}};
})();

/* ===================== 🎸 和弦分析（似 Chord AI）===================== */
const ChordScan=(()=>{
  const MODEL='models/btc-chord-large-voca.onnx';
  let sess=null, file=null, url=null, res=null, raf=0;
  const mod=(a,n)=>((a%n)+n)%n;
  const SH=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'], FL=['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const SIMPLE=suf=>['m','m6','m7','mmaj7'].includes(suf)?'m':['dim','dim7','m7b5'].includes(suf)?'dim':'';
  function msg(t){ $('caMsg').textContent=t; }
  async function loadModel(f){
    if(sess) return sess; await ModelFetch.ensureOrt();
    const buf=f? await f.arrayBuffer() : await ModelFetch.get(MODEL, [], ' 和弦辨識模型（13 MB，第一次先要）', msg);
    msg('啟動和弦辨識模型…'); sess=await ort.InferenceSession.create(new Uint8Array(buf), {executionProviders:['wasm']}); return sess; }
  async function decode(f){
    const ab=await decodeAny(f);
    const len=Math.ceil(ab.duration*ChordRec.SR); const oc=new OfflineAudioContext(1, len, ChordRec.SR);
    const src=oc.createBufferSource(); src.buffer=ab; src.connect(oc.destination); src.start(); const out=await oc.startRendering();
    return {y:out.getChannelData(0), dur:ab.duration}; }
  async function analyse(){
    if(!file){ msg('先揀一首歌（mp3、m4a、wav、WhatsApp 語音、mp4 影片都得）。'); return; }
    $('caGo').disabled=true;
    try{
      await loadModel();
      msg('解碼音頻…'); const {y,dur}=await decode(file);
      if(dur>15*60) throw new Error('首歌太長（最多 15 分鐘）');
      const t0=performance.now();
      const feat=await ChordRec.features(y, async p=>{ msg(`分析頻譜… ${Math.round(p*100)}%`); await new Promise(r=>setTimeout(r,0)); });
      let n=0; const total=Math.ceil(feat.length/108);
      const logits=await ChordRec.run(feat, async x=>{ msg(`AI 認和弦… ${Math.round(++n/total*100)}%`); const o=await sess.run({feature:new ort.Tensor('float32',x,[1,108,144])}); return Object.values(o)[0].data; });
      const segs=ChordRec.segments(ChordRec.smooth(logits, 4)).filter(g=>g.t0<dur);
      const key=ChordRec.key(segs);
      res={segs, key, dur, name:file.name}; $('caTr').value='0';
      msg(`完成（${Math.round((performance.now()-t0)/1000)} 秒）：${segs.filter(g=>!g.none).length} 個和弦。撳 ▶ 播放，上面會跟住顯示而家同下一粒和弦；撳任何一粒可以跳去嗰度。`);
      render(); }
    catch(e){ console.error(e); msg('分析唔到：'+e.message); if(e.noModel) $('caFileL').hidden=false; }
    finally{ $('caGo').disabled=false; } }
  /* ---- 顯示 ---- */
  const tr=()=>+$('caTr').value||0;
  function nameOf(g){ if(g.none) return 'N.C.'; if(g.x) return '?'; const k=res.key, flats=k && [5,10,3,8,1].includes(mod(k.mode==='minor'?k.tonic+3:k.tonic,12));
    const r=mod(g.root+tr(),12), suf=$('caSimple').checked?SIMPLE(g.suf):g.suf; return (flats?FL:SH)[r]+(Arranger.SUF_DISP[suf]??suf); }
  function keyName(){ const k=res.key; if(!k) return '—'; const t=mod(k.tonic+tr(),12), flats=[5,10,3,8,1].includes(mod(k.mode==='minor'?t+3:t,12)); return (flats?FL:SH)[t]+(k.mode==='minor'?' 小調':' 大調'); }
  function bars(){ // 有同一首歌轉錄出嚟嘅樂譜 → 按小節分；否則按時間
    if(S.arr && S.an && !S.an.linear && S.audioFile===file){ const B=S.arr.B; return seg=>Math.floor(S.an.qOf(seg.t0)/B+1e-6); } return null; }
  function render(){
    $('caClose2Row').hidden=!!res; if(!res){ $('caOut').hidden=true; return; } $('caOut').hidden=false; $('caKey').textContent=keyName();
    const segs=res.segs.filter(g=>g.t1-g.t0>=0.25 || g.none), bar=bars(); let h='', lastBar=-1;
    segs.forEach((g,i)=>{ const b=bar?bar(g):null; if(bar && b!==lastBar){ h+=`<span class="cabar">${b+1}</span>`; lastBar=b; }
      h+=`<button class="cachip ${g.none?'none':''}" data-i="${res.segs.indexOf(g)}" style="min-width:${Math.max(44,Math.min(160,(g.t1-g.t0)*24))}px"><b>${nameOf(g)}</b><small>${fmt(g.t0)}</small></button>`; });
    $('caList').innerHTML=h;
    $('caList').querySelectorAll('.cachip').forEach(b=>b.onclick=()=>{ const g=res.segs[+b.dataset.i]; $('caAudio').currentTime=g.t0+0.01; if($('caAudio').paused) $('caAudio').play(); });
    $('caWrite').hidden=!bar; tick(true); }
  function piano(g){ // 細鋼琴圖：和弦音（由低音開始，一個八度半內）
    if(!g || g.none || g.x) return ''; const r=mod(g.root+tr(),12), suf=$('caSimple').checked?SIMPLE(g.suf):g.suf; const pcs=Arranger.chordPcs(r,suf);
    const notes=[]; let p=48+r; notes.push(p); for(const pc of pcs.slice(1)){ let x=p+1; while(mod(x,12)!==pc) x++; notes.push(x); p=x; }
    const W=14, white=[0,2,4,5,7,9,11]; let svg='', x=0; const lo=48, hi=48+24+11;
    for(let m=lo;m<=hi;m++) if(white.includes(mod(m,12))){ svg+=`<rect x="${x}" y="0" width="${W}" height="54" rx="2" fill="${notes.includes(m)?'#1fb58f':'#fff'}" stroke="#9aa3ad"/>`; x+=W; }
    x=0; for(let m=lo;m<=hi;m++){ if(white.includes(mod(m,12))){ x+=W; continue; } svg+=`<rect x="${x-W*0.32}" y="0" width="${W*0.64}" height="34" rx="2" fill="${notes.includes(m)?'#0e8a6b':'#222'}"/>`; }
    return `<svg viewBox="0 0 ${x} 56" width="${x}" height="56">${svg}</svg>`; }
  let lastIdx=-2;
  function tick(force){ if(!res) return; const t=$('caAudio').currentTime||0; const i=res.segs.findIndex(g=>t>=g.t0 && t<g.t1);
    if(i!==lastIdx || force){ lastIdx=i; const g=res.segs[i], nx=res.segs.slice(i+1).find(x=>!x.none && x.t1-x.t0>=0.25);
      $('caNow').innerHTML=`<b>${g?nameOf(g):'—'}</b><small>下一粒：${nx?nameOf(nx):'—'}</small>`; $('caPiano').innerHTML=piano(g);
      document.querySelectorAll('.cachip.on').forEach(x=>x.classList.remove('on')); const el=document.querySelector(`.cachip[data-i="${i}"]`); if(el){ el.classList.add('on'); if(!force) el.scrollIntoView({block:'nearest',inline:'center'}); } }
    if(!$('caAudio').paused) raf=requestAnimationFrame(()=>tick(false)); }
  function text(){ const segs=res.segs.filter(g=>g.t1-g.t0>=0.25), bar=bars(); const lines=[`${res.name}　調：${keyName()}${tr()?`（移調 ${tr()>0?'+':''}${tr()}）`:''}`];
    if(bar){ const by=new Map(); for(const g of segs){ const b=bar(g); if(!by.has(b)) by.set(b,[]); const l=by.get(b); const n=nameOf(g); if(l[l.length-1]!==n) l.push(n); }
      const ks=[...by.keys()].sort((a,b)=>a-b); for(let i=0;i<ks.length;i+=4) lines.push(ks.slice(i,i+4).map(k=>by.get(k).join(' ')).join(' | ')); }
    else { let line=[]; for(const g of segs){ line.push(`[${fmt(g.t0)}] ${nameOf(g)}`); if(line.length===8){ lines.push(line.join('  ')); line=[]; } } if(line.length) lines.push(line.join('  ')); }
    return lines.join('\n'); }
  function writeScore(){ const bar=bars(); if(!bar) return; const B=S.arr.B, key=S.arr.key, f=key.fifths, tm=((f*7)%12+12)%12, diat=new Set([0,2,4,5,7,9,11].map(i=>(i+tm)%12));
    const per=[]; for(const g of res.segs){ if(g.none||g.x||g.t1-g.t0<0.25) continue; const q=Math.max(0,S.an.qOf(g.t0)), b=Math.floor(q/B+1e-6), step=Math.max(0,Math.round((q-b*B)*4));
      const suf=$('caSimple').checked?SIMPLE(g.suf):g.suf, rs=Core.chordRootSpell(g.root,f,diat), nm=x=>x.step+(x.alter===1?'#':x.alter===-1?'b':'');
      const l=(per[b]=per[b]||[]); if(l.length && l[l.length-1].root===g.root && l[l.length-1].suf===suf) continue; if(l.some(c=>c.step===step)) continue;
      l.push({step, root:g.root, suf, kind:Arranger.KIND[suf]||'major', pcs:Arranger.chordPcs(g.root,suf), bass:null, rs, bs:null, name:nm(rs)+(Arranger.SUF_DISP[suf]??suf)}); }
    S.chordOverride=per; S.chordB=S.opts.B; rearrange(true); msg('已經將和弦名寫上樂譜（同轉錄出嚟嘅小節對齊）。'); }
  async function setFile(f){ file=f; res=null; if(url) URL.revokeObjectURL(url); let pf=f; try{ pf=await ensurePlayable(f); }catch(e){} url=URL.createObjectURL(pf); $('caAudio').src=url; $('caName').textContent=f.name; $('caOut').hidden=true; msg('撳「開始分析」。'); }
  function open(){ $('caDlg').hidden=false; if(S.audioFile && S.audioFile!==file && S.audioFile.name) setFile(S.audioFile); else if(!file) msg('揀一首歌（mp3、m4a、wav、WhatsApp 語音、mp4 影片都得）。'); }
  $('btnScan').onclick=open; $('btnScanJob').onclick=()=>{ if(S.audioFile) setFile(S.audioFile); open(); };
  $('caPick').onchange=()=>{ const f=$('caPick').files[0]; if(f) setFile(f); };
  $('caGo').onclick=analyse;
  $('caClose').onclick=()=>{ $('caAudio').pause(); $('caDlg').hidden=true; };
  $('caAudio').onplay=()=>{ cancelAnimationFrame(raf); tick(false); }; $('caAudio').onseeked=()=>tick(true);
  $('caSimple').onchange=render; $('caTr').onchange=render;
  $('caCopy').onclick=()=>{ const t=text(); try{ navigator.clipboard.writeText(t); msg('已經複製和弦表。'); }catch(e){ msg(t); } };
  $('caSave').onclick=()=>{ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text()],{type:'text/plain'})); a.download=(res.name||'song').replace(/\.[^.]+$/,'')+' 和弦.txt'; a.click(); };
  $('caWrite').onclick=writeScore;
  $('caFile').onchange=async()=>{ const f=$('caFile').files[0]; if(!f) return; try{ await loadModel(f); $('caFileL').hidden=true; msg('模型載入咗，撳「開始分析」。'); }catch(e){ msg('模型載入唔到：'+e.message); } };
  return {open, get result(){ return res; }, analyse, setFile};
})();

/* ===================== 🎹 彈琴模式 ＋ ⌨️ 鍵盤輸入（編輯五線譜）===================== */
// 一行可以左右捲、可以調闊窄嘅鋼琴（canvas）。手指 / 滑鼠可以同時撳幾粒、喺琴鍵上面滑（glissando）。
const WHITE_PC=[0,2,4,5,7,9,11];
const isWhite=m=>WHITE_PC.includes(((m%12)+12)%12);
const NOTE_NM=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const pianoName=m=>NOTE_NM[((m%12)+12)%12]+(Math.floor(m/12)-1);
class PianoRow{
  constructor(host, o){
    this.o=Object.assign({lo:21, hi:108, start:48, whiteW:44, labels:true, height:200, onDown:()=>{}, onUp:()=>{}, keyLabels:null, theme:'dark'}, o);
    this.whites=[]; for(let m=this.o.lo;m<=this.o.hi;m++) if(isWhite(m)) this.whites.push(m);
    this.idx=Math.max(0,this.whites.indexOf(this.o.start)); this.down=new Map(); this.ptr=new Map(); this.marks=new Map();
    host.classList.add('prow'); host.innerHTML='<div class="pstrip"><button class="pnav" data-d="-7">◀</button><canvas class="pmini"></canvas><button class="pnav" data-d="7">▶</button></div><canvas class="pkeys"></canvas>';
    this.host=host; this.mini=host.querySelector('.pmini'); this.cv=host.querySelector('.pkeys');
    host.querySelectorAll('.pnav').forEach(b=>b.onclick=()=>this.scroll(+b.dataset.d));
    const pick=e=>{ const r=this.mini.getBoundingClientRect(); const f=(e.clientX-r.left)/r.width; this.idx=Math.round(f*this.whites.length-this.visible()/2); this.clamp(); this.draw(); };
    this.mini.onpointerdown=e=>{ this.mini.setPointerCapture(e.pointerId); pick(e); this.mini.onpointermove=pick; };
    this.mini.onpointerup=this.mini.onpointercancel=()=>{ this.mini.onpointermove=null; };
    const kd=e=>{ e.preventDefault(); this.cv.setPointerCapture(e.pointerId); const k=this.hit(e); if(k) this.press(e.pointerId,k.m,k.v); };
    const km=e=>{ if(!this.ptr.has(e.pointerId)) return; const k=this.hit(e); const cur=this.ptr.get(e.pointerId); if(k && k.m!==cur.m){ this.release(e.pointerId); this.press(e.pointerId,k.m,k.v); } };
    const ku=e=>{ this.release(e.pointerId); };
    this.cv.addEventListener('pointerdown',kd); this.cv.addEventListener('pointermove',km); this.cv.addEventListener('pointerup',ku); this.cv.addEventListener('pointercancel',ku);
    this.cv.addEventListener('contextmenu',e=>e.preventDefault());
    this.ro=new ResizeObserver(()=>this.draw()); this.ro.observe(host);
  }
  visible(){ return Math.max(5, Math.floor(this.cv.clientWidth/this.o.whiteW)); }
  clamp(){ this.idx=Math.max(0, Math.min(this.whites.length-this.visible(), this.idx)); }
  scroll(d){ this.idx+=d; this.clamp(); this.draw(); }
  setWidth(w){ const mid=this.idx+this.visible()/2; this.o.whiteW=w; this.idx=Math.round(mid-this.visible()/2); this.clamp(); this.draw(); }
  centerOn(m){ const i=this.whites.findIndex(x=>x>=m); if(i<0) return; this.idx=Math.round(i-this.visible()/2); this.clamp(); this.draw(); }
  geom(){ const W=this.cv.clientWidth/ this.visible(); return {W, H:this.cv.clientHeight}; }
  hit(e){ const r=this.cv.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top, {W,H}=this.geom();
    const wi=Math.floor(x/W), wm=this.whites[this.idx+wi]; if(wm==null) return null;
    if(y<H*0.62){ // 黑鍵
      const fx=x/W-wi; if(fx<0.32 && wi>0 && !isWhite(wm-1) && wm-1>=this.o.lo) return {m:wm-1, v:0.45+0.5*y/(H*0.62)};
      if(fx>0.68 && !isWhite(wm+1) && wm+1<=this.o.hi) return {m:wm+1, v:0.45+0.5*y/(H*0.62)}; }
    return {m:wm, v:Math.min(1,0.45+0.55*y/H)}; }
  press(pid,m,v){ this.ptr.set(pid,{m}); this.down.set(m,(this.down.get(m)||0)+1); if(this.down.get(m)===1) this.o.onDown(m,v,'p'+pid); this.draw(); }
  release(pid){ const p=this.ptr.get(pid); if(!p) return; this.ptr.delete(pid); const n=(this.down.get(p.m)||1)-1; if(n<=0){ this.down.delete(p.m); this.o.onUp(p.m,'p'+pid); } else this.down.set(p.m,n); this.draw(); }
  mark(m,on,color){ if(on) this.marks.set(m,color||'#34d399'); else this.marks.delete(m); this.draw(); }
  draw(){
    const dpr=window.devicePixelRatio||1, cv=this.cv, w=cv.clientWidth, h=cv.clientHeight; if(!w||!h) return;
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){ cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr); }
    const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,w,h);
    const n=this.visible(), W=w/n, on=m=>this.down.has(m)||this.marks.has(m), col=m=>this.marks.get(m)||'#34d399';
    for(let i=0;i<n;i++){ const m=this.whites[this.idx+i]; if(m==null) break; const x=i*W;
      g.fillStyle=on(m)?col(m):'#f7f7f5'; g.fillRect(x+0.5,0,W-1,h-1); g.strokeStyle='#888'; g.strokeRect(x+0.5,0,W-1,h-1);
      const lab=this.o.keyLabels&&this.o.keyLabels.get(m);
      if(lab){ g.fillStyle='#1c64c8'; g.font=`bold ${Math.max(11,Math.min(18,W*0.38))}px system-ui`; g.textAlign='center'; g.fillText(lab, x+W/2, h-Math.max(26,W*0.62)); }
      if(this.o.labels && (m%12===0 || W>=34)){ g.fillStyle=m%12===0?'#2563eb':'#777'; g.font=`${m%12===0?'bold ':''}${Math.max(9,Math.min(13,W*0.3))}px system-ui`; g.textAlign='center'; g.fillText(W>=34?pianoName(m):'C'+(m/12-1), x+W/2, h-8); } }
    for(let i=0;i<=n;i++){ const m=this.whites[this.idx+i]; if(m==null) break; const b=m-1; if(isWhite(b)||b<this.o.lo||(i===0)) continue;
      const x=i*W-W*0.32; g.fillStyle=on(b)?col(b):'#1d1f23'; g.fillRect(x,0,W*0.64,h*0.62); g.strokeStyle='#000'; g.strokeRect(x,0,W*0.64,h*0.62);
      const lab=this.o.keyLabels&&this.o.keyLabels.get(b); if(lab){ g.fillStyle='#8fc1ff'; g.font=`bold ${Math.max(10,Math.min(15,W*0.32))}px system-ui`; g.textAlign='center'; g.fillText(lab, x+W*0.32, h*0.62-10); } }
    // 細地圖：成部 88 鍵，框住而家睇緊嗰段
    const mc=this.mini, mw=mc.clientWidth, mh=mc.clientHeight; if(!mw) return;
    if(mc.width!==Math.round(mw*dpr)){ mc.width=Math.round(mw*dpr); mc.height=Math.round(mh*dpr); }
    const q=mc.getContext('2d'); q.setTransform(dpr,0,0,dpr,0,0); q.clearRect(0,0,mw,mh); const ww=mw/this.whites.length;
    this.whites.forEach((m,i)=>{ q.fillStyle=on(m)?col(m):(m%12===0?'#cfd8e3':'#eef1f4'); q.fillRect(i*ww,0,ww-0.5,mh); });
    q.strokeStyle='#f59e0b'; q.lineWidth=2; q.strokeRect(this.idx*ww+1,1,n*ww-2,mh-2);
  }
}

/* ---- 電腦鍵盤 ↔ 琴鍵對應（用 e.code，唔受輸入法 / 鍵盤語言影響）---- */
const KeyMap=(()=>{
  const ROWS={N:['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8','Digit9','Digit0'], Q:['KeyQ','KeyW','KeyE','KeyR','KeyT','KeyY','KeyU','KeyI','KeyO','KeyP','BracketLeft','BracketRight'],
    A:['KeyA','KeyS','KeyD','KeyF','KeyG','KeyH','KeyJ','KeyK','KeyL','Semicolon','Quote'],
    Z:['KeyZ','KeyX','KeyC','KeyV','KeyB','KeyN','KeyM','Comma','Period','Slash']};
  const LAB=c=>({BracketLeft:'[',BracketRight:']',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backslash:'\\'})[c]||c.replace('Key','').replace('Digit','');
  const whitesFrom=(m,n)=>{ const out=[]; while(out.length<n){ if(isWhite(m)) out.push(m); m++; } return out; };
  function preset(name, base){ const map={};
    if(name==='white3'){ const w=whitesFrom(base, 33); ROWS.Z.forEach((c,i)=>map[c]=w[i]); ROWS.A.forEach((c,i)=>map[c]=w[10+i]); ROWS.Q.forEach((c,i)=>map[c]=w[21+i]); }
    else { // 鋼琴式：A 行白鍵、Q 行黑鍵（喺兩粒白鍵中間）、Z 行低一個八度嘅白鍵
      const w=whitesFrom(base,11); ROWS.A.forEach((c,i)=>map[c]=w[i]);
      ROWS.Q.forEach((c,i)=>{ if(i===0) return; const left=w[i-1]; if(left!=null && !isWhite(left+1)) map[c]=left+1; });
      const z=whitesFrom(base-12,10); ROWS.Z.forEach((c,i)=>map[c]=z[i]); }
    return map; }
  let st=null;
  function load(){ if(st) return st; try{ st=JSON.parse(localStorage.getItem('os.keymap')||'null'); }catch(e){} if(!st||!st.map) st={name:'piano', base:60, map:preset('piano',60)}; return st; }
  function save(){ try{ localStorage.setItem('os.keymap', JSON.stringify(st)); }catch(e){} }
  return { ROWS, LAB,
    get(){ return load().map; }, state(){ return load(); },
    setPreset(name, base){ load(); st={name, base, map:preset(name,base)}; save(); },
    shift(semi){ load(); for(const c in st.map) if(st.map[c]!=null) st.map[c]=Math.max(21,Math.min(108,st.map[c]+semi)); st.base+=semi; save(); },
    set(code, m){ load(); if(m==null) delete st.map[code]; else st.map[code]=m; st.name='custom'; save(); },
    labels(){ const L=new Map(); const m=load().map; for(const c in m){ const k=m[c]; if(k==null) continue; L.set(k, (L.get(k)?L.get(k)+' ':'')+LAB(c)); } return L; } };
})();

/* ---- 發聲（Salamander 鋼琴；即時、冇 lookAhead 延遲）---- */
const Live=(()=>{ const held=new Map(); let pedal=false; const sus=new Set();
  return { async ready(){ await ensureSampler(); },
    on(m,v=0.8){ if(!sampler) return; try{ const n=Tone.Frequency(m,'midi').toNote(); if(sus.has(m)){ sampler.triggerRelease(n, Tone.immediate()); sus.delete(m); } setPianoLiveBrightness(v); sampler.triggerAttack(n, Tone.immediate(), v); held.set(m,(held.get(m)||0)+1); }catch(e){} },
    off(m){ if(!sampler) return; const k=(held.get(m)||1)-1; if(k>0){ held.set(m,k); return; } held.delete(m); if(pedal){ sus.add(m); return; } try{ sampler.triggerRelease(Tone.Frequency(m,'midi').toNote(), Tone.immediate()); }catch(e){} },
    pedal(v){ pedal=v; if(!v){ for(const m of sus) if(!held.has(m)) try{ sampler.triggerRelease(Tone.Frequency(m,'midi').toNote(), Tone.immediate()); }catch(e){} sus.clear(); } },
    get pedalOn(){ return pedal; },
    allOff(){ held.clear(); sus.clear(); if(sampler) try{ sampler.releaseAll(); }catch(e){} } }; })();

/* ---- 🎹 v51 統一數碼鋼琴 Web MIDI 寫譜與彈奏路由（用 addEventListener 絕唔同陪練模式衝突！）---- */
const ScoreMIDI=(()=>{
  let acc=null, bound=new WeakSet(), devices=[], midiHeld=new Set();
  function updateBadges(msg, ok){
    ['edMidiStat','kbMidiStat','scMidiStat'].forEach(id=>{
      const el=$(id); if(!el) return;
      el.textContent=msg; el.classList.toggle('ok', !!ok);
    });
  }
  function refresh(){
    if(!acc) return;
    devices=[];
    acc.inputs.forEach(inp=>{
      devices.push(inp.name||'MIDI 電鋼琴');
      if(!bound.has(inp)){
        bound.add(inp);
        inp.addEventListener('midimessage', onMsg);
      }
    });
    if(devices.length) updateBadges('🎹 已連接：'+devices[0]+(devices.length>1?' 等':''), true);
    else updateBadges('🎹 MIDI：未接駁電鋼琴', false);
  }
  function wantSound(modeKind){
    if(window.MidiSoundPref && MidiSoundPref.muteComputerMidi) return false;
    if(modeKind==='play') return window.MidiSoundPref ? MidiSoundPref.midiEcho : false;
    const cb=$(modeKind==='kb'?'kbMidiSnd':'edMidiSnd');
    return cb ? !!cb.checked : (window.MidiSoundPref ? MidiSoundPref.midiEcho : false);
  }
  function onMsg(ev){
    if(window.Practice && Practice.active) return;
    if(window.Follower && Follower.running) return;
    if(window.PianoGame && PianoGame.active) return;
    const d=ev.data; if(!d || d.length<2) return;
    const st=d[0]&0xf0, pitch=d[1], vel=d.length>2?d[2]:0;
    const isOn=(st===0x90 && vel>0), isOff=(st===0x80 || (st===0x90 && vel===0)), isPed=(st===0xB0 && pitch===64);
    if(isPed){ if(PlayMode.open) Live.pedal(vel>=64); return; }
    if(!isOn && !isOff) return;
    const vNorm=Math.max(0.15, vel/127);

    if(window.Songcraft && Songcraft.isCapturingMIDI && Songcraft.isCapturingMIDI()){
      Songcraft.onMIDI(pitch, vNorm, isOn);
      return;
    }
    if(PlayMode.open){
      if(wantSound('play')){ if(isOn) Live.on(pitch, vNorm); else Live.off(pitch); }
      return;
    }
    if(KbRec.shown){
      KbRec.ext(pitch, vNorm, isOn, wantSound('kb'));
      return;
    }
    if(S.editing && !hasOpenOverlay()){
      if(isOn){
        midiHeld.add(pitch);
        if(wantSound('ed')) Live.ready().then(()=>Live.on(pitch, vNorm));
        if(!Ed.sel) Ed.selectFirst();
        if(Ed.sel) Ed.A.piano(pitch, $('edPiano').value==='add', midiHeld.size>1);
      } else {
        midiHeld.delete(pitch);
        if(wantSound('ed')) Live.off(pitch);
      }
    }
  }
  function init(){
    if(!navigator.requestMIDIAccess){
      updateBadges('🎹 瀏覽器唔支援 Web MIDI（請用電腦 Chrome / Edge）', false);
      return;
    }
    if(acc){ refresh(); return; }
    navigator.requestMIDIAccess().then(a=>{
      acc=a; acc.addEventListener('statechange', refresh); refresh();
    }).catch(()=>updateBadges('🎹 MIDI 權限未開', false));
  }
  return { init, refresh, get devices(){ return devices; } };
})();

/* ---- 自訂電腦鍵位（彈琴模式同鍵盤輸入共用）----
   兩個方法都得：① 撳一個電腦鍵（或者表入面一格）→ 再撳一粒琴鍵；② 撳一粒琴鍵 → 再撳一個電腦鍵。Delete 清除、Esc 完成。 */
const KeyEd=(()=>{
  let learn=false, pCode=null, pPitch=null; const hosts=new Map(), listeners=[];
  const ALL=new Set([].concat(...Object.values(KeyMap.ROWS)));
  function msg(t){ for(const h of hosts.values()) if(h.status) h.status(t); }
  function beep(m){ try{ Live.ready(); Live.on(m,0.7); setTimeout(()=>Live.off(m),250); }catch(e){} }
  function draw(){ const map=KeyMap.get();
    for(const [el] of hosts){ let html='';
      for(const r of ['N','Q','A','Z']){ html+='<div class="kbrow">'; for(const c of KeyMap.ROWS[r]){ const m=map[c];
          html+=`<button class="kbkey ${pCode===c?'assign':''} ${m==null?'empty':''} ${pPitch!=null&&m===pPitch?'same':''}" data-c="${c}"><b>${KeyMap.LAB(c)}</b><small>${m==null?'—':pianoName(m)}</small></button>`; } html+='</div>'; }
      el.innerHTML=html; el.classList.toggle('learning',learn); el.querySelectorAll('.kbkey').forEach(b=>b.onclick=()=>pickCode(b.dataset.c)); }
    listeners.forEach(f=>{ try{ f(learn); }catch(e){} }); }
  function setLearn(v){ learn=v; pCode=pPitch=null; draw();
    msg(v?'自訂鍵位：撳一個電腦鍵（或者撳表入面一格），再撳一粒琴鍵；或者倒轉，先撳琴鍵再撳電腦鍵。Delete = 清除揀咗嘅鍵；Esc 或者「✓ 完成」= 收工。':'鍵位已經儲存（下次開都係咁）。'); }
  function pickCode(c){ if(!learn){ learn=true; }
    if(pPitch!=null){ assign(c,pPitch); return; }
    pCode=pCode===c?null:c; draw(); msg(pCode?`「${KeyMap.LAB(c)}」→ 而家撳一粒琴鍵（Delete = 清除呢個鍵）`:'揀一個電腦鍵或者一粒琴鍵。'); }
  function piano(m){ if(!learn) return false; beep(m); if(pCode){ assign(pCode,m); return true; } pPitch=m; draw(); msg(`${pianoName(m)} → 而家撳一個電腦鍵（或者撳表入面一格）`); return true; }
  function assign(c,m){ KeyMap.set(c,m); pCode=pPitch=null; beep(m); draw(); msg(`設定好：「${KeyMap.LAB(c)}」= ${pianoName(m)}。繼續設定下一個，或者 Esc /「✓ 完成」。`); }
  window.addEventListener('keydown',e=>{ if(!learn) return; const tg=e.target;
    if(tg && ((tg.tagName==='INPUT' && tg.type!=='range' && tg.type!=='checkbox') || tg.tagName==='SELECT' || tg.tagName==='TEXTAREA')) return;
    if(e.ctrlKey||e.metaKey||e.altKey) return;
    if(e.code==='Escape'){ e.preventDefault(); e.stopImmediatePropagation(); setLearn(false); return; }
    if((e.code==='Delete'||e.code==='Backspace') && pCode){ e.preventDefault(); e.stopImmediatePropagation(); const c=pCode; KeyMap.set(c,null); pCode=null; draw(); msg(`已清除「${KeyMap.LAB(c)}」。`); return; }
    if(!ALL.has(e.code)) return; e.preventDefault(); e.stopImmediatePropagation(); if(e.repeat) return; pickCode(e.code); }, true);
  window.addEventListener('keyup',e=>{ if(learn && ALL.has(e.code)){ e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  return {attach(el, status){ hosts.set(el,{status}); draw(); }, draw, piano, setLearn, get learning(){ return learn; }, onChange(f){ listeners.push(f); }, ALL};
})();

/* ---- 🎹 彈琴模式（全螢幕）---- */
const PlayMode=(()=>{
  let rows=[], open=false, midiAcc=null;
  const pref=(()=>{ try{ return JSON.parse(localStorage.getItem('os.playmode')||'{}'); }catch(e){ return {}; } })();
  const savePref=()=>{ try{ localStorage.setItem('os.playmode', JSON.stringify(pref)); }catch(e){} };
  function layout(){ const two=$('pmTwo').checked; $('pmRowA').hidden=!two; $('pmGapL').hidden=!two; $('pmStage').classList.toggle('two', two);
    requestAnimationFrame(()=>{ if(two){ const H=$('pmStage').clientHeight, rh=$('pmRowB').offsetHeight, free=Math.max(0,H-2*rh-12);
        $('pmRowA').style.marginTop=Math.round(free*(+$('pmGap').value)/100)+'px'; } rows.forEach(r=>r.draw()); }); }
  window.addEventListener('resize',()=>{ if(open) layout(); });
  function mk(host, start){ return new PianoRow(host,{start, whiteW:+$('pmW').value, labels:$('pmLab').checked, keyLabels:$('pmKeys').checked?KeyMap.labels():null,
      onDown:(m,v)=>{ if(KeyEd.piano(m)) return; Live.on(m,v); }, onUp:m=>{ Live.off(m); }}); }
  async function show(){
    $('pmDlg').hidden=false; open=true; document.body.classList.add('pm-open');
    for(const id of ['pmW','pmGap']) if(pref[id]!=null) $(id).value=pref[id]; if(pref.two!=null) $('pmTwo').checked=pref.two;
    if(!rows.length){ rows=[mk($('pmRowA'), pref.startA||60), mk($('pmRowB'), pref.startB||48)]; }
    layout(); $('pmMsg').textContent='載入鋼琴音色…'; await Live.ready(); $('pmMsg').textContent='';
    initMIDI(); }
  function hide(){ open=false; $('pmDlg').hidden=true; document.body.classList.remove('pm-open'); Live.allOff();
    pref.startA=rows[0]&&rows[0].whites[rows[0].idx]; pref.startB=rows[1]&&rows[1].whites[rows[1].idx]; savePref(); }
  function initMIDI(){ ScoreMIDI.init(); }
  // 電腦鍵盤
  const downCodes=new Set();
  window.addEventListener('keydown',e=>{ if(!open) return; if(e.target.tagName==='INPUT'&&e.target.type!=='range'||e.target.tagName==='SELECT') return;
    if(e.code==='Escape'){ hide(); return; }
    const m=KeyMap.get()[e.code]; if(m==null){ if(e.code==='Space'){ e.preventDefault(); Live.pedal(true); $('pmPed').classList.add('on'); } return; }
    e.preventDefault(); e.stopImmediatePropagation(); if(e.repeat||downCodes.has(e.code)) return; downCodes.add(e.code); Live.on(m,0.8); rows.forEach(r=>r.mark(m,true,'#60a5fa')); }, true);
  window.addEventListener('keyup',e=>{ if(!open) return; if(e.code==='Space'){ Live.pedal(false); $('pmPed').classList.remove('on'); return; }
    const m=KeyMap.get()[e.code]; if(m==null||!downCodes.has(e.code)) return; downCodes.delete(e.code); e.preventDefault(); Live.off(m); rows.forEach(r=>r.mark(m,false)); }, true);
  $('btnPlayMode').onclick=show; $('pmClose').onclick=()=>{ if(KeyEd.learning) KeyEd.setLearn(false); hide(); };
  KeyEd.attach($('pmMap'), t=>{ $('pmMapMsg').textContent=t; });
  KeyEd.onChange(learn=>{ $('pmLearn').textContent=learn?'✓ 完成自訂':'✎ 自訂鍵位'; const st=KeyMap.state(); $('pmPreset').value=st.name==='custom'?'custom':st.name;
    rows.forEach(r=>{ if(r.o.keyLabels){ r.o.keyLabels=KeyMap.labels(); r.draw(); } }); });
  $('pmMapBtn').onclick=()=>{ const h=!$('pmMapBox').hidden; $('pmMapBox').hidden=h; $('pmMapBtn').textContent=h?'⌨️ 電腦鍵位 ▾':'⌨️ 電腦鍵位 ▴';
    if(!h){ $('pmKeys').checked=true; rows.forEach(r=>{ r.o.keyLabels=KeyMap.labels(); r.draw(); }); KeyEd.draw(); } else if(KeyEd.learning) KeyEd.setLearn(false); layout(); };
  $('pmLearn').onclick=()=>KeyEd.setLearn(!KeyEd.learning);
  $('pmPreset').onchange=()=>{ const v=$('pmPreset').value; if(v==='custom') return; KeyMap.setPreset(v, v==='white3'?48:60); KeyEd.draw(); };
  $('pmOctDn').onclick=()=>{ KeyMap.shift(-12); KeyEd.draw(); }; $('pmOctUp').onclick=()=>{ KeyMap.shift(12); KeyEd.draw(); };
  $('pmW').oninput=()=>{ rows.forEach(r=>r.setWidth(+$('pmW').value)); pref.pmW=+$('pmW').value; savePref(); };
  $('pmGap').oninput=()=>{ layout(); pref.pmGap=+$('pmGap').value; savePref(); };
  $('pmTwo').onchange=()=>{ pref.two=$('pmTwo').checked; savePref(); layout(); };
  $('pmLab').onchange=()=>rows.forEach(r=>{ r.o.labels=$('pmLab').checked; r.draw(); });
  $('pmKeys').onchange=()=>rows.forEach(r=>{ r.o.keyLabels=$('pmKeys').checked?KeyMap.labels():null; r.draw(); });
  const ped=$('pmPed'); ped.onpointerdown=e=>{ e.preventDefault(); if(ped.dataset.lock==='1') return; Live.pedal(true); ped.classList.add('on'); };
  ped.onpointerup=ped.onpointercancel=()=>{ if(ped.dataset.lock==='1') return; Live.pedal(false); ped.classList.remove('on'); };
  $('pmPedLock').onchange=()=>{ ped.dataset.lock=$('pmPedLock').checked?'1':''; Live.pedal($('pmPedLock').checked); ped.classList.toggle('on',$('pmPedLock').checked); };
  return {show, hide, get open(){ return open; }};
})();

/* ---- ⌨️ 鍵盤輸入：即時錄（跟拍子機）或者逐粒輸入，寫入五線譜 ---- */
const KbRec=(()=>{
  let row=null, active=false, recording=false, mode='live', assign=null;
  let q0=0, spq=0.6, t0=0, metro=null, clickSyn=null, events=[], held=new Map(), recIds=[], lastRender=0, renderTimer=null, startSnapDone=false;
  let cursor=0, stepGroup=null, stepHist=[];
  const $v=id=>$(id).value;
  function beatQ(){ return +$v('kbUnit'); }
  function gridSteps(){ return +$v('kbGrid'); }  // 以十六分音符計：2 = 八分、1 = 十六分、4/3 = 三連八分、4 = 四分
  function handFor(m){ const h=$v('kbHand'); return h==='auto'?(m>=60?'RH':'LH'):h; }
  function listOf(v){ return Ed.voiceNotes(v); }
  function status(t){ $('kbStat').textContent=t; }
  function drawMap(){
    const map=KeyMap.get(); const st=KeyMap.state();
    $('kbPreset').value=st.name==='custom'?'custom':st.name;
    if(!drawMap.att){ drawMap.att=true; KeyEd.attach($('kbMap'), t=>status(t));
      KeyEd.onChange(learn=>{ $('kbLearn').textContent=learn?'✓ 完成自訂':'✎ 自訂鍵位'; const st=KeyMap.state(); $('kbPreset').value=st.name==='custom'?'custom':st.name; if(row){ row.o.keyLabels=KeyMap.labels(); row.draw(); } }); }
    KeyEd.draw(); }
  /* 拍子機（自己排程，唔用 Transport）*/
  function startMetro(tFirst, beats, accentEvery){ stopMetro(); clickSyn=clickSyn||new Tone.Synth({oscillator:{type:'triangle'},envelope:{attack:0.001,decay:0.06,sustain:0,release:0.02},volume:-6}).toDestination();
    const sb=beatQ()*spq; let k=0; const tick=()=>{ const now=Tone.context.currentTime; while(tFirst+k*sb<now+0.25){ const t=tFirst+k*sb; if(t>=now-0.01) clickSyn.triggerAttackRelease(k%accentEvery===0?'C6':'G5','32n',t, k%accentEvery===0?1:0.6); k++; } };
    tick(); metro=setInterval(tick,50); }
  function stopMetro(){ if(metro){ clearInterval(metro); metro=null; } }
  const qNow=()=>q0+(Tone.context.currentTime-(Tone.context.rawContext.outputLatency||0)-t0)/spq;
  /* 量化 */
  function quantize(list, endQ){
    const g=gridSteps(), sbeat=4*beatQ(); const out=[];
    const ev=list.map(x=>({...x, s:Math.max(Math.round(q0*4/g)*g, Math.round(x.on*4/g)*g)})).sort((a,b)=>a.s-b.s);
    for(const x of ev){ const offQ=x.off!=null?x.off:endQ; let e=Math.round(offQ*4/g)*g; if(e<=x.s) e=x.s+g;
      const v=handFor(x.m), nx=ev.find(y=>y.s>x.s && handFor(y.m)===v);
      // 放手之後好快（少過 ¾ 拍）就彈下一粒 → 當係連住：時值去到下一粒開始（拍子機每響撳一下 = 四分音符）
      if(nx && nx.s-offQ*4<0.75*sbeat) e=nx.s;
      out.push({pitch:x.m, s:x.s, e, v}); }
    return out; }
  function apply(final){
    if(!S.arr) return; const endQ=recording?qNow():(events.length?Math.max(...events.map(x=>x.off??x.on))+0.25:q0);
    const list=events.concat([...held.values()].map(h=>({...h, off:null})));
    // 移除上次寫入嘅、同埋（覆蓋模式）錄音範圍入面原本嘅音
    for(const v of ['RH','LH']){ const L=listOf(v); for(let i=L.length-1;i>=0;i--) if(recIds.includes(L[i].id)) L.splice(i,1); }
    recIds=[];
    if($v('kbOver')==='over'){ const s0=q0*4, s1=Math.max(s0, endQ*4); const hands=$v('kbHand')==='auto'?['RH','LH']:[$v('kbHand')];
      for(const v of hands){ const L=listOf(v); for(let i=L.length-1;i>=0;i--){ const n=L[i]; if(n.s>=s0-1e-6 && n.s<s1-1e-6) L.splice(i,1); } } }
    let lastId=null, lastS=-1; for(const n of quantize(list, endQ)){ const x={id:Core.nextId(), pitch:n.pitch, s:n.s, e:n.e, vel:80}; listOf(n.v).push(x); recIds.push(x.id); if(x.s>=lastS){ lastS=x.s; lastId=x.id; } }
    Ed.changed(); if(lastId!=null) Ed.focusId(lastId); lastRender=performance.now(); }
  function scheduleRender(){ if(renderTimer) return; const wait=Math.max(0, 450-(performance.now()-lastRender)); renderTimer=setTimeout(()=>{ renderTimer=null; if(active) apply(false); }, wait); }
  /* 開始 / 停 */
  async function start(){
    if(!S.arr){ status('先開一份譜。'); return; } await Live.ready(); if(!S.editing) Ed.start();
    const bar=Math.max(1,+$v('kbBar')||1), beat=Math.max(1,+$v('kbBeat')||1); q0=(bar-1)*S.arr.B+(beat-1)*beatQ();
    const bpm=Math.max(20,Math.min(240,+$v('kbBpm')||S.arr.bpm)); spq=60/bpm;
    Ed.snap(); events=[]; held.clear(); recIds=[];
    if(mode==='step'){ cursor=q0*4; stepHist=[]; recording=false; $('kbGo').textContent='■ 停'; active=true; status(`逐粒輸入：由第 ${bar} 小節第 ${beat} 拍開始。撳電腦鍵 / 琴鍵加音（時值用上面揀咗嘅），Space = 休止，Backspace = 刪返上一粒。`); return; }
    const perBar=Math.round(S.arr.B/beatQ()); const count=perBar; const now=Tone.context.currentTime+0.15;
    t0=now+count*beatQ()*spq; startMetro(now, 100000, perBar); recording=true; active=true; $('kbGo').textContent='■ 停（Esc）';
    let c=count; status(`預備：${c}`); const cd=setInterval(()=>{ c--; if(c>0 && recording) status(`預備：${c}`); else { clearInterval(cd); if(recording) status('錄緊…（跟住拍子機彈；Esc 停）'); } }, beatQ()*spq*1000);
    const show=setInterval(()=>{ if(!recording){ clearInterval(show); return; } const q=qNow(); if(q>=q0){ const b=Math.floor(q/S.arr.B), bt=Math.floor((q-b*S.arr.B)/beatQ())+1; status(`錄緊：第 ${b+1} 小節第 ${bt} 拍（Esc 停）`); } }, 200); }
  function stop(){
    if(!active) return; stopMetro();
    if(mode==='live'){ const q=qNow(); for(const [k,h] of held){ events.push({...h, off:q}); Live.off(h.m); } held.clear(); recording=false; apply(true);
      status(`錄好：${recIds.length} 粒音。唔啱可以 Ctrl+Z 復原，或者改「由第幾小節」再錄。`); }
    else status(`輸入完：${stepHist.reduce((a,g)=>a+g.ids.length,0)} 粒音。`);
    active=false; $('kbGo').textContent='● 開始'; if(row) row.marks.clear(), row.draw(); }
  /* 音符進入（電腦鍵、琴鍵、MIDI 鍵盤都行呢度）*/
  const downK=new Set();   // 撳緊嘅鍵：同時撳幾粒 = 和弦
  function noteOn(key, m, v, playSnd=true){
    if(playSnd) Live.on(m,v);
    if(row) row.mark(m,true,'#60a5fa'); downK.add(key);
    if(!active){
      if(S.editing){ if(!Ed.sel) Ed.selectFirst(); if(Ed.sel) Ed.A.piano(m, $('edPiano').value==='add', downK.size>1); }
      return;
    }
    if(mode==='live'){ if(!recording) return; const q=qNow(); if(q<q0-0.3) return; held.set(key,{m, on:Math.max(q0,q)}); scheduleRender(); }
    else { if(!stepGroup) stepGroup={ms:new Set(), keys:new Set()}; stepGroup.ms.add(m); stepGroup.keys.add(key); } }
  function noteOff(key, m, playSnd=true){
    if(playSnd) Live.off(m);
    if(row) row.mark(m,false); downK.delete(key);
    if(!active) return;
    if(mode==='live'){ const h=held.get(key); if(!h) return; held.delete(key); events.push({...h, off:qNow()}); scheduleRender(); }
    else if(stepGroup){ stepGroup.keys.delete(key); if(!stepGroup.keys.size){ const ms=[...stepGroup.ms]; stepGroup=null; stepAdd(ms); } } }
  function stepAdd(ms){ const d=Ed.curDur, s=cursor, e=s+d; const ids=[];
    for(const v of new Set(ms.map(handFor))){ const L=listOf(v); for(let i=L.length-1;i>=0;i--){ const n=L[i]; if(n.s>=s-1e-6 && n.s<e-1e-6) L.splice(i,1); else if(n.s<s && n.e>s) n.e=s; } }
    for(const m of ms){ const x={id:Core.nextId(), pitch:m, s, e, vel:80}; listOf(handFor(m)).push(x); ids.push(x.id); }
    stepHist.push({s, ids}); cursor=e; Ed.changed(); if(ids.length) Ed.focusId(ids[0]); stepStatus(); }
  function stepStatus(){ const B=S.arr.B*4, b=Math.floor(cursor/B), bt=(cursor-b*B)/(4*beatQ())+1; status(`下一粒：第 ${b+1} 小節第 ${+bt.toFixed(2)} 拍（時值：${({1:'十六分',2:'八分',3:'附點八分',4:'四分',6:'附點四分',8:'二分',12:'附點二分',16:'全音符'})[Ed.curDur]||Ed.curDur}；工具列可以換）`); }
  // 鍵盤
  const codesDown=new Map();
  window.addEventListener('keydown',e=>{ if(!KbRec.shown || PlayMode.open) return; const tg=e.target; if(tg && (tg.tagName==='SELECT' || (tg.tagName==='INPUT' && tg.type!=='range' && tg.type!=='checkbox'))) return;
    if(e.code==='Escape' && active){ e.preventDefault(); e.stopImmediatePropagation(); stop(); return; }
    if(active && mode==='step'){ if(e.code==='Space'){ e.preventDefault(); e.stopImmediatePropagation(); cursor+=Ed.curDur; stepStatus(); return; }
      if(e.code==='Backspace'){ e.preventDefault(); e.stopImmediatePropagation(); const g=stepHist.pop(); if(g){ for(const v of ['RH','LH']){ const L=listOf(v); for(let i=L.length-1;i>=0;i--) if(g.ids.includes(L[i].id)) L.splice(i,1); } cursor=g.s; Ed.changed(); stepStatus(); } return; } }
    if(e.code==='Minus'||e.code==='Equal'){ if(!e.ctrlKey&&!e.metaKey){ e.preventDefault(); e.stopImmediatePropagation(); KeyMap.shift(e.code==='Minus'?-12:12); drawMap(); } return; }
    const m=KeyMap.get()[e.code]; if(m==null || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopImmediatePropagation(); if(e.repeat || codesDown.has(e.code)) return; codesDown.set(e.code,m); noteOn('k'+e.code, m, 0.8); }, true);
  window.addEventListener('keyup',e=>{ if(!codesDown.has(e.code)) return; const m=codesDown.get(e.code); codesDown.delete(e.code); e.preventDefault(); e.stopImmediatePropagation(); noteOff('k'+e.code, m); }, true);
  function show(){ if(!S.arr){ alert('先開一份譜。'); return; } if(!S.editing){ try{ localStorage.setItem('os.keysSeen','1'); }catch(e){} Ed.start(); } $('kbDock').hidden=false; KbRec.shown=true; document.body.classList.add('kb-open');
    if(!row) row=new PianoRow($('kbPiano'),{start:48, whiteW:+$v('kbW'), labels:true, keyLabels:KeyMap.labels(), onDown:(m,v,pid)=>{ if(KeyEd.piano(m)) return; noteOn(pid,m,v); }, onUp:(m,pid)=>noteOff(pid,m)});
    voiceOptions($('kbHand'), true); if(!Ed.sel && S.scratch && !S.arr.showPiano && (S.arr.parts||[]).length) $('kbHand').value='P0';
    const sel=Ed.sel; if(sel){ const st=sel.step, B=S.arr.B*4; $('kbBar').value=Math.floor(st/B)+1; $('kbBeat').value=+(((st%B)/4)/beatQ()+1).toFixed(2); $('kbHand').value=sel.voice; }
    if(!$('kbBpm').value) $('kbBpm').value=Math.round(S.arr.bpm); drawMap(); row.draw(); Live.ready(); ScoreMIDI.init();
    const fit=()=>document.documentElement.style.setProperty('--kbh', $('kbDock').offsetHeight+'px'); fit(); if(!KbRec._ro){ KbRec._ro=new ResizeObserver(fit); KbRec._ro.observe($('kbDock')); } }
  function hide(){ stop(); $('kbDock').hidden=true; KbRec.shown=false; document.body.classList.remove('kb-open'); }
  $('btnKb').onclick=()=>KbRec.shown?hide():show(); $('kbClose').onclick=hide;
  $('kbGo').onclick=()=>active?stop():start();
  $('kbMode').onchange=()=>{ if(active) stop(); mode=$v('kbMode'); document.querySelectorAll('.kblive').forEach(x=>x.hidden=mode!=='live'); if($('kbStepRest')) $('kbStepRest').hidden=mode!=='step'; if($('kbStepUndo')) $('kbStepUndo').hidden=mode!=='step'; };
  if($('kbStepRest')) $('kbStepRest').onclick=()=>{ if(!active || mode!=='step') return; cursor+=Ed.curDur; stepStatus(); };
  if($('kbStepUndo')) $('kbStepUndo').onclick=()=>{ if(!active || mode!=='step') return; const g=stepHist.pop(); if(g){ for(const v of ['RH','LH']){ const L=listOf(v); for(let i=L.length-1;i>=0;i--) if(g.ids.includes(L[i].id)) L.splice(i,1); } cursor=g.s; Ed.changed(); stepStatus(); } };
  $('kbPreset').onchange=()=>{ const v=$v('kbPreset'); if(v==='custom') return; KeyMap.setPreset(v, v==='white3'?48:60); drawMap(); };
  $('kbLearn').onclick=()=>{ if($('kbMap').hidden) $('kbMapT').click(); KeyEd.setLearn(!KeyEd.learning); };
  $('kbOctDn').onclick=()=>{ KeyMap.shift(-12); drawMap(); }; $('kbOctUp').onclick=()=>{ KeyMap.shift(12); drawMap(); };
  $('kbW').oninput=()=>row&&row.setWidth(+$v('kbW'));
  $('kbMapT').onclick=()=>{ const h=!$('kbMap').hidden; $('kbMap').hidden=h; $('kbMapT').textContent=h?'對應表 ▸':'對應表 ▾'; };
  return {show, hide, shown:false, get active(){ return active; }, ext(m,v,on,playSnd=false){ on?noteOn('m'+m,m,v,playSnd):noteOff('m'+m,m,playSnd); }, quantize, _dbg:()=>({events, q0, spq, t0})};
})();

/* ---- 揀「寫入邊行」嘅選項（鋼琴右手 / 左手 / 各樂器）---- */
function voiceOptions(sel, withAuto){ const a=S.arr; const e=x=>String(x).replace(/[<&"]/g,c=>({'<':'&lt;','&':'&amp;','"':'&quot;'})[c]);
  let h='<option value="RH">鋼琴右手（高音譜）</option><option value="LH">鋼琴左手（低音譜）</option>'+(withAuto?'<option value="auto">自動（中央 C 或以上 = 右手）</option>':'');
  ((a&&a.parts)||[]).forEach((p,i)=>{ if(!p.hidden) h+=`<option value="P${i}">${e(p.label)}${p.drum?'（鼓：C2 大鼓、D2 小鼓、F♯2 閉鑔）':''}</option>`; });
  const cur=sel.value; sel.innerHTML=h; if([...sel.options].some(o=>o.value===cur)) sel.value=cur; }

/* ---- 📄 新樂譜：由零開始 ---- */
const NewScore=(()=>{
  let built=false;
  function build(){ if(built) return; built=true;
    const ks=$('nsKey'); for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) ks.innerHTML+=`<option value="${f}:major">${Core.MAJOR_NAMES[f]} 大調</option>`;
    for(const f of [0,1,2,3,4,5,6,-1,-2,-3,-4,-5,-6]) ks.innerHTML+=`<option value="${f}:minor">${Core.MINOR_NAMES[f].replace('m','')} 小調</option>`;
    $('nsInst').innerHTML=INSTR.filter(I=>I.id!=='piano2').map(I=>`<label><input type="checkbox" value="${I.id}"> ${I.zh}</label>`).join(''); }
  function open(){ build(); $('nsDlg').hidden=false; }
  function create(){
    const meter=$('nsMeter').value, [bt,bu]=meter.split('/').map(Number), B=bu===8?bt/2:bt, meterObj=bu===8?{beats:bt,beatType:bu}:null;
    const [f,mode]=$('nsKey').value.split(':'); const key={fifths:+f, mode}; key.name=Core.keyName(key);
    const bpm=Math.max(30,Math.min(240,Math.round(+$('nsBpm').value||90))), bars=Math.max(1,Math.min(400,Math.round(+$('nsBars').value||16)));
    const piano=$('nsPiano').checked, ids=[...$('nsInst').querySelectorAll('input:checked')].map(x=>x.value);
    if(!piano && !ids.length){ alert('最少揀一種樂器（例如鋼琴）。'); return; }
    if(S.arr && S.dirty && !confirm('開新樂譜之後，而家份譜未儲存嘅修改會冇咗（想保留：先「匯出 → MusicXML」）。確定？')) return;
    stopAll(); if(S.editing) Ed.stop(); if(KbRec.shown) KbRec.hide();
    S.scratch=true; S.raw=null; S.rawOrig=[]; S.allRaw=[]; S.tracks=[]; renderTrackPanel();
    S.fixed={bpm, key, B, meter:meterObj}; S.opts.B=B; S.opts.bpm=null; S.opts.key=key; S.opts.shift=0; S.an=Core.linearAnalysis([], bpm, B, key);
    S.title=$('nsTitle').value.trim()||'我嘅樂曲'; $('title').value=S.title; S.workSubtitle=''; if($('subtitle')) $('subtitle').value=''; S.sourceLabel='新樂譜';
    S.marks={}; S.keyCh={}; S.layout={bars:S.layout.bars||0, lines:{}}; S.chordOverride=null; S.chordB=null; S.arrMelody=null; S.pedal=[]; S.midiUrl=null; MuteUI.reset();
    if(audioEl.src && audioEl.src.startsWith('blob:')) try{ URL.revokeObjectURL(audioEl.src); }catch(e){} S.audioFile=null; audioEl.removeAttribute('src'); if(window.DemoMixer && typeof DemoMixer.onNewScoreLoaded==='function') DemoMixer.onNewScoreLoaded(); S.level=5; refreshLevelUI(); for(let l=1;l<=5;l++) $('cnt'+l).textContent='';
    const arr={rh:[], lh:[], chords:Array.from({length:bars},()=>[]), dyn:Array(bars).fill(null), pedal:[], exprs:[], B, barSteps:B*4, totalBars:bars, minBars:bars, bpm, key, level:5, slurs:[], hairpins:[], showPiano:piano, parts:[]};
    if(meterObj) arr.meter=meterObj;
    S.arr=arr; for(const id of ids) arr.parts.push(mkPart(id));
    S.kbView=null; S.kbManual=false; { const mids=(piano?[60]:[]).concat(ids.map(id=>(INSTR.find(I=>I.id===id)||{mid:64}).mid)); const c=mids.reduce((a,b)=>a+b,0)/mids.length; kbSet(c-24, 47, false); }
    Core.layoutBars(arr, true); Ed.reset(); S.dirty=false;
    showEmpty(false); $('job').classList.remove('show'); ensureTimesig(B, meterObj); $('bpm').value=bpm; $('keysel').value=`${f}:${mode}`;
    $('nsDlg').hidden=true; if(S.mode!=='score') setMode('score',true);
    refreshChrome(); renderScore(); buildPart(); seekQ(0);
    $('tstat').textContent=`新樂譜 · ${key.name.replace(/m$/,' 小調').replace(/^([A-G][#b]?)$/,'$1 大調')} · ${meter} · ♩=${bpm} · ${bars} 小節`;
    Ed.start(); Ed.selectFirst();
    $('editInfo').textContent='撳任何一個休止符（變藍色），再撳下面琴鍵就入到音；時值喺上面揀（4分、8分…）。'; }
  $('btnNew').onclick=open; $('nsCancel').onclick=()=>{ $('nsDlg').hidden=true; }; $('nsGo').onclick=create;
  return {open, create};
})();

/* ---- 🎻 樂器 / 譜行 ---- */
const PartsUI=(()=>{
  const e=x=>String(x).replace(/[<&"]/g,c=>({'<':'&lt;','&':'&amp;','"':'&quot;'})[c]);
  function draw(){ const a=S.arr; if(!a) return;
    const dbTxt=v=>(v>0?'+':'')+v+' dB';
    let h=`<div class="ptrow"><i class="sw" style="background:var(--rh)"></i><b>🎹 鋼琴</b>
      <label class="muted" title="想聽清楚其他樂器（例如大提琴）：將鋼琴拉細">音量 <input type="range" id="ptPianoVol" min="-30" max="6" step="1" value="${pianoDb()}"> <span class="vtx">${dbTxt(pianoDb())}</span></label>
      <span class="muted">右手 ${a.rh.length} 粒音 · 左手 ${a.lh.length} 粒音（固定喺最下面）</span></div>`;
    (a.parts||[]).forEach((p,i)=>{ const known=INSTR.some(I=>I.id===p.inst);
      h+=`<div class="ptrow" data-i="${i}"><i class="sw" style="background:${p.color||'#999'}"></i>
        <input type="text" class="ptName" value="${e(p.label)}" title="樂器名（顯示喺譜行左邊）">
        <select class="ptInst" title="換樂器：聲音、譜號一齊換，音符唔郁">${known?'':`<option value="" selected>${e(p.label)}（原本音色）</option>`}${INSTR.map(I=>`<option value="${I.id}" ${I.id===p.inst?'selected':''}>${I.zh}</option>`).join('')}</select>
        <label class="muted" title="0 dB = 正常；大提琴、小提琴呢類音色本身細聲，可以拉到 +6 至 +12">音量 <input type="range" class="ptVol" min="-30" max="12" step="1" value="${p.vol??-6}"> <span class="vtx">${dbTxt(p.vol??-6)}</span></label>
        <label class="muted"><input type="checkbox" class="ptShow" ${p.hidden?'':'checked'}> 顯示五線譜</label>
        <span class="muted">${p.notes.length} 粒音</span>
        <button class="mini ptUp" title="搬上">↑</button><button class="mini ptDn" title="搬落">↓</button><button class="mini ptDel">🗑 刪除</button></div>`; });
    $('ptList').innerHTML=h; $('ptPiano').checked=!!a.showPiano;
    $('ptPianoVol').oninput=ev=>{ a.pianoVol=+ev.target.value; ev.target.nextElementSibling.textContent=dbTxt(a.pianoVol); applyPianoVol(); S.dirty=true; };
    $('ptList').querySelectorAll('.ptrow[data-i]').forEach(row=>{ const i=+row.dataset.i, p=a.parts[i];
      row.querySelector('.ptName').onchange=ev=>{ Ed.snap(); p.label=ev.target.value.trim()||p.label; p.short=p.label.slice(0,2); Ed.changed(); };
      row.querySelector('.ptInst').onchange=ev=>{ const I=INSTR.find(x=>x.id===ev.target.value); if(!I) return; Ed.snap(); const old=INSTR.find(x=>x.id===p.inst);
        if(!old || p.label===old.zh){ p.label=I.zh; p.short=I.zh.slice(0,2); }
        Object.assign(p,{inst:I.id, name:I.id, program:I.program, clef:I.clef, drum:!!I.drum, lo:I.drum?undefined:I.lo, hi:I.drum?undefined:I.hi, vol:I.vol}); Ed.changed(); draw(); };
      // 拉嘅時候即刻生效（播緊都聽到分別），唔使重新載入音色
      row.querySelector('.ptVol').oninput=ev=>{ p.vol=+ev.target.value; row.querySelector('.vtx').textContent=dbTxt(p.vol); const sm=p.notes.length?Inst.forPart(p):null; if(sm&&sm.volume) sm.volume.value=p.vol; S.dirty=true; };
      row.querySelector('.ptVol').onchange=()=>{ if(!S.playing) buildPart(); };
      row.querySelector('.ptShow').onchange=ev=>{ Ed.snap(); p.hidden=!ev.target.checked; Ed.clearSel(); Ed.changed(); };
      row.querySelector('.ptUp').onclick=()=>{ if(!i) return; Ed.snap(); [a.parts[i-1],a.parts[i]]=[a.parts[i],a.parts[i-1]]; Ed.clearSel(); Ed.changed(); draw(); };
      row.querySelector('.ptDn').onclick=()=>{ if(i>=a.parts.length-1) return; Ed.snap(); [a.parts[i+1],a.parts[i]]=[a.parts[i],a.parts[i+1]]; Ed.clearSel(); Ed.changed(); draw(); };
      row.querySelector('.ptDel').onclick=()=>{ if(p.notes.length && !confirm(`刪除「${p.label}」同佢 ${p.notes.length} 粒音？（Ctrl+Z 可以復原）`)) return; Ed.snap(); a.parts.splice(i,1); Ed.clearSel(); Ed.changed(); draw(); }; }); }
  function open(){ if(!S.arr){ alert('先開一份譜（或者撳「📄 新樂譜」）。'); return; }
    if(!$('ptNew').options.length) $('ptNew').innerHTML=INSTR.map(I=>`<option value="${I.id}">${I.zh}</option>`).join('');
    draw(); $('ptDlg').hidden=false; }
  $('ptAdd').onclick=()=>{ Ed.snap(); const pt=mkPart($('ptNew').value); (S.arr.parts=S.arr.parts||[]).push(pt); Ed.changed(); draw();
    $('tstat').textContent=`加咗「${pt.label}」：喺「✎ 編輯譜」撳嗰行嘅休止符，再撳琴鍵入音。`; };
  $('ptPiano').onchange=()=>{ Ed.snap(); S.arr.showPiano=$('ptPiano').checked; Ed.clearSel(); Ed.changed(); };
  $('ptClose').onclick=()=>{ $('ptDlg').hidden=true; };
  $('btnParts').onclick=open;
  if($('btnCelloGuide')) $('btnCelloGuide').onclick=()=>{ if(window.CelloGuide) CelloGuide.toggle(); };
  return {open, draw};
})();

/* ---------- 簡譜（1 2 3 4）＋ 歌詞貼上與逐粒移位對齊 ＋ 簡譜 PDF ---------- */
const Jianpu=(()=>{
  const KEY_NAMES=['C','D♭','D','E♭','E','F','F♯','G','A♭','A','B♭','B'];
  const SEMI_SHARP=[['1',''],['1','♯'],['2',''],['3','♭'],['3',''],['4',''],['4','♯'],['5',''],['5','♯'],['6',''],['7','♭'],['7','']];
  const SEMI_FLAT =[['1',''],['2','♭'],['2',''],['3','♭'],['3',''],['4',''],['5','♭'],['5',''],['6','♭'],['6',''],['7','♭'],['7','']];
  const CJK=/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/;
  const SKIP_PUN=/[\u3000-\u303f\uff00-\uffef.,!?;:()\[\]{}"'“”‘’、，。！？；：（）【】《》—…·•]/;

  function pitchedVoices(){
    const a=S.arr, out=[]; if(!a) return out;
    (a.parts||[]).forEach((p,i)=>{ if(!p.drum && !p.hidden) out.push({k:'P'+i, label:p.label||('樂器 '+(i+1)), bars:p.bars||[], notes:p.notes||[]}); });
    const hasPiano=!(out.length>0 && !a.rh.length && !a.lh.length && !a.showPiano);
    if(hasPiano){ out.push({k:'RH', label:'鋼琴右手（旋律）', bars:a.rhBars||[], notes:a.rh||[]});
      if(a.lh.length) out.push({k:'LH', label:'鋼琴左手', bars:a.lhBars||[], notes:a.lh||[]}); }
    return out;
  }
  function defaultVoiceKey(){
    const vs=pitchedVoices(); if(!vs.length) return 'RH';
    const voc=vs.find(v=>/人聲|vocal|voice|sing|melody|主唱/i.test(v.label));
    if(voc) return voc.k;
    const rh=vs.find(v=>v.k==='RH' && v.notes.length);
    return (rh||vs[0]).k;
  }
  function voiceByKey(k){ const vs=pitchedVoices(); return vs.find(v=>v.k===k) || vs.find(v=>v.k===defaultVoiceKey()) || vs[0] || {k:'RH', label:'旋律', bars:[], notes:[]}; }

  // 簡譜首調調號：小調用關係大調（例如 A 小調 → 1 = C，並顯示「A 小調」）
  function keyInfo(keyOpt){
    const a=S.arr, k0=(a&&a.key)||{fifths:0, mode:'major'};
    if(!keyOpt || keyOpt==='auto'){
      const pc=((k0.fifths*7)%12+12)%12;
      const maj=(Core.MAJOR_NAMES[k0.fifths]||'C').replace('#','♯').replace('b','♭');
      const isMin=k0.mode==='minor';
      const minNm=isMin?(Core.MINOR_NAMES[k0.fifths]||'Am').replace(/m$/,'').replace('#','♯').replace('b','♭')+' 小調':'';
      return {pc, label:`1 = ${maj}`, sub:minNm, useFlat:k0.fifths<0};
    }
    const pc=((+keyOpt)%12+12)%12;
    return {pc, label:`1 = ${KEY_NAMES[pc]}`, sub:'', useFlat:[1,3,5,8,10].includes(pc)};
  }

  function baseMidiOf(tonicPc, bars, octOpt){
    // 標準音高基準：1 放喺 G3(55)..F♯4(66) 之間最貼近一般歌譜（例如 1=C → C4=60，1=G → G3=55）
    let base=tonicPc<=6 ? 60+tonicPc : 48+tonicPc;
    if(octOpt==='1') return base-12;
    if(octOpt==='-1') return base+12;
    if(octOpt==='auto'){
      const ps=[];
      for(const b of (bars||[])) for(const p of (b||[])) if(!p.rest && p.pitches && p.pitches.length) ps.push(Math.max(...p.pitches));
      if(ps.length){
        ps.sort((x,y)=>x-y); const med=ps[ps.length>>1];
        while(med < base-7) base-=12;
        while(med > base+14) base+=12;
      }
    }
    return base;
  }

  function midiToJp(midi, baseMidi, useFlat){
    const diff=midi-baseMidi, oct=Math.floor(diff/12), semi=((diff%12)+12)%12;
    const [digit, acc]=(useFlat?SEMI_FLAT:SEMI_SHARP)[semi];
    return {digit, acc, oct};
  }

  // 歌詞取 / 寫（同主編輯器 Ed 共用 n.ly[verse]，MusicXML / 五線譜 / 簡譜完全同步）
  function lyGet(piece, v){ const n=(piece&&piece.notes||[]).find(n=>n.ly && n.ly[v]); return n?n.ly[v]:''; }
  function lySet(piece, v, t){
    if(!piece || !piece.notes) return;
    for(const n of piece.notes) if(n.ly){ n.ly[v]=''; if(n.ly.every(x=>!x)) delete n.ly; }
    t=String(t||'').trim(); if(!t) return;
    const n=piece.notes[0]; if(!n) return;
    n.ly=n.ly||[]; while(n.ly.length<=v) n.ly.push(''); n.ly[v]=t;
  }

  // 拆歌詞：中文逐字、英文逐字/連字號音節、底線 _ / ～ / ~ = 空一粒音（一字多音），標點自動略過
  function tokenizeLyrics(text){
    const out=[]; let w='';
    const flush=()=>{
      if(!w) return;
      if(/^[_~～]+$/.test(w)){ for(const _ of w) out.push(''); }
      else w.split(/(?<=-)/).forEach(x=>{ if(x && x!=='-') out.push(x); });
      w='';
    };
    for(const ch of String(text||'')){
      if(/\s/.test(ch) || SKIP_PUN.test(ch)){ flush(); continue; }
      if(ch==='_' || ch==='~' || ch==='～'){ flush(); out.push(''); continue; }
      if(CJK.test(ch)){ flush(); out.push(ch); continue; }
      w+=ch;
    }
    flush();
    return out;
  }

  // 將單個 piece 轉成 1 個或多個簡譜視覺 token
  function pieceToTokens(p, barIdx, baseMidi, useFlat){
    const nd=p.nd??p.d, beat=Math.floor((p.pos+1e-6)/4);
    const out=[];
    if(p.rest){
      if(nd>=4 && Math.abs(nd%4)<1e-6){
        const cnt=Math.round(nd/4);
        for(let k=0;k<cnt;k++) out.push({text:'0', acc:'', oct:0, ul:0, dot:false, rest:true, beat:Math.floor((p.pos+k*4+1e-6)/4), bar:barIdx, pos:p.pos+k*4, weight:0.9, piece:p});
      } else if(Math.abs(nd-6)<1e-6){
        out.push({text:'0', acc:'', oct:0, ul:0, dot:false, rest:true, beat, bar:barIdx, pos:p.pos, weight:0.9, piece:p});
        out.push({text:'0', acc:'', oct:0, ul:1, dot:false, rest:true, beat:Math.floor((p.pos+4+1e-6)/4), bar:barIdx, pos:p.pos+4, weight:0.58, piece:p});
      } else {
        const ul=nd<=0.55?3:nd<=1.6?2:nd<=3.1?1:0;
        const dot=(Math.abs(nd-3)<0.1 || Math.abs(nd-1.5)<0.1 || Math.abs(nd-0.75)<0.1);
        out.push({text:'0', acc:'', oct:0, ul, dot, rest:true, beat, bar:barIdx, pos:p.pos, weight:ul>=2?0.46:ul===1?0.58:0.9, piece:p});
      }
      return out;
    }
    const pitch=Math.max(...(p.pitches||[60]));
    const jp=midiToJp(pitch, baseMidi, useFlat);
    const isMain=!p.tiedFrom;
    if(nd>=8){
      const qCnt=Math.max(2, Math.floor(nd/4+1e-6)), rem=nd-qCnt*4;
      out.push({text:jp.digit, acc:jp.acc, oct:jp.oct, ul:0, dot:false, rest:false, isMain, tiedFrom:!!p.tiedFrom, tieStart:!!p.tie, pitch, beat, bar:barIdx, pos:p.pos, weight:0.95, piece:p});
      for(let k=1;k<qCnt;k++) out.push({text:'-', acc:'', oct:0, ul:0, dot:false, dash:true, rest:false, beat:Math.floor((p.pos+k*4+1e-6)/4), bar:barIdx, pos:p.pos+k*4, weight:0.82, piece:p});
      if(rem>=1.5) out[out.length-1].dot=true;
    } else if(Math.abs(nd-6)<0.1){
      out.push({text:jp.digit, acc:jp.acc, oct:jp.oct, ul:0, dot:true, rest:false, isMain, tiedFrom:!!p.tiedFrom, tieStart:!!p.tie, pitch, beat, bar:barIdx, pos:p.pos, weight:1.1, piece:p});
    } else if(Math.abs(nd-4)<0.1){
      out.push({text:jp.digit, acc:jp.acc, oct:jp.oct, ul:0, dot:false, rest:false, isMain, tiedFrom:!!p.tiedFrom, tieStart:!!p.tie, pitch, beat, bar:barIdx, pos:p.pos, weight:0.95, piece:p});
    } else {
      const ul=nd<=0.55?3:nd<=1.6?2:1;
      const dot=(Math.abs(nd-3)<0.1 || Math.abs(nd-1.5)<0.1 || Math.abs(nd-0.75)<0.1);
      out.push({text:jp.digit, acc:jp.acc, oct:jp.oct, ul, dot, rest:false, isMain, tiedFrom:!!p.tiedFrom, tieStart:!!p.tie, pitch, beat, bar:barIdx, pos:p.pos, weight:ul>=2?0.52:0.66, piece:p});
    }
    return out;
  }

  function buildBarsData(voiceKey, keyOpt, octOpt, foldEmpty){
    const v=voiceByKey(voiceKey), ki=keyInfo(keyOpt), useFlat=ki.useFlat || (S.arr&&S.arr.accPref==='flat');
    const baseMidi=baseMidiOf(ki.pc, v.bars, octOpt);
    const total=(S.arr&&S.arr.totalBars)||(v.bars||[]).length||0;
    const rawBars=[];
    for(let b=0;b<total;b++){
      const ps=v.bars[b]||[];
      const allRest=!ps.length || ps.every(p=>p.rest);
      const toks=[];
      for(const p of ps) toks.push(...pieceToTokens(p, b, baseMidi, useFlat));
      const chs=((S.arr&&S.arr.chords&&S.arr.chords[b])||[]).filter(Boolean);
      rawBars.push({bar:b, allRest, toks, chords:chs});
    }
    // 摺疊連續 4 小節以上嘅空白前奏 / 間奏
    const items=[];
    for(let i=0;i<rawBars.length;){
      if(foldEmpty && rawBars[i].allRest){
        let j=i; while(j<rawBars.length && rawBars[j].allRest) j++;
        if(j-i>=4){ items.push({fold:true, fromBar:i, toBar:j-1, count:j-i}); i=j; continue; }
      }
      items.push(rawBars[i]); i++;
    }
    return {voice:v, ki, baseMidi, items, rawBars};
  }

  function fillSelects(vSel, kSel){
    const vs=pitchedVoices();
    const prevV=vSel.value;
    vSel.innerHTML=vs.map(v=>`<option value="${v.k}">${String(v.label).replace(/</g,'&lt;')}</option>`).join('');
    vSel.value=vs.some(v=>v.k===prevV)?prevV:defaultVoiceKey();
    if(!kSel.options.length){
      const autoK=keyInfo('auto');
      kSel.innerHTML=`<option value="auto">自動（${autoK.label}）</option>`+KEY_NAMES.map((nm,i)=>`<option value="${i}">1 = ${nm}</option>`).join('');
    } else {
      const autoK=keyInfo('auto');
      kSel.options[0].textContent=`自動（${autoK.label}）`;
    }
  }

  /* ==================== 簡譜 PDF 排版與繪圖 ==================== */
  async function layoutPDF(st){
    const [W0,H0]=PAPER[st.paper];
    const W=st.orient==='l'?H0:W0, H=st.orient==='l'?W0:H0;
    const M=st.margin, M_BOTTOM=M+(st.pageNo==='off'?0:6), M_TOP=M+(st.header?4:0), contentW=W-2*M, avail=H-M_BOTTOM;
    const data=buildBarsData(st.jpVoice, st.jpKey, st.jpOct, st.jpFold);
    const pxW=Math.round(contentW/180*700/st.scale);
    const DPR=3;
    const FONT_ZH='"PingFang HK","Microsoft JhengHei","Noto Sans TC","Heiti TC",sans-serif';
    const FONT_NUM='"Georgia","Times New Roman","PingFang HK",serif';

    // 偵測有幾多段歌詞（至少留 1 段位置如果完全冇歌詞就緊湊排版）
    const activeVerses=[];
    for(let v=0;v<4;v++){
      if(data.rawBars.some(b=>b.toks.some(t=>t.isMain && lyGet(t.piece, v)))) activeVerses.push(v);
    }

    // 1. 標題 + 調號/拍號/速度標頭畫布（第 1 頁頂）
    function makeHeaderCanvas(){
      const hCss=78;
      const c=document.createElement('canvas'); c.width=Math.ceil(pxW*DPR); c.height=Math.ceil(hCss*DPR);
      const g=c.getContext('2d'); g.scale(DPR,DPR); g.fillStyle='#fff'; g.fillRect(0,0,pxW,hCss);
      g.fillStyle='#111'; g.textAlign='center'; g.textBaseline='top';
      g.font=`700 22px ${FONT_ZH}`; g.fillText(S.title||'未命名', pxW/2, 4);
      if(S.composer){ g.font=`12px ${FONT_ZH}`; g.textAlign='right'; g.fillStyle='#555'; g.fillText(S.composer, pxW-4, 28); }
      // 左邊：1 = C  4/4  ♩= 70
      const yMeta=46; g.fillStyle='#111'; g.textAlign='left'; g.textBaseline='middle';
      g.font=`700 14px ${FONT_ZH}`;
      const kTxt=data.ki.label+(data.ki.sub?`（${data.ki.sub}）`:'');
      g.fillText(kTxt, 4, yMeta+4);
      let x=14+g.measureText(kTxt).width;
      // 疊寫拍號（例如 4 / 4）
      const mBeats=S.arr.meter?S.arr.meter.beats:S.arr.B, mType=S.arr.meter?S.arr.meter.beatType:4;
      g.textAlign='center'; g.font=`700 11.5px ${FONT_NUM}`;
      g.fillText(String(mBeats), x+8, yMeta-3);
      g.beginPath(); g.moveTo(x+1, yMeta+4); g.lineTo(x+15, yMeta+4); g.lineWidth=1.1; g.strokeStyle='#111'; g.stroke();
      g.fillText(String(mType), x+8, yMeta+11);
      x+=28;
      g.textAlign='left'; g.font=`13px ${FONT_ZH}`;
      g.fillText(`♩ = ${S.arr.bpm}`, x, yMeta+4);
      // 右邊：聲部名稱
      g.textAlign='right'; g.font=`12.5px ${FONT_ZH}`; g.fillStyle='#444';
      g.fillText(`${data.voice.label}（簡譜）`, pxW-4, yMeta+4);
      return {canvas:c, w:pxW, h:hCss, isTitle:true};
    }

    // 2. 分行：每小節按音符密度計合理闊度，避免中文字重疊
    const estBarW=it=>{
      if(it.fold) return 128;
      let sum=18;
      for(const t of it.toks){
        const hasLy=t.isMain && activeVerses.some(v=>lyGet(t.piece,v));
        const baseW=t.ul>=2?15:t.ul===1?19:24;
        sum+=Math.max(baseW, hasLy?22:0)+(t.acc?6:0)+(t.dot?5:0);
      }
      return Math.max(84, sum);
    };
    const lines=[];
    const fixedBars=st.bars>0?st.bars:0;
    let idx=0;
    while(idx<data.items.length){
      if(fixedBars>0){
        lines.push(data.items.slice(idx, idx+fixedBars)); idx+=fixedBars; continue;
      }
      const cur=[]; let used=0;
      const maxPer=W>H?6:5;
      while(idx<data.items.length){
        const bw=estBarW(data.items[idx]);
        if(cur.length && (used+bw>pxW-10 || cur.length>=maxPer)) break;
        cur.push(data.items[idx]); used+=bw; idx++;
      }
      lines.push(cur);
    }

    // 3. 繪製每一行簡譜畫布
    function renderLineCanvas(lineItems, isLastLine){
      const lineVerses=activeVerses.filter(v=>lineItems.some(it=>!it.fold && it.toks.some(t=>t.isMain && lyGet(t.piece,v))));
      const hasChord=st.chords && lineItems.some(it=>!it.fold && it.chords && it.chords.length);
      // 計算呢一行所有音符嘅底線＋低八度點最底去到邊，確保歌詞同低音點之間留足清晰白邊
      let maxBelow=12;
      for(const it of lineItems){
        if(it.fold) continue;
        for(const t of it.toks){
          let btm=t.ul>0?(3.5+(t.ul-1)*3.6+1.5):1;
          if(t.oct<0){
            const cnt=Math.min(2, -t.oct);
            const yLowRel=5.5+(t.ul>0?t.ul*3.6+1.5:0);
            btm=Math.max(btm, yLowRel+(cnt-1)*4.5+2.0);
          }
          if(btm>maxBelow) maxBelow=btm;
        }
      }
      const yTop=6;
      const yChord=yTop+(hasChord?14:0);
      const yTie=yChord+(hasChord?10:6);
      const yDigit=yTie+22;
      const yLy0=yDigit+Math.max(16, Math.ceil(maxBelow))+21;
      const lyStep=22;
      const hCss=lineVerses.length?(yLy0+(lineVerses.length-1)*lyStep+10):(yDigit+Math.max(16, Math.ceil(maxBelow))+8);

      const c=document.createElement('canvas'); c.width=Math.ceil(pxW*DPR); c.height=Math.ceil(hCss*DPR);
      const g=c.getContext('2d'); g.scale(DPR,DPR); g.fillStyle='#fff'; g.fillRect(0,0,pxW,hCss);

      // 小節編號（行首左上角）
      const firstBarNo=(lineItems[0].fold?lineItems[0].fromBar:lineItems[0].bar)+1;
      if(S.show.barnum!=='off'){
        g.font=`10px ${FONT_ZH}`; g.fillStyle='#777'; g.textAlign='left'; g.textBaseline='top';
        g.fillText(String(firstBarNo), 2, yTop);
      }

      // 分配每小節橫向位置（最後一行若太短唔好過度拉闊）
      const rawWs=lineItems.map(estBarW);
      const sumW=rawWs.reduce((a,b)=>a+b,0)||1;
      const padL=4, padR=6, usableW=pxW-padL-padR;
      const fillRatio=(isLastLine && sumW < usableW*0.65) ? Math.min(1.25, usableW*0.72/sumW) : (usableW/sumW);
      const barWs=rawWs.map(w=>w*fillRatio);

      let bx=padL;
      // 開頭豎線
      const drawBarline=(x, dbl)=>{
        g.strokeStyle='#222'; g.lineWidth=1.05;
        g.beginPath(); g.moveTo(x, yDigit-14); g.lineTo(x, yDigit+12); g.stroke();
        if(dbl){
          g.lineWidth=2.4;
          g.beginPath(); g.moveTo(x+3.5, yDigit-14); g.lineTo(x+3.5, yDigit+12); g.stroke();
        }
      };

      const placed=[]; // 記錄所有音符座標，方便畫跨小節延音線
      lineItems.forEach((it, bi)=>{
        const bw=barWs[bi];
        if(bi>0) drawBarline(bx, false);
        if(it.fold){
          g.font=`12px ${FONT_ZH}`; g.fillStyle='#555'; g.textAlign='center'; g.textBaseline='middle';
          g.fillText(`— 休止 ${it.count} 小節（${it.fromBar+1}–${it.toBar+1}）—`, bx+bw/2, yDigit-1);
          bx+=bw;
          return;
        }
        // 每個小節編號（如選了「每個小節」）
        if(bi>0 && S.show.barnum==='all'){
          g.font=`9.5px ${FONT_ZH}`; g.fillStyle='#888'; g.textAlign='left'; g.textBaseline='top';
          g.fillText(String(it.bar+1), bx+4, yTop);
        }
        // 和弦名（選了顯示先畫）
        if(hasChord && it.chords && it.chords.length){
          g.font=`600 11.5px ${FONT_ZH}`; g.fillStyle='#222'; g.textAlign='left'; g.textBaseline='middle';
          const barSteps=S.arr.barSteps||16;
          for(const ch of it.chords){
            const cx=bx+8+(ch.step/barSteps)*(bw-16);
            g.fillText(ch.name, cx, yChord-2);
          }
        }
        // 排佈小節內所有 token
        const toks=it.toks;
        if(!toks.length){ bx+=bw; return; }
        const innerPad=11, innerW=Math.max(16, bw-2*innerPad);
        const ws=toks.map(t=>{
          const hasLy=t.isMain && lineVerses.some(v=>lyGet(t.piece,v));
          return Math.max(t.weight, hasLy?0.82:0.45)+(t.acc?0.18:0)+(t.dot?0.15:0);
        });
        const wTot=ws.reduce((a,b)=>a+b,0)||1;
        let cx=bx+innerPad;
        const barPlaced=[];
        toks.forEach((t, ti)=>{
          const sw=ws[ti]/wTot*innerW;
          const x=cx+sw*0.5;
          cx+=sw;
          const item={t, x, sw, bar:it.bar};
          barPlaced.push(item); placed.push(item);
        });

        // 畫數字、升降號、附點、高低八度點
        for(const item of barPlaced){
          const {t, x}=item;
          g.fillStyle='#111'; g.textAlign='center'; g.textBaseline='alphabetic';
          g.font=t.dash?`400 16px ${FONT_NUM}`:`700 17px ${FONT_NUM}`;
          g.fillText(t.text, x, yDigit);
          if(t.acc){
            g.font=`700 10.5px ${FONT_ZH}`; g.textAlign='right';
            g.fillText(t.acc, x-5.5, yDigit-7);
          }
          if(t.dot){
            g.beginPath(); g.arc(x+8.5, yDigit-5, 1.5, 0, Math.PI*2); g.fill();
          }
          // 高八度點（數字正上方）
          if(t.oct>0){
            const cnt=Math.min(2, t.oct);
            for(let k=0;k<cnt;k++){
              g.beginPath(); g.arc(x, yDigit-17-k*4.5, 1.45, 0, Math.PI*2); g.fill();
            }
          }
          // 低八度點（所有底線正下方！）
          if(t.oct<0){
            const cnt=Math.min(2, -t.oct);
            const yLowBase=yDigit+5.5+(t.ul>0?t.ul*3.6+1.5:0);
            for(let k=0;k<cnt;k++){
              g.beginPath(); g.arc(x, yLowBase+k*4.5, 1.45, 0, Math.PI*2); g.fill();
            }
          }
        }

        // 畫連貫底線（減時線：同一拍內相鄰嘅 8 分 / 16 分 / 32 分連埋一條線）
        for(let lv=1; lv<=3; lv++){
          const yU=yDigit+3.5+(lv-1)*3.6;
          g.strokeStyle='#111'; g.lineWidth=1.15;
          let runStart=null, runEnd=null;
          const flushRun=()=>{
            if(runStart==null) return;
            g.beginPath(); g.moveTo(runStart-5.5, yU); g.lineTo(runEnd+5.5, yU); g.stroke();
            runStart=runEnd=null;
          };
          for(let k=0;k<barPlaced.length;k++){
            const cur=barPlaced[k], prev=barPlaced[k-1];
            const ok=cur.t.ul>=lv;
            if(ok && prev && prev.t.ul>=lv && cur.t.beat===prev.t.beat){
              runEnd=cur.x;
            } else {
              flushRun();
              if(ok){ runStart=cur.x; runEnd=cur.x; }
            }
          }
          flushRun();
        }

        // 畫歌詞（每個字正中對齊音符下方）
        lineVerses.forEach((v, vi)=>{
          const yLy=yLy0+vi*lyStep;
          g.fillStyle='#111'; g.textAlign='center'; g.textBaseline='alphabetic';
          for(const item of barPlaced){
            if(!item.t.isMain) continue;
            const txt=lyGet(item.t.piece, v); if(!txt) continue;
            // 若中文字或英文音節闊過空間，自動微縮字體避免疊字
            let fs=13.5;
            g.font=`500 ${fs}px ${FONT_ZH}`;
            const tw=g.measureText(txt).width;
            if(tw > Math.max(16, item.sw*1.12)){
              fs=Math.max(9.5, fs*(Math.max(16, item.sw*1.12)/tw));
              g.font=`500 ${fs.toFixed(1)}px ${FONT_ZH}`;
            }
            g.fillText(txt, item.x, yLy);
          }
        });

        bx+=bw;
      });
      // 行尾小節線（全曲最後一行畫雙終止線）
      drawBarline(bx-(isLastLine?4:0), isLastLine);

      // 畫延音線（Tie arcs）
      g.strokeStyle='#222'; g.lineWidth=1.05;
      for(let i=0;i<placed.length;i++){
        const a=placed[i];
        if(!a.t.tieStart) continue;
        // 搵下一個同音符連接嘅非 dash token
        let b=null;
        for(let j=i+1;j<placed.length;j++){ if(!placed[j].t.dash){ b=placed[j]; break; } }
        const yArc=yDigit-19-(Math.max(0,a.t.oct,b?b.t.oct:0)*4.5);
        g.beginPath();
        if(b && b.t.tiedFrom){
          const midX=(a.x+b.x)/2, lift=Math.min(9, Math.max(4.5, (b.x-a.x)*0.12));
          g.moveTo(a.x+2, yArc);
          g.quadraticCurveTo(midX, yArc-lift, b.x-2, yArc);
        } else {
          // 跨行延音線：喺行尾畫半段弧線
          g.moveTo(a.x+2, yArc);
          g.quadraticCurveTo(a.x+10, yArc-5, Math.min(pxW-4, a.x+18), yArc-1);
        }
        g.stroke();
      }
      // 行首如果第一粒音係上一行延落嚟，畫半段入線
      if(placed.length && placed[0].t.tiedFrom){
        const f0=placed[0], yArc=yDigit-19-(Math.max(0,f0.t.oct)*4.5);
        g.beginPath(); g.moveTo(Math.max(4, f0.x-14), yArc-1); g.quadraticCurveTo(f0.x-7, yArc-5, f0.x-2, yArc); g.stroke();
      }
      return {canvas:c, w:pxW, h:hCss, isTitle:false};
    }

    const head=makeHeaderCanvas();
    const body=lines.map((ln,i)=>renderLineCanvas(ln, i===lines.length-1));
    const hmm=im=>im.h*contentW/im.w;
    const pages=[]; let cur=[], y=M;

    if(st.rows>0){
      for(let i=0;i<body.length;){
        const grp=body.slice(i, i+st.rows); i+=grp.length;
        const firstPg=pages.length===0;
        const top=firstPg?M:M_TOP;
        const headH=firstPg?(hmm(head)+3):0;
        const total=grp.reduce((a,im)=>a+hmm(im),0), room=avail-top-headH;
        let k=1, gap=st.gap;
        if(total+(grp.length-1)*gap>room){ k=Math.max(0.5,(room-(grp.length-1)*2)/total); gap=2; }
        else if(grp.length>1 && i<body.length) gap=Math.min(18,(room-total)/(grp.length-1));
        let yy=top; const pg=[];
        if(firstPg){ const hh=hmm(head); pg.push({im:head, x:M, y:yy, w:contentW, h:hh}); yy+=hh+3; }
        for(const im of grp){ const h=hmm(im)*k, w=contentW*k; pg.push({im, x:M+(contentW-w)/2, y:yy, w, h}); yy+=h+gap; }
        pages.push(pg);
      }
    } else {
      const hh=hmm(head); cur.push({im:head, x:M, y:M, w:contentW, h:hh}); y=M+hh+3;
      for(const im of body){
        const h=hmm(im);
        if(cur.length && y+h>avail){ pages.push(cur); cur=[]; y=M_TOP; }
        cur.push({im, x:M, y, w:contentW, h}); y+=h+st.gap;
      }
      if(cur.length) pages.push(cur);
    }
    return {W, H, M, pages};
  }

  /* ==================== 互動式「簡譜 ＋ 歌詞對齊」工作室 ==================== */
  let curVoice='RH', curVerse=0, selIdx=-1, selTied=-1, undoStk=[], redoStk=[], playTimer=null, mainList=[], tiedList=[], savedPrefs=null;
  function getPrefs(){
    const vl=staffLabelOf(curVoice)||curVoice;
    return {voiceLabel:vl, key:$('jpKey')?$('jpKey').value:'auto', oct:$('jpOct')?$('jpOct').value:'auto', fold:$('jpFold')?!!$('jpFold').checked:true, verse:curVerse||0};
  }
  function setPrefs(p){
    if(!p) return; savedPrefs=p;
    if(p.key && $('jpKey') && [...$('jpKey').options].some(o=>o.value===String(p.key))) $('jpKey').value=String(p.key);
    if(p.oct!=null && $('jpOct')) $('jpOct').value=String(p.oct);
    if(p.fold!=null && $('jpFold')) $('jpFold').checked=!!p.fold;
    if(p.verse!=null && $('jpVerse')){ curVerse=+p.verse||0; $('jpVerse').value=String(curVerse); }
  }

  function voiceNotesRef(vk){
    const a=S.arr; if(!a) return null;
    if(vk==='RH') return a.rh;
    if(vk==='LH') return a.lh;
    if(/^P\d+$/.test(vk)){ const p=(a.parts||[])[+vk.slice(1)]; return p?p.notes:null; }
    return null;
  }
  function cloneNotes(list){
    return (list||[]).map(n=>({...n, ly:n.ly?n.ly.slice():undefined, art:n.art?{...n.art}:undefined}));
  }
  function getMainPieces(){
    const v=voiceByKey(curVoice), out=[];
    (v.bars||[]).forEach((ps, b)=>{
      for(const p of (ps||[])) if(!p.rest && !p.tiedFrom) out.push({piece:p, bar:b, pos:p.pos});
    });
    return out;
  }
  function snapshot(){
    const ns=voiceNotesRef(curVoice); if(!ns) return;
    undoStk.push({notes:cloneNotes(ns), selIdx, selTied});
    if(undoStk.length>80) undoStk.shift();
    redoStk=[];
  }
  function applySnap(st){
    const ns=voiceNotesRef(curVoice); if(!ns || !st) return;
    ns.length=0; for(const n of cloneNotes(st.notes)) ns.push(n);
    Core.layoutBars(S.arr, true); buildPart();
    selIdx=st.selIdx; selTied=st.selTied;
    S.dirty=true; drawGrid(); syncMainScore();
  }
  function syncMainScore(){ if(S.arr) renderScore(); }

  function auditionNote(pitch){
    if(pitch==null) return;
    ensureSampler().then(()=>{
      if(sampler) try{ sampler.triggerAttackRelease(Tone.Frequency(pitch,'midi').toNote(), '8n', undefined, 0.75); }catch(e){}
    });
  }

  function updateSelInfo(){
    const el=$('jpSelInfo'), spBtn=$('jpSplitNote');
    if(selTied>=0 && selTied<tiedList.length){
      const it=tiedList[selTied];
      const tag=it.dash?'長音延長（-）':'連音延長（⌒）';
      el.textContent=`已揀：第 ${it.bar+1} 小節（${tag}）— 撳「✂ 拆開連音」或雙擊佢，就會變獨立音符放歌詞`;
      if(spBtn){ spBtn.textContent='✂ 拆開連音（變獨立音）'; spBtn.style.background='#fef3c7'; spBtn.style.borderColor='#d97706'; }
      return;
    }
    if(spBtn){ spBtn.textContent='✂ 拆開連音 / 長音'; spBtn.style.background=''; spBtn.style.borderColor=''; }
    if(selIdx<0 || selIdx>=mainList.length){
      el.textContent=`共 ${mainList.length} 粒可填歌詞嘅音符 · 撳下面任何一粒音（或連音 ⌒）嚟揀`;
      return;
    }
    const it=mainList[selIdx], ly=lyGet(it.piece, curVerse);
    const ki=keyInfo($('jpKey').value), baseMidi=baseMidiOf(ki.pc, voiceByKey(curVoice).bars, $('jpOct').value);
    const pitch=Math.max(...(it.piece.pitches||[60])), jp=midiToJp(pitch, baseMidi, ki.useFlat);
    const octStr=jp.oct>0?'（高八度）':jp.oct<0?'（低八度）':'';
    el.textContent=`已揀：第 ${it.bar+1} 小節・第 ${selIdx+1}/${mainList.length} 粒（簡譜 ${jp.acc}${jp.digit}${octStr}）・字：${ly?`「${ly}」`:'（空）'}`;
  }

  function drawGrid(){
    const grid=$('jpGrid'); if(!S.arr){ grid.innerHTML=''; return; }
    const data=buildBarsData(curVoice, $('jpKey').value, $('jpOct').value, $('jpFold').checked);
    mainList=[]; tiedList=[];
    const esc=s=>String(s).replace(/[<&"]/g,c=>({'<':'&lt;','&':'&amp;','"':'&quot;'})[c]);
    let html='';
    for(const it of data.items){
      if(it.fold){
        html+=`<div class="jpmeas fold">第 ${it.fromBar+1}–${it.toBar+1} 小節（休止 ${it.count} 小節）</div>`;
        continue;
      }
      html+=`<div class="jpmeas" data-bar="${it.bar}"><span class="jpmeas-n">${it.bar+1}</span><div class="jpmeas-body">`;
      for(const t of it.toks){
        let mi=-1, ti=-1;
        if(t.isMain){ mi=mainList.length; mainList.push({piece:t.piece, bar:it.bar, pos:t.pos, pitch:t.pitch}); }
        else if(!t.rest){
          const pp=t.pitch ?? (t.piece&&t.piece.pitches?Math.max(...t.piece.pitches):60);
          ti=tiedList.length; tiedList.push({piece:t.piece, bar:it.bar, pos:t.pos, pitch:pp, dash:!!t.dash});
        }
        const cls=t.isMain?('jptok note'+(mi===selIdx?' sel':'')):(t.rest?'jptok rest':('jptok tied'+(ti===selTied?' sel':'')));
        const tip=ti>=0?' title="連音延長：撳佢再撳「✂ 拆開連音」或雙擊佢，就可以喺度放歌詞"':'';
        const hiDots=t.oct>0?'•'.repeat(Math.min(2,t.oct)).split('').map(()=>'<span>•</span>').join(''):'';
        const loDots=t.oct<0?'•'.repeat(Math.min(2,-t.oct)).split('').map(()=>'<span>•</span>').join(''):'';
        const uls=t.ul>0?'<i></i>'.repeat(t.ul):'';
        const mainStr=(t.acc?`<sup>${t.acc}</sup>`:'')+t.text+(t.dot?'·':'');
        const ly=t.isMain?lyGet(t.piece, curVerse):'';
        const lyHtml=t.isMain?`<div class="jp-ly${ly?'':' empty'}">${ly?esc(ly):'·'}</div>`:`<div class="jp-ly empty">${t.tiedFrom?'⌒':(t.dash?'—':'')}</div>`;
        html+=`<div class="${cls}"${tip} ${mi>=0?`data-mi="${mi}"`:''} ${ti>=0?`data-ti="${ti}"`:''} data-bar="${it.bar}" data-pos="${t.pos}">`
          +`<div class="jp-note-box"><div class="jp-hi">${hiDots}</div><div class="jp-main">${mainStr}</div><div class="jp-ul">${uls}</div><div class="jp-lo">${loDots}</div></div>`
          +lyHtml+`</div>`;
      }
      html+=`</div></div>`;
    }
    grid.innerHTML=html || '<span class="muted">呢個聲部未有音符。</span>';
    if(selIdx>=mainList.length) selIdx=mainList.length-1;
    if(selTied>=tiedList.length) selTied=-1;
    grid.querySelectorAll('.jptok.note').forEach(el=>{
      const mi=+el.dataset.mi;
      el.onclick=()=>{
        selIdx=mi; selTied=-1;
        grid.querySelectorAll('.jptok.sel').forEach(x=>x.classList.remove('sel'));
        el.classList.add('sel');
        updateSelInfo();
        auditionNote(mainList[mi].pitch);
      };
      el.ondblclick=e=>{ e.stopPropagation(); selIdx=mi; selTied=-1; inlineEdit(mi); };
    });
    grid.querySelectorAll('.jptok.tied').forEach(el=>{
      const ti=+el.dataset.ti;
      el.onclick=()=>{
        selTied=ti; selIdx=-1;
        grid.querySelectorAll('.jptok.sel').forEach(x=>x.classList.remove('sel'));
        el.classList.add('sel');
        updateSelInfo();
        auditionNote(tiedList[ti].pitch);
      };
      el.ondblclick=e=>{ e.stopPropagation(); selTied=ti; selIdx=-1; const newMi=splitSelectedNote(false); if(newMi>=0) inlineEdit(newMi); };
    });
    updateSelInfo();
  }

  function scrollSelIntoView(){
    const q=selIdx>=0?`.jptok[data-mi="${selIdx}"]`:(selTied>=0?`.jptok[data-ti="${selTied}"]`:null);
    const el=q?$('jpGrid').querySelector(q):null;
    if(el) el.scrollIntoView({block:'nearest', inline:'nearest'});
  }

  // 拆開連音（⌒ / -）或者將一粒較長嘅單音一分為二，變成兩個獨立音符（可以各自放歌詞，並同步更新五線譜同播放）
  function splitSelectedNote(pullNext){
    const ns=voiceNotesRef(curVoice); if(!ns) return -1;
    const bs=S.arr.barSteps||16;
    let cutStep=-1;
    if(selTied>=0 && selTied<tiedList.length){
      const it=tiedList[selTied];
      cutStep=it.bar*bs+it.pos;
    } else if(selIdx>=0 && selIdx<mainList.length){
      const it=mainList[selIdx], p=it.piece;
      const d=p.d||0;
      if(d<2-1e-6){ $('jpPasteMsg').textContent='呢粒音已經係十六分音符，唔可以再拆細。'; return -1; }
      const half=d>=8?4:(d>=6?4:(d>=4?2:1));
      cutStep=it.bar*bs+it.pos+half;
    } else {
      $('jpPasteMsg').textContent='請先撳下面一粒連音（⌒）或者長音嚟揀。'; return -1;
    }
    const targets=ns.filter(n=>n.s<cutStep-1e-6 && n.e>cutStep+1e-6);
    if(!targets.length){ $('jpPasteMsg').textContent='呢個位置搵唔到可以拆開嘅長音。'; return -1; }
    snapshot();
    for(const n of targets){
      const origEnd=n.e;
      n.e=cutStep;
      const n2={...n, id:Core.nextId(), s:cutStep, e:origEnd};
      delete n2.ly;
      ns.push(n2);
    }
    ns.sort((a,b)=>a.s-b.s||a.pitch-b.pitch);
    Core.layoutBars(S.arr, true); buildPart();
    selTied=-1;
    drawGrid();
    // 搵返啱啱拆出嚟嗰粒新音符
    const newMi=mainList.findIndex(x=>Math.abs((x.bar*bs+x.pos)-cutStep)<0.05);
    if(newMi>=0){
      selIdx=newMi;
      if(pullNext){
        const L=getMainPieces();
        const vals=L.map(x=>lyGet(x.piece, curVerse));
        if(!vals[newMi]){ vals.splice(newMi, 1); vals.push(''); L.forEach((x,i)=>lySet(x.piece, curVerse, vals[i]||'')); }
      }
    }
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
    $('jpPasteMsg').textContent=pullNext?'已拆開連音並將後面歌詞拉過嚟！':'已拆開成獨立音符！而家可以雙擊打字，或者撳「← 前移一格」將後面個字拉過嚟。';
    return newMi;
  }

  function inlineEdit(mi){
    if(mi<0 || mi>=mainList.length) return;
    const tile=$('jpGrid').querySelector(`.jptok[data-mi="${mi}"]`); if(!tile) return;
    const lyDiv=tile.querySelector('.jp-ly'); if(!lyDiv) return;
    const cur=lyGet(mainList[mi].piece, curVerse);
    const inp=document.createElement('input'); inp.className='jp-ly-in'; inp.value=cur;
    lyDiv.innerHTML=''; lyDiv.appendChild(inp); inp.focus(); inp.select();
    let done=false;
    const finish=(adv)=>{
      if(done) return; done=true;
      const val=inp.value.trim();
      if(val!==cur){ snapshot(); lySet(mainList[mi].piece, curVerse, val); S.dirty=true; syncMainScore(); }
      if(adv){ selIdx=Math.max(0, Math.min(mainList.length-1, mi+adv)); }
      drawGrid(); scrollSelIntoView();
      if(adv && selIdx!==mi) inlineEdit(selIdx);
    };
    inp.onkeydown=e=>{
      e.stopPropagation();
      if(e.isComposing || e.keyCode===229) return;
      if(e.key==='Enter'){ e.preventDefault(); finish(0); }
      else if(e.key==='Tab'){ e.preventDefault(); finish(e.shiftKey?-1:1); }
      else if(e.key==='Escape'){ e.preventDefault(); done=true; drawGrid(); }
    };
    inp.onblur=()=>finish(0);
  }

  // 右移一格（插入空白位：目前字同後面所有字一齊向右推 1 粒音！）
  function shiftRight(){
    if(selTied>=0){ splitSelectedNote(false); return; }
    if(selIdx<0 || selIdx>=mainList.length){ $('jpPasteMsg').textContent='請先撳下面一粒音符'; return; }
    snapshot();
    const L=getMainPieces();
    const vals=L.map(x=>lyGet(x.piece, curVerse));
    vals.splice(selIdx, 0, '');
    L.forEach((x,i)=>lySet(x.piece, curVerse, vals[i]||''));
    selIdx=Math.min(L.length-1, selIdx+1);
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
  }

  // 左移一格（將目前及後面嘅字拉前 1 粒音；如果揀緊連音 ⌒，直接拆開並拉前後面個字！）
  function shiftLeft(){
    if(selTied>=0){ splitSelectedNote(true); return; }
    if(selIdx<0 || selIdx>=mainList.length){ $('jpPasteMsg').textContent='請先撳下面一粒音符'; return; }
    snapshot();
    const L=getMainPieces();
    const vals=L.map(x=>lyGet(x.piece, curVerse));
    if(!vals[selIdx]){
      // 目前係空位：刪走呢個空位，後面全部拉前 1 格
      vals.splice(selIdx, 1); vals.push('');
    } else if(selIdx>0 && !vals[selIdx-1]){
      // 前一粒係空位：刪走前面個空位，目前同後面全部拉前 1 格
      vals.splice(selIdx-1, 1); vals.push('');
      selIdx=Math.max(0, selIdx-1);
    } else {
      // 刪走目前字，後面拉前 1 格（可隨時 Ctrl+Z 復原）
      vals.splice(selIdx, 1); vals.push('');
    }
    L.forEach((x,i)=>lySet(x.piece, curVerse, vals[i]||''));
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
  }

  // 刪目前粒字，後面全部拉前
  function deleteWordPull(){
    if(selIdx<0 || selIdx>=mainList.length){ $('jpPasteMsg').textContent='請先撳下面一粒音符'; return; }
    snapshot();
    const L=getMainPieces();
    const vals=L.map(x=>lyGet(x.piece, curVerse));
    vals.splice(selIdx, 1); vals.push('');
    L.forEach((x,i)=>lySet(x.piece, curVerse, vals[i]||''));
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
  }

  // 喺目前位置插入一個或幾個字，後面全部推後
  function insertWordsAtCursor(){
    if(selIdx<0 || selIdx>=mainList.length){ $('jpPasteMsg').textContent='請先撳下面一粒音符'; return; }
    const txt=prompt('輸入要插入嘅字（可輸入一個或幾個字，後面歌詞會自動推後）：','');
    if(!txt) return;
    const toks=tokenizeLyrics(txt); if(!toks.length) return;
    snapshot();
    const L=getMainPieces();
    const vals=L.map(x=>lyGet(x.piece, curVerse));
    vals.splice(selIdx, 0, ...toks);
    L.forEach((x,i)=>lySet(x.piece, curVerse, vals[i]||''));
    selIdx=Math.min(L.length-1, selIdx+toks.length);
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
  }

  function fillFromText(startIdx, clearRest){
    const toks=tokenizeLyrics($('jpPasteText').value);
    if(!toks.length){ $('jpPasteMsg').textContent='文字框入面未有歌詞'; return; }
    const L=getMainPieces(); if(!L.length){ $('jpPasteMsg').textContent='呢個聲部未有音符'; return; }
    snapshot();
    if(clearRest) for(let i=startIdx;i<L.length;i++) lySet(L[i].piece, curVerse, '');
    let filled=0;
    for(let k=0;k<toks.length && startIdx+k<L.length;k++){
      lySet(L[startIdx+k].piece, curVerse, toks[k]); filled++;
    }
    selIdx=Math.min(L.length-1, startIdx);
    S.dirty=true; drawGrid(); scrollSelIntoView(); syncMainScore();
    const extra=toks.length>L.length-startIdx?`（歌詞多出 ${toks.length-(L.length-startIdx)} 字未填）`:'';
    $('jpPasteMsg').textContent=`已填入 ${filled} 粒音${extra}！撳下面音符再用「→ 後移 / ← 前移」微調就得。`;
  }

  function stopAudition(){
    if(playTimer){ clearInterval(playTimer); playTimer=null; }
    if(S.playing) pause();
    $('jpStopPlay').hidden=true; $('jpPlayFrom').hidden=false;
    $('jpGrid').querySelectorAll('.jptok.playing').forEach(x=>x.classList.remove('playing'));
  }
  async function startAudition(){
    stopAudition();
    const bar=(selIdx>=0 && mainList[selIdx])?mainList[selIdx].bar:0;
    const q0=toPlayQ(bar*S.arr.B);
    seekQ(q0);
    $('jpPlayFrom').hidden=true; $('jpStopPlay').hidden=false;
    await play();
    playTimer=setInterval(()=>{
      if(!S.playing){ stopAudition(); return; }
      const sq=toScoreQ(curQ()), stp=sq*4;
      let hit=-1;
      for(let i=0;i<mainList.length;i++){
        const a=mainList[i].bar*S.arr.barSteps+mainList[i].pos;
        if(a<=stp+0.5) hit=i; else break;
      }
      $('jpGrid').querySelectorAll('.jptok.playing').forEach(x=>x.classList.remove('playing'));
      if(hit>=0){
        const el=$('jpGrid').querySelector(`.jptok[data-mi="${hit}"]`);
        if(el){ el.classList.add('playing'); el.scrollIntoView({block:'nearest', inline:'nearest'}); }
      }
    }, 80);
  }

  function open(preferVoice){
    if(!S.arr){ alert('先上載音頻或者匯入樂譜。'); return; }
    fillSelects($('jpVoice'), $('jpKey'));
    if(savedPrefs){
      const sp=savedPrefs; savedPrefs=null;
      const vk=sp.voiceLabel?staffKeyOf(sp.voiceLabel):null;
      if(!preferVoice && vk && [...$('jpVoice').options].some(o=>o.value===vk)) $('jpVoice').value=vk;
      if(sp.key && [...$('jpKey').options].some(o=>o.value===String(sp.key))) $('jpKey').value=String(sp.key);
      if(sp.oct!=null) $('jpOct').value=String(sp.oct);
      if(sp.fold!=null) $('jpFold').checked=!!sp.fold;
      if(sp.verse!=null) $('jpVerse').value=String(+sp.verse||0);
    }
    if(preferVoice && [...$('jpVoice').options].some(o=>o.value===preferVoice)) $('jpVoice').value=preferVoice;
    curVoice=$('jpVoice').value; curVerse=+$('jpVerse').value||0;
    undoStk=[]; redoStk=[]; selIdx=0; selTied=-1; $('jpPasteMsg').textContent='';
    drawGrid();
    $('jpDlg').hidden=false;
  }

  $('btnJianpu').onclick=()=>open();
  $('jpVoice').onchange=()=>{ curVoice=$('jpVoice').value; undoStk=[]; redoStk=[]; selIdx=0; selTied=-1; drawGrid(); };
  $('jpKey').onchange=drawGrid;
  $('jpOct').onchange=drawGrid;
  $('jpFold').onchange=drawGrid;
  $('jpVerse').onchange=()=>{ curVerse=+$('jpVerse').value||0; undoStk=[]; redoStk=[]; drawGrid(); };
  $('jpFillStart').onclick=()=>fillFromText(0, true);
  $('jpFillCur').onclick=()=>fillFromText(Math.max(0, selIdx), false);
  $('jpPullText').onclick=()=>{
    const L=getMainPieces();
    $('jpPasteText').value=L.map(x=>lyGet(x.piece, curVerse)||'_').join('').replace(/_+$/,'');
    $('jpPasteMsg').textContent='已讀出現有歌詞到文字框。';
  };
  $('jpClearAll').onclick=()=>{
    if(!confirm('清空呢一段嘅全部歌詞？（可以撳「復原」）')) return;
    snapshot();
    for(const x of getMainPieces()) lySet(x.piece, curVerse, '');
    S.dirty=true; drawGrid(); syncMainScore();
  };
  $('jpShiftR').onclick=shiftRight;
  $('jpShiftL').onclick=shiftLeft;
  $('jpSplitNote').onclick=()=>splitSelectedNote(false);
  $('jpDelWord').onclick=deleteWordPull;
  $('jpInsWord').onclick=()=>{ if(selTied>=0){ const mi=splitSelectedNote(false); if(mi>=0) insertWordsAtCursor(); return; } insertWordsAtCursor(); };
  $('jpEditOne').onclick=()=>{ if(selTied>=0){ const mi=splitSelectedNote(false); if(mi>=0) inlineEdit(mi); return; } inlineEdit(selIdx); };
  $('jpUndo').onclick=()=>{ if(!undoStk.length) return; const ns=voiceNotesRef(curVoice); if(ns) redoStk.push({notes:cloneNotes(ns), selIdx, selTied}); applySnap(undoStk.pop()); };
  $('jpRedo').onclick=()=>{ if(!redoStk.length) return; const ns=voiceNotesRef(curVoice); if(ns) undoStk.push({notes:cloneNotes(ns), selIdx, selTied}); applySnap(redoStk.pop()); };
  $('jpPlayFrom').onclick=startAudition;
  $('jpStopPlay').onclick=stopAudition;
  $('jpSaveXml').onclick=()=>{
    exportMusicXML();
    const cnt=getMainPieces().filter(x=>lyGet(x.piece, curVerse)).length;
    $('jpPasteMsg').textContent=`已儲存 MusicXML（含 ${cnt} 字歌詞同所有音符位置），下次直接匯入就 100% 還原！`;
  };
  $('jpToPdf').onclick=()=>{
    stopAudition(); $('jpDlg').hidden=true;
    exportPDF('jianpu');
    if([...$('pdJpVoice').options].some(o=>o.value===curVoice)) $('pdJpVoice').value=curVoice;
    $('pdJpKey').value=$('jpKey').value; $('pdJpOct').value=$('jpOct').value; $('pdJpFold').value=$('jpFold').checked?'1':'0';
    refreshPdfPreview();
  };
  $('jpClose').onclick=()=>{ stopAudition(); $('jpDlg').hidden=true; };
  window.addEventListener('keydown', e=>{
    if($('jpDlg').hidden) return;
    if(e.target.tagName==='TEXTAREA' || e.target.tagName==='INPUT' || e.target.tagName==='SELECT') return;
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); $('jpUndo').click(); return; }
    if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='y'){ e.preventDefault(); $('jpRedo').click(); return; }
    if(e.key==='ArrowRight'){ e.preventDefault(); if(mainList.length){ selTied=-1; selIdx=Math.min(mainList.length-1, selIdx+1); drawGrid(); scrollSelIntoView(); auditionNote(mainList[selIdx].pitch); } }
    else if(e.key==='ArrowLeft'){ e.preventDefault(); if(mainList.length){ selTied=-1; selIdx=Math.max(0, selIdx-1); drawGrid(); scrollSelIntoView(); auditionNote(mainList[selIdx].pitch); } }
    else if(e.key===' '){ e.preventDefault(); shiftRight(); }
    else if(e.key==='Backspace'){ e.preventDefault(); shiftLeft(); }
    else if(e.key==='Delete'){ e.preventDefault(); deleteWordPull(); }
    else if(e.key==='Enter'){ e.preventDefault(); if(selTied>=0){ const mi=splitSelectedNote(false); if(mi>=0) inlineEdit(mi); } else inlineEdit(selIdx); }
    else if(e.key.toLowerCase()==='p'){ e.preventDefault(); playTimer?stopAudition():startAudition(); }
    else if(e.key==='Escape'){ e.preventDefault(); $('jpClose').click(); }
  });

  return {open, fillSelects, layoutPDF, tokenizeLyrics, midiToJp, pieceToTokens, getPrefs, setPrefs};
})();
// 將主程式核心狀態與工具同步掛載到 window，確保所有外掛 js/*.js 模組 100% 穩定讀取
window.$ = $;
window.S = S;
window.audioEl = audioEl;
window.Core = Core;
window.Hum = Hum;
window.Jianpu = Jianpu;
window.KeyMap = KeyMap;
window.Live = Live;
window.Ed = Ed;
window.AudioUnlock = AudioUnlock;
window.Arranger = Arranger;
window.Harm = Harm;
window.Beau = Beau;
window.ChordUI = ChordUI;
window.Preview = Preview;
window.ChordAI = ChordAI;
window.JSPDF_URL = JSPDF_URL;
window.swingQ = swingQ;
window.ScoreMIDI = ScoreMIDI;
window.ArrUI = ArrUI;
window.renderScore = renderScore;
window.buildPart = buildPart;
window.refreshChrome = refreshChrome;
window.syncTimesig = syncTimesig;
window.ensureSampler = ensureSampler;
window.play = play;
window.pause = pause;
window.stopAll = stopAll;
window.seekQ = seekQ;
window.loadTracks = loadTracks;
window.ensureTimesig = ensureTimesig;
window.PV = PV;
window.playTotalQ = playTotalQ;
window.Art = Art;
window.hairpinSteps = hairpinSteps;
window.exprTimeMap = exprTimeMap;
window.exprNoteMods = exprNoteMods;
window.exprTempoMultAtQ = exprTempoMultAtQ;
window.pianoDb = pianoDb;
window.pedEnd = pedEnd;
window.SAL = SAL;
window.SAL_BASE = SAL_BASE;
window.makeKit = makeKit;
window.makeGM = makeGM;
window.encodeWav2 = encodeWav2;
window.download = download;
window.busy = busy;
window.loadScript = loadScript;
window.JSZIP_URL = JSZIP_URL;
window.curQ = curQ;
window.loadMusicXML = loadMusicXML;
window.showEmpty = showEmpty;
Object.defineProperty(window, 'sampler', { get(){ return sampler; }, configurable: true });

