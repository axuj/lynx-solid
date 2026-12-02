/**
 * Wrapper around an async main-thread chunk asset — i.e. a lazy bundle's
 * `main-thread` section.
 *
 * The shape follows ReactLynx's chunk wrapper (`react-webpack-plugin`,
 * Apache-2.0), except that this one runs itself: their loader calls the
 * function the section evaluates to, and neither of our hosts calls anything.
 *
 * The hosts read the section differently:
 *
 * - on device, `lynx.loadScript(section, { bundleName })` returns the
 *   section's completion value (`App::LoadCustomSectionScript` ends with
 *   `evaluatePreparedJavaScript`);
 * - on web, web-core prefixes an external bundle's section with
 *   `var exports=(module.exports={});` and returns `module.exports`.
 *
 * So the section has to run itself and satisfy both readings, which is what
 * this wrapper does:
 *
 * - `__lynxSolidChunk.exports` is the chunk's `exports` during the body, so
 *   the webpack chunk code (`exports.ids = …`, `exports.modules = …`) fills
 *   it instead of the section's own `exports`;
 * - `module.exports = __lynxSolidChunk.exports` publishes it to the host;
 * - the trailing `return` keeps the value available to a host that reads the
 *   section's completion value instead.
 *
 * The wrapper does not take `globDynamicComponentEntry`: only the background
 * section's generated code reads that global (it declares a local copy and
 * registers it in `lynx.__chunk_entries__`), so `loadBackgroundBundle` keeps
 * setting it around that evaluation. An MT section has no such code — its
 * `exports.ids` are string literals — so setting the global here would only
 * cover a value nothing reads.
 *
 * Do not declare `module` locally: on web the section runs inside web-core's
 * wrapper, and a local `module` would shadow the one the host reads back.
 */

/** Text prepended to the chunk body. */
export function mainThreadChunkWrapperStart(): string {
  return '(function () {\n'
    + '  const __lynxSolidChunk = { exports: {} }\n'
    + '  const exports = __lynxSolidChunk.exports;\n'
}

/** Text appended after the chunk body. */
export function mainThreadChunkWrapperEnd(): string {
  return '\n  ;if (typeof module !== \'undefined\' && module) module.exports = __lynxSolidChunk.exports\n'
    + '  return __lynxSolidChunk.exports\n'
    + '})()'
}
