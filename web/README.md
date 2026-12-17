# LATIDO Monochrome

The default server provides a synthetic demo, file analysis and read-only
Gno.land mainnet access. **Mainnet signing and transaction submission are disabled for the hackathon.** The published
realm has an authorized public key. Deploying the web service does not grant
access to the matching private key. Never enter a seed or private key into LATIDO.

## Run locally

Use Node 26.14 with the complete repository. From the repository root run

```sh
(cd oracle && npm ci --ignore-scripts)
node web/server.mjs
```

Open [the app](http://127.0.0.1:4173). Set `PORT` before startup to change
the loopback port. Stop with Ctrl+C. Leave `PUBLIC_ORIGIN` and
`RENDER_EXTERNAL_URL` unset locally.

- **Demo mode** uses the generator in `oracle/tools/sample.ts`, a synthetic
  test account and an ephemeral dev key. The initial 61 samples produce a
  quality score of 81. The server checks the signature and C1 before returning
  the attestation. Downloading it cannot create a mainnet proof. A restart
  replaces the demo key. The server refreshes the example after a day.
- **Import recording** accepts one UTF-8 TCX or JSON file, at most 2,000,000
  bytes. Use synthetic data only. See the [supported formats and admission
  rules](../oracle/README.md). The chart connects samples without smoothing.
  The mean uses one decimal place. Rejected recordings get a reason instead
  of a signed score. To exercise import, save the `session` member of the
  local `/recording` response as a JSON file.
- **Mainnet mode** reads the first 50 challenges in creation order and lists
  the active, unexpired ones. Connect an up-to-date [Adena browser
  extension](https://docs.adena.app/user-guide/download) on `gnoland-1`.
  Open the profile for points, streak, proof count and history in pages of
  50. Disconnect clears the application session. Revoke persistent website
  permission separately in Adena's Connected Apps settings. A network or
  account change invalidates the application session. Mobile browsers
  without the injected provider can still analyze files.
- The [historical proof](../DEPLOY.md#mainnet-evidence) is a separate snapshot
  from 17 December 2026. The application does not credit that proof to the
  connected account. The score describes continuity and recording quality.
  The oracle cannot authenticate exercise, a physical person or a sensor.
  C1 rejects exact reuse. Editing samples or shifting times can change C1.

## Mainnet path and trust boundaries

This submission runs locally. No public deployment is planned before the
hackathon deadline. The release policy in `release.js` blocks mainnet key
injection, signing and transaction submission. No environment variable
overrides it. Only the built-in demo receives a dev signature. Imports do
not create authorization tickets in this release. The issuance steps below
document the inactive integration for a future custody review.

The server fixes the domain to `gnoland-1` and
`gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido`.
It queries [mainnet RPC](https://rpc.gno.land/status) with a fixed set of
read-only methods. It trusts this HTTPS endpoint for chain state. No private
RPC endpoint, arbitrary Gno expression or signing domain comes from the client.

1. A disposable worker runs the oracle's JSON and TCX readers, v1 validation,
   admission rules and C1. File metadata does not authorize a claimant.
   The user explicitly chooses the account and challenge for the attestation.
   The server keeps only a ten-minute analysis ticket containing C1, start
   second, score and expiry. The original upload is never persisted. Only
   normalized samples return to the chart. Closing or replacing the recording
   releases application references. Garbage collection cannot guarantee
   immediate memory erasure.
2. With signing enabled, **Request attestation** asks Adena to sign a
   [single-use off-chain challenge](https://docs.adena.app/integrations/transactions/sign-arbitrary-data).
   The server checks the compressed secp256k1 key, address, canonical document,
   low-S signature, origin, purpose, chain, request text and two-minute nonce.
   Legacy signatures without domain binding are rejected. The nonce points
   to the server's admission result. No score from the browser is signed.
3. Before issuing, the server checks chain time, challenge validity, global
   duplicates, the UTC daily limit and the authorized key. It uses the
   existing v1 message builder and verifies its own Ed25519 signature.
   A synchronous SQLite transaction keeps one signed result per C1 for
   900 seconds, at most 10,000 live entries. Repeating the same target
   returns the original signature and expiry. Other targets conflict.
   The database contains signed public fields, never samples. Restrict
   access, backups and retention because even public fields are linkable.
4. **Submit proof** repeats preflight and account checks before
   [Adena DoContract](https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction).
   It requests a single direct `/vm.m_call` to `SubmitProof` with empty
   `send`. Review fees and the storage deposit in the wallet before approving.
   The transaction publishes the account, hash, score, challenge and signed
   fields. No transaction is retried automatically.
5. The app checks the returned transaction hash against the decoded transaction,
   execution success, the realm's `ProofAccepted` attributes and the stored
   proof. Only then does it display **Proof accepted**. Use **Check confirmation**
   after an RPC outage. If Adena did not return a hash, check wallet activity
   and the profile before trying again. The realm is the final authority.

## Hosting proposal

[Render Docker hosting](https://render.com/hosting/docker) can serve the UI
and Node API from one HTTPS origin. Free services can sleep after 15 idle
minutes. Warm up the demo before judging. The free filesystem is ephemeral.
A [persistent disk](https://render.com/docs/disks) requires a paid service.
Do not use the free configuration for a persistent mainnet issuer.

After explicit publication approval, create a Render Blueprint from the
repository root using `web/render.yaml` as the Blueprint path. Alternatively
create one Docker web service with context `.` and `web/Dockerfile`.
Disable automatic deploys. The Dockerfile copies an explicit allowlist and
runs without root. Set no wallet or oracle credentials for the demo.
Render supplies `PORT` and [`RENDER_EXTERNAL_URL`](https://render.com/docs/environment-variables).
For a custom domain set `PUBLIC_ORIGIN` to the exact HTTPS origin without a
trailing slash. Only use a trusted TLS proxy that preserves Host, sets
X-Forwarded-Proto to https and prevents direct access to the Node port.
Check that uploads and response bodies are excluded from proxy logs, traces
and dumps. Confirm the public URL, both modes and origin rejection before
sharing the URL. This repository does not provision a service or domain.

With Docker available, a local container smoke test without mainnet credentials
uses the following commands from the repository root.

```sh
docker build -f web/Dockerfile -t latido-web .
docker run --rm -p 127.0.0.1:10000:10000 -e PUBLIC_ORIGIN=https://demo.example latido-web
```

In a second terminal, check the expected proxy headers with
`curl -fsS -H 'Host: demo.example' -H 'X-Forwarded-Proto: https' http://127.0.0.1:10000/`.
Never expose that HTTP port to the Internet.

## Required before enabling issuance

- Obtain operator approval for key custody and durable storage. A provider
  [secret file](https://render.com/docs/configure-environment-variables)
  is one possible option. The file would be plaintext at runtime. Never put
  it in source control, the image, client configuration or a build argument.
  A separately approved change to the release policy is required first. A separately approved runtime
  bootstrap must import `start` from `server.mjs` and pass an Ed25519 private
  KeyObject as `key` and a private persistent Node DatabaseSync as `cache`.
  Use one instance and a trusted clock. Keep the cache available during
  restarts, or suspend issuance through the last possible expiration.
- After reactivation, startup must reject a mismatched issuer. The RPC key observed on 17 December
  2026 was `b983e59720aeef2ea12de6d4ebe5f834d77f329cbd20f6ad51c96208f84b4d16`.
  If the original ephemeral key was lost, a new key needs a separately
  authorized administrator transaction. Do not attempt to recover it from
  the public key. A compromised key could issue false attestations.
- Enforce TLS and edge limits before accepting public traffic. The server
  enforces same-origin POST, no cross-origin grants, bounded bodies, an
  eight-second body deadline, two parallel parsing workers with a 4.5 s
  deadline, ten concurrent API requests and 48 connections. Per-minute
  limits are 360 POSTs, 40 uploads and 90 RPC requests across the service,
  plus six challenges and four issuance attempts per wallet. Add per-client
  throttling at the trusted proxy. Process limits do not prevent distributed
  exhaustion. Unauthenticated analysis must remain separate from issuance.
- Test real Adena connection, network changes, off-chain approval, and,
  only after spending approval, a single end-to-end submission. Verify the
  receipt, public link and account totals. Do not claim launch readiness
  before this test. Experimental modules are outside the image and signing path.

## Tests

```sh
node --test --test-isolation=none web/launch.test.mjs
PORT=4199 LATIDO_HTTP_TEST=1 LATIDO_READ_RPC=1 node --test --test-isolation=none web/launch.test.mjs
```

The second command requires local sockets and read-only mainnet RPC access.
It verifies the historical proof and rejection of mismatched proof fields.
The wallet adapter test covers connection state and wrong-network rejection
without an extension. Authentication uses a published Adena example.
Only development keys sign synthetic test attestations.
