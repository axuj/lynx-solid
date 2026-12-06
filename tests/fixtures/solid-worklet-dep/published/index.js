// The package's `.` entry: plain ESM re-exporting raw JSX, the shape a
// dependency ships in node_modules (a `.js` entry, `.jsx` component files).
// `published/` stands in for a published package's `dist/` so the fixture
// does not collide with the repo's gitignored `dist/`.
export { FakeCard } from './Card.jsx'
