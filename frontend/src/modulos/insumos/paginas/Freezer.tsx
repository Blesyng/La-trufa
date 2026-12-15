import React from 'react';
import { TituloMarca } from '../../../componentes/marca';
import { useCasca } from '../../casca/contextos';
import EstoqueDindin from '../componentes/EstoqueDindin';
import PermitirSemInsumo from '../componentes/PermitirSemInsumo';

/** Prontos no freezer (dindin, bolo de pote, brownie). Staff lança produção; perda, ajuste e mínimo ficam com a gestão. */
const Freezer: React.FC = () => {
  const { papel } = useCasca();
  const gestao = papel === 'owner' || papel === 'manager';
  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <TituloMarca>Prontos no freezer</TituloMarca>
        <p className="text-sm text-text-muted">O que já está pronto e guardado. Toque em Produzi quando fizer mais.</p>
      </header>
      <EstoqueDindin podeEscrever={gestao} podeProduzir />
      {papel === 'owner' && <PermitirSemInsumo />}
    </div>
  );
};

export default Freezer;
