/**
 * What `rLynxPrepareLazyBundleMTS` reports back to the background.
 *
 * The engine hands the handler's return value to the `callLepusMethod`
 * callback (`TemplateAssembler::CallLepusMethod` ends with
 * `CallJSApiCallbackWithValue(callback, ret_value)`), which is the only
 * channel the background has for learning whether the main-thread half of a
 * lazy bundle actually ran.
 *
 * - `ok` — the chunk is installed, or the bundle has no `main-thread` section
 *   at all. The latter is normal for a plain `import()` of a non-component
 *   module, not a failure.
 * - `failed` — the section exists but could not run, did not hand back a
 *   chunk, or threw while installing. The background rejects the `import()`
 *   instead of letting the component render with no templates registered.
 * - `pending` — `fetchBundle`'s `.then` did not settle synchronously, so this
 *   call has nothing to report yet. Always the case on web, where the fetch is
 *   an async RPC; the background treats it as success, which is what it did
 *   before the status existed.
 */
export type LazyBundlePrepareResult = 'ok' | 'failed' | 'pending'
