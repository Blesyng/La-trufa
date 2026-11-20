import { useLocation } from 'react-router-dom';

// Componente de teste: mostra o caminho atual do roteador em `data-testid="local"`.
// Fica em arquivo próprio porque o react-refresh exige que arquivo de componente
// exporte só componentes.
export default function LocalAtualTeste() {
  const local = useLocation();
  return <p data-testid="local">{local.pathname + local.search}</p>;
}
