---
inclusion: always
---

# Refactor Before Extending (refactorizar antes de ampliar)

Every change (new spec, revision, acceptance fix, hotfix) MUST ask whether the current design still holds before adding to it. Systems rarely degrade through one bad task: they degrade because each change adds "one more call" to the design that already exists (per-row composition through contracts, loading whole entities to count them, filtering in memory) without asking whether that design still serves. The typical symptom is a list, detail or report screen that ends up issuing thousands of queries per request, while every task that built it looked reasonable on its own.

Applied by the Spec, Validation, Design, Task Planning, Implementation, QA and Refactor agents, and by people, on every change.

## Actions

- **BLOCK**: the phase does not close and nothing is merged until it is resolved (refactor, or an exception approved by the person responsible for the project, usually the tech lead).
- **WARN**: proceed, but record a finding with its plan (a refactoring task in a specific wave, or annotated debt).

## Design impact analysis (mandatory on every change)

Before deciding *how* a change is built, whoever designs or implements it answers in writing, in their report or in the section of their document:

1. **Where does it fit?** Which module, use case, contract, table and screen it touches, and whether the natural home of the change is an existing one or a new one.
2. **Does the current design support it well?** For the real volume (the full customer base, the migrated history, the largest batch the system processes), does adding it on top of what exists keep the number of queries, the size of functions and the dependencies between modules bounded?
3. **Which exhausted-design signals appear?** (table below). If any appears, propose the refactoring **before** or **together with** the change, not after.
4. **Decision:** *extend* (the design holds), *refactor first* (refactoring task in the same wave, before the functional one) or *extend with annotated debt* (only with a WARN finding and the wave in which it is paid; never for a BLOCK).

If the answer to 2 is "no", continuing with the same design is not a default option: it is an exception the person responsible approves.

## Exhausted-design signals (code smells) and their action

| ID | Signal | Example | Action |
|---|---|---|---|
| RA-01 | **N+1:** a query or contract call inside a loop over rows (orders, invoices, customers, lines) in a read or in a bulk write | `invoicesOfOrder` invoice by invoice; `currentPayer` customer by customer | BLOCK: bulk operation, or a published read view (`lado-de-lectura.md`) |
| RA-02 | **Load to count or filter:** reading whole entities only for a count, a sum, a year or a filter | `orderStatus` loading every line; `GET /periods` loading thousands of readings to list the years | BLOCK: `COUNT`/`SUM`/`WHERE` in SQL, in the owner module or its view |
| RA-03 | **Cross-module read composed row by row in memory** for a screen, list or report | order history, overdue accounts, "customers with debt" | BLOCK: published views (pattern B) or a reports module (pattern D), `lado-de-lectura.md` |
| RA-04 | **Paging, sorting or searching in memory** over lists that grow with history or the customer base | order invoices; overdue list | WARN (BLOCK if the list grows without bound): `LIMIT/OFFSET`, `ORDER BY`, search in SQL |
| RA-05 | **Lock in a read:** `FOR UPDATE` or an advisory lock in a query that does not write | an order lookup that locks the row on every page load | BLOCK: lock-free variant for reads |
| RA-06 | **Work repeated per event or per poll:** a handler or a polled endpoint that recomputes everything on each call | an "invoice generated" handler that re-reads the whole batch each time; `GET /jobs/{id}` recounting everything | BLOCK: incremental count, or count in SQL |
| RA-07 | **Long function or several responsibilities:** more than ~20 lines, more than one level of nested loops with I/O, or a use case mixing reading, deciding and presenting | — | WARN: extract functions or a domain service |
| RA-08 | **Duplicated domain logic:** the same rule (state, debt, display name, time window) rewritten elsewhere instead of reusing the domain function or the view | debt recalculated in memory while a view already computes it | BLOCK: reuse the single source |
| RA-09 | **Conditionals growing per case:** an `if`/`switch` per order type, role, state or screen that grows with every change | — | WARN: declarative table, strategy or polymorphism |
| RA-10 | **Contract or use case growing without cohesion:** operations added to a contract "because it was handy", boolean parameters that change behaviour, or a module that knows another module's internals | — | WARN: split the operation, move the responsibility to the owner module |
| RA-11 | **Cascades and polling in the UI:** serial requests that could run in parallel, polling expensive responses, or hand-made polling (`for(;;)` with `setTimeout`) that is not cancelled when leaving the screen and never stops | a history screen with three levels of requests | WARN: parallel requests, a summary route, polling through the data library (e.g. `refetchInterval` with a stop condition) on a cheap count |
| RA-12 | **Copy and paste** of a component, a query, a test or test data with small changes instead of extracting the common part | the same `insertCustomer` helper defined in dozens of test files | WARN |
| RA-13 | **External I/O inside a transaction or while holding a lock:** PDF, file upload, email, third-party platform or any HTTP while the database transaction or an advisory lock is open | generating and storing a PDF inside the unit of work | WARN where the design decided so explicitly; BLOCK in new code that calls email, a third-party platform or another external service inside a transaction |
| RA-14 | **Optional operation in a contract with an old fallback path** (`op?()` and, if missing, back to the slow path) | `countLines?()` falling back to loading every line | BLOCK: when moving to the bulk operation, in the same wave make it mandatory and delete the old path (a fallback is only valid during a declared transition) |
| RA-15 | **God file or component** (RA-07 is about functions; this one about files) | a 1,300-line form component | WARN: do not extend a file over 800 lines, or a component over 400, without splitting it first |
| RA-16 | **Use case or controller with too many dependencies** (more than 10) | a controller with 20+ injected collaborators | WARN: split by responsibility |
| RA-17 | **Money with floating point:** sums, subtractions or comparisons of amounts with `Number(...)`, `parseFloat` or `toFixed` outside a decimal type, also in the UI | a "batch total" computed in the browser with `Number()` | BLOCK: the server provides the total, or it is computed with a decimal type |
| RA-18 | **Screen–API contract written twice:** the UI redefines response types by hand, so a JSON change is not caught by the type checker | inline response types in `client.get<{…}>` | WARN: shared HTTP types (a DTO library imported by both API and UI) |
| RA-19 | **Technical time outside the clock port**, or mixed criteria (`new Date()` in code and `now()` in SQL) | repositories stamping rows with `new Date()` | WARN: time comes from the clock port (or from the transaction) with a single criterion; it must agree with a simulated clock in acceptance environments |
| RA-20 | **Slow tests by design:** each integration test file starts its own database and applies every migration | most integration files bootstrapping a fresh container | WARN: template database or shared container per project; test data in a common helper |

Also in the design: **every new column used in a `WHERE`, `JOIN` or `ORDER BY` of a frequent query gets its index** in the same migration.

The performance budget (queries per request bounded and independent of the number of rows, p95 times) belongs to the project design (non-functional section). A reasonable default: at most three SQL statements per read route, the same number of statements with 1 and with 30 rows, ≤ 500 ms p95 on the server with the full data volume, and ≤ 100 ms p95 for polled routes.

## Automatic check

The signals that can be seen in the code text are detected by `asdd-senales-ra.mjs` (Node, no dependencies, no network, about a second):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-senales-ra.mjs"              # diff against senalesRa.base (default origin/main)
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-senales-ra.mjs" --base REF   # diff against REF
node "${CLAUDE_PLUGIN_ROOT}/scripts/asdd-senales-ra.mjs" --todo       # whole repository, report only
```

| Signal | What it detects | Where (configurable) | Script action |
|---|---|---|---|
| RA-01 | `await` of a repository, query, contract or injected dependency (or raw SQL / query builder in an adapter) inside `for`, `while`, or a `.map/.forEach/.flatMap/.reduce` with an `async` callback | `aplicacion`, `adaptadores` | BLOCK |
| RA-02 | `(await …).length`, `(await …).filter(` or `.reduce(` over what was just loaded | `servidor`, `adaptadores` | WARN (heuristic) |
| RA-05 | `forUpdate(`, `FOR UPDATE` or an advisory lock in a read function (`get…`, `find…`, `list…`, `read…`, `query…`, `consultar…`, `leer…`…) or in a query file; not when the lock depends on a parameter (`lock ?`) | everything included | BLOCK |
| RA-11 | `for(;;)` or `while(true)` with `setTimeout`/`sleep` | `web` | WARN |
| RA-13 | email, HTTP, `fetch` or another configured external client inside a unit of work or transaction: BLOCK; PDF or file storage: WARN | everything included | BLOCK / WARN |
| RA-14 | optional operation `op?(` in a contract or port; `this.d.x.op?.(`, `=== undefined` or `typeof` as a fallback path | `contratos`, `servidor`, `web` | BLOCK |
| RA-15 | file over 800 lines (`.tsx`/`.jsx`: 400) that the diff makes grow | everything included | WARN |
| RA-16 | `interface Dependencies…`/`Dependencias…`/`Deps…` with more than 10 fields that the diff touches | everything included | WARN |
| RA-17 | `Number(`, `parseFloat(` or `toFixed(n)` on a line with an amount, price, balance or debt (not counts, not decimal types) | everything included | BLOCK |
| RA-19 | `new Date()`, `now()` or `CURRENT_TIMESTAMP` | `repositoriosBd` | WARN |

- **Only what is new:** with a diff, only added lines count. The script exits 1 only if the change **introduces** a BLOCK signal; pre-existing code never fails it. `--todo` and a list of files only report.
- **Suppression:** `// ra-permitido: RA-NN <reason>` (in JSX, `{/* ra-permitido: RA-NN <reason> */}`) on the line or the line above. Only with the approval of the person responsible ("Exceptions"); the script lists every suppression with its reason.
- **Where it runs:** when closing each implementation batch (Implementation Agent), in the QA review (which copies its table into the report) and, recommended, as a fast rule in the first CI job and in the local pre-push mirror (`ci-sin-fallos-evitables.md`). The other signals (RA-03, 04, 06 to 10, 12, 18 and 20) cannot be seen this way and stay with the review.
- **Heuristic:** text patterns, not a compiler. A false positive is suppressed with its reason; a false negative does not exempt anyone from the review.
- **Configuration** (`.claude/asdd.config.json`, key `senalesRa`, every field optional): `base`, `incluir`, `excluir` (added to tests, generated code, `dist`, `node_modules`; put here any source that must never be read), the category globs `aplicacion`, `adaptadores`, `repositoriosBd`, `contratos`, `web`, `servidor`, the limits `limiteFichero`, `limiteComponente`, `limiteDependencias`, and the vocabularies `palabrasDeDinero` and `serviciosExternos`.

## What each agent does

| Agent | Obligation |
|---|---|
| Spec | When a new or changed requirement adds a list, a count, a filter, a report or a poll, note for Design the expected volume and whether it crosses data from several modules. It does not design the solution |
| Validation | Check those notes exist when the change calls for them (NFR finding if the volumes of a new list or report are missing) |
| Design | Write the **design impact analysis** (the 4 points) in the design revision and in the findings table for Task Planning; if RA signals appear, propose the refactoring as a decision (an ADR if it changes a pattern). Check the existing routes the change extends, not only the new one |
| Task Planning | If Design asks to refactor, the refactoring task goes **before** the functional one in the same wave, with a "same result" criterion (existing tests unchanged) and a bounded-query test where RA-01/02/06 apply |
| Implementation | Before writing, read the code it will extend and apply the RA table. A BLOCK signal the plan does not cover is **stopped and reported**, never extended silently; a WARN is fixed if local to the change or reported |
| QA | In the diff review, look for RA signals in new code and in the code the diff extends; an RA BLOCK without an approved exception = gate `bloqueada` |
| Refactor | Include RA signals in its detection, BLOCK first, and propose the fix under "same result, fewer queries" |

## Refactoring without breaking anything

1. **Same result:** existing tests pass without changing their assertions; if a test must change, the report justifies it.
2. **A new test pins the improvement:** the same number of queries with 3 and with 300 rows (RA-01/02/06), or a comparison of the old and new responses on the same data.
3. **Contracts:** the screen–API contract (routes, parameters, JSON) does not change except through an optional parameter the person responsible knows about; contracts between modules only widen.
4. **Writes with external effects** (files sent to third parties, emails, integrations): also a byte-by-byte comparison or a golden master.

## Exceptions

Extending a design that shows a BLOCK signal only with the explicit approval of the person responsible, recorded in the agent's report and in `docs/agent-failure-log.md` with the wave in which the debt is paid.

Related: `quality-gates.md`, `lado-de-lectura.md`, `ci-sin-fallos-evitables.md`, the project security rules.
