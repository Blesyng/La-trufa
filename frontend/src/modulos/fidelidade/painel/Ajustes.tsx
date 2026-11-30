import { useEffect, useState, type FormEvent } from 'react';
import { BotaoPilula, CartaoMarca } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { darBaixaResgate, lerConfigPainel, listarLeads, listarResgates, salvarConfigPainel, type ConfigPainel } from '../api';
import { dataHora, exibirWhatsapp } from '../formatacao';
import AjusteSelos from './AjusteSelos';
import { Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

function BaixaResgate() {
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
      setMsg({ ok: false, texto: mensagemDeErro(err, 'Não foi possível dar baixa.') });
    }
  };
  const abertos = (dados ?? []).filter((r) => !r.usado_em);

  return (
    <CartaoMarca como="div">
      <h3 className="font-marca text-xl text-titulo">Dar baixa em prêmio</h3>
      <p className="mb-3 text-xs text-text-muted">O cliente mostra o código de 6 caracteres. Digite aqui para validar (uso único).</p>
      <form onSubmit={baixar} className="flex gap-3">
        <label className="flex-1"><span className="sr-only">Código de resgate</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="Código do prêmio" autoCapitalize="characters" className={`${classeCampo} text-center font-marca tracking-widest`} />
        </label>
        <BotaoPilula type="submit" seta={false} larguraTotal={false} disabled={codigo.length !== 6}>Validar</BotaoPilula>
      </form>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`mt-2 text-sm font-semibold ${msg.ok ? 'text-titulo' : 'text-danger'}`}>{msg.texto}</p>}
      <Estado carregando={carregando} erro={erro}>
        {abertos.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm" aria-label="Prêmios aguardando retirada">
            {abertos.map((r) => <li key={r.id}><strong>{r.nome}</strong> ({exibirWhatsapp(r.whatsapp)}) · {r.codigo} · {dataHora(r.gerado_em)}</li>)}
          </ul>
        )}
      </Estado>
    </CartaoMarca>
  );
}

function Configuracao() {
  const [cfg, setCfg] = useState<ConfigPainel | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [erroCarga, setErroCarga] = useState('');

  useEffect(() => {
    lerConfigPainel().then(setCfg).catch((e) => setErroCarga(mensagemDeErro(e, 'Não foi possível carregar.')));
  }, []);

  if (erroCarga) return <p role="alert" className="text-sm font-semibold text-danger">{erroCarga}</p>;
  if (!cfg) return <p role="status" className="text-sm text-text-muted">Carregando...</p>;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      setCfg(await salvarConfigPainel(cfg));
      setMsg({ ok: true, texto: 'Configurações salvas.' });
    } catch (err) {
      setMsg({ ok: false, texto: mensagemDeErro(err, 'Não foi possível salvar.') });
    }
  };
  const campo = (rotulo: string, el: React.ReactNode) => <label className="block space-y-1"><span className="px-2 text-sm font-bold">{rotulo}</span>{el}</label>;

  return (
    <CartaoMarca como="div">
      <h3 className="mb-3 font-marca text-xl text-titulo">Regras do cartão</h3>
      <form onSubmit={salvar} className="space-y-3" noValidate>
        {campo('Compras para ganhar o prêmio', <input type="number" min={1} max={100} value={cfg.selos_necessarios} onChange={(e) => setCfg({ ...cfg, selos_necessarios: Number(e.target.value) })} className={classeCampo} />)}
        {campo('Prêmio', <input value={cfg.descricao_premio} onChange={(e) => setCfg({ ...cfg, descricao_premio: e.target.value })} maxLength={120} className={classeCampo} />)}
        {campo('Validade do código (dias)', <input type="number" min={1} max={365} value={cfg.validade_codigo_dias} onChange={(e) => setCfg({ ...cfg, validade_codigo_dias: Number(e.target.value) })} className={classeCampo} />)}
        {campo('Endereço do cartão (o QR abre este link)', <input type="url" inputMode="url" value={cfg.url_publica} onChange={(e) => setCfg({ ...cfg, url_publica: e.target.value })} className={classeCampo} />)}
        <label className="flex min-h-12 items-center gap-3 px-2 text-sm font-bold">
          <input type="checkbox" checked={cfg.ativo} onChange={(e) => setCfg({ ...cfg, ativo: e.target.checked })} className="size-6 accent-vinho" />
          Cartão fidelidade ativo
        </label>
        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${msg.ok ? 'text-titulo' : 'text-danger'}`}>{msg.texto}</p>}
        <BotaoPilula type="submit" seta={false}>Salvar</BotaoPilula>
      </form>
    </CartaoMarca>
  );
}

export default function Ajustes({ versao, aoMudar }: { versao: number; aoMudar: () => void }) {
  const { dados, erro, carregando } = useCarga(listarLeads, versao);
  return (
    <div className="space-y-4">
      <BaixaResgate />
      <CartaoMarca como="div">
        <h3 className="mb-3 font-marca text-xl text-titulo">Dar ou tirar selo</h3>
        <Estado carregando={carregando} erro={erro}>
          <AjusteSelos leads={dados ?? []} aoAjustar={aoMudar} />
        </Estado>
      </CartaoMarca>
      <Configuracao />
    </div>
  );
}
