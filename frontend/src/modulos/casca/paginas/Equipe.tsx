import React, { useEffect, useState } from 'react';
import Modal from '../../../components/Modal';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useAuth } from '../../../context/AuthContextValue';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { emailValido } from '../../../utils/validacao';
import { useCasca } from '../contextos';
import { ROTULO_PAPEL, emailDoPerfil } from '../perfil';
import {
  alterarAtivoMembro,
  criarMembro,
  listarEquipe,
  statusHttp,
  type MembroEquipe,
  type NovoMembro,
} from '../servicos';

const TAMANHO_MIN_SENHA = 10;

interface EstadoEquipe {
  status: 'carregando' | 'pronto' | 'erro';
  membros: MembroEquipe[];
}

/** Mensagem do cadastro por status. Nunca a mensagem bruta do servidor. */
function mensagemCadastro(status: number | null): string {
  if (status === 409) return 'Não foi possível cadastrar com este e-mail. Verifique se ele já não está em uso.';
  if (status === 400) return `Confira os dados: nome, e-mail válido e senha com pelo menos ${TAMANHO_MIN_SENHA} caracteres.`;
  if (status === 403) return 'Você não tem permissão para cadastrar esta pessoa.';
  return 'Não foi possível cadastrar agora. Tente novamente.';
}

/** Mensagem da ativação/desativação por status. */
function mensagemAlteracao(status: number | null): string {
  if (status === 409) return 'Não é possível desativar esta pessoa agora. Você não pode desativar a sua própria conta nem o último dono ativo.';
  if (status === 403) return 'Você não tem permissão para alterar esta pessoa.';
  if (status === 404) return 'Esta pessoa não foi encontrada. Atualize a lista.';
  return 'Não foi possível alterar o acesso agora. Tente novamente.';
}

interface FormularioMembroProps {
  podeGerente: boolean;
  onCriado: () => void;
}

/** Formulário do novo membro. Montado só com o diálogo aberto, então a senha some ao fechar. */
const FormularioMembro: React.FC<FormularioMembroProps> = ({ podeGerente, onCriado }) => {
  const { success, error } = useToast();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [papel, setPapel] = useState<'manager' | 'staff'>('staff');
  const [erros, setErros] = useState<{ nome?: string; email?: string; senha?: string }>({});
  const [enviando, setEnviando] = useState(false);

  const validar = (): boolean => {
    const novosErros: typeof erros = {};
    if (nome.trim() === '' || nome.trim().length > 120) novosErros.nome = 'Digite o nome da pessoa (até 120 letras).';
    if (!emailValido(email)) novosErros.email = 'Digite um e-mail válido.';
    if (senha.length < TAMANHO_MIN_SENHA) {
      novosErros.senha = `A senha precisa ter pelo menos ${TAMANHO_MIN_SENHA} caracteres.`;
    }
    setErros(novosErros);
    return Object.keys(novosErros).length === 0;
  };

  const enviar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (enviando || !validar()) return;
    setEnviando(true);
    const novo: NovoMembro = { nome: nome.trim(), email: email.trim(), senha, papel };
    try {
      await criarMembro(novo);
      setSenha('');
      success('Pessoa cadastrada na equipe.');
      onCriado();
    } catch (erro) {
      setSenha('');
      error(mensagemCadastro(statusHttp(erro)));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="p-6 md:p-8 space-y-4">
      <h2 className="text-xl font-black text-text-main">Adicionar pessoa à equipe</h2>

      <div className="space-y-1">
        <label htmlFor="equipe-nome" className="block text-sm font-bold text-text-main">Nome</label>
        <input
          id="equipe-nome"
          type="text"
          autoComplete="off"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          aria-invalid={erros.nome ? true : undefined}
          aria-describedby={erros.nome ? 'erro-equipe-nome' : undefined}
          className="w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main"
        />
        {erros.nome && <p id="erro-equipe-nome" className="text-sm font-bold text-text-main">{erros.nome}</p>}
      </div>

      <div className="space-y-1">
        <label htmlFor="equipe-email" className="block text-sm font-bold text-text-main">E-mail</label>
        <input
          id="equipe-email"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={erros.email ? true : undefined}
          aria-describedby={erros.email ? 'erro-equipe-email' : undefined}
          className="w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main"
        />
        {erros.email && <p id="erro-equipe-email" className="text-sm font-bold text-text-main">{erros.email}</p>}
      </div>

      <div className="space-y-1">
        <label htmlFor="equipe-senha" className="block text-sm font-bold text-text-main">Senha inicial</label>
        <input
          id="equipe-senha"
          type="password"
          autoComplete="new-password"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          aria-invalid={erros.senha ? true : undefined}
          aria-describedby={`ajuda-equipe-senha${erros.senha ? ' erro-equipe-senha' : ''}`}
          className="w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main"
        />
        <p id="ajuda-equipe-senha" className="text-xs text-text-muted">Mínimo de {TAMANHO_MIN_SENHA} caracteres.</p>
        {erros.senha && <p id="erro-equipe-senha" className="text-sm font-bold text-text-main">{erros.senha}</p>}
      </div>

      <div className="space-y-1">
        <label htmlFor="equipe-papel" className="block text-sm font-bold text-text-main">Função na loja</label>
        <select
          id="equipe-papel"
          value={papel}
          onChange={(e) => setPapel(e.target.value === 'manager' ? 'manager' : 'staff')}
          className="w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main"
        >
          <option value="staff">{ROTULO_PAPEL.staff}</option>
          {podeGerente && <option value="manager">{ROTULO_PAPEL.manager}</option>}
        </select>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-end">
        <button
          type="submit"
          disabled={enviando}
          className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold disabled:opacity-60"
        >
          {enviando ? 'Cadastrando...' : 'Cadastrar pessoa'}
        </button>
      </div>
    </form>
  );
};

/** Equipe da loja (owner e manager; a rota já exige o papel). */
const Equipe: React.FC = () => {
  const { user } = useAuth();
  const { papel } = useCasca();
  const confirmar = useConfirm();
  const { success, error } = useToast();

  const [estado, setEstado] = useState<EstadoEquipe>({ status: 'carregando', membros: [] });
  const [versao, setVersao] = useState(0);
  const [pendentes, setPendentes] = useState<number[]>([]);
  const [formAberto, setFormAberto] = useState(false);

  // Efeito só faz a consulta; os setState ficam nas callbacks da promise.
  useEffect(() => {
    let vivo = true;
    listarEquipe()
      .then((membros) => {
        if (vivo) setEstado({ status: 'pronto', membros });
      })
      .catch(() => {
        if (vivo) setEstado((anterior) => ({ ...anterior, status: 'erro' }));
      });
    return () => {
      vivo = false;
    };
  }, [versao]);

  const recarregar = () => {
    setEstado((anterior) => ({ ...anterior, status: 'carregando' }));
    setVersao((v) => v + 1);
  };

  const alternarAtivo = async (membro: MembroEquipe) => {
    if (membro.ativo) {
      const ok = await confirmar({
        variant: 'danger',
        title: 'Desativar acesso?',
        message: `${membro.nome} deixa de conseguir entrar na loja até você reativar o acesso.`,
        confirmText: 'Sim, desativar',
        cancelText: 'Cancelar',
      });
      if (!ok) return;
    }

    setPendentes((atuais) => [...atuais, membro.id]);
    try {
      const atualizado = await alterarAtivoMembro(membro.id, !membro.ativo);
      setEstado((anterior) => ({
        ...anterior,
        membros: anterior.membros.map((m) => (m.id === membro.id ? { ...m, ativo: atualizado.ativo } : m)),
      }));
      success(atualizado.ativo ? `${membro.nome} voltou a acessar a loja.` : `Acesso de ${membro.nome} desativado.`);
    } catch (erro) {
      error(mensagemAlteracao(statusHttp(erro)));
    } finally {
      setPendentes((atuais) => atuais.filter((id) => id !== membro.id));
    }
  };

  const podeGerente = papel === 'owner';
  const emailDoUsuario = emailDoPerfil(user).toLowerCase();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl md:text-3xl font-black tracking-tight text-text-main">Equipe</h1>
        <button
          type="button"
          onClick={() => setFormAberto(true)}
          className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold"
        >
          Adicionar pessoa
        </button>
      </header>

      {estado.status === 'carregando' && <SkeletonList count={3} />}

      {estado.status === 'erro' && (
        <div className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">Não foi possível carregar a equipe.</p>
          <button
            type="button"
            onClick={recarregar}
            className="min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold"
          >
            Tentar de novo
          </button>
        </div>
      )}

      {estado.status === 'pronto' && estado.membros.length === 0 && (
        <p className="text-sm text-text-muted">Nenhuma pessoa cadastrada ainda. Use "Adicionar pessoa" para começar.</p>
      )}

      {estado.status === 'pronto' && estado.membros.length > 0 && (
        <ul className="space-y-3">
          {estado.membros.map((membro) => {
            const ocupado = pendentes.includes(membro.id);
            const ehVoce = membro.email.toLowerCase() === emailDoUsuario;
            return (
              <li key={membro.id} className="bg-surface rounded-card border border-border-subtle p-4 md:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="font-black text-text-main break-words">
                    {membro.nome || 'Sem nome'} {ehVoce && <span className="text-xs font-bold text-text-muted">(você)</span>}
                  </p>
                  <p className="text-sm text-text-muted break-all">{membro.email}</p>
                  <p className="text-xs font-bold text-text-main">
                    {ROTULO_PAPEL[membro.papel]} · {membro.ativo ? 'Ativo' : 'Desativado'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => alternarAtivo(membro)}
                  aria-label={`${membro.ativo ? 'Desativar' : 'Reativar'} acesso de ${membro.nome || membro.email}`}
                  className="min-h-11 px-4 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60"
                >
                  {membro.ativo ? 'Desativar' : 'Reativar'}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={formAberto} onClose={() => setFormAberto(false)} label="Adicionar pessoa à equipe">
        <FormularioMembro
          podeGerente={podeGerente}
          onCriado={() => {
            setFormAberto(false);
            recarregar();
          }}
        />
      </Modal>
    </div>
  );
};

export default Equipe;
