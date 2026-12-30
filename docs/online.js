// As telas do jogo online: lista de salas públicas, código da privada, criar sala e sala de espera.
// Tudo que vem de outra pessoa (nome) entra na página com textContent, nunca como HTML.
(() => {
  const $ = id => document.getElementById(id), NOMES = { terreiro: 'Terreiro', fogueira: 'Fogueira', ventania: 'Ventania' }, NIVEL = ['fácil', 'médio', 'difícil'];
  const AVISOS = {
    codigo: 'Esse código não abre nenhuma sala. Confira com quem criou.', muitas: 'Foram muitas tentativas seguidas. Espere 1 minuto.', cheia: 'Essa sala já está com 4 pessoas.', sumiu: 'Essa sala já fechou.',
    lotado: 'O servidor está cheio agora. Tente daqui a pouco.', descanso: 'O servidor já jogou demais e está descansando. Tente mais tarde.', origem: 'Esta cópia do jogo ainda não tem um servidor de salas próprio.', versao: 'Saiu uma versão nova do jogo. Atualize a página para jogar online.', parada: 'A sala ficou 10 minutos parada e fechou.', defeito: 'Deu um problema nessa sala e ela fechou.',
    trocou: 'Você abriu esta sala em outra aba.', excesso: 'A conexão foi encerrada pelo servidor.', 'sem-servidor': 'Não deu para falar com o servidor. Confira a internet e tente de novo.', fechou: 'O servidor encerrou a conexão.',
  };
  const FICHA = 'arraial-ficha', { cfg } = Jogo, bichos = Jogo.retratos();
  let rede = null, sala = null, voce = 0, serie = -1, tela = '', pendente = null, publica = false, demora = 0, volta = false, guarda = 0;

  const endereco = () => document.querySelector('meta[name=salas]').content || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/salas`;
  const avisar = (id, texto, ruim) => { const e = $(id); e.textContent = texto || ''; e.classList.toggle('ruim', !!ruim); e.hidden = !texto; };

  // ---------- ligação ----------
  // O andamento da ligação aparece na tela em que a pessoa estiver. Os botões continuam valendo: o pedido espera a vez.
  function contar(texto) { for (const id of ['recadoLista', 'recadoCriar']) avisar(id, texto); }
  function ligar(ficha) {
    if (rede) rede.desligar();
    rede = Rede.criar({ endereco: endereco(), ficha, carta, mudou, estado: b => { const p = Jogo.previsao(), e = p && Pacote.lerEstado(b); if (e) Previsao.receber(p, Pacote.girar(e, voce), performance.now() / 1000); } });
    rede.ligar();
  }
  function mudou(situacao, por) {
    clearTimeout(demora);
    if (situacao === 'ligando') {
      contar(volta ? 'Voltando para a sala…' : 'Conectando…');
      demora = setTimeout(() => contar('Acordando o servidor. Na primeira vez pode levar 1 minuto.'), 3500);
    } else if (situacao === 'ligada') {
      contar('');
      if (rede.ficha()) return;                         // está voltando: a resposta traz a sala
      if (pendente) { const [t, r] = pendente; pendente = null; rede.dizer(t, r); } else rede.dizer('salas');
    } else if (situacao === 'voltando') {
      if (Jogo.emPartida()) Jogo.semSinal(true); else avisar('recadoSala', 'A internet caiu. Tentando voltar…', true);
    } else {
      esquecer(); if (volta && por !== 'versao') { volta = false; return fechar(); }
      pendente = null; mostrarLista(); ocupar(false); $('corpoLista').hidden = $('abrirCriar').hidden = true; $('denovo').hidden = false; $('denovo').textContent = por === 'versao' ? 'Atualizar a página' : 'Tentar de novo';
      $('denovo').onclick = () => { if (por === 'versao') location.reload(); else abrir(); }; avisar('recadoLista', AVISOS[por] || AVISOS.fechou, true);
    }
  }
  function carta(m) {
    if (m.t === 'salas') listar(m.salas);
    else if (m.t === 'entrou' || m.t === 'sala') atualizar(m);
    else if (m.t === 'ev') { if (m.serie === serie) for (const e of m.e) Jogo.acontecer(Pacote.girarEvento(e, voce)); }
    else if (m.t === 'saiu') { esquecer(); mostrarLista(); rede.dizer('salas'); }
    else if (m.t === 'erro') errou(m.por);
  }
  function errou(por) {
    ocupar(false);
    if (volta) { volta = false; esquecer(); return fechar(); }   // recarregou a página e a sala já não existe: menu normal
    if (sala && por === 'descanso') { mostrarSala(); return avisar('recadoSala', AVISOS.descanso, true); }
    if (sala && por === 'sumiu') { esquecer(); mostrarLista(); }
    if (tela === 'criar') return avisar('recadoCriar', AVISOS[por], true);
    if (tela !== 'lista') mostrarLista();
    if (por === 'codigo' || por === 'muitas') { avisar('recadoCodigo', AVISOS[por], true); $('codigo').select(); } else avisar('recadoLista', AVISOS[por], true);
    rede.dizer('salas');
  }
  const pedir = (t, r) => { Jogo.acordarSom(); ocupar(true);   // um pedido por vez
    if (rede && rede.situacao === 'ligada') rede.dizer(t, r); else { pendente = [t, r]; if (!rede || rede.situacao === 'desligada') ligar(); } };
  function ocupar(sim) { for (const b of document.querySelectorAll('#online button[data-pede]')) b.disabled = sim; }

  // Recarregou a página sem querer? A ficha guardada nesta aba leva de volta para o mesmo lugar.
  function guardar() { clearInterval(guarda); const g = () => { try { sessionStorage.setItem(FICHA, JSON.stringify([rede.ficha(), Date.now()])); } catch { /* sem armazenamento */ } }; g(); guarda = setInterval(g, 5000); }
  function esquecer() { sala = null; serie = -1; clearInterval(guarda); try { sessionStorage.removeItem(FICHA); } catch { /* idem */ } }

  // ---------- telas ----------
  function mostrar(qual) {
    tela = qual; for (const f of document.querySelectorAll('#online .folha')) f.hidden = f.id !== 'on-' + qual;
    Jogo.painel('online'); const t = $('on-' + qual).querySelector('h1'); t.focus({ preventScroll: true }); $('on-' + qual).querySelector('.rola').scrollTop = 0;
  }
  function abrir() {
    Jogo.acordarSom(); mostrarLista(); listar(null);
    if (rede && rede.situacao === 'ligada') rede.dizer('salas'); else ligar();
  }
  function fechar() { pendente = null; volta = false; tela = ''; if (rede) { rede.desligar(); rede = null; } esquecer(); Jogo.abrirMenu(); }
  function mostrarLista() {
    const vindo = tela !== 'lista'; if (Jogo.emPartida() || tela === 'sala') Jogo.vitrine();
    $('corpoLista').hidden = $('abrirCriar').hidden = false; $('denovo').hidden = true; avisar('recadoLista', ''); avisar('recadoCodigo', ''); $('nome').value = cfg.nome;
    if (vindo) mostrar('lista');
  }
  function listar(salas) {
    const ul = $('salas'); ul.textContent = ''; $('semSalas').hidden = !salas || salas.length > 0;
    for (const s of salas || []) {
      const b = document.createElement('button'), cheia = s.gente > 3; b.type = 'button'; b.className = 'sala'; b.disabled = cheia; b.dataset.pede = '';
      b.innerHTML = '<span><b></b><small></small></span><span class="lotacao" aria-hidden="true"></span><em></em>'; b.querySelector('b').textContent = s.nome;
      b.querySelector('small').textContent = `${NOMES[s.arena] || ''}, ${s.fase === 'jogo' ? 'jogo em andamento' : 'esperando gente'}, ${s.gente} de 4`;
      b.querySelector('.lotacao').innerHTML = [0, 1, 2, 3].map(i => `<i class="${i < s.gente ? 'tem' : ''}"></i>`).join(''); b.querySelector('em').textContent = cheia ? 'Cheia' : 'Entrar';
      b.onclick = () => pedir('entrar', { sala: s.id, bicho: cfg.bichos[0] }); const li = document.createElement('li'); li.append(b); ul.append(li);
    }
  }

  // ---------- sala de espera ----------
  function atualizar(m) {
    const antes = sala, chegou = m.t === 'entrou'; voce = m.voce; sala = m.sala; ocupar(false);
    if (chegou) { volta = false; guardar(); if (location.hash) history.replaceState(null, '', location.pathname + location.search); }
    const nomes = Pacote.girarLista(sala.lugares.map(l => (l.gente ? l.nome : '')), voce), p = sala.partida;
    if (antes && !chegou) for (const l of sala.lugares) if (l.gente && !antes.lugares.some(a => a.gente && a.nome === l.nome)) { Jogo.som('botao'); Jogo.narrar(`${l.nome} entrou na sala.`); }
    if (p) {
      if (p.serie === serie && !chegou) return Jogo.renomear(nomes);
      serie = p.serie; tela = 'jogo';
      return Jogo.rodadaOnline({
        arena: sala.arena, nivel: sala.nivel, serie, numero: p.numero, nomes, ordem: Pacote.girarLista(sala.lugares.map(l => l.bicho), voce), vitorias: Pacote.girarLista(p.vitorias, voce), defesas: Pacote.girarLista(p.defesas, voce),
        atraso: () => rede.atraso(), mandar: c => rede.mandar(Pacote.codificarEntrada({ ...Pacote.paraSala(c, voce), rodada: serie })), comecar: () => rede.dizer('comecar'), verSala: mostrarSala, sair: () => sair(),
      });
    }
    serie = -1; Jogo.renomear(nomes);
    if (tela === 'jogo' && !chegou) return;   // ainda olhando o resultado
    mostrarSala();
  }
  function mostrarSala() {
    if (!sala) return;
    const ordem = Pacote.girarLista(sala.lugares.map(l => l.bicho), voce), cena = ordem.join('') + sala.arena;
    if (tela !== 'sala' || $('on-sala').dataset.cena !== cena) { Jogo.vitrine(ordem, sala.arena); $('on-sala').dataset.cena = cena; }
    $('tituloSala').textContent = sala.nome; $('tipoSala').textContent = sala.publica ? 'Sala pública. Está na lista e qualquer pessoa pode entrar.' : 'Sala privada. Só entra quem tiver este código:';
    $('codigoSala').textContent = sala.codigo || ''; $('codigoSala').hidden = sala.publica; avisar('recadoSala', '');
    $('mesa').textContent = '';
    bichos.forEach((b, i) => {
      const lado = sala.lugares.findIndex(l => l.bicho === i), l = sala.lugares[lado], eu = lado === voce, c = document.createElement('button');
      c.type = 'button'; c.className = 'lugar' + (eu ? ' eu' : l.gente ? ' gente' : ''); c.style.setProperty('--c', b.cor); c.innerHTML = '<img alt=""><b></b><small></small>'; c.querySelector('img').src = b.retrato;
      c.querySelector('b').textContent = l.gente ? l.nome : b.nome; c.querySelector('small').textContent = eu ? 'você' : l.gente ? (l.ligado ? 'na sala' : 'voltando') : 'livre';
      c.disabled = l.gente && !eu; c.setAttribute('aria-pressed', eu); c.setAttribute('aria-label', `${b.nome}: ${eu ? 'você' : l.gente ? l.nome : 'livre, toque para trocar'}`);
      c.onclick = () => { if (!eu) { cfg.bichos[0] === i || trocarBicho(i); rede.dizer('bicho', { bicho: i }); Jogo.som('botao'); } }; $('mesa').append(c);
    });
    for (const [n, v] of [['arenaSala', sala.arena], ['nivelSala', sala.nivel]]) document.querySelector(`input[name=${n}][value="${v}"]`).checked = true;
    if (tela !== 'sala') { mostrar('sala'); $('convidar').textContent = 'Convidar'; } else Jogo.enquadrar();
  }
  function trocarBicho(i) { if (cfg.bichos[1] === i) cfg.bichos[1] = cfg.bichos[0]; cfg.bichos[0] = i; Jogo.guardar(); }
  function sair() { if (rede && rede.situacao === 'ligada') rede.dizer('sair'); else { if (rede) rede.desligar(); rede = null; esquecer(); mostrarLista(); listar(null); ligar(); } }

  async function convidar() {
    const link = location.href.split('#')[0] + '#' + (sala.publica ? 'publica-' + sala.id : sala.codigo), texto = `Bora jogar Arraial do Rebote? Entre na minha sala: ${link}` + (sala.publica ? '' : ` (código ${sala.codigo})`);
    try {
      if (navigator.share && matchMedia('(pointer:coarse)').matches) return await navigator.share({ text: texto });
      await navigator.clipboard.writeText(texto); $('convidar').textContent = 'Convite copiado';
    } catch (e) { if (e.name !== 'AbortError') prompt('Copie o convite e mande para a turma:', texto); }
  }

  // ---------- botões ----------
  const lerNome = id => { cfg.nome = $(id).value.trim().slice(0, 12); Jogo.guardar(); return cfg.nome; };
  function tipo(pub) { publica = pub; $('dicaTipo').textContent = pub ? 'Aparece na lista e qualquer pessoa entra. Cada um ganha um apelido de festa.' : 'Fica fora da lista. Só entra quem tiver o código que o jogo vai mostrar.'; $('campoNomeCriar').hidden = pub; Jogo.enquadrar(); }
  $('jogarOnline').onclick = () => { Jogo.som('botao'); abrir(); };
  $('sairOnline').onclick = fechar; $('sairSala').onclick = sair; $('convidar').onclick = convidar; $('comecar').onclick = () => { Jogo.acordarSom(); Jogo.som('botao'); rede.dizer('comecar'); };
  $('abrirCriar').onclick = () => { Jogo.som('botao'); avisar('recadoCriar', rede && rede.situacao === 'ligada' ? '' : $('recadoLista').textContent); $('nomeCriar').value = cfg.nome; for (const [n, v] of [['arenaCriar', cfg.arena], ['nivelCriar', cfg.nivel]]) document.querySelector(`input[name=${n}][value="${v}"]`).checked = true; tipo(publica); mostrar('criar'); };
  $('voltarLista').onclick = () => { mostrarLista(); if (rede) rede.dizer('salas'); };
  $('formCodigo').onsubmit = e => {
    e.preventDefault(); const codigo = $('codigo').value.replace(/[^a-z0-9]/gi, ''); avisar('recadoCodigo', '');
    if (codigo.length !== 5) return avisar('recadoCodigo', 'O código tem 5 letras e números.', true);
    pedir('codigo', { codigo, nome: lerNome('nome'), bicho: cfg.bichos[0] });
  };
  $('on-criar').onsubmit = e => { e.preventDefault(); const v = n => document.querySelector(`input[name=${n}]:checked`).value; pedir('criar', { publica, arena: v('arenaCriar'), nivel: +v('nivelCriar'), nome: lerNome('nomeCriar'), bicho: cfg.bichos[0] }); };
  $('online').addEventListener('change', e => {
    const { name, value } = e.target;
    if (name === 'tipoSala') tipo(value === 'publica');
    if (name === 'arenaSala') rede.dizer('ajustar', { arena: value });
    if (name === 'nivelSala') rede.dizer('ajustar', { nivel: +value });
  });
  document.addEventListener('visibilitychange', () => { if (!rede || !sala) return; rede.dizer(document.hidden ? 'longe' : 'perto'); if (!document.hidden) Jogo.novaPrevisao(); });

  // ---------- chegada por convite ou página recarregada ----------
  Jogo.comecar.then(ok => {
    if (!ok) return;
    addEventListener('hashchange', atenderConvite);   // também vale colar o link com o jogo já aberto
    let antiga = null; try { antiga = JSON.parse(sessionStorage.getItem(FICHA)); } catch { /* sem armazenamento */ }
    if (Array.isArray(antiga) && typeof antiga[0] === 'string' && Date.now() - antiga[1] < 45000) { volta = true; mostrarLista(); $('corpoLista').hidden = $('abrirCriar').hidden = true; ligar(antiga[0]); return; }
    atenderConvite();
  });
  function atenderConvite() {
    const convite = location.hash.slice(1); if (sala) return;
    if (/^publica-[0-9a-f]{12}$/.test(convite)) { mostrarLista(); listar(null); pedir('entrar', { sala: convite.slice(8), bicho: cfg.bichos[0] }); }
    else if (/^[a-z0-9]{5}$/i.test(convite)) { abrir(); $('codigo').value = convite.toUpperCase(); $('formCodigo').scrollIntoView({ block: 'center' }); }
  }
})();
