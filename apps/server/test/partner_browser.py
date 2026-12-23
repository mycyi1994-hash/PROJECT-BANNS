"""Build the app first. Test the public conversation with no external API calls."""
from call_browser import Static, ThreadingHTTPServer, Thread, partial, sync_playwright, expect, dist, os, Path
import time

shots = os.getenv("PARTNER_SCREENSHOTS")

def exercise(browser, base, width, height, lang, dark=False):
    ko = lang == "ko-KR"
    page = browser.new_page(viewport={"width": width, "height": height}, locale=lang,
                            reduced_motion="reduce", service_workers="block", color_scheme="dark" if dark else "light")
    page.set_default_timeout(15000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    def respond(route):
        url = route.request.url
        if url.startswith(base + "/"):
            route.continue_()
        elif "/klines?" in url:
            hour = 3600000
            at = int(time.time() * 1000) // hour * hour
            route.fulfill(json=[[at-i*hour, "10", "12", "8", "11", "60", at-(i-1)*hour-1] for i in range(21,-1,-1)])
        else:
            route.abort()
    page.route("**/*", respond)
    def button(label):
        return page.locator("main, .desk-rail, .sheet").get_by_role("button", name=label, exact=True).first
    def shot(name):
        page.wait_for_timeout(240)
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth")
        assert page.locator(".main").evaluate("e=>e.scrollWidth<=e.clientWidth")
        if shots:
            page.screenshot(path=str(Path(shots) / f"{width}-{name}.png"))
    def visit(label):
        # The first screen has no tabs: everything else is behind its menu.
        if page.locator(".partner-home").count():
            button("메뉴").click()
            return page.locator(".sidebar.is-open").get_by_role("button", name=label, exact=True).click()
        button(label).click()
    def send(line, reply):
        if page.locator(".partner-home").count() and not page.locator(".dock").count():
            button("글로 쓰기" if ko else "Write").click()
        box = page.get_by_label("메시지" if ko else "Message", exact=True)
        box.fill(line)
        box.press("Enter")
        expect(page.locator(".msg-ai").last).to_contain_text(reply)
        expect(page.locator(".thinking")).to_have_count(0)
        expect(page.locator(".msg-ai").last.locator(".msg-actions")).to_be_visible()
    if width == 430:
        # Exercise voice turn handoff without a microphone, operating system TTS or network.
        page.add_init_script("""
          window.SpeechRecognition = class {
            start() { window.activeMic = this; this.onaudiostart(); }
            abort() { if (window.activeMic === this) window.activeMic = null; }
          };
          Object.defineProperty(window, "speechSynthesis", {value: {
            speak(u) { window.spoken = u; this.speaking = true; },
            cancel() { this.speaking = false; },
          }});
        """)
    page.goto(base + "/")
    expect(page.locator(".partner-home")).to_be_visible()
    # The first screen is the wallet with three keys, whatever is added elsewhere.
    expect(page.locator(".scene-keys button")).to_have_count(3)
    expect(page.locator(".scene-head strong")).to_have_text("$0")
    expect(page.locator(".dock button")).to_have_count(0)
    shot("home")
    if width == 390:
        send("거래량도 터졌고 저항선을 돌파했어.", "종가")
        send("지금 안 들어가면 놓칠 것 같아.", "급해질")
        shot("talk")
        send("추격하지 않고 종가를 확인한다", "")
        send("이거 기준으로 남겨 줘", "남겨 둘까요")
        shot("offer")
        button("기준으로 남기기").click()
        expect(page.locator(".offer")).to_have_count(0)
        field = page.get_by_label("나의 투자 기준")
        visit("내 기록")
        expect(page.locator(".my-rule")).to_contain_text("종가")
        shot("records")
        page.get_by_role("radio", name="판단", exact=True).click()
        button("판단 기록").click()
        page.get_by_label("지금의 판단과 근거").fill("거래량을 보고 돌파라고 판단했다")
        page.get_by_label("생각을 바꿀 조건").fill("종가가 저항선 아래로 내려온다면")
        page.get_by_role("radio", name="지금", exact=True).click()
        button("기록하기").click()
        expect(page.locator(".decision")).to_be_visible()
        page.reload()
        button("다시 볼 판단 1건").click()
        button("결과 남기기").click()
        page.get_by_label("실제로 어떤 일이 있었나요?").fill("저항선 아래에서 마감했다")
        button("복기 저장").click()
        expect(page.locator(".decision")).to_contain_text("복기 완료")
        shot("review")
        button("반스와 복기 대화 시작").click()
        expect(page.locator(".msg-ai").last).to_contain_text("추격하지 않고 종가를 확인한다")
        expect(page.locator(".msg-actions")).to_be_visible()
        visit("내 기록")
        page.once("dialog", lambda dialog: dialog.accept())
        button("판단 삭제").click()
        expect(page.locator(".decision")).to_have_count(0)
        page.reload()
        visit("내 기록")
        page.get_by_role("radio", name="대화", exact=True).click()
        page.locator(".record-row").filter(has_text="거래량도 터졌고").first.click()
        expect(page.locator(".msg-user")).to_have_count(4)
        send("아직 마감하진 않았어", "돌파한 가격대")
        button("새 대화").click()
        send("다시 추격하고 싶어", "추격하지 않고 종가를 확인한다")
        visit("내 기록")
        page.locator(".my-rule button").first.click()
        field.fill("하루 한 번만 복기한다")
        button("저장").click()
        expect(page.locator(".my-rule")).to_contain_text("하루 한 번")
        page.once("dialog", lambda dialog: dialog.accept())
        button("기준 삭제").click()
        expect(page.locator(".my-rule")).to_have_count(0)
        visit("에이전트")
        shot("agent-jobs")
        page.get_by_text("돌파 확인").click()
        expect(page.locator(".market-result")).to_contain_text("종가 $11")
        shot("agent")
        button("닫기").click()
        page.locator(".agent-jobs button").filter(has_text="야간 감시").click()
        expect(page.locator(".nw-try")).to_be_visible()
        button("뒤로").click()
        button("대화").click()
        button("새 대화").click()
        button("메뉴").click()
        page.locator(".sidebar").get_by_role("button", name="비공개 채팅", exact=True).click()
        send("나만의 비밀 가설을 반박해 줘", "확신하는")
        assert "나만의 비밀" not in page.evaluate("() => JSON.stringify(localStorage)")
    if width == 430:
        button("말하기").click()
        # Banns opens, and the mic waits until it has finished.
        expect(page.locator(".stage-banns")).to_contain_text("오늘은 뭐가")
        assert page.evaluate("!window.activeMic && window.spoken.text.includes('왔어요')")
        shot("voice-speaking")
        page.evaluate("() => { speechSynthesis.speaking = false; window.spoken.onend(); }")
        expect(page.locator(".stage-status")).to_have_text("듣고 있어요")
        shot("voice-listening")
        page.wait_for_function("!!window.activeMic")
        page.evaluate("""() => { const row = [{transcript:"돌파했어"}]; row.isFinal = true;
                       window.activeMic.onresult({results:[row]}); }""")
        expect(button("말 끊기")).to_be_visible()
        assert page.evaluate("!window.activeMic && window.spoken.text.includes('종가')")
        button("말 끊기").click()
        page.wait_for_function("!!window.activeMic")
        button("마이크 끄기").click()
        page.wait_for_function("!window.activeMic")
        button("마이크 켜기").click()
        page.wait_for_function("!!window.activeMic")
        page.evaluate("window.activeMic.onerror({error: 'not-allowed'})")
        expect(page.locator(".stage-note")).to_be_visible()
        button("끝내기").click()
        page.wait_for_function("!window.activeMic")
        expect(page.locator(".msg-user")).to_have_count(1)
        expect(page.get_by_label("메시지", exact=True)).to_be_visible()
    if width == 1440:
        send("Challenge my investment thesis.", "thesis")
        send("Volume climbed on the breakout", "sellers")
        shot("talk")
    assert not errors, errors
    page.close()
    print("PASS", width, lang, flush=True)

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        try:
            for case in [(390,844,"ko-KR"),(1440,900,"en-US"),(320,568,"ko-KR"),(430,932,"ko-KR",True),(1280,800,"ko-KR")]:
                exercise(browser, base, *case)
        finally:
            browser.close()
            server.shutdown()
