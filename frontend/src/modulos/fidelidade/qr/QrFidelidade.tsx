import { useId, useMemo } from 'react';
import { calcularGeometria } from './geometria';

interface QrFidelidadeProps {
  /** Endereço que o QR abre (URL pública do cartão). */
  url: string;
  /** Arquivo do logo no centro. */
  logo?: string;
  /** Fundo branco (impressão, padrão) ou transparente. */
  fundo?: 'branco' | 'transparente';
  /** marca = cores da marca; preto = preto no branco, para papel térmico. */
  tom?: 'marca' | 'preto';
  className?: string;
  titulo?: string;
}

/**
 * QR do Cartão Fidelidade no estilo aprovado: bolinhas vinho, olhos arredondados vinho, placa creme
 * com anel dourado e o logo no centro (correção nível H). Desenhado em SVG a partir da matriz da
 * biblioteca `qrcode`; só usa os tokens de cor da marca.
 */
export default function QrFidelidade({ url, logo, fundo = 'branco', tom = 'marca', className = '', titulo = 'QR Code do Cartão Fidelidade La Truffa' }: QrFidelidadeProps) {
  const geo = useMemo(() => calcularGeometria(url), [url]);
  const idClip = useId().replace(/:/g, '');
  const { placa, total } = geo;
  const lado = placa.raioLogo * 2 * 0.96;
  const preto = tom === 'preto';
  const arquivoLogo = logo ?? (preto ? '/marca/logo-mono.png' : '/marca/logo.png');

  return (
    <svg
      role="img"
      aria-label={titulo}
      viewBox={`0 0 ${total} ${total}`}
      xmlns="http://www.w3.org/2000/svg"
      className={`block ${className}`}
      shapeRendering="geometricPrecision"
      data-testid="qr-fidelidade"
    >
      {fundo === 'branco' && <rect width={total} height={total} className="fill-white" />}
      <path d={geo.caminhoPontos} className={preto ? 'fill-black' : 'fill-vinho'} />
      <path d={geo.caminhoOlhos} className={preto ? 'fill-black' : 'fill-vinho'} fillRule="evenodd" />
      <circle cx={placa.cx} cy={placa.cy} r={placa.r} className={preto ? 'fill-white stroke-black' : 'fill-creme-claro stroke-dourado'} strokeWidth={placa.larguraAnel} />
      <clipPath id={idClip}>
        <circle cx={placa.cx} cy={placa.cy} r={lado / 2} />
      </clipPath>
      <image
        href={arquivoLogo}
        x={placa.cx - lado / 2}
        y={placa.cy - lado / 2}
        width={lado}
        height={lado}
        preserveAspectRatio="xMidYMid meet"
        clipPath={`url(#${idClip})`}
      />
    </svg>
  );
}
