import type { Nutriente, TabelaNutricao } from './api';

// Ordem e recuos do modelo da RDC 429/2020 (lactose é linha extra).
const LINHAS: [Nutriente, string, string, number][] = [
  ['kcal', 'Valor energético', 'kcal', 0],
  ['carboidratos_g', 'Carboidratos', 'g', 0],
  ['acucares_totais_g', 'Açúcares totais', 'g', 1],
  ['acucares_adicionados_g', 'Açúcares adicionados', 'g', 2],
  ['lactose_g', 'Lactose', 'g', 2],
  ['proteinas_g', 'Proteínas', 'g', 0],
  ['gorduras_totais_g', 'Gorduras totais', 'g', 0],
  ['gorduras_saturadas_g', 'Gorduras saturadas', 'g', 1],
  ['gorduras_trans_g', 'Gorduras trans', 'g', 1],
  ['fibra_g', 'Fibras alimentares', 'g', 0],
  ['sodio_mg', 'Sódio', 'mg', 0],
];
const RECUO = ['', 'pl-3', 'pl-6'];
const numero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export default function TabelaNutricional({ tabela }: { tabela: TabelaNutricao }) {
  const medida = tabela.medida ?? 'g';
  return (
    <div className="border-2 border-black bg-white p-2 text-black">
      <table className="w-full border-collapse text-sm">
        <caption className="border-b-4 border-black pb-1 text-left">
          <span className="block text-center text-base font-extrabold">INFORMAÇÃO NUTRICIONAL</span>
          <span className="block">Porção: {numero(tabela.porcao_g)} {medida} (1 unidade)</span>
        </caption>
        <thead>
          <tr className="border-b-2 border-black text-right">
            <td />
            <th scope="col" className="px-1 py-1 whitespace-nowrap">100 {medida}</th>
            <th scope="col" className="px-1 py-1 whitespace-nowrap">{numero(tabela.porcao_g)} {medida}</th>
            <th scope="col" className="py-1 pl-1">%VD*</th>
          </tr>
        </thead>
        <tbody>
          {LINHAS.map(([chave, nome, unidade, nivel]) => {
            const l = tabela.linhas[chave];
            return l && (
              <tr key={chave} className="border-b border-black/30 text-right">
                <th scope="row" className={`py-1 text-left font-normal ${RECUO[nivel]}`}>{nome} ({unidade})</th>
                <td className="px-1">{numero(l.por_100g)}</td>
                <td className="px-1">{numero(l.por_porcao)}</td>
                <td className="pl-1">{l.vd ?? ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="pt-1 text-xs">*Percentual de valores diários fornecidos pela porção.</p>
      <p className="text-xs">Valores aproximados, calculados pela receita{tabela.estimado && ' com tabelas de referência'}.</p>
    </div>
  );
}
