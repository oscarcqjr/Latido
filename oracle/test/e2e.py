"""Nodo real temporal. Reutiliza el entorno local de la integración 3F."""
import http.client
import datetime
import socket
from functools import partial
import json
from pathlib import Path
import re
import selectors
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "realm/latido/tests"))
import integration as local


def block_day(tmp, output):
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
            header = json.load(response)["result"]["block"]["header"]
    assert int(header["height"]) == int(height)
    stamp = datetime.datetime.fromisoformat(header["time"].replace("Z", "+00:00"))
    return str(int(stamp.timestamp()) // 86400)


def exercise(tmp, _, owner, _signer, call, query):
    with subprocess.Popen(["node", "src/start.ts", "--ephemeral"], cwd=ROOT / "oracle",
                          stdout=subprocess.PIPE, text=True) as server:
        try:
            with selectors.DefaultSelector() as sel:
                sel.register(server.stdout, selectors.EVENT_READ)
                assert sel.select(timeout=10), "Tiempo agotado al iniciar el oráculo"
            port = int(server.stdout.readline())

            def request(method, path, body=None, headers=None):
                conn = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                try:
                    conn.request(method, path, body, headers or {"Content-Type": "application/json"})
                    res = conn.getresponse()
                    assert res.status == 200, res.status
                    return json.loads(res.read())
                finally:
                    conn.close()

            key = request("GET", "/v1/pubkey")["publicKey"]
            call("SetOracleKey", key)
            now = int(time.time())
            call("CreateChallenge", "demo", "Demo", now + 1800)
            samples = [{"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now-600+i*10)),
                        "bpm": 80+i%2} for i in range(61)]
            body = json.dumps(dict(version=1, user=owner, challengeId="demo",
                                   source=dict(device="Synthetic", app="", manualEntry=False),
                                   start=samples[0]["t"], end=samples[-1]["t"], samples=samples))
            call("CreateChallenge", "tcx", "TCX", now + 1800)
            points = "".join(
                f'<Trackpoint><Time>{p["t"][:-1]}.750Z</Time>'
                f'<HeartRateBpm><Value>{p["bpm"]+2}</Value></HeartRateBpm></Trackpoint>'
                for p in samples)
            xml = ('<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" '
                   'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Activities><Activity>'
                   f'<Lap><Track>{points}</Track></Lap>'
                   '<Creator xsi:type="Device_t"><Name>Synthetic</Name></Creator>'
                   '</Activity></Activities></TrainingCenterDatabase>')
            cases = [("demo", body, None), ("tcx", xml, {"Content-Type": "application/xml",
                     "X-User": owner, "X-Challenge-Id": "tcx"})]
            for count, (challenge, payload, headers) in enumerate(cases, 1):
                proof = request("POST", "/v1/attest", payload, headers)
                assert request("POST", "/v1/attest", payload, headers) == proof
                assert proof["score"] == 81 and proof["user"] == owner
                assert proof["chainId"] == "dev" and proof["realmPath"] == local.PKG
                assert proof["challengeId"] == challenge
                assert now+900 <= proof["expires"] <= int(time.time())+900
                args = [challenge, proof["sessionHash"], 81, proof["expires"], proof["signature"]]
                out = call("SubmitProof", *args)
                events = json.loads(re.search(r"EVENTS:\s+(.*)", out)[1])
                event, = [e for e in events if e.get("type") == "ProofAccepted"]
                assert event["pkg_path"] == local.PKG
                attrs = event["attrs"]
                expected = dict(user=owner, challengeID=challenge, score="81",
                                sessionHash=args[1], day=block_day(tmp, out))
                assert len(attrs) == len(expected)
                assert {a["key"]: a["value"] for a in attrs} == expected
                replay = call("SubmitProof", *args, failure="session already claimed")
                assert "ProofAccepted" not in replay
                assert local.number(query("ProofCount()")) == count
                assert local.number(query(f'PointsOf("{owner}")')) == 81*count
                print(challenge, "OK HTTP → SubmitProof → ProofAccepted × 1, 81 puntos, replay rechazado")
        finally:
            server.terminate()
            try:
                server.wait(5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Se requieren aserciones")
    # Solo se sustituye la carga de trabajo del benchmark, sin simular RPC ni firmas.
    with tempfile.TemporaryDirectory() as tmp, patch.object(local, "benchmark", partial(exercise, Path(tmp))):
        local.integration(Path(tmp), instrumented=False, sizes=[1])
