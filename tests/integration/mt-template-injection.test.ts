/**
 * End-to-end check for the MT template data channel.
 *
 * The old MT loader decided template registration by path (`srcRoot`) and by
 * the `'main thread'` literal, so a Solid dependency that lives in
 * `node_modules` and has no worklet was shelled with no `registerSkeleton`.
 * This builds a real example against such a dependency and asserts, per
 * bundle, that every template the background compiled is present on the main
 * thread:
 *
 *   - initial bundle: PlainDep / WorkletDep / FakeCard templates, no lazy one;
 *   - lazy bundle: FakeLazyCard (re-exported from `published/lazy.js`) and the
 *     fixture's own LazyChild, each in its own section;
 *   - BG `registerTemplate(id)` ⊆ MT `registerSkeleton(id)` in every section,
 *     including modules that ModuleConcatenation folded into the entry chunk;
 *   - the worklet registration still reaches the MT (allowlist unaffected).
 *
 * The dependency mirrors `@lynx-js/lynx-ui`'s shipped shape: `published/index.js`
 * is plain ESM re-exporting raw JSX from `published/*.jsx` (`published/` stands
 * in for a published package's `dist/`, which this repo gitignores). The `.js`
 * goes through `solid:deps-swc`; the `.jsx` inherits the background layer and
 * is compiled by skeleton-loader, so it produces a template without a worklet.
 *
 * The dependency is copied under a unique package name so parallel runs cannot
 * see each other's files, and everything is removed afterwards.
 *
 * Requires `nub run build` first: the example resolves @lynx-solid/plugin and
 * @lynx-solid/compiler from their dist output.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileDomModule } from '@lynx-solid/compiler'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const EXAMPLE = path.join(ROOT, 'examples/code-splitting')
const FIXTURE = path.join(ROOT, 'tests/fixtures/solid-worklet-dep')
const RSBUILD = path.join(ROOT, 'node_modules/@rsbuild/core/bin/rsbuild.js')

function templateIds(file: string): number[] {
  return compileDomModule(readFileSync(file, 'utf8'), { filename: file })
    .templates
    .map(template => template.id)
}

/** Template ids the background compiler registered in a dev-mode asset. */
function backgroundTemplateIds(source: string): number[] {
  // The compiler emits `(0, ns.registerTemplate)(<id>, …)`. Requiring the
  // closing paren before the call keeps the runtime's JSDoc example
  // (`registerTemplate(1, { anchors: … })`) out of the set.
  return [...source.matchAll(/registerTemplate\)\s*\(\s*(\d+)/g)].map(match => Number(match[1]))
}

/** Template ids injected into a main-thread asset. */
function injectedTemplateIds(source: string): number[] {
  return [...source.matchAll(/registerSkeleton\(\s*(\d+)/g)].map(match => Number(match[1]))
}

function countOf(source: string, needle: string): number {
  return source.split(needle).length - 1
}

/**
 * Assert the cross-bundle invariant on one emitted section pair: everything
 * the background compiled for this bundle reached the main thread.
 */
function expectBackgroundCoveredByMainThread(sectionDir: string): void {
  const background = readFileSync(path.join(sectionDir, 'background.js'), 'utf8')
  const mainThread = readFileSync(path.join(sectionDir, 'main-thread.js'), 'utf8')
  const backgroundIds = [...new Set(backgroundTemplateIds(background))]
  const mainThreadIds = new Set(injectedTemplateIds(mainThread))
  if (backgroundIds.length === 0) {
    // A section can legitimately carry no templates (pure TS lazy edge).
    // Then the MT must not invent any either.
    expect(mainThreadIds.size, `${sectionDir}: MT has templates but BG has none`).toBe(0)
    return
  }
  for (const id of backgroundIds) {
    expect(
      mainThreadIds.has(id),
      `${sectionDir}: background template ${id} has no main-thread registerSkeleton`,
    ).toBe(true)
  }
}

describe('MT template injection build', () => {
  it('registers dependency templates per bundle and keeps worklets', () => {
    const suffix = `${process.pid}-${Date.now().toString(36)}`
    const scope = '@lynx-solid-fixture'
    const name = `solid-worklet-dep-${suffix}`
    const specifier = `${scope}/${name}`
    const packageDir = path.join(EXAMPLE, 'node_modules', scope, name)
    const entryFile = path.join(EXAMPLE, `.tmp-mt-fixture-${suffix}.tsx`)
    const configFile = path.join(EXAMPLE, `rsbuild.mt-fixture-${suffix}.config.ts`)
    const distDir = path.join(EXAMPLE, `dist-mt-fixture-${suffix}`)

    try {
      mkdirSync(path.dirname(packageDir), { recursive: true })
      cpSync(FIXTURE, packageDir, { recursive: true })
      const manifestPath = path.join(packageDir, 'package.json')
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      manifest.name = specifier
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))

      writeFileSync(entryFile, [
        'import { render } from \'@lynx-solid/runtime\'',
        'import { lazy } from \'solid-js\'',
        `import { FakeCard } from '${specifier}'`,
        `import { LazyDep, PlainDep, WorkletDep } from '${specifier}/components'`,
        `const LazyFake = lazy(() => import('${specifier}/lazy'))`,
        'render(() => (',
        '  <view>',
        '    <PlainDep />',
        '    <WorkletDep />',
        '    <LazyDep />',
        '    <FakeCard />',
        '    <LazyFake />',
        '  </view>',
        '))',
        '',
      ].join('\n'))

      writeFileSync(configFile, [
        'import { defineConfig } from \'@rsbuild/core\'',
        'import { pluginSolidLynx } from \'@lynx-solid/plugin\'',
        'import baseConfig from \'./rsbuild.config\'',
        'export default defineConfig({',
        '  ...baseConfig,',
        `  source: { ...baseConfig.source, entry: { 'mt-fixture-${suffix}': './.tmp-mt-fixture-${suffix}.tsx' } },`,
        `  output: { ...baseConfig.output, distPath: { root: 'dist-mt-fixture-${suffix}' } },`,
        `  plugins: [pluginSolidLynx({ engineVersion: '3.9', includeWorkletPackages: ['${specifier}'] })],`,
        '})',
        '',
      ].join('\n'))

      execFileSync(process.execPath, [
        RSBUILD,
        'build',
        '-c',
        configFile,
        '--mode',
        'development',
      ], {
        cwd: EXAMPLE,
        stdio: 'pipe',
        env: { ...process.env },
      })

      const entryName = `mt-fixture-${suffix}`
      const rspeedy = path.join(distDir, '.rspeedy')
      const initialDir = path.join(rspeedy, entryName)
      const initialMt = readFileSync(path.join(initialDir, 'main-thread.js'), 'utf8')

      const plainIds = templateIds(path.join(packageDir, 'src/PlainDep.jsx'))
      const workletIds = templateIds(path.join(packageDir, 'src/WorkletDep.jsx'))
      const lazyChildIds = templateIds(path.join(packageDir, 'src/LazyChild.jsx'))
      const fakeCardIds = templateIds(path.join(packageDir, 'published/Card.jsx'))
      const fakeLazyIds = templateIds(path.join(packageDir, 'published/LazyCard.jsx'))
      for (const ids of [plainIds, workletIds, lazyChildIds, fakeCardIds, fakeLazyIds])
        expect(ids.length).toBeGreaterThan(0)

      // Initial bundle: every eagerly imported template reaches the MT, once.
      const initialBg = readFileSync(path.join(initialDir, 'background.js'), 'utf8')
      for (const id of fakeCardIds) {
        expect(initialBg, `initial BG asset misses template ${id}`)
          .toMatch(new RegExp(`registerTemplate\\)\\s*\\(\\s*${id},`))
      }
      for (const id of [...plainIds, ...workletIds, ...fakeCardIds])
        expect(initialMt, `initial MT asset misses template ${id}`).toContain(`registerSkeleton(${id},`)
      expect(initialMt).toContain('fake-card')
      expect(initialMt).toContain('fake-probe-abc')
      expect(initialMt).not.toContain('fake-lazy-card')
      for (const id of [...lazyChildIds, ...fakeLazyIds])
        expect(initialMt, `initial MT asset leaked lazy template ${id}`).not.toContain(`registerSkeleton(${id},`)
      expect(countOf(initialMt, `registerSkeleton(${fakeCardIds[0]},`)).toBe(1)

      // The allowlisted dependency's worklet must still be emitted by the MT
      // loader; template injection did not replace that path.
      expect(initialMt).toMatch(/registerWorklet/)

      // The worklet body is arbitrary user code, not `createCode`. The fixture
      // uses `?.` and `??=`, so the MT worklet transform has to downlevel both;
      // a surviving operator is exactly the device parse failure this path
      // would hit.
      const workletStart = initialMt.indexOf('registerWorklet("main-thread"')
      const workletEnd = initialMt.indexOf('\n});', workletStart)
      expect(workletStart, 'registerWorklet block not found').toBeGreaterThanOrEqual(0)
      expect(workletEnd, 'registerWorklet block is not closed').toBeGreaterThan(workletStart)
      const workletBlock = initialMt.slice(workletStart, workletEnd)
      expect(workletBlock).not.toMatch(/\?\.|\?\?|\|\|=|&&=/)
      expect(workletBlock).toMatch(/=== null/)

      const lazyRoot = path.join(rspeedy, 'lazy-bundle')
      const lazyDirs = existsSync(lazyRoot)
        ? readdirSync(lazyRoot, { withFileTypes: true })
            .filter(entry => entry.isDirectory())
            .map(entry => path.join(lazyRoot, entry.name))
        : []
      expect(lazyDirs.length, 'no lazy bundle was emitted').toBeGreaterThan(0)

      // FakeLazyCard lives in exactly one lazy section (the package's ./lazy).
      const fakeLazyDirs = lazyDirs.filter((dir) => {
        const mt = path.join(dir, 'main-thread.js')
        return existsSync(mt) && readFileSync(mt, 'utf8').includes('fake-lazy-card')
      })
      expect(fakeLazyDirs.length, 'fake lazy card was not in exactly one lazy section').toBe(1)
      const fakeLazyDir = fakeLazyDirs[0]
      const fakeLazyMt = readFileSync(path.join(fakeLazyDir, 'main-thread.js'), 'utf8')
      const fakeLazyBg = readFileSync(path.join(fakeLazyDir, 'background.js'), 'utf8')
      for (const id of fakeLazyIds) {
        expect(fakeLazyBg, `lazy BG asset misses template ${id}`)
          .toMatch(new RegExp(`registerTemplate\\)\\s*\\(\\s*${id},`))
        expect(fakeLazyMt, `lazy MT section misses template ${id}`)
          .toContain(`registerSkeleton(${id},`)
      }
      expect(fakeLazyMt).toContain('fake-lazy-probe')
      expect(countOf(fakeLazyMt, `registerSkeleton(${fakeLazyIds[0]},`)).toBe(1)
      expect(fakeLazyMt).not.toContain('fake-card')

      // Cross-bundle invariant on every emitted section, including the
      // initial entry and the fixture's own relative lazy edge.
      expectBackgroundCoveredByMainThread(initialDir)
      for (const dir of lazyDirs)
        expectBackgroundCoveredByMainThread(dir)

      // Persistent cache would skip skeleton-loader, leave buildInfo empty and
      // inject nothing — a silent blank screen. The plugin must fail instead.
      const cacheConfigFile = path.join(EXAMPLE, `rsbuild.mt-cache-${suffix}.config.ts`)
      writeFileSync(cacheConfigFile, [
        'import { defineConfig } from \'@rsbuild/core\'',
        'import { pluginSolidLynx } from \'@lynx-solid/plugin\'',
        'import baseConfig from \'./rsbuild.config\'',
        'export default defineConfig({',
        '  ...baseConfig,',
        `  source: { ...baseConfig.source, entry: { 'mt-cache-${suffix}': './.tmp-mt-fixture-${suffix}.tsx' } },`,
        `  output: { ...baseConfig.output, distPath: { root: 'dist-mt-cache-${suffix}' } },`,
        '  performance: { buildCache: true },',
        `  plugins: [pluginSolidLynx({ engineVersion: '3.9', includeWorkletPackages: ['${specifier}'] })],`,
        '})',
        '',
      ].join('\n'))

      let cacheBuildFailed = false
      let cacheBuildOutput = ''
      try {
        execFileSync(process.execPath, [
          RSBUILD,
          'build',
          '-c',
          cacheConfigFile,
          '--mode',
          'development',
        ], {
          cwd: EXAMPLE,
          stdio: 'pipe',
          env: { ...process.env },
        })
      }
      catch (error) {
        cacheBuildFailed = true
        // as: child_process error is untyped; only stdout/stderr are read.
        const output = error as { stdout?: unknown, stderr?: unknown }
        const asText = (value: unknown): string => {
          if (typeof value === 'string')
            return value
          if (value instanceof Uint8Array)
            return new TextDecoder().decode(value)
          return ''
        }
        cacheBuildOutput = `${asText(output.stdout)}${asText(output.stderr)}`
      }
      finally {
        rmSync(cacheConfigFile, { force: true })
        rmSync(path.join(EXAMPLE, `dist-mt-cache-${suffix}`), { recursive: true, force: true })
      }
      expect(cacheBuildFailed, 'persistent-cache build should fail').toBe(true)
      expect(cacheBuildOutput).toContain('persistent build cache is enabled')
    }
    finally {
      rmSync(packageDir, { recursive: true, force: true })
      rmSync(entryFile, { force: true })
      rmSync(configFile, { force: true })
      rmSync(distDir, { recursive: true, force: true })
    }
  }, 180_000)
})
