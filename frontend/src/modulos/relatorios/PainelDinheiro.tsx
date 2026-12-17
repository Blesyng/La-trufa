import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { SkeletonList } from '../../components/ui/Skeleton';
import { mensagemDeErro } from '../../utils/apiError';
import { CampoDinheiro } from '../custos/componentes/Campos';
import { formatarEmbalagem } from '../insumos/formatacao';
import { reais } from '../custos/moeda';
import { buscarResumo, excluirDeposito99, registrarDeposito99, type MateriaisEmValor, type Repasse99, type ResumoPeriodo } from './api';
import ContaDoLucro, { Linha } from './ContaDoLucro';
import { dataParaExibir, dataTexto } from './periodo';

const DESCONTOS_VISIVEIS = 5;

function horas(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Descontos, repasse da 99, horas e a conta do lucro no período escolhido. */
const PainelDinheiro: React.FC<{ de: string; ate: string }> = ({ de, ate }) => {
  const [versao, setVersao] = useState(0);
  const chave = `${de}|${ate}`;
  const [estado, setEstado] = useState<{ chave: string; dados: ResumoPeriodo | null; erro: string | null } | null>(null);

  useEffect(() => {
    let ativo = true;
    buscarResumo(de, ate)
      .then((dados) => ativo && setEstado({ chave: `${de}|${ate}`, dados, erro: null }))
      .catch((e) => ativo && setEstado({ chave: `${de}|${ate}`, dados: null, erro: mensagemDeErro(e, 'Não foi possível carregar o resumo agora.') }));
    return () => {
      ativo = false;
    };
  }, [de, ate, versao]);

  const atual = estado?.chave === chave ? estado : null;
  if (atual?.erro) return <p role="alert" className="rounded-card border-2 border-danger bg-surface p-4 text-sm font-bold text-text-main">{atual.erro}</p>;
  if (!atual?.dados) return <SkeletonList count={3} />;
  const { resumo, horas: h, descontos, food99, materiais } = atual.dados;

  return (
    <>
      <CartaoMarca aria-labelledby="titulo-dinheiro" className="space-y-2">
        <TituloMarca como="h2" tamanho="md" id="titulo-dinheiro">Para onde foi o dinheiro</TituloMarca>
        <p className="text-xs text-text-muted">{dataParaExibir(de)} a {dataParaExibir(ate)}</p>
        <ContaDoLucro conta={resumo} />
      </CartaoMarca>

      <Materiais materiais={materiais} />

      <CartaoMarca aria-labelledby="titulo-horas" className="space-y-2">
        <TituloMarca como="h2" tamanho="md" id="titulo-horas">Horas na produção</TituloMarca>
        <p className="font-marca text-3xl text-titulo" data-testid="horas-producao">{horas(h.minutos)}</p>
        <p className="text-sm text-text-main">
          {h.unidades === 0 ? 'Nada produzido neste período.' : `${h.unidades} unidades feitas. Pelo valor da sua hora, ${reais(h.valor_centavos)}.`}
        </p>
        {h.producoes_com_tempo > 0 ? (
          <p className="text-xs text-text-muted">Pelo tempo das receitas seriam {horas(h.minutos_previstos)}.</p>
        ) : (
          h.unidades > 0 && <p className="text-xs text-text-muted">Pelo tempo das receitas. Para o tempo real, informe quanto levou ao tocar em “Produzi”, no Freezer.</p>
        )}
      </CartaoMarca>

      <Descontos descontos={descontos} />
      <Repasse food99={food99} aoMudar={() => setVersao((v) => v + 1)} />
    </>
  );
};

const ITENS_VISIVEIS = 5;

const quantidade = (base: number, unidade: 'g' | 'ml' | 'un') => formatarEmbalagem(BigInt(Math.round(base * 1000)), unidade);

/** Comprado, usado e o que ainda há de ingredientes e embalagens, em reais. */
const Materiais: React.FC<{ materiais: MateriaisEmValor }> = ({ materiais: m }) => {
  const [todos, setTodos] = useState(false);
  const visiveis = todos ? m.itens : m.itens.slice(0, ITENS_VISIVEIS);
  return (
    <CartaoMarca aria-labelledby="titulo-materiais" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="titulo-materiais">Ingredientes e embalagens</TituloMarca>
      <dl className="divide-y divide-border-subtle">
        <Linha rotulo="Comprado no período" valor={reais(m.comprado_centavos)} />
        <Linha rotulo="Usado no período" ajuda="Em vendas e produções" valor={reais(m.usado_centavos)} />
        {m.perdido_centavos > 0 && <Linha rotulo="Perdido no período" valor={reais(m.perdido_centavos)} />}
        <Linha forte rotulo="Em estoque hoje" ajuda="O que está na Despensa" valor={reais(m.estoque_centavos)} />
        {m.freezer_unidades > 0 && (
          <Linha rotulo="Dindins prontos hoje" ajuda={`${m.freezer_unidades} no freezer, só o material. Já conta como usado.`} valor={reais(m.freezer_centavos)} />
        )}
      </dl>
      {m.itens.length > 0 && (
        <ul aria-label="Item por item" className="divide-y divide-border-subtle">
          {visiveis.map((i) => (
            <li key={i.id} className="py-2 text-sm text-text-main">
              <p className="font-bold">{i.nome}</p>
              {i.sem_preco ? (
                <p className="text-xs text-text-muted">Sem preço na Despensa: não entra na soma.</p>
              ) : (
                <p className="text-xs text-text-muted">
                  Usou {reais(i.usado_centavos)} ({quantidade(i.usado_base, i.unidade_base)}) ·{' '}
                  {i.saldo_base < 0 ? 'estoque negativo' : <>tem <strong className="text-text-main">{reais(i.estoque_centavos)}</strong> ({quantidade(i.saldo_base, i.unidade_base)})</>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {m.itens.length > ITENS_VISIVEIS && !todos && (
        <BotaoPilula variante="secundaria" seta={false} onClick={() => setTodos(true)}>Ver todos</BotaoPilula>
      )}
      {m.itens_negativos > 0 && (
        <p className="text-sm text-text-main">
          <strong>{m.itens_negativos === 1 ? '1 item está' : `${m.itens_negativos} itens estão`} com estoque negativo</strong> e vale zero aqui. Falta
          lançar a compra na Despensa.
        </p>
      )}
      <p className="text-xs text-text-muted">Uso e estoque são calculados pelo preço atual de cada item.</p>
    </CartaoMarca>
  );
};

const Descontos: React.FC<{ descontos: ResumoPeriodo['descontos'] }> = ({ descontos: d }) => {
  const [todos, setTodos] = useState(false);
  const visiveis = todos ? d.itens : d.itens.slice(0, DESCONTOS_VISIVEIS);
  return (
    <CartaoMarca aria-labelledby="titulo-descontos" className="space-y-3">
      <TituloMarca como="h2" tamanho="md" id="titulo-descontos">Descontos que você deu</TituloMarca>
      {d.vendas === 0 ? (
        <p className="text-sm text-text-muted">Nenhum desconto neste período.</p>
      ) : (
        <>
          <p className="font-marca text-3xl text-titulo" data-testid="total-descontos">{reais(d.total_centavos)}</p>
          <p className="text-sm text-text-main">
            Em {d.vendas} {d.vendas === 1 ? 'venda' : 'vendas'}
            {d.unidades > 0 && ` · ${d.unidades} ${d.unidades === 1 ? 'unidade' : 'unidades'} com preço menor`}. Já está fora do faturamento.
          </p>
          <ul className="divide-y divide-border-subtle">
            {visiveis.map((v) => (
              <li key={v.pedido_id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-bold text-text-main">Pedido nº {v.numero} · {dataParaExibir(v.dia)}</p>
                  <p className="text-xs text-text-muted">
                    {v.detalhes.length === 0
                      ? 'Desconto no total da encomenda'
                      : v.detalhes.map((i) => `${i.quantidade}x ${i.nome}: de ${reais(i.de_centavos)} por ${reais(i.por_centavos)}`).join(' · ')}
                  </p>
                </div>
                <span className="shrink-0 font-bold text-titulo">{reais(v.valor_centavos)}</span>
              </li>
            ))}
          </ul>
          {d.itens.length > DESCONTOS_VISIVEIS && !todos && (
            <BotaoPilula variante="secundaria" seta={false} onClick={() => setTodos(true)}>Ver todos</BotaoPilula>
          )}
        </>
      )}
    </CartaoMarca>
  );
};

const Repasse: React.FC<{ food99: Repasse99; aoMudar: () => void }> = ({ food99: f, aoMudar }) => {
  const [aberto, setAberto] = useState(false);
  const [data, setData] = useState(() => dataTexto(new Date()));
  const [valor, setValor] = useState(0);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const executar = async (acao: () => Promise<void>) => {
    setErro('');
    setSalvando(true);
    try {
      await acao();
      setAberto(false);
      setValor(0);
      aoMudar();
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível salvar agora. Tente de novo.'));
    } finally {
      setSalvando(false);
    }
  };
  const salvar = (evento: React.FormEvent) => {
    evento.preventDefault();
    if (valor <= 0) return setErro('Informe quanto caiu na conta.');
    void executar(() => registrarDeposito99(data, valor));
  };

  return (
    <CartaoMarca aria-labelledby="titulo-repasse" className="space-y-3 border-2 border-dourado">
      <TituloMarca como="h2" tamanho="md" id="titulo-repasse">Quanto a 99 repassou</TituloMarca>
      {f.pedidos === 0 && f.depositos.length === 0 ? (
        <p className="text-sm text-text-muted">Nenhuma venda da 99 neste período.</p>
      ) : (
        <dl className="divide-y divide-border-subtle">
          <Linha rotulo="Vendas na 99" ajuda={`${f.pedidos} ${f.pedidos === 1 ? 'pedido' : 'pedidos'}`} valor={reais(f.vendas_centavos)} />
          {f.cupom_centavos > 0 && <Linha rotulo="Cupom que você bancou" valor={`-${reais(f.cupom_centavos)}`} />}
          <Linha rotulo="Comissão" valor={`-${reais(f.comissao_centavos)}`} />
          <Linha rotulo="Pagamento online" valor={`-${reais(f.pagamento_online_centavos)}`} />
          {f.taxa_fixa_centavos > 0 && <Linha rotulo="Taxa fixa por pedido" valor={`-${reais(f.taxa_fixa_centavos)}`} />}
          {f.mensalidade_centavos > 0 && <Linha rotulo="Mensalidade" ajuda="Parte dos dias do período" valor={`-${reais(f.mensalidade_centavos)}`} />}
          <Linha forte rotulo="Total pago em taxas" valor={reais(f.taxas_centavos)} />
          <Linha forte rotulo="Repasse calculado" ajuda="O que deveria cair na sua conta" valor={reais(f.repasse_calculado_centavos)} />
          {f.depositos.length > 0 && (
            <>
              <Linha forte rotulo="Depositado pela 99" valor={reais(f.depositado_centavos)} />
              <Linha rotulo="Diferença" ajuda="Depósitos de vendas anteriores também entram aqui" valor={reais(f.diferenca_centavos)} />
            </>
          )}
        </dl>
      )}
      {f.depositos.length > 0 && (
        <ul aria-label="Depósitos da 99" className="space-y-1">
          {f.depositos.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2 text-sm text-text-main">
              <span>{dataParaExibir(d.data)} · <strong>{reais(d.valor_centavos)}</strong></span>
              <button
                type="button"
                disabled={salvando}
                aria-label={`Apagar depósito de ${reais(d.valor_centavos)}`}
                onClick={() => void executar(() => excluirDeposito99(d.id))}
                className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula text-danger"
              >
                <Trash2 size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {erro && <p role="alert" className="text-sm font-bold text-danger">{erro}</p>}
      {aberto ? (
        <form onSubmit={salvar} noValidate className="space-y-3">
          <CampoDinheiro id="deposito-valor" rotulo="Quanto caiu na conta" centavos={valor} onChange={setValor} />
          <CampoPilula id="deposito-data" rotulo="Dia do depósito" rotuloVisivel type="date" value={data} onChange={(e) => setData(e.target.value)} />
          <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">Salvar depósito</BotaoPilula>
        </form>
      ) : (
        <BotaoPilula variante="secundaria" seta={false} onClick={() => setAberto(true)}>Informar depósito da 99</BotaoPilula>
      )}
    </CartaoMarca>
  );
};

export default PainelDinheiro;
