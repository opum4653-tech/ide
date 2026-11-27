import { _electron } from "playwright";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(".");
const IMG = join(ROOT, "artifacts/verify/src-shot.png").replace(/\\/g, "/");
const html = `<!doctype html><body style="margin:0;background:#222"><img id="i" src="file://${IMG}"></body>`;
writeFileSync(join(ROOT, "artifacts/verify/crop.html"), html, "utf8");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.NODE_OPTIONS;

const app = await _electron.launch({
  args: [`--user-data-dir=${join(process.env.TEMP, "crop-prof")}`, "--disable-gpu"],
  executablePath: join(ROOT, "node_modules/.bin/electron"),
  cwd: ROOT, timeout: 60000, env,
});
try {
  const page = await app.firstWindow();
  await page.goto("file://" + join(ROOT, "artifacts/verify/crop.html").replace(/\\/g, "/"));
  await page.waitForSelector("#i");
  await page.waitForTimeout(500);
  const crops = [
    { name: "bottom-panel", x: 0, y: 700, w: 1919, h: 340, s: 1.5 },
    { name: "right-edge", x: 1760, y: 0, w: 159, h: 460, s: 3.0 },
  ];
  for (const c of crops) {
    const data = await page.evaluate(async (c) => {
      const img = document.getElementById("i");
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(c.w * c.s);
      canvas.height = Math.round(c.h * c.s);
      const ctx = canvas.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, c.x, c.y, c.w, c.h, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    }, c);
    writeFileSync(`artifacts/verify/${c.name}.png`, Buffer.from(data.split(",")[1], "base64"));
    console.log("wrote", c.name, Math.round(c.w * c.s) + "x" + Math.round(c.h * c.s));
  }
} finally {
  await app.close().catch(() => {});
}
