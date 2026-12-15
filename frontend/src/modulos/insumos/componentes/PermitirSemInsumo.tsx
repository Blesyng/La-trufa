import React, { useEffect, useState } from 'react';
import { useToast } from '../../../context/ToastContextValue';
import { mensagemDeErro } from '../../../utils/apiError';
import { lerPermiteNegativo, salvarPermiteNegativo } from '../api';

/**
 * Vender ou produzir mesmo quando a Despensa diz que falta insumo (só a dona). Desligado, a venda sem
 * estoque é recusada; ligado, ela passa e o saldo do insumo fica negativo até a contagem ser acertada.
 */
const PermitirSemInsumo: React.FC = () => {
  const { success, error } = useToast();
  const [permite, setPermite] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let vivo = true;
    // Sem a leitura não dá para saber o estado atual: a opção só não aparece.
    lerPermiteNegativo().then((v) => vivo && setPermite(v)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  if (permite === null) return null;

  const mudar = async (valor: boolean) => {
    setSalvando(true);
    try {
      setPermite(await salvarPermiteNegativo(valor));
      success(valor ? 'Agora a venda passa mesmo faltando insumo.' : 'A venda volta a ser recusada quando falta insumo.');
    } catch (e) {
      error(mensagemDeErro(e, 'Não foi possível salvar.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <label className="flex min-h-12 items-start gap-3 rounded-card border border-border-subtle bg-surface p-4 text-sm text-text-main">
      <input
        type="checkbox"
        checked={permite}
        disabled={salvando}
        onChange={(e) => void mudar(e.target.checked)}
        aria-describedby="dica-sem-insumo"
        aria-label="Vender mesmo faltando insumo na Despensa"
        className="mt-0.5 h-5 w-5 shrink-0 accent-vinho"
      />
      <span className="space-y-1">
        <span className="block font-bold">Vender mesmo faltando insumo na Despensa</span>
        <span id="dica-sem-insumo" className="block text-text-muted">
          Ligue se a contagem da Despensa não está em dia. O saldo pode ficar negativo até você acertar.
        </span>
      </span>
    </label>
  );
};

export default PermitirSemInsumo;
