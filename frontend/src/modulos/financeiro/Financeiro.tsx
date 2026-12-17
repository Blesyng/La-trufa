import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import ContaDoLucro from '../relatorios/ContaDoLucro';
import { dataParaExibir, dataTexto, mesParaExibir, mesTexto } from '../relatorios/periodo';
import {
  criarGasto,
  editarGasto,
  excluirGasto,
  listarGastos,
  type Gasto,
  type GrupoGasto,
  type ListaGastos,
} from './api';
import GraficoBarras from './GraficoBarras';

// Financeiro: faturamento, custos e lucro do mês, gráfico dos últimos meses e lançamentos.
// Os lançamentos têm TRÊS grupos fixos, iguais no filtro e nos subtotais (o servidor classifica):
//  - Ingredientes e embalagens: só informa (o custo deles já está no custo de produção das vendas);
//  - Utensílios e Contas da casa (gás, energia, anúncios, outros): descontam do lucro.
// Compra de ingrediente ou embalagem é feita na Despensa (repõe o estoque e já lança o gasto aqui).

const CATEGORIAS = ['Utensílios', 'Gás', 'Energia', 'Anúncios', 'Outros'] as const;
const CATEGORIA_PADRAO = 'Outros';

type FiltroLancamento = 'todos' | GrupoGasto;

const GRUPOS: readonly { chave: GrupoGasto; rotulo: string }[] = [
  { chave: 'ingredientes', rotulo: 'Ingredientes e embalagens' },
  { chave: 'utensilios', rotulo: 'Utensílios' },
  { chave: 'contas', rotulo: 'Contas da casa' },
];

const FILTROS: readonly { chave: FiltroLancamento; rotulo: string }[] = [{ chave: 'todos', rotulo: 'Todos' }, ...GRUPOS];

const Financeiro: React.FC = () => {
  const confirmar = useConfirm();
  const navegar = useNavigate();
  const { success, error } = useToast();
  const mesAtual = mesTexto(new Date());
  const [mes, setMes] = useState(mesAtual);
  // Os dados guardam o mês a que pertencem: mês novo = ainda carregando.
  const [dados, setDados] = useState<{ mes: string; fin: RelatorioFinanceiro | null; gastos: ListaGastos | null; erro: string | null } | null>(null);
  const [formulario, setFormulario] = useState<{ gasto: Gasto | null } | null>(null);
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

  const itensFiltrados = (gastos?.itens ?? []).filter((g) => filtro === 'todos' || g.grupo === filtro);
  const subtotais = gastos?.subtotais ?? { ingredientes: 0, utensilios: 0, contas: 0 };
  const descontaDoLucro = subtotais.utensilios + subtotais.contas;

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
              <p className="text-sm text-creme" data-testid="ganho-dona">
                Com a sua mão de obra ({reais(resumo.mao_obra_centavos)}), você ganhou <strong>{reais(resumo.ganho_dona_centavos)}</strong>.
              </p>
              {comprasInsumosResumo > 0 && (
                <p className="rounded-button bg-vinho-escuro px-3 py-2 text-xs text-creme" data-testid="aviso-producao-compras">
                  Compras de ingredientes e embalagens no mês: {reais(comprasInsumosResumo)}. Não entram de novo no lucro: o custo delas já está no custo de produção das vendas.
                </p>
              )}
            </div>
          </section>

          <CartaoMarca aria-labelledby="titulo-dinheiro" className="space-y-2">
            <TituloMarca como="h2" tamanho="md" id="titulo-dinheiro">Para onde foi o dinheiro</TituloMarca>
            <ContaDoLucro conta={resumo} />
            <BotaoPilula variante="secundaria" onClick={() => navegar('/relatorios')}>Descontos, horas e 99 por período</BotaoPilula>
          </CartaoMarca>

          <CartaoMarca aria-labelledby="titulo-grafico" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-grafico">Últimos meses</TituloMarca>
            <GraficoBarras serie={fin.serie} mesAtual={mes} />
          </CartaoMarca>

          <section aria-labelledby="titulo-gastos" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-gastos">Utensílios, contas e compras do mês</TituloMarca>
            {formulario ? (
              <FormularioGasto
                key={formulario.gasto ? `editar-${formulario.gasto.id}` : 'novo'}
                gasto={formulario.gasto}
                mes={mes}
                aoCancelar={() => setFormulario(null)}
                aoSalvar={async () => {
                  setFormulario(null);
                  recarregar();
                }}
              />
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <BotaoPilula variante="principal" seta={false} icone={<ShoppingCart size={18} aria-hidden="true" />} onClick={() => navegar('/despensa?comprar=1')}>
                  Comprei ingrediente ou embalagem
                </BotaoPilula>
                <BotaoPilula variante="dourada" seta={false} icone={<Wallet size={18} aria-hidden="true" />} onClick={() => setFormulario({ gasto: null })}>
                  Lançar utensílio ou conta
                </BotaoPilula>
              </div>
            )}
            {!formulario && (
              <p className="px-1 text-xs text-text-muted">
                Ingrediente e embalagem se compram na Despensa: lá o estoque sobe e o gasto aparece aqui sozinho.
              </p>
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
                        <p className="text-xs text-text-muted">{dataParaExibir(g.data)} · {GRUPOS.find((x) => x.chave === g.grupo)?.rotulo}</p>
                      </div>
                      <p className="shrink-0 text-right font-extrabold text-titulo">{reais(g.valor_centavos)}</p>
                      {!g.origem_tipo && (
                      <>
                      <button
                        type="button"
                        aria-label={`Editar ${g.descricao}`}
                        onClick={() => setFormulario({ gasto: g })}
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
                  <span>Ingredientes e embalagens <span className="text-xs text-text-muted">(só informa)</span></span>
                  <span className="font-bold" data-testid="subtotal-ingredientes">{reais(subtotais.ingredientes)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-text-main">
                  <span>Utensílios</span>
                  <span className="font-bold" data-testid="subtotal-utensilios">{reais(subtotais.utensilios)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-text-main">
                  <span>Contas da casa</span>
                  <span className="font-bold" data-testid="subtotal-contas">{reais(subtotais.contas)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-1.5 font-extrabold text-titulo">
                  <span>Desconta do lucro</span>
                  <span data-testid="total-desconta">{reais(descontaDoLucro)}</span>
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
  mes: string;
  aoCancelar: () => void;
  aoSalvar: () => Promise<void>;
}> = ({ gasto, mes, aoCancelar, aoSalvar }) => {
  const { success } = useToast();
  const hoje = dataTexto(new Date());
  // Lançamento antigo com categoria fora da lista (ex.: Aluguel, Insumos) mantém a sua própria pílula.
  const categoriaAtual = gasto?.categoria ?? CATEGORIA_PADRAO;
  const pilulas: readonly string[] = CATEGORIAS.some((c) => c.toLowerCase() === categoriaAtual.toLowerCase())
    ? CATEGORIAS
    : [...CATEGORIAS, categoriaAtual];
  const [descricao, setDescricao] = useState(gasto?.descricao ?? '');
  const [valor, setValor] = useState(gasto?.valor_centavos ?? 0);
  const [data, setData] = useState(gasto?.data ?? (hoje.startsWith(mes) ? hoje : `${mes}-01`));
  const [categoria, setCategoria] = useState(categoriaAtual);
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
      categoria: categoria.trim() || CATEGORIA_PADRAO,
      valor_centavos: valor,
    };
    try {
      if (gasto) await editarGasto(gasto.id, corpo);
      else await criarGasto(corpo);
      success(gasto ? 'Lançamento atualizado.' : 'Lançamento registrado.');
      await aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível salvar o lançamento agora.'));
      setSalvando(false);
    }
  };

  const tituloForm = gasto ? 'Editar lançamento' : 'Novo utensílio ou conta';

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
              const cat = dentroDaLista(sugestao.categoria, pilulas);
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
          placeholder="Ex.: Espátula, conta de luz ou anúncio"
          onChange={(e) => setDescricao(e.target.value)}
        />
        <CampoDinheiro id="gasto-valor" rotulo="Valor" centavos={valor} onChange={setValor} />
        <CampoPilula id="gasto-data" rotulo="Data" rotuloVisivel type="date" value={data} onChange={(e) => {
          setDataTocada(true);
          setData(e.target.value);
        }} />

        <div role="group" aria-label="Tipo do lançamento" className="space-y-2">
          <p className="px-1 text-sm font-bold text-text-main">Tipo</p>
          <div className="flex flex-wrap gap-2 px-1">
            {pilulas.map((cat) => {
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
                  className={`min-h-12 rounded-pilula border-2 px-4 text-sm font-bold ${
                    selecionada ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
          <p className="px-1 text-xs text-text-muted">Utensílio e contas da casa descontam do lucro do mês.</p>
        </div>

        <div className="space-y-2">
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">
            {gasto ? 'Salvar alterações' : 'Registrar'}
          </BotaoPilula>
          <BotaoPilula variante="secundaria" seta={false} onClick={aoCancelar}>Cancelar</BotaoPilula>
        </div>
      </CartaoMarca>
    </form>
  );
};

export default Financeiro;
