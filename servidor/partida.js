// Uma partida rodando no servidor, um passo de cada vez. É ela quem decide gol, vida e vitória.
const R = require('../docs/regras.js');

const RODADAS = 2;            // vitórias para levar a partida
const CONTAGEM = 156;         // passos de contagem regressiva (o tique vai de -156 a 0)
const FESTA = 102;            // a arena continua viva um instante depois do fim da rodada
const INTERVALO = 60 * 7;     // do fim de uma rodada ao começo da próxima
const FILA = 120, FUTURO = 60;
const AVISA = new Set(['gol', 'espiga', 'espigaPerdida', 'fora']);   // o resto o aparelho descobre pela previsão

function criar({ arena, nivel, gente, semente, serie = 1 }) {
  const p = {
    arena, nivel, gente: gente.slice(), controla: gente.slice(), semente: semente | 0,
    rodada: 0, serie: serie - 1, fase: 'rodada', tique: 0, resta: 0,
    vitorias: [0, 0, 0, 0], defesas: [0, 0, 0, 0], g: null, fila: [[], [], [], []], segura: [false, false, false, false],
  };
  novaRodada(p);
  return p;
}

function novaRodada(p) {
  p.rodada++; p.serie = (p.serie + 1) & 255; p.fase = 'rodada'; p.tique = -CONTAGEM;
  p.g = R.criar({ arena: p.arena, nivel: p.nivel, humanos: p.gente.map((g, i) => g && p.controla[i]), semente: p.semente + p.rodada * 7919 });
  p.fila = [[], [], [], []]; p.segura = [false, false, false, false];
}

// Comando já decodificado (Pacote.lerEntrada). Fica na fila até a hora marcada nele.
function entrada(p, lado, e) {
  if (e.rodada !== p.serie || !p.gente[lado] || !p.controla[lado] || p.fila[lado].length >= FILA) return;
  p.fila[lado].push({ ...e, tique: Math.min(e.tique, p.tique + FUTURO) });
}

// O lugar passa a ser de uma pessoa (true) ou volta para o computador (false).
function sentar(p, lado, pessoa) { p.gente[lado] = pessoa; controlar(p, lado, pessoa); }

// A pessoa continua dona do lugar, mas enquanto está fora o computador joga por ela.
function controlar(p, lado, sim) {
  const j = p.g.jogadores[lado]; p.controla[lado] = sim; j.humano = p.gente[lado] && sim;
  p.fila[lado] = []; p.segura[lado] = false; j.entrada = { dir: 0, alvo: null, chute: false };
}

function comandar(p) {
  for (const j of p.g.jogadores) {
    if (!j.humano) continue;
    const f = p.fila[j.lado]; let apertou = false;
    while (f.length && f[0].tique <= p.tique) { const e = f.shift(); j.entrada.dir = e.dir; j.entrada.alvo = e.alvo; p.segura[j.lado] = e.chute; apertou = apertou || e.chute; }
    j.entrada.chute = p.segura[j.lado] || apertou;   // um toque rápido não se perde se tudo chegar junto
  }
}

function passo(p) {
  const saida = [];
  if (p.fase === 'acabou') return saida;
  if (p.fase === 'intervalo') {
    p.resta--;
    if (p.resta > INTERVALO - FESTA) fisica(p, saida);
    else if (Math.max(...p.vitorias) >= RODADAS) p.fase = 'acabou';
    else if (p.resta <= 0) { novaRodada(p); saida.push({ tipo: 'rodada', numero: p.rodada, serie: p.serie }); }
    return saida;
  }
  if (p.tique >= 0) {
    comandar(p); fisica(p, saida);
    const vivos = p.g.jogadores.filter(j => !j.fora);
    if (!p.g.acabou && !vivos.some(j => p.gente[j.lado])) decidir(p.g, vivos);
    if (p.g.acabou) terminar(p, saida);
  } else p.tique++;
  return saida;
}

function fisica(p, saida) {
  for (let i = 0; i < 2; i++) R.passo(p.g, 1 / 120);
  for (const e of p.g.eventos.splice(0)) if (AVISA.has(e.tipo)) saida.push(e);
  p.tique++;
}

// Só sobrou computador: ninguém precisa assistir, leva quem tem mais vidas.
function decidir(g, vivos) {
  vivos.sort((a, b) => b.vidas - a.vidas || b.defesas - a.defesas).forEach((j, i) => { j.lugar = i + 1; });
  g.acabou = true; g.vencedor = vivos[0].lado; g.semGente = true;
}

function terminar(p, saida) {
  const g = p.g;
  p.vitorias[g.vencedor]++; g.jogadores.forEach((j, i) => { p.defesas[i] += j.defesas; });
  p.fase = 'intervalo'; p.resta = INTERVALO;
  saida.push({ tipo: 'fim', lado: g.vencedor, semGente: !!g.semGente, campeao: p.vitorias[g.vencedor] >= RODADAS, vitorias: p.vitorias.slice(), defesas: p.defesas.slice(), lugares: g.jogadores.map(j => j.lugar) });
}

// Vale mandar o estado enquanto algo se mexe na arena.
const viva = p => p.fase === 'rodada' || (p.fase === 'intervalo' && p.resta > INTERVALO - FESTA);

module.exports = { RODADAS, CONTAGEM, INTERVALO, criar, entrada, sentar, controlar, passo, viva };
