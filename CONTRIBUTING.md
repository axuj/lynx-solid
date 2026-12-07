# Contributing

## Setup

This repo uses `nub` as its package manager (see the `packageManager` field in
`package.json`). Install it first, then:

```bash
nub install
```

Adding or removing a dependency must go through `nub add` / `nub remove` —
hand-editing `package.json` gets rolled back by the next install.

`node_modules` is built from junctions into a content store, so **do not move
or rename the repository directory**. If the links break (module resolution
fails with `exports`/subpath errors), delete `node_modules` and run
`nub install` again.

## Verification

```bash
nub run lint              # eslint (antfu flat config), cached by the turbo root task
nub run lint:fix          # autofix + --cache (runs eslint directly, not cached)
nub run typecheck         # turbo: packages/* typecheck, then tsc -p tests
nub run test              # Node protocol tests (tests/protocol)
nub run verify:unit       # behavior + compiler + control-flow port tests
nub run verify:integration  # MT template injection build (turbo build packages/* first)
nub run build             # turbo: library build (runtime/compiler/plugin)
nub run build:examples    # turbo: every example (builds packages/* first)
nub run lab:dev           # compiler playground (:5173)
nub run lab:typecheck     # playground typecheck (standalone tsconfig, outside the workspace graph)
nub run bench:react-lynx  # ReactLynx comparison benchmark
```

You rarely need to run all of them. Scope the checks to what you touched:

- `packages/<pkg>` → `nub run -F <package-name> typecheck` plus
  `eslint <package-dir>`. Widen to downstream packages only when you changed a
  package others depend on (such as `runtime`).
- `examples/<demo>` → that example's `typecheck`. Only run `build` (and
  `prepare-examples` + `website build:site`) when you changed `rsbuild.config.ts`
  or need a fresh `dist/`.
- `apps/<name>` → `nub run verify:<name>` at the root, which builds the app
  against a packed copy of `packages/*` and drives it on its host (an Electron
  window, or a phone for Sparkling). These are outside the workspace and install
  published versions, so they are the only place a release is exercised end to end.
- `website/docs` → `nub run -F @lynx-solid/website build:site` to check MDX
  compiles.

Builds are scheduled by turborepo (`turbo.json`): unchanged tasks are restored
from the local cache, which is shared by every git worktree on the machine.
Any environment variable that changes a build's output must be listed in that
task's `env`; turbo's strict mode filters undeclared variables out of the task
process, so they would be dropped silently.
`nub run lint` is a turbo root task (`//#lint:eslint`), so it is cached by
content too; the inner `eslint --cache --cache-strategy=content` only speeds up
cache misses (7s vs 27s). Its `inputs` exclude markdown, images and CI files, so
a docs-only change still hits the cache; any `.ts` change misses. The content
strategy matters: with the default mtime+size check, a file whose content changed
but whose timestamp did not would be skipped while turbo has already missed.

The build configs are plain `tsc -p` programs, not `composite` projects, so no
`*.tsbuildinfo` is written — tsc's own up-to-date check (which only compares
mtimes and happily skips after `dist/` was deleted) is out of the picture, and
turbo is the only incremental layer.

`prepare-examples` owns `examples/*/dist/` and `dist-ifr/`. It wipes the output
directories, then asks turbo to build the shipped arms and the MT-IFR arms, and
finally packages and validates the results (dev-form output, docs publicPath,
missing IFR arm). Use `--force` to bypass the cache
(`node website/scripts/prepare-examples.mjs --force`).

Two rules that will otherwise cost you time:

- Do not run `prepare-examples` / `website build` while an example dev server
  is running. Since rspeedy 0.17 `dev.writeToDisk` defaults to `true`, so a
  running dev server writes uncompressed dev bundles into `examples/*/dist/`.
  Such an arm is detected and rebuilt; if it still looks dev-form afterwards,
  the dev server is still writing and the run fails — stop it and rerun.
- After changing `packages/compiler/`, restart the dev server. The compiler is
  loaded through `require` cache and its `dist` is excluded from watch, so a
  stale module keeps running.

## Code conventions

### Type assertions

`as` / `as unknown as` is treated as an escape hatch. It is allowed only when
both hold:

1. The value crosses a system boundary — `JSON.parse`, `postMessage`, the flat
   ops stream, engine PAPI, third-party `any` — so the runtime type
   information is genuinely gone.
2. No narrowing tool works: `typeof`, `in`, `instanceof`, `Array.isArray`, a
   discriminated union, a type-guard function, or restructuring the type.

Every `as` carries a trailing comment explaining why, in this form:

```ts
// as: <boundary>, <why narrowing is impossible>
const data = JSON.parse(raw) as Payload // as: cross-boundary JSON, no narrowing possible
```

Reviews will ask for the comment or for the assertion to be removed.

### Custom globals

Custom globals on `globalThis` are declared in
`packages/runtime/src/internal/globals.d.ts` and accessed as `globalThis.x`.
Do not cast `globalThis` to `Record<string, unknown>`. Engine-injected PAPI
(`__CreateElement` and friends) is declared in
`packages/runtime/src/internal/papi.d.ts`.

### The dom-expressions fork

`packages/compiler/babel-plugin-jsx-lynx` is a hard fork of
[dom-expressions](https://github.com/ryansolid/dom-expressions). It is excluded
from lint on purpose, to keep the diff against upstream small. See its
[`UPSTREAM.md`](./packages/compiler/babel-plugin-jsx-lynx/UPSTREAM.md) before
editing it.

### Device-host differences

The web host is not the device host. These are the traps we have hit so far:

- **Timer callbacks do not receive arguments.** The native binding consumes
  only callback + delay and fires with zero args. Wrap instead of forwarding:
  `setTimeout(() => fn(a, b), ms)`, never `setTimeout(fn, ms, a, b)`.
- **Timers are not on `globalThis`** on the device background thread. Only the
  bare identifier resolves, so use `setTimeout(...)` directly rather than
  `globalThis.setTimeout.bind(...)`.
- **`queueMicrotask` has no bare global** on either device thread. The entry
  shim (`packages/runtime/src/internal/queue-microtask-shim.ts`, imported on
  the first line of both the BG and MT entries) installs the engine's
  `lynx.queueMicrotask` as a global.
- **The device baseline is ES2020.** The runtime no longer ships core-js, so
  `Object.hasOwn`, `Array.prototype.at` and `String.prototype.replaceAll` are
  unavailable. `packages/runtime` pins `lib: ES2020` so the compiler rejects
  them, and `tests/behavior/device-baseline.test.ts` guards against regressions.

## Solid 2.0 reference

This is a Solid 2 binding, not Solid 1.x. For signal / memo / effect / store /
props / control-flow / async / context / lazy semantics, read the cheat sheet
shipped with the package: `node_modules/solid-js/CHEATSHEET.md`, and
`MIGRATION.md` plus the `documentation/solid-2.0` RFCs next to it. React or
Solid 1.x intuition does not transfer.

## Commit messages

Format: `:emoji: type: message`, written in English.

| emoji | type | use for |
| --- | --- | --- |
| `:sparkles:` | feat | new feature |
| `:bug:` | fix | bug fix |
| `:construction_worker:` | ci | CI/CD |
| `:memo:` | docs | documentation |
| `:recycle:` | refactor | refactor |
| `:green_heart:` | fix/ci | CI fix |
| `:zap:` | perf | performance |
| `:art:` | style | code style |
| `:bookmark:` | chore | release |

## Pull requests

Keep the change focused, include the verification commands you ran, and note
any device-host behaviour you tested by hand (web-only testing is not enough
for runtime or compiler changes).
