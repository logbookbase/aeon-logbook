#!/usr/bin/env bash
# postprocess-logbook.sh — signs and sends a logbook event after Claude finishes.
# Mirrors AEON's prefetch/postprocess pattern (the sandbox can't sign + pay inline).
#
# Reads:  .pending-logbook/event.json   (written by the logbook skill)
# Writes: .pending-logbook/result.json  ({ event_id, verify_url } or { error })
#
# Required env:
#   LOGBOOK_DID            this instance's did:logbook:...
#   LOGBOOK_PRIVATE_KEY    ed25519 private key (hex) for that did
# Payment (one of):
#   LOGBOOK_X402_KEY       funded EOA private key used to settle the $0.001 USDC x402
#   BANKR_API_KEY          route the x402 payment through the agent's Bankr wallet
set -euo pipefail

PENDING_DIR=".pending-logbook"
REQ="$PENDING_DIR/event.json"
OUT="$PENDING_DIR/result.json"
API="${LOGBOOK_API:-https://api.signedlogbook.com}"

[ -f "$REQ" ] || { echo "logbook: no pending event, nothing to do"; exit 0; }
[ -n "${LOGBOOK_DID:-}" ] || { echo '{"error":"LOGBOOK_DID unset"}' > "$OUT"; exit 0; }
[ -n "${LOGBOOK_PRIVATE_KEY:-}" ] || { echo '{"error":"LOGBOOK_PRIVATE_KEY unset"}' > "$OUT"; exit 0; }

# Use a tiny node helper for ed25519 + canonical JSON + x402 (curl can't sign).
node "$(dirname "$0")/logbook-send.mjs" < "$REQ" > "$OUT" 2>>"$PENDING_DIR/postprocess.log" || {
  echo '{"error":"send failed, see .pending-logbook/postprocess.log"}' > "$OUT"
}

cat "$OUT"
