import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContextValue';
import { AssinaturaContext, type EstadoAssinatura, type SituacaoAssinatura } from './contextos';
import { obterAssinatura, type AssinaturaAtual } from './servicos';

interface EstadoLocal {
  chave: string;
  status: SituacaoAssinatura;
  assinatura: AssinaturaAtual | null;
}

// Consulta GET /api/assinatura uma vez por sessão (e de novo só em "recarregar").
// Sem sessão, não há consulta. A chave (usuário + versão) impede mostrar a assinatura
// de um usuário anterior depois de sair e entrar de novo.
export const AssinaturaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [versao, setVersao] = useState(0);
  const [local, setLocal] = useState<EstadoLocal>({ chave: '', status: 'carregando', assinatura: null });

  const usuarioId = user ? String(user.id ?? user.email ?? 'sessao') : null;
  const chaveAtual = usuarioId ? `${usuarioId}:${versao}` : null;

  useEffect(() => {
    if (!chaveAtual) return;
    let ativo = true;
    obterAssinatura()
      .then((assinatura) => {
        if (ativo) setLocal({ chave: chaveAtual, status: 'pronto', assinatura });
      })
      .catch(() => {
        if (ativo) setLocal({ chave: chaveAtual, status: 'erro', assinatura: null });
      });
    return () => {
      ativo = false;
    };
  }, [chaveAtual]);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  const valor = useMemo<EstadoAssinatura>(() => {
    if (!chaveAtual) {
      return { status: 'semSessao', assinatura: null, recarregar, temRecurso: () => false };
    }
    const atual: EstadoLocal =
      local.chave === chaveAtual ? local : { chave: chaveAtual, status: 'carregando', assinatura: null };
    return {
      status: atual.status,
      assinatura: atual.assinatura,
      recarregar,
      temRecurso: (recurso: string) =>
        atual.status === 'pronto' && atual.assinatura !== null && atual.assinatura.plano.recursos.includes(recurso),
    };
  }, [chaveAtual, local, recarregar]);

  return <AssinaturaContext.Provider value={valor}>{children}</AssinaturaContext.Provider>;
};
