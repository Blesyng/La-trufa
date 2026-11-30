import React from 'react';
import { Navigate } from 'react-router-dom';

/** Caminho antigo (/insumos) leva para a Despensa. */
const RedirecionarDespensa: React.FC = () => <Navigate to="/despensa" replace />;

export default RedirecionarDespensa;
