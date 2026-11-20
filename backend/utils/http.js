// Resposta padrão para erros inesperados (HTTP 500). Centraliza o par
// "log + payload" que antes estava repetido, idêntico, em dezenas de handlers
// de rota. Manter num só lugar facilita evoluir o tratamento (ex.: enviar para
// um monitor/Sentry) sem caçar cada catch.
const logger = require('./logger');

function serverError(res, err, message = 'Erro interno do servidor.') {
    logger.error('Erro:', err);
    return res.status(500).json({ error: message });
}

// Erro de REGRA DE NEGÓCIO (peça indisponível, saldo insuficiente, prazo
// inválido): não é defeito do servidor, é informação que o operador precisa ler
// na tela para saber o que fazer. O `status` viaja no próprio erro, e as rotas
// só repassam — ver responderErro abaixo.
//
// Existia uma cópia deste helper em cada serviço do pacote premium, e uma delas
// com os argumentos INVERTIDOS (status, message). Copiar uma linha de um arquivo
// para o outro produzia `res.status("mensagem")` silenciosamente; por isso a
// definição agora é única.
function regraDeNegocio(message, status = 400) {
    const err = new Error(message);
    err.status = status;
    err.isRegraDeNegocio = true;
    return err;
}

// Resposta padrão das rotas: erro com `status` é regra de negócio e devolve o
// motivo real; qualquer outra coisa é defeito e vira 500 genérico.
function responderErro(res, err) {
    if (err && err.status) return res.status(err.status).json({ error: err.message });
    return serverError(res, err);
}

module.exports = { serverError, regraDeNegocio, responderErro };
