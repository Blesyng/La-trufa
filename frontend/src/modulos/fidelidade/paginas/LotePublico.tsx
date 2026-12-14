import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { BotaoPilula, CaldaChocolate, CartaoMarca, LogoMarca, TituloMarca } from '../../../componentes/marca';
import { mensagemDeErro } from '../../../utils/apiError';
import { lerLotePublico, type LotePublico as Lote } from '../lotes/api';
import { fraseAlergenos } from '../lotes/etiqueta';
import TabelaNutricional from '../lotes/TabelaNutricional';

const diaBr = (iso: string) => iso.split('-').reverse().join('/');

/** Página aberta pelo QR da etiqueta: dados do lote, ingredientes, alérgenos e caminho para ganhar o selo. */
export default function LotePublico() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const codigo = (params.get('c') ?? '').toUpperCase();
  const [lote, setLote] = useState<Lote | null>(null);
  const [erro, setErro] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    lerLotePublico(token)
      .then((l) => {
        if (!vivo) return;
        setLote(l);
        document.title = `${l.sabor_nome} · ${l.loja.nome}`;
      })
      .catch((e) => vivo && setErro(mensagemDeErro(e, 'Não foi possível abrir este lote agora.')));
    return () => {
      vivo = false;
    };
  }, [token, tentativa]);

  const temCodigo = /^[A-Z0-9]{4}$/.test(codigo);
  const destino = lote
    ? `/fidelidade?${new URLSearchParams({ l: lote.loja.slug, ...(temCodigo ? { codigo } : {}) })}`
    : '/fidelidade';

  return (
    <main className="relative min-h-dvh overflow-hidden bg-background text-text-main">
      <CaldaChocolate altura={56} className="absolute inset-x-0 top-0" />
      <div className="relative mx-auto flex w-full max-w-md flex-col gap-4 px-4 pt-16 pb-8">
        <LogoMarca largura={130} alt={lote?.loja.nome ?? 'La Truffa Doces'} className="mx-auto" />
        {erro ? (
          <CartaoMarca como="div" className="space-y-3">
            <p role="alert" className="font-bold">{erro}</p>
            <BotaoPilula variante="secundaria" seta={false} onClick={() => { setErro(''); setTentativa((t) => t + 1); }}>Tentar de novo</BotaoPilula>
          </CartaoMarca>
        ) : !lote ? (
          <p role="status" className="p-4 text-center text-sm text-text-muted">Carregando...</p>
        ) : (
          <>
            <TituloMarca como="h1" tamanho="lg" className="text-center">{lote.sabor_nome}</TituloMarca>
            <BotaoPilula to={destino}>Ganhar meu selo</BotaoPilula>
            {!temCodigo && <p className="text-center text-sm text-text-muted">Tenha em mãos o código de 4 caracteres escrito na etiqueta.</p>}
            <CartaoMarca como="div">
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-text-muted">Fabricação</dt><dd className="font-bold">{diaBr(lote.fabricado_em)}</dd></div>
                <div><dt className="text-text-muted">Validade</dt><dd className="font-bold">{diaBr(lote.validade_em)}</dd></div>
                <div><dt className="text-text-muted">Lote</dt><dd className="font-bold">{lote.codigo_lote}</dd></div>
              </dl>
            </CartaoMarca>
            {(lote.alergenos.length > 0 || lote.contem_lactose || lote.zero_lactose) && (
              <div className="rounded-card border-2 border-danger bg-surface p-4 text-base font-extrabold">
                {lote.alergenos.length > 0 && <p>{fraseAlergenos(lote.alergenos).replace(' (VEJA O QR)', '')}</p>}
                {lote.contem_lactose && <p>CONTÉM LACTOSE</p>}
                {lote.zero_lactose && <p>ZERO LACTOSE</p>}
              </div>
            )}
            {lote.nutricao
              ? <TabelaNutricional tabela={lote.nutricao} />
              : <p className="rounded-card bg-surface p-4 text-sm text-text-muted">A tabela nutricional deste sabor está sendo preparada. Se tiver dúvida, fale com a loja.</p>}
            {lote.ingredientes.length > 0 && (
              <CartaoMarca como="section" aria-labelledby="lote-ingredientes">
                <h2 id="lote-ingredientes" className="font-marca text-xl text-titulo">Ingredientes</h2>
                <p className="mt-1 text-sm">{lote.ingredientes.join(', ')}.</p>
              </CartaoMarca>
            )}
          </>
        )}
      </div>
    </main>
  );
}
