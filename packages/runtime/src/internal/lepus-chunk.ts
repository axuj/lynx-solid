/**
 * What a lazy bundle's section hands back.
 *
 * The two hosts read the result differently, and neither one calls anything
 * for us:
 *
 * - on device, `lynx.loadScript(section, { bundleName })` returns the
 *   section's completion value (`App::LoadCustomSectionScript` ends with
 *   `evaluatePreparedJavaScript`). A section that wants to hand back a value
 *   has to make it the last expression;
 * - on web, the decode worker prefixes an external bundle's section with
 *   `var exports=(module.exports={});` and returns `module.exports`.
 *
 * `@lynx-js/types` describes the result as "the section's `module.exports`",
 * which only matches the web reading. Our main-thread chunk wrapper satisfies
 * both: it writes `module.exports` and ends with `return __lynxSolidChunk.exports`.
 * ReactLynx's chunk instead evaluates to a function, which their loader calls;
 * accepting that here would mean guessing which of the two readings we got.
 */

/** The webpack chunk record every lazy bundle's sections export. */
export interface LepusChunk {
  ids: unknown[]
  modules: Record<string, unknown>
}

/**
 * True when `value` is a webpack chunk record rather than, say, the wrapper
 * function itself or an empty `module.exports` from a section that never ran.
 */
export function isLepusChunk(value: unknown): value is LepusChunk {
  if (value === null || typeof value !== 'object')
    return false
  return 'ids' in value
    && Array.isArray(value.ids)
    && 'modules' in value
    && value.modules !== null
    && typeof value.modules === 'object'
}
