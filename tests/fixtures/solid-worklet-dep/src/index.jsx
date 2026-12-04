// Distributed as legal ESM with raw JSX, the shape @lynx-js/lynx-ui ships
// (`dist/*.jsx`). node_modules `.jsx` is inside rsbuild's built-in JS rule
// include union, so the background rule's skeleton-loader compiles it and its
// templates land in buildInfo. `solid:deps-swc` only covers `[cm]?js`, so it
// never sees this file.
//
// Boundary: a module imported through `with { runtime: 'shared' }` only runs
// the shared rule (swc, no skeleton-loader), so it produces no templates. This
// fixture stays on the normal background path.
export { LazyDep } from './LazyDep.jsx'
export { PlainDep } from './PlainDep.jsx'
export { WorkletDep } from './WorkletDep.jsx'
