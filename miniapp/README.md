# Dubai Job Assistant Mini App — recovered source

This is the local source snapshot through 19 November 2026, recovered on
9 December 2026. It includes the Telegram Mini App Worker, public frontend,
signed public-vacancy importer, private CV/application tools, recommendations,
notifications, owner review/reporting, cloud-source readers and SQL schemas.

Nothing in this recovery has been deployed, migrated or run against production.
The original local directory, credentials, databases and sessions were preserved.

Run module tests with Node 22.13+ from this directory:

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
python -m unittest discover -p 'test_*.py'
```

The locked Miniflare development dependency removes the former Windows-only npm cache path.
Tests must run in a disposable copy with synthetic configuration and no real
`.env`, databases or sessions. Cloud-pilot tests are in `cloud-pilot/`. Some
historical browser/operation scripts require local development tooling and can
write to cloud services; they are source references, not offline test commands.
Do not run `operations.mjs`, migrations, sync, source refresh or deploy commands
as part of verification.

Credentials belong only in gitignored `.env` files. `sync.py` is a manual signed
upload; `--collect` runs a bounded collector pass and then exits. The Windows
startup task does not perform that upload. `--export-only` still writes an export
locally; it must also be pointed at temporary data during tests.

This is deliberately a source-only recovery. Historical JSON evidence, reviewed
vacancy data, screenshots, binary CV fonts, real exports and sessions are excluded.
PDF export requires separately restoring the two licensed font assets referenced
by `cv-render.mjs`; they have not been added under the source-only restriction.
Missing historical `reviewed-enrichment.json` is handled as no local overrides.
Historical audit scripts requiring excluded snapshots are not self-contained.

The existing Wrangler configs describe the recovered environment and service
bindings; their identifiers are not credentials. Review bindings, migrations,
dependencies and missing assets before any separately authorized release.
