import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// react-scan 必须在 React 执行前加载，仅在 dev 作为首个模块脚本注入，避免进入生产产物
function reactScanDevPlugin(): Plugin {
  return {
    name: 'taskflow-react-scan-dev',
    apply: 'serve',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace(
          '<script type="module" src="/src/main.tsx"></script>',
          '<script type="module" src="/src/react-scan.ts"></script>\n    <script type="module" src="/src/main.tsx"></script>',
        )
      },
    },
  }
}

export default defineConfig({
  // TanStack Router 插件必须早于 react 插件，构建时自动生成 src/routeTree.gen.ts
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    reactScanDevPlugin(),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173 },
})
