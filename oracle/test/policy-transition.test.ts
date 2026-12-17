import test from "node:test";
import assert from "node:assert/strict";
// Lab model without access to the cache, signatures or key material.
test("5E simulated isolation of epoch, policy, evidence and destination", () => {
  const saved = {
    c1: "same",
    identity: "evaluation-A",
    movement: "A",
    provenance: "A",
    policyVersion: "0.1.0",
    profile: "A",
    keyEpoch: "A",
    user: "A",
    challenge: "A",
    chain: "A",
    realm: "A",
  };
  const reuse = (request: typeof saved, now: number) =>
    now < 900 &&
    Object.entries(saved).every(
      ([k, v]) => request[k as keyof typeof saved] === v,
    );
  assert(reuse({ ...saved }, 899));
  assert(!reuse(saved, 900));
  for (const key of Object.keys(saved))
    assert(!reuse({ ...saved, [key]: "B" }, 899));
  // Invalidating the cache does not invalidate an earlier submission to the v1 realm.
  const stillValid = (epoch: string, block: number) =>
    epoch === saved.keyEpoch && block < 900;
  assert(stillValid("A", 899));
  assert(!stillValid("B", 899));
  assert(!stillValid("A", 900));
});
