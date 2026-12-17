---
inclusion: manual
---

# Acceptance Branch (rama de aceptación) — optional

Optional pattern for the user acceptance testing (UAT) phase of a release, when every pull request to the integration branch runs a long CI and every merge rebuilds and deploys an environment. During acceptance, fixes are small, frequent and only tested in a local acceptance environment: running the full CI for each one spends minutes for nothing. A project adopts this rule by copying it into `.claude/rules/` and naming the branch and environment.

## The `uat` branch: nothing enters the integration or production branch until acceptance is approved

- Acceptance fixes accumulate in a branch named **`uat`** (or the project's name for it), created from the integration branch.
- Each fix is made in its own branch (`fix/uat-NNN-…` or `feat/uat-…`) and **merged into `uat` locally, without a pull request**.
- **No pull requests** are opened to the integration or production branch, nothing is merged into them, and no deployment workflow is launched by hand. Opening a pull request also spends minutes (CI runs on open and on every push).
- The `uat` and `fix/uat-…` branches may be pushed without a pull request as a backup, provided pushing to them does not trigger any workflow.
- Acceptance findings stay as issues with a `uat` label and a type label (`defecto`, `ajuste`, `duda`). An issue is closed when its fix is in `uat` and the person responsible has checked it.
- When the person responsible approves the whole acceptance, **one single pull request from `uat` to the integration branch** is opened and merged with CI green, followed by the usual promotion to production.

## Deploying to the local acceptance environment

- Deploy to the local acceptance environment **from the `uat` branch**, without CI.
- Before deploying, run locally the tests affected by the change (lint, types, unit and integration tests of what was touched), not the full battery.
- Deploying does not touch data or the simulated clock unless the person asks for it.
- Tell the person which `uat` commit is deployed and which fixes it carries.

## What does not change

- **Branch protection stays:** nobody pushes directly to the integration or production branch, and nothing enters them without CI green. CI runs once, in the final pull request from `uat`; if it finds failures, they are fixed in `uat` (`ci-sin-fallos-evitables.md`).
- **Migrations:** if a fix brings a migration that must change after it was deployed to acceptance, tell the person before touching the database (changing it means touching data).
- Deployments to shared environments and to production follow the project's normal flow, now with only the final pull request.
