import process from 'node:process'
import { pluginReactLynx } from '@lynx-js/react-rsbuild-plugin'
import { defineConfig } from '@rsbuild/core'

export default defineConfig({
  environments: {
    lynx: {},
    web: {},
  },
  source: {
    entry: {
      main: './src/index.tsx',
    },
  },
  // This example uses ReactLynx's plugin, not `pluginSolidLynx`, so the dev
  // server would write its bundles into `dist/` — the same directory the
  // production build owns. The comparison benchmark never reads bundles from
  // disk, so keep dev output in memory instead of giving it a second dir.
  dev: {
    writeToDisk: false,
  },
  server: {
    host: '0.0.0.0',
    ...(process.env.LYNX_DEV_PORT ? { port: Number(process.env.LYNX_DEV_PORT) } : {}),
  },
  output: {
    distPath: { root: 'dist' },
  },
  plugins: [pluginReactLynx()],
})
