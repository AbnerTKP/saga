// O cartão do Pix ("ajude a manter a Saga no ar"): quando ele aparece, e o desenho do QR.
//
// O código vem pronto do servidor (`GET /pix`, montado em `server/pix.mjs` com a chave do
// `.env` da VPS); aqui só se decide a vez e se desenha. O QR é feito no próprio app, sem
// serviço de fora: imagem buscada num site seria a Saga pedindo a um estranho o caminho do
// dinheiro — e o CSP nem deixaria.

import qrcode from 'qrcode-generator';

/**
 * A semana do cartão: ela começa na primeira vez que ele aparece, e dentro dela o cartão volta
 * nas primeiras `VEZES_DO_PIX` vezes que a Saga abre — fechar esconde só até a próxima abertura.
 * O pedido do dono (14/12/2026): "mesmo fechando a notificação, quero que ela apareça nas
 * próximas 5 vezes que abrir o saga a cada 7 dias". Na v0.83.0 era uma vez só por semana.
 */
export const INTERVALO_DO_PIX = 7 * 24 * 60 * 60 * 1000;
export const VEZES_DO_PIX = 5;

/** Do computador, como as outras `cantinho.*`: trocar de conta não recomeça a semana. */
export const CHAVE_DO_PIX = 'cantinho.pixSemana';
/** A da v0.83.0 ("fechado em"), que a regra nova não lê mais: apagada ao abrir. */
export const CHAVE_ANTIGA_DO_PIX = 'cantinho.pixFechadoEm';

/** Quando a semana começou, e quantas vezes o cartão já apareceu nela. */
export type SemanaDoPix = { inicio: number; vezes: number };

const UM_DIA = 24 * 60 * 60 * 1000;

/** A semana guardada, ou null se não houver uma que preste (aí começa outra). */
export function lerSemana(texto: string | null | undefined): SemanaDoPix | null {
  if (!texto) return null;
  try {
    const s = JSON.parse(texto) as Partial<SemanaDoPix> | null;
    const inicio = Number(s?.inicio);
    const vezes = Number(s?.vezes);
    if (!Number.isFinite(inicio) || inicio <= 0 || !Number.isInteger(vezes) || vezes < 0) return null;
    return { inicio, vezes };
  } catch {
    return null;
  }
}

/** Guarda a semana; sem storage (modo privado, cota cheia), vale até fechar a Saga. */
export function anotarSemanaDoPix(semana: SemanaDoPix | null): void {
  try {
    if (semana) localStorage.setItem(CHAVE_DO_PIX, JSON.stringify(semana));
  } catch { /* sem storage */ }
}

/**
 * Uma abertura da Saga: se o cartão aparece, e a semana como fica anotada depois dela.
 *
 * Sem código (servidor com o Pix desligado, ou antigo, sem a rota) nunca aparece, e a abertura
 * não conta — senão o Pix desligado gastaria as vezes da semana em que ele for ligado.
 *
 * Um início no FUTURO quer dizer relógio que andou para trás (ou que estava adiantado):
 * obedecido, prenderia a semana até o relógio alcançar a data errada, talvez por anos. Mais de
 * um dia à frente é tratado como lixo, e começa outra semana.
 */
export function abrirPix(
  codigo: string | null | undefined,
  semana: SemanaDoPix | null,
  agora: number,
): { mostrar: boolean; semana: SemanaDoPix | null } {
  if (!codigo) return { mostrar: false, semana };
  const acabou = !semana || agora - semana.inicio >= INTERVALO_DO_PIX || semana.inicio > agora + UM_DIA;
  if (acabou) return { mostrar: true, semana: { inicio: agora, vezes: 1 } };
  if (semana.vezes < VEZES_DO_PIX) return { mostrar: true, semana: { inicio: semana.inicio, vezes: semana.vezes + 1 } };
  return { mostrar: false, semana };
}

/**
 * Copiou o código: quem copiou provavelmente pagou, e o cartão descansa até a semana virar.
 * Fechar, não — fechar só esconde até a próxima abertura.
 */
export function pixCopiado(semana: SemanaDoPix | null, agora: number): SemanaDoPix {
  const inicio = semana && semana.inicio <= agora + UM_DIA ? semana.inicio : agora;
  return { inicio, vezes: VEZES_DO_PIX };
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
