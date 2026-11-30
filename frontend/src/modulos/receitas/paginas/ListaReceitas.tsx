import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TituloMarca } from '../../../componentes/marca';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { useCasca } from '../../casca/contextos';
import {
  desativarReceita,
  duplicarReceita,
  listarReceitas,
  statusDoErro,
  type PaginaReceitas,
  type ParametrosListagem,
  type ReceitaResumo,
} from '../api';
import { ATRASO_BUSCA_MS, LIMITE_POR_PAGINA, ORDENACOES_RECEITAS, type Direcao, type OrdemReceitas } from '../dominio';
import { useAtrasado, useMediaQuery } from '../ganchos';
import { MSG_ERRO_LISTA, MSG_SEM_PERMISSAO_ALTERAR, MSG_SUMIU, mensagemDeFalhaAoAlterar } from '../mensagens';
import TabelaReceitas from '../componentes/TabelaReceitas';
import { CLASSE_CAMPO, CLASSE_ROTULO } from '../componentes/Campos';

const CLASSE_BOTAO = 'min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60';

/** O que foi pedido à API. Mudou qualquer campo (ou houve recarga), é um pedido novo. */
interface Pedido {
  parametros: ParametrosListagem;
  recarga: number;
}

/** Resposta de um pedido. Só vale para o pedido que a produziu. */
type Resultado = { pedido: Pedido; status: 'ok'; pagina: PaginaReceitas } | { pedido: Pedido; status: 'erro' };

/** Lista de receitas. Staff consulta; owner e manager também cadastram, duplicam e desativam. */
const ListaReceitas: React.FC = () => {
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const desktop = useMediaQuery('(min-width: 768px)');

  const [busca, setBusca] = useState('');
  const termo = useAtrasado(busca, ATRASO_BUSCA_MS);
  const [numeroPagina, setNumeroPagina] = useState(1);
  const [ordem, setOrdem] = useState<OrdemReceitas>('nome');
  const [direcao, setDirecao] = useState<Direcao>('asc');
  const [incluirInativas, setIncluirInativas] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [pendentes, setPendentes] = useState<number[]>([]);

  const pedido = useMemo<Pedido>(
    () => ({
      parametros: {
        q: termo.trim() || undefined,
        page: numeroPagina,
        limit: LIMITE_POR_PAGINA,
        ordem,
        direcao,
        incluir_inativos: incluirInativas,
      },
      recarga,
    }),
    [termo, numeroPagina, ordem, direcao, incluirInativas, recarga]
  );

  // O efeito só faz a consulta; o estado muda nas callbacks. `vivo` descarta respostas antigas
  // sem cancelar a requisição (cancelar dispara o aviso global de conexão do apiClient).
  useEffect(() => {
    let vivo = true;
    listarReceitas(pedido.parametros)
      .then((dados) => {
        if (vivo) setResultado({ pedido, status: 'ok', pagina: dados });
      })
      .catch(() => {
        if (vivo) setResultado({ pedido, status: 'erro' });
      });
    return () => {
      vivo = false;
    };
  }, [pedido]);

  const atual = resultado !== null && resultado.pedido === pedido ? resultado : null;
  const ultimaLista = resultado?.status === 'ok' ? resultado.pagina : null;
  const atualizarLista = useCallback(() => setRecarga((r) => r + 1), []);

  const marcarPendente = (id: number, ativo: boolean) =>
    setPendentes((atuais) => (ativo ? [...atuais, id] : atuais.filter((item) => item !== id)));

  const duplicar = async (receita: ReceitaResumo) => {
    marcarPendente(receita.id, true);
    try {
      const copia = await duplicarReceita(receita.id);
      success(`Cópia criada: ${copia.nome}.`);
      setRecarga((r) => r + 1);
    } catch (erro) {
      const status = statusDoErro(erro);
      // 402 abre o aviso de plano (casca); 5xx e rede já têm aviso global do apiClient.
      if (status === 404) {
        error(MSG_SUMIU);
        setRecarga((r) => r + 1);
      } else if (status !== null && status < 500 && status !== 402) {
        error(mensagemDeFalhaAoAlterar(status));
      }
    } finally {
      marcarPendente(receita.id, false);
    }
  };

  const desativar = async (receita: ReceitaResumo) => {
    const ok = await confirmar({
      variant: 'danger',
      title: 'Desativar receita?',
      message: `${receita.nome} sai da lista principal. Você pode vê-la marcando "Mostrar desativadas".`,
      confirmText: 'Sim, desativar',
      cancelText: 'Cancelar',
    });
    if (!ok) return;
    marcarPendente(receita.id, true);
    try {
      await desativarReceita(receita.id);
      success(`${receita.nome} desativada.`);
      setRecarga((r) => r + 1);
    } catch (erro) {
      const status = statusDoErro(erro);
      if (status === 403) error(MSG_SEM_PERMISSAO_ALTERAR);
      else if (status === 404) {
        error(MSG_SUMIU);
        setRecarga((r) => r + 1);
      } else if (status !== null && status < 500) error(mensagemDeFalhaAoAlterar(status));
    } finally {
      marcarPendente(receita.id, false);
    }
  };

  const dados = ultimaLista;
  const totalPaginas = dados ? Math.max(1, Math.ceil(dados.total / LIMITE_POR_PAGINA)) : 1;
  const filtrando = termo.trim() !== '' || incluirInativas;

  const conteudo = (() => {
    if (atual?.status === 'erro') {
      return (
        <div className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{MSG_ERRO_LISTA}</p>
          <button type="button" onClick={atualizarLista} className={CLASSE_BOTAO}>
            Tentar de novo
          </button>
        </div>
      );
    }
    if (dados === null) return <SkeletonList count={4} />;

    if (dados.total === 0) {
      return (
        <div className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          {filtrando ? (
            <p className="text-sm text-text-main">Nenhuma receita encontrada com estes filtros.</p>
          ) : (
            <>
              <p className="text-sm text-text-main">Nenhuma receita cadastrada ainda.</p>
              {podeEscrever ? (
                <Link
                  to="/receitas/nova"
                  className="inline-flex min-h-11 items-center px-5 rounded-button bg-primary text-primary-contrast font-bold"
                >
                  Cadastrar a primeira receita
                </Link>
              ) : (
                <p className="text-sm text-text-muted">Peça ao dono ou ao gerente para cadastrar as receitas.</p>
              )}
            </>
          )}
        </div>
      );
    }

    if (dados.items.length === 0) {
      return (
        <div className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p className="text-sm text-text-main">Nenhuma receita nesta página.</p>
          <button type="button" onClick={() => setNumeroPagina(1)} className={CLASSE_BOTAO}>
            Voltar para a primeira página
          </button>
        </div>
      );
    }

    return (
      <div aria-busy={atual === null} className={atual === null ? 'opacity-60 space-y-4' : 'space-y-4'}>
        {atual === null && <p role="status" className="sr-only">Atualizando a lista</p>}
        <TabelaReceitas
          itens={dados.items}
          desktop={desktop}
          podeEscrever={podeEscrever}
          pendentes={pendentes}
          onDuplicar={duplicar}
          onDesativar={desativar}
        />
        <nav aria-label="Paginação" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">
            Página {numeroPagina} de {totalPaginas} · {dados.total} {dados.total === 1 ? 'receita' : 'receitas'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={numeroPagina <= 1}
              onClick={() => setNumeroPagina((p) => Math.max(1, p - 1))}
              className={CLASSE_BOTAO}
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={numeroPagina >= totalPaginas}
              onClick={() => setNumeroPagina((p) => p + 1)}
              className={CLASSE_BOTAO}
            >
              Próxima
            </button>
          </div>
        </nav>
      </div>
    );
  })();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <TituloMarca>Receitas</TituloMarca>
          <p className="text-sm text-text-muted">Receitas e fichas técnicas: custo por unidade e preço de venda.</p>
        </div>
        {podeEscrever && (
          <Link
            to="/receitas/nova"
            className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold inline-flex items-center gap-2"
          >
            <Plus size={18} aria-hidden="true" />
            Nova receita
          </Link>
        )}
      </header>

      <div role="search" className="bg-surface rounded-card border border-border-subtle p-4 grid gap-3 md:grid-cols-[1fr_auto_auto_auto] md:items-end">
        <div className="space-y-1 min-w-0">
          <label htmlFor="receitas-busca" className={CLASSE_ROTULO}>Buscar pelo nome</label>
          <input
            id="receitas-busca"
            type="search"
            autoComplete="off"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setNumeroPagina(1);
            }}
            className={CLASSE_CAMPO}
          />
        </div>
        <div className="space-y-1 min-w-0">
          <label htmlFor="receitas-ordem" className={CLASSE_ROTULO}>Ordenar por</label>
          <select
            id="receitas-ordem"
            value={ordem}
            onChange={(e) => {
              setOrdem(e.target.value as OrdemReceitas);
              setNumeroPagina(1);
            }}
            className={CLASSE_CAMPO}
          >
            {ORDENACOES_RECEITAS.map((opcao) => (
              <option key={opcao.chave} value={opcao.chave}>{opcao.rotulo}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1 min-w-0">
          <label htmlFor="receitas-sentido" className={CLASSE_ROTULO}>Sentido</label>
          <select
            id="receitas-sentido"
            value={direcao}
            onChange={(e) => {
              setDirecao(e.target.value as Direcao);
              setNumeroPagina(1);
            }}
            className={CLASSE_CAMPO}
          >
            <option value="asc">Crescente</option>
            <option value="desc">Decrescente</option>
          </select>
        </div>
        <label className="flex items-center gap-3 min-h-11 text-sm font-bold text-text-main">
          <input
            type="checkbox"
            checked={incluirInativas}
            onChange={(e) => {
              setIncluirInativas(e.target.checked);
              setNumeroPagina(1);
            }}
            className="w-5 h-5 accent-primary"
          />
          Mostrar desativadas
        </label>
      </div>

      {conteudo}
    </div>
  );
};

export default ListaReceitas;
