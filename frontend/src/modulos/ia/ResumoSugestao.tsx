import { Check, X } from 'lucide-react';
import type { MapaSugestoesIA, TipoPreenchimentoIA } from './api';

const reais = (c: number | null | undefined) =>
  typeof c === 'number' ? (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—';

const dataBr = (iso: string | null | undefined) => {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

const numero = (n: number) => String(Math.round(n * 1000) / 1000).replace('.', ',');

function Linha({ rotulo, valor }: { rotulo: string; valor: string | null | undefined }) {
  return (
    <p>
      <span className="font-extrabold text-titulo">{rotulo}:</span> {valor && valor.trim() ? valor : '—'}
    </p>
  );
}

function Marca({ ok, textoOk, textoNao }: { ok: boolean; textoOk: string; textoNao: string }) {
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold ${ok ? 'text-titulo' : 'text-danger'}`}>
      {ok ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
      {ok ? textoOk : textoNao}
    </span>
  );
}

/** Resumo legível do que a IA entendeu, por tipo de formulário. */
export function ResumoSugestao<T extends TipoPreenchimentoIA>({ tipo, sugestao }: { tipo: T; sugestao: MapaSugestoesIA[T] }) {
  if (tipo === 'receita') {
    const s = sugestao as MapaSugestoesIA['receita'];
    return (
      <div className="space-y-1">
        <Linha rotulo="Receita" valor={s.nome} />
        <Linha rotulo="Rendimento" valor={s.rendimento_unidades ? `${s.rendimento_unidades} un` : null} />
        <Linha rotulo="Tempo" valor={s.tempo_minutos ? `${s.tempo_minutos} min` : null} />
        <ul className="space-y-1 pt-1">
          {s.itens.map((i, idx) => (
            <li key={idx} className="flex flex-wrap items-center gap-x-2">
              <span>{`${numero(i.quantidade)} ${i.unidade} de ${i.ingredient_nome ?? i.nome}`}</span>
              <Marca ok={i.ingredient_id != null} textoOk="já está na Despensa" textoNao="não está na Despensa" />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (tipo === 'insumo') {
    const s = sugestao as MapaSugestoesIA['insumo'];
    return (
      <div className="space-y-1">
        <Linha rotulo="Item" valor={s.nome} />
        <Linha rotulo="Embalagem" valor={s.quantidade_embalagem ? `${numero(s.quantidade_embalagem)} ${s.unidade}` : null} />
        <Linha rotulo="Preço" valor={s.preco_centavos ? reais(s.preco_centavos) : null} />
      </div>
    );
  }
  if (tipo === 'sabor') {
    const s = sugestao as MapaSugestoesIA['sabor'];
    return (
      <div className="space-y-1">
        <Linha rotulo="Sabor" valor={s.nome} />
        <Linha rotulo="WhatsApp" valor={s.preco_whatsapp_centavos ? reais(s.preco_whatsapp_centavos) : null} />
        <Linha rotulo="99Food" valor={s.preco_99_centavos ? reais(s.preco_99_centavos) : null} />
      </div>
    );
  }
  if (tipo === 'gasto') {
    const s = sugestao as MapaSugestoesIA['gasto'];
    return (
      <div className="space-y-1">
        <Linha rotulo="Descrição" valor={s.descricao} />
        <Linha rotulo="Valor" valor={s.valor_centavos ? reais(s.valor_centavos) : null} />
        <Linha rotulo="Data" valor={dataBr(s.data)} />
        <Linha rotulo="Categoria" valor={s.categoria} />
      </div>
    );
  }
  const s = sugestao as MapaSugestoesIA['encomenda'];
  const cliente = [s.cliente_nome, s.cliente_telefone].filter(Boolean).join(' · ');
  // Cliente sem cadastro é criado ao tocar "Preencher o formulário" (como no "Cadastrar novo cliente"): avisa antes.
  const clienteNova = s.customer_id == null && Boolean(s.cliente_nome);
  const quando = [s.entrega_data ? dataBr(s.entrega_data) : null, s.entrega_hora].filter(Boolean).join(' às ');
  return (
    <div className="space-y-1">
      <Linha rotulo="Cliente" valor={cliente} />
      {clienteNova && <p className="text-xs font-bold text-titulo">Cliente nova: vai ser cadastrada ao preencher.</p>}
      <ul className="space-y-1">
        {s.itens.map((i, idx) =>
          i.product_id != null ? (
            <li key={idx}>{`${i.quantidade} × ${i.nome}`}</li>
          ) : (
            <li key={idx} className="font-bold text-danger">{`Não achei o sabor ${i.nome}`}</li>
          ),
        )}
      </ul>
      <Linha rotulo="Data e hora" valor={quando} />
      <Linha rotulo="Tipo" valor={s.tipo_entrega === 'entrega' ? 'Entrega' : s.tipo_entrega === 'retirada' ? 'Retirada' : null} />
      {s.tipo_entrega === 'entrega' && <Linha rotulo="Endereço" valor={s.endereco} />}
      {s.observacoes && <Linha rotulo="Observações" valor={s.observacoes} />}
    </div>
  );
}
