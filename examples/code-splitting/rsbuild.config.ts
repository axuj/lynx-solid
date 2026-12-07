import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { pluginSolidLynx } from '@lynx-solid/plugin'
import { defineConfig } from '@rsbuild/core'
import { TanStackRouterGeneratorRspack } from '@tanstack/router-plugin/rspack'

const root = path.dirname(fileURLToPath(import.meta.url))

// A production bundle is served from wherever it is hosted, so lazy chunk
// URLs must point back at that host. Dev gets this from the plugin's derived
// assetPrefix; a static `dist/` deployment needs it explicit.
//
// The docs site serves an example's `dist/` under `<base>examples/<name>/dist/`.
// The web preview resolves lazy chunks against the bundle's publicPath, so the
// web arm needs that path baked in. The native arm cannot share it: the engine
// does not resolve a rooted path such as `/examples/…`, so it keeps the
// absolute origin (or its own `LYNX_ASSET_PREFIX`).
//
// `DOCS_BASE` / `DOCS_ORIGIN` are machine constants that
// `website/scripts/prepare-examples.mjs` passes to turbo (local `/`, CI
// `/<repo>/`). Deriving the prefix here instead of injecting one per example
// lets turbo build every example in a single invocation; the two variables are
// declared for this package only in turbo.json, so they stay out of other
// packages' cache keys.
const docsBase = process.env.DOCS_BASE
const docsOrigin = process.env.DOCS_ORIGIN
const docsDistPath = docsBase === undefined
  ? undefined
  : `${docsBase.replace(/\/+$/, '')}/examples/code-splitting/dist/`

const assetPrefix = process.env.LYNX_ASSET_PREFIX
  ?? (docsOrigin && docsDistPath ? `${docsOrigin.replace(/\/+$/, '')}${docsDistPath}` : undefined)
const webAssetPrefix = process.env.LYNX_WEB_ASSET_PREFIX ?? docsDistPath

export default defineConfig({
  environments: {
    lynx: {},
    web: webAssetPrefix
      ? { output: { assetPrefix: webAssetPrefix } }
      : {},
  },
  output: {
    ...(assetPrefix ? { assetPrefix } : {}),
  },
  source: {
    entry: {
      'code-splitting': './src/index.tsx',
      // Route-level demo: entry bundle + two lazily loaded pages.
      'router': './src/router/index.tsx',
    },
  },
  // Leave `server.host` unset: the Lynx plugin derives `dev.assetPrefix` from
  // it, and a literal `0.0.0.0` bakes an unreachable chunk URL into the
  // bundle. rsbuild still binds all interfaces by default, and the plugin gets
  // the machine's LAN IP.
  tools: {
    rspack: {
      // File-based routing for the `router` entry, same setup as
      // `examples/hackernews`: `createFileRoute` in `src/router/routes`, the
      // route tree generated into `routeTree.gen.ts` on every build.
      plugins: [
        TanStackRouterGeneratorRspack({
          target: 'solid',
          routesDirectory: path.resolve(root, 'src/router/routes'),
          generatedRouteTree: path.resolve(root, 'src/router/routeTree.gen.ts'),
        }),
      ],
      // Keep the entry a single file per environment; the only chunks this
      // example wants are the ones a dynamic import asks for.
      optimization: {
        splitChunks: false,
        runtimeChunk: false,
      },
    },
  },
  server: {
    // Pin the interface when the machine has more than one external IPv4 —
    // the plugin derives `dev.assetPrefix` from it, and a virtual adapter
    // (VPN, container bridge) yields a URL the device cannot reach. Unset
    // keeps rsbuild's default (all interfaces).
    ...(process.env.LYNX_DEV_HOST ? { host: process.env.LYNX_DEV_HOST } : {}),
    ...(process.env.LYNX_DEV_PORT ? { port: Number(process.env.LYNX_DEV_PORT) } : {}),
  },
  // Lazy chunk URLs must be absolute: the Lynx engine does not resolve a
  // rooted path such as `/lazy-bundle/…`, so `lynx.fetchBundle` gets a string
  // it cannot fetch and `Loading` stays on its fallback with no error. Keep the
  // plugin's derived `http://<lan-ip>:<port>/`; the docs build swaps in its own
  // prefix for the web arm through `LYNX_WEB_ASSET_PREFIX`.
  // `engineVersion` is the minimum engine the bundle requires: it is stamped
  // into the template header as `targetSdkVersion`, so a host below it refuses
  // the bundle. Lazy bundles need SDK 3.9+ (`lynx.fetchBundle`); declaring less
  // warns. The pinned encoder (@lynx-js/tasm 0.0.49) accepts at most 3.9; a
  // higher value fails the build.
  // `enableMtIfr` stays off: it rejects dynamic imports at build time. The MT
  // renders the first screen with solid-js's one-shot server build, where
  // `lazy()` throws.
  plugins: [pluginSolidLynx({
    engineVersion: process.env.LYNX_ENGINE_VERSION ?? '3.9',
  })],
})
