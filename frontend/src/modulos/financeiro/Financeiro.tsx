import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { SkeletonList } from '../../components/ui/Skeleton';
import { useConfirm } from '../../context/ConfirmContextValue';
import { useToast } from '../../context/ToastContextValue';
import { mensagemDeErro } from '../../utils/apiError';
import { CampoDinheiro } from '../custos/componentes/Campos';
import { reais } from '../custos/moeda';
import { buscarFinanceiro, type RelatorioFinanceiro } from '../relatorios/api';
import { dataParaExibir, dataTexto, mesParaExibir, mesTexto } from '../relatorios/periodo';
import { criarGasto, editarGasto, excluirGasto, listarGastos, type Gasto, type ListaGastos } from './api';
import GraficoBarras from './GraficoBarras';

// Financeiro: faturamento, custos e lucro do mês, gráfico dos últimos meses e gastos extras
// (registrar, editar, excluir). Custos = produção + taxas/entrega/mensalidade + gastos extras.

const CATEGORIAS = ['Ingredientes', 'Embalagem', 'Gás, luz e água', 'Aluguel', 'Divulgação', 'Outros'];

const Financeiro: React.FC = () => {
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const mesAtual = mesTexto(new Date());
  const [mes, setMes] = useState(mesAtual);
  // Os dados guardam o mês a que pertencem: mês novo = ainda carregando.
  const [dados, setDados] = useState<{ mes: string; fin: RelatorioFinanceiro | null; gastos: ListaGastos | null; erro: string | null } | null>(null);
  const [formulario, setFormulario] = useState<{ gasto: Gasto | null } | null>(null);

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
      title: 'Excluir gasto',
      message: `Excluir "${g.descricao}" (${reais(g.valor_centavos)})?`,
      confirmText: 'Excluir',
      variant: 'danger',
    });
    if (!sim) return;
    try {
      await excluirGasto(g.id);
      success('Gasto excluído.');
      recarregar();
    } catch (e) {
      error(mensagemDeErro(e, 'Não foi possível excluir o gasto.'));
    }
  };

  const resumo = fin?.resumo;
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
        <p role="alert" className="rounded-card border-2 border-danger bg-surface p-4 text-sm font-bold text-text-main">{erro}</p>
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
            <div className="space-y-1 rounded-card bg-vinho p-5 text-white shadow-marca">
              <p className="text-xs font-extrabold uppercase tracking-wider text-coral-claro">Lucro do mês</p>
              <p className="font-marca text-4xl text-dourado" data-testid="lucro">{reais(resumo.lucro_centavos)}</p>
              <p className="text-xs text-creme">
                Custos: produção {reais(resumo.custo_producao_centavos)} + taxas e entrega {reais(resumo.taxas_centavos)} + gastos extras {reais(resumo.gastos_extras_centavos)}.
              </p>
            </div>
          </section>

          <CartaoMarca aria-labelledby="titulo-grafico" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-grafico">Últimos meses</TituloMarca>
            <GraficoBarras serie={fin.serie} mesAtual={mes} />
          </CartaoMarca>

          <section aria-labelledby="titulo-gastos" className="space-y-3">
            <TituloMarca como="h2" tamanho="md" id="titulo-gastos">Gastos extras</TituloMarca>
            {formulario ? (
              <FormularioGasto
                key={formulario.gasto?.id ?? 'novo'}
                gasto={formulario.gasto}
                mes={mes}
                aoCancelar={() => setFormulario(null)}
                aoSalvar={async () => {
                  setFormulario(null);
                  recarregar();
                }}
              />
            ) : (
              <BotaoPilula variante="dourada" seta={false} onClick={() => setFormulario({ gasto: null })}>💸 Lançar Gasto Extra</BotaoPilula>
            )}
            {gastos && gastos.itens.length === 0 ? (
              <p className="text-sm text-text-muted">Nenhum gasto extra neste mês.</p>
            ) : (
              <ul className="space-y-2">
                {gastos?.itens.map((g) => (
                  <li key={g.id}>
                    <CartaoMarca compacto como="div" className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-bold text-text-main">{g.descricao}</p>
                        <p className="text-xs text-text-muted">{dataParaExibir(g.data)} · {g.categoria}</p>
                      </div>
                      <p className="font-extrabold text-titulo">{reais(g.valor_centavos)}</p>
                      <button type="button" aria-label={`Editar ${g.descricao}`} onClick={() => setFormulario({ gasto: g })}
                        className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-titulo">
                        <Pencil size={20} aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={`Excluir ${g.descricao}`} onClick={() => void excluir(g)}
                        className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-danger">
                        <Trash2 size={20} aria-hidden="true" />
                      </button>
                    </CartaoMarca>
                  </li>
                ))}
              </ul>
            )}
            {gastos && gastos.itens.length > 0 && (
              <p className="px-2 text-sm font-bold text-text-main">Total de gastos extras: {reais(gastos.total_centavos)}</p>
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
  const [descricao, setDescricao] = useState(gasto?.descricao ?? '');
  const [valor, setValor] = useState(gasto?.valor_centavos ?? 0);
  const [data, setData] = useState(gasto?.data ?? (hoje.startsWith(mes) ? hoje : `${mes}-01`));
  const [categoria, setCategoria] = useState(gasto?.categoria ?? 'Outros');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (descricao.trim() === '') return setErro('Diga o que foi o gasto.');
    if (valor <= 0) return setErro('Informe o valor do gasto.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return setErro('Informe a data do gasto.');
    setSalvando(true);
    setErro(null);
    const corpo = { data, descricao: descricao.trim(), categoria: categoria.trim() || 'Outros', valor_centavos: valor };
    try {
      if (gasto) await editarGasto(gasto.id, corpo);
      else await criarGasto(corpo);
      success(gasto ? 'Gasto atualizado.' : 'Gasto registrado.');
      await aoSalvar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível salvar o gasto agora.'));
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} noValidate aria-label={gasto ? 'Editar gasto extra' : 'Novo gasto extra'}>
      <CartaoMarca como="div" className="space-y-4">
        <TituloMarca como="h3" tamanho="sm">{gasto ? 'Editar gasto' : 'Novo gasto extra'}</TituloMarca>
        {erro && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erro}</p>}
        <CampoPilula id="gasto-descricao" rotulo="O que foi" rotuloVisivel value={descricao} maxLength={120} placeholder="Ex.: Aluguel do espaço"
          onChange={(e) => setDescricao(e.target.value)} />
        <CampoDinheiro id="gasto-valor" rotulo="Valor" centavos={valor} onChange={setValor} />
        <CampoPilula id="gasto-data" rotulo="Data" rotuloVisivel type="date" value={data} onChange={(e) => setData(e.target.value)} />
        <CampoPilula id="gasto-categoria" rotulo="Categoria" rotuloVisivel list="gasto-categorias" maxLength={40} value={categoria}
          onChange={(e) => setCategoria(e.target.value)} />
        <datalist id="gasto-categorias">
          {CATEGORIAS.map((c) => <option key={c} value={c} />)}
        </datalist>
        <div className="space-y-2">
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">{gasto ? 'Salvar alterações' : 'Registrar gasto'}</BotaoPilula>
          <BotaoPilula variante="secundaria" seta={false} onClick={aoCancelar}>Cancelar</BotaoPilula>
        </div>
      </CartaoMarca>
    </form>
  );
};

export default Financeiro;
