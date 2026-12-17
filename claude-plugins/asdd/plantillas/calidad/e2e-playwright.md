# Repeatable E2E flows with Playwright (guide)

Browser acceptance done by `asdd-uat-e2e-agent` step by step works, but every pass spends tokens and time, is not deterministic (the agent interprets the page each time) and cannot be repeated in seconds after a fix. This guide turns the cases that have already passed into repeatable Playwright flows, run **locally only** against the acceptance environment. Adopt it as a decision of the person responsible: it adds a development dependency and a browser download.

## What to cover first

Pick about ten flows from the acceptance plan, chosen by repeated acceptance issues and by risk (money, permissions, mobile). For example:

| # | Flow | Plan cases | Role |
|---|---|---|---|
| 1 | Sign-in and frame: each role sees its menu; an account without roles gets 403; signing out ends the session | access block | every role |
| 2 | Permissions on the customer record: what each role can and cannot edit (also through the API directly) | permissions block | each role |
| 3 | The main money flow end to end, with the total coming from the server and file downloads with `Content-Disposition: attachment` | billing block | finance role |
| 4 | Corrections: a corrective invoice and a cancellation | corrections block | finance role |
| 5 | Mobile field work at 390 px | mobile block | field role |

Each flow is one `*.e2e.ts` file; its steps and expected values come from the plan case it cites.

## How they run

- **Only against the local environment** (`https://localhost`), in the development mode, with the invented test accounts and data (security rule on test data). The test refuses to start if the base URL is not `localhost` or `127.0.0.1`.
- **Fixed starting state:** a database dump taken after the acceptance seed script, restored before each pass; flows that need a simulated clock move it with the same mechanism as the seed script. Every pass is identical and can be repeated after each fix.
- **Sign-in:** a `globalSetup` signs in once per role through the development identity adapter and saves each role's `storageState`; each flow uses the one of its role.
- **Selectors** by role and accessible name (`getByRole`, `getByLabel`), which also check basic accessibility. Never by CSS class.
- **A separate project/target** (for example an `e2e-web` project with an `e2e` target) that is **not** part of the unit test run or the CI at first.
- One browser (Chromium) plus a mobile viewport (390 px) for the mobile flows. Traces and screenshots only for failures, outside the repository.

## Cost

- **Install:** `@playwright/test` as an exact development dependency (it does not enter the image) and its Chromium (~150 MB on the machine, outside the repository). It goes through `alertas-de-dependencias.md` and the dependency audit like any dependency.
- **CI: nothing at first.** Local only, like acceptance. A pass of ten flows takes minutes, against an hour or more for a browser pass by the agent. Moving it to CI later needs the development environment on the runner (more minutes per pull request): a separate decision under `ci-sin-fallos-evitables.md` (minutes budget).
- **Tokens:** the agent stops walking through screens already covered; it only looks at what a test cannot judge (visual issues, new screens).

## Role of `asdd-uat-e2e-agent`

1. **Generates** a flow the first time a case passes in the browser with result OK, and runs it once to confirm it.
2. **Maintains:** when an acceptance fix changes a screen, it updates the flow in the same commit as the fix.
3. **Runs the flows first** and opens the browser only for cases without a flow or for visual checks; a failing flow is reproduced in the browser before opening an issue.
4. Every closed acceptance issue adds or extends the flow that would have caught it; `asdd-retrabajo.mjs` shows whether repeated issues go down.

## What the person decides

1. Whether to install `@playwright/test` and create the E2E project.
2. Whether the list of flows is the right one.
3. Whether the flows stay local or, later, enter CI.
