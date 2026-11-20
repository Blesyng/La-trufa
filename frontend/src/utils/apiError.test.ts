import { describe, it, expect } from 'vitest';
import { mensagemDeErro } from './apiError';

// O backend responde `{ error: string }`. Este helper é o único ponto que lê
// esse campo — se ele errar, TODA tela mostra a mensagem errada ao usuário.
describe('mensagemDeErro', () => {
  it('usa a mensagem que o backend mandou', () => {
    const err = { response: { data: { error: 'Pedido não encontrado.' } } };
    expect(mensagemDeErro(err, 'Erro ao salvar')).toBe('Pedido não encontrado.');
  });

  it('cai no texto padrão quando o backend não mandou mensagem', () => {
    expect(mensagemDeErro({ response: { data: {} } }, 'Erro ao salvar')).toBe('Erro ao salvar');
    expect(mensagemDeErro({ response: {} }, 'Erro ao salvar')).toBe('Erro ao salvar');
    expect(mensagemDeErro({}, 'Erro ao salvar')).toBe('Erro ao salvar');
  });

  it('cai no texto padrão quando a mensagem do backend é vazia', () => {
    expect(mensagemDeErro({ response: { data: { error: '' } } }, 'Erro ao salvar')).toBe('Erro ao salvar');
  });

  it('ignora erro sem resposta HTTP (falha de rede) e não vaza texto técnico', () => {
    const err = { message: 'Request failed with status code 500' };
    expect(mensagemDeErro(err, 'Sem conexão')).toBe('Sem conexão');
  });

  it('ignora campo error que não é string', () => {
    expect(mensagemDeErro({ response: { data: { error: { codigo: 1 } } } }, 'Erro')).toBe('Erro');
  });

  it('aceita null e undefined', () => {
    expect(mensagemDeErro(null, 'Erro')).toBe('Erro');
    expect(mensagemDeErro(undefined, 'Erro')).toBe('Erro');
  });

  it('tem um texto padrão próprio quando a tela não informa nenhum', () => {
    expect(mensagemDeErro(new Error('x'))).toBe('Não foi possível concluir. Tente novamente.');
  });

  it('permite texto padrão vazio (telas que só querem comparar a mensagem)', () => {
    expect(mensagemDeErro({}, '')).toBe('');
  });
});
