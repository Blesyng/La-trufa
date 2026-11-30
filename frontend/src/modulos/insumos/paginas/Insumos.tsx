import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { TituloMarca } from '../../../componentes/marca';
import { Plus } from 'lucide-react';
import Modal from '../../../components/Modal';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { useCasca } from '../../casca/contextos';
import {
  alterarAtivoInsumo,
  listarInsumos,
  statusDoErro,
  type Insumo,
  type PaginaInsumos,
  type ParametrosListagem,
} from '../api';
import { ORDENACOES, type Direcao, type OrdemInsumos } from '../dominio';
import { useDebounce, useMediaQuery } from '../ganchos';
import {
  EXPLICACAO_EM_USO,
  MSG_EM_USO,
  MSG_ERRO_LISTA,
  mensagemDeFalhaAoAlterar,
} from '../mensagens';
import FormularioInsumo from '../componentes/FormularioInsumo';
import ListaInsumos from '../componentes/ListaInsumos';

const LIMITE_POR_PAGINA = 20;
const ATRASO_BUSCA_MS = 300;

const CLASSE_CAMPO = 'w-full min-h-11 px-4 rounded-button border border-border-subtle bg-background text-text-main';
const CLASSE_ROTULO = 'block text-sm font-bold text-text-main';
const CLASSE_BOTAO = 'min-h-11 px-5 rounded-button border border-border-subtle text-text-main font-bold disabled:opacity-60';

/** O que foi pedido à API. Mudou qualquer campo (ou houve recarga), é um pedido novo. */
interface Pedido {
  parametros: ParametrosListagem;
  recarga: number;
}

/** Resposta de um pedido. Só vale para o pedido que a produziu. */
type Resultado = { pedido: Pedido; status: 'ok'; pagina: PaginaInsumos } | { pedido: Pedido; status: 'erro' };

/** Formulário aberto: insumo null para criar, o insumo para editar. */
interface FormularioAberto {
  insumo: Insumo | null;
}

/** Tela de insumos (lista). Staff lê; owner e manager também criam, editam e desativam. */
const Insumos: React.FC = () => {
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const desktop = useMediaQuery('(min-width: 768px)');

  const [busca, setBusca] = useState('');
  const termo = useDebounce(busca, ATRASO_BUSCA_MS);
  const [numeroPagina, setNumeroPagina] = useState(1);
  const [ordem, setOrdem] = useState<OrdemInsumos>('nome');
  const [direcao, setDirecao] = useState<Direcao>('asc');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [formulario, setFormulario] = useState<FormularioAberto | null>(null);
  const [pendentes, setPendentes] = useState<number[]>([]);
  const [avisoEmUso, setAvisoEmUso] = useState<string | null>(null);

  const pedido = useMemo<Pedido>(
    () => ({
      parametros: {
        q: termo.trim() || undefined,
        page: numeroPagina,
        limit: LIMITE_POR_PAGINA,
        ordem,
        direcao,
        incluir_inativos: incluirInativos,
      },
      recarga,
    }),
    [termo, numeroPagina, ordem, direcao, incluirInativos, recarga]
  );

  // O efeito só faz a consulta; o estado muda nas callbacks da promise.
  useEffect(() => {
    let vivo = true;
    listarInsumos(pedido.parametros)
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

  // Resposta do pedido atual (null = ainda carregando). A última lista boa fica na tela
  // enquanto a nova chega, para o botão que abriu o formulário continuar no DOM.
  const atual = resultado !== null && resultado.pedido === pedido ? resultado : null;
  const ultimaLista = resultado?.status === 'ok' ? resultado.pagina : null;

  const fecharFormulario = useCallback(() => setFormulario(null), []);
  const abrirNovo = useCallback(() => setFormulario({ insumo: null }), []);
  const abrirEdicao = useCallback((insumo: Insumo) => setFormulario({ insumo }), []);
  const atualizarLista = useCallback(() => setRecarga((r) => r + 1), []);

  const aoSalvar = useCallback(
    (salvo: Insumo, criado: boolean) => {
      setFormulario(null);
      setRecarga((r) => r + 1);
      success(criado ? `${salvo.nome} cadastrado.` : `${salvo.nome} atualizado.`);
    },
    [success]
  );

  const alternarAtivo = useCallback(
    async (insumo: Insumo) => {
      const ok = await confirmar(
        insumo.ativo
          ? {
              variant: 'danger',
              title: 'Desativar insumo?',
              message: `${insumo.nome} sai da lista principal. Você pode reativá-lo depois, marcando "Mostrar inativos".`,
              confirmText: 'Sim, desativar',
              cancelText: 'Cancelar',
            }
          : {
              variant: 'default',
              title: 'Reativar insumo?',
              message: `${insumo.nome} volta para a lista principal.`,
              confirmText: 'Sim, reativar',
              cancelText: 'Cancelar',
            }
      );
      if (!ok) return;

      setAvisoEmUso(null);
      setPendentes((atuais) => [...atuais, insumo.id]);
      try {
        await alterarAtivoInsumo(insumo.id, !insumo.ativo);
        success(insumo.ativo ? `${insumo.nome} desativado.` : `${insumo.nome} reativado.`);
        setRecarga((r) => r + 1);
      } catch (erro) {
        const status = statusDoErro(erro);
        if (status === 409) {
          setAvisoEmUso(insumo.nome);
        } else {
          error(mensagemDeFalhaAoAlterar(status));
          if (status === 404) setRecarga((r) => r + 1);
        }
      } finally {
        setPendentes((atuais) => atuais.filter((id) => id !== insumo.id));
      }
    },
    [confirmar, success, error]
  );

  const aoDigitarBusca = (valor: string) => {
    setBusca(valor);
    setNumeroPagina(1);
  };

  const dados = ultimaLista;
  const totalPaginas = dados ? Math.max(1, Math.ceil(dados.total / LIMITE_POR_PAGINA)) : 1;
  const filtrando = termo.trim() !== '' || incluirInativos;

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
            <p className="text-sm text-text-main">Nenhum insumo encontrado com estes filtros.</p>
          ) : (
            <>
              <p className="text-sm text-text-main">Nenhum insumo cadastrado ainda.</p>
              {podeEscrever ? (
                <button
                  type="button"
                  onClick={abrirNovo}
                  className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold"
                >
                  Cadastrar o primeiro insumo
                </button>
              ) : (
                <p className="text-sm text-text-muted">Peça ao dono ou ao gerente para cadastrar os insumos.</p>
              )}
            </>
          )}
        </div>
      );
    }

    if (dados.items.length === 0) {
      return (
        <div className="bg-surface rounded-card border border-border-subtle p-6 space-y-3">
          <p className="text-sm text-text-main">Nenhum insumo nesta página.</p>
          <button type="button" onClick={() => setNumeroPagina(1)} className={CLASSE_BOTAO}>
            Voltar para a primeira página
          </button>
        </div>
      );
    }

    return (
      <div aria-busy={atual === null} className={atual === null ? 'opacity-60 space-y-4' : 'space-y-4'}>
        {atual === null && <p role="status" className="sr-only">Atualizando a lista</p>}
        <ListaInsumos
          itens={dados.items}
          desktop={desktop}
          podeEscrever={podeEscrever}
          pendentes={pendentes}
          onEditar={abrirEdicao}
          onAlternarAtivo={alternarAtivo}
        />
        <nav aria-label="Paginação" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-text-muted">
            Página {numeroPagina} de {totalPaginas} · {dados.total} {dados.total === 1 ? 'insumo' : 'insumos'}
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
          <TituloMarca>Insumos</TituloMarca>
          <p className="text-sm text-text-muted">Ingredientes da confeitaria, com o preço e o custo por unidade.</p>
        </div>
        {podeEscrever && (
          <button
            type="button"
            onClick={abrirNovo}
            className="min-h-11 px-5 rounded-button bg-primary text-primary-contrast font-bold inline-flex items-center gap-2"
          >
            <Plus size={18} aria-hidden="true" />
            Novo insumo
          </button>
        )}
      </header>

      <div role="search" className="bg-surface rounded-card border border-border-subtle p-4 grid gap-3 md:grid-cols-[1fr_auto_auto_auto] md:items-end">
        <div className="space-y-1">
          <label htmlFor="insumos-busca" className={CLASSE_ROTULO}>Buscar pelo nome</label>
          <input
            id="insumos-busca"
            type="search"
            autoComplete="off"
            value={busca}
            onChange={(e) => aoDigitarBusca(e.target.value)}
            className={CLASSE_CAMPO}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="insumos-ordem" className={CLASSE_ROTULO}>Ordenar por</label>
          <select
            id="insumos-ordem"
            value={ordem}
            onChange={(e) => {
              setOrdem(e.target.value as OrdemInsumos);
              setNumeroPagina(1);
            }}
            className={CLASSE_CAMPO}
          >
            {ORDENACOES.map((opcao) => (
              <option key={opcao.chave} value={opcao.chave}>{opcao.rotulo}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="insumos-sentido" className={CLASSE_ROTULO}>Sentido</label>
          <select
            id="insumos-sentido"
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
            checked={incluirInativos}
            onChange={(e) => {
              setIncluirInativos(e.target.checked);
              setNumeroPagina(1);
            }}
            className="w-5 h-5 accent-primary"
          />
          Mostrar inativos
        </label>
      </div>

      {avisoEmUso && (
        <div className="bg-surface rounded-card border border-danger p-4 space-y-2">
          <p role="alert" className="font-black text-danger">{MSG_EM_USO}</p>
          <p className="text-sm text-text-main">“{avisoEmUso}”. {EXPLICACAO_EM_USO}</p>
          <button type="button" onClick={() => setAvisoEmUso(null)} className={CLASSE_BOTAO}>
            Entendi
          </button>
        </div>
      )}

      {conteudo}

      <Modal
        open={formulario !== null}
        onClose={fecharFormulario}
        label={formulario?.insumo ? 'Editar insumo' : 'Novo insumo'}
      >
        {formulario && (
          <FormularioInsumo
            key={formulario.insumo?.id ?? 'novo'}
            insumo={formulario.insumo}
            onSalvo={aoSalvar}
            onCancelar={fecharFormulario}
            onAtualizarLista={atualizarLista}
          />
        )}
      </Modal>
    </div>
  );
};

export default Insumos;
