import { useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bluetooth, Download, Printer, RefreshCw, Unplug, Usb } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { AuthContext } from '../../../context/AuthContextValue';
import { nomeDaLoja } from '../../casca/perfil';
import { gerarCodigosAvulsos, lerConfigPainel } from '../api';
import { baixarPngQr } from '../qr/exportarPng';
import EtiquetaCodigoTermica, { CorpoEtiquetaCodigo } from './EtiquetaCodigoTermica';
import { FORMATOS, type ChaveFormato } from './formatos';
import { acionarImpressaoNavegadorCodigo, imprimirCodigoEscPos } from './impressoraTermica';
import { ESCALAS, PAPEIS, lerOpcoesEtiqueta, salvarOpcoesEtiqueta, type Escala, type OpcoesEtiqueta, type PapelMm } from './opcoesEtiqueta';
import { EtiquetaFidelidade, FolhaEtiquetas, PosterFidelidade } from './Pecas';
import EtiquetasNoFreezer from '../lotes/EtiquetasNoFreezer';
import { useImpressoraTermica } from './useImpressoraTermica';
import './impressao.css';

const URL_PADRAO = 'https://la-truffas.andersonfsantos.com/fidelidade';
const PX_POR_MM = 96 / 25.4;
const CODIGO_EXEMPLO = 'K7M9';

const ROTULO_ESCALA: Record<Escala, string> = { P: 'Pequeno', M: 'Médio', G: 'Grande' };

/** Escolha entre poucas opções, em botões grandes de toque (≥ 48 px). */
function Seletor<T extends string | number>({ rotulo, valor, opcoes, rotuloDe, aoMudar }: {
  rotulo: string;
  valor: T;
  opcoes: readonly T[];
  rotuloDe: (v: T) => string;
  aoMudar: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={rotulo}>
      <p className="mb-1 text-sm font-bold">{rotulo}</p>
      <div className="grid grid-flow-col auto-cols-fr gap-2">
        {opcoes.map((o) => (
          <button
            key={String(o)}
            type="button"
            role="radio"
            aria-checked={valor === o}
            onClick={() => aoMudar(o)}
            className={`min-h-12 rounded-pilula border-2 px-2 text-sm font-bold ${valor === o ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-titulo'}`}
          >
            {rotuloDe(o)}
          </button>
        ))}
      </div>
    </div>
  );
}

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
  const auth = useContext(AuthContext);
  const loja = nomeDaLoja(auth?.user ?? null) ?? 'La Truffa Doces';
  const impressora = useImpressoraTermica();

  const [url, setUrl] = useState(URL_PADRAO);
  const [formato, setFormato] = useState<ChaveFormato>('poster-a5');
  const [quantidade, setQuantidade] = useState(4);
  const [baixando, setBaixando] = useState(false);
  const [imprimindoTeste, setImprimindoTeste] = useState(false);
  const [statusTeste, setStatusTeste] = useState('');
  const [erroTeste, setErroTeste] = useState('');
  const [opcoes, setOpcoes] = useState<OpcoesEtiqueta>(() => lerOpcoesEtiqueta());
  const [codigoEtiqueta, setCodigoEtiqueta] = useState<{ codigo: string; expira_em: string | null }>({ codigo: CODIGO_EXEMPLO, expira_em: null });
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [largura, setLargura] = useState(() => (typeof window === 'undefined' ? 390 : window.innerWidth));

  useEffect(() => {
    lerConfigPainel().then((c) => setUrl(c.url_publica)).catch(() => undefined);
    const aoRedimensionar = () => setLargura(window.innerWidth);
    window.addEventListener('resize', aoRedimensionar);
    return () => window.removeEventListener('resize', aoRedimensionar);
  }, []);

  const mudarOpcao = (parcial: Partial<OpcoesEtiqueta>) => {
    const novas = { ...opcoes, ...parcial };
    setOpcoes(novas);
    salvarOpcoesEtiqueta(novas);
  };

  const gerarCodigo = async () => {
    setErroTeste('');
    setStatusTeste('');
    setGerando(true);
    try {
      const [novo] = await gerarCodigosAvulsos(1, 'Código avulso (etiqueta impressa)');
      setCodigoEtiqueta({ codigo: novo.codigo, expira_em: novo.expira_em });
    } catch {
      setErroTeste('Não foi possível gerar o código agora. Tente de novo.');
    } finally {
      setGerando(false);
    }
  };

  const f = FORMATOS[formato];
  const pxEtiqueta = opcoes.papelMm * PX_POR_MM;
  const zoomEtiqueta = Math.min(1, (Math.min(largura, 448) - 64) / pxEtiqueta);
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

  const imprimirTeste = async () => {
    setErroTeste('');
    setStatusTeste('');
    impressora.limparErro();
    setImprimindoTeste(true);
    try {
      const { modo } = await imprimirCodigoEscPos({
        loja,
        codigo: codigoEtiqueta.codigo,
        expiraEm: codigoEtiqueta.expira_em,
        urlCartao: url,
        opcoes,
      });
      if (modo === 'navegador') {
        acionarImpressaoNavegadorCodigo(opcoes.papelMm);
      } else {
        setStatusTeste(
          modo === 'bluetooth'
            ? 'Etiqueta enviada para a impressora Bluetooth!'
            : 'Etiqueta enviada para a impressora USB!'
        );
      }
    } catch (e) {
      setErroTeste(
        e instanceof Error && e.message
          ? e.message
          : 'Não foi possível imprimir a etiqueta agora.'
      );
    } finally {
      setImprimindoTeste(false);
    }
  };

  const erroImpressora = erroTeste || impressora.erro;

  return (
    <div className="space-y-4">
      <style>{`@media print { @page { size: ${f.pagina}; margin: 0; } }`}</style>

      <CartaoMarca como="div" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TituloMarca como="h2" tamanho="sm">Impressora térmica (Bluetooth / USB)</TituloMarca>
          <span
            className={`rounded-pilula px-3 py-1 text-xs font-bold ${
              impressora.estado.status === 'conectada'
                ? 'bg-vinho text-white'
                : impressora.estado.status === 'conectando'
                  ? 'bg-dourado text-tinta'
                  : 'border border-border-subtle bg-background text-text-muted'
            }`}
          >
            {impressora.estado.status === 'conectada'
              ? 'Conectada'
              : impressora.estado.status === 'conectando'
                ? 'Conectando…'
                : 'Desconectada'}
          </span>
        </div>

        <p className="text-xs text-text-muted">
          {impressora.estado.status === 'conectada'
            ? `Conectada em ${impressora.estado.nome} (${impressora.estado.tipo === 'bluetooth' ? 'Bluetooth' : 'USB'}). As etiquetas saem direto no rolo de ${opcoes.papelMm} mm.`
            : 'Conecte uma impressora térmica (ESC/POS) por Bluetooth ou USB. Sem conexão direta, o sistema usa a impressão padrão do navegador.'}
        </p>

        {impressora.estado.status === 'conectada' ? (
          <button
            type="button"
            onClick={() => void impressora.desconectar()}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-titulo"
          >
            <Unplug size={18} aria-hidden="true" />
            Desconectar impressora
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={impressora.conectando}
              onClick={() => {
                setErroTeste('');
                setStatusTeste('');
                void impressora.conectarBluetooth();
              }}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-sm font-bold text-titulo disabled:opacity-60"
            >
              <Bluetooth size={18} aria-hidden="true" />
              {impressora.conectando && impressora.estado.tipo === 'bluetooth' ? 'Conectando…' : 'Conectar Bluetooth'}
            </button>
            <button
              type="button"
              disabled={impressora.conectando}
              onClick={() => {
                setErroTeste('');
                setStatusTeste('');
                void impressora.conectarSerial();
              }}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-sm font-bold text-titulo disabled:opacity-60"
            >
              <Usb size={18} aria-hidden="true" />
              {impressora.conectando && impressora.estado.tipo === 'serial' ? 'Conectando…' : 'Conectar USB'}
            </button>
          </div>
        )}

        {statusTeste && (
          <p role="status" className="text-sm font-semibold text-titulo">
            {statusTeste}
          </p>
        )}
        {erroImpressora && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {erroImpressora}
          </p>
        )}
      </CartaoMarca>

      <EtiquetasNoFreezer />

      <CartaoMarca como="div" className="space-y-4">
        <TituloMarca como="h2" tamanho="sm">Etiqueta do código (papel térmico)</TituloMarca>
        <p className="text-xs text-text-muted">O QR leva ao cartão da loja. Veja a etiqueta no tamanho real, ajuste e imprima.</p>
        <Seletor<PapelMm> rotulo="Largura do papel" valor={opcoes.papelMm} opcoes={PAPEIS} rotuloDe={(v) => `${v} mm`} aoMudar={(v) => mudarOpcao({ papelMm: v })} />
        <Seletor<Escala> rotulo="Tamanho da logo" valor={opcoes.logo} opcoes={ESCALAS} rotuloDe={(v) => ROTULO_ESCALA[v]} aoMudar={(v) => mudarOpcao({ logo: v })} />
        <Seletor<Escala> rotulo="Tamanho do código" valor={opcoes.fonte} opcoes={ESCALAS} rotuloDe={(v) => ROTULO_ESCALA[v]} aoMudar={(v) => mudarOpcao({ fonte: v })} />
        <Seletor<Escala> rotulo="Tamanho do QR" valor={opcoes.qr} opcoes={ESCALAS} rotuloDe={(v) => ROTULO_ESCALA[v]} aoMudar={(v) => mudarOpcao({ qr: v })} />

        <div aria-label="Pré-visualização da etiqueta" className="overflow-hidden rounded-card border border-border-subtle bg-creme p-4">
          <div style={{ width: pxEtiqueta * zoomEtiqueta, margin: '0 auto' }} data-testid="previa-etiqueta">
            <div style={{ width: pxEtiqueta, transform: `scale(${zoomEtiqueta})`, transformOrigin: '0 0' }} className="shadow-marca">
              <CorpoEtiquetaCodigo loja={loja} codigo={codigoEtiqueta.codigo} expiraEm={codigoEtiqueta.expira_em} urlCartao={url} opcoes={opcoes} />
            </div>
          </div>
        </div>
        <p className="text-center text-xs text-text-muted">
          {codigoEtiqueta.expira_em ? 'Código novo, pronto para imprimir.' : 'Código de exemplo. Gere um código para imprimir de verdade.'}
        </p>
        <div className="grid gap-2">
          <BotaoPilula variante="secundaria" icone={<RefreshCw size={20} />} seta={false} carregando={gerando} textoCarregando="Gerando…" onClick={gerarCodigo}>
            Gerar código novo
          </BotaoPilula>
          <BotaoPilula icone={<Printer size={20} />} seta={false} carregando={imprimindoTeste} textoCarregando="Imprimindo…" onClick={imprimirTeste}>
            Imprimir etiqueta
          </BotaoPilula>
        </div>
      </CartaoMarca>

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

      <EtiquetaCodigoTermica loja={loja} codigo={codigoEtiqueta.codigo} expiraEm={codigoEtiqueta.expira_em} urlCartao={url} opcoes={opcoes} />
    </div>
  );
}
