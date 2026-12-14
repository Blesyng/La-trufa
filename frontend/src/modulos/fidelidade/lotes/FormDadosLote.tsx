import { useState, type FormEvent } from 'react';
import { BotaoPilula } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { classeCampo } from '../painel/ui';
import type { DadosLote } from './api';

const MAX_ETIQUETAS = 300;

interface FormDadosLoteProps {
  inicial: DadosLote;
  rotuloBotao: string;
  aoSalvar: (dados: DadosLote) => Promise<void>;
}

/** Datas e quantidade de etiquetas: usado para editar um lote e para etiquetar uma produção antiga. */
export default function FormDadosLote({ inicial, rotuloBotao, aoSalvar }: FormDadosLoteProps) {
  const [fabricado, setFabricado] = useState(inicial.fabricado_em);
  const [validade, setValidade] = useState(inicial.validade_em);
  const [quantidade, setQuantidade] = useState(String(Math.min(inicial.quantidade, MAX_ETIQUETAS)));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const qtd = Number(quantidade);
    if (!fabricado || !validade || validade <= fabricado) return setErro('A validade precisa ser depois da produção.');
    if (!Number.isInteger(qtd) || qtd < 1 || qtd > MAX_ETIQUETAS) return setErro(`Informe de 1 a ${MAX_ETIQUETAS} etiquetas.`);
    setErro('');
    setSalvando(true);
    try {
      await aoSalvar({ fabricado_em: fabricado, validade_em: validade, quantidade: qtd });
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível salvar agora.'));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={enviar} className="space-y-3" noValidate>
      <label className="block text-sm font-bold">Data de produção
        <input type="date" value={fabricado} onChange={(e) => setFabricado(e.target.value)} className={`${classeCampo} mt-1`} />
      </label>
      <label className="block text-sm font-bold">Data de validade
        <input type="date" value={validade} onChange={(e) => setValidade(e.target.value)} className={`${classeCampo} mt-1`} />
      </label>
      <label className="block text-sm font-bold">Quantidade de etiquetas
        <input inputMode="numeric" value={quantidade} onChange={(e) => setQuantidade(e.target.value.replace(/\D/g, ''))} className={`${classeCampo} mt-1`} />
      </label>
      <p className="text-xs text-text-muted">Isto não muda o saldo do freezer, só as etiquetas.</p>
      {erro && <p role="alert" className="text-sm font-bold text-danger">{erro}</p>}
      <BotaoPilula type="submit" seta={false} carregando={salvando} textoCarregando="Salvando…">{rotuloBotao}</BotaoPilula>
    </form>
  );
}
