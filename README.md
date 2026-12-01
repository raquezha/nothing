# nothing

Local-first agentic development environment and `@raquezha/*` package monorepo for the Pi coding agent. It enforces zero-leak privacy guards, compresses prompt context, logs verifiable session traces, renders deterministic article media, and bridges design specs to code.

---

## Architecture

`nothing` bootstraps system dependencies, links persona hats, and orchestrates modular packages across macOS and Linux:

```mermaid
flowchart TD
    subgraph Bootstrap["Bootstrap & Configuration"]
        B["./bootstrap.sh"] --> S["Shell Integration & Mindsets<br/>(settings.json, mindsets.json, AGENTS.md)"]
    end

    subgraph Hats["Persona Hats (pi --hat)"]
        H1["--rpiv / --dev<br/>Structured execution & verification"]
        H2["--pm / --research / --notes<br/>Planning, research & writing"]
        H3["--android<br/>Android & Jetpack Compose"]
        H4["--meta / --write / --nochestra<br/>Maintenance, writing & orchestration"]
    end

    subgraph Packages["Packages & Extensions (@raquezha/*)"]
        P1["noleaks, noheadroom, notrace<br/>Security, context compression & tracing"]
        P2["nocapture, nodesign, nopaste<br/>Deterministic media, design briefs & clipboard"]
        P3["nosearch, nofooter, antigravity<br/>Search, footer theme & OAuth provider"]
        P4["norpiv, nometa<br/>RPIV workflow & local meta skills"]
    end

    S --> Hats
    Hats --> Packages
```

---

## Packages

### Published `@raquezha/*` Packages
Standalone npm packages for use in any Pi or agent setup (see [packages/README.md](./packages/README.md) for status and details):

- **[`@raquezha/nocapture`](./packages/nocapture)**: Deterministic local PNG, SVG, MP4, and GIF rendering and validation (`article-media` and `story-video` compatible), plus a bundled Agent Skill.
- **[`@raquezha/noleaks`](./packages/noleaks)**: Intercepts agent prompt payloads and tool calls to block `.env`, API key, and credential leaks before requests leave your machine.
- **[`@raquezha/noheadroom`](./packages/noheadroom)**: Local context compression bridge with prompt cache preservation and session replay durability.
- **[`@raquezha/notrace`](./packages/notrace)**: Zero-dependency, local-first interactive HTML session trace reports and token optimization metrics.
- **[`@raquezha/nodesign`](./packages/nodesign)**: Extracts design tokens, layout specs, and assets from Figma and Zeplin into Jetpack Compose code briefs.
- **[`@raquezha/nopaste`](./packages/nopaste)**: OS-agnostic image and clipboard bridge for local and SSH sessions across macOS and Linux.
- **[`@raquezha/nosearch`](./packages/nosearch)**: Brave Search and Firecrawl subagent wrapper with bundled search skills.
- **[`@raquezha/nofooter`](./packages/nofooter)**: Powerline-style Pi CLI footer theme with token, cost, context, model, provider, and Git branch status.
- **[`@raquezha/antigravity`](./packages/antigravity)**: OAuth login provider extension for Google Antigravity models in Pi.

### Local Skill Bundles
- **[`norpiv`](./packages/norpiv)**: RPIV task lifecycle skills (`refine`, `triage`, `frame`, `grill-with-docs`, `plan`, `implement`, `verify`, `sync`, `update-docs`, `post-merge-prune`, `whatsup`, `distill`).
- **[`nometa`](./packages/nometa)**: Local meta and setup skills (`ste`, `agent-os`, `pulse`, and repo maintenance helpers).

### Verification & Release Pipeline
- `npm test` runs `scripts/verify-repo.mjs` across workspace packages, mindsets, shell scripts (`shellcheck`), JSON configs, and bootstrap checks.
- Versioning, changelogs, and npm publishing with provenance attestations run via [Changesets](https://github.com/changesets/changesets) and GitHub Actions.

---

## Getting Started

### 1. Install Full Setup

Clone the repository and run the bootstrap script:

```bash
git clone https://github.com/raquezha/nothing.git
cd nothing
./bootstrap.sh
```

> **Note**: `./bootstrap.sh` resets global Pi discovery paths to ensure a clean, reproducible starting state. Pass `--no-reset-pi` to keep existing global resources.

### 2. Open a New Terminal

Bootstrap installs shell integration in your user shell configuration. In a new terminal, `pi --tkmx` uses STE in every project with no per-project setup. Existing terminals and running Pi sessions keep their old state until restarted.

---

## Standalone Usage

Individual packages and skills can be installed without running the full monorepo bootstrap.

### Install published skills
```bash
npx -y skills add raquezha/nothing --full-depth -g -a pi -s '*' -y
```

### Install Pi packages directly
```bash
pi install npm:@raquezha/noleaks
pi install npm:@raquezha/notrace
pi install npm:@raquezha/nodesign
pi install npm:@raquezha/noheadroom
pi install npm:@raquezha/nocapture
pi install npm:@raquezha/nopaste
pi install npm:@raquezha/nosearch
pi install npm:@raquezha/nofooter
pi install npm:@raquezha/antigravity
```

---

## Persona Hats & Modifiers

Once shell integration is active, base hats configure personas and skill sets for specific workflows:

### Base Hats
| Command | Mode | Description |
|---|---|---|
| `pi --rpiv` | RPIV Workflow | Formal Frame, Plan, Implement, Verify, and Sync lifecycle |
| `pi --dev` | Development | Code implementation, Agent OS, and test verification focus |
| `pi --pm` | Product / Planning | Problem framing, triage, and acceptance criteria |
| `pi --android` | Android Engineering | Jetpack Compose and Android CLI workflow |
| `pi --research` | Research | Exploratory research and distillation workflow |
| `pi --notes` | Notes & Media | Note distillation, search, and `nocapture` media workflow |
| `pi --write` | Writing | Focused writing setup with search and clipboard support |
| `pi --meta` | Monorepo Maintenance | Skill engineering and repository upkeep |
| `pi --nochestra` | Orchestration | Multi-worker orchestration setup |
| `pi --nothing` | Minimal | Zero extra tools or context; pristine agent base |

### Behavior Modifiers
Flags can be combined to refine agent output and resource usage:

| Flag | Purpose |
|---|---|
| `--headroom` | Enables local prompt context compression |
| `--leanctx` | Enables lean context mode |
| `--caveman` | Terse, token-efficient communication mode (opt-in; supports `lite`, `full`, `ultra`) |
| `--ste` | Applies concise, complete, unambiguous wording from `dotfiles/ste.md` |
| `--rtk` | Terminal output optimization |
| `--cursor` | Local cursor provider extension |
| `--antigravity` | Enables the Antigravity provider extension |
| `--notrace` | Records session retrospective artifacts and reports |
| `--ponytail` | Enforces minimal-diff constraints (supports `lite`, `full`, `ultra`) |
| `--tkmx` | STE + RTK + Cursor + Headroom + Antigravity + notrace + Ponytail |

`--tkmx` uses STE instead of Caveman. Use `--caveman` separately when you want sentence fragments. If both are requested, STE clarity takes precedence. Ponytail still controls implementation scope and concise reporting.

`--ste` loads the local STE extension automatically using rules from `dotfiles/ste.md` without altering existing `APPEND_SYSTEM.md` instructions. The rules draw from [this STE summary](https://github.com/danyuchn/asd-ste100-skill/blob/master/references/writing-rules.md) as guidance rather than strict ASD-STE100 compliance. `--nothing` ignores these modifiers.

---

## Maintenance

- **Run test suite**: `npm test`
- **Verify bootstrap**: `./bootstrap.sh --dry-run`
- **Build packages**: `npm run build --workspaces --if-present`
- **Check changeset status**: `npm run changeset:status`

---

## License

This repository is licensed under the [MIT License](./LICENSE). Individual subpackages maintain compatible open-source licenses as noted in their respective directories.
