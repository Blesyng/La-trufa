import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { BotaoPilula, CampoPilula } from '../../../componentes/marca';
import { SkeletonList } from '../../../components/ui/Skeleton';
import { listarInsumos, type Insumo } from '../api';
import { useDebounce } from '../ganchos';

interface PropsSeletorCompra {
  onEscolher: (insumo: Insumo) => void;
  onCancelar: () => void;
}

type Estado = { termo: string; status: 'ok'; itens: Insumo[] } | { termo: string; status: 'erro' };

/** Primeiro passo de "comprei algo": busca o ingrediente ou a embalagem e segue para a reposição. */
const SeletorCompra: React.FC<PropsSeletorCompra> = ({ onEscolher, onCancelar }) => {
  const [busca, setBusca] = useState('');
  const termo = useDebounce(busca, 250).trim();
  const [estado, setEstado] = useState<Estado | null>(null);

  useEffect(() => {
    let vivo = true;
    listarInsumos({ q: termo || undefined, page: 1, limit: 20, ordem: 'nome', direcao: 'asc', incluir_inativos: false })
      .then((pagina) => {
        if (vivo) setEstado({ termo, status: 'ok', itens: pagina.items });
      })
      .catch(() => {
        if (vivo) setEstado({ termo, status: 'erro' });
      });
    return () => {
      vivo = false;
    };
  }, [termo]);

  const atual = estado !== null && estado.termo === termo ? estado : null;

  return (
    <div className="space-y-4 p-6 md:p-8">
      <h2 className="font-marca text-2xl text-titulo">Qual ingrediente ou embalagem você comprou?</h2>
      <CampoPilula
        id="compra-busca"
        type="search"
        rotulo="Buscar pelo nome"
        placeholder="Ex.: leite condensado"
        icone={<Search size={20} />}
        autoComplete="off"
        autoFocus
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />
      {atual === null && <SkeletonList count={3} />}
      {atual?.status === 'erro' && (
        <p role="alert" className="text-sm font-bold text-danger">Não consegui carregar a despensa agora. Tente de novo.</p>
      )}
      {atual?.status === 'ok' && atual.itens.length === 0 && (
        <p className="text-sm text-text-main">Nada encontrado. Confira o nome ou cadastre o item na Despensa.</p>
      )}
      {atual?.status === 'ok' && atual.itens.length > 0 && (
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
          {atual.itens.map((insumo) => (
            <li key={insumo.id}>
              <button
                type="button"
                onClick={() => onEscolher(insumo)}
                className="flex min-h-12 w-full items-center rounded-pilula border-2 border-coral-claro bg-surface px-4 text-left text-sm font-bold text-text-main"
              >
                {insumo.nome}
              </button>
            </li>
          ))}
        </ul>
      )}
      <BotaoPilula variante="secundaria" seta={false} onClick={onCancelar}>Cancelar</BotaoPilula>
    </div>
  );
};

export default SeletorCompra;
