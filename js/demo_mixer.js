/* ==================== v60 唱作人 Demo 錄音室 ＋ 迷你多軌混音台 ＋ 專業 DAW 橋接 (js/demo_mixer.js) ====================
   純瀏覽器 Web Audio API + JSZip（附 100% 離線內建 ZIP 封裝備援），零額外安裝：
   1. 🎙️ 真人清唱參考軌（Vocal Demo Audio Track）：
      - 戴耳筒跟伴奏錄音、1 小節預備拍、即時電平表、互動波形預覽、毫秒級延遲校準（Latency Offset）、分段重錄（Punch-in ＋ 25ms Crossfade）
      - 播放樂譜時精準同步跟隨速度與任何小節位置（亦支援匯入現有 WAV/MP3/M4A 清唱檔）
   2. 🎚️ 迷你多軌混音台（Mini Mixer）：
      - 每條軌道（鋼琴、真人清唱、弦樂／結他／低音／鼓各分部）獨立推桿：音量 (dB)、左右聲道 (Pan)、殘響發送 (Reverb Send)、靜音 (M) / 獨奏 (S)
      - 一鍵「🎙 人聲避讓（Vocal Ducking：有人聲時伴奏自動平滑收細約 2.5 dB 兼讓出 1.8 kHz 中頻）」與「🎹 空間母帶潤色（Master Warmth）」
      - 即時播放與離線匯出 WAV／MP3 完全同步生效
   3. 🎛️ 專業 DAW 橋接一鍵工程匯出包（Logic Pro / Cubase / Synthesizer V Studio）：
      - 多軌標準 SMF Type-1 MIDI（含獨立分軌＋完整速度圖＋MIDI Marker 段落標記＋歌詞 Meta）
      - 純人聲單軌主旋律歌詞 MusicXML（*_Vocal_SynthV.musicxml，專為 Synthesizer V Studio 優化）
      - 分軌音頻 Stems WAV ＋ 真人清唱原檔 WAV ＋ 歌曲結構與 0243 歌詞摘要 (.txt)
   ==================================================================================================================== */
window.DemoMixer = (() => {
  const $d = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const dbToLin = db => Math.pow(10, db / 20);
  const esc = s => String(s == null ? '' : s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  const xmlEsc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeName = s => String(s || 'score').replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '') || 'score';

  /* ==================== 一、狀態與混音參數 ==================== */
  let built = false;
  let openFlag = false;
  let activeTab = 'vocal';

  // 混音設定（每軌：volDb, pan, revSend, mute, solo）
  const mixState = {
    masterDb: 0,
    duckOn: true,
    duckDb: 2.5,
    warmthOn: true,
    exportIncludeVocal: true,
    channels: {
      piano: { volDb: 0, pan: 0, revSend: 0.16, mute: false, solo: false },
      vocal: { volDb: 1.5, pan: 0, revSend: 0.28, mute: false, solo: false }
    }
  };

  // 即時 Web Audio / Tone 總線節點
  let busReady = false;
  let masterLimiter = null, masterGain = null, warmthLow = null, warmthHigh = null;
  let masterReverb = null, masterRevRet = null;
  let acompDuckGain = null, acompMidDip = null;
  const chNodes = new Map(); // chKey -> { input, panner, gain, revSend, isVocal }

  // 真人清唱參考軌狀態
  const vocal = {
    buffer: null,       // AudioBuffer (mono or stereo, song-aligned from t=0)
    envelope: null,     // Float32Array RMS per 50ms frame (for Vocal Ducking)
    envStepSec: 0.05,
    latencyMs: -60,     // 預設 -60ms 補償常見麥克風與耳筒緩衝延遲；匯入 AI 歌聲檔自動歸 0ms
    enabled: true,
    autoMuteMidiVoice: true, // v99：匯入 OpenUtau / SynthV / 真人歌聲時自動靜音原 MIDI 人聲軌，防重疊
    sourceKind: 'mic',       // 'mic' | 'import'
    recording: false,
    phase: 'idle',      // v70 明確狀態機：'idle' | 'arming' | 'countin' | 'recording' | 'stopping'
    countInTimers: [],
    countInSynth: null,
    recPrevSpeed: null,
    recCtx: null,       // 獨立專用 Web AudioContext（避開 Tone.js 內部 suspend／wrapper 衝突）
    recStream: null,
    recSource: null,
    recProc: null,
    recSink: null,      // 保留參考防瀏覽器 GC 回收靜音節點導致停錄
    recChunks: [],
    recSampleRate: 44100,
    recStartedAt: 0,
    recTimerId: null,
    recHealthTimer: null,
    recStartSongSec: 0,
    recPunchEndSec: null,
    recAutoStopTimer: null,
    playNode: null,     // 目前同步重播嘅 AudioBufferSourceNode
    playStartCtx: 0,
    playOffsetSec: 0,
    playRate: 1,
    lastDuckActive: false
  };

  function setStat(msg) {
    const el = $d('dmStat');
    if (el) el.textContent = msg;
  }

  function ensureChannelConfig(key, defVol = 0, defRev = 0.22) {
    if (!mixState.channels[key]) {
      mixState.channels[key] = { volDb: defVol, pan: 0, revSend: defRev, mute: false, solo: false };
    }
    return mixState.channels[key];
  }

  function activePartList() {
    const a = S && S.arr;
    if (!a) return [];
    return (a.parts || []).map((p, i) => ({
      key: 'P' + i,
      idx: i,
      part: p,
      label: p.label || ('樂器 ' + (i + 1)),
      isDrum: !!p.drum
    })).filter(x => (x.part.notes && x.part.notes.length) || x.part.user);
  }

  function allChannelDescriptors() {
    const list = [
      { key: 'vocal', label: '🎙️ 真人清唱 Demo', tag: vocal.buffer ? (vocal.buffer.duration.toFixed(1) + 's') : '未錄音', isVocal: true, defVol: 1.5, defRev: 0.28 },
      { key: 'piano', label: '🎹 鋼琴主軌', tag: '大譜表', isVocal: false, defVol: 0, defRev: 0.16 }
    ];
    for (const p of activePartList()) {
      list.push({
        key: p.key,
        label: (p.isDrum ? '🥁 ' : '🎻 ') + p.label,
        tag: p.isDrum ? '鼓組' : '分部',
        isVocal: false,
        defVol: p.part.vol != null ? clamp(p.part.vol, -18, 6) : (p.isDrum ? -4 : -3),
        defRev: p.isDrum ? 0.08 : 0.26
      });
    }
    for (const d of list) ensureChannelConfig(d.key, d.defVol, d.defRev);
    return list;
  }

  /* ==================== 二、純數學混音與人聲避讓演算法（可獨立單測） ==================== */
  function computeEffectiveChannelGains(channelsMap, activeKeys) {
    // 實作標準 DAW Mute / Solo 邏輯：任何有效軌道 Solo 時，只播 Solo 且未 Mute 嘅軌道
    const keys = activeKeys || Object.keys(channelsMap);
    const anySolo = keys.some(k => channelsMap[k] && channelsMap[k].solo);
    const out = {};
    for (const k of keys) {
      const ch = channelsMap[k] || { volDb: 0, pan: 0, revSend: 0.2, mute: false, solo: false };
      const audible = !ch.mute && (!anySolo || ch.solo);
      out[k] = {
        audible,
        gain: audible ? dbToLin(clamp(ch.volDb || 0, -36, 12)) : 0,
        pan: clamp(ch.pan || 0, -1, 1),
        revSend: audible ? clamp(ch.revSend || 0, 0, 1) : 0
      };
    }
    return out;
  }

  function computeVocalEnvelopeFromSamples(samples, sr, stepSec = 0.05) {
    if (!samples || !samples.length || !sr) return new Float32Array(0);
    const win = Math.max(64, Math.round(sr * stepSec));
    const nFrames = Math.ceil(samples.length / win);
    const env = new Float32Array(nFrames);
    for (let f = 0; f < nFrames; f++) {
      const s0 = f * win, s1 = Math.min(samples.length, s0 + win);
      let sum = 0;
      for (let i = s0; i < s1; i++) sum += samples[i] * samples[i];
      env[f] = Math.sqrt(sum / Math.max(1, s1 - s0));
    }
    return env;
  }

  function computeDuckFactorAtTime(sec, env, stepSec, duckOn, duckDb, thresh = 0.018) {
    // 回傳伴奏增益倍率（1.0 = 無避讓；例如 duckDb=2.5 時人聲出現處平滑壓低至 ~0.750）與中頻衰減 dB
    if (!duckOn || !env || !env.length || sec < 0) return { gainMult: 1.0, midDipDb: 0.0, active: false };
    const idx = Math.floor(sec / stepSec);
    if (idx < 0 || idx >= env.length) return { gainMult: 1.0, midDipDb: 0.0, active: false };
    // 睇前後各 1 格 (150ms 視窗) 避免換氣之間抽動過急
    const peak = Math.max(env[idx], idx > 0 ? env[idx - 1] * 0.85 : 0, idx + 1 < env.length ? env[idx + 1] * 0.85 : 0);
    if (peak <= thresh) return { gainMult: 1.0, midDipDb: 0.0, active: false };
    const ratio = clamp((peak - thresh) / (thresh * 2.5), 0, 1);
    const attDb = clamp(duckDb || 2.5, 0, 9) * ratio;
    return {
      gainMult: dbToLin(-attDb),
      midDipDb: -2.2 * ratio,
      active: ratio > 0.15
    };
  }

  function splicePunchInSamples(origSamples, newSamples, startSample, endSample, sr) {
    // 將 newSamples 精準貼入 origSamples[startSample..endSample]，兩端加 25ms crossfade 杜絕爆音！
    const fadeN = Math.max(16, Math.round(sr * 0.025));
    const targetLen = Math.max(origSamples ? origSamples.length : 0, startSample + newSamples.length);
    const out = new Float32Array(targetLen);
    if (origSamples) out.set(origSamples, 0);
    const copyLen = endSample != null ? Math.min(newSamples.length, Math.max(0, endSample - startSample)) : newSamples.length;
    for (let i = 0; i < copyLen; i++) {
      const dstIdx = startSample + i;
      if (dstIdx < 0 || dstIdx >= targetLen) continue;
      let wNew = 1.0;
      if (i < fadeN) wNew = i / fadeN;
      else if (copyLen - 1 - i < fadeN) wNew = (copyLen - 1 - i) / fadeN;
      wNew = clamp(wNew, 0, 1);
      out[dstIdx] = out[dstIdx] * (1 - wNew) + newSamples[i] * wNew;
    }
    return out;
  }

  /* ==================== 三、即時 Tone.js 多軌混音總線 ==================== */
  function ensureAudioBus() {
    if (busReady || typeof Tone === 'undefined') return busReady;
    try {
      masterLimiter = new Tone.Limiter(-1).toDestination();
      masterGain = new Tone.Gain(dbToLin(mixState.masterDb)).connect(masterLimiter);
      warmthLow = new Tone.Filter({ type: 'lowshelf', frequency: 125, gain: mixState.warmthOn ? 1.5 : 0 }).connect(masterGain);
      warmthHigh = new Tone.Filter({ type: 'highshelf', frequency: 8200, gain: mixState.warmthOn ? 1.2 : 0 }).connect(warmthLow);

      masterRevRet = new Tone.Gain(0.55).connect(warmthHigh);
      masterReverb = new Tone.Reverb({ decay: 2.35, wet: 1.0 }).connect(masterRevRet);
      try { masterReverb.ready.catch(() => {}); } catch (e) {}

      acompMidDip = new Tone.Filter({ type: 'peaking', frequency: 1800, Q: 1.1, gain: 0 }).connect(warmthHigh);
      acompDuckGain = new Tone.Gain(1).connect(acompMidDip);

      busReady = true;
      applyAllChannels();
    } catch (e) {
      console.warn('DemoMixer bus init fallback:', e);
    }
    return busReady;
  }

  function getChannelInput(chKey) {
    if (!ensureAudioBus()) return null;
    if (chNodes.has(chKey)) return chNodes.get(chKey).input;
    const isVocal = chKey === 'vocal';
    const dest = isVocal ? warmthHigh : acompDuckGain;
    const revSend = new Tone.Gain(0.18).connect(masterReverb);
    const gain = new Tone.Gain(1).connect(dest);
    gain.connect(revSend);
    const panner = new Tone.Panner(0).connect(gain);
    const node = { input: panner, panner, gain, revSend, isVocal };
    chNodes.set(chKey, node);
    ensureChannelConfig(chKey, isVocal ? 1.5 : 0, isVocal ? 0.28 : 0.2);
    applyAllChannels();
    return node.input;
  }

  function applyAllChannels() {
    if (!busReady) return;
    try {
      masterGain.gain.value = dbToLin(clamp(mixState.masterDb, -18, 6));
      warmthLow.gain.value = mixState.warmthOn ? 1.5 : 0;
      warmthHigh.gain.value = mixState.warmthOn ? 1.2 : 0;
    } catch (e) {}

    const keys = [...new Set([...Object.keys(mixState.channels), ...chNodes.keys()])];
    const eff = computeEffectiveChannelGains(mixState.channels, keys);
    for (const [k, nd] of chNodes.entries()) {
      const e = eff[k];
      if (!e) continue;
      try {
        nd.panner.pan.value = e.pan;
        nd.gain.gain.value = e.gain;
        nd.revSend.gain.value = e.revSend;
      } catch (err) {}
    }
  }

  /* ==================== 四、真人清唱參考軌錄音與同步重播 ==================== */
  function scoreSecOfQ(q) {
    if (!S || !S.arr) return 0;
    if (typeof exprTimeMap === 'function') return exprTimeMap(S.arr)(q);
    return q * 60 / (S.arr.bpm || 90);
  }

  function setVocalBuffer(audioBuf) {
    vocal.buffer = audioBuf;
    if (audioBuf) {
      vocal.envelope = computeVocalEnvelopeFromSamples(audioBuf.getChannelData(0), audioBuf.sampleRate, vocal.envStepSec);
    } else {
      vocal.envelope = null;
    }
    updateVocalMetaUI();
    drawWaveform();
    renderChannels();
    if (window.VocalSinger && typeof VocalSinger.syncButtonUI === 'function') VocalSinger.syncButtonUI();
  }

  function hasActiveVocalTrack() {
    return !!(vocal.buffer && vocal.enabled);
  }

  function shouldMuteMidiVoice() {
    return !!(vocal.buffer && vocal.enabled && vocal.autoMuteMidiVoice);
  }

  function exportSynthVOnly() {
    if (!S || !S.arr) { alert('請先載入一份樂譜！'); return; }
    const xml = buildSynthVMusicXML(S.arr, S.title || 'Song', 0);
    download(new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }), safeName(S.title) + '_Vocal_OpenUtau_SynthV.musicxml');
    setStat('⬇ 已下載單軌人聲歌詞 MusicXML！直接拖入免費 OpenUtau 或 Synthesizer V 即可生成真人感歌聲，再匯入返嚟同步播！');
  }

  function updateVocalMetaUI() {
    const el = $d('dmVocalMeta');
    if (!el) return;
    if (!vocal.buffer) {
      el.textContent = '尚未錄製或匯入清唱軌（戴上耳筒按「● 開始錄音」即可邊聽伴奏邊唱）';
      return;
    }
    const dur = vocal.buffer.duration.toFixed(2);
    const sr = Math.round(vocal.buffer.sampleRate / 100) / 10;
    el.textContent = `已就緒：${dur} 秒 · ${sr} kHz · ${vocal.buffer.numberOfChannels > 1 ? '立體聲' : '單聲道'} · 延遲校準 ${vocal.latencyMs >= 0 ? '+' : ''}${vocal.latencyMs} ms（點擊波形可跳轉播放）`;
  }

  function syncStopVocal() {
    if (vocal.playNode) {
      try { vocal.playNode.stop(); } catch (e) {}
      try { vocal.playNode.disconnect(); } catch (e) {}
      vocal.playNode = null;
    }
    if (busReady && acompDuckGain && acompMidDip) {
      try {
        const now = Tone.now();
        acompDuckGain.gain.setTargetAtTime(1.0, now, 0.05);
        acompMidDip.gain.setTargetAtTime(0.0, now, 0.05);
      } catch (e) {}
    }
    vocal.lastDuckActive = false;
  }

  function syncPlayBtnLabel(playing) {
    const b = $d('dmPlaySyncBtn');
    if (b) b.textContent = playing ? '❚❚ 暫停試聽' : '▶ 同步試聽伴奏＋清唱';
  }

  function syncStart(qNow, speed = 1) {
    syncPlayBtnLabel(true);
    syncStopVocal();
    if (!vocal.buffer || !vocal.enabled || !S || S.mode !== 'score') return;
    const chIn = getChannelInput('vocal');
    if (!chIn) return;
    const ctx = Tone.context.rawContext || Tone.context._context || Tone.getContext().rawContext;
    if (!ctx) return;

    const songSec = scoreSecOfQ(qNow);
    const offsetSec = songSec - (vocal.latencyMs / 1000);
    if (offsetSec >= vocal.buffer.duration - 0.02) return;

    const src = ctx.createBufferSource();
    src.buffer = vocal.buffer;
    src.playbackRate.value = clamp(speed || 1, 0.25, 2.0);
    // 接駁去 Tone Panner input
    try {
      const destNode = chIn.input || chIn._gainNode || chIn;
      if (typeof src.connect === 'function') src.connect(destNode);
    } catch (e) {
      try { Tone.connect(src, chIn); } catch (_) { return; }
    }
    const nowCtx = ctx.currentTime;
    if (offsetSec < 0) {
      src.start(nowCtx + Math.abs(offsetSec) / src.playbackRate.value, 0);
    } else {
      src.start(nowCtx, offsetSec);
    }
    vocal.playNode = src;
    vocal.playStartCtx = nowCtx;
    vocal.playOffsetSec = offsetSec;
    vocal.playRate = src.playbackRate.value;
    src.onended = () => { if (vocal.playNode === src) vocal.playNode = null; };
  }

  function syncPause() { syncStopVocal(); syncPlayBtnLabel(false); }
  function syncSeek(qNew) {
    if (S && S.playing && S.mode === 'score') syncStart(qNew, S.speed || 1);
    else syncStopVocal();
    drawWaveform(qNew);
  }
  function syncSpeed(newSpd) {
    if (S && S.playing && S.mode === 'score' && vocal.playNode) {
      const q = (typeof curQ === 'function') ? curQ() : 0;
      syncStart(q, newSpd);
    }
  }

  function tick(q) {
    if (openFlag && activeTab === 'vocal') drawWaveform(q);
    if (!busReady || !acompDuckGain || !acompMidDip) return;
    const vocalOn = !!(S && S.playing && S.mode === 'score' && vocal.buffer && vocal.enabled && vocal.envelope && mixState.duckOn);
    const eff = computeEffectiveChannelGains(mixState.channels, Object.keys(mixState.channels));
    if (!vocalOn || !(eff.vocal && eff.vocal.audible)) {
      if (vocal.lastDuckActive) {
        try {
          const now = Tone.now();
          acompDuckGain.gain.setTargetAtTime(1.0, now, 0.06);
          acompMidDip.gain.setTargetAtTime(0.0, now, 0.06);
        } catch (e) {}
        vocal.lastDuckActive = false;
      }
      return;
    }
    const sec = scoreSecOfQ(q) - (vocal.latencyMs / 1000);
    const dk = computeDuckFactorAtTime(sec, vocal.envelope, vocal.envStepSec, mixState.duckOn, mixState.duckDb);
    try {
      const now = Tone.now();
      acompDuckGain.gain.setTargetAtTime(dk.gainMult, now, 0.055);
      acompMidDip.gain.setTargetAtTime(dk.midDipDb, now, 0.055);
      vocal.lastDuckActive = dk.active;
    } catch (e) {}
  }

  function clearCountInTimers() {
    vocal.countInTimers.forEach(t => clearTimeout(t));
    vocal.countInTimers = [];
    if (vocal.countInSynth) { try { vocal.countInSynth.dispose(); } catch (e) {} vocal.countInSynth = null; }
    if (vocal.recAutoStopTimer) { clearTimeout(vocal.recAutoStopTimer); vocal.recAutoStopTimer = null; }
    if (vocal.recTimerId) { clearInterval(vocal.recTimerId); vocal.recTimerId = null; }
    if (vocal.recHealthTimer) { clearTimeout(vocal.recHealthTimer); vocal.recHealthTimer = null; }
  }

  function cleanupRecAudioGraph() {
    try { if (vocal.recProc) { vocal.recProc.onaudioprocess = null; vocal.recProc.disconnect(); } } catch (e) {}
    try { if (vocal.recSource) vocal.recSource.disconnect(); } catch (e) {}
    try { if (vocal.recSink) vocal.recSink.disconnect(); } catch (e) {}
    if (vocal.recHandle) {
      try { vocal.recHandle.release(); } catch (e) {}
      vocal.recHandle = null;
    } else {
      try { if (vocal.recStream) vocal.recStream.getTracks().forEach(t => t.stop()); } catch (e) {}
      try { if (vocal.recCtx && vocal.recCtx.state !== 'closed') vocal.recCtx.close().catch(() => {}); } catch (e) {}
      try { if (typeof AudioUnlock !== 'undefined' && AudioUnlock.session) AudioUnlock.session('playback'); } catch (e) {}
    }
    vocal.recProc = null;
    vocal.recSource = null;
    vocal.recSink = null;
    vocal.recStream = null;
    vocal.recCtx = null;
  }

  function restoreRecButtonUI() {
    if ($d('dmVocalPeak')) $d('dmVocalPeak').style.width = '0%';
    if ($d('dmRecBtn')) {
      $d('dmRecBtn').disabled = false;
      $d('dmRecBtn').classList.remove('live');
      $d('dmRecBtn').textContent = '● 開始錄清唱';
    }
    if ($d('dmStopBtn')) $d('dmStopBtn').disabled = true;
    if (vocal.recPrevSpeed != null && S) {
      S.speed = vocal.recPrevSpeed;
      vocal.recPrevSpeed = null;
      if ($d('spd')) $d('spd').textContent = S.speed + 'x';
      try { if (S.arr) Tone.Transport.bpm.value = S.arr.bpm * S.speed; } catch (e) {}
    }
  }

  async function startVocalRecord() {
    if (!S || !S.arr) { alert('請先匯入或建立一份樂譜，再跟住伴奏錄清唱 Demo。'); return; }
    // v70 啟動保護鎖：arming 期間防止連撳兩下誤停；countin 期間按掣安全取消而唔誤報「錄音太短」
    if (vocal.phase === 'arming' || vocal.phase === 'stopping') return;
    if (vocal.phase === 'countin' || vocal.phase === 'recording') {
      stopVocalRecord();
      return;
    }
    if (window.MicHelper && !MicHelper.isSupported()) {
      const hint = MicHelper.unsupportedReason('Demo 清唱錄音');
      setStat('⚠ ' + hint);
      alert(hint);
      return;
    }

    vocal.phase = 'arming';
    vocal.recording = true;
    if ($d('dmRecBtn')) {
      $d('dmRecBtn').disabled = true;
      $d('dmRecBtn').textContent = '⏳ 開啟咪高峰中…';
    }
    setStat('⏳ 正在開啟咪高峰與初始化音頻引擎（如瀏覽器彈出權限視窗，請撳「允許」）…');

    stopAll();
    syncStopVocal();

    // v88 修正 iPad Safari：必須喺用戶點擊手勢內優先開咪＋建 AudioContext，再載入鋼琴音源，防止手勢過期！
    let micHandle = null;
    try {
      micHandle = await window.MicHelper.acquire({
        owner: 'demo_mixer',
        feature: 'Demo 清唱錄音',
        echoCancellation: false,
        needContext: true,
        stopPrev: stopVocalRecord
      });
    } catch (err) {
      vocal.phase = 'idle';
      vocal.recording = false;
      cleanupRecAudioGraph();
      restoreRecButtonUI();
      const msg = window.MicHelper ? MicHelper.formatError(err, 'Demo 清唱錄音') : ('未能開啟麥克風：' + (err && err.message ? err.message : String(err)));
      setStat('❌ ' + msg.replace(/\n+/g, ' '));
      alert(msg);
      return;
    }

    await AudioUnlock.start();
    await ensureSampler();

    if (vocal.phase !== 'arming' || !openFlag) {
      try { micHandle.release(); } catch (e) {}
      vocal.phase = 'idle';
      vocal.recording = false;
      restoreRecButtonUI();
      return;
    }
    const stream = micHandle.stream;

    const B = S.arr.B || 4, maxBars = S.arr.totalBars || 1;
    const punchOn = !!($d('dmPunchOn') && $d('dmPunchOn').checked);
    const barA = punchOn ? clamp(+$d('dmPunchA').value || 1, 1, maxBars) : 1;
    const barB = punchOn ? clamp(+$d('dmPunchB').value || Math.min(maxBars, barA + 3), barA, maxBars) : maxBars;
    const startQ = (barA - 1) * B;
    const endQ = punchOn ? (barB * B) : null;
    const startSec = scoreSecOfQ(startQ);
    const endSec = endQ != null ? scoreSecOfQ(endQ) : null;
    const wantCountIn = !!($d('dmCountIn') && $d('dmCountIn').checked);

    vocal.recPrevSpeed = (S && Math.abs((S.speed || 1) - 1) > 0.001) ? S.speed : null;
    if (vocal.recPrevSpeed != null) {
      S.speed = 1;
      if ($d('spd')) $d('spd').textContent = '1x';
      try { if (S.arr) Tone.Transport.bpm.value = S.arr.bpm; } catch (e) {}
    }

    // 使用 MicHelper 喺手勢內建立好嘅獨立專用 AudioContext 並確認處於 running 狀態
    const recCtx = micHandle.ctx;
    try { if (recCtx && recCtx.state !== 'running') await recCtx.resume(); } catch (e) {}

    vocal.recHandle = micHandle;
    vocal.recCtx = recCtx;
    vocal.recStream = stream;
    vocal.recSampleRate = recCtx.sampleRate || 44100;
    vocal.recChunks = [];
    vocal.recStartSongSec = startSec;
    vocal.recPunchEndSec = endSec;

    const src = recCtx.createMediaStreamSource(stream);
    const proc = recCtx.createScriptProcessor(2048, 1, 1);
    const silentSink = recCtx.createGain();
    silentSink.gain.value = 0;

    let framesSeen = 0;
    proc.onaudioprocess = ev => {
      framesSeen++;
      const ch0 = ev.inputBuffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < ch0.length; i++) {
        const a = Math.abs(ch0[i]);
        if (a > peak) peak = a;
      }
      const pkEl = $d('dmVocalPeak');
      if (pkEl) pkEl.style.width = Math.min(100, Math.round(peak * 160)) + '%';
      if (vocal.phase === 'recording') {
        vocal.recChunks.push(new Float32Array(ch0));
      }
    };
    src.connect(proc);
    proc.connect(silentSink);
    silentSink.connect(recCtx.destination);
    vocal.recSource = src;
    vocal.recProc = proc;
    vocal.recSink = silentSink;

    if ($d('dmRecBtn')) {
      $d('dmRecBtn').disabled = false;
      $d('dmRecBtn').classList.add('live');
      $d('dmRecBtn').textContent = wantCountIn ? '✕ 取消預備拍' : '■ 停止錄音';
    }
    if ($d('dmStopBtn')) $d('dmStopBtn').disabled = false;

    const beginCapture = async () => {
      if (vocal.phase !== 'countin' && vocal.phase !== 'arming') return;
      try { if (vocal.recCtx && vocal.recCtx.state !== 'running') await vocal.recCtx.resume(); } catch (e) {}
      vocal.recChunks = [];
      vocal.phase = 'recording';
      vocal.recStartedAt = performance.now();
      if ($d('dmRecBtn')) $d('dmRecBtn').textContent = '■ 停止錄音（00:00）';

      const prevEn = vocal.enabled;
      vocal.enabled = false;
      seekQ(startQ);
      await play();
      vocal.enabled = prevEn;

      const updateElapsed = () => {
        if (vocal.phase !== 'recording') return;
        const sec = Math.max(0, (performance.now() - vocal.recStartedAt) / 1000);
        const mm = String(Math.floor(sec / 60)).padStart(2, '0');
        const ss = String(Math.floor(sec % 60)).padStart(2, '0');
        if ($d('dmRecBtn')) $d('dmRecBtn').textContent = `■ 停止錄音（${mm}:${ss}）`;
        setStat(punchOn
          ? `● 分段重錄中 ${mm}:${ss}（第 ${barA}–${barB} 小節）… 唱完會自動停止並無縫拼接`
          : `● 正式錄音中 ${mm}:${ss}（由第 ${barA} 小節開始）… 戴耳筒跟伴奏唱，唱完按「■ 停止錄音」`);
      };
      updateElapsed();
      vocal.recTimerId = setInterval(updateElapsed, 250);

      const startFrames = framesSeen;
      vocal.recHealthTimer = setTimeout(() => {
        if (vocal.phase === 'recording' && framesSeen === startFrames) {
          setStat('⚠ 咪高峰串流未輸出音頻數據：請檢查 Windows 隱私權「麥克風存取權」或切換系統預設咪高峰裝置。');
        }
      }, 1000);

      if (punchOn && endSec != null) {
        const durMs = Math.max(600, Math.round((endSec - startSec) * 1000) + 220);
        vocal.recAutoStopTimer = setTimeout(() => {
          if (vocal.phase === 'recording') stopVocalRecord();
        }, durMs);
      }
    };

    if (wantCountIn) {
      vocal.phase = 'countin';
      const click = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 }, volume: -6 }).toDestination();
      vocal.countInSynth = click;
      const beatMs = (60 / (S.arr.bpm || 90)) * 1000;
      for (let i = 0; i < B; i++) {
        vocal.countInTimers.push(setTimeout(() => {
          if (vocal.phase !== 'countin') return;
          setStat(`⏳ 預備拍：${i + 1} / ${B}（請等倒數完亮起「● 正式錄音中」再開始唱…）`);
          try { click.triggerAttackRelease(i === 0 ? 'C6' : 'G5', '32n'); } catch (e) {}
        }, Math.round(i * beatMs)));
      }
      vocal.countInTimers.push(setTimeout(() => {
        if (vocal.countInSynth === click) vocal.countInSynth = null;
        try { click.dispose(); } catch (e) {}
        beginCapture();
      }, Math.round(B * beatMs)));
    } else {
      beginCapture();
    }
  }

  function stopVocalRecord() {
    if (vocal.phase === 'idle' || vocal.phase === 'stopping') return;
    const prevPhase = vocal.phase;
    vocal.phase = 'stopping';
    vocal.recording = false;
    clearCountInTimers();
    if (S && S.playing) pause();
    cleanupRecAudioGraph();
    restoreRecButtonUI();

    if (prevPhase !== 'recording') {
      vocal.recChunks = [];
      vocal.phase = 'idle';
      setStat('已取消清唱錄音（預備拍尚未開始收音）。');
      return;
    }

    const totalLen = vocal.recChunks.reduce((a, c) => a + c.length, 0);
    const sr = vocal.recSampleRate || 44100;
    const durationSec = totalLen / sr;
    vocal.phase = 'idle';

    if (durationSec < 0.35 || totalLen < 512) {
      vocal.recChunks = [];
      setStat('⚠ 錄音少於 0.35 秒，未寫入清唱軌（請等紅色「● 正式錄音中」開始計時先唱，並確認電腦咪高峰未靜音）。');
      return;
    }

    const raw = new Float32Array(totalLen);
    let off = 0;
    for (const c of vocal.recChunks) { raw.set(c, off); off += c.length; }
    vocal.recChunks = [];

    const punchOn = !!($d('dmPunchOn') && $d('dmPunchOn').checked);
    const startSample = Math.max(0, Math.round(vocal.recStartSongSec * sr));
    const endSample = vocal.recPunchEndSec != null ? Math.round(vocal.recPunchEndSec * sr) : null;

    let finalSamples;
    if (punchOn && vocal.buffer) {
      const oldCh = vocal.buffer.getChannelData(0);
      finalSamples = splicePunchInSamples(oldCh, raw, startSample, endSample, sr);
    } else if (startSample > 0) {
      finalSamples = splicePunchInSamples(null, raw, startSample, endSample, sr);
    } else {
      finalSamples = raw;
    }

    const playCtx = (Tone.context && (Tone.context.rawContext || Tone.context._context)) || (new (window.AudioContext || window.webkitAudioContext)());
    const ab = playCtx.createBuffer(1, finalSamples.length, sr);
    ab.getChannelData(0).set(finalSamples);
    setVocalBuffer(ab);
    setStat(`✅ 清唱參考軌已錄好（實錄 ${durationSec.toFixed(1)} 秒${punchOn ? ' · 已完成分段無縫拼接' : ''}）！按「▶ 同步試聽伴奏＋清唱」即時聽效果！`);
  }

  async function importVocalFile(file) {
    if (!file) return;
    try {
      AudioUnlock.kick();
      const ab = await file.arrayBuffer();
      const ctx = Tone.context.rawContext || Tone.getContext().rawContext;
      const decoded = await ctx.decodeAudioData(ab.slice(0));
      vocal.sourceKind = 'import';
      vocal.latencyMs = 0;
      vocal.enabled = true;
      if ($d('dmLatencyMs')) $d('dmLatencyMs').value = '0';
      if ($d('dmVocalEnable')) $d('dmVocalEnable').checked = true;
      setVocalBuffer(decoded);
      if (typeof buildPart === 'function') buildPart();
      setStat(`✅ 已匯入人聲／AI 歌聲「${file.name}」（${decoded.duration.toFixed(1)} 秒）！已自動將延遲歸 0 ms${vocal.autoMuteMidiVoice ? '並靜音原 MIDI 人聲防重疊' : ''}，按 ▶ 即刻同五線譜同步播！`);
    } catch (err) {
      alert('無法解碼此音檔：' + (err.message || err));
    }
  }

  function drawWaveform(curQOpt) {
    const cv = $d('dmVocalWave');
    if (!cv) return;
    const w = cv.clientWidth || 720, h = cv.clientHeight || 142;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const totalBars = (S && S.arr && S.arr.totalBars) || 8;
    const B = (S && S.arr && S.arr.B) || 4;
    const songDur = Math.max(scoreSecOfQ(totalBars * B), vocal.buffer ? vocal.buffer.duration : 1);

    // 畫小節格線與編號
    g.strokeStyle = 'rgba(148,163,184,0.16)';
    g.fillStyle = '#64748b';
    g.font = '10px ui-monospace,monospace';
    for (let b = 0; b <= totalBars; b++) {
      const x = (scoreSecOfQ(b * B) / songDur) * w;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
      if (b < totalBars && (totalBars <= 24 || b % 2 === 0)) g.fillText('m' + (b + 1), x + 3, 12);
    }

    // Punch-in 區域高亮
    if ($d('dmPunchOn') && $d('dmPunchOn').checked) {
      const bA = clamp(+$d('dmPunchA').value || 1, 1, totalBars);
      const bB = clamp(+$d('dmPunchB').value || bA, bA, totalBars);
      const x0 = (scoreSecOfQ((bA - 1) * B) / songDur) * w;
      const x1 = (scoreSecOfQ(bB * B) / songDur) * w;
      g.fillStyle = 'rgba(244,63,94,0.16)';
      g.fillRect(x0, 0, Math.max(4, x1 - x0), h);
      g.strokeStyle = 'rgba(244,63,94,0.65)';
      g.strokeRect(x0 + 0.5, 0.5, Math.max(4, x1 - x0) - 1, h - 1);
    }

    // 畫中線
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();

    if (!vocal.buffer) {
      g.fillStyle = '#64748b';
      g.font = '13px system-ui,sans-serif';
      g.textAlign = 'center';
      g.fillText('尚未有清唱波形 — 撳上方紅色「● 開始錄清唱」或「📂 匯入清唱檔」', w / 2, h / 2 + 4);
      g.textAlign = 'left';
    } else {
      const ch = vocal.buffer.getChannelData(0);
      const sr = vocal.buffer.sampleRate;
      const latSec = vocal.latencyMs / 1000;
      const midY = h / 2, ampH = h * 0.43;
      g.fillStyle = vocal.enabled ? '#fb7185' : '#64748b';
      for (let x = 0; x < w; x++) {
        const t0 = (x / w) * songDur - latSec;
        const t1 = ((x + 1) / w) * songDur - latSec;
        if (t1 < 0 || t0 > vocal.buffer.duration) continue;
        const s0 = Math.max(0, Math.floor(t0 * sr));
        const s1 = Math.min(ch.length, Math.ceil(t1 * sr));
        if (s1 <= s0) continue;
        const step = Math.max(1, Math.floor((s1 - s0) / 32));
        let lo = 0, hi = 0;
        for (let i = s0; i < s1; i += step) {
          const v = ch[i];
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
        const yTop = midY - hi * ampH;
        const yBot = midY - lo * ampH;
        g.fillRect(x, yTop, 1, Math.max(1.5, yBot - yTop));
      }
    }

    // 播放進度紅線
    const qNow = curQOpt != null ? curQOpt : ((typeof curQ === 'function' && S && S.arr) ? curQ() : 0);
    const curX = clamp((scoreSecOfQ(qNow) / songDur) * w, 0, w);
    g.strokeStyle = '#34d399';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(curX, 0); g.lineTo(curX, h); g.stroke();
    g.lineWidth = 1;
  }

  /* ==================== 五、離線混音渲染（同步套用於 WAV / MP3 / 分軌 Stems） ==================== */
  async function renderMixedAudio(opts = {}) {
    // opts: { includeVocal, onlyKey: null|'piano'|'vocal'|'P0'|... }
    const V = PV();
    const qToSec = (typeof exprTimeMap === 'function') ? exprTimeMap(S.arr) : (q => q * 60 / (S.arr.bpm || 90));
    const parts = V.parts || [];
    const nm = p => Tone.Frequency(p, 'midi').toNote();
    const endQ = (n, ped) => {
      let e = Art.end(n);
      if (ped && !n.stacc && S.pedal && S.pedal.length) {
        const te = S.an.tOf(e), pe = pedEnd(te);
        if (pe > te) e = Math.max(e, S.an.qOf(pe));
      }
      return e;
    };

    const incVocal = opts.onlyKey === 'vocal'
      ? !!vocal.buffer
      : (opts.onlyKey ? false : (opts.includeVocal != null ? opts.includeVocal : (mixState.exportIncludeVocal && vocal.enabled && !!vocal.buffer)));

    const vocalEndSec = incVocal && vocal.buffer ? (vocal.buffer.duration + Math.max(0, vocal.latencyMs / 1000) + 1.0) : 0;
    const dur = Math.max(qToSec(playTotalQ()) + 3.2, vocalEndSec);

    const activeKeys = ['piano', 'vocal', ...parts.map((_, i) => 'P' + i)];
    for (const k of activeKeys) ensureChannelConfig(k);
    const eff = computeEffectiveChannelGains(mixState.channels, activeKeys);
    const isStem = !!opts.onlyKey;
    const wantKey = k => isStem ? (opts.onlyKey === k) : !!(eff[k] && eff[k].audible);

    const buf = await Tone.Offline(async () => {
      const lim = new Tone.Limiter(-1).toDestination();
      const mGain = new Tone.Gain(isStem ? 1 : dbToLin(clamp(mixState.masterDb, -18, 6))).connect(lim);
      const wLow = new Tone.Filter({ type: 'lowshelf', frequency: 125, gain: (!isStem && mixState.warmthOn) ? 1.5 : 0 }).connect(mGain);
      const wHigh = new Tone.Filter({ type: 'highshelf', frequency: 8200, gain: (!isStem && mixState.warmthOn) ? 1.2 : 0 }).connect(wLow);
      const revRet = new Tone.Gain(0.55).connect(wHigh);
      const rev = new Tone.Reverb({ decay: 2.35, wet: 1.0 }).connect(revRet);
      try { await rev.ready; } catch (e) {}

      const midDip = new Tone.Filter({ type: 'peaking', frequency: 1800, Q: 1.1, gain: 0 }).connect(wHigh);
      const duckGain = new Tone.Gain(1).connect(midDip);

      // 離線排程 Vocal Ducking 包絡（若有混入人聲且開咗避讓，非單軌輸出時）
      if (!isStem && incVocal && mixState.duckOn && vocal.envelope && vocal.envelope.length && eff.vocal && eff.vocal.audible) {
        const latSec = vocal.latencyMs / 1000;
        const step = vocal.envStepSec;
        for (let fi = 0; fi < vocal.envelope.length; fi++) {
          const songT = fi * step + latSec + 0.05;
          if (songT < 0 || songT > dur) continue;
          const dk = computeDuckFactorAtTime(fi * step, vocal.envelope, step, true, mixState.duckDb);
          try {
            duckGain.gain.setTargetAtTime(dk.gainMult, songT, 0.04);
            midDip.gain.setTargetAtTime(dk.midDipDb, songT, 0.04);
          } catch (e) {}
        }
      }

      const makeStrip = (k, isVoc) => {
        const cfg = mixState.channels[k] || { volDb: 0, pan: 0, revSend: 0.2 };
        const gVal = isStem ? dbToLin(clamp(cfg.volDb || 0, -24, 6)) : (eff[k] ? eff[k].gain : 1);
        const rVal = clamp(cfg.revSend || 0, 0, 1);
        const pVal = clamp(cfg.pan || 0, -1, 1);
        const dest = isVoc ? wHigh : duckGain;
        const rs = new Tone.Gain(rVal).connect(rev);
        const gn = new Tone.Gain(gVal).connect(dest);
        gn.connect(rs);
        const pan = new Tone.Panner(pVal).connect(gn);
        return pan;
      };

      const hpMap = hairpinSteps(V), exMods = (typeof exprNoteMods === 'function') ? exprNoteMods(V) : new Map();

      // 1. 鋼琴軌
      let pno = null, pnoFlt = null;
      if (wantKey('piano')) {
        const pStrip = makeStrip('piano', false);
        const pnoMk = new Tone.Gain(Tone.dbToGain(Art.profile().makeupDb)).connect(pStrip);
        pnoFlt = new Tone.Filter({ frequency: 12000, type: 'lowpass', rolloff: -12, Q: 0.65 }).connect(pnoMk);
        pno = new Tone.Sampler({ urls: SAL, baseUrl: SAL_BASE, release: 1.1, volume: pianoDb() }).connect(pnoFlt);
      }

      // 2. 各分部樂器軌
      const ins = parts.map((p, i) => {
        const k = 'P' + i;
        if (!p.notes.length || !wantKey(k)) return null;
        const stp = makeStrip(k, false);
        if (p.drum) return makeKit(new Tone.Volume(-6).connect(stp));
        if (!p.program) {
          const pMk = new Tone.Gain(Tone.dbToGain(Art.profile().makeupDb)).connect(stp);
          return new Tone.Sampler({ urls: SAL, baseUrl: SAL_BASE, release: 1.1, volume: ((S.arr.parts || [])[i] || p).vol ?? -4 }).connect(pMk);
        }
        const ps = p.notes.map(n => n.pitch);
        return makeGM(p.program, Math.min(...ps), Math.max(...ps), ((S.arr.parts || [])[i] || p).vol, stp);
      });

      // 3. 真人清唱軌
      if (incVocal && vocal.buffer && wantKey('vocal')) {
        const vStrip = makeStrip('vocal', true);
        const offCtx = Tone.context.rawContext || Tone.getContext().rawContext;
        const vBuf = offCtx.createBuffer(vocal.buffer.numberOfChannels, vocal.buffer.length, vocal.buffer.sampleRate);
        for (let c = 0; c < vocal.buffer.numberOfChannels; c++) vBuf.getChannelData(c).set(vocal.buffer.getChannelData(c));
        const vSrc = offCtx.createBufferSource();
        vSrc.buffer = vBuf;
        const destNode = vStrip.input || vStrip._gainNode || vStrip;
        try { vSrc.connect(destNode); } catch (e) { Tone.connect(vSrc, vStrip); }
        const startT = 0.05 + (vocal.latencyMs / 1000);
        if (startT >= 0) vSrc.start(startT, 0);
        else vSrc.start(0, Math.min(vBuf.duration, Math.abs(startT)));
      }

      await Tone.loaded();

      // 排程鋼琴音符
      if (pno && pnoFlt) {
        const pl = V.rh.concat(V.lh), rl = Art.roll(pl), cutMap = new Map(), pEvs = [];
        for (const n of pl) {
          const q0Sw = swingQ(n.s / 4), q1Sw = swingQ(endQ(n, true)), t0s = qToSec(q0Sw) + 0.05 + (rl.get(n) || 0);
          const hpSt = hpMap.get(n) || 0, em = exMods.get(n);
          const exVel = em ? em.velStep : 0, exCut = em ? em.cutMult : 1, exDur = em ? em.durMult : 1;
          const isSwOff = !!(S.arr.swing && Math.abs((n.s / 4 - Math.floor(n.s / 4 + 1e-9)) - 0.5) < 0.06);
          if (n.grace && n.grace.length) {
            n.grace.forEach((g, gi) => {
              const gt = Math.max(0.01, t0s - (n.grace.length - gi) * 0.068), gSp = Art.dynSpec(n, hpSt, -0.35 + exVel, exCut), bk = Math.round(gt * 100);
              cutMap.set(bk, Math.max(cutMap.get(bk) || 0, gSp.cutoff));
              pEvs.push({ t: gt, bk, note: nm(g.pitch), dur: 0.075, gain: gSp.gain });
            });
          }
          const sp = Art.dynSpec(n, hpSt, (isSwOff ? 0.16 : 0) + exVel, exCut), bk = Math.round(t0s * 100);
          cutMap.set(bk, Math.max(cutMap.get(bk) || 0, sp.cutoff));
          pEvs.push({ t: t0s, bk, note: nm(n.pitch), dur: Math.max(0.05, (qToSec(q1Sw) - qToSec(q0Sw)) * exDur), gain: sp.gain });
        }
        pEvs.sort((a, b) => a.t - b.t);
        let prevBk = -1;
        for (const e of pEvs) {
          if (e.bk !== prevBk) { pnoFlt.frequency.setTargetAtTime(cutMap.get(e.bk) || 12000, e.t, 0.014); prevBk = e.bk; }
          pno.triggerAttackRelease(e.note, e.dur, e.t, e.gain);
        }
      }

      // 排程各分部音符（v99：若開啟網頁「歌詞唱出來」且冇匯入真人音檔，離線渲染亦自動唱出歌詞！）
      const vsOfflineOn = !!(window.VocalSinger && VocalSinger.isEnabled() && !incVocal && !isStem);
      const offCtxV = Tone.context.rawContext || Tone.getContext().rawContext;
      const vsStrip = vsOfflineOn ? makeStrip('vocal', true) : null;
      const vsDest = vsStrip ? (vsStrip.input || vsStrip._gainNode || vsStrip) : null;
      parts.forEach((p, i) => {
        if (incVocal && vocal.autoMuteMidiVoice && /人聲|vocal|voice|melody|主唱/i.test(p.label || p.name || '')) return;
        if (vsOfflineOn && VocalSinger.isPartSung(i, V) && vsDest && offCtxV) {
          const byS = new Map();
          for (const n of p.notes) { const k = Math.round(n.s * 12); if (!byS.has(k)) byS.set(k, []); byS.get(k).push(n); }
          let prevV = 'AA';
          for (const [, g] of [...byS.entries()].sort((a, b) => a[0] - b[0])) {
            g.sort((a, b) => b.pitch - a.pitch);
            const lyN = g.find(x => x.ly && x.ly.some(Boolean));
            const syl = lyN ? String(lyN.ly.find(Boolean) || '') : '';
            const gm = 1 / Math.sqrt(Math.max(1, g.length));
            g.forEach((n, gi) => {
              const q0Sw = swingQ(n.s / 4), q1Sw = swingQ(Art.end(n)), t = qToSec(q0Sw) + 0.05;
              const sp = Art.dynSpec(n, hpMap.get(n) || 0, 0);
              const vw = VocalSinger.triggerNote(n.pitch, Math.max(0.07, qToSec(q1Sw) - qToSec(q0Sw)), t, sp.gain, gi === 0 ? syl : '', prevV, { ctx: offCtxV, dest: vsDest, harmony: gi > 0, gainMult: gm });
              if (gi === 0 && vw) prevV = vw;
            });
          }
          return;
        }
        const inst = ins[i];
        if (!inst) return;
        const rl = Art.roll(p.notes);
        for (const n of p.notes) {
          const q0Sw = swingQ(n.s / 4), q1Sw = swingQ(Art.end(n)), t = qToSec(q0Sw) + 0.05 + (rl.get(n) || 0);
          const sp = Art.dynSpec(n, hpMap.get(n) || 0, 0);
          if (p.drum) inst.hit(n.pitch, t, sp.gain);
          else inst.triggerAttackRelease(nm(n.pitch), Math.max(0.05, qToSec(q1Sw) - qToSec(q0Sw)), t, sp.gain);
        }
      });
    }, dur, 2, 44100);

    return buf.get();
  }

  /* ==================== 六、純 JS 標準多軌 MIDI（含 MIDI Marker 段落與完整速度圖） ==================== */
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(String(str || '')));
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 128) out.push(c);
      else if (c < 2048) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  function encodeVLQ(val) {
    let v = Math.max(0, Math.round(val));
    const bytes = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      bytes.push((v & 0x7f) | 0x80);
      v >>= 7;
    }
    return bytes.reverse();
  }

  function encodeMidiTrack(events) {
    // events: [{ tick, order, bytes: number[] }]
    events.sort((a, b) => a.tick - b.tick || (a.order || 0) - (b.order || 0));
    const body = [];
    let prevTick = 0;
    for (const ev of events) {
      const dt = Math.max(0, Math.round(ev.tick) - prevTick);
      prevTick += dt;
      body.push(...encodeVLQ(dt), ...ev.bytes);
    }
    body.push(0x00, 0xff, 0x2f, 0x00); // End of Track
    const len = body.length;
    return [
      0x4d, 0x54, 0x72, 0x6b,
      (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
      ...body
    ];
  }

  function metaEv(tick, type, dataBytes, order = 0) {
    return { tick, order, bytes: [0xff, type, ...encodeVLQ(dataBytes.length), ...dataBytes] };
  }

  function extractLeadMelodyNotes(arr) {
    if (!arr) return [];
    // v99：最優先搵帶有歌詞嘅非鼓分部，其次先按「人聲／Voice」名稱，最後取鋼琴右手最高旋律線
    const vocPart = (arr.parts || []).find(p => !p.drum && (p.notes || []).some(n => n.ly && n.ly.some(Boolean)))
      || (arr.parts || []).find(p => !p.drum && (p.notes || []).length && /人聲|vocal|voice|melody|主唱/i.test(p.label || p.name || ''));
    const src = vocPart ? vocPart.notes : ((arr.rh && arr.rh.length) ? arr.rh : (arr.lh || []));
    const byS = new Map();
    for (const n of src) {
      const k = Math.round(n.s * 12);
      if (!byS.has(k)) byS.set(k, []);
      byS.get(k).push(n);
    }
    const mono = [...byS.entries()].sort((a, b) => a[0] - b[0]).map(([, g]) => {
      g.sort((a, b) => b.pitch - a.pitch);
      const top = g[0];
      const lyHolder = g.find(x => x.ly && x.ly.some(Boolean)) || top;
      return { ...top, ly: lyHolder.ly ? [...lyHolder.ly] : undefined };
    });
    for (let i = 0; i < mono.length - 1; i++) {
      if (mono[i].e > mono[i + 1].s) mono[i].e = Math.max(mono[i].s + 0.5, mono[i + 1].s);
    }
    return mono;
  }

  function buildDawMidiBytes(arr, title = 'Song', swingFn = q => q, tempoMultFn = null) {
    const PPQ = 480;
    const B = arr.B || 4;
    const meter = arr.meter || { beats: B, beatType: 4 };
    const bpm0 = Math.max(30, Math.min(240, arr.bpm || 90));
    const fifths = (arr.key && arr.key.fifths) || 0;
    const isMinor = (arr.key && arr.key.mode === 'minor') ? 1 : 0;

    // Track 0: Conductor Track（速度圖 ＋ 拍號 ＋ 調號 ＋ 段落 MIDI Markers FF 06！）
    const t0 = [];
    t0.push(metaEv(0, 0x03, utf8Bytes((title || 'Song') + ' — Tempo & Markers'), 0));
    const ddPow = Math.round(Math.log2(meter.beatType || 4));
    t0.push(metaEv(0, 0x58, [meter.beats || 4, ddPow, 24, 8], 1));
    t0.push(metaEv(0, 0x59, [fifths & 0xff, isMinor], 2));

    const pushTempo = (q, bpmVal) => {
      const mpq = Math.max(100000, Math.min(2000000, Math.round(60000000 / Math.max(30, bpmVal))));
      t0.push(metaEv(Math.round(q * PPQ), 0x51, [(mpq >> 16) & 0xff, (mpq >> 8) & 0xff, mpq & 0xff], 3));
    };
    pushTempo(0, bpm0);

    // 寫入表情速度圖（如 broader / rit. / a tempo）
    const totalQ = (arr.totalBars || 1) * B;
    if (typeof tempoMultFn === 'function') {
      let lastBpm = Math.round(bpm0 * 10);
      for (let q = 0.5; q <= totalQ; q += 0.5) {
        const curBpm = bpm0 * tempoMultFn(q, arr);
        const r10 = Math.round(curBpm * 10);
        if (Math.abs(r10 - lastBpm) >= 4) {
          pushTempo(q, curBpm);
          lastBpm = r10;
        }
      }
    }

    // 寫入 MIDI Marker (FF 06) 段落標記（若樂譜有反覆記號，自動對齊展開後嘅實際小節位置！）
    const rawSecs = (arr.sections && arr.sections.length)
      ? arr.sections
      : (S && S.arr && S.arr.sections && S.arr.sections.length ? S.arr.sections : [{ label: 'Start', bar0: 0 }]);
    if (Array.isArray(arr.order) && arr.order.length) {
      const seenCnt = {};
      arr.order.forEach((origBar, unrolledBar) => {
        for (const sc of rawSecs) {
          if ((sc.bar0 || 0) === origBar) {
            const lbl0 = sc.label || 'Section';
            seenCnt[lbl0] = (seenCnt[lbl0] || 0) + 1;
            const lbl = seenCnt[lbl0] > 1 ? `${lbl0} (Repeat ${seenCnt[lbl0]})` : lbl0;
            t0.push(metaEv(Math.max(0, Math.round(unrolledBar * B * PPQ)), 0x06, utf8Bytes(lbl), 4));
          }
        }
      });
    } else {
      for (const sc of rawSecs) {
        const tk = Math.max(0, Math.round((sc.bar0 || 0) * B * PPQ));
        t0.push(metaEv(tk, 0x06, utf8Bytes(sc.label || 'Section'), 4));
      }
    }

    const tracks = [encodeMidiTrack(t0)];

    const buildNoteTrack = (name, channel, program, notes, withLyrics = false) => {
      const evs = [];
      evs.push(metaEv(0, 0x03, utf8Bytes(name), 0));
      if (channel !== 9) evs.push({ tick: 0, order: 1, bytes: [0xc0 | (channel & 0x0f), program & 0x7f] });
      for (const n of notes) {
        const q0 = swingFn(n.s / 4), q1 = swingFn(Math.max(n.s / 4 + 0.08, n.e / 4));
        const tk0 = Math.max(0, Math.round(q0 * PPQ));
        const tk1 = Math.max(tk0 + 24, Math.round(q1 * PPQ));
        const vel = clamp(Math.round(n.vel || 80), 12, 127);
        const p = clamp(Math.round(n.pitch), 0, 127);
        if (withLyrics && n.ly && n.ly[0]) {
          evs.push(metaEv(tk0, 0x05, utf8Bytes(String(n.ly[0]).trim()), 2));
        }
        evs.push({ tick: tk0, order: 5, bytes: [0x90 | (channel & 0x0f), p, vel] });
        evs.push({ tick: tk1, order: 3, bytes: [0x80 | (channel & 0x0f), p, 0] });
      }
      return encodeMidiTrack(evs);
    };

    if ((arr.rh || []).length) tracks.push(buildNoteTrack('Piano Right Hand', 0, 0, arr.rh, false));
    if ((arr.lh || []).length) tracks.push(buildNoteTrack('Piano Left Hand', 0, 0, arr.lh, false));

    const leadMel = extractLeadMelodyNotes(arr);
    if (leadMel.length) tracks.push(buildNoteTrack('Lead Vocal Melody', 1, 52, leadMel, true));

    let nextCh = 2;
    for (const pt of (arr.parts || [])) {
      if (!pt.notes || !pt.notes.length) continue;
      if (nextCh === 9) nextCh = 10;
      const ch = pt.drum ? 9 : Math.min(15, nextCh++);
      tracks.push(buildNoteTrack(pt.label || pt.name || 'Part', ch, pt.drum ? 0 : (pt.program || 0), pt.notes, false));
    }

    const nTrk = tracks.length;
    const header = [
      0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
      0x00, 0x01, // Type 1 Multi-Track SMF
      (nTrk >> 8) & 0xff, nTrk & 0xff,
      (PPQ >> 8) & 0xff, PPQ & 0xff
    ];
    const totalLen = header.length + tracks.reduce((a, t) => a + t.length, 0);
    const out = new Uint8Array(totalLen);
    out.set(header, 0);
    let pos = header.length;
    for (const tr of tracks) { out.set(tr, pos); pos += tr.length; }
    return out;
  }

  /* ==================== 七、Synthesizer V Studio 專用純人聲主旋律歌詞 MusicXML ==================== */
  function buildSynthVMusicXML(arr, title = 'Song', verseIdx = 0) {
    const mono = extractLeadMelodyNotes(arr);
    const B = arr.B || 4, barSteps = B * 4, totalBars = arr.totalBars || 1;
    const meter = arr.meter || { beats: B, beatType: 4 };
    const f = (arr.key && arr.key.fifths) || 0;
    const mode = (arr.key && arr.key.mode) || 'major';
    const bpm = Math.round(arr.bpm || 90);

    // 借用 Core.layoutBars 產生乾淨單軌小節分割（自動處理跨小節連音線與休止符！）
    const tempArr = {
      rh: mono.map(n => ({ ...n, id: n.id || Core.nextId() })),
      lh: [],
      parts: [],
      B, barSteps, totalBars, minBars: totalBars,
      bpm, key: { fifths: f, mode },
      dyn: Array(totalBars).fill(null),
      chords: Array.from({ length: totalBars }, () => []),
      pedal: [], slurs: [], hairpins: []
    };
    Core.layoutBars(tempArr, true);

    const DV = d => Math.max(1, Math.round(d * 6)); // divisions = 24 (16th = 6)
    const TYPE = { 0.5: ['32nd', 0], 1: ['16th', 0], 1.5: ['16th', 1], 2: ['eighth', 0], 3: ['eighth', 1], 4: ['quarter', 0], 6: ['quarter', 1], 8: ['half', 0], 12: ['half', 1], 16: ['whole', 0] };
    const secs = arr.sections || [];
    let prevHyphen = false;

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n`;
    xml += `<score-partwise version="3.1"><work><work-title>${xmlEsc(title)} (Vocal for Synthesizer V)</work-title></work>`;
    xml += `<identification><encoding><software>Music Editor v60 DAW Bridge (Synthesizer V Studio Optimized)</software></encoding></identification>`;
    xml += `<part-list><score-part id="SV1"><part-name>Lead Vocal</part-name><midi-instrument id="SV1-I1"><midi-channel>1</midi-channel><midi-program>53</midi-program></midi-instrument></score-part></part-list>\n<part id="SV1">\n`;

    for (let m = 0; m < tempArr.totalBars; m++) {
      xml += `<measure number="${m + 1}">`;
      if (m === 0) {
        xml += `<attributes><divisions>24</divisions><key><fifths>${f}</fifths><mode>${mode}</mode></key><time><beats>${meter.beats}</beats><beat-type>${meter.beatType}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`;
        xml += `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`;
      }
      const sc = secs.find(s => s.bar0 === m);
      if (sc && sc.label) {
        xml += `<direction placement="above"><direction-type><rehearsal enclosure="rectangle">${xmlEsc(sc.label)}</rehearsal></direction-type></direction>`;
      }
      for (const p of (tempArr.rhBars[m] || [])) {
        const [type, dot] = TYPE[p.nd ?? p.d] || ['16th', 0];
        if (p.rest) {
          xml += (p.pos === 0 && p.d === barSteps)
            ? `<note><rest measure="yes"/><duration>${DV(p.d)}</duration><voice>1</voice></note>`
            : `<note><rest/><duration>${DV(p.d)}</duration><voice>1</voice><type>${type}</type>${dot ? '<dot/>' : ''}</note>`;
          continue;
        }
        const pitch = Math.max(...p.pitches);
        const accP = arr.accPref === 'flat' ? -1 : arr.accPref === 'sharp' ? 1 : 0;
        const sp = Core.spellPitch(pitch, f, accP);
        const ties = (p.tiedFrom ? '<tie type="stop"/>' : '') + (p.tie ? '<tie type="start"/>' : '');
        const nt = (p.tiedFrom ? '<tied type="stop"/>' : '') + (p.tie ? '<tied type="start"/>' : '');
        let lyXml = '';
        if (!p.tiedFrom) {
          const nObj = (p.notes || []).find(n => n.ly && (n.ly[verseIdx] || n.ly[0]));
          let rawT = nObj ? String(nObj.ly[verseIdx] || nObj.ly[0] || '').trim() : '';
          if (rawT) {
            const hy = rawT.endsWith('-');
            if (hy) rawT = rawT.slice(0, -1);
            const syl = prevHyphen ? (hy ? 'middle' : 'end') : (hy ? 'begin' : 'single');
            prevHyphen = hy;
            lyXml = `<lyric number="1"><syllabic>${syl}</syllabic><text>${xmlEsc(rawT)}</text></lyric>`;
          } else {
            prevHyphen = false;
          }
        }
        xml += `<note><pitch><step>${sp.step}</step>${sp.alter ? `<alter>${sp.alter}</alter>` : ''}<octave>${sp.octave}</octave></pitch><duration>${DV(p.d)}</duration>${ties}<voice>1</voice><type>${type}</type>${dot ? '<dot/>' : ''}${nt ? `<notations>${nt}</notations>` : ''}${lyXml}</note>`;
      }
      if (m === tempArr.totalBars - 1) xml += `<barline location="right"><bar-style>light-heavy</bar-style></barline>`;
      xml += `</measure>\n`;
    }
    xml += `</part></score-partwise>\n`;
    return xml;
  }

  /* ==================== 八、歌曲結構與 0243 歌詞摘要 (.txt) ==================== */
  function buildSummaryTxt(arr) {
    const title = (S && S.title) || '未命名';
    const sub = (S && S.workSubtitle) || '';
    const comp = (S && S.composer) || '';
    const B = arr.B || 4, meter = arr.meter ? `${arr.meter.beats}/${arr.meter.beatType}` : `${B}/4`;
    const lines = [
      '============================================================',
      `  ${title}${sub ? ' — ' + sub : ''}`,
      '  Music Editor v60 專業 DAW 工程與 0243 歌詞結構摘要',
      '============================================================',
      `作曲／作者：${comp || '（未填）'}`,
      `速度：${Math.round(arr.bpm || 90)} BPM  ｜  拍號：${meter}  ｜  調號：${(arr.key && arr.key.name) || 'C'}  ｜  總小節：${arr.totalBars} 小節`,
      ''
    ];

    // 1. 段落結構
    lines.push('【一、段落結構（已寫入 MIDI Markers 及 SynthV Rehearsal）】');
    const secs = arr.sections || [];
    if (secs.length) {
      for (const sc of secs) {
        lines.push(`  • [${sc.label}] 第 ${sc.bar0 + 1}–${sc.bar1 + 1} 小節（類型：${sc.type} · 能量：${sc.energy}）`);
      }
    } else {
      lines.push('  • （尚未喺流行作曲工作台劃分自訂段落）');
    }

    // 2. 和弦進行
    lines.push('', '【二、逐小節和弦進行】');
    const chRows = [];
    for (let b = 0; b < (arr.totalBars || 0); b++) {
      const cs = ((arr.chords && arr.chords[b]) || []).filter(c => c && !c.carried && c.name).map(c => c.name);
      chRows.push(`m${b + 1}: ${cs.length ? cs.join(' ') : '—'}`);
    }
    for (let i = 0; i < chRows.length; i += 4) lines.push('  ' + chRows.slice(i, i + 4).join('  |  '));

    // 3. 歌詞與 0243 聲調碼
    lines.push('', '【三、主旋律歌詞與廣東話 0243 聲調碼】');
    const mono = extractLeadMelodyNotes(arr);
    if (mono.length && window.LyricStudio && LyricStudio.mapPhraseTo0243) {
      const bs = arr.barSteps || B * 4;
      let grp = [];
      let phNo = 1;
      const flush = () => {
        if (!grp.length) return;
        const ps = grp.map(x => x.pitch);
        const mapped = LyricStudio.mapPhraseTo0243(ps);
        const codes = mapped.map(x => x.code).join('');
        const txt = grp.map(x => (x.ly && x.ly[0]) ? x.ly[0] : '□').join('');
        const b0 = Math.floor(grp[0].s / bs) + 1, b1 = Math.floor(grp[grp.length - 1].s / bs) + 1;
        lines.push(`  (${phNo}) [m${b0}–m${b1}] ${txt}`);
        lines.push(`      0243: ${codes}`);
        phNo++;
        grp = [];
      };
      for (let i = 0; i < mono.length; i++) {
        if (grp.length && ((mono[i].s - grp[grp.length - 1].e) >= 4 || grp.length >= 12)) flush();
        grp.push(mono[i]);
      }
      flush();
    } else {
      lines.push('  • （未有旋律或歌詞資料）');
    }

    // 4. 混音台快照與 DAW 匯入說明
    lines.push('', '【四、混音台快照】');
    lines.push(`  • 總線增益：${mixState.masterDb >= 0 ? '+' : ''}${mixState.masterDb} dB · 人聲避讓 (Vocal Ducking)：${mixState.duckOn ? `開 (-${mixState.duckDb} dB)` : '關'} · 母帶潤色 (Master Warmth)：${mixState.warmthOn ? '開' : '關'}`);
    for (const d of allChannelDescriptors()) {
      const c = mixState.channels[d.key];
      if (!c) continue;
      lines.push(`  • ${d.label}：${c.volDb >= 0 ? '+' : ''}${c.volDb} dB · Pan ${c.pan === 0 ? 'C' : (c.pan < 0 ? 'L' + Math.round(-c.pan * 100) : 'R' + Math.round(c.pan * 100))} · Reverb ${Math.round(c.revSend * 100)}%${c.mute ? ' [MUTE]' : ''}${c.solo ? ' [SOLO]' : ''}`);
    }
    lines.push(
      '',
      '【五、專業 DAW 匯入貼士】',
      '  1. Logic Pro / Cubase：將 01_*_DAW_MultiTrack.mid 直接拖入新工程，速度圖、分軌同所有段落標記（Arrangement Markers）會自動建立；再將 stems/ 入面所有 WAV 由 Bar 1 Beat 1 拖入即精準對齊。',
      '  2. Synthesizer V Studio：揀選 File → Import → 揀 02_*_Vocal_SynthV.musicxml，即自動載入乾淨單音主旋律、歌詞同節拍，直接揀 AI 歌手即可試唱 Demo！'
    );
    return lines.join('\n') + '\n';
  }

  /* ==================== 九、純 JS 離線備援 ZIP 封裝器（無網絡一樣打包 .zip！） ==================== */
  const CRC_TBL = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = CRC_TBL[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function buildStoreZipBlob(files) {
    // files: [{ name: string, data: Uint8Array }]
    const locals = [], centrals = [];
    let offset = 0;
    const w16 = (arr, v) => arr.push(v & 0xff, (v >>> 8) & 0xff);
    const w32 = (arr, v) => arr.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
    for (const f of files) {
      const nb = utf8Bytes(f.name);
      const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      const crc = crc32(data);
      // 一般用途旗標設為 0x0800 (UTF-8 檔名標記)，確保 Windows 解壓中文歌名零亂碼！
      const lh = [0x50, 0x4b, 0x03, 0x04, 20, 0, 0x00, 0x08, 0, 0, 0, 0, 0x21, 0];
      w32(lh, crc); w32(lh, data.length); w32(lh, data.length); w16(lh, nb.length); w16(lh, 0);
      lh.push(...nb);
      locals.push(new Uint8Array(lh), data);

      const ch = [0x50, 0x4b, 0x01, 0x02, 20, 0, 20, 0, 0x00, 0x08, 0, 0, 0, 0, 0x21, 0];
      w32(ch, crc); w32(ch, data.length); w32(ch, data.length); w16(ch, nb.length); w16(ch, 0); w16(ch, 0);
      w16(ch, 0); w16(ch, 0); w32(ch, 0); w32(ch, offset);
      ch.push(...nb);
      centrals.push(new Uint8Array(ch));
      offset += lh.length + data.length;
    }
    const cdSize = centrals.reduce((a, b) => a + b.length, 0);
    const eocd = [0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0];
    w16(eocd, files.length); w16(eocd, files.length); w32(eocd, cdSize); w32(eocd, offset); w16(eocd, 0);
    return new Blob([...locals, ...centrals, new Uint8Array(eocd)], { type: 'application/zip' });
  }

  async function packZipFiles(fileEntries) {
    try {
      if (!window.JSZip && typeof loadScript === 'function' && typeof JSZIP_URL === 'string') {
        await loadScript(JSZIP_URL);
      }
      if (window.JSZip) {
        const zip = new JSZip();
        for (const f of fileEntries) zip.file(f.name, f.data);
        return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 5 } });
      }
    } catch (e) {
      console.warn('JSZip offline fallback activated:', e);
    }
    return buildStoreZipBlob(fileEntries);
  }

  async function exportDawProjectZip(customOpts) {
    if (!S || !S.arr) { alert('請先打開或建立一份樂譜，再匯出 DAW 工程包。'); return; }
    stopAll();
    syncStopVocal();

    const opt = Object.assign({
      includeStems: $d('dmDawIncludeStems') ? $d('dmDawIncludeStems').checked : true,
      includeVocal: $d('dmDawIncludeVocal') ? $d('dmDawIncludeVocal').checked : true,
      includeSynthV: $d('dmDawIncludeSynthV') ? $d('dmDawIncludeSynthV').checked : true,
      includeSummary: $d('dmDawIncludeSummary') ? $d('dmDawIncludeSummary').checked : true
    }, customOpts || {});

    const logEl = $d('dmDawLog');
    const log = m => { if (logEl) logEl.textContent += (logEl.textContent ? '\n' : '') + m; };
    if (logEl) logEl.textContent = '';

    const baseNm = safeName(S.title || 'Song');
    busy('🎛 正在打包專業 DAW 工程包…', '包含多軌 MIDI（含段落標記）、Synthesizer V 歌詞 MusicXML、分軌 Stems WAV 與 0243 結構摘要');
    try {
      await AudioUnlock.start();
      const zipEntries = [];

      // 1. 多軌標準 MIDI (.mid)
      const tempoFn = (typeof exprTempoMultAtQ === 'function') ? exprTempoMultAtQ : null;
      const midiU8 = buildDawMidiBytes(PV(), S.title || 'Song', swingQ, tempoFn);
      const midiName = `01_${baseNm}_DAW_MultiTrack.mid`;
      zipEntries.push({ name: midiName, data: midiU8 });
      log(`✓ 已生成多軌 MIDI：${midiName}（含完整速度圖與 ${(S.arr.sections || []).length || 1} 個 MIDI Marker 段落標記）`);

      // 2. Synthesizer V 專用純人聲歌詞 MusicXML
      if (opt.includeSynthV) {
        const svXml = buildSynthVMusicXML(S.arr, S.title || 'Song', 0);
        const svName = `02_${baseNm}_Vocal_SynthV.musicxml`;
        zipEntries.push({ name: svName, data: new Uint8Array(utf8Bytes(svXml)) });
        log(`✓ 已生成 Synthesizer V 專用人聲譜：${svName}`);
      }

      // 3. 歌曲結構與 0243 歌詞摘要 (.txt)
      if (opt.includeSummary) {
        const sumTxt = buildSummaryTxt(S.arr);
        const sumName = `03_${baseNm}_Structure_0243_Summary.txt`;
        zipEntries.push({ name: sumName, data: new Uint8Array(utf8Bytes(sumTxt)) });
        log(`✓ 已生成結構與 0243 歌詞摘要：${sumName}`);
      }

      // 4. 分軌音頻 Stems WAV + 真人清唱原檔 WAV
      if (opt.includeVocal && vocal.buffer) {
        busy('🎛 正在封裝真人清唱原檔 WAV…', '已套用你的毫秒延遲校準，拖入 DAW 即精準對齊第 1 小節');
        const vAb = await renderMixedAudio({ onlyKey: 'vocal', includeVocal: true });
        const vName = `stems/00_Vocal_Demo.wav`;
        zipEntries.push({ name: vName, data: new Uint8Array(encodeWav2(vAb)) });
        log(`✓ 已匯出真人清唱原檔：${vName}`);
      }
      if (opt.includeStems) {
        const V = PV();
        const stemTasks = [];
        if ((V.rh && V.rh.length) || (V.lh && V.lh.length)) {
          stemTasks.push({ key: 'piano', fname: `stems/01_Piano.wav`, zh: '鋼琴' });
        }
        (V.parts || []).forEach((p, i) => {
          if (p.notes && p.notes.length) {
            const num = String(i + 2).padStart(2, '0');
            stemTasks.push({ key: 'P' + i, fname: `stems/${num}_${safeName(p.label || p.name || ('Part_' + (i + 1)))}.wav`, zh: p.label || ('分部 ' + (i + 1)) });
          }
        });
        for (let idx = 0; idx < stemTasks.length; idx++) {
          const st = stemTasks[idx];
          busy(`🎛 正在渲染分軌音頻 (${idx + 1}/${stemTasks.length})：${st.zh}…`, '逐軌離線合成 44.1 kHz 立體聲 WAV（每軌已對齊 Bar 1 Beat 1）');
          const ab = await renderMixedAudio({ onlyKey: st.key, includeVocal: false });
          zipEntries.push({ name: st.fname, data: new Uint8Array(encodeWav2(ab)) });
          log(`✓ 已渲染分軌 Stem：${st.fname}`);
        }
      }

      busy('🎛 正在壓縮打包 .zip 工程包…', `共 ${zipEntries.length} 個檔案`);
      const blob = await packZipFiles(zipEntries);
      const outZipName = `${baseNm}_DAW_Project.zip`;
      download(blob, outZipName);
      log(`🎉 全部完成！已下載 ${outZipName}（共 ${zipEntries.length} 個檔案，${(blob.size / 1024 / 1024).toFixed(2)} MB）`);
      setStat(`🎉 已匯出專業 DAW 工程包「${outZipName}」（共 ${zipEntries.length} 檔，直接拖入 Logic Pro / Cubase / Synthesizer V 即可開工）！`);
      busy(null);
    } catch (err) {
      console.error(err);
      busy(null);
      log(`❌ 匯出失敗：${err.message || err}`);
      alert('DAW 工程包匯出失敗：' + (err.message || err));
    }
  }

  /* ==================== 十、UI 建構與面板渲染 ==================== */
  function buildUI() {
    if (built) return;
    built = true;
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.id = 'dmDlg';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="dm-card">
        <div class="dm-head">
          <h2>🎙️ 人聲伴唱 / AI 歌聲與混音台 <span class="dm-badge">v99 Vocal Studio</span></h2>
          <div class="dm-tabs">
            <button type="button" class="dm-tab on" id="dmTabVocal">🎙️ 真人清唱 / AI 歌聲軌</button>
            <button type="button" class="dm-tab" id="dmTabMix">🎚️ 迷你多軌混音台</button>
            <button type="button" class="dm-tab" id="dmTabDaw">🎛️ DAW 工程包匯出</button>
          </div>
          <span style="flex:1"></span>
          <button type="button" class="dm-btn" id="dmClose">✕ 關閉</button>
        </div>

        <div class="dm-stat" id="dmStat">戴上耳筒一邊聽住鋼琴伴奏一邊錄清唱 Demo，喺混音台開「人聲避讓」同「母帶潤色」，再一鍵匯出 Logic Pro / Cubase / Synthesizer V 工程包！</div>

        <!-- TAB 1: 真人清唱 / OpenUtau & SynthV AI 歌聲軌 -->
        <div class="dm-pane" id="dmPaneVocal">
          <div class="dm-bar" style="background:rgba(16,185,129,0.10);border:1px solid rgba(52,211,153,0.32);border-radius:8px;padding:7px 10px;margin-bottom:8px">
            <b style="color:#6ee7b7;font-size:12.5px">🤖 OpenUtau / SynthV 真人感 AI 歌聲橋接：</b>
            <button type="button" class="dm-btn" id="dmQuickSynthV" title="一鍵下載乾淨單軌人聲歌詞 MusicXML，拖入免費 OpenUtau 或 Synthesizer V 即出真人感歌聲">⬇ ① 匯出給 OpenUtau / SynthV</button>
            <label class="dm-btn primary" style="cursor:pointer" title="匯入由 OpenUtau / Synthesizer V 或手機錄製嘅人聲 WAV / MP3 / M4A，自動歸 0 ms 同步跟譜播">📂 ② 匯入 AI 歌聲檔<input type="file" id="dmAiVocalImport" accept="audio/*,.wav,.mp3,.m4a,.ogg" hidden></label>
            <label title="匯入真人或 AI 歌聲後自動靜音原本嘅 MIDI 人聲「嗚～」音色，避免兩把聲重疊"><input type="checkbox" id="dmAutoMuteMidi" checked> 🔇 自動靜音原 MIDI 人聲</label>
            <button type="button" class="dm-btn" id="dmKaraokeBtn" title="一鍵開關人聲軌（練唱伴奏／原唱示範即時切換）">🎤 原唱／卡拉 OK</button>
          </div>
          <div class="dm-bar">
            <button type="button" class="dm-btn rec" id="dmRecBtn" title="一邊聽住目前樂譜伴奏、一邊用電腦咪錄清唱參考軌">● 開始錄清唱</button>
            <button type="button" class="dm-btn" id="dmStopBtn" disabled>■ 停止</button>
            <button type="button" class="dm-btn primary" id="dmPlaySyncBtn" title="同步播放鋼琴伴奏＋真人清唱軌（支援調速與由任何小節開始）">▶ 同步試聽伴奏＋清唱</button>
            <label title="錄音開始前先打 1 小節預備拍"><input type="checkbox" id="dmCountIn" checked> 1 小節預備拍</label>
            <label title="播放樂譜時同步重播真人清唱軌"><input type="checkbox" id="dmVocalEnable" checked> 啟用清唱軌</label>
            <label title="匯出 WAV / MP3 成品 Demo 時將真人清唱一併混入"><input type="checkbox" id="dmExportIncludeVocal" checked> 匯出 WAV/MP3 混入清唱</label>
          </div>

          <div class="dm-bar">
            <label title="只重錄第 A 至第 B 小節並自動 25ms Crossfade 無縫拼接，保留其餘小節原本清唱"><input type="checkbox" id="dmPunchOn"> ✂️ 分段重錄 (Punch-in)</label>
            <label>第 <input type="number" id="dmPunchA" min="1" value="1" style="width:52px"> 至 <input type="number" id="dmPunchB" min="1" value="4" style="width:52px"> 小節</label>
            <label title="調整人聲對齊拍點（負數提早、正數延後；AI 歌聲檔預設 0 ms，範圍 ±5000 ms）">⏱ 對齊偏移 <input type="number" id="dmLatencyMs" min="-5000" max="5000" step="10" value="-60" style="width:74px"> ms</label>
            <button type="button" class="dm-btn" id="dmLatMinus" style="padding:3px 7px" title="提早 50 ms">-50</button>
            <button type="button" class="dm-btn" id="dmLatZero" style="padding:3px 7px" title="歸零（AI 歌聲標準對齊）">0</button>
            <button type="button" class="dm-btn" id="dmLatPlus" style="padding:3px 7px" title="延後 50 ms">+50</button>
            <span style="flex:1"></span>
            <label class="dm-btn" style="cursor:pointer" title="亦可以直接匯入你用手機錄好嘅清唱 WAV / MP3 / M4A">📂 匯入清唱檔<input type="file" id="dmVocalImport" accept="audio/*,.wav,.mp3,.m4a,.ogg" hidden></label>
            <button type="button" class="dm-btn danger" id="dmVocalClear">🗑 清除清唱</button>
          </div>

          <div class="dm-wave-box">
            <div class="dm-wave-top">
              <span id="dmVocalMeta">尚未錄製或匯入清唱軌</span>
              <span class="dm-meter">咪高峰電平 <span class="dm-meter-track"><i class="dm-meter-fill" id="dmVocalPeak"></i></span></span>
            </div>
            <canvas id="dmVocalWave"></canvas>
          </div>
        </div>

        <!-- TAB 2: 迷你多軌混音台 -->
        <div class="dm-pane" id="dmPaneMix" hidden>
          <div class="dm-master-bar">
            <label class="dm-toggle-pill on" title="有人聲清唱嘅段落自動將鋼琴與伴奏平滑收細約 2.5 dB 並讓出 1.8 kHz 中頻，令人聲即刻企喺最前面！">
              <input type="checkbox" id="dmDuckOn" checked> 🎙 人聲避讓 (Vocal Ducking)
            </label>
            <label style="font-size:12px;color:#cbd5e1">避讓深度
              <select id="dmDuckDb" style="background:#10141b;border:1px solid #303a49;border-radius:6px;padding:3px 6px;color:#fff">
                <option value="1.8">-1.8 dB（輕柔）</option>
                <option value="2.5" selected>-2.5 dB（標準推薦）</option>
                <option value="3.8">-3.8 dB（明顯突出人聲）</option>
                <option value="5.0">-5.0 dB（播客級）</option>
              </select>
            </label>
            <label class="dm-toggle-pill on" title="喺總線加上溫暖低頻 (+1.5 dB) 與細緻高頻空氣感 (+1.2 dB) 加上 -1 dB 限幅器">
              <input type="checkbox" id="dmWarmthOn" checked> 🎹 空間母帶潤色 (Master Warmth)
            </label>
            <label style="font-size:12px;color:#cbd5e1;margin-left:auto">總音量
              <input type="range" id="dmMasterGain" min="-12" max="6" step="0.5" value="0" style="width:96px;accent-color:#1fb58f">
              <b id="dmMasterVal" style="min-width:44px;text-align:right">0.0 dB</b>
            </label>
            <button type="button" class="dm-btn" id="dmResetMix">↺ 重設混音</button>
          </div>

          <div class="dm-channels" id="dmChannels"></div>
        </div>

        <!-- TAB 3: 專業 DAW 橋接匯出 -->
        <div class="dm-pane" id="dmPaneDaw" hidden>
          <div class="dm-daw-grid">
            <div class="dm-daw-item">
              <label><input type="checkbox" checked disabled> 🎹 多軌標準 MIDI (.mid)</label>
              <p>SMF Type-1 獨立分軌（鋼琴右手、左手、主旋律＋歌詞、低音、弦樂、鼓）＋ 完整速度圖 ＋ <b>MIDI Marker 段落標記</b>（Intro/Verse/Chorus…），拉入 Logic Pro / Cubase 即自動分好軌與段落。</p>
            </div>
            <div class="dm-daw-item">
              <label><input type="checkbox" id="dmDawIncludeSynthV" checked> 🎤 Synthesizer V 歌詞 MusicXML</label>
              <p>產出 <code>*_Vocal_SynthV.musicxml</code>：單軌乾淨單音主旋律連同完整對齊歌詞、連音線與段落標記，匯入 Synthesizer V Studio 即可直接生成 AI 歌手 Demo。</p>
            </div>
            <div class="dm-daw-item">
              <label><input type="checkbox" id="dmDawIncludeStems" checked> 🔊 分軌音頻 Stems WAV</label>
              <p>逐條渲染 44.1 kHz 立體聲 WAV（鋼琴、各分部樂器獨立檔），全部精準對齊 Bar 1 Beat 1，方便直接拖入專業 DAW 混音。</p>
            </div>
            <div class="dm-daw-item">
              <label><input type="checkbox" id="dmDawIncludeVocal" checked> 🎙️ 真人清唱原檔 WAV ＋ 0243 摘要</label>
              <p>如有錄製清唱軌，自動附帶已做延遲校準嘅 <code>00_Vocal_Demo.wav</code>；並附帶歌曲結構、和弦進行與 0243 歌詞摘要 <code>.txt</code>。</p>
              <label style="font-size:12px;font-weight:500;margin-top:4px;color:#cbd5e1"><input type="checkbox" id="dmDawIncludeSummary" checked> 包含結構與 0243 歌詞摘要 (.txt)</label>
            </div>
          </div>

          <div class="dm-bar">
            <button type="button" class="dm-btn primary" id="dmDawExportBtn" style="padding:8px 16px;font-size:13.5px">🎛 一鍵匯出專業 DAW 工程包 (.zip)</button>
            <button type="button" class="dm-btn" id="dmDawMidiOnlyBtn" title="只快速下載帶段落標記嘅多軌 DAW MIDI">⬇ 單獨下載 DAW MIDI</button>
            <button type="button" class="dm-btn" id="dmDawSynthVOnlyBtn" title="只快速下載 Synthesizer V 專用主旋律歌詞 MusicXML">⬇ 單獨下載 SynthV 譜</button>
          </div>
          <div class="dm-daw-log" id="dmDawLog">準備就緒：撳上面綠色掣即一鍵打包完整 DAW 工程包 (.zip)！</div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const setTab = tab => {
      activeTab = tab;
      [['vocal', 'dmTabVocal', 'dmPaneVocal'], ['mix', 'dmTabMix', 'dmPaneMix'], ['daw', 'dmTabDaw', 'dmPaneDaw']].forEach(([t, bt, pn]) => {
        $d(bt).classList.toggle('on', t === tab);
        $d(pn).hidden = t !== tab;
      });
      if (tab === 'vocal') setTimeout(() => drawWaveform(), 20);
      if (tab === 'mix') renderChannels();
    };
    $d('dmTabVocal').onclick = () => setTab('vocal');
    $d('dmTabMix').onclick = () => setTab('mix');
    $d('dmTabDaw').onclick = () => setTab('daw');
    $d('dmClose').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };

    // TAB 1 事件
    $d('dmRecBtn').onclick = () => (vocal.phase === 'idle') ? startVocalRecord() : stopVocalRecord();
    $d('dmStopBtn').onclick = () => { if (vocal.phase !== 'idle') stopVocalRecord(); else { pause(); syncStopVocal(); } };
    $d('dmPlaySyncBtn').onclick = () => {
      if (!S || !S.arr) return;
      if (S.playing) { pause(); $d('dmPlaySyncBtn').textContent = '▶ 同步試聽伴奏＋清唱'; }
      else { play(); $d('dmPlaySyncBtn').textContent = '❚❚ 暫停試聽'; }
    };
    $d('dmVocalEnable').onchange = e => {
      vocal.enabled = !!e.target.checked;
      if (!vocal.enabled) syncStopVocal();
      if (typeof buildPart === 'function') buildPart();
      if (window.VocalSinger) VocalSinger.syncButtonUI();
      drawWaveform();
    };
    $d('dmExportIncludeVocal').onchange = e => { mixState.exportIncludeVocal = !!e.target.checked; };
    const setLat = ms => {
      vocal.latencyMs = clamp(Math.round(ms || 0), -5000, 5000);
      if ($d('dmLatencyMs')) $d('dmLatencyMs').value = String(vocal.latencyMs);
      updateVocalMetaUI();
      drawWaveform();
      if (S && S.playing && S.mode === 'score') syncStart(curQ(), S.speed || 1);
    };
    $d('dmLatencyMs').onchange = e => setLat(+e.target.value || 0);
    if ($d('dmLatMinus')) $d('dmLatMinus').onclick = () => setLat(vocal.latencyMs - 50);
    if ($d('dmLatZero')) $d('dmLatZero').onclick = () => setLat(0);
    if ($d('dmLatPlus')) $d('dmLatPlus').onclick = () => setLat(vocal.latencyMs + 50);
    if ($d('dmQuickSynthV')) $d('dmQuickSynthV').onclick = () => exportSynthVOnly();
    if ($d('dmAiVocalImport')) $d('dmAiVocalImport').onchange = e => { if (e.target.files[0]) importVocalFile(e.target.files[0]); e.target.value = ''; };
    if ($d('dmAutoMuteMidi')) $d('dmAutoMuteMidi').onchange = e => {
      vocal.autoMuteMidiVoice = !!e.target.checked;
      if (typeof buildPart === 'function') buildPart();
      setStat(vocal.autoMuteMidiVoice ? '🔇 已啟用：匯入 AI／真人歌聲時自動靜音原 MIDI 人聲軌。' : '已關閉自動靜音原 MIDI 人聲軌。');
    };
    if ($d('dmKaraokeBtn')) $d('dmKaraokeBtn').onclick = () => {
      if (!vocal.buffer) { setStat('💡 請先錄清唱或匯入 AI 歌聲檔，即可一鍵切換原唱／卡拉 OK 伴奏！'); return; }
      vocal.enabled = !vocal.enabled;
      if ($d('dmVocalEnable')) $d('dmVocalEnable').checked = vocal.enabled;
      if (!vocal.enabled) syncStopVocal();
      else if (S && S.playing && S.mode === 'score') syncStart(curQ(), S.speed || 1);
      if (typeof buildPart === 'function') buildPart();
      if (window.VocalSinger) VocalSinger.syncButtonUI();
      drawWaveform();
      setStat(vocal.enabled ? '🎤 已切回【原唱模式】：同步播放人聲＋鋼琴伴奏' : '🎹 已切去【卡拉 OK 伴奏模式】：暫時靜音人聲等你跟鋼琴練唱！');
    };
    $d('dmPunchOn').onchange = () => drawWaveform();
    $d('dmPunchA').onchange = () => drawWaveform();
    $d('dmPunchB').onchange = () => drawWaveform();
    $d('dmVocalImport').onchange = e => { if (e.target.files[0]) importVocalFile(e.target.files[0]); e.target.value = ''; };
    $d('dmVocalClear').onclick = () => {
      if (!vocal.buffer) return;
      syncStopVocal();
      setVocalBuffer(null);
      setStat('🗑 已清除真人清唱參考軌。');
    };
    $d('dmVocalWave').onclick = e => {
      if (!S || !S.arr) return;
      const r = e.currentTarget.getBoundingClientRect();
      const frac = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      const totalQ = (S.arr.totalBars || 1) * (S.arr.B || 4);
      const targetQ = frac * totalQ;
      seekQ(targetQ);
      drawWaveform(targetQ);
    };

    // TAB 2 事件
    $d('dmDuckOn').onchange = e => {
      mixState.duckOn = !!e.target.checked;
      e.target.closest('.dm-toggle-pill').classList.toggle('on', mixState.duckOn);
      setStat(mixState.duckOn ? `🎙 已開啟人聲避讓（有人聲時伴奏平滑收細 -${mixState.duckDb} dB 兼讓出中頻）` : '已關閉人聲避讓');
    };
    $d('dmDuckDb').onchange = e => { mixState.duckDb = +e.target.value || 2.5; };
    $d('dmWarmthOn').onchange = e => {
      mixState.warmthOn = !!e.target.checked;
      e.target.closest('.dm-toggle-pill').classList.toggle('on', mixState.warmthOn);
      applyAllChannels();
      setStat(mixState.warmthOn ? '🎹 已開啟空間母帶潤色（低頻溫厚＋高頻空氣感）' : '已關閉空間母帶潤色');
    };
    $d('dmMasterGain').oninput = e => {
      mixState.masterDb = +e.target.value || 0;
      $d('dmMasterVal').textContent = `${mixState.masterDb >= 0 ? '+' : ''}${mixState.masterDb.toFixed(1)} dB`;
      applyAllChannels();
    };
    $d('dmResetMix').onclick = () => {
      mixState.masterDb = 0; mixState.duckOn = true; mixState.duckDb = 2.5; mixState.warmthOn = true;
      mixState.channels = {
        piano: { volDb: 0, pan: 0, revSend: 0.16, mute: false, solo: false },
        vocal: { volDb: 1.5, pan: 0, revSend: 0.28, mute: false, solo: false }
      };
      $d('dmMasterGain').value = '0'; $d('dmMasterVal').textContent = '0.0 dB';
      $d('dmDuckOn').checked = true; $d('dmDuckDb').value = '2.5'; $d('dmWarmthOn').checked = true;
      applyAllChannels();
      renderChannels();
      setStat('↺ 已重設所有軌道混音推桿至專業平衡預設。');
    };

    // TAB 3 事件
    $d('dmDawExportBtn').onclick = () => exportDawProjectZip();
    $d('dmDawMidiOnlyBtn').onclick = () => {
      if (!S || !S.arr) return;
      const tempoFn = (typeof exprTempoMultAtQ === 'function') ? exprTempoMultAtQ : null;
      const u8 = buildDawMidiBytes(PV(), S.title || 'Song', swingQ, tempoFn);
      download(new Blob([u8], { type: 'audio/midi' }), safeName(S.title) + '_DAW_MultiTrack.mid');
      setStat('⬇ 已下載帶段落 MIDI Marker 與速度圖嘅多軌 MIDI！');
    };
    $d('dmDawSynthVOnlyBtn').onclick = () => {
      if (!S || !S.arr) return;
      const xml = buildSynthVMusicXML(S.arr, S.title || 'Song', 0);
      download(new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }), safeName(S.title) + '_Vocal_SynthV.musicxml');
      setStat('⬇ 已下載 Synthesizer V Studio 專用單軌歌詞 MusicXML！');
    };
  }

  function renderChannels() {
    const box = $d('dmChannels');
    if (!box) return;
    const descs = allChannelDescriptors();
    box.innerHTML = descs.map(d => {
      const c = mixState.channels[d.key];
      const panTxt = Math.abs(c.pan) < 0.03 ? 'C' : (c.pan < 0 ? `L${Math.round(-c.pan * 100)}` : `R${Math.round(c.pan * 100)}`);
      return `<div class="dm-strip ${d.isVocal ? 'is-vocal' : ''} ${c.mute ? 'is-muted' : ''} ${c.solo ? 'is-solo' : ''}" data-chk="${d.key}">
        <div class="dm-strip-hd">
          <b title="${esc(d.label)}">${esc(d.label)}</b>
          <span class="dm-strip-tag">${esc(d.tag)}</span>
        </div>
        <div class="dm-ms-row">
          <button type="button" class="dm-ms-btn ${c.mute ? 'm-on' : ''}" data-ms="mute" title="靜音此軌">M</button>
          <button type="button" class="dm-ms-btn ${c.solo ? 's-on' : ''}" data-ms="solo" title="獨奏此軌">S</button>
        </div>
        <div class="dm-knob-row">
          <div><span>音量</span><b data-val="vol">${c.volDb >= 0 ? '+' : ''}${c.volDb.toFixed(1)} dB</b></div>
          <input type="range" data-ctl="volDb" min="-24" max="6" step="0.5" value="${c.volDb}">
        </div>
        <div class="dm-knob-row">
          <div><span>左右聲道 Pan</span><b data-val="pan">${panTxt}</b></div>
          <input type="range" data-ctl="pan" min="-1" max="1" step="0.05" value="${c.pan}">
        </div>
        <div class="dm-knob-row">
          <div><span>音樂廳殘響</span><b data-val="rev">${Math.round(c.revSend * 100)}%</b></div>
          <input type="range" data-ctl="revSend" min="0" max="1" step="0.02" value="${c.revSend}">
        </div>
      </div>`;
    }).join('');

    box.querySelectorAll('.dm-strip').forEach(strip => {
      const key = strip.dataset.chk;
      const c = mixState.channels[key];
      strip.querySelectorAll('[data-ms]').forEach(btn => {
        btn.onclick = () => {
          const m = btn.dataset.ms;
          c[m] = !c[m];
          applyAllChannels();
          renderChannels();
        };
      });
      strip.querySelectorAll('[data-ctl]').forEach(inp => {
        inp.oninput = () => {
          const prop = inp.dataset.ctl;
          c[prop] = +inp.value;
          if (prop === 'volDb') strip.querySelector('[data-val="vol"]').textContent = `${c.volDb >= 0 ? '+' : ''}${c.volDb.toFixed(1)} dB`;
          else if (prop === 'pan') strip.querySelector('[data-val="pan"]').textContent = Math.abs(c.pan) < 0.03 ? 'C' : (c.pan < 0 ? `L${Math.round(-c.pan * 100)}` : `R${Math.round(c.pan * 100)}`);
          else if (prop === 'revSend') strip.querySelector('[data-val="rev"]').textContent = `${Math.round(c.revSend * 100)}%`;
          applyAllChannels();
        };
      });
    });
  }

  function open(tab) {
    if (!S || !S.arr) {
      alert('請先匯入樂譜、載入示範曲或喺流行作曲工作台建立草稿，再打開「🎙️ Demo 錄音室與混音台」。');
      return;
    }
    buildUI();
    ensureAudioBus();
    if (tab) activeTab = tab;
    const maxB = Math.max(1, S.arr.totalBars || 1);
    if ($d('dmPunchA')) { $d('dmPunchA').max = maxB; if (+$d('dmPunchA').value > maxB) $d('dmPunchA').value = 1; }
    if ($d('dmPunchB')) { $d('dmPunchB').max = maxB; if (+$d('dmPunchB').value > maxB) $d('dmPunchB').value = Math.min(4, maxB); }

    openFlag = true;
    $d('dmDlg').hidden = false;
    [['vocal', 'dmTabVocal', 'dmPaneVocal'], ['mix', 'dmTabMix', 'dmPaneMix'], ['daw', 'dmTabDaw', 'dmPaneDaw']].forEach(([t, bt, pn]) => {
      $d(bt).classList.toggle('on', t === activeTab);
      $d(pn).hidden = t !== activeTab;
    });
    updateVocalMetaUI();
    renderChannels();
    setTimeout(() => drawWaveform(), 25);
  }

  function onNewScoreLoaded() {
    if (vocal.recording) stopVocalRecord();
    syncStopVocal();
    if (vocal.buffer) {
      setVocalBuffer(null);
      setStat('ℹ 已切換至新樂譜，已自動清除上一首歌嘅真人清唱參考軌避免疊聲。');
    }
  }

  function close() {
    if (vocal.recording) stopVocalRecord();
    openFlag = false;
    if ($d('dmDlg')) $d('dmDlg').hidden = true;
  }

  const triggerBtn = $d('btnDemoMixer');
  if (triggerBtn) triggerBtn.onclick = () => open('vocal');

  return {
    open,
    close,
    onNewScoreLoaded,
    get isOpen() { return openFlag; },
    get hasVocal() { return !!vocal.buffer; },
    ensureAudioBus,
    getChannelInput,
    applyAllChannels,
    syncStart,
    syncPause,
    syncSeek,
    syncSpeed,
    tick,
    renderMixedAudio,
    exportDawProjectZip,
    exportSynthVOnly,
    hasActiveVocalTrack,
    shouldMuteMidiVoice,
    buildDawMidiBytes,
    buildSynthVMusicXML,
    buildSummaryTxt,
    _test: {
      computeEffectiveChannelGains,
      computeVocalEnvelopeFromSamples,
      computeDuckFactorAtTime,
      splicePunchInSamples,
      encodeVLQ,
      buildDawMidiBytes,
      buildSynthVMusicXML,
      buildStoreZipBlob,
      crc32
    }
  };
})();
