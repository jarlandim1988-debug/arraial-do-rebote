// Salas públicas (sem código) e privadas (só com código), sem rede: a conexão aqui é um objeto que guarda o que recebeu.
const test = require('node:test'), assert = require('node:assert/strict');
const { criarSalas, limparNome, limparCodigo } = require('../servidor/salas.js'), P = require('../docs/pacote.js');

function mesa(op = {}) {
  let t = 1000; const s = criarSalas({ agora: () => t, ...op });
  const ligar = (ip = '1.1.1.1') => {
    const c = { ip, cartas: [], estados: [], fechada: null, enviar(o) { this.cartas.push(JSON.parse(JSON.stringify(o))); }, estado(b) { this.estados.push(P.lerEstado(b)); }, fechar(cod, por) { this.fechada = por || cod; } };
    c.aceita = s.conectar(c); c.diz = (tipo, r = {}) => { s.receber(c, { t: tipo, ...r }); return c.ultima(); };
    c.ultima = tipo => c.cartas.filter(m => !tipo || m.t === tipo).at(-1); c.limpa = () => { c.cartas.length = 0; c.estados.length = 0; };
    return c;
  };
  const passar = ms => { for (let r = ms; r > 0; r -= 16) { t += Math.min(16, r); s.avancar(); } };
  return { s, ligar, passar, pular: ms => { t += ms; s.avancar(); }, agora: () => t };
}
const criar = (c, publica, r = {}) => c.diz('criar', { publica, arena: 'terreiro', nivel: 1, bicho: 0, ...r });
const lista = c => { c.diz('salas'); return c.ultima('salas').salas; };

test('sala pública aparece na lista e entra sem código', () => {
  const { ligar } = mesa(), a = ligar(), b = ligar();
  const e = criar(a, true); assert.equal(e.t, 'entrou'); assert.equal(e.sala.publica, true); assert.equal(e.sala.codigo, undefined);
  const [s] = lista(b); assert.equal(s.id, e.sala.id); assert.equal(s.gente, 1); assert.equal(s.fase, 'espera'); assert.ok(s.nome.length > 3);
  const f = b.diz('entrar', { sala: s.id, bicho: 1 }); assert.equal(f.t, 'entrou'); assert.notEqual(f.voce, e.voce);
  assert.equal(a.ultima('sala').sala.lugares.filter(l => l.gente).length, 2, 'quem já estava fica sabendo');
});

test('sala privada nunca aparece na lista e só abre com o código', () => {
  const { ligar } = mesa(), a = ligar(), b = ligar(), e = criar(a, false);
  assert.match(e.sala.codigo, /^[CDFHJKMNPRTVWXY34679]{5}$/); assert.deepEqual(lista(b), []);
  assert.equal(b.diz('entrar', { sala: e.sala.id, bicho: 1 }).por, 'sumiu', 'nem sabendo o número interno');
  assert.equal(b.diz('codigo', { codigo: 'XXXXX' }).por, 'codigo');
  const sujo = ` ${e.sala.codigo.slice(0, 2).toLowerCase()}-${e.sala.codigo.slice(2)} `;
  assert.equal(b.diz('codigo', { codigo: sujo, bicho: 1 }).t, 'entrou', 'minúscula, espaço e traço não atrapalham');
});

test('chutar código tem limite, e só para quem está chutando', () => {
  const { ligar, pular } = mesa(), a = ligar('9.9.9.9'), { codigo } = criar(a, false).sala, b = ligar('2.2.2.2'), c = ligar('3.3.3.3');
  for (let i = 0; i < 10; i++) assert.equal(b.diz('codigo', { codigo: 'CCCCC' }).por, 'codigo');
  assert.equal(b.diz('codigo', { codigo }).por, 'muitas', 'nem o certo passa depois de tanto erro');
  assert.equal(ligar('2.2.2.2').diz('codigo', { codigo }).por, 'muitas', 'abrir outra aba não zera');
  assert.equal(c.diz('codigo', { codigo, bicho: 1 }).t, 'entrou');
  pular(61000); assert.equal(b.diz('codigo', { codigo, bicho: 2 }).t, 'entrou');
});

test('códigos não se repetem', () => {
  const { ligar } = mesa({ limites: { salas: 500, criarPorMinuto: 1000, conexoes: 500, porIp: 500 } }), v = new Set();
  for (let i = 0; i < 300; i++) v.add(criar(ligar(), false).sala.codigo); assert.equal(v.size, 300);
});

test('cabem quatro; a quinta pessoa é avisada', () => {
  const { ligar } = mesa(), a = ligar(), { id } = criar(a, true).sala, lados = [a.ultima('entrou').voce];
  for (let i = 0; i < 3; i++) lados.push(ligar().diz('entrar', { sala: id, bicho: 0 }).voce);
  assert.deepEqual(lados.sort(), [0, 1, 2, 3]); assert.equal(ligar().diz('entrar', { sala: id, bicho: 0 }).por, 'cheia');
  const bichos = a.ultima('sala').sala.lugares.map(l => l.bicho); assert.deepEqual(bichos.slice().sort(), [0, 1, 2, 3], 'cada um com um bicho');
});

test('na pública o apelido é automático; na privada vale o nome escrito, limpo', () => {
  const { ligar } = mesa(), a = ligar(), b = ligar();
  const pub = criar(a, true, { nome: 'Fulano de Tal' }), eu = pub.sala.lugares[pub.voce]; assert.ok(eu.nome && eu.nome !== 'Fulano de T' && !/Fulano/.test(JSON.stringify(pub)));
  const pri = criar(b, false, { nome: '  <b>Zé\u0000 da\u202e   Roça</b> comprido demais ' }), n = pri.sala.lugares[pri.voce].nome;
  assert.equal(n, 'bZé da Roçab'); assert.equal([...n].length <= 12, true);
  const c = ligar(); c.diz('codigo', { codigo: pri.sala.codigo, nome: '   ', bicho: 1 }); assert.ok(c.ultima('entrou').sala.lugares[c.ultima('entrou').voce].nome.length > 1, 'sem nome ganha apelido');
});

test('nomes e códigos sempre viram texto seguro', () => {
  assert.equal(limparNome('João 2'), 'João 2'); assert.equal(limparNome({ a: 1 }), ''); assert.equal(limparNome('👨‍👩‍👧 Ana'), 'Ana'); assert.equal(limparNome('a'.repeat(9999)).length, 12);
  assert.equal(limparCodigo('ab-3 4c'), 'AB34C'); assert.equal(limparCodigo(12345), ''); assert.equal(limparCodigo('x'.repeat(1e5)).length <= 16, true);
});

test('troca de bicho só com computador, nunca com outra pessoa', () => {
  const { ligar } = mesa(), a = ligar(), b = ligar(), { id } = criar(a, true, { bicho: 2 }).sala; b.diz('entrar', { sala: id, bicho: 2 });
  const meu = c => { const m = c.cartas.filter(x => x.voce !== undefined).at(-1); return m.sala.lugares[m.voce].bicho; };
  assert.equal(meu(a), 2); assert.notEqual(meu(b), 2);
  const antes = meu(b); b.diz('bicho', { bicho: 2 }); assert.equal(meu(b), antes);
  const livre = [0, 1, 3].find(x => x !== antes); b.diz('bicho', { bicho: livre }); assert.equal(meu(b), livre);
  b.diz('bicho', { bicho: 77 }); assert.equal(meu(b), livre);
});

test('qualquer pessoa da sala começa; todos recebem o estado e cada um só mexe no seu', () => {
  const { s: salas, ligar, passar } = mesa(), a = ligar(), b = ligar(), { id } = criar(a, true).sala; b.diz('entrar', { sala: id, bicho: 1 });
  b.diz('comecar'); const s = a.ultima('sala').sala; assert.equal(s.fase, 'jogo'); assert.equal(s.partida.numero, 1); assert.equal(typeof s.partida.serie, 'number');
  passar(3200); assert.ok(a.estados.length >= 55 && a.estados.length <= 70, `${a.estados.length} estados em 3,2 s`); assert.equal(a.estados.length, b.estados.length);
  const la = a.ultima('entrou').voce, lb = b.ultima('entrou').voce, e = b.estados.at(-1); assert.equal(e.jogadores[lb].humano, true);
  salas.receberEntrada(b, { tique: e.tique, rodada: s.partida.serie, dir: 1, alvo: null, chute: false }); passar(300);
  const d = a.estados.at(-1); assert.ok(d.jogadores[lb].u > e.jogadores[lb].u + 1); assert.equal(d.jogadores[la].u, e.jogadores[la].u);
});

test('sair devolve o lugar ao computador; a última pessoa fecha a sala', () => {
  const { ligar, passar } = mesa(), a = ligar(), b = ligar(), v = ligar(), { id } = criar(a, true).sala; b.diz('entrar', { sala: id, bicho: 1 }); a.diz('comecar'); passar(3000);
  b.diz('sair'); assert.equal(b.ultima().t, 'saiu'); assert.equal(a.ultima('sala').sala.lugares.filter(l => l.gente).length, 1); passar(200);
  assert.equal(a.estados.at(-1).jogadores[b.ultima('entrou').voce].humano, false); b.limpa(); passar(500); assert.equal(b.estados.length, 0);
  assert.equal(lista(v).length, 1); a.diz('sair'); assert.equal(lista(v).length, 0);
});

test('caiu a internet: volta para o mesmo lugar com a ficha; ficha errada não entra', () => {
  const { s, ligar, passar } = mesa(), a = ligar(), b = ligar(), { id } = criar(a, true).sala, e = b.diz('entrar', { sala: id, bicho: 1 }); a.diz('comecar'); passar(3000);
  assert.match(e.ficha, /^[0-9a-f]{32}$/); s.desconectar(b); assert.equal(a.ultima('sala').sala.lugares[e.voce].ligado, false); passar(5000);
  assert.equal(a.estados.at(-1).jogadores[e.voce].humano, false, 'o computador segura o lugar');
  assert.equal(ligar().diz('voltar', { ficha: 'f'.repeat(32) }).por, 'sumiu');
  const c = ligar(), r = c.diz('voltar', { ficha: e.ficha }); assert.equal(r.t, 'entrou'); assert.equal(r.voce, e.voce); passar(200); assert.equal(c.estados.at(-1).jogadores[e.voce].humano, true);
  s.desconectar(c); passar(46000); assert.equal(ligar().diz('voltar', { ficha: e.ficha }).por, 'sumiu', 'depois de 45 s perde o lugar'); assert.equal(a.ultima('sala').sala.lugares[e.voce].gente, false);
});

test('a ficha de cada um é segredo dele', () => {
  const { ligar } = mesa(), a = ligar(), b = ligar(), v = ligar(), { id } = criar(a, true).sala, f = b.diz('entrar', { sala: id, bicho: 1 }).ficha; v.diz('salas');
  assert.ok(!JSON.stringify([a.cartas, v.cartas]).includes(f));
});

test('chegar no meio do jogo assume um computador que ainda está na roda', () => {
  const { ligar, passar } = mesa(), a = ligar(), { id } = criar(a, true).sala; a.diz('comecar'); passar(4000);
  const b = ligar(), e = b.diz('entrar', { sala: id, bicho: 3 }); assert.equal(e.sala.fase, 'jogo'); assert.equal(e.sala.lugares[e.voce].bicho, 3); passar(200);
  assert.equal(b.estados.at(-1).jogadores[e.voce].humano, true); assert.equal(a.ultima('sala').sala.partida.numero, 1, 'a partida não recomeça');
});

test('aba escondida: o computador joga; na volta a pessoa reassume', () => {
  const { ligar, passar } = mesa(), a = ligar(), b = ligar(), { id } = criar(a, true).sala, { voce } = b.diz('entrar', { sala: id, bicho: 1 }); a.diz('comecar'); passar(3000);
  b.diz('longe'); passar(200); assert.equal(a.estados.at(-1).jogadores[voce].humano, false); b.diz('perto'); passar(200); assert.equal(a.estados.at(-1).jogadores[voce].humano, true);
});

test('sem ninguém olhando a partida congela, em vez de jogar sozinha', () => {
  const { s, ligar, passar } = mesa(), a = ligar(), e = criar(a, false); a.diz('comecar'); passar(5000); const { tique } = a.estados.at(-1);
  s.desconectar(a); passar(20000); const b = ligar(); b.diz('voltar', { ficha: e.ficha }); passar(100); assert.ok(b.estados.at(-1).tique - tique < 20, `${b.estados.at(-1).tique - tique}`);
  const c = ligar(), f = criar(c, false); c.diz('comecar'); passar(3000); c.diz('longe'); passar(100); const n = c.estados.length; passar(3000); assert.equal(c.estados.length, n); assert.equal(f.t, 'entrou');
});

test('sala parada fecha sozinha e libera o servidor para dormir', () => {
  const { ligar, passar, pular } = mesa(), a = ligar(), v = ligar(); criar(a, true); v.diz('salas');
  pular(9 * 60000); assert.equal(a.fechada, null); a.diz('bicho', { bicho: 3 }); pular(9 * 60000); assert.equal(a.fechada, null, 'mexer adia'); assert.equal(v.fechada, 'parada', 'quem só olha a lista também não segura');
  pular(2 * 60000); assert.equal(a.fechada, 'parada'); passar(16); assert.equal(lista(ligar()).length, 0);
});

test('aba esquecida no meio da partida também fecha, senão o servidor nunca dorme', () => {
  const { ligar, passar, pular } = mesa(), a = ligar(), b = ligar(), { id } = criar(a, true).sala; b.diz('entrar', { sala: id, bicho: 1 }); a.diz('comecar'); passar(3000); a.diz('longe'); b.diz('longe');
  pular(9 * 60000); assert.equal(a.fechada, null); a.diz('perto'); passar(100); a.diz('longe'); pular(9 * 60000); assert.equal(a.fechada, null, 'voltar adia');
  pular(2 * 60000); assert.equal(a.fechada, 'parada'); assert.equal(b.fechada, 'parada'); assert.equal(lista(ligar()).length, 0);
});

test('quem só assiste à partida, sem mexer, não é tirado dela', () => {
  const { s, ligar, passar } = mesa({ limites: { parada: 2000 } }), a = ligar(); criar(a, false); a.diz('comecar'); passar(9000); assert.equal(a.fechada, null); assert.ok(s.numeros().jogando);
});

test('limites: salas por minuto, total de salas, conexões por pessoa e no total', () => {
  const m = mesa({ limites: { salas: 5, criarPorMinuto: 3, porIp: 4, conexoes: 7 } }), a = [m.ligar('a'), m.ligar('a'), m.ligar('a'), m.ligar('a')];
  assert.ok(a.every(c => c.aceita)); assert.equal(m.ligar('a').aceita, false); for (let i = 0; i < 3; i++) assert.equal(criar(a[i], true).t, 'entrou'); assert.equal(criar(a[3], true).por, 'muitas');
  const b = m.ligar('b'), c = m.ligar('c'), d = m.ligar('d'); assert.equal(criar(b, false).t, 'entrou'); assert.equal(criar(c, false).t, 'entrou'); assert.equal(criar(d, false).por, 'lotado'); assert.equal(m.ligar('e').aceita, false);
  m.s.desconectar(d); assert.ok(m.ligar('e').aceita);
});

test('mensagem torta não derruba nem muda nada', () => {
  const { s, ligar } = mesa(), a = ligar(), antes = criar(a, true).sala;
  for (const m of [null, 1, 'x', [], {}, { t: 5 }, { t: '__proto__' }, { t: 'constructor' }, { t: 'criar' }, { t: 'entrar', sala: {} }, { t: 'codigo', codigo: [1] }, { t: 'bicho', bicho: '0' }, { t: 'ajustar', arena: 'lua', nivel: 9 }, { t: 'voltar', ficha: { length: 32 } }, { t: 'toString' }]) s.receber(a, m);
  const d = ligar(); assert.equal(lista(d).length, 1); assert.equal(lista(d)[0].id, antes.id); assert.equal(lista(d)[0].arena, 'terreiro');
  const e = ligar(); e.diz('criar', { publica: 'sim', arena: 'lua', nivel: -1, bicho: 99 }); assert.equal(e.ultima('entrou').sala.publica, false, 'na dúvida, privada'); assert.equal(e.ultima('entrou').sala.arena, 'terreiro');
});

test('arena e nível mudam na espera, não no meio do jogo', () => {
  const { ligar, passar } = mesa(), a = ligar(); criar(a, false); a.diz('ajustar', { arena: 'ventania', nivel: 2 }); let s = a.ultima('sala').sala; assert.equal(s.arena, 'ventania'); assert.equal(s.nivel, 2);
  a.diz('comecar'); passar(100); a.diz('ajustar', { arena: 'fogueira' }); assert.equal(a.ultima('sala').sala.arena, 'ventania');
});

test('partida acaba, a sala volta à espera e dá para jogar de novo', () => {
  const { ligar, passar } = mesa(), a = ligar(); criar(a, false, { nivel: 2 }); a.diz('comecar'); const s1 = a.ultima('sala').sala.partida.serie;
  let i = 0; while (!(a.ultima('ev') && a.cartas.some(m => m.t === 'ev' && m.e.some(e => e.tipo === 'fim' && e.campeao))) && i++ < 900) passar(1000);
  passar(3000); assert.equal(a.ultima('sala').sala.fase, 'espera'); a.diz('comecar'); const p = a.ultima('sala').sala.partida; assert.equal(p.numero, 1); assert.notEqual(p.serie, s1); assert.deepEqual(p.vitorias, [0, 0, 0, 0]);
});

test('uma sala com defeito fecha sozinha e não trava as outras', () => {
  const Partida = require('../servidor/partida.js'), { ligar, passar } = mesa(), a = ligar(), b = ligar(), bom = Partida.passo, queixa = console.error;
  criar(a, false, { arena: 'fogueira' }); criar(b, false); a.diz('comecar'); b.diz('comecar');
  Partida.passo = p => { if (p.arena === 'fogueira') throw new Error('de propósito'); return bom(p); }; console.error = () => {};
  try { passar(500); } finally { Partida.passo = bom; console.error = queixa; }
  assert.equal(a.fechada, 'defeito'); assert.ok(b.estados.length > 5);
});
