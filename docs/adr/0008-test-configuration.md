# 0008: Workspace test configuration

## Status

Accepted. The Vitest configuration sections record existing behaviour; the dated sections record later decisions.

## Context

Bare Vitest invocation must use the same package environments as the workspace command.

## Decision

### `vitest.config.ts`

- `module initialization`: Re-export `vitest.workspace.ts` so a bare `vitest` uses the package environments, setup files and aliases. Without this entry, auto-discovery runs tests with the wrong configuration.

### `vitest.workspace.ts`

- `test.maxWorkers`: Serialize filesystem-heavy Mac files; their child writers still run concurrently.

Sources: the corresponding comments and implementations at commit `bed54f6109aa4ae868c981f53233a5ee9c5afdd7` and the project definitions in `vitest.workspace.ts`.

### CLI workspace name

Decided 2026-11-22. The executable host lives in `apps/cli`, with private workspace package `@praxity/cli`, because Studio no longer contains an editor app. Distribution remains `@praxity/studio`, binary `praxity` and output `dist/studio-cli`. The Vitest project keeps the name `desktop` because the macOS nightly test job selects `--project=desktop`. Keep filenames such as `desktop-design.ts`, the `desktop` mode value and message keys such as `desktop.identity`; these are separate contracts.

### Two-second test check: dropped

Dropped by the owner on 2026-12-22. CI used to fail when a test that wasn't on an allowlist took over 2 seconds, both in its shard and when rerun alone. The check protected speed, not behaviour.

The reporter, the confirmation step, the allowlist `scripts/slow-tests.json` and the clean-up of leftover Vitest processes before confirmation are removed. The rule against duplicate test names in a file is removed too: confirmation selected tests by name, and nothing else needs unique names. This replaces the owner's decisions of 2026-10-12 (macOS reports timings without failing), 2026-10-18 (dated allowances) and 2026-11-15 (an expired allowance warns), and the allowlist path migration of 2026-11-22.

Vitest's test and hook timeouts stay. `FileTimingReporter` still prints file timings, because the shard split uses them.

## Consequences

Changes to these boundaries must preserve the recorded distinctions and their existing regression coverage. Removing source comments does not change these contracts.
