import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Bluetooth, Check, Copy, Hash, MessageCircle, Plus, Printer, RotateCcw, Unplug, Usb } from 'lucide-react';
import { BotaoPilula, BrilhoDourado, CaixasCodigo, CampoPilula, CartaoMarca, Coracao, TituloMarca } from '../../componentes/marca';
import { AuthContext } from '../../context/AuthContextValue';
import { nomeDaLoja } from '../casca/perfil';
import EtiquetaCodigoTermica from '../fidelidade/impressao/EtiquetaCodigoTermica';
import { acionarImpressaoNavegadorCodigo, imprimirCodigoEscPos } from '../fidelidade/impressao/impressoraTermica';
import { useImpressoraTermica } from '../fidelidade/impressao/useImpressoraTermica';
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
  precoDaVenda,
  precoNoCanal,
  ROTULO_CANAL,
  ROTULO_FORMA,
  somarTotal,
  textoParaCentavos,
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

/** Venda rápida: sabores, preço ajustável por sabor, canal, pagamento e código do dindin. */
const VendaRapida: React.FC = () => {
  const [produtos, setProdutos] = useState<ProdutoVenda[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  const [precos, setPrecos] = useState<Record<number, string>>({});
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
  const escolhidos = useMemo(() => lista.filter((p) => (quantidades[p.id] ?? 0) > 0), [lista, quantidades]);
  const total = somarTotal(lista, quantidades, canal, precos);
  const unidades = contarUnidades(quantidades);

  const mudarCanal = (novoCanal: Canal) => {
    setPrecos((atuais) => {
      const proximos: Record<number, string> = {};
      for (const p of lista) {
        const texto = atuais[p.id];
        if (texto === undefined) continue;
        const valor = textoParaCentavos(texto);
        // Preserva apenas itens editados manualmente; os demais acompanham o novo canal.
        if (valor === null || valor !== precoNoCanal(p, canal)) {
          proximos[p.id] = texto;
        }
      }
      return proximos;
    });
    setCanal(novoCanal);
  };

  const alterarPreco = (produtoId: number, valor: string) => {
    setErro('');
    setPrecos((atuais) => ({ ...atuais, [produtoId]: valor }));
  };

  const restaurarPreco = (produtoId: number) => {
    setErro('');
    setPrecos((atuais) => {
      const proximos = { ...atuais };
      delete proximos[produtoId];
      return proximos;
    });
  };

  const registrar = async () => {
    setErro('');
    const precoInvalido = escolhidos.find((p) => {
      const texto = precos[p.id];
      return texto !== undefined && texto.trim() !== '' && textoParaCentavos(texto) === null;
    });
    if (precoInvalido) {
      setErro(`Preço inválido em ${precoInvalido.nome}: use um valor como 5,00.`);
      return;
    }

    setSalvando(true);
    try {
      const itens = escolhidos.map((p) => {
        const item = { product_id: p.id, quantidade: quantidades[p.id] };
        const preco = precoDaVenda(p, canal, precos[p.id]);
        // Manda preco_praticado sempre que o preço final diferir do preço cadastrado do sabor.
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
    setPrecos({});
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

      <Pilulas rotulo="Canal de venda" opcoes={OPCOES_CANAL} valor={canal} onChange={mudarCanal} />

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

      {escolhidos.length > 0 && (
        <section aria-labelledby="titulo-precos-venda" className="space-y-2.5">
          <h2 id="titulo-precos-venda" className="px-1 text-sm font-bold text-text-main">
            Preço desta venda (opcional ajustar)
          </h2>
          <CartaoMarca como="div" compacto className="space-y-3">
            {escolhidos.map((p) => {
              const padraoCanal = precoNoCanal(p, canal);
              const textoAtual = precos[p.id];
              const editadoCentavos =
                textoAtual !== undefined && textoAtual.trim() !== '' ? textoParaCentavos(textoAtual) : null;
              const invalido = textoAtual !== undefined && textoAtual.trim() !== '' && editadoCentavos === null;
              const alterado = editadoCentavos !== null && editadoCentavos !== padraoCanal;
              const precoFinal = editadoCentavos ?? padraoCanal;

              return (
                <div key={p.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={`venda-preco-${p.id}`} className="text-sm font-bold text-text-main">
                      Preço de {p.nome}{' '}
                      <span className="font-normal text-text-muted">(× {quantidades[p.id]})</span>
                    </label>
                    {alterado && (
                      <div className="flex items-center gap-2">
                        <span className="rounded-pilula bg-dourado px-2.5 py-0.5 text-xs font-bold text-tinta">
                          Preço alterado
                        </span>
                        <button
                          type="button"
                          onClick={() => restaurarPreco(p.id)}
                          aria-label={`Restaurar preço de ${p.nome}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-pilula border border-border-subtle bg-surface px-3 text-xs font-bold text-titulo"
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          Restaurar
                        </button>
                      </div>
                    )}
                  </div>
                  <div
                    className={`campo-pilula flex min-h-12 items-center gap-2 rounded-pilula border-2 bg-surface px-4 focus-within:border-vinho ${
                      invalido ? 'border-danger' : alterado ? 'border-dourado' : 'border-coral-claro'
                    }`}
                  >
                    <span aria-hidden="true" className="text-sm font-bold text-text-muted">R$</span>
                    <input
                      id={`venda-preco-${p.id}`}
                      inputMode="decimal"
                      placeholder={centavosParaTexto(padraoCanal)}
                      value={textoAtual ?? centavosParaTexto(padraoCanal)}
                      onChange={(e) => alterarPreco(p.id, e.target.value)}
                      aria-invalid={invalido || undefined}
                      className="min-h-11 min-w-0 flex-1 bg-transparent text-base font-semibold text-text-main outline-none placeholder:text-text-muted"
                    />
                    <span className="shrink-0 text-sm font-bold text-titulo">
                      {formatarReais(precoFinal * quantidades[p.id])}
                    </span>
                  </div>
                  {invalido && (
                    <p role="alert" className="px-3 text-xs font-semibold text-danger">
                      Informe um valor válido, como 5,00.
                    </p>
                  )}
                </div>
              );
            })}
          </CartaoMarca>
        </section>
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
  const auth = useContext(AuthContext);
  const loja = nomeDaLoja(auth?.user ?? null) ?? 'La Truffa Doces';
  const impressora = useImpressoraTermica();
  const [copiado, setCopiado] = useState(false);
  const [imprimindo, setImprimindo] = useState(false);
  const [avisoImpressao, setAvisoImpressao] = useState('');
  const [erroImpressao, setErroImpressao] = useState('');

  const urlCartao = linkDoCartao();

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
    window.open(linkWhatsApp(mensagemDoCodigo(codigo.codigo, codigo.expira_em, urlCartao)), '_blank', 'noopener');
  };

  const imprimir = async () => {
    if (!codigo) return;
    setErroImpressao('');
    setAvisoImpressao('');
    impressora.limparErro();
    setImprimindo(true);
    try {
      const { modo } = await imprimirCodigoEscPos({
        loja,
        codigo: codigo.codigo,
        expiraEm: codigo.expira_em,
        urlCartao,
      });
      if (modo === 'navegador') {
        acionarImpressaoNavegadorCodigo();
      } else {
        setAvisoImpressao(
          modo === 'bluetooth'
            ? 'Código enviado para a impressora Bluetooth!'
            : 'Código enviado para a impressora USB!'
        );
      }
    } catch (e) {
      setErroImpressao(
        e instanceof Error && e.message
          ? e.message
          : 'Não foi possível imprimir o código. Tente a impressão padrão do navegador.'
      );
    } finally {
      setImprimindo(false);
    }
  };

  const mensagemErroImpressora = erroImpressao || impressora.erro;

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
          <p className="text-lg font-bold text-titulo">Escreva no dindin ✍️</p>
          <p className="text-sm text-text-muted">Válido até {formatarDiaMes(codigo.expira_em) || '—'}</p>
          <div className="space-y-2">
            <BotaoPilula
              variante="secundaria"
              seta={false}
              icone={<Printer size={20} />}
              carregando={imprimindo}
              textoCarregando="Imprimindo…"
              onClick={imprimir}
            >
              Imprimir código
            </BotaoPilula>
            <BotaoPilula variante="secundaria" seta={false} icone={copiado ? <Check size={20} /> : <Copy size={20} />} onClick={copiar}>
              {copiado ? 'Copiado!' : 'Copiar'}
            </BotaoPilula>
            <BotaoPilula seta={false} icone={<MessageCircle size={20} />} onClick={enviar}>
              Enviar pelo WhatsApp
            </BotaoPilula>
          </div>

          <div className="space-y-2 border-t border-border-subtle pt-3">
            {impressora.estado.status === 'conectada' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-subtle bg-background px-3 py-2 text-left">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-text-main">
                  <Printer size={16} aria-hidden="true" className="text-titulo" />
                  Impressora conectada: {impressora.estado.nome}
                </span>
                <button
                  type="button"
                  onClick={impressora.desconectar}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-pilula border border-coral-claro bg-surface px-3 text-xs font-bold text-titulo"
                >
                  <Unplug size={15} aria-hidden="true" />
                  Desconectar
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={impressora.conectando}
                  onClick={() => {
                    setErroImpressao('');
                    setAvisoImpressao('');
                    void impressora.conectarBluetooth();
                  }}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-pilula border border-coral-claro bg-surface px-3 text-xs font-bold text-titulo disabled:opacity-60"
                >
                  <Bluetooth size={16} aria-hidden="true" />
                  {impressora.conectando && impressora.estado.tipo === 'bluetooth' ? 'Conectando…' : 'Conectar Bluetooth'}
                </button>
                <button
                  type="button"
                  disabled={impressora.conectando}
                  onClick={() => {
                    setErroImpressao('');
                    setAvisoImpressao('');
                    void impressora.conectarSerial();
                  }}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-pilula border border-coral-claro bg-surface px-3 text-xs font-bold text-titulo disabled:opacity-60"
                >
                  <Usb size={16} aria-hidden="true" />
                  {impressora.conectando && impressora.estado.tipo === 'serial' ? 'Conectando…' : 'Conectar USB'}
                </button>
              </div>
            )}
            {avisoImpressao && (
              <p role="status" className="text-xs font-semibold text-titulo">
                {avisoImpressao}
              </p>
            )}
            {mensagemErroImpressora && (
              <p role="alert" className="text-xs font-semibold text-danger">
                {mensagemErroImpressora}
              </p>
            )}
          </div>
          <EtiquetaCodigoTermica loja={loja} codigo={codigo.codigo} expiraEm={codigo.expira_em} urlCartao={urlCartao} />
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
