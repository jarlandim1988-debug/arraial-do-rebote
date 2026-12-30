// Servidor do Arraial do Rebote: conversa com os aparelhos (WebSocket em /salas) e também entrega a página, para rodar tudo num lugar só.
// Com a página hospedada em outro lugar (PAGINA), cuida só das salas e não gasta tráfego com os arquivos do jogo.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { createHash } = require('node:crypto');
const { WebSocketServer } = require('ws');
const { criarSalas } = require('./salas.js'), Pacote = require('../docs/pacote.js');

const PAGINA_LOCAL = path.join(__dirname, '..', 'docs');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const MAX_FILA = 32 * 1024;    // aparelho lento: pula estados em vez de acumular
const EMBRULHO = 60;           // o que cada mensagem gasta além dela mesma (rede e criptografia), por alto

// A lista de arquivos é montada ao ligar: pedido fora dela é 404, então não há caminho que escape da pasta.
function listarArquivos() {
  const m = new Map();
  if (!fs.existsSync(PAGINA_LOCAL)) return m;
  for (const e of fs.readdirSync(PAGINA_LOCAL, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const f = path.join(e.parentPath || e.path, e.name), tipo = TIPOS[path.extname(f)]; if (!tipo) continue;
    m.set('/' + path.relative(PAGINA_LOCAL, f).split(path.sep).join('/'), { f, tipo });
  }
  return m;
}

// Lê uma vez, na primeira visita, e guarda pronto para mandar: compactado e com uma marca que evita baixar de novo.
function carregar(a) {
  if (a.corpo) return a;
  a.corpo = fs.readFileSync(a.f);
  // Servida daqui, a página fala com este mesmo servidor.
  if (a.f.endsWith('index.html')) a.corpo = Buffer.from(a.corpo.toString('utf8').replace(/(<meta name="salas" content=")[^"]*"/, '$1"'));
  if (/^text|json$/.test(a.tipo)) a.zip = zlib.gzipSync(a.corpo);
  a.marca = '"' + createHash('sha1').update(a.corpo).digest('base64url') + '"';
  return a;
}

// Quantas mensagens a conexão ainda pode mandar; enche de novo com o tempo.
function torneira(max, porSegundo) {
  let n = max, t = performance.now();
  return () => { const a = performance.now(); n = Math.min(max, n + (a - t) * porSegundo / 1000); t = a; return n >= 1 ? (n--, true) : false; };
}

// trafego: { bytes, porDia }. Um pote que esvazia com o que sai e enche aos poucos. Protege a cota de quem hospeda de graça.
function criarServidor({ limites, proxy = false, pulsoMs = 10000, pagina = '', trafego = null } = {}) {
  let sobra = trafego ? trafego.bytes : Infinity, encheu = performance.now();
  const temTrafego = () => { if (trafego) { const a = performance.now(); sobra = Math.min(trafego.bytes, sobra + (a - encheu) * trafego.porDia / 864e5); encheu = a; } return sobra > 0; };
  const arquivos = pagina ? new Map() : listarArquivos(), salas = criarSalas({ limites, podeComecar: temTrafego });
  const origem = pagina && new URL(pagina).origin;
  let laco = null, pulso = null, desligando = false;

  const web = http.createServer((q, r) => {
    const responder = (codigo, tipo, corpo, extra) => { r.writeHead(codigo, { 'content-type': tipo, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...extra }); r.end(q.method === 'HEAD' ? undefined : corpo); };
    if (q.method !== 'GET' && q.method !== 'HEAD') return responder(405, 'text/plain', '');
    let caminho; try { caminho = decodeURIComponent(q.url.split('?')[0]); } catch { return responder(404, 'text/plain', ''); }
    if (caminho === '/saude') return responder(200, 'application/json', '{"ok":true}', { 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    if (pagina) return responder(302, 'text/plain; charset=utf-8', 'O jogo fica em ' + pagina, { location: pagina });
    const a = arquivos.get(caminho === '/' ? '/index.html' : caminho); if (!a) return responder(404, 'text/plain; charset=utf-8', 'Não tem nada aqui.');
    try { carregar(a); } catch { return responder(500, 'text/plain', ''); }
    const cab = { 'cache-control': 'no-cache', etag: a.marca, vary: 'accept-encoding' };
    if ((q.headers['if-none-match'] || '').replace(/^W\//, '') === a.marca) { r.writeHead(304, cab); return r.end(); }
    if (a.zip && /\bgzip\b/.test(q.headers['accept-encoding'] || '')) return responder(200, a.tipo, a.zip, { ...cab, 'content-encoding': 'gzip' });
    responder(200, a.tipo, a.corpo, cab);
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const ipDe = q => {
    const c = q.headers['cf-connecting-ip'] || (q.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return (proxy && c) || q.socket.remoteAddress || '?';
  };
  web.on('upgrade', (q, soquete, cabeca) => {
    soquete.on('error', () => {});
    let u; try { u = new URL(q.url, 'http://x'); } catch { return soquete.destroy(); }
    if (u.pathname !== '/salas' || desligando) return soquete.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    // Cópia do jogo publicada em outro site precisa do próprio servidor.
    const deFora = !!origem && !!q.headers.origin && q.headers.origin !== origem;
    wss.handleUpgrade(q, soquete, cabeca, w => { if (deFora) w.close(1008, 'origem'); else receber(w, ipDe(q), u.searchParams.get('v')); });
  });

  function receber(w, ip, versao) {
    const aberta = () => w.readyState === w.OPEN;
    const c = { ip, enviar: o => { if (aberta()) { const t = JSON.stringify(o); sobra -= t.length + EMBRULHO; w.send(t); } }, estado: b => { if (aberta() && w.bufferedAmount < MAX_FILA) { sobra -= b.byteLength + EMBRULHO; w.send(b); } }, fechar: (codigo, por) => w.close(codigo, por) };
    w.on('error', () => {});
    if (versao !== String(Pacote.VERSAO)) { c.enviar({ t: 'erro', por: 'versao' }); return w.close(4002, 'versao'); }
    if (!temTrafego()) return w.close(1013, 'descanso');
    if (!salas.conectar(c)) return w.close(1013, 'lotado');
    const cartas = torneira(30, 10), comandos = torneira(120, 70), paciencia = torneira(400, 4);
    w.viva = true; w.on('pong', () => { w.viva = true; });
    w.on('close', () => salas.desconectar(c));
    w.on('message', (d, binario) => {
      if (!(binario ? comandos : cartas)()) { if (!paciencia()) w.close(1008, 'excesso'); return; }
      try {
        if (binario) salas.receberEntrada(c, Pacote.lerEntrada(d));
        else { let m; try { m = JSON.parse(d.toString('utf8')); } catch { return; } salas.receber(c, m); }
      } catch (e) { console.error('pedido com defeito:', e); }
    });
  }

  function rodar() {
    salas.avancar();
    laco = setTimeout(rodar, salas.numeros().jogando ? 8 : 200);
  }

  return {
    salas,
    abrir: (porta, host) => new Promise((ok, ruim) => {
      web.once('error', ruim);
      web.listen(porta, host, () => {
        rodar();
        // Celular que some sem avisar: se não responder a um pulso até o próximo, está fora.
        pulso = setInterval(() => { for (const w of wss.clients) { if (!w.viva) { w.terminate(); continue; } w.viva = false; w.ping(); } }, pulsoMs);
        ok(web.address().port);
      });
    }),
    fechar: () => new Promise(ok => {
      if (desligando) return ok(); desligando = true;
      clearTimeout(laco); clearInterval(pulso);
      for (const w of wss.clients) w.close(1012, 'reinicio');
      setTimeout(() => { for (const w of wss.clients) w.terminate(); web.close(() => ok()); web.closeAllConnections(); }, 300);
    }),
  };
}

if (require.main === module) {
  const MB = 1e6, { RENDER, ATRAS_DE_PROXY, PAGINA, TRAFEGO_MB, TRAFEGO_MB_POR_DIA } = process.env;
  const s = criarServidor({ proxy: !!RENDER || ATRAS_DE_PROXY === '1', pagina: /^https?:\/\//.test(PAGINA || '') ? PAGINA : '', trafego: Number(TRAFEGO_MB) > 0 ? { bytes: TRAFEGO_MB * MB, porDia: (Number(TRAFEGO_MB_POR_DIA) || 0) * MB } : null });
  s.abrir(Number(process.env.PORT) || 3000, '0.0.0.0').then(p => console.log(`Arraial do Rebote no ar: http://localhost:${p}`), e => { console.error(e.message); process.exit(1); });
  for (const sinal of ['SIGTERM', 'SIGINT']) process.on(sinal, () => s.fechar().then(() => process.exit(0)));
}
module.exports = { criarServidor };
