// O que viaja entre o servidor e cada aparelho: pequeno, fiel e visto do lado certo.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../docs/regras.js'), P = require('../docs/pacote.js');
const perto = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} ${a} ≠ ${b}`);

function jogoVivo(arena, segundos, semente = 3) {
  const g = R.criar({ arena, humanos: [false, true, false, true], nivel: 1, semente });
  for (let i = 0; i < segundos * 120; i++) { R.passo(g, 1 / 120); g.eventos.length = 0; }
  return g;
}
const ida = (g, tique = 900, rodada = 2) => P.lerEstado(P.codificarEstado(g, tique, rodada));

for (const arena of ['terreiro', 'fogueira', 'ventania']) test(`estado vai e volta igual: ${arena}`, () => {
  for (const s of [3, 11, 24, 40]) {
    const g = jogoVivo(arena, s), e = ida(g);
    assert.equal(e.tique, 900); assert.equal(e.rodada, 2); assert.equal(e.proximoId, g.proximoId);
    assert.equal(e.bolas.length, g.bolas.length); assert.equal(e.lances.length, g.lances.length);
    g.jogadores.forEach((p, i) => {
      const q = e.jogadores[i];
      perto(q.u, p.u, 0.001, 'u'); perto(q.v, p.v, 0.002, 'v'); perto(q.chuteT, p.chuteT, 0.003, 'chuteT');
      assert.equal(q.vidas, p.vidas); assert.equal(q.fora, p.fora); assert.equal(q.humano, p.humano); assert.equal(q.lado, i);
      if (p.entrada.alvo === null) assert.equal(q.entrada.alvo, null); else perto(q.entrada.alvo, Math.max(-8, Math.min(8, p.entrada.alvo)), 0.001, 'alvo');
    });
    g.bolas.forEach((b, i) => {
      const q = e.bolas[i];
      assert.equal(q.id, b.id); assert.equal(q.tipo, b.tipo); assert.equal(q.autor, b.autor);
      for (const k of ['x', 'z']) perto(q[k], b[k], 0.001, k);
      for (const k of ['vx', 'vz']) perto(q[k], b[k], 0.002, k);
      perto(q.brasa, b.brasa, 0.02, 'brasa'); perto(q.sozinha, Math.min(12, b.sozinha), 0.06, 'sozinha');
    });
    g.lances.forEach((l, i) => { const q = e.lances[i]; assert.equal(q.canto, l.canto); assert.equal(q.tipo, l.tipo); perto(q.t, l.t, 0.003, 't'); perto(q.dx, l.dx, 0.001, 'dx'); perto(q.dz, l.dz, 0.001, 'dz'); });
    assert.equal(e.vento.fase, g.vento.fase); perto(e.vento.x, g.vento.x, 0.1, 'vento'); perto(e.vento.z, g.vento.z, 0.1, 'vento');
  }
});

test('estado cabe em 140 bytes mesmo com a arena cheia', () => {
  const g = R.criar({ arena: 'ventania' });
  for (let i = 0; i < 6; i++) R.novaBola(g, { x: i - 3, z: i, vx: 25, vz: -25 });
  g.lances.push({ canto: 3, t: 0.5, dx: 1, dz: 0, tipo: 'espiga' });
  assert.ok(P.codificarEstado(g, 70000, 5).byteLength <= 140, String(P.codificarEstado(g, 70000, 5).byteLength));
});

test('tique negativo (contagem) e rodada longa também viajam', () => {
  const g = R.criar({}); assert.equal(ida(g, -168, 1).tique, -168); assert.equal(ida(g, 90000, 1).tique, 90000);
});

test('pacote estranho não derruba nada', () => {
  assert.equal(P.lerEstado(new ArrayBuffer(3)), null); assert.equal(P.lerEntrada(new ArrayBuffer(2)), null);
  const bom = new Uint8Array(P.codificarEstado(jogoVivo('terreiro', 20), 5, 1)); assert.equal(P.lerEstado(bom.slice(0, bom.length - 4).buffer), null);
  for (let i = 0; i < 400; i++) { const b = new Uint8Array(1 + (i % 60)); for (let j = 0; j < b.length; j++) b[j] = (i * 31 + j * 17) % 256; P.lerEstado(b.buffer); P.lerEntrada(b.buffer); }
});

test('entrada vai e volta; valores malucos viram limites seguros', () => {
  const v = e => P.lerEntrada(P.codificarEntrada(e));
  assert.deepEqual(v({ tique: 512, rodada: 3, dir: -1, alvo: null, chute: true }), { tique: 512, rodada: 3, dir: -1, alvo: null, chute: true });
  const a = v({ tique: -20, rodada: 1, dir: 0, alvo: 2.5, chute: false }); perto(a.alvo, 2.5, 0.001); assert.equal(a.tique, -20); assert.equal(a.chute, false);
  assert.equal(v({ tique: 1, rodada: 1, dir: 0, alvo: 900, chute: false }).alvo, 8);
  assert.equal(v({ tique: 1, rodada: 1, dir: 7, alvo: null, chute: false }).dir, 1);
  assert.equal(v({ tique: 1, rodada: 1, dir: 0, alvo: NaN, chute: false }).alvo, null);
});

test('entrada chega como Buffer do Node, mesmo no meio de um bloco maior', () => {
  const b = Buffer.concat([Buffer.from([9, 9, 9]), Buffer.from(P.codificarEntrada({ tique: 77, rodada: 1, dir: 1, alvo: null, chute: false }))]).subarray(3);
  assert.equal(P.lerEntrada(b).tique, 77);
});

// ---- giro ----
for (const lado of [1, 2, 3]) {
  test(`visto do lado ${lado}, esse lado vira o de baixo e quatro giros voltam ao começo`, () => {
    const e = ida(jogoVivo('fogueira', 22)), v = P.girar(e, lado);
    assert.equal(v.jogadores[0].vidas, e.jogadores[lado].vidas); assert.equal(v.jogadores[0].humano, e.jogadores[lado].humano);
    v.jogadores.forEach((p, i) => assert.equal(p.lado, i));
    const volta = P.girar(v, 4 - lado);
    volta.bolas.forEach((b, i) => { for (const k of ['x', 'z', 'vx', 'vz']) perto(b[k], e.bolas[i][k], 1e-9, k); assert.equal(b.autor, e.bolas[i].autor); });
    volta.jogadores.forEach((p, i) => { perto(p.u, e.jogadores[i].u, 1e-9); assert.equal(p.entrada.dir, e.jogadores[i].entrada.dir); });
  });

  test(`girar e jogar dá no mesmo que jogar e girar: lado ${lado}`, () => {
    for (const arena of ['terreiro', 'fogueira', 'ventania']) for (const s of [6, 19, 33]) {
      const e = ida(jogoVivo(arena, s, s)), correr = x => { const g = P.montar(x, { arena, nivel: 1 }); for (let i = 0; i < 40; i++) R.passo(g, 1 / 120); return g; };
      const a = correr(P.girar(e, lado)), b = P.girar(correr(e), lado);
      assert.equal(a.bolas.length, b.bolas.length);
      a.bolas.forEach((q, i) => { perto(q.x, b.bolas[i].x, 1e-6, `${arena} x`); perto(q.z, b.bolas[i].z, 1e-6, `${arena} z`); });
      a.jogadores.forEach((p, i) => perto(p.u, b.jogadores[i].u, 1e-6, `${arena} carrinho ${i}`));
    }
  });
}

test('direita na minha tela é direita para mim, em qualquer lado da arena', () => {
  for (const lado of [0, 1, 2, 3]) {
    const g = R.criar({ humanos: [true, true, true, true] });
    Object.assign(g.jogadores[lado].entrada, P.paraSala({ dir: 1, alvo: null }, lado));
    for (let i = 0; i < 24; i++) R.passo(g, 1 / 120);
    const eu = P.girar(ida(g), lado).jogadores[0], naTela = R.T[0][0] * eu.u;
    assert.ok(naTela > 1, `lado ${lado}: ${naTela}`);
    const h = R.criar({ humanos: [true, true, true, true] });
    Object.assign(h.jogadores[lado].entrada, P.paraSala({ dir: 0, alvo: 4 }, lado));
    for (let i = 0; i < 120; i++) R.passo(h, 1 / 120);
    perto(P.girar(ida(h), lado).jogadores[0].u, 4, 0.05, `alvo no lado ${lado}`);
  }
});

test('listas e acontecimentos giram junto', () => {
  assert.deepEqual(P.girarLista(['a', 'b', 'c', 'd'], 1), ['b', 'c', 'd', 'a']);
  const e = P.girarEvento({ tipo: 'gol', lado: 1, n: 2, x: 11, z: 3 }, 1);
  assert.equal(e.lado, 0); perto(e.x, -3, 1e-9); perto(e.z, 11, 1e-9); assert.equal(e.n, 2);
  assert.deepEqual(P.girarEvento({ tipo: 'fim', lado: 3, vitorias: [0, 1, 2, 3], defesas: [4, 5, 6, 7], lugares: [4, 3, 2, 1] }, 3), { tipo: 'fim', lado: 0, vitorias: [3, 0, 1, 2], defesas: [7, 4, 5, 6], lugares: [1, 4, 3, 2] });
});
