// A ligação do aparelho com o servidor: insiste enquanto ele acorda, volta sozinha depois de uma queda e sabe a hora de desistir.
const test = require('node:test'), assert = require('node:assert/strict'), net = require('node:net');
const { criarServidor } = require('../servidor/index.js'), Rede = require('../docs/rede.js'), P = require('../docs/pacote.js');
const espera = ms => new Promise(ok => setTimeout(ok, ms));
const ate = async (f, ms = 5000) => { const fim = Date.now() + ms; for (;;) { const v = f(); if (v) return v; if (Date.now() > fim) throw new Error('esperou demais: ' + f); await espera(5); } };

// Fica entre o aparelho e o servidor, para cortar a internet na hora que o teste quiser.
async function cabo(t, destino) {
  const abertos = new Set(); let cortado = false;
  const s = net.createServer(a => { if (cortado) return a.destroy(); const b = net.connect(destino()); for (const x of [a, b]) { abertos.add(x); x.on('error', () => {}); x.on('close', () => { abertos.delete(x); a.destroy(); b.destroy(); }); } a.pipe(b).pipe(a); });
  await new Promise(ok => s.listen(0, '127.0.0.1', ok)); t.after(() => { for (const x of abertos) x.destroy(); s.close(); });
  return { porta: s.address().port, cortar: () => { cortado = true; for (const x of abertos) x.destroy(); }, emendar: () => { cortado = false; } };
}
function aparelho(t, porta, op = {}) {
  const c = { cartas: [], estados: [], fases: [], fim: null };
  c.r = Rede.criar({ endereco: `ws://127.0.0.1:${porta}/salas`, carta: m => c.cartas.push(m), estado: b => c.estados.push(P.lerEstado(b)), mudou: (s, por) => { c.fases.push(s); if (por) c.fim = por; }, pausa: 60, ...op });
  c.ultima = tipo => c.cartas.findLast(m => m.t === tipo); t.after(() => c.r.desligar()); return c;
}
const servidor = async t => { const s = criarServidor(), porta = await s.abrir(0); t.after(() => s.fechar()); return porta; };

test('liga, conversa e mede o atraso', async t => {
  const a = aparelho(t, await servidor(t)); a.r.ligar(); await ate(() => a.r.situacao === 'ligada'); assert.deepEqual(a.fases, ['ligando', 'ligada']);
  a.r.dizer('criar', { publica: true, bicho: 0 }); await ate(() => a.ultima('entrou')); await ate(() => a.r.medidas() >= 3); assert.ok(a.r.atraso() < 0.1); assert.equal(a.ultima('eco'), undefined, 'o eco fica por dentro');
});

test('servidor dormindo: insiste até ele acordar', async t => {
  let porta = 1; const c = await cabo(t, () => ({ port: porta, host: '127.0.0.1' })), a = aparelho(t, c.porta); a.r.ligar(); await espera(500); assert.equal(a.r.situacao, 'ligando');
  porta = await servidor(t); await ate(() => a.r.situacao === 'ligada'); assert.deepEqual(a.fases, ['ligando', 'ligada'], 'avisa uma vez só');
});

test('caiu no meio: volta sozinha para o mesmo lugar', async t => {
  const porta = await servidor(t), c = await cabo(t, () => ({ port: porta, host: '127.0.0.1' })), a = aparelho(t, c.porta), b = aparelho(t, porta); a.r.ligar(); b.r.ligar(); await ate(() => a.r.situacao === 'ligada' && b.r.situacao === 'ligada');
  a.r.dizer('criar', { publica: false, bicho: 2, nome: 'Ana' }); const e = await ate(() => a.ultima('entrou')); b.r.dizer('codigo', { codigo: e.sala.codigo, bicho: 1 }); await ate(() => b.ultima('entrou')); b.r.dizer('comecar'); await ate(() => a.estados.length > 3);
  c.cortar(); await ate(() => a.r.situacao === 'voltando'); await ate(() => b.ultima('sala').sala.lugares.some(l => l.nome === 'Ana' && !l.ligado)); const n = a.estados.length; await espera(200); c.emendar();
  await ate(() => a.r.situacao === 'ligada' && a.cartas.filter(m => m.t === 'entrou').length === 2); assert.equal(a.ultima('entrou').voce, e.voce); await ate(() => a.estados.length > n + 3); await ate(() => b.ultima('sala').sala.lugares.every(l => !l.gente || l.ligado));
});

test('sala que sumiu durante a queda: esquece a ficha e avisa', async t => {
  const porta = await servidor(t), a = aparelho(t, porta, { ficha: 'a'.repeat(32) }); a.r.ligar(); await ate(() => a.ultima('erro')); assert.equal(a.ultima('erro').por, 'sumiu'); assert.equal(a.r.ficha(), null); assert.equal(a.r.situacao, 'ligada');
});

test('depois de sair da sala não tenta voltar para ela', async t => {
  const porta = await servidor(t), a = aparelho(t, porta); a.r.ligar(); await ate(() => a.r.situacao === 'ligada'); a.r.dizer('criar', { publica: true, bicho: 0 }); await ate(() => a.r.ficha()); a.r.dizer('sair'); await ate(() => a.ultima('saiu')); assert.equal(a.r.ficha(), null);
});

test('fechamento definitivo não gera nova tentativa', async t => {
  const porta = await servidor(t), a = aparelho(t, porta, { versao: 0 }); a.r.ligar(); await ate(() => a.fim); assert.equal(a.fim, 'versao'); assert.equal(a.r.situacao, 'desligada'); const n = a.fases.length; await espera(400); assert.equal(a.fases.length, n);
});

test('sem servidor nenhum, uma hora desiste e diz', async t => {
  const a = aparelho(t, 1, { desiste: 400 }); a.r.ligar(); await ate(() => a.r.situacao === 'desligada', 3000); assert.equal(a.fim, 'sem-servidor');
});

test('desligar de propósito é silencioso e definitivo', async t => {
  const a = aparelho(t, await servidor(t)); a.r.ligar(); await ate(() => a.r.situacao === 'ligada'); a.r.desligar(); await espera(300); assert.equal(a.r.situacao, 'desligada'); assert.deepEqual(a.fases, ['ligando', 'ligada']); a.r.dizer('salas'); a.r.mandar(new ArrayBuffer(9));
});
