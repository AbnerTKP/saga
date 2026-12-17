// O cartão do Pix ("ajude a manter a Saga no ar"): quando ele aparece, e o desenho do QR.
//
// O código vem pronto do servidor (`GET /pix`, montado em `server/pix.mjs` com a chave do
// `.env` da VPS); aqui só se desenha. O QR é feito no próprio app, sem serviço de fora: imagem
// buscada num site seria a Saga pedindo a um estranho o caminho do dinheiro — e o CSP nem
// deixaria.
//
// Quando ele aparece: TODA vez que a Saga abre, se o servidor tem Pix. O pedido do dono
// (17/12/2026): "deixe na real para todas as vezes que abrir o saga". Fechar, "Agora não" e
// copiar escondem só até a próxima abertura, e nada fica anotado no computador.

import qrcode from 'qrcode-generator';

/**
 * O que as regras de antes anotavam no computador: o "fechado em" da v0.83.0 (uma vez por
 * semana) e a semana da v0.83.1 (as 5 primeiras aberturas de cada 7 dias). Ninguém lê mais;
 * a Saga apaga ao abrir, para não ficar lixo nas máquinas de quem passou por aquelas versões.
 */
export const CHAVES_ANTIGAS_DO_PIX = ['cantinho.pixFechadoEm', 'cantinho.pixSemana'];

/** Apaga as `CHAVES_ANTIGAS_DO_PIX`. */
export function esquecerAsContasDoPix(storage: Pick<Storage, 'removeItem'>): void {
  for (const chave of CHAVES_ANTIGAS_DO_PIX) storage.removeItem(chave);
}

/**
 * Os módulos do QR, linha a linha. Correção 'M' (15%), a de costume: na tela não há sujeira
 * nem dobra, e mais correção só engrossaria a grade num quadrado de 128 px.
 */
export function matrizDoQr(texto: string): boolean[][] {
  const q = qrcode(0, 'M');
  q.addData(texto);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => q.isDark(y, x)));
}

/**
 * Um `<path>` só para todos os módulos escuros, um quadrado de 1×1 por módulo: cerca de mil
 * `<rect>` virariam mil nós no React a cada desenho do canto dos avisos.
 */
export function caminhoDoQr(matriz: boolean[][]): string {
  let d = '';
  matriz.forEach((linha, y) => linha.forEach((escuro, x) => { if (escuro) d += `M${x} ${y}h1v1h-1z`; }));
  return d;
}
