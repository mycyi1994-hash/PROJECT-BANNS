// npm run demo:watch && node check-seats.mjs
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const url = "http://office-seats.invalid/";
const html = process.argv[2] || "dist/Banns_Night_Watch_Demo.html";
const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/chromium" });
const page = await browser.newPage({
  locale: "ko-KR",
  viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce",
  serviceWorkers: "block",
});
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/*", (route) => {
  if (route.request().url() === url) return route.fulfill({ path: html, contentType: "text/html" });
  errors.push("Unexpected request " + route.request().url().slice(0, 80));
  return route.abort();
});
const dialog = page.getByRole("dialog");
const button = (name, root = page) =>
  root.getByRole("button", { name, exact: typeof name === "string" });

async function checkWidth(width) {
  await page.setViewportSize({ width, height: 844 });
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const failures = await page
    .locator(
      "html,.oh-top,.pf-tools,.pf-layout,.pf-office,.pf-scroll,.pf-contact,.pf-work,.pf-action,.pf-market-table,.pf-price-row,.pf-estimate",
    )
    .evaluateAll((nodes) =>
      nodes
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
        .map((e) => e.className || e.tagName),
    );
  assert.deepEqual(failures, [], width + "px overflow: " + failures);
  const clipped = await page.locator(".pf-scroll").evaluate((view) => {
    const bounds = view.getBoundingClientRect();
    return Array.from(view.querySelectorAll(".pf-label"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left < bounds.left - 1 ||
          r.right > bounds.right + 1 ||
          r.top < bounds.top - 1 ||
          r.bottom > bounds.bottom + 1
        );
      })
      .map((el) => el.textContent);
  });
  assert.deepEqual(clipped, [], width + "px clipped seats: " + clipped);
}

try {
  await page.goto(url);
  await page.locator(".oh-area").waitFor();
  await page.evaluate(() => document.fonts.ready);
  await button("팀 관리").click();
  await button("조직 템플릿", dialog).click();
  await button(/전체 데스크/, dialog).click();
  await button("템플릿 적용", dialog).click();
  await button("픽셀 오피스").click();
  await button("루나 좌석").waitFor();
  assert.equal(await page.locator(".pf-desk").count(), 10);
  // Spatial order differs from employee order. Arrow keys move focus and selection together.
  await button("루나 좌석").focus();
  for (const [key, person] of [
    ["ArrowLeft", "레오"],
    ["ArrowDown", "제이"],
    ["End", "샘"],
    ["Home", "테오"],
  ]) {
    await page.keyboard.press(key);
    const selected = button(person + " 좌석");
    assert.equal(await selected.getAttribute("aria-pressed"), "true", key);
    assert(await selected.evaluate((el) => el === document.activeElement), key);
    assert((await page.locator(".pf-member").innerText()).includes(person));
  }
  await button("루나 좌석").click();

  const sizes = page.locator(".pf-price-row");
  const amount = page.getByLabel("검토 수량");
  const review = page.locator(".pf-estimate");
  assert.match(await page.locator(".pf-market-table header").innerText(), /저장된 조회.*BSC #\d+.*UTC/);
  assert.match(await page.locator(".pf-market-table p").innerText(), /0\.25%.*가격 영향은 수수료 제외/);
  assert.equal(await sizes.count(), 4);
  await amount.selectOption("100");
  assert.equal(await sizes.last().getAttribute("aria-pressed"), "true");
  const row = sizes.nth(2);
  await row.click();
  assert.equal(await amount.inputValue(), "10");
  assert.equal(await row.getAttribute("aria-pressed"), "true");
  assert.equal(await dialog.count(), 0);
  const [size, price, output, impact] = await row.locator(":scope > span").allInnerTexts();
  assert.equal(size, "10 WBNB");
  assert(Math.abs(Number(price) * 10 - Number(output.replaceAll(",", ""))) < 0.00011);
  assert(
    parseFloat(impact) > parseFloat(await sizes.nth(1).locator(":scope > span").last().innerText()),
  );
  assert((await review.innerText()).includes(impact));
  assert((await review.innerText()).includes(output + " USDT"));
  await page.locator(".pf-openTool").click();
  await dialog.waitFor();
  const meeting = await dialog.innerText();
  assert(meeting.includes("저장된 조회 · 10 WBNB · 가격 영향 " + impact));
  assert.match(meeting, /루나/);
  await button("닫기", dialog).click();
  console.log("PASS saved pool, 4 sizes, bidirectional price selection, meeting provenance");

  await button("공간 설정").click();
  await button("자리 배치").click();
  const luna = button("루나 자리 선택");
  const leo = button("레오 자리 선택");
  const position = (el) => el.evaluate((node) => [node.style.left, node.style.top]);
  const first = await position(luna),
    second = await position(leo);
  await luna.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowLeft");
  assert.deepEqual(await position(luna), first, "changing focus must not commit a swap");
  await page.keyboard.press("Enter");
  assert.deepEqual(await position(luna), second);
  assert.deepEqual(await position(leo), first);
  const undo = button("자리 교환 되돌리기");
  await undo.click();
  assert.deepEqual(await position(luna), first);
  assert.deepEqual(await position(leo), second);
  assert.equal(await undo.count(), 0);
  await button("배치 완료").click();
  console.log("PASS spatial keyboard navigation, explicit swap, undo");

  for (const width of [
    1440, 1280, 1180, 1050, 941, 940, 880, 760, 690, 625, 560, 480, 414, 390, 360, 320,
  ]) {
    await checkWidth(width);
  }
  const roster = page.locator(".pf-roster");
  const physicalOrder = await page.locator(".pf-desk").evaluateAll((nodes) =>
    nodes
      .map((button) => ({
        x: button.offsetLeft,
        y: button.offsetTop,
        name: button.getAttribute("aria-label").replace(/ 좌석$/, ""),
      }))
      .sort((a, b) => (Math.abs(a.y - b.y) < 10 ? a.x - b.x : a.y - b.y))
      .map((item) => item.name),
  );
  assert.deepEqual(
    await roster.locator("button").allInnerTexts(),
    physicalOrder,
    "phone roster follows the seats",
  );
  await roster.getByText("민트", { exact: true }).click();
  assert.equal(await button("민트 좌석").getAttribute("aria-pressed"), "true");
  await button("루나 좌석").click();
  await button("English").click();
  await checkWidth(320);
  assert.match(await page.locator(".pf-market-table header").innerText(), /Saved read/);
  assert.equal(await page.getByLabel("Size for review").inputValue(), "10");
  assert.deepEqual(errors, []);
  console.log("PASS 16 widths, full room fit, phone seat selection, no network");
} finally {
  await browser.close();
}
