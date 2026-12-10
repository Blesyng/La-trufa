import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BotaoPilula, CartaoMarca } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { darBaixaResgate, lerConfigPainel, listarLeads, listarResgates, salvarConfigPainel, type ConfigPainel } from '../api';
import { dataHora, exibirInstagram, exibirWhatsapp, mascararWhatsapp } from '../formatacao';
import AjusteSelos from './AjusteSelos';
import { Estado, classeCampo } from './ui';
import { useCarga } from './useCarga';

interface FormularioConfig {
  nome_promocao: string;
  selos_necessarios: number;
  descricao_premio: string;
  validade_codigo_dias: number;
  ativo: boolean;
  url_publica: string;
  whatsapp_loja: string;
  instagram_loja: string;
  horario_funcionamento: string;
  mensagem_cliente: string;
}

function configParaFormulario(c: ConfigPainel): FormularioConfig {
  return {
    nome_promocao: c.nome_promocao,
    selos_necessarios: c.selos_necessarios,
    descricao_premio: c.descricao_premio,
    validade_codigo_dias: c.validade_codigo_dias,
    ativo: c.ativo,
    url_publica: c.url_publica,
    whatsapp_loja: c.whatsapp_loja ? mascararWhatsapp(c.whatsapp_loja) : '',
    instagram_loja: c.instagram_loja ? exibirInstagram(c.instagram_loja) : '',
    horario_funcionamento: c.horario_funcionamento ?? '',
    mensagem_cliente: c.mensagem_cliente ?? '',
  };
}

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
          <input value={codigo} onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="Código do prêmio" autoCapitalize="characters" className={`${classeCampo} text-center font-codigo font-extrabold tracking-widest tabular-nums`} />
        </label>
        <BotaoPilula type="submit" seta={false} larguraTotal={false} disabled={codigo.length !== 6}>Validar</BotaoPilula>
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

function Configuracao() {
  const [cfg, setCfg] = useState<FormularioConfig | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [erroCarga, setErroCarga] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let vivo = true;
    lerConfigPainel()
      .then((c) => {
        if (vivo) setCfg(configParaFormulario(c));
      })
      .catch((e) => {
        if (vivo) setErroCarga(mensagemDeErro(e, 'Não foi possível carregar.'));
      });
    return () => {
      vivo = false;
    };
  }, []);

  if (erroCarga) return <p role="alert" className="text-sm font-semibold text-danger">{erroCarga}</p>;
  if (!cfg) return <p role="status" className="text-sm text-text-muted">Carregando...</p>;

  const salvar = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const digitosWhats = cfg.whatsapp_loja.replace(/\D/g, '');
    if (cfg.whatsapp_loja.trim() && digitosWhats.length < 10) {
      setMsg({ ok: false, texto: 'Informe um WhatsApp da loja válido com DDD ou deixe em branco.' });
      return;
    }
    setSalvando(true);
    try {
      const atualizado = await salvarConfigPainel({
        nome_promocao: cfg.nome_promocao,
        selos_necessarios: cfg.selos_necessarios,
        descricao_premio: cfg.descricao_premio,
        validade_codigo_dias: cfg.validade_codigo_dias,
        ativo: cfg.ativo,
        url_publica: cfg.url_publica,
        whatsapp_loja: cfg.whatsapp_loja.trim() || null,
        instagram_loja: cfg.instagram_loja.trim() || null,
        horario_funcionamento: cfg.horario_funcionamento.trim() || null,
        mensagem_cliente: cfg.mensagem_cliente.trim() || null,
      });
      setCfg(configParaFormulario(atualizado));
      setMsg({ ok: true, texto: 'Configurações salvas.' });
    } catch (err) {
      setMsg({ ok: false, texto: mensagemDeErro(err, 'Não foi possível salvar.') });
    } finally {
      setSalvando(false);
    }
  };
  const campo = (rotulo: string, el: ReactNode) => <label className="block space-y-1"><span className="px-2 text-sm font-bold">{rotulo}</span>{el}</label>;

  return (
    <CartaoMarca como="div">
      <h3 className="mb-3 font-marca text-xl text-titulo">Regras do cartão</h3>
      <form onSubmit={salvar} className="space-y-3" noValidate>
        {campo('Compras para ganhar o prêmio', <input type="number" inputMode="numeric" min={1} max={100} value={cfg.selos_necessarios} onChange={(e) => setCfg({ ...cfg, selos_necessarios: Number(e.target.value) })} className={classeCampo} />)}
        {campo('Prêmio', <input value={cfg.descricao_premio} onChange={(e) => setCfg({ ...cfg, descricao_premio: e.target.value })} maxLength={160} className={classeCampo} />)}
        {campo('Validade do código (dias)', <input type="number" inputMode="numeric" min={1} max={365} value={cfg.validade_codigo_dias} onChange={(e) => setCfg({ ...cfg, validade_codigo_dias: Number(e.target.value) })} className={classeCampo} />)}
        {campo('Endereço do cartão (o QR abre este link)', <input type="url" inputMode="url" value={cfg.url_publica} onChange={(e) => setCfg({ ...cfg, url_publica: e.target.value })} className={classeCampo} />)}
        <label className="flex min-h-12 items-center gap-3 px-2 text-sm font-bold">
          <input type="checkbox" checked={cfg.ativo} onChange={(e) => setCfg({ ...cfg, ativo: e.target.checked })} className="size-6 accent-vinho" />
          Cartão fidelidade ativo
        </label>

        <fieldset className="space-y-3 border-t border-border-subtle pt-4">
          <legend className="font-marca text-lg text-titulo">Página do cliente (Cardápio e contato)</legend>
          <p className="px-1 text-xs text-text-muted">
            Estes dados aparecem no cardápio e no botão de pedido pelo WhatsApp da página pública do cliente.
          </p>
          {campo(
            'WhatsApp da loja',
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="(11) 99999-8888"
              value={cfg.whatsapp_loja}
              onChange={(e) => setCfg({ ...cfg, whatsapp_loja: mascararWhatsapp(e.target.value) })}
              className={classeCampo}
            />
          )}
          {campo(
            'Instagram',
            <input
              type="text"
              autoCapitalize="none"
              autoComplete="off"
              maxLength={61}
              placeholder="@latruffadoces"
              value={cfg.instagram_loja}
              onChange={(e) => setCfg({ ...cfg, instagram_loja: e.target.value })}
              className={classeCampo}
            />
          )}
          {campo(
            'Horário de atendimento',
            <input
              type="text"
              maxLength={160}
              placeholder="Ter a Dom, 13h às 20h"
              value={cfg.horario_funcionamento}
              onChange={(e) => setCfg({ ...cfg, horario_funcionamento: e.target.value })}
              className={classeCampo}
            />
          )}
          {campo(
            'Mensagem de boas-vindas',
            <textarea
              rows={3}
              maxLength={300}
              placeholder="Ex.: Feito com carinho todos os dias! Peça seu dindin gourmet pelo WhatsApp."
              value={cfg.mensagem_cliente}
              onChange={(e) => setCfg({ ...cfg, mensagem_cliente: e.target.value })}
              className="w-full rounded-card border-2 border-coral-claro bg-surface px-4 py-3 text-base text-text-main outline-none focus:border-vinho"
            />
          )}
        </fieldset>

        {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${msg.ok ? 'text-titulo' : 'text-danger'}`}>{msg.texto}</p>}
        <BotaoPilula type="submit" seta={false} carregando={salvando} textoCarregando="Salvando...">Salvar</BotaoPilula>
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
