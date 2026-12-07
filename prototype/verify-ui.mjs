import { chromium } from "@playwright/test";
import { pathToFileURL } from "node:url";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const root = "E:/00_折腾/AIHOT/prototype";
const shots = path.join(root, "screenshots");
await mkdir(shots, { recursive: true });
const url = pathToFileURL(path.join(root, "创作工作台-UI原型.html")).href;
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
const checks = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
const ok = (name) => checks.push({ name, passed: true });

try {
  await page.goto(url, { waitUntil: "load" });
  if (!(await page.title()).includes("创作工作台")) throw new Error("title mismatch");
  ok("页面加载与标题");

  const pages = [
    ["topics", "选题"], ["tasks", "创作任务"], ["assets", "产物库"],
    ["queue", "排期与发布"], ["todo", "待办"], ["settings", "平台连接与设置"],
    ["review", "数据与复盘"],
  ];
  for (const [id, title] of pages) {
    await page.locator(`.sidebar [data-page="${id}"]`).click();
    const visible = await page.locator(`#page-${id}`).isVisible();
    const h1 = await page.locator(`#page-${id} h1`).textContent();
    if (!visible || h1.trim() !== title) throw new Error(`page ${id} failed: ${h1}`);
    await page.screenshot({ path: path.join(shots, `${id}.png`), fullPage: true });
    ok(`页面切换：${title}`);
  }

  await page.locator('.sidebar [data-page="topics"]').click();
  await page.locator('#page-topics [data-action="create-task"]').first().click();
  if (!(await page.locator("#modal-backdrop").isVisible())) throw new Error("create modal missing");
  await page.locator('[data-action="confirm-create"]').click();
  if (!(await page.locator("#page-tasks").isVisible())) throw new Error("task page not shown");
  ok("发起创作弹窗与任务创建");

  await page.locator('[data-action="approve-outline"]').click();
  await page.locator("#review-view").waitFor({ state: "visible" });
  ok("大纲确认后进入三态审稿");

  await page.locator('[data-action="pass-fact"]').click();
  if (await page.locator("#complete-review").isDisabled()) throw new Error("complete button still disabled");
  await page.locator('[data-action="complete-review"]').click();
  ok("事实核对通过与审稿完成");

  await page.locator('.sidebar [data-page="assets"]').click();
  await page.locator('#page-assets [data-action="edit-md"]').first().click();
  if (!(await page.locator("#md-editor").isVisible())) throw new Error("md editor missing");
  await page.locator('[data-action="preview-md"]').click();
  if (!(await page.locator("#modal-title").textContent()).includes("预览")) throw new Error("md preview missing");
  await page.locator(".modal-close").click();
  ok("Markdown 内嵌编辑与预览");

  await page.locator('.sidebar [data-page="queue"]').click();
  await page.locator('#page-queue [data-action="submit-draft"]').first().click();
  if (!(await page.locator("#modal-title").textContent()).includes("确认提交草稿")) throw new Error("submit confirm missing");
  await page.locator('[data-action="confirm-submit"]').click();
  if (!(await page.locator("#page-todo").isVisible())) throw new Error("todo page not shown");
  ok("提交草稿二次确认与待办生成");

  await page.locator('#page-todo [data-action="fill-url"]').first().click();
  await page.locator("#publish-url").fill("https://mp.weixin.qq.com/s/demo");
  await page.locator('[data-action="save-url"]').click();
  ok("发布链接回填");

  await page.locator('.sidebar [data-page="settings"]').click();
  await page.locator('[data-action="import-cookie"]').click();
  await page.locator('[data-action="save-cookie"]').click();
  ok("Cookie 导入弹窗");

  await page.locator('.sidebar [data-page="review"]').click();
  await page.locator('[data-action="collect-now"]').click();
  await page.locator('[data-action="view-logs"]').click();
  if (!(await page.locator("#modal-title").textContent()).includes("采集日志")) throw new Error("collection logs missing");
  await page.locator(".modal-close").click();
  await page.locator('[data-action="extension-help"]').click();
  if (!(await page.locator("#modal-title").textContent()).includes("扩展说明")) throw new Error("extension help missing");
  await page.locator(".modal-close").click();
  ok("自动采集任务、采集日志与扩展说明");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.mobile-nav [data-page="topics"]').click();
  if (!(await page.locator("#page-topics").isVisible())) throw new Error("mobile nav failed");
  await page.waitForFunction(() => !document.querySelector("#toast").classList.contains("show"));
  await page.evaluate(() => { const t = document.querySelector("#toast"); t.classList.remove("show"); t.style.display = "none"; });
  const mobileMetrics = await page.evaluate(() => ({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth }));
  await page.screenshot({ path: path.join(shots, "mobile-topics.png"), fullPage: true });
  ok("移动端导航");
  await page.locator('.mobile-nav [data-page="review"]').click();
  const mobileReviewMetrics = await page.evaluate(() => ({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }));
  await page.screenshot({ path: path.join(shots, "mobile-review.png"), fullPage: true });
  ok("移动端复盘页");

  console.log(JSON.stringify({ passed: checks.length, checks, mobileMetrics, mobileReviewMetrics, errors }, null, 2));
  if (errors.length) process.exitCode = 2;
} finally {
  await browser.close();
}
