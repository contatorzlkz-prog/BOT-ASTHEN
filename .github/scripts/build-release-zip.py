#!/usr/bin/env python3
"""Create a deterministic, allowlisted ASTHEN BOT ZIP from a Git commit."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
from pathlib import PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

SKIP_COMPONENTS = {
    ".git",
    ".github",
    "node_modules",
    "data",
    "backups",
    "backup",
    "credentials",
    "secrets",
    "prompts",
}
SKIP_NAMES = {
    ".env",
    ".npmrc",
    ".pypirc",
    ".netrc",
    "cloudflared.exe",
    "id_rsa",
    "id_ed25519",
    "id_ecdsa",
    "credentials.json",
    "credentials.yaml",
    "credentials.yml",
    "credentials.toml",
    "secrets.json",
    "secrets.yaml",
    "secrets.yml",
    "secrets.toml",
    "token.json",
    "tokens.json",
    "service-account.json",
}
SKIP_SUFFIXES = {
    ".log",
    ".tmp",
    ".bak",
    ".sqlite",
    ".sqlite3",
    ".db",
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".jks",
    ".keystore",
    ".secret",
    ".credentials",
    ".token",
    ".auth",
}
REQUIRED_FILES = {
    "README.md",
    "CHANGELOG.md",
    "VERSION.txt",
    "package.json",
    "package-lock.json",
    "src/index.js",
    "src/bridge.js",
    "bot-integration/asthen-bridge.js",
    "INICIAR-TUNEL.bat",
    "RESTAURAR.bat",
    "INSTALAR-AUTOSTART.bat",
    "REMOVER-AUTOSTART.bat",
    "windows/start-tunnel.ps1",
    "windows/get-autostart-state.ps1",
    "windows/install-autostart.ps1",
    "windows/remove-autostart.ps1",
}
SECRET_PATTERNS = (
    re.compile(rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    re.compile(rb"\bgh[pousr]_[A-Za-z0-9_]{30,}\b"),
    re.compile(rb"\bgithub_pat_[A-Za-z0-9_]{30,}\b"),
    re.compile(rb"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(rb"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"),
    re.compile(rb"\bAIza[0-9A-Za-z_-]{35}\b"),
    re.compile(rb"\bsb_secret_[A-Za-z0-9_-]{20,}\b"),
)

# Exact non-authenticating fixture used by test/stock-release.test.js.
# No other match is allowlisted.
KNOWN_DUMMY_CREDENTIALS = {
    b"sb_secret_stock_release_test_key",
    b"sb_secret_test_key_for_isolated_tests",
}


def git(*args: str) -> bytes:
    result = subprocess.run(
        ["git", *args],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(
            "git " + " ".join(args) + " falhou: "
            + result.stderr.decode("utf-8", "replace").strip()
        )
    return result.stdout


def is_excluded(relative_path: str) -> bool:
    path = PurePosixPath(relative_path)
    parts = [part.lower() for part in path.parts]
    name = path.name.lower()

    if any(part in SKIP_COMPONENTS for part in parts):
        return True
    if name in SKIP_NAMES or name.startswith(".env."):
        return True
    if name.endswith(tuple(SKIP_SUFFIXES)):
        return True
    if re.search(r"(?:^|[._-])(?:secret|secrets|credential|credentials|token|tokens)(?:[._-]|$)", name):
        if path.suffix.lower() in {".json", ".yaml", ".yml", ".toml", ".ini", ".txt", ".conf"}:
            return True
    if name.startswith(("id_rsa.", "id_ed25519.", "id_ecdsa.")):
        return True
    if name.endswith((".zip", ".7z", ".rar")):
        return True
    if name in {".ds_store", "thumbs.db"}:
        return True
    if "service-account" in name and name.endswith(".json"):
        return True
    return False


def git_files(commit: str) -> list[tuple[str, str, str]]:
    raw = git("ls-tree", "-r", "-z", "--full-tree", commit)
    files: list[tuple[str, str, str]] = []
    for record in raw.split(b"\0"):
        if not record:
            continue
        metadata, raw_path = record.split(b"\t", 1)
        mode, object_type, object_id = metadata.decode("ascii").split()
        relative_path = raw_path.decode("utf-8", "strict")

        # Release ZIPs contain regular tracked files only. Symlinks and submodules
        # are omitted rather than followed or extracted.
        if object_type != "blob" or mode not in {"100644", "100755"}:
            continue
        if is_excluded(relative_path):
            continue
        files.append((relative_path, mode, object_id))
    return sorted(files, key=lambda item: item[0].encode("utf-8"))


def check_metadata(files: list[tuple[str, str, str]], version: str) -> None:
    by_name = {name: object_id for name, _mode, object_id in files}
    required = {"package.json", "package-lock.json", "VERSION.txt", "CHANGELOG.md"}
    missing = required - by_name.keys()
    if missing:
        raise RuntimeError("Metadados ausentes no ZIP: " + ", ".join(sorted(missing)))

    package = __import__("json").loads(git("cat-file", "blob", by_name["package.json"]))
    lock = __import__("json").loads(git("cat-file", "blob", by_name["package-lock.json"]))
    version_text = git("cat-file", "blob", by_name["VERSION.txt"]).decode("utf-8").strip()
    changelog = git("cat-file", "blob", by_name["CHANGELOG.md"]).decode("utf-8")

    if package.get("version") != version or version_text != version or lock.get("version") != version:
        raise RuntimeError("A versão passada ao empacotador diverge dos metadados rastreados.")
    lock_root = lock.get("packages", {}).get("")
    if not lock_root or lock_root.get("name") != package.get("name") or lock_root.get("version") != version:
        raise RuntimeError("O cabeçalho do lockfile não corresponde ao package.json.")
    heading = next((line for line in changelog.splitlines() if line.startswith("## ")), "")
    if not re.match(r"^##\s+\[?" + re.escape(version) + r"\]?(?:\s|$)", heading):
        raise RuntimeError("A primeira versão do changelog não corresponde a " + version + ".")


def commit_timestamp(commit: str) -> tuple[int, int, int, int, int, int]:
    epoch = int(git("show", "-s", "--format=%ct", commit).decode("ascii").strip())
    value = dt.datetime.fromtimestamp(epoch, tz=dt.timezone.utc)
    year = min(2107, max(1980, value.year))
    second = value.second - (value.second % 2)
    return (year, value.month, value.day, value.hour, value.minute, second)


def create_zip(
    commit: str,
    version: str,
    output: Path,
    files: list[tuple[str, str, str]],
    timestamp: tuple[int, int, int, int, int, int],
) -> str:
    directory_name = "ASTHEN-BOT-v" + version
    names = {name for name, _mode, _oid in files}
    missing = REQUIRED_FILES - names
    if missing:
        raise RuntimeError("Arquivos essenciais ausentes do pacote: " + ", ".join(sorted(missing)))

    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(
        output,
        mode="w",
        compression=zipfile.ZIP_DEFLATED,
        compresslevel=9,
        strict_timestamps=True,
    ) as archive:
        for relative_path, mode, object_id in files:
            data = git("cat-file", "blob", object_id)
            for pattern in SECRET_PATTERNS:
                for match in pattern.finditer(data):
                    if match.group(0) in KNOWN_DUMMY_CREDENTIALS:
                        continue
                    raise RuntimeError("Possível credencial detectada no arquivo " + relative_path + ".")

            archive_name = directory_name + "/" + relative_path
            info = zipfile.ZipInfo(archive_name, date_time=timestamp)
            info.create_system = 3
            permissions = 0o755 if mode == "100755" else 0o644
            info.external_attr = (stat.S_IFREG | permissions) << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            info.extra = b""
            info.comment = b""
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)

    with zipfile.ZipFile(output, "r") as archive:
        bad_member = archive.testzip()
        if bad_member:
            raise RuntimeError("ZIP corrompido no membro " + bad_member + ".")
        entries = archive.namelist()
        if len(entries) != len(set(entries)):
            raise RuntimeError("O ZIP contém caminhos duplicados.")
        for entry in entries:
            normalized = PurePosixPath(entry)
            if normalized.is_absolute() or ".." in normalized.parts or "\\" in entry:
                raise RuntimeError("Caminho inseguro no ZIP: " + entry)
            if is_excluded(entry):
                raise RuntimeError("O ZIP contém um caminho proibido: " + entry)

    return hashlib.sha256(output.read_bytes()).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--commit", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()

    if not re.fullmatch(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)", args.version):
        raise RuntimeError("Versão inválida: " + args.version)

    files = git_files(args.commit)
    check_metadata(files, args.version)
    timestamp = commit_timestamp(args.commit)

    destination = Path(args.output).resolve()
    with tempfile.TemporaryDirectory(prefix="asthen-release-") as temporary:
        temporary_path = Path(temporary)
        first = temporary_path / "first.zip"
        second = temporary_path / "second.zip"
        first_hash = create_zip(args.commit, args.version, first, files, timestamp)
        second_hash = create_zip(args.commit, args.version, second, files, timestamp)
        if first_hash != second_hash or first.read_bytes() != second.read_bytes():
            raise RuntimeError("O ZIP não é reprodutível: duas construções do mesmo commit produziram bytes diferentes.")
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(first.read_bytes())

    print("ZIP validado e reprodutível: " + str(destination))
    print("Commit: " + args.commit)
    print("Versão: " + args.version)
    print("Arquivos incluídos: " + str(len(files)))
    print("SHA-256: " + first_hash)
    print("Exclusões verificadas: .env, backups, dados locais, credenciais e artefatos temporários.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print("[release-zip] ERRO: " + str(error), file=sys.stderr)
        raise SystemExit(1)
