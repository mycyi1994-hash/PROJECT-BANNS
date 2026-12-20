"""Browser -> isolated real server -> local stand-in for /v1/messages. No paid calls."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
from threading import Thread
import time
from urllib.request import urlopen
from playwright.sync_api import expect, sync_playwright

folder = Path(__file__).resolve().parents[1]
requests = []

class Model(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path.split("?")[0] == "/v1/messages"
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requests.append(payload)
        msg = "돌파로 본 근거가 무엇인가요?" if len(requests) == 1 else "다른 시나리오도 함께 검토해요."
        result = dict(type="message", id="msg_test", model=payload["model"], role="assistant",
                      content=[dict(type="text", text=msg)], stop_reason="end_turn", stop_sequence=None,
                      usage=dict(input_tokens=20, output_tokens=12))
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(result).encode())

def check(base, invite):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"))
        page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ko-KR",
                                reduced_motion="reduce", service_workers="block")
        page.set_default_timeout(20000)
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        page.on("pageerror", lambda e: print("page error", e))
        page.goto(base)
        assert "view=chat" in page.url
        def click(label):
            page.locator("main, .sheet").get_by_role("button", name=label, exact=True).first.click()
        click("로그인하고 대화하기")
        page.get_by_placeholder("초대 코드").first.fill(invite)
        page.locator(".saved-key input").check()
        click("계정 만들기")
        expect(page.locator(".chat-mode")).to_contain_text("AI 대화", timeout=20000)
        def send(prompt, phrase):
            box = page.get_by_label("메시지", exact=True)
            box.fill(prompt)
            box.press("Enter")
            expect(page.locator(".msg-ai").last).to_contain_text(phrase, timeout=30000)
            expect(page.locator(".msg-actions")).to_be_visible()
        send("저항선을 넘은 것 같아", "근거")
        click("내 기준으로 저장")
        field = page.get_by_label("나의 투자 기준")
        field.fill("추격하기 전에 종가를 확인한다")
        click("저장")
        page.locator(".sheet").wait_for(state="hidden")
        page.reload()
        page.locator(".pick-up").click()
        send("다른 해석도 찾아줘", "시나리오")
        assert len(requests[1]["messages"]) == 3
        assert "저항선" in requests[1]["messages"][0]["content"]
        assert "종가를 확인한다" in requests[1]["messages"][-1]["content"]
        click("새 대화")
        send("어떤 기준을 저장했지?", "시나리오")
        assert len(requests[2]["messages"]) == 1
        assert "종가를 확인한다" in requests[2]["messages"][0]["content"]
        click("내 기록")
        page.once("dialog", lambda d: d.accept())
        click("기준 삭제")
        expect(page.locator(".my-rule")).to_have_count(0)
        click("새 대화")
        send("내 기록을 확인해 줘", "시나리오")
        assert "종가를 확인한다" not in requests[3]["messages"][0]["content"]
        assert "저항선" not in page.evaluate("() => JSON.stringify(localStorage)")
        click("판단 기록")
        page.get_by_label("지금의 판단과 근거").fill("장중 거래량이 늘었다")
        page.get_by_label("생각을 바꿀 조건").fill("종가가 이전 구간 안으로 들어온다")
        page.get_by_label("다시 볼 때").select_option("0")
        click("기록하기")
        page.reload()
        click("다시 볼 판단 1건")
        click("결과 남기기")
        expect(page.locator(".sheet")).to_contain_text("장중 거래량")
        page.get_by_label("실제로 어떤 일이 있었나요?").fill("윗꼬리가 생겼다")
        click("복기 저장")
        expect(page.locator(".decision")).to_contain_text("복기 완료")
        click("반스와 복기 대화 시작")
        expect(page.locator(".msg-actions")).to_be_visible()
        assert len(requests[4]["messages"]) == 1
        assert "윗꼬리가 생겼다" in requests[4]["messages"][0]["content"]
        assert "장중 거래량" not in page.evaluate("() => JSON.stringify(localStorage)")
        click("내 기록")
        page.once("dialog", lambda d: d.accept())
        click("판단 삭제")
        expect(page.locator(".decision")).to_have_count(0)
        click("에이전트")
        click("아침 브리핑")
        click("지금 브리핑 받기")
        expect(page.locator(".card.brief")).to_contain_text("생각을 바꾸시겠어요")
        print("PASS decision log, due reminder, review handoff, removal and personal briefing")
        browser.close()
        print("PASS signup, model transport, saved principle, history, isolation and deletion")

if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as db, ThreadingHTTPServer(("127.0.0.1", 0), Model) as model:
        Thread(target=model.serve_forever, daemon=True).start()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(PATH=os.environ["PATH"], HOME=db, BANNS_DATA_KEY=secrets.token_hex(32), BANNS_PARTNER_DIR=db,
                   ANTHROPIC_API_KEY="local-test-only", ANTHROPIC_BASE_URL=f"http://127.0.0.1:{model.server_port}",
                   BANNS_PARTNER_PORT=str(port))
        def command(name):
            return ["node", "--import", "tsx", "src/" + name + ".ts", "--partner"]
        code = subprocess.check_output(command("invite"), cwd=folder, env=env, text=True).strip()
        proc = subprocess.Popen(command("start"), cwd=folder, env=env)
        try:
            url = f"http://127.0.0.1:{port}"
            for _ in range(180):
                if proc.poll() is not None:
                    raise RuntimeError("server stopped")
                try:
                    with urlopen(url + "/healthz", timeout=1):
                        break
                except OSError:
                    time.sleep(.25)
            check(url, code)
        finally:
            proc.terminate()
            proc.wait(15)
            model.shutdown()
