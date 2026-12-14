import { useState } from 'react';
import { CartaoMarca, TituloMarca } from '../../../componentes/marca';
import Modal from '../../../components/Modal';
import { diagnosticarBluetooth } from '../impressao/impressoraTermica';
import { Estado } from '../painel/ui';
import { useCarga } from '../painel/useCarga';
import { criarLoteDeProducao, listarLotes, listarSemEtiqueta, type ProducaoSemEtiqueta } from './api';
import EtiquetasLote from './EtiquetasLote';
import FormDadosLote from './FormDadosLote';

const diaBr = (iso: string) => iso.split('-').reverse().join('/');

/** Aba Imprimir: lotes já produzidos (reimprimir, ver quem comprou) e diagnóstico da impressora. */
export default function LotesRecentes() {
  const { dados, erro, carregando, recarregar } = useCarga(listarLotes);
  const semEtiqueta = useCarga(listarSemEtiqueta);
  const [producao, setProducao] = useState<ProducaoSemEtiqueta | null>(null);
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
      {semEtiqueta.dados && semEtiqueta.dados.length > 0 && (
        <details className="rounded-2xl border border-border-subtle p-3">
          <summary className="min-h-8 cursor-pointer text-sm font-bold text-titulo">Já produzidos sem etiqueta ({semEtiqueta.dados.length})</summary>
          <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto">
            {semEtiqueta.dados.map((p) => (
              <li key={p.movimento_id}>
                <button type="button" onClick={() => setProducao(p)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border-2 border-coral-claro bg-surface px-4 py-2 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{p.sabor_nome}</span>
                    <span className="block text-xs text-text-muted">{p.quantidade} un · {diaBr(p.fabricado_em)}</span>
                  </span>
                  <span className="shrink-0 text-xs font-bold text-titulo">Criar etiquetas</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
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
      <Modal open={producao !== null} onClose={() => setProducao(null)} label="Criar etiquetas da produção" posicao="baixo">
        {producao && (
          <div className="space-y-4 p-6 md:p-8">
            <h2 className="font-marca text-2xl text-titulo">Etiquetar {producao.sabor_nome}</h2>
            <p className="text-sm text-text-muted">Confira as datas e quantas unidades ainda vão receber etiqueta.</p>
            <FormDadosLote
              inicial={producao}
              rotuloBotao="Criar etiquetas"
              aoSalvar={async (dados) => {
                const lote = await criarLoteDeProducao(producao.movimento_id, dados);
                setProducao(null);
                semEtiqueta.recarregar();
                setAberto(lote.id);
              }}
            />
          </div>
        )}
      </Modal>
      <Modal open={aberto !== null} onClose={() => { setAberto(null); recarregar(); }} label="Etiquetas do lote" posicao="baixo">
        {aberto !== null && <div className="p-6 md:p-8"><EtiquetasLote loteId={aberto} /></div>}
      </Modal>
    </CartaoMarca>
  );
}
