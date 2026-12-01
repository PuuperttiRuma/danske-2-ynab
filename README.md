# danske-2-ynab

Convert and upload Danske Bank (Finland) CSV export transactions to a YNAB budget.

Drop a `.csv` into `inbox/` and the transactions appear in YNAB.

## Documentation

- [Project brief](docs/PROJECT-BRIEF.md) — mission and success criteria
- [Requirements](docs/REQUIREMENTS.md) — what the app must do
- [Roadmap](docs/ROADMAP.md) — what we are building now
- [Decisions](docs/DECISIONS.md) — why things are the way they are
- [AGENTS.md](AGENTS.md) — conventions and working agreement for AI agents

## Setup

```sh
cp .env.example .env   # fill in YNAB_TOKEN
npm install
npm run budgets        # prints budget and account IDs -> copy into .env
```

## Status

M0 (safety net) done. M1 (YNAB client) in progress. The app does not import
anything yet.
