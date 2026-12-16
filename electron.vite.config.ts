import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const alias = { '@shared': resolve(__dirname, 'src/shared') }

// BUILD_SMOKE=1 inclui scripts/smoke.ts como entrada extra do main (teste real sob o Electron).
const mainInput: Record<string, string> = { index: resolve(__dirname, 'src/main/index.ts') }
if (process.env.BUILD_SMOKE === '1') {
  mainInput.smoke = resolve(__dirname, 'scripts/smoke.ts')
  mainInput['ui-smoke'] = resolve(__dirname, 'scripts/ui-smoke.ts')
  mainInput['startup-smoke'] = resolve(__dirname, 'scripts/startup-smoke.ts')
  mainInput['modpack-smoke'] = resolve(__dirname, 'scripts/modpack-smoke.ts')
  mainInput['join-smoke'] = resolve(__dirname, 'scripts/join-smoke.ts')
  mainInput['tray-smoke'] = resolve(__dirname, 'scripts/tray-smoke.ts')
}

export default defineConfig({
  main: {
    resolve: {
      alias: {
        ...alias,
        // Bug upstream do @xmcl/installer: importa um subcaminho que o @xmcl/core não exporta.
        '@xmcl/core/utils': resolve(__dirname, 'src/main/shims/xmcl-core-utils.ts')
      }
    },
    build: {
      // @xmcl/core e @xmcl/installer ficam em devDependencies de propósito: assim são embutidos no
      // bundle (necessário para o alias acima valer; o plugin externaliza "@xmcl/core/*" por prefixo
      // quando o pacote está em "dependencies"). Só `yauzl` segue como dependência externa.
      rollupOptions: { input: mainInput }
    }
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } }
    }
  }
})
