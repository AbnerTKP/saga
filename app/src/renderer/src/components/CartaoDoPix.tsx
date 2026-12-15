import { useMemo, useState } from 'react';
import { copiarTexto } from '../copiar';
import { caminhoDoQr, matrizDoQr } from '../pix';
import { Icon } from './Icon';

/**
 * O cartão do Pix, no canto dos avisos: a opção C escolhida pelo dono (14/12/2026), deitado,
 * com o QR sempre à vista ao lado do texto. Na largura máxima da pilha (420 px), com metade da
 * altura do cartão do convite, e sem sumir sozinho — quem vai pagar precisa de tempo para
 * pegar o celular.
 *
 * Fechar e "Agora não" escondem até a próxima vez que a Saga abrir; copiar encerra a semana do
 * cartão (`pix.ts`). Copiar não fecha: quem copiou ainda pode querer o QR, se o banco do
 * computador não aceitar o colar.
 */
export function CartaoDoPix({ codigo, onFechar, onCopiou }: {
  codigo: string;
  onFechar: () => void;
  onCopiou: () => void;
}) {
  const qr = useMemo(() => {
    const matriz = matrizDoQr(codigo);
    return { lado: matriz.length, caminho: caminhoDoQr(matriz) };
  }, [codigo]);
  const [copia, setCopia] = useState<'parado' | 'copiando' | 'copiado' | 'falhou'>('parado');

  const copiar = async () => {
    setCopia('copiando');
    const deu = await copiarTexto(codigo);
    setCopia(deu ? 'copiado' : 'falhou');
    if (deu) onCopiou();
  };

  // Margem clara de 3 módulos em volta: a câmera precisa de um contorno branco para achar o
  // QR, e em volta do cartão o fundo é escuro.
  const margem = 3;
  const caixa = qr.lado + 2 * margem;

  return (
    <div className="cartao-do-pix" role="dialog" aria-label="Ajude a manter a Saga no ar">
      <svg
        className="cartao-do-pix-qr"
        viewBox={`${-margem} ${-margem} ${caixa} ${caixa}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label="QR Code do Pix"
      >
        <rect className="cartao-do-pix-qr-fundo" x={-margem} y={-margem} width={caixa} height={caixa} />
        <path className="cartao-do-pix-qr-modulos" d={qr.caminho} />
      </svg>
      <div className="cartao-do-pix-corpo">
        <span className="cartao-do-pix-rotulo">
          <Icon name="coracao" size={14} />Saga · Pix
          <button type="button" className="icon aviso-fechar" title="Fechar" onClick={onFechar}>
            <Icon name="close" size={14} />
          </button>
        </span>
        <span className="cartao-do-pix-titulo">Ajude a manter a Saga no ar</span>
        <span className="cartao-do-pix-detalhe">
          {copia === 'falhou'
            ? 'Não consegui copiar. Aponte a câmera do app do banco para o QR.'
            : 'Aponte a câmera do app do banco, ou copie o código.'}
        </span>
        <span className="cartao-do-pix-botoes">
          <button type="button" className="primary sm" disabled={copia === 'copiando'} onClick={copiar}>
            {copia === 'copiado' ? 'Copiado' : 'Copiar código'}
          </button>
          <button type="button" className="secundario sm" onClick={onFechar}>Agora não</button>
        </span>
      </div>
    </div>
  );
}
