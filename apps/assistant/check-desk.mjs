import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium" });
const base = process.env.BASE || "http://localhost:5173/";
const p = await browser.newPage({
  viewport: { width: 1440, height: 940 },
  locale: "ko-KR",
  reducedMotion: "reduce",
  serviceWorkers: "block",
});
p.setDefaultTimeout(8500);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("request", (r) => {
  if (r.method() !== "POST") return;
  if (!r.url().includes("bnbchain.org")) errors.push("unexpected POST: " + r.url());
  else if (
    !["eth_getBlockByNumber", "eth_chainId", "eth_call", "eth_getTransactionReceipt"].includes(
      r.postDataJSON().method,
    )
  )
    errors.push("unexpected RPC");
});
const shot = async (name) => {
  await p.mouse.move(2, 2);
  await p.waitForTimeout(160);
  await p.screenshot({ path: "checks/" + name + ".png" });
};
const dialog = p.getByRole("dialog");
const button = (name, root = p) => root.getByRole("button", { name, exact: typeof name === "string" });
const press = (name, root = dialog) => button(name, root).click();
const click = (name) => press(name, p);
const request = p.locator(".requestBox textarea");
const market = p.locator(".ink-market");
const home = async () => {
  await request.waitFor();
  await p.evaluate(() => document.fonts.ready);
};
const showPrices = async () => {
  if (!(await market.isVisible())) await click(/^(시세 비교|Compare prices)$/);
  await market.waitFor();
};
const openTool = async (name) => {
  const panel = p.locator(".oh-panel");
  if (!(await button(name, panel).isVisible())) await press(/^(업무 도구|Tools)$/, panel);
  await press(name, panel);
};
const back = async () => {
  await p.locator(".desk-rail nav button,.ds-return").filter({ visible: true }).first().click();
  await home();
};
const layout = async () => {
  const bad = await p
    .locator(
      "html,.oh-area,.oh-scroll,.oh-panel,.oh-main,.oh-top,.oh-body,.oh-bar,.requestBox,.pf-header,.pf-tools,.pf-office,.pf-row,.ds-office-actions,.studioBar,.priceGrid,.railBody,.pf-layout,.pf-details,.personHero,.personFocus,.ds-body,.ink-mast,.ink-brief,.ink-quote,.ink-options,.ink-tabs,.ink-view,.ink-fixed,.directory,.ds-board,dialog,.ds-modal,.marketDepth,.roleSession,.roleDraft,.marketReference,.marketHistory,.liquidityGrid,.ds-plot,.agendaField,.readingPair,.ink-participants,.quickSizes,.questionPad,.staffSearch,.directory article,.staffPreview,.planOptions,.tradeCost,.executionCurve,.vaultLedger,.vaultFoot,.topbar,.app",
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((x) => x.scrollWidth > x.clientWidth + 2)
        .map((x) => [x.className, x.scrollWidth, x.clientWidth]),
    );
  assert.deepEqual(bad, []);
};
const refresh = async () => {
  await press("Refresh");
  await p.waitForFunction(() => !document.querySelector(".ds-status button")?.disabled, undefined, {
    timeout: 24000,
  });
  console.log(
    (await dialog.innerText())
      .split("\n")
      .filter((x) => x.includes("RPC") || x.startsWith("#"))
      .join(" | "),
  );
  assert.equal(await dialog.getByRole("alert").count(), 0);
  assert.match(await dialog.innerText(), /RPC read complete/);
};
try {
  await p.goto(base);
  await home();
  assert(await request.isEditable());
  assert(await market.isHidden());
  for (const width of [320, 360, 390, 620, 820, 861, 1024, 1280, 1440]) {
    await p.setViewportSize({ width, height: width === 1440 ? 940 : 844 });
    await layout();
    const box = await request.boundingBox();
    assert(
      box && box.y >= 0 && box.y + box.height <= p.viewportSize().height,
      "Request offscreen at " + width,
    );
    if (width === 390) await shot("bmob");
  }
  await shot("bhomeko");
  assert(await p.locator(".oh-brand .oh-phone").isHidden());
  const draft = "10 WBNB 매도 시 예상 수령액은?";
  await request.fill(draft);
  await request.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  assert.equal(await request.inputValue(), draft);
  await showPrices();
  assert.equal(await request.inputValue(), draft);
  await request.clear();
  assert.match(await p.locator(".ink-options .feeStrip").innerText(), /0.25%/);
  assert.match(await p.locator(".poolStamp").innerText(), /저장된 조회/);
  console.log("PASS workspace request, Korean IME and draft retained while comparing prices");

  await p.keyboard.press("Control+k");
  const searchField = dialog.getByRole("searchbox");
  await searchField.waitFor();
  await p.waitForFunction(() => document.activeElement?.getAttribute("type") === "search");
  assert.equal(await dialog.evaluate((el) => getComputedStyle(el).animationName), "none");
  await searchField.fill("검색결과없음xxxx");
  assert.equal(await p.locator(".commandItems button").count(), 0);
  await searchField.fill("");
  await p.keyboard.press("ArrowDown");
  assert.equal(await p.locator(".commandItems button").nth(1).getAttribute("data-current"), "true");
  await p.keyboard.press("ArrowUp");
  await searchField.fill("루나");
  await searchField.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  assert(await searchField.isVisible());
  await p.keyboard.press("Enter");
  await p.locator(".studioProfile").waitFor();
  assert.match(await p.locator(".personHero h1").innerText(), /루나/);
  // A request belongs to the selected teammate. It remains editable until sent.
  const brief = p.locator(".roleDraft textarea");
  const question = "평균 단가와 현물가의 차이는?";
  const optional = p.locator(".attachQuote input");
  await p.locator(".starterAsk").click();
  const starter = await brief.inputValue();
  assert.match(starter, /10 WBNB.*100 WBNB/);
  await click("지우기");
  assert.equal(await brief.inputValue(), "");
  await click("되돌리기");
  assert.equal(await brief.inputValue(), starter);
  await brief.fill(question);
  await p.locator(".quickSizes button").nth(2).click();
  assert.equal(await p.locator(".marketReference input").inputValue(), "10");
  assert.match(await p.locator(".marketReference dl").innerText(), /−[0-9.]+ USDT/);
  const net = p.locator(".marketReference dl div").filter({ hasText: "현물 대비 총 차액" });
  assert.match(await net.innerText(), /−[0-9,.]+ USDT/);
  await p.locator(".marketReference input").fill("0");
  assert.match(await net.innerText(), /— USDT/);
  assert(await p.locator(".roleDraft .studioMain").isDisabled());
  await optional.uncheck();
  assert.match(await p.locator(".quoteAttachment").innerText(), /참고 전용/);
  assert(await p.locator(".roleDraft .studioMain").isEnabled());
  await p.locator(".marketReference input").fill("1");
  await click("레오 프로필");
  assert.equal(await brief.inputValue(), "");
  await click("루나 프로필");
  assert.equal(await brief.inputValue(), question);
  assert(!(await optional.isChecked()));
  for (const width of [320, 390, 820, 1440]) {
    await p.setViewportSize({ width, height: width === 1440 ? 940 : 844 });
    await layout();
  }
  await p.locator(".roleDraft .studioSoft").click();
  assert.equal(await dialog.locator("#review-topic").inputValue(), question);
  assert(!(await dialog.locator(".ds-include input").isChecked()));
  await dialog.locator("#review-topic").fill("");
  await press("수량 비교 안건 쓰기");
  assert.equal(await dialog.locator(".readingPair div").count(), 2);
  const agenda = dialog.locator("#review-topic");
  const h = (await agenda.boundingBox()).height;
  await agenda.fill("한 줄\n다음 줄\n세 번째\n마지막 줄");
  assert((await agenda.boundingBox()).height > h);
  await press("참석자 변경");
  const mint = dialog.locator(".ds-chips button").filter({ hasText: "민트" });
  await mint.click();
  assert.match(await dialog.locator(".attendanceNames b").innerText(), /4/);
  await mint.click();
  await press("완료");
  await agenda.fill("");
  await press("닫기");
  await brief.fill("");
  await optional.check();
  console.log(
    "PASS per-role drafts, evidence opt-out, invalid quote, meeting handoff and agenda suggestion",
  );
  await p.locator(".personBack").click();
  await home();
  console.log("PASS search focus, arrows, empty results, Korean IME, enter and return");
  await click("사이드바 접기");
  assert(await p.locator(".oh-panel").isHidden());
  await click("사이드바 펼치기");
  await click("픽셀 오피스");
  await p.locator(".pf-desk").first().waitFor();
  assert.equal(await p.locator(".pf-desk").count(), 5);
  await shot("bofficeko");
  await click("업무 패널");
  assert.equal(await p.locator(".pf-details").count(), 0);
  await click("노아 좌석으로 이동");
  await p.locator(".pf-member").click();
  await p.locator(".studioProfile").waitFor();
  await layout();
  await p.locator(".personBack").click();
  await click("노아 좌석");
  assert.match(await p.locator(".pf-assignment").innerText(), /금고 검증/);
  await p.locator(".pf-assignment button").click();
  assert.match(await dialog.innerText(), /금고 검증/);
  await press("닫기");
  await click("English");
  await click("Luna seat");
  await click("View settings");
  await p.getByLabel("Window view").selectOption("1");
  await click("Zoom in");
  assert.equal(await p.locator(".pf-percent").innerText(), "125%");
  await click("Fit view");
  for (const width of [320, 360, 390, 620, 861, 1280, 1440]) {
    await p.setViewportSize({ width, height: width === 1440 ? 940 : 844 });
    await layout();
    for (const action of [".pf-home", ".pf-adjust"]) {
      assert(
        await p
          .locator(action)
          .evaluate((el) => Array.from(el.children).some((c) => c.clientWidth && c.clientHeight)),
        action + " must have a visible icon or label at " + width,
      );
    }
    if (width === 390) {
      await p.locator(".pf-percent").click();
      await p.locator(".pf-roster").getByText("Mint").click();
      assert.match(await p.locator(".pf-member").innerText(), /Mint/);
      await shot("bofficemobile");
    }
  }
  await p.getByLabel("Window view").selectOption("0");
  await click("Luna seat");
  await click("View settings");
  await shot("boffice");
  await p.locator(".pf-header .pf-primary").click();
  await press("Pixel view");
  await press("Mint attendance");
  assert.equal(await button("Mint attendance", dialog).getAttribute("aria-pressed"), "true");
  await shot("bpixelmeeting");
  await press("Mint attendance");
  await press("Close");
  await p.locator(".pf-home").click();
  console.log("PASS pixel office, role tools, zoom, roster, languages and phone");

  // Catch truncated headings even when the bar's overall width still fits.
  for (const width of [320, 374, 375, 390, 490, 491, 620, 621, 1440]) {
    await p.setViewportSize({ width, height: width === 1440 ? 940 : 844 });
    await layout();
    const cut = await p
      .locator(".oh-crumb,.oh-language,.oh-actions button")
      .evaluateAll((items) =>
        items
          .filter(
            (el) =>
              el.clientWidth > 0 &&
              (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2),
          )
          .map((el) => el.className),
      );
    assert.deepEqual(cut, [], "Clipped header at " + width);
  }
  console.log("PASS compact English toolbar across breakpoints");
  await shot("bhome");
  await click("Decisions");
  await p.locator(".ds-board .ink-empty").waitFor();
  await click("Log your first decision");
  assert.match(
    await dialog.locator("textarea").first().inputValue(),
    /BSC #.*Saved read.*PancakeSwap V2/,
  );
  await p.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await click("All");
  await showPrices();
  await p.locator(".sizeStops button").nth(2).click();
  assert.equal(await p.getByLabel("Sell size").inputValue(), "10");
  const chosen = p.locator('.marketDepth button[aria-pressed="true"]');
  assert.equal(await chosen.getAttribute("aria-label"), "10 WBNB");
  assert(
    (await p.locator(".quoteValue").innerText()).includes(await chosen.locator("span").innerText()),
  );
  assert(
    (await p.locator(".feeStrip b").innerText()).includes(await chosen.locator("strong").innerText()),
  );
  const size = p.getByLabel("Sell size");
  await size.fill("0");
  assert(await p.locator("#quote-error").isVisible());
  assert.equal(await p.locator('.marketDepth [aria-pressed="true"]').count(), 0);
  await size.fill("3");
  assert.equal(await p.locator(".sizeStops button").count(), 5);
  assert.equal(await chosen.getAttribute("aria-label"), "3 WBNB");
  assert.equal(await p.locator(".sizeStops button").nth(2).getAttribute("aria-pressed"), "true");
  assert.match(await p.locator(".tradeFigures .feeStrip").innerText(), /Impact/);
  await market.locator(".ink-cta").click();
  assert.equal(await dialog.locator("input").inputValue(), "3");
  await refresh();
  const measured = await dialog.locator(".ds-box").innerText();
  const mark = dialog.locator(".executionCurve circle");
  const point = await mark.getAttribute("cx");
  await press("100 WBNB");
  assert.notEqual(await mark.getAttribute("cx"), point);
  assert.notEqual(await dialog.locator(".ds-box").innerText(), measured);
  await dialog.locator("input").fill("-5");
  assert(await button("Log decision", dialog).isDisabled());
  await press("10 WBNB");
  assert.match(await dialog.locator(".priceBasis").innerText(), /10 WBNB/);
  const [output, spot, fee, impact] = (
    await dialog.locator(".ink-result > div > b").allTextContents()
  ).map((value) => parseFloat(value.replaceAll(",", "").replace("−", "-")));
  assert(fee < 0 && impact < 0);
  const total = parseFloat((await dialog.locator(".tradeCost b").innerText()).replaceAll(",", ""));
  assert(Math.abs(total + fee + impact) < 0.0002);
  assert(
    Math.abs(spot + fee + impact - output) < 0.00021,
    "Fees and pool impact reconcile to displayed output",
  );
  assert(Math.abs(spot * 0.0025 + fee) < 0.0001);
  await layout();
  await dialog.locator("summary").click();
  assert.equal(await dialog.locator(".ds-plot button").count(), 4);
  assert.match(await dialog.innerText(), /Spot ratio/);
  await dialog.locator("summary").click();
  await shot("bactual");
  await press("Team review");
  assert.match(await dialog.locator("textarea").inputValue(), /10 WBNB.*100 WBNB/);
  const delta = dialog.locator(".readingPair footer");
  assert.match(await delta.innerText(), /100 − 10/);
  assert.match(await delta.innerText(), /−[0-9.]+/);
  assert.match(await delta.innerText(), /[+][0-9.]+%p/);
  await dialog.locator(".outlineControl").click();
  assert.equal(await dialog.locator(".reviewOutline strong").count(), 0);
  await dialog.locator(".outlineControl").click();
  await dialog.locator(".ds-include input").uncheck();
  assert(await delta.isHidden());
  await dialog.locator(".ds-include input").check();
  assert(await delta.isVisible());
  await layout();
  await dialog.locator("textarea").fill("Check the depth of 10 WBNB versus 100 WBNB.");
  assert.deepEqual(await dialog.locator(".readingPair div b:first-child").allTextContents(), [
    "10",
    "100",
  ]);
  await shot("bmeeting");
  assert.equal(await dialog.locator(".ds-review strong").count(), 3);
  await press("Log decision");
  const thesis = await dialog.locator("textarea").first().inputValue();
  assert.match(thesis, /10 WBNB.*100 WBNB.*Δ/);
  await dialog.locator("textarea").last().fill("Impact exceeds the limit");
  await dialog.getByRole("radio", { name: "Now", exact: true }).click();
  await press("Save decision");
  await p.locator(".ds-board").getByText("Review due").waitFor();
  await click(/^Due 1$/);
  assert.equal(await p.locator(".ds-board button").count(), 1);
  await click("Luna profile");
  assert.match(await p.locator(".marketHistory").innerText(), /Check the depth/);
  await p.locator(".personBack").click();
  await p.reload();
  await home();
  await p.locator(".ds-board button").first().click();
  await dialog.locator("textarea").fill("I reconsidered after comparing sizes.");
  await press("Save review");
  await p.locator(".ds-board").getByText("Reviewed").waitFor();
  console.log("PASS BSC pool, sizing, meeting, saved decision, reload, review");
  await p.locator(".ds-board").getByText("Vault permission checks").click();
  await refresh();
  assert.match(
    await dialog.locator(".vaultAddress").getAttribute("href"),
    /testnet.bscscan.com\/address\/0x/,
  );
  assert.equal(await dialog.locator("a.ds-receipt").count(), 2);
  assert.match(await dialog.locator("[data-paid=true] strong").innerText(), /0x1/);
  assert.match(await dialog.locator("[data-paid=false] strong").innerText(), /0x0/);
  assert.match(await dialog.locator(".vaultNotes").innerText(), /PayeeNotAllowed/);
  await shot("bvault");
  await press("Close");
  await showPrices();
  await market.locator(".ink-cta").click();
  await p.route("https://bsc-dataseed.bnbchain.org/**", (r) => r.abort());
  await press("Refresh");
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.innerText(), /Previous read/);
  await press("Close");
  assert.match(await p.locator(".poolStamp").innerText(), /Refresh failed · prior read/);
  console.log("PASS BSC testnet receipts, no silent fallback on RPC failure");
  await click("Manage team");
  const directorySearch = dialog.getByLabel("Find a teammate");
  await directorySearch.fill("Vault proof");
  assert.equal(await dialog.locator(".directory article").count(), 1);
  assert.match(await dialog.locator(".directory article").innerText(), /Noah/);
  await directorySearch.fill("Unknown-tool");
  await press("Show team");
  assert.equal(await dialog.locator(".directory article").count(), 5);
  await press("Team templates");
  await press(/Market, risk and watch/);
  assert.equal(await dialog.locator(".staffPreview li").count(), 3);
  await press(/Full desk/);
  assert.equal(await dialog.locator(".staffPreview li").count(), 10);
  assert.match(await dialog.locator(".staffPreview h3").innerText(), /[+]5/);
  console.log(
    "PASS quote deltas, live chart selection, attendance, template preview, team search and vault labels",
  );
  await press("Apply template");
  assert.equal(await p.locator(".oh-bio").count(), 10);
  assert(await button("Add member").isDisabled());
  await click("Pixel office");
  await p.locator(".pf-desk").first().waitFor();
  assert.equal(await p.locator(".pf-desk").count(), 10);
  await click("View settings");
  assert(await button("Add member", p.locator(".pf-tools")).isDisabled());
  await click("Arrange");
  const seat = button("Luna swap seat");
  const initial = await seat.getAttribute("style");
  await seat.click();
  await click("Leo swap seat");
  const moved = await seat.getAttribute("style");
  assert.notEqual(moved, initial);
  await click("Done");
  await p.getByLabel("Window view").selectOption("2");
  await click("View settings");
  const staff = p.locator(".oh-worker");
  assert.equal(await staff.count(), 10);
  await staff.last().locator(".oh-bio").click();
  assert(
    await staff.last().evaluate((el) => {
      const bounds = el.closest(".oh-links").getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.bottom <= bounds.bottom + 1 && rect.top >= bounds.top - 1;
    }),
  );
  assert.equal(await staff.last().locator(".oh-bio").getAttribute("aria-current"), "true");
  await shot("bten");
  await p.reload();
  await home();
  await click("Pixel office");
  await p.locator(".pf-desk").first().waitFor();
  assert.equal(await button("Luna seat").getAttribute("style"), moved);
  await click("View settings");
  assert.equal(await p.getByLabel("Window view").inputValue(), "2");
  await p.locator(".pf-home").click();
  console.log("PASS capacity, swap and night view after reload");
  await click("Manage team");
  await press("Luna Edit teammate");
  await press("Portrait 6");
  await dialog.getByLabel("Name").fill("Unit Test");
  await dialog.getByLabel("Tone and review instructions").fill("Focus on data.");
  await press("Save");
  await p.reload();
  await home();
  await p.keyboard.press("Control+k");
  await dialog.getByRole("searchbox").fill("Unit Test");
  await press(/Unit Test/);
  await p.locator(".studioProfile").waitFor();
  await brief.fill("Explain these two quotes.");
  await optional.uncheck();
  await click("Chat");
  await p.waitForFunction(() => !!document.querySelector(".composer textarea")?.value);
  const submittedDraft = await p.locator(".composer textarea").inputValue();
  assert.match(submittedDraft, /Focus on data/);
  assert.match(submittedDraft, /Explain these two quotes/);
  assert.doesNotMatch(submittedDraft, /PancakeSwap V2/);
  await p.locator(".ds-group .ds-face svg").first().waitFor();
  await shot("bchat");
  await back();
  await click("Team review");
  await dialog.locator("textarea").fill("I want to see both sides.");
  await press("Open draft");
  await p.waitForFunction(() => !!document.querySelector(".composer textarea")?.value);
  assert.match(await p.locator(".composer textarea").inputValue(), /I want to see both sides/);
  await back();
  console.log("PASS 10 roles, edit, search, one-to-one and group drafts");
  await press("Records", p.locator(".oh-panel"));
  await p
    .locator(".main")
    .getByText(/I reconsidered/)
    .first()
    .waitFor();
  await back();
  await openTool("Night watch");
  await p.locator(".main").waitFor();
  await shot("bwatch");
  await back();
  await click("한국어");
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await click("메뉴");

    await openTool("금고 검증");
    await layout();
    await press("닫기");
    await showPrices();
    await layout();
    await market.locator(".ink-cta").click();
    await layout();
    await press("닫기");
    await click("팀 회의");
    await layout();
    assert(await dialog.locator(".ds-chips").isHidden());
    await press("참석자 변경");
    assert.equal(await dialog.locator(".ds-chips button:visible").count(), 10);
    await press("완료");
    assert(await dialog.locator(".reviewOutline").isVisible());
    assert(
      await dialog
        .locator(".ink-fixed button")
        .last()
        .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
    );
    await press("닫기");
    await click("메뉴");
    await click("팀 관리");
    await press("Unit Test 대화");
    await p.locator(".composer textarea").waitFor();
    await layout();
    if (width === 390) await shot("bchatmobile");
    await back();
  }
  await p.goto(base + "?view=records");
  await p.locator(".main").waitFor();
  await back();
  console.log("PASS records, night watch, mobile navigation, deep link");
  await p.goto(base + "?office=1");
  await p.locator(".pf-home").click();
  await home();
  await p.reload();
  await home();
  console.log("PASS office shortcut and return to home");
  assert.deepEqual(errors, []);
} catch (e) {
  await shot("bfailure");
  console.log((await p.locator("body").innerText()).slice(-460), errors);
  throw e;
} finally {
  await browser.close();
}
