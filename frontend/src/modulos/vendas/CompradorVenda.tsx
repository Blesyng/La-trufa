import { useEffect, useState } from 'react';
import { User, X } from 'lucide-react';
import { CampoPilula } from '../../componentes/marca';
import { listarClientes, type Cliente } from './api';
import { formatarTelefone } from './dominio';

interface CompradorVendaProps {
  nome: string;
  escolhido: Cliente | null;
  aoMudar: (nome: string, escolhido: Cliente | null) => void;
}

/** Quem está comprando (opcional): sugere clientes já cadastrados; nome novo é salvo ao registrar. */
export default function CompradorVenda({ nome, escolhido, aoMudar }: CompradorVendaProps) {
  const [achados, setAchados] = useState<{ termo: string; lista: Cliente[] }>({ termo: '', lista: [] });
  const termo = nome.trim();

  useEffect(() => {
    if (escolhido || termo.length < 2) return undefined;
    let vivo = true;
    const espera = window.setTimeout(() => {
      listarClientes(termo, 5)
        .then((p) => vivo && setAchados({ termo, lista: p.items }))
        .catch(() => vivo && setAchados({ termo: '', lista: [] }));
    }, 250);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
    };
  }, [termo, escolhido]);

  if (escolhido) {
    return (
      <div className="flex min-h-12 items-center justify-between gap-2 rounded-pilula border-2 border-vinho bg-surface px-4">
        <span className="min-w-0 truncate font-bold text-text-main">
          {escolhido.nome}
          {escolhido.telefone && <span className="ml-2 text-sm font-normal text-text-muted">{formatarTelefone(escolhido.telefone)}</span>}
        </span>
        <button type="button" onClick={() => aoMudar('', null)} aria-label="Trocar comprador" className="flex h-12 w-12 items-center justify-center text-titulo">
          <X aria-hidden="true" size={20} />
        </button>
      </div>
    );
  }

  const buscou = termo.length >= 2 && achados.termo === termo;
  return (
    <div className="space-y-2">
      <CampoPilula id="venda-comprador" rotulo="Nome do comprador (opcional)" icone={<User size={20} />} placeholder="Nome do comprador (opcional)" autoComplete="off" maxLength={120} value={nome} onChange={(e) => aoMudar(e.target.value, null)} />
      {buscou && achados.lista.length > 0 && (
        <ul className="space-y-1" aria-label="Clientes encontrados">
          {achados.lista.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => aoMudar(c.nome, c)} className="flex min-h-12 w-full items-center justify-between gap-2 rounded-pilula bg-creme-claro px-4 text-left text-sm font-bold text-vinho-escuro">
                <span className="truncate">{c.nome}</span>
                <span className="shrink-0 font-normal">{formatarTelefone(c.telefone)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {buscou && achados.lista.length === 0 && <p className="px-3 text-xs text-text-muted">Cliente novo: será salvo em Clientes ao registrar.</p>}
    </div>
  );
}
