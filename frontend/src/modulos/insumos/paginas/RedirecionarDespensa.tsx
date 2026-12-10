import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/** Caminho antigo (/insumos) leva para a Despensa, preservando a query (ex.: ?comprar=1). */
const RedirecionarDespensa: React.FC = () => {
  const { search } = useLocation();
  return <Navigate to={`/despensa${search}`} replace />;
};

export default RedirecionarDespensa;
