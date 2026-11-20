'use strict';
/**
 * Templates de e-mail do La-Doces, em português do Brasil.
 *
 * Cada template é descrito uma vez (assunto + conteúdo) e vira duas versões: HTML e texto.
 * Todo dado vindo do usuário passa por escaparHtml antes de entrar no HTML. Os links usam
 * APP_URL (passada pelo serviço), nunca um valor padrão.
 */

const TEMPLATES = Object.freeze([
  'confirmacao_email',
  'cadastro_duplicado',
  'redefinicao_senha',
  'senha_alterada',
]);

const MARCA = 'La-Doces';
const MAPA_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa para uso dentro de HTML (texto e atributos). */
function escaparHtml(valor) {
  return String(valor).replace(/[&<>"']/g, (caractere) => MAPA_ESCAPE[caractere]);
}

/** Remove quebras e espaços repetidos de um texto livre (evita linhas forjadas no corpo). */
function limparTexto(valor) {
  return String(valor ?? '').replace(/\s+/g, ' ').trim();
}

/** APP_URL absoluta http(s), sem barra final. Lança erro se for inválida. */
function normalizarAppUrl(appUrl) {
  let url;
  try {
    url = new URL(String(appUrl));
  } catch {
    throw new Error('APP_URL inválida');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('APP_URL deve começar com http:// ou https://');
  }
  return url.toString().replace(/\/+$/, '');
}

const DEFINICOES = {
  confirmacao_email: {
    assunto: 'Confirme seu e-mail no La-Doces',
    conteudo: ({ nome, token }, appUrl) => ({
      titulo: 'Confirme seu e-mail',
      paragrafos: [
        `Olá${nome ? `, ${nome}` : ''}! Falta só um passo para usar o ${MARCA}: confirmar seu e-mail.`,
        'O link vale por 24 horas e pode ser usado apenas uma vez.',
      ],
      acao: { texto: 'Confirmar meu e-mail', url: `${appUrl}/confirmar-email?token=${encodeURIComponent(token)}` },
      aviso: 'Se você não criou uma conta no La-Doces, pode ignorar esta mensagem.',
    }),
  },
  cadastro_duplicado: {
    assunto: 'Tentativa de cadastro no La-Doces',
    conteudo: (_dados, appUrl) => ({
      titulo: 'Alguém tentou criar uma conta com o seu e-mail',
      paragrafos: [
        `Alguém tentou cadastrar este e-mail no ${MARCA}. Nenhuma conta nova foi criada.`,
        'Se foi você, entre na sua conta com a senha ou recupere o acesso.',
      ],
      acao: { texto: 'Recuperar o acesso', url: `${appUrl}/esqueci-senha` },
      aviso: 'Se não foi você, não precisa fazer nada. Sua conta continua segura.',
    }),
  },
  redefinicao_senha: {
    assunto: 'Código para redefinir sua senha no La-Doces',
    conteudo: ({ nome, codigo }, appUrl) => ({
      titulo: 'Redefinir sua senha',
      paragrafos: [
        `Olá${nome ? `, ${nome}` : ''}! Use o código abaixo para criar uma nova senha no ${MARCA}.`,
        'O código vale por 15 minutos e só pode ser usado uma vez.',
      ],
      destaque: codigo,
      acao: { texto: 'Redefinir minha senha', url: `${appUrl}/redefinir-senha` },
      aviso: 'Se você não pediu a redefinição, ignore esta mensagem. Ninguém muda sua senha sem o código.',
    }),
  },
  senha_alterada: {
    assunto: 'Sua senha do La-Doces foi alterada',
    conteudo: ({ nome }, appUrl) => ({
      titulo: 'Sua senha foi alterada',
      paragrafos: [
        `Olá${nome ? `, ${nome}` : ''}! A senha da sua conta no ${MARCA} acabou de ser alterada.`,
        'Todas as sessões abertas foram encerradas. Entre de novo com a nova senha.',
      ],
      acao: { texto: 'Entrar no La-Doces', url: `${appUrl}/entrar` },
      aviso: 'Se não foi você, recupere o acesso agora pelo link acima.',
    }),
  },
};

function renderHtml(c) {
  const paragrafos = c.paragrafos.map((p) => `<p style="margin:0 0 12px">${escaparHtml(p)}</p>`).join('');
  const destaque = c.destaque
    ? `<p style="margin:16px 0;font-size:28px;font-weight:bold;letter-spacing:6px">${escaparHtml(c.destaque)}</p>`
    : '';
  const acao = c.acao
    ? `<p style="margin:20px 0"><a href="${escaparHtml(c.acao.url)}" style="background:#b5335a;color:#ffffff;padding:12px 18px;border-radius:6px;text-decoration:none">${escaparHtml(c.acao.texto)}</a></p>
<p style="margin:0 0 12px;font-size:13px">Se o botão não funcionar, copie este endereço: ${escaparHtml(c.acao.url)}</p>`
    : '';
  return `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><title>${escaparHtml(c.titulo)}</title></head>
<body style="font-family:Arial,sans-serif;color:#2b2b2b;background:#fdf8f4;padding:16px">
<div style="max-width:560px;margin:0 auto;background:#ffffff;padding:24px;border-radius:8px">
<h1 style="font-size:20px;margin:0 0 16px;color:#b5335a">${MARCA}</h1>
<h2 style="font-size:18px;margin:0 0 12px">${escaparHtml(c.titulo)}</h2>
${paragrafos}${destaque}${acao}
<p style="margin:20px 0 0;font-size:13px;color:#6b6b6b">${escaparHtml(c.aviso)}</p>
</div>
</body>
</html>`;
}

function renderTexto(c) {
  const linhas = [`${MARCA} - ${c.titulo}`, '', ...c.paragrafos];
  if (c.destaque) linhas.push('', `Código: ${c.destaque}`);
  if (c.acao) linhas.push('', `${c.acao.texto}: ${c.acao.url}`);
  linhas.push('', c.aviso);
  return linhas.join('\n');
}

/**
 * Monta { assunto, text, html } do template. `dados` traz só o necessário (ex.: nome, token,
 * codigo). Lança erro para template desconhecido ou APP_URL inválida.
 */
function montarMensagem(template, dados = {}, { appUrl } = {}) {
  const definicao = DEFINICOES[template];
  if (!definicao) throw new TypeError(`template de e-mail desconhecido: ${String(template)}`);
  const base = normalizarAppUrl(appUrl);
  const dadosLimpos = {
    nome: dados.nome ? limparTexto(dados.nome) : '',
    token: dados.token,
    codigo: dados.codigo,
  };
  const conteudo = definicao.conteudo(dadosLimpos, base);
  return {
    assunto: definicao.assunto,
    text: renderTexto(conteudo),
    html: renderHtml(conteudo),
  };
}

module.exports = { TEMPLATES, escaparHtml, montarMensagem, normalizarAppUrl };
