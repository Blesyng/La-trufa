import { useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Link } from 'react-router-dom';
import { Bluetooth, Pencil, Printer } from 'lucide-react';
import { BotaoPilula } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { lerConfigPainel, type CodigoPor } from '../api';
import { enviarParaImpressora } from '../impressao/impressoraTermica';
import { useImpressoraTermica } from '../impressao/useImpressoraTermica';
import { Estado, classeCampo } from '../painel/ui';
import FormularioInsumo from '../../insumos/componentes/FormularioInsumo';
import type { Insumo } from '../../insumos/api';
import { atualizarComposicao, criarCodigosDoLote, editarLote, lerLote, marcarImpressao, reimprimirEtiquetas, type LoteDetalhe } from './api';
import ComposicaoLote from './ComposicaoLote';
import ConfigPapel from './ConfigPapel';
import FormDadosLote from './FormDadosLote';
import ReimprimirEtiqueta from './ReimprimirEtiqueta';
import TabelaNutricional from './TabelaNutricional';
import { CODIGO_TESTE, comandosDoCanvas, desenharEtiqueta, imprimirPeloNavegador } from './etiqueta';
import { lerPapelLote, salvarPapelLote, type PapelLote } from './papel';

const PAUSA_ENTRE_ETIQUETAS_MS = 500;
const diaBr = (iso: string) => iso.split('-').reverse().join('/');
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MAX_ETIQUETAS = 300;
/** Diferença aceita entre o volume da receita por unidade e a porção da tabela. */
const FOLGA_VOLUME = 0.2;
const plural = (n: number) => `${n} ${n === 1 ? 'etiqueta' : 'etiquetas'}`;

/** Códigos que ainda não foram para o papel nem saíram em venda. */
const pendentesDo = (lote: LoteDetalhe) =>
  lote.codigos.filter((c) => !c.impresso_em && !c.usado_em && !c.cancelado_em && !c.vendido_em).map((c) => c.codigo);

/** Conferir, ajustar o papel e imprimir as etiquetas de um lote. Cada código sai no papel uma vez só. */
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
  /** null = todas as que faltam. */
  const [quantas, setQuantas] = useState<string | null>(null);
  /** Códigos que podem não ter saído no papel: só a loja sabe. */
  const [duvidosas, setDuvidosas] = useState<string[]>([]);
  const [insumo, setInsumo] = useState<Insumo | null>(null);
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
      })
      .catch((e) => vivo && setErroCarga(mensagemDeErro(e, 'Não foi possível abrir este lote.')));
    return () => {
      vivo = false;
      parar.current = true;
    };
  }, [loteId]);

  const codigoDaPrevia = codigoPor === 'venda' ? '' : (lote && pendentesDo(lote)[0]) || CODIGO_TESTE;
  useEffect(() => {
    if (!lote || !urlFidelidade) return undefined;
    let vivo = true;
    desenharEtiqueta(lote, codigoDaPrevia, papel, urlFidelidade)
      .then((c) => vivo && setPrevia(c.toDataURL('image/png')))
      .catch(() => vivo && setPrevia(''));
    return () => {
      vivo = false;
    };
  }, [lote, papel, urlFidelidade, codigoDaPrevia]);

  if (!lote) return <Estado carregando={!erroCarga} erro={erroCarga}>{null}</Estado>;

  const porVenda = codigoPor === 'venda';
  const nutricao = lote.nutricao;
  const faltaCodigo = !porVenda && lote.codigos.length === 0;
  const semAlergeno = lote.alergenos.length === 0;
  const conectada = impressora.estado.status === 'conectada';
  const pendentes = pendentesDo(lote);
  const impressas = lote.codigos.length - pendentes.length;
  const liberaveis = lote.codigos.filter((c) => c.impresso_em && !c.usado_em && !c.cancelado_em && !c.vendido_em).map((c) => c.codigo);
  // Por venda a etiqueta sai sem código: pode repetir à vontade.
  const maximo = porVenda ? MAX_ETIQUETAS : pendentes.length;
  const padrao = porVenda ? lote.quantidade : pendentes.length;
  const quantidade = quantas === null ? padrao : Number(quantas);
  const quantidadeOk = quantidade >= 1 && quantidade <= maximo;

  const faltaLeite = (lote.composicao ?? []).filter((i) => i.falta_leite);
  const zeroComLactose = lote.zero_lactose === true && nutricao?.contem_lactose === true;
  const zeroIncerto = lote.zero_lactose === true && !zeroComLactose && nutricao?.contem_lactose !== false;
  const comLactose = (lote.composicao ?? []).filter((i) => i.lactose === (zeroComLactose ? 'sim' : 'incerto')).map((i) => i.nome).join(', ');
  const precisaConferir = semAlergeno || zeroIncerto || faltaLeite.length > 0;
  const liberado = !zeroComLactose && (!precisaConferir || conferiu) && !progresso;
  const volume = nutricao?.volume_por_unidade_ml;
  const volumeEstranho = volume !== undefined && nutricao?.porcao_g !== undefined && Math.abs(volume / nutricao.porcao_g - 1) > FOLGA_VOLUME;

  const mudarPapel = (p: PapelLote) => {
    setPapel(p);
    salvarPapelLote(p);
  };

  const atualizar = async () => {
    setErro('');
    try {
      setLote(await atualizarComposicao(lote.id));
      setConferiu(false);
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

  /** Devolve os códigos à fila de impressão. */
  const devolver = async (codigos: string[]) => {
    setErro('');
    try {
      setLote(await marcarImpressao(lote.id, codigos, false));
      setDuvidosas([]);
      setQuantas(null);
      setAviso(`${plural(codigos.length)} de volta para a fila de impressão.`);
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível liberar as etiquetas agora.'));
    }
  };

  /**
   * `obterCodigos` reserva no servidor ANTES do papel: se algo falhar, sobra código sem etiqueta (dá para
   * devolver), nunca duas etiquetas com o mesmo código. `reservados` = false: teste ou etiqueta em branco.
   */
  const imprimir = async (obterCodigos: () => Promise<string[]>, reservados: boolean): Promise<boolean> => {
    if (ocupado.current) return false;
    ocupado.current = true;
    parar.current = false;
    setErro('');
    setAviso('');
    setDuvidosas([]);
    setProgresso('Preparando as etiquetas…');
    let lista: string[] = [];
    let enviadas = 0;
    let emVoo = false;
    let saiu = false;
    try {
      lista = await obterCodigos();
      if (conectada) {
        for (const codigo of lista) {
          if (parar.current) break;
          setProgresso(`Imprimindo ${enviadas + 1} de ${lista.length}…`);
          const comandos = comandosDoCanvas(await desenharEtiqueta(lote, codigo, papel, urlFidelidade), papel);
          emVoo = true;
          await enviarParaImpressora(comandos);
          emVoo = false;
          enviadas += 1;
          await esperar(PAUSA_ENTRE_ETIQUETAS_MS);
        }
        setAviso(`${plural(enviadas)} ${enviadas === 1 ? 'enviada' : 'enviadas'} para a impressora.`);
      } else {
        const canvases = [];
        for (const codigo of lista) canvases.push(await desenharEtiqueta(lote, codigo, papel, urlFidelidade));
        await imprimirPeloNavegador(canvases, papel);
        enviadas = lista.length;
        // O navegador não conta se a pessoa imprimiu ou cancelou.
        if (reservados) setDuvidosas(lista);
      }
      saiu = true;
    } catch (e) {
      setErro(mensagemDeErro(e, e instanceof Error && e.message && !isAxiosError(e) ? e.message : 'Não foi possível imprimir. Confira a internet e tente de novo.'));
      if (reservados && emVoo) setDuvidosas([lista[enviadas]]);
    }
    const sobra = lista.slice(enviadas + (emVoo ? 1 : 0));
    if (reservados && sobra.length > 0) {
      try {
        setLote(await marcarImpressao(lote.id, sobra, false));
      } catch {
        setErro(`${plural(sobra.length)} não ${sobra.length === 1 ? 'saiu' : 'saíram'} e não deu para devolver à fila. Com internet, toque em devolver.`);
        setDuvidosas(lista.slice(enviadas));
      }
    }
    setQuantas(null);
    ocupado.current = false;
    setProgresso('');
    return saiu;
  };

  const imprimirLote = () => {
    if (porVenda) return imprimir(async () => Array.from({ length: quantidade }, () => ''), false);
    return imprimir(async () => {
      const codigos = pendentes.slice(0, quantidade);
      setLote(await marcarImpressao(lote.id, codigos, true));
      return codigos;
    }, true);
  };

  const reimprimir = (pedido: { quantidade: number } | { codigo: string }) => imprimir(async () => {
    const novo = await reimprimirEtiquetas(lote.id, pedido);
    setLote(novo.lote);
    return novo.codigos;
  }, true);

  const saidas = lote.codigos.filter((c) => c.usado_em || c.vendido_em);

  if (insumo) {
    const fechar = () => {
      setInsumo(null);
      void atualizar();
    };
    return <div className="-mx-4"><FormularioInsumo insumo={insumo} onSalvo={fechar} onCancelar={() => setInsumo(null)} onAtualizarLista={fechar} /></div>;
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-marca text-2xl text-titulo">Etiquetas de {lote.sabor_nome}</h2>
        <p className="text-sm text-text-muted">
          Lote {lote.codigo_lote} · {lote.quantidade} un · vence {diaBr(lote.validade_em)}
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
                setQuantas(null);
                setEditando(false);
                setAviso('Lote atualizado. Etiqueta já impressa com a data antiga: use Reimprimir etiqueta.');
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
          <BotaoPilula seta={false} carregando={criando} textoCarregando="Criando…" onClick={() => void criarCodigos()}>Criar {lote.quantidade} códigos</BotaoPilula>
        </div>
      )}

      {!faltaCodigo && <div className="rounded-card border border-border-subtle bg-creme p-4">
        {previa
          ? <img src={previa} alt={`Prévia da etiqueta, ${papel.larguraMm} por ${papel.alturaMm} mm`} className="mx-auto w-full max-w-sm bg-white shadow-marca" />
          : <p className="text-center text-sm text-tinta">Preparando a prévia…</p>}
      </div>}

      {lote.receita_mudou && (
        <div role="status" className="space-y-2 rounded-card border-2 border-dourado bg-surface p-4 text-sm">
          <p className="font-bold">A receita ou um ingrediente mudou depois deste lote.</p>
          <p>Atualize se este lote já foi feito do jeito novo, ou se a mudança foi uma correção do cadastro.</p>
          <button type="button" onClick={() => void atualizar()} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo">
            Atualizar pela receita
          </button>
        </div>
      )}
      {zeroComLactose && (
        <div role="alert" className="space-y-2 rounded-card border-2 border-danger bg-surface p-4 text-sm">
          <p className="font-bold">Este sabor é vendido como zero lactose, mas um ingrediente aparece com lactose.</p>
          {comLactose && <p>Vem de: <strong>{comLactose}</strong>.</p>}
          <p>Leite, creme de leite, leite condensado, leite em pó, iogurte, requeijão, cream cheese e manteiga já contam como zero lactose num sabor zero. Chocolate, doce de leite e Nutella não, porque quase sempre têm lactose: se você usa a versão zero, coloque “zero lactose” no nome do ingrediente na Despensa. Se você digitou a lactose do rótulo, confira o número em “Alterar tabela nutricional e alérgenos”. A impressão fica travada até corrigir.</p>
        </div>
      )}
      {precisaConferir && !zeroComLactose && (
        <div role="alert" className="space-y-2 rounded-card border-2 border-danger bg-surface p-4 text-sm">
          {semAlergeno && <p><strong>Nenhum alérgeno está marcado nos ingredientes deste sabor.</strong> Leite, soja, amendoim, castanhas, trigo e glúten precisam aparecer na etiqueta.</p>}
          {faltaLeite.length > 0 && <p><strong>Falta marcar Leite em {faltaLeite.map((i) => i.nome).join(', ')}.</strong> Zero lactose também tem a proteína do leite: quem é alérgico passa mal.</p>}
          {zeroIncerto && <p><strong>Não dá para confirmar o zero lactose.</strong> {comLactose ? `Informe a lactose do rótulo de: ${comLactose}.` : 'Complete os ingredientes.'} Até lá a etiqueta sai sem a frase ZERO LACTOSE.</p>}
          <p>{lote.composicao?.length ? 'Corrija em “Alterar tabela nutricional e alérgenos”, logo abaixo.' : 'Corrija na Despensa e recalcule pela receita.'}</p>
          <label className="flex min-h-12 items-center gap-3 font-semibold">
            <input type="checkbox" checked={conferiu} onChange={(e) => setConferiu(e.target.checked)} className="size-5 accent-vinho" />
            {semAlergeno ? 'Conferi: este sabor não tem alérgenos' : 'Conferi os avisos desta etiqueta'}
          </label>
        </div>
      )}
      <ComposicaoLote key={lote.id} lote={lote} aberta={zeroComLactose || precisaConferir} aoEditar={setInsumo} />
      {volumeEstranho && (
        <p role="status" className="rounded-card border-2 border-dourado bg-surface p-4 text-sm">
          <strong>Confira o rendimento da receita.</strong> Pelos ingredientes, cada unidade teria {volume} ml, e o dindim tem {nutricao?.porcao_g} ml.
          A tabela já sai certa, mas o custo por unidade depende do rendimento.
        </p>
      )}

      {nutricao && !nutricao.completo && (
        <div role="alert" className="space-y-2 rounded-card border-2 border-dourado bg-surface p-4 text-sm">
          <p className="font-bold">A tabela nutricional ainda não aparece na página do QR.</p>
          {nutricao.faltando.length > 0 ? (
            <>
              <p>{lote.composicao?.length ? 'Toque em Editar na lista acima' : <>Na <Link to="/despensa" className="font-bold text-titulo underline">Despensa</Link>, abra cada item</>} e preencha a informação nutricional do rótulo:</p>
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
            <TabelaNutricional tabela={{ estimado: nutricao.estimado === true, medida: nutricao.medida, porcao_g: nutricao.porcao_g, linhas: nutricao.linhas }} />
            <p className="text-xs text-text-muted">Para ficar mais exata, copie os valores do rótulo de cada ingrediente.</p>
            <button type="button" onClick={() => void atualizar()} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 text-sm font-bold text-titulo">
              Recalcular pela receita
            </button>
          </div>
        </details>
      )}

      {!faltaCodigo && (porVenda || pendentes.length > 0) && (
        <label className="block text-sm font-bold">Quantas imprimir agora
          <input inputMode="numeric" value={quantas ?? String(padrao)} onChange={(e) => setQuantas(e.target.value.replace(/\D/g, ''))} className={`${classeCampo} mt-1 text-center`} />
        </label>
      )}
      {!porVenda && impressas > 0 && (
        <p className="text-sm text-text-muted">
          {pendentes.length === 0 ? 'Todas as etiquetas deste lote já foram impressas.' : `${impressas} de ${lote.codigos.length} já impressas.`} Cada código sai uma vez só.
        </p>
      )}
      {maximo > 0 && !quantidadeOk && <p role="alert" className="text-sm font-bold text-danger">Informe de 1 a {maximo}.</p>}

      {!conectada && (
        <button type="button" disabled={impressora.conectando} onClick={() => void impressora.conectarBluetooth()} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-titulo disabled:opacity-60">
          <Bluetooth size={18} aria-hidden="true" /> {impressora.conectando ? 'Conectando…' : 'Conectar impressora Bluetooth'}
        </button>
      )}
      <p className="text-xs text-text-muted">
        {conectada ? `Conectada em ${impressora.estado.nome}.` : 'Sem impressora conectada, abre a impressão do navegador (dá para salvar em PDF e usar no aplicativo da impressora).'}
      </p>

      <div className="grid gap-2">
        <BotaoPilula variante="secundaria" seta={false} disabled={!liberado} onClick={() => void imprimir(async () => [porVenda ? '' : CODIGO_TESTE], false)}>
          Imprimir 1 de teste
        </BotaoPilula>
        {!faltaCodigo && maximo > 0 && (
          <BotaoPilula icone={<Printer size={20} />} seta={false} disabled={!liberado || !quantidadeOk} onClick={() => void imprimirLote()}>
            Imprimir {plural(quantidade)}
          </BotaoPilula>
        )}
      </div>
      {progresso && (
        <div role="status" className="flex items-center justify-between gap-3 text-sm font-bold">
          {progresso}
          {conectada && <button type="button" onClick={() => { parar.current = true; }} className="min-h-12 px-4 text-danger">Parar</button>}
        </div>
      )}
      {aviso && <p role="status" className="text-sm font-bold text-titulo">{aviso}</p>}
      {(erro || impressora.erro) && <p role="alert" className="text-sm font-bold text-danger">{erro || impressora.erro}</p>}

      {duvidosas.length > 0 && !progresso && (
        <div className="space-y-2 rounded-card border-2 border-dourado bg-surface p-4 text-sm">
          <p>{duvidosas.length === 1 ? `A etiqueta ${duvidosas[0]} saiu no papel?` : `As ${duvidosas.length} etiquetas saíram no papel?`} Se não, devolva para imprimir depois.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setDuvidosas([])} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo">Saiu tudo certo</button>
            <button type="button" onClick={() => void devolver(duvidosas)} className="min-h-12 rounded-pilula border-2 border-coral-claro px-4 font-bold text-titulo">Não saiu: devolver</button>
          </div>
        </div>
      )}

      {!porVenda && !faltaCodigo && (
        <ReimprimirEtiqueta desabilitado={!liberado} liberaveis={liberaveis.length} aoReimprimir={reimprimir} aoLiberar={() => void devolver(liberaveis)} />
      )}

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
