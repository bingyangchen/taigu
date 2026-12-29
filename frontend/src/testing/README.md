# Frontend Test Helpers

This folder holds the helpers that frontend tests share, such as `renderApp` in `app.tsx`, which renders the whole app, and `stubFetch` in `fetch.ts`, which answers the app's requests in place of the backend.

The `*.test.tsx` files in this folder test these helpers, not the app. Tests of the app's pages, components, and utils sit next to the module they test, such as `src/pages/Main/Details/Details.test.tsx`. A test that verifies a spec scenario starts its title with the scenario's ID, as `.agents/skills/sdd/references/spec-conventions.md` describes.

A test fails when it prints a warning, which `warnings.ts` checks after every test: a `console.error`, a `console.warn`, or an error from jsdom, such as a call to an API that jsdom does not implement. Fix what causes the warning. If the test is about a case in which the app itself prints one, mock the console method in that test, as in `vi.spyOn(console, "error").mockImplementation(() => {})`.
