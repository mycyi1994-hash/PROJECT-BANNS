"""Browser -> isolated real server -> local stand-ins for the model and for ElevenLabs. No paid calls."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import base64
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
from threading import Thread
import time
from urllib.request import Request, urlopen
from playwright.sync_api import expect, sync_playwright
from wallet_browser import Exchange

folder = Path(__file__).resolve().parents[1]
requests = []
VOICE_SECRET = "v" * 40
# The server asks ElevenLabs for a signed URL when a call opens; this answers instead of the internet.
SIGNED = """data:text/javascript,const real = fetch; globalThis.fetch = (url, o) =>
  String(url).startsWith("https://api.elevenlabs.io/") ? Promise.resolve(Response.json(
    {signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_test&token=t"})) : real(url, o)"""

class Model(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path.split("?")[0] == "/v1/messages"
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        requests.append(payload)
        assert payload["stream"], "the app and calls read replies as they are written"
        last = str(payload["messages"][-1]["content"])
        content = [dict(type="text", text="돌파로 본 근거가 무엇인가요?" if len(requests) == 1 else "다른 시나리오도 함께 검토해요.")]
        if "추격하기 전에 종가를 확인한다" in last and "<memories>" not in last:
            content = [dict(type="tool_use", id="toolu_1", name="offer_principle", input=dict(quote="추격하기 전에 종가를 확인한다"))]
        if "tool_result" in last:
            content = [dict(type="text", text="좋은 문장이네요. 기준으로 남겨 둘까요?")]
        stop = "tool_use" if content[0]["type"] == "tool_use" else "end_turn"
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        def event(kind, **data):
            self.wfile.write(f"event: {kind}\ndata: {json.dumps(dict(type=kind, **data))}\n\n".encode())
        event("message_start", message=dict(type="message", id="msg_test", model=payload["model"], role="assistant",
              content=[], stop_reason=None, stop_sequence=None, usage=dict(input_tokens=20, output_tokens=1)))
        for i, block in enumerate(content):
            if block["type"] == "text":
                event("content_block_start", index=i, content_block=dict(type="text", text=""))
                for part in block["text"].split(" "):
                    event("content_block_delta", index=i, delta=dict(type="text_delta", text=part + " "))
            else:
                event("content_block_start", index=i, content_block=dict(block, input={}))
                event("content_block_delta", index=i, delta=dict(type="input_json_delta", partial_json=json.dumps(block["input"])))
            event("content_block_stop", index=i)
        event("message_delta", delta=dict(stop_reason=stop, stop_sequence=None), usage=dict(output_tokens=12))
        event("message_stop")

class Voice:
    """Stands in for ElevenLabs on a call: opens it, hears one sentence, and asks this server what to say."""
    def __init__(self, base):
        self.base, self.sent, self.audio, self.auto, self.said = base, None, 0, True, []
    def connect(self, ws):
        self.ws = ws
        ws.on_message(self.hear)
    def tell(self, kind, **data):
        self.ws.send(json.dumps(dict(type=kind, **data)))
    def hear(self, raw):
        data = json.loads(raw)
        if "user_audio_chunk" in data:
            self.audio += 1
            if self.audio == 3 and self.auto:
                self.turn("지금 안 사면 놓칠 것 같아")
        if data.get("type") != "conversation_initiation_client_data":
            return
        self.sent = data
        self.tell("conversation_initiation_metadata", conversation_initiation_metadata_event=dict(
            conversation_id="conv_1", agent_output_audio_format="pcm_16000", user_input_audio_format="pcm_16000"))
        self.first = data["conversation_config_override"]["agent"]["first_message"]
        self.said = [dict(role="assistant", content=self.first)]
        self.tell("agent_response", agent_response_event=dict(agent_response=self.first, event_id=1))
    def turn(self, words):
        self.tell("user_transcript", user_transcription_event=dict(user_transcript=words, event_id=2))
        body = dict(model="banns", stream=True, elevenlabs_extra_body=self.sent["custom_llm_extra_body"],
                    messages=[dict(role="system", content="unused"), dict(role="assistant", content=self.first), dict(role="user", content=words)])
        ask = Request(self.base + "/v1/chat/completions", json.dumps(body).encode(),
                      {"Authorization": "Bearer " + VOICE_SECRET, "Content-Type": "application/json"})
        with urlopen(ask, timeout=20) as r:
            lines = [x[6:] for x in r.read().decode().split("\n\n") if x.startswith("data: {")]
        self.reply = "".join(json.loads(x)["choices"][0]["delta"].get("content", "") for x in lines)
        self.tell("agent_response", agent_response_event=dict(agent_response=self.reply, event_id=3))
        self.tell("audio", audio_event=dict(audio_base_64=base64.b64encode(bytes(64000)).decode(), event_id=3))

    def say(self, page, words):
        """One more sentence on the call. The server may wait for the app, so the page is kept running meanwhile."""
        self.tell("user_transcript", user_transcription_event=dict(user_transcript=words, event_id=len(self.said) + 2))
        self.said.append(dict(role="user", content=words))
        body = dict(model="banns", stream=True, elevenlabs_extra_body=self.sent["custom_llm_extra_body"],
                    messages=[dict(role="system", content="unused"), *self.said])
        ask = Request(self.base + "/v1/chat/completions", json.dumps(body).encode(),
                      {"Authorization": "Bearer " + VOICE_SECRET, "Content-Type": "application/json"})
        got = {}
        def fetch():
            with urlopen(ask, timeout=20) as r:
                lines = [x[6:] for x in r.read().decode().split("\n\n") if x.startswith("data: {")]
            got["reply"] = "".join(json.loads(x)["choices"][0]["delta"].get("content", "") for x in lines)
        asking = Thread(target=fetch)
        asking.start()
        while asking.is_alive():
            page.wait_for_timeout(50)
        self.said.append(dict(role="assistant", content=got["reply"]))
        self.tell("agent_response", agent_response_event=dict(agent_response=got["reply"], event_id=len(self.said) + 2))
        return got["reply"]

def check(base, invite):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROME_PATH"),
                                     args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_page(viewport={"width": 390, "height": 844}, locale="ko-KR",
                                reduced_motion="reduce", service_workers="block")
        page.set_default_timeout(20000)
        aster = Exchange()
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith((base + "/", base.replace("127.0.0.1", "localhost") + "/"))
                   else aster.answer(r) if "asterdex-testnet.com" in r.request.url else r.abort())
        voice = Voice(base)
        page.route_web_socket("wss://api.elevenlabs.io/**", voice.connect)
        problems = []
        page.on("pageerror", lambda e: problems.append(str(e)))
        page.on("console", lambda m: "Content Security Policy" in m.text and problems.append(m.text))
        # A phone with Face ID.
        phone = page.context.new_cdp_session(page)
        phone.send("WebAuthn.enable")
        phone.send("WebAuthn.addVirtualAuthenticator", dict(options=dict(protocol="ctap2", transport="internal",
            hasResidentKey=True, hasUserVerification=True, isUserVerified=True, automaticPresenceSimulation=True)))
        page.goto(base)
        assert page.url.startswith("http://localhost:") and "view=chat" in page.url, "a passkey needs a name, not an IP"
        base = page.url.split("/?")[0]
        def click(label):
            page.locator("main, .sheet").get_by_role("button", name=label, exact=True).first.click()
        click("시작하기")
        expect(page.get_by_placeholder("초대 코드")).to_be_visible()
        page.goto("about:blank")
        # An invite link fills the code in and leaves the address clean.
        page.goto(base + "/#invite=" + invite)
        expect(page.get_by_role("button", name="시작하기", exact=True)).to_be_visible()
        assert page.locator("input").count() == 0, "nothing to type, and never a key"
        expect(page.get_by_placeholder("초대 코드")).to_have_count(0)
        assert invite not in page.url
        if os.environ.get("SHOT"): page.screenshot(path=os.environ["SHOT"])
        click("시작하기")
        expect(page.locator(".chat-mode")).to_contain_text("AI 대화", timeout=20000)
        # Joining asked for nothing. Face ID is turned on later, and then brings the same account back.
        page.goto(base + "/?view=connect&server=1")
        click("이 기기에서 로그아웃")
        expect(page.get_by_role("alertdialog")).to_contain_text("다시 들어올 수 없어요")
        click("취소")
        click("Face ID 로그인 켜기")
        expect(page.get_by_role("button", name="Face ID 로그인 켜기", exact=True)).to_have_count(0)
        who = "async () => (await (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + localStorage.getItem('banns.server.v1') } })).json()).id"
        account = page.evaluate(who)
        page.evaluate("localStorage.removeItem('banns.server.v1')")
        page.goto(base + "/?view=connect&server=1")
        click("Face ID로 로그인")
        expect(page.locator(".join-panel")).to_have_count(0)
        assert page.evaluate(who) == account
        page.goto(base)
        expect(page.locator(".chat-mode")).to_contain_text("AI 대화", timeout=20000)
        # Banns speaks the language the app is set to, also when it changes after joining.
        def speaks(lang):
            page.evaluate("l => localStorage.setItem('banns.lang.v1', l)", lang)
            page.reload()
            page.wait_for_function("""async l => (await (await fetch('/api/me', { headers: {
              Authorization: 'Bearer ' + localStorage.getItem('banns.server.v1') } })).json()).lang === l""", arg=lang)
        speaks("en")
        speaks("ko")
        def send(prompt, phrase):
            box = page.get_by_label("메시지", exact=True)
            box.fill(prompt)
            box.press("Enter")
            expect(page.locator(".msg-ai").last).to_contain_text(phrase, timeout=30000)
            expect(page.locator(".msg-actions")).to_be_visible()
        send("저항선을 넘은 것 같아", "근거")
        send("추격하기 전에 종가를 확인한다", "남겨 둘까요")
        expect(page.locator(".offer")).to_contain_text("추격하기 전에 종가를 확인한다")
        click("기준으로 남기기")
        expect(page.locator(".offer")).to_have_count(0)
        requests[1:] = []
        page.reload()
        click("내 기록")
        page.get_by_role("radio", name="대화", exact=True).click()
        page.locator(".record-row").first.click()
        send("다른 해석도 찾아줘", "시나리오")
        assert len(requests[1]["messages"]) == 5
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
        page.get_by_role("radio", name="지금", exact=True).click()
        click("기록하기")
        # Closing the sheet steps the browser history back a moment later; a reload in that gap is cancelled.
        page.wait_for_function("() => !document.querySelector('.sheet') && !history.state?.bd")
        page.reload()
        expect(page.locator(".partner-home")).to_contain_text("장중 거래량이 늘었다")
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
        page.locator(".agent-jobs button").filter(has_text="아침 브리핑").click()
        expect(page.locator(".briefing-text")).to_contain_text("생각을 바꾸시겠어요")
        daily = page.get_by_role("switch", name="매일 아침 브리핑", exact=True)
        for on in ("false", "true"):
            daily.click()
            expect(daily).to_have_attribute("aria-checked", on)
            click("뒤로")
            page.locator(".agent-jobs button").filter(has_text="아침 브리핑").click()
            expect(daily).to_have_attribute("aria-checked", on)
        print("PASS decision log, due reminder, review handoff, removal and personal briefing")
        # A live call: opened by the app, heard and spoken by the stand-in, answered by this server.
        click("뒤로")
        click("대화")
        click("새 대화")
        at = len(requests)
        click("말하기")
        expect(page.locator(".stage-mine")).to_have_text("지금 안 사면 놓칠 것 같아", timeout=20000)
        expect(page.locator(".stage-banns")).to_contain_text("다른 시나리오도 함께 검토해요.")
        assert voice.sent["conversation_config_override"]["agent"]["language"] == "ko"
        assert "<now>" in str(requests[at]["messages"][-1]["content"]) and "놓칠 것 같아" in str(requests[at]["messages"][-1]["content"])
        assert voice.first in str(requests[at]["messages"]), "Banns knows how it opened the call"
        click("끝내기")
        expect(page.locator(".msg-user")).to_have_count(1)
        expect(page.locator(".msg-user")).to_contain_text("놓칠 것 같아")
        expect(page.locator(".msg-ai").last).to_contain_text("다른 시나리오")
        assert not problems, problems
        print("PASS live call: signed session, own server's words, captions, call kept as a chat")
        # On a call a sentence acts at once: the app does it on the wallet, and Banns says what the app found.
        click("새 대화")
        click("연습 달러 $1,000 받기")
        expect(page.locator(".wallet-row")).to_contain_text("$1,000")
        voice.auto, voice.sent = False, None
        click("말하기")
        expect(page.locator(".stage-status")).to_have_text("듣고 있어요", timeout=20000)
        assert voice.say(page, "비트 롱 치고 싶어") == "어디까지 내려오면 틀린 거예요?"
        expect(page.locator(".voice-stage .order")).to_have_count(0)
        assert voice.say(page, "49,000") == "얼마 넣을 거예요?"
        at = len(requests)
        voice.say(page, "200불 3배")
        card = page.locator(".voice-stage .order-card")
        expect(card).to_contain_text("BTC 롱 3x")
        expect(card).to_contain_text("49,000")
        assert "as a card" in str(requests[at]), "Banns is told the card is on their screen"
        assert aster.position == 0
        said = voice.say(page, "응 넣어 줘.")
        assert said.startswith("넣었어요. BTC 롱, ") and said.endswith("손절은 49,000이에요."), said
        assert aster.position == 0.012 and float(aster.stop) == 49000, (aster.position, aster.stop)
        expect(card.get_by_role("button", name="넣기", exact=True)).to_have_count(0)
        assert len(requests) == at + 1, "what was done is said without the model"
        assert voice.say(page, "이더 정리해 줘") == "열린 포지션이 없어요."
        assert voice.say(page, "정리해 줘").startswith("BTC 정리했어요"), voice.said[-1]
        assert aster.position == 0
        expect(page.locator(".voice-stage .order")).to_have_count(0)
        click("끝내기")
        expect(page.locator(".msg-ai").last).to_contain_text("BTC 정리했어요")
        assert not problems, problems
        print("PASS on a call: order by voice, card, sent and closed by the user's own words")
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
                   BANNS_PARTNER_PORT=str(port), ELEVENLABS_API_KEY="local-test-only", ELEVENLABS_AGENT_ID="agent_test",
                   BANNS_VOICE_SECRET=VOICE_SECRET)
        def command(name):
            return ["node", "--import", "tsx", "src/" + name + ".ts", "--partner"]
        code = subprocess.check_output(command("invite"), cwd=folder, env=env, text=True).strip()
        proc = subprocess.Popen(["node", "--import", SIGNED, *command("start")[1:]], cwd=folder, env=env)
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
