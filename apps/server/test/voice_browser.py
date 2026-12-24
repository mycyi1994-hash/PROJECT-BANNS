"""Build the app first. Voice through the browser's own speech, as phones really behave, with no microphone and no network."""
from call_browser import Static, ThreadingHTTPServer, Thread, partial, sync_playwright, expect, dist, os

VOICE = """Object.defineProperty(window, "speechSynthesis", {value: {
  speak(u) { (window.spoken ||= []).push(u); setTimeout(() => u.onend && u.onend(), 30); }, cancel() {}, speaking: false, pending: false,
}});"""
# How each kind of browser listens.
MICS = {
    # Safari on a phone: words arrive, never marked final, then listening just ends.
    "ends without final": """window.SpeechRecognition = class {
      start() { this.onaudiostart(); this.t = setInterval(() => { if (!window.say) return; const w = window.say; window.say = "";
        clearInterval(this.t); const row = [{transcript: w}]; row.isFinal = false; this.onresult({results: [row]}); setTimeout(() => this.onend(), 60); }, 50); }
      abort() { clearInterval(this.t); } };""",
    # An in-app browser: the class is there, and every session ends at once.
    "ends at once": "window.SpeechRecognition = class { start() { window.starts = (window.starts || 0) + 1; setTimeout(() => this.onend(), 20); } abort() {} };",
    "refused": "window.SpeechRecognition = class { start() { setTimeout(() => this.onerror({error: 'not-allowed'}), 20); } abort() {} };",
    "no service": "window.SpeechRecognition = class { start() { setTimeout(() => this.onerror({error: 'service-not-allowed'}), 20); } abort() {} };",
    "none": "delete window.SpeechRecognition; delete window.webkitSpeechRecognition;",
}

def page_for(browser, base, mic):
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ko-KR", service_workers="block")
    page.set_default_timeout(8000)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
    page.add_init_script(VOICE + MICS[mic])
    page.goto(base)
    return page

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        talk = lambda page: page.get_by_role("button", name="말하기", exact=True).click()
        try:
            # What was heard is sent, even when the browser never says the sentence is finished.
            page = page_for(browser, base, "ends without final")
            talk(page)
            expect(page.locator(".stage-status")).to_have_text("듣고 있어요")
            page.evaluate("window.say = '거래량도 터졌고 저항선을 돌파했어'")
            expect(page.locator(".stage-mine")).to_have_text("거래량도 터졌고 저항선을 돌파했어")
            expect(page.locator(".stage-status")).to_have_text("듣고 있어요")
            page.get_by_role("button", name="끝내기", exact=True).click()
            expect(page.locator(".msg-user")).to_have_text("거래량도 터졌고 저항선을 돌파했어")
            expect(page.locator(".msg-ai")).to_have_count(1)
            # Back in the same conversation, the tap itself speaks once, so a phone lets the replies be heard.
            before = page.evaluate("window.spoken.length")
            page.locator(".composer").get_by_role("button", name="말하기", exact=True).click()
            assert page.evaluate("window.spoken.length") == before + 1 and page.evaluate("window.spoken.at(-1).volume") == 0
            page.close()
            print("PASS heard words are kept", flush=True)

            for mic, status, note in [
                ("none", "이 브라우저는 음성을 못 들어요", "Chrome이나 Safari에서 열어 주세요."),
                ("no service", "이 브라우저는 음성을 못 들어요", "Chrome이나 Safari에서 열어 주세요."),
                ("refused", "마이크를 쓸 수 없어요", "브라우저에서 마이크를 허용해 주세요."),
                ("ends at once", "음성 인식이 끊겼어요", None),
            ]:
                page = page_for(browser, base, mic)
                talk(page)
                expect(page.locator(".stage-status")).to_have_text(status)
                if note: expect(page.locator(".stage-note")).to_have_text(note)
                else: assert page.evaluate("window.starts") == 4, "it stops trying instead of looping"
                expect(page.get_by_role("button", name="다시 시도", exact=True)).to_be_visible()
                page.close()
                print("PASS", mic, flush=True)
        finally:
            browser.close()
            server.shutdown()
