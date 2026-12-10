import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, ShoppingCart, Trash2, Wallet } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { SkeletonList } from '../../components/ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContextValue';
import { useToast } from '../../context/ToastContextValue';
import { mensagemDeErro } from '../../utils/apiError';
import { CampoDinheiro } from '../custos/componentes/Campos';
import { reais } from '../custos/moeda';
import AssistenteIA from '../ia/AssistenteIA';
import { centavosDaSugestao, dentroDaLista, soSeVazio } from '../ia/preenchimento';
import { buscarFinanceiro, type RelatorioFinanceiro } from '../relatorios/api';
import { dataParaExibir, dataTexto, mesParaExibir, mesTexto } from '../relatorios/periodo';
import {
  criarGasto,
  editarGasto,
  ehCategoriaInsumo,
  excluirGasto,
  listarGastos,
  type Gasto,
  type ListaGastos,
} from './api';
import GraficoBarras from './GraficoBarras';

// Financeiro: faturamento, custos e lucro do mês, gráfico dos últimos meses e lançamentos
// (compras de insumos/utensílios e gastos extras). Custos = produção + taxas/entrega/mensalidade + lançamentos.

const CATEGORIAS = ['Insumos', 'Utensílios', 'Ingredientes', 'Embalagem', 'Gás, luz e água', 'Aluguel', 'Divulgação', 'Outros'];
const PILULAS_INSUMO = ['Insumos', 'Embalagem', 'Utensílios'] as const;
const PILULAS_EXTRA = ['Gás, luz e água', 'Aluguel', 'Divulgação', 'Outros'] as const;

type ModoLancamento = 'insumo' | 'extra';
type FiltroLancamento = 'todos' | 'insumos' | 'extras';

const FILTROS: readonly { chave: FiltroLancamento; rotulo: string }[] = [
  { chave: 'todos', rotulo: 'Todos' },
  { chave: 'insumos', rotulo: 'Insumos e Utensílios' },
  { chave: 'extras', rotulo: 'Gastos extras' },
];

const Financeiro: React.FC = () => {
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const mesAtual = mesTexto(new Date());
  const [mes, setMes] = useState(mesAtual);
  // Os dados guardam o mês a que pertencem: mês novo = ainda carregando.
  const [dados, setDados] = useState<{ mes: string; fin: RelatorioFinanceiro | null; gastos: ListaGastos | null; erro: string | null } | null>(null);
  const [formulario, setFormulario] = useState<{ gasto: Gasto | null; modo: ModoLancamento } | null>(null);
  const [filtro, setFiltro] = useState<FiltroLancamento>('todos');

  const [versao, setVersao] = useState(0);
  const recarregar = () => setVersao((v) => v + 1);

  useEffect(() => {
    let ativo = true;
    Promise.all([buscarFinanceiro(mes, 6), listarGastos(mes)])
      .then(([f, g]) => {
        if (ativo) setDados({ mes, fin: f, gastos: g, erro: null });
      })
      .catch((e) => {
        if (ativo) setDados({ mes, fin: null, gastos: null, erro: mensagemDeErro(e, 'Não foi possível carregar o financeiro agora.') });
      });
    return () => {
      ativo = false;
    };
  }, [mes, versao]);

  const atual = dados && dados.mes === mes ? dados : null;
  const fin = atual?.fin ?? null;
  const gastos = atual?.gastos ?? null;
  const erro = atual?.erro ?? null;

  const trocarMes = (deslocamento: number) => {
    setFormulario(null);
    setMes(mesTexto(new Date(`${mes}-01T12:00:00`), deslocamento));
  };

  const excluir = async (g: Gasto) => {
    const sim = await confirmar({
      title: 'Excluir lançamento',
      message: `Excluir "${g.descricao}" (${reais(g.valor_centavos)})?`,
      confirmText: 'Excluir',
      variant: 'danger',
    });
    if (!sim) return;
    try {
      await excluirGasto(g.id);
      success('Lançamento excluído.');
      recarregar();
    } catch (e) {
      error(mensagemDeErro(e, 'Não foi possível excluir o lançamento.'));
    }
  };

  const resumo = fin?.resumo;
  const comprasInsumosResumo = resumo?.compras_insumos_centavos ?? 0;

  const itensFiltrados = (gastos?.itens ?? []).filter((g) => {
    if (filtro === 'insumos') return ehCategoriaInsumo(g.categoria);
    if (filtro === 'extras') return !ehCategoriaInsumo(g.categoria);
    return true;
  });

  const totalComprasLista = gastos?.total_compras_insumos_centavos ?? 0;
  const totalGastosLista = gastos ? Math.max(0, gastos.total_centavos - totalComprasLista) : 0;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Financeiro</TituloMarca>
        <p className="text-sm text-text-muted">Quanto entrou, quanto saiu e quanto sobrou.</p>
      </header>

      <nav aria-label="Escolher o mês" className="flex items-center justify-between gap-2 rounded-pilula border-2 border-coral-claro bg-surface px-1">
        <button type="button" aria-label="Mês anterior" onClick={() => trocarMes(-1)}
          className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-titulo">
          <ChevronLeft aria-hidden="true" />
        </button>
        <p className="font-bold first-letter:uppercase text-text-main" aria-live="polite">{mesParaExibir(mes)}</p>
        <button type="button" aria-label="Próximo mês" disabled={mes >= mesAtual} onClick={() => trocarMes(1)}
          className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-titulo disabled:opacity-40">
          <ChevronRight aria-hidden="true" />
        </button>
      </nav>

      {erro ? (
        <CartaoMarca className="space-y-3 border-2 border-danger">
          <p role="alert" className="text-sm font-bold text-text-main">{erro}</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={recarregar}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      ) : !resumo || !fin ? (
        <SkeletonList count={3} />
      ) : (
        <>
          <section aria-label="Resumo do mês" className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <CartaoMarca compacto className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-text-muted">Faturamento</p>
                <p className="font-marca text-2xl text-titulo" data-testid="faturamento">{reais(resumo.faturamento_centavos)}</p>
              </CartaoMarca>
              <CartaoMarca compacto className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-text-muted">Custos</p>
                <p className="font-marca text-2xl text-titulo" data-testid="custos">{reais(resumo.custos_centavos)}</p>
              </CartaoMarca>
            </div>
            <div className="space-y-2 rounded-card bg-vinho p-5 text-white shadow-marca">
              <p className="text-xs font-extrabold uppercase tracking-wider text-coral-claro">Lucro do mês</p>
              <p className="font-marca text-4xl text-dourado" data-testid="lucro">{reais(resumo.lucro_centavos)}</p>
              <p className="text-xs text-creme" data-testid="detalhamento-custos">
                {`Custos: produção ${reais(resumo.custo_producao_centavos)} + taxas e entrega ${reais(resumo.taxas_centavos)} + gastos do mês (utensílios, aluguel, etc.) ${reais(resumo.gastos_extras_centavos)}.`}
              </p>
              {comprasInsumosResumo > 0 && (
                <p className="rounded-button bg-vinho-escuro px-3 py-2 text-xs text-creme" data-testid="aviso-producao-compras">
                  Compras de ingredientes e embalagens no mês: {reais(comprasInsumosResumo)}. Não entram de novo no lucro: o custo delas já está no custo de produção das vendas.
                </p>
              )}
            </div>
          </section>

          <CartaoMarca aria-labelledby="titulo-grafico" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-grafico">Últimos meses</TituloMarca>
            <GraficoBarras serie={fin.serie} mesAtual={mes} />
          </CartaoMarca>

          <section aria-labelledby="titulo-gastos" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-gastos">Compras e gastos do mês</TituloMarca>
            {formulario ? (
              <FormularioGasto
                key={formulario.gasto ? `editar-${formulario.gasto.id}` : `novo-${formulario.modo}`}
                gasto={formulario.gasto}
                modo={formulario.modo}
                mes={mes}
                aoCancelar={() => setFormulario(null)}
                aoSalvar={async () => {
                  setFormulario(null);
                  recarregar();
                }}
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <BotaoPilula variante="principal" seta={false} icone={<ShoppingCart size={18} aria-hidden="true" />} onClick={() => setFormulario({ gasto: null, modo: 'insumo' })}>
                  Lançar Compra de Insumo / Utensílio
                </BotaoPilula>
                <BotaoPilula variante="dourada" seta={false} icone={<Wallet size={18} aria-hidden="true" />} onClick={() => setFormulario({ gasto: null, modo: 'extra' })}>
                  Lançar Gasto Extra
                </BotaoPilula>
              </div>
            )}

            <div role="group" aria-label="Filtrar lançamentos" className="flex flex-wrap gap-2">
              {FILTROS.map((opcao) => (
                <button
                  key={opcao.chave}
                  type="button"
                  aria-pressed={filtro === opcao.chave}
                  onClick={() => setFiltro(opcao.chave)}
                  className={`min-h-12 rounded-pilula border-2 px-4 text-sm font-bold ${
                    filtro === opcao.chave ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
                  }`}
                >
                  {opcao.rotulo}
                </button>
              ))}
            </div>

            {gastos && gastos.itens.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhuma compra ou gasto registrado neste mês.</p>
            ) : itensFiltrados.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhum lançamento neste filtro para o mês selecionado.</p>
            ) : (
              <ul className="space-y-2">
                {itensFiltrados.map((g) => (
                  <li key={g.id}>
                    <CartaoMarca compacto como="div" className="flex items-center gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="break-words font-bold text-text-main">{g.descricao}</p>
                          {g.origem_tipo && (
                            <span className="inline-flex items-center rounded-pilula border border-border-subtle bg-background px-2 py-0.5 text-xs font-bold text-text-muted">
                              Vindo da Despensa
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-text-muted">{dataParaExibir(g.data)} · {g.categoria}</p>
                      </div>
                      <p className="shrink-0 text-right font-extrabold text-titulo">{reais(g.valor_centavos)}</p>
                      {!g.origem_tipo && (
                      <>
                      <button
                        type="button"
                        aria-label={`Editar ${g.descricao}`}
                        onClick={() => setFormulario({ gasto: g, modo: ehCategoriaInsumo(g.categoria) ? 'insumo' : 'extra' })}
                        className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-pilula text-titulo"
                      >
                        <Pencil size={20} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Excluir ${g.descricao}`}
                        onClick={() => void excluir(g)}
                        className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-pilula text-danger"
                      >
                        <Trash2 size={20} aria-hidden="true" />
                      </button>
                      </>
                      )}
                    </CartaoMarca>
                  </li>
                ))}
              </ul>
            )}

            {gastos && gastos.itens.length > 0 && (
              <CartaoMarca compacto aria-label="Subtotais do mês" className="space-y-1.5 text-sm">
                <div className="flex items-center justify-between gap-2 text-text-main">
                  <span>Compras de ingredientes e embalagens</span>
                  <span className="font-bold" data-testid="subtotal-insumos">{reais(totalComprasLista)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-text-main">
                  <span>Gastos extras e utensílios</span>
                  <span className="font-bold" data-testid="subtotal-extras">{reais(totalGastosLista)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-1.5 font-extrabold text-titulo">
                  <span>Total do mês</span>
                  <span data-testid="total-lancamentos">{reais(gastos.total_centavos)}</span>
                </div>
              </CartaoMarca>
            )}
          </section>
        </>
      )}
    </div>
  );
};

const FormularioGasto: React.FC<{
  gasto: Gasto | null;
  modo: ModoLancamento;
  mes: string;
  aoCancelar: () => void;
  aoSalvar: () => Promise<void>;
}> = ({ gasto, modo, mes, aoCancelar, aoSalvar }) => {
  const { success } = useToast();
  const hoje = dataTexto(new Date());
  const ehCompra = modo === 'insumo';
  const pilulasRapidas = ehCompra ? PILULAS_INSUMO : PILULAS_EXTRA;
  const [descricao, setDescricao] = useState(gasto?.descricao ?? '');
  const [valor, setValor] = useState(gasto?.valor_centavos ?? 0);
  const [data, setData] = useState(gasto?.data ?? (hoje.startsWith(mes) ? hoje : `${mes}-01`));
  const [categoria, setCategoria] = useState(gasto?.categoria ?? (ehCompra ? 'Insumos' : 'Outros'));
  const [dataTocada, setDataTocada] = useState(false);
  const [categoriaTocada, setCategoriaTocada] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (descricao.trim() === '') return setErro('Diga o que foi o gasto.');
    if (valor <= 0) return setErro('Informe o valor do gasto.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return setErro('Informe a data do gasto.');
    setSalvando(true);
    setErro(null);
    const corpo = {
      data,
      descricao: descricao.trim(),
      categoria: categoria.trim() || (ehCompra ? 'Insumos' : 'Outros'),
      valor_centavos: valor,
    };
    try {
      if (gasto) await editarGasto(gasto.id, corpo);
      else await criarGasto(corpo);
      success(gasto ? 'Lançamento atualizado.' : ehCompra ? 'Compra registrada.' : 'Gasto registrado.');
      await aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível salvar o lançamento agora.'));
      setSalvando(false);
    }
  };

  const tituloForm = gasto
    ? 'Editar lançamento'
    : ehCompra
      ? 'Nova compra de insumo / utensílio'
      : 'Novo gasto extra';

  return (
    <form onSubmit={salvar} noValidate aria-label={tituloForm}>
      <CartaoMarca como="div" className="space-y-4">
        <TituloMarca como="h3" tamanho="sm">{tituloForm}</TituloMarca>

        <AssistenteIA
          tipo="gasto"
          aoAplicar={(sugestao) => {
            // Só preenche o que a cliente ainda não digitou.
            setDescricao((atual) => soSeVazio(atual, sugestao.descricao));
            const valorSugerido = centavosDaSugestao(sugestao.valor_centavos);
            if (valor <= 0 && valorSugerido !== null) setValor(valorSugerido);
            if (!gasto && !dataTocada && sugestao.data && /^\d{4}-\d{2}-\d{2}$/.test(sugestao.data)) setData(sugestao.data);
            if (!gasto && !categoriaTocada) {
              const cat = dentroDaLista(sugestao.categoria, CATEGORIAS);
              if (cat) setCategoria(cat);
            }
            setErro(null);
          }}
        />

        {erro && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erro}</p>}

        <CampoPilula
          id="gasto-descricao"
          rotulo="O que foi"
          rotuloVisivel
          value={descricao}
          maxLength={120}
          placeholder={ehCompra ? 'Ex.: Leite condensado, saquinhos ou espátula' : 'Ex.: Aluguel do espaço'}
          onChange={(e) => setDescricao(e.target.value)}
        />
        <CampoDinheiro id="gasto-valor" rotulo="Valor" centavos={valor} onChange={setValor} />
        <CampoPilula id="gasto-data" rotulo="Data" rotuloVisivel type="date" value={data} onChange={(e) => {
          setDataTocada(true);
          setData(e.target.value);
        }} />

        <div className="space-y-2">
          <div role="group" aria-label="Categorias rápidas" className="flex flex-wrap gap-2 px-1">
            {pilulasRapidas.map((cat) => {
              const selecionada = categoria.trim().toLowerCase() === cat.toLowerCase();
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={selecionada}
                  onClick={() => {
                    setCategoriaTocada(true);
                    setCategoria(cat);
                  }}
                  className={`min-h-12 rounded-pilula border-2 px-3.5 text-xs font-bold ${
                    selecionada ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
          <CampoPilula
            id="gasto-categoria"
            rotulo="Categoria"
            rotuloVisivel
            list="gasto-categorias"
            maxLength={40}
            value={categoria}
            onChange={(e) => {
              setCategoriaTocada(true);
              setCategoria(e.target.value);
            }}
          />
          <datalist id="gasto-categorias">
            {CATEGORIAS.map((c) => <option key={c} value={c} />)}
          </datalist>
        </div>

        <div className="space-y-2">
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">
            {gasto ? 'Salvar alterações' : ehCompra ? 'Registrar compra' : 'Registrar gasto'}
          </BotaoPilula>
          <BotaoPilula variante="secundaria" seta={false} onClick={aoCancelar}>Cancelar</BotaoPilula>
        </div>
      </CartaoMarca>
    </form>
  );
};

export default Financeiro;
