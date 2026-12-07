/**
 * Docs pre-build: build the example arms through turborepo, then copy their
 * sources and bundles into `docs/public/examples/` for the <Go> component.
 *
 * Adapted from the prepare-examples step of the vue-lynx docs site
 * (https://github.com/Huxpro/vue-lynx, Apache-2.0): instead of publishing
 * @lynx-example/* npm packages, local examples/ sources and their prebuilt
 * dist/ bundles are copied verbatim so <Go> can show code (text files), run the
 * web preview (*.web.bundle) and offer the QR/native bundle (*.lynx.bundle)
 * straight from the docs site.
 *
 * Turborepo owns the cache: `turbo run build --filter=./examples/*` builds the
 * shipped arms (and the library packages they depend on) and restores
 * unchanged ones from its content-addressed cache; `turbo run build:ifr` does
 * the same for the MT-IFR arms. This script wipes the output directories first
 * (a cache restore never deletes files a previous build or dev run left
 * behind), passes the machine's docs base/origin, and keeps the packaging and
 * validation steps turbo cannot do: copy sources, write
 * `example-metadata.json`, merge the IFR bundles, gzip, and refuse dev-form or
 * wrong-publicPath output. Pass `--force` (or PREPARE_EXAMPLES_FORCE=1) to
 * bypass the cache and rebuild every arm.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEBSITE_ROOT = path.resolve(__dirname, '..')
const REPO_ROOT = path.resolve(WEBSITE_ROOT, '..')
const EXAMPLES_SRC = path.resolve(REPO_ROOT, 'examples')
const EXAMPLES_DEST = path.resolve(WEBSITE_ROOT, 'docs/public/examples')
// The docs repo currently has no git remote, so there is no canonical
// source URL for the footer's GitHub button. Leave it unset (the button is
// hidden) until the repo is published, then point it at
// `https://github.com/<org>/<repo>/tree/main/examples`.
const EXAMPLE_GIT_BASE_URL = ''

// The turbo binary from the workspace install. Spawning it through node keeps
// this working on Windows, where the `.bin/turbo` shim is a shell script.
const TURBO_BIN = path.join(REPO_ROOT, 'node_modules/turbo/bin/turbo')

// On hosting with slow native fetchers, pre-gzip *.lynx.bundle so QR/device
// fetches stay small. Off by default locally.
const PRE_GZIP_LYNX_BUNDLES = Boolean(process.env.PRE_GZIP_LYNX_BUNDLES)

// Rebuild every arm, ignoring mtimes — the escape hatch for "I want it fresh".
const FORCE_REBUILD = process.argv.includes('--force') || Boolean(process.env.PREPARE_EXAMPLES_FORCE)

// The site may be served from a subpath (GitHub Pages). The web preview loads
// an example's bundle from `<base>examples/<name>/dist/`, so a lazy chunk URL
// has to be rooted there — the bundle's publicPath is baked in at build time.
const DOCS_BASE = process.env.DOCS_BASE ?? '/'
function webAssetPrefixFor(example) {
  return `${DOCS_BASE.replace(/\/+$/, '')}/examples/${example}/dist/`
}

// Absolute origin the docs site is served from. The *native* arm cannot use the
// rooted prefix above: the engine does not resolve `/examples/…`, so a device
// that scanned the docs QR would fetch `/lazy-bundle/…` and get nothing. CI
// passes the Pages origin; a local run derives it from `LYNX_DEV_HOST` (the same
// knob the example dev server uses) and the docs dev port.
const DOCS_DEV_PORT = 3100
const DOCS_ORIGIN = process.env.DOCS_ORIGIN
  ?? (process.env.LYNX_DEV_HOST ? `http://${process.env.LYNX_DEV_HOST}:${DOCS_DEV_PORT}` : '')

// File extensions to skip (binary assets in src/)
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.svg',
  '.mp4',
  '.avi',
  '.mov',
  '.wmv',
  '.flv',
  '.mkv',
  '.webm',
  '.ttf',
  '.woff',
  '.woff2',
  '.eot',
  '.otf',
  '.zip',
  '.tar',
  '.tgz',
  '.gz',
  '.rar',
  '.pdf',
  '.psd',
  '.tif',
])

// Directories to skip. The native apps under `apps/` build their own
// desktop/Android artefacts and have no `web.bundle` to embed. `.lynx-solid`
// (MT-IFR staging of solid's one-shot build + signals) and `.tanstack`
// (router-plugin scratch) are build output; neither belongs in the published
// copy or the rebuild stamps.
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-dev', 'dist-ifr', '.cache', '.git', '.data', '.lynx', '.rspeedy', '.rslib', '.lynx-solid', '.tanstack', '.turbo'])

// Examples the MT-IFR guide embeds with the IFR arm on. Their configs read
// `LYNX_MT_IFR` (the switch and the output dir both follow it), so the second
// arm is a build of the same source — never a copy of the example. Keep this
// list in sync with the <Go> tags at the bottom of docs/guide/mt-ifr.mdx.
const IFR_EMBEDS = new Set([
  'counter',
  'todomvc',
  '7guis',
  'style-demo',
  'tailwind',
  'motion',
  'scrolling',
  'networking',
  'hackernews',
  'elk',
])

/**
 * Walk a directory recursively and collect relative file paths.
 */
function walkDir(dir, base = dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name))
      continue

    const fullPath = path.join(dir, entry.name)
    // Normalize to posix separators: `files` become URL path segments for
    // the <Go> file browser, so Windows backslashes would break fetching.
    const relPath = path.relative(base, fullPath).replaceAll('\\', '/')

    if (entry.isDirectory()) {
      results.push(...walkDir(fullPath, base))
    }
    else {
      results.push(relPath)
    }
  }
  return results
}

/**
 * Recursively copy a directory (no filtering).
 */
function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name)
    const destPath = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath)
    }
    else {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

/**
 * Check if a file is a preview image at the example root.
 */
function isPreviewImage(relPath) {
  const basename = path.basename(relPath)
  return /^preview-image\.(?:png|jpg|jpeg|webp|gif)$/.test(basename)
    && !relPath.includes('/')
}

/**
 * Check if a file is a text source file we should copy.
 */
function isTextFile(relPath) {
  const ext = path.extname(relPath).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext))
    return false
  return true
}

/**
 * Parse rsbuild.config.ts to extract entry points for templateFiles.
 * Simple regex-based parser — good enough for the standard config format
 * (`entry: { 'name': './path', ... }`).
 */
function parseEntries(configPath) {
  if (!fs.existsSync(configPath))
    return []

  const content = fs.readFileSync(configPath, 'utf-8')

  // Match entry object: entry: { 'name': './path', ... }
  const entryMatch = content.match(/entry:\s*\{([^}]+)\}/)
  if (!entryMatch)
    return []

  const entries = []
  const entryRegex = /['"]?([\w-]+)['"]?\s*:\s*['"]([^'"]+)['"]/g
  for (const match of entryMatch[1].matchAll(entryRegex)) {
    entries.push({ name: match[1], entryPath: match[2] })
  }
  return entries
}

/**
 * Process a single example directory.
 */
function processExample(exampleName) {
  const srcDir = path.join(EXAMPLES_SRC, exampleName)
  const destDir = path.join(EXAMPLES_DEST, exampleName)

  if (!fs.statSync(srcDir).isDirectory())
    return

  console.info(`Processing example: ${exampleName}`)

  // Collect all files
  const allFiles = walkDir(srcDir)

  // Filter to text source files (skip binary assets)
  const textFiles = allFiles.filter((f) => {
    // Always include preview images
    if (isPreviewImage(f))
      return true
    // Skip binary files
    if (!isTextFile(f))
      return false
    return true
  })

  // Find preview image
  const previewImage = allFiles.find(isPreviewImage) || undefined

  // Parse entries from rsbuild.config.ts
  const configPath = path.join(srcDir, 'rsbuild.config.ts')
  const entries = parseEntries(configPath)

  // Build templateFiles (pointing to expected bundle locations).
  // The Lynx engine emits dist/<name>.lynx.bundle (native) and
  // dist/<name>.web.bundle (web preview) per entry.
  const templateFiles = entries.map(({ name }) => {
    const entry = {
      name,
      file: `dist/${name}.lynx.bundle`,
    }
    const webBundlePath = path.join(srcDir, `dist/${name}.web.bundle`)
    if (fs.existsSync(webBundlePath)) {
      entry.webFile = `dist/${name}.web.bundle`
    }
    return entry
  })

  // The IFR arm of the same example (the same config built with
  // `LYNX_MT_IFR=1`) is published beside the shipped one under its own entry
  // name, so a page can select it with `defaultEntryFile` while every other
  // page keeps the default arm. It reuses the shipped web bundle: the web host
  // has no main thread to paint the first screen on, so both builds are the
  // same app there.
  for (const entry of [...templateFiles]) {
    const ifrFile = `dist/${entry.name}.ifr.lynx.bundle`
    if (!fs.existsSync(path.join(srcDir, 'dist-ifr', `${entry.name}.lynx.bundle`)))
      continue
    templateFiles.push({
      name: `${entry.name}-ifr`,
      file: ifrFile,
      ...(entry.webFile ? { webFile: entry.webFile } : {}),
    })
  }

  // Build metadata
  const metadata = {
    name: exampleName,
    files: textFiles.filter(f => !isPreviewImage(f)),
    templateFiles,
    previewImage: previewImage || undefined,
  }
  if (EXAMPLE_GIT_BASE_URL) {
    metadata.exampleGitBaseUrl = EXAMPLE_GIT_BASE_URL
  }

  // Ensure destination exists
  fs.mkdirSync(destDir, { recursive: true })

  // Write metadata
  fs.writeFileSync(
    path.join(destDir, 'example-metadata.json'),
    JSON.stringify(metadata, null, 2),
  )

  // Copy text files
  for (const relPath of textFiles) {
    const srcFile = path.join(srcDir, relPath)
    const destFile = path.join(destDir, relPath)
    fs.mkdirSync(path.dirname(destFile), { recursive: true })
    fs.copyFileSync(srcFile, destFile)
  }

  // Copy entire dist/ (bundles + static assets referenced by bundles)
  const distSrcDir = path.join(srcDir, 'dist')
  const distDestDir = path.join(destDir, 'dist')
  if (fs.existsSync(distSrcDir)) {
    copyDirRecursive(distSrcDir, distDestDir)
    // The IFR arm is built into its own directory by the example's config (see
    // LYNX_MT_IFR there); publish it inside dist/ under a suffix so it travels
    // with the static assets it references.
    const ifrSrcDir = path.join(srcDir, 'dist-ifr')
    if (fs.existsSync(ifrSrcDir)) {
      for (const file of fs.readdirSync(ifrSrcDir)) {
        if (!file.endsWith('.lynx.bundle'))
          continue
        fs.copyFileSync(
          path.join(ifrSrcDir, file),
          path.join(distDestDir, file.replace(/\.lynx\.bundle$/, '.ifr.lynx.bundle')),
        )
      }
    }
    if (PRE_GZIP_LYNX_BUNDLES) {
      gzipLynxBundlesInPlace(distDestDir)
    }
  }
  else {
    console.warn(`  ⚠ ${exampleName} has no dist/ — code will show, but web preview / QR bundles will be missing until the example is built`)
  }

  // Copy preview image if it exists
  if (previewImage) {
    const srcFile = path.join(srcDir, previewImage)
    const destFile = path.join(destDir, previewImage)
    fs.copyFileSync(srcFile, destFile)
  }

  console.info(`  -> ${textFiles.length} files, ${templateFiles.length} entries`)
}

/**
 * Replace each *.lynx.bundle with its gzip payload (same filename).
 * Pair with a Content-Encoding: gzip header so HTTP clients inflate.
 */
function gzipLynxBundlesInPlace(dir) {
  if (!fs.existsSync(dir))
    return

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      gzipLynxBundlesInPlace(fullPath)
      continue
    }
    if (!entry.name.endsWith('.lynx.bundle'))
      continue

    const raw = fs.readFileSync(fullPath)
    // Already gzipped (magic 1f 8b) — leave as-is so re-runs are idempotent.
    if (raw.length >= 2 && raw[0] === 0x1F && raw[1] === 0x8B)
      continue

    const compressed = gzipSync(raw, { level: 9 })
    fs.writeFileSync(fullPath, compressed)
    const ratio = raw.length === 0 ? 0 : compressed.length / raw.length
    console.info(
      `  gzip ${entry.name}: ${raw.length} -> ${compressed.length} bytes (${(ratio * 100).toFixed(1)}%)`,
    )
  }
}

// ---------------------------------------------------------------------------
// Output validation. `pluginSolidLynx` sends dev output to `dist-dev/`, so a
// production `dist/` should never carry dev-form bundles; these checks are an
// assertion, not a rebuild trigger. A hit means something bypassed the plugin
// (an old `rspeedy dev`, or a config that does not register it), and publishing
// it would ship unminified bundles carrying debug metadata.
// ---------------------------------------------------------------------------

const DEV_MARKERS = [
  '__DEBUG_METADATA_RELEASE__', // debug-metadata banner (lynx environment)
  'var __webpack_modules__ = ', // unminified rspack runtime (web environment)
]

/**
 * Dev-form evidence inside an example's dist: marker strings in the
 * consumable bundles, or the build-engine work dir that production builds
 * clean away. Returns human-readable hits (empty = clean).
 *
 * The work dir was renamed `.rspeedy` -> `.lynx` by the engine (lynx-stack#3682).
 * Both names are checked: old dists still carry the old one, and checking only
 * the current name would let a fresh dev run slip through.
 */
function findDevFormEvidence(distDir) {
  const hits = []
  for (const workDir of ['.lynx', '.rspeedy']) {
    if (fs.existsSync(path.join(distDir, workDir)))
      hits.push(`${workDir}/ (dev work dir)`)
  }
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.name.endsWith('.lynx.bundle') && !entry.name.endsWith('.web.bundle'))
        continue
      try {
        const buf = fs.readFileSync(full)
        if (DEV_MARKERS.some(m => buf.includes(m)))
          hits.push(entry.name)
      }
      catch {}
    }
  }
  walk(distDir)
  return hits
}

/**
 * Web bundles that do not carry the docs publicPath.
 *
 * Only arms with lazy chunks are checked: without a dynamic import there is
 * nothing for the prefix to resolve, and rspack may omit `p` entirely. A plain
 * `rsbuild build` (no `LYNX_WEB_ASSET_PREFIX`) produces exactly the bad shape —
 * lazy chunks plus a rooted publicPath — so this reads the artefact's
 * provenance instead of inferring it from file times.
 */
function missingWebPrefix(distDir, prefix) {
  if (!prefix || !fs.existsSync(path.join(distDir, 'lazy-bundle')))
    return []
  const hits = []
  for (const name of fs.readdirSync(distDir)) {
    if (!name.endsWith('.web.bundle'))
      continue
    try {
      if (!fs.readFileSync(path.join(distDir, name)).includes(prefix))
        hits.push(name)
    }
    catch {}
  }
  return hits
}

/**
 * Build every arm through turbo.
 *
 * The output directories are wiped first: turbo restores cached outputs on a
 * hit but never deletes files a previous build or dev run left behind. The
 * library packages are not listed here — `^build` pulls them in, so a change to
 * `packages/*` rebuilds exactly the arms that inline it.
 */
function buildArms(examples) {
  const force = FORCE_REBUILD ? ['--force'] : []
  const docsEnv = { DOCS_BASE, DOCS_ORIGIN }
  const arms = []
  for (const example of examples) {
    arms.push({ example, dir: 'dist' })
    if (IFR_EMBEDS.has(example))
      arms.push({ example, dir: 'dist-ifr' })
  }

  for (const { example, dir } of arms)
    fs.rmSync(path.join(EXAMPLES_SRC, example, dir), { recursive: true, force: true })

  console.info('Building shipped arms (turbo)...')
  runTurbo(['run', 'build', '--filter=./examples/*', ...force], docsEnv)

  if (IFR_EMBEDS.size > 0) {
    console.info('Building MT-IFR arms (turbo)...')
    const filters = [...IFR_EMBEDS].flatMap(example => ['--filter', `@lynx-solid/dev-${example}`])
    runTurbo(['run', 'build:ifr', ...filters, ...force], { ...docsEnv, LYNX_MT_IFR: '1' })
  }

  return arms
}

function runTurbo(args, env) {
  console.info(`  turbo ${args.join(' ')}`)
  execFileSync(process.execPath, [TURBO_BIN, ...args], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
}

// Main
console.info('Preparing examples...')
console.info(`Source: ${EXAMPLES_SRC}`)
console.info(`Dest:   ${EXAMPLES_DEST}`)

// Discover example directories (require package.json — node_modules husks of
// deleted examples linger in working trees and must not be processed/warned)
const examples = fs.readdirSync(EXAMPLES_SRC, { withFileTypes: true })
  .filter(d =>
    d.isDirectory()
    && !SKIP_DIRS.has(d.name)
    && fs.existsSync(path.join(EXAMPLES_SRC, d.name, 'package.json')),
  )
  .map(d => d.name)

// Build before touching the destination: a failed build then still leaves the
// previous docs/public/examples intact for dev/preview.
const arms = buildArms(examples)

// Dev-form output means something wrote development bundles into a production
// arm. With `pluginSolidLynx` that cannot happen (dev goes to `dist-dev/`), so
// a hit points at a config that bypassed the plugin.
const dirty = arms.filter(({ example, dir }) =>
  findDevFormEvidence(path.join(EXAMPLES_SRC, example, dir)).length > 0)
if (dirty.length > 0) {
  console.error('\n✗ dev-form output in a production arm:')
  for (const { example, dir } of dirty)
    console.error(`  - ${example}: ${dir}/`)
  console.error('pluginSolidLynx writes dev output to dist-dev/; this arm came from')
  console.error('something else (old rspeedy dev, or a config without the plugin).')
  process.exit(1)
}

// Only code-splitting emits lazy chunks, and its web bundle bakes the docs
// publicPath; a plain `rsbuild build` produces a rooted prefix that 404s from
// the docs site. Check the artefact, not the build inputs.
const badPrefix = examples
  .map(example => ({
    example,
    hits: missingWebPrefix(path.join(EXAMPLES_SRC, example, 'dist'), webAssetPrefixFor(example)),
  }))
  .filter(({ hits }) => hits.length > 0)
if (badPrefix.length > 0) {
  console.error('\n✗ web bundle does not carry the docs publicPath:')
  for (const { example, hits } of badPrefix)
    console.error(`  - ${example}: ${hits.join(', ')}`)
  console.error(`  expected prefix: ${webAssetPrefixFor('<example>')}`)
  process.exit(1)
}

if (!DOCS_ORIGIN) {
  for (const example of examples) {
    if (!fs.existsSync(path.join(EXAMPLES_SRC, example, 'dist/lazy-bundle')))
      continue
    console.warn(
      `  ⚠ ${example} emits lazy chunks but no docs origin is set: its native bundle's`
      + ' chunk URLs stay rooted (`/lazy-bundle/…`), which the engine cannot fetch.'
      + ' Set DOCS_ORIGIN (or LYNX_DEV_HOST) when building for a device.',
    )
  }
}

// Clean destination
if (fs.existsSync(EXAMPLES_DEST)) {
  fs.rmSync(EXAMPLES_DEST, { recursive: true })
}
fs.mkdirSync(EXAMPLES_DEST, { recursive: true })

// Process each example
for (const example of examples) {
  processExample(example)
}

// The MT-IFR guide's embeds default to the IFR entry; a missing arm would fall
// back to the shipped build without saying so, and the page would show the
// wrong bundle under a table measured on the IFR one. Fail instead.
const missingIfr = [...IFR_EMBEDS].filter((example) => {
  const distDir = path.join(EXAMPLES_DEST, example, 'dist')
  return !fs.existsSync(distDir)
    || !fs.readdirSync(distDir).some(f => f.endsWith('.ifr.lynx.bundle'))
})
if (missingIfr.length > 0) {
  console.error(`\n✗ no IFR arm published for: ${missingIfr.join(', ')}`)
  console.error('  docs/guide/mt-ifr.mdx embeds default to them; build with:')
  console.error('  nub run -F @lynx-solid/dev-<example> build:ifr')
  process.exit(1)
}

console.info(`\nDone! Processed ${examples.length} examples.`)
