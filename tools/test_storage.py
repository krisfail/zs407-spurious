"""Exercise the local storage API without touching project data or radio hardware."""
import json
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from unittest.mock import patch
from urllib.parse import quote

import app_storage as storage
from rsp1b_deviation import Meter, ThreadingHTTPServer


def check(server, root):
    host = f"127.0.0.1:{server.server_port}"

    for path in ("/", "/spurious_report.html", "/common.js", "/app_storage.js", "/settings.json"):
        conn = HTTPConnection(host, timeout=5)
        conn.request("GET", path)
        response = conn.getresponse()
        source = response.read()
        conn.close()
        assert response.status == (404 if path == "/settings.json" else 200)
        if path == "/" or path.endswith(".html"):
            assert b'/app_storage.js' in source and b'/common.js' in source
            assert b'appStore.start(' in source
        assert not any(api in source for api in (b"showDirectoryPicker", b"indexedDB", b"localStorage"))

    def post(action, parts, body=b"", code=200, origin="http://" + host):
        conn = HTTPConnection(host, timeout=5)
        conn.request("POST", "/storage/" + action, body,
                     {"Origin": origin, "X-Path": quote(json.dumps(parts))})
        response = conn.getresponse()
        data = response.read()
        conn.close()
        assert response.status == code, (action, parts, response.status, data)
        return data

    post("settings", [], origin="https://example.org", code=403)
    for key in ("jard_spur_operator", "jard_spur_mod"):
        post("settings", [], json.dumps({key: "測定"}))
    assert len(json.loads(post("settings", []))["settings"]) == 2
    ini = ["equipment.ini"]
    post("write", ini, b"old")
    post("write", ini, b"new", 400)
    assert post("read", ini) == b"old"
    post("replace", ini, b"updated")
    assert post("read", ini) == b"updated"
    folder = [storage.DATA, "機種", "123"]
    post("mkdir", folder[:1])
    for bad in ("..", "C:", "a/b", "a\\b", "x.", "NUL", "x:y"):
        post("mkdir", [storage.DATA, bad], code=400)
    post("read", ["settings.json"], code=400)
    post("write", folder + ["test.cmd"], code=400)
    for name in ("test.csv", "image.png", "report.pdf", "report.docx"):
        path = folder + [name]
        post("exists", path, code=404)
        post("write", path, b"abc\x00")
        post("write", path, b"xyz", 400)
        post("replace", path, b"xyz", 400)
        assert post("read", path) == b"abc\x00"
    assert len(json.loads(post("list", folder))) == 4
    (root / storage.DATA).rename(root / storage.OLD)
    path[0] = storage.OLD
    assert post("read", path) == b"abc\x00"
    post("write", path[:-1] + ["new.csv"], code=400)
    settings = root / "settings.json"
    settings.write_bytes(b"broken")
    post("settings", [], b"{}", 400)
    assert settings.read_bytes() == b"broken"


if __name__ == "__main__":
    with TemporaryDirectory() as tmp, patch.object(storage, "ROOT", Path(tmp)), \
            ThreadingHTTPServer(("127.0.0.1", 0), Meter) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            check(server, Path(tmp))
        finally:
            server.shutdown()
    print("Storage checks passed")
