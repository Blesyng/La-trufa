import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bluetooth, Pencil, Printer } from 'lucide-react';
import { BotaoPilula } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { lerConfigPainel, type CodigoPor } from '../api';
import { enviarParaImpressora } from '../impressao/impressoraTermica';
import { useImpressoraTermica } from '../impressao/useImpressoraTermica';
import { Estado, classeCampo } from '../painel/ui';
import { atualizarComposicao, criarCodigosDoLote, editarLote, lerLote, type CodigoDoLote, type LoteDetalhe } from './api';
import ConfigPapel from './ConfigPapel';
import FormDadosLote from './FormDadosLote';
import TabelaNutricional from './TabelaNutricional';
import { comandosDoCanvas, desenharEtiqueta, imprimirPeloNavegador } from './etiqueta';
import { lerPapelLote, salvarPapelLote, type PapelLote } from './papel';

const PAUSA_ENTRE_ETIQUETAS_MS = 500;
const diaBr = (iso: string) => iso.split('-').reverse().join('/');
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Etiquetas do lote. No modo por venda saem todas iguais, com o espaço do código em branco. */
const etiquetasDo = (lote: LoteDetalhe, codigoPor: CodigoPor): CodigoDoLote[] =>
  codigoPor === 'venda'
    ? Array.from({ length: lote.quantidade }, () => ({ codigo: '', usado_em: null, cancelado_em: null, cliente_nome: null }))
    : lote.codigos;

/** Conferir, ajustar o papel e imprimir as etiquetas de um lote (todas ou um intervalo). */
export default function EtiquetasLote({ loteId }: { loteId: number }) {
  const impressora = useImpressoraTermica();
  const [lote, setLote] = useState<LoteDetalhe | null>(null);
  const [urlFidelidade, setUrlFidelidade] = useState('');
  const [codigoPor, setCodigoPor] = useState<CodigoPor>('venda');
  const [editando, setEditando] = useState(false);
  const [criando, setCriando] = useState(false);
  const [erroCarga, setErroCarga] = useState('');
  const [papel, setPapel] = useState<PapelLote>(lerPapelLote);
  const [previa, setPrevia] = useState('');
  const [de, setDe] = useState('1');
  const [ate, setAte] = useState('');
  const [conferiu, setConferiu] = useState(false);
  const [progresso, setProgresso] = useState('');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const ocupado = useRef(false);
  const parar = useRef(false);

  useEffect(() => {
    let vivo = true;
    Promise.all([lerLote(loteId), lerConfigPainel()])
      .then(([l, c]) => {
        if (!vivo) return;
        setLote(l);
        setUrlFidelidade(c.url_publica);
        setCodigoPor(c.codigo_por);
        setAte(String(etiquetasDo(l, c.codigo_por).length || l.quantidade));
      })
      .catch((e) => vivo && setErroCarga(mensagemDeErro(e, 'Não foi possível abrir este lote.')));
    return () => {
      vivo = false;
      parar.current = true;
    };
  }, [loteId]);

  useEffect(() => {
    const primeira = lote && etiquetasDo(lote, codigoPor)[0];
    if (!lote || !urlFidelidade || !primeira) return undefined;
    let vivo = true;
    desenharEtiqueta(lote, primeira.codigo, papel, urlFidelidade)
      .then((c) => vivo && setPrevia(c.toDataURL('image/png')))
      .catch(() => vivo && setPrevia(''));
    return () => {
      vivo = false;
    };
  }, [lote, papel, urlFidelidade, codigoPor]);

  if (!lote) return <Estado carregando={!erroCarga} erro={erroCarga}>{null}</Estado>;

  const porVenda = codigoPor === 'venda';
  const etiquetas = etiquetasDo(lote, codigoPor);
  const total = etiquetas.length || lote.quantidade;
  const nutricao = lote.nutricao;
  const faltaCodigo = etiquetas.length === 0;
  const semAlergeno = lote.alergenos.length === 0;
  const conectada = impressora.estado.status === 'conectada';
  const inicio = Number(de);
  const fim = Number(ate);
  const intervaloOk = Number.isInteger(inicio) && Number.isInteger(fim) && inicio >= 1 && fim >= inicio && fim <= total;
  // Etiqueta já cadastrada ou cancelada não serve para outra unidade.
  const alvo = intervaloOk
    ? etiquetas.map((c, i) => ({ ...c, posicao: i + 1 })).filter((c) => c.posicao >= inicio && c.posicao <= fim && !c.usado_em && !c.cancelado_em)
    : [];
  const podeImprimir = alvo.length > 0 && (!semAlergeno || conferiu) && !progresso;

  const mudarPapel = (p: PapelLote) => {
    setPapel(p);
    salvarPapelLote(p);
  };

  const atualizar = async () => {
    setErro('');
    try {
      setLote(await atualizarComposicao(lote.id));
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível ler a receita agora.'));
    }
  };

  const criarCodigos = async () => {
    setErro('');
    setCriando(true);
    try {
      setLote(await criarCodigosDoLote(lote.id));
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível criar os códigos agora.'));
    } finally {
      setCriando(false);
    }
  };

  const imprimir = async (lista: typeof alvo) => {
    if (ocupado.current) return;
    ocupado.current = true;
    parar.current = false;
    setErro('');
    setAviso('');
    let enviadas = 0;
    try {
      if (conectada) {
        for (const c of lista) {
          if (parar.current) break;
          setProgresso(`Imprimindo ${enviadas + 1} de ${lista.length}…`);
          const canvas = await desenharEtiqueta(lote, c.codigo, papel, urlFidelidade);
          await enviarParaImpressora(comandosDoCanvas(canvas, papel));
          enviadas += 1;
          await esperar(PAUSA_ENTRE_ETIQUETAS_MS);
        }
        setAviso(`${enviadas} ${enviadas === 1 ? 'etiqueta enviada' : 'etiquetas enviadas'} para a impressora.`);
        // Parou no meio: deixa o campo pronto para continuar.
        if (enviadas < lista.length) setDe(String(lista[enviadas].posicao));
      } else {
        setProgresso('Preparando as etiquetas…');
        const canvases = [];
        for (const c of lista) canvases.push(await desenharEtiqueta(lote, c.codigo, papel, urlFidelidade));
        await imprimirPeloNavegador(canvases, papel);
      }
    } catch (e) {
      const motivo = e instanceof Error && e.message ? e.message : 'Não foi possível imprimir.';
      if (conectada && lista[enviadas]) {
        setDe(String(lista[enviadas].posicao));
        setErro(`${motivo} Parou na etiqueta ${lista[enviadas].posicao}. Reconecte e imprima para continuar dela.`);
      } else setErro(motivo);
    } finally {
      ocupado.current = false;
      setProgresso('');
    }
  };

  const saidas = lote.codigos.filter((c) => c.usado_em || c.vendido_em);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-marca text-2xl text-titulo">Etiquetas de {lote.sabor_nome}</h2>
        <p className="text-sm text-text-muted">
          Lote {lote.codigo_lote} · {total} un · vence {diaBr(lote.validade_em)}
        </p>
        <button type="button" aria-expanded={editando} onClick={() => setEditando(!editando)} className="inline-flex min-h-12 items-center gap-2 text-sm font-bold text-titulo underline underline-offset-4">
          <Pencil size={16} aria-hidden="true" /> {editando ? 'Fechar edição' : 'Editar lote'}
        </button>
        {editando && (
          <div className="mt-2 rounded-card border-2 border-coral-claro bg-surface p-4">
            <FormDadosLote
              inicial={lote}
              rotuloBotao="Salvar lote"
              aoSalvar={async (dados) => {
                const novo = await editarLote(lote.id, dados);
                setLote(novo);
                setDe('1');
                setAte(String(etiquetasDo(novo, codigoPor).length || novo.quantidade));
                setEditando(false);
                setAviso('Lote atualizado. Se já imprimiu com a data antiga, imprima de novo.');
              }}
            />
          </div>
        )}
      </div>

      {porVenda && (
        <p className="rounded-card bg-creme-claro p-3 text-sm text-tinta">
          Você usa <strong>um código por venda</strong>: o espaço do código sai em branco para escrever à mão.
          {lote.codigos.length > 0 && ' As etiquetas deste lote que já saíram com código continuam valendo.'}
        </p>
      )}
      {faltaCodigo && (
        <div className="space-y-2 rounded-card border-2 border-coral-claro bg-surface p-4 text-sm">
          <p>Este lote foi feito quando o código era por venda. Crie um código para cada etiqueta antes de imprimir.</p>
          <BotaoPilula seta={false} carregando={criando} textoCarregando="Criando…" onClick={() => void criarCodigos()}>Criar {total} códigos</BotaoPilula>
        </div>
      )}

      {!faltaCodigo && <div className="rounded-card border border-border-subtle bg-creme p-4">
        {previa
          ? <img src={previa} alt={`Prévia da etiqueta, ${papel.larguraMm} por ${papel.alturaMm} mm`} className="mx-auto w-full max-w-sm bg-white shadow-marca" />
          : <p className="text-center text-sm text-tinta">Preparando a prévia…</p>}
      </div>}

      {semAlergeno && (
        <div role="alert" className="space-y-2 rounded-card border-2 border-danger bg-surface p-4 text-sm">
          <p className="font-bold">Nenhum alérgeno está marcado nos ingredientes deste sabor.</p>
          <p>Leite, soja, amendoim, castanhas, trigo e glúten precisam aparecer na etiqueta. Marque na Despensa e toque em atualizar.</p>
          <button type="button" onClick={() => void atualizar()} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo">
            Atualizar pela receita
          </button>
          <label className="flex min-h-12 items-center gap-3 font-semibold">
            <input type="checkbox" checked={conferiu} onChange={(e) => setConferiu(e.target.checked)} className="size-5 accent-vinho" />
            Conferi: este sabor não tem alérgenos
          </label>
        </div>
      )}

      {nutricao && !nutricao.completo && (
        <div role="alert" className="space-y-2 rounded-card border-2 border-dourado bg-surface p-4 text-sm">
          <p className="font-bold">A tabela nutricional ainda não aparece na página do QR.</p>
          {nutricao.faltando.length > 0 ? (
            <>
              <p>Na <Link to="/despensa" className="font-bold text-titulo underline">Despensa</Link>, abra cada item e preencha a informação nutricional do rótulo:</p>
              <ul className="list-disc pl-5">
                {nutricao.faltando.map((f) => <li key={f.nome}><strong>{f.nome}</strong>{f.motivo === 'peso' && ': falta o peso de 1 unidade'}</li>)}
              </ul>
            </>
          ) : <p>Este sabor está sem receita. Em <Link to="/sabores" className="font-bold text-titulo underline">Cardápio e preços</Link>, ligue o sabor a uma receita com os ingredientes.</p>}
          <p>Pode imprimir antes: a tabela aparece sozinha nas etiquetas já coladas.</p>
        </div>
      )}
      {nutricao?.completo && nutricao.linhas && nutricao.porcao_g !== undefined && (
        <details className="rounded-card border border-border-subtle p-4">
          <summary className="min-h-8 cursor-pointer text-sm font-bold text-titulo">Ver tabela nutricional</summary>
          <div className="mt-3 space-y-3">
            <TabelaNutricional tabela={{ estimado: nutricao.estimado === true, porcao_g: nutricao.porcao_g, linhas: nutricao.linhas }} />
            <p className="text-xs text-text-muted">Para ficar mais exata, copie os valores do rótulo de cada ingrediente na Despensa e atualize aqui.</p>
            <button type="button" onClick={() => void atualizar()} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 text-sm font-bold text-titulo">
              Recalcular pela receita
            </button>
          </div>
        </details>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-bold">Da etiqueta
          <input inputMode="numeric" value={de} onChange={(e) => setDe(e.target.value.replace(/\D/g, ''))} className={`${classeCampo} mt-1 text-center`} />
        </label>
        <label className="text-sm font-bold">Até
          <input inputMode="numeric" value={ate} onChange={(e) => setAte(e.target.value.replace(/\D/g, ''))} className={`${classeCampo} mt-1 text-center`} />
        </label>
      </div>
      {!intervaloOk && <p role="alert" className="text-sm font-bold text-danger">Informe um intervalo entre 1 e {total}.</p>}

      {!conectada && (
        <button type="button" disabled={impressora.conectando} onClick={() => void impressora.conectarBluetooth()} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-titulo disabled:opacity-60">
          <Bluetooth size={18} aria-hidden="true" /> {impressora.conectando ? 'Conectando…' : 'Conectar impressora Bluetooth'}
        </button>
      )}
      <p className="text-xs text-text-muted">
        {conectada ? `Conectada em ${impressora.estado.nome}.` : 'Sem impressora conectada, abre a impressão do navegador (dá para salvar em PDF e usar no aplicativo da impressora).'}
      </p>

      <div className="grid gap-2">
        <BotaoPilula variante="secundaria" seta={false} disabled={!podeImprimir} onClick={() => void imprimir(alvo.slice(0, 1))}>
          Imprimir só 1 para testar
        </BotaoPilula>
        <BotaoPilula icone={<Printer size={20} />} seta={false} disabled={!podeImprimir} onClick={() => void imprimir(alvo)}>
          Imprimir {alvo.length} {alvo.length === 1 ? 'etiqueta' : 'etiquetas'}
        </BotaoPilula>
      </div>
      {progresso && (
        <div role="status" className="flex items-center justify-between gap-3 text-sm font-bold">
          {progresso}
          {conectada && <button type="button" onClick={() => { parar.current = true; }} className="min-h-12 px-4 text-danger">Parar</button>}
        </div>
      )}
      {aviso && <p role="status" className="text-sm font-bold text-titulo">{aviso}</p>}
      {(erro || impressora.erro) && <p role="alert" className="text-sm font-bold text-danger">{erro || impressora.erro}</p>}

      <details className="rounded-card border border-border-subtle p-4">
        <summary className="min-h-8 cursor-pointer text-sm font-bold text-titulo">Ajustar papel e impressora</summary>
        <div className="mt-3"><ConfigPapel papel={papel} aoMudar={mudarPapel} /></div>
      </details>

      {saidas.length > 0 && (
        <section aria-label="Quem comprou deste lote">
          <h3 className="text-sm font-bold text-titulo">Quem comprou deste lote ({saidas.length})</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {saidas.map((c) => (
              <li key={c.codigo}>
                <strong>{c.comprador_nome ?? c.cliente_nome ?? 'Sem nome'}</strong> · {c.codigo}
                {c.vendido_em && ` · vendido em ${new Date(c.vendido_em).toLocaleDateString('pt-BR')}`}
                {c.usado_em && ` · selo ${c.comprador_nome && c.cliente_nome && c.comprador_nome !== c.cliente_nome ? `de ${c.cliente_nome} ` : ''}em ${new Date(c.usado_em).toLocaleDateString('pt-BR')}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
