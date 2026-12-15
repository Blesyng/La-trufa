import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Lock } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../componentes/marca';
import { AssistenteIA } from '../ia/AssistenteIA';
import type { SugestaoEncomendaIA } from '../ia/api';
import {
  atualizarPedido,
  buscarCliente,
  criarCliente,
  criarPedido,
  erroDaApi,
  listarProdutosVenda,
  type Cliente,
  type PedidoDetalhe,
} from './api';
import {
  centavosParaTexto,
  dataParaIso,
  formatarReais,
  hojeIso,
  isoParaData,
  erroDoPrecoDigitado,
  textoParaCentavos,
  type ProdutoVenda,
  type Quantidades,
} from './dominio';
import ClientePicker from './ClientePicker';
import GradeSabores from './GradeSabores';
import Pilulas from './Pilulas';

type Sinal = '0' | '30' | '50';
type Entrega = 'retirada' | 'entrega';

const OPCOES_SINAL: { valor: Sinal; rotulo: string }[] = [
  { valor: '0', rotulo: 'Sem sinal' },
  { valor: '30', rotulo: 'Sinal 30%' },
  { valor: '50', rotulo: 'Sinal 50%' },
];
const OPCOES_ENTREGA: { valor: Entrega; rotulo: string }[] = [
  { valor: 'retirada', rotulo: 'Retirada' },
  { valor: 'entrega', rotulo: 'Entrega' },
];

const CLASSE_AREA =
  'min-h-20 w-full rounded-card border-2 border-coral-claro bg-surface p-3 text-base text-text-main outline-none focus:border-vinho';

function sinalInicial(percentual: number | undefined): Sinal {
  if (percentual === undefined) return '50';
  if (percentual === 0) return '0';
  return percentual === 30 ? '30' : '50';
}

interface FormEncomendaProps {
  /** Pedido existente (edição) ou null (nova encomenda). */
  pedido: PedidoDetalhe | null;
  podeDesconto: boolean;
  onSalvo: () => void;
  onCancelar: () => void;
}

/** Nova encomenda (cliente, data, itens com preço sugerido editável, sinal) ou edição (data, sinal, desconto, observações). */
const FormEncomenda: React.FC<FormEncomendaProps> = ({ pedido, podeDesconto, onSalvo, onCancelar }) => {
  const editando = pedido !== null;
  const [produtos, setProdutos] = useState<ProdutoVenda[]>([]);
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  const [precos, setPrecos] = useState<Record<number, string>>({});
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [data, setData] = useState(isoParaData(pedido?.entrega_em));
  const [sinal, setSinal] = useState<Sinal>(sinalInicial(pedido?.sinal_percentual));
  const [entrega, setEntrega] = useState<Entrega>(pedido?.tipo_entrega ?? 'retirada');
  const [desconto, setDesconto] = useState(pedido && pedido.desconto_centavos > 0 ? centavosParaTexto(pedido.desconto_centavos) : '');
  const [observacoes, setObservacoes] = useState(pedido?.observacoes ?? '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (editando) return;
    let vivo = true;
    listarProdutosVenda()
      .then((lista) => {
        if (vivo) setProdutos(lista);
      })
      .catch((e) => {
        if (vivo) setErro(erroDaApi(e, 'Não foi possível carregar os sabores.'));
      });
    return () => {
      vivo = false;
    };
  }, [editando]);

  const escolhidos = useMemo(() => produtos.filter((p) => (quantidades[p.id] ?? 0) > 0), [produtos, quantidades]);
  const precoDe = (p: ProdutoVenda): number => textoParaCentavos(precos[p.id] ?? '') ?? p.preco_centavos;
  const subtotal = editando
    ? pedido.subtotal_centavos
    : escolhidos.reduce((soma, p) => soma + precoDe(p) * quantidades[p.id], 0);
  const descontoCentavos = textoParaCentavos(desconto) ?? 0;
  const total = Math.max(0, subtotal - descontoCentavos);

  const aplicarSugestaoIA = async (sug: SugestaoEncomendaIA) => {
    setErro('');
    try {
      if (sug.customer_id != null) {
        setCliente(await buscarCliente(sug.customer_id));
      } else if (sug.cliente_nome && sug.cliente_nome.trim().length >= 2) {
        setCliente(
          await criarCliente({
            nome: sug.cliente_nome.trim(),
            ...(sug.cliente_telefone?.trim() ? { telefone: sug.cliente_telefone.trim() } : {}),
          }),
        );
      }
    } catch (e) {
      setErro(erroDaApi(e, 'Não consegui preencher o cliente. Escolha o cliente na mão.'));
    }
    const novas: Quantidades = {};
    for (const item of sug.itens) {
      if (item.product_id == null || !produtos.some((p) => p.id === item.product_id)) continue;
      const qtd = Math.round(item.quantidade);
      if (qtd > 0) novas[item.product_id] = (novas[item.product_id] ?? 0) + qtd;
    }
    setQuantidades(novas);
    if (sug.entrega_data && /^\d{4}-\d{2}-\d{2}$/.test(sug.entrega_data)) setData(sug.entrega_data);
    if (sug.tipo_entrega) setEntrega(sug.tipo_entrega);
    const extras = [
      sug.entrega_hora ? `Horário: ${sug.entrega_hora}` : '',
      sug.tipo_entrega === 'entrega' && sug.endereco ? `Endereço: ${sug.endereco}` : '',
      sug.observacoes ?? '',
    ].filter(Boolean);
    if (extras.length > 0) setObservacoes(extras.join('\n'));
  };

  const salvar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro('');
    if (!editando && escolhidos.length === 0) {
      setErro('Escolha pelo menos um sabor.');
      return;
    }
    if (!editando && !cliente) {
      setErro('Escolha ou cadastre o cliente.');
      return;
    }
    if (!data) {
      setErro('Informe a data de entrega.');
      return;
    }
    for (const p of escolhidos) {
      const mensagem = erroDoPrecoDigitado(precos[p.id], p.nome);
      if (mensagem) {
        setErro(mensagem);
        return;
      }
    }
    if (desconto.trim() && textoParaCentavos(desconto) === null) {
      setErro('Desconto inválido: use um valor como 5,00.');
      return;
    }
    setSalvando(true);
    try {
      if (editando) {
        const corpo: Parameters<typeof atualizarPedido>[1] = {
          observacoes: observacoes.trim() || null,
          sinal_percentual: sinal,
        };
        if (data !== isoParaData(pedido.entrega_em)) corpo.entrega_em = dataParaIso(data);
        if (podeDesconto) corpo.desconto = centavosParaTexto(descontoCentavos);
        await atualizarPedido(pedido.id, corpo);
      } else {
        const endereco = cliente?.enderecos?.[0];
        if (entrega === 'entrega' && !endereco) {
          setErro('Para entrega, cadastre o endereço do cliente em Clientes.');
          setSalvando(false);
          return;
        }
        await criarPedido({
          canal: 'whatsapp',
          tipo_entrega: entrega,
          customer_id: cliente?.id,
          ...(entrega === 'entrega' && endereco ? { customer_address_id: endereco.id } : {}),
          entrega_em: dataParaIso(data) ?? undefined,
          sinal_percentual: sinal,
          ...(observacoes.trim() ? { observacoes: observacoes.trim() } : {}),
          itens: escolhidos.map((p) => ({
            product_id: p.id,
            quantidade: quantidades[p.id],
            ...(precoDe(p) !== p.preco_centavos ? { preco_praticado: centavosParaTexto(precoDe(p)) } : {}),
          })),
        });
      }
      onSalvo();
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível salvar a encomenda.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={salvar} className="space-y-4" aria-label={editando ? 'Editar encomenda' : 'Nova encomenda'}>
      <TituloMarca>{editando ? `Editar encomenda #${pedido.numero}` : 'Nova encomenda'}</TituloMarca>

      {editando ? (
        <CartaoMarca compacto className="space-y-1">
          <p className="font-bold text-text-main">{pedido.cliente?.nome ?? 'Sem cliente'}</p>
          <ul className="space-y-0.5 text-sm text-text-muted">
            {pedido.itens.map((i) => (
              <li key={i.id}>{i.quantidade}x {i.nome_produto} · {formatarReais(i.total_centavos)}</li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 text-xs text-text-muted">
            <Lock aria-hidden="true" size={14} /> Os itens não mudam depois de salvos. Para trocar, cancele e crie outra encomenda.
          </p>
        </CartaoMarca>
      ) : (
        <>
          <AssistenteIA tipo="encomenda" rotuloBotao="Preencher a encomenda com IA" aoAplicar={(sug) => void aplicarSugestaoIA(sug)} />
          <section aria-labelledby="enc-t-cliente" className="space-y-2">
            <h2 id="enc-t-cliente" className="px-1 text-sm font-bold text-text-main">Cliente</h2>
            <ClientePicker selecionado={cliente} onChange={setCliente} />
          </section>
          <section aria-labelledby="enc-t-itens" className="space-y-2">
            <h2 id="enc-t-itens" className="px-1 text-sm font-bold text-text-main">Itens</h2>
            <GradeSabores produtos={produtos} quantidades={quantidades} canal="whatsapp" onChange={setQuantidades} />
          </section>
          {escolhidos.length > 0 && (
            <section aria-labelledby="enc-t-precos" className="space-y-2">
              <h2 id="enc-t-precos" className="px-1 text-sm font-bold text-text-main">Preço de cada unidade (pode ajustar)</h2>
              {escolhidos.map((p) => (
                <CampoPilula
                  key={p.id}
                  id={`preco-${p.id}`}
                  rotulo={`Preço de ${p.nome}`}
                  rotuloVisivel
                  inputMode="decimal"
                  placeholder={centavosParaTexto(p.preco_centavos)}
                  value={precos[p.id] ?? centavosParaTexto(p.preco_centavos)}
                  onChange={(e) => setPrecos({ ...precos, [p.id]: e.target.value })}
                  direita={<span className="text-sm font-bold text-text-muted">× {quantidades[p.id]}</span>}
                />
              ))}
            </section>
          )}
          <Pilulas rotulo="Retirada ou entrega" opcoes={OPCOES_ENTREGA} valor={entrega} onChange={setEntrega} />
        </>
      )}

      <CampoPilula
        id="enc-data"
        rotulo="Data de entrega"
        rotuloVisivel
        icone={<CalendarDays size={20} />}
        type="date"
        value={data}
        min={editando ? undefined : hojeIso()}
        onChange={(e) => setData(e.target.value)}
      />
      <Pilulas rotulo="Sinal" opcoes={OPCOES_SINAL} valor={sinal} onChange={setSinal} />

      {editando && podeDesconto && (
        <CampoPilula id="enc-desconto" rotulo="Desconto (R$)" rotuloVisivel inputMode="decimal" placeholder="0,00" value={desconto} onChange={(e) => setDesconto(e.target.value)} />
      )}

      <div>
        <label htmlFor="enc-obs" className="sr-only">Observações</label>
        <textarea id="enc-obs" className={CLASSE_AREA} placeholder="Observações (recheio, tema, horário…)" maxLength={1000} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
      </div>

      <CartaoMarca className="flex items-center justify-between" aria-label="Total da encomenda">
        <p className="text-sm text-text-muted">Total</p>
        <p className="font-marca text-3xl text-titulo" data-testid="total-encomenda">{formatarReais(total)}</p>
      </CartaoMarca>

      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}
      <div className="space-y-2">
        <BotaoPilula type="submit" carregando={salvando} textoCarregando="Salvando…">Salvar encomenda</BotaoPilula>
        <BotaoPilula variante="secundaria" seta={false} onClick={onCancelar}>Voltar</BotaoPilula>
      </div>
    </form>
  );
};

export default FormEncomenda;
