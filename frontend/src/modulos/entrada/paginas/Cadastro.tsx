import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { cadastrar, categoriaDoErro } from '../api';
import { mensagemPara, TEXTOS } from '../textos';
import { erroEmail, erroSenhaNova, focarCampo } from '../validacao';
import { Mail, Store, User } from 'lucide-react';
import LayoutEntrada from '../componentes/LayoutEntrada';
import CampoTexto from '../componentes/CampoTexto';
import CampoSenha from '../componentes/CampoSenha';
import IndicadorForca from '../componentes/IndicadorForca';
import Aviso from '../componentes/Aviso';
import { BotaoEntrada, LinkEntrada } from '../componentes/Controles';

type Campo = 'nomeLoja' | 'nome' | 'email' | 'senha' | 'termos';

type Erros = Partial<Record<Campo, string>>;

// Ordem dos campos: é também a ordem em que o foco vai ao primeiro erro.
const ORDEM: Campo[] = ['nomeLoja', 'nome', 'email', 'senha', 'termos'];
const IDS: Record<Campo, string> = {
  nomeLoja: 'cad-loja',
  nome: 'cad-nome',
  email: 'cad-email',
  senha: 'cad-senha',
  termos: 'cad-termos',
};

export default function Cadastro() {
  const [nomeLoja, setNomeLoja] = useState('');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [termos, setTermos] = useState(false);
  const [erros, setErros] = useState<Erros>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [concluido, setConcluido] = useState(false);
  const travaRef = useRef(false);

  function validar(): Erros {
    const novos: Erros = {};
    if (!nomeLoja.trim()) novos.nomeLoja = TEXTOS.nomeLojaVazio;
    if (!nome.trim()) novos.nome = TEXTOS.nomeVazio;
    const erroDoEmail = erroEmail(email);
    if (erroDoEmail) novos.email = erroDoEmail;
    const erroDaSenha = erroSenhaNova(senha);
    if (erroDaSenha) novos.senha = erroDaSenha;
    if (!termos) novos.termos = TEXTOS.termosNaoAceitos;
    return novos;
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (travaRef.current) return;

    const novosErros = validar();
    setErros(novosErros);
    setErroGeral(null);
    const primeiro = ORDEM.find((campo) => novosErros[campo]);
    if (primeiro) {
      focarCampo(IDS[primeiro]);
      return;
    }

    travaRef.current = true;
    setEnviando(true);
    try {
      await cadastrar({
        nomeLoja: nomeLoja.trim(),
        nome: nome.trim(),
        email: email.trim(),
        senha,
      });
      // Resposta neutra: não diz se o e-mail já tinha conta. A senha sai da tela.
      setSenha('');
      setConcluido(true);
    } catch (erro) {
      setErroGeral(mensagemPara(categoriaDoErro(erro)));
    } finally {
      travaRef.current = false;
      setEnviando(false);
    }
  }

  if (concluido) {
    return (
      <LayoutEntrada titulo="Quase lá" subtitulo="Falta só confirmar o seu e-mail.">
        <div className="space-y-5">
          <Aviso tipo="info">{TEXTOS.cadastroEnviado}</Aviso>
          <p className="text-sm text-text-main">
            Abra a sua caixa de entrada e toque no link de confirmação. Depois disso, é só entrar.
          </p>
          <Link
            to="/entrar"
            className="inline-flex w-full min-h-12 items-center justify-center rounded-pilula bg-vinho px-5 text-base font-bold text-white shadow-marca"
          >
            Ir para a entrada
          </Link>
        </div>
      </LayoutEntrada>
    );
  }

  return (
    <LayoutEntrada
      titulo="Criar conta"
      subtitulo="Cadastre sua loja para começar a usar o La Truffa Doces."
      rodape={
        <>
          <p>Já tem conta?</p>
          <LinkEntrada to="/entrar">Entrar</LinkEntrada>
        </>
      }
    >
      <form noValidate onSubmit={enviar} aria-busy={enviando} className="space-y-5">
        {erroGeral && <Aviso tipo="erro">{erroGeral}</Aviso>}

        <CampoTexto
          id={IDS.nomeLoja}
          icone={<Store size={20} />}
          rotulo="Nome da loja"
          autoComplete="organization"
          value={nomeLoja}
          onChange={(evento) => setNomeLoja(evento.target.value)}
          erro={erros.nomeLoja}
        />

        <CampoTexto
          id={IDS.nome}
          icone={<User size={20} />}
          rotulo="Seu nome"
          autoComplete="name"
          value={nome}
          onChange={(evento) => setNome(evento.target.value)}
          erro={erros.nome}
        />

        <CampoTexto
          id={IDS.email}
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
          id={IDS.senha}
          rotulo="Senha"
          autoComplete="new-password"
          value={senha}
          onChange={setSenha}
          erro={erros.senha}
          ajuda={
            <div className="space-y-2">
              <p>Mínimo de 10 caracteres.</p>
              <IndicadorForca senha={senha} />
            </div>
          }
        />

        <div className="space-y-2">
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-text-main">
            <input
              id={IDS.termos}
              type="checkbox"
              checked={termos}
              onChange={(evento) => setTermos(evento.target.checked)}
              aria-invalid={erros.termos ? true : undefined}
              aria-describedby={erros.termos ? 'cad-termos-erro' : undefined}
              className="mt-1 size-5 shrink-0 accent-primary"
            />
            <span>
              Li e aceito os{' '}
              <Link to="/termos" className="font-bold text-primary underline underline-offset-4">
                Termos de Uso
              </Link>{' '}
              e a{' '}
              <Link to="/privacidade" className="font-bold text-primary underline underline-offset-4">
                Política de Privacidade
              </Link>
            </span>
          </label>
          {erros.termos && (
            <p id="cad-termos-erro" role="alert" className="text-sm font-semibold text-text-main">
              {erros.termos}
            </p>
          )}
        </div>

        <BotaoEntrada type="submit" carregando={enviando} textoCarregando="Criando conta...">
          Criar conta
        </BotaoEntrada>
      </form>
    </LayoutEntrada>
  );
}
