import { _electron } from "playwright";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const ROOT = resolve(".");
const IMG = join(ROOT, "artifacts/verify/src-shot.png").replace(/\\/g, "/");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
const app = await _electron.launch({
  args: [`--user-data-dir=${join(process.env.TEMP, "crop2")}`, "--disable-gpu"],
  executablePath: join(ROOT, "node_modules/.bin/electron"), cwd: ROOT, timeout: 60000, env,
});
try {
  const page = await app.firstWindow();
  await page.goto("file://" + join(ROOT, "artifacts/verify/crop.html").replace(/\\/g, "/"));
  await page.waitForSelector("#i"); await page.waitForTimeout(400);
  // Zoom hard on the bullet + bar area of the tasks panel
  const data = await page.evaluate(async () => {
    const img = document.getElementById("i");
    const c = document.createElement("canvas");
    c.width = 1400; c.height = 400;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    // source region: x 0..700, y 790..930 of the 1919x1040 original
    ctx.drawImage(img, 0, 790, 700, 140, 0, 0, 1400, 400);
    return c.toDataURL("image/png");
  });
  writeFileSync("artifacts/verify/tasks-bullet.png", Buffer.from(data.split(",")[1], "base64"));
  console.log("wrote tasks-bullet.png");
} finally { await app.close().catch(() => {}); }
