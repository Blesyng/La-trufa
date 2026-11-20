# Versionamento

`VERSION` (raiz do repo) guarda `MAJOR.MINOR.PATCH`, decidido à mão por quem
está fazendo o release. O CI completa o quarto número sozinho a cada deploy:

```
MAJOR . MINOR . PATCH . BUILD
  0   .   0   .   1   .  114
```

- **MAJOR** — marco grande, muda como a plataforma funciona (ex.: virar loja
  de verdade, trocar o modelo de cobrança).
- **MINOR** — feature nova, compatível com o que já existe (ex.: integração
  com iFood, sistema de alertas).
- **PATCH** — correção de bug, ajuste pequeno, hotfix.
- **BUILD** — automático. É o número da execução do GitHub Actions
  (`github.run_number`) que gerou aquele deploy. Nunca edite à mão — é
  exatamente por não depender de ninguém lembrar de incrementar que ele serve
  de prova de qual build está rodando onde.

## Como bump

Editar o arquivo `VERSION` (só o `MAJOR.MINOR.PATCH`) no mesmo PR da mudança
que justifica o bump, e mergear em `main`. O workflow lê esse arquivo, junta
com o `BUILD` do momento, builda as imagens já marcadas com a versão cheia, e
cria a tag `vMAJOR.MINOR.PATCH.BUILD` no commit.

A versão rodando aparece no rodapé do painel do superadmin e em
`GET /api/health`.
