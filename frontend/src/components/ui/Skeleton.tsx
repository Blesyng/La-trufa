import React from 'react';

const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`skeleton rounded-2xl ${className}`} aria-hidden="true" />
);

// Lista de cards (estoque, vendas, clientes, etiquetas)
export const SkeletonList: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div className="space-y-3" role="status" aria-label="Carregando conteúdo">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="bg-surface rounded-[2rem] border border-border-subtle p-5 flex items-center gap-4">
        <Skeleton className="w-14 h-14 rounded-2xl shrink-0" />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
        <Skeleton className="h-3 w-16" />
      </div>
    ))}
  </div>
);

// Tela completa (cabeçalho + métricas + lista) — usada nos painéis
export const SkeletonScreen: React.FC = () => (
  <div className="space-y-6" role="status" aria-label="Carregando">
    <Skeleton className="h-9 w-1/3" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
    <SkeletonList count={4} />
  </div>
);
