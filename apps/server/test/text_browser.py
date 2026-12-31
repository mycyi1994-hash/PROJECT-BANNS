"""Build the app first. No fine print: every screen is read for small type and for sentences that explain the screen."""
import re
from call_browser import Static, ThreadingHTTPServer, Thread, partial, sync_playwright, dist, os

# What may stand on a screen: figures, the names of buttons and fields, what Banns or the user said, and a
# mark that something is a sample. Two limits of the product are said in plain sentences on purpose.
ALLOWED = ("읽기 전용 · 수신이나 청산 방지를 보장하지 않아요.", "바이낸스 주문은 막지 않아요")
VIEWS = ["chat", "overview", "records", "trade", "today", "connect", "watch", "watchHistory", "watchInsights", "settings",
         "inbox", "rules", "portfolio", "activity", "journal", "tasks", "checkup", "lab", "report", "companions"]
READ = """() => {
  const small = [], says = [];
  for (const e of document.querySelectorAll("main *, .sidebar.is-open *, .sheet *")) {
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim()).join(" ").trim();
    if (!own) continue;
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.closest(".sr-only")) continue;
    // The figures on a chart's axes are the one exception to the smallest size.
    if (parseFloat(getComputedStyle(e).fontSize) < 14.95 && !e.closest("svg")) small.push(own.slice(0, 60));
    const speech = ".msg, .bubble, .stage-words, .hold, .briefing-text, .trade-say, [role=alert], [role=alertdialog], .toast, button, h1, .decision, .my-rule, .nw-reply";
    if (own.length >= 14 && /(요|다|음|함)[.]?$|[.]$/.test(own) && !e.closest(speech)) says.push(own.slice(0, 90));
  }
  return { small, says };
}"""

def check(page, where, found):
    assert not found["small"], (where, "smaller than 15px", found["small"][:5])
    extra = [x for x in found["says"] if x not in ALLOWED]
    assert not extra, (where, "explains the screen", extra)

if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Static, directory=str(dist))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}/"
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        try:
            for width, height in [(390, 844), (1440, 900)]:
                page = browser.new_page(viewport={"width": width, "height": height}, locale="ko-KR", service_workers="block")
                page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
                for view in VIEWS:
                    page.goto(base + "?view=" + view)
                    page.wait_for_timeout(350)
                    check(page, view, page.evaluate(READ))
                # The screens that ran on sample figures are not offered in the menu.
                page.goto(base)
                page.get_by_role("button", name="전체 메뉴" if width >= 900 else "메뉴", exact=True).first.click()
                menu = page.locator(".sidebar")
                menu.get_by_role("button", name="오늘 일정", exact=True).wait_for()
                for gone in ("금고 규칙", "자산", "활동 기록", "매매 일지", "예약 작업", "보안 점검", "알림", "방어 테스트", "주간 리포트", "금고 · 실험 기능"):
                    assert menu.get_by_role("button", name=gone, exact=True).count() == 0, gone
                page.goto(base + "?view=today")
                assert page.get_by_role("button", name=re.compile("^알림")).count() == 0
                page.goto(base)
                box = page.get_by_label("메시지", exact=True)
                box.fill("거래량도 터졌고 저항선을 돌파했어.")
                box.press("Enter")
                page.locator(".msg-ai .msg-actions").wait_for()
                check(page, "conversation", page.evaluate(READ))
                page.close()
                print("PASS text", width, flush=True)
        finally:
            browser.close()
            server.shutdown()
