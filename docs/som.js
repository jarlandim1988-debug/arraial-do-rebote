// Som do Arraial do Rebote: tudo sintetizado na hora com Web Audio.
// A música é uma composição própria em ritmo de baião: zabumba, triângulo, baixo e sanfona.
const Som = (() => {
  let ctx = null, mestre, musica, efeitos, chiado, ligado = true, tocando = false, relogio = 0, passo = 0, proxima = 0, bpm = 106, abafado = false;

  const TOM = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const midi = n => { const m = n.match(/^([A-G])(#?)(\d)$/); return TOM[m[1]] + (m[2] ? 1 : 0) + (+m[3] + 1) * 12; };
  const hz = m => 440 * 2 ** ((m - 69) / 12);

  // Cada compasso tem 16 passos. "F#4:3" = nota e duração; "-:2" = pausa.
  const MELODIA = `
    F#4:3 A4:3 B4:2 A4:3 F#4:3 E4:2 | F#4:3 D4:3 E4:2 F#4:6 -:2
    E4:3 G4:3 A4:2 G4:3 E4:3 C4:2 | D4:3 E4:3 F#4:2 A4:6 -:2
    B4:3 D5:3 B4:2 A4:3 G4:3 A4:2 | B4:2 A4:2 F#4:4 D4:3 F#4:3 A4:2
    C5:3 B4:3 A4:2 G4:3 E4:3 F#4:2 | D4:4 D4:2 A3:2 D4:6 -:2
    D5:2 D5:1 B4:3 G4:2 A4:2 B4:1 A4:3 G4:2 | A4:2 A4:1 F#4:3 D4:2 E4:2 F#4:1 E4:3 D4:2
    D5:2 D5:1 E5:3 D5:2 B4:2 A4:1 B4:3 D5:2 | C5:3 C5:3 B4:2 A4:6 -:2
    B4:3 G4:3 B4:2 D5:3 B4:3 G4:2 | A4:3 F#4:3 A4:2 B4:3 A4:3 F#4:2
    G4:2 G4:1 E4:3 G4:2 A4:2 G4:1 E4:3 C4:2 | D4:3 F#4:3 A4:2 D5:5 -:3`;
  const ACORDES = 'D D C D G D A D G D G C G D C D'.split(' ');
  const NOTAS = { D: [50, 54, 57], C: [48, 52, 55], G: [47, 50, 55], A: [48, 52, 57] };
  const RAIZ = { D: 38, C: 36, G: 43, A: 45 };
  const partitura = [];
  MELODIA.trim().split(/[|\n]/).filter(c => c.trim()).forEach((c, i) => {
    let p = i * 16;
    for (const t of c.trim().split(/\s+/)) { const [n, d] = t.split(':'); if (n !== '-') partitura[p] = [midi(n), +d]; p += +d; }
  });
  const TOTAL = ACORDES.length * 16;

  // Quem chega por um link ainda não tocou na página, e aí o navegador não deixa sair som: espera o primeiro toque e começa ali.
  let querMusica = false, esperando = false;
  function liberado() {
    const u = navigator.userActivation; if (ctx || !u || u.hasBeenActive) return true;
    if (!esperando) {
      esperando = true; const gestos = ['pointerup', 'click', 'keydown'];
      const vai = () => { if (!u.hasBeenActive) return; for (const t of gestos) removeEventListener(t, vai, true); esperando = false; acordar(); if (querMusica) tocarMusica(); };
      for (const t of gestos) addEventListener(t, vai, true);
    }
    return false;
  }
  function acordar() {
    if (!liberado()) return;
    if (!ctx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      ctx = new A();
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5;
      mestre = ctx.createGain(); mestre.gain.value = ligado ? 0.9 : 0; mestre.connect(comp);
      // Teto macio: por mais efeitos que toquem juntos, a saída nunca passa de 1.
      const meio = ctx.createGain(), teto = ctx.createWaveShaper(); meio.gain.value = 0.5; teto.oversample = '2x';
      teto.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 2)); comp.connect(meio); meio.connect(teto); teto.connect(ctx.destination);
      musica = ctx.createGain(); musica.gain.value = abafado ? 0.12 : 0.5; musica.connect(mestre);
      efeitos = ctx.createGain(); efeitos.gain.value = 0.8; efeitos.connect(mestre);
      chiado = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = chiado.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  // ---------- instrumentos ----------
  function envelope(saida, t, pico, ataque, dura) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, pico), t + ataque); g.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    g.connect(saida); return g;
  }
  function tom(saida, t, tipo, f0, f1, dura, pico, ataque = 0.004) {
    const o = ctx.createOscillator(); o.type = tipo; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dura);
    o.connect(envelope(saida, t, pico, ataque, dura)); o.start(t); o.stop(t + dura + 0.05);
  }
  function ruido(saida, t, tipo, freq, q, dura, pico, desce) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = chiado; s.loop = true;
    f.type = tipo; f.frequency.setValueAtTime(freq, t); if (desce) f.frequency.exponentialRampToValueAtTime(desce, t + dura); f.Q.value = q;
    s.connect(f); f.connect(envelope(saida, t, pico, 0.004, dura)); s.start(t, Math.random() * 0.5); s.stop(t + dura + 0.05);
  }
  function sanfona(t, m, dura, pico, brilho = 2100) {
    const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'lowpass'; f.frequency.value = brilho; f.Q.value = 0.8;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pico, t + 0.025); g.gain.setValueAtTime(pico * 0.85, t + dura * 0.75); g.gain.linearRampToValueAtTime(0, t + dura);
    f.connect(g); g.connect(musica);
    for (const [d, tipo, v] of [[-7, 'sawtooth', 0.5], [7, 'sawtooth', 0.5], [0, 'square', 0.22]]) {
      const o = ctx.createOscillator(), a = ctx.createGain(); o.type = tipo; o.frequency.value = hz(m); o.detune.value = d; a.gain.value = v;
      o.connect(a); a.connect(f); o.start(t); o.stop(t + dura + 0.03);
    }
  }
  const zabumba = (s, t, v) => { tom(s, t, 'sine', 118, 46, 0.32, v); ruido(s, t, 'lowpass', 900, 0.7, 0.035, v * 0.5); };
  const bacalhau = (t, v) => ruido(musica, t, 'bandpass', 2600, 1.2, 0.05, v);
  const triangulo = (t, aberto, v) => { for (const f of [5230, 7890]) tom(musica, t, 'square', f, f, aberto ? 0.2 : 0.035, v * (f > 6000 ? 0.5 : 1), 0.001); };

  function tocarPasso(p, t, dur) {
    const comp = Math.floor(p / 16), s = p % 16, meio = s % 8, ac = ACORDES[comp];
    if (meio === 0) zabumba(musica, t, 0.95); if (meio === 3) zabumba(musica, t, 0.7);
    if (comp % 4 === 3 && s === 14) zabumba(musica, t, 0.6);
    if (meio === 6 || s === 5) bacalhau(t, 0.3);
    triangulo(t, s % 4 === 2, s % 4 === 2 ? 0.045 : 0.022);
    if (meio === 0 || meio === 3) tom(musica, t, 'triangle', hz(RAIZ[ac] + (s >= 8 && meio === 3 ? 7 : 0)), hz(RAIZ[ac] + (s >= 8 && meio === 3 ? 7 : 0)), dur * (meio ? 3.5 : 2.6), 0.42, 0.008);
    if (s % 4 === 2) for (const n of NOTAS[ac]) sanfona(t, n + 12, dur * 1.15, 0.035, 1500);
    const n = partitura[p];
    if (n) sanfona(t, n[0] + 12, n[1] * dur * 0.92, 0.1, 2900);
  }
  function agendar() {
    if (!ctx || ctx.state !== 'running') return;
    const dur = 60 / bpm / 4;
    if (proxima < ctx.currentTime) proxima = ctx.currentTime + 0.05;
    while (proxima < ctx.currentTime + 0.3) { tocarPasso(passo, proxima, dur); passo = (passo + 1) % TOTAL; proxima += dur; }
  }
  function tocarMusica(novoBpm, doInicio) {
    querMusica = true; acordar(); if (novoBpm) bpm = novoBpm; if (doInicio) passo = 0;
    if (tocando || !ctx) return;
    tocando = true; proxima = 0; relogio = setInterval(agendar, 80);
  }
  function pararMusica() { querMusica = tocando = false; clearInterval(relogio); }
  function abafar(sim) { abafado = sim; if (ctx) musica.gain.setTargetAtTime(sim ? 0.12 : 0.5, ctx.currentTime, 0.12); }
  function ligar(sim) { ligado = sim; if (ctx) mestre.gain.setTargetAtTime(sim ? 0.9 : 0, ctx.currentTime, 0.03); }

  // ---------- efeitos ----------
  const vez = {};
  function pode(nome, ms) { const a = performance.now(); if (a - (vez[nome] || 0) < ms) return false; vez[nome] = a; return true; }
  const FX = {
    rebate: t => { tom(efeitos, t, 'triangle', 340, 210, 0.11, 0.5); ruido(efeitos, t, 'bandpass', 1500, 1, 0.05, 0.25); },
    chute: t => { tom(efeitos, t, 'square', 200, 70, 0.16, 0.3); tom(efeitos, t, 'triangle', 620, 240, 0.14, 0.55); ruido(efeitos, t, 'highpass', 1800, 0.7, 0.12, 0.4); },
    avanco: t => ruido(efeitos, t, 'bandpass', 700, 0.8, 0.14, 0.42, 1900),
    tambor: t => { tom(efeitos, t, 'sine', 150, 62, 0.26, 0.6); ruido(efeitos, t, 'lowpass', 1200, 0.7, 0.03, 0.3); },
    mira: t => { for (let i = 0; i < 4; i++) tom(efeitos, t + i * 0.12, 'sine', 92 + i * 8, 60, 0.1, 0.16 + i * 0.05); },
    lance: t => { zabumba(efeitos, t, 0.85); ruido(efeitos, t, 'bandpass', 900, 0.7, 0.16, 0.45, 260); },
    gol: t => { ruido(efeitos, t, 'lowpass', 2600, 0.8, 0.28, 0.6, 300); tom(efeitos, t, 'sawtooth', 300, 92, 0.34, 0.24); tom(efeitos, t + 0.02, 'square', 224, 70, 0.36, 0.13); },
    brasa: t => { FX.gol(t); ruido(efeitos, t, 'bandpass', 500, 0.5, 0.6, 0.6, 120); },
    fogo: t => ruido(efeitos, t, 'bandpass', 420, 0.6, 0.42, 0.95, 1500),
    feno: t => ruido(efeitos, t, 'bandpass', 1900, 0.8, 0.1, 0.6),
    choque: t => tom(efeitos, t, 'triangle', 720, 500, 0.06, 0.3),
    espiga: t => [74, 78, 81, 86].forEach((m, i) => tom(efeitos, t + i * 0.065, 'triangle', hz(m), hz(m), 0.2, 0.42)),
    vento: t => { ruido(efeitos, t, 'bandpass', 420, 0.9, 1.6, 1.3, 1000); ruido(efeitos, t + 0.25, 'bandpass', 900, 1.6, 1.3, 0.8, 500); },
    fora: t => { [62, 58, 54, 47].forEach((m, i) => tom(efeitos, t + i * 0.13, 'sawtooth', hz(m), hz(m) * 0.97, 0.18, 0.2)); for (let i = 0; i < 5; i++) ruido(efeitos, t + 0.35 + i * 0.07, 'lowpass', 700, 0.7, 0.14, 0.6); },
    fim: t => { [62, 66, 69, 74, 69, 74, 78].forEach((m, i) => { const q = t + [0, 0.12, 0.24, 0.36, 0.54, 0.66, 0.78][i]; tom(efeitos, q, 'sawtooth', hz(m), hz(m), i === 6 ? 0.8 : 0.16, 0.16); tom(efeitos, q, 'triangle', hz(m + 12), hz(m + 12), i === 6 ? 0.8 : 0.16, 0.26); }); FX.plateia(t); },
    plateia: t => { ruido(efeitos, t, 'bandpass', 900, 0.5, 1.5, 0.3, 1300); ruido(efeitos, t + 0.05, 'bandpass', 1700, 0.7, 1.2, 0.18); },
    conta: t => tom(efeitos, t, 'triangle', 587, 587, 0.16, 0.5),
    ja: t => { for (const m of [74, 78, 81]) tom(efeitos, t, 'triangle', hz(m), hz(m), 0.42, 0.26); zabumba(efeitos, t, 0.6); },
    botao: t => tom(efeitos, t, 'triangle', 660, 880, 0.07, 0.25),
  };
  const PAUSA = { rebate: 45, tambor: 60, feno: 60, choque: 60, fogo: 80, gol: 60, mira: 60 };
  function fx(nome) { if (ctx && ligado && ctx.state === 'running' && pode(nome, PAUSA[nome] || 0)) FX[nome](ctx.currentTime + 0.005); }

  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {}); });

  return { acordar, tocarMusica, pararMusica, abafar, ligar, fx, set andamento(v) { bpm = v; }, get estado() { return { ctx: ctx && ctx.state, tocando, passo, bpm, abafado }; }, TOTAL, partitura };
})();
