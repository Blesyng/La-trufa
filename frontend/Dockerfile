# Frontend Dockerfile (La-Doces): build do Vite e servidor nginx
FROM node:20-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Variáveis de build do Vite. O .dockerignore deve excluir frontend/.env do
# contexto: tudo que o bundle lê de import.meta.env precisa vir como ARG.
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

RUN npm run build

# Estágio de produção
FROM nginx:alpine

COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
