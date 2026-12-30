// Testes das regras do Arraial do Rebote. Rodar: node --test testes/regras.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../docs/regras.js');

const DT = 1 / 120;
const HUMANOS = [true, true, true, true]; // sem computador mexendo, para isolar cada regra

// Jogo parado: ninguém se mexe e os tambores não lançam nada.
function parado(op = {}) {
  const g = R.criar({ arena: 'terreiro', humanos: HUMANOS, nivel: 1, semente: 7, ...op });
  g.proximoLance = Infinity;
  return g;
}
function rodar(g, segundos, aCadaPasso) {
  const eventos = [];
  for (let i = 0; i < Math.round(segundos / DT); i++) {
    R.passo(g, DT);
    eventos.push(...g.eventos.splice(0));
    if (aCadaPasso) aCadaPasso(g);
  }
  return eventos;
}
const vel = b => Math.hypot(b.vx, b.vz);
const tirarDoCaminho = g => g.jogadores.forEach(p => { p.u = -R.K.maxU; });

test('começa com quatro jogadores inteiros, cada um no meio do seu lado', () => {
  const g = R.criar({ arena: 'terreiro', humanos: [true, false, false, false], nivel: 1, semente: 1 });
  assert.equal(g.jogadores.length, 4);
  for (const p of g.jogadores) {
    assert.equal(p.vidas, R.K.vidas);
    assert.equal(p.u, 0);
    assert.equal(p.fora, false);
  }
  assert.equal(g.acabou, false);
});

test('laranja que passa tira uma vida só do dono do gol e sai do jogo', () => {
  for (const [lado, vx, vz] of [[0, 0, 12], [1, 12, 0], [2, 0, -12], [3, -12, 0]]) {
    const g = parado();
    tirarDoCaminho(g);
    R.novaBola(g, { x: 0, z: 0, vx, vz });
    const ev = rodar(g, 2);
    assert.deepEqual(g.jogadores.map(p => R.K.vidas - p.vidas), [0, 1, 2, 3].map(i => +(i === lado)));
    assert.equal(g.bolas.length, 0);
    assert.equal(ev.filter(e => e.tipo === 'gol' && e.lado === lado).length, 1);
  }
});

test('carrinho no caminho devolve a laranja para o centro', () => {
  const g = parado();
  const b = R.novaBola(g, { x: 0, z: 3, vx: 0, vz: 12 });
  const ev = rodar(g, 0.8);
  assert.ok(b.vz < 0, 'deveria voltar');
  assert.equal(g.jogadores[0].vidas, R.K.vidas);
  assert.ok(ev.some(e => e.tipo === 'rebate' && e.lado === 0));
  assert.equal(g.jogadores[0].defesas, 1);
});

test('o ponto do carrinho que acerta a laranja escolhe a direção', () => {
  const lancar = x => {
    const g = parado();
    const b = R.novaBola(g, { x, z: 5, vx: 0, vz: 12 });
    rodar(g, 0.45);
    return b.vx;
  };
  assert.ok(lancar(1.4) > 3);
  assert.ok(lancar(-1.4) < -3);
  assert.ok(Math.abs(lancar(0)) < 0.5);
});

test('chute devolve bem mais rápido do que o rebote parado', () => {
  const rebater = chutar => {
    const g = parado();
    const b = R.novaBola(g, { x: 0, z: 7.2, vx: 0, vz: 12 });
    g.jogadores[0].entrada.chute = chutar;
    let maior = 0;
    rodar(g, 0.4, () => { if (b.vz < 0) maior = Math.max(maior, vel(b)); });
    return maior;
  };
  assert.ok(rebater(true) > rebater(false) * 1.4);
});

test('segurar o chute não deixa o carrinho esticado: ele volta e recarrega', () => {
  const g = parado();
  g.jogadores[0].entrada.chute = true;
  let avancos = 0, antes = 0, recolheu = false;
  rodar(g, 1.2, () => {
    const a = g.jogadores[0].avanco;
    if (antes === 0 && a > 0) avancos++;
    if (avancos && a === 0) recolheu = true;
    antes = a;
  });
  assert.ok(recolheu);
  assert.ok(avancos >= 2 && avancos <= 3, `avanços: ${avancos}`);
});

test('carrinho não atravessa os tambores dos cantos', () => {
  for (const dir of [-1, 1]) {
    const g = parado();
    g.jogadores[0].entrada.dir = dir;
    rodar(g, 3);
    assert.ok(Math.abs(g.jogadores[0].u - dir * R.K.maxU) < 1e-6);
    assert.equal(g.jogadores[0].v, 0);
  }
});

test('com alvo de toque, o carrinho vai até o dedo e para lá', () => {
  const g = parado();
  g.jogadores[0].entrada.alvo = 3.2;
  rodar(g, 1);
  assert.ok(Math.abs(g.jogadores[0].u - 3.2) < 0.05);
  assert.ok(Math.abs(g.jogadores[0].v) < 0.2);
});

test('tambor do canto rebate a laranja', () => {
  const g = parado();
  const b = R.novaBola(g, { x: 4, z: 4, vx: 9, vz: 9 });
  const ev = rodar(g, 0.7);
  assert.ok(b.vx < 0 && b.vz < 0);
  assert.ok(ev.some(e => e.tipo === 'tambor'));
});

test('quem fica sem vidas sai, e a cerca de feno fecha o gol', () => {
  const g = parado();
  tirarDoCaminho(g);
  g.jogadores[1].vidas = 1;
  R.novaBola(g, { x: 5, z: 0, vx: 12, vz: 0 });
  const ev = rodar(g, 1);
  assert.equal(g.jogadores[1].fora, true);
  assert.equal(g.jogadores[1].lugar, 4);
  assert.ok(ev.some(e => e.tipo === 'fora' && e.lado === 1));

  const b = R.novaBola(g, { x: 0, z: 0, vx: 12, vz: 0 });
  rodar(g, 0.9);
  assert.ok(b.vx < 0, 'a cerca deveria devolver');
  assert.ok(g.bolas.includes(b));
});

test('o último que sobra vence e ninguém mais perde vida', () => {
  const g = parado();
  tirarDoCaminho(g);
  g.jogadores.forEach(p => { p.vidas = 1; });
  const ordem = [[1, 12, 0], [2, 0, -12], [3, -12, 0]];
  for (const [, vx, vz] of ordem) { R.novaBola(g, { x: 0, z: 0, vx, vz }); rodar(g, 1.2); }
  assert.equal(g.acabou, true);
  assert.equal(g.vencedor, 0);
  assert.deepEqual(g.jogadores.map(p => p.lugar), [1, 4, 3, 2]);
  R.novaBola(g, { x: 0, z: 0, vx: 0, vz: 12 });
  rodar(g, 1.5);
  assert.equal(g.jogadores[0].vidas, 1);
});

test('espiga dourada dá uma vida a quem encosta, até o máximo', () => {
  const g = parado();
  g.jogadores[0].vidas = 4;
  R.novaBola(g, { x: 0, z: 5, vx: 0, vz: 12, tipo: 'espiga' });
  const ev = rodar(g, 0.8);
  assert.equal(g.jogadores[0].vidas, 5);
  assert.equal(g.bolas.length, 0);
  assert.ok(ev.some(e => e.tipo === 'espiga' && e.lado === 0));

  g.jogadores[0].vidas = R.K.vidas;
  R.novaBola(g, { x: 0, z: 5, vx: 0, vz: 12, tipo: 'espiga' });
  rodar(g, 0.8);
  assert.equal(g.jogadores[0].vidas, R.K.vidas);
});

test('espiga que entra no gol não tira vida', () => {
  const g = parado();
  tirarDoCaminho(g);
  R.novaBola(g, { x: 0, z: 5, vx: 0, vz: 12, tipo: 'espiga' });
  rodar(g, 1.2);
  assert.equal(g.jogadores[0].vidas, R.K.vidas);
  assert.equal(g.bolas.length, 0);
});

test('na arena da fogueira, a laranja que toca o fogo volta em brasa e vale duas vidas', () => {
  const g = parado({ arena: 'fogueira' });
  tirarDoCaminho(g);
  const b = R.novaBola(g, { x: 0, z: 6, vx: 0, vz: -12 });
  const ev = rodar(g, 0.5);
  assert.ok(b.vz > 0, 'deveria rebater na fogueira');
  assert.ok(b.brasa > 0);
  assert.ok(ev.some(e => e.tipo === 'fogo'));
  rodar(g, 1.5);
  assert.equal(g.jogadores[0].vidas, R.K.vidas - 2);
});

test('brasa apaga sozinha depois de um tempo', () => {
  const g = parado({ arena: 'fogueira' });
  g.jogadores.forEach(p => { p.fora = true; });
  const b = R.novaBola(g, { x: 5, z: 5, vx: 0, vz: 11 });
  b.brasa = 0.5;
  rodar(g, 0.6);
  assert.equal(b.brasa, 0);
});

test('no terreiro o meio é livre: sem fogueira', () => {
  const g = parado();
  tirarDoCaminho(g);
  const b = R.novaBola(g, { x: 0, z: 4, vx: 0, vz: -12 });
  rodar(g, 0.6);
  assert.ok(b.z < 0);
  assert.equal(b.brasa, 0);
});

test('na ventania o vento entorta o caminho da laranja', () => {
  const desvio = arena => {
    const g = parado({ arena });
    tirarDoCaminho(g);
    if (arena === 'ventania') { g.vento.fase = 'sopra'; g.vento.x = 7; g.vento.z = 0; g.vento.troca = 99; }
    const b = R.novaBola(g, { x: -3, z: -4, vx: 0, vz: 11 });
    rodar(g, 0.8);
    return b.x - -3;
  };
  assert.ok(Math.abs(desvio('terreiro')) < 1e-6);
  assert.ok(desvio('ventania') > 1);
});

test('a ventania muda de direção durante a rodada', () => {
  const g = parado({ arena: 'ventania' });
  const vistos = new Set();
  const ev = rodar(g, 40, () => {
    if (Math.hypot(g.vento.x, g.vento.z) > 1) vistos.add(Math.round(Math.atan2(g.vento.z, g.vento.x) * 4));
  });
  assert.ok(vistos.size >= 3);
  assert.ok(ev.filter(e => e.tipo === 'vento').length >= 3);
});

test('tambores avisam a direção antes de lançar', () => {
  const g = R.criar({ arena: 'terreiro', humanos: HUMANOS, nivel: 1, semente: 3 });
  let aviso = null, nasceu = null;
  for (let i = 0; i < 6 / DT && !nasceu; i++) {
    R.passo(g, DT);
    if (!aviso && g.lances.length) aviso = { ...g.lances[0], t: g.t };
    if (g.bolas.length) nasceu = { t: g.t, b: { ...g.bolas[0] } };
  }
  assert.ok(aviso && nasceu);
  assert.ok(nasceu.t - aviso.t >= 0.4, 'o aviso precisa dar tempo de reagir');
  const n = Math.hypot(nasceu.b.vx, nasceu.b.vz);
  assert.ok(Math.abs(nasceu.b.vx / n - aviso.dx) < 0.02 && Math.abs(nasceu.b.vz / n - aviso.dz) < 0.02);
});

test('a chuva de laranjas engrossa com o tempo, até um limite', () => {
  assert.ok(R.alvoDeBolas(0) >= 2);
  assert.ok(R.alvoDeBolas(60) > R.alvoDeBolas(0));
  assert.equal(R.alvoDeBolas(9999), R.K.maxBolas);
  const g = R.criar({ arena: 'terreiro', humanos: HUMANOS, nivel: 1, semente: 5, vitrine: true });
  rodar(g, 30, () => assert.ok(g.bolas.length <= R.K.maxBolas));
});

test('na vitrine do menu ninguém perde vida', () => {
  const g = R.criar({ arena: 'terreiro', humanos: [false, false, false, false], nivel: 1, semente: 5, vitrine: true });
  rodar(g, 60);
  assert.ok(g.jogadores.every(p => p.vidas === R.K.vidas && !p.fora));
  assert.equal(g.acabou, false);
});

test('computador mais difícil defende mais', () => {
  const taxa = nivel => {
    let defesas = 0, gols = 0;
    for (let s = 1; s <= 6; s++) {
      const g = R.criar({ arena: 'terreiro', humanos: [false, false, false, false], nivel, semente: s, vitrine: true });
      for (const e of rodar(g, 60)) { if (e.tipo === 'rebate') defesas++; if (e.tipo === 'gol') gols++; }
    }
    return defesas / (defesas + gols);
  };
  const [facil, medio, dificil] = [taxa(0), taxa(1), taxa(2)];
  assert.ok(facil + 0.04 < medio && medio + 0.04 < dificil, `taxas: ${facil} ${medio} ${dificil}`);
});

test('toda rodada só de computador termina, sem laranja fugir da arena', () => {
  for (const arena of ['terreiro', 'fogueira', 'ventania']) {
    for (let s = 1; s <= 12; s++) {
      const g = R.criar({ arena, humanos: [false, false, false, false], nivel: s % 3, semente: s });
      let t = 0;
      while (!g.acabou && t < 300) {
        R.passo(g, DT); g.eventos.length = 0; t += DT;
        for (const b of g.bolas) {
          assert.ok(Number.isFinite(b.x + b.z + b.vx + b.vz), 'posição inválida');
          assert.ok(Math.max(Math.abs(b.x), Math.abs(b.z)) < R.K.gol + 0.5, 'laranja fugiu');
        }
      }
      assert.ok(g.acabou, `${arena} semente ${s} não terminou`);
      assert.deepEqual(g.jogadores.map(p => p.lugar).sort(), [1, 2, 3, 4]);
    }
  }
});

test('a mesma semente repete a mesma rodada', () => {
  const jogar = () => {
    const g = R.criar({ arena: 'ventania', humanos: [false, false, false, false], nivel: 1, semente: 42 });
    while (!g.acabou && g.t < 300) { R.passo(g, DT); g.eventos.length = 0; }
    return [g.vencedor, g.t];
  };
  assert.deepEqual(jogar(), jogar());
});
