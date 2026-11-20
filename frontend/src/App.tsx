import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { AuthProvider } from './context/AuthContext';
import { RotasApp } from './modulos/casca/RotasApp';
import { ROTAS_DESCOBERTAS } from './modulos/casca/rotasDescobertas';

// Raiz do aplicativo: providers, roteador e as rotas descobertas em modulos/*/rotas.tsx.
// Um módulo novo aparece aqui só criando a pasta e o rotas.tsx.
const App = () => (
  <ToastProvider>
    <ConfirmProvider>
      <AuthProvider>
        <BrowserRouter>
          <RotasApp rotas={ROTAS_DESCOBERTAS} />
        </BrowserRouter>
      </AuthProvider>
    </ConfirmProvider>
  </ToastProvider>
);

export default App;
