// Salas públicas (na lista, sem código) e privadas (fora da lista, só com código).
// Não sabe nada de rede: cada conexão é um objeto com ip, enviar(objeto), estado(bytes) e fechar(código, motivo).
const { randomInt, randomBytes } = require('node:crypto');
const Partida = require('./partida.js'), Pacote = require('../docs/pacote.js');

const LETRAS = 'CDFHJKMNPRTVWXY34679';   // sem vogal (não forma palavra) e sem os que se confundem: 0 O, 1 I L, 2 Z, 5 S, 8 B
const ARENAS = ['terreiro', 'fogueira', 'ventania'];
const FESTA = [['da', 'Paçoca'], ['da', 'Pamonha'], ['da', 'Canjica'], ['do', 'Quentão'], ['da', 'Zabumba'], ['da', 'Sanfona'], ['do', 'Xote'], ['do', 'Baião'], ['do', 'Forró'], ['do', 'Fubá'],
  ['do', 'Curau'], ['da', 'Cocada'], ['do', 'Rojão'], ['do', 'Balão'], ['do', 'Milharal'], ['da', 'Bandeirinha'], ['do', 'Triângulo'], ['da', 'Rapadura'], ['do', 'Pinhão'], ['da', 'Tapioca']];
const LIMITES = { salas: 12, conexoes: 70, porIp: 12, criarPorMinuto: 6, errosPorMinuto: 10, errosNoTotal: 300, naLista: 30, parada: 10 * 60000, volta: 45000 };
const ESTADO_A_CADA = 3;   // passos entre um estado e outro: 20 por segundo

const texto = v => (typeof v === 'string' ? v.slice(0, 200) : '');
// Só letra, número, espaço e pontuação simples; nada invisível, nada de marcação.
const limparNome = v => [...texto(v).normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._'-]/gu, '').replace(/ +/g, ' ').trim()].slice(0, 12).join('').trim();
const limparCodigo = v => texto(v).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
const bichoValido = b => Number.isInteger(b) && b >= 0 && b < 4;

function criarSalas({ agora = () => performance.now(), limites, podeComecar = () => true } = {}) {
  const L = { ...LIMITES, ...limites };
  const salas = new Map(), codigos = new Map(), fichas = new Map(), conexoes = new Map(), ips = new Map();
  let listaMudou = false, faxinou = agora();

  // Quantas vezes ainda pode; volta a encher aos poucos, em um minuto.
  function balde(max) {
    let n = max, t = agora();
    const encher = () => { const a = agora(); n = Math.min(max, n + (a - t) * max / 60000); t = a; return n; };
    return { pode: () => encher() >= 1, gasta: () => { encher(); n--; }, cheio: () => encher() >= max };
  }
  const errosDeTodos = balde(L.errosNoTotal);

  // ---------- conexões ----------
  function conectar(c) {
    let ip = ips.get(c.ip);
    if (conexoes.size >= L.conexoes || (ip && ip.n >= L.porIp)) return false;
    if (!ip) ips.set(c.ip, ip = { n: 0, criar: balde(L.criarPorMinuto), erros: balde(L.errosPorMinuto) });
    ip.n++; conexoes.set(c, { ip, pessoa: null, vendo: false, mexeu: agora() });
    return true;
  }
  function desconectar(c) {
    const i = conexoes.get(c); if (!i) return;
    conexoes.delete(c); i.ip.n--;
    const p = i.pessoa; if (!p) return;
    p.c = null; p.caiu = agora(); presenca(p);
    avisar(p.sala);
  }
  const erro = (c, por) => c.enviar({ t: 'erro', por });

  // ---------- salas ----------
  const pessoas = s => s.lugares.map(l => l.pessoa).filter(Boolean);
  const presente = p => !!p.c && !p.longe;
  const presenca = p => { if (p.sala.partida) Partida.controlar(p.sala.partida, p.lado, presente(p)); };

  function descrever(s) {
    const d = {
      id: s.id, publica: s.publica, nome: s.nome, arena: s.arena, nivel: s.nivel, fase: s.fase,
      lugares: s.lugares.map(({ bicho, pessoa: p }) => ({ bicho, gente: !!p, nome: p ? p.nome : '', ligado: !!p && presente(p) })),
      partida: s.partida ? { numero: s.partida.rodada, serie: s.partida.serie, vitorias: s.partida.vitorias, defesas: s.partida.defesas } : null,
    };
    if (!s.publica) d.codigo = s.codigo;
    return d;
  }
  // Conta a todos como a sala ficou. Quem acabou de entrar recebe junto a ficha dele, que é segredo.
  function avisar(s, chegou) {
    if (s.publica) listaMudou = true;
    const sala = descrever(s);
    for (const p of pessoas(s)) if (p.c) p.c.enviar(p === chegou ? { t: 'entrou', ficha: p.ficha, voce: p.lado, sala } : { t: 'sala', voce: p.lado, sala });
  }
  const lista = () => [...salas.values()].filter(s => s.publica && pessoas(s).some(presente))
    .map(s => ({ id: s.id, nome: s.nome, arena: s.arena, nivel: s.nivel, fase: s.fase, gente: pessoas(s).length }))
    .sort((a, b) => (a.gente > 3) - (b.gente > 3) || (a.fase === 'jogo') - (b.fase === 'jogo') || b.gente - a.gente).slice(0, L.naLista);

  function nomeDeSala() {
    const usados = new Set([...salas.values()].map(s => s.nome)), i = randomInt(FESTA.length);
    for (let n = 0; ; n++) for (let k = 0; k < FESTA.length; k++) { const f = FESTA[(i + k) % FESTA.length], nome = `Roda ${f[0]} ${f[1]}${n ? ' ' + (n + 1) : ''}`; if (!usados.has(nome)) return nome; }
  }
  function novoCodigo() { let c; do c = Array.from({ length: 5 }, () => LETRAS[randomInt(LETRAS.length)]).join(''); while (codigos.has(c)); return c; }

  // Nas públicas ninguém vê o que um estranho digitou: todo mundo ganha um apelido de festa.
  function nomear(s, escrito) {
    const usados = new Set(pessoas(s).map(p => p.nome)), nome = s.publica ? '' : limparNome(escrito);
    if (!nome) { const i = randomInt(FESTA.length); return FESTA.map((_, k) => FESTA[(i + k) % FESTA.length][1]).find(n => !usados.has(n)); }
    let r = nome; for (let n = 2; usados.has(r); n++) r = [...nome].slice(0, 10).join('').trim() + ' ' + n;
    return r;
  }
  function trocarBicho(s, lado, bicho) {
    const outro = s.lugares.findIndex(l => l.bicho === bicho);
    if (outro < 0 || outro === lado || s.lugares[outro].pessoa) return outro === lado;
    s.lugares[outro].bicho = s.lugares[lado].bicho; s.lugares[lado].bicho = bicho;
    return true;
  }
  function escolherLugar(s, bicho) {
    const livres = [0, 2, 1, 3].filter(i => !s.lugares[i].pessoa);
    if (!livres.length) return -1;
    if (!s.partida) { trocarBicho(s, livres[0], bicho); return livres[0]; }
    const naRoda = livres.filter(i => !s.partida.g.jogadores[i].fora), bons = naRoda.length ? naRoda : livres;
    return bons.find(i => s.lugares[i].bicho === bicho) ?? bons[0];
  }

  function entrarNela(c, i, s, m) {
    const lado = escolherLugar(s, m.bicho);
    if (lado < 0) return erro(c, 'cheia');
    const p = { ficha: randomBytes(16).toString('hex'), nome: nomear(s, m.nome), lado, sala: s, c, longe: false, caiu: 0 };
    s.lugares[lado].pessoa = p; fichas.set(p.ficha, p); i.pessoa = p; i.vendo = false; s.mexida = agora();
    if (s.partida) Partida.sentar(s.partida, lado, true);
    avisar(s, p);
  }
  function liberar(p) {
    const s = p.sala; fichas.delete(p.ficha); s.lugares[p.lado].pessoa = null;
    if (p.c) { const i = conexoes.get(p.c); if (i) { i.pessoa = null; i.mexeu = agora(); } }
    if (s.partida) Partida.sentar(s.partida, p.lado, false);
    if (pessoas(s).length) avisar(s); else fecharSala(s);
  }
  function fecharSala(s, por) {
    for (const p of pessoas(s)) { fichas.delete(p.ficha); if (p.c) { const i = conexoes.get(p.c); if (i) i.pessoa = null; p.c.fechar(4000, por); } }
    salas.delete(s.id); codigos.delete(s.codigo); if (s.publica) listaMudou = true;
  }

  // ---------- pedidos ----------
  const ACOES = new Map(Object.entries({
    salas(c, i) { if (i.pessoa) return; i.vendo = true; c.enviar({ t: 'salas', salas: lista() }); },
    criar(c, i, m) {
      if (i.pessoa) return;
      if (!i.ip.criar.pode()) return erro(c, 'muitas');
      if (salas.size >= L.salas) return erro(c, 'lotado');
      i.ip.criar.gasta();
      const publica = m.publica === true;   // na dúvida, privada
      const s = { id: randomBytes(6).toString('hex'), publica, codigo: publica ? null : novoCodigo(), nome: nomeDeSala(), arena: ARENAS.includes(m.arena) ? m.arena : ARENAS[0], nivel: [0, 1, 2].includes(m.nivel) ? m.nivel : 1,
        fase: 'espera', lugares: [0, 1, 2, 3].map(bicho => ({ bicho, pessoa: null })), partida: null, serie: randomInt(200), mexida: agora(), libera: 0, prox: 0, passos: 0 };
      salas.set(s.id, s); if (s.codigo) codigos.set(s.codigo, s);
      entrarNela(c, i, s, m);
    },
    entrar(c, i, m) {
      if (i.pessoa) return;
      const s = salas.get(texto(m.sala));
      if (!s || !s.publica) return erro(c, 'sumiu');   // privada responde igual a sala que não existe
      entrarNela(c, i, s, m);
    },
    codigo(c, i, m) {
      if (i.pessoa) return;
      if (!i.ip.erros.pode() || !errosDeTodos.pode()) return erro(c, 'muitas');
      const s = codigos.get(limparCodigo(m.codigo));
      if (!s) { i.ip.erros.gasta(); errosDeTodos.gasta(); return erro(c, 'codigo'); }
      entrarNela(c, i, s, m);
    },
    voltar(c, i, m) {
      if (i.pessoa) return;
      const p = fichas.get(texto(m.ficha));
      if (!p) return erro(c, 'sumiu');
      if (p.c) { const v = conexoes.get(p.c), velha = p.c; if (v) v.pessoa = null; velha.fechar(4001, 'trocou'); }
      p.c = c; p.longe = false; p.caiu = 0; i.pessoa = p; i.vendo = false; presenca(p);
      avisar(p.sala, p);
    },
    bicho(c, i, m) { const p = i.pessoa; if (p && !p.sala.partida && bichoValido(m.bicho) && trocarBicho(p.sala, p.lado, m.bicho)) avisar(p.sala); },
    ajustar(c, i, m) {
      const s = i.pessoa && i.pessoa.sala; if (!s || s.partida) return;
      if (ARENAS.includes(m.arena)) s.arena = m.arena;
      if ([0, 1, 2].includes(m.nivel)) s.nivel = m.nivel;
      avisar(s);
    },
    comecar(c, i) {
      const s = i.pessoa && i.pessoa.sala; if (!s || s.partida || agora() < s.libera) return;
      if (!podeComecar()) return erro(c, 'descanso');
      s.partida = Partida.criar({ arena: s.arena, nivel: s.nivel, gente: s.lugares.map(l => !!l.pessoa), semente: randomInt(2 ** 31), serie: (s.serie + 1) & 255 });
      s.fase = 'jogo'; s.serie = s.partida.serie; s.prox = s.vista = agora(); s.passos = 0;
      for (const p of pessoas(s)) if (!presente(p)) presenca(p);
      avisar(s);
    },
    sair(c, i) { if (!i.pessoa) return; liberar(i.pessoa); c.enviar({ t: 'saiu' }); },
    longe(c, i) { const p = i.pessoa; if (!p || p.longe) return; p.longe = true; presenca(p); avisar(p.sala); },
    perto(c, i) { const p = i.pessoa; if (!p || !p.longe) return; p.longe = false; presenca(p); avisar(p.sala); },
  }));
  function receber(c, m) {
    const i = conexoes.get(c); if (!i || !m || typeof m !== 'object') return;
    if (m.t === 'eco') { c.enviar({ t: 'eco', c: Number.isFinite(m.c) ? m.c : 0 }); return; }   // mede o atraso; não conta como atividade
    const acao = typeof m.t === 'string' && ACOES.get(m.t); if (!acao) return;
    i.mexeu = agora(); if (i.pessoa) i.pessoa.sala.mexida = i.mexeu;
    acao(c, i, m);
  }
  function receberEntrada(c, e) {
    const i = conexoes.get(c), p = i && i.pessoa; if (!p || !p.sala.partida || !e) return;
    p.sala.mexida = agora(); Partida.entrada(p.sala.partida, p.lado, e);
  }

  // ---------- relógio ----------
  function avancar() {
    const t = agora();
    for (const s of salas.values()) if (s.partida) {
      try { jogar(s, t); } catch (e) { console.error('sala com defeito:', e); fecharSala(s, 'defeito'); }
    }
    if (t - faxinou >= 500) { faxinou = t; faxina(t); }
  }
  function jogar(s, t) {
    const vendo = pessoas(s).filter(presente);
    if (!vendo.length) { s.prox = t; return; }        // ninguém olhando: congela
    s.vista = t;
    if (t - s.prox > 250) s.prox = t - 250;           // engasgou: não tenta recuperar tudo de uma vez
    while (s.prox <= t) {
      s.prox += 1000 / Pacote.TIQUES; s.passos++;
      const p = s.partida, ev = Partida.passo(p), nova = ev.some(e => e.tipo === 'rodada');
      if (nova) { s.serie = p.serie; avisar(s); }
      else if (ev.length) { const m = { t: 'ev', serie: p.serie, tique: p.tique, e: ev.map(arredondar) }; for (const q of vendo) q.c.enviar(m); }
      if (p.fase === 'acabou') { s.partida = null; s.fase = 'espera'; s.libera = t + 1000; s.mexida = t; avisar(s); return; }
      if (s.passos % ESTADO_A_CADA === 0 && Partida.viva(p)) { const b = Pacote.codificarEstado(p.g, p.tique, p.serie); for (const q of vendo) q.c.estado(b); }
    }
  }
  const duas = v => Math.round(v * 100) / 100;
  const arredondar = e => (e.x === undefined ? e : { ...e, x: duas(e.x), z: duas(e.z) });

  function faxina(t) {
    for (const s of salas.values()) {
      for (const p of pessoas(s)) if (!p.c && t - p.caiu > L.volta) liberar(p);
      // Na espera conta quem mexe; no jogo, quem olha. Uma aba esquecida não pode segurar o servidor acordado.
      if (salas.has(s.id) && t - (s.partida ? s.vista : s.mexida) > L.parada) fecharSala(s, 'parada');
    }
    for (const [c, i] of conexoes) if (!i.pessoa && t - i.mexeu > L.parada) c.fechar(4000, 'parada');
    for (const [k, v] of ips) if (!v.n && v.criar.cheio() && v.erros.cheio()) ips.delete(k);
    if (listaMudou) { listaMudou = false; const m = { t: 'salas', salas: lista() }; for (const [c, i] of conexoes) if (i.vendo && !i.pessoa) c.enviar(m); }
  }

  const numeros = () => ({ salas: salas.size, jogando: [...salas.values()].filter(s => s.partida).length, conexoes: conexoes.size });
  return { conectar, desconectar, receber, receberEntrada, avancar, numeros, espiar: () => [...salas.values()] };   // espiar: só para os testes
}

module.exports = { criarSalas, limparNome, limparCodigo };
