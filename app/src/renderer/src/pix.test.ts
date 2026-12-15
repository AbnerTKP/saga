import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERVALO_DO_PIX, caminhoDoQr, deveMostrarPix, lerFechadoEm, matrizDoQr } from './pix.ts';

const AGORA = Date.UTC(2026, 11, 14, 12);
const DIA = 24 * 60 * 60 * 1000;
// Um código no formato que o servidor manda (CNPJ de exemplo, com dígito válido).
const CODIGO =
  '00020126360014br.gov.bcb.pix0114112223330001815204000053039865802BR' +
  '5910Saga Teste6008Campinas62070503***6304ABCD';

test('sem código o cartão nunca aparece: Pix desligado ou servidor antigo', () => {
  assert.equal(deveMostrarPix(null, null, AGORA), false);
  assert.equal(deveMostrarPix('', null, AGORA), false);
  assert.equal(deveMostrarPix(undefined, null, AGORA), false);
});

test('nunca fechado, aparece', () => {
  assert.equal(deveMostrarPix(CODIGO, null, AGORA), true);
});

test('fechado, volta só depois de uma semana (a escolha do dono)', () => {
  assert.equal(INTERVALO_DO_PIX, 7 * DIA);
  assert.equal(deveMostrarPix(CODIGO, AGORA - 6 * DIA, AGORA), false);
  assert.equal(deveMostrarPix(CODIGO, AGORA - 7 * DIA + 1, AGORA), false);
  assert.equal(deveMostrarPix(CODIGO, AGORA - 7 * DIA, AGORA), true);
  assert.equal(deveMostrarPix(CODIGO, AGORA - 40 * DIA, AGORA), true);
});

test('um "fechado em" muito no futuro é relógio errado, e não esconde o cartão por anos', () => {
  assert.equal(deveMostrarPix(CODIGO, AGORA + 2 * 60 * 60 * 1000, AGORA), false); // horas: fuso, relógio torto
  assert.equal(deveMostrarPix(CODIGO, AGORA + 400 * DIA, AGORA), true);
});

test('o instante guardado: número bom passa, o resto vira "nunca fechado"', () => {
  assert.equal(lerFechadoEm(String(AGORA)), AGORA);
  assert.equal(lerFechadoEm(null), null);
  assert.equal(lerFechadoEm(''), null);
  assert.equal(lerFechadoEm('ontem'), null);
  assert.equal(lerFechadoEm('-5'), null);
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
