import { useEffect, useState } from 'react';
import axios from 'axios';

interface ProdutoLoja {
  id: number;
  nome: string;
  descricao: string | null;
  categoria: string;
  preco_centavos: number;
  tipo_venda: string;
}

function formatarReais(centavos: number) {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function LojaPublica() {
  const [loja, setLoja] = useState<string>('La Truffa Doces');
  const [produtos, setProdutos] = useState<ProdutoLoja[]>([]);

  useEffect(() => {
    axios
      .get('/api/loja/produtos')
      .then((r) => {
        if (r.data.loja) setLoja(r.data.loja);
        setProdutos(r.data.produtos || []);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-creme text-tinta font-sans flex flex-col">
      <header className="bg-gradient-to-r from-vinho to-vinho-escuro text-white px-5 py-6 text-center shadow-md">
        <h1 className="text-2xl font-serif font-bold">{loja}</h1>
        <p className="text-sm opacity-90 mt-1">Dindins Gourmet, Sorvetes & Doces · 100% Delivery</p>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6">
        {produtos.length === 0 ? (
          <div className="bg-creme-claro border border-coral-claro rounded-2xl p-6 text-center text-sm text-chocolate">
            Nenhum produto publicado no catálogo ainda.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {produtos.map((p) => (
              <article key={p.id} className="bg-creme-claro border border-coral-claro rounded-2xl p-4 shadow-sm flex flex-col justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-vinho">
                    {p.categoria}
                  </span>
                  <h2 className="font-serif text-lg font-bold mt-0.5">{p.nome}</h2>
                  {p.descricao && <p className="text-xs text-chocolate mt-1">{p.descricao}</p>}
                </div>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-base font-bold text-vinho">{formatarReais(p.preco_centavos)}</span>
                  <span className="text-[11px] bg-dourado/25 text-tinta px-2 py-0.5 rounded-full">
                    {p.tipo_venda === 'pronta_entrega' ? 'Pronta entrega' : 'Encomenda'}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
