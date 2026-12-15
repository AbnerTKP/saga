import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERVALO_DO_PIX, VEZES_DO_PIX, abrirPix, caminhoDoQr, lerSemana, matrizDoQr, pixCopiado, type SemanaDoPix } from './pix.ts';

const AGORA = Date.UTC(2026, 11, 14, 12);
const DIA = 24 * 60 * 60 * 1000;
// Um código no formato que o servidor manda (CNPJ de exemplo, com dígito válido).
const CODIGO =
  '00020126360014br.gov.bcb.pix0114112223330001815204000053039865802BR' +
  '5910Saga Teste6008Campinas62070503***6304ABCD';

/** Abre a Saga `n` vezes seguidas no mesmo instante e diz em quais o cartão apareceu. */
const abrirVezes = (n: number, semana: SemanaDoPix | null, agora: number) => {
  const vistas: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const r = abrirPix(CODIGO, semana, agora);
    vistas.push(r.mostrar);
    semana = r.semana;
  }
  return { vistas, semana };
};

test('sem código o cartão nunca aparece, e a abertura não gasta a semana', () => {
  for (const codigo of [null, '', undefined]) {
    assert.deepEqual(abrirPix(codigo, null, AGORA), { mostrar: false, semana: null });
  }
  const semana = { inicio: AGORA - DIA, vezes: 2 };
  assert.deepEqual(abrirPix(null, semana, AGORA), { mostrar: false, semana });
});

test('a semana começa na primeira abertura, e o cartão aparece nas 5 primeiras (o pedido do dono)', () => {
  assert.equal(VEZES_DO_PIX, 5);
  assert.equal(INTERVALO_DO_PIX, 7 * DIA);
  assert.deepEqual(abrirPix(CODIGO, null, AGORA), { mostrar: true, semana: { inicio: AGORA, vezes: 1 } });
  const { vistas, semana } = abrirVezes(7, null, AGORA);
  assert.deepEqual(vistas, [true, true, true, true, true, false, false]);
  assert.deepEqual(semana, { inicio: AGORA, vezes: 5 });
});

test('fechar não esconde por uma semana: ele volta na próxima abertura, até a quinta', () => {
  // Fechar não anota nada; quem conta é a abertura. Abrindo uma vez por dia:
  let semana: SemanaDoPix | null = null;
  const vistas = [];
  for (let dia = 0; dia < 7; dia++) {
    const r = abrirPix(CODIGO, semana, AGORA + dia * DIA);
    vistas.push(r.mostrar);
    semana = r.semana;
  }
  assert.deepEqual(vistas, [true, true, true, true, true, false, false]);
});

test('passados 7 dias do início, começa outra semana com mais 5', () => {
  const gasta = { inicio: AGORA, vezes: 5 };
  assert.equal(abrirPix(CODIGO, gasta, AGORA + 7 * DIA - 1).mostrar, false);
  assert.deepEqual(abrirPix(CODIGO, gasta, AGORA + 7 * DIA), { mostrar: true, semana: { inicio: AGORA + 7 * DIA, vezes: 1 } });
  // Mesmo que só 2 das 5 tenham sido usadas: a semana é de 7 dias, não de 5 vezes.
  assert.deepEqual(abrirPix(CODIGO, { inicio: AGORA, vezes: 2 }, AGORA + 9 * DIA).semana, { inicio: AGORA + 9 * DIA, vezes: 1 });
});

test('copiar o código encerra a semana: quem copiou provavelmente pagou', () => {
  const semana = pixCopiado({ inicio: AGORA, vezes: 2 }, AGORA + DIA);
  assert.deepEqual(semana, { inicio: AGORA, vezes: VEZES_DO_PIX });
  assert.equal(abrirPix(CODIGO, semana, AGORA + 3 * DIA).mostrar, false);
  assert.equal(abrirPix(CODIGO, semana, AGORA + 7 * DIA).mostrar, true);
  // Sem semana anotada (storage que falhou ao abrir), ela começa no instante da cópia.
  assert.deepEqual(pixCopiado(null, AGORA), { inicio: AGORA, vezes: VEZES_DO_PIX });
});

test('um início muito no futuro é relógio errado, e não prende o cartão por anos', () => {
  const horas = { inicio: AGORA + 2 * 60 * 60 * 1000, vezes: 5 }; // fuso, relógio torto: vale
  assert.equal(abrirPix(CODIGO, horas, AGORA).mostrar, false);
  const anos = { inicio: AGORA + 400 * DIA, vezes: 5 };
  assert.deepEqual(abrirPix(CODIGO, anos, AGORA), { mostrar: true, semana: { inicio: AGORA, vezes: 1 } });
  assert.deepEqual(pixCopiado(anos, AGORA), { inicio: AGORA, vezes: VEZES_DO_PIX });
});

test('a semana guardada: a boa passa, o resto vira "semana nova"', () => {
  assert.deepEqual(lerSemana(JSON.stringify({ inicio: AGORA, vezes: 3 })), { inicio: AGORA, vezes: 3 });
  for (const ruim of [null, undefined, '', 'ontem', 'null', '5', '{}', '{"inicio":-5,"vezes":1}', '{"inicio":1,"vezes":1.5}', `{"inicio":${AGORA}}`, `{"inicio":${AGORA},"vezes":-1}`]) {
    assert.equal(lerSemana(ruim), null, String(ruim));
  }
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
