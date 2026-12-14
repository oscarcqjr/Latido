"""Run with python3. Only uses a temporary local gnodev and disposable accounts."""
import base64
import datetime
import http.client
import json
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

REALM = Path(__file__).resolve().parents[1]
PKG = "gno.land/r/dev/latido"
PROXY = "gno.land/r/dev/intermediary"
KEY = "62928104a626388bf4f4a1d42c020667b3ccfadbde636e787fa017aad593e9b4"

ROOT = REALM.parents[1]
FORWARD = {
    "SetOracleKey": 'latido.SetOracleKey(cross(cur), "' + "ab"*32 + '")',
    "CreateChallenge": 'latido.CreateChallenge(cross(cur), "proxy", "Proxy", 4102444800)',
    "SetChallengeActive": 'latido.SetChallengeActive(cross(cur), "race", false)',
}

PROBE = """package latido
import "strconv"

func Probe(cur realm) string {
    return chainID()+"|"+cur.PkgPath()+"|"+cur.Previous().Address().String()+"|"+strconv.FormatInt(blockTime(),10)
}

func Rollback(cur realm) {
    oracleKey = nil
    delete(challenges, "race")
    panic("rollback control")
}
"""


def test_import(tmp):
    shutil.copyfile(ROOT / "gnowork.toml", tmp / "gnowork.toml")
    shutil.copytree(ROOT / "package/pulseattest", tmp / "pulseattest")
    target = tmp / "latido"
    shutil.copytree(REALM, target, ignore=shutil.ignore_patterns("tests"))
    vector = json.loads((ROOT / "docs/protocol/attestation-v1.vector.json").read_text())
    cases = vector["shouldVerify"]
    assert cases
    lines = ['package latido', 'import "testing"', 'func TestFrozenImport(t *testing.T) {']
    for case in cases:
        fields = case["fields"]
        args = [vector["oraclePublicKeyHex"], fields["chainId"], fields["realmPath"],
                fields["challengeId"], fields["user"], fields["sessionHash"],
                fields["score"], fields["expires"], case["message"], case["signatureHex"]]
        lines.append("checkImportedVector(t, " + ", ".join(map(json.dumps, args)) + ")")
    (target / "frozen_test.gno").write_text("\n".join(lines + ["}", ""]))
    result = subprocess.run(["gno", "test", "-v", "-run", "TestFrozenImport", "."],
                            cwd=target, timeout=60, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    assert result.returncode == 0 and "PASS: TestFrozenImport" in result.stdout, result.stdout
    print("Firmas válidas desde el JSON congelado:", len(cases), flush=True)


def workspace(tmp, instrumented):
    work = tmp / "workspace"
    work.mkdir()
    shutil.copyfile(ROOT / "gnowork.toml", work / "gnowork.toml")
    target = work / "latido"
    target.mkdir()
    for src in [REALM / "gnomod.toml", *REALM.glob("*.gno")]:
        if not src.name.endswith("_test.gno"):
            shutil.copyfile(src, target / src.name)
    if instrumented:
        (target / "probe.gno").write_text(PROBE)
    proxy = work / "intermediary"
    proxy.mkdir()
    (proxy / "gnomod.toml").write_text(f'module = "{PROXY}"\ngno = "0.9"\n')
    functions = ["package intermediary", f'import "{PKG}"']
    for name, action in FORWARD.items():
        functions.append(f'func Forward{name}(cur realm) {{ {action} }}')
        (tmp / (name.lower() + ".gno")).write_text(
            f'package main\nimport "{PKG}"\nfunc main(cur realm) {{ {action} }}\n')
    (proxy / "proxy.gno").write_text("\n".join(functions) + "\n")
    return work


def number(value):
    return int.from_bytes(base64.b64decode(value.get("N", "")), "little", signed=True)


def stop_node(node):
    node.terminate()
    try:
        node.wait(timeout=10)
    except subprocess.TimeoutExpired:
        node.kill()
        node.wait()


def integration(tmp, instrumented):
    work = workspace(tmp, instrumented)
    remote = "unix://" + str(tmp / "node.sock")
    password = secrets.token_hex(20) + "\n"
    home = str(tmp / "home")

    def cli(*args, failure=None):
        n = 2 if args[0] == "maketx" else 1
        p = subprocess.run(["gnokey", *args[:n], "-home", home, "-remote", remote,
                            "-insecure-password-stdin", *args[n:]],
                           input=password * 2, text=True, cwd=tmp, timeout=20,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if failure:
            assert p.returncode and "deliver transaction failed" in p.stdout, p.stdout
            assert failure in p.stdout, p.stdout
        else:
            assert not p.returncode, p.stdout
        return p.stdout

    def new(name):
        return re.search(r"addr: (g1\w+)", cli("add", "-nobackup", name))[1]

    owner, other = new("owner"), new("other")

    def query(expr):
        raw = cli("query", "-data", PKG+"."+expr, "vm/qeval_json")
        return json.loads(raw.split("data: ", 1)[1])["results"][0]

    def snapshot():
        # Compare the persisted references (including hashes) as structured
        # data. This includes the entire map, even unexpected additional IDs.
        state = {expr: query(expr) for expr in ("admin", "oracleKey", "challenges")}
        assert state["challenges"]["V"]["Hash"]
        assert state["oracleKey"]["V"]["Base"]["Hash"]
        return state

    def challenge(name):
        fields = [query(f'challenges["{name}"].{attr}') for attr in ("ID", "Name", "Active", "Expires", "CreatedAt")]
        return (fields[0]["V"]["value"], fields[1]["V"]["value"],
                bool(number(fields[2])), number(fields[3]), number(fields[4]))

    def timestamp(output):
        height = re.search(r"HEIGHT:\s+(\d+)", output)[1]
        rpc = http.client.HTTPConnection("localhost", timeout=5)
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(5)
            sock.connect(str(tmp / "node.sock"))
            rpc.sock = sock
            body = json.dumps({"jsonrpc": "2.0", "id": "time", "method": "block",
                               "params": {"height": height}})
            rpc.request("POST", "/", body, {"Content-Type": "application/json"})
            with rpc.getresponse() as response:
                result = json.load(response)
        header = result["result"]["block"]["header"]
        assert int(header["height"]) == int(height)
        return int(datetime.datetime.fromisoformat(header["time"].replace("Z", "+00:00")).timestamp())

    def call(fn, *args, who="owner", failure=None, via="direct"):
        before = snapshot() if failure else None
        opts = ["-gas-fee", "1000000ugnot", "-gas-wanted", "10000000", "-simulate", "skip"]
        if via == "run":
            out = cli("maketx", "run", *opts, who, str(tmp / (fn.lower() + ".gno")), failure=failure)
        else:
            pkg, method = (PROXY, "Forward"+fn) if via == "proxy" else (PKG, fn)
            params = [v for arg in args for v in ("-args", str(arg))]
            out = cli("maketx", "call", *opts, "-pkgpath", pkg, "-func", method,
                      *params, who, failure=failure)
        if failure:
            assert before == snapshot(), (fn, "persistent state changed")
        print(who, via, fn, failure or "OK", flush=True)
        return out

    def exercise():
        assert query("admin")["V"]["value"] == owner
        if instrumented:
            out = call("Probe")
            assert f"dev|{PKG}|{owner}|{timestamp(out)}" in out, out
        call("SetOracleKey", KEY)
        encoded = "".join(f"\\x{b:02x}" for b in bytes.fromhex(KEY))
        assert number(query(f'string(oracleKey) == "{encoded}"')) == 1
        call("SetOracleKey", "ab"*32, who="other", failure="admin required")
        call("SetOracleKey", "zz"*32, failure="invalid public key hex")
        call("SetOracleKey", KEY[:-1], failure="expected 64 hex")
        expires = int(time.time()) + 3600
        call("CreateChallenge", "race", "Race", expires, who="other", failure="admin required")
        out = call("CreateChallenge", "race", "Race|One", expires)
        first = challenge("race")
        assert first == ("race", "Race|One", True, expires, timestamp(out)), (first, timestamp(out))
        out = call("CreateChallenge", "other", "Two", expires+1)
        second = challenge("other")
        assert second == ("other", "Two", True, expires+1, timestamp(out))
        call("CreateChallenge", "race", "Other", expires, failure="duplicate challenge")
        call("CreateChallenge", "-bad", "Race", expires, failure="invalid challenge")
        call("CreateChallenge", "empty", "", expires, failure="invalid challenge")
        call("CreateChallenge", "bad", "Race", 1, failure="expiration must")
        call("SetChallengeActive", "unknown", "false", failure="unknown challenge")
        call("SetChallengeActive", "race", "false", who="other", failure="admin required")
        for fn in FORWARD:
            for via in ("proxy", "run"):
                call(fn, via=via, failure="invalid non-origin call")
        if instrumented:
            call("Rollback", failure="rollback control")
        call("SetChallengeActive", "race", "false")
        assert challenge("race") == (*first[:2], False, *first[3:])
        call("SetChallengeActive", "race", "true", who="other", failure="admin required")
        call("SetChallengeActive", "race", "true")
        assert challenge("race") == first and challenge("other") == second

        deadline = int(time.time()) + 6
        call("CreateChallenge", "edge", "Edge", deadline)
        call("CreateChallenge", "late", "Late", deadline)
        call("SetChallengeActive", "edge", "false")
        out = call("SetChallengeActive", "edge", "true")
        assert timestamp(out) < deadline
        call("SetChallengeActive", "edge", "false")
        # The header time is derived from the previous commit's votes.
        # Advance the local chain after each wait, then check the actual
        # failure block by height, not the clock at submission.
        time.sleep(max(0, deadline - time.time()))
        call("SetChallengeActive", "edge", "false")
        out = call("SetChallengeActive", "edge", "true", failure="challenge expired")
        assert timestamp(out) == deadline, (timestamp(out), time.time(), deadline)
        print("Expiración exacta verificada en el bloque:", deadline, flush=True)
        time.sleep(max(0, deadline+1 - time.time()))
        call("SetChallengeActive", "edge", "false")
        out = call("SetChallengeActive", "edge", "true", failure="challenge expired")
        assert timestamp(out) > deadline
        out = call("SetChallengeActive", "late", "false")
        assert timestamp(out) > deadline
        assert challenge("late")[2:4] == (False, deadline)
        assert challenge("edge")[2:4] == (False, deadline)
        assert challenge("race") == first and challenge("other") == second

    with (tmp / "node.log").open("w+") as log:
        node = subprocess.Popen(["gnodev", "local", "-home", home, "-no-watch", "-no-web",
                                 "-no-examples", "-node-rpc-listener", remote, "-deploy-key", owner,
                                 "-add-account", owner, "-add-account", other],
                                cwd=work, stdout=log, stderr=log)
        try:
            for _ in range(200):
                if node.poll() is not None:
                    log.seek(0)
                    raise RuntimeError(re.sub(r"mnemonic=.*", "", log.read())[-1500:])
                if (tmp / "node.sock").exists():
                    try:
                        query("admin")
                        break
                    except AssertionError as err:
                        if "502" not in str(err) and "package not found" not in str(err):
                            raise
                time.sleep(.1)
            else:
                raise TimeoutError("gnodev")
            exercise()
        finally:
            stop_node(node)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Python assertions must be enabled")
    for command in ("gno", "gnodev", "gnokey"):
        if not shutil.which(command):
            raise RuntimeError(f"Falta {command} en PATH")
    version = subprocess.check_output(["gno", "version"], text=True).strip()
    if version != "gno version: v1.8.1":
        raise RuntimeError(f"Se requiere Gno v1.8.1. Versión detectada: {version}")
    with tempfile.TemporaryDirectory() as directory:
        test_import(Path(directory))
    for instrumented in (False, True):
        print("Realm instrumentado" if instrumented else "Realm original", flush=True)
        with tempfile.TemporaryDirectory() as directory:
            integration(Path(directory), instrumented)
