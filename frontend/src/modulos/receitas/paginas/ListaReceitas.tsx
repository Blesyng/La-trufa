import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { BotaoPilula, CampoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { useConfirm } from '../../../context/ConfirmContextValue';
import { useToast } from '../../../context/ToastContextValue';
import { useCasca } from '../../casca/contextos';
import { desativarReceita, duplicarReceita, listarReceitas, statusDoErro, type ReceitaResumo } from '../api';
import { CATEGORIAS } from '../dominio';
import { custoParaExibir, rendimentoParaExibir } from '../formatacao';
import { MSG_CUSTO_MUDOU, MSG_ERRO_LISTA, mensagemDeFalhaAoAlterar } from '../mensagens';

// Receitas em cartões, agrupadas por categoria (Dindins, Trufas, Bolos, Sorvetes).
// Staff lê; owner e manager criam, editam, duplicam e desativam.

const CLASSE_ACAO =
  'inline-flex min-h-12 flex-1 items-center justify-center rounded-pilula border-2 border-coral-claro bg-surface px-4 text-sm font-bold text-text-main disabled:opacity-60';

const ListaReceitas: React.FC = () => {
  const { papel } = useCasca();
  const podeEscrever = papel === 'owner' || papel === 'manager';
  const confirmar = useConfirm();
  const { success, error } = useToast();
  const [busca, setBusca] = useState('');
  const [receitas, setReceitas] = useState<ReceitaResumo[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [pendentes, setPendentes] = useState<number[]>([]);

  useEffect(() => {
    const controle = new AbortController();
    listarReceitas({ page: 1, limit: 100, ordem: 'nome', direcao: 'asc', incluir_inativos: false }, controle.signal)
      .then((pagina) => {
        setReceitas(pagina.items);
        setFalhou(false);
      })
      .catch(() => {
        if (!controle.signal.aborted) setFalhou(true);
      });
    return () => controle.abort();
  }, [recarga]);

  const grupos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const visiveis = (receitas ?? []).filter((r) => termo === '' || r.nome.toLowerCase().includes(termo));
    const ordem = [...CATEGORIAS, 'Outros'];
    return ordem
      .map((categoria) => ({ categoria, itens: visiveis.filter((r) => (ordem.includes(r.categoria) ? r.categoria : 'Outros') === categoria) }))
      .filter((g) => g.itens.length > 0);
  }, [receitas, busca]);

  const marcar = (id: number, ligado: boolean) =>
    setPendentes((atuais) => (ligado ? [...atuais, id] : atuais.filter((x) => x !== id)));

  const duplicar = useCallback(
    async (r: ReceitaResumo) => {
      marcar(r.id, true);
      try {
        const copia = await duplicarReceita(r.id);
        success(`${copia.nome} criada.`);
        setRecarga((n) => n + 1);
      } catch (e) {
        error(mensagemDeFalhaAoAlterar(statusDoErro(e)));
      } finally {
        marcar(r.id, false);
      }
    },
    [success, error]
  );

  const desativar = useCallback(
    async (r: ReceitaResumo) => {
      const ok = await confirmar({
        variant: 'danger',
        title: 'Desativar receita?',
        message: `${r.nome} sai da lista. Você pode reativá-la depois pelo suporte; os sabores ligados a ela continuam guardados.`,
        confirmText: 'Sim, desativar',
        cancelText: 'Cancelar',
      });
      if (!ok) return;
      marcar(r.id, true);
      try {
        await desativarReceita(r.id);
        success(`${r.nome} desativada.`);
        setRecarga((n) => n + 1);
      } catch (e) {
        error(mensagemDeFalhaAoAlterar(statusDoErro(e)));
      } finally {
        marcar(r.id, false);
      }
    },
    [confirmar, success, error]
  );

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Receitas</TituloMarca>
        <p className="text-sm text-text-muted">Quanto custa fazer cada receita, ingredientes, embalagem e seu tempo.</p>
      </header>

      {podeEscrever && (
        <BotaoPilula to="/receitas/nova" icone={<Plus size={20} aria-hidden="true" />}>Nova receita</BotaoPilula>
      )}

      <CampoPilula
        id="receitas-busca"
        type="search"
        rotulo="Buscar receita"
        placeholder="Buscar receita"
        icone={<Search size={20} />}
        autoComplete="off"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />

      {falhou && (
        <CartaoMarca className="space-y-3">
          <p role="alert" className="text-sm font-bold text-text-main">{MSG_ERRO_LISTA}</p>
          <BotaoPilula variante="secundaria" seta={false} onClick={() => setRecarga((n) => n + 1)}>Tentar de novo</BotaoPilula>
        </CartaoMarca>
      )}
      {receitas === null && !falhou && <SkeletonList count={3} />}
      {receitas !== null && receitas.length === 0 && (
        <CartaoMarca className="space-y-2">
          <p className="text-sm text-text-main">Nenhuma receita ainda.</p>
          <p className="text-sm text-text-muted">Cadastre os ingredientes na Despensa e monte a primeira receita.</p>
        </CartaoMarca>
      )}
      {receitas !== null && receitas.length > 0 && grupos.length === 0 && (
        <p className="text-sm text-text-muted">Nenhuma receita com este nome.</p>
      )}

      {grupos.map((grupo) => (
        <section key={grupo.categoria} aria-label={grupo.categoria} className="space-y-3">
          <TituloMarca como="h2" tamanho="md">{grupo.categoria}</TituloMarca>
          <ul className="space-y-3">
            {grupo.itens.map((r) => (
              <li key={r.id}>
                <CartaoMarca como="article" compacto aria-label={r.nome} className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="break-words text-base font-extrabold text-text-main">{r.nome}</h3>
                      <p className="text-xs font-bold text-text-muted">
                        Rende {rendimentoParaExibir(r.rendimento_unidades)}
                        {r.validade_dias ? ` · validade ${r.validade_dias} dias` : ''}
                      </p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="block text-xs font-bold text-text-muted">Custo por unidade</span>
                      <span className="font-marca text-2xl text-titulo">{custoParaExibir(r.custo_unitario_ultimo_centavos)}</span>
                    </p>
                  </div>
                  {r.custo_mudou && (
                    <p role="status" className="inline-flex items-center gap-2 rounded-pilula bg-danger px-3 py-1.5 text-xs font-extrabold text-danger-contrast">
                      <AlertTriangle size={14} aria-hidden="true" className="shrink-0" />
                      {MSG_CUSTO_MUDOU}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Link to={`/receitas/${r.id}`} className={CLASSE_ACAO} aria-label={`${podeEscrever ? 'Editar' : 'Ver'} ${r.nome}`}>
                      {podeEscrever ? 'Editar' : 'Ver'}
                    </Link>
                    {podeEscrever && (
                      <Link to={`/sabores/novo?receita=${r.id}`} className={CLASSE_ACAO} aria-label={`Criar sabor com ${r.nome}`}>
                        Criar sabor
                      </Link>
                    )}
                  </div>
                  {podeEscrever && (
                    <div className="flex gap-2">
                      <button type="button" disabled={pendentes.includes(r.id)} onClick={() => void duplicar(r)} className={CLASSE_ACAO} aria-label={`Duplicar ${r.nome}`}>
                        Duplicar
                      </button>
                      <button type="button" disabled={pendentes.includes(r.id)} onClick={() => void desativar(r)} className={CLASSE_ACAO} aria-label={`Desativar ${r.nome}`}>
                        Desativar
                      </button>
                    </div>
                  )}
                </CartaoMarca>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

export default ListaReceitas;
