import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gift, Hash, MessageCircle, Minus, PenLine, Plus, TicketPercent, Printer, RotateCcw, Tag } from 'lucide-react';
import { BotaoPilula, BrilhoDourado, CaixasCodigo, CampoPilula, CartaoMarca, Coracao, TituloMarca } from '../../componentes/marca';
import { AuthContext } from '../../context/AuthContextValue';
import { nomeDaLoja } from '../casca/perfil';
import EtiquetaCodigoTermica from '../fidelidade/impressao/EtiquetaCodigoTermica';
import { acionarImpressaoNavegadorCodigo, imprimirCodigoEscPos } from '../fidelidade/impressao/impressoraTermica';
import { useImpressoraTermica } from '../fidelidade/impressao/useImpressoraTermica';
import { lerConfigPainel } from '../fidelidade/api';
import {
  acharOuCriarComprador,
  ErroComprador,
  erroDaApi,
  listarProdutosVenda,
  novaChaveVenda,
  registrarVendaRapida,
  statusHttp,
  type Cliente,
  type ResultadoVenda,
} from './api';
import CompradorVenda from './CompradorVenda';
import {
  centavosParaTexto,
  contarUnidades,
  FORMAS,
  formatarDiaMes,
  formatarReais,
  linhasDoSabor,
  erroDoPrecoDigitado,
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
import UltimasVendas from './UltimasVendas';

const OPCOES_CANAL = (Object.keys(ROTULO_CANAL) as Canal[]).map((valor) => ({ valor, rotulo: ROTULO_CANAL[valor] }));
const OPCOES_FORMA = FORMAS.map((valor) => ({ valor, rotulo: ROTULO_FORMA[valor] }));

/** Venda rápida: sabores, preço ajustável por sabor, canal, pagamento e código do dindin. */
const VendaRapida: React.FC = () => {
  const [produtos, setProdutos] = useState<ProdutoVenda[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [quantidades, setQuantidades] = useState<Quantidades>({});
  const [precos, setPrecos] = useState<Record<number, string>>({});
  /** Quantas unidades do sabor saem pelo preço digitado (sem valor = 1). */
  const [alteradas, setAlteradas] = useState<Record<number, number>>({});
  const [cupom99, setCupom99] = useState('');
  const [canal, setCanal] = useState<Canal>('whatsapp');
  const [forma, setForma] = useState<FormaPagamento>('pix');
  const [pedido99, setPedido99] = useState('');
  const [entregue, setEntregue] = useState(false);
  const [nomeComprador, setNomeComprador] = useState('');
  const [comprador, setComprador] = useState<Cliente | null>(null);
  const [porUnidade, setPorUnidade] = useState(false);
  const [etiquetas, setEtiquetas] = useState('');
  const [precoAberto, setPrecoAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [faltouInsumo, setFaltouInsumo] = useState(false);
  const tentativa = useRef({ conteudo: '', chave: '' });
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
    // Só decide se mostra o campo das etiquetas; se falhar, a venda segue normalmente.
    lerConfigPainel()
      .then((c) => vivo && setPorUnidade(c?.codigo_por === 'unidade'))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  const lista = useMemo(() => produtos ?? [], [produtos]);
  const escolhidos = useMemo(() => lista.filter((p) => (quantidades[p.id] ?? 0) > 0), [lista, quantidades]);
  const total = somarTotal(lista, quantidades, canal, precos, alteradas);
  const descontoDaVenda = Math.max(0, somarTotal(lista, quantidades, canal) - total);
  const unidades = contarUnidades(quantidades);
  const algumAlterado = escolhidos.some((p) => {
    const texto = precos[p.id];
    if (texto === undefined || texto.trim() === '') return false;
    const centavos = textoParaCentavos(texto);
    return centavos !== null && centavos !== precoNoCanal(p, canal);
  });
  const precoVisivel = precoAberto || algumAlterado;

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
    setFaltouInsumo(false);
    for (const p of escolhidos) {
      const mensagem = erroDoPrecoDigitado(precos[p.id], p.nome);
      if (mensagem) {
        setErro(mensagem);
        return;
      }
    }

    const cupomCentavos = canal === '99food' && cupom99.trim() ? textoParaCentavos(cupom99) : 0;
    if (cupomCentavos === null || cupomCentavos > total) {
      setErro('Cupom da 99 inválido: use um valor como 2,00, até o total da venda.');
      return;
    }

    // Aceita os códigos separados por espaço, vírgula ou linha.
    const codigos = porUnidade ? [...new Set(etiquetas.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean))] : [];
    if (codigos.some((c) => c.length !== 4)) {
      setErro('Cada código de etiqueta tem 4 letras ou números. Separe um do outro com espaço.');
      return;
    }
    if (codigos.length > unidades) {
      setErro(`Você digitou ${codigos.length} etiquetas para ${unidades} ${unidades === 1 ? 'unidade' : 'unidades'}.`);
      return;
    }

    setSalvando(true);
    try {
      let quem = comprador;
      if (!quem && nomeComprador.trim()) {
        quem = await acharOuCriarComprador(nomeComprador);
        setComprador(quem);
      }
      // Uma linha por preço: as unidades com preço alterado vão separadas, com preco_praticado.
      const itens = escolhidos.flatMap((p) =>
        linhasDoSabor(p, canal, quantidades[p.id], precos[p.id], alteradas[p.id]).map((l) => ({
          product_id: p.id,
          quantidade: l.quantidade,
          ...(l.alterado ? { preco_praticado: centavosParaTexto(l.preco_centavos) } : {}),
        }))
      );
      const venda = {
        canal,
        forma,
        itens,
        entregue: canal === 'whatsapp' && entregue,
        codigoExterno: canal === '99food' ? pedido99 : undefined,
        cupom99Centavos: cupomCentavos,
        comprador: quem,
        etiquetas: codigos,
      };
      // Tentar de novo a mesma venda (a internet caiu no meio) usa a mesma chave: não registra duas vezes.
      const conteudo = JSON.stringify(venda);
      if (tentativa.current.conteudo !== conteudo) tentativa.current = { conteudo, chave: novaChaveVenda() };
      const feito = await registrarVendaRapida({ ...venda, chave: tentativa.current.chave });
      tentativa.current = { conteudo: '', chave: '' };
      setResultado(feito);
    } catch (e) {
      setFaltouInsumo(statusHttp(e) === 409);
      setErro(e instanceof ErroComprador ? e.message : erroDaApi(e, 'Não foi possível registrar a venda. Tente de novo.'));
    } finally {
      setSalvando(false);
    }
  };

  const novaVenda = () => {
    setResultado(null);
    setQuantidades({});
    setPrecos({});
    setPedido99('');
    setCupom99('');
    setAlteradas({});
    setEntregue(false);
    setNomeComprador('');
    setComprador(null);
    setEtiquetas('');
    setPrecoAberto(false);
    setErro('');
  };

  if (resultado) return <SucessoVenda resultado={resultado} onNova={novaVenda} />;

  return (
    <div className="space-y-5 pb-44 lg:pb-24">
      <header className="space-y-1">
        <TituloMarca>Vender</TituloMarca>
        <p className="text-sm text-text-muted">Toque nos sabores, escolha o canal e registre.</p>
        <Link to="/fidelidade-painel?aba=premio" className="inline-flex min-h-12 items-center gap-1.5 text-sm font-bold text-vinho underline underline-offset-4">
          <Gift size={16} aria-hidden="true" />
          Entregar prêmio de fidelidade
        </Link>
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
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 id="titulo-precos-venda" className="text-sm font-bold text-text-main">
              Preço desta venda
            </h2>
            {algumAlterado && (
              <span className="rounded-pilula bg-dourado px-2.5 py-0.5 text-xs font-bold text-tinta">Preço alterado</span>
            )}
            {!algumAlterado && (
              <button
                type="button"
                aria-expanded={precoVisivel}
                onClick={() => setPrecoAberto((aberto) => !aberto)}
                className="inline-flex min-h-12 items-center rounded-pilula px-3 text-sm font-bold text-vinho underline underline-offset-4"
              >
                {precoVisivel ? 'Fechar preço' : 'Mudar preço'}
              </button>
            )}
          </div>
          {precoVisivel && (
          <CartaoMarca como="div" compacto className="space-y-3">
            {escolhidos.map((p) => {
              const padraoCanal = precoNoCanal(p, canal);
              const textoAtual = precos[p.id];
              const editadoCentavos =
                textoAtual !== undefined && textoAtual.trim() !== '' ? textoParaCentavos(textoAtual) : null;
              const invalido = textoAtual !== undefined && textoAtual.trim() !== '' && editadoCentavos === null;
              const alterado = editadoCentavos !== null && editadoCentavos !== padraoCanal;
              const qtd = quantidades[p.id];
              const linhas = linhasDoSabor(p, canal, qtd, textoAtual, alteradas[p.id]);
              const comPreco = linhas.find((l) => l.alterado)?.quantidade ?? 0;
              const mudarAlteradas = (n: number) => setAlteradas((a) => ({ ...a, [p.id]: Math.min(qtd, Math.max(1, n)) }));
              const abaixoDoCusto =
                alterado && typeof p.custo_unitario_centavos === 'number' && editadoCentavos < p.custo_unitario_centavos;

              return (
                <div key={p.id} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor={`venda-preco-${p.id}`} className="text-sm font-bold text-text-main">
                      Preço de {p.nome}{' '}
                      <span className="font-normal text-text-muted">(× {quantidades[p.id]})</span>
                    </label>
                    {alterado && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => restaurarPreco(p.id)}
                          aria-label={`Restaurar preço de ${p.nome}`}
                          className="inline-flex min-h-12 items-center gap-1 rounded-pilula border border-border-subtle bg-surface px-3 text-xs font-bold text-titulo"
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
                      className="min-h-12 min-w-0 flex-1 bg-transparent text-base font-semibold text-text-main outline-none placeholder:text-text-muted"
                    />
                    <span className="shrink-0 text-sm font-bold text-titulo">
                      {formatarReais(linhas.reduce((s, l) => s + l.quantidade * l.preco_centavos, 0))}
                    </span>
                  </div>
                  {alterado && qtd > 1 && (
                    <div role="group" aria-label={`Unidades de ${p.nome} com o preço novo`} className="flex flex-wrap items-center gap-2 px-1 text-sm text-text-main">
                      <button type="button" aria-label="Uma a menos com o preço novo" disabled={comPreco <= 1} onClick={() => mudarAlteradas(comPreco - 1)}
                        className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-coral-claro bg-surface text-titulo disabled:opacity-40">
                        <Minus size={18} aria-hidden="true" />
                      </button>
                      <span aria-live="polite"><strong>{comPreco}</strong> de {qtd} com este preço</span>
                      <button type="button" aria-label="Uma a mais com o preço novo" disabled={comPreco >= qtd} onClick={() => mudarAlteradas(comPreco + 1)}
                        className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-coral-claro bg-surface text-titulo disabled:opacity-40">
                        <Plus size={18} aria-hidden="true" />
                      </button>
                      {comPreco < qtd && (
                        <button type="button" onClick={() => mudarAlteradas(qtd)} className="min-h-12 px-2 font-bold text-vinho underline underline-offset-4">
                          Todas
                        </button>
                      )}
                      <span className="w-full px-2 text-xs text-text-muted">{linhas.map((l) => `${l.quantidade} × ${formatarReais(l.preco_centavos)}`).join(' + ')}</span>
                    </div>
                  )}
                  {abaixoDoCusto && (
                    <p role="status" className="px-3 text-xs font-semibold text-danger">
                      Abaixo do custo de {formatarReais(p.custo_unitario_centavos ?? 0)} por unidade. Dá para vender assim mesmo.
                    </p>
                  )}
                  {invalido && (
                    <p role="alert" className="px-3 text-xs font-semibold text-danger">
                      Informe um valor válido, como 5,00.
                    </p>
                  )}
                </div>
              );
            })}
          </CartaoMarca>
          )}
        </section>
      )}

      <section aria-labelledby="titulo-pagamento" className="space-y-2">
        <h2 id="titulo-pagamento" className="px-1 text-sm font-bold text-text-main">Forma de pagamento</h2>
        <Pilulas rotulo="Forma de pagamento" opcoes={OPCOES_FORMA} valor={forma} onChange={setForma} />
      </section>

      {canal === 'whatsapp' && (
        <label className="flex min-h-12 items-center gap-3 px-1 text-sm font-bold text-text-main">
          <input type="checkbox" checked={entregue} onChange={(e) => setEntregue(e.target.checked)} className="h-5 w-5 accent-vinho" />
          <span>
            Levei até o cliente <span className="font-normal text-text-muted">(desconta o custo da entrega no lucro)</span>
          </span>
        </label>
      )}

      {canal === '99food' && (
        <>
        <CampoPilula
          id="pedido-99"
          rotulo="Nº do pedido na 99 (opcional)"
          icone={<Hash size={20} />}
          placeholder="Nº do pedido na 99 (opcional)"
          value={pedido99}
          maxLength={60}
          onChange={(e) => setPedido99(e.target.value)}
        />
        <CampoPilula
          id="cupom-99"
          rotulo="Cupom que você bancou (R$)"
          rotuloVisivel
          icone={<TicketPercent size={20} />}
          inputMode="decimal"
          placeholder="0,00"
          value={cupom99}
          ajuda="Está no pedido da 99. Em branco = sem cupom seu."
          onChange={(e) => { setErro(''); setCupom99(e.target.value); }}
        />
        </>
      )}

      <section aria-labelledby="titulo-comprador" className="space-y-2">
        <h2 id="titulo-comprador" className="px-1 text-sm font-bold text-text-main">Quem está comprando</h2>
        <CompradorVenda nome={nomeComprador} escolhido={comprador} aoMudar={(nome, c) => { setErro(''); setNomeComprador(nome); setComprador(c); }} />
        {porUnidade && (
          <>
            <CampoPilula id="venda-etiquetas" rotulo="Códigos das etiquetas (opcional)" icone={<Tag size={20} />} placeholder="Códigos das etiquetas (opcional)" autoCapitalize="characters" autoComplete="off" value={etiquetas} onChange={(e) => { setErro(''); setEtiquetas(e.target.value); }} />
            <p className="px-3 text-xs text-text-muted">Separe com espaço, ex.: K7M2 P4QX. Assim você sabe qual lote a pessoa levou, mesmo que ela não cadastre.</p>
          </>
        )}
      </section>

      {erro && (
        <div role="alert" className="space-y-1 text-sm font-semibold text-danger">
          <p>{erro}</p>
          {faltouInsumo && (
            <p className="text-text-main">
              A venda não foi registrada. Se já está pronto, lance em{' '}
              <Link to="/freezer" className="font-bold text-vinho underline underline-offset-4">Freezer</Link>, ou{' '}
              <Link to="/despensa" className="font-bold text-vinho underline underline-offset-4">acerte a Despensa</Link>.
            </p>
          )}
        </div>
      )}

      {unidades === 0 && <UltimasVendas />}

      {unidades > 0 && (
        <div
          role="region"
          aria-label="Resumo da venda"
          data-barra-fixa
          className="fixed inset-x-0 bottom-[5.5rem] z-30 border-t-2 border-dourado bg-creme px-4 py-2 shadow-[0_-6px_18px_-8px_rgb(0_0_0/0.3)] lg:bottom-0 lg:left-64"
        >
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <p className="min-w-0 flex-1 text-sm font-bold text-text-main">
              <span>{unidades} un</span> · <span className="font-marca text-xl text-titulo" data-testid="total-venda">{formatarReais(total)}</span>
              {descontoDaVenda > 0 && <span className="block text-xs font-semibold text-text-muted" data-testid="desconto-venda">desconto de {formatarReais(descontoDaVenda)}</span>}
            </p>
            <BotaoPilula larguraTotal={false} seta={false} onClick={registrar} carregando={salvando} textoCarregando="Registrando…">
              Registrar
            </BotaoPilula>
          </div>
        </div>
      )}
    </div>
  );
};

interface SucessoProps {
  resultado: ResultadoVenda;
  onNova: () => void;
}

const SucessoVenda: React.FC<SucessoProps> = ({ resultado, onNova }) => {
  const { pedido, codigo, codigoNaEtiqueta, compradorNome, avisos } = resultado;
  const auth = useContext(AuthContext);
  const loja = nomeDaLoja(auth?.user ?? null) ?? 'La Truffa Doces';
  const impressora = useImpressoraTermica();
  const [imprimindo, setImprimindo] = useState(false);
  const [avisoImpressao, setAvisoImpressao] = useState('');
  const [erroImpressao, setErroImpressao] = useState('');
  const [semImpressora, setSemImpressora] = useState(false);

  const urlCartao = linkDoCartao();
  const conectada = impressora.estado.status === 'conectada';

  const enviar = () => {
    if (!codigo) return;
    window.open(linkWhatsApp(mensagemDoCodigo(codigo.codigo, codigo.expira_em, urlCartao)), '_blank', 'noopener');
  };

  const imprimir = async () => {
    if (!codigo) return;
    setErroImpressao('');
    setAvisoImpressao('');
    setSemImpressora(false);
    if (!conectada) {
      setSemImpressora(true);
      return;
    }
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
          : 'Não foi possível imprimir o código. Confira a impressora em Ferramentas.'
      );
    } finally {
      setImprimindo(false);
    }
  };

  return (
    <div className="space-y-5 text-center">
      <header className="relative space-y-1 pt-2">
        <BrilhoDourado className="absolute left-2 top-0" />
        <BrilhoDourado lado="direita" className="absolute right-2 top-0" />
        <TituloMarca centralizado tamanho="xl">Venda registrada!</TituloMarca>
        <p className="text-sm text-text-muted">
          Pedido nº {pedido.numero} · {formatarReais(pedido.total_centavos)}
          {compradorNome && <> · {compradorNome}</>}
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
          <p className="inline-flex items-center justify-center gap-2 text-lg font-bold text-titulo">
            <PenLine size={20} aria-hidden="true" /> Escreva no dindin
          </p>
          <p className="text-sm text-text-muted">Válido até {formatarDiaMes(codigo.expira_em) || '—'}</p>
          <div className="space-y-2">
            <BotaoPilula seta={false} icone={<MessageCircle size={20} />} onClick={enviar}>
              Enviar no WhatsApp
            </BotaoPilula>
            <BotaoPilula
              variante="secundaria"
              seta={false}
              icone={<Printer size={20} />}
              carregando={imprimindo}
              textoCarregando="Imprimindo…"
              onClick={imprimir}
            >
              Imprimir
            </BotaoPilula>
          </div>
          {semImpressora && (
            <p role="alert" className="text-sm font-semibold text-vinho-escuro">
              Nenhuma impressora conectada.{' '}
              <Link to="/ferramentas" className="underline underline-offset-4">Conectar em Ferramentas</Link>
            </p>
          )}
          {avisoImpressao && (
            <p role="status" className="text-sm font-semibold text-titulo">
              {avisoImpressao}
            </p>
          )}
          {erroImpressao && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {erroImpressao}
            </p>
          )}
          <EtiquetaCodigoTermica loja={loja} codigo={codigo.codigo} expiraEm={codigo.expira_em} urlCartao={urlCartao} />
        </CartaoMarca>
      ) : codigoNaEtiqueta ? (
        <CartaoMarca className="space-y-1 py-5">
          <p className="font-bold text-titulo">O código já está em cada etiqueta</p>
          <p className="text-sm text-text-muted">O cliente aponta a câmera para o QR do dindin e ganha o selo.</p>
        </CartaoMarca>
      ) : (
        <CartaoMarca className="space-y-1 py-5">
          <p role="alert" className="font-bold text-titulo">Código indisponível</p>
          <p className="text-sm text-text-muted">
            A venda foi registrada, mas o código de fidelidade não pôde ser gerado agora.
          </p>
        </CartaoMarca>
      )}

      <BotaoPilula variante="secundaria" seta={false} icone={<Plus size={20} />} onClick={onNova}>
        Nova venda
      </BotaoPilula>
    </div>
  );
};

export default VendaRapida;
