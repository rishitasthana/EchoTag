# EchoTag Accepted Security Risks

Records accepted security/dependency findings with owner, rationale, compensating controls, and review/expiry date.

| Finding / ID | Tool | Severity | Owner | Rationale & Compensating Controls | Review / Expiry Date |
|---|---|---|---|---|---|
| `SEC-DEP-PIP-ENV` (`certifi`, `dnspython`, `filelock`, `nltk`, `opentelemetry-api`, `pip`, `pymongo`, `setuptools`) | `pip-audit` | High/Med | Lead Engineer | Transitive/dev Python packages installed cleanly via PyPI pins (`HF_HUB_OFFLINE=1` at runtime; untrusted NLTK downloads disabled; no external zonefile parsing). Scheduled for locked rebuild in Phase 8 (`pip-compile` / CI dependency review). | `2027-01-31` |
| `SEC-DEP-NPM-DEV` (`vite`, `vite-plugin-pwa`, `glob`, `minimatch`, `workbox-build`, `axios`, `follow-redirects`, `react-router`) | `npm audit` | High/Mod | Lead Engineer | `vite`/`workbox` are build-time only and never deployed into Nginx runtime; `axios`/`react-router-dom` upgrade tested before major bump in Phase 8 Dependabot/supply-chain pass; frontend enforces strict `'self'` CSP and SSRF protections live server-side. | `2027-01-31` |
