import { mainnetWrites } from "./release.js";

// Only the injected extension can authorize a wallet request. The application
// never receives signing material or asks to switch networks automatically.
export function wallet(provider, network, onChange) {
  const { chainId, realmPath } = network;
  let connected = null,
    watched = false;
  function disconnect() {
    connected = null;
  }
  function changed() {
    if (!connected) return;
    disconnect();
    onChange();
  }
  async function call(method, ...args) {
    if (typeof provider?.[method] !== "function") throw Error("wallet");
    let response;
    try {
      response = await provider[method](...args);
    } catch (e) {
      response = e;
    }
    if (method === "AddEstablish" && response?.type === "ALREADY_CONNECTED")
      return;
    if (response?.status !== "success" || response.code !== 0) {
      if (response?.type === "TRANSACTION_REJECTED") throw Error("rejected");
      if (["SIGN_REJECTED", "CONNECTION_REJECTED"].includes(response?.type))
        throw Error("cancelled");
      if (method === "DoContract" && response?.data?.hash) return response.data;
      throw Error(method === "DoContract" ? "uncertain" : "wallet");
    }
    return response.data;
  }
  async function account() {
    const net = await call("GetNetwork");
    if (net?.chainId !== chainId) throw Error("network");
    const current = await call("GetAccount");
    if (current?.chainId !== chainId) throw Error("network");
    if (!/^g1[a-z0-9]{38}$/.test(current.address)) throw Error("account");
    return current.address;
  }
  async function connect() {
    await call("AddEstablish", "LATIDO", [chainId]);
    if (!watched && provider.On) {
      provider.On("changedAccount", changed);
      provider.On("changedNetwork", changed);
      watched = true;
    }
    connected = await account();
    return connected;
  }
  async function assertAccount(user) {
    if (
      !user ||
      connected !== user ||
      (await account()) !== user ||
      connected !== user
    )
      throw Error("account");
  }
  async function authorize(request) {
    await assertAccount(request.signer);
    if (!mainnetWrites) throw Error("disabled");
    const proof = await call("SignArbitrary", request);
    await assertAccount(request.signer);
    return proof;
  }
  async function submit(a) {
    await assertAccount(a.user);
    if (!mainnetWrites) throw Error("disabled");
    if (a.chainId !== chainId || a.realmPath !== realmPath)
      throw Error("network");
    if (a.expires * 1000 <= Date.now()) throw Error("expired");
    const response = await call("DoContract", {
      messages: [
        {
          type: "/vm.m_call",
          value: {
            caller: a.user,
            send: "",
            pkg_path: realmPath,
            func: "SubmitProof",
            args: [
              a.challengeId,
              a.sessionHash,
              String(a.score),
              String(a.expires),
              a.signature,
            ],
          },
        },
      ],
    });
    const hash = response?.hash;
    if (typeof hash !== "string") throw Error("uncertain");
    if (/^(0x)?[a-f0-9]{64}$/i.test(hash))
      return hash.replace(/^0x/i, "").toLowerCase();
    if (!/^[A-Za-z0-9+/]{43}=$/.test(hash)) throw Error("uncertain");
    return [...atob(hash)]
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join("");
  }
  return { connect, disconnect, authorize, submit };
}
