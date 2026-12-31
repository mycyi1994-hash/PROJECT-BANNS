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
const home = async () => {
  await p.locator(".ink-mast").waitFor();
  await p.evaluate(() => document.fonts.ready);
};
const back = async () => {
  await p.locator(".desk-rail nav button,.ds-return").filter({ visible: true }).first().click();
  await home();
};
const layout = async () => {
  const bad = await p
    .locator(
      "html,.pf-header,.pf-tools,.pf-office,.pf-row,.ds-office-actions,.studioBar,.priceGrid,.railBody,.pf-layout,.pf-details,.personHero,.personFocus,.ds-body,.ink-mast,.ink-brief,.ink-quote,.ink-options,.ink-tabs,.ink-view,.ink-fixed,.directory,.ds-board,.ds-modal,.topbar,.app",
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
  for (const width of [320, 360, 390, 620, 820, 861, 1024, 1280, 1440]) {
    await p.setViewportSize({ width, height: width === 1440 ? 940 : 844 });
    await layout();
    if (width === 390) await shot("bmob");
  }
  await shot("bhomeko");
  await click("픽셀 오피스");
  await p.locator(".pf-desk").first().waitFor();
  assert.equal(await p.locator(".pf-desk").count(), 5);
  await shot("bofficeko");
  await click("업무 패널");
  assert.equal(await p.locator(".pf-details").count(), 0);
  await p.locator(".peopleDrop summary").click();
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

  await shot("bhome");
  await click("Decisions");
  await p.locator(".ds-board .ink-empty").waitFor();
  await click("All");
  await p.locator(".sizeStops button").nth(2).click();
  assert.equal(await p.getByLabel("Sell size").inputValue(), "10");
  await p.getByLabel("Sell size").fill("3");
  await p.locator(".ink-market .ink-cta").click();
  assert.equal(await dialog.locator("input").inputValue(), "3");
  await refresh();
  const measured = await dialog.locator(".ds-box").innerText();
  await press("100 WBNB");
  assert.notEqual(await dialog.locator(".ds-box").innerText(), measured);
  await dialog.locator("input").fill("-5");
  assert(await button("Log decision", dialog).isDisabled());
  await press("10 WBNB");
  await dialog.locator("summary").click();
  assert.equal(await dialog.locator(".ds-plot button").count(), 4);
  assert.match(await dialog.innerText(), /Spot ratio/);
  await dialog.locator("summary").click();
  await shot("bactual");
  await press("Team review");
  await dialog.locator("textarea").fill("Check the depth of 10 WBNB versus 100 WBNB.");
  assert.deepEqual(await dialog.locator(".readingPair div b:first-child").allTextContents(), ["10", "100"]);
  await shot("bmeeting");
  assert.equal(await dialog.locator(".ds-review strong").count(), 3);
  await press("Log decision");
  const thesis = await dialog.locator("textarea").first().inputValue();
  assert.match(thesis, /10 WBNB.*100 WBNB.*Δ/);
  await dialog.locator("textarea").last().fill("Impact exceeds the limit");
  await dialog.getByRole("radio", { name: "Now", exact: true }).click();
  await press("Save decision");
  await p.locator(".ds-board").getByText("Review due").waitFor();
  await p.reload();
  await home();
  await p.locator(".ds-board button").first().click();
  await dialog.locator("textarea").fill("I reconsidered after comparing sizes.");
  await press("Save review");
  await p.locator(".ds-board").getByText("Reviewed").waitFor();
  console.log("PASS BSC pool, sizing, meeting, saved decision, reload, review");
  await p.locator(".ds-board").getByText("Vault permission checks").click();
  await refresh();
  await shot("bvault");
  await press("Close");
  await p.locator(".ink-market .ink-cta").click();
  await p.route("https://bsc-dataseed.bnbchain.org/**", (r) => r.abort());
  await press("Refresh");
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.innerText(), /Previous read/);
  await press("Close");
  console.log("PASS BSC testnet receipts, no silent fallback on RPC failure");
  await click("Manage team");
  await press("Team templates");
  await press(/Full desk/);
  await press("Apply template");
  assert.equal(await p.locator(".ds-nav .ds-person").count(), 10);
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
  await p.locator(".peopleDrop summary").click();
  assert(
    await p
      .locator(".railPeople .railItem")
      .last()
      .evaluate((el) => {
        const list = el.closest(".peopleDrop > div");
        return (
          el.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom && list.scrollTop === 0
        );
      }),
  );
  await p.keyboard.press("Escape");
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
  await click("Chat");
  await p.waitForFunction(() => !!document.querySelector(".composer textarea")?.value);
  assert.match(await p.locator(".composer textarea").inputValue(), /Focus on data/);
  await shot("bchat");
  await back();
  await click("Team review");
  await dialog.locator("textarea").fill("I want to see both sides.");
  await press("Open draft");
  await p.waitForFunction(() => !!document.querySelector(".composer textarea")?.value);
  assert.match(await p.locator(".composer textarea").inputValue(), /I want to see both sides/);
  await back();
  console.log("PASS 10 roles, edit, search, one-to-one and group drafts");
  await press("Records", p.locator(".ds-nav nav"));
  await p
    .locator(".main")
    .getByText(/I reconsidered/)
    .first()
    .waitFor();
  await back();
  await press("Night watch", p.locator(".ds-nav nav"));
  await p.locator(".main").waitFor();
  await shot("bwatch");
  await back();
  await click("한국어");
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await click("메뉴");
    const more = p.locator(".ds-nav details.ink-more");
    if (!(await more.evaluate((d) => d.open))) await more.locator("summary").click();
    await click("금고 검증");
    await layout();
    await press("닫기");
    await p.locator(".ink-market .ink-cta").click();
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
