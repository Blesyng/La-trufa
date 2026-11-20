-- Migração 0002: motor de planos (catálogo de planos e assinatura de cada loja).
-- Dinheiro em CENTAVOS inteiros.
-- PREÇOS PROVISÓRIOS: os valores abaixo são de teste. O Anderson define os preços finais
-- depois do piloto (plano-execucao.md, G9). Para mudar, crie migração nova; não edite esta.
-- Sem BEGIN/COMMIT: a transação é do runner (db/migrate.js).

-- Catálogo global de planos (não pertence a uma loja, por isso não tem organization_id).
CREATE TABLE plans (
  id bigserial PRIMARY KEY,
  codigo text NOT NULL UNIQUE CHECK (codigo ~ '^[a-z0-9_]+$'),
  nome text NOT NULL,
  preco_centavos integer NOT NULL CHECK (preco_centavos >= 0),
  ativo boolean NOT NULL DEFAULT true,
  limites jsonb NOT NULL DEFAULT '{}'::jsonb,
  recursos text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Lista fechada de recursos: o mesmo conjunto de utils/planFeatures.js.
  CONSTRAINT plans_recursos_validos CHECK (
    recursos <@ ARRAY['receitas_ilimitadas', 'loja_online', 'pdv', 'delivery_hub', 'lote_rastreabilidade', 'multiusuario']::text[]
  )
);

-- Assinatura da loja. Histórico: cada mudança de plano é uma linha nova, a última (maior id) vale.
CREATE TABLE subscriptions (
  id bigserial PRIMARY KEY,
  organization_id bigint NOT NULL REFERENCES organizations(id),
  plan_id bigint NOT NULL REFERENCES plans(id),
  status text NOT NULL CHECK (status IN ('trial', 'ativa', 'inadimplente', 'cancelada')),
  trial_ate timestamptz,
  inicio timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscriptions_trial_com_data CHECK (status <> 'trial' OR trial_ate IS NOT NULL)
);

CREATE INDEX subscriptions_organization_id_idx ON subscriptions (organization_id);

-- No máximo UMA assinatura vigente por loja. Cancelada não conta.
CREATE UNIQUE INDEX subscriptions_uma_vigente_uq
  ON subscriptions (organization_id)
  WHERE status IN ('trial', 'ativa', 'inadimplente');

-- Semeadura dos 4 planos. ON CONFLICT torna a inserção repetível sem duplicar.
-- limites: chave ausente = sem limite. recursos: ver utils/planFeatures.js.
INSERT INTO plans (codigo, nome, preco_centavos, limites, recursos) VALUES
  ('gratis',    'Grátis',    0,     '{"receitas": 6}'::jsonb, '{}'),
  ('essencial', 'Essencial', 2900,  '{}'::jsonb,              '{receitas_ilimitadas}'),
  ('loja',      'Loja',      6900,  '{}'::jsonb,              '{receitas_ilimitadas,loja_online,pdv}'),
  ('pro',       'Pro',       12900, '{}'::jsonb,              '{receitas_ilimitadas,loja_online,pdv,delivery_hub,lote_rastreabilidade,multiusuario}')
ON CONFLICT (codigo) DO NOTHING;
