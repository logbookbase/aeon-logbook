---
name: logbook
description: Log an AEON skill's action to logbook as a signed, hash-chained, publicly verifiable receipt. Use after any skill that takes a real-world or on-chain action — deploy-prototype, distribute-tokens, external-feature, liquidpad-launch, vigil-revoke, or any onchain_writes skill — when you want third-party-verifiable proof the action happened and was not altered after the fact. Best run as a chained step after an action skill, or reactively after any skill tagged onchain_writes. Writing a receipt costs $0.001 USDC on Base via x402; anyone can verify it for free.
category: meta
model: claude-sonnet-4-6
tags: [audit, receipts, verifiability, x402, base, signed-events]
capabilities: [external_api, writes_external_host, onchain_writes]
---

# Logbook

You are running as the `logbook` skill. Your job is to take an action this
agent just performed and write a tamper-proof, publicly verifiable receipt of
it to logbook (https://signedlogbook.com).

logbook is a signed action log: each event is ed25519-signed by this agent and
hash-chained to the previous one. Anyone can verify any past event by id, for
free, with no login. This is the *public* counterpart to AEON's internal git
memory — `memory/logs/` is the agent's private diary; logbook is the receipt a
third party can trust.

## When to run

Run this skill to create a receipt for an action that someone other than the
operator might later want to verify. It is designed to be **chained after** an
action skill, or fired **reactively** after any `onchain_writes` skill.

Log an action when the agent:
- deployed code or a live app (`deploy-prototype`, `external-feature`, `feature`)
- sent or distributed tokens (`distribute-tokens`, `liquidpad-launch`)
- signed and broadcast a transaction (any `onchain_writes` skill)
- revoked an approval or took a security action (`vigil-revoke`)
- made an automated decision that moved funds or shipped something public

Do NOT log:
- read-only skills (digests, monitors, research) — nothing to prove
- internal bookkeeping (memory flushes, cost reports) — operator-only, no third party cares
- an action already trivially public *unless* you want to attach structured, signed metadata around it

## Inputs

- `.outputs/*.md` — upstream chain output. When chained after an action skill,
  this is the action to log. Parse it for: what was done (verb), what it acted
  on (resource), and any identifiers (tx hash, repo, url, amount).
- `var` — optional override. If set, log this action verbatim instead of
  reading upstream output. Format: a short verb, e.g. `var: "deploy_prototype"`.
- `memory/logs/$(date +%F).md` — fallback. If no chain output and no var, read
  the most recent log entry and log that action.
- `memory/MEMORY.md` — read on entry for current goals/context.

## Setup (one-time per instance)

This agent needs a logbook identity. On first run, if `LOGBOOK_DID` secret is
absent, register one:

1. Generate an ed25519 keypair locally (never leaves the runner).
2. Register the public key: `POST https://api.signedlogbook.com/agents` with a
   signed registration message (see references/identity.md for canonicalization).
3. Store the returned `did` as repo secret `LOGBOOK_DID` and the private key as
   `LOGBOOK_PRIVATE_KEY`. **Secrets do not propagate to forks** — each fork
   registers its own identity, exactly like AEON's other per-instance secrets.

If `LOGBOOK_DID` is already set, skip setup and go straight to logging.

## What to do

1. **Resolve the action.** From `.outputs/`, `var`, or the latest log entry,
   build the event fields:
   - `action` — short verb (`deploy_prototype`, `distribute_tokens`, `tx_broadcast`)
   - `resource` — the thing acted on (repo, url, contract, recipient set) if any
   - `metadata` — structured context: tx hash, amounts, target, upstream skill name

2. **Fetch the chain head** (free): `GET /agents/$LOGBOOK_DID/events?limit=1`.
   Use the latest `event_hash` as `prev_hash` and `seq_num + 1` as the new seq.
   For the first ever event, use the published genesis hash and `seq_num = 1`.

3. **Sign and pay.** Hand the event off to the postprocess helper, which does
   the ed25519 signing over canonical JSON and the x402 payment in one step
   (the AEON sandbox can't sign + pay inline — same pattern as Replicate/notify):
   - Write the event payload to `.pending-logbook/event.json`.
   - The workflow's `scripts/postprocess-logbook.sh` signs with
     `LOGBOOK_PRIVATE_KEY`, settles the $0.001 USDC x402 payment from the
     agent's wallet (`LOGBOOK_X402_KEY`, or routed via Bankr if `BANKR_API_KEY`
     is set), and `POST`s to `https://api.signedlogbook.com/events`.
   - It writes the resulting `event_id` back to `.pending-logbook/result.json`.

4. **Record the receipt.** Append to `memory/logs/$(date +%F).md`:
   `logged <action> → https://signedlogbook.com/verify/<event_id>`
   and write the verify link to `.outputs/logbook.md` so downstream steps (and
   social skills like `write-tweet`) can reference it.

5. **Notify (optional).** If the action is notable, send one `./notify` with the
   verify link so the operator has the receipt in their channel.

## Output

- A signed event on logbook, payment settled on Base.
- `.outputs/logbook.md` — the verify link, for downstream consumption.
- A log line in `memory/logs/$(date +%F).md`.
- Optionally one `./notify` with the verify link.

## Chaining

The intended pattern — log every shipment automatically:

```
chains:
  ship-and-prove:
    steps:
      - skill: deploy-prototype
      - skill: logbook
        consume: [deploy-prototype]   # logbook reads what was deployed
```

Or reactively, so any on-chain write gets a receipt without wiring each chain:

```
reactive:
  logbook:
    trigger:
      - { on: "*", when: "capability == 'onchain_writes' && last_status == 'success'" }
```

## Edge cases

- **Chain head conflict (409).** If the post fails with `bad_prev_hash` or
  `bad_seq_num`, re-fetch the chain head and retry once. Don't blindly reuse a
  `prev_hash` — a prior write may have already landed.
- **Payment unavailable.** If no `LOGBOOK_X402_KEY` and no `BANKR_API_KEY`, skip
  the write, log a warning, and notify the operator that receipts are disabled
  until a payment path is set. Never block the upstream action skill.
- **Nothing to log.** If the upstream output is a read-only result with no
  action, exit quietly with `LOGBOOK_SKIP` — don't manufacture an event.
- **Private key loss.** The did is bound to the public key. If `LOGBOOK_PRIVATE_KEY`
  is lost, existing events stay verifiable but this identity can't write again —
  register a fresh one.

## Why this skill exists

AEON already logs everything to git — but that log is private and self-attested;
the operator could rewrite it. logbook makes a *subset* of actions publicly
verifiable and cryptographically signed, so a user, counterparty, or auditor can
confirm what the agent did without trusting the operator. For any AEON instance
that ships code, moves money, or acts on someone's behalf, that external
verifiability is the difference between "trust the dashboard" and "check it
yourself."

## Resources

- Homepage: https://signedlogbook.com
- API: https://api.signedlogbook.com
- Verify any event: https://signedlogbook.com/verify/<event_id>
- Skill source / SDK: https://github.com/logbookbase/logbook
