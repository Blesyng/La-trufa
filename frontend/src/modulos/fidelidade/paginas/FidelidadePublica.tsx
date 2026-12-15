import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  Award,
  CircleCheck,
  Clock,
  IceCreamCone,
  Info,
  MessageCircle,
  Minus,
  Plus,
  Receipt,
  ScanBarcode,
  ShoppingBag,
  Sparkles,
  Store,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import {
  BotaoPilula,
  BrilhoDourado,
  CaixasCodigo,
  CaldaChocolate,
  CampoPilula,
  CartaoMarca,
  Coracao,
  IntroLogo,
  LogoMarca,
  OndaRodape,
  SeloFidelidade,
  TituloMarca,
} from '../../../componentes/marca';
import AvisoResultado from '../componentes/AvisoResultado';
import BotoesContato from '../componentes/BotoesContato';
import CaixaAvaliacao from '../componentes/CaixaAvaliacao';
import AvisoInstalar from '../componentes/AvisoInstalar';
import { useManifestoDaLoja } from '../componentes/useManifestoDaLoja';
import { mensagemDeErro } from '../../../utils/apiError';
import {
  cadastrarCliente,
  lerCardapioPublico,
  lerCartao,
  lerConfigPublica,
  lerPedidosCliente,
  resgatarPremio,
  validarCodigo,
  type CardapioPublico,
  type Cartao,
  type ConfigPublica,
  type ContatoLoja,
  type PedidoCliente,
  type ProdutoCardapio,
  type ResgateAberto,
} from '../api';
import {
  dataHora,
  dinheiro,
  linkInstagram,
  linkWhatsapp,
  mascararWhatsapp,
  mensagemPedidoWhatsapp,
  nomeCanal,
  nomeStatusPedido,
  urlFotoSegura,
  whatsappValido,
} from '../formatacao';
import CodigoGrande from '../componentes/CodigoGrande';
import Presente from '../componentes/Presente';

const CHAVE_TOKEN = 'latruffa_fidelidade_token';

type AbaPortal = 'fidelidade' | 'cardapio' | 'compras';

const ABAS_PORTAL: { id: AbaPortal; rotulo: string }[] = [
  { id: 'fidelidade', rotulo: 'Fidelidade' },
  { id: 'cardapio', rotulo: 'Cardápio' },
  { id: 'compras', rotulo: 'Minhas compras' },
];

function lerTokenSalvo(): string | null {
  try {
    return localStorage.getItem(CHAVE_TOKEN);
  } catch {
    return null;
  }
}

function salvarToken(token: string | null) {
  try {
    if (token) localStorage.setItem(CHAVE_TOKEN, token);
    else localStorage.removeItem(CHAVE_TOKEN);
  } catch {
    /* armazenamento bloqueado: segue sem guardar */
  }
}

/** Token vindo do link de acesso (?acesso=...) que a loja manda para quem trocou de aparelho. */
function tokenDoLink(): string | null {
  const params = new URLSearchParams(window.location.search);
  const acesso = params.get('acesso');
  if (acesso) {
    params.delete('acesso');
    const resto = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${resto ? `?${resto}` : ''}`);
  }
  return acesso;
}

function agruparPorCategoria(produtos: ProdutoCardapio[]): { categoria: string; itens: ProdutoCardapio[] }[] {
  const grupos = new Map<string, ProdutoCardapio[]>();
  for (const produto of produtos) {
    const categoria = produto.categoria || 'Outros';
    const lista = grupos.get(categoria);
    if (lista) lista.push(produto);
    else grupos.set(categoria, [produto]);
  }
  return Array.from(grupos.entries()).map(([categoria, itens]) => ({ categoria, itens }));
}

function Moldura({ children }: { children: ReactNode }) {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-background text-text-main">
      <IntroLogo />
      <CaldaChocolate altura={56} className="absolute inset-x-0 top-0" />
      <div className="relative mx-auto flex w-full max-w-md min-w-0 flex-col items-center px-4 pt-8 pb-5 sm:px-6">{children}</div>
      <OndaRodape altura={40} className="absolute inset-x-0 bottom-0" />
    </main>
  );
}

function Destaque({ children }: { children: ReactNode }) {
  return <span className="rounded-pilula bg-coral-claro px-2 py-0.5 font-extrabold text-vinho-escuro">{children}</span>;
}

type Estado =
  | { fase: 'carregando' }
  | { fase: 'cadastro'; config: ConfigPublica | null; nomeLoja: string }
  | { fase: 'cartao'; cartao: Cartao; token: string }
  | { fase: 'erro-loja'; mensagem: string };

type EstadoCardapio =
  | { fase: 'inicial' }
  | { fase: 'carregando' }
  | { fase: 'pronto'; dados: CardapioPublico }
  | { fase: 'erro'; mensagem: string };

type EstadoPedidos =
  | { fase: 'inicial' }
  | { fase: 'carregando' }
  | { fase: 'pronto'; pedidos: PedidoCliente[] }
  | { fase: 'erro'; mensagem: string };

/** Decide a tela inicial: cartão (token do aparelho ou do link de acesso) ou cadastro. */
async function descobrirEstado(loja: string | undefined): Promise<Estado> {
  const doLink = tokenDoLink();
  if (doLink) salvarToken(doLink);
  const token = lerTokenSalvo();
  if (token) {
    try {
      return { fase: 'cartao', cartao: await lerCartao(token), token };
    } catch (erro) {
      const status = (erro as { response?: { status?: number } }).response?.status;
      if (status !== 401) {
        return { fase: 'erro-loja', mensagem: mensagemDeErro(erro, 'Não foi possível abrir seu cartão agora. Tente de novo em instantes.') };
      }
      salvarToken(null);
    }
  }
  try {
    const resposta = await lerConfigPublica(loja);
    return { fase: 'cadastro', config: resposta.config, nomeLoja: resposta.loja?.nome || 'La Truffa Doces' };
  } catch (erro) {
    return { fase: 'erro-loja', mensagem: mensagemDeErro(erro, 'Não foi possível abrir o cartão agora. Tente de novo em instantes.') };
  }
}

export default function FidelidadePublica() {
  const [estado, setEstado] = useState<Estado>({ fase: 'carregando' });
  const [aba, setAba] = useState<AbaPortal>('fidelidade');
  const [cardapioEstado, setCardapioEstado] = useState<EstadoCardapio>({ fase: 'inicial' });
  const [pedidosEstado, setPedidosEstado] = useState<EstadoPedidos>({ fase: 'inicial' });
  const [quantidades, setQuantidades] = useState<Record<number, number>>({});
  const [loja] = useState<string | undefined>(() => new URLSearchParams(window.location.search).get('l') ?? undefined);
  useManifestoDaLoja(loja);

  const iniciar = useCallback(() => {
    setEstado({ fase: 'carregando' });
    setPedidosEstado({ fase: 'inicial' });
    void descobrirEstado(loja).then(setEstado);
  }, [loja]);

  useEffect(() => {
    document.title = 'Cartão Fidelidade · La Truffa Doces';
    let vivo = true;
    void descobrirEstado(loja).then((e) => {
      if (vivo) setEstado(e);
    });
    return () => {
      vivo = false;
    };
  }, [loja]);

  const carregarCardapio = useCallback(() => {
    setCardapioEstado({ fase: 'carregando' });
    void lerCardapioPublico(loja).then(
      (dados) => setCardapioEstado({ fase: 'pronto', dados }),
      (erro) => setCardapioEstado({ fase: 'erro', mensagem: mensagemDeErro(erro, 'Não foi possível carregar o cardápio agora.') })
    );
  }, [loja]);

  const carregarPedidos = useCallback(
    (tokenAtivo: string) => {
      setPedidosEstado({ fase: 'carregando' });
      void lerPedidosCliente(tokenAtivo).then(
        (pedidos) => setPedidosEstado({ fase: 'pronto', pedidos }),
        (erro) => {
          const status = (erro as { response?: { status?: number } }).response?.status;
          if (status === 401) {
            salvarToken(null);
            iniciar();
            return;
          }
          setPedidosEstado({ fase: 'erro', mensagem: mensagemDeErro(erro, 'Não foi possível carregar suas compras agora.') });
        }
      );
    },
    [iniciar]
  );

  const selecionarAba = useCallback(
    (novaAba: AbaPortal) => {
      setAba(novaAba);
      if (novaAba === 'cardapio' && cardapioEstado.fase === 'inicial') {
        carregarCardapio();
      }
      if (novaAba === 'compras' && estado.fase === 'cartao' && pedidosEstado.fase === 'inicial') {
        carregarPedidos(estado.token);
      }
    },
    [cardapioEstado.fase, carregarCardapio, carregarPedidos, estado, pedidosEstado.fase]
  );

  const aoTeclarAba = (e: KeyboardEvent, indice: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const prox = ABAS_PORTAL[(indice + (e.key === 'ArrowRight' ? 1 : ABAS_PORTAL.length - 1)) % ABAS_PORTAL.length];
    selecionarAba(prox.id);
    document.getElementById(`portal-aba-${prox.id}`)?.focus();
  };

  const alterarQuantidade = useCallback((produtoId: number, delta: number) => {
    setQuantidades((atual) => {
      const proximo = Math.max(0, (atual[produtoId] ?? 0) + delta);
      if (proximo === 0) {
        const copia = { ...atual };
        delete copia[produtoId];
        return copia;
      }
      return { ...atual, [produtoId]: proximo };
    });
  }, []);

  if (estado.fase === 'carregando') {
    return (
      <Moldura>
        <LogoMarca variante="auto" largura={92} alvoIntro />
        <p role="status" className="mt-8 text-text-muted">Abrindo seu cartão...</p>
      </Moldura>
    );
  }

  if (estado.fase === 'erro-loja') {
    return (
      <Moldura>
        <LogoMarca variante="auto" largura={92} alvoIntro />
        <p role="alert" className="mt-8 text-center font-semibold">{estado.mensagem}</p>
        <div className="mt-6 w-full"><BotaoPilula onClick={iniciar}>Tentar de novo</BotaoPilula></div>
      </Moldura>
    );
  }

  const configAtual: ConfigPublica | null = estado.fase === 'cartao' ? estado.cartao.config : estado.config;
  const configCardapio = cardapioEstado.fase === 'pronto' ? cardapioEstado.dados.config : null;
  const contato: ContatoLoja = {
    whatsapp_loja: configCardapio?.whatsapp_loja ?? configAtual?.whatsapp_loja ?? null,
    instagram_loja: configCardapio?.instagram_loja ?? configAtual?.instagram_loja ?? null,
    avaliacao_google_url: configCardapio?.avaliacao_google_url ?? configAtual?.avaliacao_google_url ?? null,
    horario_funcionamento: configCardapio?.horario_funcionamento ?? configAtual?.horario_funcionamento ?? null,
    mensagem_cliente: configCardapio?.mensagem_cliente ?? configAtual?.mensagem_cliente ?? null,
  };
  const nomeLoja =
    (cardapioEstado.fase === 'pronto' && cardapioEstado.dados.loja) ||
    (estado.fase === 'cadastro' && estado.nomeLoja) ||
    'La Truffa Doces';

  const mostrandoPremio = estado.fase === 'cartao' && aba === 'fidelidade' && (estado.cartao.cliente.premio_disponivel || estado.cartao.resgate_aberto !== null);

  return (
    <Moldura>
      <LogoMarca variante="auto" largura={mostrandoPremio ? 96 : 92} alvoIntro />

      {contato.mensagem_cliente && (
        <p className="mt-2 w-full rounded-2xl border border-border-subtle bg-surface px-3 py-1.5 text-center text-xs font-semibold leading-tight text-text-main shadow-marca">
          <Sparkles aria-hidden="true" size={14} className="mr-1.5 inline text-dourado" />
          {contato.mensagem_cliente}
        </p>
      )}

      <nav aria-label="Navegação do portal do cliente" className="mt-2 w-full">
        <div role="tablist" className="grid grid-cols-3 gap-1.5 rounded-card border border-border-subtle bg-surface p-1.5 shadow-marca">
          {ABAS_PORTAL.map((item, i) => {
            const ativa = aba === item.id;
            return (
              <button
                key={item.id}
                id={`portal-aba-${item.id}`}
                role="tab"
                type="button"
                aria-selected={ativa}
                aria-controls={`portal-painel-${item.id}`}
                tabIndex={ativa ? 0 : -1}
                onClick={() => selecionarAba(item.id)}
                onKeyDown={(e) => aoTeclarAba(e, i)}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1.5 text-center text-xs font-bold leading-tight whitespace-nowrap transition ${
                  ativa ? 'bg-vinho text-white shadow-marca' : 'text-titulo hover:bg-coral-claro/30'
                }`}
              >
                {item.id === 'fidelidade' && <Award aria-hidden="true" size={16} />}
                {item.id === 'cardapio' && <UtensilsCrossed aria-hidden="true" size={16} />}
                {item.id === 'compras' && <ShoppingBag aria-hidden="true" size={16} />}
                <span>{item.rotulo}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <div
        role="tabpanel"
        id={`portal-painel-${aba}`}
        aria-labelledby={`portal-aba-${aba}`}
        className="mt-3 flex w-full flex-col items-center"
      >
        {aba === 'fidelidade' && (
          estado.fase === 'cadastro' ? (
            <ConteudoCadastro
              loja={loja}
              pausado={estado.config?.ativo === false}
              aoCadastrar={(token, cartao) => {
                salvarToken(token);
                setPedidosEstado({ fase: 'inicial' });
                setEstado({ fase: 'cartao', cartao, token });
              }}
            />
          ) : (
            <ConteudoCartao
              avaliacao={{ url: contato.avaliacao_google_url, nomeLoja, slug: loja ?? 'padrao' }}
              cartao={estado.cartao}
              token={estado.token}
              aoAtualizar={(cartao) => {
                setPedidosEstado({ fase: 'inicial' });
                setEstado({ fase: 'cartao', cartao, token: estado.token });
              }}
              aoExpirarSessao={() => {
                salvarToken(null);
                iniciar();
              }}
            />
          )
        )}

        {aba === 'cardapio' && (
          <AbaCardapio
            estado={cardapioEstado}
            nomeLoja={nomeLoja}
            whatsappLoja={contato.whatsapp_loja}
            quantidades={quantidades}
            aoAlterarQuantidade={alterarQuantidade}
            aoLimpar={() => setQuantidades({})}
            aoTentarNovamente={carregarCardapio}
          />
        )}

        {aba === 'compras' && (
          <AbaComprasELoja
            token={estado.fase === 'cartao' ? estado.token : null}
            pedidosEstado={pedidosEstado}
            contato={contato}
            nomeLoja={nomeLoja}
            aoRecarregarPedidos={() => {
              if (estado.fase === 'cartao') carregarPedidos(estado.token);
            }}
            aoIrParaFidelidade={() => selecionarAba('fidelidade')}
          />
        )}
      </div>

      {aba !== 'compras' && <BotoesContato contato={contato} nomeLoja={nomeLoja} className="mt-3" />}
      <AvisoInstalar />
    </Moldura>
  );
}

// ---------------------------------------------------------------------------
// Aba 1 — Tela 1: cadastro
// ---------------------------------------------------------------------------

function ConteudoCadastro({
  loja,
  pausado,
  aoCadastrar,
}: {
  loja?: string;
  pausado: boolean;
  aoCadastrar: (token: string, cartao: Cartao) => void;
}) {
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    if (nome.trim().length < 2) return setErro('Informe seu nome.');
    if (whatsapp.replace(/\D/g, '').length < 10) return setErro('Informe seu WhatsApp com DDD.');
    setEnviando(true);
    try {
      const r = await cadastrarCliente({ nome: nome.trim(), whatsapp, loja });
      aoCadastrar(r.token, { cliente: r.cliente, config: r.config, resgate_aberto: r.resgate_aberto });
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível cadastrar agora. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="w-full">
      <div className="relative mt-2 w-full">
        <Coracao tamanho={28} className="text-titulo absolute -top-6 right-1 -rotate-12" />
        <TituloMarca como="h1" tamanho="lg" className="pr-8">
          Bem-vindo(a) ao Cartão Fidelidade! <Coracao tamanho={20} className="text-titulo" />
        </TituloMarca>
        <p className="mt-3 max-w-[19rem] text-sm leading-snug text-text-main">
          Cadastre-se para começar a acumular suas compras e ganhar sabores incríveis!
        </p>
      </div>
      <form onSubmit={enviar} noValidate className="mt-6 w-full space-y-3">
        <CampoPilula
          id="fid-nome"
          rotulo="Seu nome"
          placeholder="Seu nome"
          autoComplete="name"
          icone={<User size={20} />}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          maxLength={120}
        />
        <CampoPilula
          id="fid-whatsapp"
          rotulo="Seu WhatsApp"
          placeholder="Seu WhatsApp"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          icone={<MessageCircle size={20} />}
          value={whatsapp}
          onChange={(e) => setWhatsapp(mascararWhatsapp(e.target.value))}
        />
        {pausado && <p role="alert" className="px-4 text-sm font-semibold">O Cartão Fidelidade está pausado no momento.</p>}
        {erro && <p role="alert" className="px-4 text-sm font-semibold text-danger">{erro}</p>}
        <div className="pt-3">
          <BotaoPilula type="submit" carregando={enviando} textoCarregando="Cadastrando..." disabled={pausado}>
            Cadastrar e continuar
          </BotaoPilula>
        </div>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba 1 — Telas 2 e 3: cartão e prêmio
// ---------------------------------------------------------------------------

const TEMPO_AVISO_MS = 6000;

interface SeloGanho {
  selos: number;
  total: number;
  completou: boolean;
}

/** Título e texto do aviso de erro conforme o caso que o backend devolveu (a mensagem já é específica). */
function descreverErroCodigo(err: unknown, padrao: string) {
  return semRepetirTitulo(descreverErroCodigoBruto(err, padrao));
}

function descreverErroCodigoBruto(err: unknown, padrao: string): { titulo: string; mensagem: string } {
  const status = (err as { response?: { status?: number } }).response?.status;
  const mensagem = mensagemDeErro(err, padrao);
  if (status === 429) return { titulo: 'Muitas tentativas', mensagem };
  if (/já foi usado/.test(mensagem)) return { titulo: 'Código já usado', mensagem };
  if (/expirou/.test(mensagem)) return { titulo: 'Código expirado', mensagem };
  if (/compra foi cancelada/.test(mensagem)) return { titulo: 'Compra cancelada', mensagem };
  if (/cancelado/.test(mensagem)) return { titulo: 'Código cancelado', mensagem };
  if (/não encontrado/.test(mensagem)) return { titulo: 'Código não encontrado', mensagem };
  if (/4 letras|4 caracteres/.test(mensagem)) return { titulo: 'Código incompleto', mensagem };
  if (!status) return { titulo: 'Sem conexão', mensagem: 'Não conseguimos falar com a loja agora. Confira sua internet e tente de novo.' };
  return { titulo: 'Não foi possível validar', mensagem };
}

/** Tira do texto a primeira frase quando ela é igual ao título do aviso (ex.: "Código não encontrado."). */
function semRepetirTitulo({ titulo, mensagem }: { titulo: string; mensagem: string }) {
  const resto = mensagem.replace(new RegExp(`^${titulo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[.!]\\s*`, 'i'), '');
  return { titulo, mensagem: resto || mensagem };
}

function textoProgresso(selos: number, total: number): string {
  const faltam = Math.max(0, total - selos);
  if (faltam === 0) return `Você tem ${selos} de ${total} selos. Cartão completo!`;
  return `Você tem ${selos} de ${total} selos. ${faltam === 1 ? 'Falta 1 compra' : `Faltam ${faltam} compras`} para o prêmio.`;
}

function AvisoSeloGanho({ selo }: { selo: SeloGanho }) {
  return (
    <AvisoResultado
      tipo="sucesso"
      festa={selo.completou}
      titulo={selo.completou ? 'Código validado! Cartão completo!' : 'Código validado! +1 selo no seu cartão'}
    >
      {selo.completou ? 'Parabéns! Seu prêmio está logo abaixo: toque em "Resgatar prêmio".' : textoProgresso(selo.selos, selo.total)}
    </AvisoResultado>
  );
}

function ConteudoCartao({
  avaliacao,
  cartao,
  token,
  aoAtualizar,
  aoExpirarSessao,
}: {
  avaliacao: { url: string | null | undefined; nomeLoja: string; slug: string };
  cartao: Cartao;
  token: string;
  aoAtualizar: (c: Cartao) => void;
  aoExpirarSessao: () => void;
}) {
  const [resgate, setResgate] = useState<ResgateAberto | null>(cartao.resgate_aberto);
  const [seloGanho, setSeloGanho] = useState<SeloGanho | null>(null);
  // A caixa de avaliação entra depois de um uso com sucesso e, ao contrário do aviso, não some sozinha.
  const [usou, setUsou] = useState(false);
  const convite = usou ? <CaixaAvaliacao {...avaliacao} /> : null;

  // O aviso de "+1 selo" vive aqui (e não na tela de progresso) para sobreviver à troca para a tela do prêmio.
  useEffect(() => {
    if (!seloGanho) return undefined;
    const t = window.setTimeout(() => setSeloGanho(null), TEMPO_AVISO_MS);
    return () => window.clearTimeout(t);
  }, [seloGanho]);

  if (cartao.cliente.premio_disponivel || resgate) {
    return (
      <ConteudoPremio
        cartao={cartao}
        token={token}
        resgate={resgate}
        seloGanho={seloGanho}
        convite={convite}
        aoResgatar={(r, novo) => {
          setUsou(true);
          setResgate(r);
          aoAtualizar(novo);
        }}
        aoVoltar={() => setResgate(null)}
        aoExpirarSessao={aoExpirarSessao}
      />
    );
  }
  return (
    <ConteudoProgresso
      cartao={cartao}
      token={token}
      seloGanho={seloGanho}
      convite={convite}
      aoValidar={(s) => {
        if (s) setUsou(true);
        setSeloGanho(s);
      }}
      aoAtualizar={aoAtualizar}
      aoExpirarSessao={aoExpirarSessao}
    />
  );
}

/** Código que veio do QR da etiqueta (?codigo=...): já entra preenchido; a pessoa só confirma. */
function codigoDoQr(): string {
  const valor = (new URLSearchParams(window.location.search).get('codigo') ?? '').toUpperCase();
  return /^[A-Z0-9]{4}$/.test(valor) ? valor : '';
}

/** Depois de usado, o código sai do endereço para não reaparecer ao recarregar. */
function esquecerCodigoDoQr() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('codigo')) return;
  params.delete('codigo');
  const resto = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${resto ? `?${resto}` : ''}`);
}

function ConteudoProgresso({
  cartao,
  token,
  seloGanho,
  convite,
  aoValidar,
  aoAtualizar,
  aoExpirarSessao,
}: {
  cartao: Cartao;
  token: string;
  seloGanho: SeloGanho | null;
  convite: ReactNode;
  aoValidar: (s: SeloGanho | null) => void;
  aoAtualizar: (c: Cartao) => void;
  aoExpirarSessao: () => void;
}) {
  const [codigo, setCodigo] = useState(codigoDoQr);
  const [erro, setErro] = useState<{ titulo: string; mensagem: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const { selos_atuais, faltam } = cartao.cliente;
  const total = cartao.config.selos_necessarios;

  const validar = async (valor: string) => {
    if (enviando) return;
    setErro(null);
    aoValidar(null);
    if (valor.length !== 4) {
      return setErro({ titulo: 'Código incompleto', mensagem: 'Digite os 4 caracteres do código anotado na sua compra.' });
    }
    setEnviando(true);
    try {
      const novo = await validarCodigo(token, valor);
      setCodigo('');
      esquecerCodigoDoQr();
      aoValidar({ selos: novo.cliente.selos_atuais, total: novo.config.selos_necessarios, completou: novo.cliente.premio_disponivel });
      aoAtualizar(novo);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 401) return aoExpirarSessao();
      setErro(descreverErroCodigo(err, 'Não foi possível validar agora. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="flex w-full flex-col items-center">
      <div className="mt-1 flex items-center justify-center gap-3">
        <ScanBarcode aria-hidden="true" size={32} strokeWidth={1.6} className="shrink-0 text-titulo" />
        <TituloMarca como="h1" tamanho="md">
          Digite o código
          <br />
          da sua compra
        </TituloMarca>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void validar(codigo);
        }}
        className="mt-3 w-full space-y-2"
      >
        <CaixasCodigo
          valor={codigo}
          modo="entrada"
          onChange={(v) => {
            setCodigo(v);
            setErro(null);
            aoValidar(null);
          }}
          desabilitado={enviando}
          focoAutomatico={false}
        />
        {erro && <AvisoResultado tipo="erro" titulo={erro.titulo}>{erro.mensagem}</AvisoResultado>}
        {seloGanho && <AvisoSeloGanho selo={seloGanho} />}
        {convite}
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Validando...">
          Validar compra
        </BotaoPilula>
      </form>

      <section aria-label="Seu progresso" className="mt-3 flex w-full flex-col items-center">
        <h2 className="rounded-pilula bg-vinho px-5 py-0.5 text-xs font-bold text-white shadow-marca">Seu progresso</h2>
        <ol className="mt-2 grid grid-cols-5 gap-x-3 gap-y-1.5" aria-label={`${selos_atuais} de ${total} selos`}>
          {Array.from({ length: total }, (_, i) => (
            <li key={i}>
              <SeloFidelidade estado={i < selos_atuais ? 'cheio' : i === total - 1 ? 'numero' : 'vazio'} numero={total} tamanho={40} />
            </li>
          ))}
        </ol>
        <p className="mt-2 text-center text-sm font-semibold leading-snug">
          {faltam === 1 ? 'Falta 1 compra' : `Faltam ${faltam} compras`} para
          <br />
          ganhar seu <Destaque>dindin GRÁTIS!</Destaque>
        </p>
      </section>
    </div>
  );
}

function ConteudoPremio({
  cartao,
  token,
  resgate,
  seloGanho,
  convite,
  aoResgatar,
  aoVoltar,
  aoExpirarSessao,
}: {
  cartao: Cartao;
  token: string;
  resgate: ResgateAberto | null;
  seloGanho: SeloGanho | null;
  convite: ReactNode;
  aoResgatar: (r: ResgateAberto, c: Cartao) => void;
  aoVoltar: () => void;
  aoExpirarSessao: () => void;
}) {
  const [erro, setErro] = useState<{ titulo: string; mensagem: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const total = cartao.config.selos_necessarios;

  const resgatar = async () => {
    setErro(null);
    setEnviando(true);
    try {
      const r = await resgatarPremio(token);
      aoResgatar(r.resgate, r);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 401) return aoExpirarSessao();
      const mensagem = mensagemDeErro(err, 'Não foi possível resgatar agora. Tente de novo.');
      setErro({
        titulo: status === 429 ? 'Muitas tentativas' : status === 409 ? (/prêmio para retirar/.test(mensagem) ? 'Prêmio já resgatado' : 'Selos insuficientes') : !status ? 'Sem conexão' : 'Não foi possível resgatar',
        mensagem: status ? mensagem : 'Não conseguimos falar com a loja agora. Confira sua internet e tente de novo.',
      });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="relative flex w-full flex-col items-center">
      {seloGanho && !resgate && <div className="mb-3 w-full"><AvisoSeloGanho selo={seloGanho} /></div>}
      {!resgate && convite && <div className="mb-3 w-full">{convite}</div>}
      <BrilhoDourado className="absolute left-0 top-6" tamanho={28} />
      <BrilhoDourado lado="direita" className="absolute right-0 top-6" tamanho={28} />
      <div className="-mt-1"><Presente tamanho={112} /></div>
      <div className="flex items-center justify-center gap-2">
        <TituloMarca como="h1" tamanho="xl" centralizado>Parabéns!</TituloMarca>
        <Coracao tamanho={26} className="text-titulo" />
      </div>
      <p className="mt-1 text-center text-base font-semibold leading-snug">
        Você completou
        <br />
        {total} compras e ganhou
      </p>
      <p className="mt-3 w-fit rounded-pilula bg-vinho px-14 py-2 text-center font-extrabold leading-tight text-white shadow-marca">
        <span className="block text-2xl">1 dindin</span>
        <span className="block text-4xl text-dourado">GRÁTIS!</span>
      </p>

      {resgate ? (
        <section aria-label="Código de resgate" className="mt-5 w-full space-y-3 text-center">
          <AvisoResultado tipo="sucesso" festa titulo="Prêmio resgatado!">
            Mostre o código abaixo no balcão para retirar seu dindin.
          </AvisoResultado>
          <p className="text-sm font-semibold">Mostre este código no balcão:</p>
          <CodigoGrande codigo={resgate.codigo} rotulo="Código de resgate" />
          <p className="text-xs text-text-muted">Uso único. Seus selos continuam acumulando; quando a loja der baixa neste código, você pode resgatar o próximo prêmio.</p>
          {/* O convite para avaliar vem depois do código: o código é o que a cliente precisa mostrar no balcão. */}
          {convite}
          {cartao.cliente.premio_disponivel ? null : (
            <BotaoPilula variante="secundaria" onClick={aoVoltar}>Voltar ao cartão</BotaoPilula>
          )}
        </section>
      ) : (
        <>
          <p className="mt-4 text-center text-sm leading-snug">
            Apresente esta tela no seu
            <br />
            próximo pedido e escolha
            <br />
            o seu sabor favorito!
          </p>
          {erro && <AvisoResultado tipo="erro" titulo={erro.titulo} className="mt-3">{erro.mensagem}</AvisoResultado>}
          <div className="mt-4 w-full">
            <BotaoPilula onClick={resgatar} carregando={enviando} textoCarregando="Gerando código...">
              Resgatar prêmio
            </BotaoPilula>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba 2: Cardápio e pedido rápido pelo WhatsApp
// ---------------------------------------------------------------------------

function FotoProduto({ foto, nome }: { foto: string | null; nome: string }) {
  const segura = urlFotoSegura(foto);
  if (segura) {
    return (
      <img
        src={segura}
        alt={nome}
        loading="lazy"
        className="h-16 w-16 shrink-0 rounded-2xl border-2 border-dourado object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-dourado bg-coral-claro text-vinho"
    >
      <IceCreamCone size={28} />
    </span>
  );
}

function AbaCardapio({
  estado,
  nomeLoja,
  whatsappLoja,
  quantidades,
  aoAlterarQuantidade,
  aoLimpar,
  aoTentarNovamente,
}: {
  estado: EstadoCardapio;
  nomeLoja: string;
  whatsappLoja: string | null;
  quantidades: Record<number, number>;
  aoAlterarQuantidade: (id: number, delta: number) => void;
  aoLimpar: () => void;
  aoTentarNovamente: () => void;
}) {
  const produtos = useMemo(() => (estado.fase === 'pronto' ? estado.dados.produtos : []), [estado]);
  const grupos = useMemo(() => agruparPorCategoria(produtos), [produtos]);

  const selecionados = useMemo(
    () =>
      produtos
        .filter((p) => (quantidades[p.id] ?? 0) > 0)
        .map((p) => ({
          id: p.id,
          nome: p.nome,
          quantidade: quantidades[p.id] ?? 0,
          precoCentavos: p.preco_centavos,
        })),
    [produtos, quantidades]
  );

  const totalUnidades = selecionados.reduce((acc, item) => acc + item.quantidade, 0);
  const totalCentavos = selecionados.reduce((acc, item) => acc + item.precoCentavos * item.quantidade, 0);

  if (estado.fase === 'inicial' || estado.fase === 'carregando') {
    return (
      <div className="w-full space-y-3" role="status" aria-live="polite">
        <p className="text-center text-sm text-text-muted">Carregando cardápio...</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-24 w-full rounded-card" />
        ))}
      </div>
    );
  }

  if (estado.fase === 'erro') {
    return (
      <CartaoMarca className="w-full space-y-3 text-center">
        <p role="alert" className="text-sm font-semibold text-danger">{estado.mensagem}</p>
        <BotaoPilula variante="secundaria" seta={false} onClick={aoTentarNovamente}>Tentar de novo</BotaoPilula>
      </CartaoMarca>
    );
  }

  if (produtos.length === 0) {
    return (
      <CartaoMarca className="w-full space-y-2 text-center">
        <TituloMarca como="h1" tamanho="md" centralizado>Cardápio</TituloMarca>
        <p className="text-sm text-text-muted">Nenhum sabor disponível no cardápio no momento.</p>
      </CartaoMarca>
    );
  }

  const whatsappSeguro = whatsappValido(whatsappLoja) ? whatsappLoja : null;
  const textoPedido = selecionados.length > 0
    ? mensagemPedidoWhatsapp({ loja: nomeLoja, itens: selecionados, totalCentavos })
    : '';

  return (
    <div className="w-full space-y-5">
      <header className="text-center">
        <TituloMarca como="h1" tamanho="md" centralizado>Nosso Cardápio</TituloMarca>
        <p className="mt-1 text-xs text-text-muted">Escolha seus sabores favoritos e monte seu pedido pelo WhatsApp.</p>
      </header>

      {grupos.map((grupo) => (
        <section key={grupo.categoria} aria-label={grupo.categoria} className="space-y-2.5">
          <h2 className="px-1 text-xs font-extrabold uppercase tracking-wider text-titulo">{grupo.categoria}</h2>
          <ul className="space-y-3">
            {grupo.itens.map((produto) => {
              const qtd = quantidades[produto.id] ?? 0;
              return (
                <li key={produto.id}>
                  <CartaoMarca como="article" compacto className="space-y-3">
                    <div className="flex items-start gap-3">
                      <FotoProduto foto={produto.foto} nome={produto.nome} />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="text-base font-extrabold leading-snug text-titulo">{produto.nome}</h3>
                          {produto.disponivel_agora && (
                            <span className="inline-flex items-center gap-1 rounded-pilula bg-dourado px-2.5 py-0.5 text-[11px] font-extrabold text-tinta">
                              <CircleCheck aria-hidden="true" size={12} />
                              Disponível agora
                            </span>
                          )}
                        </div>
                        {produto.descricao && (
                          <p className="text-xs leading-snug text-text-muted">{produto.descricao}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
                      <span className="text-base font-extrabold text-titulo">{dinheiro(produto.preco_centavos)}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => aoAlterarQuantidade(produto.id, -1)}
                          disabled={qtd === 0}
                          aria-label={`Diminuir quantidade de ${produto.nome}`}
                          className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula border-2 border-coral-claro bg-background text-titulo disabled:opacity-40"
                        >
                          <Minus aria-hidden="true" size={18} />
                        </button>
                        <span
                          aria-live="polite"
                          aria-label={`Quantidade de ${produto.nome}: ${qtd}`}
                          className="min-w-7 text-center text-sm font-extrabold tabular-nums text-text-main"
                        >
                          {qtd}
                        </span>
                        <button
                          type="button"
                          onClick={() => aoAlterarQuantidade(produto.id, 1)}
                          aria-label={`Adicionar ${produto.nome}`}
                          className="flex min-h-12 min-w-12 items-center justify-center rounded-pilula bg-vinho text-white shadow-marca hover:bg-vinho-escuro"
                        >
                          <Plus aria-hidden="true" size={18} />
                        </button>
                      </div>
                    </div>
                  </CartaoMarca>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {totalUnidades > 0 && (
        <CartaoMarca aria-label="Resumo do pedido" className="sticky bottom-4 space-y-3 border-2 border-vinho">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-text-muted">
                {totalUnidades === 1 ? '1 item selecionado' : `${totalUnidades} itens selecionados`}
              </p>
              <p className="text-lg font-extrabold text-titulo">{dinheiro(totalCentavos)}</p>
            </div>
            <button
              type="button"
              onClick={aoLimpar}
              className="min-h-12 rounded-pilula border border-border-subtle px-3 text-xs font-bold text-text-muted hover:text-titulo"
            >
              Limpar
            </button>
          </div>

          {whatsappSeguro ? (
            <a
              href={linkWhatsapp(whatsappSeguro, textoPedido) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-pilula bg-vinho px-5 text-base font-bold text-white shadow-marca hover:bg-vinho-escuro"
            >
              <MessageCircle aria-hidden="true" size={20} />
              Pedir pelo WhatsApp
            </a>
          ) : (
            <div role="status" className="flex items-start gap-2 rounded-2xl border border-coral-claro bg-background p-3 text-xs font-semibold text-text-main">
              <Info aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-titulo" />
              <p>
                O WhatsApp da loja ainda não foi configurado. Peça para a loja configurar em <strong>Fidelidade → Ajustes</strong> no painel.
              </p>
            </div>
          )}
        </CartaoMarca>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Aba 3: Minhas Compras & Fale com a La Truffa
// ---------------------------------------------------------------------------

function AbaComprasELoja({
  token,
  pedidosEstado,
  contato,
  nomeLoja,
  aoRecarregarPedidos,
  aoIrParaFidelidade,
}: {
  token: string | null;
  pedidosEstado: EstadoPedidos;
  contato: ContatoLoja;
  nomeLoja: string;
  aoRecarregarPedidos: () => void;
  aoIrParaFidelidade: () => void;
}) {
  const temAlgumContato = Boolean(
    contato.mensagem_cliente ||
      contato.horario_funcionamento ||
      linkInstagram(contato.instagram_loja) ||
      whatsappValido(contato.whatsapp_loja) ||
      contato.avaliacao_google_url
  );

  return (
    <div className="w-full space-y-5">
      <section aria-label="Minhas Compras" className="space-y-3">
        <TituloMarca como="h1" tamanho="md">Minhas Compras</TituloMarca>

        {!token ? (
          <CartaoMarca compacto className="space-y-3 text-center">
            <p className="text-sm font-semibold text-text-main">
              Cadastre-se no Cartão Fidelidade para ver o histórico das suas compras validadas e acompanhar seus selos.
            </p>
            <BotaoPilula onClick={aoIrParaFidelidade}>Cadastrar no Cartão Fidelidade</BotaoPilula>
          </CartaoMarca>
        ) : pedidosEstado.fase === 'inicial' || pedidosEstado.fase === 'carregando' ? (
          <div className="space-y-2.5" role="status" aria-live="polite">
            <p className="text-center text-sm text-text-muted">Carregando suas compras...</p>
            <div className="skeleton h-20 w-full rounded-card" />
            <div className="skeleton h-20 w-full rounded-card" />
          </div>
        ) : pedidosEstado.fase === 'erro' ? (
          <CartaoMarca compacto className="space-y-3 text-center">
            <p role="alert" className="text-sm font-semibold text-danger">{pedidosEstado.mensagem}</p>
            <BotaoPilula variante="secundaria" seta={false} onClick={aoRecarregarPedidos}>Tentar de novo</BotaoPilula>
          </CartaoMarca>
        ) : pedidosEstado.pedidos.length === 0 ? (
          <CartaoMarca compacto className="space-y-2 text-center">
            <p className="text-sm font-semibold text-text-main">Você ainda não tem compras validadas.</p>
            <p className="text-xs text-text-muted">
              Assim que validar o código de uma compra no seu Cartão Fidelidade, ela aparece aqui.
            </p>
          </CartaoMarca>
        ) : (
          <ul className="space-y-3" aria-label="Histórico de compras">
            {pedidosEstado.pedidos.map((pedido) => (
              <li key={pedido.id}>
                <CartaoMarca como="article" compacto className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-titulo">
                      <Receipt aria-hidden="true" size={16} />
                      Pedido #{pedido.numero}
                    </span>
                    <span className="rounded-pilula bg-coral-claro px-2.5 py-0.5 text-xs font-extrabold text-vinho-escuro">
                      {nomeStatusPedido(pedido.status)}
                    </span>
                  </div>

                  <p className="text-xs text-text-muted">
                    {[dataHora(pedido.criado_em), nomeCanal(pedido.canal)].filter(Boolean).join(' · ')}
                  </p>

                  {pedido.itens.length > 0 && (
                    <ul className="space-y-1 border-t border-border-subtle pt-2 text-xs text-text-main">
                      {pedido.itens.map((item, idx) => (
                        <li key={`${pedido.id}-${idx}`} className="flex items-center justify-between gap-2">
                          <span>
                            <strong>{item.quantidade}x</strong> {item.nome_produto}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {dinheiro(item.preco_unitario_centavos * item.quantidade)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex items-center justify-between border-t border-border-subtle pt-2 text-sm font-extrabold text-titulo">
                    <span>Total</span>
                    <span className="tabular-nums">{dinheiro(pedido.total_centavos)}</span>
                  </div>
                </CartaoMarca>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Fale com a La Truffa">
        <CartaoMarca className="space-y-3">
          <h2 className="flex items-center gap-2 font-marca text-2xl text-titulo">
            <Store aria-hidden="true" size={22} />
            Fale com a La Truffa
          </h2>

          {contato.mensagem_cliente && (
            <p className="text-sm leading-relaxed text-text-main">{contato.mensagem_cliente}</p>
          )}

          {contato.horario_funcionamento && (
            <p className="flex items-center gap-2 text-sm font-semibold text-text-main">
              <Clock aria-hidden="true" size={18} className="shrink-0 text-titulo" />
              <span>{contato.horario_funcionamento}</span>
            </p>
          )}

          <BotoesContato contato={contato} nomeLoja={nomeLoja} />

          {!temAlgumContato && (
            <p className="text-xs text-text-muted">
              A loja ainda não cadastrou horário de atendimento ou canais de contato.
            </p>
          )}
        </CartaoMarca>
      </section>
    </div>
  );
}
