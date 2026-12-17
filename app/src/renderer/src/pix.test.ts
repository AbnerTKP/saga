import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAVES_ANTIGAS_DO_PIX, caminhoDoQr, esquecerAsContasDoPix, matrizDoQr } from './pix.ts';

// Um código no formato que o servidor manda (CNPJ de exemplo, com dígito válido).
const CODIGO =
  '00020126360014br.gov.bcb.pix0114112223330001815204000053039865802BR' +
  '5910Saga Teste6008Campinas62070503***6304ABCD';

test('ao abrir, some o que a v0.83.0 e a v0.83.1 contavam, e só isso', () => {
  // A regra de hoje não anota nada; o que ficou daquelas versões é lixo no computador.
  assert.deepEqual(CHAVES_ANTIGAS_DO_PIX, ['cantinho.pixFechadoEm', 'cantinho.pixSemana']);
  const guardado = new Map([
    ['cantinho.pixFechadoEm', '1765713600000'],
    ['cantinho.pixSemana', '{"inicio":1765713600000,"vezes":5}'],
    ['cantinho.sessao', 'token'],
  ]);
  esquecerAsContasDoPix({ removeItem: (chave) => { guardado.delete(chave); } });
  assert.deepEqual([...guardado.keys()], ['cantinho.sessao']);
});

test('o QR do código é um quadrado com os três olhos nos cantos', () => {
  const m = matrizDoQr(CODIGO);
  const n = m.length;
  assert.ok(n >= 21 && (n - 17) % 4 === 0, `tamanho de QR inválido: ${n}`);
  assert.ok(m.every((linha) => linha.length === n));
  // O olho (7×7): borda escura, anel claro, miolo 3×3 escuro — em cima à esquerda, em cima à
  // direita e embaixo à esquerda. É o que a câmera procura primeiro.
  const olho = (x0: number, y0: number) => {
    for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
      const borda = x === 0 || y === 0 || x === 6 || y === 6;
      const miolo = x >= 2 && x <= 4 && y >= 2 && y <= 4;
      assert.equal(m[y0 + y][x0 + x], borda || miolo, `olho em (${x0},${y0}), módulo (${x},${y})`);
    }
  };
  olho(0, 0);
  olho(n - 7, 0);
  olho(0, n - 7);
});

test('o caminho desenha um quadrado por módulo escuro, e nada nos claros', () => {
  const m = [[true, false], [false, true]];
  assert.equal(caminhoDoQr(m), 'M0 0h1v1h-1zM1 1h1v1h-1z');
  const grande = matrizDoQr(CODIGO);
  const escuros = grande.flat().filter(Boolean).length;
  assert.equal(caminhoDoQr(grande).split('M').length - 1, escuros);
});
