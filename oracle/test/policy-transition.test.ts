import test from "node:test";
import assert from "node:assert/strict";
// Modelo de laboratorio sin uso de la caché, firmas ni material de clave.
test("5E simulación de aislamiento de época, política, evidencia y destino", () => {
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
  // Invalidar la caché no invalida una entrega anterior en el realm v1.
  const stillValid = (epoch: string, block: number) =>
    epoch === saved.keyEpoch && block < 900;
  assert(stillValid("A", 899));
  assert(!stillValid("B", 899));
  assert(!stillValid("A", 900));
});
