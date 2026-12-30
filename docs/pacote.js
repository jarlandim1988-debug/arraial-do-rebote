// O que viaja pela internet no jogo online: estado da arena (servidor → aparelho) e comandos (aparelho → servidor).
// Também gira a arena, para cada pessoa ver o próprio lado embaixo. Vale no navegador e no Node.
const Pacote = (() => {
  const R = typeof Regras !== 'undefined' ? Regras : require('./regras.js');
  const VERSAO = 1;                        // muda quando a página antiga deixa de conversar com o servidor novo
  const TIQUES = 60;                       // passos do jogo por segundo
  const FASES = ['calma', 'avisa', 'sopra'], TIPOS = ['laranja', 'espiga'];
  const CABECA = 14, JOGADOR = 9, LANCE = 4, BOLA = 14, ENTRADA = 9, SEM = -32768;
  const lim = (v, a, b) => Math.max(a, Math.min(b, v));
  const i16 = v => lim(Math.round(v), -32767, 32767), u8 = v => lim(Math.round(v), 0, 255);
  const ver = b => (ArrayBuffer.isView(b) ? new DataView(b.buffer, b.byteOffset, b.byteLength) : new DataView(b));
  const alvoSeguro = a => (a === null || a === undefined || !Number.isFinite(a) ? null : lim(a, -8, 8));

  function codificarEstado(g, tique, rodada) {
    const b = new ArrayBuffer(CABECA + 4 * JOGADOR + g.lances.length * LANCE + g.bolas.length * BOLA), v = new DataView(b), w = g.vento;
    v.setUint8(0, 1); v.setUint8(1, rodada); v.setInt32(2, tique); v.setUint16(6, g.proximoId & 65535);
    v.setUint8(8, FASES.indexOf(w.fase) | (g.acabou ? 4 : 0) | (g.lances.length << 4)); v.setUint8(9, g.bolas.length);
    v.setInt8(10, Math.round(w.x * 10)); v.setInt8(11, Math.round(w.z * 10)); v.setInt8(12, Math.round(w.dx * 127)); v.setInt8(13, Math.round(w.dz * 127));
    let o = CABECA;
    for (const p of g.jogadores) {
      const e = p.entrada, alvo = alvoSeguro(e.alvo);
      v.setInt16(o, i16(p.u * 5000)); v.setInt16(o + 2, i16(p.v * 1000)); v.setUint8(o + 4, p.chuteT < 0 ? 255 : u8(Math.min(250, p.chuteT * 500)));
      v.setUint8(o + 5, (Math.sign(e.dir) + 1) | (e.chute ? 4 : 0) | (p.fora ? 8 : 0) | (p.humano ? 16 : 0) | (p.lugar << 5));
      v.setUint8(o + 6, p.vidas); v.setInt16(o + 7, alvo === null ? SEM : i16(alvo * 4000)); o += JOGADOR;
    }
    for (const l of g.lances) { v.setUint8(o, l.canto | (TIPOS.indexOf(l.tipo) << 2)); v.setUint8(o + 1, u8(l.t * 400)); v.setInt16(o + 2, i16(Math.atan2(l.dz, l.dx) * 10000)); o += LANCE; }
    for (const q of g.bolas) {
      v.setUint16(o, q.id & 65535); v.setUint8(o + 2, TIPOS.indexOf(q.tipo) | ((q.autor + 1) << 1)); v.setUint8(o + 3, u8(q.brasa * 50)); v.setUint8(o + 4, u8(Math.min(12, q.sozinha) * 20)); v.setUint8(o + 5, 0);
      v.setInt16(o + 6, i16(q.x * 2000)); v.setInt16(o + 8, i16(q.z * 2000)); v.setInt16(o + 10, i16(q.vx * 1000)); v.setInt16(o + 12, i16(q.vz * 1000)); o += BOLA;
    }
    return b;
  }

  function lerEstado(b) {
    const v = ver(b); if (v.byteLength < CABECA + 4 * JOGADOR || v.getUint8(0) !== 1) return null;
    const m = v.getUint8(8), nl = m >> 4, nb = v.getUint8(9);
    if (v.byteLength !== CABECA + 4 * JOGADOR + nl * LANCE + nb * BOLA || (m & 3) > 2) return null;
    const e = {
      rodada: v.getUint8(1), tique: v.getInt32(2), proximoId: v.getUint16(6), acabou: !!(m & 4), jogadores: [], lances: [], bolas: [],
      vento: { x: v.getInt8(10) / 10, z: v.getInt8(11) / 10, dx: v.getInt8(12) / 127, dz: v.getInt8(13) / 127, fase: FASES[m & 3] },
    };
    let o = CABECA;
    for (let i = 0; i < 4; i++, o += JOGADOR) {
      const c = v.getUint8(o + 4), f = v.getUint8(o + 5), a = v.getInt16(o + 7);
      e.jogadores.push({ lado: i, u: v.getInt16(o) / 5000, v: v.getInt16(o + 2) / 1000, chuteT: c === 255 ? -1 : c / 500, vidas: v.getUint8(o + 6), fora: !!(f & 8), humano: !!(f & 16), lugar: f >> 5,
        entrada: { dir: lim((f & 3) - 1, -1, 1), chute: !!(f & 4), alvo: a === SEM ? null : a / 4000 } });
    }
    for (let i = 0; i < nl; i++, o += LANCE) { const c = v.getUint8(o), a = v.getInt16(o + 2) / 10000; e.lances.push({ canto: c & 3, tipo: TIPOS[(c >> 2) & 1], t: v.getUint8(o + 1) / 400, dx: Math.cos(a), dz: Math.sin(a) }); }
    for (let i = 0; i < nb; i++, o += BOLA) {
      const c = v.getUint8(o + 2);
      e.bolas.push({ id: v.getUint16(o), tipo: TIPOS[c & 1], autor: ((c >> 1) & 7) - 1, brasa: v.getUint8(o + 3) / 50, sozinha: v.getUint8(o + 4) / 20,
        x: v.getInt16(o + 6) / 2000, z: v.getInt16(o + 8) / 2000, vx: v.getInt16(o + 10) / 1000, vz: v.getInt16(o + 12) / 1000 });
    }
    return e;
  }

  function codificarEntrada({ tique, rodada, dir, alvo, chute }) {
    const b = new ArrayBuffer(ENTRADA), v = new DataView(b), a = alvoSeguro(alvo);
    v.setUint8(0, 2); v.setUint8(1, rodada); v.setInt32(2, tique); v.setUint8(6, (Math.sign(dir) + 1) | (chute ? 4 : 0)); v.setInt16(7, a === null ? SEM : i16(a * 4000));
    return b;
  }
  function lerEntrada(b) {
    const v = ver(b); if (v.byteLength !== ENTRADA || v.getUint8(0) !== 2) return null;
    const f = v.getUint8(6), a = v.getInt16(7);
    return { tique: v.getInt32(2), rodada: v.getUint8(1), dir: lim((f & 3) - 1, -1, 1), alvo: a === SEM ? null : alvoSeguro(a / 4000), chute: !!(f & 4) };
  }

  // Um jogo em modo previsão a partir de um estado recebido.
  function montar(e, { arena, nivel }) {
    const g = R.criar({ arena, nivel, humanos: e.jogadores.map(p => p.humano), previsao: true });
    g.t = Math.max(0, e.tique) / TIQUES; g.proximoId = e.proximoId; g.acabou = e.acabou;
    Object.assign(g.vento, e.vento);
    e.jogadores.forEach((p, i) => { const q = g.jogadores[i]; Object.assign(q, p, { entrada: { ...p.entrada } }); q.avanco = R.avancoDe(p.chuteT); });
    g.lances = e.lances.map(l => ({ ...l }));
    g.bolas = e.bolas.map(b => ({ idade: 0, toques: 0, fim: false, ...b }));
    return g;
  }

  // ---- giro: o lado pedido vira o lado 0 (embaixo) ----
  const GIRO = [(x, z) => [x, z], (x, z) => [-z, x], (x, z) => [-x, -z], (x, z) => [z, -x]];
  const SINAL = [0, 1, 2, 3].map(s => [0, 1, 2, 3].map(l => { const [a, b] = GIRO[s](...R.T[l]), t = R.T[(l - s + 4) % 4]; return Math.round(a * t[0] + b * t[1]); }));
  const girarLista = (lista, lado) => lista.map((_, i) => lista[(i + lado) % 4]);
  const comSinal = (v, s) => (v === null ? null : v * s || 0);   // sem -0
  const girarEntrada = (e, s) => ({ ...e, dir: comSinal(e.dir, s), alvo: comSinal(e.alvo, s) });
  const paraSala = (e, lado) => girarEntrada(e, SINAL[lado][lado]);

  function girar(e, lado) {
    if (!lado) return e;
    const f = GIRO[lado], de = n => (n - lado + 4) % 4, w = e.vento, [x, z] = f(w.x, w.z), [dx, dz] = f(w.dx, w.dz);
    return {
      ...e, vento: { ...w, x, z, dx, dz },
      jogadores: girarLista(e.jogadores, lado).map((p, i) => { const s = SINAL[lado][p.lado]; return { ...p, lado: i, u: p.u * s, v: p.v * s, entrada: girarEntrada(p.entrada, s) }; }),
      lances: e.lances.map(l => { const [a, b] = f(l.dx, l.dz); return { ...l, canto: de(l.canto), dx: a, dz: b }; }),
      bolas: e.bolas.map(b => { const [a, c] = f(b.x, b.z), [d, h] = f(b.vx, b.vz); return { ...b, x: a, z: c, vx: d, vz: h, autor: b.autor < 0 ? -1 : de(b.autor) }; }),
    };
  }
  function girarEvento(e, lado) {
    const r = { ...e }; if (!lado) return r;
    if (e.x !== undefined) [r.x, r.z] = GIRO[lado](e.x, e.z);
    for (const k of ['lado', 'canto']) if (e[k] !== undefined) r[k] = (e[k] - lado + 4) % 4;
    if (e.autor !== undefined && e.autor >= 0) r.autor = (e.autor - lado + 4) % 4;
    for (const k of ['vitorias', 'defesas', 'lugares']) if (e[k]) r[k] = girarLista(e[k], lado);
    return r;
  }

  return { VERSAO, TIQUES, codificarEstado, lerEstado, codificarEntrada, lerEntrada, montar, girar, girarLista, girarEvento, paraSala };
})();
if (typeof module !== 'undefined') module.exports = Pacote;
