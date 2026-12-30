// O servidor de verdade, com conexões de verdade.
const test = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), zlib = require('node:zlib'), { once } = require('node:events');
const { WebSocket } = require('ws'), { criarServidor } = require('../servidor/index.js'), P = require('../docs/pacote.js');
const espera = ms => new Promise(ok => setTimeout(ok, ms));

async function ligarServidor(t, op) {
  const s = criarServidor(op), porta = await s.abrir(0); t.after(() => s.fechar());
  const pedir = caminho => new Promise((ok, ruim) => http.get({ port: porta, path: caminho }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => ok({ codigo: r.statusCode, tipo: r.headers['content-type'], texto: b, cab: r.headers })); }).on('error', ruim));
  const entrar = async (caminho = `/salas?v=${P.VERSAO}`, cab = {}) => {
    const w = new WebSocket(`ws://127.0.0.1:${porta}${caminho}`, { headers: cab }), c = { w, cartas: [], estados: [], fim: null };
    w.binaryType = 'arraybuffer'; w.on('error', () => {});
    w.on('message', (d, bin) => { if (bin) c.estados.push(P.lerEstado(d)); else c.cartas.push(JSON.parse(d.toString())); }); w.on('close', (cod, por) => { c.fim = { cod, por: por.toString() }; });
    c.diz = (tipo, r) => w.send(JSON.stringify({ t: tipo, ...r })); c.ate = async (f, ms = 3000) => { const lim = Date.now() + ms; for (;;) { const v = f(c); if (v) return v; if (Date.now() > lim) throw new Error('esperou demais: ' + f + ' ' + JSON.stringify(c.cartas).slice(0, 300) + JSON.stringify(c.fim)); await espera(5); } };
    c.carta = tipo => c.ate(() => c.cartas.findLast(m => m.t === tipo)); await Promise.race([once(w, 'open'), once(w, 'close'), once(w, 'unexpected-response')]); return c;
  };
  return { s, porta, pedir, entrar };
}

test('entrega a página e nada além dela', async t => {
  const { pedir } = await ligarServidor(t);
  const i = await pedir('/'); assert.equal(i.codigo, 200); assert.match(i.tipo, /text\/html/); assert.match(i.texto, /<meta name="salas" content="">/, 'servida daqui, fala com este mesmo servidor');
  assert.equal((await pedir('/regras.js')).codigo, 200); assert.equal((await pedir('/fontes/chango.woff2?x=1')).codigo, 200); assert.equal(i.cab['x-content-type-options'], 'nosniff');
  for (const c of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json', '/servidor/index.js', '/.git/config', '/nada', '/%', '/fontes', '/constructor']) assert.equal((await pedir(c)).codigo, 404, c);
  assert.deepEqual(JSON.parse((await pedir('/saude')).texto), { ok: true });
});

test('arquivos vão compactados, e quem já tem não baixa de novo', async t => {
  const { porta } = await ligarServidor(t), pedir = (path, headers = {}) => new Promise((ok, ruim) => http.get({ port: porta, path, headers }, r => { const v = []; r.on('data', d => v.push(d)); r.on('end', () => ok({ r, corpo: Buffer.concat(v) })); }).on('error', ruim));
  const cru = await pedir('/lib/three.min.js'), zip = await pedir('/lib/three.min.js', { 'accept-encoding': 'gzip, br' }); assert.equal(cru.r.headers['content-encoding'], undefined); assert.equal(zip.r.headers['content-encoding'], 'gzip');
  assert.ok(zip.corpo.length < cru.corpo.length / 3, `${zip.corpo.length} de ${cru.corpo.length}`); assert.ok(zlib.gunzipSync(zip.corpo).equals(cru.corpo)); assert.match(zip.r.headers.vary, /accept-encoding/i);
  const marca = zip.r.headers.etag; assert.ok(marca); const de_novo = await pedir('/lib/three.min.js', { 'if-none-match': marca }); assert.equal(de_novo.r.statusCode, 304); assert.equal(de_novo.corpo.length, 0); assert.equal((await pedir('/lib/three.min.js', { 'if-none-match': 'W/' + marca })).r.statusCode, 304);
  assert.equal((await pedir('/icones/icone-192.png', { 'accept-encoding': 'gzip' })).r.headers['content-encoding'], undefined, 'imagem já é compactada'); assert.equal((await pedir('/app.webmanifest')).r.headers['content-type'], 'application/manifest+json');
  assert.match((await pedir('/', { 'accept-encoding': 'gzip' })).r.headers['content-type'], /text\/html/);
});

test('duas pessoas numa sala privada, do código ao carrinho andando', async t => {
  const { entrar } = await ligarServidor(t), a = await entrar(), b = await entrar();
  a.diz('criar', { publica: false, arena: 'terreiro', nivel: 0, nome: 'Ana', bicho: 0 }); const { sala } = await a.carta('entrou');
  b.diz('codigo', { codigo: sala.codigo, nome: 'Beto', bicho: 1 }); const { voce } = await b.carta('entrou'); await a.ate(() => a.cartas.some(m => m.t === 'sala' && m.sala.lugares.some(l => l.nome === 'Beto')));
  b.diz('comecar'); const s = (await a.ate(() => a.cartas.findLast(m => m.t === 'sala' && m.sala.partida))).sala; await b.ate(() => b.estados.at(-1)?.tique > 5, 6000);
  b.w.send(P.codificarEntrada({ tique: b.estados.at(-1).tique, rodada: s.partida.serie, dir: 1, alvo: null, chute: false }));
  await a.ate(() => a.estados.at(-1).jogadores[voce].u > 2);
  a.w.close(); await b.ate(() => b.cartas.findLast(m => m.t === 'sala')?.sala.lugares.some(l => l.nome === 'Ana' && !l.ligado));
});

test('responde ao eco, que mede o atraso', async t => { const { entrar } = await ligarServidor(t), a = await entrar(); a.diz('eco', { c: 41 }); assert.equal((await a.carta('eco')).c, 41); });

test('lixo é ignorado; mensagem gigante derruba só quem mandou', async t => {
  const { entrar } = await ligarServidor(t), a = await entrar(), b = await entrar();
  a.w.send('{{{'); a.w.send('null'); a.w.send('"oi"'); a.w.send(Buffer.from([2, 9, 9])); a.w.send(Buffer.alloc(9)); a.diz('salas'); await a.carta('salas');
  b.w.send('x'.repeat(5000)); await b.ate(() => b.fim); assert.equal(b.fim.cod, 1009); a.diz('eco', { c: 1 }); await a.carta('eco');
});

test('quem inunda o servidor é desligado', async t => {
  const { entrar } = await ligarServidor(t), a = await entrar(); for (let i = 0; i < 3000 && a.w.readyState === 1; i++) a.diz('salas');
  await a.ate(() => a.fim, 5000); assert.equal(a.fim.cod, 1008); assert.ok(a.cartas.length < 200, String(a.cartas.length));
});

test('limite por pessoa e versão antiga da página', async t => {
  const { entrar } = await ligarServidor(t, { limites: { porIp: 2 } }); await entrar(); await entrar(); const c = await entrar(); await c.ate(() => c.fim); assert.equal(c.fim.cod, 1013);
  const { entrar: e2 } = await ligarServidor(t), v = await e2('/salas?v=0'); await v.ate(() => v.fim); assert.equal(v.cartas[0].por, 'versao'); const x = await e2('/outra'); assert.notEqual(x.w.readyState, 1);
});

test('atrás do proxy, o limite vale para a pessoa e não para o proxy', async t => {
  const { entrar } = await ligarServidor(t, { limites: { porIp: 1 }, proxy: true }), a = await entrar(undefined, { 'cf-connecting-ip': '10.0.0.1' }), b = await entrar(undefined, { 'cf-connecting-ip': '10.0.0.2' }), c = await entrar(undefined, { 'cf-connecting-ip': '10.0.0.1', 'x-forwarded-for': '8.8.8.8' });
  await c.ate(() => c.fim); assert.equal(c.fim.cod, 1013); assert.equal(a.w.readyState, 1); assert.equal(b.w.readyState, 1);
});

test('ao desligar, avisa todo mundo para tentar de novo', async t => { const { s, entrar } = await ligarServidor(t), a = await entrar(); await s.fechar(); await a.ate(() => a.fim); assert.equal(a.fim.cod, 1012); });

test('conexão morta é percebida e o computador assume', async t => {
  const { entrar } = await ligarServidor(t, { pulsoMs: 150 }), a = await entrar(), b = await entrar(); a.diz('criar', { publica: true, bicho: 0 }); const { sala } = await a.carta('entrou'); b.diz('entrar', { sala: sala.id, bicho: 1 }); await b.carta('entrou');
  b.w._socket.pause(); await a.ate(() => a.cartas.findLast(m => m.t === 'sala')?.sala.lugares.some(l => l.gente && !l.ligado), 2000);
});

test('com a página hospedada fora, só cuida das salas e aponta o endereço certo', async t => {
  const { pedir, entrar } = await ligarServidor(t, { pagina: 'https://exemplo.test/jogo/' });
  for (const c of ['/', '/index.html', '/bichos.js', '/qualquer?x=1']) { const r = await pedir(c); assert.equal(r.codigo, 302, c); assert.equal(r.cab.location, 'https://exemplo.test/jogo/'); assert.ok(r.texto.length < 200, 'resposta pequena'); }
  assert.equal((await pedir('/saude')).codigo, 200); const a = await entrar(); a.diz('salas'); await a.carta('salas');
});

test('cópia do jogo em outro site não usa este servidor', async t => {
  const { entrar } = await ligarServidor(t, { pagina: 'https://exemplo.test/jogo/' }), de = origin => entrar(undefined, { origin });
  for (const o of ['https://outro.test', 'http://exemplo.test', 'https://exemplo.test.outro.test', 'null']) { const c = await de(o); await c.ate(() => c.fim); assert.deepEqual(c.fim, { cod: 1008, por: 'origem' }, o); }
  const a = await de('https://exemplo.test'); a.diz('salas'); await a.carta('salas');
});

test('gastou o tráfego: quem está jogando termina, ninguém começa outra', async t => {
  const { entrar } = await ligarServidor(t, { trafego: { bytes: 6000, porDia: 0 } }), a = await entrar();
  a.diz('criar', { publica: false, nivel: 0, nome: 'Ana' }); await a.carta('entrou'); a.diz('comecar'); await a.ate(() => a.estados.length > 60, 8000);   // passou do limite e continua recebendo
  const b = await entrar(); await b.ate(() => b.fim); assert.deepEqual(b.fim, { cod: 1013, por: 'descanso' });
  a.diz('sair'); await a.carta('saiu'); a.diz('criar', { publica: false, nivel: 0, nome: 'Ana' }); await a.ate(() => a.cartas.filter(m => m.t === 'entrou').length === 2); a.diz('comecar'); assert.equal((await a.carta('erro')).por, 'descanso');
});
