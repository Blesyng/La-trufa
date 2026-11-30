import { useRef, useState, type FormEvent } from 'react';
import { pedirCodigoRedefinicao, categoriaDoErro } from '../api';
import { mensagemPara, TEXTOS } from '../textos';
import { erroEmail, focarCampo } from '../validacao';
import { Mail } from 'lucide-react';
import LayoutEntrada from '../componentes/LayoutEntrada';
import CampoTexto from '../componentes/CampoTexto';
import Aviso from '../componentes/Aviso';
import { BotaoEntrada, LinkEntrada } from '../componentes/Controles';

export default function EsqueciSenha() {
  const [email, setEmail] = useState('');
  const [erroCampo, setErroCampo] = useState<string | undefined>();
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const travaRef = useRef(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (travaRef.current) return;
    const erro = erroEmail(email);
    setErroCampo(erro);
    setErroGeral(null);
    if (erro) {
      focarCampo('esqueci-email');
      return;
    }

    travaRef.current = true;
    setEnviando(true);
    try {
      await pedirCodigoRedefinicao(email.trim());
      // Resposta neutra: o backend responde igual exista ou não a conta.
      setEnviado(true);
    } catch (erroEnvio) {
      setErroGeral(mensagemPara(categoriaDoErro(erroEnvio)));
    } finally {
      travaRef.current = false;
      setEnviando(false);
    }
  }

  return (
    <LayoutEntrada
      titulo="Esqueci minha senha"
      subtitulo="Informe seu e-mail e enviaremos um código de 6 números."
      rodape={<LinkEntrada to="/entrar">Voltar para a entrada</LinkEntrada>}
    >
      {enviado ? (
        <div className="space-y-5">
          <Aviso tipo="info">{TEXTOS.esqueciEnviado}</Aviso>
          <p className="text-sm text-text-main">Quando receber o código, digite-o na próxima tela.</p>
          <LinkEntrada to="/redefinir-senha">Digitar o código</LinkEntrada>
        </div>
      ) : (
        <form noValidate onSubmit={enviar} aria-busy={enviando} className="space-y-5">
          {erroGeral && <Aviso tipo="erro">{erroGeral}</Aviso>}
          <CampoTexto
            id="esqueci-email"
          icone={<Mail size={20} />}
            rotulo="E-mail da sua conta"
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
            erro={erroCampo}
          />
          <BotaoEntrada type="submit" carregando={enviando} textoCarregando="Enviando...">
            Enviar código
          </BotaoEntrada>
        </form>
      )}
    </LayoutEntrada>
  );
}
