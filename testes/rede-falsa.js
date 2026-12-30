// Uma partida online inteira em tempo de mentira: servidor de verdade, aparelho de verdade e uma internet com atraso e tremor no meio.
const R = require('../docs/regras.js'), P = require('../docs/pacote.js'), Previsao = require('../docs/previsao.js'), Partida = require('../servidor/partida.js');
const { criarPessoa, PERFIS } = require('./pessoa.js');

function sessao({ ida = 65, volta = 65, tremor = 12, lado = 0, arena = 'terreiro', segundos = 60, fps = 60, semente = 1, agir, buraco, nivel = 1, gente, rivais = [] } = {}) {
  let s = semente * 48271; const sorte = () => (s = s * 16807 % 2147483647) / 2147483647;
  const srv = Partida.criar({ arena, nivel, gente: gente || [0, 1, 2, 3].map(l => l === lado || rivais.includes(l)), semente, serie: 5 });
  const prev = Previsao.criar({ arena, nivel, serie: 5 }), pessoa = agir || criarPessoa(PERFIS.boa, semente);
  // rivais: lados com outras pessoas de mentira; a previsão delas já esconde o atraso, então agem direto sobre a arena do servidor
  const outros = rivais.map((l, i) => ({ l, agir: criarPessoa(PERFIS.boa, semente * 131 + i) }));
  const descendo = [], subindo = [], r = { meuU: new Map(), servU: new Map(), saltos: [], vistas_: [], reais_: [], gols: [], eventos: [], vistas: [], atrasados: 0, comandos: 0, prev, srv, adiante: [] };
  const fila = (f, quando, v) => f.push([Math.max(quando, f.length ? f.at(-1)[0] : 0), v]);
  let tServ = 0, passos = 0, antes = new Map(), rtt = (ida + volta) / 1000;
  for (let t = 0; t < segundos && srv.fase === 'rodada'; t += 1 / fps) {
    // servidor
    while (tServ <= t) {
      while (subindo.length && subindo[0][0] <= tServ) { const e = P.lerEntrada(subindo.shift()[1]); r.comandos++; if (e.tique < srv.tique) r.atrasados++; Partida.entrada(srv, lado, e); }
      if (srv.fase === 'rodada' && srv.tique >= 0) for (const o of outros) { const g = P.montar(P.girar(P.lerEstado(P.codificarEstado(srv.g, srv.tique, srv.serie)), o.l), { arena, nivel }); Partida.entrada(srv, o.l, { ...P.paraSala(o.agir(g, tServ), o.l), tique: srv.tique, rodada: 5 }); }
      const toques = new Map(srv.g.bolas.map(b => [b.id, b.toques])), ev = Partida.passo(srv); r.servU.set(srv.tique, srv.g.jogadores[lado].u);
      for (const b of srv.g.bolas) if (b.autor === lado && b.toques > (toques.get(b.id) || 0)) r.reais_.push({ id: b.id, t: tServ });
      for (const e of ev) if (e.tipo === 'gol' && e.lado === lado) r.gols.push({ id: e.id, t: tServ });
      if (++passos % 3 === 0 && !(buraco && tServ > buraco[0] && tServ < buraco[1])) fila(descendo, tServ + (volta + sorte() * tremor * 2) / 1000, P.codificarEstado(srv.g, srv.tique, srv.serie));
      tServ += 1 / 60;
    }
    // aparelho
    while (descendo.length && descendo[0][0] <= t) Previsao.receber(prev, P.girar(P.lerEstado(descendo.shift()[1]), lado), t);
    const vista = Previsao.vista(prev), comando = vista ? pessoa(vista, t) : { dir: 0, alvo: null, chute: false };
    const { enviar, eventos } = Previsao.avancar(prev, t, rtt + tremor / 1000, comando, 1 / fps);
    for (const e of enviar) fila(subindo, t + (ida + sorte() * tremor * 2) / 1000, P.codificarEntrada({ ...P.paraSala(e, lado), rodada: 5 }));
    const v = Previsao.vista(prev); if (!v) continue;
    r.adiante.push(prev.tique - srv.tique); r.meuU.set(prev.tique, prev.g.jogadores[0].u); r.eventos.push(...eventos.map(e => ({ ...e, t })));
    for (const e of eventos) if (e.tipo === 'rebate' && e.lado === 0) r.vistas_.push({ id: e.id, t });
    const agora = new Map(v.bolas.map(b => [b.id, b])); for (const [id, b] of agora) { const a = antes.get(id); if (a) r.saltos.push(Math.hypot(b.x - a.x, b.z - a.z)); } antes = new Map([...agora].map(([id, b]) => [id, { x: b.x, z: b.z }]));
    if (r.vistas.length < 1e5) r.vistas.push({ t, u: v.jogadores[0].u, dir: comando.dir });
  }
  const sinal = P.paraSala({ dir: 1, alvo: null }, lado).dir;
  r.erroMeu = [...r.meuU].filter(([k]) => k > 0 && r.servU.has(k)).map(([k, u]) => Math.abs(u - r.servU.get(k) * sinal)).sort((a, b) => a - b);
  // batida por batida, da mesma laranja: a que apareceu e não valeu, a que valeu e não apareceu, e o gol logo depois de uma defesa vista
  const par = (a, b) => a.filter(x => x.t < segundos - 1 && !b.some(y => y.id === x.id && Math.abs(y.t - x.t) < 0.45));
  r.fantasmas = par(r.vistas_, r.reais_); r.mudas = par(r.reais_, r.vistas_); r.roubados = r.gols.filter(g => r.vistas_.some(d => d.id === g.id && g.t - d.t > -0.1 && g.t - d.t < 0.35));
  r.saltos.sort((a, b) => a - b);
  return r;
}
const corte = (v, q) => v[Math.min(v.length - 1, Math.floor(v.length * q))];
module.exports = { sessao, corte };
