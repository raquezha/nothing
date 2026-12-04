# @raquezha/antigravity

## 0.1.9

### Patch Changes

- 6363a90: Fix thought_signature handling for Gemini 3+ and Gemini 4 models, sanitize prompt fingerprints against false 429 errors, make gemini-4-hydrogen default, and adopt community upstream fixes for Antigravity.

## 0.1.8

### Patch Changes

- 80db77e: Fix false 429 quota errors by updating Antigravity client metadata, routing Hydrogen to `gemini-4-hydrogen-sonar`, and excluding framework preamble and documentation sections from backend system instructions.

## 0.1.7

### Patch Changes

- a7412ca: Show the Google backend message for Antigravity quota responses so temporary limits and real quota exhaustion are distinguishable.
- 43128eb: Stop injecting Google DeepMind Antigravity persona text that free-tier Cloud Code Assist rejects as RESOURCE_EXHAUSTED, prefer the official daily endpoint, and persist doctor diagnostics across extension module instances.

## 0.1.6

### Patch Changes

- 877224b: Add Gemini 4 Hydrogen (`gemini-4-hydrogen`) with low/medium/high/xhigh effort routing and base-model catalog fallback.

## 0.1.5

### Patch Changes

- a1c056c: Update Antigravity Claude models to Claude 5.5 (Sonnet 5.5 and Opus 5.5) with effort-based routing and support for Pi's `max` thinking level.
- 523888d: Update default model and cloud tier to gemini-3.8-flash, add dot-notation alias support, and remove deprecated 3.6/3.7 Flash and 4.6 Claude models.
- 194a0fe: Add Gemini 4 Argon (`gemini-4-argon`) with effort routing and resilient base-model fallback.

## 0.1.4

### Patch Changes

- 251736b: Read system prompts and tool declarations from Pi's transcript so Antigravity models can call tools again. Surface backend finish reasons, and fix Firecrawl worker cleanup after successful searches.

## Unreleased

### Patch Changes

- Restore tool calling on current Pi by reading system prompts, prompt sections, and tool additions/removals from transcript system messages while preserving legacy context support. Surface backend finish-reason errors and add transcript regression coverage.

## 0.1.3

### Patch Changes

- 897637a: Use the account-catalog tiered routes for Gemini Flash 3.7/3.8, resolve runtime IDs from catalog keys instead of placeholder metadata, and clear stale model diagnostics. Convert Claude tool-schema literal constraints to enums and preserve backend request-format errors. Add offline routing and schema regression checks.

## 0.1.2

### Patch Changes

- de14803: Add Gemini 3.8 Flash model routing for Antigravity.

## 0.1.1

### Patch Changes

- de14803: Add Gemini 3.8 Flash model routing for Antigravity.

## 0.1.0

### Minor Changes

- 7ebccd4: Add support for Gemini 3.7 Flash model catalog, routing, and OAuth dynamic matching.

## 0.0.10

### Patch Changes

- f5592bf: Prune 8 stale model catalog entries from ANTIGRAVITY_ROUTING and ANTIGRAVITY_MODELS that don't map to active agy backend models.
- 61233c8: Add gemini-3.6-flash, fix gemini-3.5-flash stale backend IDs, add claude-sonnet-4-6, fix thinkingLevelMap accuracy for shift-tab cycling, update README routing examples.

## 0.0.9

### Patch Changes

- 98f3291: Fix Antigravity endpoint defaults, restore Gemini 3.5 Flash internal routing, and make common backend errors easier to read.

## 0.0.8

### Patch Changes

- 49f3462: Update routing to match available backend models

## 0.0.7

### Patch Changes

- 13be706: refactor: split antigravity monolith and implement dynamic model routing, validated toolConfig, interleaved thinking headers, and empty stream retries

  docs: replace stale public model IDs in notrace sample templates

## 0.0.6

### Patch Changes

- ccc49ba: Fix antigravity billing so the provider cost is tracked correctly.
- 7afa746: Package updates for antigravity, norpiv, and notrace.

## 0.0.5

### Patch Changes

- 6eac69d: Relocate core configuration files (`mindsets.json`, `settings.json`, `AGENTS.md`) to a dedicated `config/` directory for better maintainability and a cleaner repository root. Updated `bootstrap.sh` and shell integration to support the new layout.

## 0.0.4

### Patch Changes

- b56dfd2: Restructure extension entrypoints into package-named index directories so Pi displays clean extension labels without `.ts` suffixes.

## 0.0.3

### Patch Changes

- 40bb5b3: Prefer ANTIGRAVITY*\* environment overrides while retaining NOAGY*\* aliases.
- 2ab1520: Fix skill conflicts by auto-expanding skill collections in shell integration.
  Standardize extension structure by moving entrypoints to conventional extensions/ directories. This allows Pi to auto-discover them and display clean labels (e.g., "noagy") without file extensions in the UI.

## 0.0.2

### Patch Changes

- 2673c7c: Declare Pi package resources, fix nosearch packaged skill lookup, and harden notrace HTML data embedding.
