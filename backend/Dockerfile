# Backend Dockerfile (La-Doces)
FROM node:20-alpine

WORKDIR /app

# Versão cheia (MAJOR.MINOR.PATCH.BUILD) injetada pelo CI — ver VERSIONING.md.
# Sem build via CI (dev local), fica vazio e /api/health cai no fallback 'dev'.
ARG APP_VERSION
ENV APP_VERSION=$APP_VERSION

COPY package*.json ./
RUN npm ci --omit=dev && node -e "require('dotenv')"

COPY . .

# Roda como o usuário não-root 'node' (já vem na imagem oficial), para reduzir
# o raio de um eventual RCE. Sem volumes de upload neste esqueleto: se um dia
# houver, crie o diretório aqui antes, para o volume nascer com dono 'node'.
RUN chown -R node:node /app
USER node

# Porta interna do backend. Deve bater com PORT no docker-compose.yml.
EXPOSE 3100

CMD ["node", "index.js"]
