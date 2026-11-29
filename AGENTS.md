# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project overview

Cosmic Tarot is a single-page web application. `index.html` holds the app: settings, AI providers and prompt, card data, the card library and saved readings. `table.js` is the full-screen 3D reading table (three.js from `vendor/three.module.js`); it talks to the app only through `window.TarotApp` in `index.html`.

## Development workflow

- Serve the folder over HTTP to run it (`node server.js` or `python3 -m http.server`); `table.js` is a module, which browsers will not load from disk.
- New files the app serves must be added to `deploy.sh` (the copy list and the Dockerfile).
- Prefer small, focused changes because the project currently has a compact file structure.
- Do not add package managers, bundlers, or frameworks unless the task explicitly requires them.
- If you add tooling, document the new commands in `README.md`.

## Versioning

- Bump `APP_VERSION` in both `index.html` and `server.js` for each release. The header shows it with the commit and build time that `deploy.sh` records, and warns if page and server disagree.

## Code style

- Use readable vanilla JavaScript and descriptive function names.
- Keep UI copy consistent with the existing mystical/cosmic theme.
- Preserve accessibility basics: semantic labels, useful `alt` text, keyboard-friendly controls, and readable contrast.
- Never wrap imports in `try`/`catch` blocks.

## Testing and verification

- For documentation-only changes, run `git diff --check` before committing.
- For app behavior changes, open the page locally and verify the affected controls manually.
- If a static server is helpful, run `python3 -m http.server 8000` from the repository root and visit `http://localhost:8000`.

## Pull request notes

When summarizing changes, include:

- What user-facing behavior or documentation changed.
- How the change was verified.
- Any known limitations or follow-up work.
