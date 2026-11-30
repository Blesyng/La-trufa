import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { MessageCircle, ScanBarcode, User } from 'lucide-react';
import {
  BotaoPilula, BrilhoDourado, CaixasCodigo, CaldaChocolate, CampoPilula, Coracao, LogoMarca, OndaRodape, SeloFidelidade, TituloMarca,
} from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import {
  cadastrarCliente, lerCartao, lerConfigPublica, resgatarPremio, validarCodigo,
  type Cartao, type ConfigPublica, type ResgateAberto,
} from '../api';
import { mascararWhatsapp } from '../formatacao';
import CodigoGrande from '../componentes/CodigoGrande';
import Presente from '../componentes/Presente';

const CHAVE_TOKEN = 'latruffa_fidelidade_token';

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

function Moldura({ children }: { children: ReactNode }) {
  return (
    <main className="relative min-h-dvh overflow-hidden bg-background text-text-main">
      <CaldaChocolate altura={72} className="absolute inset-x-0 top-0" />
      <div className="relative mx-auto flex w-full max-w-md min-w-0 flex-col items-center px-6 pt-14 pb-28">{children}</div>
      <OndaRodape altura={56} className="absolute inset-x-0 bottom-0" />
    </main>
  );
}

function Destaque({ children }: { children: ReactNode }) {
  return <span className="rounded-pilula bg-coral-claro px-2 py-0.5 font-extrabold text-vinho-escuro">{children}</span>;
}

type Estado =
  | { fase: 'carregando' }
  | { fase: 'cadastro'; config: ConfigPublica | null }
  | { fase: 'cartao'; cartao: Cartao; token: string }
  | { fase: 'erro-loja'; mensagem: string };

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
    const { config } = await lerConfigPublica(loja);
    return { fase: 'cadastro', config };
  } catch (erro) {
    return { fase: 'erro-loja', mensagem: mensagemDeErro(erro, 'Não foi possível abrir o cartão agora. Tente de novo em instantes.') };
  }
}

export default function FidelidadePublica() {
  const [estado, setEstado] = useState<Estado>({ fase: 'carregando' });
  const [loja] = useState<string | undefined>(() => new URLSearchParams(window.location.search).get('l') ?? undefined);

  const iniciar = useCallback(() => {
    setEstado({ fase: 'carregando' });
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

  if (estado.fase === 'carregando') {
    return (
      <Moldura>
        <LogoMarca variante="auto" largura={176} />
        <p role="status" className="mt-8 text-text-muted">Abrindo seu cartão...</p>
      </Moldura>
    );
  }
  if (estado.fase === 'erro-loja') {
    return (
      <Moldura>
        <LogoMarca variante="auto" largura={176} />
        <p role="alert" className="mt-8 text-center font-semibold">{estado.mensagem}</p>
        <div className="mt-6 w-full"><BotaoPilula onClick={iniciar}>Tentar de novo</BotaoPilula></div>
      </Moldura>
    );
  }
  if (estado.fase === 'cadastro') {
    return (
      <TelaCadastro
        loja={loja}
        pausado={estado.config?.ativo === false}
        aoCadastrar={(token, cartao) => {
          salvarToken(token);
          setEstado({ fase: 'cartao', cartao, token });
        }}
      />
    );
  }
  return (
    <TelaCartao
      cartao={estado.cartao}
      token={estado.token}
      aoAtualizar={(cartao) => setEstado({ fase: 'cartao', cartao, token: estado.token })}
      aoExpirarSessao={() => {
        salvarToken(null);
        iniciar();
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Tela 1: cadastro
// ---------------------------------------------------------------------------

function TelaCadastro({ loja, pausado, aoCadastrar }: { loja?: string; pausado: boolean; aoCadastrar: (token: string, cartao: Cartao) => void }) {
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
    <Moldura>
      <LogoMarca variante="auto" largura={176} />
      <div className="relative mt-3 w-full">
        <Coracao tamanho={28} className="text-titulo absolute -top-8 left-0 -rotate-12" />
        <TituloMarca como="h1" tamanho="lg" className="pr-2">
          Bem-vindo(a) ao Cartão Fidelidade! <Coracao tamanho={20} className="text-titulo" />
        </TituloMarca>
        <p className="mt-3 max-w-[17rem] text-sm leading-snug text-text-main">
          Cadastre-se para começar a acumular suas compras e ganhar sabores incríveis!
        </p>
      </div>
      <form onSubmit={enviar} noValidate className="mt-6 w-full space-y-3">
        <CampoPilula id="fid-nome" rotulo="Seu nome" placeholder="Seu nome" autoComplete="name" icone={<User size={20} />} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} />
        <CampoPilula
          id="fid-whatsapp" rotulo="Seu WhatsApp" placeholder="Seu WhatsApp" type="tel" inputMode="tel" autoComplete="tel-national"
          icone={<MessageCircle size={20} />} value={whatsapp} onChange={(e) => setWhatsapp(mascararWhatsapp(e.target.value))}
        />
        {pausado && <p role="alert" className="px-4 text-sm font-semibold">O Cartão Fidelidade está pausado no momento.</p>}
        {erro && <p role="alert" className="px-4 text-sm font-semibold text-danger">{erro}</p>}
        <div className="pt-3">
          <BotaoPilula type="submit" carregando={enviando} textoCarregando="Cadastrando..." disabled={pausado}>Cadastrar e continuar</BotaoPilula>
        </div>
      </form>
    </Moldura>
  );
}

// ---------------------------------------------------------------------------
// Telas 2 e 3: cartão e prêmio
// ---------------------------------------------------------------------------

function TelaCartao({ cartao, token, aoAtualizar, aoExpirarSessao }: { cartao: Cartao; token: string; aoAtualizar: (c: Cartao) => void; aoExpirarSessao: () => void }) {
  const [resgate, setResgate] = useState<ResgateAberto | null>(cartao.resgate_aberto);

  if (cartao.cliente.premio_disponivel || resgate) {
    return (
      <TelaPremio
        cartao={cartao}
        token={token}
        resgate={resgate}
        aoResgatar={(r, novo) => {
          setResgate(r);
          aoAtualizar(novo);
        }}
        aoVoltar={() => setResgate(null)}
        aoExpirarSessao={aoExpirarSessao}
      />
    );
  }
  return <TelaProgresso cartao={cartao} token={token} aoAtualizar={aoAtualizar} aoExpirarSessao={aoExpirarSessao} />;
}

function TelaProgresso({ cartao, token, aoAtualizar, aoExpirarSessao }: { cartao: Cartao; token: string; aoAtualizar: (c: Cartao) => void; aoExpirarSessao: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { selos_atuais, faltam } = cartao.cliente;
  const total = cartao.config.selos_necessarios;

  const validar = async (valor: string) => {
    if (enviando) return;
    setErro('');
    setAviso('');
    if (valor.length !== 4) return setErro('Digite os 4 caracteres do código da sua compra.');
    setEnviando(true);
    try {
      const novo = await validarCodigo(token, valor);
      setCodigo('');
      setAviso('Compra validada! Mais um selo no seu cartão.');
      aoAtualizar(novo);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 401) return aoExpirarSessao();
      setErro(mensagemDeErro(err, 'Não foi possível validar agora. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Moldura>
      <LogoMarca variante="auto" largura={176} />
      <div className="mt-4 flex items-center justify-center gap-3">
        <ScanBarcode aria-hidden="true" size={44} strokeWidth={1.6} className="shrink-0 text-titulo" />
        <TituloMarca como="h1" tamanho="md">Digite o código<br />da sua compra</TituloMarca>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void validar(codigo); }} className="mt-5 w-full space-y-3">
        <CaixasCodigo valor={codigo} modo="entrada" onChange={(v) => { setCodigo(v); setErro(''); }} desabilitado={enviando} focoAutomatico={false} />
        <div aria-live="polite" className="text-center text-sm font-semibold">
          {erro && <p role="alert" className="text-danger">{erro}</p>}
          {aviso && <p className="text-titulo">{aviso}</p>}
        </div>
        <BotaoPilula type="submit" carregando={enviando} textoCarregando="Validando...">Validar compra</BotaoPilula>
      </form>

      <section aria-label="Seu progresso" className="mt-6 flex w-full flex-col items-center">
        <h2 className="rounded-pilula bg-vinho px-6 py-1 text-sm font-bold text-white shadow-marca">Seu progresso</h2>
        <ol className="mt-4 grid grid-cols-5 gap-x-3 gap-y-3" aria-label={`${selos_atuais} de ${total} selos`}>
          {Array.from({ length: total }, (_, i) => (
            <li key={i}>
              <SeloFidelidade estado={i < selos_atuais ? 'cheio' : i === total - 1 ? 'numero' : 'vazio'} numero={total} tamanho={50} />
            </li>
          ))}
        </ol>
        <p className="mt-4 text-center text-sm font-semibold leading-relaxed">
          {faltam === 1 ? 'Falta 1 compra' : `Faltam ${faltam} compras`} para<br />ganhar seu <Destaque>dindin GRÁTIS!</Destaque>
        </p>
      </section>
    </Moldura>
  );
}

function TelaPremio({
  cartao, token, resgate, aoResgatar, aoVoltar, aoExpirarSessao,
}: {
  cartao: Cartao; token: string; resgate: ResgateAberto | null;
  aoResgatar: (r: ResgateAberto, c: Cartao) => void; aoVoltar: () => void; aoExpirarSessao: () => void;
}) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const total = cartao.config.selos_necessarios;

  const resgatar = async () => {
    setErro('');
    setEnviando(true);
    try {
      const r = await resgatarPremio(token);
      aoResgatar(r.resgate, r);
    } catch (err) {
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 401) return aoExpirarSessao();
      setErro(mensagemDeErro(err, 'Não foi possível resgatar agora. Tente de novo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Moldura>
      <LogoMarca variante="auto" largura={132} />
      <div className="-mt-1"><Presente tamanho={112} /></div>
      <div className="flex items-center justify-center gap-2">
        <TituloMarca como="h1" tamanho="xl" centralizado>Parabéns!</TituloMarca>
        <Coracao tamanho={26} className="text-titulo" />
      </div>
      <p className="mt-1 text-center text-base font-semibold leading-snug">
        Você completou<br />{total} compras e ganhou
      </p>
      <p className="mt-3 w-fit rounded-pilula bg-vinho px-14 py-2 text-center font-extrabold leading-tight text-white shadow-marca">
        <span className="block text-2xl">1 dindin</span>
        <span className="block text-4xl text-dourado">GRÁTIS!</span>
      </p>

      {resgate ? (
        <section aria-label="Código de resgate" className="mt-5 w-full space-y-3 text-center">
          <p className="text-sm font-semibold">Mostre este código no balcão:</p>
          <CodigoGrande codigo={resgate.codigo} rotulo="Código de resgate" />
          <p className="text-xs text-text-muted">Uso único. Depois que a loja der baixa, seu cartão volta a acumular selos.</p>
          {cartao.cliente.premio_disponivel ? null : <BotaoPilula variante="secundaria" onClick={aoVoltar}>Voltar ao cartão</BotaoPilula>}
        </section>
      ) : (
        <>
          <p className="mt-4 text-center text-sm leading-snug">
            Apresente esta tela no seu<br />próximo pedido e escolha<br />o seu sabor favorito!
          </p>
          {erro && <p role="alert" className="mt-2 text-sm font-semibold text-danger">{erro}</p>}
          <div className="mt-4 w-full">
            <BotaoPilula onClick={resgatar} carregando={enviando} textoCarregando="Gerando código...">Resgatar prêmio</BotaoPilula>
          </div>
        </>
      )}
      <BrilhoDourado className="absolute left-3 top-24" tamanho={30} />
      <BrilhoDourado lado="direita" className="absolute right-3 top-24" tamanho={30} />
    </Moldura>
  );
}
