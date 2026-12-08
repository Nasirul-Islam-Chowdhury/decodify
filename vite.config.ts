import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  // Optional AI track: lets the browser reach a local OpenAI-compatible
  // gateway (FreeLLMAPI) without CORS. Nothing is requested unless the AI
  // story companion is switched on. Set FREELLMAPI_URL in `.env.local` to
  // point at your gateway.
  //
  // AI_API_KEY (no VITE_ prefix) is added to the request by this proxy, on
  // the server side, so the key never reaches the browser bundle.
  const aiProxy = {
    '/llm': {
      target: env.FREELLMAPI_URL || 'http://localhost:3001',
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/llm/, ''),
      ...(env.AI_API_KEY ? { headers: { Authorization: `Bearer ${env.AI_API_KEY}` } } : {}),
    },
  };

  return {
    // Relative base keeps the build portable: Vercel, Netlify, GitHub Pages,
    // or even opening `dist/index.html` from disk all work.
    base: './',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      open: false,
      proxy: aiProxy,
    },
    // `npm run preview` gets the same proxy, so the built game can use the
    // optional AI companion too.
    preview: {
      proxy: aiProxy,
    },
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
    },
  };
});
