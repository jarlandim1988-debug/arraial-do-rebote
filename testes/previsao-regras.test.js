// O modo previsão: o aparelho de quem joga adianta o movimento, mas quem decide é o servidor.
const test = require('node:test'), assert = require('node:assert/strict');
const R = require('../docs/regras.js');
const rodar = (g, s) => { const e = []; for (let i = 0; i < Math.round(s * 120); i++) { R.passo(g, 1 / 120); e.push(...g.eventos.splice(0)); } return e; };
const prever = (op = {}) => R.criar({ semente: 7, previsao: true, ...op });

test('previsão não inventa laranja nova', () => {
  const g = prever(); rodar(g, 5);
  assert.equal(g.bolas.length, 0); assert.equal(g.lances.length, 0);
});

test('previsão solta a laranja que o tambor já tinha anunciado', () => {
  const g = prever(); g.lances.push({ canto: 0, t: 0.2, dx: -Math.SQRT1_2, dz: -Math.SQRT1_2, tipo: 'laranja' });
  const e = rodar(g, 0.3);
  assert.equal(g.bolas.length, 1); assert.equal(g.lances.length, 0);
  assert.ok(e.some(v => v.tipo === 'lance' && v.canto === 0));
});

test('previsão tira da tela a laranja que entrou, sem descontar vida nem avisar gol', () => {
  const g = prever(); g.jogadores[0].u = 5.8;
  R.novaBola(g, { x: -3, z: 8, vx: 0, vz: 12 });
  const e = rodar(g, 0.6);
  assert.equal(g.bolas.length, 0); assert.equal(g.jogadores[0].vidas, R.K.vidas);
  assert.ok(!e.some(v => v.tipo === 'gol'));
});

test('previsão recolhe o milho, mas a vida só vem do servidor', () => {
  const g = prever(); g.jogadores[0].vidas = 4;
  R.novaBola(g, { x: 0, z: 6, vx: 0, vz: 12, tipo: 'espiga' });
  const e = rodar(g, 0.5);
  assert.equal(g.bolas.length, 0); assert.equal(g.jogadores[0].vidas, 4);
  assert.ok(!e.some(v => v.tipo === 'espiga'));
});

test('previsão não pensa pelo computador: ele segue o último alvo conhecido', () => {
  const g = prever({ humanos: [true, false, false, false], nivel: 1 });
  g.jogadores[2].entrada.alvo = 3; R.novaBola(g, { x: -4, z: 0, vx: 0, vz: -10 });
  rodar(g, 1.2);
  assert.ok(Math.abs(g.jogadores[2].u - 3) < 0.05, `parou em ${g.jogadores[2].u}`);
  assert.equal(g.jogadores[2].fator, R.NIVEIS[1].vel, 'anda na velocidade do computador');
  assert.equal(g.jogadores[0].fator, 1, 'gente anda na velocidade cheia');
});

test('previsão não sorteia: a mesma laranja faz sempre o mesmo caminho', () => {
  const fim = semente => { const g = prever({ semente, arena: 'fogueira' }); R.novaBola(g, { x: 0.4, z: 6, vx: 0, vz: -12 }); rodar(g, 0.9); return [g.bolas[0].x, g.bolas[0].z]; };
  assert.deepEqual(fim(1), fim(999));
});

test('previsão não muda o vento sozinha', () => {
  const g = prever({ arena: 'ventania' }); Object.assign(g.vento, { fase: 'sopra', x: 6, z: 0, troca: 0.1 });
  rodar(g, 2);
  assert.equal(g.vento.fase, 'sopra'); assert.equal(g.vento.x, 6);
});
