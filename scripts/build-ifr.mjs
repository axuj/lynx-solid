/**
 * Build the MT-IFR arm of an example (`LYNX_MT_IFR=1`, output `dist-ifr/`).
 *
 * The switch lives in each example's `rsbuild.config.ts` and is read from the
 * environment, but `nub run` has no cross-platform way to set an env var for
 * one script. Turbo cannot either: its `env` key declares a variable for the
 * hash, it does not assign a value. This wrapper is the smallest thing that
 * sets it before spawning rsbuild, so `nub run build:ifr` is safe on Windows
 * and from a bare `turbo run build:ifr`.
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const rsbuild = path.resolve(import.meta.dirname, '../node_modules/@rsbuild/core/bin/rsbuild.js')

const result = spawnSync(process.execPath, [rsbuild, 'build'], {
  cwd: process.cwd(),
  env: { ...process.env, LYNX_MT_IFR: '1' },
  stdio: 'inherit',
})

if (result.error)
  throw result.error

process.exit(result.status ?? 1)
