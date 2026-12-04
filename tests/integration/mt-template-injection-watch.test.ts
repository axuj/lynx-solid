/**
 * Watch-mode check for the MT template data channel.
 *
 * `tests/integration/mt-template-injection.test.ts` covers a cold build. The
 * channel itself lives on `module.buildInfo`, which rspack rebuilds per module,
 * so the risk unique to watch mode is that an incremental rebuild re-collects
 * only the modules it re-ran and the MT asset loses every other template.
 *
 * The test edits the entry's own JSX (the entry is always watched; whether
 * rspack watches `node_modules` is a separate question we do not want to gate a
 * correctness check on) and asserts:
 *
 *   - the rebuilt asset carries the new template text;
 *   - a template from a dependency module that did NOT change is still
 *     registered after the rebuild.
 */
import type { Buffer } from 'node:buffer'
import type { ChildProcess } from 'node:child_process'
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileDomModule } from '@lynx-solid/compiler'
import { afterAll, describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const EXAMPLE = path.join(ROOT, 'examples/code-splitting')
const FIXTURE = path.join(ROOT, 'tests/fixtures/solid-worklet-dep')
const RSBUILD = path.join(ROOT, 'node_modules/@rsbuild/core/bin/rsbuild.js')

const SUFFIX = `${process.pid}-${Date.now().toString(36)}`
const SCOPE = '@lynx-solid-fixture'
const NAME = `solid-worklet-dep-watch-${SUFFIX}`
const SPECIFIER = `${SCOPE}/${NAME}`
const PACKAGE_DIR = path.join(EXAMPLE, 'node_modules', SCOPE, NAME)
const ENTRY = path.join(EXAMPLE, `.tmp-mt-watch-${SUFFIX}.tsx`)
const CONFIG = path.join(EXAMPLE, `rsbuild.mt-watch-${SUFFIX}.config.ts`)
const DIST = path.join(EXAMPLE, `dist-mt-watch-${SUFFIX}`)
const ENTRY_NAME = `mt-watch-${SUFFIX}`
const MT_ASSET = path.join(DIST, '.rspeedy', ENTRY_NAME, 'main-thread.js')
const BG_ASSET = path.join(DIST, '.rspeedy', ENTRY_NAME, 'background.js')

let watcher: ChildProcess | undefined
let watcherOutput = ''

function templateIds(file: string): number[] {
  return compileDomModule(readFileSync(file, 'utf8'), { filename: file })
    .templates
    .map(template => template.id)
}

function readIfExists(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  }
  catch {
    return ''
  }
}

async function waitFor(label: string, predicate: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate())
      return
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(
    `timed out waiting for ${label}\n`
    + `--- main-thread asset ---\n${readIfExists(MT_ASSET).slice(0, 2000)}\n`
    + `--- watcher output ---\n${watcherOutput.slice(-4000)}`,
  )
}

function stopWatcher(): void {
  if (!watcher || watcher.exitCode !== null)
    return
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/pid', String(watcher.pid), '/T', '/F'], { stdio: 'ignore' })
    }
    catch {}
  }
  else {
    watcher.kill('SIGTERM')
  }
  watcher = undefined
}

afterAll(() => {
  stopWatcher()
  rmSync(PACKAGE_DIR, { recursive: true, force: true })
  rmSync(ENTRY, { force: true })
  rmSync(CONFIG, { force: true })
  rmSync(DIST, { recursive: true, force: true })
})

describe('MT template injection under watch', () => {
  it('keeps unrelated registrations across an incremental rebuild', async () => {
    mkdirSync(path.dirname(PACKAGE_DIR), { recursive: true })
    cpSync(FIXTURE, PACKAGE_DIR, { recursive: true })
    const manifestPath = path.join(PACKAGE_DIR, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.name = SPECIFIER
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

    const entrySource = (probe: string): string => [
      'import { render } from \'@lynx-solid/runtime\'',
      `import { PlainDep } from '${SPECIFIER}/components'`,
      'render(() => (',
      '  <view>',
      `    <view class="${probe}"><text>${probe}</text></view>`,
      '    <PlainDep />',
      '  </view>',
      '))',
      '',
    ].join('\n')
    writeFileSync(ENTRY, entrySource('watch-probe-v1'))

    writeFileSync(CONFIG, [
      'import { defineConfig } from \'@rsbuild/core\'',
      'import { pluginSolidLynx } from \'@lynx-solid/plugin\'',
      'import baseConfig from \'./rsbuild.config\'',
      'export default defineConfig({',
      '  ...baseConfig,',
      `  source: { ...baseConfig.source, entry: { '${ENTRY_NAME}': './${path.basename(ENTRY)}' } },`,
      `  output: { ...baseConfig.output, distPath: { root: '${path.basename(DIST)}' } },`,
      `  plugins: [pluginSolidLynx({ engineVersion: '3.9', includeWorkletPackages: ['${SPECIFIER}'] })],`,
      '})',
      '',
    ].join('\n'))

    // The dependency's template is the one that must survive a rebuild it did
    // not take part in.
    const plainIds = templateIds(path.join(PACKAGE_DIR, 'src/PlainDep.jsx'))
    expect(plainIds.length).toBeGreaterThan(0)
    const plainRegistration = `registerSkeleton(${plainIds[0]},`

    watcher = spawn(process.execPath, [
      RSBUILD,
      'build',
      '-c',
      CONFIG,
      '--mode',
      'development',
      '--watch',
    ], { cwd: EXAMPLE, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env } })
    watcher.stdout?.on('data', (chunk: Buffer) => {
      watcherOutput += chunk.toString()
    })
    watcher.stderr?.on('data', (chunk: Buffer) => {
      watcherOutput += chunk.toString()
    })

    // First build.
    await waitFor(
      'initial build to inject the dependency template',
      () => readIfExists(MT_ASSET).includes(plainRegistration)
        && readIfExists(MT_ASSET).includes('watch-probe-v1'),
      120_000,
    )

    // Edit only the entry. The dependency module is not re-run, so its
    // `buildInfo` is only present if the injector still collects it.
    writeFileSync(ENTRY, entrySource('watch-probe-v2'))

    await waitFor(
      'incremental build to carry the edited template',
      () => readIfExists(MT_ASSET).includes('watch-probe-v2'),
      120_000,
    )

    const rebuiltMt = readIfExists(MT_ASSET)
    expect(rebuiltMt, 'dependency template lost after the incremental rebuild')
      .toContain(plainRegistration)
    expect(
      rebuiltMt.includes('watch-probe-v1'),
      'stale template text survived the rebuild',
    ).toBe(false)
    // One registration, not an append per rebuild.
    expect(rebuiltMt.split(plainRegistration).length - 1).toBe(1)

    // The background asset is rewritten too; both sides agree after the rebuild.
    const rebuiltBg = readIfExists(BG_ASSET)
    for (const id of templateIds(path.join(PACKAGE_DIR, 'src/PlainDep.jsx')))
      expect(rebuiltBg).toMatch(new RegExp(`registerTemplate\\)\\s*\\(\\s*${id},`))

    expect(existsSync(MT_ASSET)).toBe(true)
  }, 180_000)
})
