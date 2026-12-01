# Packages

This folder contains the local package and skill bundles that make up the `nothing` Pi coding-agent setup. Most packages are published under the `@raquezha/*` npm scope; `nometa` and `workflows/*` are local skill/extension bundles.

## Current state

| Folder | Package | Type | Status | What it provides |
|---|---|---|---|---|
| [`antigravity/`](./antigravity) | `@raquezha/antigravity` | Pi extension | Experimental | Google Antigravity-compatible provider with OAuth login and `/antigravity.doctor`. |
| [`nocapture/`](./nocapture) | `@raquezha/nocapture` | CLI + skill | Usable | Deterministic local PNG, SVG, MP4, and GIF rendering and validation (`article-media` and `story-video` compatible). |
| [`nodesign/`](./nodesign) | `@raquezha/nodesign` | CLI package | Usable | Standalone design context extractor CLI for AI agents (Figma, Zeplin), Personal Access Token (PAT) auth CLI, code generator, and preflight brief formatter. |
| [`nofooter/`](./nofooter) | `@raquezha/nofooter` | Pi extension | Usable | Powerline-style Pi footer/theme with token, cost, context, model, provider, and Git branch status. |
| [`noheadroom/`](./noheadroom) | `@raquezha/noheadroom` | Pi extension | Usable | Local-first context compression bridge for Pi with prompt cache preservation and session replay durability. |
| [`noleaks/`](./noleaks) | `@raquezha/noleaks` | Pi extension | Usable defense-in-depth | Credentials guard and DLP shield that blocks sensitive files and redacts secret-looking output. |
| [`nometa/`](./nometa) | Local skill bundle | Skills + extension | Local-first | Meta/setup skills (`ste`, `agent-os`, `pulse`) for maintaining `nothing` and bootstrapping repos. |
| [`nopaste/`](./nopaste) | `@raquezha/nopaste` | Pi extension | Usable | OS-agnostic image and clipboard bridge for Pi (local and SSH across macOS and Linux). |
| [`nosearch/`](./nosearch) | `@raquezha/nosearch` | Pi extension + skills | Usable | Brave Search and Firecrawl subagent wrapper plus bundled `brave-search` and `firecrawl` skills. |
| [`notrace/`](./notrace) | `@raquezha/notrace` | Pi extension | Usable | Local-first interactive HTML trace reports and token metrics for Pi sessions. Treat generated reports as sensitive. |
| [`workflows/nochestra/`](./workflows/nochestra) | Local workflow bundle | Pi extension + skill | Experimental | Multi-worker orchestration workflow for Pi. |
| [`workflows/noresearch/`](./workflows/noresearch) | Local workflow bundle | Skills | Local-first | Exploratory research workflow skills. |
| [`workflows/norpiv/`](./workflows/norpiv) | Local workflow bundle | Skills | Usable workflow | RPIV task lifecycle skills (`refine`, `triage`, `frame`, `grill-with-docs`, `plan`, `implement`, `verify`, `sync`, `update-docs`, `post-merge-prune`, `whatsup`, `distill`). |

## Development notes

- Use npm workspaces from the repository root.
- TypeScript extensions build to `dist/`; generated outputs should not be committed.
- Extension source entrypoints live under each package's `extensions/<name>/` directory for Pi auto-discovery.
- Root `package-lock.json` owns workspace dependencies; do not add nested lockfiles.
- When changing package behavior, entrypoints, dependencies, or published contents, add a Changeset.
- Release versioning runs `npm run version` (`changeset version && npm install --package-lock-only`) so Version PRs keep workspace lock entries aligned with bumped `package.json` versions.

## Common commands

```bash
npm install
npm run build --workspaces --if-present
npm test
npm run verify:notrace
./bootstrap.sh --dry-run
```

For package-specific usage and install details, see each package's own `README.md`.
