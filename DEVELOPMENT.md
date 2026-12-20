# Development

Notes for people who work on ioBroker.lena. For the rules that AI coding agents follow, see [AGENTS.md](AGENTS.md).

## Structure

| Path | Purpose |
| --- | --- |
| `src/main.ts` | Adapter process. LENA is a web extension, so it only checks `native.webInstance` and stays running. |
| `src/lib/web-extension.ts` | The web extension that the `web` adapter loads. |
| `src/lib/guest-api.ts` | The guest side below `/lena`: page, login, view, set and live stream. |
| `src/lib/access.ts`, `shares.ts`, `secrets.ts`, `rate-limiter.ts` | Logic without ioBroker: access rules, tokens, hashing, rate limits. |
| `www/` | The guest page (plain JS and CSS, not built). |
| `src-admin/` | Admin UI (React, MUI, Vite). |
| `test/` | Package tests and integration tests. Unit tests are `*.test.ts` next to the code. |

## Scripts

Run them with `npm run <name>`.

| Script | Description |
| --- | --- |
| `build` | Compile the TypeScript sources and the React admin UI. |
| `watch` | Compile the TypeScript sources and watch for changes. |
| `build:ts`, `watch:ts` | Only the TypeScript sources. |
| `build:react`, `watch:react` | Only the admin UI in `src-admin`, built into `admin`. |
| `check` | Type-check without compiling. |
| `lint`, `lint:react` | ESLint for the adapter and for the admin UI. |
| `test:unit` | Unit tests (`*.test.ts`). |
| `test:package` | Validates `package.json` and `io-package.json`. |
| `test:integration` | Starts the adapter in a real js-controller. |
| `test` | Unit tests and package tests. |
| `translate` | Translates the English texts into all languages. |
| `release` | Creates a release, see [`@alcalzone/release-script`](https://github.com/AlCalzone/release-script#usage). |

A change is done when `build`, `check`, `lint`, `lint:react`, `test` and `test:integration` pass.

## Admin UI

The admin UI lives in [`src-admin`](src-admin). `npm run build:react` installs its dependencies, builds it and copies the
result to `admin` (`index_m.html` and `assets`). The built files are published on npm, but not committed to git.

While developing, either run `npm run watch:react`, or run `npm run start` in `src-admin` and open
http://localhost:3000/index_m.html. That development server uses the admin of a local ioBroker installation on port 8081.

The settings are in `src-admin/src/components/Settings.tsx`, the shares in `components/Shares.tsx`. Texts are in
`src-admin/src/i18n`: add new English texts to `en.json` and run `npm run translate`.

## Trying it out

[`dev-server`](https://github.com/ioBroker/dev-server#command-line) runs the adapter in a local ioBroker installation:

```bash
npm run dev-server -- setup   # once
npm run dev-server -- watch
```

The admin is then at http://localhost:8081/. Add a `web` instance and select it in the settings of LENA.

## Releases

Add one line per user-visible change under `### **WORK IN PROGRESS**` in the changelog of [README.md](README.md). Then
create the release with `npm run release patch|minor|major`. The script updates the version, `common.news` and the
changelog, and moves older entries to [CHANGELOG_OLD.md](CHANGELOG_OLD.md). Publishing to npm needs the `deploy` job in
`.github/workflows/test-and-release.yml` and trusted publishing at npm, see the comments in that file.

Before the adapter is added to the ioBroker repositories, check it with:

```bash
npx @iobroker/repochecker https://github.com/NurPech/ioBroker.lena --local
```
