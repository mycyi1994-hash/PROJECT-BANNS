"""Build the app first. The wallet from nothing to a finished trade, against a stand-in for Aster's testnet."""
from call_browser import Static, ThreadingHTTPServer, Thread, partial, sync_playwright, expect, dist, os, Path
from urllib.parse import urlsplit, parse_qs
import re
import time

shots = os.getenv("PARTNER_SCREENSHOTS")

class Exchange:
    """Enough of the exchange to hold one position."""
    def __init__(self):
        self.ready = False
        self.position = 0
        self.stop = None
        self.fills = []
        self.leverage = 1
        self.price = 50000
        self.refuse_stop = False
        self.result = "12.5"
        self.agent = None
    def answer(self, route):
        r, url = route.request, urlsplit(route.request.url)
        q = {k: v[0] for k, v in parse_qs(r.post_data if r.post_data and r.method != "GET" and "faucet" not in url.path else url.query, keep_blank_values=True).items()}
        path = url.path.rsplit("/", 1)[-1]
        ok = lambda x, status=200: route.fulfill(json=x, status=status, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
        if r.method == "OPTIONS":
            return ok({})
        now = int(time.time() * 1000)
        if path == "time": return ok(dict(serverTime=now))
        if path == "klines": return ok([[now, "0", "0", "0", str(self.price + (i * 37) % 400), "1"] for i in range(97)])
        if path == "premiumIndex": return ok(dict(markPrice="0.4" if "ASTER" in url.query else str(self.price)))
        if path == "exchangeInfo":
            return ok(dict(symbols=[dict(symbol="BTCUSDT", filters=[dict(filterType="LOT_SIZE", stepSize="0.001"), dict(filterType="PRICE_FILTER", tickSize="0.10"), dict(filterType="MIN_NOTIONAL", notional="5")])]))
        if path == "registerAndApproveAgent":
            self.agent = q
            return ok(dict(code=200, msg="success"))
        if path == "info": return ok(dict(data=dict(enable=True, claimInfoList=[dict(asset=a, maxAvailable=1000) for a in ("USDT", "ASTER")])))
        if path == "claim":
            self.ready = True
            return ok(dict(code="000000", success=True, data={}))
        if not self.ready: return ok(dict(code=-5050, msg="This function can only be used after deposit"), 400)
        assert q.get("signature"), path
        if path == "account": return ok(dict(assets=[dict(asset="USDT", walletBalance="1000", marginBalance="1000", availableBalance="1000")]))
        if path == "positionRisk":
            return ok([dict(symbol="BTCUSDT", positionAmt=str(self.position), entryPrice="50000", markPrice=str(self.price), leverage=str(self.leverage), unRealizedProfit="0", liquidationPrice="0")])
        if path == "openOrders": return ok([dict(symbol="BTCUSDT", type="STOP_MARKET", stopPrice=self.stop)] if self.stop else [])
        if path == "income": return ok([])
        if path == "userTrades": return ok(self.fills if q["symbol"] == "BTCUSDT" else [])
        if path == "leverage": self.leverage = int(q["leverage"])
        if path == "allOpenOrders": self.stop = None
        if path == "order":
            if q["type"] == "STOP_MARKET":
                if self.refuse_stop: return ok(dict(code=-2021, msg="Order would immediately trigger."), 400)
                self.stop = q["stopPrice"]
            else:
                size = float(q["quantity"])
                self.position = round(self.position + (size if q["side"] == "BUY" else -size), 6)
                self.fills.append(dict(symbol="BTCUSDT", id=len(self.fills), side=q["side"], price=str(self.price), qty=q["quantity"],
                                       realizedPnl=self.result if len(self.fills) % 2 else "0", commission="0", commissionAsset="ASTER", time=now))
            return ok(dict(executedQty=q.get("quantity", "0"), avgPrice=str(self.price), updateTime=now))
        return ok(dict(code=200))

def exercise(browser, base, width, height):
    page = browser.new_page(viewport=dict(width=width, height=height), locale="ko-KR", reduced_motion="reduce", service_workers="block")
    page.set_default_timeout(15000)
    aster, errors = Exchange(), []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else aster.answer(r) if "asterdex-testnet.com" in r.request.url else r.abort())
    page.route_web_socket("wss://fstream.asterdex-testnet.com/**", lambda ws: ws.close())
    def key(label):
        return page.locator("main").get_by_role("button", name=label, exact=True).first
    def shot(name):
        page.wait_for_timeout(200)
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth")
        for box in page.locator("main button:visible").evaluate_all("es=>es.map(e=>[e.innerText,e.getBoundingClientRect().height])"):
            assert box[1] >= 43.9, box
        # No fine print: what is not worth reading is not on the screen.
        fine = page.evaluate("""() => [...document.querySelectorAll("main *")].filter(e => e.checkVisibility({visibilityProperty: true, opacityProperty: true})
          && !e.closest(".sr-only") && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 15).map(e => e.textContent)""")
        assert all(x.startswith(("진입", "틀리면", "손절")) or x == "예시 답변" for x in fine), fine
        if shots:
            page.screenshot(path=str(Path(shots) / f"wallet-{width}-{name}.png"))
    page.add_init_script("""
      window.SpeechRecognition = class { start() { this.onaudiostart(); } abort() {} };
      Object.defineProperty(window, "speechSynthesis", {value: { speak(u) { window.spoken = u; this.speaking = true; setTimeout(() => u.onend?.(), 600); }, cancel() { this.speaking = false; } }});
    """)
    page.goto(base + "/")
    expect(page.locator(".scene-head strong")).to_have_text("$0")
    shot("new")
    key("연습 달러 $1,000 받기").click()
    expect(page.locator(".scene-head strong")).to_have_text("$1,000")
    assert (aster.agent["canPerpTrade"], aster.agent["canSpotTrade"], aster.agent["canWithdraw"]) == ("true", "false", "false")

    # The amount, the leverage and the price of being wrong come before the order.
    key("매매").click()
    expect(page.locator(".trade-form [role=status]")).to_contain_text("−$12")
    wrong = page.get_by_role("slider", name="틀렸다고 볼 가격")
    at = float(wrong.get_attribute("aria-valuenow"))
    wrong.press("ArrowDown")
    expect(wrong).not_to_have_attribute("aria-valuenow", re.compile(f"^{at:g}$"))
    page.get_by_label("넣을 금액").fill("5000")
    expect(page.locator(".trade-form [role=status]")).to_contain_text("쓸 수 있는 돈")
    expect(key("롱 넣기")).to_be_disabled()
    page.get_by_label("넣을 금액").fill("200")
    page.get_by_label("들어가는 이유").fill("종가 확인하고 들어감")
    shot("trade")
    key("롱 넣기").click()
    expect(page.locator(".scene-pill")).to_contain_text("BTC 롱")
    assert aster.position == 0.012 and aster.stop, "in, and with a stop"
    shot("holding")
    page.locator(".scene-pill").click()
    shot("held")
    key("정리하기").click()
    expect(key("롱 넣기")).to_be_visible()
    assert aster.position == 0 and not aster.stop

    # When the stop is refused there is no trade either.
    aster.refuse_stop = True
    key("롱 넣기").click()
    expect(page.locator(".toast")).to_contain_text("손절이 걸리지 않아")
    assert aster.position == 0

    aster.refuse_stop = False

    # A line that sounds like nerves: Banns steps in front, says why, and the order waits.
    page.get_by_label("들어가는 이유").fill("놓칠까 봐")
    key("롱 넣기").dblclick()
    stage = page.locator(".is-holding")
    expect(stage).to_contain_text("놓칠까 봐")
    assert "잠깐만요" in page.evaluate("window.spoken.text") and aster.position == 0, "said aloud, nothing sent"
    shot("hold-words")
    # Talking it over opens the call with that very order, and comes back to the choice.
    key("반스랑 얘기하기").click()
    expect(page.locator(".stage-banns")).to_contain_text("지금 어떤 마음이에요?")
    shot("hold-talk")
    key("끝내기").click()
    expect(stage).to_contain_text("얘기해 보니 어때요?")
    page.wait_for_timeout(500)
    shot("hold-after")
    key("10분 쉴게").click()
    expect(page.locator("[role=timer]")).to_contain_text(re.compile(r"^(10:00|9:5\d)$"))
    expect(key("롱 넣기")).to_have_count(0)
    shot("rest")
    key("뒤로").click()
    expect(page.locator(".scene-pill")).to_contain_text("쉬는 중")
    shot("rest-home")
    page.locator(".scene-pill").click()
    key("그만 쉬기").click()

    # Right after a loss it says so. The user still decides.
    aster.result = "-9"
    key("롱 넣기").click()
    page.locator(".scene-pill").click()
    key("정리하기").click()
    key("롱 넣기").click()
    expect(stage).to_contain_text("방금 손절했어요.")
    shot("hold-loss")
    expect(key("그래도 넣기")).to_be_disabled()
    key("그래도 넣기").click()
    expect(page.locator(".scene-pill")).to_contain_text("BTC 롱")
    assert aster.position == 0.012 and aster.stop
    page.locator(".scene-pill").click()
    key("정리하기").click()

    expect(key("롱 넣기")).to_be_visible()
    key("뒤로").click()
    key("내 매매").click()
    expect(page.locator(".trades .is-rest")).to_contain_text("“놓칠까 봐”")
    expect(page.locator(".trades")).to_contain_text("그래도 넣음")
    expect(page.locator(".trades li").last).to_contain_text("“종가 확인하고 들어감”")
    expect(page.locator(".trades li").last).to_contain_text("+$12.50")
    shot("trades")
    # The wallet is still here after a reload.
    page.reload()
    expect(page.locator(".scene-head strong")).to_have_text("$1,000")
    key("입금").click()
    expect(key("받기")).to_be_visible()
    shot("deposit")
    assert not errors, errors
    page.close()
    print("PASS wallet", width, flush=True)

def desk(browser, base, width, height):
    """With room there is one screen: the chart, and the order beside it. The exchange drops the first try."""
    page = browser.new_page(viewport=dict(width=width, height=height), locale="ko-KR", reduced_motion="reduce", service_workers="block")
    page.set_default_timeout(15000)
    aster, errors, dropped = Exchange(), [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    def answer(route):
        if "registerAndApprove" in route.request.url and route.request.method == "POST" and len(dropped) < 2:
            dropped.append(1)
            return route.fulfill(status=400, json=dict(msg="The request has timed out."), headers={"access-control-allow-origin": "*"})
        aster.answer(route)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else answer(r) if "asterdex-testnet.com" in r.request.url else r.abort())
    page.route_web_socket("wss://fstream.asterdex-testnet.com/**", lambda ws: ws.close())
    page.add_init_script("window.SpeechRecognition = class { start() { this.onaudiostart(); } abort() {} };")
    panel = page.locator(".desk-panel")
    def key(label, where=page.locator("main")):
        return where.get_by_role("button", name=label, exact=True).first
    page.goto(base + "/")
    key("받기", panel).click()
    expect(page.locator(".scene-head strong")).to_have_text("$1,000")
    assert len(dropped) == 2, "a dropped answer is asked for again"
    # Nothing is off the screen or small, and the order is in reach without a page of its own.
    assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth && e.scrollHeight<=innerHeight")
    assert panel.evaluate("e=>e.scrollHeight<=e.clientHeight+1")
    page.get_by_label("들어가는 이유").fill("놓칠까 봐")
    key("롱 넣기", panel).click()
    expect(page.locator(".is-holding")).to_contain_text("놓칠까 봐")
    key("반스랑 얘기하기").click()
    expect(page.locator(".stage-banns")).to_contain_text("지금 어떤 마음이에요?")
    key("끝내기").click()
    expect(page.locator(".is-holding")).to_contain_text("얘기해 보니 어때요?")
    key("그래도 넣기").click()
    expect(panel.locator(".held-name")).to_have_text("BTC 롱 3x")
    assert aster.stop
    if shots:
        page.wait_for_timeout(300)
        page.screenshot(path=str(Path(shots) / f"wallet-{width}-desk.png"))
    key("정리하기", panel).click()
    expect(key("롱 넣기", panel)).to_be_visible()
    key("글로 쓰기").click()
    page.get_by_label("메시지", exact=True).fill("돌파했어")
    page.keyboard.press("Enter")
    expect(page.locator(".msg-ai")).to_be_visible()
    key("뒤로").click()
    expect(panel).to_be_visible()
    key("내 매매").click()
    expect(page.locator(".trades")).to_contain_text("그래도 넣음")
    assert not errors, errors
    page.close()
    print("PASS desk", width, flush=True)

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        try:
            for size in [(390, 844), (320, 568), (820, 1180)]:
                exercise(browser, f"http://127.0.0.1:{server.server_port}", *size)
            for size in [(2560, 1316), (1440, 860), (1024, 700)]:
                desk(browser, f"http://127.0.0.1:{server.server_port}", *size)
        finally:
            browser.close()
            server.shutdown()
