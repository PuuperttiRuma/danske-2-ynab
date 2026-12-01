# Project Brief — danske-2-ynab

> Status: v1.0, agreed 2026-12-01
> Owner: Tommi Haapanen

## Mission

**Drop a Danske Bank CSV export into a folder and have the transactions show up
in my YNAB budget — once, correctly, and without me thinking about it.**

One folder. One file. Zero manual YNAB entry.

## Why this exists

Manual transaction entry is the thing that makes budgeting systems die. Every
month of manual entry is a month where a missed week turns into an abandoned
budget. This project removes that step entirely for my main spending account.

## Success criteria

| # | Criterion | How we check it |
|---|-----------|-----------------|
| S1 | Dropping a CSV into `inbox/` puts its transactions into YNAB within a few seconds | manual smoke test |
| S2 | Importing the same CSV twice creates **zero** duplicate transactions | automated test + manual re-drop |
| S3 | A dry run shows exactly what would be written before anything is written | run without `--commit` |
| S4 | No credential ever appears in the repo, logs, fixtures or commit history | `git grep` audit |
| S5 | A row we cannot understand is reported, never silently dropped | `failed/` folder + sidecar error file |
| S6 | I can leave it running for a month and trust it | logs + idempotency |

## What this is not (non-goals)

- Not a general multi-bank tool. Danske (Finland) CSV only.
- Not a UI. No web app, no dashboard.
- Not a YNAB replacement or rule engine. No category automation in v1.
- Not a reconciler. Never edits, deletes, approves or reconciles existing YNAB data.
- Not a bank API client. Input is a CSV I export myself.

## Constraints

- Node.js + TypeScript (already the project's stack), ESM.
- Official YNAB API only (`https://api.ynab.com/v1/`), personal access token.
- YNAB rate limit is ~200 requests/hour; imports must be batched and retried sanely.
- Runs on my own machine, started by me (optionally as a systemd user service later).
- Must be safe to run unattended: default = dry run.

## Users

- **Primary:** me, dropping a file after downloading it from the bank.
- **Secondary:** future me, six months from now, who has forgotten everything —
  therefore the docs and AGENTS.md matter as much as the code.
