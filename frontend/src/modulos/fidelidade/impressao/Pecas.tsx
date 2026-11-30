import { Smartphone } from 'lucide-react';
import { BrilhoDourado, CaldaChocolate, Coracao, LogoMarca, OndaRodape } from '../../../componentes/marca';
import QrFidelidade from '../qr/QrFidelidade';
import { FORMATOS } from './formatos';

/** Pôster A5 (148 × 210 mm = 559 × 794 px a 96 dpi). Para A4 o pai amplia com transform. */
export function PosterFidelidade({ url }: { url: string }) {
  return (
    <div className="relative h-[794px] w-[559px] overflow-hidden bg-creme-claro text-vinho" data-testid="poster">
      <CaldaChocolate altura={86} className="absolute inset-x-0 top-0" />
      <div className="relative flex h-full flex-col items-center px-8 pt-[52px]">
        <div className="relative">
          <LogoMarca largura={150} />
          <Coracao tamanho={38} className="absolute -left-16 top-8 -rotate-12" />
          <Coracao tamanho={34} className="absolute -right-16 top-2 rotate-12" />
        </div>

        <div className="relative mt-1 flex items-center">
          <BrilhoDourado tamanho={42} className="absolute -left-14 top-6" />
          <BrilhoDourado lado="direita" tamanho={42} className="absolute -right-14 top-2" />
          <h1 className="rounded-[3.2rem] bg-vinho px-10 py-2 text-center font-marca text-[2.7rem] font-normal leading-[1.05] text-white shadow-marca">
            Cartão<br />Fidelidade
          </h1>
        </div>

        <p className="mt-3 text-center text-[1.2rem] font-bold leading-tight text-vinho">Compre, acumule<br />compras e ganhe</p>
        <p className="mt-2 rounded-pilula border-2 border-dourado bg-coral-claro px-8 py-0.5 text-[1.7rem] font-extrabold text-vinho">
          1 dindin GRÁTIS!
        </p>

        <div className="relative mt-3">
          <svg aria-hidden="true" viewBox="0 0 60 120" width="46" height="92" className="absolute -left-14 top-2 text-coral">
            <path d="M44 6 C6 20 4 70 40 100" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <path d="M28 100 L42 102 L36 88" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="rounded-[2rem] border-[5px] border-dourado bg-white p-2.5 shadow-marca">
            <QrFidelidade url={url} className="h-[196px] w-[196px]" />
          </div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-[1.6rem] bg-vinho px-4 py-2 text-white shadow-marca">
            <Smartphone aria-hidden="true" size={34} className="shrink-0 text-dourado" />
            <span className="text-lg font-extrabold leading-tight">Escaneie o<br />QR Code</span>
          </div>
          <p className="max-w-[190px] text-sm font-semibold leading-snug text-vinho">e participe do nosso<br />Cartão Fidelidade!</p>
        </div>
      </div>
      <OndaRodape altura={64} className="absolute inset-x-0 bottom-0" />
    </div>
  );
}

const PX_POR_MM = 96 / 25.4;

export interface FormatoEtiqueta {
  /** largura × altura da etiqueta em mm */
  larguraMm: number;
  alturaMm: number;
}

/** Uma etiqueta: logo, QR pequeno e 4 caixinhas para escrever o código. Tamanho em mm. */
export function EtiquetaFidelidade({ url, larguraMm, alturaMm }: FormatoEtiqueta & { url: string }) {
  const pad = Math.max(1.2, alturaMm * 0.07);
  const qr = alturaMm - 2 * pad - alturaMm * 0.04;
  const direita = larguraMm - qr - 3 * pad;
  const caixa = Math.min(direita / 4 - 1, alturaMm * 0.21);
  const logoPx = Math.round(alturaMm * (alturaMm < 40 ? 0.34 : 0.36) * PX_POR_MM);
  return (
    <div
      className="relative flex items-center overflow-hidden rounded-[1.6mm] border border-coral bg-creme-claro text-vinho"
      style={{ width: `${larguraMm}mm`, height: `${alturaMm}mm`, padding: `${pad}mm`, gap: `${pad}mm` }}
    >
      <div className="shrink-0 rounded-[1.2mm] border border-dourado bg-white" style={{ width: `${qr}mm`, height: `${qr}mm`, padding: '0.6mm' }}>
        <QrFidelidade url={url} className="h-full w-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-center justify-between text-center" style={{ height: '100%' }}>
        <LogoMarca largura={logoPx} />
        {alturaMm >= 40 && <p className="font-marca leading-none" style={{ fontSize: `${alturaMm * 0.1}mm` }}>Cartão Fidelidade</p>}
        <p className="font-bold leading-none" style={{ fontSize: `${Math.max(1.8, alturaMm * 0.065)}mm` }}>Escreva seu código:</p>
        <div className="flex" style={{ gap: '1mm' }}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="rounded-[0.8mm] border-[0.35mm] border-vinho bg-white" style={{ width: `${caixa}mm`, height: `${caixa * 1.1}mm` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Folha A4 de etiquetas (12 ou 24), centralizada, pronta para papel adesivo. */
export function FolhaEtiquetas({ url, formato }: { url: string; formato: 'etiquetas-12' | 'etiquetas-24' }) {
  const f = FORMATOS[formato];
  return (
    <div
      className="grid content-center justify-center bg-white"
      style={{ width: '210mm', height: '297mm', gridTemplateColumns: `repeat(${f.colunas}, ${f.larguraMm}mm)`, gridAutoRows: `${f.alturaMm}mm` }}
      data-testid="folha-etiquetas"
    >
      {Array.from({ length: f.colunas * f.linhas }, (_, i) => (
        <EtiquetaFidelidade key={i} url={url} larguraMm={f.larguraMm} alturaMm={f.alturaMm} />
      ))}
    </div>
  );
}
