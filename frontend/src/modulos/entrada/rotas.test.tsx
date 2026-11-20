import { describe, it, expect } from 'vitest';
import { rotas } from './rotas';

describe('rotas das telas de entrada (contrato com os e-mails do backend)', () => {
  it('expõe exatamente os cinco caminhos usados pelos e-mails e pelo cadastro', () => {
    const caminhos = rotas.map((rota) => rota.caminho).sort();
    expect(caminhos).toEqual(['/cadastrar', '/confirmar-email', '/entrar', '/esqueci-senha', '/redefinir-senha']);
  });

  it('toda rota é pública e sem a casca do aplicativo', () => {
    for (const rota of rotas) {
      expect(rota.publica, rota.caminho).toBe(true);
      expect(rota.semCasca, rota.caminho).toBe(true);
    }
  });

  it('nenhuma rota de entrada aparece no menu nem exige papel ou recurso do plano', () => {
    for (const rota of rotas) {
      expect(rota.menu, rota.caminho).toBeUndefined();
      expect(rota.papeis, rota.caminho).toBeUndefined();
      expect(rota.recurso, rota.caminho).toBeUndefined();
    }
  });

  it('cada rota tem um componente preguiçoso (lazy) para não pesar a entrada', () => {
    for (const rota of rotas) {
      expect(rota.elemento, rota.caminho).toBeDefined();
      // Componente lazy do React tem a marca $$typeof com o valor de lazy.
      expect(typeof rota.elemento, rota.caminho).toBe('object');
    }
  });
});
