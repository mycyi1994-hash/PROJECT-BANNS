"""Optional end-to-end check. Build @banns/assistant, then run this with Python Playwright."""
from pathlib import Path
import os, subprocess, tempfile, time, urllib.request, socket
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[3]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = str(sock.getsockname()[1])
base = "http://127.0.0.1:" + port
shots = os.environ.get("WATCH_SCREENSHOTS")

def check(page, width, server):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    def btn(name):
        return page.get_by_role("button", name=name, exact=True)
    def click(name):
        btn(name).click()
    def shot(name):
        if shots:
            page.screenshot(path=str(Path(shots) / ("night-" + str(width) + "-" + name + ".png")))
        assert page.evaluate("document.querySelector('.nw').scrollWidth <= document.querySelector('.nw').clientWidth")
    if server:
        page.goto(base)
    else:
        page.goto(base + "/?view=watch&ref=nano")
    expect(btn("모의 감시 시작")).to_be_visible()
    frame = page.locator(".device").bounding_box()
    assert frame["width"] == (420 if width >= 560 else width)
    assert frame["x"] * 2 + frame["width"] == width
    shot("home")
    click("감시 규칙 수정")
    page.get_by_label("말로 규칙 설정").fill("아침 7시까지 3% 남으면 깨워줘")
    click("미리보기")
    click("이대로 설정")
    click("모의 감시 시작")
    page.get_by_text("위험 진입", exact=False).first.click()
    expect(page.locator(".nw-big")).to_have_text("2.00%")
    shot("breach")
    click("+15초")
    expect(page.locator("dialog.nw-call")).to_be_visible()
    assert page.locator("dialog.nw-call").bounding_box() == frame
    shot("incoming")
    click("받기")
    click("이번 통화 확인")
    expect(page.locator(".nw-reply")).to_contain_text("98,000")
    page.locator(".nw-move").click()
    expect(page.locator(".nw-move")).to_be_enabled()
    click("지금은?")
    expect(page.locator(".nw-reply")).to_contain_text("1.01%")
    shot("talk")
    question = page.get_by_label("통화 질문", exact=True)
    question.fill("네가 정리해 줘")
    question.press("Enter")
    expect(page.locator(".nw-reply")).to_contain_text("조회만")
    page.get_by_role("dialog").get_by_role("button", name="위험 확인", exact=True).click()
    click("종료")
    click("필요했어")
    click("감시 종료")
    click("감시 기록")
    expect(page.locator(".nw-incident")).to_contain_text("6.00% → 2.00%")
    click("뒤로")
    click("개인화")
    click("기록 삭제")
    click("기록 영구 삭제 확인")
    click("가상 기록 3개로 제안 보기")
    expect(btn("다음 감시에 30초 적용")).to_be_visible()
    shot("insight")
    click("다음 감시에 30초 적용")
    click("뒤로")
    expect(page.locator(".nw-rule")).to_contain_text("30초")
    click("감시 설정")
    page.locator(".sheet .nw-item").first.click()
    page.get_by_role("switch", name="Change theme").click()
    page.keyboard.press("Escape")
    click("Start simulation")
    page.get_by_text("Breach", exact=False).first.click()
    page.get_by_text("Recovery",exact=False).first.click()
    expect(page.get_by_text("call canceled",exact=False).first).to_be_visible()
    shot("dark")
    click("Stop watch")
    assert not errors, errors
    print("PASS", width, "server" if server else "local")
    page.close()

def integrated(page):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    def click(name):
        page.get_by_role("button", name=name, exact=True).click()

    page.goto(base + "/?view=overview")
    click("야간 감시 열기")
    click("뒤로")
    expect(page.locator(".night-link")).to_contain_text("야간 감시")
    click("질문")
    page.get_by_label("메시지", exact=True).fill("아침 8시까지 비트코인 청산가 2% 남으면 깨워줘")
    click("보내기")
    expect(page.locator(".nw-chat")).to_contain_text("08:00 KST")
    click("규칙 확인하기")
    rule = page.locator(".nw-rule")
    expect(rule).to_contain_text("2% 이하")
    expect(rule).to_contain_text("08:00 KST")
    click("모의 전화 바로 체험")
    click("거절")
    click("감시 종료")
    expect(rule).to_contain_text("08:00 KST")
    expect(rule).to_contain_text("2% 이하")
    click("모의 감시 시작")
    page.get_by_text("위험 진입", exact=False).first.click()
    click("뒤로")
    expect(page.locator(".nw-chat")).to_contain_text("2.00%")
    expect(page.locator(".night-link.has-alert")).to_be_visible()
    expect(page.locator("dialog.nw-call")).to_be_visible(timeout=20000)
    click("받기")
    click("이번 통화 확인")
    expect(page.locator(".nw-reply")).to_contain_text("98,000")
    click("종료")
    click("감시 상태 보기")
    click("감시 종료")
    click("뒤로")
    click("메뉴")
    click("내 규칙")
    page.get_by_label("새 규칙", exact=True).fill("아침 9시까지 2.5% 남으면 깨워줘")
    click("규칙 만들기")
    expect(page.locator(".nw-chat").last).to_contain_text("09:00 KST")
    assert not errors, errors
    print("PASS Banns onboarding, chat, draft, shortcut, cross-tab call and rules")
    page.close()

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    server = subprocess.Popen(["node", "--import", "tsx", "apps/watch/src/start.ts"], cwd=root,
        env={**{k:v for k,v in os.environ.items() if not k.startswith("WATCH_")}, "WATCH_PORT":port, "WATCH_DATA_DIR":tmp, "WATCH_MODE":"demo"})
    try:
        for _ in range(80):
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(base+"/api/night/state", timeout=1):
                    break
            except OSError:
                time.sleep(.1)
        browser = p.chromium.launch(executable_path=os.environ.get("CHROME_PATH"), args=["--no-sandbox"])
        for w, h, remote in [(390,844,True),(1280,880,False),(320,730,False)]:
            page = browser.new_page(viewport={"width":w,"height":h},locale="ko-KR",reduced_motion="reduce")
            page.route("https://**/*",lambda r:r.abort())
            check(page,w,remote)
        page = browser.new_page(viewport={"width":390,"height":844}, locale="ko-KR", reduced_motion="reduce")
        page.route("https://**/*", lambda r: r.abort())
        integrated(page)
        page=browser.new_page(locale="en-US")
        page.route("https://**/*", lambda r: r.abort())
        page.goto(base+"/?view=overview")
        page.add_script_tag(url=base+"/banns-night-watch.js")
        page.evaluate("document.body.appendChild(document.createElement('banns-night-watch'))")
        href=page.locator("banns-night-watch a").get_attribute("href")
        assert href==base+"/?view=watch&ref=nano"
        page.goto(href)
        page.locator(".nw-try").click()
        page.get_by_role("button",name="Answer",exact=True).click()
        page.get_by_role("button",name="Confirm this call",exact=True).click()
        expect(page.locator(".nw-reply")).to_contain_text("98,000")
        print("PASS NanoTradingClub embed and walkthrough")
        browser.close()
    finally:
        server.terminate()
        server.wait(timeout=10)
