# LATIDO

LATIDO analyzes heart-rate recordings off-chain and issues Ed25519 attestations that a Gno.land realm verifies. A demo user can submit a signed result and inspect the accepted proof in Gnoweb. Points are symbolic and have no monetary value.

## Live on Gno.land mainnet

[LATIDO realm](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido) · [pulseattest](https://gno.land/p/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/pulseattest) · [Challenge](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:challenge/heart-demo) · [Proof #1](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:proof/5183cc6e9a524041ee26345d25145931e727ff0926d7090ca955b73280047407) · [Account](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:user/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4)

On 17 December 2026, LATIDO accepted its first proof on `gnoland-1` for the Gnome Tavern Hackathon 2026 demo. The synthetic recording scored 81 in `heart-demo`. The account then held 81 symbolic points, a one-day streak and one accepted proof. See the [deployment and event evidence](DEPLOY.md#mainnet-evidence).

The score measures recording quality and continuity. The realm verifies the oracle’s signature. Neither establishes that someone exercised or that the sensor was genuine.

## Live on Onyx testnet

[LATIDO realm](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido) · [pulseattest](https://onyx.testnets.gno.land/p/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/pulseattest) · [Challenge](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:challenge/heart-demo) · [Proof #1](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:proof/4a17909f69fc4eaf7b0d3bdee5eacb636e44e493fad836cd21b9e08bb8d63d8e) · [Account](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:user/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4)

The first synthetic proof earned 81 symbolic points on 16 December 2026. [Block and event evidence](DEPLOY.md#onyx-evidence).

## How it works

1. The [loopback oracle](oracle/README.md) accepts JSON or a limited TCX profile. It checks timing, sample density, gaps, BPM bounds, declared manual entry where available and other admission conditions. Its deterministic score describes recording quality and continuity.
2. The oracle computes [C1](docs/SESSION_HASH_DECISION.md) over canonical heart-rate data and signs the [v1 message](docs/PROTOCOL.md) binding the chain, realm, challenge, user, hash, score and expiration. Signatures expire 900 seconds after issuance.
3. The [realm](realm/latido/README.md) derives the caller and chain context, checks the active challenge and expiry, reconstructs the message and verifies Ed25519 using [pulseattest](package/pulseattest/README.md). It rejects duplicate hashes within the realm and limits claims to one per user, challenge and UTC day.
4. A successful direct SubmitProof call emits ProofAccepted and updates the public proof history and symbolic totals. Render provides challenge, account and proof pages.

The experimental evidence and movement laboratories are separate research code. They do not authorize signatures.

## Install and run locally

Use Node.js 26.14 or compatible Node 26, npm, Python 3.10+, Go and [Gno v1.8.1](https://github.com/gnolang/gno/tree/v1.8.1) with gno, gnodev and gnokey on PATH. Keep the whole checkout, including the protocol helpers. From the repository root run:

```bash
(cd oracle && npm ci --ignore-scripts && npm run check && npm test)
(cd package/pulseattest && gno test .)
(cd realm/latido && gno test .)
python3 -B oracle/test/e2e.py
```

The last command starts a temporary local node and oracle, registers an ephemeral public key and submits synthetic JSON and TCX recordings. Expect one ProofAccepted per challenge, 81 points each, and rejection of each exact replay. It requires local sockets. No public chain or personal wallet is needed.

## Try the HTTP analysis

In one terminal run `cd oracle && npm start` with LATIDO_PROFILE and LATIDO_DEPLOYER unset. From the repository root in another terminal use the public address from the frozen test fixture:

```bash
USER_ADDR=$(node -p 'require("./docs/protocol/attestation-v1.vector.json").shouldVerify[0].fields.user')
curl -fsS http://127.0.0.1:8787/v1/pubkey
node oracle/tools/sample.ts "$USER_ADDR" | curl -fsS \
  -H 'Content-Type: application/json' --data-binary @- \
  http://127.0.0.1:8787/v1/attest
```

The generator creates 61 synthetic samples over ten minutes ending now. Expect a score of 81, a session hash, expiry and signature. The local domain is dev and gno.land/r/dev/latido. Use the end-to-end test above to exercise on-chain verification with disposable local accounts.

## Privacy and limits

Use synthetic inputs only. Raw samples stay off-chain. Public proofs disclose the wallet, challenge, hash, score and acceptance day. Someone with a candidate recording can recompute its hash. Changing a sample or shifting timestamps can change C1. The service keeps a bounded in-memory retry cache of attestations. A restart changes the signing key.

The signature establishes what the configured oracle signed. Fabricated inputs can pass. LATIDO cannot establish physical exertion, sensor authenticity, medical fitness or who wore a device. The local oracle has no client authentication. Use a trusted machine without port forwarding, proxies or external exposure. Never put private keys, real activity files or personal health data in Git.

## Third-party software

The oracle uses [Hono](https://github.com/honojs/hono), [@hono/node-server](https://github.com/honojs/node-server) and [Zod](https://github.com/colinhacks/zod) under MIT, and [saxes](https://github.com/lddubeau/saxes) under ISC with xmlchars under MIT. Developer tooling includes TypeScript (Apache-2.0), Prettier, @types/node and undici-types (MIT). Protocol checks use Ajv and its MIT dependencies plus fast-uri (BSD-3-Clause). See the [oracle lockfile](oracle/package-lock.json) and [reference lockfile](docs/protocol/check/package-lock.json) for pinned packages. Preserve applicable license and copyright notices when redistributing dependencies.

The Gno toolchain has its own [GNO Network General Public License v6 or later](https://github.com/gnolang/gno/blob/v1.8.1/LICENSE.md) with [tm2 under Apache-2.0](https://github.com/gnolang/gno/blob/v1.8.1/tm2/LICENSE). These are third-party terms. No project-wide license is granted by this dependency summary.
