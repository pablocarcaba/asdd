# Security Rules (reglas de seguridad) — TEMPLATE

> **Template.** Copy it to `.claude/rules/security-rules.md`, replace every `<…>` placeholder, delete the rules that do not apply and add your own. The Security Agent reads `.claude/rules/security-rules.md`; until it exists, it applies its generic checklist only.
>
> Rules are derived from the spec and the design, never invented here: every rule cites its source (NFR, REQ, design section, ADR). If a rule and the spec disagree, the spec wins and a finding is opened; the rule is not edited to hide the discrepancy.

Status: `<DRAFT | APPROVED by <role> on <date>>`

| Date | Approved by | Change |
|---|---|---|
| `<date>` | `<role of the person responsible>` | First version |

Mandatory security rules of the project. Every agent and person applies them in every pipeline phase (design, plan, implementation, QA, security, deployment). Any change to these rules is approved in writing by the person responsible and recorded in the table above. An **exception** to a rule is written inside the rule itself, with its environment, its date, who approved it, why, and what compensates for it.

Sources: `<spec folder>/requirements.md` (`<version>`), `<design.md>` (`<version>`), `<capability.md>` (security NFRs).

## Actions

- **BLOCK**: breaking the rule prevents merging the pull request, closing the task or passing the security gate (Security Agent decision BLOCKED).
- **WARN**: work can continue, but the breach is recorded as a finding with its correction plan.

## Reference security NFRs

| NFR | Content (summary) | Rules that apply it |
|---|---|---|
| `<NFR-S1>` | Personal data (`<list: national id, bank account, phone, email, address, location…>`) is protected by `<regulation>`; financial data is confidential | SEC-DP-* |
| `<NFR-S2>` | No operation that reads or changes personal data without authentication; server-side authorization by role | SEC-AU-*, SEC-AZ-* |
| `<NFR-S3>` | No document with personal data shareable through a public anonymous link | SEC-FI-* |
| `<NFR-S4>` | 0 secrets in source code; credentials in the secret store; rotation | SEC-SE-* |
| `<NFR-S5>` | TLS 1.2 or higher on every integration and on the web interface | SEC-TLS-* |

## 1. Personal data and technical logs

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-DP-01 | No personal data (`<fields>`) is written to technical logs (logs, traces, error messages, metrics). Log identifiers, not values | `<NFR>` | BLOCK |
| SEC-DP-02 | Every technical log goes through a filter that masks the patterns of `<national id, bank account, email, phone>`. The filter is a safety net, not a permission: fields it cannot detect (addresses, coordinates) are never passed to the log | `<design §>` | BLOCK |
| SEC-DP-03 | Personal data lives in its own columns, never inside free JSON, so it can be excluded from logs and exports | `<design §>` | BLOCK |
| SEC-DP-04 | Bank accounts are masked (last 4 digits) in lists; full only in the edit form and in the files that require it | `<design §>` | WARN |
| SEC-DP-05 | Only what the spec lists is sent to third parties (`<integration>`: `<fields>`) | `<REQ>` | BLOCK |
| SEC-DP-06 | Test data is invented (no real names, ids, accounts, emails or phones); well-known public example values are allowed. Real-data fixtures never enter the repository or CI | `<NFR>` | BLOCK |

## 2. Authentication

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-AU-01 | Sign-in with `<identity provider>` (`<flow, e.g. authorization code with PKCE>`), verified email required; the account must exist and be active (otherwise 403) | `<design §>` | BLOCK |
| SEC-AU-02 | Every operation without a valid session answers 401. The only routes without a session are sign-in and a health check that returns no data | `<REQ>` | BLOCK |
| SEC-AU-03 | Server-side session; the cookie (`__Host-` prefix, HttpOnly, Secure, SameSite) carries only a random id. Idle timeout `<h>` and absolute timeout `<h>` | `<design §>` | BLOCK |
| SEC-AU-04 | State-changing operations require an anti-CSRF token bound to the session | `<design §>` | BLOCK |
| SEC-AU-05 | Any test identity adapter only activates in the development environment; with any other value the application refuses to start, and a composition-root test covers it | `<design §>` | BLOCK |

## 3. Server-side authorization

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-AZ-01 | Every operation declares its row of the permission matrix and its mode (read or write), and is authorized on the server on every request (guard in the controller and check in the use case). A direct API call is rejected exactly as from the UI | `<REQ>` | BLOCK |
| SEC-AZ-02 | The permission matrix is a declarative table; no use case has permissions outside it | `<REQ>` | BLOCK |
| SEC-AZ-03 | Roles are read from the database on every operation, never from the session: granting or removing a role takes effect on the next operation | `<REQ>` | BLOCK |
| SEC-AZ-04 | An account without roles cannot invoke any operation or see any data; a rejected operation changes no data | `<REQ>` | BLOCK |
| SEC-AZ-05 | Responses are trimmed per role on the server, not in the UI | `<design §>` | BLOCK |

## 4. Secrets

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-SE-01 | 0 secrets in source code, versioned configuration, images and logs | `<NFR>` | BLOCK |
| SEC-SE-02 | Infrastructure secrets are only versioned encrypted (`<tool, e.g. sops + age>`) in `<folder>`; who can decrypt is listed; CI has no decryption key | `<ADR>` | BLOCK |
| SEC-SE-03 | On the server, secrets are files readable only by the application user, mounted read-only; not environment variables or image layers | `<design §>` | BLOCK |
| SEC-SE-04 | Every pull request passes a secret scanner over every commit of the branch; a finding blocks the merge | `<ADR>` | BLOCK |
| SEC-SE-05 | CI secrets are separated by use and environment; pull request workflows use none | `<ADR>` | BLOCK |
| SEC-SE-06 | Credentials and session keys rotate at least `<yearly>`; migration-only credentials are revoked when the migration is verified | `<design §>` | WARN |

## 5. Files without public links

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-FI-01 | No document with personal data has its own web address, stable or temporary; there is no operation to share or publish a file | `<NFR>` | BLOCK |
| SEC-FI-02 | Every download goes through the API: authorizes, reads, decrypts, checks integrity and sends with `Content-Disposition: attachment`, `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff` | `<design §>` | BLOCK |
| SEC-FI-03 | Signed URLs are forbidden; a dependency rule in CI checks the signing library is absent | `<ADR>` | BLOCK |
| SEC-FI-04 | Object storage: private bucket in `<region>`, no public ACLs, anonymous access denied by policy; per-environment credential limited to its bucket | `<ADR>` | BLOCK |
| SEC-FI-05 | Each deployment's smoke test checks that downloading a test document without a session answers 401 | `<design §>` | BLOCK |

## 6. Encryption in transit

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-TLS-01 | Every communication with a browser or an external service uses TLS 1.2 or higher | `<NFR>` | BLOCK |
| SEC-TLS-02 | Entry proxy accepts only TLS 1.2/1.3; port 80 only redirects to HTTPS | `<design §>` | BLOCK |
| SEC-TLS-03 | Outgoing clients pin a minimum TLS version; mail with mandatory STARTTLS or implicit TLS; managed databases with full certificate verification | `<design §>` | BLOCK |
| SEC-TLS-04 | Outside development, the application refuses to start if an external endpoint is not `https` | `<design §>` | BLOCK |

## 7. Headers, inputs and exports

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-HD-01 | The application (not only the proxy) sets the security headers: a restrictive `Content-Security-Policy` (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`…), `Permissions-Policy`, `Referrer-Policy`, `X-Content-Type-Options: nosniff` and HSTS; an API test checks them | `<design §>` | BLOCK |
| SEC-HD-02 | Never `'unsafe-inline'`; injected styles use a per-response nonce | `<design §>` | BLOCK |
| SEC-HD-03 | Shape validation in controllers (schemas) and rule validation in the domain; uploaded files checked by content, not extension, with size limits in the application and in the proxy | `<design §>` | BLOCK |
| SEC-HD-04 | Exported spreadsheets neutralize values starting with `=`, `+`, `-` or `@` | `<design §>` | BLOCK |

## 8. Servers and containers

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-SV-01 | The whole server is described as code (`<tool>`); no manual changes on the server | `<ADR>` | BLOCK |
| SEC-SV-02 | SSH by key only, no direct root, personal users and a limited deployment user; SSH restricted and protected against brute force | `<ADR>` | BLOCK |
| SEC-SV-03 | Firewall deny-by-default; the public only reaches 80 and 443; the database is not published | `<ADR>` | BLOCK |
| SEC-SV-04 | Containers without root, `no-new-privileges`, read-only filesystem where possible, memory limits; base images pinned by digest | `<ADR>` | BLOCK |
| SEC-SV-05 | Automatic OS security updates; image and library updates through the dependency bot; urgent ones as hotfix (`alertas-de-dependencias.md`) | `<ADR>` | WARN |
| SEC-SV-06 | Encrypted backups in two locations (the second with another provider), with a periodic restore test | `<ADR>` | BLOCK |

## 9. Repository, CI and deployment

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-CI-01 | Nobody pushes directly to the integration or production branch; everything enters through a pull request; the versioned pre-push hook is enabled and never skipped with `--no-verify` | `<ADR>` | BLOCK |
| SEC-CI-02 | No pull request is merged with any check red or unfinished (secret scanner, dependency and image audit with high or critical vulnerabilities, lint, types, tests, module boundaries) | `<ADR>` | BLOCK |
| SEC-CI-03 | Production deployment is launched by hand, only from the production branch, by a listed person, with the pull request checks green; those checks run in the first job, before any step that uses a production secret | `<ADR>` | BLOCK |
| SEC-CI-04 | Production deploys the same image digest tested in the previous environment, never a rebuilt image | `<ADR>` | BLOCK |
| SEC-CI-05 | The CI token is read-only by default; each job declares only the permissions it needs | `<ADR>` | BLOCK |

## 10. Sources that are never read

| ID | Rule | Source | Action |
|---|---|---|---|
| SEC-LG-01 | No agent or tool reads `<paths with real secrets or personal data, e.g. a legacy export>`. They are not copied into other files, prompts, logs or CI. Add the same paths to `senalesRa.excluir` and to the SAST ignore file | `<NFR>` | BLOCK |

## Review

When the person responsible approves these rules, the design's security section is reviewed against them. Any later change is approved in writing in the table at the top.
