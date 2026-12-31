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
  await p.locator(".ds-team").waitFor();
  await p.evaluate(() => document.fonts.ready);
};
const back = async () => {
  await p.locator(".desk-rail nav button,.ds-return").filter({ visible: true }).first().click();
  await home();
};
const layout = async () => {
  const bad = await p
    .locator("html,.ds-top,.ds-body,.ds-hero,.ds-heading,.ds-board,.ds-modal,.topbar,.app")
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
  await click("English");
  await shot("bhome");
  await p.locator(".ds-hero .gold").click();
  await refresh();
  const measured = await dialog.locator(".ds-box").innerText();
  await press("100 WBNB");
  assert.notEqual(await dialog.locator(".ds-box").innerText(), measured);
  await dialog.locator("input").fill("-5");
  assert(await button("Log decision", dialog).isDisabled());
  await press("10 WBNB");
  await dialog.locator("summary").click();
  assert.equal(await dialog.locator(".ds-plot button").count(), 4);
  await dialog.locator("summary").click();
  await shot("bactual");
  await press("Team review");
  await dialog.locator("textarea").fill("Check the depth before raising the size.");
  await shot("bmeeting");
  assert.equal(await dialog.locator(".ds-review strong").count(), 3);
  await press("Log decision");
  const thesis = await dialog.locator("textarea").first().inputValue();
  assert.match(thesis, /10 WBNB/);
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
  await p.locator(".ds-hero .ds-more").click();
  await refresh();
  await shot("bvault");
  await press("Close");
  await p.locator(".ds-hero .gold").click();
  await p.route("https://bsc-dataseed.bnbchain.org/**", (r) => r.abort());
  await press("Refresh");
  await dialog.getByRole("alert").waitFor();
  assert.match(await dialog.innerText(), /Previous read/);
  await press("Close");
  console.log("PASS BSC testnet receipts, no silent fallback on RPC failure");
  await click("Team templates");
  await press(/Full desk/);
  await press("Apply template");
  assert.equal(await p.locator(".ds-team article").count(), 10);
  assert(await button("Add member").isDisabled());
  await click("Luna Edit teammate");
  await press("Portrait 6");
  await dialog.getByLabel("Name").fill("Unit Test");
  await dialog.getByLabel("Tone and review instructions").fill("Focus on data.");
  await press("Save");
  await p.reload();
  await home();
  await p.keyboard.press("Control+k");
  await dialog.getByRole("searchbox").fill("Unit Test");
  await press(/Unit Test/);
  await press("Chat");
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
  await p.locator(".ds-nav nav button").nth(3).click();
  await p
    .locator(".main")
    .getByText(/I reconsidered/)
    .first()
    .waitFor();
  await back();
  await p.locator(".ds-nav nav button").nth(4).click();
  await p.locator(".main").waitFor();
  await shot("bwatch");
  await back();
  await click("한국어");
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 844 });
    await click("메뉴");
    await click("금고 검증");
    await layout();
    await press("닫기");
    await p.locator(".ds-hero .gold").click();
    await layout();
    await press("닫기");
    await p.locator(".ds-team article div button").first().click();
    await p.locator(".composer textarea").waitFor();
    await layout();
    if (width === 390) await shot("bchatmobile");
    await back();
  }
  await p.goto(base + "?view=records");
  await p.locator(".main").waitFor();
  await back();
  console.log("PASS records, night watch, mobile navigation, deep link");
  assert.deepEqual(errors, []);
} catch (e) {
  await shot("bfailure");
  console.log((await p.locator("body").innerText()).slice(-460), errors);
  throw e;
} finally {
  await browser.close();
}
