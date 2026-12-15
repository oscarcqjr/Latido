"""Pruebas del adaptador HTTP real sin nodos ni datos persistentes."""
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import selectors
import socket
import subprocess
import time


def exercise(port):
    now = int(time.time())
    addr = ("127.0.0.1", port)
    marker = "LATIDO-SYNTHETIC-PRIVATE"
    samples = [{"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now-600+i*10)),
                "bpm": 117+i%2} for i in range(61)]
    vector = Path(__file__).resolve().parents[2] / "docs/protocol/attestation-v1.vector.json"
    user = json.loads(vector.read_text())["shouldVerify"][0]["fields"]["user"]
    data = dict(version=1, user=user, challengeId="socket",
                source=dict(device=marker, app="test", manualEntry=False),
                start=samples[0]["t"], end=samples[-1]["t"], samples=samples)
    body = json.dumps(data).encode()

    def post(payload=body, expected=200, chunked=False, extra=None):
        conn = http.client.HTTPConnection(*addr, timeout=6)
        try:
            headers = {"Content-Type": "application/json", **(extra or {})}
            if chunked:
                payload = (payload[:11], payload[11:100], payload[100:])
            conn.request("POST", "/v1/attest", payload, headers, encode_chunked=chunked)
            res = conn.getresponse()
            raw = res.read()
            assert res.status == expected, (res.status, expected)
            assert marker.encode() not in raw and b'"bpm"' not in raw and b'"source"' not in raw
            result = json.loads(raw)
            if expected != 200:
                assert set(result) == {"error"}
                assert result["error"] in {"origin_denied", "invalid_body", "invalid_tcx",
                                           "too_large", "duplicate"}
            else:
                assert set(result) == {"chainId", "realmPath", "user", "challengeId",
                                       "score", "sessionHash", "expires", "signature"}
                assert len(result["signature"]) == 128 and len(result["sessionHash"]) == 64
                assert result["user"] == user and result["challengeId"] == "socket"
                assert result["chainId"] == "dev" and result["realmPath"] == "gno.land/r/dev/latido"
                assert result["score"] == 81 and now+900 <= result["expires"] <= time.time()+900
            return raw
        finally:
            conn.close()

    # Cuerpo incompleto con cierre de escritura y desconexión total.
    prefix = (b"POST /v1/attest HTTP/1.1\r\nHost: 127.0.0.1\r\n"
              b"Content-Type: application/json\r\nContent-Length: "
              + str(len(body)).encode() + b"\r\n\r\n")
    for half in (True, False):
        with socket.create_connection(addr, timeout=4) as sock:
            sock.sendall(prefix + body[:250])
            if half:
                sock.shutdown(socket.SHUT_WR)
                response = sock.recv(4096)
                assert marker.encode() not in response and b"signature" not in response
                assert not response or response.startswith(b"HTTP/1.1 4")
    post(body, 403, extra={"Origin": ""})
    post(body + b"\xff", 400, True)
    post(body.ljust(2_000_001), 413)
    post(body.ljust(2_000_001), 413, True)
    post(b"<bad>" + marker.encode(), 400, extra={"Content-Type": "application/xml"})

    # El primer cliente descarta el cuerpo tras recibir la confirmación.
    with socket.create_connection(addr, timeout=4) as sock:
        sock.sendall(prefix + body)
        head = http.client.HTTPResponse(sock)
        head.begin()
        assert head.status == 200
        head.close()
    first = post(body, chunked=True)
    assert post(body.ljust(2_000_000)) == first
    assert post(body.ljust(2_000_000), chunked=True) == first
    assert post(body.replace(b'"socket"', b'"other"'), 409)
    fresh = body.replace(b'"bpm": 117', b'"bpm": 119')
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(lambda i: post(fresh, chunked=bool(i%2)), range(6)))
    assert len(set(results)) == 1 and results[0] != first
    assert post() == first


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Se requieren aserciones")
    with subprocess.Popen(["node", "src/start.ts", "--ephemeral"],
                          cwd=Path(__file__).resolve().parents[1],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as server:
        try:
            with selectors.DefaultSelector() as sel:
                sel.register(server.stdout, selectors.EVENT_READ)
                assert sel.select(timeout=10)
            line = server.stdout.readline()
            assert line.strip().isdigit(), "No se pudo iniciar el oráculo local"
            port = int(line)
            exercise(port)
        finally:
            server.terminate()
            try:
                out, err = server.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                out, err = server.communicate()
        assert not out and not err, "Salida inesperada del adaptador HTTP"
        print("OK sockets, límites, abortos, reintentos, concurrencia, privacidad y recuperación")
