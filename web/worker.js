import { findInPoem, prepare } from "./engine.js?v=7";

async function loadPoems(name, cache) {
  const response = await fetch(new URL(`data/${name}`, self.location.href), {
    cache,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  const poems = await new Response(stream).json();
  if (!Array.isArray(poems)) throw new Error("Invalid poetry data");
  return poems;
}

const requests = new Map();
function readPoems(name) {
  if (!requests.has(name)) {
    const request = loadPoems(name, "default").catch(() => loadPoems(name, "reload"));
    requests.set(name, request.finally(() => requests.delete(name)));
  }
  return requests.get(name);
}

async function* results(files, filter, progress, failed, counts) {
  let lastUpdate = 0;
  for (const [index, name] of files.entries()) {
    let poems;
    try {
      poems = await readPoems(name);
    } catch {
      failed.push(name);
      progress(index + 1, files.length);
      continue;
    }
    let found = 0;
    for (const [poemIndex, poem] of poems.entries()) {
      for (const result of findInPoem(poem, filter)) {
        found++;
        yield result;
      }
      const now = performance.now();
      if (now - lastUpdate >= 100) {
        progress(index + (poemIndex + 1) / poems.length, files.length);
        lastUpdate = now;
      }
    }
    counts.set(name, found);
    progress(index + 1, files.length);
  }
}

function reportTotal(state) {
  if (state !== tally || !state.enabled) return;
  const found = [...state.counts.values()].reduce((sum, count) => sum + count, 0);
  self.postMessage({ type: "total", found, complete: !state.running, missing: state.files.length - state.counts.size });
}

async function countRemaining(state, criteria) {
  const pending = state.files.filter(name => !state.counts.has(name));
  let next = 0;
  let lastUpdate = 0;
  async function countFiles() {
    while (state === tally && next < pending.length) {
      const name = pending[next++];
      if (state.counts.has(name)) continue;
      try {
        const poems = await readPoems(name);
        let found = 0;
        for (const poem of poems) {
          for (const _ of findInPoem(poem, criteria, false)) found++;
        }
        state.counts.set(name, found);
      } catch {
        // A missing file stays out of the total until it loads successfully.
      }
      const now = performance.now();
      if (now - lastUpdate >= 250) {
        lastUpdate = now;
        reportTotal(state);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, countFiles));
  state.running = false;
  reportTotal(state);
}

let cursor;
let filter;
let failed = [];
let streamResults;
let tally;

function csvRow(values) {
  return values.map(value => {
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",") + "\r\n";
}

async function exportMatches({ files, filter, poets, format = "csv" }) {
  const criteria = prepare(filter);
  const failed = [];
  const headers = ["شاعر", "عنوان شعر", "لینک شعر", "بیت نتیجه", "بیت قبل", "بیت بعد"];
  const parts = [];
  const escapeHtml = value => value.replace(/[&<>"]/gu, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
  const escapeMarkdown = value => escapeHtml(value).replace(/[\\`*_{}\[\]#|!~]/gu, "\\$&");
  const XLSX = format === "xlsx" ? await import("./sheetjs-0.20.3.mjs") : null;
  const book = XLSX?.utils.book_new();
  let sheet;
  let sheetRows = 0;
  function addSheet() {
    sheet = XLSX.utils.aoa_to_sheet([headers], { dense: true });
    sheet["!cols"] = [20, 35, 40, 50, 50, 50].map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(book, sheet, `یافته‌ها ${book.SheetNames.length + 1}`);
    sheetRows = 1;
  }
  if (XLSX) addSheet();
  if (format === "csv") parts.push("\uFEFF", csvRow(headers));
  if (format === "md") parts.push("# یافته‌های شعرجو\n\n");
  if (format === "pdf") parts.push(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8">
<title>یافته‌های شعرجو</title><style>body{font-family:Tahoma,Arial,sans-serif;line-height:1.6;margin:1.5rem}
article{break-inside:avoid;border-bottom:1px solid #ccc;padding:.75rem 0}p{white-space:pre-wrap;margin:.35rem 0}
a{overflow-wrap:anywhere}@media print{button{display:none}}</style>
<button type="button" onclick="window.print()">چاپ / ذخیره به‌صورت PDF</button><h1>یافته‌های شعرجو</h1>`);
  let rows = [];
  let count = 0;
  function flush() {
    if (XLSX) {
      if (sheetRows + rows.length > 1048576) addSheet();
      XLSX.utils.sheet_add_aoa(sheet, rows, { origin: -1 });
      sheetRows += rows.length;
    } else {
      parts.push(new Blob(rows));
    }
    rows = [];
  }
  for (const file of files) {
    const matches = results([file], criteria, () => {}, failed, new Map());
    for await (const match of matches) {
      const values = [poets[file], match.title, "https://ganjoor.net" + match.url,
        match.group.map(line => line.original).join("\n"), match.before.join("\n"), match.after.join("\n")];
      if (format === "csv") rows.push(csvRow(values));
      else if (format === "md") rows.push(`## ${escapeMarkdown(values[1])}\n\n${values.map((value, i) =>
        `**${headers[i]}**\n\n${escapeMarkdown(value).replaceAll("\n", "  \n")}\n\n`).join("")}`);
      else if (format === "pdf") rows.push(`<article><h2>${escapeHtml(values[1])}</h2><p>${escapeHtml(values[0])}</p>
        <a href="${escapeHtml(values[2])}">${escapeHtml(values[2])}</a>${values.slice(3).map((value, i) =>
          value ? `<p><b>${headers[i + 3]}</b>\n${escapeHtml(value)}</p>` : "").join("")}</article>`);
      else rows.push(values);
      count++;
      if (rows.length === 1000) flush();
    }
    if (failed.length) throw new Error("Missing export data");
  }
  if (rows.length) flush();
  if (XLSX) parts.push(XLSX.write(book, { type: "array", bookType: "xlsx", compression: true }));
  const mime = { csv: "text/csv", md: "text/markdown", pdf: "text/html",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
  self.postMessage({ type: "export-ready", count, file: new Blob(parts, { type: mime[format] + ";charset=utf-8" }) });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "export") {
      await exportMatches(data);
      return;
    }
    if (data.type === "search") {
      filter = prepare(data.filter);
      // Older cached pages expect the matches in the page message.
      streamResults = data.streamResults || new URL(self.location.href).searchParams.get("v") === "7";
      tally = { files: data.files, counts: new Map(), enabled: data.countResults, running: false };
    }
    if (data.type === "search" || data.type === "retry") {
      const files = data.type === "search" ? data.files : failed;
      failed = [];
      cursor = results(files, filter, (scanned, total) =>
        self.postMessage({ type: "progress", scanned, total }), failed, tally.counts);
    }
    let count = 0;
    const page = [];
    for (; count < 20; count++) {
      const result = await cursor.next();
      if (result.done) break;
      if (streamResults) self.postMessage({ type: "result", result: result.value });
      else page.push(result.value);
    }
    if (!streamResults && failed.length) throw new Error("Unloaded poetry data");
    const message = { type: "page", more: count === 20, failed: failed.length };
    if (!streamResults) message.page = page;
    self.postMessage(message);
    if (tally.enabled && data.type === "search" && message.more) {
      tally.running = true;
      reportTotal(tally);
      void countRemaining(tally, filter);
    } else {
      reportTotal(tally);
    }
  } catch {
    self.postMessage({ type: "error" });
  }
};
