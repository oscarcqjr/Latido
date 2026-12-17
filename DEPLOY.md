# LATIDO publication and demo runbook

## Mainnet evidence

[LATIDO realm](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido) · [pulseattest](https://gno.land/p/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/pulseattest) · [Challenge](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:challenge/heart-demo) · [Proof #1](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:proof/5183cc6e9a524041ee26345d25145931e727ff0926d7090ca955b73280047407) · [Account](https://gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:user/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4)

On 17 December 2026, both modules were live on Gno.land mainnet (`gnoland-1`) after GPAS approval. The RPC query `vm/qpkgmeta_json` returned `live` for both and identified `g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4` as their creator. The first two heights below record submission to the chain. GPAS approval came later.

| Operation | Block | Execution result |
| --- | --- | --- |
| Publish pulseattest | [2341093](https://rpc.gno.land/block?height=2341093) | [Success](https://rpc.gno.land/block_results?height=2341093) |
| Publish LATIDO | [2341142](https://rpc.gno.land/block?height=2341142) | [Success](https://rpc.gno.land/block_results?height=2341142) |
| `SetOracleKey` | [2351445](https://rpc.gno.land/block?height=2351445) | [Success](https://rpc.gno.land/block_results?height=2351445) |
| `CreateChallenge` for `heart-demo` | [2351459](https://rpc.gno.land/block?height=2351459) | [Success](https://rpc.gno.land/block_results?height=2351459) |
| `SubmitProof` | [2351488](https://rpc.gno.land/block?height=2351488) | [Success](https://rpc.gno.land/block_results?height=2351488) |

At 16:31:25 UTC, block 2351488 contained a single transaction. Its SHA-256 hash, computed over the decoded transaction bytes and encoded in Base64, was `eZfzI0D3ThI3xU0G20zulz4HnDlmeQYXG7r1Pc7KE1U=`. LATIDO emitted one `ProofAccepted` event.

| Attribute | Value |
| --- | --- |
| user | `g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4` |
| challengeID | `heart-demo` |
| sessionHash | `5183cc6e9a524041ee26345d25145931e727ff0926d7090ca955b73280047407` |
| score | 81 |
| day | 20804 |

At verification time, `vm/qrender` showed an active challenge and one accepted proof. The account had 81 symbolic points and a one-day streak.

The demo used synthetic heart-rate data. The oracle assessed recording quality off-chain and the realm verified the signed attestation. Neither check proves physical exertion or sensor authenticity. The experimental evidence and movement labs do not authorize signatures.

## Onyx evidence

[LATIDO realm](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido) · [pulseattest](https://onyx.testnets.gno.land/p/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/pulseattest) · [Challenge](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:challenge/heart-demo) · [Proof #1](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:proof/4a17909f69fc4eaf7b0d3bdee5eacb636e44e493fad836cd21b9e08bb8d63d8e) · [Account](https://onyx.testnets.gno.land/r/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4/latido:user/g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4)

Verified on 16 December 2026 on `onyx-1`. Both modules reported `live` with the same creator. The submission heights were 1911507 for pulseattest and 1911576 for LATIDO. The challenge was active. The account showed one accepted proof, 81 symbolic points and a one-day streak at verification time.

[Block 1911744](https://rpc.onyx.testnets.gno.land/block?height=1911744) at 2026-12-16 23:37:54 UTC contained one transaction. SHA-256 of the decoded transaction bytes, encoded as Base64, matched `dWoq7XmmJU0MBy8vB0F3wSA0kkQxYe5rddsxAJ9MNEk=`. The [block results](https://rpc.onyx.testnets.gno.land/block_results?height=1911744) show successful execution and exactly one `ProofAccepted` from the LATIDO realm.

| Attribute | Value |
| --- | --- |
| user | `g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4` |
| challengeID | `heart-demo` |
| sessionHash | `4a17909f69fc4eaf7b0d3bdee5eacb636e44e493fad836cd21b9e08bb8d63d8e` |
| score | 81 |
| day | 20803 |

## Deployment procedure for reference

Publication and the synthetic demo are complete on both networks. Do not repeat these transactions. The evidence links above are read-only and require no wallet or GNOT.

Run from the repository root in Bash with Gno v1.8.1. See [networks and funding](https://docs.gno.land/builders/getting-started/) and [gnokey](https://docs.gno.land/resources/gnokey/). Use a trusted private terminal. Never share secrets. Use only the authorized v2 wallet.

## Prepare once

```bash
set -o pipefail
export KEY=latido-deployer-v2
export ADDR=g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4
printf '%s\n' "$ADDR" | node docs/protocol/check/check-addresses.mjs
export STAGE="$(mktemp -d)/upload"
node oracle/tools/stage.ts "$ADDR" "$STAGE"
export P="gno.land/p/$ADDR/pulseattest" R="gno.land/r/$ADDR/latido"
cat "$STAGE"/{pulseattest,latido}/gnomod.toml
grep -F "$P" "$STAGE/latido/proof.gno"
(cd "$STAGE/pulseattest" && gno lint .)
(cd "$STAGE/latido" && gno lint .)
```

Stop on any error. The commands select the authorized wallet by its public address to avoid alias confusion. The staging tool writes new module manifests and the production import in a fresh directory for this address. Review those files. Local dev modules, test helpers and frozen vectors stay unchanged. Only upload the staged subdirectories.

## Mainnet preflight

Use unlocked GNOT on mainnet. Check the balance and approve costs before publishing. The Onyx account balance is independent.

```bash
export PROFILE=mainnet CHAIN=gnoland-1 RPC=https://rpc.gno.land:443
```

```bash
gnokey query "bank/balances/$ADDR" -remote "$RPC"
gnokey query auth/gasprice -remote "$RPC"
gnokey query vm/qpkgmeta_json -data "$P" -remote "$RPC"
gnokey query vm/qpkgmeta_json -data "$R" -remote "$RPC"
```

Expect absent for both new paths. Investigate any other state before proceeding. Never overwrite a deployment blindly.

## Dry run and publication

The function below defaults to simulation. With v1.8.1, -simulate only uses the signing and simulation pipeline and returns before broadcast. Do not replace it with -broadcast=false, which builds an unsigned document. Inputs are gas units, total fee and storage ceiling in ugnot. The starting values below are local estimates, not approved spending limits. Adjust them after simulation for each network. An inert submission may defer storage charges until activation.

```bash
latido_tx() {
  local method=$1 gas=$2 fee=$3 cap=$4 mode=only
  shift 4
  [[ $CHAIN == gnoland-1 && $RPC == https://rpc.gno.land:443 && $KEY == latido-deployer-v2 && $ADDR == g1nj5veq4vlmmmzr6zd9w424n6stkvupjsxclrg4 ]] || return 1
  if [[ ${PUBLISH_ONCE:-} == "publish-$CHAIN" ]]; then mode=test; fi
  gnokey maketx "$method" -chainid "$CHAIN" -remote "$RPC" \
    -gas-wanted "$gas" -gas-fee "${fee}ugnot" -max-deposit "${cap}ugnot" \
    -broadcast=true -simulate "$mode" "$@" "$ADDR"
}
unset PUBLISH_ONCE
latido_package() { latido_tx addpkg 8000000 8000 750000 -pkgpath "$P" -pkgdir "$STAGE/pulseattest"; }
latido_realm() { latido_tx addpkg 30000000 30000 6000000 -pkgpath "$R" -pkgdir "$STAGE/latido"; }
latido_package
```

**Publication spends funds.** Run the next line only after approving the exact costs and network. Check the transaction result and save its hash.

```bash
PUBLISH_ONCE="publish-$CHAIN" latido_package
gnokey query vm/qpkgmeta_json -data "$P" -remote "$RPC"
```

Wait for live. Check [Onyx GPAS](https://gpas.onyx.testnets.gno.land/) or [mainnet GPAS](https://gpas.gno.land/) for inert packages. A successful submission alone does not establish approval. Simulate the realm only after the dependency is live.

```bash
latido_realm
```

After review and approval:

```bash
PUBLISH_ONCE="publish-$CHAIN" latido_realm
gnokey query vm/qpkgmeta_json -data "$R" -remote "$RPC"
gnokey query vm/qrender -data "$R:" -remote "$RPC"
```

Wait for live and a working Render. Do not manually enable a package or attach a payment.

## Synthetic demo

In a second trusted terminal from the repository root, set the same public ADDR and PROFILE values as above. Keep this process alive. Never expose the port.

```bash
LATIDO_PROFILE="${PROFILE:?}" LATIDO_DEPLOYER="${ADDR:?}" node oracle/src/start.ts
```

Back in the deployment terminal, use the same deployer account as administrator and synthetic claimant. Verify every simulation before its corresponding publication. All lines prefixed with PUBLISH_ONCE below are separate paid actions and require approval. Stop if the simulation, deposit cap or network is unexpected.

```bash
BASE=http://127.0.0.1:8787
PUB=$(curl -fsS "$BASE/v1/pubkey" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).publicKey')
latido_call() { latido_tx call 15000000 15000 1500000 -pkgpath "$R" -func "$1" "${@:2}"; }
latido_key() { latido_call SetOracleKey -args "$PUB"; }
latido_key
```

```bash
PUBLISH_ONCE="publish-$CHAIN" latido_key
```

Create the challenge once per network. Restarting the oracle requires registering its new public key, not recreating an existing challenge.

```bash
UNTIL=$(( $(date +%s) + 2592000 ))
latido_challenge() { latido_call CreateChallenge -args heart-demo -args "LATIDO Heart Rate Demo" -args "$UNTIL"; }
latido_challenge
```

```bash
PUBLISH_ONCE="publish-$CHAIN" latido_challenge
```

Generate a fresh synthetic session. Verify the response domain and identity before preparing a claim. Use the returned signature within 900 seconds. Do not submit a second claim for the same challenge, user and UTC day.

```bash
latido_sample() {
  local fields
  fields=$(node oracle/tools/sample.ts "$ADDR" |
    curl -fsS -H 'Content-Type: application/json' --data-binary @- "$BASE/v1/attest" |
    node -e 'const a=JSON.parse(require("fs").readFileSync(0,"utf8"));
      if(a.chainId!==process.env.CHAIN || a.realmPath!==process.env.R ||
         a.user!==process.env.ADDR || a.challengeId!=="heart-demo" || a.score!==81 ||
         !/^[0-9a-f]{64}$/.test(a.sessionHash) || !/^[0-9a-f]{128}$/.test(a.signature) ||
         !Number.isSafeInteger(a.expires) || a.expires<=Date.now()/1000) process.exit(1);
      console.log(a.sessionHash,a.score,a.expires,a.signature)') || return 1
  read -r HASH SCORE EXPIRES SIG <<< "$fields"
}
latido_submit() { latido_call SubmitProof -args heart-demo -args "$HASH" -args "$SCORE" -args "$EXPIRES" -args "$SIG"; }
latido_sample && latido_submit
```

After approval of this specific claim:

```bash
PUBLISH_ONCE="publish-$CHAIN" latido_submit
gnokey query vm/qrender -data "$R:proof/$HASH" -remote "$RPC"
gnokey query vm/qrender -data "$R:user/$ADDR" -remote "$RPC"
gnokey query vm/qrender -data "$R:challenge/heart-demo" -remote "$RPC"
```

Check the committed transaction (not just the simulation) for success, height and exactly one ProofAccepted event from R. Match user, challengeID, sessionHash, score and day to ADDR, heart-demo, HASH, 81 and the UTC day of the block. Use the reported height to inspect the block timestamp:

```bash
read -r -p 'Committed block height: ' HEIGHT
curl -fsS "$RPC/block?height=$HEIGHT" | node -p 'Math.floor(Date.parse(JSON.parse(require("fs").readFileSync(0,"utf8")).result.block.header.time)/86400000)'
```

Confirm the proof page and user points. Record the two live Gnoweb links only after opening them. For the video show the synthetic recording, the oracle response, the successful transaction and the public proof page. Hide all key-management prompts. Stop the oracle after the demonstration. An ephemeral key cannot sign again after shutdown.
