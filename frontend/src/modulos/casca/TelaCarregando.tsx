import React from 'react';
import { SkeletonScreen } from '../../components/ui/Skeleton';

// Enquanto a sessão ou o módulo carrega: esqueleto no lugar da tela. Nunca a tela de login.
const TelaCarregando: React.FC = () => (
  <div className="p-4 md:p-8 max-w-5xl mx-auto">
    <SkeletonScreen />
  </div>
);

export default TelaCarregando;
