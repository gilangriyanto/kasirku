// Membuat paket deploy cPanel: dist-paket/kasirku-<versi>.zip (+ cek.php dan kunci-instalasi.txt di sampingnya).
// Isi zip = isi folder web (public_html). Pakai: npm run package   (melewati build bila --skip-build)
import { execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
);
const out = path.join(root, "dist-paket");
const stage = path.join(out, "_stage");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const version = process.env.KASIRKU_VERSION || pkg.version || "0.0.0";

function rm(p) {
  fs.rmSync(p, { recursive: true, force: true });
}
function copyDir(from, to, filter = () => true) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name);
    const d = path.join(to, e.name);
    if (!filter(s, e)) continue;
    if (e.isDirectory()) copyDir(s, d, filter);
    else fs.copyFileSync(s, d);
  }
}
function put(rel, content) {
  const p = path.join(stage, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

if (!process.argv.includes("--skip-build")) {
  console.log("Membangun frontend (vite build)...");
  execSync("npm run build", { cwd: root, stdio: "inherit" });
}
if (!fs.existsSync(path.join(root, "dist", "index.html")))
  throw new Error("dist/index.html tidak ada; build gagal.");

rm(out);
fs.mkdirSync(stage, { recursive: true });

// 1. frontend statis
copyDir(path.join(root, "dist"), stage);
fs.copyFileSync(path.join(root, "deploy", ".htaccess"), path.join(stage, ".htaccess"));

// 2. API
const secret = /^(config\.php|config\.example\.php|data-path\.php|.*\.log|.*\.sql)$/;
copyDir(
  path.join(root, "backend", "api"),
  path.join(stage, "api"),
  (s, e) => e.isDirectory() || !secret.test(e.name),
);
copyDir(
  path.join(root, "backend", "database", "migrations"),
  path.join(stage, "api", "migrations"),
  (s, e) => e.isDirectory() || e.name.endsWith(".sql"),
);
const deny = fs.readFileSync(path.join(root, "deploy", "deny.htaccess"));
for (const d of ["src", "migrations", "tools"]) put(path.join("api", d, ".htaccess"), deny);

// 3. alat baris perintah (cron backup, restore, migrasi, perawatan)
for (const t of ["backup.php", "restore.php", "migrate.php", "maintenance.php"]) {
  fs.mkdirSync(path.join(stage, "api", "tools"), { recursive: true });
  fs.copyFileSync(path.join(root, "backend", "tools", t), path.join(stage, "api", "tools", t));
}

// 4. instalasi sekali pakai + kunci instalasi acak
copyDir(path.join(root, "deploy", "install"), path.join(stage, "install"));
const key = randomBytes(12)
  .toString("hex")
  .replace(/(.{6})(?=.)/g, "$1-");
put("install/kunci.php", `<?php\nreturn '${key}';\n`);

// 5. kebersihan: tak boleh ada rahasia atau berkas pengembangan
const list = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else list.push(path.relative(stage, p).split(path.sep).join("/"));
  }
})(stage);
const forbidden =
  /(^|\/)(config\.php|config\.example\.php|data-path\.php|node_modules|tests?|seed-dev\.php|sync-schema\.php|make-owner\.php|cek\.php)(\/|$)|\.(log|map\.bak|env)$|\.sql\.gz$/;
const bad = list.filter((f) => forbidden.test(f) || /^(src|e2e|docs)\//.test(f));
if (bad.length) throw new Error("Berkas terlarang dalam paket: " + bad.join(", "));
if (
  !list.includes("index.html") ||
  !list.includes("api/index.php") ||
  !list.includes("install/index.php")
)
  throw new Error("Paket tidak lengkap.");

// 6. penulis zip murni (CRC32 + deflate)
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
const fixed = new Date(Date.UTC(2026, 0, 1));
const dosTime =
  (fixed.getUTCHours() << 11) | (fixed.getUTCMinutes() << 5) | (fixed.getUTCSeconds() >> 1);
const dosDate =
  ((fixed.getUTCFullYear() - 1980) << 9) | ((fixed.getUTCMonth() + 1) << 5) | fixed.getUTCDate();
const chunks = [];
const central = [];
let offset = 0;
for (const rel of list.sort()) {
  const data = fs.readFileSync(path.join(stage, rel));
  const name = Buffer.from(rel, "utf8");
  const comp = zlib.deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(20, 4);
  h.writeUInt16LE(0x0800, 6); // nama berkas UTF-8
  h.writeUInt16LE(8, 8);
  h.writeUInt16LE(dosTime, 10);
  h.writeUInt16LE(dosDate, 12);
  h.writeUInt32LE(crc, 14);
  h.writeUInt32LE(comp.length, 18);
  h.writeUInt32LE(data.length, 22);
  h.writeUInt16LE(name.length, 26);
  chunks.push(h, name, comp);
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0);
  c.writeUInt16LE(20, 4);
  c.writeUInt16LE(20, 6);
  c.writeUInt16LE(0x0800, 8);
  c.writeUInt16LE(8, 10);
  c.writeUInt16LE(dosTime, 12);
  c.writeUInt16LE(dosDate, 14);
  c.writeUInt32LE(crc, 16);
  c.writeUInt32LE(comp.length, 20);
  c.writeUInt32LE(data.length, 24);
  c.writeUInt16LE(name.length, 28);
  c.writeUInt32LE(offset, 42);
  central.push(c, name);
  offset += h.length + name.length + comp.length;
}
const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(list.length, 8);
end.writeUInt16LE(list.length, 10);
end.writeUInt32LE(cd.length, 12);
end.writeUInt32LE(offset, 16);
const zipPath = path.join(out, `kasirku-${version}.zip`);
fs.writeFileSync(zipPath, Buffer.concat([...chunks, cd, end]));

// 7. berkas pendamping (di luar zip)
fs.copyFileSync(path.join(root, "deploy", "cek.php"), path.join(out, "cek.php"));
fs.writeFileSync(
  path.join(out, "kunci-instalasi.txt"),
  `Kunci instalasi KasirKu (rahasia, hanya untuk paket kasirku-${version}.zip):\n\n${key}\n\n` +
    "Kunci ini diminta oleh halaman instalasi (https://domain-anda/install/) agar orang lain tidak bisa memasang lebih dulu.\n" +
    "Jangan dibagikan. Setelah instalasi berhasil, kunci tidak berguna lagi.\n",
);
rm(stage);
const sha = createHash("sha256").update(fs.readFileSync(zipPath)).digest("hex");
console.log(
  `\nPaket siap: ${zipPath}\n  ${list.length} berkas, ${(fs.statSync(zipPath).size / 1024).toFixed(0)} KB, sha256 ${sha}`,
);
console.log(
  `  cek.php: ${path.join(out, "cek.php")}\n  kunci : ${path.join(out, "kunci-instalasi.txt")}`,
);
