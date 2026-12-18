# IMS project rules
Source of truth: docs/SRS.md. Current phase is recorded in TASKS.md.
Stack: React+Vite+TS+Tailwind, Express+TS, Prisma, PostgreSQL. Do not change it.
- One phase and one branch at a time; wait for approval between phases.
- Keep completed phase branches separate. Start each next phase branch from the previous phase branch so it includes prior work. After every phase is complete, merge the phase branches into `develop` in phase order.
- State requirement IDs and files before coding.
- Business rules live in services; validate input with Zod; check permissions on the server.
- Stock and allocation changes use database transactions.
- Every change writes an audit log entry. Never hard delete records with history.
- Run lint, typecheck and tests before each commit. Never say tests passed unless run.
- Use the commit messages in SRS section 14. Never push to main. No force push.
- Never commit secrets. Ask when requirements are unclear.
- After each task report: done, files changed, tests run, issues, next step.
