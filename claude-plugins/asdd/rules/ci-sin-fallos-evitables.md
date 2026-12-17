---
inclusion: always
---

# CI Without Avoidable Failures (CI sin fallos evitables)

Applied by every agent and person before any action that spends CI minutes: pushing to a branch with an open pull request, opening a pull request, or merging one. Long pipelines make every avoidable failure expensive: an hour of waiting, minutes from a budget that often has a hard monthly cap, and the trust of the person who reviews. Experience shows that almost every CI failure was visible locally: tests still asserting the old behaviour, lint and types, infrastructure lint, a dependency advisory published an hour before the push, a lockfile written by another package-manager version, and runs cancelled by a second push.

Projects copy this rule into `.claude/rules/` and fill in the checklist with their own commands (the "Local mirror" section).

## Actions

- **BLOCK**: nothing is pushed, no pull request is opened and nothing is merged until it holds.
- **WARN**: proceed, but tell the person responsible before the push and record it.

## Principles

| ID | Principle | Action |
|---|---|---|
| CI-01 | **Mirror locally what CI runs**, on the exact commit that will be pushed: same jobs, same filters (which jobs a change triggers), same tool versions (pinned container images by digest, the runtime version of the lockfile), same parallelism and memory as the runner. One script runs it all (`tools/scripts/check-before-ci.sh` or equivalent) and ends with a PASS/WARN/FAIL table with the duration of each job against its CI timeout | BLOCK |
| CI-02 | **Test the merge, not the head.** A pull request CI tests the head merged with the base: fetch the base and test that merge; stop early on conflicts | BLOCK |
| CI-03 | **Clean tree and lockfile dependencies.** Run in a temporary worktree of the commit with a clean install from the lockfile (in a container with the CI image), never in the working copy: untracked or ignored files a test depends on, and case-only path differences hidden by the local filesystem, show up | BLOCK |
| CI-04 | **Behaviour changes update every test that asserts the old behaviour**, across the whole repository, in the same change (error codes, messages, states, new fields) | BLOCK |
| CI-05 | **What depends on the day goes last, right before the push:** dependency audit, advisory exceptions and their expiry, lockfile format, secret scan of every commit of the branch, image digests resolvable, image vulnerability scan, SAST rules downloaded daily. If more than ~15 minutes pass before the push, run that block again | BLOCK |
| CI-06 | **One push per batch.** Gather every commit locally and push once, when everything is green. Never push while that branch's CI is running (concurrency cancels it); if a fix appears, wait for the result and push it together with whatever CI finds | BLOCK |
| CI-07 | **Version bump in the same push as the code.** Every branch that goes to the integration branch carries a version strictly greater than production's, and the lockfile says the same, in the same push: a separate pull request only to bump the version repeats the whole CI | BLOCK |
| CI-08 | **A fast rules gate as the first CI job.** The first job runs the fast, static rules (versions consistent across runtime files, version bump, migrations only expand, scripts executable and linted, workflow lint, secrets encrypted, advisory exceptions not expired, `asdd-estado.mjs --comprobar`, `asdd-senales-ra.mjs`) in 1–3 minutes, with a read-only token and no secrets; **every other job depends on it**, so a broken rule stops everything before spending the rest | BLOCK |
| CI-09 | **Derived files up to date:** generated database types, status headers (`asdd-estado.mjs --comprobar`), document references, the lockfile | BLOCK |
| CI-10 | **Migrations already in production are never edited**; new ones only expand (no drop, rename, new `NOT NULL` without default or new `CHECK`) unless a commented, approved contraction | BLOCK |
| CI-11 | **Flaky tests:** a failing test file is re-run alone up to 3 times; if it passes, it is FLAKY and still counts as a failure until it is fixed or the person responsible accepts it in writing; it is logged in `docs/agent-failure-log.md`, never ignored silently | BLOCK |
| CI-12 | **Clocks:** tests do not depend on the real date. Before a release and around midnight, month ends and daylight-saving changes, run the unit tests with a faked clock (tomorrow at 00:00:30 UTC, the 1st of next month, the next DST change) | BLOCK in those cases; WARN otherwise |
| CI-13 | **Minutes budget.** Before the push, check this month's spending against the cap and the estimated minutes of this run; if it does not fit, do not push without the person's approval. Tell the person which workflows will run and the estimated minutes before every push and merge | BLOCK if it does not fit |
| CI-14 | **Timeouts with margin:** a job that takes more than 70 % of its `timeout-minutes` is proposed for a higher limit. Never change a workflow while a CI is running (it restarts every job) | WARN |
| CI-15 | **Post-merge workflows are checked before merging:** image build and scan, deployment pre-checks (secret key names without decrypting, inventories), infrastructure idempotence runs. Workflows that have never run are simulated locally step by step first | BLOCK |
| CI-16 | **If CI fails anyway:** in the same session, tell the person the cause, whether it was visible locally and why it was not seen; add the missing check to the local script and to this rule (with its test), log it in `docs/agent-failure-log.md`, and report the minutes spent | BLOCK |
| CI-17 | **Pre-push hook.** A versioned hook runs the fast block and the day-dependent block on every push to a branch other than the protected ones. It can only be skipped with an explicit, logged reason variable (never `--no-verify`), and skipping it on a branch with a pull request is reported | BLOCK |

## Local mirror (fill in for the project)

| Block | Checks | Project command |
|---|---|---|
| Preparation | fetch base, temporary worktree of the merge, clean install from lockfile in the CI image, pull pinned images with retries, CI runs in progress, monthly minutes | |
| Static, fast | lint, types, version consistency, version bump, migrations, scripts (shellcheck, executable bit, no CRLF), workflows (actionlint, actions pinned by SHA that exist), derived files, `asdd-estado.mjs --comprobar`, `asdd-senales-ra.mjs` | |
| Slow and stable | unit tests of every project, integration tests (all projects, not only affected ones, when the change alters behaviour), infrastructure lint and syntax with the CI versions, shell tests, quality reports (duplication, dead code) | |
| Deployment checks | encrypted secrets, secret key names without decrypting, inventories, what post-merge workflows will check | |
| Day-dependent, last | production dependency audit, full audit with exceptions, lockfile format, secret scan of the branch commits, digests resolvable, image build with `--pull` and vulnerability scan, SAST on the diff | |

## Reducing what runs

- Small infrastructure changes go in a pull request that touches only infrastructure, so path filters run only the relevant jobs.
- Documentation-only changes are grouped with other changes when possible.
- A pull request to the production branch can reuse the green result of the identical tree already tested on the integration branch (same merged tree, same base, a successful run of every required job, recorded as an artifact). If anything cannot be proven, everything runs. The fast rules gate, release-specific checks and the day-dependent block are never reused.
- A run that is known to fail for an unrelated, known cause is cancelled as soon as it starts, telling the person.

## What to tell the person before a push

1. The commit, the branch and which workflows it triggers.
2. The version it carries (CI-07).
3. The estimated minutes and this month's spending (CI-13).
4. The summary of the local mirror: all green, or each WARN with its reason (expiring exceptions, accepted flaky tests, growing images, other pull requests to the same base).
5. Any check that was skipped, and why.

Related: `alertas-de-dependencias.md`, `rama-de-aceptacion.md`, `quality-gates.md`, the project security rules (secret scanning, branch protection).
