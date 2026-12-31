// node check-request.mjs path/to/Banns_Night_Watch_Demo.html
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

assert(process.argv[2], "Usage: node check-request.mjs <standalone-demo.html>");
const body = await readFile(process.argv[2]);
const url = "http://demo.invalid/";
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium" });
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 850 },
    locale: "ko-KR",
    reducedMotion: "reduce",
    serviceWorkers: "block",
    offline: true,
  });
  p.setDefaultTimeout(6500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.context().route("**/*", (route) => {
    const r = route.request();
    if (r.url() === url && r.method() === "GET" && r.isNavigationRequest())
      return route.fulfill({ body, contentType: "text/html; charset=utf-8" });
    errors.push(r.method() + " " + r.url());
    return route.abort();
  });

  const request = p.getByRole("textbox", { name: "요청 내용" });
  const attach = p.getByRole("checkbox", { name: "시세 첨부" });
  const send = p.getByRole("button", { name: "보내기", exact: true });
  const recent = p.locator(".recentThreads button");
  const back = async () => {
    await p.locator(".desk-rail nav button,.ds-return").filter({ visible: true }).first().click();
    await request.waitFor();
    assert.equal(await request.inputValue(), "");
    assert(await send.isDisabled());
  };
  const read = async (question) => {
    await p.locator(".msg-actions").first().waitFor();
    assert.equal(await p.locator(".msg-user").count(), 1);
    assert.equal(await p.locator(".msg-ai").count(), 1);
    assert.equal(await p.locator(".msg-user .bubble").innerText(), question);
    assert.equal(await p.locator(".composer textarea").inputValue(), "");
    assert.match(await p.locator(".chat-mode").innerText(), /예시 답변/);
    return {
      prompt: await p.locator(".review-input div").textContent(),
      reply: await p.locator(".msg-ai").innerText(),
    };
  };

  await p.goto(url);
  await request.waitFor();
  assert(await attach.isChecked());
  assert(await send.isDisabled());
  const question = "10 WBNB 매도 시 예상 수령액은?";
  await request.fill(question);
  for (const flags of [{ isComposing: true }, { repeat: true }]) {
    await request.dispatchEvent("keydown", { key: "Enter", bubbles: true, ...flags });
    assert.equal(await request.inputValue(), question);
  }
  await request.press("Enter");
  const attached = await read(question);
  assert.match(attached.prompt, /BSC #\d+ .*PancakeSwap V2 · 10 WBNB/);
  assert.match(attached.reply, /10 WBNB 매도.*4,680\.7638 USDT/);
  assert.match(attached.reply, /모의 계산/);
  await back();
  assert.equal(await recent.count(), 1);
  console.log("PASS Korean IME, Enter repeat protection, one send and exact 10 WBNB estimate");

  const plain = "20 WBNB 매도 수수료를 설명해 줘";
  await request.fill(plain);
  await attach.uncheck();
  assert.equal(await request.inputValue(), plain);
  await send.dblclick();
  const detached = await read(plain);
  assert.doesNotMatch(detached.prompt, /BSC #|PancakeSwap V2/);
  assert.doesNotMatch(detached.reply, /모의 계산 · BSC #/);
  assert.match(detached.reply, /시세가 첨부되지 않았습니다/);
  await back();
  assert.equal(await recent.count(), 2);
  console.log("PASS disabled price attachment and rapid double-click create just one conversation");

  await p.reload();
  await request.waitFor();
  assert.equal(await recent.count(), 2);
  await recent.filter({ hasText: question }).click();
  assert.deepEqual(await read(question), attached);
  await back();
  assert.equal(await recent.count(), 2);
  console.log("PASS original answer and request preserved on reload and reopening");

  const buy = "10 WBNB 매수 시 비용은?";
  await request.fill(buy);
  await attach.check();
  await send.click();
  const purchase = await read(buy);
  assert.doesNotMatch(purchase.prompt, /PancakeSwap V2/);
  assert.match(purchase.reply, /매수 비용은 계산할 수 없습니다/);
  assert.doesNotMatch(purchase.reply, /예상 수령액|4,680\.7638 USDT/);
  await back();
  console.log("PASS buy request cannot be answered with a sell estimate");

  await request.fill("검토가 끝나면 다시 쓰겠습니다.");
  await p.locator(".oh-bio").nth(1).click();
  await p.waitForFunction(() => document.activeElement === document.querySelector(".requestBox textarea"));
  assert.equal(await p.locator(".sendTo select").inputValue(), "1");
  await recent.filter({ hasText: question }).click();
  await read(question);
  await p.locator(".desk-rail nav button,.ds-return").filter({ visible: true }).first().click();
  await request.waitFor();
  assert.equal(await request.inputValue(), "검토가 끝나면 다시 쓰겠습니다.");
  assert.equal(await p.locator(".sendTo select").inputValue(), "1");
  await p.locator(".oh-bio").first().click();
  await request.clear();
  console.log("PASS teammate shortcut and unsent draft survive reading another conversation");

  await p.setViewportSize({ width: 390, height: 844 });
  const invalid = "0 WBNB 매도 시 수령액은?";
  await request.fill(invalid);
  await attach.check();
  await send.click();
  const refused = await read(invalid);
  assert.match(refused.reply, /WBNB 수량을 확인/);
  assert.doesNotMatch(refused.prompt, /BSC #/);
  await back();
  await p.getByRole("button", { name: "메뉴", exact: true }).click();
  await recent.filter({ hasText: plain }).click();
  assert.deepEqual(await read(plain), detached);
  await back();
  assert.deepEqual(errors, []);
  console.log("PASS mobile invalid amount, history and return, no external requests or browser errors");
} finally {
  await browser.close();
}
