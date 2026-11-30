import React, { useState } from 'react';
import { TituloMarca } from '../../../componentes/marca';
import { useNavigate } from 'react-router-dom';
import Modal from '../../../components/Modal';
import { useAuth } from '../../../context/AuthContextValue';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { useCasca } from '../contextos';
import { emailDoPerfil, nomeCompleto, nomeDaLoja, papelDoPerfil, ROTULO_PAPEL } from '../perfil';
import { baixarMeusDados, excluirConta, statusHttp } from '../servicos';
import { limparSessaoLocal, encerrarSessao } from '../sessao';
import { mensagemExclusao } from '../mensagens';

/** Baixa o JSON dos dados do titular. */
function baixarJson(nomeArquivo: string, dados: unknown) {
  const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const OPCOES_TEMA = [
  { valor: 'light', rotulo: 'Claro' },
  { valor: 'dark', rotulo: 'Escuro' },
  { valor: 'contrast', rotulo: 'Alto contraste' },
] as const;

const MinhaConta: React.FC = () => {
  const { user } = useAuth();
  const { tema } = useCasca();
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const navigate = useNavigate();

  const [baixando, setBaixando] = useState(false);
  const [exclusaoAberta, setExclusaoAberta] = useState(false);
  const [senha, setSenha] = useState('');
  const [enviandoExclusao, setEnviandoExclusao] = useState(false);
  const [erroSenha, setErroSenha] = useState<string | null>(null);

  const papel = papelDoPerfil(user);

  const sair = async () => {
    await encerrarSessao();
    navigate('/entrar', { replace: true });
  };

  const meusDados = async () => {
    setBaixando(true);
    try {
      const dados = await baixarMeusDados();
      baixarJson('meus-dados-la-doces.json', dados);
      success('Seus dados foram baixados.');
    } catch {
      error('Não foi possível baixar seus dados agora. Tente novamente.');
    } finally {
      setBaixando(false);
    }
  };

  const pedirExclusao = async () => {
    const ok = await confirmar({
      variant: 'danger',
      title: 'Excluir sua conta?',
      message:
        'Seus dados pessoais serão apagados e você deixa de conseguir entrar. Pedidos e registros financeiros da loja são mantidos sem dados pessoais. Esta ação não pode ser desfeita.',
      confirmText: 'Continuar',
      cancelText: 'Cancelar',
    });
    if (ok) {
      setSenha('');
      setErroSenha(null);
      setExclusaoAberta(true);
    }
  };

  const fecharExclusao = () => {
    if (enviandoExclusao) return;
    setExclusaoAberta(false);
    setSenha('');
    setErroSenha(null);
  };

  const confirmarExclusao = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!senha) {
      setErroSenha('Digite sua senha para confirmar.');
      return;
    }
    setEnviandoExclusao(true);
    setErroSenha(null);
    try {
      await excluirConta(senha);
      setSenha('');
      setExclusaoAberta(false);
      limparSessaoLocal();
      success('Sua conta foi excluída.');
      navigate('/entrar', { replace: true });
    } catch (erro) {
      setSenha('');
      setErroSenha(mensagemExclusao(statusHttp(erro)));
    } finally {
      setEnviandoExclusao(false);
    }
  };

  return (
    <div className="space-y-8">
      <header>
        <TituloMarca>Minha conta</TituloMarca>
      </header>

      <section aria-labelledby="titulo-dados" className="bg-surface rounded-card border border-border-subtle p-5 space-y-3">
        <h2 id="titulo-dados" className="font-marca text-xl text-titulo">Seus dados</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div>
            <dt className="text-text-muted">Nome</dt>
            <dd className="font-bold text-text-main break-words">{nomeCompleto(user)}</dd>
          </div>
          <div>
            <dt className="text-text-muted">E-mail</dt>
            <dd className="font-bold text-text-main break-all">{emailDoPerfil(user)}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Perfil na loja</dt>
            <dd className="font-bold text-text-main">{papel ? ROTULO_PAPEL[papel] : 'Não informado'}</dd>
          </div>
          <div>
            <dt className="text-text-muted">Loja</dt>
            <dd className="font-bold text-text-main break-words">{nomeDaLoja(user) ?? 'Sem nome'}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="titulo-aparencia" className="bg-surface rounded-card border border-border-subtle p-5 space-y-3">
        <h2 id="titulo-aparencia" className="font-marca text-xl text-titulo">Aparência</h2>
        <div role="group" aria-label="Escolha o tema" className="flex flex-wrap gap-2">
          {OPCOES_TEMA.map((opcao) => (
            <button
              key={opcao.valor}
              type="button"
              aria-pressed={tema.mode === opcao.valor}
              onClick={() => tema.setTheme(opcao.valor)}
              className={`min-h-12 px-4 rounded-pilula border-2 font-bold ${
                tema.mode === opcao.valor ? 'bg-primary text-primary-contrast border-primary' : 'border-coral-claro text-text-main'
              }`}
            >
              {opcao.rotulo}
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="titulo-privacidade" className="bg-surface rounded-card border border-border-subtle p-5 space-y-4">
        <h2 id="titulo-privacidade" className="font-marca text-xl text-titulo">Seus dados pessoais</h2>
        <p className="text-sm text-text-muted">
          Você pode baixar uma cópia dos seus dados ou pedir a exclusão da sua conta.
        </p>
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={meusDados}
            disabled={baixando}
            className="min-h-12 px-5 rounded-pilula border-2 border-coral-claro text-text-main font-bold disabled:opacity-60"
          >
            {baixando ? 'Preparando arquivo...' : 'Baixar meus dados'}
          </button>
          <button
            type="button"
            onClick={pedirExclusao}
            className="min-h-12 px-5 rounded-pilula border-2 border-danger text-danger font-bold"
          >
            Excluir minha conta
          </button>
        </div>
      </section>

      <section aria-labelledby="titulo-sair" className="space-y-3">
        <h2 id="titulo-sair" className="sr-only">Sair</h2>
        <button
          type="button"
          onClick={sair}
          className="min-h-12 px-5 rounded-pilula border-2 border-coral-claro text-text-main font-bold"
        >
          Sair da conta
        </button>
      </section>

      <Modal open={exclusaoAberta} onClose={fecharExclusao} label="Confirmar exclusão da conta" dismissible={!enviandoExclusao}>
        <form onSubmit={confirmarExclusao} className="p-6 md:p-8 space-y-4" noValidate>
          <h2 className="font-marca text-2xl text-titulo">Confirme com sua senha</h2>
          <p className="text-sm text-text-muted">Digite sua senha atual para excluir a conta.</p>
          <div className="space-y-2">
            <label htmlFor="senha-exclusao" className="block text-sm font-bold text-text-main">
              Senha atual
            </label>
            <input
              id="senha-exclusao"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              aria-invalid={erroSenha ? true : undefined}
              aria-describedby={erroSenha ? 'erro-senha-exclusao' : undefined}
              className="w-full min-h-12 px-4 rounded-pilula border border-border-subtle bg-background text-text-main"
            />
            {erroSenha && (
              <p id="erro-senha-exclusao" role="alert" className="text-sm font-bold text-text-main">
                {erroSenha}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-end">
            <button
              type="button"
              onClick={fecharExclusao}
              disabled={enviandoExclusao}
              className="min-h-12 px-5 rounded-pilula border-2 border-coral-claro text-text-main font-bold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={enviandoExclusao}
              className="min-h-12 px-5 rounded-pilula bg-danger text-danger-contrast font-bold disabled:opacity-60"
            >
              {enviandoExclusao ? 'Excluindo...' : 'Excluir minha conta'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default MinhaConta;
