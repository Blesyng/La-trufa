import { lazy, Suspense, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BrilhoDourado, TituloMarca } from '../../../componentes/marca';
import Ajustes from '../painel/Ajustes';
import Codigos from '../painel/Codigos';
import Insights from '../painel/Insights';
import Premio from '../painel/Premio';

// A impressão (QR, pôster, etiquetas) é a parte mais pesada: só carrega quando a aba abre.
const Imprimir = lazy(() => import('../impressao/Imprimir'));

const ABAS = [
  { id: 'premio', rotulo: 'Entregar prêmio' },
  { id: 'codigos', rotulo: 'Códigos' },
  { id: 'resumo', rotulo: 'Resumo' },
  { id: 'imprimir', rotulo: 'Imprimir' },
  { id: 'ajustes', rotulo: 'Ajustes' },
] as const;

type IdAba = (typeof ABAS)[number]['id'];

export default function FidelidadePainel() {
  // Contrato: /fidelidade-painel?aba=premio abre direto em "Entregar prêmio" (o Vender linka para cá).
  const [params] = useSearchParams();
  const abaDaUrl = ABAS.find((a) => a.id === params.get('aba'))?.id;
  const [aba, setAba] = useState<IdAba>(abaDaUrl ?? 'premio');
  // Muda quando algo muda em outra aba (ajuste de selo, código novo), para as listas recarregarem.
  const [versao, setVersao] = useState(0);
  const mudou = () => setVersao((v) => v + 1);

  // Link antigo da aba Selos: os selos agora ficam na ficha de cada cliente.
  if (params.get('aba') === 'selos') return <Navigate to="/clientes?filtro=cartao" replace />;

  const aoTeclar = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const prox = ABAS[(i + (e.key === 'ArrowRight' ? 1 : ABAS.length - 1)) % ABAS.length];
    setAba(prox.id);
    document.getElementById(`aba-${prox.id}`)?.focus();
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <header className="flex items-center gap-2">
        <BrilhoDourado tamanho={30} />
        <TituloMarca como="h1" tamanho="lg">Cartão Fidelidade</TituloMarca>
      </header>

      <div role="tablist" aria-label="Seções da fidelidade" className="grid grid-cols-3 gap-2">
        {ABAS.map((a, i) => (
          <button
            key={a.id}
            id={`aba-${a.id}`}
            role="tab"
            type="button"
            aria-selected={aba === a.id}
            aria-controls={`painel-${a.id}`}
            tabIndex={aba === a.id ? 0 : -1}
            onClick={() => setAba(a.id)}
            onKeyDown={(e) => aoTeclar(e, i)}
            className={`min-h-12 rounded-pilula px-2 text-sm font-bold leading-tight transition ${aba === a.id ? 'bg-vinho text-white shadow-marca' : 'border-2 border-coral-claro bg-surface text-titulo'}`}
          >
            {a.rotulo}
          </button>
        ))}
      </div>

      <p className="text-sm text-text-muted">
        Selos, compras e gostos de cada pessoa ficam em <Link to="/clientes?filtro=cartao" className="font-bold text-titulo underline">Clientes</Link>.
      </p>

      <div role="tabpanel" id={`painel-${aba}`} aria-labelledby={`aba-${aba}`}>
        {aba === 'premio' && <Premio />}
        {aba === 'codigos' && <Codigos aoMudar={mudou} />}
        {aba === 'resumo' && <Insights key={versao} />}
        {aba === 'imprimir' && (
          <Suspense fallback={<p role="status" className="p-4 text-center text-sm text-text-muted">Carregando...</p>}>
            <Imprimir />
          </Suspense>
        )}
        {aba === 'ajustes' && <Ajustes versao={versao} aoMudar={mudou} />}
      </div>
    </div>
  );
}
