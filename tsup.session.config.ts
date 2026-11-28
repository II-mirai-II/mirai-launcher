import { defineConfig } from 'tsup'

// Bundle único do servidor de sessão para uso em servidor dedicado (Node 20+).
export default defineConfig({
  entry: { 'mirai-session-server': 'src/session-server/cli.ts' },
  format: ['cjs'],
  platform: 'node',
  target: 'node20',
  outDir: 'out/session-server',
  outExtension: () => ({ js: '.cjs' }),
  clean: true,
  noExternal: [/.*/],
  minify: false,
  sourcemap: false
})
