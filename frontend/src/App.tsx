import { ToastProvider } from './context/ToastContext';
import { ConfirmProvider } from './context/ConfirmContext';
import { AuthProvider } from './context/AuthContext';

// Tela mínima só para provar que a base compila com os providers montados.
// As rotas reais entram depois.
const App = () => (
  <ToastProvider>
    <ConfirmProvider>
      <AuthProvider>
        <main className="min-h-screen flex items-center justify-center p-6">
          <div className="bg-surface rounded-card border border-border-subtle p-8 text-center shadow-lg max-w-sm w-full">
            <h1 className="text-3xl font-black text-primary tracking-tight">La-Doces</h1>
            <p className="mt-2 text-sm text-text-muted">Gestão para confeitaria</p>
          </div>
        </main>
      </AuthProvider>
    </ConfirmProvider>
  </ToastProvider>
);

export default App;
