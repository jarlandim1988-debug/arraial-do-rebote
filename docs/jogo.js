// Junta tudo: menu, partida (quem ganhar 2 rodadas leva), teclado, toque, placar e pausa.
// A mesma tela serve para o jogo no aparelho e para o online; as salas ficam no online.js.
const Jogo = (() => {
  const $ = id => document.getElementById(id), { K } = Regras, { BICHOS } = Cena;
  const calmo = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const RODADAS = 2;
  const ARENAS = {
    terreiro: 'Só você, os tambores e uma chuva de laranjas que vai engrossando.',
    fogueira: 'Laranja que passa pelo fogo sai em brasa e custa duas vidas.',
    ventania: 'O vento entorta as laranjas. A seta no chão avisa para onde.',
  };

  // ---------- preferências ----------
  const cfg = { jogadores: 1, arena: 'terreiro', nivel: 1, bichos: [0, 1], som: true, nome: '' };
  const CHAVE = 'arraial-do-rebote';
  function validar(v) {
    if (!v || typeof v !== 'object') return;
    if (v.jogadores === 1 || v.jogadores === 2) cfg.jogadores = v.jogadores;
    if (v.arena in ARENAS) cfg.arena = v.arena;
    if ([0, 1, 2].includes(v.nivel)) cfg.nivel = v.nivel;
    if (Array.isArray(v.bichos) && v.bichos.length === 2 && v.bichos.every(b => [0, 1, 2, 3].includes(b)) && v.bichos[0] !== v.bichos[1]) cfg.bichos = v.bichos.slice();
    if (typeof v.som === 'boolean') cfg.som = v.som;
    if (typeof v.nome === 'string') cfg.nome = v.nome.slice(0, 12);
  }
  const guardar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(cfg)); } catch { /* sem armazenamento: tudo bem */ } };
  try { validar(JSON.parse(localStorage.getItem(CHAVE))); } catch { /* idem */ }

  // ---------- estado ----------
  let fase = 'menu', parado = false, g, ordem, rodada = 1, contagem = 0, ultimoNumero = '', depois = 0, acelera = 1, pronto = false;
  let vitorias = [0, 0, 0, 0], defesas = [0, 0, 0, 0], mostrarDonos = 0, avisouBrasa = false, avisouEspiga = false;
  let toque = matchMedia('(pointer:coarse)').matches;
  let arena = cfg.arena, rede = null;   // rede: a partida online do momento (veja a parte online, no fim)
  const dois = () => !rede && cfg.jogadores === 2;
  const parada = () => ({ dir: 0, alvo: null, chute: false }), mao = { 0: parada(), 2: parada() };   // o que cada pessoa está mandando fazer
  const pulso = [0, 0, 0, 0], fichas = [], soltos = [];
  const humanos = () => [true, false, cfg.jogadores === 2, false];
  const narrar = t => { $('narrador').textContent = t; };

  // Lado 0 é o jogador 1 (embaixo); lado 2 é o jogador 2 (em cima).
  function sentar() {
    const o = [cfg.bichos[0], -1, cfg.jogadores === 2 ? cfg.bichos[1] : -1, -1], resto = [0, 1, 2, 3].filter(b => !o.includes(b));
    return o.map(b => (b < 0 ? resto.shift() : b));
  }

  // ---------- menu ----------
  function retratos(j) {
    $('bichos' + j).innerHTML = BICHOS.map((b, i) => `<label style="--c:${b.cor}"><input type="radio" id="bicho${j}${b.id}" name="bicho${j}" value="${i}"><span><img src="${BICHOS_3D[b.id].retrato}" alt="${b.especie}">${b.nome}</span></label>`).join('');
  }
  function mostrarCfg() {
    for (const [n, v] of [['jogadores', cfg.jogadores], ['nivel', cfg.nivel], ['arena', cfg.arena], ['bicho0', cfg.bichos[0]], ['bicho1', cfg.bichos[1]]]) {
      const i = document.querySelector(`input[name="${n}"][value="${v}"]`); if (i) i.checked = true;
    }
    $('segundo').hidden = cfg.jogadores !== 2;
    $('tituloBicho0').textContent = cfg.jogadores === 2 ? 'Bicho do jogador 1' : 'Seu bicho';
    $('dicaArena').textContent = ARENAS[cfg.arena];
    $('teclas').innerHTML = toque
      ? (cfg.jogadores === 2 ? 'Um de cada lado do aparelho, cada um com suas setas e seu botão de chutar.' : 'Segure as setas para mover e toque em Chutar. Se preferir, arraste o dedo.')
      : (cfg.jogadores === 2 ? 'Jogador 1: <kbd>A</kbd> <kbd>D</kbd> movem, <kbd>W</kbd> chuta. Jogador 2: <kbd>←</kbd> <kbd>→</kbd> movem, <kbd>↑</kbd> chuta.' : '<kbd>←</kbd> <kbd>→</kbd> ou o mouse movem. <kbd>espaço</kbd> ou clique chuta.');
    for (const id of ['somMenu', 'somPausa']) $(id).textContent = cfg.som ? 'Som ligado' : 'Som desligado';
    $('somJogo') && ($('somJogo').innerHTML = iconeSom(), $('somJogo').setAttribute('aria-label', cfg.som ? 'Desligar o som' : 'Ligar o som'));
  }
  $('opcoes').addEventListener('change', e => {
    const { name, value } = e.target;
    if (name === 'jogadores') cfg.jogadores = +value;
    if (name === 'nivel') cfg.nivel = +value;
    if (name === 'arena') cfg.arena = value;
    if (name === 'bicho0' || name === 'bicho1') {
      const j = +name[5], outro = 1 - j;
      if (cfg.bichos[outro] === +value) cfg.bichos[outro] = cfg.bichos[j]; // já era do outro: trocam
      cfg.bichos[j] = +value;
    }
    guardar(); mostrarCfg(); som('botao');
    if (pronto) { vitrine(); enquadrar(); }
  });
  $('opcoes').addEventListener('submit', e => { e.preventDefault(); if (pronto) novaPartida(); });

  function vitrine(outraOrdem, outraArena) {
    fase = 'menu'; parado = false; acelera = 1; rede = null; ordem = outraOrdem || sentar(); arena = outraArena || cfg.arena;
    g = Regras.criar({ arena, humanos: [false, false, false, false], nivel: 2, semente: Math.random() * 1e9, vitrine: true });
    g.t = 26; // já começa animado
    Cena.montar(ordem, arena);
  }
  // Os painéis (menu, lista de salas, sala de espera) aparecem sobre a mesma vitrine, um por vez.
  function painel(id) {
    limparAvisos(); $('placar').hidden = $('pausa').hidden = $('fim').hidden = true;
    for (const p of document.querySelectorAll('.painel')) p.hidden = p.id !== id;
    document.body.className = toque ? 'toque' : '';
    Som.abafar(false); Som.andamento = 106; enquadrar();
  }
  function abrirMenu() {
    vitrine(); mostrarCfg(); painel('menu');
  }

  // ---------- partida ----------
  function novaPartida() {
    Som.acordar(); Som.ligar(cfg.som);
    vitorias = [0, 0, 0, 0]; defesas = [0, 0, 0, 0]; rodada = 1; ordem = sentar();
    novaRodada();
  }
  function novaRodada() {
    rede = null; arena = cfg.arena;
    g = Regras.criar({ arena, humanos: humanos(), nivel: cfg.nivel, semente: Math.random() * 1e9 });
    prepararRodada();
  }
  function prepararRodada() {
    Cena.montar(ordem, arena);
    fase = 'contagem'; contagem = 2.8; ultimoNumero = ''; acelera = 1; parado = false; depois = 0; mostrarDonos = 4.6;
    limparAvisos();
    for (const p of document.querySelectorAll('.painel')) p.hidden = true;
    $('pausa').hidden = $('fim').hidden = true; $('placar').hidden = false;
    document.body.className = 'jogando' + (toque ? ' toque' : '') + (dois() ? ' dois' : '');
    montarPlacar(); enquadrar(); teclas.clear(); soltarSetas(); Object.assign(mao[0], parada()); Object.assign(mao[2], parada()); $('tela').focus({ preventScroll: true });
    Som.abafar(false); Som.tocarMusica(116, true);
    narrar(`Rodada ${rodada}. ${ARENAS[arena]}`);
  }

  const iconeSom = () => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.500V5.500L7.500 9.500z"/>${cfg.som ? '<path d="M15.500 9a4.200 4.200 0 0 1 0 6M18.300 6.500a8 8 0 0 1 0 11"/>' : '<path d="m16 9.500 5 5m0-5-5 5"/>'}</svg>`;
  function montarPlacar() {
    $('placar').innerHTML = [0, 1, 2, 3].map(s => { const b = BICHOS[ordem[s]]; return `<div class="ficha" id="ficha${s}" style="--c:${b.cor}"><img src="${BICHOS_3D[b.id].retrato}" alt="${b.nome}"><div>${b.nome}<small></small></div><strong></strong><span class="trofeus">${'<i></i>'.repeat(vitorias[s])}</span></div>`; }).join('')
      + `<button class="icone" id="somJogo" type="button">${iconeSom()}</button><button class="icone" id="pausar" type="button" aria-label="Pausar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.500 5.500v13M15.500 5.500v13"/></svg></button>`;
    fichas.length = 0; for (let s = 0; s < 4; s++) fichas.push({ el: $('ficha' + s), vidas: -1 });
    $('somJogo').onclick = trocarSom; $('pausar').onclick = () => pausar(true); mostrarCfg(); escreverNomes(); placar();
  }
  // Nome de quem está em cada lado. Vem de outras pessoas no online, então entra sempre como texto puro.
  const quem = s => (rede ? (s === 0 ? 'Você' : rede.nomes[s] || 'Computador') : s === 0 ? (dois() ? 'Jogador 1' : 'Você') : s === 2 && dois() ? 'Jogador 2' : 'Computador');
  const deGente = s => (rede ? s === 0 || !!rede.nomes[s] : g.jogadores[s].humano);
  function escreverNomes() { for (let s = 0; s < 4; s++) $('ficha' + s).querySelector('small').textContent = quem(s); }
  function placar() {
    g.jogadores.forEach((p, s) => {
      const f = fichas[s]; if (!f || f.vidas === p.vidas) return;
      if (f.vidas >= 0) { const c = p.vidas < f.vidas ? 'levou' : 'ganhou'; f.el.classList.remove('levou', 'ganhou'); void f.el.offsetWidth; f.el.classList.add(c); }
      f.vidas = p.vidas; f.el.querySelector('strong').textContent = p.vidas; f.el.classList.toggle('fora', p.fora);
    });
  }

  // ---------- avisos ----------
  function limparAvisos() {
    $('conta').hidden = true; $('faixa').hidden = true;
    for (const e of document.querySelectorAll('.solto,.etiqueta')) e.remove();
    soltos.length = 0;
  }
  function soltar(texto, x, y, z, cor) {
    const e = document.createElement('div'); e.className = 'solto' + (texto.length > 3 ? ' dica-jogo' : ''); e.innerHTML = '<b></b>'; e.firstChild.textContent = texto; e.style.color = cor;
    $('avisos').append(e); soltos.push({ e, x, y, z, t: 1 }); posicionar(e, Cena.naTela(x, y, z));
  }
  let teto = 0;   // onde o placar termina
  const posicionar = (e, p, vira) => { e.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)${vira ? ' rotate(180deg)' : ''}`; };
  function atualizarAvisos(dt) {
    for (let i = soltos.length - 1; i >= 0; i--) { const s = soltos[i]; s.t -= dt; if (s.t <= 0) { s.e.remove(); soltos.splice(i, 1); } else posicionar(s.e, Cena.naTela(s.x, s.y, s.z)); }
    // Etiqueta de quem é quem, só no começo da rodada.
    const mostra = mostrarDonos > 0 && (fase === 'contagem' || fase === 'rodada');
    if (!parado) mostrarDonos -= dt;
    for (let s = 0; s < 4; s++) {
      let e = $('dono' + s);
      if (!mostra || !deGente(s) || g.jogadores[s].fora) { e && e.remove(); continue; }
      if (!e) { e = document.createElement('div'); e.id = 'dono' + s; e.className = 'etiqueta'; $('avisos').append(e); }
      if (e.textContent !== quem(s)) e.textContent = quem(s);
      const onde = Cena.doCarrinho(s, 5.2); onde.y = Math.max(onde.y, teto + 18);   // nunca em cima do placar
      posicionar(e, onde, s === 2 && toque && dois()); // no toque, o jogador 2 lê do outro lado
    }
  }
  function faixa(texto, botao, acao) {
    $('faixa').innerHTML = '<span></span>' + (botao ? '<button type="button"></button>' : '');
    $('faixa').firstChild.textContent = texto; $('faixa').hidden = false;
    if (botao) { const b = $('faixa').lastChild; b.textContent = botao; b.onclick = acao; }
  }

  function som(nome) { if (cfg.som) Som.fx(nome); }
  function trocarSom() { cfg.som = !cfg.som; guardar(); Som.acordar(); Som.ligar(cfg.som); if (cfg.som) Som.tocarMusica(); mostrarCfg(); }
  $('somMenu').onclick = $('somPausa').onclick = trocarSom;
  if (!document.fullscreenEnabled) { $('telaCheia').hidden = true; $('somMenu').parentElement.style.gridTemplateColumns = '1fr'; }
  $('telaCheia').onclick = () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); p && p.catch && p.catch(() => { $('telaCheia').hidden = true; }); };
  document.addEventListener('fullscreenchange', () => { $('telaCheia').textContent = document.fullscreenElement ? 'Sair da tela cheia' : 'Tela cheia'; });

  // ---------- o que acontece no jogo vira som, efeito e placar ----------
  function reagir(e) {
    Cena.efeito(e);
    if (fase === 'menu') return;
    const nome = e.lado === undefined ? '' : BICHOS[ordem[e.lado]].nome;
    switch (e.tipo) {
      case 'rebate': som(e.forte ? 'chute' : 'rebate'); break;
      case 'gol':
        som(e.n > 1 ? 'brasa' : 'gol'); soltar('−' + e.n, e.x, 2.2, e.z, e.n > 1 ? '#ff8a3c' : '#fff1d6');
        if ((rede ? e.lado === 0 : g.jogadores[e.lado].humano) && navigator.vibrate) navigator.vibrate(e.n > 1 ? 90 : 45); break;
      case 'espiga': som('espiga'); soltar('+1', e.x, 2.4, e.z, '#ffd94a'); break;
      case 'lance':
        som('lance');
        if (e.item === 'espiga' && !avisouEspiga) { avisouEspiga = true; soltar('Pegue o milho: +1 vida', 0, 1.5, 0, '#ffd94a'); }
        break;
      case 'fogo': som('fogo'); if (!avisouBrasa) { avisouBrasa = true; soltar('Em brasa: vale 2', 0, 4, 0, '#ff8a3c'); } break;
      case 'fora':
        som('fora'); narrar(`${nome} saiu da roda.`);
        if (rede) { if (e.lado === 0) { faixa('Você saiu da roda. A rodada continua com quem ficou.'); enquadrar(); } break; }
        defesas[e.lado] += g.jogadores[e.lado].defesas;
        if (!g.acabou && acelera === 1 && g.jogadores.every(p => !p.humano || p.fora)) { // só sobrou computador
          acelera = 3; faixa(`${dois() ? 'Os dois saíram' : 'Você saiu'} da roda. Acelerando até o fim.`, 'Pular', pular); enquadrar();
        }
        break;
      case 'fim': if (rede) encerrarOnline(e); else encerrar(); break;
      case 'tambor': case 'feno': case 'choque': case 'mira': case 'vento': som(e.tipo); break;
    }
  }
  function pular() {
    for (let i = 0; i < 120 * 400 && !g.acabou; i++) {
      Regras.passo(g, 1 / 120);
      for (const e of g.eventos.splice(0)) { if (e.tipo === 'fora') { Cena.derrubarFeno(e.lado, true); defesas[e.lado] += g.jogadores[e.lado].defesas; } if (e.tipo === 'fim') { Cena.efeito(e); encerrar(); } }
    }
    placar();
  }
  function encerrar() {
    vitorias[g.vencedor]++; defesas[g.vencedor] += g.jogadores[g.vencedor].defesas;
    festejar(g.vencedor, g.jogadores.map(p => p.lugar));
  }
  let vencedor = 0, lugares = [];
  function festejar(lado, novosLugares) {
    vencedor = lado; lugares = novosLugares; fase = 'fim'; depois = 1.7; acelera = 1; $('faixa').hidden = true;
    fichas[lado].el.querySelector('.trofeus').innerHTML = '<i></i>'.repeat(vitorias[lado]);
    som('fim'); Som.abafar(true);
  }
  function mostrarFim() {
    const s = vencedor, b = BICHOS[ordem[s]], campeao = vitorias[s] >= RODADAS, falta = RODADAS - vitorias[s], dono = rede && s !== 0 && rede.nomes[s] ? rede.nomes[s] : b.nome;
    $('tituloFim').textContent = rede && s === 0 ? (campeao ? 'Você leva o arraial!' : 'A rodada é sua!') : campeao ? `${dono} leva o arraial!` : `Deu ${dono}!`;
    $('textoFim').textContent = (rede && rede.semGente ? 'Só sobrou computador na roda. ' : '') + (campeao ? `Partida decidida em ${rodada} rodadas.` : rede && s === 0 ? 'Falta 1 rodada para você levar a partida.' : `Falta ${falta} rodada para ${dono} levar a partida.`);
    const cs = [0, 1, 2, 3].sort((a, c) => vitorias[c] - vitorias[a] || lugares[a] - lugares[c]);
    $('linhas').innerHTML = cs.map(i => { const q = BICHOS[ordem[i]]; return `<li><img src="${BICHOS_3D[q.id].retrato}" alt=""><span class="dono">${q.nome}</span><span class="trofeus" role="img" aria-label="${vitorias[i]} de ${RODADAS} rodadas">${[0, 1].map(n => `<i class="${n < vitorias[i] ? '' : 'vazio'}"></i>`).join('')}</span><span>${defesas[i]}<br>defesa${defesas[i] === 1 ? '' : 's'}</span></li>`; }).join('');
    if (rede) cs.forEach((i, k) => { $('linhas').children[k].querySelector('.dono').textContent = BICHOS[ordem[i]].nome + (deGente(i) ? ' · ' + quem(i) : ''); });
    $('proxima').disabled = !!rede && !campeao; $('voltarMenu').textContent = !rede ? 'Voltar ao menu' : campeao ? 'Voltar para a sala' : 'Sair da sala';
    $('proxima').textContent = campeao ? 'Jogar de novo' : rede ? '' : 'Próxima rodada';
    $('proxima').onclick = () => { som('botao'); if (rede) rede.comecar(); else if (campeao) novaPartida(); else { rodada++; novaRodada(); } };
    $('voltarMenu').onclick = () => { if (!rede) abrirMenu(); else if (campeao) rede.verSala(); else rede.sair(); };
    // No online o foco fica no cartão: quem ainda está apertando espaço para chutar não pode sair da sala nem recomeçar para todos.
    document.body.classList.add('cartao'); $('fim').hidden = false; enquadrar(); (rede ? $('fim').querySelector('.caixa') : $('proxima')).focus({ preventScroll: true });
    narrar($('tituloFim').textContent + ' ' + $('textoFim').textContent);
  }
  $('sair').onclick = () => { if (rede) rede.sair(); else abrirMenu(); };
  $('recomecar').onclick = novaPartida;
  $('continuar').onclick = () => pausar(false);

  function pausar(sim) {
    if (sim && !(fase === 'rodada' || fase === 'contagem')) return;
    parado = sim && !rede; $('pausa').hidden = !sim; if (!sim) Som.acordar(); Som.abafar(sim); teclas.clear(); soltarSetas();
    $('tituloPausa').textContent = rede ? 'A partida continua' : 'Pausado'; $('recomecar').hidden = !!rede; $('sair').textContent = rede ? 'Sair da sala' : 'Sair para o menu';
    $('atraso').hidden = !rede; if (rede) $('atraso').textContent = `Atraso da internet: ${Math.round(rede.atraso() * 1000)} ms`;
    if (sim) $('continuar').focus({ preventScroll: true }); else $('tela').focus({ preventScroll: true });
  }
  addEventListener('blur', () => { if (!rede) pausar(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && !rede) pausar(true); });

  // ---------- teclado ----------
  const teclas = new Set();
  const emJogo = () => (fase === 'rodada' || fase === 'contagem') && $('pausa').hidden;
  const JOGO = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'Enter', 'NumpadEnter']);
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target.matches && e.target.matches('input:not([type=radio])'))) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { pausar($('pausa').hidden); return; }
    if (e.code === 'KeyM' && !e.repeat) { trocarSom(); return; }
    if (!emJogo() || !JOGO.has(e.code)) return;
    if (e.target.closest && e.target.closest('button') && (e.code === 'Enter' || e.code === 'Space')) return;
    e.preventDefault(); teclas.add(e.code);
    for (const s of [0, 2]) if (dirDe(s)) mao[s].alvo = null;
  });
  addEventListener('keyup', e => teclas.delete(e.code));
  const tem = (...c) => c.some(k => teclas.has(k));
  function dirDe(s) {
    const so = !dois(), esq = s === 2 ? !so && tem('ArrowLeft') : tem('KeyA') || (so && tem('ArrowLeft')), dir = s === 2 ? !so && tem('ArrowRight') : tem('KeyD') || (so && tem('ArrowRight'));
    return (dir ? 1 : 0) - (esq ? 1 : 0);
  }
  function chutaDe(s) {
    if (dois()) return s === 0 ? tem('KeyW', 'Space') : tem('ArrowUp', 'Enter', 'NumpadEnter');
    return s === 0 && tem('KeyW', 'Space', 'ArrowUp', 'Enter', 'NumpadEnter');
  }
  function lerMao(s, dt) {
    const m = mao[s], p = g.jogadores[s]; m.dir = dirDe(s) || daSeta(s, dt); if (m.dir) m.alvo = null;
    m.chute = chutaDe(s) || pulso[s] > 0; pulso[s] = Math.max(0, pulso[s] - dt);
    if (m.chute && p.chuteT < 0 && !p.fora && fase === 'rodada') som('avanco');
    return m;
  }
  function lerEntrada(dt) { for (const s of [0, 2]) if (g.jogadores[s].humano) Object.assign(g.jogadores[s].entrada, lerMao(s, dt)); }

  // ---------- toque e mouse ----------
  const dedos = new Map(), tela = $('tela');
  // Ponto do trilho do carrinho que fica na mesma coluna da tela que o dedo.
  function noTrilho(px, s) {
    const z = Regras.N[s][1] * K.carroD, a = Cena.naTela(0, 0.6, z).x, b = Cena.naTela(1, 0.6, z).x;
    return (px - a) / (b - a);
  }
  const donoDe = y => (dois() && y < innerHeight / 2 ? 2 : 0);
  function modoToque() { if (toque) return; toque = true; document.body.classList.add('toque'); mostrarCfg(); enquadrar(); }
  tela.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') modoToque();
    if (!emJogo()) return;
    e.preventDefault(); tela.focus({ preventScroll: true });
    try { tela.setPointerCapture(e.pointerId); } catch { /* ponteiro já solto */ }
    const s = donoDe(e.clientY);
    if (e.pointerType === 'mouse') { if (!dois()) pulso[0] = 0.05; return; }
    const d = { s, x: e.clientX, y: e.clientY, t: e.timeStamp, solto: innerWidth / innerHeight >= 1.2, u: g.jogadores[s].u };
    dedos.set(e.pointerId, d);
    if (!d.solto) mao[s].alvo = noTrilho(e.clientX, s);
  });
  tela.addEventListener('pointermove', e => {
    if (!emJogo()) return;
    if (e.pointerType === 'mouse') { if (!dois() && !dirDe(0)) mao[0].alvo = noTrilho(e.clientX, 0); return; }
    const d = dedos.get(e.pointerId); if (!d) return;
    // Em pé, o carrinho fica embaixo do dedo. Deitado, o polegar arrasta de onde estiver.
    mao[d.s].alvo = d.solto ? Math.max(-K.maxU, Math.min(K.maxU, d.u + (noTrilho(e.clientX, d.s) - noTrilho(d.x, d.s)) * 1.5)) : noTrilho(e.clientX, d.s);
  });
  const soltou = e => {
    const d = dedos.get(e.pointerId); if (!d) return; dedos.delete(e.pointerId);
    if (e.type === 'pointerup' && e.timeStamp - d.t < 220 && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 14) pulso[d.s] = 0.06;
  };
  tela.addEventListener('pointerup', soltou); tela.addEventListener('pointercancel', soltou);
  tela.addEventListener('contextmenu', e => e.preventDefault());
  [['chute0', 0], ['chute1', 2]].forEach(([id, s]) => {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (emJogo()) pulso[s] = 0.06; b.classList.add('apertado'); });
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(t, () => b.classList.remove('apertado'));
    b.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  });

  // Setas na tela: valem enquanto houver um dedo nelas, e deslizar para o outro lado inverte sem levantar.
  // Conta o lado da tela, não o botão: assim serve também para o par do jogador 2, que está de cabeça para baixo.
  const setas = { 0: { caixa: $('mover0'), dedos: new Map(), lado: 0, resta: 0 }, 2: { caixa: $('mover1'), dedos: new Map(), lado: 0, resta: 0 } };
  function acender(s) {
    const q = setas[s], d = q.dedos.size ? q.lado : 0;
    [...q.caixa.children].forEach((b, i) => b.classList.toggle('apertado', d !== 0 && (i === 1) === (s === 2 ? d < 0 : d > 0)));
  }
  function daSeta(s, dt) {
    const q = setas[s], vale = q.dedos.size || q.resta > 0;   // o toque mais rápido, que cabe entre dois quadros, ainda dá um passinho
    q.resta = Math.max(0, q.resta - dt); return vale ? q.lado : 0;
  }
  function soltarSetas() { for (const s of [0, 2]) { setas[s].dedos.clear(); setas[s].resta = 0; acender(s); } }
  for (const s of [0, 2]) {
    const q = setas[s], c = q.caixa;
    const olhar = e => {
      const b = c.getBoundingClientRect(), x = e.clientX - (b.left + b.right) / 2;
      if (Math.abs(x) > 5 || !q.dedos.has(e.pointerId)) q.dedos.set(e.pointerId, x < 0 ? -1 : 1);
      q.lado = q.dedos.get(e.pointerId); acender(s);
    };
    c.addEventListener('pointerdown', e => { e.preventDefault(); olhar(e); q.resta = 0.07; });
    c.addEventListener('pointermove', e => { if (q.dedos.has(e.pointerId)) olhar(e); });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('touchstart', e => e.preventDefault(), { passive: false });   // sem lupa, zoom nem "voltar" do iPhone ao deslizar
    for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (q.dedos.delete(e.pointerId)) { for (const d of q.dedos.values()) q.lado = d; acender(s); } });
  }

  // ---------- enquadramento ----------
  function enquadrar(ja) {
    const W = innerWidth, H = innerHeight, m = 10;
    let r = { x: m, y: m, w: W - 2 * m, h: H - 2 * m }, comDois = dois() && fase !== 'menu';
    if (fase === 'menu') {
      const b = (document.querySelector('.painel:not([hidden])') || $('menu')).getBoundingClientRect();
      if (b.width < W * 0.9) { r.x = b.right + m; r.w = W - r.x - m; } else r.h = b.top - 2 * m;
    } else {
      const emPe = toque && W / H < 1.2;
      teto = $('placar').getBoundingClientRect().bottom;
      const topo = emPe && comDois ? $('chute1').getBoundingClientRect().bottom + 6 : teto + 12;
      let baixo = emPe ? H - $('chute0').getBoundingClientRect().top + 6 : 12;
      if (!$('faixa').hidden) baixo = Math.max(baixo, H - $('faixa').getBoundingClientRect().top + 8);
      r.y = topo; r.h = H - topo - baixo;
      if (toque && !emPe) { // deitado: a arena fica entre os botões
        const bs = [...document.querySelectorAll('.mover,.chute')].map(e => e.getBoundingClientRect()).filter(b => b.width);
        r.x = Math.max(m, ...bs.filter(b => b.left < W / 2).map(b => b.right + 10)); r.w = Math.min(W - m, ...bs.filter(b => b.left >= W / 2).map(b => b.left - 10)) - r.x;
      }
      if (!$('fim').hidden) { // o cartão do resultado fica ao lado (ou embaixo) da arena, nunca em cima do vencedor
        const c = $('fim').querySelector('.caixa').getBoundingClientRect(), deLado = matchMedia('(min-width:680px) and (min-aspect-ratio:9/10)').matches;   // a mesma regra do index.html
        if (deLado) { r.x = m; r.w = c.left - 2 * m; r.h = H - topo - 12; } else r.h = c.top - topo - m;
      }
    }
    r.w = Math.max(80, r.w); r.h = Math.max(80, r.h);
    const a = Math.max(0, Math.min(1, (1.35 - r.w / r.h) / 0.45)), grau = fase === 'menu' ? 46 + 12 * a : comDois ? 68 : 57 + 9 * a;
    Cena.enquadrar({ ...r, elev: grau * Math.PI / 180, balanco: fase === 'menu' ? 0.2 : 0, ja: ja === true });
  }
  new ResizeObserver(() => { if (pronto) enquadrar(true); }).observe(document.documentElement);

  // Celular às vezes derruba o contexto 3D (memória, aba no fundo): pausa e, quando ele volta, remonta a cena.
  let semVideo = false;
  tela.addEventListener('webglcontextlost', e => { e.preventDefault(); semVideo = true; pausar(true); });
  tela.addEventListener('webglcontextrestored', async () => {
    await Cena.iniciar(tela, { calmo }); Cena.montar(ordem, arena);
    if (fase !== 'menu') g.jogadores.forEach((p, s) => { if (p.fora) Cena.derrubarFeno(s, true); });
    enquadrar(true); semVideo = false;
  });

  // ---------- laço principal ----------
  let antes = 0;
  function quadro(agora) {
    requestAnimationFrame(quadro);
    const real = (agora - antes) / 1000; antes = agora;
    if (real <= 0 || semVideo) return;
    const dt = Math.min(0.05, real);
    if (real < 0.3) Cena.medir(real * 1000);
    avancar(dt, real);
    Cena.quadro(g, dt, { parado, vitrine: fase === 'menu' });
    atualizarAvisos(parado ? 0 : dt);
  }
  function avancar(dt, real = dt) {
    if (parado) return;
    if (rede) return avancarOnline(Math.min(0.5, real));
    if (fase === 'contagem' || contagem > 0) { contagem -= dt; contar(); }
    if (fase === 'contagem') return;
    if (fase === 'rodada') { lerEntrada(dt); Som.andamento = Math.min(138, 116 + g.t * 0.22); }
    const n = Math.ceil(dt * acelera * 120);
    for (let i = 0; i < n; i++) { Regras.passo(g, dt * acelera / n); for (const e of g.eventos.splice(0)) reagir(e); }
    if (fase !== 'menu') placar();
    if (fase === 'fim' && depois > 0) { depois -= dt; if (depois <= 0) mostrarFim(); }
  }
  // Mostra 3, 2, 1, Já! conforme o tempo que falta; no "Já!" a rodada está valendo.
  function contar() {
    if (fase === 'contagem') {
      const n = contagem > 2.1 ? '3' : contagem > 1.4 ? '2' : contagem > 0.7 ? '1' : 'Já!';
      if (n !== ultimoNumero) {
        ultimoNumero = n; som(n === 'Já!' ? 'ja' : 'conta'); $('conta').hidden = false;
        $('conta').innerHTML = '<b></b>' + (n === '3' || n === '2' || n === '1' ? '<p></p>' : '');
        $('conta').firstChild.textContent = n; if ($('conta').children[1]) $('conta').children[1].textContent = rodada === 1 ? ARENAS[arena] : `Rodada ${rodada}`;
      }
      if (n === 'Já!') fase = 'rodada';
    }
    if (contagem <= 0) $('conta').hidden = true;
  }

  // ---------- partida online ----------
  // O servidor manda; a previsão (previsao.js) adianta. Aqui quem joga é sempre o lado 0, embaixo.
  // r: { arena, nivel, serie, numero, ordem, nomes, vitorias, defesas, atraso(), mandar(comando), comecar(), verSala(), sair() }
  function rodadaOnline(r) {
    const mesma = rede && rede.serie === r.serie && fase !== 'menu';   // voltou de uma queda no meio da mesma rodada
    rede = r; arena = r.arena; ordem = r.ordem; rodada = r.numero; vitorias = r.vitorias; defesas = r.defesas; r.chegando = true; r.semGente = false; novaPrevisao();
    if (mesma) { semSinal(false); escreverNomes(); return; }
    g = Regras.criar({ arena, nivel: r.nivel, humanos: [0, 1, 2, 3].map(deGente), previsao: true });
    prepararRodada(); Som.ligar(cfg.som);
  }
  const novaPrevisao = () => { rede.previsao = Previsao.criar(rede); };
  function avancarOnline(dt) {
    const p = rede.previsao, { enviar, eventos } = Previsao.avancar(p, performance.now() / 1000, rede.atraso(), emJogo() ? lerMao(0, dt) : parada(), dt), v = Previsao.vista(p);
    for (const c of enviar) rede.mandar(c);
    if (v) {
      g = v;
      if (rede.chegando) { rede.chegando = false; g.jogadores.forEach((j, s) => { if (j.fora) Cena.derrubarFeno(s, true); }); if (p.tempo > 0) { fase = fase === 'fim' ? 'fim' : 'rodada'; contagem = 0; $('conta').hidden = true; } }
      if (fase === 'contagem' || contagem > 0) { contagem = 0.7 - p.tempo / Pacote.TIQUES; contar(); }
      if (fase === 'rodada') Som.andamento = Math.min(138, 116 + g.t * 0.22);
      for (const e of eventos) reagir(e);
      placar();
    }
    if (fase !== 'fim') return;
    rede.proxima -= dt;
    if (depois > 0) { depois -= dt; if (depois <= 0) mostrarFim(); }
    if ($('proxima').disabled) $('proxima').textContent = `Próxima em ${Math.max(1, Math.ceil(rede.proxima))}`;
  }
  function encerrarOnline(e) {
    vitorias = e.vitorias; defesas = e.defesas; rede.semGente = e.semGente; rede.proxima = 7; rede.previsao.livre = true;
    festejar(e.lado, e.lugares);
  }
  function semSinal(sim) {
    if (sim) faixa('A internet caiu. Tentando voltar para a sala.', 'Sair', () => rede && rede.sair()); else if (!$('faixa').hidden) $('faixa').hidden = true;
    if (pronto) enquadrar();
  }

  // ---------- começo ----------
  async function comecar() {
    try {
      retratos(0); retratos(1); mostrarCfg();
      await Cena.iniciar(tela, { calmo });
    } catch (e) {
      console.error(e);
      if (typeof BICHOS_3D !== 'undefined') falhou('Este aparelho ou navegador não conseguiu abrir gráficos 3D (WebGL). Tente em outro navegador.');
      return;
    }
    pronto = true; vitrine(); enquadrar(true); andou(100);
    $('jogar').disabled = $('jogarOnline').disabled = false; $('textoJogar').textContent = 'Jogar'; $('barra').style.opacity = 0;
    requestAnimationFrame(t => { antes = t; requestAnimationFrame(quadro); });
    return true;
  }
  // Para depurar pelo console: arraial.jogo(), arraial.avancar(segundos), arraial.passo(duração de um quadro)
  window.arraial = { jogo: () => g, fase: () => fase, avancar: s => { for (let i = 0; i < s * 60; i++) avancar(1 / 60); }, passo: avancar };
  return {
    cfg, guardar, ARENAS, som, narrar, vitrine, painel, abrirMenu, retratos: () => BICHOS.map(b => ({ ...b, retrato: BICHOS_3D[b.id].retrato })),
    acordarSom: () => { Som.acordar(); Som.ligar(cfg.som); }, rodadaOnline, novaPrevisao: () => { if (rede) novaPrevisao(); }, previsao: () => rede && rede.previsao, acontecer: e => { if (rede) reagir(e); },
    renomear: nomes => { if (rede) { rede.nomes = nomes; if (fase !== 'menu') escreverNomes(); } }, semSinal, emPartida: () => !!rede && fase !== 'menu', enquadrar, comecar: comecar(),
  };
})();
