import { useState } from 'react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
import Modal from '../../../components/Modal';
import { diagnosticarBluetooth } from '../impressao/impressoraTermica';
import { Estado } from '../painel/ui';
import { useCarga } from '../painel/useCarga';
import { listarLotes } from './api';
import EtiquetasLote from './EtiquetasLote';

const diaBr = (iso: string) => iso.split('-').reverse().join('/');

/** Aba Imprimir: lotes já produzidos (reimprimir, ver quem comprou) e diagnóstico da impressora. */
export default function LotesRecentes() {
  const { dados, erro, carregando, recarregar } = useCarga(listarLotes);
  const [aberto, setAberto] = useState<number | null>(null);
  const [diagnostico, setDiagnostico] = useState('');
  const [erroDiag, setErroDiag] = useState('');

  const diagnosticar = async () => {
    setErroDiag('');
    setDiagnostico('');
    try {
      setDiagnostico(await diagnosticarBluetooth());
    } catch (e) {
      const nome = (e as { name?: string }).name;
      setErroDiag(nome === 'NotFoundError' ? 'Nenhum aparelho foi escolhido.' : e instanceof Error ? e.message : 'Não foi possível ler a impressora.');
    }
  };

  return (
    <CartaoMarca como="div" className="space-y-3">
      <TituloMarca como="h2" tamanho="sm">Etiquetas dos lotes</TituloMarca>
      <p className="text-xs text-text-muted">Para criar um lote, abra o Freezer, toque em Produzi e deixe marcado “Gerar etiquetas”.</p>
      <Estado carregando={carregando} erro={erro} vazio={dados?.length === 0 && 'Nenhum lote com etiquetas ainda.'}>
        <ul className="max-h-96 space-y-2 overflow-y-auto">
          {dados?.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => setAberto(l.id)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border-2 border-coral-claro bg-surface px-4 py-2 text-left">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold">{l.sabor_nome}</span>
                  <span className="block text-xs text-text-muted">{l.codigo_lote} · vence {diaBr(l.validade_em)}</span>
                </span>
                <span className="shrink-0 text-right text-xs font-bold text-titulo">{l.cadastrados ?? 0} de {l.quantidade}<span className="block font-semibold text-text-muted">cadastradas</span></span>
              </button>
            </li>
          ))}
        </ul>
      </Estado>
      <button type="button" onClick={() => void diagnosticar()} className="min-h-12 w-full rounded-pilula border border-border-subtle bg-background px-4 text-sm font-bold text-text-muted">
        Testar Bluetooth da impressora
      </button>
      {diagnostico && (
        <div className="space-y-1">
          <p className="text-xs text-text-muted">Copie este texto e envie para o suporte:</p>
          <pre aria-label="Resultado do diagnóstico" className="select-all whitespace-pre-wrap break-all rounded-2xl bg-creme-claro p-3 text-xs text-tinta">{diagnostico}</pre>
        </div>
      )}
      {erroDiag && <p role="alert" className="text-sm font-bold text-danger">{erroDiag}</p>}
      <Modal open={aberto !== null} onClose={() => { setAberto(null); recarregar(); }} label="Etiquetas do lote" posicao="baixo">
        {aberto !== null && <div className="p-6 md:p-8"><EtiquetasLote loteId={aberto} /></div>}
      </Modal>
    </CartaoMarca>
  );
}
