"""Optional real speech -> local model -> speech smoke test. Only synthetic user input.
Run after building, with the same runtime as npm run partner:local, plus Playwright and ffmpeg.
BANNS_TEST_OUTPUT optionally keeps the reply, screenshot and elapsed times for manual review.
"""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

server = Path(__file__).resolve().parents[1]
runtime = Path(os.environ.get("BANNS_RUNTIME_DIR") or server / "data/runtime").resolve()
phrase = "비트코인이 많이 올라서 마음이 급해요. 잠깐 같이 생각해 주세요."


def exercise(port, invite, folder):
    sample = folder / "sample.wav"
    with (folder / "source.wav").open("wb") as output:
        subprocess.run([runtime / "voice/bin/python", server / "scripts/voice.py", "speak", runtime, "ko"],
                       input=(phrase+"\n").encode(), stdout=output, check=True)
    # Resample with a low-pass filter. Allow time for the audio device to open.
    subprocess.run(["ffmpeg", "-loglevel", "error", "-i", folder / "source.wav",
                    "-af", "adelay=500,apad=pad_dur=1.5", "-ar", "16000", "-ac", "1", sample], check=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"), args=[
            "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={sample}%noloop", "--autoplay-policy=no-user-gesture-required"])
        page = browser.new_page(viewport={"width":390, "height":844}, locale="ko-KR", reduced_motion="reduce",
                                service_workers="block")
        page.set_default_timeout(45000)
        base = f"http://127.0.0.1:{port}"
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", base.replace("127.0.0.1", "localhost") + "/")) else r.abort())
        # A phone with Face ID: makes passkeys and approves them.
        phone = page.context.new_cdp_session(page)
        phone.send("WebAuthn.enable")
        phone.send("WebAuthn.addVirtualAuthenticator", dict(options=dict(protocol="ctap2", transport="internal",
            hasResidentKey=True, hasUserVerification=True, isUserVerified=True, automaticPresenceSimulation=True)))
        page.goto(base)
        page.locator(".talk-live").click()
        page.get_by_placeholder("초대 코드").first.fill(invite)
        page.get_by_role("button",name="시작하기",exact=True).first.click()
        expect(page.locator(".chat-mode")).to_contain_text("로컬 AI")
        began = time.monotonic()
        with page.expect_response("**/api/voice/listen*", timeout=130000) as recognition:
            page.locator(".talk-live").click()
        assert recognition.value.ok
        heard = recognition.value.json()["text"]
        print("Heard", heard, flush=True)
        assert "마음" in heard and "비트코인" in heard
        heard_at = time.monotonic()
        with page.expect_response(lambda r: r.url == base + "/api/chat" and r.request.method == "POST",
                                  timeout=290000) as chat:
            expect(page.locator(".stage-mine")).to_contain_text("마음")
        assert chat.value.ok, chat.value.status
        response = json.loads(chat.value.text().strip().split("\n\n")[-1][6:])["reply"]
        answer = response["text"]
        print("Answer", answer, flush=True)
        assert response["verified"] and len(answer)>10 and "<think>" not in answer
        answered_at = time.monotonic()
        with page.expect_response("**/api/voice/speak*", timeout=110000) as speech:
            expect(page.locator(".stage-banns")).to_contain_text(answer[:10])
        wav = speech.value.body()
        assert speech.value.ok and wav[:4] == b"RIFF" and len(wav)>16000
        elapsed = time.monotonic()
        times = dict(input=round(heard_at-began,1), model=round(answered_at-heard_at,1),
                     output=round(elapsed-answered_at,1))
        expect(page.locator(".voice-stage.is-speaking")).to_be_visible()
        page.wait_for_timeout(500)
        if os.environ.get("BANNS_TEST_OUTPUT"):
            path = Path(os.environ["BANNS_TEST_OUTPUT"])
            path.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(path / "conversation.png"))
            (path / "reply.wav").write_bytes(wav)
            data = dict(source="Synthetic Korean, local inference on CPU", prompt=phrase, heard=heard,
                        reply=answer, seconds=times, model=os.environ.get("BANNS_MODEL_SIZE","1.7B"))
            (path / "run.json").write_text(json.dumps(data, indent=2, ensure_ascii=False)+"\n")
        page.get_by_role("button",name="말 끊기",exact=True).click()
        expect(page.locator(".voice-stage.is-listening")).to_be_visible()
        page.get_by_role("button",name="끝내기",exact=True).first.click()
        page.reload()
        page.get_by_role("button", name="내 기록", exact=True).locator("visible=true").first.click()
        page.get_by_role("radio", name="대화", exact=True).click()
        page.locator(".record-row").first.click()
        expect(page.locator(".msg-ai").last).to_contain_text(answer[:10])
        browser.close()
        print("PASS synthetic microphone, Whisper, local model, audio, interruption and resume", times)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as database, socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port = sock.getsockname()[1]
        sock.close()
        env = dict(os.environ, BANNS_PARTNER_DIR=database, BANNS_PARTNER_PORT=str(port))
        log = Path(database) / "startup"
        with log.open("w") as output:
            app = subprocess.Popen([sys.executable, "-u", server / "scripts/local.py"], env=env,
                                   stdout=output, cwd=server)
            try:
                for _ in range(1800):
                    if app.poll() is not None:
                        raise RuntimeError("Local server exited")
                    lines = [line for line in log.read_text().splitlines() if "일회용 초대 코드" in line]
                    if lines:
                        break
                    time.sleep(1)
                else:
                    raise RuntimeError("Local server did not start")
                exercise(port, lines[0].split()[-1], Path(database))
            finally:
                app.terminate()
                app.wait(30)
