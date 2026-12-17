# Quality and security tooling templates (plantillas de calidad)

Optional templates the QA, Refactor and Security agents use when a project adopts them. Nothing here runs by itself: copy what you need into the project, pin every image and package version, and commit it. Every script finds the repository root from its own location (`git -C "$(dirname "${BASH_SOURCE[0]}")"`), not from the current directory, so it works from any folder and from worktrees.

| Template | Copy to | What it checks | Stops the CI? |
|---|---|---|---|
| `eslint-sonarjs.mjs` | `tools/eslint/sonarjs.mjs`, imported by `eslint.config.mjs` | Bugs, confusing code, cognitive complexity (sonarjs recommended rules) | Yes for rules without findings when adopted (`error`); rules that already had findings only warn until they reach 0 |
| `jscpd.json` | `.jscpd.json` | Duplicated code | No, report only |
| `knip.json` | `knip.json` | Unused files, exports and dependencies | No, report only |
| `analisis-semgrep.sh` + `.semgrepignore` | `tools/scripts/`, `.semgrepignore` | SAST (TypeScript, Node, React, OWASP Top 10) | Yes, only **new** findings of severity ERROR against the base |
| `analisis-sonarqube.sh` + `sonarqube/` | `tools/scripts/`, `infra/calidad/sonarqube/compose.yml`, `sonar-project.properties` | Everything above together, with history and technical debt | No: one person's machine only, bound to 127.0.0.1 |
| `pentest-zap-local.sh` | `tools/scripts/` | Passive penetration test (ZAP baseline) of the local acceptance environment | No: local only, before each release; refuses any host other than localhost/127.0.0.1 |
| `accesibilidad-version-mayor.sh` + `a11y.eslint.mjs` | `tools/scripts/`, `tools/accesibilidad/` | Static accessibility (jsx-a11y); the browser pass (axe, Lighthouse) is done by `asdd-uat-e2e-agent` | No: major versions only by default |
| `e2e-playwright.md` | `docs/` | Guide for repeatable E2E flows | — |

Local reports go to `tmp/calidad/` (add it to `.gitignore`).

## Semgrep

- Without options, `analisis-semgrep.sh` writes the full report (all severities) to `tmp/calidad/semgrep.json`; with `--base origin/main` (or your integration branch) it does what the CI gate does.
- Rules are downloaded from the public registry on every run and change almost daily: the gate only looks at new findings, and locally it runs in the day-dependent block, right before the push.
- A false positive is justified on the line: `// nosemgrep: <rule id> -- <reason>`, and reported.
- `IMAGEN_SEMGREP` must be pinned by digest, the same image as CI.

## SonarQube (one person's machine only)

First time:

1. Pin the image in `infra/calidad/sonarqube/compose.yml`, then `docker compose -f infra/calidad/sonarqube/compose.yml up -d` and open <http://127.0.0.1:9000> (1–2 minutes).
2. Sign in with `admin` / `admin`; SonarQube forces a password change. Keep it in your password manager.
3. *My Account → Security → Generate Tokens*: a global analysis token (or a project token after the first analysis), with an expiry.
4. Store the token outside the repository, readable only by you:

   ```bash
   mkdir -p ~/.config/asdd
   (umask 077; pbpaste > ~/.config/asdd/sonarqube-token)   # or paste it with an editor
   chmod 600 ~/.config/asdd/sonarqube-token
   ```

Each analysis: `IMAGEN_ESCANER=<sonar-scanner-cli pinned by digest> tools/scripts/analisis-sonarqube.sh` (analyses `HEAD`; `--commit REF` for another). For coverage, run the tests with an lcov reporter first. `--parar` stops SonarQube (analyses are kept in their volumes); `--solo-comprobar` validates the Compose file and the token without starting anything.

## ZAP baseline (local acceptance environment only)

- `pentest-zap-local.sh`: a 2-minute crawl of `https://localhost` and a passive scan (no attacks). Any target other than `localhost` or `127.0.0.1` is refused.
- Authenticated (optional): sign in with a **test** account, copy the session cookie from the browser and run `ZAP_COOKIE='<name>=<value>' tools/scripts/pentest-zap-local.sh --autenticado`. Never with a real account or real data.
- Some alerts are expected locally and are not fixed (for example HSTS removed by the development proxy, or an anti-CSRF cookie readable by the UI on purpose): the Security Agent classifies them as such.

## Accessibility (major versions by default)

1. `accesibilidad-version-mayor.sh`: jsx-a11y in a temporary folder over `A11Y_ARCHIVOS` (exits 1 on errors; `--solo-informe` to see the state before the release).
2. Browser pass by `asdd-uat-e2e-agent` with `accesibilidad: si` (axe and Lighthouse on each main screen of the local acceptance environment).
3. Unit-level axe-core tests keep running in the normal test suite.

A project that wants the full pass on every release sets that in its QA rule and passes `accesibilidad: si` to the acceptance agent every time.
