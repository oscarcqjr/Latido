import { bech32Verify } from "../../docs/protocol/check/lib.mjs";

export function domainFor(profile = "local", deployer?: string) {
  if (profile === "local" && deployer === undefined)
    return Object.freeze({
      chainId: "dev",
      realmPath: "gno.land/r/dev/latido",
    });
  if (profile !== "onyx" && profile !== "mainnet")
    throw Error("Invalid LATIDO_PROFILE or unexpected deployer");
  if (
    !deployer ||
    !/^g1[a-z0-9]{38}$/.test(deployer) ||
    !bech32Verify(deployer)
  )
    throw Error("Invalid LATIDO_DEPLOYER");
  return Object.freeze({
    chainId: profile === "onyx" ? "onyx-1" : "gnoland-1",
    realmPath: "gno.land/r/" + deployer + "/latido",
  });
}
