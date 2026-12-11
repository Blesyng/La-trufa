import { createPortal } from 'react-dom';
import { LogoMarca } from '../../../componentes/marca';
import QrFidelidade from '../qr/QrFidelidade';
import { encurtarUrlCartao, formatarValidadeImpressao } from './impressoraTermica';
import { lerOpcoesEtiqueta, medidasEtiqueta, type OpcoesEtiqueta } from './opcoesEtiqueta';

export interface EtiquetaCodigoTermicaProps {
  loja?: string;
  codigo: string;
  expiraEm?: string | null;
  urlCartao: string;
  /** Opções de papel/logo/fonte/QR; sem isso usa a escolha lembrada neste aparelho. */
  opcoes?: OpcoesEtiqueta;
}

const PX_POR_MM = 96 / 25.4;

/**
 * Corpo da etiqueta em tamanho real (mm): logo, código grande, QR com logo e validade.
 * Serve tanto para a pré-visualização quanto para a impressão do navegador, preto no branco.
 */
export function CorpoEtiquetaCodigo({ loja = 'La Truffa Doces', codigo, expiraEm, urlCartao, opcoes }: EtiquetaCodigoTermicaProps) {
  const op = opcoes ?? lerOpcoesEtiqueta();
  const texto = codigo.trim().toUpperCase();
  const m = medidasEtiqueta(op, texto.length);
  const validade = formatarValidadeImpressao(expiraEm);
  const urlCurta = encurtarUrlCartao(urlCartao);

  return (
    <div
      className="etiqueta-codigo-termica box-border bg-white text-center text-black"
      style={{ width: `${m.larguraMm}mm`, paddingInline: '2mm' }}
      data-testid="etiqueta-codigo"
      data-papel-mm={m.larguraMm}
    >
      <LogoMarca variante="mono" largura={Math.round(m.logoMm * PX_POR_MM)} alt={loja} className="mx-auto" />
      <div className="my-[1.5mm] border-t border-dashed border-black" />
      <p
        className="whitespace-nowrap font-codigo font-extrabold leading-none"
        style={{ fontSize: `${m.fonteCodigoMm}mm`, letterSpacing: '0.12em', paddingLeft: '0.12em' }}
        aria-label={`Código ${texto.split('').join(' ')}`}
      >
        {texto}
      </p>
      <div className="my-[1.5mm] border-t border-dashed border-black" />
      {validade && <p className="text-[3mm] font-semibold leading-tight">Válido até {validade}</p>}
      <p className="mt-[1mm] text-[2.8mm] font-semibold leading-tight">Escaneie e veja seu cartão:</p>
      <div className="mx-auto mt-[1mm]" style={{ width: `${m.qrMm}mm`, height: `${m.qrMm}mm` }}>
        <QrFidelidade url={urlCartao} tom="preto" className="h-full w-full" />
      </div>
      {urlCurta && <p className="mt-[1mm] whitespace-nowrap leading-tight" style={{ fontSize: `${Math.min(2.4, m.utilMm / (urlCurta.length * 0.58))}mm` }}>{urlCurta}</p>}
    </div>
  );
}

/**
 * Etiqueta para impressão pelo navegador (fallback quando não há impressora Bluetooth/USB).
 * Fica oculta na tela e é exibida só em `@media print`.
 */
export default function EtiquetaCodigoTermica(props: EtiquetaCodigoTermicaProps) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="somente-impressao-codigo" aria-hidden="true">
      <CorpoEtiquetaCodigo {...props} />
    </div>,
    document.body
  );
}
