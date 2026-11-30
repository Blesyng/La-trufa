import { useEffect, useRef, useState, type FormEvent } from 'react';
import { categoriaDoErro, confirmarEmail, reenviarConfirmacaoEmail } from '../api';
import { mensagemPara, TEXTOS } from '../textos';
import { erroEmail, focarCampo } from '../validacao';
import { Mail } from 'lucide-react';
import LayoutEntrada from '../componentes/LayoutEntrada';
import CampoTexto from '../componentes/CampoTexto';
import Aviso from '../componentes/Aviso';
import { BotaoEntrada, LinkEntrada } from '../componentes/Controles';

type Estado = 'confirmando' | 'sucesso' | 'erro';

// Lê o token do link uma única vez.
function lerTokenDaUrl(): string {
  return new URLSearchParams(window.location.search).get('token') ?? '';
}

// Tira o token da barra de endereço, mantendo o caminho e o estado do roteador.
function removerTokenDaUrl(): void {
  window.history.replaceState(window.history.state, '', window.location.pathname);
}

function mensagemDaConfirmacao(erro: unknown): string {
  const categoria = categoriaDoErro(erro);
  if (categoria === 'invalido') return TEXTOS.tokenInvalido;
  return mensagemPara(categoria);
}

// Confirma sozinha ao abrir o link. Os quatro estados (confirmando, sucesso, erro
// e o reenvio dentro do erro) cobrem todos os desfechos.
export default function ConfirmarEmail() {
  const [estado, setEstado] = useState<Estado>(() => (lerTokenDaUrl() ? 'confirmando' : 'erro'));
  const [mensagem, setMensagem] = useState<string>(() =>
    lerTokenDaUrl() ? '' : TEXTOS.semToken
  );
  const [email, setEmail] = useState('');
  const [erroEmailCampo, setErroEmailCampo] = useState<string | undefined>();
  const [reenvio, setReenvio] = useState<{ estado: 'enviando' | 'feito' | 'erro'; mensagem?: string } | null>(null);
  // Garante um único envio do token, mesmo com o StrictMode montando o efeito duas vezes.
  const iniciadoRef = useRef(false);

  useEffect(() => {
    if (iniciadoRef.current) return;
    iniciadoRef.current = true;
    const token = lerTokenDaUrl();
    if (!token) return;
    const envio = confirmarEmail(token);
    // Só depois do envio o token sai da barra de endereço.
    removerTokenDaUrl();
    envio
      .then(() => {
        setEstado('sucesso');
      })
      .catch((erro: unknown) => {
        setMensagem(mensagemDaConfirmacao(erro));
        setEstado('erro');
      });
  }, []);

  async function reenviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const erro = erroEmail(email);
    setErroEmailCampo(erro);
    setReenvio(null);
    if (erro) {
      focarCampo('conf-email');
      return;
    }
    setReenvio({ estado: 'enviando' });
    try {
      await reenviarConfirmacaoEmail(email.trim());
      setReenvio({ estado: 'feito', mensagem: TEXTOS.reenvioEnviado });
    } catch (erroEnvio) {
      setReenvio({ estado: 'erro', mensagem: mensagemPara(categoriaDoErro(erroEnvio)) });
    }
  }

  if (estado === 'confirmando') {
    return (
      <LayoutEntrada titulo="Confirmando seu e-mail" subtitulo="Só um instante.">
        <div role="status" className="flex items-center gap-3 text-text-main">
          <span
            aria-hidden="true"
            className="size-6 animate-spin rounded-full border-2 border-text-muted border-t-primary"
          />
          <p className="font-semibold">Confirmando seu e-mail...</p>
        </div>
      </LayoutEntrada>
    );
  }

  if (estado === 'sucesso') {
    return (
      <LayoutEntrada titulo="E-mail confirmado" subtitulo="Sua conta está pronta.">
        <div className="space-y-5">
          <Aviso tipo="sucesso">{TEXTOS.emailConfirmado}</Aviso>
          <LinkEntrada to="/entrar">Ir para a entrada</LinkEntrada>
        </div>
      </LayoutEntrada>
    );
  }

  return (
    <LayoutEntrada titulo="Não foi possível confirmar" subtitulo="O link não funcionou.">
      <div className="space-y-6">
        <Aviso tipo="erro">{mensagem}</Aviso>

        <form noValidate onSubmit={reenviar} aria-busy={reenvio?.estado === 'enviando'} className="space-y-4">
          <p className="text-sm text-text-main">Digite seu e-mail para receber um novo link.</p>
          <CampoTexto
            id="conf-email"
          icone={<Mail size={20} />}
            rotulo="E-mail"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
            erro={erroEmailCampo}
          />
          <BotaoEntrada type="submit" carregando={reenvio?.estado === 'enviando'} textoCarregando="Enviando...">
            Reenviar e-mail de confirmação
          </BotaoEntrada>
          {reenvio?.mensagem && (
            <Aviso tipo={reenvio.estado === 'erro' ? 'erro' : 'info'}>{reenvio.mensagem}</Aviso>
          )}
        </form>

        <div className="text-center">
          <LinkEntrada to="/entrar">Voltar para a entrada</LinkEntrada>
        </div>
      </div>
    </LayoutEntrada>
  );
}
