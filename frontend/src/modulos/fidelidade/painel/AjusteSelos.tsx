import { useState, type FormEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { BotaoPilula } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { ajustarSelos, type Lead } from '../api';
import { classeCampo } from './ui';

/** Dar ou tirar selos de um cliente. O motivo é obrigatório e fica no histórico. */
export default function AjusteSelos({ leads, clienteId, aoAjustar }: { leads: Lead[]; clienteId?: number; aoAjustar: () => void }) {
  const [escolhido, setEscolhido] = useState<number | ''>(clienteId ?? '');
  const [delta, setDelta] = useState(1);
  const [motivo, setMotivo] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!escolhido) return setMsg({ ok: false, texto: 'Escolha o cliente.' });
    if (motivo.trim().length < 3) return setMsg({ ok: false, texto: 'Escreva o motivo do ajuste.' });
    setEnviando(true);
    try {
      await ajustarSelos(Number(escolhido), delta, motivo.trim());
      setMsg({ ok: true, texto: `Pronto: ${delta > 0 ? '+' : ''}${delta} selo(s) registrado(s).` });
      setMotivo('');
      aoAjustar();
    } catch (err) {
      setMsg({ ok: false, texto: mensagemDeErro(err, 'Não foi possível ajustar.') });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} className="space-y-3" noValidate>
      {clienteId === undefined && (
        <label className="block">
          <span className="sr-only">Cliente</span>
          <select value={escolhido} onChange={(e) => setEscolhido(e.target.value ? Number(e.target.value) : '')} className={classeCampo}>
            <option value="">Escolha o cliente</option>
            {leads.map((l) => (
              <option key={l.id} value={l.id}>{l.nome} ({l.selos_atuais} selos)</option>
            ))}
          </select>
        </label>
      )}
      <div className="flex items-center justify-center gap-4">
        <button type="button" aria-label="Tirar um selo" onClick={() => setDelta((d) => (d - 1 === 0 ? -1 : d - 1))} className="flex size-12 items-center justify-center rounded-full bg-coral-claro text-titulo"><Minus /></button>
        <output aria-live="polite" className="min-w-16 text-center font-marca text-3xl text-titulo">{delta > 0 ? `+${delta}` : delta}</output>
        <button type="button" aria-label="Dar um selo" onClick={() => setDelta((d) => (d + 1 === 0 ? 1 : d + 1))} className="flex size-12 items-center justify-center rounded-full bg-vinho text-white"><Plus /></button>
      </div>
      <label className="block">
        <span className="sr-only">Motivo do ajuste</span>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (obrigatório)" maxLength={200} className={classeCampo} />
      </label>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${msg.ok ? 'text-titulo' : 'text-danger'}`}>{msg.texto}</p>}
      <BotaoPilula type="submit" seta={false} carregando={enviando} textoCarregando="Salvando...">Registrar ajuste</BotaoPilula>
    </form>
  );
}
