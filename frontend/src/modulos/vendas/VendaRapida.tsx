import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Hash, MessageCircle, Plus } from 'lucide-react';
import { BotaoPilula, BrilhoDourado, CaixasCodigo, CampoPilula, CartaoMarca, Coracao, TituloMarca } from '../../componentes/marca';
import {
  erroDaApi,
  listarProdutosVenda,
  registrarVendaRapida,
  type ResultadoVenda,
} from './api';
import {
  centavosParaTexto,
  contarUnidades,
  FORMAS,
  formatarDiaMes,
  formatarReais,
  precoNoCanal,
  ROTULO_CANAL,
  ROTULO_FORMA,
  somarTotal,
  type Canal,
  type FormaPagamento,
  type ProdutoVenda,
  type Quantidades,
} from './dominio';
import GradeSabores from './GradeSabores';
import { linkDoCartao, linkWhatsApp, mensagemDoCodigo } from './mensagens';
import Pilulas from './Pilulas';

const OPCOES_CANAL = (Object.keys(ROTULO_CANAL) as Canal[]).map((valor) => ({ valor, rotulo: ROTULO_CANAL[valor] }));
const OPCOES_FORMA = FORMAS.map((valor) => ({ valor, rotulo: ROTULO_FORMA[valor] }));

/** Venda rápida: sabores, canal, forma de pagamento e o código grande do dindim. */
const VendaRapida: React.FC = () => {
  const [produtos, setProdutos] = useState<ProdutoVenda[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  const [canal, setCanal] = useState<Canal>('whatsapp');
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [pedido99, setPedido99] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState<ResultadoVenda | null>(null);

  useEffect(() => {
    let vivo = true;
    listarProdutosVenda()
      .then((lista) => {
        if (vivo) setProdutos(lista);
      })
      .catch((e) => {
        if (vivo) setErroLista(erroDaApi(e, 'Não foi possível carregar os sabores.'));
      });
    return () => {
      vivo = false;
    };
  }, []);

  const lista = useMemo(() => produtos ?? [], [produtos]);
  const total = somarTotal(lista, quantidades, canal);
  const unidades = contarUnidades(quantidades);

  const registrar = async () => {
    setErro('');
    setSalvando(true);
    try {
      const itens = lista
        .filter((p) => (quantidades[p.id] ?? 0) > 0)
        .map((p) => {
          const item = { product_id: p.id, quantidade: quantidades[p.id] };
          const preco = precoNoCanal(p, canal);
          // Só manda o preço quando ele difere do preço normal do sabor (preço da 99).
          return preco === p.preco_centavos
            ? item
            : { ...item, preco_praticado: centavosParaTexto(preco) };
        });
      const feito = await registrarVendaRapida({
        canal,
        forma,
        itens,
        totalCentavos: total,
        codigoExterno: canal === '99food' ? pedido99 : undefined,
      });
      setResultado(feito);
    } catch (e) {
      setErro(erroDaApi(e, 'Não foi possível registrar a venda. Tente de novo.'));
    } finally {
      setSalvando(false);
    }
  };

  const novaVenda = () => {
    setResultado(null);
    setQuantidades({});
    setPedido99('');
    setErro('');
  };

  if (resultado) return <SucessoVenda resultado={resultado} onNova={novaVenda} />;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Vender</TituloMarca>
        <p className="text-sm text-text-muted">Toque nos sabores, escolha o canal e registre.</p>
      </header>

      <Pilulas rotulo="Canal de venda" opcoes={OPCOES_CANAL} valor={canal} onChange={setCanal} />

      {erroLista && <p role="alert" className="text-sm font-semibold text-danger">{erroLista}</p>}
      {produtos === null && !erroLista && <p role="status" className="text-sm text-text-muted">Carregando sabores…</p>}
      {produtos !== null && lista.length === 0 && (
        <CartaoMarca>
          <p className="text-sm text-text-muted">Nenhum sabor cadastrado ainda. Cadastre seus produtos para vender por aqui.</p>
        </CartaoMarca>
      )}
      {lista.length > 0 && (
        <GradeSabores produtos={lista} quantidades={quantidades} canal={canal} onChange={setQuantidades} />
      )}

      <section aria-labelledby="titulo-pagamento" className="space-y-2">
        <h2 id="titulo-pagamento" className="px-1 text-sm font-bold text-text-main">Forma de pagamento</h2>
        <Pilulas rotulo="Forma de pagamento" opcoes={OPCOES_FORMA} valor={forma} onChange={setForma} />
      </section>

      {canal === '99food' && (
        <CampoPilula
          id="pedido-99"
          rotulo="Nº do pedido na 99 (opcional)"
          icone={<Hash size={20} />}
          placeholder="Nº do pedido na 99 (opcional)"
          value={pedido99}
          maxLength={60}
          onChange={(e) => setPedido99(e.target.value)}
        />
      )}

      <CartaoMarca className="flex items-center justify-between" aria-label="Total da venda">
        <div>
          <p className="text-sm text-text-muted">{unidades} {unidades === 1 ? 'unidade' : 'unidades'}</p>
          <p className="text-xs text-text-muted">Total</p>
        </div>
        <p className="font-marca text-3xl text-titulo" data-testid="total-venda">{formatarReais(total)}</p>
      </CartaoMarca>

      {erro && <p role="alert" className="text-sm font-semibold text-danger">{erro}</p>}

      <BotaoPilula onClick={registrar} disabled={unidades === 0} carregando={salvando} textoCarregando="Registrando…">
        Registrar venda e gerar código
      </BotaoPilula>
    </div>
  );
};

interface SucessoProps {
  resultado: ResultadoVenda;
  onNova: () => void;
}

const SucessoVenda: React.FC<SucessoProps> = ({ resultado, onNova }) => {
  const { pedido, codigo, avisos } = resultado;
  const [copiado, setCopiado] = useState(false);

  const copiar = async () => {
    if (!codigo) return;
    try {
      await navigator.clipboard.writeText(codigo.codigo);
      setCopiado(true);
    } catch {
      setCopiado(false);
    }
  };

  const enviar = () => {
    if (!codigo) return;
    window.open(linkWhatsApp(mensagemDoCodigo(codigo.codigo, codigo.expira_em, linkDoCartao())), '_blank', 'noopener');
  };

  return (
    <div className="space-y-5 text-center">
      <header className="relative space-y-1 pt-2">
        <BrilhoDourado className="absolute left-2 top-0" />
        <BrilhoDourado lado="direita" className="absolute right-2 top-0" />
        <TituloMarca centralizado tamanho="xl">Venda registrada!</TituloMarca>
        <p className="text-sm text-text-muted">
          Pedido nº {pedido.numero} · {formatarReais(pedido.total_centavos)}
        </p>
      </header>

      {avisos.map((aviso) => (
        <p key={aviso} role="alert" className="rounded-card border border-coral bg-coral-claro p-3 text-sm font-semibold text-vinho-escuro">
          {aviso}
        </p>
      ))}

      {codigo ? (
        <CartaoMarca className="space-y-4 py-6" aria-label="Código do cartão fidelidade">
          <p className="inline-flex items-center gap-2 rounded-pilula bg-vinho px-4 py-1.5 text-sm font-bold text-white">
            <Coracao tamanho={16} className="text-white" /> Código de fidelidade
          </p>
          <CaixasCodigo valor={codigo.codigo} modo="leitura" />
          <p className="text-lg font-bold text-titulo">Escreva no dindim ✍️</p>
          <p className="text-sm text-text-muted">Válido até {formatarDiaMes(codigo.expira_em) || '—'}</p>
          <div className="space-y-2">
            <BotaoPilula variante="secundaria" seta={false} icone={copiado ? <Check size={20} /> : <Copy size={20} />} onClick={copiar}>
              {copiado ? 'Copiado!' : 'Copiar'}
            </BotaoPilula>
            <BotaoPilula seta={false} icone={<MessageCircle size={20} />} onClick={enviar}>
              Enviar pelo WhatsApp
            </BotaoPilula>
          </div>
        </CartaoMarca>
      ) : (
        <CartaoMarca className="space-y-1 py-5">
          <p role="alert" className="font-bold text-titulo">Código indisponível</p>
          <p className="text-sm text-text-muted">
            A venda foi registrada, mas o código de fidelidade não pôde ser gerado agora.
          </p>
        </CartaoMarca>
      )}

      <BotaoPilula variante="dourada" icone={<Plus size={20} />} onClick={onNova}>
        Nova venda
      </BotaoPilula>
    </div>
  );
};

export default VendaRapida;
