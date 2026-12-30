// Esconde o atraso da internet: o aparelho adianta o jogo com as mesmas regras do servidor, até a hora em que
// o comando de agora vai chegar lá. Quando vem o estado verdadeiro, refaz a conta e desliza a diferença.
// Trabalha sempre com a arena já girada: quem joga aqui é o lado 0.
const Previsao = (() => {
  const R = typeof Regras !== 'undefined' ? Regras : require('./regras.js'), P = typeof Pacote !== 'undefined' ? Pacote : require('./pacote.js');
  const JANELA = 2.5;        // segundos de histórico para achar o relógio do servidor
  const FOLGA = 2;           // passos a mais, para o comando chegar um pouco antes da hora dele
  const MAX_ADIANTE = 60;    // sem notícia do servidor, o jogo segura depois de 1 segundo
  const SALTO = 20;          // relógio errado por mais que isso: acerta de uma vez
  const DESLIZA = 0.09, LONGE = 7, SUMIDA = 0.4;
  const NADA = { dir: 0, alvo: null, chute: false, tique: -1e9 };

  const criar = ({ arena, nivel, serie }) => ({
    arena, nivel, serie, base: null, nova: false, livre: false, g: null, tique: 0, tempo: null, visto: null, agora: 0,
    amostras: [], comandos: [], ultimo: NADA, bolas: new Map(), carros: [0, 0, 0, 0], sons: new Map(), avisos: [],
  });

  function receber(p, e, agora) {
    if (!e || e.rodada !== p.serie || (p.base && e.tique <= p.base.tique)) return;
    p.amostras.push([agora, e.tique - agora * P.TIQUES]); while (p.amostras[0][0] < agora - JANELA) p.amostras.shift();
    if (p.base) {   // o que só se descobre comparando um estado com o outro
      for (const l of e.lances) if (!p.base.lances.some(q => q.canto === l.canto && Math.abs(q.dx - l.dx) + Math.abs(q.dz - l.dz) < 0.02)) p.avisos.push({ tipo: 'mira', canto: l.canto });
      if (e.vento.fase === 'avisa' && p.base.vento.fase !== 'avisa') p.avisos.push({ tipo: 'vento' });
    }
    p.base = e; p.nova = true;
  }

  // Que horas serão no servidor quando um comando mandado agora chegar lá.
  function horaDeChegada(p, agora, atraso) {
    let maior = -Infinity, soma = 0; for (const [, d] of p.amostras) { maior = Math.max(maior, d); soma += d; }
    return agora * P.TIQUES + maior + atraso * P.TIQUES + FOLGA + Math.min(4, maior - soma / p.amostras.length) * 0.5;
  }

  function anotar(p, c, k, enviar) {
    const u = p.ultimo, mudou = c.dir !== u.dir || !!c.chute !== u.chute || (c.alvo === null) !== (u.alvo === null);
    if (!mudou && !(c.alvo !== null && Math.abs(c.alvo - u.alvo) > 0.03 && k - u.tique >= 2)) return;
    const q = P.lerEntrada(P.codificarEntrada({ ...c, tique: k, rodada: p.serie }));   // guarda igual ao que o servidor vai ler
    p.ultimo = q; p.comandos.push(q); enviar.push(q);
  }
  function andar(p, g, k) {
    if (k < 0) return;   // contagem
    const eu = g.jogadores[0];
    if (eu.humano) for (let i = p.comandos.length - 1; i >= 0; i--) { const c = p.comandos[i]; if (c.tique > k) continue; eu.entrada.dir = c.dir; eu.entrada.alvo = c.alvo; eu.entrada.chute = c.chute; break; }
    R.passo(g, 1 / 120); R.passo(g, 1 / 120);
  }

  function avancar(p, agora, atraso, comando, dt) {
    const enviar = [], eventos = p.avisos.splice(0); p.agora = agora;
    if (!p.base) return { enviar, eventos };
    let pulou = p.tempo === null;
    if (p.livre && !pulou) p.tempo += dt * P.TIQUES;
    else {
      const alvo = Math.min(horaDeChegada(p, agora, atraso), p.base.tique + MAX_ADIANTE);
      if (pulou || Math.abs(alvo - p.tempo) > SALTO) { pulou = true; p.tempo = alvo; }
      else { const anda = dt * P.TIQUES; p.tempo += anda; p.tempo = Math.min(p.base.tique + MAX_ADIANTE, p.tempo + Math.max(-anda * 0.15, Math.min(anda * 0.15, alvo - p.tempo))); }
    }
    const ate = Math.floor(p.tempo);

    if (p.nova || (pulou && ate < p.tique)) {
      p.nova = false;
      while (p.comandos.length > 1 && p.comandos[1].tique <= p.base.tique) p.comandos.shift();
      const g = P.montar(p.base, p), fim = p.g && !(pulou && ate < p.tique) ? Math.max(p.tique, p.base.tique) : p.g ? ate : Math.max(p.base.tique, ate - 1);
      for (let k = p.base.tique; k < fim; k++) { andar(p, g, k); g.eventos.length = 0; }
      p.g = g; p.tique = Math.max(fim, p.base.tique); corrigir(p);
    }
    if (p.tique < ate) anotar(p, comando, p.tique, enviar);
    for (; p.tique < ate; p.tique++) {
      andar(p, p.g, p.tique);
      for (const e of p.g.eventos.splice(0)) {
        const nome = `${e.tipo}:${e.id ?? ''}:${e.lado ?? e.canto ?? ''}`, antes = p.sons.get(nome);
        if (antes === undefined || p.tique - antes > 14) eventos.push(e);
        p.sons.set(nome, p.tique);
      }
    }
    if (p.sons.size > 200) for (const [k, t] of p.sons) if (p.tique - t > 60) p.sons.delete(k);
    mostrar(p, dt);
    return { enviar, eventos };
  }

  const fracao = p => (p.tique >= 0 ? Math.max(0, Math.min(1, p.tempo - p.tique)) / P.TIQUES : 0);
  // A conta mudou: guarda a distância entre o que estava na tela e o que deveria estar, para deslizar até lá.
  function corrigir(p) {
    if (!p.visto) return;
    const f = p.visto.f;
    for (const b of p.g.bolas) {
      const v = p.bolas.get(b.id); if (!v || p.agora - v.t > SUMIDA) continue;
      v.dx = v.x - (b.x + b.vx * f); v.dz = v.z - (b.z + b.vz * f); if (Math.hypot(v.dx, v.dz) > LONGE) v.dx = v.dz = 0;
    }
    p.g.jogadores.forEach((j, i) => { const d = p.visto.jogadores[i].u - (j.u + j.v * f); p.carros[i] = Math.abs(d) > LONGE ? 0 : d; });
  }
  function mostrar(p, dt) {
    const f = fracao(p), some = Math.exp(-dt / DESLIZA), g = p.g, max = R.K.maxU;
    for (let i = 0; i < 4; i++) p.carros[i] *= some;
    const bolas = g.bolas.map(b => {
      let v = p.bolas.get(b.id); if (!v) p.bolas.set(b.id, v = { dx: 0, dz: 0 });
      v.dx *= some; v.dz *= some; v.x = b.x + b.vx * f + v.dx; v.z = b.z + b.vz * f + v.dz; v.t = p.agora;
      return { ...b, x: v.x, z: v.z };
    });
    if (p.bolas.size > 60) for (const [id, v] of p.bolas) if (p.agora - v.t > SUMIDA) p.bolas.delete(id);
    p.visto = { ...g, f, bolas, jogadores: g.jogadores.map((j, i) => ({ ...j, u: Math.max(-max, Math.min(max, j.u + j.v * f + p.carros[i])) })) };
  }

  return { criar, receber, avancar, vista: p => p.visto };
})();
if (typeof module !== 'undefined') module.exports = Previsao;
