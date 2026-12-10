import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Search, Snowflake, Wheat } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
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
import { useDebounce } from '../ganchos';
import { EXPLICACAO_EM_USO, MSG_EM_USO, MSG_ERRO_LISTA, mensagemDeFalhaAoAlterar } from '../mensagens';
import EstoqueDindin from '../componentes/EstoqueDindin';
import FormularioInsumo from '../componentes/FormularioInsumo';
import ListaInsumos from '../componentes/ListaInsumos';
import ModalReposicao from '../componentes/ModalReposicao';

const LIMITE_POR_PAGINA = 100;
const ATRASO_BUSCA_MS = 300;

type AbaDespensa = 'despensa' | 'dindin';
type Filtro = 'todos' | 'ingrediente' | 'embalagem' | 'utensilio' | 'baixo';
const FILTROS: readonly { chave: Filtro; rotulo: string }[] = [
  { chave: 'todos', rotulo: 'Tudo' },
  { chave: 'ingrediente', rotulo: 'Ingredientes' },
  { chave: 'embalagem', rotulo: 'Embalagens' },
  { chave: 'utensilio', rotulo: 'Utensílios' },
  { chave: 'baixo', rotulo: '⚠️ Estoque Baixo' },
];

/** O que foi pedido à API. Mudou qualquer campo (ou houve recarga), é um pedido novo. */
interface Pedido {
  parametros: ParametrosListagem;
  recarga: number;
}

/** Resposta de um pedido. Só vale para o pedido que a produziu. */
type Resultado = { pedido: Pedido; status: 'ok'; pagina: PaginaInsumos } | { pedido: Pedido; status: 'erro' };

/** Despensa: ingredientes, embalagens, utensílios e estoque de dindin pronto no freezer. Staff lê; owner e manager editam. */
const Insumos: React.FC = () => {
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const confirmar = useConfirm();
  const { success, error } = useToast();

  const [aba, setAba] = useState<AbaDespensa>('despensa');
  const [busca, setBusca] = useState('');
  const termo = useDebounce(busca, ATRASO_BUSCA_MS);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [formulario, setFormulario] = useState<{ insumo: Insumo | null } | null>(null);
  const [reposicao, setReposicao] = useState<Insumo | null>(null);
  const [pendentes, setPendentes] = useState<number[]>([]);
  const [avisoEmUso, setAvisoEmUso] = useState<string | null>(null);

  const pedido = useMemo<Pedido>(
    () => ({
      parametros: {
        q: termo.trim() || undefined,
        page: 1,
        limit: LIMITE_POR_PAGINA,
        ordem: 'nome',
        direcao: 'asc',
        incluir_inativos: incluirInativos,
        ...(filtro === 'ingrediente' || filtro === 'embalagem' || filtro === 'utensilio' ? { tipo: filtro } : {}),
        ...(filtro === 'baixo' ? { estoque_baixo: true } : {}),
      },
      recarga,
    }),
    [termo, filtro, incluirInativos, recarga]
  );

  // O efeito só faz a consulta quando a aba Despensa está ativa; o estado muda nas callbacks da promise.
  useEffect(() => {
    if (aba !== 'despensa') return;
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
  }, [aba, pedido]);

  const atual = resultado !== null && resultado.pedido === pedido ? resultado : null;
  const dados = resultado?.status === 'ok' ? resultado.pagina : null;

  const fecharFormulario = useCallback(() => setFormulario(null), []);
  const fecharReposicao = useCallback(() => setReposicao(null), []);
  const atualizarLista = useCallback(() => setRecarga((r) => r + 1), []);

  const aoSalvar = useCallback(
    (salvo: Insumo, criado: boolean) => {
      setFormulario(null);
      setRecarga((r) => r + 1);
      success(criado ? `${salvo.nome} cadastrado.` : `${salvo.nome} atualizado.`);
    },
    [success]
  );

  const aoReporSalvo = useCallback(() => {
    setReposicao(null);
    setRecarga((r) => r + 1);
  }, []);

  const alternarAtivo = useCallback(
    async (insumo: Insumo) => {
      const ok = await confirmar(
        insumo.ativo
          ? {
              variant: 'danger',
              title: 'Desativar item?',
              message: `${insumo.nome} sai da lista principal. Você pode reativá-lo depois, marcando "Mostrar desativados".`,
              confirmText: 'Sim, desativar',
              cancelText: 'Cancelar',
            }
          : {
              variant: 'default',
              title: 'Reativar item?',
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

  const quantosBaixos = dados?.items.filter((i) => i.estoque_baixo).length ?? 0;
  const filtrando = termo.trim() !== '' || incluirInativos || filtro !== 'todos';

  const conteudo = (() => {
    if (atual?.status === 'erro') {
      return (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{MSG_ERRO_LISTA}</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={atualizarLista}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      );
    }
    if (dados === null) return <SkeletonList count={4} />;
    if (dados.items.length === 0) {
      return (
        <CartaoMarca className="space-y-3">
          {filtrando ? (
            <p className="text-sm text-text-main">Nada encontrado com estes filtros.</p>
          ) : (
            <>
              <p className="text-sm text-text-main">A despensa está vazia. Comece pelo leite condensado, o creme de leite e o saquinho.</p>
              {podeEscrever ? (
                <BotaoPilula onClick={() => setFormulario({ insumo: null })}>Cadastrar o primeiro item</BotaoPilula>
              ) : (
                <p className="text-sm text-text-muted">Peça ao dono ou ao gerente para cadastrar os itens.</p>
              )}
            </>
          )}
        </CartaoMarca>
      );
    }
    return (
      <div aria-busy={atual === null} className={atual === null ? 'space-y-3 opacity-60' : 'space-y-3'}>
        {atual === null && <p role="status" className="sr-only">Atualizando a lista</p>}
        <ListaInsumos
          itens={dados.items}
          podeEscrever={podeEscrever}
          pendentes={pendentes}
          onRepor={(insumo) => setReposicao(insumo)}
          onEditar={(insumo) => setFormulario({ insumo })}
          onAlternarAtivo={alternarAtivo}
        />
        <p className="text-center text-sm text-text-muted">
          {dados.total} {dados.total === 1 ? 'item' : 'itens'}
        </p>
      </div>
    );
  })();

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Despensa</TituloMarca>
        <p className="text-sm text-text-muted">Ingredientes, embalagens, utensílios e estoque de dindin pronto no freezer.</p>
      </header>

      <div role="group" aria-label="Escolher seção da despensa" className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={aba === 'despensa'}
          onClick={() => setAba('despensa')}
          className={`flex min-h-12 items-center justify-center gap-2 rounded-pilula border-2 px-3 text-sm font-extrabold ${
            aba === 'despensa' ? 'border-vinho bg-vinho text-white shadow-marca' : 'border-coral-claro bg-surface text-text-main'
          }`}
        >
          <Wheat size={18} aria-hidden="true" />
          <span>Despensa (Insumos)</span>
        </button>
        <button
          type="button"
          aria-pressed={aba === 'dindin'}
          onClick={() => setAba('dindin')}
          className={`flex min-h-12 items-center justify-center gap-2 rounded-pilula border-2 px-3 text-sm font-extrabold ${
            aba === 'dindin' ? 'border-vinho bg-vinho text-white shadow-marca' : 'border-coral-claro bg-surface text-text-main'
          }`}
        >
          <Snowflake size={18} aria-hidden="true" />
          <span>Estoque de Dindin</span>
        </button>
      </div>

      {aba === 'dindin' ? (
        <EstoqueDindin podeEscrever={podeEscrever} />
      ) : (
        <>
          {quantosBaixos > 0 && filtro !== 'baixo' && (
            <button
              type="button"
              onClick={() => setFiltro('baixo')}
              className="flex min-h-12 w-full items-center gap-3 rounded-card border-2 border-danger bg-surface px-4 text-left text-sm font-extrabold text-text-main"
            >
              <AlertTriangle size={20} aria-hidden="true" className="shrink-0 text-danger" />
              <span>
                ⚠️ {quantosBaixos} {quantosBaixos === 1 ? 'item com' : 'itens com'} Estoque Baixo. Toque para ver.
              </span>
            </button>
          )}

          {podeEscrever && (
            <BotaoPilula icone={<Plus size={20} aria-hidden="true" />} onClick={() => setFormulario({ insumo: null })}>
              Novo item
            </BotaoPilula>
          )}

          <div role="search" className="space-y-3">
            <CampoPilula
              id="despensa-busca"
              type="search"
              rotulo="Buscar pelo nome"
              placeholder="Buscar na despensa"
              icone={<Search size={20} />}
              autoComplete="off"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <div role="group" aria-label="Filtrar a despensa" className="flex flex-wrap gap-2">
              {FILTROS.map((opcao) => (
                <button
                  key={opcao.chave}
                  type="button"
                  aria-pressed={filtro === opcao.chave}
                  onClick={() => setFiltro(opcao.chave)}
                  className={`min-h-12 rounded-pilula border-2 px-4 text-sm font-bold ${
                    filtro === opcao.chave ? 'border-vinho bg-vinho text-white' : 'border-coral-claro bg-surface text-text-main'
                  }`}
                >
                  {opcao.rotulo}
                </button>
              ))}
            </div>
            <label className="flex min-h-12 items-center gap-3 px-2 text-sm font-bold text-text-main">
              <input
                type="checkbox"
                checked={incluirInativos}
                onChange={(e) => setIncluirInativos(e.target.checked)}
                className="h-5 w-5 accent-vinho"
              />
              Mostrar desativados
            </label>
          </div>

          {avisoEmUso && (
            <CartaoMarca className="space-y-2 border-danger">
              <p role="alert" className="font-black text-danger">{MSG_EM_USO}</p>
              <p className="text-sm text-text-main">“{avisoEmUso}”. {EXPLICACAO_EM_USO}</p>
              <BotaoPilula variante="secundaria" seta={false} onClick={() => setAvisoEmUso(null)}>Entendi</BotaoPilula>
            </CartaoMarca>
          )}

          {conteudo}
        </>
      )}

      <Modal
        open={formulario !== null}
        onClose={fecharFormulario}
        label={formulario?.insumo ? 'Editar item' : 'Novo item da despensa'}
        posicao="baixo"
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

      <Modal
        open={reposicao !== null}
        onClose={fecharReposicao}
        label={reposicao ? `Comprar ou repor ${reposicao.nome}` : 'Comprar ou repor'}
        posicao="baixo"
      >
        {reposicao && (
          <ModalReposicao
            key={reposicao.id}
            insumo={reposicao}
            onSalvo={aoReporSalvo}
            onCancelar={fecharReposicao}
          />
        )}
      </Modal>
    </div>
  );
};

export default Insumos;
