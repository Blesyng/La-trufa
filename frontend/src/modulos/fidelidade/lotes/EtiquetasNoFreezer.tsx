import { useState } from 'react';
import { Snowflake } from 'lucide-react';
import { BotaoPilula, CartaoMarca, TituloMarca } from '../../../componentes/marca';
import { diagnosticarBluetooth } from '../impressao/impressoraTermica';

/** Aba Imprimir: atalho para as etiquetas (no Freezer) e diagnóstico da impressora. */
export default function EtiquetasNoFreezer() {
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
      <p className="text-sm text-text-muted">Ficam no Freezer: escolha o sabor e toque em Etiquetas.</p>
      <BotaoPilula to="/freezer" icone={<Snowflake size={20} aria-hidden="true" />}>Ir para o Freezer</BotaoPilula>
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
    </CartaoMarca>
  );
}
