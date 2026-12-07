# Documentation

Engineering docs, Forge API contracts, and deterministic sample fixtures:

- [Architecture Specification](architecture/architecture.md) — System design, 9 risk rules (`R01`–`R09`), storage schema, and latency targets.
- [Forge & APIs Reference](architecture/forge-and-apis.md) — Forge endpoints, scopes, Teamwork Graph queries, and API integration notes.
- [`../scripts/seed-demo.mjs`](../scripts/seed-demo.mjs) — Optional 1-command Jira + Confluence demo seeder (`npm run seed:demo -- --dry-run`).
- [`../fixtures/`](../fixtures/) — Deterministic JSON fixtures (`expected-risks.json`, `jira-epics.json`, `confluence-pages.json`, `bitbucket-deployments.json`, `graph-edges.json`).
