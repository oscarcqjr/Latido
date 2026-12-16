import { test } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { createOracle } from "../src/service.ts";
import { domainFor } from "../src/domain.ts";
import { message } from "../src/session.ts";
import { user, session } from "./fixtures.ts";

test("startup rejects unknown profiles, paths and invalid checksums", () => {
  for (const profile of ["", "dev", "testnet", "gnoland-1", "__proto__"])
    assert.throws(() => createOracle({ profile }));
  for (const deployer of [
    undefined,
    user + "/x",
    user.slice(0, -1) + (user.endsWith("a") ? "b" : "a"),
  ])
    assert.throws(() => createOracle({ profile: "onyx", deployer }));
  assert.throws(() => createOracle({ deployer: user }));
});

test("one key per process, fixed domain despite HTTP input, all cross-domain substitutions fail", async () => {
  const now = 1700000000;
  const domains = [
    domainFor(),
    domainFor("onyx", user),
    domainFor("mainnet", user),
  ];
  for (const [i, profile] of ["local", "onyx", "mainnet"].entries()) {
    const app = createOracle({
      profile,
      deployer: i ? user : undefined,
      clock: () => now,
    });
    const pub = (await (await app.request("/v1/pubkey")).json()) as {
      publicKey: string;
    };
    const key = createPublicKey({
      format: "jwk",
      key: {
        kty: "OKP",
        crv: "Ed25519",
        x: Buffer.from(pub.publicKey, "hex").toString("base64url"),
      },
    });
    const post = (body: unknown) =>
      app.request("/v1/attest?profile=other&chainId=evil", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Chain-Id": "evil",
          "X-Realm-Path": "evil",
        },
        body: JSON.stringify(body),
      });
    const s = session(600, 10, now);
    assert.equal((await post({ ...s, chainId: "evil" })).status, 400);
    const response = await post(s);
    assert.equal(response.status, 200);
    const { signature, ...fields } = (await response.json()) as Parameters<
      typeof message
    >[0] & { signature: string };
    assert.equal(fields.expires, now + 900);
    assert.equal(fields.chainId, ["dev", "onyx-1", "gnoland-1"][i]);
    assert.equal(
      fields.realmPath,
      i ? "gno.land/r/" + user + "/latido" : "gno.land/r/dev/latido",
    );
    for (const [j, d] of [
      ...domains,
      { ...domains[i], realmPath: "gno.land/r/other/latido" },
    ].entries()) {
      assert.equal(
        verify(
          null,
          Buffer.from(message({ ...fields, ...d })),
          key,
          Buffer.from(signature, "hex"),
        ),
        i === j,
      );
    }
  }
});
