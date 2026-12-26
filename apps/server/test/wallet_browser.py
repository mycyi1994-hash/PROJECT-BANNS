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
        if path == "klines":
            span = 900000
            last = now // span * span
            rows = []
            for i in range(61):
                at, c = last - (60 - i) * span, self.price + (i * 37) % 400
                rows.append([at, str(c - 20), str(c + 60), str(c - 80), str(c), "5", at + span - 1])
            return ok(rows)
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
    aster, errors, dropped = Exchange(), [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    def answer(route):
        # The test exchange cuts itself off: the first two tries at making a wallet get no answer.
        if "registerAndApprove" in route.request.url and route.request.method == "POST" and len(dropped) < 2:
            dropped.append(1)
            return route.fulfill(status=400, json=dict(msg="The request has timed out."), headers={"access-control-allow-origin": "*"})
        aster.answer(route)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else answer(r) if "asterdex-testnet.com" in r.request.url else r.abort())
    page.add_init_script("""
      window.SpeechRecognition = class { start() { this.onaudiostart(); } abort() {} };
      Object.defineProperty(window, "speechSynthesis", {value: { speak(u) { window.spoken = u; this.speaking = true; setTimeout(() => u.onend?.(), 600); }, cancel() { this.speaking = false; } }});
    """)
    def key(label, where="main, .sheet, .hold, .desk-rail"):
        return page.locator(where).get_by_role("button", name=label, exact=True).first
    def tab(label):
        key(label).click()
    def shot(name):
        page.wait_for_timeout(200)
        assert page.locator("body").evaluate("e=>e.scrollWidth<=innerWidth")
        if shots:
            page.screenshot(path=str(Path(shots) / f"wallet-{width}-{name}.png"))
    form = page.locator(".trade-form")
    page.goto(base + "/")
    # The first screen is the one it always was, with one line for the wallet.
    expect(page.locator(".partner-home h1")).to_have_text("뭐가 마음에 걸려요?")
    shot("home")
    key("연습 달러 $1,000 받기").click()
    expect(page.locator(".wallet-row")).to_contain_text("$1,000")
    assert len(dropped) == 2, "a dropped answer is asked for again"
    assert (aster.agent["canPerpTrade"], aster.agent["canSpotTrade"], aster.agent["canWithdraw"]) == ("true", "false", "false")
    page.locator(".wallet-row").click()
    expect(page.locator(".wallet-card > strong")).to_have_text("$1,000")
    expect(page.locator(".agent-jobs button")).to_have_count(4)
    shot("agent")

    # The amount, the leverage and the price of being wrong come before the order.
    key("매매").click()
    risk = form.locator("[role=status]")
    expect(risk).to_contain_text("−$12")
    page.locator(".chart-plot").press("ArrowDown")
    expect(risk).not_to_contain_text("−$12")
    page.get_by_label("넣을 금액").fill("5000")
    expect(risk).to_contain_text("쓸 수 있는 돈")
    expect(key("롱 넣기")).to_be_disabled()
    page.get_by_label("넣을 금액").fill("200")
    page.get_by_label("들어가는 이유").fill("종가 확인하고 들어감")
    shot("trade")
    key("롱 넣기").click()
    expect(page.locator(".trade-held")).to_contain_text("BTC 롱 3x")
    assert aster.position == 0.012 and aster.stop, "in, and with a stop"
    expect(page.locator(".chart-line.is-entry")).to_have_count(1)
    expect(page.locator(".chart-line.is-stop")).to_have_count(1)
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
    hold = page.locator(".hold")
    expect(hold).to_contain_text("놓칠까 봐")
    assert "잠깐만요" in page.evaluate("window.spoken.text") and aster.position == 0, "said aloud, nothing sent"
    shot("hold")
    # Talking it over opens the call about that very order, and comes back to the choice.
    key("반스랑 얘기하기").click()
    expect(page.locator(".stage-banns")).to_contain_text("지금 어떤 마음이에요?")
    key("끝내기").click()
    expect(hold).to_contain_text("얘기해 보니 어때요?")
    key("10분 쉴게").click()
    expect(page.locator("[role=timer]")).to_contain_text(re.compile(r"^(10:00|9:5\d)$"))
    expect(key("롱 넣기")).to_have_count(0)
    shot("rest")
    key("그만 쉬기").click()

    # Right after a loss it says so. The user still decides.
    aster.result = "-9"
    key("롱 넣기").click()
    expect(page.locator(".trade-held")).to_be_visible()
    key("정리하기").click()
    key("롱 넣기").click()
    expect(hold).to_contain_text("방금 손절했어요.")
    expect(key("그래도 넣기")).to_be_disabled()
    key("그래도 넣기").click()
    expect(page.locator(".trade-held")).to_contain_text("BTC 롱")
    assert aster.position == 0.012 and aster.stop
    key("정리하기").click()
    expect(key("롱 넣기")).to_be_visible()

    # With the switch off, Banns stays out of the way.
    page.goto(base + "/?view=overview")
    page.get_by_role("switch", name="급할 때 막아서기").click()
    key("매매").click()
    key("롱 넣기").click()
    expect(page.locator(".trade-held")).to_be_visible()
    expect(hold).to_have_count(0)
    key("정리하기").click()
    expect(key("롱 넣기")).to_be_visible()

    # Said in the conversation, an order is drawn on the chart and laid out as a card. Sending is the user's tap.
    def say(line):
        box = page.get_by_label("메시지", exact=True)
        box.fill(line)
        box.press("Enter")
    page.goto(base + "/")
    say("비트 어때?")
    expect(page.locator(".msg-ai .msg-actions")).to_be_visible()
    expect(page.locator(".order")).to_have_count(0)
    say("이더 숏 치고 싶어")
    expect(page.locator(".msg-ai").last).to_have_text(re.compile("어디까지 오르면 틀린 거예요"))
    expect(page.locator(".order")).to_have_count(0), "no card without the price of being wrong"
    page.goto(base + "/")
    say("비트 롱 치고 싶어")
    expect(page.locator(".msg-ai").last).to_have_text(re.compile("어디까지 내려오면 틀린 거예요"))
    say("49,000")
    expect(page.locator(".msg-ai").last).to_have_text(re.compile("얼마 넣을 거예요"))
    say("200불 3배")
    card = page.locator(".order").last
    expect(card.locator(".order-card")).to_contain_text("BTC 롱 3x")
    expect(card.locator(".order-card")).to_contain_text("$200")
    expect(card.locator(".order-card")).to_contain_text("49,000")
    expect(card.locator(".chart-zone")).to_have_count(1)
    # The stop line is drawn at the price that was said: read back from the chart's own scale.
    drawn = card.locator("svg").evaluate("""svg => {
      const y = e => e.getBoundingClientRect().top, grid = [...svg.querySelectorAll(".chart-grid")].map(g => [Number(g.querySelector("text").textContent.replace(/,/g, "")), y(g.querySelector("path"))]);
      const [a, b] = [grid[0], grid.at(-1)], line = y(svg.querySelector(".chart-line.is-stop path"));
      return [a[0] + (line - a[1]) * (b[0] - a[0]) / (b[1] - a[1]), Math.abs((b[0] - a[0]) / (b[1] - a[1]))];
    }""")
    assert abs(drawn[0] - 49000) <= drawn[1] * 1.5, drawn
    shot("order")
    card.get_by_role("button", name="넣기", exact=True).click()
    # While it is being sent the button says so; once the position is open the button is gone.
    expect(card.locator(".order-card .btn")).to_have_count(0)
    assert aster.position == 0.012 and float(aster.stop) == 49000, (aster.position, aster.stop)
    page.goto(base + "/?view=trade")
    key("정리하기").click()
    expect(key("롱 넣기")).to_be_visible()
    # A rushed sentence still gets its card, and Banns steps in when it is sent.
    page.get_by_role("button", name="뒤로", exact=True).first.click()
    page.goto(base + "/?view=overview")
    page.get_by_role("switch", name="급할 때 막아서기").click()
    page.goto(base + "/")
    say("놓칠까 봐 비트 롱 200불 3배 49,000 깨지면 손절")
    page.locator(".order").last.get_by_role("button", name="넣기", exact=True).click()
    # The loss a moment ago comes before the words: it is the stronger reason.
    expect(page.locator(".hold")).to_contain_text("방금 손절했어요.")
    assert aster.position == 0
    key("10분 쉴게").click()
    key("그만 쉬기").click()

    page.goto(base + "/?view=records")
    page.get_by_role("radio", name="매매", exact=True).click()
    expect(page.locator(".records")).to_contain_text("“비트 롱 치고 싶어”")
    page.locator("button.trade-row").first.click()
    expect(page.locator(".records .chart-mark")).to_have_count(2)
    expect(page.locator(".trade-row").filter(has_text="쉼").last).to_contain_text("“놓칠까 봐”")
    expect(page.locator(".records")).to_contain_text("그래도 넣음")
    shot("records")
    # The wallet is still here after a reload.
    page.goto(base + "/")
    expect(page.locator(".wallet-row")).to_contain_text("$1,000")
    assert not errors, errors
    page.close()
    print("PASS wallet", width, flush=True)

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        try:
            for size in [(390, 844), (320, 568), (1440, 900)]:
                exercise(browser, f"http://127.0.0.1:{server.server_port}", *size)
        finally:
            browser.close()
            server.shutdown()
