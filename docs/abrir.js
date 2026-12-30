// Primeira coisa a carregar: barra de progresso, bandeirinhas e o aviso de quando alguma parte não baixa.
for (const v of document.querySelectorAll('.varal')) v.innerHTML = '<i></i>'.repeat(40);
function andou(p) { document.getElementById('barra').style.width = p + '%'; }
function falhou(texto) {
  document.getElementById('textoErro').textContent = texto;
  document.getElementById('erro').hidden = false;
  document.getElementById('tentar').onclick = () => location.reload();
}
andou(8);
addEventListener('load', e => { const p = e.target.tagName === 'SCRIPT' && e.target.dataset.passo; if (p) andou(p); }, true);
addEventListener('error', e => { if (e.target.tagName === 'SCRIPT') falhou('Uma parte do jogo não baixou. Confira a internet e tente de novo.'); }, true);
