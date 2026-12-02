/**
 * The two browser globals TanStack Router reads unconditionally.
 *
 * `scrollTo`: called on the bare global after every committed navigation (the
 * initial load included). Lynx has no DOM viewport — scrolling belongs to a
 * `scroll-view` — so a no-op is the right implementation. The name is not one
 * of the parameters `RuntimeWrapperWebpackPlugin` injects, so installing it on
 * `globalThis` is enough for bundle code to see it.
 *
 * `self`: the router constructor tags itself for devtools via the bare `self`
 * binding. On device `self` *is* one of the wrapper's parameters (undefined),
 * so a `globalThis.self` install alone would stay invisible; the binding has
 * to be assigned as well. Browsers keep their native `self`.
 */
if (typeof globalThis.scrollTo !== 'function')
  globalThis.scrollTo = () => {}

// `self` is DOM-typed as `Window`; this runtime's global object is not a
// Window, so the writes below go through an index-signature view.
const g = globalThis as Record<string, any>

// eslint-disable-next-line no-restricted-globals -- wrapper-scope binding, see above
if (typeof self === 'undefined') {
  // @ts-expect-error device has no Window: `self` is DOM-typed but assigned the bare global scope
  // eslint-disable-next-line no-global-assign, no-restricted-globals -- deliberate scope sync
  self = g
}
if (typeof g.self === 'undefined')
  g.self = g
