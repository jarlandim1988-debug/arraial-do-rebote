// A ligação com o servidor das salas: insiste enquanto ele acorda, volta sozinha depois de uma queda e mede o atraso.
const Rede = (() => {
  const P = typeof Pacote !== 'undefined' ? Pacote : require('./pacote.js');
  const SEM_VOLTA = new Set([4000, 4001, 4002, 1008, 1013]);   // o servidor fechou de propósito: não adianta insistir

  // situações: desligada → ligando → ligada → (caiu) voltando → ligada
  function criar({ endereco, carta, estado, mudou, ficha = null, versao = P.VERSAO, pausa = 1500, desiste = 120000, espera = 25000 }) {
    let w = null, situacao = 'desligada', desde = 0, relogio = 0, relogioEco = 0, ecos = [];
    const mudar = (s, por) => { if (s === situacao && !por) return; situacao = s; mudou(s, por); };
    const parar = () => { clearTimeout(relogio); clearTimeout(relogioEco); if (w) { const v = w; w = null; v.onopen = v.onclose = v.onmessage = v.onerror = null; try { v.close(); } catch { /* já fechou */ } } };

    function ligar() { if (situacao !== 'desligada') return; desde = Date.now(); mudar('ligando'); tentar(); }
    function desligar() { situacao = 'desligada'; ficha = null; parar(); }

    function tentar() {
      parar(); let v;
      try { v = w = new WebSocket(`${endereco}?v=${versao}`); } catch { return falhou({ code: 0 }); }
      v.binaryType = 'arraybuffer';
      relogio = setTimeout(() => falhou({ code: 0 }), espera);
      v.onopen = () => { clearTimeout(relogio); ecos = []; eco(4); if (ficha) dizer('voltar', { ficha }); mudar('ligada'); };
      v.onclose = falhou;
      v.onmessage = ({ data }) => {
        if (typeof data !== 'string') return estado(data);
        let m; try { m = JSON.parse(data); } catch { return; }
        if (m.t === 'eco') { ecos.push(performance.now() - m.c); if (ecos.length > 9) ecos.shift(); return; }
        if (m.t === 'entrou') ficha = m.ficha;
        if (m.t === 'saiu' || (m.t === 'erro' && m.por === 'sumiu')) ficha = null;
        carta(m);
      };
    }
    function falhou(e) {
      if (situacao === 'ligada') { desde = Date.now(); mudar(ficha ? 'voltando' : 'ligando'); }
      parar();
      if (SEM_VOLTA.has(e.code)) { ficha = null; return mudar('desligada', e.reason || 'fechou'); }
      if (Date.now() - desde > desiste) { ficha = null; return mudar('desligada', 'sem-servidor'); }
      relogio = setTimeout(tentar, pausa);
    }

    const aberta = () => w && w.readyState === 1;
    const dizer = (t, r) => { if (aberta()) w.send(JSON.stringify({ t, ...r })); };
    const mandar = b => { if (aberta()) w.send(b); };
    // Algumas medidas rápidas ao ligar, depois uma a cada 2,5 s.
    function eco(rapidas) { dizer('eco', { c: performance.now() }); relogioEco = setTimeout(() => eco(Math.max(0, rapidas - 1)), rapidas > 0 ? 250 : 2500); }
    // Ida e volta em segundos: entre a melhor medida e a do meio, para uma demora isolada não atrapalhar.
    function atraso() { if (!ecos.length) return 0.15; const v = ecos.slice().sort((a, b) => a - b); return (v[0] + v[v.length >> 1]) / 2000; }

    return { ligar, desligar, dizer, mandar, atraso, medidas: () => ecos.length, ficha: () => ficha, get situacao() { return situacao; } };
  }
  return { criar };
})();
if (typeof module !== 'undefined') module.exports = Rede;
