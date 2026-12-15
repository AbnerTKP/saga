// O cartão do Pix ("ajude a manter a Saga no ar"): quando ele aparece, e o desenho do QR.
//
// O código vem pronto do servidor (`GET /pix`, montado em `server/pix.mjs` com a chave do
// `.env` da VPS); aqui só se decide a vez e se desenha. O QR é feito no próprio app, sem
// serviço de fora: imagem buscada num site seria a Saga pedindo a um estranho o caminho do
// dinheiro — e o CSP nem deixaria.

import qrcode from 'qrcode-generator';

/** Uma vez por semana: a escolha do dono (14/12/2026). Fechar ou copiar esconde por isto. */
export const INTERVALO_DO_PIX = 7 * 24 * 60 * 60 * 1000;

/** Do computador, como as outras `cantinho.*`: quem fechou não vê de novo trocando de conta. */
export const CHAVE_DO_PIX = 'cantinho.pixFechadoEm';

/** O instante guardado, ou null se não houver um que preste. */
export function lerFechadoEm(texto: string | null | undefined): number | null {
  if (!texto) return null;
  const n = Number(texto);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Se o cartão aparece agora. Sem código (servidor com o Pix desligado, ou antigo, sem a rota)
 * nunca. Nunca fechado, sim. Fechado, só passada uma semana.
 *
 * Um "fechado em" no FUTURO quer dizer relógio que andou para trás (ou que estava adiantado
 * quando fechou): obedecido, esconderia o cartão até o relógio alcançar a data errada, talvez
 * por anos. Mais de um dia à frente é tratado como lixo.
 */
export function deveMostrarPix(codigo: string | null | undefined, fechadoEm: number | null, agora: number): boolean {
  if (!codigo) return false;
  if (fechadoEm === null || fechadoEm > agora + 24 * 60 * 60 * 1000) return true;
  return agora - fechadoEm >= INTERVALO_DO_PIX;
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
