import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronDown, ChevronUp, MessageCircle, Pencil, Plus, Receipt, XCircle } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { useCasca } from '../casca/contextos';
import {
  buscarCliente,
  buscarPedido,
  cancelarPedido,
  erroDaApi,
  listarPedidos,
  mudarStatus,
  registrarPagamento,
  type PedidoDetalhe,
  type PedidoResumo,
} from './api';
import {
  FILTROS_ENCOMENDAS,
  filtroDaUrl,
  FORMAS,
  formatarData,
  paramsDoFiltro,
  formatarReais,
  proximaAcao,
  ROTULO_FORMA,
  rotuloEncomenda,
  situacaoPagamento,
  type FiltroEncomendas,
  type FormaPagamento,
  type RotuloEncomenda,
} from './dominio';
import FormEncomenda from './FormEncomenda';
import { linkWhatsApp, reciboComSinal50, resumoDoPedido, type PedidoTexto } from './mensagens';
import ModelosWhatsApp from '../../componentes/ModelosWhatsApp';
import Pilulas from './Pilulas';

const COR_STATUS: Record<RotuloEncomenda, string> = {
  Pendente: 'bg-dourado text-tinta',
  Produzindo: 'bg-coral text-tinta',
  Entregue: 'bg-vinho text-white',
  Cancelada: 'bg-danger text-danger-contrast',
};

const ROTULO_FILTRO: Record<FiltroEncomendas, string> = { hoje: 'Hoje', proximas: 'Próximas', concluidas: 'Concluídas' };
const OPCOES_FILTRO = FILTROS_ENCOMENDAS.map((valor) => ({ valor, rotulo: ROTULO_FILTRO[valor] }));
const POR_PAGINA = 20;

const OPCOES_FORMA = FORMAS.map((valor) => ({ valor, rotulo: ROTULO_FORMA[valor] }));

const Pilula: React.FC<{ classe: string; children: React.ReactNode }> = ({ classe, children }) => (
  <span className={`inline-flex items-center rounded-pilula px-3 py-1 text-xs font-extrabold ${classe}`}>{children}</span>
);

/** Rótulo de status que o texto de WhatsApp usa (os do sistema antigo). */
function statusParaTexto(p: PedidoResumo): string {
  if (p.status === 'entregue' && situacaoPagamento({ ...p, sinal_exigido_centavos: 0 }) === 'pago') return 'Pago';
  return rotuloEncomenda(p.status);
}

function textoDoPedido(p: PedidoDetalhe): PedidoTexto {
  return {
    cliente: p.cliente?.nome ?? 'cliente',
    itens: p.itens.map((i) => ({ quantidade: i.quantidade, nome: i.nome_produto, total_centavos: i.total_centavos })),
    total_centavos: p.total_centavos,
    status: statusParaTexto(p),
    entrega_em: p.entrega_em,
  };
}

interface CartaoProps {
  pedido: PedidoResumo;
  podeCancelar: boolean;
  onMudou: () => void;
  onEditar: (p: PedidoDetalhe) => void;
}

const CartaoEncomenda: React.FC<CartaoProps> = ({ pedido, podeCancelar, onMudou, onEditar }) => {
  const [aberto, setAberto] = useState(false);
  const [detalhe, setDetalhe] = useState<PedidoDetalhe | null>(null);
  const [telefone, setTelefone] = useState<string | null>(null);
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [cancelando, setCancelando] = useState(false);
  const [modelos, setModelos] = useState(false);
  const [motivo, setMotivo] = useState('');

  const carregarDetalhe = useCallback(async () => {
    try {
      const d = await buscarPedido(pedido.id);
      setDetalhe(d);
      if (d.cliente) {
        const c = await buscarCliente(d.cliente.id).catch(() => null);
        setTelefone(c?.telefone ?? null);
      }
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível abrir a encomenda.'));
    }
  }, [pedido.id]);

  const alternar = () => {
    const abrindo = !aberto;
    setAberto(abrindo);
    if (abrindo && !detalhe) void carregarDetalhe();
  };

  const resumoPag = {
    status: pedido.status,
    total_centavos: pedido.total_centavos,
    pago_centavos: pedido.pago_centavos,
    sinal_exigido_centavos: pedido.sinal_exigido_centavos,
  };
  const acao = proximaAcao(resumoPag);
  const pagamento = situacaoPagamento(resumoPag);

  const executar = async () => {
    if (!acao) return;
    setErro('');
    setOcupado(true);
    try {
      if (acao.tipo === 'status') await mudarStatus(pedido.id, acao.para);
      else await registrarPagamento(pedido.id, acao.tipo, forma, acao.valor_centavos);
      setDetalhe(null);
      setAberto(false);
      onMudou();
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível atualizar a encomenda.'));
    } finally {
      setOcupado(false);
    }
  };

  const cancelar = async () => {
    if (motivo.trim().length < 3) {
      setErro('Conte o motivo do cancelamento (mínimo 3 letras).');
      return;
    }
    setErro('');
    setOcupado(true);
    try {
      await cancelarPedido(pedido.id, motivo.trim());
      onMudou();
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível cancelar.'));
    } finally {
      setOcupado(false);
    }
  };

  const enviar = (texto: string) => {
    window.open(linkWhatsApp(texto, telefone), '_blank', 'noopener');
  };

  const rotulo = rotuloEncomenda(pedido.status);
  const textoAcao =
    acao?.tipo === 'sinal'
      ? `Receber sinal ${formatarReais(acao.valor_centavos)}`
      : acao?.tipo === 'saldo'
        ? `Receber saldo ${formatarReais(acao.valor_centavos)}`
        : acao?.para === 'em_producao'
          ? 'Iniciar produção'
          : acao?.para === 'pronto'
            ? 'Marcar como pronto'
            : 'Marcar como entregue';
  const editavel = pedido.status === 'recebido';

  return (
    <CartaoMarca como="li" compacto className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-bold text-text-main">#{pedido.numero} · {pedido.cliente?.nome ?? 'Sem cliente'}</p>
          <p className="flex items-center gap-1.5 text-sm text-text-muted">
            <CalendarDays aria-hidden="true" size={16} /> {formatarData(pedido.entrega_em) || 'A combinar'}
          </p>
        </div>
        <p className="font-marca text-xl text-titulo">{formatarReais(pedido.total_centavos)}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Pilula classe={COR_STATUS[rotulo]}>{rotulo}</Pilula>
        {pedido.status !== 'cancelado' && pagamento === 'pago' && <Pilula classe="bg-chocolate text-white">Pago</Pilula>}
        {pedido.status !== 'cancelado' && pagamento === 'sinal' && <Pilula classe="bg-creme text-vinho-escuro border border-dourado">Sinal pago · falta {formatarReais(pedido.saldo_centavos)}</Pilula>}
        {pedido.status !== 'cancelado' && pagamento === 'aberto' && <Pilula classe="bg-creme text-vinho-escuro border border-coral">Falta {formatarReais(pedido.saldo_centavos)}</Pilula>}
      </div>

      {acao && (acao.tipo === 'sinal' || acao.tipo === 'saldo') && (
        <Pilulas rotulo={`Forma de pagamento da encomenda ${pedido.numero}`} opcoes={OPCOES_FORMA} valor={forma} onChange={setForma} />
      )}
      {acao && (
        <BotaoPilula onClick={executar} carregando={ocupado} textoCarregando="Salvando…">
          {textoAcao}
        </BotaoPilula>
      )}

      <button
        type="button"
        onClick={alternar}
        aria-expanded={aberto}
        className="flex min-h-12 w-full items-center justify-between rounded-pilula bg-creme-claro px-4 text-sm font-bold text-vinho"
      >
        Itens e mensagens
        {aberto ? <ChevronUp aria-hidden="true" size={20} /> : <ChevronDown aria-hidden="true" size={20} />}
      </button>

      {aberto && (
        <div className="space-y-3 text-sm">
          {!detalhe && !erro && <p role="status" className="text-text-muted">Carregando…</p>}
          {detalhe && (
            <>
              <ul className="space-y-0.5">
                {detalhe.itens.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <span>{i.quantidade}x {i.nome_produto}</span>
                    <span className="font-semibold">{formatarReais(i.total_centavos)}</span>
                  </li>
                ))}
              </ul>
              {detalhe.observacoes && <p className="text-text-muted">Obs.: {detalhe.observacoes}</p>}
              <div className="grid grid-cols-1 gap-2">
                <BotaoPilula variante="secundaria" seta={false} icone={<MessageCircle size={20} />} onClick={() => enviar(resumoDoPedido(textoDoPedido(detalhe)))}>
                  Resumo do pedido
                </BotaoPilula>
                <BotaoPilula variante="secundaria" seta={false} icone={<Receipt size={20} />} onClick={() => enviar(reciboComSinal50(textoDoPedido(detalhe)))}>
                  Recibo com sinal de 50%
                </BotaoPilula>
                {telefone && (
                  <BotaoPilula variante="secundaria" seta={false} icone={<MessageCircle size={20} />} onClick={() => setModelos(true)}>
                    Outras mensagens
                  </BotaoPilula>
                )}
                {modelos && telefone && (
                  <ModelosWhatsApp nome={textoDoPedido(detalhe).cliente} telefone={telefone} onFechar={() => setModelos(false)} />
                )}
                {editavel && (
                  <BotaoPilula variante="dourada" seta={false} icone={<Pencil size={20} />} onClick={() => onEditar(detalhe)}>
                    Editar
                  </BotaoPilula>
                )}
              </div>
              {podeCancelar && pedido.status !== 'cancelado' && (
                cancelando ? (
                  <div className="space-y-2 rounded-card border border-border-subtle p-3">
                    {pedido.status === 'entregue' && (
                      <p className="text-sm text-text-main">Já foi entregue: ela sai do faturamento e o estoque volta. Se o cliente pagou, devolva o dinheiro.</p>
                    )}
                    <CampoPilula id={`motivo-${pedido.id}`} rotulo="Motivo do cancelamento" placeholder="Motivo do cancelamento" value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} />
                    <BotaoPilula variante="secundaria" seta={false} onClick={cancelar} carregando={ocupado} textoCarregando="Cancelando…">
                      Confirmar cancelamento
                    </BotaoPilula>
                  </div>
                ) : (
                  <BotaoPilula variante="secundaria" seta={false} icone={<XCircle size={20} />} onClick={() => setCancelando(true)}>
                    Cancelar encomenda
                  </BotaoPilula>
                )
              )}
              {pedido.status === 'cancelado' && detalhe.cancelado_motivo && (
                <p className="text-text-muted">Motivo: {detalhe.cancelado_motivo}</p>
              )}
            </>
          )}
        </div>
      )}
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
    </CartaoMarca>
  );
};

type Visao = { tipo: 'lista' } | { tipo: 'nova' } | { tipo: 'editar'; pedido: PedidoDetalhe };

/** Encomendas: vendas com entrega futura, com status, sinal/saldo e mensagens de WhatsApp. */
const Encomendas: React.FC = () => {
  const { papel } = useCasca();
  const [visao, setVisao] = useState<Visao>({ tipo: 'lista' });
  const [pedidos, setPedidos] = useState<PedidoResumo[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState('');
  const [recarga, setRecarga] = useState(0);
  const [busca, setBusca] = useSearchParams();
  const filtro = filtroDaUrl(busca.get('filtro'));

  const mudarFiltro = (novo: FiltroEncomendas) => {
    setPedidos(null);
    setBusca({ filtro: novo }, { replace: true });
  };

  useEffect(() => {
    let vivo = true;
    // entrega_de exclui os pedidos sem data (vendas rápidas): só aparece o que tem entrega marcada.
    listarPedidos({ ...paramsDoFiltro(filtro), limit: POR_PAGINA, page: 1 })
      .then((resposta) => {
        if (vivo) {
          setPedidos(resposta.items);
          setTotal(resposta.total);
          setPagina(1);
          setErro('');
        }
      })
      .catch((e) => {
        if (vivo) setErro(erroDaApi(e, 'Não foi possível carregar as encomendas.'));
      });
    return () => {
      vivo = false;
    };
  }, [recarga, filtro]);

  const carregarMais = async () => {
    setCarregandoMais(true);
    try {
      const resposta = await listarPedidos({ ...paramsDoFiltro(filtro), limit: POR_PAGINA, page: pagina + 1 });
      setPedidos((atuais) => [...(atuais ?? []), ...resposta.items]);
      setTotal(resposta.total);
      setPagina((p) => p + 1);
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível carregar mais encomendas.'));
    } finally {
      setCarregandoMais(false);
    }
  };

  const mudou = useCallback(() => setRecarga((r) => r + 1), []);
  const voltar = useCallback(() => {
    setVisao({ tipo: 'lista' });
    setRecarga((r) => r + 1);
  }, []);

  if (visao.tipo === 'nova') {
    return <FormEncomenda pedido={null} podeDesconto={false} onSalvo={voltar} onCancelar={() => setVisao({ tipo: 'lista' })} />;
  }
  if (visao.tipo === 'editar') {
    return (
      <FormEncomenda
        pedido={visao.pedido}
        podeDesconto={papel === 'owner' || papel === 'manager'}
        onSalvo={voltar}
        onCancelar={() => setVisao({ tipo: 'lista' })}
      />
    );
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <TituloMarca>Encomendas</TituloMarca>
        <p className="text-sm text-text-muted">Pedidos com data de entrega: sinal, saldo e mensagens.</p>
      </header>
      <BotaoPilula icone={<Plus size={20} />} onClick={() => setVisao({ tipo: 'nova' })}>
        Nova encomenda
      </BotaoPilula>
      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
      {pedidos === null && !erro && <p role="status" className="text-sm text-text-muted">Carregando…</p>}
      <Pilulas rotulo="Filtro das encomendas" opcoes={OPCOES_FILTRO} valor={filtro} onChange={mudarFiltro} />
      {pedidos?.length === 0 && filtro === 'hoje' && (
        <CartaoMarca compacto className="space-y-2">
          <p className="text-sm text-text-muted">Nenhuma entrega para hoje. Aqui aparecem as encomendas com entrega marcada para hoje (e as atrasadas).</p>
          <BotaoPilula variante="secundaria" onClick={() => mudarFiltro('proximas')}>Ver as próximas</BotaoPilula>
        </CartaoMarca>
      )}
      {pedidos?.length === 0 && filtro === 'proximas' && (
        <p className="text-sm text-text-muted">Nenhuma encomenda para os próximos dias. Toque em “Nova encomenda”.</p>
      )}
      {pedidos?.length === 0 && filtro === 'concluidas' && (
        <p className="text-sm text-text-muted">Ainda não há encomendas entregues ou canceladas.</p>
      )}
      <ul className="space-y-3" aria-label="Encomendas">
        {pedidos?.map((p) => (
          <CartaoEncomenda
            key={p.id}
            pedido={p}
            podeCancelar={papel === 'owner' || papel === 'manager'}
            onMudou={mudou}
            onEditar={(d) => setVisao({ tipo: 'editar', pedido: d })}
          />
        ))}
      </ul>
      {pedidos && pedidos.length < total && (
        <BotaoPilula variante="secundaria" seta={false} carregando={carregandoMais} textoCarregando="Carregando…" onClick={() => void carregarMais()}>
          Carregar mais
        </BotaoPilula>
      )}
    </div>
  );
};

export default Encomendas;
