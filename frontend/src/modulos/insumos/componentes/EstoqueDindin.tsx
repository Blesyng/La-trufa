import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Minus, Plus, Printer, SlidersHorizontal, Snowflake } from 'lucide-react';
import { BotaoPilula, CartaoMarca } from '../../../componentes/marca';
import Modal from '../../../components/Modal';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import FotoSabor from '../../custos/componentes/FotoSabor';
import {
  atualizarMinimoProduto,
  listarProdutosEstoque,
  registrarMovimentoProduto,
  type ListaProdutosEstoque,
  type ProdutoEstoque,
} from '../api';

// O desenho da etiqueta e o QR só carregam quando alguém gera um lote.
const EtiquetasDoSabor = lazy(() => import('../../fidelidade/lotes/EtiquetasDoSabor'));
const EtiquetasLote = lazy(() => import('../../fidelidade/lotes/EtiquetasLote'));

/** Mesmo teto do servidor. */
const MAX_ETIQUETAS = 300;

interface PropsEstoqueDindin {
  /** Perda, ajuste e estoque mínimo: só owner e manager. */
  podeEscrever: boolean;
  /** Lançar produção (entrada): qualquer papel logado, inclusive staff. */
  podeProduzir?: boolean;
}

type EstadoLista =
  | { recarga: number; status: 'ok'; dados: ListaProdutosEstoque }
  | { recarga: number; status: 'erro'; mensagem: string };

type AcaoModal =
  | { tipo: 'producao'; produto: ProdutoEstoque }
  | { tipo: 'perda_ajuste'; produto: ProdutoEstoque }
  /** Sem loteId: a pessoa escolhe a produção. */
  | { tipo: 'etiquetas'; produto: ProdutoEstoque; loteId?: number };

const CLASSE_CAMPO =
  'w-full min-h-12 px-4 rounded-pilula border-2 border-coral-claro bg-surface text-text-main focus:border-vinho outline-none';
const CLASSE_ROTULO = 'block px-2 text-sm font-bold text-text-main';
const CLASSE_AJUDA = 'text-xs text-text-muted';
const CLASSE_ERRO = 'text-sm font-bold text-danger';

function lerInteiro(texto: string): number | null {
  const limpo = texto.trim();
  if (!/^\d{1,6}$/.test(limpo)) return null;
  const n = Number(limpo);
  return Number.isSafeInteger(n) ? n : null;
}

const AVISO_DIAS = 7;

/** Hoje no calendário do aparelho, AAAA-MM-DD. */
function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function somarDias(dia: string, dias: number): string | null {
  const d = new Date(`${dia}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const diaBr = (dia: string) => dia.split('-').reverse().join('/');

/** Dias de hoje até a validade; negativo = vencido. */
const diasAte = (dia: string) => Math.round((Date.parse(dia) - Date.parse(hojeIso())) / 86_400_000);

function textoPrazo(dias: number): string {
  if (dias < 0) return 'vencido';
  if (dias === 0) return 'vence hoje';
  return dias === 1 ? 'falta 1 dia' : `faltam ${dias} dias`;
}

/** Prontos no freezer (dindin, bolo de pote, brownie): saldo por sabor, produção, perda/ajuste e estoque mínimo. */
const EstoqueDindin: React.FC<PropsEstoqueDindin> = ({ podeEscrever, podeProduzir = podeEscrever }) => {
  const { success, error } = useToast();
  const [recarga, setRecarga] = useState(0);
  const [estado, setEstado] = useState<EstadoLista | null>(null);
  const [somenteBaixo, setSomenteBaixo] = useState(false);
  const [modal, setModal] = useState<AcaoModal | null>(null);
  const [editandoMinimoId, setEditandoMinimoId] = useState<number | null>(null);
  const [minimoTexto, setMinimoTexto] = useState('');
  const [erroMinimo, setErroMinimo] = useState<string | null>(null);
  const [salvandoMinimo, setSalvandoMinimo] = useState(false);

  const recarregar = () => setRecarga((r) => r + 1);

  useEffect(() => {
    let ativo = true;
    listarProdutosEstoque()
      .then((dados) => {
        if (ativo) setEstado({ recarga, status: 'ok', dados });
      })
      .catch((e) => {
        if (ativo) {
          setEstado({
            recarga,
            status: 'erro',
            mensagem: mensagemDeErro(e, 'Não foi possível carregar o estoque de dindin agora.'),
          });
        }
      });
    return () => {
      ativo = false;
    };
  }, [recarga]);

  const atual = estado !== null && estado.recarga === recarga ? estado : null;
  const dados = estado?.status === 'ok' ? estado.dados : null;

  const abrirEditorMinimo = (produto: ProdutoEstoque) => {
    setEditandoMinimoId(produto.id);
    setMinimoTexto(String(produto.estoque_minimo));
    setErroMinimo(null);
  };

  const salvarMinimo = async (produto: ProdutoEstoque) => {
    const valor = lerInteiro(minimoTexto);
    if (valor === null || valor < 0 || valor > 100000) {
      setErroMinimo('Informe um número inteiro de 0 a 100000.');
      return;
    }
    setSalvandoMinimo(true);
    setErroMinimo(null);
    try {
      await atualizarMinimoProduto(produto.id, valor);
      success(`Estoque mínimo de ${produto.nome} atualizado.`);
      setEditandoMinimoId(null);
      recarregar();
    } catch (e) {
      error(mensagemDeErro(e, 'Não foi possível atualizar o estoque mínimo.'));
    } finally {
      setSalvandoMinimo(false);
    }
  };

  if (atual?.status === 'erro') {
    return (
      <CartaoMarca className="space-y-3 border-2 border-danger">
        <p role="alert" className="text-sm font-bold text-text-main">{atual.mensagem}</p>
        <BotaoPilula variante="secundaria" seta={false} onClick={recarregar}>
          Tentar de novo
        </BotaoPilula>
      </CartaoMarca>
    );
  }

  if (dados === null) {
    return <SkeletonList count={4} />;
  }

  if (dados.items.length === 0) {
    return (
      <CartaoMarca className="space-y-3">
        <p className="text-sm text-text-main">
          Nenhum sabor cadastrado ainda. Cadastre seus sabores de dindin para acompanhar o estoque no freezer.
        </p>
        <BotaoPilula to="/sabores" variante="secundaria">
          Ir para Cardápio e preços
        </BotaoPilula>
      </CartaoMarca>
    );
  }

  const totalUnidades = dados.items.reduce((soma, p) => soma + p.saldo_unidades, 0);
  const quantosBaixos = dados.items.filter((p) => p.estoque_baixo).length;
  const vencendo = dados.items.filter((p) => p.lotes.some((l) => diasAte(l.validade_em) <= AVISO_DIAS));
  const visiveis = somenteBaixo ? dados.items.filter((p) => p.estoque_baixo) : dados.items;

  return (
    <div className="space-y-4">
      <CartaoMarca compacto className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-coral-claro text-vinho">
            <Snowflake size={20} aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-text-muted">No freezer agora</p>
            <p className="font-marca text-2xl text-titulo" data-testid="total-dindin-freezer">
              {totalUnidades} un
            </p>
          </div>
        </div>
        <p className="text-right text-xs font-bold text-text-muted">
          {dados.items.length} {dados.items.length === 1 ? 'sabor' : 'sabores'}
        </p>
      </CartaoMarca>

      {quantosBaixos > 0 && !somenteBaixo && (
        <button
          type="button"
          onClick={() => setSomenteBaixo(true)}
          className="flex min-h-12 w-full items-center gap-3 rounded-card border-2 border-danger bg-surface px-4 text-left text-sm font-extrabold text-text-main"
        >
          <AlertTriangle size={20} aria-hidden="true" className="shrink-0 text-danger" />
          <span>
            {quantosBaixos} {quantosBaixos === 1 ? 'sabor com' : 'sabores com'} estoque baixo no freezer. Toque para ver.
          </span>
        </button>
      )}

      {vencendo.length > 0 && (
        <p role="status" className="flex items-center gap-3 rounded-card border-2 border-danger bg-surface px-4 py-3 text-sm font-extrabold text-text-main">
          <AlertTriangle size={20} aria-hidden="true" className="shrink-0 text-danger" />
          <span>Vencido ou vencendo em até {AVISO_DIAS} dias: {vencendo.map((p) => p.nome).join(', ')}.</span>
        </p>
      )}

      <div role="group" aria-label="Filtrar estoque de dindin" className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={!somenteBaixo}
          onClick={() => setSomenteBaixo(false)}
          className={`min-h-12 rounded-pilula border-2 px-4 text-sm font-bold ${
            !somenteBaixo ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
          }`}
        >
          Todos os sabores
        </button>
        <button
          type="button"
          aria-pressed={somenteBaixo}
          onClick={() => setSomenteBaixo(true)}
          className={`inline-flex min-h-12 items-center gap-2 rounded-pilula border-2 px-4 text-sm font-bold ${
            somenteBaixo ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
          }`}
        >
          <AlertTriangle size={16} aria-hidden="true" className={somenteBaixo ? '' : 'text-danger'} />
          <span>Estoque baixo ({quantosBaixos})</span>
        </button>
      </div>

      {visiveis.length === 0 ? (
        <CartaoMarca>
          <p className="text-sm text-text-main">Nenhum sabor com estoque baixo no momento.</p>
        </CartaoMarca>
      ) : (
        <ul aria-busy={atual === null} className={`space-y-3 ${atual === null ? 'opacity-60' : ''}`}>
          {visiveis.map((produto) => {
            const editandoMinimo = editandoMinimoId === produto.id;
            return (
              <li key={produto.id}>
                <CartaoMarca
                  como="article"
                  compacto
                  aria-label={produto.nome}
                  className={`space-y-3 ${produto.estoque_baixo ? 'border-2 border-danger' : ''}`}
                >
                  <div className="flex items-center gap-3">
                    <FotoSabor foto={produto.foto} nome={produto.nome} tamanho="h-14 w-14" />
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words text-base font-extrabold text-text-main">{produto.nome}</h3>
                      <p className="text-xs font-bold text-text-muted">
                        {produto.categoria ?? 'Dindin'}
                        {' · '}
                        {produto.estoque_minimo > 0 ? `mín. ${produto.estoque_minimo} un` : 'Sem mínimo'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-marca text-3xl leading-none text-titulo" data-testid={`saldo-produto-${produto.id}`}>
                        {produto.saldo_unidades} <span className="font-sans text-sm font-bold text-text-muted">un</span>
                      </p>
                    </div>
                  </div>

                  {produto.estoque_baixo && (
                    <p
                      role="status"
                      className="inline-flex items-center gap-2 rounded-pilula bg-danger px-3 py-1.5 text-sm font-extrabold text-danger-contrast"
                    >
                      <AlertTriangle size={16} aria-hidden="true" />
                      <span>Estoque baixo</span>
                    </p>
                  )}

                  {produto.lotes.length > 0 && (
                    <ul aria-label={`Validade de ${produto.nome}`} className="space-y-1 rounded-card bg-background p-3 text-sm text-text-main">
                      {produto.lotes.map((l) => {
                        const dias = diasAte(l.validade_em);
                        return (
                          <li key={`${l.fabricado_em}-${l.validade_em}`}>
                            <span className="font-extrabold">{l.quantidade} un · vence {diaBr(l.validade_em)}</span>{' '}
                            <span className={dias <= AVISO_DIAS ? 'font-extrabold text-danger' : 'text-text-muted'}>({textoPrazo(dias)})</span>
                            <span className="block text-xs text-text-muted">Produzido em {diaBr(l.fabricado_em)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {(podeProduzir || podeEscrever) && (
                    <div className="space-y-2">
                      <div className={`grid gap-2 ${podeEscrever ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        <button
                          type="button"
                          onClick={() => setModal({ tipo: 'producao', produto })}
                          aria-label={`Produzi ${produto.nome}`}
                          className="flex min-h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-pilula bg-vinho px-3 text-sm font-extrabold text-white shadow-marca"
                        >
                          <Plus size={16} aria-hidden="true" />
                          <span>Produzi</span>
                        </button>
                        {podeEscrever && (
                          <button
                            type="button"
                            onClick={() => setModal({ tipo: 'perda_ajuste', produto })}
                            aria-label={`Perda ou ajuste ${produto.nome}`}
                            className="flex min-h-12 items-center justify-center gap-1.5 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-sm font-bold text-text-main"
                          >
                            <Minus size={16} aria-hidden="true" />
                            <span>Perda ou ajuste</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setModal({ tipo: 'etiquetas', produto })}
                        aria-label={`Etiquetas de ${produto.nome}`}
                        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-dourado px-3 text-sm font-extrabold text-tinta"
                      >
                        <Printer size={18} aria-hidden="true" />
                        <span>Etiquetas: imprimir ou editar</span>
                      </button>

                      {!podeEscrever ? null : editandoMinimo ? (
                        <div className="space-y-2 rounded-card border border-border-subtle bg-background p-3">
                          <label htmlFor={`minimo-produto-${produto.id}`} className="block text-xs font-extrabold text-text-main">
                            Estoque mínimo (un)
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              id={`minimo-produto-${produto.id}`}
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              value={minimoTexto}
                              onChange={(e) => {
                                setMinimoTexto(e.target.value.replace(/\D/g, ''));
                                setErroMinimo(null);
                              }}
                              aria-invalid={erroMinimo ? true : undefined}
                              className="min-h-12 min-w-0 flex-1 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-sm font-bold text-text-main focus:border-vinho outline-none"
                            />
                            <button
                              type="button"
                              disabled={salvandoMinimo}
                              onClick={() => void salvarMinimo(produto)}
                              className="min-h-12 rounded-pilula bg-dourado px-4 text-xs font-extrabold text-tinta disabled:opacity-60"
                            >
                              {salvandoMinimo ? 'Salvando...' : 'Salvar mínimo'}
                            </button>
                            <button
                              type="button"
                              disabled={salvandoMinimo}
                              onClick={() => setEditandoMinimoId(null)}
                              className="min-h-12 rounded-pilula border-2 border-coral-claro bg-surface px-3 text-xs font-bold text-text-main"
                            >
                              Cancelar
                            </button>
                          </div>
                          <p className={CLASSE_AJUDA}>Use 0 para desativar o alerta de estoque baixo deste sabor.</p>
                          {erroMinimo && <p role="alert" className={CLASSE_ERRO}>{erroMinimo}</p>}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => abrirEditorMinimo(produto)}
                          aria-label={`Definir estoque mínimo de ${produto.nome}`}
                          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula border border-border-subtle bg-background px-3 text-xs font-bold text-text-muted"
                        >
                          <SlidersHorizontal size={14} aria-hidden="true" />
                          <span>
                            {produto.estoque_minimo > 0
                              ? `Estoque mínimo: ${produto.estoque_minimo} un (alterar)`
                              : 'Definir estoque mínimo'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </CartaoMarca>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={modal !== null}
        onClose={() => setModal(null)}
        label={
          modal?.tipo === 'producao'
            ? `Registrar produção de ${modal.produto.nome}`
            : modal?.tipo === 'etiquetas'
              ? `Etiquetas de ${modal.produto.nome}`
            : modal
              ? `Registrar perda ou ajuste de ${modal.produto.nome}`
              : 'Movimento de estoque'
        }
        posicao="baixo"
      >
        {modal?.tipo === 'producao' && (
          <FormularioProducao
            produto={modal.produto}
            onCancelar={() => setModal(null)}
            onSalvo={(loteId) => {
              setModal(loteId ? { tipo: 'etiquetas', produto: modal.produto, loteId } : null);
              recarregar();
            }}
          />
        )}
        {modal?.tipo === 'etiquetas' && (
          <div className="space-y-4 p-6 md:p-8">
            <Suspense fallback={<p role="status" className="text-center text-sm text-text-muted">Carregando...</p>}>
              {modal.loteId ? (
                <EtiquetasLote loteId={modal.loteId} />
              ) : (
                <EtiquetasDoSabor produtoId={modal.produto.id} nome={modal.produto.nome} saldo={modal.produto.saldo_unidades} aoMudar={recarregar} />
              )}
            </Suspense>
            <BotaoPilula variante="secundaria" seta={false} onClick={() => setModal(null)}>Fechar</BotaoPilula>
          </div>
        )}
        {modal?.tipo === 'perda_ajuste' && (
          <FormularioPerdaAjuste
            produto={modal.produto}
            onCancelar={() => setModal(null)}
            onSalvo={() => {
              setModal(null);
              recarregar();
            }}
          />
        )}
      </Modal>
    </div>
  );
};

const FormularioProducao: React.FC<{
  produto: ProdutoEstoque;
  onCancelar: () => void;
  /** Recebe o id do lote quando a produção gerou etiquetas. */
  onSalvo: (loteId?: number) => void;
}> = ({ produto, onCancelar, onSalvo }) => {
  const { success } = useToast();
  const temReceita = produto.recipe_id !== null;
  const [quantidade, setQuantidade] = useState('10');
  const [fabricadoEm, setFabricadoEm] = useState(hojeIso);
  const [validade, setValidade] = useState(String(produto.validade_dias));
  const [horasGastas, setHorasGastas] = useState('');
  const [minutosGastos, setMinutosGastos] = useState('');
  const [baixarInsumos, setBaixarInsumos] = useState(temReceita);
  const [gerarEtiquetas, setGerarEtiquetas] = useState(true);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);
  const diasValidade = lerInteiro(validade);
  const previsto = Math.round((produto.minutos_unidade ?? 0) * (lerInteiro(quantidade) ?? 0));
  const venceEm = fabricadoEm && diasValidade !== null && diasValidade >= 1 && diasValidade <= 3650 ? somarDias(fabricadoEm, diasValidade) : null;

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviandoRef.current) return;
    const qtd = lerInteiro(quantidade);
    if (qtd === null || qtd < 1 || qtd > 100000) {
      setErro('Informe quantas unidades você produziu (de 1 a 100000).');
      return;
    }
    if (gerarEtiquetas && qtd > MAX_ETIQUETAS) {
      setErro(`Cada lote com etiquetas tem até ${MAX_ETIQUETAS} unidades. Divida a produção ou desmarque as etiquetas.`);
      return;
    }
    if (!fabricadoEm || fabricadoEm > hojeIso()) {
      setErro('Informe a data de produção (hoje ou antes).');
      return;
    }
    if (diasValidade === null || diasValidade < 1 || diasValidade > 3650) {
      setErro('Informe quantos dias dura (de 1 a 3650).');
      return;
    }
    const tempo = Number(horasGastas || 0) * 60 + Number(minutosGastos || 0);
    if (tempo > 6000) {
      setErro('Confira o tempo: o máximo é 100 horas.');
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    setErro(null);
    try {
      const resp = await registrarMovimentoProduto({
        product_id: produto.id,
        tipo: 'producao',
        quantidade: qtd,
        fabricado_em: fabricadoEm,
        validade_dias: diasValidade,
        baixar_insumos: temReceita ? baixarInsumos : false,
        ...(tempo > 0 ? { minutos_producao: tempo } : {}),
        ...(gerarEtiquetas ? { gerar_etiquetas: true } : {}),
        ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
      });
      success(`Produção de ${produto.nome} registrada! Saldo atual: ${resp.saldo_unidades} un.`);
      onSalvo(resp.lote?.id);
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível registrar a produção agora.'));
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="space-y-5 p-6 md:p-8">
      <div className="space-y-1">
        <h2 className="font-marca text-2xl text-titulo">Produzi</h2>
        <p className="text-sm font-bold text-text-main">{produto.nome}</p>
        <p className={CLASSE_AJUDA}>Saldo atual no freezer: {produto.saldo_unidades} un</p>
      </div>

      {erro && <p role="alert" className={CLASSE_ERRO}>{erro}</p>}

      <div className="space-y-2">
        <p className={CLASSE_ROTULO}>Atalhos rápidos</p>
        <div className="flex flex-wrap gap-2">
          {['5', '10', '15', '20', '30'].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => {
                setQuantidade(n);
                setErro(null);
              }}
              className={`min-h-12 rounded-pilula border-2 px-3.5 text-xs font-bold ${
                quantidade === n ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
              }`}
            >
              +{n} un
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="producao-quantidade" className={CLASSE_ROTULO}>
          Quantas unidades produziu?
        </label>
        <input
          id="producao-quantidade"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={quantidade}
          onChange={(e) => {
            setQuantidade(e.target.value.replace(/\D/g, ''));
            setErro(null);
          }}
          className={CLASSE_CAMPO}
        />
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-[3fr_2fr] gap-3">
          <div className="min-w-0 space-y-1">
            <label htmlFor="producao-data" className={CLASSE_ROTULO}>Produzido em</label>
            <input
              id="producao-data"
              type="date"
              max={hojeIso()}
              value={fabricadoEm}
              onChange={(e) => {
                setFabricadoEm(e.target.value);
                setErro(null);
              }}
              className={CLASSE_CAMPO}
            />
          </div>
          <div className="min-w-0 space-y-1">
            <label htmlFor="producao-validade" className={CLASSE_ROTULO}>Dura (dias)</label>
            <input
              id="producao-validade"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={validade}
              onChange={(e) => {
                setValidade(e.target.value.replace(/\D/g, ''));
                setErro(null);
              }}
              className={CLASSE_CAMPO}
            />
          </div>
        </div>
        {venceEm && (
          <p className="px-2 text-sm text-text-main">
            Vence em <strong>{diaBr(venceEm)}</strong>
          </p>
        )}
      </div>

      <fieldset className="space-y-1">
        <legend className={CLASSE_ROTULO}>Quanto tempo levou? (opcional)</legend>
        <div className="grid grid-cols-2 gap-3">
          {([['horas', 'Horas', horasGastas, setHorasGastas], ['minutos', 'Minutos', minutosGastos, setMinutosGastos]] as const).map(([id, rotulo, texto, mudar]) => (
            <label key={id} htmlFor={`producao-${id}`} className="flex items-center gap-2 text-sm text-text-main">
              <input
                id={`producao-${id}`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={texto}
                onChange={(e) => {
                  mudar(e.target.value.replace(/\D/g, '').slice(0, 3));
                  setErro(null);
                }}
                className={CLASSE_CAMPO}
              />
              {rotulo}
            </label>
          ))}
        </div>
        <p className={CLASSE_AJUDA}>
          {previsto > 0 ? `Em branco, vale o tempo da receita: ${previsto} min.` : 'Serve para você saber quantas horas passou na produção.'}
        </p>
      </fieldset>

      <div className="space-y-2 rounded-card border-2 border-coral-claro bg-background p-4">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-extrabold text-text-main">
          <input
            type="checkbox"
            checked={temReceita ? baixarInsumos : false}
            disabled={!temReceita}
            onChange={(e) => setBaixarInsumos(e.target.checked)}
            className="h-5 w-5 accent-primary disabled:opacity-50"
          />
          <span>Baixar ingredientes da despensa</span>
        </label>
        <p className={CLASSE_AJUDA}>
          {temReceita
            ? 'Desconta automaticamente os ingredientes e embalagens da receita deste sabor na despensa.'
            : 'Este sabor ainda não tem receita vinculada; a produção vai somar apenas no estoque do freezer.'}
        </p>
      </div>

      <div className="space-y-2 rounded-card border-2 border-coral-claro bg-background p-4">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-sm font-extrabold text-text-main">
          <input type="checkbox" checked={gerarEtiquetas} onChange={(e) => setGerarEtiquetas(e.target.checked)} className="h-5 w-5 accent-primary" />
          <span>Gerar etiquetas do lote</span>
        </label>
        <p className={CLASSE_AJUDA}>Uma etiqueta por unidade, com sabor, validade e lote. O código do selo segue o que você escolheu em Fidelidade → Ajustes.</p>
      </div>

      <div className="space-y-1">
        <label htmlFor="producao-motivo" className={CLASSE_ROTULO}>
          Observação (opcional)
        </label>
        <input
          id="producao-motivo"
          type="text"
          maxLength={200}
          placeholder="Ex.: Lote da manhã"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className={CLASSE_CAMPO}
        />
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <BotaoPilula type="button" variante="secundaria" seta={false} onClick={onCancelar}>
          Cancelar
        </BotaoPilula>
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Registrando...">
          Registrar produção
        </BotaoPilula>
      </div>
    </form>
  );
};

const FormularioPerdaAjuste: React.FC<{
  produto: ProdutoEstoque;
  onCancelar: () => void;
  onSalvo: () => void;
}> = ({ produto, onCancelar, onSalvo }) => {
  const { success } = useToast();
  const [tipo, setTipo] = useState<'perda' | 'ajuste'>('perda');
  const [sentido, setSentido] = useState<'reducao' | 'acrescimo'>('reducao');
  const [quantidade, setQuantidade] = useState('1');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const enviandoRef = useRef(false);

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviandoRef.current) return;
    const qtd = lerInteiro(quantidade);
    if (qtd === null || qtd < 1 || qtd > 100000) {
      setErro('Informe uma quantidade inteira de 1 a 100000.');
      return;
    }
    const motivoLimpo = motivo.trim();
    if (tipo === 'ajuste' && motivoLimpo.length === 0) {
      setErro('Para ajuste de contagem, informe o motivo.');
      return;
    }

    enviandoRef.current = true;
    setEnviando(true);
    setErro(null);
    try {
      const resp = await registrarMovimentoProduto({
        product_id: produto.id,
        tipo,
        quantidade: qtd,
        ...(tipo === 'ajuste' ? { sentido } : {}),
        ...(motivoLimpo ? { motivo: motivoLimpo } : {}),
      });
      success(`Movimento de ${produto.nome} registrado! Saldo atual: ${resp.saldo_unidades} un.`);
      onSalvo();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível registrar o movimento agora.'));
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="space-y-5 p-6 md:p-8">
      <div className="space-y-1">
        <h2 className="font-marca text-2xl text-titulo">Perda / Ajuste</h2>
        <p className="text-sm font-bold text-text-main">{produto.nome}</p>
        <p className={CLASSE_AJUDA}>Saldo atual no freezer: {produto.saldo_unidades} un</p>
      </div>

      {erro && <p role="alert" className={CLASSE_ERRO}>{erro}</p>}

      <fieldset className="space-y-2">
        <legend className={CLASSE_ROTULO}>Tipo de movimento</legend>
        <div className="grid grid-cols-2 gap-2">
          {([['perda', 'Perda / Quebra'], ['ajuste', 'Ajuste de contagem']] as const).map(([valor, rotulo]) => (
            <label
              key={valor}
              className={`flex min-h-12 cursor-pointer items-center justify-center rounded-pilula border-2 px-3 text-center text-sm font-bold ${
                tipo === valor ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
              }`}
            >
              <input
                type="radio"
                name="dindin-movimento-tipo"
                value={valor}
                checked={tipo === valor}
                onChange={() => {
                  setTipo(valor);
                  setErro(null);
                }}
                className="sr-only"
              />
              {rotulo}
            </label>
          ))}
        </div>
      </fieldset>

      {tipo === 'ajuste' && (
        <fieldset className="space-y-2">
          <legend className={CLASSE_ROTULO}>Sentido do ajuste</legend>
          <div className="grid grid-cols-2 gap-2">
            {([['reducao', 'Reduzir (-)'], ['acrescimo', 'Acrescentar (+)']] as const).map(([valor, rotulo]) => (
              <label
                key={valor}
                className={`flex min-h-12 cursor-pointer items-center justify-center rounded-pilula border-2 px-3 text-center text-sm font-bold ${
                  sentido === valor ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
                }`}
              >
                <input
                  type="radio"
                  name="dindin-movimento-sentido"
                  value={valor}
                  checked={sentido === valor}
                  onChange={() => setSentido(valor)}
                  className="sr-only"
                />
                {rotulo}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="space-y-1">
        <label htmlFor="ajuste-quantidade" className={CLASSE_ROTULO}>Quantidade (un)</label>
        <input
          id="ajuste-quantidade"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={quantidade}
          onChange={(e) => {
            setQuantidade(e.target.value.replace(/\D/g, ''));
            setErro(null);
          }}
          className={CLASSE_CAMPO}
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="ajuste-motivo" className={CLASSE_ROTULO}>
          {tipo === 'ajuste' ? 'Motivo do ajuste' : 'Motivo (opcional)'}
        </label>
        <input
          id="ajuste-motivo"
          type="text"
          maxLength={200}
          placeholder={tipo === 'ajuste' ? 'Ex.: Contagem do freezer' : 'Ex.: Saquinho furou'}
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value);
            setErro(null);
          }}
          className={CLASSE_CAMPO}
        />
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <BotaoPilula type="button" variante="secundaria" seta={false} onClick={onCancelar}>
          Cancelar
        </BotaoPilula>
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Registrando...">
          Confirmar movimento
        </BotaoPilula>
      </div>
    </form>
  );
};

export default EstoqueDindin;
