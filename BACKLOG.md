# Backlog — deferred enhancements

Ideas intentionally postponed. Not blocking the first working deployment.

## UI / UX
- [ ] **Rewards vs. Punishments color coding.** When adding/listing incentives, visually distinguish `REWARD` (e.g. green) from `PUNISHMENT` (e.g. red/amber) so it's obvious which kind you're creating. Applies to the Rewards panel form and the ledger feed. (`web/src/features/rewards/RewardsPanel.tsx`)

## Functional (not yet verified end-to-end)
- [ ] Verify Goals / Tasks / Rewards CRUD actually persist and reload (UI renders, working not yet confirmed).
- [ ] Verify Realtime across two tabs.

## Deferred features (from ARCHITECTURE.md)
- [ ] Persistent Google Calendar refresh-token flow (currently uses session `provider_token`, which is only present on fresh sign-in).
- [ ] Swap LLM provider (interface already in place) if moving off Gemini free tier.
