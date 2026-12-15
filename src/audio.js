// Every sound in Excavate is made in code with Web Audio: six-cylinder diesel, hydraulic pump whine, track clank,
// bucket scrape and clunk, pouring sand, hose water. Real machine sounds only: no music, no voices (the one exception
// is the machines' walkie-talkie babble, radioTalk, which has no real words), no reward chimes. Everything runs through
// a gentle limiter and a low overall volume.

export class Audio {
  constructor() {
    this.ctx = null;
    this.volume = 0.55;   // parent setting, 0..1 (always well under the device maximum)
    this.muted = false;
    this.ready = false;
  }

  // must be called from a touch or click
  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.build();
      }
      if (this.ctx.state !== 'running') this.ctx.resume();
    } catch (e) { /* sound is optional */ }
  }

  suspend() { try { this.ctx && this.ctx.state === 'running' && this.ctx.suspend(); } catch (e) { /* ignore */ } }
  resume() { try { this.ctx && this.ctx.state !== 'running' && this.ctx.resume(); } catch (e) { /* ignore */ } }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : v * 0.6, this.ctx.currentTime, 0.2);
  }

  build() {
    const c = this.ctx;
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -20; this.limiter.knee.value = 12; this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.01; this.limiter.release.value = 0.3;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.limiter).connect(c.destination);
    this.master.gain.setTargetAtTime(this.volume * 0.6, c.currentTime, 0.3);

    // shared noise
    const len = c.sampleRate * 2;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    this.brown = c.createBuffer(1, len, c.sampleRate);
    const bd = this.brown.getChannelData(0);
    for (let i = 0; i < len; i++) { d[i] = Math.random() * 2 - 1; b = (b + 0.02 * d[i]) / 1.02; bd[i] = b * 3.5; }
    this.noise = buf;

    // ---- diesel engine ----
    // A six-cylinder diesel recorded into a loop in code: one exhaust pulse per firing with a little
    // cylinder-to-cylinder unevenness, a ringing engine block, and the injector clatter diesels are known for.
    // Playback speed is engine speed, so the whole sound rises and falls together like a real engine.
    const [bodyBuf, clatBuf] = this.makeEngineBuffers();
    this.eng = c.createGain(); this.eng.gain.value = 0;
    this.engBody = c.createBufferSource(); this.engBody.buffer = bodyBuf; this.engBody.loop = true;
    this.engClat = c.createBufferSource(); this.engClat.buffer = clatBuf; this.engClat.loop = true;
    this.engLP = c.createBiquadFilter(); this.engLP.type = 'lowpass'; this.engLP.frequency.value = 420; this.engLP.Q.value = 0.6;
    const peak = c.createBiquadFilter(); peak.type = 'peaking'; peak.frequency.value = 120; peak.gain.value = 5; peak.Q.value = 1.1;
    this.clatG = c.createGain(); this.clatG.gain.value = 0;
    const clatHP = c.createBiquadFilter(); clatHP.type = 'highpass'; clatHP.frequency.value = 900;
    this.engBody.connect(peak).connect(this.engLP).connect(this.eng);
    this.engClat.connect(clatHP).connect(this.clatG).connect(this.eng);
    // exhaust roar under load
    const roar = c.createBufferSource(); roar.buffer = this.brown; roar.loop = true;
    const roarLP = c.createBiquadFilter(); roarLP.type = 'lowpass'; roarLP.frequency.value = 380;
    this.roarG = c.createGain(); this.roarG.gain.value = 0;
    roar.connect(roarLP).connect(this.roarG).connect(this.eng);
    // turbo whistle, very faint
    this.turbo = c.createOscillator(); this.turbo.type = 'sine'; this.turbo.frequency.value = 1900;
    this.turboG = c.createGain(); this.turboG.gain.value = 0;
    this.turbo.connect(this.turboG).connect(this.eng);
    this.eng.connect(this.master);
    for (const s of [this.engBody, this.engClat, roar, this.turbo]) s.start();
    this.rate = 0.85;

    // ---- hydraulics: gear-pump whine that rises with engine speed and flow, plus a strain note under load ----
    this.hyd = c.createGain(); this.hyd.gain.value = 0;
    this.hydOsc = c.createOscillator(); this.hydOsc.type = 'sawtooth'; this.hydOsc.frequency.value = 150;
    this.hydOsc2 = c.createOscillator(); this.hydOsc2.type = 'square'; this.hydOsc2.frequency.value = 301;
    const hydBP = c.createBiquadFilter(); hydBP.type = 'bandpass'; hydBP.frequency.value = 620; hydBP.Q.value = 2.5;
    this.hydBP = hydBP;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    this.hydOsc.connect(hydBP); this.hydOsc2.connect(g2).connect(hydBP);
    hydBP.connect(this.hyd);
    const hydN = c.createBufferSource(); hydN.buffer = this.noise; hydN.loop = true;
    const hydHP = c.createBiquadFilter(); hydHP.type = 'highpass'; hydHP.frequency.value = 3800;
    const hydNG = c.createGain(); hydNG.gain.value = 0.12;
    hydN.connect(hydHP).connect(hydNG).connect(this.hyd);
    this.hyd.connect(this.master);
    // relief-valve squeal when the bucket strains against the ground
    this.strainOsc = c.createOscillator(); this.strainOsc.type = 'triangle'; this.strainOsc.frequency.value = 1250;
    const sv = c.createOscillator(); sv.frequency.value = 7; const svg = c.createGain(); svg.gain.value = 18;
    sv.connect(svg).connect(this.strainOsc.frequency);
    this.strainG = c.createGain(); this.strainG.gain.value = 0;
    this.strainOsc.connect(this.strainG).connect(this.master);
    for (const s of [this.hydOsc, this.hydOsc2, hydN, this.strainOsc, sv]) s.start();
    this.hydV = 0;

    // ---- continuous noise voices: scrape, pour, finger, hose, tracks ----
    this.scrape = this.noiseVoice('bandpass', 1300, 0.9, 'lowpass', 3000);
    this.pourV = this.noiseVoice('lowpass', 2200, 0.7, 'highpass', 300);
    this.finger = this.noiseVoice('bandpass', 2600, 0.8, 'lowpass', 5000);
    this.hose = this.noiseVoice('bandpass', 1900, 0.6, 'highpass', 500);
    this.trackT = 0; this.beepT = 0;
    this.ready = true;
  }

  noiseVoice(t1, f1, q1, t2, f2) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
    src.loopStart = Math.random(); // decorrelate voices
    const a = c.createBiquadFilter(); a.type = t1; a.frequency.value = f1; a.Q.value = q1;
    const b = c.createBiquadFilter(); b.type = t2; b.frequency.value = f2;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(a).connect(b).connect(g).connect(this.master);
    src.start(0, Math.random());
    return { g, a, b };
  }

  set(param, v, tc = 0.08) { if (this.ready) param.setTargetAtTime(v, this.ctx.currentTime, tc); }

  makeEngineBuffers() {
    const c = this.ctx, sr = c.sampleRate;
    const F0 = 50;                    // firings per second at playback rate 1 (1000 rpm, six cylinders)
    const firings = 6 * 24;
    const len = Math.round(firings / F0 * sr);
    const body = new Float32Array(len), clat = new Float32Array(len);
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cylAmp = [1.0, 0.86, 0.97, 0.9, 1.04, 0.83];
    const cylJit = [0, 0.04, -0.03, 0.02, -0.05, 0.03];
    for (let n = 0; n < firings; n++) {
      const cyl = n % 6;
      const t0 = (n + cylJit[cyl]) / F0;
      const a = cylAmp[cyl] * (0.88 + rnd() * 0.24);
      const i0 = Math.round(t0 * sr);
      // exhaust pulse: a sharp pop and a short low ring of the engine block
      const L = Math.round(0.09 * sr);
      for (let k = 0; k < L; k++) {
        const t = k / sr;
        const v = a * (Math.exp(-t / 0.0035) * (rnd() * 2 - 1) * 0.9
          + Math.exp(-t / 0.02) * Math.sin(2 * Math.PI * 92 * t) * 0.8
          + Math.exp(-t / 0.045) * Math.sin(2 * Math.PI * 47 * t) * 0.5);
        body[(i0 + k) % len] += v;
      }
      // injector knock just before the pulse
      const ic = Math.round((t0 - 0.0015) * sr);
      const ca = (0.5 + rnd() * 0.5) * a;
      const CL = Math.round(0.012 * sr);
      for (let k = 0; k < CL; k++) {
        const t = k / sr;
        clat[((ic + k) % len + len) % len] += ca * Math.exp(-t / 0.0013) * ((rnd() * 2 - 1) * 0.6 + Math.sin(2 * Math.PI * 2650 * t) * 0.7 + Math.sin(2 * Math.PI * 4100 * t) * 0.3);
      }
    }
    // gentle low-pass on the body so it rumbles instead of buzzing, then normalise both
    let y = 0;
    for (let i = 0; i < len * 2; i++) { const k = i % len; y += (body[k] - y) * 0.18; if (i >= len) body[k] = y; }
    for (const arr of [body, clat]) { let m = 0; for (const v of arr) m = Math.max(m, Math.abs(v)); for (let i = 0; i < len; i++) arr[i] /= m || 1; }
    const mk = (arr) => { const b = c.createBuffer(1, len, sr); b.getChannelData(0).set(arr); return b; };
    return [mk(body), mk(clat)];
  }

  // ---------- engine ----------
  // rpm: 0 at idle .. 1 at full work speed. Hydraulic load (setHydraulics) makes the engine bark harder.
  setEngine(rpm, running) {
    if (!this.ready) return;
    const bump = this.revT ? Math.max(0, 1 - (this.ctx.currentTime - this.revT) / 1.4) : 0;
    rpm = Math.min(1.25, rpm + Math.sin(bump * Math.PI) * 0.75);
    const load = Math.min(1, this.hydV * 0.8 + rpm * 0.4);
    this.rate = 0.85 + rpm * 0.95;
    if (!this.starting && !this.stopping) {
      this.set(this.engBody.playbackRate, this.rate, 0.35);
      this.set(this.engClat.playbackRate, this.rate, 0.35);
      this.set(this.eng.gain, running ? 0.5 + load * 0.25 : 0, 0.2);
    }
    this.set(this.engLP.frequency, 380 + load * 900 + rpm * 300, 0.25);
    this.set(this.clatG.gain, running ? 0.22 + rpm * 0.1 : 0, 0.2);
    this.set(this.roarG.gain, running ? load * 0.35 : 0, 0.3);
    this.set(this.turbo.frequency, 1700 + rpm * 1500, 0.8);
    this.set(this.turboG.gain, running ? 0.004 + rpm * 0.012 : 0, 0.8);
    // the pump turns with the engine
    this.set(this.hydOsc.frequency, 150 * this.rate, 0.3);
    this.set(this.hydOsc2.frequency, 301 * this.rate, 0.3);
  }

  engineStart() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    this.starting = true;
    this.stopping = false;
    // starter motor cranking against compression, then it catches, flares and settles to idle
    const st = c.createOscillator(); st.type = 'sawtooth'; st.frequency.value = 95;
    const stBP = c.createBiquadFilter(); stBP.type = 'bandpass'; stBP.frequency.value = 420; stBP.Q.value = 1.4;
    const stG = c.createGain(); stG.gain.value = 0;
    const crank = c.createOscillator(); crank.frequency.value = 5.5;
    const crankG = c.createGain(); crankG.gain.value = 0.05;
    crank.connect(crankG).connect(stG.gain);
    st.connect(stBP).connect(stG).connect(this.master);
    stG.gain.setValueAtTime(0, t); stG.gain.linearRampToValueAtTime(0.07, t + 0.05); stG.gain.setValueAtTime(0.07, t + 0.85); stG.gain.linearRampToValueAtTime(0, t + 1.0);
    st.frequency.setValueAtTime(80, t); st.frequency.linearRampToValueAtTime(110, t + 0.9);
    st.start(t); crank.start(t); st.stop(t + 1.05); crank.stop(t + 1.05);
    const R = [this.engBody.playbackRate, this.engClat.playbackRate];
    for (const r of R) {
      r.cancelScheduledValues(t); r.setValueAtTime(0.25, t);
      r.linearRampToValueAtTime(0.35, t + 0.85);
      r.linearRampToValueAtTime(1.45, t + 1.25);
      r.linearRampToValueAtTime(0.85, t + 2.2);
    }
    const g = this.eng.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.12, t + 0.3);
    g.linearRampToValueAtTime(0.18, t + 0.85);
    g.linearRampToValueAtTime(0.95, t + 1.2);
    g.linearRampToValueAtTime(0.52, t + 2.2);
    setTimeout(() => { this.starting = false; }, 2300);
  }

  engineStop() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.stopping = true;
    for (const r of [this.engBody.playbackRate, this.engClat.playbackRate]) {
      r.cancelScheduledValues(t); r.setValueAtTime(r.value, t);
      r.linearRampToValueAtTime(0.6, t + 0.6);
      r.linearRampToValueAtTime(0.18, t + 1.7);
    }
    const g = this.eng.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.4, t + 0.8);
    g.linearRampToValueAtTime(0, t + 1.8);
    this.thump(t + 1.65, 0.3, 38);
    setTimeout(() => { this.stopping = false; }, 1900);
  }

  rev() {
    if (!this.ready || this.starting || this.stopping) return;
    this.revT = this.ctx.currentTime;
  }

  // v: how fast the arm is moving (0..1); strain: bucket pushing hard into the sand (0..1)
  setHydraulics(v, strain = 0) {
    if (!this.ready) return;
    this.hydV = v;
    this.set(this.hyd.gain, v * 0.075, 0.12);
    this.set(this.hydBP.frequency, (520 + v * 700) * this.rate, 0.15);
    this.set(this.strainG.gain, strain * 0.018, 0.12);
  }

  setTracks(v) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (v > 0.05) {
      // steel track shoes clanking over the rollers, now and then a squeal
      if (now > this.trackT) {
        this.trackT = now + 0.13 / v;
        this.metal(now, 0.035 * v, 1 + Math.random() * 0.3, 0.07);
        if (Math.random() < 0.12) this.squeal(now, 0.012 * v);
      }
      // travel alarm, kept soft
      if (!this.beepT || now > this.beepT) {
        this.beepT = now + 1.0;
        this.beep(now, 0.022);
      }
    }
  }

  setScrape(v) { if (this.ready) this.set(this.scrape.g.gain, v * 0.22, 0.06); }
  setPour(v) { if (this.ready) this.set(this.pourV.g.gain, v * 0.2, 0.15); }
  setFinger(v) { if (this.ready) this.set(this.finger.g.gain, Math.min(1, v) * 0.09, 0.05); }
  setHose(v) {
    if (!this.ready) return;
    this.set(this.hose.g.gain, v * 0.16, 0.3);
    this.set(this.hose.a.frequency, 1700 + Math.random() * 500, 0.2);
  }

  clunk(v = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.thump(t, 0.32 * v, 75);
    this.metal(t, 0.09 * v, 0.8, 0.3);
    this.burst(t, 0.07, 'bandpass', 700, 0.1 * v, 2.5, 0);
  }

  // the rock breaker's hammer (vehicles.js): a soft, muffled tap, a low knock with a short gritty tick on top
  hammerTap(v = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.thump(t, 0.13 * v, 110);
    this.burst(t, 0.05, 'bandpass', 1500, 0.05 * v, 1.8, 0);
    this.metal(t, 0.025 * v, 1.4, 0.12);
  }

  // a struck steel plate: a few inharmonic partials that ring and die away
  metal(t, v, pitch = 1, dur = 0.25) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, v), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    for (const [f, a] of [[287, 1], [691, 0.6], [1163, 0.45], [1721, 0.3], [2580, 0.2]]) {
      const o = c.createOscillator(); o.frequency.value = f * pitch * (0.98 + Math.random() * 0.04);
      const og = c.createGain(); og.gain.value = a;
      o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.02);
    }
    this.burst(t, 0.03, 'highpass', 2500, v * 0.6, 0.7, 0);
  }

  squeal(t, v) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(950 + Math.random() * 300, t); o.frequency.linearRampToValueAtTime(1150 + Math.random() * 300, t + 0.25);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.32);
  }

  beep(t, v) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1040;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.02);
    g.gain.setValueAtTime(v, t + 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);
    o.connect(lp).connect(g).connect(this.master); o.start(t); o.stop(t + 0.5);
  }

  tock() { // plastic cone knock
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(220, t + 0.12);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.2);
  }

  // two machines touching (contact.js): a soft, round rubber-bumper "bonk", a falling note with a muffled thud under it.
  // v 0..1 (how hard), pitch: a little higher for a rock or a log. Never more than about four a second.
  bonk(v = 1, pitch = 1) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    if (t - (this.bonkAt || -9) < 0.25) return;
    this.bonkAt = t;
    const a = 0.1 * Math.max(0.2, Math.min(1, v)), f = 230 * pitch * (0.94 + Math.random() * 0.12);
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.16);
    const o2 = c.createOscillator(); o2.type = 'triangle';
    o2.frequency.setValueAtTime(f * 2.02, t); o2.frequency.exponentialRampToValueAtTime(f * 1.1, t + 0.1);
    const g2 = c.createGain(); g2.gain.value = 0.25;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    o.connect(lp); o2.connect(g2).connect(lp); lp.connect(g).connect(this.master);
    o.start(t); o2.start(t); o.stop(t + 0.3); o2.stop(t + 0.3);
    this.thump(t, 0.12 * v, 70);
  }

  valve() { // the hose tap turning
    if (!this.ready) return;
    this.burst(this.ctx.currentTime, 0.25, 'bandpass', 2400, 0.05, 6, 0);
  }

  sleepy() { // the only answer to a tap once the sun has set: a soft hush
    if (!this.ready) return;
    this.burst(this.ctx.currentTime, 0.6, 'lowpass', 600, 0.05, 0.7, 0);
  }

  whoosh() { // a quick-build scene growing (build.js): a soft rising whoosh of sand and three faint sparkles
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(1300, t + 1.4); f.frequency.exponentialRampToValueAtTime(500, t + 3);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.1);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + 3.2);
    [1568, 2093, 2637].forEach((hz, i) => {
      const at = t + 2.4 + i * 0.16, o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.value = hz;
      og.gain.setValueAtTime(0.0001, at); og.gain.exponentialRampToValueAtTime(0.025, at + 0.01); og.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      o.connect(og).connect(this.master); o.start(at); o.stop(at + 0.55);
    });
  }

  thump(t, v, f) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.6, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.12);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, v), t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
  }

  burst(t, dur, type, f, v, q, wobble) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    if (wobble) { const l = c.createOscillator(); l.frequency.value = wobble; const lg = c.createGain(); lg.gain.value = f * 0.3; l.connect(lg).connect(fl.frequency); l.start(t); l.stop(t + dur + 0.05); }
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, v), t + Math.min(0.03, dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(this.master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // a machine's horn: a soft two-note toot, never loud
  horn(pitch = 1, gain = 0.5) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300;
    const g = c.createGain(); g.gain.value = 0;
    lp.connect(g).connect(this.master);
    const v = 0.035 * (0.6 + gain);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.03);
    g.gain.setValueAtTime(v, t + 0.17); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    g.gain.setValueAtTime(0.0001, t + 0.28); g.gain.exponentialRampToValueAtTime(v, t + 0.31);
    g.gain.setValueAtTime(v, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
    for (const f of [392 * pitch, 494 * pitch]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      o.connect(lp); o.start(t); o.stop(t + 0.62);
    }
  }

  // a rubber duck being squeezed: a quiet squeak
  squeak() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1050, t); o.frequency.linearRampToValueAtTime(1450, t + 0.07); o.frequency.linearRampToValueAtTime(1150, t + 0.16);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.2);
  }

  // a small animal tapped (animals.js): one quiet, soft call. shape 0 a rising peep, 1 a two-note chirp, 2 a low
  // wobbly bleat or croak, 3 a soft quack, 4 a hawk's far-off "kee-ah"; pitch 1 is middle, small animals higher
  animal(pitch = 1, shape = 0) {
    if (!this.ready || this.muted) return;
    const c = this.ctx, t = c.currentTime, f = 620 * pitch, fr = (o, at, v) => o.frequency.setValueAtTime(v, at);
    const dur = [0.16, 0.2, 0.32, 0.15, 0.55][shape] || 0.16, peak = shape === 2 || shape === 3 ? 0.022 : 0.028;
    const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = shape === 3 ? 'sawtooth' : shape === 0 || shape === 4 ? 'sine' : 'triangle';
    lp.type = 'lowpass'; lp.frequency.value = shape === 3 ? f * 1.8 : Math.min(6000, f * 4); lp.Q.value = shape === 3 ? 4 : 0.7;
    if (shape === 0) { fr(o, t, f * 0.9); o.frequency.exponentialRampToValueAtTime(f * 1.3, t + 0.12); }
    else if (shape === 1) { fr(o, t, f * 1.2); fr(o, t + 0.09, f * 1.4); }
    else if (shape === 2 || shape === 3) {
      fr(o, t, f * 0.5); o.frequency.linearRampToValueAtTime(f * 0.42, t + dur);
      const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = shape === 2 ? 17 : 30; lg.gain.value = f * 0.03;
      lfo.connect(lg).connect(o.frequency); lfo.start(t); lfo.stop(t + dur + 0.05);
    } else { fr(o, t, f * 1.5); o.frequency.exponentialRampToValueAtTime(f * 0.95, t + dur); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.025);
    if (shape === 1) { g.gain.exponentialRampToValueAtTime(0.002, t + 0.08); g.gain.exponentialRampToValueAtTime(peak, t + 0.11); }
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }

  // ---------- walkie-talkie ----------
  // One line of machine radio chatter: a click and a soft squelch, a little burst of chipmunk babble (no real words:
  // buzzy vowels with pitch glides through two formant filters), squeezed into a narrow "radio" band with a touch of
  // fuzz and crackle, then a squelch tail and a click off. Every node is made for this one line and let go when it
  // ends (radioLive counts lines still sounding). It sits under the machines, through the same master and limiter.
  //   pitch: the speaker's voice (1 middle, small machines higher, big ones lower)
  //   syl: how many syllables (about eight a second)   tone: 'ask' rises at the end, 'tell' falls a little,
  //   'ok' is a short two-note "roger"   gain: 0..1 extra quietness
  //   returns how long the line lasts in seconds (0 when there is no sound to make)
  radioTalk({ pitch = 1, syl = 7, tone = 'tell', gain = 1 } = {}) {
    if (!this.ready || this.muted || this.volume <= 0.01) return 0;
    const c = this.ctx, R = Math.random, t0 = c.currentTime + 0.02;
    // the plan: syllables with their vowel, start and end pitch
    const VOW = [[800, 1250], [500, 1850], [330, 2250], [520, 950], [360, 820], [650, 1650]];
    const n = tone === 'ok' ? 2 : Math.max(3, syl | 0);
    const f0 = 300 * pitch * (0.94 + R() * 0.12);
    const plan = [];
    let t = t0 + 0.13;   // after the click and the squelch
    for (let k = 0; k < n; k++) {
      let d = tone === 'ok' ? (k ? 0.17 : 0.11) : 0.07 + R() * 0.055;
      if (tone !== 'ok' && k === n - 1) d += 0.05;
      let a = f0 * (0.9 + R() * 0.32), b = a * (0.86 + R() * 0.3);
      if (tone === 'ok') { a = f0 * (k ? 1.08 : 1.22); b = f0 * (k ? 0.8 : 1.16); }
      else if (k === n - 1) b = tone === 'ask' ? a * 1.45 : a * 0.84;
      plan.push({ t, d, v: VOW[(R() * VOW.length) | 0], a, b, cons: tone !== 'ok' && R() < 0.55 });
      t += d + 0.026 + R() * 0.03;
    }
    const tEnd = t + 0.13;
    // the radio: a narrow band and a soft fuzz
    if (!this.radioCurve) {
      const cv = new Float32Array(256);
      for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; cv[i] = Math.tanh(1.6 * x) / Math.tanh(1.6); }
      this.radioCurve = cv;
    }
    const out = c.createGain(); out.gain.value = 0.05 * gain;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 480; hp.Q.value = 0.7;
    const sh = c.createWaveShaper(); sh.curve = this.radioCurve;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 1.2;
    hp.connect(sh).connect(lp).connect(out).connect(this.master);
    // the voice: one buzzy oscillator with a little wobble, through two formants
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f0;
    const vib = c.createOscillator(); vib.frequency.value = 6.5 + R() * 3;
    const vg = c.createGain(); vg.gain.value = f0 * 0.035;
    vib.connect(vg).connect(o.frequency);
    const F1 = c.createBiquadFilter(); F1.type = 'bandpass'; F1.Q.value = 4;
    const F2 = c.createBiquadFilter(); F2.type = 'bandpass'; F2.Q.value = 6;
    const g2 = c.createGain(); g2.gain.value = 0.7;
    const env = c.createGain(); env.gain.value = 0;
    o.connect(F1).connect(env); o.connect(F2).connect(g2).connect(env);
    env.connect(hp);
    // the noise: the clicks, the squelch, consonants and the odd crackle, all on one envelope
    const ns = c.createBufferSource(); ns.buffer = this.noise; ns.loop = true;
    const nbp = c.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 2600; nbp.Q.value = 0.6;
    const ng = c.createGain(); ng.gain.value = 0;
    ns.connect(nbp).connect(ng).connect(hp);
    const V = 1, HISS = 0.035, SQ = 0.3;
    const e = env.gain, q = ng.gain;
    e.setValueAtTime(0, t0);
    q.setValueAtTime(0, t0); q.linearRampToValueAtTime(0.8, t0 + 0.003); q.linearRampToValueAtTime(0, t0 + 0.012);   // click on
    q.linearRampToValueAtTime(SQ, t0 + 0.035); q.linearRampToValueAtTime(HISS, t0 + 0.11);                          // squelch
    const S = 1.3 * (0.9 + R() * 0.2);   // chipmunk formants
    for (const s of plan) {
      o.frequency.setValueAtTime(s.a, s.t); o.frequency.linearRampToValueAtTime(s.b, s.t + s.d);
      F1.frequency.setValueAtTime(s.v[0] * S, s.t); F2.frequency.setValueAtTime(s.v[1] * S, s.t);
      e.setValueAtTime(0, s.t); e.linearRampToValueAtTime(V, s.t + 0.014);
      e.setValueAtTime(V, s.t + s.d - 0.028); e.linearRampToValueAtTime(0, s.t + s.d);
      if (s.cons) { q.setValueAtTime(HISS, s.t - 0.012); q.linearRampToValueAtTime(0.32, s.t - 0.005); q.linearRampToValueAtTime(HISS, s.t + 0.02); }
      const gap = s.t + s.d + 0.006;
      if (R() < 0.3) { q.setValueAtTime(0.5, gap); q.setValueAtTime(HISS, gap + 0.004); }   // a crackle
    }
    q.setValueAtTime(HISS, tEnd - 0.125); q.linearRampToValueAtTime(SQ * 0.7, tEnd - 0.11);                  // squelch tail
    q.linearRampToValueAtTime(0, tEnd - 0.02);
    q.linearRampToValueAtTime(0.6, tEnd - 0.017); q.linearRampToValueAtTime(0, tEnd - 0.008);               // click off
    for (const s of [o, vib, ns]) { s.start(t0); s.stop(tEnd); }
    this.radioLive = (this.radioLive || 0) + 1;
    o.onended = () => {
      this.radioLive--;
      for (const nd of [out, hp, sh, lp, o, vib, vg, F1, F2, g2, env, ns, nbp, ng]) { try { nd.disconnect(); } catch (err) { /* ignore */ } }
    };
    return tEnd - t0 + 0.02;
  }

  // soft rain: a hiss of fine drops over a low patter, 0..1
  setRain(v) {
    if (!this.ready) return;
    if (!this.rainG) {
      if (v <= 0) return;
      const c = this.ctx;
      const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const hp = c.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = 3200; hp.Q.value = 0.4;
      const low = c.createBufferSource(); low.buffer = this.brown; low.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      const lg = c.createGain(); lg.gain.value = 0.35;
      this.rainG = c.createGain(); this.rainG.gain.value = 0;
      src.connect(hp).connect(this.rainG);
      low.connect(lp).connect(lg).connect(this.rainG);
      this.rainG.connect(this.master);
      src.start(); low.start(0, Math.random());
      this.rainV = 0;
    }
    if (Math.abs(v - this.rainV) < 0.01) return;
    this.rainV = v;
    this.set(this.rainG.gain, v * 0.03, 0.3);
  }

  // the evening: everything fades to quiet
  fadeAll(target, tc = 1.5) { if (this.ready) this.set(this.master.gain, target, tc); }

  // ---------- the rest of the fleet ----------
  // A small, quiet diesel voice for one of the other machines: the same recorded-in-code six-cylinder loop as the
  // excavator, played at its own pitch, plus a soft hydraulic/load note, a travel rumble (track clank for crawlers)
  // and a gentle reverse beeper. Safe to make before the AudioContext exists: nothing is built until the sound is
  // unlocked, and every method is a no-op until then. Nodes only exist while the machine's engine runs, so sleeping
  // machines cost nothing. Levels sit well under the excavator's engine and everything goes through the limiter.
  //   kind: 'diesel' (wheeled), 'tracks' (crawler: clanks when moving), 'small' (light and buzzy), 'big' (deep)
  //   returns { setEngine(rpm0to1, running), start(), stop(), setWork(v), setMove(v), beepReverse(on), rev(), horn() }
  machineVoice({ pitch = 1, gain = 0.5, kind = 'diesel' } = {}) {
    const A = this;
    gain = Math.max(0, Math.min(1, gain));
    const lpBase = kind === 'big' ? 300 : kind === 'small' ? 560 : 400;
    const st = { n: null, want: false, rpm: 0, running: false, work: 0, move: 0, back: false, beepT: 0, clankT: 0, revT: -9, last: [-1, -1, -1, -1] };
    const now = () => A.ctx.currentTime;
    const set = (p, v, tc) => p.setTargetAtTime(v, now(), tc);
    const build = () => {
      if (!A.ready || st.n) return !!st.n;
      const c = A.ctx, t = c.currentTime;
      if (!A._voiceBufs) A._voiceBufs = A.makeEngineBuffers();
      const [bodyBuf, clatBuf] = A._voiceBufs;
      const out = c.createGain(); out.gain.value = 0;
      out.connect(A.master);
      const body = c.createBufferSource(); body.buffer = bodyBuf; body.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = lpBase; lp.Q.value = 0.5;
      body.connect(lp).connect(out);
      const clat = c.createBufferSource(); clat.buffer = clatBuf; clat.loop = true;
      const chp = c.createBiquadFilter(); chp.type = 'highpass'; chp.frequency.value = 1000;
      const cg = c.createGain(); cg.gain.value = 0.12;
      clat.connect(chp).connect(cg).connect(out);
      // hydraulic pump / load note
      const whine = c.createOscillator(); whine.type = 'sawtooth'; whine.frequency.value = 140 * pitch;
      const wbp = c.createBiquadFilter(); wbp.type = 'bandpass'; wbp.frequency.value = 560 * pitch; wbp.Q.value = 2.2;
      const wg = c.createGain(); wg.gain.value = 0;
      whine.connect(wbp).connect(wg).connect(A.master);
      // travel rumble: low brown noise
      const rum = c.createBufferSource(); rum.buffer = A.brown; rum.loop = true;
      const rlp = c.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = kind === 'tracks' ? 260 : 180;
      const rg = c.createGain(); rg.gain.value = 0;
      rum.connect(rlp).connect(rg).connect(A.master);
      const off = Math.random() * 2;
      body.start(t, off); clat.start(t, off); whine.start(t); rum.start(t, Math.random());
      // crank, catch and settle (a quick version of the big engine's start)
      for (const r of [body.playbackRate, clat.playbackRate]) {
        r.setValueAtTime(0.3 * pitch, t);
        r.linearRampToValueAtTime(0.4 * pitch, t + 0.5);
        r.linearRampToValueAtTime(1.25 * pitch, t + 0.85);
        r.linearRampToValueAtTime(0.85 * pitch, t + 1.6);
      }
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(gain * 0.12, t + 0.4);
      out.gain.linearRampToValueAtTime(gain * 0.42, t + 0.9);
      out.gain.linearRampToValueAtTime(gain * 0.26, t + 1.6);
      st.n = { out, body, clat, lp, whine, wbp, wg, rum, rg, settle: t + 1.7 };
      st.last.fill(-1);
      return true;
    };
    const api = {
      start() {
        st.want = true;
        if (!A.ready) return;
        build();
      },
      stop() {
        st.want = false;
        if (!A.ready || !st.n) return;
        const n = st.n, t = now();
        st.n = null;
        for (const r of [n.body.playbackRate, n.clat.playbackRate]) {
          r.cancelScheduledValues(t); r.setValueAtTime(r.value, t);
          r.linearRampToValueAtTime(0.5 * pitch, t + 0.6); r.linearRampToValueAtTime(0.18 * pitch, t + 1.4);
        }
        for (const g of [n.out.gain, n.wg.gain, n.rg.gain]) { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + 1.4); }
        for (const s of [n.body, n.clat, n.whine, n.rum]) { try { s.stop(t + 1.6); } catch (e) { /* already stopped */ } }
        setTimeout(() => { try { n.out.disconnect(); n.wg.disconnect(); n.rg.disconnect(); } catch (e) { /* ignore */ } }, 1900);
      },
      setEngine(rpm, running) {
        st.rpm = rpm; st.running = running;
        if (!A.ready) return;
        if (running && !st.n && st.want) build();
        if (!running && st.n) { api.stop(); return; }
        const n = st.n; if (!n) return;
        const t = now();
        if (t < n.settle) return;
        const bump = Math.max(0, 1 - (t - st.revT) / 1.2);
        const r = Math.min(1.2, rpm + Math.sin(bump * Math.PI) * 0.6);
        const rate = (0.85 + r * 0.8) * pitch;
        const g = gain * (0.24 + 0.16 * r + 0.08 * st.work);
        const L = st.last;
        if (Math.abs(rate - L[0]) > 0.01) { L[0] = rate; set(n.body.playbackRate, rate, 0.35); set(n.clat.playbackRate, rate, 0.35); set(n.whine.frequency, 140 * rate, 0.3); }
        if (Math.abs(g - L[1]) > 0.004) { L[1] = g; set(n.out.gain, g, 0.25); }
        const f = lpBase + r * 500 + st.work * 300;
        if (Math.abs(f - L[2]) > 8) { L[2] = f; set(n.lp.frequency, f, 0.25); }
      },
      setWork(v) {
        v = Math.max(0, Math.min(1, v || 0));
        st.work = v;
        const n = st.n; if (!A.ready || !n) return;
        if (Math.abs(v - st.last[3]) < 0.02) return;
        st.last[3] = v;
        set(n.wg.gain, v * 0.022 * gain * 2, 0.15);
        set(n.wbp.frequency, (520 + v * 520) * pitch, 0.2);
      },
      setMove(v) {
        v = Math.max(0, Math.min(1, v || 0));
        const n = st.n; if (!A.ready || !n) { st.move = v; return; }
        if (Math.abs(v - st.move) > 0.02) { st.move = v; set(n.rg.gain, v * 0.09 * gain * 2, 0.2); }
        const t = now();
        if (kind === 'tracks' && v > 0.05 && t > st.clankT) {
          st.clankT = t + 0.16 / v;
          A.metal(t, 0.012 * v * gain * 2, 0.9 + Math.random() * 0.25, 0.06);
        }
        if (st.back && t > st.beepT) { st.beepT = t + 1.0; A.beep(t, 0.017 * gain * 2); }
      },
      beepReverse(on) {
        st.back = !!on;
        if (!on || !A.ready || !st.n) return;
        const t = now();
        if (t > st.beepT) { st.beepT = t + 1.0; A.beep(t, 0.017 * gain * 2); }
      },
      rev() { if (A.ready) st.revT = now(); },
      // a soft two-note toot, never loud
      horn() { A.horn(pitch, gain); },
    };
    return api;
  }

  // The tower crane's voice: no diesel at all, it is electric. A soft motor whine that rises with the swing and the
  // trolley, the winch going click-click-click as the cable runs, a clink when the hook takes hold and a soft thump
  // when a load is set down. Like machineVoice, safe before the AudioContext exists, and its continuous nodes only
  // exist while it is switched on.
  //   returns { start(), stop(), setMotion(whine0to1, winch0to1), clink(), thump(heavy), horn() }
  craneVoice() {
    const A = this;
    const st = { n: null, want: false, tickT: 0, last: -1 };
    const now = () => A.ctx.currentTime;
    const set = (p, v, tc) => p.setTargetAtTime(v, now(), tc);
    const build = () => {
      if (!A.ready || st.n) return !!st.n;
      const c = A.ctx, t = c.currentTime;
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 150;
      const o2 = c.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 302;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 560; bp.Q.value = 3;
      const g = c.createGain(); g.gain.value = 0;
      const g2 = c.createGain(); g2.gain.value = 0.5;
      o.connect(bp); o2.connect(g2).connect(bp);
      bp.connect(g).connect(A.master);
      o.start(t); o2.start(t);
      st.n = { o, o2, bp, g };
      st.last = -1;
      return true;
    };
    const api = {
      start() { st.want = true; if (A.ready) build(); },
      stop() {
        st.want = false;
        const n = st.n;
        if (!A.ready || !n) return;
        st.n = null;
        const t = now();
        n.g.gain.cancelScheduledValues(t); n.g.gain.setValueAtTime(n.g.gain.value, t); n.g.gain.linearRampToValueAtTime(0, t + 0.6);
        for (const s of [n.o, n.o2]) { try { s.stop(t + 0.7); } catch (e) { /* already stopped */ } }
        setTimeout(() => { try { n.g.disconnect(); } catch (e) { /* ignore */ } }, 1000);
      },
      setMotion(whine, winch) {
        whine = Math.max(0, Math.min(1, whine || 0)); winch = Math.max(0, Math.min(1, winch || 0));
        if (!A.ready) return;
        if (!st.n) { if (st.want && (whine > 0.01 || winch > 0.01)) build(); else return; }
        const n = st.n; if (!n) return;
        const m = Math.max(whine, winch * 0.7);
        if (Math.abs(m - st.last) > 0.01) {
          st.last = m;
          set(n.g.gain, m * 0.016, 0.15);
          set(n.o.frequency, 150 + m * 120, 0.25); set(n.o2.frequency, 302 + m * 240, 0.25);
          set(n.bp.frequency, 560 + m * 500, 0.25);
        }
        // the winch drum: a little ratchet click for every turn's worth of cable
        const t = now();
        if (winch > 0.04 && t > st.tickT) {
          st.tickT = t + 0.13 / winch;
          A.metal(t, 0.006 + 0.006 * winch, 2.1 + Math.random() * 0.2, 0.05);
        }
      },
      // the hook taking hold: a bright little clink
      clink() {
        if (!A.ready) return;
        const t = now();
        A.metal(t, 0.03, 2.6, 0.32);
        A.metal(t + 0.07, 0.014, 3.1, 0.22);
      },
      // a load set down on the sand
      thump(heavy) {
        if (!A.ready) return;
        const t = now();
        A.thump(t, heavy ? 0.2 : 0.1, heavy ? 62 : 95);
        A.burst(t, 0.22, 'lowpass', 500, heavy ? 0.06 : 0.035, 0.7, 0);
      },
      horn() { A.horn(1.25, 0.35); },
    };
    return api;
  }
}
