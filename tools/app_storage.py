"""Storage for the loopback measurement app."""
import json
import os
from pathlib import Path, PureWindowsPath
from tempfile import NamedTemporaryFile
from threading import Lock
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
DATA = "Spurious_Measurements"
OLD = "JARD_Measurements"
KEYS = {"jard_spur_mod", "jard_spur_meter_used", "jard_spur_operator"}
TYPES = {".txt", ".csv", ".png", ".pdf", ".docx"}
lock = Lock()


def checked_path(root, parts):
    if not isinstance(parts, list) or not 1 <= len(parts) <= 4:
        raise ValueError("保存先が不正です")
    if parts not in (["equipment.ini"], ["settings.json"]) and parts[0] not in (DATA, OLD):
        raise ValueError("保存先が不正です")
    path = root
    for name in parts:
        if (not isinstance(name, str) or not name or name != name.rstrip(" .")
                or any(c in name for c in '/\\:*?"<>|\0') or (os.path.isreserved(name) if hasattr(os.path, "isreserved") else PureWindowsPath(name).is_reserved())):
            raise ValueError("ファイル名を確認してください")
        path /= name
        if path.is_symlink() or path.is_junction():
            raise ValueError("リンク先は使用できません")
    if path.is_file() and path.stat().st_nlink != 1:
        raise ValueError("リンク先は使用できません")
    return path


def save(path, data, replace=False):
    tmp = NamedTemporaryFile(dir=path.parent, delete=False)
    try:
        with tmp:
            tmp.write(data)
        if replace:
            os.replace(tmp.name, path)
        elif os.name == "nt":
            os.rename(tmp.name, path)
        else:
            os.link(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def operation(root, action, parts, body):
    if action == "settings":
        path = checked_path(root, ["settings.json"])
        settings = json.loads(path.read_text("utf8")) if path.exists() else {}
        if not isinstance(settings, dict) or not settings.keys() <= KEYS or not all(isinstance(v, str) for v in settings.values()):
            raise ValueError("settings.json を確認してください")
        if body:
            patch = json.loads(body)
            if not isinstance(patch, dict) or not patch.keys() <= KEYS or not all(isinstance(v, str) for v in patch.values()):
                raise ValueError("設定が不正です")
            settings.update(patch)
            save(path, json.dumps(settings, ensure_ascii=False, indent=2).encode(), True)
        return json.dumps(dict(settings=settings, root=str(root))).encode()

    path = checked_path(root, parts)
    if action in ("mkdir", "list"):
        if parts[0] not in (DATA, OLD) or len(parts) > 3:
            raise ValueError("フォルダ名を確認してください")
        if action == "mkdir" and parts[0] == DATA:
            path.mkdir(exist_ok=True)
        if not path.is_dir():
            raise FileNotFoundError(path.name)
        if action == "list":
            return json.dumps([(p.name, p.is_dir()) for p in path.iterdir()
                               if not p.is_symlink() and not p.is_junction()
                               and (p.is_dir() or p.suffix.lower() in TYPES)]).encode()
        return b""
    equipment = parts == ["equipment.ini"]
    if not equipment and (len(parts) < 3 or path.suffix.lower() not in TYPES):
        raise ValueError("保存できないファイル形式です")
    if (action == "write" and (equipment or parts[0] == DATA)) or (equipment and action == "replace"):
        path.parent.mkdir(parents=True, exist_ok=True)
        save(path, body, action == "replace")
        return b""
    if action not in ("read", "exists"):
        raise ValueError("操作が不正です")
    if not path.is_file():
        raise FileNotFoundError(path.name)
    return path.read_bytes() if action == "read" else b""


def handle(handler):
    try:
        action = handler.path.removeprefix("/storage/")
        parts = json.loads(unquote(handler.headers.get("X-Path", "[]")))
        size = int(handler.headers.get("Content-Length", 0))
        if not 0 <= size <= (64 * 1024 * 1024 if action == "write" else 65536):
            raise ValueError("データサイズを確認してください")
        handler.connection.settimeout(15)
        body = handler.rfile.read(size)
        if len(body) != size:
            raise ValueError("データの受信が中断されました")
        with lock:
            result = operation(ROOT, action, parts, body)
        code = 200
    except FileNotFoundError as exc:
        code, result = 404, str(exc).encode()
    except (OSError, ValueError) as exc:
        code, result = 400, str(exc).encode()
    handler.send_response(code)
    handler.send_header("Content-Type", "application/octet-stream")
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Content-Length", str(len(result)))
    handler.end_headers()
    handler.wfile.write(result)
