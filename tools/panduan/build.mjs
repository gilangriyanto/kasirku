// Membuat PDF panduan (Pemilik, Kasir) dan Kartu Ringkas Kasir dari docs/PANDUAN-*.md.
// Jalankan: npm run panduan:pdf  ->  dist-panduan/*.pdf  (tidak masuk Git).
// Memakai Chromium bawaan Playwright; tidak ada dependensi tambahan. Isi sampul: docs/panduan/panduan.config.json.
// Foto layar: npm run panduan:foto (docs/panduan/gambar). Pemeriksaan visual: npm run panduan:periksa.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { inline, renderMarkdown } from "./markdown.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const docs = path.join(root, "docs");
const outDir = path.join(root, "dist-panduan");
const tmpDir = path.join(outDir, ".tmp");
fs.mkdirSync(tmpDir, { recursive: true });

const cfg = JSON.parse(fs.readFileSync(path.join(docs, "panduan", "panduan.config.json"), "utf8"));
const toko = String(cfg.toko || "").trim();
const aplikasi = String(cfg.aplikasi || "KasirKu").trim();

function gitTag() {
  try {
    return execFileSync("git", ["describe", "--tags", "--abbrev=0"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}
const versi = (cfg.versi === "auto" ? gitTag() : String(cfg.versi || "")).replace(/^v/, "");
const tanggal =
  cfg.tanggal === "auto"
    ? new Date().toLocaleDateString("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      })
    : String(cfg.tanggal || "");
const disusunOleh = String(cfg.disusunOleh || "").trim();
const kontak = String(cfg.kontakBantuan || "").trim();

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cssStr = (s) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
const fontDir = path.join(root, "node_modules", "@fontsource-variable", "inter", "files");
const fontUrl = (f) => pathToFileURL(path.join(fontDir, f)).href;
const fontCss = `
@font-face { font-family: "Inter Variable"; font-weight: 100 900; font-style: normal; src: url("${fontUrl("inter-latin-ext-wght-normal.woff2")}") format("woff2"); unicode-range: U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF; }
@font-face { font-family: "Inter Variable"; font-weight: 100 900; font-style: normal; src: url("${fontUrl("inter-latin-wght-normal.woff2")}") format("woff2"); unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD; }`;

const bacaCss = (f) => fs.readFileSync(path.join(import.meta.dirname, f), "utf8");

const DOKUMEN = [
  {
    kunci: "pemilik",
    md: "PANDUAN-PEMILIK.md",
    judul: "Panduan Pemilik",
    untuk: "Untuk pemilik toko",
    tocLevels: [2, 3],
  },
  {
    kunci: "kasir",
    md: "PANDUAN-KASIR.md",
    judul: "Panduan Kasir",
    untuk: "Untuk kasir",
    tocLevels: [2],
  },
];
const namaFile = (judul) => `${aplikasi} - ${judul} - ${toko}.pdf`;

// ---------------------------------------------------------------- panduan
function susunPanduan(dok, nomor) {
  const { title, html, headings } = renderMarkdown(
    fs.readFileSync(path.join(docs, dok.md), "utf8"),
    { imageBase: docs },
  );
  const isi = html.replace(/<h2 id="(h\d+)">([A-Z]\.)/g, '<h2 class="bagian" id="$1">$2');
  const toc = headings
    .map((h, idx) => ({ h, idx }))
    .filter(({ h }) => dok.tocLevels.includes(h.level))
    .map(
      ({ h, idx }) =>
        `<a class="l${h.level}" href="#${h.id}"><span class="t">${inline(h.text)}</span><span class="dots"></span><span class="n">${nomor ? nomor[idx] : "00"}</span></a>`,
    )
    .join("\n");
  const judulRunning = `${aplikasi}  ·  ${title}`;
  const meta = [
    versi
      ? `<div class="meta"><b>Versi</b> ${esc(versi)}  ·  ${esc(tanggal)}</div>`
      : `<div class="meta">${esc(tanggal)}</div>`,
    disusunOleh ? `<div class="meta"><b>Disusun oleh</b> ${esc(disusunOleh)}</div>` : "",
    kontak ? `<div class="meta"><b>Kontak bantuan</b> ${esc(kontak)}</div>` : "",
  ].join("");
  const page = `
@page { size: A4; margin: 24mm 19mm 22mm 19mm;
  @top-left { content: ${cssStr(judulRunning)}; font: 600 8.5pt "Inter Variable", sans-serif; color: #5b6477; vertical-align: bottom; padding-bottom: 3mm; }
  @top-right { content: ${cssStr(toko)}; font: 600 8.5pt "Inter Variable", sans-serif; color: #5b6477; vertical-align: bottom; padding-bottom: 3mm; }
  @bottom-center { content: "Halaman " counter(page) " dari " counter(pages); font: 500 9pt "Inter Variable", sans-serif; color: #5b6477; vertical-align: top; padding-top: 4mm; } }
@page cover { margin: 0; @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }`;
  const htmlDoc = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(aplikasi)} - ${esc(title)} - ${esc(toko)}</title>
<style>${fontCss}\n${bacaCss("panduan.css")}\n${page}</style></head><body>
<section class="cover"><div class="glow"></div><div class="glow2"></div>
<div class="app">${esc(aplikasi)}<small>POINT OF SALE</small></div>
<div class="bar"></div>
<div class="judul">${esc(title)}</div>
<div class="untuk">${esc(dok.untuk)}</div>
<div class="bawah"><div class="toko">${esc(toko)}</div>${meta}</div></section>
<section class="toc"><div class="toc-title">Daftar Isi</div>${toc}</section>
<main>${isi}</main></body></html>`;
  return { htmlDoc, headings, title };
}

// ---------------------------------------------------------------- kartu ringkas
function susunKartu() {
  const src = fs
    .readFileSync(path.join(docs, "PANDUAN-KARTU-RINGKAS.md"), "utf8")
    .replace(/\r\n/g, "\n");
  const judul = /^#\s+(.*)$/m.exec(src)?.[1] ?? "Kartu Ringkas Kasir";
  const bagian = src.split(/^## /m).slice(1);
  const kotak = bagian.map((b, idx) => {
    const [head, ...rest] = b.split("\n");
    const { html } = renderMarkdown(rest.join("\n"), { imageBase: docs });
    const m = /^(\d+)\.\s+(.*)$/.exec(head.trim());
    const no = m ? m[1] : "!";
    const nama = m ? m[2] : head.trim();
    const masalah = idx === bagian.length - 1 && !m;
    return `<section class="kotak${masalah ? " masalah" : ""}"><h2><span class="no">${masalah ? "!" : no}</span>${inline(nama)}</h2>${html}</section>`;
  });
  const kaki = kontak
    ? `Butuh bantuan? Hubungi <b>${esc(kontak)}</b>`
    : `Butuh bantuan? Tanya <b>Pemilik toko</b>.`;
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${esc(aplikasi)} - ${esc(judul)} - ${esc(toko)}</title>
<style>${fontCss}\n${bacaCss("kartu.css")}</style></head><body>
<div class="top"><div><div class="app">${esc(aplikasi)}</div><h1>${esc(judul)}</h1></div><div class="toko">${esc(toko)}${versi ? `<small>Versi ${esc(versi)}  ·  ${esc(tanggal)}</small>` : ""}</div></div>
<div class="grid">${kotak.join("\n")}</div>
<div class="kaki">${kaki}</div></body></html>`;
}

// ---------------------------------------------------------------- PDF
const PDF_OPSI = { preferCSSPageSize: true, printBackground: true, outline: true, tagged: true };

async function cetak(browser, nama, htmlDoc) {
  const file = path.join(tmpDir, nama + ".html");
  fs.writeFileSync(file, htmlDoc);
  const page = await browser.newPage();
  await page.goto(pathToFileURL(file).href, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all([...document.images].map((i) => i.decode().catch(() => undefined))),
  );
  const buf = await page.pdf(PDF_OPSI);
  await page.close();
  return buf;
}

/** Nomor halaman tiap judul, dibaca dari daftar isi (outline) PDF hasil Chromium: objek PDF-nya teks biasa. */
export function halamanJudul(buf) {
  const s = buf.toString("latin1");
  const objek = new Map();
  for (const m of s.matchAll(/(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj/g)) objek.set(m[1], m[2]);
  // Skia menyusun halaman sebagai pohon (maksimal 8 anak per simpul): telusuri sampai daun supaya urutannya benar.
  const akar = [...objek.entries()].find(
    ([, o]) => /\/Type \/Pages/.test(o) && !/\/Parent/.test(o),
  );
  const kids = [];
  const daun = (id) => {
    const o = objek.get(id) ?? "";
    if (/\/Type \/Pages/.test(o)) {
      for (const m of (/\/Kids \[([^\]]*)\]/.exec(o)?.[1] ?? "").matchAll(/(\d+) 0 R/g)) daun(m[1]);
    } else kids.push(id);
  };
  if (akar) daun(akar[0]);
  const root = [...objek.values()].find((o) => /\/Type \/Outlines/.test(o));
  const hasil = [];
  const kunjungi = (id) => {
    while (id) {
      const o = objek.get(id) ?? "";
      const dest = /\/Dest \[(\d+) 0 R/.exec(o);
      if (dest) hasil.push(kids.indexOf(dest[1]) + 1);
      const anak = /\/First (\d+) 0 R/.exec(o);
      if (anak) kunjungi(anak[1]);
      id = /\/Next (\d+) 0 R/.exec(o)?.[1];
    }
  };
  const awal = root && /\/First (\d+) 0 R/.exec(root)?.[1];
  if (awal) kunjungi(awal);
  return { halaman: hasil, jumlah: kids.length };
}

const browser = await chromium.launch();
try {
  const hasil = [];
  for (const dok of DOKUMEN) {
    const pass1 = susunPanduan(dok, null);
    const buf1 = await cetak(browser, dok.kunci + "-1", pass1.htmlDoc);
    const { halaman } = halamanJudul(buf1);
    if (halaman.length !== pass1.headings.length) {
      throw new Error(
        `${dok.md}: ${pass1.headings.length} judul, tetapi ${halaman.length} ditemukan di PDF.`,
      );
    }
    const nomor = halaman.map((n) => String(n));
    const pass2 = susunPanduan(dok, nomor);
    const buf2 = await cetak(browser, dok.kunci + "-2", pass2.htmlDoc);
    const cek = halamanJudul(buf2).halaman.map(String);
    if (cek.join() !== nomor.join())
      throw new Error(
        `${dok.md}: nomor halaman daftar isi berubah antara dua kali cetak. Jalankan lagi.`,
      );
    const file = path.join(outDir, namaFile(pass2.title));
    fs.writeFileSync(file, buf2);
    hasil.push({ file, halaman: halamanJudul(buf2).jumlah });
  }
  const bufKartu = await cetak(browser, "kartu", susunKartu());
  const fileKartu = path.join(outDir, `${aplikasi} - Kartu Ringkas Kasir.pdf`);
  fs.writeFileSync(fileKartu, bufKartu);
  hasil.push({ file: fileKartu, halaman: halamanJudul(bufKartu).jumlah });
  for (const h of hasil) console.log(`${h.halaman} halaman  ${h.file}`);
} finally {
  await browser.close();
}
