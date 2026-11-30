import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { categoriaDoErro, redefinirSenha } from '../api';
import { mensagemPara, TEXTOS } from '../textos';
import { erroCodigo, erroEmail, erroSenhaNova, focarCampo, normalizarCodigo } from '../validacao';
import { KeyRound, Mail } from 'lucide-react';
import LayoutEntrada from '../componentes/LayoutEntrada';
import CampoTexto from '../componentes/CampoTexto';
import CampoSenha from '../componentes/CampoSenha';
import IndicadorForca from '../componentes/IndicadorForca';
import Aviso from '../componentes/Aviso';
import { BotaoEntrada, LinkEntrada } from '../componentes/Controles';

type Campo = 'email' | 'codigo' | 'senha';
type Erros = Partial<Record<Campo, string>>;

const ORDEM: Campo[] = ['email', 'codigo', 'senha'];
const IDS: Record<Campo, string> = {
  email: 'red-email',
  codigo: 'red-codigo',
  senha: 'red-senha',
};

export default function RedefinirSenha() {
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [redefinida, setRedefinida] = useState(false);
  const travaRef = useRef(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (travaRef.current) return;

    const novos: Erros = {};
    const erroDoEmail = erroEmail(email);
    const erroDoCodigo = erroCodigo(codigo);
    const erroDaSenha = erroSenhaNova(novaSenha);
    if (erroDoEmail) novos.email = erroDoEmail;
    if (erroDoCodigo) novos.codigo = erroDoCodigo;
    if (erroDaSenha) novos.senha = erroDaSenha;
    setErros(novos);
    setErroGeral(null);
    const primeiro = ORDEM.find((campo) => novos[campo]);
    if (primeiro) {
      focarCampo(IDS[primeiro]);
      return;
    }

    travaRef.current = true;
    setEnviando(true);
    try {
      await redefinirSenha({ email: email.trim(), codigo, novaSenha });
      // A senha nova sai da tela assim que o backend a aceita.
      setNovaSenha('');
      setCodigo('');
      setRedefinida(true);
    } catch (erro) {
      const categoria = categoriaDoErro(erro);
      setErroGeral(categoria === 'invalido' ? TEXTOS.codigoInvalido : mensagemPara(categoria));
      if (categoria === 'invalido') focarCampo(IDS.codigo);
    } finally {
      travaRef.current = false;
      setEnviando(false);
    }
  }

  if (redefinida) {
    return (
      <LayoutEntrada titulo="Senha nova salva" subtitulo="Agora é só entrar.">
        <div className="space-y-5">
          <Aviso tipo="sucesso">{TEXTOS.senhaRedefinida}</Aviso>
          <Link
            to="/entrar"
            className="inline-flex w-full min-h-12 items-center justify-center rounded-button bg-primary px-5 text-base font-bold text-primary-contrast shadow-md"
          >
            Ir para a entrada
          </Link>
        </div>
      </LayoutEntrada>
    );
  }

  return (
    <LayoutEntrada
      titulo="Redefinir senha"
      subtitulo="Digite o código que enviamos por e-mail e escolha a nova senha."
      rodape={
        <>
          <p>Não recebeu ou o código expirou?</p>
          <LinkEntrada to="/esqueci-senha">Pedir um novo código</LinkEntrada>
        </>
      }
    >
      <form noValidate onSubmit={enviar} aria-busy={enviando} className="space-y-5">
        {erroGeral && <Aviso tipo="erro">{erroGeral}</Aviso>}

        <CampoTexto
          id={IDS.email}
          icone={<Mail size={20} />}
          rotulo="E-mail da sua conta"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(evento) => setEmail(evento.target.value)}
          erro={erros.email}
        />

        <CampoTexto
          id={IDS.codigo}
          icone={<KeyRound size={20} />}
          rotulo="Código de 6 números"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={codigo}
          // Só dígitos e no máximo 6: o que for digitado diferente disso é descartado.
          onChange={(evento) => setCodigo(normalizarCodigo(evento.target.value))}
          erro={erros.codigo}
          ajuda="Chegou por e-mail. Vale por 15 minutos."
        />

        <CampoSenha
          id={IDS.senha}
          rotulo="Nova senha"
          autoComplete="new-password"
          value={novaSenha}
          onChange={setNovaSenha}
          erro={erros.senha}
          ajuda={
            <div className="space-y-2">
              <p>Mínimo de 10 caracteres.</p>
              <IndicadorForca senha={novaSenha} />
            </div>
          }
        />

        <BotaoEntrada type="submit" carregando={enviando} textoCarregando="Salvando...">
          Salvar nova senha
        </BotaoEntrada>
      </form>
    </LayoutEntrada>
  );
}
