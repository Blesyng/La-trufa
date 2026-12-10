import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { encurtarUrlCartao, formatarValidadeImpressao } from './impressoraTermica';

export interface EtiquetaCodigoTermicaProps {
  loja?: string;
  codigo: string;
  expiraEm?: string | null;
  urlCartao: string;
}

/**
 * Cupom/etiqueta térmica 58 mm para impressão pelo navegador (fallback quando não há
 * impressora Bluetooth/USB conectada). Fica oculta na tela e é exibida só em `@media print`.
 */
export default function EtiquetaCodigoTermica({
  loja = 'La Truffa Doces',
  codigo,
  expiraEm,
  urlCartao,
}: EtiquetaCodigoTermicaProps) {
  if (typeof document === 'undefined') return null;

  const validade = formatarValidadeImpressao(expiraEm);
  const urlCurta = encurtarUrlCartao(urlCartao);
  const codigoFormatado = codigo.trim().toUpperCase().split('').join(' ');

  return createPortal(
    <div className="somente-impressao-codigo" aria-hidden="true">
      <div className="etiqueta-codigo-termica">
        <p className="text-sm font-extrabold uppercase tracking-wide">{loja}</p>
        <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wider">Cartão Fidelidade</p>
        <div className="my-2 border-t border-dashed border-black" />
        <p className="font-codigo text-4xl font-extrabold leading-none tracking-[0.2em] tabular-nums">
          {codigoFormatado}
        </p>
        <div className="my-2 border-t border-dashed border-black" />
        {validade && <p className="text-xs font-semibold">Válido até {validade}</p>}
        <p className="mt-1.5 text-[11px] font-semibold">Escaneie o QR ou acesse:</p>
        {urlCurta && <p className="break-all text-[10px]">{urlCurta}</p>}
        <div className="mt-2 flex justify-center">
          <QRCodeSVG value={urlCartao} size={136} level="M" />
        </div>
      </div>
    </div>,
    document.body
  );
}
