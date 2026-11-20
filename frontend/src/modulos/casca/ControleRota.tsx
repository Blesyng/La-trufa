import React from 'react';
import { Link } from 'react-router-dom';
import RecursoBloqueado from '../../components/RecursoBloqueado';
import { useAssinatura, useCasca } from './contextos';
import type { RotaModulo } from '../tipos';
import TelaCarregando from './TelaCarregando';
import { useTituloPagina } from './useTituloPagina';

interface ControleRotaProps {
  rota: RotaModulo;
  children: React.ReactNode;
}

/** Tela de acesso negado: explica, não redireciona em silêncio. */
export const AcessoNegado: React.FC = () => (
  <section aria-labelledby="titulo-acesso-negado" className="max-w-lg mx-auto bg-surface rounded-card border border-border-subtle p-8 text-center space-y-4">
    <h1 id="titulo-acesso-negado" className="text-2xl font-black text-text-main tracking-tight">
      Você não tem acesso a esta página
    </h1>
    <p className="text-sm text-text-muted">
      Esta área é reservada para outros perfis da loja. Se precisar dela, fale com o dono da loja.
    </p>
    <Link to="/" className="inline-flex min-h-11 items-center px-6 rounded-button bg-primary text-primary-contrast font-bold">
      Voltar para o início
    </Link>
  </section>
);

/** Confere o recurso do plano. Enquanto a assinatura não chegou, mostra o esqueleto. */
const ControleRecurso: React.FC<{ recurso: string; children: React.ReactNode }> = ({ recurso, children }) => {
  const assinatura = useAssinatura();
  const { abrirPlanos } = useCasca();

  if (assinatura.status === 'carregando') return <TelaCarregando />;

  if (assinatura.status === 'erro') {
    return (
      <section className="max-w-lg mx-auto bg-surface rounded-card border border-border-subtle p-8 text-center space-y-4">
        <h1 className="text-2xl font-black text-text-main tracking-tight">Não foi possível conferir seu plano</h1>
        <p className="text-sm text-text-muted">Tente de novo em instantes.</p>
        <button
          type="button"
          onClick={assinatura.recarregar}
          className="min-h-11 px-6 rounded-button border border-border-subtle text-text-main font-bold"
        >
          Tentar de novo
        </button>
      </section>
    );
  }

  if (assinatura.status === 'pronto' && !assinatura.temRecurso(recurso)) {
    return (
      <RecursoBloqueado
        recurso={recurso}
        planoAtual={assinatura.assinatura?.plano.nome ?? 'atual'}
        onVerPlanos={() => abrirPlanos(recurso)}
      />
    );
  }

  return <>{children}</>;
};

/**
 * Controle de uma rota protegida (dentro do layout, com usuário logado garantido).
 * Conveniência de interface: a segurança real está no backend (403 e 402 de verdade).
 */
const ControleRota: React.FC<ControleRotaProps> = ({ rota, children }) => {
  useTituloPagina(rota.titulo ?? rota.menu?.rotulo);
  const { papel } = useCasca();

  if (rota.papeis && (!papel || !rota.papeis.includes(papel))) {
    return <AcessoNegado />;
  }

  if (rota.recurso) {
    return <ControleRecurso recurso={rota.recurso}>{children}</ControleRecurso>;
  }

  return <>{children}</>;
};

export default ControleRota;
