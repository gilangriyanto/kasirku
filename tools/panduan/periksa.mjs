// Pemeriksaan visual: mengubah setiap halaman PDF di dist-panduan/ menjadi gambar (lewat penampil PDF bawaan
// Chromium) dan menyusunnya per 3 halaman ke dist-panduan/periksa/<nama>/lembar-NN.png supaya mudah dilihat.
// Jalankan: npm run panduan:periksa  [bagian-nama-berkas]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..", "..");
const dir = path.join(root, "dist-panduan");
const filter = process.argv[2] ?? "";
const pdfs = fs.readdirSync(dir).filter((f) => f.endsWith(".pdf") && f.includes(filter));
const browser = await chromium.launch({ channel: "chromium" });
try {
  for (const f of pdfs) {
    const buf = fs.readFileSync(path.join(dir, f));
    const total = (buf.toString("latin1").match(/\/Type \/Page[^s]/g) ?? []).length;
    const slug = f.replace(/\.pdf$/, "").replace(/[^a-zA-Z0-9]+/g, "-");
    const out = path.join(dir, "periksa", slug);
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const files = [];
    for (let p = 1; p <= total; p++) {
      // Halaman baru tiap kali: pindah hanya-hash tidak memuat ulang penampil PDF.
      const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
      await page.goto(
        pathToFileURL(path.join(dir, f)).href +
          `#page=${p}&zoom=page-fit&toolbar=0&navpanes=0&scrollbar=0`,
      );
      await page.waitForTimeout(1800);
      const file = path.join(out, `halaman-${String(p).padStart(2, "0")}.png`);
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 794, height: 1096 } });
      files.push(file);
      await page.close();
    }
    for (let i = 0; i < files.length; i += 3) {
      const grup = files.slice(i, i + 3);
      const sheet = await browser.newPage({ viewport: { width: 1640, height: 790 } });
      const htmlFile = path.join(out, "lembar.html");
      fs.writeFileSync(
        htmlFile,
        `<body style="margin:0;background:#888;display:flex;gap:10px;padding:10px">${grup
          .map(
            (g) =>
              `<div style="position:relative"><img src="${pathToFileURL(g).href}" style="width:530px;display:block"><b style="position:absolute;left:6px;top:4px;background:#000;color:#fff;font:12px sans-serif;padding:1px 5px">${path.basename(g, ".png").replace("halaman-", "hal ")}</b></div>`,
          )
          .join("")}</body>`,
      );
      await sheet.goto(pathToFileURL(htmlFile).href);
      await sheet.screenshot({
        path: path.join(out, `lembar-${String(i / 3 + 1).padStart(2, "0")}.png`),
      });
      await sheet.close();
    }
    console.log(`${total} halaman -> ${out}`);
  }
} finally {
  await browser.close();
}
