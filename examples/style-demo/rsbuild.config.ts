import process from 'node:process'
import { pluginLynxConfig } from '@lynx-js/config-rsbuild-plugin'
import { pluginSolidLynx } from '@lynx-solid/plugin'
import { defineConfig } from '@rsbuild/core'

// `LYNX_MT_IFR=1` builds the IFR variant next to the shipped one, into
// `dist-ifr/` — the docs' MT-IFR page embeds both from the same source (see
// website/scripts/prepare-examples.mjs). Plain `build` keeps the default arm.
const ifr = process.env.LYNX_MT_IFR === '1'

export default defineConfig({
  environments: {
    // inheritance ON — parent view font-* → child text
    'lynx': {
      plugins: [
        pluginLynxConfig({ enableCSSInheritance: true }),
        pluginSolidLynx({ enableMtIfr: ifr }),
      ],
    },
    // inheritance OFF (engine default) — same source, A/B on device
    'lynx-noinherit': {
      plugins: [
        pluginLynxConfig({ enableCSSInheritance: false }),
        pluginSolidLynx({ enableMtIfr: ifr }),
      ],
    },
    'web': {
      plugins: [pluginSolidLynx()],
    },
  },
  source: {
    entry: {
      style: './src/index.tsx',
    },
  },
  server: {
    host: '0.0.0.0',
    ...(process.env.LYNX_DEV_PORT ? { port: Number(process.env.LYNX_DEV_PORT) } : {}),
  },
  output: {
    distPath: { root: ifr ? 'dist-ifr' : 'dist' },
  },
})
