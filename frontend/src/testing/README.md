# Frontend Test Helpers

This folder holds the helpers that frontend tests share, such as `renderApp` in `app.tsx`, which renders the whole app, and `stubFetch` in `fetch.ts`, which answers the app's requests in place of the backend.

The `*.test.tsx` files in this folder test these helpers, not the app. Tests of the app's pages, components, and utils sit next to the module they test, such as `src/pages/Main/Details/Details.test.tsx`. A test that verifies a spec scenario starts its title with the scenario's ID, as `.agents/skills/sdd/references/spec-conventions.md` describes.

A test that prints a warning fails. `warnings.ts` checks this after every test. It counts everything written with `console.error` or `console.warn`, and the errors jsdom reports itself, such as a call to an API it does not implement. When a test fails this way, fix what causes the warning. Mock the console method only in a test of a case where the app itself prints one: `vi.spyOn(console, "error").mockImplementation(() => {})`.
