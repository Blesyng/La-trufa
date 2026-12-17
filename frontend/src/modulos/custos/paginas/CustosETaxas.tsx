import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { useCasca } from '../../casca/contextos';
import { buscarConfig, salvarConfig, type ConfigCustos } from '../api';
import { bpParaTexto, textoParaBp } from '../moeda';
import { CampoDinheiro, CampoPercentual } from '../componentes/Campos';

// "Custos e taxas": preenchida uma vez, vale para todas as receitas e sabores. O servidor usa
// estes números no custo (hora de trabalho e gás/luz/água) e no preço por canal (WhatsApp e 99Food).

interface Texto {
  gas: string;
  pagamento: string;
  margem: string;
  comissao99: string;
  pagamento99: string;
  cupom99: string;
}

type Erros = Partial<Record<keyof Texto | 'unidades', string>>;

const MSG_PERCENTUAL = 'Use um número de 0 a 100, com até 2 casas. Ex.: 23 ou 3,5.';

function textosIniciais(c: ConfigCustos): Texto {
  return {
    gas: bpParaTexto(c.gas_luz_agua_bp),
    pagamento: bpParaTexto(c.taxa_pagamento_bp),
    margem: bpParaTexto(c.margem_desejada_bp),
    comissao99: bpParaTexto(c.comissao_99_bp),
    pagamento99: bpParaTexto(c.taxa_pagamento_99_bp),
    cupom99: bpParaTexto(c.cupom_99_bp),
  };
}

const Formulario: React.FC<{ inicial: ConfigCustos; podeEscrever: boolean }> = ({ inicial, podeEscrever }) => {
  const { success } = useToast();
  const [textos, setTextos] = useState<Texto>(() => textosIniciais(inicial));
  const [horaCentavos, setHoraCentavos] = useState(inicial.valor_hora_centavos);
  const [entregaCentavos, setEntregaCentavos] = useState(inicial.entrega_propria_centavos);
  const [fixaCentavos, setFixaCentavos] = useState(inicial.taxa_fixa_99_centavos);
  const [mensalidadeCentavos, setMensalidadeCentavos] = useState(inicial.mensalidade_99_centavos);
  const [unidades, setUnidades] = useState(String(inicial.unidades_por_pedido));
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const trocar = (campo: keyof Texto) => (valor: string) => setTextos((atual) => ({ ...atual, [campo]: valor }));

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroGeral(null);
    const novosErros: Erros = {};
    const bp = (campo: keyof Texto): number => {
      const valor = textoParaBp(textos[campo]);
      if (valor === null) novosErros[campo] = MSG_PERCENTUAL;
      return valor ?? 0;
    };
    const gas = bp('gas');
    const pagamento = bp('pagamento');
    const margem = bp('margem');
    const comissao = bp('comissao99');
    const pagamento99 = bp('pagamento99');
    const cupom = bp('cupom99');
    const un = /^\d{1,4}$/.test(unidades.trim()) ? Number(unidades.trim()) : 0;
    if (un < 1 || un > 1000) novosErros.unidades = 'Use um número inteiro de 1 a 1000.';
    if (pagamento + margem >= 10000) novosErros.margem = 'A taxa de pagamento e a margem desejada somam 100% ou mais.';
    if (comissao + pagamento99 + cupom >= 10000) novosErros.comissao99 = 'Comissão, pagamento online e cupom somam 100% ou mais.';
    setErros(novosErros);
    if (Object.keys(novosErros).length > 0) return;

    setSalvando(true);
    try {
      await salvarConfig({
        valor_hora_centavos: horaCentavos,
        gas_luz_agua_bp: gas,
        taxa_pagamento_bp: pagamento,
        entrega_propria_centavos: entregaCentavos,
        unidades_por_pedido: un,
        margem_desejada_bp: margem,
        comissao_99_bp: comissao,
        taxa_pagamento_99_bp: pagamento99,
        taxa_fixa_99_centavos: fixaCentavos,
        mensalidade_99_centavos: mensalidadeCentavos,
        cupom_99_bp: cupom,
      });
      success('Custos e taxas salvos. As receitas e os sabores já usam os novos números.');
    } catch (erro) {
      setErroGeral(mensagemDeErro(erro, 'Não foi possível salvar agora. Tente de novo.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} noValidate className="space-y-5">
      {erroGeral && <p role="alert" className="rounded-card border-2 border-danger bg-surface p-3 text-sm font-bold text-text-main">{erroGeral}</p>}

      <CartaoMarca aria-labelledby="custos-trabalho" className="space-y-4">
        <TituloMarca como="h2" tamanho="md" id="custos-trabalho">Seu trabalho e a cozinha</TituloMarca>
        <CampoDinheiro
          id="custos-hora"
          rotulo="Valor da sua hora de trabalho"
          centavos={horaCentavos}
          onChange={setHoraCentavos}
          disabled={!podeEscrever}
          ajuda="Quanto você quer ganhar por hora. Entra no custo pelo tempo de preparo de cada receita."
        />
        <CampoPercentual
          id="custos-gas"
          rotulo="Gás, luz e água (%)"
          texto={textos.gas}
          onChange={trocar('gas')}
          erro={erros.gas}
          disabled={!podeEscrever}
          ajuda="Serve para formar o preço. No lucro do mês entra a conta de verdade, lançada no Financeiro. Ex.: 10."
        />
      </CartaoMarca>

      <CartaoMarca aria-labelledby="custos-whats" className="space-y-4">
        <TituloMarca como="h2" tamanho="md" id="custos-whats">Vendas pelo WhatsApp</TituloMarca>
        <CampoPercentual
          id="custos-pagamento"
          rotulo="Taxa do cartão (%)"
          texto={textos.pagamento}
          onChange={trocar('pagamento')}
          erro={erros.pagamento}
          disabled={!podeEscrever}
          ajuda="O que a maquininha cobra. O preço sugerido já conta com ela; no lucro, só desconta venda no cartão. Ex.: 2."
        />
        <CampoDinheiro
          id="custos-entrega"
          rotulo="Custo da entrega própria, por pedido"
          centavos={entregaCentavos}
          onChange={setEntregaCentavos}
          disabled={!podeEscrever}
          ajuda="Gasolina, moto ou ajudante em cada entrega."
        />
        <CampoPilula
          id="custos-unidades"
          rotulo="Unidades em um pedido médio"
          rotuloVisivel
          inputMode="numeric"
          autoComplete="off"
          value={unidades}
          disabled={!podeEscrever}
          erro={erros.unidades}
          ajuda="O custo por pedido (entrega, taxa fixa da 99) é dividido por este número para virar custo por unidade."
          onChange={(e) => setUnidades(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
        <CampoPercentual
          id="custos-margem"
          rotulo="Margem desejada (%)"
          texto={textos.margem}
          onChange={trocar('margem')}
          erro={erros.margem}
          disabled={!podeEscrever}
          ajuda="Quanto do preço deve sobrar de lucro. Com 30%, de cada R$ 10,00 vendidos sobram R$ 3,00."
        />
      </CartaoMarca>

      <CartaoMarca aria-labelledby="custos-99" className="space-y-4 border-2 border-dourado">
        <TituloMarca como="h2" tamanho="md" id="custos-99">99Food</TituloMarca>
        <p className="text-sm text-text-muted">
          Com estes números o sistema calcula o preço que você precisa cobrar na 99 para ganhar o mesmo que no WhatsApp.
        </p>
        <CampoPercentual
          id="custos-comissao"
          rotulo="Comissão da 99 (%)"
          texto={textos.comissao99}
          onChange={trocar('comissao99')}
          erro={erros.comissao99}
          disabled={!podeEscrever}
          ajuda="Porcentagem que a 99 fica de cada pedido, depois do cupom. Confira no seu extrato da 99."
        />
        <CampoPercentual
          id="custos-pagamento99"
          rotulo="Taxa de pagamento online (%)"
          texto={textos.pagamento99}
          onChange={trocar('pagamento99')}
          erro={erros.pagamento99}
          disabled={!podeEscrever}
        />
        <CampoDinheiro
          id="custos-fixa99"
          rotulo="Taxa fixa por pedido"
          centavos={fixaCentavos}
          onChange={setFixaCentavos}
          disabled={!podeEscrever}
        />
        <CampoDinheiro
          id="custos-mensalidade99"
          rotulo="Mensalidade da 99"
          centavos={mensalidadeCentavos}
          onChange={setMensalidadeCentavos}
          disabled={!podeEscrever}
          ajuda="Custo do mês: aparece nos relatórios, não entra no preço de cada item."
        />
        <CampoPercentual
          id="custos-cupom99"
          rotulo="Cupom ou desconto que você banca (%)"
          texto={textos.cupom99}
          onChange={trocar('cupom99')}
          erro={erros.cupom99}
          disabled={!podeEscrever}
          ajuda="Serve para formar o preço. Em cada venda da 99 você informa o cupom daquele pedido."
        />
      </CartaoMarca>

      {podeEscrever ? (
        <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando...">Salvar custos e taxas</BotaoPilula>
      ) : (
        <p className="text-sm text-text-muted">Só o dono ou o gerente altera estes números.</p>
      )}
    </form>
  );
};

const CustosETaxas: React.FC = () => {
  const { papel } = useCasca();
  const [config, setConfig] = useState<ConfigCustos | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const controle = new AbortController();
    buscarConfig(controle.signal)
      .then((c) => {
        setConfig(c);
        setFalhou(false);
      })
      .catch(() => {
        if (!controle.signal.aborted) setFalhou(true);
      });
    return () => controle.abort();
  }, [tentativa]);

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Custos e taxas</TituloMarca>
        <p className="text-sm text-text-muted">
          Preencha uma vez. Mudar aqui vale das próximas vendas em diante. O sistema usa para calcular quanto cobrar e quanto sobra em cada sabor, no WhatsApp e na 99.
        </p>
      </header>
      {config === null && !falhou && <SkeletonList count={3} />}
      {falhou && (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">Não foi possível carregar os custos e taxas.</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      )}
      {config && (
        <>
          {!config.configurado && (
            <p role="status" className="rounded-card border-2 border-dourado bg-creme-claro p-3 text-sm font-bold text-vinho-escuro">
              Ainda não salvou. Enquanto isso, as receitas usam a hora e os indiretos de cada uma, e a margem padrão de 30%.
            </p>
          )}
          <Formulario inicial={config} podeEscrever={papel === 'owner' || papel === 'manager'} />
          <p className="text-center text-sm text-text-muted">
            Depois, veja o resultado em <Link to="/sabores" className="font-bold text-titulo underline">Sabores</Link>.
          </p>
        </>
      )}
    </div>
  );
};

export default CustosETaxas;
