import { useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContextValue';
import { categoriaDoErro, entrar, reenviarConfirmacaoEmail } from '../api';
import { mensagemPara, TEXTOS, type CategoriaErro } from '../textos';
import { destinoAposEntrar, erroEmail, erroSenhaLogin, focarCampo } from '../validacao';
import { Mail } from 'lucide-react';
import LayoutEntrada from '../componentes/LayoutEntrada';
import CampoTexto from '../componentes/CampoTexto';
import CampoSenha from '../componentes/CampoSenha';
import Aviso from '../componentes/Aviso';
import { BotaoEntrada, LinkEntrada } from '../componentes/Controles';

interface Erros {
  email?: string;
  senha?: string;
}

interface Falha {
  categoria: CategoriaErro;
  mensagem: string;
}

interface Reenvio {
  estado: 'enviando' | 'feito' | 'erro';
  mensagem?: string;
}

export default function Login() {
  const { reconferirSessao } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erros, setErros] = useState<Erros>({});
  const [falha, setFalha] = useState<Falha | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [reenvio, setReenvio] = useState<Reenvio | null>(null);
  // Trava síncrona: impede um segundo envio antes do re-render (duplo clique).
  const travaRef = useRef(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (travaRef.current) return;

    const novosErros: Erros = {};
    const erroDoEmail = erroEmail(email);
    const erroDaSenha = erroSenhaLogin(senha);
    if (erroDoEmail) novosErros.email = erroDoEmail;
    if (erroDaSenha) novosErros.senha = erroDaSenha;
    setErros(novosErros);
    setFalha(null);
    setReenvio(null);
    if (erroDoEmail) {
      focarCampo('login-email');
      return;
    }
    if (erroDaSenha) {
      focarCampo('login-senha');
      return;
    }

    travaRef.current = true;
    setEnviando(true);
    try {
      // O cookie de sessão já foi gravado pelo backend; a resposta só confirma o login.
      await entrar(email.trim(), senha);
      await reconferirSessao();
      navigate(destinoAposEntrar(location.state), { replace: true });
    } catch (erro) {
      const categoria = categoriaDoErro(erro);
      setFalha({ categoria, mensagem: mensagemPara(categoria) });
      if (categoria === 'credenciais') {
        // Senha errada: limpa o campo e leva o foco para ela.
        setSenha('');
        focarCampo('login-senha');
      }
    } finally {
      travaRef.current = false;
      setEnviando(false);
    }
  }

  async function reenviarConfirmacao() {
    const erroDoEmail = erroEmail(email);
    if (erroDoEmail) {
      setErros({ email: erroDoEmail });
      focarCampo('login-email');
      return;
    }
    setReenvio({ estado: 'enviando' });
    try {
      await reenviarConfirmacaoEmail(email.trim());
      setReenvio({ estado: 'feito', mensagem: TEXTOS.reenvioEnviado });
    } catch (erro) {
      setReenvio({ estado: 'erro', mensagem: mensagemPara(categoriaDoErro(erro)) });
    }
  }

  const precisaConfirmar = falha?.categoria === 'confirmar-email';

  return (
    <LayoutEntrada
      titulo="Bem-vinda de volta!"
      subtitulo="Entre para ver suas vendas, receitas e clientes."
      rodape={
        <>
          <p>Ainda não tem conta?</p>
          <LinkEntrada to="/cadastrar">Cadastre sua loja</LinkEntrada>
        </>
      }
    >
      <form noValidate onSubmit={enviar} aria-busy={enviando} className="space-y-5">
        {falha && <Aviso tipo="erro">{falha.mensagem}</Aviso>}

        <CampoTexto
          id="login-email"
          icone={<Mail size={20} />}
          rotulo="E-mail"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(evento) => setEmail(evento.target.value)}
          erro={erros.email}
        />

        <CampoSenha
          id="login-senha"
          rotulo="Senha"
          autoComplete="current-password"
          value={senha}
          onChange={setSenha}
          erro={erros.senha}
        />

        <BotaoEntrada type="submit" carregando={enviando} textoCarregando="Entrando...">
          Entrar
        </BotaoEntrada>

        {precisaConfirmar && (
          <div className="space-y-3">
            <BotaoEntrada
              variante="secundario"
              onClick={reenviarConfirmacao}
              carregando={reenvio?.estado === 'enviando'}
              textoCarregando="Enviando..."
              disabled={enviando}
            >
              Reenviar e-mail de confirmação
            </BotaoEntrada>
            {reenvio?.mensagem && (
              <Aviso tipo={reenvio.estado === 'erro' ? 'erro' : 'info'}>{reenvio.mensagem}</Aviso>
            )}
          </div>
        )}

        <div className="text-center">
          <LinkEntrada to="/esqueci-senha">Esqueci minha senha</LinkEntrada>
        </div>
      </form>
    </LayoutEntrada>
  );
}
