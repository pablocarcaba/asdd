---
inclusion: always
---

# Dependency Security Alerts (alertas de dependencias)

How agents and people handle security advisories on the project's dependencies. It develops the usual security rule "urgent dependency updates ship as a hotfix" and is applied together with `ci-sin-fallos-evitables.md`.

## How they arrive

- **Version updates from the dependency bot: monthly.** They are gathered in a single branch, tested locally (`ci-sin-fallos-evitables.md`) and merged with a single pull request.
- **Security alerts and automatic security updates: active, without waiting for the calendar.** The person responsible receives them by email (repository watch settings for security alerts).

## Classifying each alert

When an alert arrives, an agent or the person classifies it by reading the advisory (for GitHub: `gh api repos/{owner}/{repo}/dependabot/alerts`):

1. **Does it affect the project?** Does the project use the vulnerable version, and does the affected code reach something that runs? Look at the scope (`runtime` or `development`) and at which image or service ends up containing the dependency (application image, worker, database, proxy, storage).
2. **Does it reach production, and is it severe?**

| Case | Action |
|---|---|
| **High or critical** severity in a dependency that **reaches production** (runtime scope or a server image) | **Immediate hotfix:** a `fix/security-…` branch from the integration branch with the fixed version (the bot's security pull request if there is one), full local checks, a single pull request, merge with CI green, deploy. Tell the person responsible when starting and when done |
| Medium or low severity, or a development-only dependency (test or build tooling that does not reach the image) | Waits for the monthly update. If the advisory has no fix, record an exception in the project's exceptions file with its reason and an expiry date (90 days at most) |
| The alert does not affect the project (vulnerable code not used) | Dismiss it with the reason ("vulnerable code not actually used" or "tolerable risk") and tell the person |

3. A security pull request the bot opens by itself for a medium, low or development alert **is not merged separately**: it joins the monthly update, so as not to spend a CI run on each one.

## Exceptions

- Every exception has a reason, an owner and an expiry date (90 days at most). An expired exception blocks the CI; one expiring within 30 days is reported to the person to renew or remove it; a new one stays "PENDING confirmation" until the person confirms it.
- A daily watch (scheduled locally or in CI) reports new production advisories and expiring exceptions for the integration and production branches, so that a new advisory is handled **before** launching a CI run, not after.
