import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { lerConfigPainel } from '../api';
import { baixarPngQr } from '../qr/exportarPng';
import { FORMATOS, type ChaveFormato } from './formatos';
import { EtiquetaFidelidade, FolhaEtiquetas, PosterFidelidade } from './Pecas';
import './impressao.css';

const URL_PADRAO = 'https://la-truffas.andersonfsantos.com/fidelidade';
const PX_POR_MM = 96 / 25.4;

/** Conteúdo de um formato, no tamanho real do papel. */
function Peca({ url, formato, quantidade }: { url: string; formato: ChaveFormato; quantidade: number }) {
  if (formato === 'poster-a5') return <PosterFidelidade url={url} />;
  if (formato === 'poster-a4') {
    // O pôster é desenhado em A5; para A4 amplia 1,414 (210/148) sem mudar o layout.
    return (
      <div style={{ width: '210mm', height: '297mm', overflow: 'hidden' }}>
        <div style={{ transform: 'scale(1.4189)', transformOrigin: '0 0', width: 559, height: 794 }}>
          <PosterFidelidade url={url} />
        </div>
      </div>
    );
  }
  if (formato === 'etiquetas-12' || formato === 'etiquetas-24') return <FolhaEtiquetas url={url} formato={formato} />;
  const f = FORMATOS.termica;
  return (
    <div>
      {Array.from({ length: quantidade }, (_, i) => (
        <div key={i} className="pagina-termica" style={{ width: `${f.larguraMm}mm`, height: `${f.alturaMm}mm` }}>
          <EtiquetaFidelidade url={url} larguraMm={f.larguraMm} alturaMm={f.alturaMm} />
        </div>
      ))}
    </div>
  );
}

export default function Imprimir() {
  const [url, setUrl] = useState(URL_PADRAO);
  const [formato, setFormato] = useState<ChaveFormato>('poster-a5');
  const [quantidade, setQuantidade] = useState(4);
  const [baixando, setBaixando] = useState(false);
  const [erro, setErro] = useState('');
  const [largura, setLargura] = useState(() => (typeof window === 'undefined' ? 390 : window.innerWidth));

  useEffect(() => {
    lerConfigPainel().then((c) => setUrl(c.url_publica)).catch(() => undefined);
    const aoRedimensionar = () => setLargura(window.innerWidth);
    window.addEventListener('resize', aoRedimensionar);
    return () => window.removeEventListener('resize', aoRedimensionar);
  }, []);

  const f = FORMATOS[formato];
  const pxPeca = f.larguraMm * PX_POR_MM;
  const zoom = useMemo(() => Math.min(1, (Math.min(largura, 448) - 64) / pxPeca), [largura, pxPeca]);

  const baixar = async () => {
    setErro('');
    setBaixando(true);
    try {
      await baixarPngQr(url);
    } catch {
      setErro('Não foi possível gerar o PNG neste aparelho. Use "Imprimir" e escolha salvar como PDF.');
    } finally {
      setBaixando(false);
    }
  };

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: ${f.pagina}; margin: 0; } }`}</style>
      <CartaoMarca como="div">
        <TituloMarca como="h2" tamanho="sm">O que imprimir</TituloMarca>
        <div role="radiogroup" aria-label="Modelo de impressão" className="mt-3 grid gap-2">
          {(Object.keys(FORMATOS) as ChaveFormato[]).map((k) => (
            <label
              key={k}
              className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-2 ${formato === k ? 'border-vinho bg-creme' : 'border-coral-claro bg-surface'}`}
            >
              <input type="radio" name="formato" value={k} checked={formato === k} onChange={() => setFormato(k)} className="size-5 accent-vinho" />
              <span>
                <span className="block text-sm font-bold">{FORMATOS[k].rotulo}</span>
                <span className="block text-xs text-text-muted">{FORMATOS[k].descricao}</span>
              </span>
            </label>
          ))}
        </div>
        {formato === 'termica' && (
          <label className="mt-3 flex items-center gap-3 text-sm font-semibold">
            Quantidade de etiquetas
            <input
              type="number" min={1} max={200} value={quantidade}
              onChange={(e) => setQuantidade(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
              className="min-h-12 w-24 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-center"
            />
          </label>
        )}
        <p className="mt-3 break-all text-xs text-text-muted">O QR abre: {url}</p>
        <div className="mt-4 grid gap-3">
          <BotaoPilula icone={<Printer size={20} />} seta={false} onClick={() => window.print()}>Imprimir</BotaoPilula>
          <BotaoPilula variante="secundaria" icone={<Download size={20} />} seta={false} carregando={baixando} textoCarregando="Gerando..." onClick={baixar}>
            Baixar PNG do QR
          </BotaoPilula>
        </div>
        {erro && <p role="alert" className="mt-2 text-sm font-semibold text-danger">{erro}</p>}
      </CartaoMarca>

      <section aria-label="Pré-visualização" className="overflow-hidden rounded-card border border-border-subtle bg-creme p-4 shadow-marca">
        <div style={{ width: pxPeca * zoom, height: f.alturaMm * PX_POR_MM * zoom, margin: '0 auto' }}>
          <div style={{ width: pxPeca, transform: `scale(${zoom})`, transformOrigin: '0 0' }} className="shadow-marca">
            <Peca url={url} formato={formato} quantidade={Math.min(quantidade, 6)} />
          </div>
        </div>
      </section>

      {createPortal(
        <div className="copia-impressao" aria-hidden="true">
          <Peca url={url} formato={formato} quantidade={quantidade} />
        </div>,
        document.body
      )}
    </div>
  );
}
