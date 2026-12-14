"""Run with python3. Only uses a temporary local gnodev and disposable accounts."""
import argparse
import base64
import datetime
import http.client
import json
import re
import secrets
import shutil
import socket
import statistics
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
    # This version of gno test has no shuffle flag. Invoke the unit tests
    # in both directions in one VM with a pre-existing index entry.
    tests = sorted(name for path in target.glob("*_test.gno")
                   for name in re.findall(r"^func (Test\w+)\(t \*testing.T\)", path.read_text(), re.M))
    assert "TestVerifyLimits" in tests
    lines.append('challengeIndex[1] = "sentinel"')
    for name in tests + tests[::-1]:
        lines.append(f"{name}(t)")
        lines.append('if len(challengeIndex) != 1 || challengeIndex[1] != "sentinel" {'
                     f't.Fatal("index leak in {name}")' + '}')
    (target / "frozen_test.gno").write_text("\n".join(lines + ["}", ""]))
    result = subprocess.run(["gno", "test", "-v", "-run", "TestFrozenImport", "."],
                            cwd=target, timeout=60, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    assert result.returncode == 0 and "PASS: TestFrozenImport" in result.stdout, result.stdout
    print("Pruebas en orden alfabético e inverso:", len(tests), flush=True)
    print("Firmas válidas desde el JSON congelado:", len(cases), flush=True)


class DayChanged(Exception):
    """Retry the same-day assertions on a fresh node after a real UTC boundary."""


def workspace(tmp, instrumented, direct_args):
    work = tmp / "workspace"
    work.mkdir()
    shutil.copyfile(ROOT / "gnowork.toml", work / "gnowork.toml")
    shutil.copytree(ROOT / "package/pulseattest", work / "pulseattest",
                    ignore=shutil.ignore_patterns("*_test.gno", "README.md", ".gitkeep"))
    target = work / "latido"
    target.mkdir()
    for src in [REALM / "gnomod.toml", *REALM.glob("*.gno")]:
        if not src.name.endswith("_test.gno"):
            shutil.copyfile(src, target / src.name)
    if instrumented:
        (target / "probe.gno").write_text(PROBE)
        # Duplicate the real entry point only in this temporary module. The
        # unique panic must be reached after both recordProof and chain.Emit.
        source = target / "proof.gno"
        code = source.read_text()
        start = code.index("func SubmitProof(")
        body = code[start:code.index("\n}", start)]
        assert body.index("recordProof(p)") < body.index('chain.Emit("ProofAccepted"')
        rollback = body.replace("func SubmitProof(", "func RollbackProof(", 1)
        source.write_text(code + "\n" + rollback + """
    if proofs[sessionHash].Number != 1 || proofIndex[1] != sessionHash ||
        userIndex[user+":1"] != sessionHash || !HasProof(user, challengeID) ||
        lastClaim[user+":"+challengeID] != p.Day ||
        activities[user] != (activity{int64(score), 1, 1, p.Day}) {
        panic("incomplete proof writes")
    }
    panic("rollback after claim emission")
}
""")
    proxy = work / "intermediary"
    proxy.mkdir()
    (proxy / "gnomod.toml").write_text(f'module = "{PROXY}"\ngno = "0.9"\n')
    functions = ["package intermediary", f'import "{PKG}"']
    arguments = ", ".join(map(json.dumps, direct_args))
    forward = dict(FORWARD, SubmitProof=f"latido.SubmitProof(cross(cur), {arguments})")
    for name, action in forward.items():
        functions.append(f'func Forward{name}(cur realm) {{ {action} }}')
        (tmp / (name.lower() + ".gno")).write_text(
            f'package main\nimport "{PKG}"\nfunc main(cur realm) {{ {action} }}\n')
    (proxy / "proxy.gno").write_text("\n".join(functions) + "\n")
    return work


def number(value):
    return int.from_bytes(base64.b64decode(value.get("N", "")), "little", signed=True)


def scalar(field, typ):
    # Amino omits default numeric bytes. Check the type before treating an
    # omitted N as zero (including false).
    assert field["T"] == {"@type": "/gno.PrimitiveType", "value": str(typ)}, field
    if typ == 16:
        value = field.get("V")
        if value is None:
            return ""
        assert value["@type"] == "/gno.StringValue", field
        return value.get("value", "")
    assert "V" not in field, field
    if "N" in field:
        assert len(base64.b64decode(field["N"], validate=True)) == 8, field
    n = number(field)
    if typ == 4:
        assert n in (0, 1), field
        return bool(n)
    return n


def check_daily_result(first_day, attempt_day, success):
    if attempt_day > first_day and success:
        raise DayChanged((first_day, attempt_day))
    assert attempt_day == first_day and not success, (first_day, attempt_day, success)


def stop_node(node):
    node.terminate()
    try:
        node.wait(timeout=10)
    except subprocess.TimeoutExpired:
        node.kill()
        node.wait()


def benchmark(sizes, owner, signer, call, query):
    """Real transactions on the original realm. Report JSON lines to stdout."""
    def page(expr, expected):
        samples = []
        for _ in range(3):
            start = time.perf_counter_ns()
            result = query(expr)
            samples.append((time.perf_counter_ns() - start) / 1_000_000)
            assert int(result["V"]["Length"]) == expected, (expr, result)
        return round(statistics.median(samples), 2)

    def gas(output):
        return int(re.search(r"GAS USED:\s+(\d+)", output)[1])

    for start in range(1, sizes[-1]+1, 50):
        expiry = int(time.time()) + 900
        batch = [["dev", PKG, f"test-{i:08d}", owner, f"{i:064x}", 85, expiry]
                 for i in range(start, min(start+50, sizes[-1]+1))]
        signed = json.loads(subprocess.check_output(["node", str(signer)], text=True,
                                                    input=json.dumps(batch), timeout=10))
        call("SetOracleKey", signed["key"])
        for i, (row, sig) in enumerate(zip(batch, signed["signatures"], strict=True), start):
            _, _, cid, _, digest, score, until = row
            created = call("CreateChallenge", cid, "Test", until)
            accepted = call("SubmitProof", cid, digest, score, until, sig)
            if i not in sizes:
                continue
            assert number(query("ProofCount()")) == i
            assert number(query("ChallengeCount()")) == i
            assert number(query(f'PointsOf("{owner}")')) == 85*i
            offset = max(0, i-50)
            n = min(i, 50)
            print(json.dumps({
                "records": i, "create_gas": gas(created), "submit_gas": gas(accepted),
                "submit_bytes_delta": int(re.search(r"STORAGE DELTA:\s+(-?\d+)", accepted)[1]),
                "last_ms": page(f"History({i-1},1)", 1),
                "first_page_ms": page("History(0,50)", n),
                "last_page_ms": page(f"History({offset},50)", n),
                "user_page_ms": page(f'HistoryOf("{owner}",{offset},50)', n),
                "challenges_ms": page(f"Challenges({offset},50)", n),
            }), flush=True)


def integration(tmp, instrumented, sizes=None):
    remote = "unix://" + str(tmp / "node.sock")
    password = secrets.token_hex(20) + "\n"
    home = str(tmp / "home")

    def cli(*args, failure=None, same_day=None):
        n = 2 if args[0] == "maketx" else 1
        p = subprocess.run(["gnokey", *args[:n], "-home", home, "-remote", remote,
                            "-insecure-password-stdin", *args[n:]],
                           input=password * 2, text=True, cwd=tmp, timeout=20,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if same_day is not None:
            check_daily_result(same_day, timestamp(p.stdout) // 86400, p.returncode == 0)
        if failure:
            assert p.returncode and "deliver transaction failed" in p.stdout, p.stdout
            assert failure in p.stdout, p.stdout
        else:
            assert not p.returncode, p.stdout
        return p.stdout

    def new(name):
        return re.search(r"addr: (g1\w+)", cli("add", "-nobackup", name))[1]

    owner, other = new("owner"), new("other")

    expires = int(time.time()) + 900
    a, b, c = ("a"*64, "b"*64, "c"*64)
    cases = [
        ["dev", PKG, "race", other, a, 70, expires],
        ["dev", PKG, "other", other, a, 70, expires],
        ["dev", PKG, "race", owner, a, 70, expires],
        ["dev", PKG, "race", other, b, 85, expires],
        ["dev", PKG, "other", other, b, 100, expires],
        ["dev", PKG, "race", owner, c, 85, expires],
        ["other", PKG, "race", other, a, 70, expires],
        ["dev", PROXY, "race", other, a, 70, expires],
        ["dev", PKG, "race", other, a, 70, 1],
    ]
    signer = REALM / "tests/sign.mjs"
    data = json.loads(subprocess.check_output(["node", str(signer)], text=True,
                                              input=json.dumps(cases), timeout=10))
    sig = data["signatures"]
    work = workspace(tmp, instrumented, [cases[5][2], *cases[5][4:], sig[5]])

    def results(expr):
        raw = cli("query", "-data", PKG+"."+expr, "vm/qeval_json")
        return json.loads(raw.split("data: ", 1)[1])["results"]

    def query(expr):
        result, = results(expr)
        return result

    def lookup(kind, key, expected=None):
        method, schema = {
            "Challenge": ("ChallengeByID", (16, 16, 4, 1024, 1024)),
            "Proof": ("ProofByHash", (32, 16, 16, 16, 32, 1024)),
        }[kind]
        record, found = results(f"{method}({json.dumps(key)})")
        assert record["T"]["ID"] == PKG + "." + kind, record
        assert scalar(found, 4) is (expected is not None), found
        value = record["V"]
        if value["@type"] == "/gno.RefValue":
            raw = cli("query", "-data", value["ObjectID"], "vm/qobject_json")
            obj = json.loads(raw.split("data: ", 1)[1])
            assert obj["objectid"] == value["ObjectID"]
            value = obj["value"]
        assert value["@type"] == "/gno.StructValue", value
        actual = tuple(scalar(field, typ) for field, typ in zip(value["Fields"], schema, strict=True))
        if expected is None:
            expected = tuple({16: "", 4: False}.get(typ, 0) for typ in schema)
        assert actual == expected, (method, key, actual, expected)

    def snapshot():
        # Compare the persisted references (including hashes) as structured
        # data. This includes the entire map, even unexpected additional IDs.
        maps = ("challenges", "challengeIndex", "proofs", "proofIndex", "userIndex",
                "lastClaim", "activities")
        names = ("admin", "oracleKey", *maps)
        types = ("address", "[]byte", "map[string]Challenge", "map[int]string",
                 "map[string]Proof", "map[int]string", "map[string]string",
                 "map[string]int64", "map[string]activity")
        expr = f'func() ({",".join(types)}) {{ return {",".join(names)} }}()'
        state = dict(zip(names, results(expr), strict=True))
        for name in maps:
            assert state[name]["V"]["Hash"], name
        if "V" in state["oracleKey"]:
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

    def call(fn, *args, who="owner", failure=None, via="direct", same_day=None):
        before = snapshot() if failure else None
        opts = ["-gas-fee", "1000000ugnot", "-gas-wanted", "50000000", "-simulate", "skip"]
        if via == "run":
            out = cli("maketx", "run", *opts, who, str(tmp / (fn.lower() + ".gno")), failure=failure)
        else:
            pkg, method = (PROXY, "Forward"+fn) if via == "proxy" else (PKG, fn)
            params = [v for arg in args for v in ("-args", str(arg))]
            out = cli("maketx", "call", *opts, "-pkgpath", pkg, "-func", method,
                      *params, who, failure=failure, same_day=same_day)
        if failure:
            assert before == snapshot(), (fn, "persistent state changed")
        if not sizes:
            print(who, via, fn, failure or "OK", flush=True)
        return out

    def render(route):
        return cli("query", "-data", PKG+":"+route, "vm/qrender")

    def proof_cases(suffix):
        def submit(i, failure=None, who=None, same_day=None, **changes):
            _, _, challenge_id, user, digest, score, expiry = cases[i]
            args = dict(challengeID=challenge_id, sessionHash=digest, score=score,
                        expires=expiry, signature=sig[i])
            args.update(changes)
            out = call("SubmitProof", *args.values(), who=who or ("other" if user == other else "owner"),
                       failure=failure, same_day=same_day)
            if failure:
                assert "ProofAccepted" not in out
            else:
                events = json.loads(re.search(r"EVENTS:\s+(.*)", out)[1])
                accepted = [e for e in events if e.get("type") == "ProofAccepted"]
                assert len(accepted) == 1 and accepted[0]["pkg_path"] == PKG
                attrs = accepted[0]["attrs"]
                expected = {"user": user, "challengeID": challenge_id, "sessionHash": digest,
                            "score": str(score), "day": str(timestamp(out) // 86400)}
                assert len(attrs) == len(expected)
                assert {a["key"]: a["value"] for a in attrs} == expected
                print("ProofAccepted verificado. Gas", re.search(r"GAS USED:\s+(\d+)", out)[1])

                return int(expected["day"])

        invalid = "invalid signature"
        submit(0, invalid)
        call("SetOracleKey", data["key"])
        # Both relays use the exact signed arguments later accepted by submit(5).
        for via in ("proxy", "run"):
            result = call("SubmitProof", via=via, failure="invalid non-origin call")
            assert "ProofAccepted" not in result
        for i in (6, 7):
            submit(i, invalid)
        submit(0, invalid, who="owner")
        submit(0, invalid, challengeID="other")
        submit(0, invalid, score=71)
        submit(0, invalid, sessionHash=b)
        submit(0, invalid, expires=expires+1)
        submit(0, invalid, signature="z"*128)
        submit(0, invalid, signature=sig[0][:-1])
        submit(0, "invalid score", score=69)
        submit(0, "invalid score", score=101)
        submit(0, "invalid session hash", sessionHash=a.upper())
        submit(0, "invalid session hash", sessionHash=a[:-1])
        submit(0, "unknown challenge", challengeID="missing")
        submit(0, "challenge expired", challengeID="expired"+suffix)

        submit(8, "attestation expired")
        call("SetChallengeActive", "race", "false")
        submit(0, "inactive challenge")
        call("SetChallengeActive", "race", "true")
        assert number(query("ProofCount()")) == 0
        if instrumented:
            out = call("RollbackProof", "race", a, 70, expires, sig[0], who="other",
                       failure="rollback after claim emission")
            assert json.loads(re.search(r"EVENTS:\s+(.*)", out)[1]) == []
            lookup("Proof", a)
            assert number(query("ProofCount()")) == 0
            assert not number(query(f'HasProof("{other}", "race")'))
        day = submit(0)
        lookup("Proof", a, (1, other, "race", a, 70, day))
        submit(0, "session already claimed")
        submit(1, "session already claimed")
        submit(2, "session already claimed")
        submit(3, "daily limit", same_day=day)
        second_day = submit(4)
        assert second_day >= day
        if second_day > day:
            raise DayChanged((day, second_day))
        lookup("Proof", b, (2, other, "other", b, 100, second_day))
        last_day = submit(5)
        lookup("Proof", c, (3, owner, "race", c, 85, last_day))
        assert number(query("ProofCount()")) == 3
        for user, count, points in [(other, 2, 170), (owner, 1, 85)]:
            assert number(query(f'ProofCountOf("{user}")')) == count
            assert number(query(f'PointsOf("{user}")')) == points
            assert number(query(f'StreakOf("{user}")')) == 1
            assert number(query(f'HasProof("{user}", "race")')) == 1
        assert number(query(f'HasProof("{owner}", "other")')) == 0
        assert number(query('History(1, 50)[0].Number')) == 2
        assert query(f'HistoryOf("{owner}", 0, 1)[0].SessionHash')["V"]["value"] == c
        lookup("Proof", "d"*64)
        home_page = render("")
        assert "3 pruebas aceptadas" in home_page and "/r/dev/latido:proof/"+a in home_page
        assert "Vencido" in render("challenge/expired"+suffix)
        assert "Race&#124;One" in render("challenge/race")
        assert "170 puntos" in render("user/"+other)
        assert a in render("proof/"+a)
        assert "Página no encontrada" in render("proof/invalid")
        assert "Página no encontrada" in render("challenge/<bad>")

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
        lookup("Challenge", "race", first)
        lookup("Challenge", "missing")
        lookup("Proof", "d"*64)
        assert first == ("race", "Race|One", True, expires, timestamp(out)), (first, timestamp(out))
        out = call("CreateChallenge", "other", "Two", expires+1)
        second = challenge("other")
        lookup("Challenge", "other", second)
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

        for attempt in range(3):
            if check_boundary(str(attempt)):
                break
        else:
            raise AssertionError("No se obtuvo el bloque exacto de expiración")
        assert challenge("race") == first and challenge("other") == second
        proof_cases(str(attempt))

    def check_boundary(suffix):
        edge, late = "edge"+suffix, "late"+suffix
        deadline = int(time.time()) + 7
        call("CreateChallenge", edge, "Edge", deadline)
        call("CreateChallenge", late, "Late", deadline)
        call("CreateChallenge", "expired"+suffix, "Expired", deadline)
        call("SetChallengeActive", edge, "false")
        out = call("SetChallengeActive", edge, "true")
        assert timestamp(out) < deadline
        call("SetChallengeActive", edge, "false")
        # The header time is derived from the previous commit's votes.
        # Advance the local chain after each wait, then check the actual
        # failure block by height, not the clock at submission.
        time.sleep(max(0, deadline - time.time()))
        call("SetChallengeActive", edge, "false")
        out = call("SetChallengeActive", edge, "true", failure="challenge expired")
        actual = timestamp(out)
        if actual > deadline:
            print("Bloque tardío", actual, "objetivo", deadline, flush=True)
            return False
        assert actual == deadline
        print("Expiración exacta verificada en el bloque:", deadline, flush=True)
        time.sleep(max(0, deadline+1 - time.time()))
        call("SetChallengeActive", edge, "false")
        out = call("SetChallengeActive", edge, "true", failure="challenge expired")
        assert timestamp(out) > deadline
        out = call("SetChallengeActive", late, "false")
        assert timestamp(out) > deadline
        assert challenge(late)[2:4] == (False, deadline)
        assert challenge(edge)[2:4] == (False, deadline)
        return True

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
            if sizes:
                benchmark(sizes, owner, signer, call, query)
            else:
                exercise()
        finally:
            stop_node(node)


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Python assertions must be enabled")
    for command in ("gno", "gnodev", "gnokey", "node"):
        if not shutil.which(command):
            raise RuntimeError(f"Falta {command} en PATH")
    version = subprocess.check_output(["gno", "version"], text=True).strip()
    if version != "gno version: v1.8.1":
        raise RuntimeError(f"Se requiere Gno v1.8.1. Versión detectada: {version}")
    parser = argparse.ArgumentParser()
    parser.add_argument("--benchmark", nargs="+", type=int, metavar="N",
                        help="Medir el estado tras N aceptaciones, en orden creciente")
    sizes = parser.parse_args().benchmark
    if sizes:
        if sizes[0] < 1 or sizes != sorted(set(sizes)):
            parser.error("Los tamaños deben ser positivos y estrictamente crecientes")
        with tempfile.TemporaryDirectory() as directory:
            integration(Path(directory), False, sizes)
        raise SystemExit(0)
    with tempfile.TemporaryDirectory() as directory:
        test_import(Path(directory))
    for instrumented in (False, True):
        print("Realm instrumentado" if instrumented else "Realm original", flush=True)
        for attempt in range(2):
            try:
                with tempfile.TemporaryDirectory() as directory:
                    integration(Path(directory), instrumented)
                break
            except DayChanged as boundary:
                if attempt:
                    raise
                print("Cambio de día UTC confirmado, se repite en un nodo limpio", boundary)
