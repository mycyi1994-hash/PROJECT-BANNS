"""Install and run the Linux CPU edition of Banns. Third-party assets stay out of git."""
import hashlib
import os
from pathlib import Path
import platform
import secrets
import signal
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
import zipfile

server = Path(__file__).resolve().parents[1]
root = Path(os.environ.get("BANNS_RUNTIME_DIR") or server / "data/runtime").resolve()
data = Path(os.environ.get("BANNS_PARTNER_DIR") or server / "data/local").resolve()
os.umask(0o077)


def asset(name, url, expected):
    dest = root / name
    if not dest.exists():
        print("Downloading", name, flush=True)
        pending = dest.with_suffix(dest.suffix + ".part")
        subprocess.run(["curl", "--fail", "--location", "--proto", "=https", "--retry", "3",
                        "--output", str(pending), url], check=True)
    else:
        pending = dest
    with pending.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != expected:
            raise SystemExit(f"Checksum failed for {pending}. Move it aside and run setup again.")
    if pending != dest:
        pending.replace(dest)
    return dest


def setup(compact):
    if platform.system() != "Linux" or platform.machine() != "x86_64" or sys.version_info < (3, 11):
        raise SystemExit("Automatic setup needs x86-64 Linux and Python 3.11+. See docs/PARTNER.md for other systems.")
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if compact:
        weights = asset("fast.gguf", "https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf",
                        "b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897")
    else:
        weights = asset("partner.gguf", "https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/main/Qwen3-4B-Instruct-2507-Q4_K_M.gguf",
                        "3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597")
    archive = asset("llama.zip", "https://github.com/ggml-org/llama.cpp/releases/download/b6730/llama-b6730-bin-ubuntu-x64.zip",
                    "2610cd83752b55f67ae1dddd99ac85bd79b41a83c66de8f329a137891bdbcd3e")
    binary = root / "llama/build/bin/llama-server"
    if not binary.exists():
        with zipfile.ZipFile(archive) as z:
            z.extractall(root / "llama")
        binary.chmod(0o700)
    asset("stt.bin", "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
          "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb")
    voice = asset("ko.tar.bz2", "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-mimic3-ko_KO-kss_low.tar.bz2",
                  "f015d1d15a52ed00d6fe22757c5ef4a74283c53daf829c838fa5c22616ed789c")
    if not (root / "vits-mimic3-ko_KO-kss_low/espeak-ng-data/ko_dict").exists():
        with tarfile.open(voice) as tar:
            tar.extractall(root, filter="data")
    python = root / "voice/bin/python"
    if not python.exists():
        subprocess.run([sys.executable, "-m", "venv", str(root / "voice")], check=True)
    packages = ["pywhispercpp==1.5.1", "sherpa-onnx==1.12.26"]
    stamp = root / "voice/installed"
    if not stamp.exists() or stamp.read_text() != str(packages):
        subprocess.run([str(python), "-m", "pip", "install", "--only-binary=:all:", *packages], check=True)
        stamp.write_text(str(packages))
    return str(binary), str(weights)


def run():
    compact = os.environ.get("BANNS_MODEL_SIZE", "1.7B") == "1.7B"
    binary, weights = setup(compact)
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    key = data / "local.key"
    if not key.exists():
        if (data / "banns.sqlite").exists():
            raise SystemExit("Restore the original local.key before opening this database.")
        with key.open("x") as out:
            out.write(secrets.token_hex(32))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])
    token = secrets.token_hex(32)
    with tempfile.TemporaryDirectory() as tmp:
        auth = Path(tmp) / "access"
        auth.write_text(token + "\n")
        engine = subprocess.Popen([binary, "-m", weights, "--host", "127.0.0.1",
                                   "--port", port, "--api-key-file", str(auth), "--no-webui", "--log-disable",
                                   "-t", "2", "-tb", "2", "--no-mmap", "-c", "12288", "--alias", "banns", "--jinja",
                                   "--reasoning-budget", "0"])
        app = None
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            health = urllib.request.Request("http://127.0.0.1:" + port + "/health",
                                            headers={"Authorization": "Bearer " + token})
            for _ in range(300):
                if engine.poll() is not None:
                    raise SystemExit("Local model exited on startup")
                try:
                    with opener.open(health, timeout=1):
                        break
                except OSError:
                    time.sleep(.3)
            else:
                raise SystemExit("Local model not ready")
            env = {k: v for k, v in os.environ.items() if k in
                   ("PATH", "HOME", "LANG", "NODE_EXTRA_CA_CERTS", "BANNS_PARTNER_PORT", "HTTPS_PROXY", "https_proxy")}
            env.update(BANNS_PARTNER_DIR=str(data), BANNS_DATA_KEY=key.read_text().strip(), BANNS_LOCAL_PORT=port,
                       BANNS_LOCAL_TOKEN=token, BANNS_VOICE_DIR=str(root), BANNS_KOREAN_TTS="on",
                       NO_PROXY="localhost,127.0.0.1", NODE_USE_ENV_PROXY="1")
            app = subprocess.Popen(["node", "--import", "tsx", "src/start.ts", "--partner", "--local"],
                                   env=env, cwd=server)
            while app.poll() is None:
                if engine.poll() is not None:
                    raise SystemExit("Local model stopped")
                time.sleep(.5)
            raise SystemExit(app.returncode)
        finally:
            for proc in (app, engine):
                if proc and proc.poll() is None:
                    proc.terminate()
                    try:
                        proc.wait(8)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.wait()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        run()
    except KeyboardInterrupt:
        pass
