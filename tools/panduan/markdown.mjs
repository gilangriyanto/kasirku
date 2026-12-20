// Pengubah Markdown sederhana untuk panduan KasirKu (hanya sintaks yang dipakai di docs/PANDUAN-*.md):
// judul (#, ##, ###), paragraf, daftar bernomor/bertitik, tabel, gambar, kutipan (kotak Penting/Tips), tebal, miring, kode.
import path from "node:path";
import { pathToFileURL } from "node:url";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function inline(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
}

/** @returns {{ title: string, html: string, headings: {level:number,text:string,id:string}[] }} */
export function renderMarkdown(src, { imageBase }) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const headings = [];
  let title = "";
  let i = 0;
  let n = 0;
  const flushPara = (buf) => {
    if (buf.length) out.push(`<p>${inline(buf.join(" "))}</p>`);
    buf.length = 0;
  };
  const para = [];
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flushPara(para);
      i++;
      continue;
    }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) {
      flushPara(para);
      const level = m[1].length;
      if (level === 1) title = m[2].trim();
      else {
        const id = `h${++n}`;
        headings.push({ level, text: m[2].trim(), id });
        out.push(`<h${level} id="${id}">${inline(m[2].trim())}</h${level}>`);
      }
      i++;
      continue;
    }
    if (/^-{3,}\s*$/.test(line)) {
      flushPara(para);
      i++;
      continue;
    }
    if ((m = /^!\[(.*)\]\((.*)\)\s*$/.exec(line))) {
      flushPara(para);
      const src = pathToFileURL(path.resolve(imageBase, m[2])).href;
      out.push(
        `<figure><img src="${src}" alt="${esc(m[1])}"><figcaption>${inline(m[1])}</figcaption></figure>`,
      );
      i++;
      continue;
    }
    if (line.startsWith(">")) {
      flushPara(para);
      const buf = [];
      while (i < lines.length && lines[i].startsWith(">"))
        buf.push(lines[i++].replace(/^>\s?/, ""));
      const text = buf.join(" ").trim();
      const k = /^\*\*(Penting|Tips):\*\*\s*(.*)$/.exec(text);
      if (k)
        out.push(
          `<aside class="callout ${k[1].toLowerCase()}"><b class="callout-label">${k[1]}</b><div>${inline(k[2])}</div></aside>`,
        );
      else out.push(`<blockquote>${inline(text)}</blockquote>`);
      continue;
    }
    if (/^\s*(\d+\.|[-*])\s+/.test(line)) {
      flushPara(para);
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (
        i < lines.length &&
        (/^\s*(\d+\.|[-*])\s+/.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))
      ) {
        if (/^\s{2,}\S/.test(lines[i]) && !/^\s*(\d+\.|[-*])\s+/.test(lines[i]))
          items[items.length - 1] += " " + lines[i].trim();
        else items.push(lines[i].replace(/^\s*(\d+\.|[-*])\s+/, ""));
        i++;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(
        `<${tag} class="${ordered ? "steps" : "bullets"}">${items.map((t) => `<li>${inline(t)}</li>`).join("")}</${tag}>`,
      );
      continue;
    }
    if (line.startsWith("|")) {
      flushPara(para);
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r) =>
        r
          .replace(/^\||\|\s*$/g, "")
          .split("|")
          .map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(2).map(cells);
      out.push(
        `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`,
      );
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flushPara(para);
  return { title, html: out.join("\n"), headings };
}
