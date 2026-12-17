---
inclusion: always
---

# Pipeline Status Headers (estado del pipeline)

Every spec and every task carries a YAML status header from the first draft. The framework reads these headers to build `.claude/state/estado-asdd.json`, which feeds the Claude Code side panel and the read-only dashboard. Keys and values are in Spanish and MUST be written exactly as below.

## Spec header — `.claude/specs/[spec-name]/requirements.md`

The header is the first thing in the file, between `---` lines:

```yaml
---
id: SPEC-001                 # stable, unique across the project; never reused
titulo: Alta de clientes     # short human title
estado: borrador             # borrador | validada | aprobada | en_curso | implementada
nivel: M                     # S | M | L  (size / risk of the spec)
version: 1                   # integer, +1 every time requirements.md content changes
puertas:                     # gate results
  validacion: pendiente      # pendiente | pasada | avisos | bloqueada | no_aplica
  qa: pendiente
  seguridad: pendiente
  accesibilidad: pendiente
---
```

## Task status — `.claude/specs/[spec-name]/tasks.md`

Tasks stay as Execution Waves in the body of `tasks.md`. Their status is read in one of two modes, chosen by the size of the plan. The limit is `maxTareasCabecera` in `.claude/asdd.config.json` (default **50** tasks).

### Header mode (`tareas:` list) — plans up to `maxTareasCabecera` tasks

The header lists every task with the same status vocabulary:

```yaml
---
spec: SPEC-001
version: 1
tareas:
  - id: TASK-001             # matches the task id used in the body
    titulo: Crear entidad Cliente
    estado: validada         # borrador | validada | aprobada | en_curso | implementada
    nivel: S                 # optional: S | M | L
    ola: 1                   # optional: Execution Wave number
  - id: TASK-002
    titulo: Endpoint de alta
    estado: validada
    nivel: M
    ola: 2
---
```

The checkboxes of the body (`[x]`, `[ ]`, `[!]`) are still kept. When both exist, the generator compares them and reports every task whose checkbox and header disagree, and every body task missing from the header.

### Body mode (`tareas: cuerpo`) — larger plans

The header says `tareas: cuerpo` (or `tasks.md` has no header) and the status comes from the body. Each task line MUST follow this form:

```markdown
#### Oleada O40                       # or "### Wave 3: …": sets the wave of the tasks below
- [x] TASK-001 · Crear entidad Cliente
  - **Oleada:** O40 · **Tamaño:** M · **Type:** model
```

| Checkbox | Status |
|---|---|
| `[x]` | `implementada` |
| `[!]` | `en_curso`, counted as failed |
| `[ ]` | pending (no status) |

`**Oleada:**` (or `**Wave:**`) overrides the heading's wave, and `**Tamaño:**` (or `**Size:**`) gives the task `nivel` (S/M/L). Only `TASK-NNN` lines count; lines inside code blocks are ignored. The panel shows progress per wave. Body mode cannot tell `borrador`, `validada` or `aprobada` apart for pending tasks, and has no gates per task.

## Documents split into small files

When `requirements.md` or `tasks.md` is not at the root of the spec folder, the generator reads the split version:

- **Spec header:** `requirements/requirements.md` (the index). The YAML header goes at the very top of the index, before the title.
- **Tasks:** `tasks/tasks.md` (the index). The status header, if any, is the index's. The body is the index plus every `.md` linked from its file table (`| n | [name](file.md) | …`), read in the table order. That order rebuilds the original `tasks.md`, so a wave heading in one file still applies to the tasks of the next one. Links outside the spec folder (also through symbolic links) and links that are not `.md` are ignored; a linked file that does not exist is reported as a warning.

The index body is read once, at its first row, even when the table lists it several times ("parte 1, 2…"); put task lines in the linked files, or give each task its `**Oleada:**`.

Add every new file (a new wave, for example) to the index table. Until it is added, the generator still counts the tasks of any `.md` under the `tasks/` folder that the table does not list, each file on its own (its wave comes from its headings, its `**Oleada:**` fields or its file name, `O45-paquetes.md` → `O45`), and reports a warning naming the file. The generator never edits the index.

## Who may write what

| Transition | Who | When |
|---|---|---|
| (new) → `borrador` | Spec Agent | Creates `requirements.md`; `version: 1`, all gates `pendiente` |
| any → `borrador` | Spec Agent | Rewrites requirements: `version` +1, `puertas.validacion` back to `pendiente`. A rewrite after approval removes the approval |
| `borrador` → `validada` | Validation Agent | Report PASSED or PASSED_WITH_WARNINGS: `puertas.validacion` = `pasada` or `avisos` |
| stays `borrador` | Validation Agent | Report BLOCKED or PARTIAL: `puertas.validacion` = `bloqueada` |
| `validada` → `aprobada` | **The person only** | Human approval, committed in git. **No agent may ever write `aprobada`** |
| task `borrador`/`validada` | Task Planning Agent | Header mode: writes the `tareas` list, `validada` if the Task Planning gate passes, otherwise `borrador`. Body mode: writes `tareas: cuerpo` and the task lines |
| `aprobada` → `en_curso` | Implementation Agent | First task starts (task and spec) |
| `en_curso` → `implementada` | Implementation Agent | Task done; the spec when every task is `implementada`. In body mode the checkbox is the task status |
| `puertas.qa` | QA Agent | `pasada`, `avisos` (only WARN items) or `bloqueada` (any BLOCK item) |
| `puertas.seguridad` | Security Agent | `pasada` (PASSED), `avisos` (PASSED_WITH_WARNINGS) or `bloqueada` (BLOCKED) |
| `puertas.accesibilidad` | The person, or QA when the spec has UI criteria | `no_aplica` when the spec has no user interface |

## Rules for agents

1. **Header only.** Agents that must not modify `requirements.md` or `tasks.md` (Validation, Implementation, QA, Security) MAY edit only the status header of those files, never their body.
2. **Minimal edit.** Change only the keys your phase owns; keep every other key and value as found.
3. **Never `aprobada`.** If a step requires an approved spec and the status is not `aprobada` or later, report it to the person instead of changing it.
4. **Valid values only.** Use exactly the values listed above. The generator reports anything else as a warning, and the spec shows up as "sin estado" in the panel.
5. **No secrets or absolute paths** in headers.

## Gate guard (guardián de las puertas)

A synchronous `PreToolUse` hook (`asdd-hook.mjs puerta`, matcher `Write|Edit|MultiEdit|Bash`; logic in `scripts/lib/puertas.mjs`) checks every write to a status header **before** it happens and **denies** it when:

| Header change | Evidence it requires |
|---|---|
| `estado: aprobada` (spec) or a task newly set to `aprobada`, with any tool (also `sed -i`, `perl -i`, `tee`, `python -c` or `node -e` from Bash) | None: always denied (rule 3). The person approves from their own terminal (`! sed … && git commit`): commands typed with `!` do not go through hooks |
| `puertas.validacion` → `pasada` or `avisos`, or keeping it so while `version` changes | A revision (`## …` section) of `spec-validation-report.md` that cites that version and the decision (`PASSED` or `PASSED_WITH_WARNINGS`) |
| `puertas.qa` → `pasada` or `avisos` | A `qa*.md` or `spec-coverage*.md` in the spec folder that cites the version and the decision |
| `puertas.seguridad` → `pasada` or `avisos` | A `security-gate*.md` in the spec folder that cites the version and the decision |

The version is recognised as `v1.4.2` / `1.4.2` or, for an integer, as `versión 7`, `version: 7` or `v0.1.7`. That is why every gate report writes **the spec version and its decision** in the same revision, and is written **before** the header. `bloqueada`, `pendiente` and `no_aplica` need no evidence.

The guard is fail-safe: if it cannot read or parse something, it allows the call and warns on standard error. It never blocks the person, only agents. Turn it off with `"guardianDePuertas": false` in `.claude/asdd.config.json`.

## Reopening a spec (reapertura: which gates go back)

When the Spec Agent changes `requirements.md` (`version` +1):

| Gate | What happens | Who |
|---|---|---|
| `validacion` | **Always** back to `pendiente` | Spec Agent, in the same write (the guard denies otherwise) |
| `qa` | Stays, but **expires** if the changed REQs have criteria the gate covered, or if that cannot be told | QA Agent: repeats the gate on the delta, or notes in its report, citing the new version, that the changed REQs do not affect it |
| `seguridad` | Same as `qa`, if the changed REQs touch personal data, authorization, files, secrets or integrations (the project security rules), or if that cannot be told | Security Agent |
| `accesibilidad` | Same as `qa`, if the changed REQs touch the user interface | The person or QA |

`asdd-estado.mjs --comprobar` shows as a **warning** (`advertencia`; it does not fail and exits 0) every `validacion`, `qa` or `seguridad` gate in `pasada` or `avisos` without a report that cites the current version: the list of gates to repeat or confirm. The warnings are also written to `estado-asdd.json` (`advertencias`).

## Regenerating the status

The framework hooks regenerate `estado-asdd.json` automatically when a file under the specs folder is written. To regenerate or check it by hand:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-estado.mjs"             # writes .claude/state/estado-asdd.json
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-estado.mjs" --html      # also the read-only dashboard
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-estado.mjs" --comprobar # CI: exit 1 if any header is invalid; reopening warnings do not fail
```

Paths are configurable in `.claude/asdd.config.json` (`specs`, `estado`, `agentes`, `html`) and are always relative to the project root; `maxTareasCabecera` sets the header-mode limit and `guardianDePuertas` turns the gate guard on or off.
