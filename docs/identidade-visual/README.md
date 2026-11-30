# Identidade Visual Oficial — La Truffa Doces

> **Fonte:** [la_truffa_identidade_e_site.html](./la_truffa_identidade_e_site.html)  
> **Slogan:** *"Uma identidade feita para adoçar momentos."*

## Paleta de Cores (Tokens CSS / Tailwind v4)

| Token | Hex | Uso recomendado |
|---|---|---|
| `--wine` | `#7A0019` | Cor primária (cabeçalho, títulos, botões principais, rodapé) |
| `--coral` | `#FF8A76` | Destaque secundário / acento |
| `--cream` | `#FFE7D6` | Fundo principal das telas |
| `--gold` | `#F4A300` | Selos de fidelidade, badges, detalhes de prêmio |
| `--choco` | `#5A2E1F` | Sombras quentes e textos de apoio |
| `--ink` | `#4d1420` | Texto principal |
| Superfície card | `#fff8f1` | Fundo dos cards (ex.: cartão fidelidade) |
| Borda card | `#f3bba5` | Borda suave dos cards |

## Tipografia
* **Títulos (`h1`, `h2`):** `Georgia, serif`
* **Corpo / UI:** `Montserrat, Arial, sans-serif`

## Observação Técnica Importante
* O arquivo HTML original pesa **~11,3 MB** porque embute **2 PNGs grandes em `data:image/png;base64`** (prancha de identidade visual + mockup do site).
* **Regra para o app (`ladoces-saas`):** nunca usar base64 inline no código de produção; quando extrair os assets da prancha, converter para **WebP/SVG** otimizados antes de servir no PWA/vitrine.
