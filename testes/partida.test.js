// A partida que roda no servidor: contagem, comandos com hora marcada, rodadas e troca entre pessoa e computador.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../docs/regras.js'), Partida = require('../servidor/partida.js');
const nova = (op = {}) => Partida.criar({ arena: 'terreiro', nivel: 1, gente: [true, false, false, false], semente: 5, serie: 10, ...op });
const rodar = (p, n) => { const e = []; for (let i = 0; i < n; i++) e.push(...Partida.passo(p)); return e; };
const ate = (p, tique) => { const e = []; while (p.tique < tique) e.push(...Partida.passo(p)); return e; };
// Tira de cena quem sobrar, para a rodada acabar já com o vencedor escolhido.
function vencer(p, lado) {
  ate(p, 1); p.g.bolas.length = 0; p.g.lances.length = 0;
  for (const j of p.g.jogadores) { j.vidas = j.lado === lado ? 10 : 1; if (j.lado !== lado) { j.humano = true; j.entrada.alvo = -5.8; } }
  const e = [];
  for (const j of p.g.jogadores) if (j.lado !== lado) {
    const [nx, nz] = R.N[j.lado], [tx, tz] = R.T[j.lado]; j.u = -5.8; j.v = 0;
    R.novaBola(p.g, { x: nx * 9 + tx * 4, z: nz * 9 + tz * 4, vx: nx * 14, vz: nz * 14 });
  }
  for (let i = 0; i < 60 && p.fase === 'rodada'; i++) e.push(...Partida.passo(p));
  return e;
}

test('durante a contagem nada se mexe; no zero o jogo começa', () => {
  const p = nova(); assert.ok(p.tique < -120 && p.tique > -200, String(p.tique));
  Partida.entrada(p, 0, { tique: p.tique, rodada: 10, dir: 1, alvo: null, chute: false });
  ate(p, 0); assert.equal(p.g.t, 0); assert.equal(p.g.jogadores[0].u, 0);
  rodar(p, 20); assert.ok(p.g.jogadores[0].u > 1, 'quem já segurava a tecla sai andando');
});

test('comando vale exatamente na hora marcada, e o atrasado vale assim que chega', () => {
  const p = nova(); ate(p, 10);
  Partida.entrada(p, 0, { tique: 20, rodada: 10, dir: 1, alvo: null, chute: false });
  ate(p, 20); assert.equal(p.g.jogadores[0].u, 0, 'ainda não era a hora');
  rodar(p, 1); assert.ok(p.g.jogadores[0].u > 0);
  Partida.entrada(p, 0, { tique: 3, rodada: 10, dir: 0, alvo: null, chute: false });
  rodar(p, 30); assert.equal(p.g.jogadores[0].v, 0);
});

test('toque rápido que chega todo de uma vez ainda dá o chute', () => {
  const p = nova(); ate(p, 30);
  Partida.entrada(p, 0, { tique: 25, rodada: 10, dir: 0, alvo: null, chute: true });
  Partida.entrada(p, 0, { tique: 28, rodada: 10, dir: 0, alvo: null, chute: false });
  rodar(p, 1); assert.ok(p.g.jogadores[0].chuteT >= 0, 'chutou');
  rodar(p, 60); assert.equal(p.g.jogadores[0].chuteT, -1, 'e chutou uma vez só');
});

test('comando de outra rodada, de lugar de computador ou em excesso é ignorado', () => {
  const p = nova(); ate(p, 5);
  Partida.entrada(p, 0, { tique: 5, rodada: 9, dir: 1, alvo: null, chute: false });
  Partida.entrada(p, 1, { tique: 5, rodada: 10, dir: 1, alvo: null, chute: true });
  rodar(p, 3); assert.equal(p.g.jogadores[0].v, 0); assert.equal(p.fila[1].length, 0);
  for (let i = 0; i < 5000; i++) Partida.entrada(p, 0, { tique: 1e9, rodada: 10, dir: 1, alvo: null, chute: false });
  assert.ok(p.fila[0].length <= 120); rodar(p, 70); assert.ok(p.g.jogadores[0].u > 0, 'hora absurda não prende o comando para sempre');
});

test('fim da rodada: vitória contada, intervalo e rodada nova com vidas cheias', () => {
  const p = nova({ gente: [true, true, true, true] }), e = vencer(p, 2);
  const fim = e.find(v => v.tipo === 'fim'); assert.ok(fim); assert.equal(fim.lado, 2); assert.deepEqual(fim.vitorias, [0, 0, 1, 0]); assert.equal(fim.campeao, false);
  assert.equal(fim.lugares[2], 1); assert.equal(fim.defesas.length, 4);
  assert.equal(p.fase, 'intervalo');
  const r = []; for (let i = 0; i < 60 * 15 && p.fase !== 'rodada'; i++) r.push(...Partida.passo(p));
  assert.ok(r.some(v => v.tipo === 'rodada' && v.numero === 2 && v.serie === 11));
  assert.equal(p.serie, 11); assert.ok(p.tique < -120); assert.ok(p.g.jogadores.every(j => j.vidas === R.K.vidas && !j.fora)); assert.deepEqual(p.vitorias, [0, 0, 1, 0]);
});

test('duas vitórias levam a partida, que para ali', () => {
  const p = nova({ gente: [true, true, true, true] }); vencer(p, 3);
  while (p.fase !== 'rodada') Partida.passo(p);
  const fim = vencer(p, 3).find(v => v.tipo === 'fim'); assert.equal(fim.campeao, true); assert.deepEqual(fim.vitorias, [0, 0, 0, 2]);
  rodar(p, 60 * 12); assert.equal(p.fase, 'acabou'); assert.deepEqual(rodar(p, 60), []);
});

test('quando não sobra ninguém de carne e osso, a rodada acaba na hora', () => {
  const p = nova(); ate(p, 1); const J = p.g.jogadores;
  J[1].vidas = 3; J[2].vidas = 7; J[3].vidas = 5; J[0].vidas = 1; J[0].u = -5.8; J[0].entrada.alvo = -5.8;
  R.novaBola(p.g, { x: 4, z: 9, vx: 0, vz: 14 });
  let e = []; for (let i = 0; i < 60 && p.fase === 'rodada'; i++) e.push(...Partida.passo(p));
  const fim = e.find(v => v.tipo === 'fim'); assert.ok(fim, 'acabou'); assert.equal(fim.lado, 2, 'leva o computador com mais vidas'); assert.equal(fim.semGente, true);
  assert.deepEqual(fim.lugares, [4, 3, 1, 2]);
});

test('pessoa ausente: o computador joga no lugar dela e a rodada continua', () => {
  const p = nova(); ate(p, 5); Partida.controlar(p, 0, false);
  rodar(p, 60 * 6); assert.equal(p.fase, 'rodada'); assert.equal(p.g.jogadores[0].humano, false); assert.notEqual(p.g.jogadores[0].entrada.alvo, null);
  Partida.controlar(p, 0, true); assert.equal(p.g.jogadores[0].entrada.alvo, null, 'volta parada, esperando o comando');
  Partida.entrada(p, 0, { tique: p.tique, rodada: 10, dir: 1, alvo: null, chute: false }); rodar(p, 40);
  assert.ok(p.g.jogadores[0].u > 2);
});

test('quem chega no meio assume um computador com as vidas que ele tem', () => {
  const p = nova(); ate(p, 5); p.g.jogadores[2].vidas = 6;
  Partida.sentar(p, 2, true); assert.equal(p.g.jogadores[2].humano, true); assert.equal(p.g.jogadores[2].vidas, 6); assert.equal(p.gente[2], true);
  Partida.sentar(p, 2, false); assert.equal(p.g.jogadores[2].humano, false); assert.equal(p.gente[2], false);
});

test('só avisa o que o aparelho não tem como saber sozinho', () => {
  const p = nova({ gente: [true, true, true, true], arena: 'fogueira' }), tipos = new Set(rodar(p, 60 * 40).map(e => e.tipo));
  for (const t of tipos) assert.ok(['gol', 'espiga', 'espigaPerdida', 'fora', 'fim', 'rodada'].includes(t), t);
  assert.ok(tipos.has('gol'));
});

test('partidas só de computador terminam sozinhas em qualquer arena', () => {
  for (const arena of ['terreiro', 'fogueira', 'ventania']) {
    const p = nova({ arena, gente: [true, true, true, true], semente: 21 }); for (let l = 0; l < 4; l++) Partida.controlar(p, l, false);
    let i = 0; while (p.fase !== 'acabou' && i++ < 60 * 60 * 30) Partida.passo(p);
    assert.equal(p.fase, 'acabou', arena); assert.equal(Math.max(...p.vitorias), 2);
  }
});
