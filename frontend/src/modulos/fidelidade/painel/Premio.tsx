import { useState, type FormEvent } from 'react';
import { BotaoPilula, CartaoMarca } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { darBaixaResgate, listarResgates } from '../api';
import { dataHora, exibirWhatsapp } from '../formatacao';
import { Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

export default function Premio() {
  const { dados, erro, carregando, recarregar } = useCarga(listarResgates);
  const [codigo, setCodigo] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);

  const baixar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await darBaixaResgate(codigo);
      setMsg({ ok: true, texto: `Prêmio entregue a ${r.nome}: ${r.descricao_premio}.` });
      setCodigo('');
      recarregar();
    } catch (err) {
      setMsg({ ok: false, texto: mensagemDeErro(err, 'Não foi possível entregar o prêmio.') });
    }
  };
  const abertos = (dados ?? []).filter((r) => !r.usado_em);

  return (
    <CartaoMarca como="div">
      <h3 className="font-marca text-xl text-titulo">Entregar prêmio</h3>
      <p className="mb-3 text-xs text-text-muted">O cliente mostra o código de 6 caracteres. Digite aqui para entregar o prêmio (uso único).</p>
      <form onSubmit={baixar} className="flex flex-col gap-3 sm:flex-row">
        <label className="flex-1"><span className="sr-only">Código de resgate</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="Código de 6 caracteres" autoCapitalize="characters" className={`${classeCampo} text-center font-codigo font-extrabold tracking-widest tabular-nums`} />
        </label>
        <BotaoPilula type="submit" seta={false} disabled={codigo.length !== 6}>Entregar</BotaoPilula>
      </form>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-sm font-semibold ${msg.ok ? 'text-titulo' : 'text-danger'}`}>{msg.texto}</p>}
      <Estado carregando={carregando} erro={erro}>
        {abertos.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm" aria-label="Prêmios aguardando retirada">
            {abertos.map((r) => (
              <li key={r.id}>
                <strong>{r.nome}</strong> ({exibirWhatsapp(r.whatsapp)}) · <span className="font-codigo font-bold tracking-wider tabular-nums">{r.codigo}</span> · {dataHora(r.gerado_em)}
              </li>
            ))}
          </ul>
        )}
      </Estado>
    </CartaoMarca>
  );
}
