import type { LucideIcon } from 'lucide-react';
import type { GrupoMenu, ItemMenu, PapelUsuario, RotaModulo } from '../tipos';

// Montagem PURA das rotas descobertas. Não usa import.meta.glob aqui (ver
// rotasDescobertas.ts), para que os testes passem módulos falsos em memória.

const PAPEIS: readonly string[] = ['owner', 'manager', 'staff'];
const GRUPOS: readonly string[] = ['principal', 'producao', 'vendas', 'conta'];

export interface OpcoesMontagem {
  /** Em desenvolvimento, caminho duplicado lança erro. Em produção, o primeiro vence e o resto é avisado. */
  emDev: boolean;
  /** Recebe cada aviso (módulo sem `rotas`, rota inválida, menu inválido, duplicidade). */
  aviso: (mensagem: string) => void;
}

export type ResultadoRota = { ok: true; rota: RotaModulo; avisos: string[] } | { ok: false; motivo: string };

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function ehComponente(valor: unknown): boolean {
  return (typeof valor === 'function' || typeof valor === 'object') && valor !== null;
}

function ehGrupo(valor: unknown): valor is GrupoMenu {
  return typeof valor === 'string' && GRUPOS.includes(valor);
}

function ehPapel(valor: unknown): valor is PapelUsuario {
  return typeof valor === 'string' && PAPEIS.includes(valor);
}

/** Nome da pasta do módulo a partir do caminho do arquivo: '../entrada/rotas.tsx' -> 'entrada'. */
export function nomeDoModulo(caminhoArquivo: string): string {
  const partes = caminhoArquivo.split('/');
  return partes.length >= 2 ? partes[partes.length - 2] : caminhoArquivo;
}

function validarMenu(valor: unknown): ItemMenu | null {
  if (!ehObjeto(valor)) return null;
  const { rotulo, icone, grupo, ordem } = valor;
  if (typeof rotulo !== 'string' || rotulo.trim() === '') return null;
  if (!ehComponente(icone)) return null;
  if (!ehGrupo(grupo)) return null;
  if (typeof ordem !== 'number' || !Number.isFinite(ordem)) return null;
  return { rotulo, icone: icone as LucideIcon, grupo, ordem };
}

/**
 * Valida uma rota exportada por um módulo. Rota inválida vira `ok: false` (é ignorada
 * com aviso). Menu inválido não derruba a rota: ela continua, sem aparecer no menu.
 */
export function validarRota(valor: unknown): ResultadoRota {
  if (!ehObjeto(valor)) return { ok: false, motivo: 'a rota não é um objeto' };
  const { caminho, elemento, publica, semCasca, papeis, recurso, menu } = valor;

  if (typeof caminho !== 'string' || !caminho.startsWith('/') || /\s/.test(caminho)) {
    return { ok: false, motivo: `caminho inválido: ${String(caminho)}` };
  }
  if (!ehComponente(elemento)) {
    return { ok: false, motivo: `"${caminho}" não tem elemento` };
  }
  if (publica !== undefined && typeof publica !== 'boolean') {
    return { ok: false, motivo: `"${caminho}": publica precisa ser booleano` };
  }
  if (semCasca !== undefined && typeof semCasca !== 'boolean') {
    return { ok: false, motivo: `"${caminho}": semCasca precisa ser booleano` };
  }
  if (papeis !== undefined && (!Array.isArray(papeis) || !(papeis as unknown[]).every(ehPapel))) {
    return { ok: false, motivo: `"${caminho}": papeis inválidos` };
  }
  if (recurso !== undefined && (typeof recurso !== 'string' || recurso.trim() === '')) {
    return { ok: false, motivo: `"${caminho}": recurso precisa ser um texto` };
  }

  const avisos: string[] = [];
  let itemMenu: ItemMenu | undefined;
  if (menu !== undefined) {
    const validado = validarMenu(menu);
    if (validado) {
      itemMenu = validado;
    } else {
      avisos.push(`"${caminho}": menu inválido (a rota funciona, mas não aparece no menu)`);
    }
  }

  const rota: RotaModulo = {
    caminho,
    elemento: elemento as RotaModulo['elemento'],
    ...(publica !== undefined ? { publica } : {}),
    ...(semCasca !== undefined ? { semCasca } : {}),
    ...(papeis !== undefined ? { papeis: papeis as PapelUsuario[] } : {}),
    ...(recurso !== undefined ? { recurso } : {}),
    ...(itemMenu ? { menu: itemMenu } : {}),
  };
  return { ok: true, rota, avisos };
}

/**
 * Junta as rotas de todos os módulos (`{ 'caminho/do/arquivo': modulo }`). Módulo sem
 * `rotas` ou rota inválida é ignorado com aviso: o app continua funcionando. Caminho
 * repetido é erro claro em desenvolvimento.
 */
export function montarRotas(modulos: Record<string, unknown>, opcoes: OpcoesMontagem): RotaModulo[] {
  const resultado: RotaModulo[] = [];
  const origemDoCaminho = new Map<string, string>();

  for (const arquivo of Object.keys(modulos).sort()) {
    const origem = nomeDoModulo(arquivo);
    const modulo = modulos[arquivo];
    if (!ehObjeto(modulo) || !Array.isArray(modulo.rotas)) {
      opcoes.aviso(`Módulo "${origem}" ignorado: ${arquivo} não exporta "rotas" como lista.`);
      continue;
    }

    for (const item of modulo.rotas as unknown[]) {
      const verificada = validarRota(item);
      if (!verificada.ok) {
        opcoes.aviso(`Módulo "${origem}": rota ignorada (${verificada.motivo}).`);
        continue;
      }
      verificada.avisos.forEach((aviso) => opcoes.aviso(`Módulo "${origem}": ${aviso}.`));

      const { caminho } = verificada.rota;
      const origemAnterior = origemDoCaminho.get(caminho);
      if (origemAnterior !== undefined) {
        const mensagem = `Caminho duplicado "${caminho}": declarado em "${origemAnterior}" e em "${origem}".`;
        if (opcoes.emDev) throw new Error(mensagem);
        opcoes.aviso(`${mensagem} Mantida a primeira.`);
        continue;
      }
      origemDoCaminho.set(caminho, origem);
      resultado.push(verificada.rota);
    }
  }
  return resultado;
}
