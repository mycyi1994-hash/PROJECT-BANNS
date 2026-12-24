"""Build the app first. Voice through the browser's own speech, as phones really behave, with no microphone and no network."""
from call_browser import Static, ThreadingHTTPServer, Thread, partial, sync_playwright, expect, dist, os
from wallet_browser import Exchange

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
    # One the test speaks through.
    "mine": "window.SpeechRecognition = class { start() { window.mic = this; this.onaudiostart(); } abort() { if (window.mic === this) window.mic = null; } };",
}

def page_for(browser, base, mic, aster=None):
    page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ko-KR", service_workers="block")
    page.set_default_timeout(8000)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) else aster.answer(r) if aster and "asterdex-testnet.com" in r.request.url else r.abort())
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
            expect(page.locator(".stage-banns")).to_contain_text("거래량이 늘어도")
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
            # In a voice turn a sentence acts at once on the wallet, and Banns says what came of it.
            aster = Exchange()
            page = page_for(browser, base, "mine", aster)
            page.get_by_role("button", name="연습 달러 $1,000 받기", exact=True).click()
            expect(page.locator(".wallet-row")).to_contain_text("$1,000")
            talk(page)
            banns = page.locator(".stage-banns")
            def say(words, heard):
                page.wait_for_function("!!window.mic")
                page.evaluate("w => { const r = [{transcript: w}]; r.isFinal = true; window.mic.onresult({results: [r]}); }", words)
                expect(banns).to_contain_text(heard)
            # Numbers come from speech recognition as words as often as figures.
            say("비트 롱 치고 싶어", "어디까지 내려오면 틀린 거예요?")
            say("사만 구천", "얼마 넣을 거예요?")
            say("이백 불 세 배", "이렇게 정리했어요.")
            card = page.locator(".voice-stage .order-card")
            expect(card).to_contain_text("BTC 롱 3x")
            expect(card).to_contain_text("49,000")
            assert aster.position == 0
            # The button on the card goes the same way as saying it.
            card.get_by_role("button", name="넣기", exact=True).click()
            expect(banns).to_contain_text("넣었어요. BTC 롱,")
            expect(banns).to_contain_text("손절은 49,000이에요.")
            assert aster.position == 0.012 and float(aster.stop) == 49000
            say("이더 정리해 줘", "열린 포지션이 없어요.")
            say("생각 좀 정리해 줘", "")
            assert aster.position == 0.012, "only a whole command acts"
            say("정리해 줘", "BTC 정리했어요")
            assert aster.position == 0
            expect(page.locator(".voice-stage .order")).to_have_count(0)
            # A rushed order is stopped out loud, and sent only when they say so anyway.
            say("놓칠까 봐 비트 롱 200불 3배 49,000 깨지면 손절", "이렇게 정리했어요.")
            say("넣어", "쉴래요, 아니면 그래도 넣을래요?")
            expect(banns).to_contain_text("잠깐만요.")
            assert aster.position == 0
            say("그래도 넣어", "넣었어요. BTC 롱,")
            assert aster.position == 0.012
            say("넣어", "")
            page.wait_for_timeout(600)
            assert aster.position == 0.012, "said again, it is not sent again"
            page.get_by_role("button", name="끝내기", exact=True).click()
            expect(page.locator(".msg-ai").filter(has_text="넣었어요")).to_have_count(2)
            page.close()
            print("PASS a sentence acts in a voice turn", flush=True)
        finally:
            browser.close()
            server.shutdown()
