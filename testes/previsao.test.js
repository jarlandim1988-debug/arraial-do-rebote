// O aparelho adianta o jogo para esconder o atraso da internet. Aqui se mede se o que a pessoa vê é o que vale.
const test = require('node:test'), assert = require('node:assert/strict');
const { sessao, corte } = require('./rede-falsa.js'), Previsao = require('../docs/previsao.js'), P = require('../docs/pacote.js'), R = require('../docs/regras.js');

test('meu carrinho obedece na hora, sem esperar a internet', () => {
  let apertou = null; const r = sessao({ segundos: 6, agir: (g, t) => { const aperta = t > 4; if (aperta && apertou === null) apertou = t; return { dir: aperta ? 1 : 0, alvo: null, chute: false }; } });
  const u0 = r.vistas.findLast(v => v.t < apertou).u, mexeu = r.vistas.find(v => v.t >= apertou && v.u > u0 + 0.02);
  assert.ok(mexeu && mexeu.t - apertou <= 0.035, `demorou ${mexeu && mexeu.t - apertou}`);
});

for (const [nome, op] of Object.entries({ 'Brasil → Virgínia': {}, 'celular ruim': { ida: 110, volta: 120, tremor: 30, lado: 1 }, 'perto': { ida: 12, volta: 12, tremor: 3, lado: 2 }, 'celular a 30 quadros': { fps: 30, lado: 3, tremor: 18 } })) {
  test(`o que eu vejo é o que vale: ${nome}`, () => {
    const n = { reais: 0, fantasmas: 0, mudas: 0, roubados: 0, gols: 0 }, erros = [], saltos = [];
    for (const arena of ['terreiro', 'fogueira', 'ventania']) for (const semente of [3, 8, 21]) {
      const r = sessao({ ...op, arena, semente, segundos: 70 }); n.reais += r.reais_.length; n.gols += r.gols.length; for (const k of ['fantasmas', 'mudas', 'roubados']) n[k] += r[k].length;
      erros.push(...r.erroMeu); saltos.push(...r.saltos);
    }
    erros.sort((a, b) => a - b); saltos.sort((a, b) => a - b);
    const m = `${JSON.stringify(n)}, carrinho p95 ${corte(erros, 0.95).toFixed(3)}, salto p999 ${corte(saltos, 0.999).toFixed(2)}`;
    if (process.env.MEDIR) console.log(nome, '·', m);
    assert.ok(n.reais > 150, m); assert.ok(n.fantasmas <= n.reais * 0.025, m); assert.ok(n.mudas <= n.reais * 0.04, m); assert.ok(n.roubados <= n.reais * 0.01, m);
    assert.ok(corte(erros, 0.95) < 0.2, m); assert.ok(corte(saltos, 0.999) < (op.fps === 30 ? 2.4 : 1.7), m);
  });
}

test('contra três pessoas de verdade, defesa vista continua sendo defesa', () => {
  const n = { reais: 0, fantasmas: 0, mudas: 0, roubados: 0 }; for (const arena of ['terreiro', 'fogueira', 'ventania']) for (const semente of [1, 2, 3]) { const r = sessao({ arena, semente, rivais: [1, 2, 3], segundos: 45 }); n.reais += r.reais_.length; for (const k of ['fantasmas', 'mudas', 'roubados']) n[k] += r[k].length; }
  const m = JSON.stringify(n); assert.ok(n.reais > 100, m); assert.ok(n.fantasmas <= n.reais * 0.05, m); assert.ok(n.mudas <= n.reais * 0.1, m); assert.ok(n.roubados <= n.reais * 0.02, m);
});

test('cada batida faz barulho uma vez só, mesmo refazendo a conta', () => {
  const r = sessao({ segundos: 60, semente: 4 }), porBola = new Map(); let repetidas = 0;
  for (const e of r.eventos) if (e.tipo === 'rebate') { const k = e.id + ':' + e.lado, t = porBola.get(k); if (t !== undefined && e.t - t < 0.15) repetidas++; porBola.set(k, e.t); }
  assert.equal(repetidas, 0); assert.ok(r.eventos.some(e => e.tipo === 'mira') && r.eventos.some(e => e.tipo === 'lance'));
});

test('internet some por 2 segundos: o jogo segura e depois continua certo', () => {
  const r = sessao({ segundos: 20, buraco: [8, 10] }), maior = Math.max(...r.adiante); assert.ok(maior < 80, `adiantou ${maior} passos`);
  const fim = r.vistas.at(-1); assert.ok(fim.t > 19); assert.ok(Math.abs(r.prev.tique - r.srv.tique) < 30, `${r.prev.tique} × ${r.srv.tique}`);
});

test('estado de outra rodada ou fora de ordem não entra', () => {
  const p = Previsao.criar({ arena: 'terreiro', nivel: 1, serie: 5 }), est = (tique, serie, u) => { const g = R.criar({}); g.jogadores[0].u = u; return P.lerEstado(P.codificarEstado(g, tique, serie)); };
  Previsao.receber(p, est(10, 4, 3), 1); assert.equal(Previsao.vista(p), null);
  Previsao.receber(p, est(30, 5, 1), 1); Previsao.receber(p, est(27, 5, 4), 1.01); assert.equal(p.base.tique, 30);
});

test('depois do fim da rodada a arena continua viva sem o servidor', () => {
  const p = Previsao.criar({ arena: 'terreiro', nivel: 1, serie: 5 }), g = R.criar({}); R.novaBola(g, { x: 0, z: 0, vx: 0, vz: -10 }); g.acabou = true;
  Previsao.receber(p, P.lerEstado(P.codificarEstado(g, 600, 5)), 1); p.livre = true; for (let t = 1; t < 6; t += 1 / 60) Previsao.avancar(p, t, 0.1, { dir: 0, alvo: null, chute: false }, 1 / 60);
  assert.ok(p.tique > 850, String(p.tique));
});

test('contagem: antes do zero nada anda, e o relógio passa do zero sozinho', () => {
  const r = sessao({ segundos: 2.4, agir: () => ({ dir: 1, alvo: null, chute: false }) }); assert.ok(r.vistas.every(v => v.u === 0)); assert.ok(r.prev.tique < 0);
});
