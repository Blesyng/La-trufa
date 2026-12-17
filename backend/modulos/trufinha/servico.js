'use strict';
/**
 * Serviço da Trufinha: conversa com o Gemini (function calling, várias consultas por
 * mensagem, dentro de um prazo), propostas de escrita que só executam após confirmação, desfazer e histórico de 30 dias.
 * Toda consulta filtra por organization_id e (conversas/ações) pelo user_id da sessão.
 * Log: só metadados (ferramenta, status, duração). Nunca o texto da cliente nem os dados.
 */
const logger = require('../../utils/logger');
const { regraDeNegocio } = require('../../utils/http');
const iaServico = require('../ia/servico');
const { LEITURAS } = require('./leitura');
const { ESCRITAS } = require('./escrita');
const { FERRAMENTAS_LOTE, ACAO_LOTE, montarProposta } = require('./lote');
const { paraOModelo, comoRegra } = require('./util');
const { emTransacao, ensaiar } = require('./tx');
const {
  chamarGemini, partesDa, exigirChave, erroParaUsuaria, dadosDoErro, FOLGA_MS, MSG_FALHA, MSG_DEMOROU,
} = require('./gemini');

const MAX_CHAMADAS_FERRAMENTA = 60;
const MAX_RODADAS = 12;
/** Teto da mensagem inteira. O nginx espera 95 s em /api/trufinha e a Cloudflare, 100 s. */
const PRAZO_MENSAGEM_MS = 75_000;
const MAX_HISTORICO = 20;
const MAX_TEXTO = 8000;
const VALIDADE_PROPOSTA_MIN = 30;
const MSG_EXPIRADA = 'Proposta expirada. Peça de novo para a Trufinha.';
const MSG_NAO_ENCONTRADA = 'Não encontrado.';
const STATUS_ACAO = ['proposta', 'executada', 'recusada', 'desfeita', 'falhou'];

const DESFAZER_ACAO = {
  modulos: [],
  descricao: 'PROPÕE desfazer uma ação já executada pela Trufinha (use listar_acoes_recentes para achar o id). Só executa após confirmação.',
  parametros: { type: 'object', properties: { acao_id: { type: 'integer' } }, required: ['acao_id'] },
};

function declaracoes() {
  const lista = [];
  for (const [nome, d] of Object.entries(LEITURAS)) lista.push({ name: nome, description: d.descricao, parameters: d.parametros });
  for (const [nome, d] of Object.entries(ESCRITAS)) lista.push({ name: nome, description: d.descricao, parameters: d.parametros });
  for (const [nome, d] of Object.entries(FERRAMENTAS_LOTE)) lista.push({ name: nome, description: d.descricao, parameters: d.parametros });
  lista.push({ name: 'desfazer_acao', description: DESFAZER_ACAO.descricao, parameters: DESFAZER_ACAO.parametros });
  return lista;
}

/** O modelo às vezes manda markdown mesmo pedindo texto simples; o painel mostra texto puro. */
function semMarkdown(texto) {
  return String(texto || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[*-]\s+/gm, '• ')
    .replace(/(^|\s)\*(\S[^*]*?)\*(?=\s|[.,!?]|$)/g, '$1$2');
}

function instrucaoSistema(agora, tela) {
  const hoje = iaServico.dataHojeBrasil(agora);
  const dia = new Date(`${hoje}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: 'UTC' });
  const telaOk = typeof tela === 'string' && /^[a-z0-9/_-]{1,40}$/i.test(tela) ? tela : null;
  return [
    'Você é a Trufinha, assistente da confeitaria La Truffa Doces, conversando com a dona ou gerente da loja. Fale em português do Brasil, de forma simpática, direta e CURTA.',
    `Hoje é ${dia}, ${hoje} (fuso de Brasília, -03:00). Use esse fuso em datas de entrega (ISO, ex.: ${hoje}T15:00:00-03:00).`,
    'Dinheiro: mostre sempre em R$ (ex.: R$ 12,50). As ferramentas usam centavos inteiros (R$ 12,50 = 1250).',
    'NUNCA invente dado da loja: preço, estoque, pedido, cliente, custo, id. Consulte as ferramentas de leitura antes de responder ou de propor.',
    'Para mudar vários cadastros de uma vez (todos, uma categoria, uma lista), use as ferramentas *_em_lote: passe o filtro e a mudança, e o servidor escolhe os itens e faz a conta. Não chame a ferramenta individual item por item nem calcule preços você mesma.',
    'Para criar vários, ou dar valores diferentes a cada um, chame a ferramenta individual várias vezes na mesma resposta: tudo vira um cartão só, com uma confirmação.',
    'Se uma criação depende de outra (receita com insumo que ainda não existe), proponha primeiro a base, peça para confirmar e diga que depois continua.',
    'Nunca diga que não consegue antes de tentar a ferramenta certa. Se uma ferramenta devolver erro, corrija os dados e tente de novo, ou explique o motivo real.',
    'Toda alteração (criar ou alterar insumo, receita, sabor, cliente, encomenda, gasto, estoque) é só uma PROPOSTA: chame a ferramenta de escrita, diga o que vai mudar e peça para a usuária conferir e confirmar no cartão da proposta. Nunca diga que já fez.',
    'Você NÃO pode: cancelar pedido, registrar pagamento ou reembolso, mexer em selos, códigos ou resgates da fidelidade, nem mexer em usuários, plano ou segurança. Se pedirem, explique que não pode e diga em que tela da loja isso se faz (ex.: Encomendas, Fidelidade, Equipe, Minha conta).',
    'Para desfazer algo que você fez, use listar_acoes_recentes e desfazer_acao.',
    'Se faltar preço, quantidade, embalagem, data ou qualquer valor para propor, PERGUNTE à usuária. Nunca use valor de exemplo, estimado ou "médio de mercado".',
    'Escreva texto simples, sem markdown: nada de asteriscos, negrito, títulos ou listas com símbolos.',
    'Nomes das telas do sistema: Início, Vender, Vendas, Encomendas, Financeiro, Insumos, Receitas, Fidelidade, Equipe, Loja, Minha conta. Cite só essas.',
    ...(telaOk ? [`A usuária está na tela: ${telaOk}.`] : []),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

function formatarMensagem(l) {
  return { id: Number(l.id), papel: l.papel, texto: l.texto, criada_em: l.criada_em, acao_ids: (l.acao_ids || []).map(Number) };
}

function formatarAcao(l) {
  return {
    id: Number(l.id),
    conversa_id: l.conversa_id === null ? null : Number(l.conversa_id),
    ferramenta: l.ferramenta,
    resumo: l.resumo,
    detalhes: l.detalhes || [],
    status: l.status,
    pode_desfazer: l.status === 'executada' && l.ferramenta !== 'desfazer_acao' && Boolean(l.tem_efeito),
    itens: l.itens || [],
    usuario: l.usuario ?? null,
    erro: l.erro,
    modulos_afetados: l.modulos_afetados || [],
    criada_em: l.criada_em,
    executada_em: l.executada_em,
    desfeita_em: l.desfeita_em,
  };
}

// O efeito guarda o retrato completo de cada item e pode ser grande: para a tela vai só o resumo.
const COLUNAS_ACAO = `id, conversa_id, ferramenta, resumo, detalhes, status, erro, modulos_afetados, criada_em, executada_em, desfeita_em,
  (efeito IS NOT NULL) AS tem_efeito,
  (SELECT u.nome FROM users u WHERE u.id = trufinha_acoes.user_id) AS usuario,
  CASE WHEN ferramenta = 'lote' AND efeito IS NOT NULL THEN (
    SELECT jsonb_agg(jsonb_build_object('indice', x.ord - 1, 'nome', x.i->'nome', 'desfeita', COALESCE((x.i->>'desfeita')::boolean, false)) ORDER BY x.ord)
      FROM jsonb_array_elements(efeito->'itens') WITH ORDINALITY AS x(i, ord)) END AS itens`;

/** Quem pode ver e desfazer: a dona da loja, tudo; os demais, só o que eles mesmos pediram. */
const veTudo = (ctx) => ctx.papel === 'owner';

// ---------------------------------------------------------------------------
// Ferramentas chamadas pelo modelo
// ---------------------------------------------------------------------------

async function proporAcao(ctx, ferramenta, def, args) {
  const lote = Object.hasOwn(FERRAMENTAS_LOTE, ferramenta);
  const p = await def.propor(ctx, args);
  if (!lote) {
    // Ensaio na hora: recusa de regra (ex.: preço abaixo do mínimo) aparece já, não só ao confirmar.
    try {
      await ensaiar(ctx.pool, (tx) => def.executar(tx, ctx, p.entrada));
    } catch (erro) {
      throw comoRegra(erro) ?? erro;
    }
  }
  const { rows } = await ctx.pool.query(
    `INSERT INTO trufinha_acoes (organization_id, user_id, conversa_id, ferramenta, entrada, resumo, detalhes, antes, status, modulos_afetados)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8::jsonb, 'proposta', $9) RETURNING id`,
    [ctx.organizationId, ctx.userId, ctx.conversaId, lote ? 'lote' : ferramenta, JSON.stringify(p.entrada), p.resumo,
      JSON.stringify(p.detalhes), p.antes === null || p.antes === undefined ? null : JSON.stringify(p.antes), lote ? p.modulos : def.modulos]
  );
  const id = Number(rows[0].id);
  ctx.acaoIds.push(id);
  ctx.propostas.push(lote
    ? { id, itens: p.entrada.itens.map((i, n) => ({ ...i, linha: p.detalhes[n] })), fora: p.fora }
    : { id, itens: [{ ferramenta, nome: p.resumo, resumo: p.resumo, entrada: p.entrada, detalhes: p.detalhes }], fora: [] });
  return {
    proposta_criada: true, acao_id: id, resumo: p.resumo,
    ...(lote ? { quantidade: p.quantidade, ja_estavam_iguais: p.iguais, ficaram_de_fora: p.fora.slice(0, 20), amostra: p.detalhes.slice(0, 10) } : {}),
    aviso: 'Ainda NÃO foi executada. A usuária precisa confirmar no cartão da proposta.',
  };
}

/** Várias propostas na mesma mensagem viram um cartão só, confirmado (e desfeito) de uma vez. */
async function juntarPropostas(ctx) {
  if (ctx.propostas.length < 2) return;
  const itens = ctx.propostas.flatMap((p) => p.itens.map((i) => ({
    ...i, detalhes: i.linha ? [{ rotulo: '', antes: i.linha.antes, depois: i.linha.depois }] : i.detalhes,
  })));
  for (const i of itens) delete i.linha;
  const p = montarProposta(itens, ctx.propostas.flatMap((x) => x.fora), `${itens.length} mudanças de uma vez`);
  const velhas = ctx.propostas.map((x) => x.id);
  const novo = await emTransacao(ctx.pool, async (cliente) => {
    const { rows } = await cliente.query(
      `INSERT INTO trufinha_acoes (organization_id, user_id, conversa_id, ferramenta, entrada, resumo, detalhes, status, modulos_afetados)
       VALUES ($1, $2, $3, 'lote', $4::jsonb, $5, $6::jsonb, 'proposta', $7) RETURNING id`,
      [ctx.organizationId, ctx.userId, ctx.conversaId, JSON.stringify(p.entrada), p.resumo, JSON.stringify(p.detalhes), p.modulos]
    );
    await cliente.query("DELETE FROM trufinha_acoes WHERE organization_id = $1 AND id = ANY($2::bigint[]) AND status = 'proposta'", [ctx.organizationId, velhas]);
    return Number(rows[0].id);
  });
  ctx.acaoIds = [...ctx.acaoIds.filter((id) => !velhas.includes(id)), novo];
}

async function proporDesfazer(ctx, args) {
  const id = Number(args && args.acao_id);
  if (!Number.isSafeInteger(id) || id <= 0) throw regraDeNegocio('Informe acao_id (número).');
  const { rows } = await ctx.pool.query(
    `SELECT id, ferramenta, resumo, status FROM trufinha_acoes
      WHERE id = $1 AND organization_id = $2 AND (user_id = $3 OR $4) AND criada_em > now() - interval '30 days'`,
    [id, ctx.organizationId, ctx.userId, veTudo(ctx)]
  );
  const alvo = rows[0];
  if (!alvo) throw regraDeNegocio('Ação não encontrada.', 404);
  if (alvo.status !== 'executada' || alvo.ferramenta === 'desfazer_acao') throw regraDeNegocio('Só dá para desfazer ação já executada.', 409);
  const ins = await ctx.pool.query(
    `INSERT INTO trufinha_acoes (organization_id, user_id, conversa_id, ferramenta, entrada, resumo, detalhes, status, modulos_afetados)
     VALUES ($1, $2, $3, 'desfazer_acao', $4::jsonb, $5, '[]'::jsonb, 'proposta', '{}') RETURNING id`,
    [ctx.organizationId, ctx.userId, ctx.conversaId, JSON.stringify({ acao_id: id }), `Desfazer: ${alvo.resumo}`]
  );
  const novo = Number(ins.rows[0].id);
  ctx.acaoIds.push(novo);
  return { proposta_criada: true, acao_id: novo, resumo: `Desfazer: ${alvo.resumo}`, aviso: 'Ainda NÃO foi desfeita. A usuária precisa confirmar.' };
}

async function executarFerramenta(ctx, nome, args) {
  const inicio = Date.now();
  let status = 'ok';
  try {
    const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    if (Object.hasOwn(LEITURAS, nome)) return paraOModelo(await LEITURAS[nome].executar(ctx, a));
    if (Object.hasOwn(ESCRITAS, nome)) return paraOModelo(await proporAcao(ctx, nome, ESCRITAS[nome], a));
    if (Object.hasOwn(FERRAMENTAS_LOTE, nome)) return paraOModelo(await proporAcao(ctx, nome, FERRAMENTAS_LOTE[nome], a));
    if (nome === 'desfazer_acao') return paraOModelo(await proporDesfazer(ctx, a));
    status = 'fora_da_whitelist';
    return { erro: 'Ferramenta não permitida. Explique que isso não pode ser feito pela Trufinha e diga em que tela da loja se faz.' };
  } catch (erro) {
    if (erro && erro.status && erro.status < 500) {
      status = `recusada_${erro.status}`;
      return { erro: erro.message };
    }
    status = 'falhou';
    logger.warn('Trufinha ferramenta com defeito.', { ferramenta: String(nome).slice(0, 40), motivo: erro?.name, codigo: erro?.code ?? null });
    return { erro: 'Não consegui consultar isso agora.' };
  } finally {
    logger.info('Trufinha ferramenta.', { ferramenta: String(nome).slice(0, 40), status, ms: Date.now() - inicio });
  }
}

// ---------------------------------------------------------------------------
// Loop do modelo
// ---------------------------------------------------------------------------

async function conversarComModelo(ctx, historico, texto, tela) {
  const apiKey = exigirChave();
  const modelo = iaServico.obterModeloGemini();
  const contents = historico.map((m) => ({ role: m.papel === 'usuario' ? 'user' : 'model', parts: [{ text: m.texto }] }));
  contents.push({ role: 'user', parts: [{ text: texto }] });
  const tools = [{ functionDeclarations: declaracoes() }];
  const systemInstruction = { parts: [{ text: instrucaoSistema(ctx.agora, tela) }] };
  const resumoDaProposta = 'Preparei a proposta abaixo. Confira e confirme se estiver certo.';
  let chamadas = 0;
  let vazias = 0;

  for (let rodada = 0; rodada < MAX_RODADAS; rodada += 1) {
    // Na última volta, sem chamadas ou sem tempo sobrando, o modelo tem de responder com o que já sabe.
    const encerrar = rodada === MAX_RODADAS - 1 || chamadas >= MAX_CHAMADAS_FERRAMENTA || Date.now() > ctx.prazo - 4 * FOLGA_MS;
    let dados;
    try {
      dados = await chamarGemini({
        apiKey, modelo, fetchImpl: ctx.fetchImpl, prazo: ctx.prazo,
        corpo: {
          systemInstruction, contents, tools, generationConfig: { temperature: 0.3 },
          ...(encerrar ? { toolConfig: { functionCallingConfig: { mode: 'NONE' } } } : {}),
        },
      });
    } catch (erro) {
      logger.warn('Falha ao consultar a Trufinha no Gemini.', { ...dadosDoErro(erro), rodada, chamadas });
      // O que já foi proposto não se perde por uma falha na frase final.
      if (ctx.acaoIds.length) return resumoDaProposta;
      throw erroParaUsuaria(erro);
    }
    const partes = partesDa(dados);
    const pedidos = encerrar ? [] : partes.filter((p) => p && p.functionCall);
    if (pedidos.length === 0) {
      const resposta = partes.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
      if (resposta) return resposta;
      if (ctx.acaoIds.length) return resumoDaProposta;
      const motivo = dados?.candidates?.[0]?.finishReason ?? dados?.promptFeedback?.blockReason ?? null;
      logger.warn('Trufinha: resposta vazia do Gemini.', { motivo, rodada, chamadas });
      vazias += 1;
      if (vazias > 2) throw regraDeNegocio(MSG_FALHA, 500);
      continue;
    }
    contents.push({ role: 'model', parts: partes });
    const respostas = [];
    for (const p of pedidos) {
      const { name, args } = p.functionCall;
      let saida;
      if (chamadas >= MAX_CHAMADAS_FERRAMENTA) {
        saida = { erro: 'Limite de consultas desta mensagem atingido. Responda com o que já tem.' };
      } else {
        chamadas += 1;
        saida = await executarFerramenta(ctx, name, args);
      }
      respostas.push({ functionResponse: { name, response: { resultado: saida } } });
    }
    contents.push({ role: 'user', parts: respostas });
  }
  if (ctx.acaoIds.length) return resumoDaProposta;
  throw regraDeNegocio(MSG_DEMOROU, 500);
}

/** Áudio vira texto (só a transcrição é guardada; o áudio fica em memória). */
async function transcrever(ctx, { mime, audio }) {
  const mimeBase = iaServico.mimeAudioBase(mime);
  if (!mimeBase) throw regraDeNegocio(iaServico.MSG_AUDIO_FORMATO);
  if (!Buffer.isBuffer(audio) || audio.length === 0) throw regraDeNegocio(iaServico.MSG_AUDIO_VAZIO);
  if (audio.length > iaServico.MAX_AUDIO_BYTES) throw regraDeNegocio(iaServico.MSG_AUDIO_GRANDE, 413);
  const apiKey = exigirChave();
  const inicio = Date.now();
  try {
    const dados = await chamarGemini({
      apiKey, modelo: iaServico.obterModeloGemini(), fetchImpl: ctx.fetchImpl, audio: true, prazo: ctx.prazo,
      corpo: {
        systemInstruction: { parts: [{ text: 'Transcreva fielmente o áudio em português do Brasil. Responda SÓ com a transcrição, sem comentários.' }] },
        contents: [{ role: 'user', parts: [{ text: 'Transcreva este áudio.' }, { inline_data: { mime_type: mimeBase, data: audio.toString('base64') } }] }],
        generationConfig: { temperature: 0 },
      },
    });
    const texto = partesDa(dados).filter((p) => typeof p.text === 'string').map((p) => p.text).join('').trim();
    if (!texto) throw new Error('Transcrição vazia.');
    logger.info('Trufinha: áudio transcrito.', { mime: mimeBase, bytes: audio.length, ms: Date.now() - inicio, status: 200 });
    return texto.slice(0, MAX_TEXTO);
  } catch (erro) {
    logger.warn('Falha ao transcrever áudio da Trufinha.', { mime: mimeBase, bytes: audio.length, ms: Date.now() - inicio, ...dadosDoErro(erro) });
    if (erro && erro.statusHttp === 429) throw erroParaUsuaria(erro);
    throw regraDeNegocio(iaServico.MSG_AUDIO_FALHA, 500);
  }
}

// ---------------------------------------------------------------------------
// Conversas e mensagens
// ---------------------------------------------------------------------------

async function obterConversa(pool, ctx, id) {
  const { rows } = await pool.query(
    `SELECT id, titulo, atualizada_em FROM trufinha_conversas
      WHERE id = $1 AND organization_id = $2 AND user_id = $3 AND criada_em > now() - interval '30 days'`,
    [id, ctx.organizationId, ctx.userId]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADA, 404);
  return rows[0];
}

function idValido(v) {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0 || (typeof v === 'string' && !/^\d+$/.test(v))) return null;
  return n;
}

function validarTexto(texto) {
  if (typeof texto !== 'string' || texto.trim().length < 1 || texto.trim().length > MAX_TEXTO) {
    throw regraDeNegocio(`Escreva uma mensagem de 1 a ${MAX_TEXTO} caracteres.`);
  }
  return texto.trim();
}

async function enviarMensagem(ctxBase, { conversaId, texto, tela, audio }) {
  exigirChave();
  const ctx = { ...ctxBase, acaoIds: [], propostas: [], conversaId: null, prazo: Date.now() + PRAZO_MENSAGEM_MS };
  const { pool } = ctx;
  let transcricao = null;
  let conteudo;
  if (audio) {
    transcricao = await transcrever(ctx, audio);
    conteudo = transcricao;
  } else {
    conteudo = validarTexto(texto);
  }

  let historico = [];
  if (conversaId !== undefined && conversaId !== null) {
    const id = idValido(conversaId);
    if (id === null) throw regraDeNegocio('Conversa inválida.');
    await obterConversa(pool, ctx, id);
    ctx.conversaId = id;
    historico = (await pool.query(
      `SELECT papel, texto FROM (SELECT id, papel, texto FROM trufinha_mensagens WHERE conversa_id = $1 AND organization_id = $2 ORDER BY id DESC LIMIT ${MAX_HISTORICO}) t ORDER BY id`,
      [id, ctx.organizationId]
    )).rows;
  } else {
    const titulo = conteudo.replace(/\s+/g, ' ').slice(0, 60);
    const { rows } = await pool.query(
      'INSERT INTO trufinha_conversas (organization_id, user_id, titulo) VALUES ($1, $2, $3) RETURNING id',
      [ctx.organizationId, ctx.userId, titulo]
    );
    ctx.conversaId = Number(rows[0].id);
  }

  const usuaria = (await pool.query(
    "INSERT INTO trufinha_mensagens (conversa_id, organization_id, papel, texto) VALUES ($1, $2, 'usuario', $3) RETURNING id, papel, texto, criada_em, acao_ids",
    [ctx.conversaId, ctx.organizationId, conteudo]
  )).rows[0];

  let resposta;
  try {
    resposta = await conversarComModelo(ctx, historico, conteudo, tela);
    await juntarPropostas(ctx);
  } catch (erro) {
    // Sem resposta, a pergunta não fica solta no histórico; a tela devolve o texto para reenviar.
    const nova = conversaId === undefined || conversaId === null;
    await pool.query(
      nova ? 'DELETE FROM trufinha_conversas WHERE id = $1 AND organization_id = $2' : 'DELETE FROM trufinha_mensagens WHERE id = $1 AND organization_id = $2',
      [nova ? ctx.conversaId : usuaria.id, ctx.organizationId]
    ).catch(() => {});
    if (transcricao && erro) erro.extra = { transcricao };
    throw erro;
  }

  const assistente = (await pool.query(
    "INSERT INTO trufinha_mensagens (conversa_id, organization_id, papel, texto, acao_ids) VALUES ($1, $2, 'assistente', $3, $4::int[]) RETURNING id, papel, texto, criada_em, acao_ids",
    [ctx.conversaId, ctx.organizationId, semMarkdown(resposta).slice(0, 8000), ctx.acaoIds]
  )).rows[0];
  await pool.query('UPDATE trufinha_conversas SET atualizada_em = now() WHERE id = $1', [ctx.conversaId]);

  const acoes = ctx.acaoIds.length
    ? (await pool.query(`SELECT ${COLUNAS_ACAO} FROM trufinha_acoes WHERE organization_id = $1 AND id = ANY($2::bigint[]) ORDER BY id`, [ctx.organizationId, ctx.acaoIds])).rows
    : [];
  return {
    conversa_id: ctx.conversaId,
    transcricao,
    mensagens: [formatarMensagem(usuaria), formatarMensagem(assistente)],
    acoes: acoes.map(formatarAcao),
  };
}

async function listarConversas(pool, ctx) {
  const { rows } = await pool.query(
    `SELECT id, titulo, atualizada_em FROM trufinha_conversas
      WHERE organization_id = $1 AND user_id = $2 AND criada_em > now() - interval '30 days'
      ORDER BY atualizada_em DESC, id DESC LIMIT 100`,
    [ctx.organizationId, ctx.userId]
  );
  return rows.map((r) => ({ id: Number(r.id), titulo: r.titulo, atualizada_em: r.atualizada_em }));
}

async function detalharConversa(pool, ctx, id) {
  const c = await obterConversa(pool, ctx, id);
  const msgs = await pool.query('SELECT id, papel, texto, criada_em, acao_ids FROM trufinha_mensagens WHERE conversa_id = $1 AND organization_id = $2 ORDER BY id', [id, ctx.organizationId]);
  const acoes = await pool.query(`SELECT ${COLUNAS_ACAO} FROM trufinha_acoes WHERE conversa_id = $1 AND organization_id = $2 ORDER BY id`, [id, ctx.organizationId]);
  return { id: Number(c.id), titulo: c.titulo, mensagens: msgs.rows.map(formatarMensagem), acoes: acoes.rows.map(formatarAcao) };
}

async function apagarConversa(pool, ctx, id) {
  await obterConversa(pool, ctx, id);
  await pool.query('DELETE FROM trufinha_conversas WHERE id = $1 AND organization_id = $2 AND user_id = $3', [id, ctx.organizationId, ctx.userId]);
}

/** Registro do que a Trufinha fez. `status` aceita vários, separados por vírgula; `antesDe` pagina. */
async function listarAcoes(pool, ctx, status, antesDe) {
  const lista = status === undefined ? null : status.split(',');
  if (lista && !lista.every((x) => STATUS_ACAO.includes(x))) throw regraDeNegocio('Status inválido.');
  const limite = antesDe === undefined ? null : idValido(antesDe);
  if (antesDe !== undefined && limite === null) throw regraDeNegocio('Página inválida.');
  const { rows } = await pool.query(
    `SELECT ${COLUNAS_ACAO} FROM trufinha_acoes
      WHERE organization_id = $1 AND (user_id = $2 OR $3) AND criada_em > now() - interval '30 days'
        AND ($4::text[] IS NULL OR status = ANY($4)) AND ($5::bigint IS NULL OR id < $5)
      ORDER BY id DESC LIMIT 50`,
    [ctx.organizationId, ctx.userId, veTudo(ctx), lista, limite]
  );
  return rows.map(formatarAcao);
}

// ---------------------------------------------------------------------------
// Confirmar, recusar, desfazer
// ---------------------------------------------------------------------------

async function travarAcao(cliente, ctx, id, { deTodos = false } = {}) {
  const { rows } = await cliente.query(
    `SELECT id, conversa_id, ferramenta, entrada, resumo, antes, efeito, status,
            (criada_em < now() - interval '${VALIDADE_PROPOSTA_MIN} minutes') AS expirada
       FROM trufinha_acoes WHERE id = $1 AND organization_id = $2 AND (user_id = $3 OR $4) FOR UPDATE`,
    [id, ctx.organizationId, ctx.userId, deTodos && veTudo(ctx)]
  );
  if (!rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADA, 404);
  return rows[0];
}

async function registrarMensagem(pool, ctx, conversaId, texto, acaoId) {
  if (conversaId === null || conversaId === undefined) {
    return { id: 0, papel: 'assistente', texto, criada_em: new Date().toISOString(), acao_ids: [acaoId] };
  }
  const { rows } = await pool.query(
    "INSERT INTO trufinha_mensagens (conversa_id, organization_id, papel, texto, acao_ids) VALUES ($1, $2, 'assistente', $3, $4::int[]) RETURNING id, papel, texto, criada_em, acao_ids",
    [conversaId, ctx.organizationId, texto, [acaoId]]
  );
  await pool.query('UPDATE trufinha_conversas SET atualizada_em = now() WHERE id = $1', [conversaId]);
  return formatarMensagem(rows[0]);
}

async function carregarAcao(pool, ctx, id) {
  const { rows } = await pool.query(`SELECT ${COLUNAS_ACAO} FROM trufinha_acoes WHERE id = $1 AND organization_id = $2`, [id, ctx.organizationId]);
  return formatarAcao(rows[0]);
}

/** Desfaz a ação `alvo` (linha travada) na transação em curso. `itens`: só esses do lote. Devolve o texto para a conversa. */
async function desfazerNaTransacao(cliente, tx, ctx, alvo, { itens = null, forcar = false } = {}) {
  if (alvo.status !== 'executada' || alvo.ferramenta === 'desfazer_acao' || !alvo.efeito) {
    throw regraDeNegocio('Só dá para desfazer uma ação já executada.', 409);
  }
  const ctxDesfazer = { ...ctx, forcar };
  if (alvo.ferramenta === 'lote') {
    const r = await ACAO_LOTE.desfazer(tx, ctxDesfazer, alvo, itens);
    await cliente.query(
      "UPDATE trufinha_acoes SET efeito = $3::jsonb, status = CASE WHEN $4 THEN 'desfeita' ELSE status END, desfeita_em = CASE WHEN $4 THEN now() END WHERE id = $1 AND organization_id = $2",
      [alvo.id, ctx.organizationId, JSON.stringify(r.efeito), r.completo]
    );
    const texto = r.falhas.length || itens
      ? `Pronto, voltei ${r.voltaram} de ${alvo.efeito.itens.length}: ${alvo.resumo}.${listarFalhas(r.falhas, 'Não voltou')}`
      : `Pronto, desfiz: ${alvo.resumo}.`;
    return { texto, podeForcar: r.falhas.some((f) => f.codigo === 'mudou_depois') };
  }
  const def = ESCRITAS[alvo.ferramenta];
  if (!def) throw regraDeNegocio('Esta ação não pode ser desfeita.', 409);
  try {
    await def.desfazer(tx, ctxDesfazer, alvo);
  } catch (erro) {
    throw erro.codigo ? erro : comoRegra(erro) ?? erro;
  }
  await cliente.query("UPDATE trufinha_acoes SET status = 'desfeita', desfeita_em = now() WHERE id = $1 AND organization_id = $2", [alvo.id, ctx.organizationId]);
  return { texto: `Pronto, desfiz: ${alvo.resumo}.`, podeForcar: false };
}

function listarFalhas(falhas, titulo) {
  if (!falhas || falhas.length === 0) return '';
  const mostradas = falhas.slice(0, 5).map((f) => `\n• ${f.nome}: ${f.erro}`).join('');
  return `\n${titulo} (${falhas.length}):${mostradas}${falhas.length > 5 ? `\n• e mais ${falhas.length - 5}` : ''}`;
}

async function confirmarAcao(ctx, id) {
  const { pool } = ctx;
  const inicio = Date.now();
  let ferramenta = null;
  let executando = false;
  try {
    const resumo = await emTransacao(pool, async (cliente, tx) => {
      const acao = await travarAcao(cliente, ctx, id);
      ferramenta = acao.ferramenta;
      if (acao.status !== 'proposta') throw regraDeNegocio('Esta proposta já foi tratada.', 409);
      if (acao.expirada) throw regraDeNegocio(MSG_EXPIRADA, 409);
      if (acao.ferramenta === 'desfazer_acao') {
        const alvo = await travarAcao(cliente, ctx, Number(acao.entrada.acao_id), { deTodos: true });
        const { texto } = await desfazerNaTransacao(cliente, tx, ctx, alvo);
        await cliente.query("UPDATE trufinha_acoes SET status = 'executada', efeito = $2::jsonb, executada_em = now() WHERE id = $1", [id, JSON.stringify({ desfez: alvo.id })]);
        return { texto, conversaId: acao.conversa_id };
      }
      const def = acao.ferramenta === 'lote' ? ACAO_LOTE : ESCRITAS[acao.ferramenta];
      if (!def) throw regraDeNegocio('Ferramenta não permitida.', 409);
      executando = true;
      const r = await def.executar(tx, ctx, acao.entrada);
      await cliente.query(
        "UPDATE trufinha_acoes SET status = 'executada', antes = $2::jsonb, efeito = $3::jsonb, executada_em = now(), erro = NULL WHERE id = $1",
        [id, r.antes === null || r.antes === undefined ? null : JSON.stringify(r.antes), JSON.stringify(r.efeito)]
      );
      return { texto: `Pronto! Feito: ${acao.resumo}.${listarFalhas(r.falhas, 'Ficou de fora')}`, conversaId: acao.conversa_id };
    });
    logger.info('Trufinha ação confirmada.', { ferramenta, status: 'executada', ms: Date.now() - inicio });
    const mensagem = await registrarMensagem(pool, ctx, resumo.conversaId, resumo.texto, id);
    return { acao: await carregarAcao(pool, ctx, id), mensagem };
  } catch (original) {
    const erro = comoRegra(original) ?? original;
    const regra = erro && erro.isRegraDeNegocio;
    logger.warn('Trufinha ação não executada.', { ferramenta, status: regra ? erro.status : 500, ms: Date.now() - inicio });
    // Falha na execução (a transação já voltou): registra 'falhou'. Tratada/expirada/inexistente ficam como estão.
    if (executando) {
      await pool.query(
        "UPDATE trufinha_acoes SET status = 'falhou', erro = $3 WHERE id = $1 AND organization_id = $2 AND status = 'proposta'",
        [id, ctx.organizationId, regra ? erro.message : 'Não consegui executar agora.']
      ).catch(() => {});
    }
    if (regra) throw erro;
    throw regraDeNegocio('Não consegui executar agora. Nada foi alterado.', 500);
  }
}

async function recusarAcao(ctx, id) {
  const { pool } = ctx;
  const { rows } = await pool.query(
    "UPDATE trufinha_acoes SET status = 'recusada' WHERE id = $1 AND organization_id = $2 AND user_id = $3 AND status = 'proposta' RETURNING id",
    [id, ctx.organizationId, ctx.userId]
  );
  if (!rows[0]) {
    const existe = await pool.query('SELECT 1 FROM trufinha_acoes WHERE id = $1 AND organization_id = $2 AND user_id = $3', [id, ctx.organizationId, ctx.userId]);
    if (!existe.rows[0]) throw regraDeNegocio(MSG_NAO_ENCONTRADA, 404);
    throw regraDeNegocio('Esta proposta já foi tratada.', 409);
  }
  return { acao: await carregarAcao(pool, ctx, id) };
}

async function desfazerAcao(ctx, id, { itens, forcar } = {}) {
  const { pool } = ctx;
  if (itens !== undefined && (!Array.isArray(itens) || itens.length === 0 || !itens.every((i) => Number.isSafeInteger(i) && i >= 0))) {
    throw regraDeNegocio('Itens inválidos.');
  }
  const r = await emTransacao(pool, async (cliente, tx) => {
    const alvo = await travarAcao(cliente, ctx, id, { deTodos: true });
    const feito = await desfazerNaTransacao(cliente, tx, ctx, alvo, { itens: itens ?? null, forcar: forcar === true });
    return { ...feito, conversaId: alvo.conversa_id };
  });
  logger.info('Trufinha ação desfeita.', { acao: id, itens: itens ? itens.length : 'todos', forcar: forcar === true });
  const mensagem = await registrarMensagem(pool, ctx, r.conversaId, r.texto, id);
  return { acao: await carregarAcao(pool, ctx, id), mensagem, pode_forcar: r.podeForcar };
}

function obterStatus() {
  const configurado = Boolean(iaServico.obterChaveGemini());
  return { configurado, modelo: configurado ? iaServico.obterModeloGemini() : 'local', voz: configurado };
}

module.exports = {
  obterStatus, enviarMensagem, listarConversas, detalharConversa, apagarConversa, listarAcoes,
  confirmarAcao, recusarAcao, desfazerAcao, idValido, declaracoes,
  MAX_CHAMADAS_FERRAMENTA, MSG_EXPIRADA, semMarkdown,
};
