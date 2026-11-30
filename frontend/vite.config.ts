import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Adiciona <link rel="preload" as="style"> para cada CSS gerado
// O browser começa a baixar o CSS antes de terminar de ler o HTML
function preloadCssPlugin(): Plugin {
  return {
    name: 'preload-css',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          /(<link rel="stylesheet" crossorigin href="(\/assets\/[^"]+\.css)">)/g,
          '<link rel="preload" as="style" href="$2">$1'
        )
      },
    },
  }
}

// Carimbo do build. É o que permite ao app saber se ele mesmo está velho:
// o servidor guarda o carimbo mínimo aceitável e quem estiver abaixo dele
// atualiza sozinho, sem depender de alguém tocar no aviso. Ver
// components/UpdatePrompt.tsx e /api/public/app-version.
const CARIMBO_DO_BUILD = Date.now();

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(CARIMBO_DO_BUILD) },
  plugins: [
    react(),
    tailwindcss(),
    preloadCssPlugin(),
    VitePWA({
      // 'prompt' (não 'autoUpdate'): quando um deploy novo aparece, o SW novo
      // fica ESPERANDO em vez de assumir sozinho. Quem mostra o aviso "nova
      // versão disponível" e só troca no toque do usuário é components/UpdatePrompt.tsx.
      // Bônus: enquanto ninguém toca, o SW antigo segue servindo os chunks
      // antigos — nada muda sob os pés de quem está no meio de uma venda.
      registerType: 'prompt',
      // 'masked-icon.svg' saiu: nunca existiu em public/, e listar um arquivo
      // ausente só polui o precache.
      includeAssets: ['marca/favicon.png', 'marca/apple-touch-icon.png'],
      manifest: {
        name: 'La Truffa Doces',
        short_name: 'La Truffa',
        description: 'Gestão de confeitaria: custo, produção e vendas',
        theme_color: '#7A0019',
        background_color: '#FFE7D6',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        lang: 'pt-BR',
        icons: [
          {
            src: '/marca/icone-192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/marca/icone-512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          // `maskable` é o que deixa o Android recortar o ícone no formato do
          // lançador (círculo, squircle) sem cortar o logo nem deixar borda branca.
          {
            src: '/marca/icone-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024, // 40 MB para suportar os wasm de IA
        // skipWaiting NÃO entra aqui de propósito: no modo 'prompt' o SW novo
        // precisa esperar. Quem dispara o skipWaiting é o botão "Atualizar" do
        // UpdatePrompt (via updateServiceWorker(true)), e só então o SW novo
        // assume e a página recarrega — sem tela branca, sem reload silencioso.
        clientsClaim: true,        // ao assumir (no toque), controla as abas abertas
        cleanupOutdatedCaches: true // remove os precaches de versões anteriores
      }
    })
  ],
  // `npm run dev` só: em produção o nginx do container é quem serve /api. Sem
  // este proxy o dev server responde o index.html a cada chamada de API, e as
  // telas quebram com "products is undefined" — erro que não existe no
  // container e só atrapalha quem está testando local.
  server: {
    // Porta 5180 para rodar lado a lado com o GiraBazar (5173).
    port: 5180,
    strictPort: true,
    host: true,
    // Vite recusa Host header desconhecido por padrão (proteção contra DNS
    // rebinding). Adicione aqui o host de teste quando houver túnel.
    allowedHosts: [],
    proxy: {
      // Backend na porta 3100 (GiraBazar usa 3004).
      '/api': {
        target: process.env.VITE_DEV_API_TARGET || 'http://localhost:3100',
        changeOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: true,
      },
    },
  },
})
