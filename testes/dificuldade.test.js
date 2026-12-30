// Entre quatro jogadores iguais, cada um ganharia 25% das rodadas.
const test = require('node:test'), assert = require('node:assert/strict');
const { vitorias } = require('./pessoa.js');
const entre = (v, a, b, oque) => assert.ok(v >= a && v <= b, `${oque}: ${Math.round(v * 100)}% (esperado entre ${a * 100}% e ${b * 100}%)`);

test('no fácil, quem está começando ganha com folga', () => entre(vitorias('iniciante', 0).ganha, 0.4, 0.75, 'iniciante no fácil'));
test('no médio, uma pessoa mediana ganha perto de uma em cada três', () => entre(vitorias('mediana', 1).ganha, 0.25, 0.45, 'mediana no médio'));
test('no difícil, quem joga bem sua, mas ganha às vezes', () => entre(vitorias('boa', 2).ganha, 0.15, 0.4, 'boa no difícil'));
test('cada nível é mais difícil que o anterior', () => {
  const [a, b, c] = [0, 1, 2].map(n => vitorias('mediana', n).ganha);
  assert.ok(a > b + 0.08 && b > c + 0.08, `mediana ganha ${[a, b, c].map(v => Math.round(v * 100) + '%').join(', ')}`);
});
