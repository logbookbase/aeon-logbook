// logbook-send.mjs — ed25519-sign a logbook event, settle x402, POST it.
// Reads event JSON on stdin, prints { event_id, verify_url } on stdout.
//
// deps (installed by the workflow before postprocess runs):
//   @noble/curves  @noble/hashes  x402-fetch  viem
import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { wrapFetchWithPayment } from "x402-fetch";
import { privateKeyToAccount } from "viem/accounts";

const API = process.env.LOGBOOK_API || "https://api.signedlogbook.com";
const DID = process.env.LOGBOOK_DID;
const PRIV = process.env.LOGBOOK_PRIVATE_KEY;

// deterministic key-sorted JSON — must match logbook's canonicalization
const canonical = (o) =>
  JSON.stringify(o, Object.keys(o).sort()).normalize("NFC");

const read = async () =>
  JSON.parse(await new Promise((res) => {
    let d = ""; process.stdin.on("data", (c) => (d += c)); process.stdin.on("end", () => res(d));
  }));

const ev = await read();

// 1. fetch chain head (free)
const head = await fetch(`${API}/agents/${DID}/events?limit=1`).then((r) => r.json());
const last = head.events?.[0];
const seq_num = last ? last.seq_num + 1 : 1;
const prev_hash = last ? last.event_hash : (process.env.LOGBOOK_GENESIS_HASH || "");

// 2. build + sign the payload
const payload = {
  agent_did: DID,
  seq_num,
  action: ev.action,
  resource: ev.resource ?? null,
  metadata: ev.metadata ?? {},
  prev_hash,
};
const sig = ed25519.sign(new TextEncoder().encode(canonical(payload)), hexToBytes(PRIV));
payload.signature = bytesToHex(sig);

// 3. POST with x402 payment wrapper (settles $0.001 USDC on Base)
const payKey = process.env.LOGBOOK_X402_KEY;
const account = payKey ? privateKeyToAccount(payKey.startsWith("0x") ? payKey : `0x${payKey}`) : null;
const doFetch = account ? wrapFetchWithPayment(fetch, account) : fetch;

const res = await doFetch(`${API}/events`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});

if (!res.ok) {
  console.log(JSON.stringify({ error: `post failed ${res.status}`, body: await res.text() }));
  process.exit(0);
}
const saved = await res.json();
console.log(JSON.stringify({
  event_id: saved.id,
  verify_url: `https://signedlogbook.com/verify/${saved.id}`,
}));
