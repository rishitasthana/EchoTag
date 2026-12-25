# EchoTag Accepted Security Risks

Records accepted security/dependency findings with owner, rationale, compensating controls, and review/expiry date.

| Finding / ID | Tool | Severity | Owner | Rationale & Compensating Controls | Review / Expiry Date |
|---|---|---|---|---|---|
| `SEC-DEP-PIP-ENV` (`torch` CPU wheel audit skip) | `pip-audit` | Info | Lead Engineer | All PyPI-resolvable backend packages (`certifi`, `dnspython`, `filelock`, `nltk`, `opentelemetry-api`, `pip`, `pymongo`, `setuptools`) upgraded (`0` known vulnerabilities in `pip-audit`). `torch` CPU wheel from `download.pytorch.org/whl/cpu` is skipped by PyPI audit index and tracked via `.github/dependabot.yml` + CI `security-scan`. | `2027-01-31` |
| `SEC-DEP-NPM-DEV` (`glob`, `minimatch`, `workbox-build`, `vite-plugin-pwa`) | `npm audit` | Mod | Lead Engineer | Runtime high/critical `axios`/`react-router`/`vite` advisories patched (`0` high/critical remaining). Remaining moderate `glob`/`minimatch` findings are build-time only inside `workbox-build`/`vite-plugin-pwa` and never deployed to Nginx runtime. Tracked via `.github/dependabot.yml`. | `2027-01-31` |
