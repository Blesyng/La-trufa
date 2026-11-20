import React from 'react';
import { Link } from 'react-router-dom';

// Página 404. Fica fora do layout para funcionar com ou sem sessão.
const NaoEncontrada: React.FC = () => (
  <main aria-label="Página não encontrada" className="min-h-screen flex items-center justify-center p-6 bg-background text-text-main">
    <section aria-labelledby="titulo-404" className="bg-surface rounded-card border border-border-subtle p-8 text-center max-w-sm w-full space-y-4">
      <h1 id="titulo-404" className="text-2xl font-black tracking-tight">Página não encontrada</h1>
      <p className="text-sm text-text-muted">O endereço que você abriu não existe ou foi mudado.</p>
      <Link to="/" className="inline-flex min-h-11 items-center px-6 rounded-button bg-primary text-primary-contrast font-bold">
        Ir para o início
      </Link>
    </section>
  </main>
);

export default NaoEncontrada;
