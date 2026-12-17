# Changelog

## 1.2.0

Includes the pipeline status work listed first under Added (previously unreleased) and the improvements ported back from a real project that used the framework end to end.

### Added
- Pipeline status headers (`rules/estado-pipeline.md`): YAML header in every spec (`requirements.md`) and task list (`tasks.md`) with `id`, `titulo`, `estado`, `nivel`, `puertas` and `version`. Only the person may set `aprobada`.
- Spec, Validation, Task Planning, Implementation, QA and Security agents write the header when their phase changes.
- `scripts/asdd-estado.mjs`: dependency-free generator of `.claude/state/estado-asdd.json`, with `--html` (read-only static dashboard) and `--comprobar` (CI check). Paths configurable in `.claude/asdd.config.json`, always relative to the project root.
- Asynchronous, non-blocking hooks: `PreToolUse` (Agent) and `SubagentStop` track running agents; `PostToolUse` (Write|Edit) regenerates the status when a spec changes.
- `examples/proyecto-minimo`: minimal project to try the status and the `asdd-panel` side panel.
- Two task modes: the `tareas` list in the `tasks.md` header for small plans (checked against the body checkboxes), and `tareas: cuerpo` for plans above `maxTareasCabecera` (default 50), read from the `- [x] TASK-NNN` lines with their wave and size. The panel and the dashboard show progress per wave.
- Large specs: the status header is read from the first 256 KiB, so multi-MiB `requirements.md` files work; tasks are read even when the spec header is missing.
- Split documents: when `requirements.md` or `tasks.md` is not at the spec root, the generator reads `requirements/requirements.md` and `tasks/tasks.md` (indexes); the plan body is the files of the index table, in table order. Links outside the spec folder, symbolic links included, are ignored. Plan files not yet listed in the index table are still counted (wave from their headings, fields or file name) with a warning to add their row.
- `asdd-panel`: a toast says to type `/asdd-panel` when the terminal is too narrow for the panel to open by itself.
- `.claude-plugin/marketplace.json`: this repository is a plugin marketplace (`asdd` and `asdd-panel`).
- Tests with `node:test` (`npm test`).
- **Gate guard** (`guardián de las puertas`): synchronous `PreToolUse` hook (`asdd-hook.mjs puerta`, matcher `Write|Edit|MultiEdit|Bash`) that denies any agent write of `estado: aprobada`, and denies setting `puertas.validacion|qa|seguridad` to `pasada`/`avisos` unless the gate report in the spec folder cites the current spec version and the decision. The person's own edits and `!` commands are never blocked. Disable with `"guardianDePuertas": false`.
- **Reopening a spec** (`reapertura`): `asdd-estado.mjs` warns (`advertencia:`, never fails `--comprobar`) when a gate is `pasada`/`avisos` but its report does not cite the current `version`, so a spec changed after a gate shows which gates to repeat on the delta. New section in `rules/estado-pipeline.md`.
- `scripts/asdd-senales-ra.mjs` (`npm run senales`): dependency-free detector of exhausted-design signals (RA-01 N+1, loading to count, cross-module composition, locks in reads, oversized files/components, money as float, sleeps…) in the diff against a base, or the whole repository with `--todo`. Exit 1 on a new BLOCK signal; per-line suppression with `// ra-permitido: RA-NN <reason>`. Paths and vocabulary configurable under `senalesRa`.
- `scripts/asdd-retrabajo.mjs` (`npm run retrabajo`): rework measurement per wave or git range: planned tasks vs fix tasks, planned vs fix merges, lines of code of each and, with `gh`, acceptance issues by type. Configurable under `retrabajo`.
- Rules: `refactorizar-antes-de-ampliar.md` (impact analysis, RA-01..RA-20 signals, performance budget, refactoring method), `lado-de-lectura.md` (read-side patterns: per-entity contracts, bulk contracts, published views, materialized read models, reports module, with their enforcement), `ci-sin-fallos-evitables.md` (local mirror of the CI, a fast rules gate as the first CI job, day-dependent checks last, one push per batch), `alertas-de-dependencias.md` (classification of dependency alerts: hotfix only for high/critical in production), `rama-de-aceptacion.md` (optional, `inclusion: manual`: accumulate acceptance fixes on one branch with a single final pull request) and `plantillas/reglas-de-seguridad.md` (template for a project's security rules, BLOCK/WARN by area).
- `agents/asdd-uat-e2e-agent.md`: runs the acceptance plan in the browser (Claude in Chrome) against a local environment only, opens one GitHub issue per problem (searching first, at most 15 per run, no personal data), writes a results file, and generates and maintains repeatable Playwright flows for the cases that passed. Full accessibility pass (axe, Lighthouse) on major versions by default.
- `plantillas/calidad/`: optional quality and security tooling templates: sonarjs ESLint config (rules with existing findings as `warn`, the rest `error`, cognitive complexity 15), jscpd, knip, Semgrep on the diff (new ERROR findings only) with `.semgrepignore`, local SonarQube (127.0.0.1 only, token outside the repository), ZAP baseline that refuses any target other than localhost, accessibility pass for major versions, and a guide for repeatable E2E flows with Playwright. Every image pinned by digest; no secrets.
- `.claude/asdd.config.json` keys: `guardianDePuertas` (boolean, default `true`), `senalesRa` (object) and `retrabajo` (object).
- `examples/proyecto-minimo`: gate reports that cite their spec version, and one reopening warning on purpose.

### Changed
- All agents: a **Scope and economy** section (verify only what the change affects, do not re-run what passed, short reports) with an agent-specific line (Spec changes only the affected REQs, Validation validates only the delta, Design edits only the affected sections, Task Planning re-plans only the affected waves); cleanup of test images and volumes for agents that build or test.
- Spec, Validation, Design, Task Planning, Implementation, QA and Refactor apply **refactor before extending**; Design writes an impact analysis and applies the read-side rule; Implementation and QA run `asdd-senales-ra.mjs`; Refactor uses `--todo` and measured quality data (sonarjs, jscpd, knip, SonarQube).
- Task Planning and Implementation: **wave economy**: closed context pack per batch, 6–8 batches per wave, one QA + security gate per wave on the wave diff, screens translated from validated mock-ups, model per batch proposed and decided by the person.
- QA: quality data as WARN on diff files, full accessibility pass only on major versions (configurable), gate evidence written before `puertas.qa`, and a trace line `REQ-NNN crit. N → test file:line (test name)` per MUST criterion.
- Security: reviews only security-relevant diff files at the wave gate; Semgrep on the diff (new ERROR findings block unless justified with `// nosemgrep: <rule> -- <reason>`); before each release, a full Semgrep report and a ZAP baseline against the local environment; gate evidence written before `puertas.seguridad`.
- Validation: each report revision cites the spec version and the decision, written before the header.
- Knowledge: measures rework at each wave close and opens a failure pattern if it rises two waves in a row or defects outnumber adjustments.
- `hooks/hooks.json`: the gate guard hook (synchronous; the status hooks stay asynchronous).

### Not mirrored
- `cursor-plugins/asdd` and `kiro-powers/ffactory-asdd` were **not** updated in this release: they keep the 1.1.0 agents and rules. Cursor and Kiro have no equivalent of the Claude Code `PreToolUse` deny decision, so the gate guard cannot be ported as is; the new agent sections, rules and scripts can be copied by hand, and the scripts run with plain Node.
