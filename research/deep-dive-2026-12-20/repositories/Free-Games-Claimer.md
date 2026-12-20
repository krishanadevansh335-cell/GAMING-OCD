# Free Games Claimer

- Source pin: `vogler/free-games-claimer`, branch `main`, commit `99c1f05302aeece21a628797cfdffb561ee38956`. `LICENSE` and package SPDX both identify AGPL-3.0-only. This is branch HEAD, distinct from the separately advertised v1.8 release; `package.json` at this pin says version `1.4.0`.
- Source evidence: `epic-games.js`, `gog.js`, and `prime-gaming.js` are storefront-specific automation entry points; `src/config.js` has dry-run/interactive controls; `src/util.js` holds shared config, JSON persistence and notification helpers. `docker-compose.yml` mounts persistent data. This architecture includes claiming/account automation, not only public discovery.
- Security boundary: account automation and CAPTCHA/anti-bot interactions are expressly excluded by GCC's prompt. Do not use its automation, credentials, browser profile or bypass mechanisms.
- GCC decision: only an independently implemented feed for public official giveaway listings with expiry/source URL; “claim” opens official store page. No login or automated redemption.
- Limits: no browser automation code, account state, cookie store or claiming endpoint should be reused. Public-feed sources and terms must be separately verified.


## Architecture sketch

```mermaid
flowchart LR
  Schedule[Container or manual schedule] --> Store[Store-specific Node entrypoint]
  Store --> Browser[Browser automation / account session]
  Store --> Persist[JSON config and data volume]
  Store --> Notify[Notification helper]
```

**Dependencies, tests, and limits:** Node.js ES modules, browser automation and Docker. `test/` contains targeted utility/notification scripts; no tests were run. It is a claimant, not a public-feed catalog. Browser/session resource use, unattended failure recovery and current store policy were not measured. AGPL-3.0-only and credential automation make runtime reuse inappropriate.
