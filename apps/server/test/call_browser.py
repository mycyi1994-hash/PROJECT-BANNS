"""Local UI regression tests. Build the assistant and demo first. No carrier, exchange or external network."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
import time

from playwright.sync_api import expect, sync_playwright

dist = Path(__file__).resolve().parents[2] / "assistant" / "dist"
shots = os.environ.get("WATCH_SCREENSHOTS")


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(browser, base, width, height, lang, path, scenario):
    page = browser.new_page(viewport={"width": width, "height": height}, locale=lang,
                            reduced_motion="reduce", service_workers="block")
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # A microphone under the test's control; in English it is refused, so the call falls back to typing.
    page.add_init_script("window.micRefused = %s;" % ("true" if lang == "en-US" else "false") + """
        window.SpeechRecognition = class {
          start() { window.mic = this; if (window.micRefused) setTimeout(() => this.onerror({ error: 'not-allowed' })); }
          abort() {}
        };""")

    def ask(words):
        click("말하기")
        expect(page.get_by_role("button", name="말하기", exact=True)).to_have_attribute("aria-pressed", "true")
        page.evaluate("""words => { const r = [{ transcript: words }]; r.isFinal = true;
          mic.onresult({ results: [r] }); }""", words)

    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())

    def click(label):
        page.get_by_role("button", name=label, exact=True).click()

    def shot(name):
        page.wait_for_timeout(330)
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth")
        for modal in page.locator("dialog[open]").all():
            assert modal.evaluate("e=>e.scrollWidth<=e.clientWidth")
        if shots:
            page.screenshot(path=str(Path(shots) / f"{width}-{name}.png"))

    page.goto(base + path + "?view=watch")
    page.locator(".nw-try").wait_for()
    if scenario == "mark":
        page.get_by_role("radio", name="시세 하락", exact=True).click()
    shot("watch")
    page.locator(".nw-try").click()
    click("Answer" if lang == "en-US" else "받기")
    dialog = page.locator("dialog[open]")
    expect(dialog).not_to_contain_text("2.00%")
    shot("verify")
    if lang == "en-US":
        click("Listen")
        expect(dialog).to_contain_text("2.00%")
        expect(dialog.get_by_role("button", name="Close it", exact=True)).to_have_count(0)
        dialog.get_by_role("button", name="Talk", exact=True).click()
        question = dialog.get_by_label("Call question", exact=True)
        question.fill("My position?")
        question.press("Enter")
        expect(dialog.locator(".nw-reply")).to_contain_text("BTC long")
        shot("call")
        click("Confirm & end")
        expect(dialog).to_have_count(0)
        page.locator(".desk-rail").get_by_text("Agent", exact=True).first.click()
        expect(page.locator(".current-watch")).to_contain_text("Liquidation risk alert")
        expect(page.locator(".current-watch")).to_contain_text("Alert at 3% or less")
        shot("home")
    elif scenario == "mark":
        click("끊고 화면으로 보기")
        expect(dialog).to_have_count(0)
        expect(page.locator(".nw-position .nw-trace")).to_contain_text("표시가격만 변동")
        expect(page.get_by_role("button", name="알겠어요", exact=True)).to_be_visible()
        shot("screen")
    else:
        click("듣기")
        expect(dialog.locator(".nw-dist")).to_contain_text("2.00%")
        expect(dialog.locator(".nw-reply")).to_contain_text("기준 3% 안으로 들어왔어요")
        ask("내 포지션은?")
        expect(dialog.locator(".nw-reply")).to_contain_text("진입가")
        ask("정리해 줘")
        expect(dialog.locator(".nw-reply")).to_contain_text("조회만")
        expect(dialog.locator(".nw-reply")).not_to_contain_text("바이낸스")
        ask("왜 전화했어?")
        expect(dialog.locator(".nw-reply")).to_contain_text("원인은 이 조회로 알 수 없어요")
        ask("지금은?")
        expect(dialog.locator(".nw-reply")).to_contain_text("2.00%")
        shot("call")
        click("확인하고 끊기")
        expect(dialog).to_contain_text("다시 전화해요")
        expect(dialog).to_have_count(0)
        expect(page.locator(".nw-big")).to_contain_text("2.00%")
        page.locator("header").get_by_role("button", name="뒤로", exact=True).click()
        expect(page.locator(".current-watch")).to_contain_text("청산 위험 경고")
        expect(page.locator(".current-watch")).to_contain_text("경고 기준 3% 이하")
        shot("home")
    assert not errors, errors
    page.close()
    print("PASS", width, lang, path, scenario, flush=True)


def carrier_ui(browser, base):
    # Mock only the network responses. Verify that an unconfirmed real call has no demo shortcut.
    page = browser.new_page(viewport={"width": 375, "height": 667}, locale="ko-KR",
                            reduced_motion="reduce", service_workers="block")
    page.set_default_timeout(20000)
    now = int(time.time() * 1000)
    rule = dict(arm="dialog", lang="ko", threshold=3, delay=15, until=now + 300000)
    current = dict(side="LONG", mark=100000, liq=98000, at=now)
    event = dict(id=7, rule=rule, revision=1, trigger=current, began=now - 20000)
    state = dict(mode="live", rule=rule, active=True, revision=1, seq=7, health="ok",
                 now=now, current=current, open=7, records=[event], logs=[], nights=[])
    body = dict(state=state, serverNow=now, call=dict(id=7, stage="verify", expires=now + 90000))
    actions = []

    def respond(route):
        url = route.request.url
        if url == base + "/api/night/action":
            action = route.request.post_data_json
            actions.append(action["type"])
            if action["type"] == "verify":
                route.fulfill(status=400, json={"error": "code"})
                return
            body.pop("call")
            event.update(screenAt=int(time.time() * 1000), delivery="screen")
        elif url != base + "/api/night/state":
            if url.startswith(base + "/"):
                route.continue_()
            else:
                route.abort()
            return
        stamp = int(time.time() * 1000)
        body["serverNow"] = state["now"] = current["at"] = stamp
        route.fulfill(json=body)

    page.route("**/*", respond)
    page.goto(base + "/?view=watch&server=1")
    dialog = page.locator("dialog[open]")
    expect(dialog).to_be_visible()
    expect(dialog).not_to_contain_text("4826")
    expect(dialog.get_by_role("button", name="듣기")).to_have_count(0)
    expect(dialog).not_to_contain_text("2.00%")
    submit = dialog.get_by_role("button", name="이번 통화 확인")
    pin = dialog.get_by_label("통화 번호", exact=True)
    pin.fill("12가3")
    expect(submit).to_be_disabled()
    pin.fill("1234")
    submit.click()
    expect(dialog).to_contain_text("일치하지 않아요")
    expect(pin).to_have_value("")
    dialog.get_by_role("button", name="끊고 화면으로 보기").click()
    expect(dialog).to_have_count(0)
    expect(page.locator(".nw-big")).to_contain_text("2.00%")
    assert actions == ["verify", "screen"]
    page.close()
    print("PASS mock carrier and code error", flush=True)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        try:
            check(browser, base, 390, 844, "ko-KR", "/Banns_Night_Watch_Demo.html", "liq")
            check(browser, base, 320, 568, "ko-KR", "/", "mark")
            check(browser, base, 1440, 900, "en-US", "/", "liq")
            carrier_ui(browser, base)
        finally:
            browser.close()
            server.shutdown()
