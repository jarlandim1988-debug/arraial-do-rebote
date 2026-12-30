// Uma pessoa de mentira para medir a dificuldade: enxerga com atraso, erra a mira e às vezes chuta.
const R = require('../docs/regras.js'), { K } = R;
const PERFIS = {
  iniciante: { atraso: 0.38, erro: 1.5, chute: 0.15 },
  mediana: { atraso: 0.28, erro: 0.95, chute: 0.35 },
  boa: { atraso: 0.2, erro: 0.5, chute: 0.6 },
};
// Devolve uma função que olha a arena e diz o que a pessoa faz agora. Joga sempre no lado de baixo.
function criarPessoa(perfil, semente) {
  const fila = []; let mira = 0, prox = 0, s = semente; const sorte = () => (s = s * 16807 % 2147483647) / 2147483647;
  return (g, t) => {
    const p = g.jogadores[0]; let alvo = null, menor = 9, chute = false;
    for (const b of g.bolas) { if (b.vz <= 0.5) continue; const q = (K.carroD - 1 - b.z) / b.vz; if (q > 0 && q < menor) { menor = q; alvo = b; } }
    if (t >= prox) { prox = t + 0.12; fila.push([t + perfil.atraso, alvo ? alvo.x + alvo.vx * menor + (sorte() - 0.5) * 2 * perfil.erro : 0, !!alvo && menor < 0.35 && sorte() < perfil.chute]); }
    while (fila.length && fila[0][0] <= t) { const [, u, c] = fila.shift(); mira = u; chute = c; }
    const d = mira - p.u;
    return { alvo: null, dir: Math.abs(d) > 0.35 ? Math.sign(d) : 0, chute };
  };
}
function rodada(perfil, op) {
  const g = R.criar({ humanos: [true, false, false, false], ...op }), p = g.jogadores[0], agir = criarPessoa(perfil, op.semente);
  while (!g.acabou && g.t < 400) {
    if (!p.fora) Object.assign(p.entrada, agir(g, g.t));
    R.passo(g, 1 / 120); g.eventos.length = 0;
  }
  return { ganhou: g.vencedor === 0, lugar: g.vencedor === 0 ? 1 : p.lugar, t: g.t };
}
// Fração de rodadas ganhas, somando as três arenas.
function vitorias(nome, nivel, vezes = 25) {
  let v = 0, n = 0, primeiro = 0, t = 0;
  for (const arena of ['terreiro', 'fogueira', 'ventania']) for (let i = 1; i <= vezes; i++) { const r = rodada(PERFIS[nome], { arena, nivel, semente: i * 7919 + nivel * 31 }); n++; v += r.ganhou; primeiro += r.lugar === 4; t += r.t; }
  return { ganha: v / n, primeiro: primeiro / n, tempo: t / n };
}
module.exports = { PERFIS, criarPessoa, rodada, vitorias };
