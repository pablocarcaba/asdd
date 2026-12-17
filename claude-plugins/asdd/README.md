## Workspace Structure

```
.claude/
├── agents/                    # 14 agent prompt files
│   ├── asdd-discovery-agent.md
│   ├── asdd-spec-agent.md
│   ├── asdd-validation-agent.md
│   ├── asdd-domain-agent.md
│   ├── asdd-design-agent.md
│   ├── asdd-task-planning-agent.md
│   ├── asdd-uat-e2e-agent.md   # browser acceptance tests (local only)
│   ├── asdd-implementation-agent.md
│   ├── asdd-qa-agent.md
│   ├── asdd-refactor-agent.md
│   ├── asdd-devops-agent.md
│   ├── asdd-observability-agent.md
│   ├── asdd-security-agent.md
│   └── asdd-knowledge-agent.md
├── hooks/                     # pipeline automation hooks
│   └── hooks.json
├── scripts/                   # Node, no dependencies
│   ├── asdd-estado.mjs        # pipeline status generator
│   ├── asdd-hook.mjs          # hooks (status, running agents, gate guard)
│   ├── asdd-senales-ra.mjs    # exhausted-design signal detector
│   └── asdd-retrabajo.mjs     # rework measurement per wave
├── skills/                    # 5 discovery skills
│   ├── anti-pattern-detection/
│   ├── business-model-canvas/
│   ├── capability-prioritization/
│   ├── domain-language-extraction/
│   └── user-story-decomposition/
├── specs/                     # Spec folders (one per feature)
├── asdd.config.json           # optional: status paths (relative to the project root)
├── state/
│   ├── manifest.json          # Pipeline state tracking
│   ├── estado-asdd.json       # generated pipeline status (do not commit)
│   └── agentes/               # running agents, one file each (do not commit)
└── rules/                     # Quality gates, standards, rules
docs/
├── architecture/
│   └── domain-model.md        # Ubiquitous language (YAML schema)
├── knowledge-base/            # ADRs, failure patterns, proposals
├── agent-failure-log.md
├── dissent-log.md
├── self-healing-log.md
└── lessons-learned.md
```
## Install

At the prompt of a Claude Code terminal session:

```
/plugin install asdd --marketplace pablocarcaba/asdd
```

or from a shell: `claude plugin install asdd --marketplace pablocarcaba/asdd`. The pipeline status side panel is a separate plugin: `/plugin install asdd-panel --marketplace pablocarcaba/asdd`.

## Large Documents (documentos grandes)

Base documents (`capability.md`, `requirements.md`, `design.md`, `tasks.md`, `domain-model.md`…) must stay navigable as they grow:
- **Above 60 KB:** the writing agent creates or regenerates a condensed index, `<doc>-index.md`. It has a section map with line numbers and one card per item with `<doc>:L<n>` references.
- **Above 200 KB, or for a self-contained block over 40 KB:** blocks move to annexes named `<doc>-anexo-<letter>-<topic>.md`.
- **Reading:** agents read the index first, and treat it as stale if its source revision does not match.

This is a general rule for every ASDD project. It is defined in [`rules/documentos-grandes.md`](rules/documentos-grandes.md) and summarised in every agent.

## Pipeline Status (estado del pipeline)

Every spec (`requirements.md`) and every task (the `tareas` list in `tasks.md`) carries a YAML status header from the first draft: `id`, `titulo`, `estado` (`borrador` · `validada` · `aprobada` · `en_curso` · `implementada`), `nivel` (S/M/L), `puertas` and `version`. The format, and which agent may write each transition, is defined in [`rules/estado-pipeline.md`](rules/estado-pipeline.md). Only the person sets `aprobada`, in git.

The framework hooks keep `.claude/state/estado-asdd.json` up to date. They run asynchronously, never block, and do nothing in a project without ASDD (no `.claude/asdd.config.json` and no `.claude/specs/`):

| Hook | Matcher | Effect |
|---|---|---|
| `PreToolUse` | `Agent\|Task` | Records the running agent in `.claude/state/agentes/` and regenerates the status |
| `SubagentStop` | `*` | Removes it (oldest of that type in the session) and regenerates |
| `PostToolUse` | `Write\|Edit\|MultiEdit` | Regenerates when the written file is a `.md` under the specs folder |
| `PreToolUse` (synchronous) | `Write\|Edit\|MultiEdit\|Bash` | **Gate guard**: denies an agent writing `estado: aprobada`, or a gate set to `pasada`/`avisos` without a report that cites the current spec version (see below) |

By hand, or in CI:

```bash
node claude-plugins/asdd/scripts/asdd-estado.mjs              # writes estado-asdd.json
node claude-plugins/asdd/scripts/asdd-estado.mjs --html       # also a read-only HTML dashboard
node claude-plugins/asdd/scripts/asdd-estado.mjs --comprobar  # exit 1 if any header is invalid
```

Optional `.claude/asdd.config.json` (all paths relative to the project root; absolute paths and `..` are rejected):

```json
{
  "specs": ".claude/specs",
  "estado": ".claude/state/estado-asdd.json",
  "agentes": ".claude/state/agentes",
  "html": false,
  "maxTareasCabecera": 50,
  "guardianDePuertas": true,
  "senalesRa": { "base": "origin/main" },
  "retrabajo": { "etiqueta": "uat" }
}
```

| Key | Default | Meaning |
|---|---|---|
| `guardianDePuertas` | `true` | Gate guard hook on or off |
| `senalesRa` | `{}` | `asdd-senales-ra.mjs`: `base`, `incluir`, `excluir`, `aplicacion`, `adaptadores`, `repositoriosBd`, `contratos`, `web`, `servidor`, `limiteFichero` (800), `limiteComponente` (400), `limiteDependencias` (10), `palabrasDeDinero`, `serviciosExternos` |
| `retrabajo` | `{}` | `asdd-retrabajo.mjs`: `rutasDeCodigo`, `etiqueta` (`uat`), `tipos` (`defecto`, `ajuste`, `duda`) |

Plans up to `maxTareasCabecera` tasks list them in the `tasks.md` header; larger plans write `tareas: cuerpo` and the status comes from the body checkboxes (`- [x] TASK-NNN · Title`, with `**Oleada:**` and `**Tamaño:**`), with progress per wave. See the rule for details.

Set `"html"` to a path (or `true`) to rewrite the dashboard on every update. The dashboard is a single static file with the status embedded: no server, no network requests (`Content-Security-Policy: default-src 'none'`) and no editing. Specs only change in git.

The side panel lives in the sibling plugin [`asdd-panel`](../asdd-panel). A minimal project to try both is in [`examples/proyecto-minimo`](examples/proyecto-minimo).

## What's new in 1.2.0

Ideas proven in a real project that ran the whole pipeline, written back as generic framework features. Details in the [CHANGELOG](CHANGELOG.md).

- **Deterministic gates.** A gate is not passed because an agent says so: the gate guard asks for a report in the spec folder that cites the current spec `version` and the decision before `puertas.*` can be `pasada`/`avisos`, and only the person can write `aprobada`. Anything a script can decide (status headers, design signals, secrets, versions) is decided by a script with an exit code, not by reading.
- **Selective reset (reapertura).** When a spec changes after its gates, `asdd-estado.mjs --comprobar` lists exactly which gates lost their evidence. Agents repeat only those, on the changed REQs, instead of re-running the whole pipeline.
- **Refactor before extending.** Design writes an impact analysis; `asdd-senales-ra.mjs` flags exhausted-design signals (N+1, loading to count, cross-module composition…) in every batch, and a BLOCK signal is never extended silently. The read-side rule gives the patterns to compose data across modules.
- **Wave economy.** Closed context packs per batch, 6–8 batches per wave, one QA + security gate per wave, model per batch decided by the person; every agent verifies only what its change affects.
- **Rework metric.** `asdd-retrabajo.mjs` measures, per wave or release, how much of the work was fixing earlier work, so the Knowledge agent can see whether specs, design or tests are leaking defects.
- **Repeatable acceptance.** `asdd-uat-e2e-agent` runs the acceptance plan in the browser against a local environment and turns every passed case into a Playwright flow, so the next pass is seconds, not an hour.
- **Quality and security tooling** in [`plantillas/calidad/`](plantillas/calidad/README.md): sonarjs, jscpd, knip, Semgrep on the diff, local SonarQube, a local-only ZAP baseline and an accessibility pass for major versions.
- **CI without avoidable failures** and **dependency alerts** rules: a local mirror of the CI, a fast rules gate as its first job, day-dependent checks right before the push.

## Scripts

```bash
node claude-plugins/asdd/scripts/asdd-senales-ra.mjs --base origin/main   # design signals in the diff (exit 1 on a new BLOCK)
node claude-plugins/asdd/scripts/asdd-senales-ra.mjs --todo --resumen     # inventory of the whole repository
node claude-plugins/asdd/scripts/asdd-retrabajo.mjs --rango v1.0.0..v1.1.0 --olas O3,O4   # rework of a release
```

All of them accept `--raiz <project>` and `--ayuda`, read `.claude/asdd.config.json`, and never write to the project.

## Rules

| Rule | Inclusion | What it governs |
|---|---|---|
| `quality-gates.md` | always | Gate thresholds |
| `estado-pipeline.md` | always | Status headers, gate guard, reopening |
| `documentos-grandes.md` | always | Index and annexes of large documents |
| `refactorizar-antes-de-ampliar.md` | always | Impact analysis and RA signals |
| `lado-de-lectura.md` | always | Read-side patterns across modules |
| `ci-sin-fallos-evitables.md` | always | Local CI mirror and push discipline |
| `alertas-de-dependencias.md` | always | Dependency alert classification |
| `rama-de-aceptacion.md` | manual | Optional acceptance branch |
| `plantillas/reglas-de-seguridad.md` | template | A project's security rules |

Copy the rules you adopt to the project's `.claude/rules/`.

Tests (Node 18+, no dependencies): `npm test` in this folder.
