import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { findInPoem, prepare } from "./web/engine.js";

const [first, second, multiword, masnavi, compound, rubai, aaba, masnaviAb, rumi, abdullah, ahli] =
  JSON.parse(readFileSync(0, "utf8"));
const query = (poem, filters) => [...findInPoem(poem, prepare({
  query: "", scope: "text", mode: "phrase", distance: 1, ...filters,
}))];

assert.equal(query(second, { query: "آفتاب", scope: "rhyme" }).length, 1);
assert.equal(query(second, { query: "شراب", scope: "both" }).length, 0);
assert.equal(query(second, { query: "شراب" }).length, 1);
assert.equal(query(second, { query: "کجا", scope: "radif" }).length, 8);
assert.equal(query(second, { query: "تا به كجا", scope: "end" }).length, 1);
assert.equal(query(second, { query: "شراب کجا", mode: "near" }).length, 1);
assert.equal(query(second, { query: "شراب کجا", mode: "near", distance: 0 }).length, 0);
assert.equal(query(second, { rhyme: "آفتاب", radif: "کجا", body: "چراغ", suffix: "ـاب" }).length, 1);
assert.equal(query(second, { rhyme: "آفتاب", radif: "کجا", body: "شراب" }).length, 0);
assert.equal(query(first, { query: "محمل‌ها", scope: "rhyme" }).length, 1);
assert.equal(query(first, { query: "حافظ", scope: "both" }).length, 0);
assert.equal(query(multiword, { radif: "تو افتاد", rhyme: "گریبان" }).length, 1);
assert.equal(query(multiword, { radif: "چاکم به دل" }).length, 0);
assert.equal(query(masnavi, { query: "شکایت", scope: "rhyme", radif: "میکند" }).length, 1);
assert.equal(query(masnavi, { rhyme: "اشتیاق", suffix: "ـاق", body: "فراق" }).length, 1);
assert.equal(query(masnavi, { rhyme: "اشتیاق", suffix: "ـاق", body: "وصل" }).length, 0);
assert.deepEqual(query(compound, { query: "آن", scope: "rhyme" })[0].group.map(line => line.rhyme), ["", "است آن"]);
assert.equal(query(compound, { query: "آن", scope: "both", mode: "any" }).length, 1);
assert.equal(query(compound, { query: "ستان", scope: "rhyme" }).length, 0);
assert.equal(query(compound, { query: "ستان", scope: "rhyme", wordMatch: "partial" }).length, 1);
assert.equal(query(compound, { query: "غلام", scope: "rhyme" }).length, 0);
assert.equal(query(compound, { query: "را", scope: "rhyme" }).length, 0);
assert.equal(query(compound, { query: "غلام آن", scope: "rhyme", mode: "all" }).length, 0);
assert.equal(query(compound, { query: "آن", scope: "end" }).length, 0);
assert.equal(query(compound, { query: "آن", scope: "text" }).length, 1);
assert.deepEqual(query(compound, { query: "است آن", scope: "rhyme" })[0].hits, [false, true]);
assert.equal(query(compound, { rhyme: "است آن", radif: "را", suffix: "ـستان", body: "غلام" }).length, 1);
assert.equal(query(rumi, { query: "قند آن", scope: "rhyme" }).length, 1);
assert.equal(query(rumi, { query: "آن", scope: "both" })[0].group[1].rhyme, "قند آن");
assert.equal(query(abdullah, { query: "رنگ ها", scope: "rhyme" }).length, 1);
assert.equal(query(abdullah, { query: "ها", scope: "rhyme" })[0].group[1].rhyme, "رنگ ها");
assert.equal(query(ahli, { query: "خونریز تر", scope: "rhyme" }).length, 1);
assert.equal(query(ahli, { query: "تر", scope: "rhyme" })[0].group[0].rhyme, "خونریز تر");
assert.equal(query(compound, { query: "مستان", scope: "rhyme" }).length, 1);
assert.equal(query(rubai, { query: "عذاب", scope: "rhyme" }).length, 1);
assert.equal(query(rubai, { query: "آب", scope: "rhyme", suffix: "ـآب" }).length, 1);
assert.equal(query(aaba, { query: "گفتند", scope: "rhyme" }).length, 0);
assert.equal(query(masnaviAb, { rhyme: "آب", radif: "شد", suffix: "اب" }).length, 1);
assert.equal(query(masnaviAb, { query: "مسجد", scope: "both" }).length, 0);
assert.deepEqual(query(second, { body: "چراغ" })[0].hits, [false, true]);
assert.deepEqual(query(second, { query: "صلاح کار", scope: "start-couplet" })[0].hits, [true, false]);
assert.deepEqual(query(second, { query: "ببین تفاوت", scope: "start-line" })[0].hits, [false, true]);
assert.equal(query(second, { query: "ببین تفاوت", scope: "start-couplet" }).length, 0);
assert.equal(query(second, { query: "شراب ناب", scope: "start-line" }).length, 0);
assert.equal(query(second, { query: "صلا", scope: "start-line" }).length, 0);

const life = ["نمونهٔ واژه", "/word-test", "", "", [
  [0, "حَیّ قائم", "حی", "", "", "Right"],
  [1, "حیا در نگاه", "حیا", "", "", "Right"],
  [2, "حیات جاودان", "حیات", "", "", "Right"],
  [3, "آب حَی‌وان", "حیوان", "", "", "Right"],
  [4, "در او روحی", "روحی", "", "", "Right"],
]];
for (const scope of ["text", "rhyme", "both"]) {
  const options = { query: "حي", scope };
  assert.deepEqual(query(life, options).map(result => result.group[0].original), ["حَیّ قائم"]);
  assert.equal(query(life, { ...options, wordMatch: "partial" }).length, 5);
}
assert.equal(query(life, { query: "حی", scope: "start-line" }).length, 1);
assert.equal(query(life, { query: "حی", scope: "start-line", wordMatch: "partial" }).length, 3);
assert.equal(query(life, { query: "حی", scope: "end" }).length, 0);
assert.equal(query(life, { query: "حی", scope: "end", wordMatch: "partial" }).length, 1);
assert.equal(query(life, { query: "حی جاو", mode: "near", distance: 0 }).length, 0);
assert.equal(query(life, { query: "حی جاو", mode: "near", distance: 0, wordMatch: "partial" }).length, 1);
assert.equal(query(life, { rhyme: "حی", body: "آب" }).length, 0);
assert.equal(query(life, { rhyme: "حی", body: "آب", wordMatch: "partial" }).length, 1);
console.log("Ganjoor scope, word-matching, and query checks passed.");

const marked = line => line.ranges.map(([start, end]) => line.original.slice(start, end));
const combined = query(compound, { query: "آن", scope: "rhyme" })[0];
assert.deepEqual(marked(combined.group[1]), ["آن"]);
assert.deepEqual(marked(query(life, { query: "حی" })[0].group[0]), ["حَیّ"]);
const partialLife = query(life, { query: "حی", wordMatch: "partial" });
assert.deepEqual(marked(partialLife[2].group[0]), ["حی"]);
assert.deepEqual(marked(partialLife[3].group[0]), ["حَی"]);
const repeatedRadif = query(second, { query: "کجا", scope: "radif" })
  .flatMap(result => result.group).find(line => line.original.split("کجا").length > 2 && line.ranges.length);
assert.deepEqual(repeatedRadif.ranges.map(([start]) => start), [repeatedRadif.original.lastIndexOf("کجا")]);
const textResult = query(second, { query: "شراب" })[0];
assert.deepEqual(textResult.before, second[4].slice(0, 2).map(line => line[1]));
assert.deepEqual(textResult.after, second[4].slice(4, 6).map(line => line[1]));
assert.deepEqual(partialLife[0].before, []);
assert.deepEqual(partialLife.at(-1).after, []);
console.log("Highlights preserve original spelling and only mark the matching scope. Context stays inside the poem.");

let startSecond;
let releaseSecond;
const secondStarted = new Promise(resolve => { startSecond = resolve; });
const secondReady = new Promise(resolve => { releaseSecond = resolve; });
const messages = [];
globalThis.self = {
  location: { href: "https://example.test/worker.js" },
  postMessage: message => messages.push(message),
};
globalThis.fetch = async url => {
  let poems = [second];
  if (url.pathname.endsWith("/two")) {
    startSecond();
    await secondReady;
    poems = Array.from({ length: 20 }, (_, i) =>
      [second[0], `/stream-test/${i}`, ...second.slice(2)]);
  }
  return new Response(gzipSync(JSON.stringify(poems)));
};
await import("./web/worker.js");
const search = self.onmessage({ data: {
  type: "search",
  streamResults: true,
  files: ["one", "two"],
  filter: { query: "شراب", scope: "text", mode: "phrase" },
} });
await secondStarted;
assert.deepEqual(messages.filter(message => message.type === "result").map(message => message.result.url), [second[1]]);
assert.ok(!messages.some(message => message.type === "page"));
releaseSecond();
await search;
assert.equal(messages.filter(message => message.type === "result").length, 20);
assert.deepEqual(messages.at(-1), { type: "page", more: true, failed: 0 });
await self.onmessage({ data: { type: "more" } });
assert.deepEqual(messages.filter(message => message.type === "result").map(message => message.result.url),
  [second[1], ...Array.from({ length: 20 }, (_, i) => `/stream-test/${i}`)]);
assert.deepEqual(messages.at(-1), { type: "page", more: false, failed: 0 });
console.log("Search streams the first result before the next file and preserves pagination.");

messages.length = 0;
const loads = [];
let available = false;
globalThis.fetch = async (url, options) => {
  const name = url.pathname.split("/").at(-1);
  loads.push([name, options.cache]);
  if (name === "missing" && !available) return new Response(null, { status: 503 });
  const poem = [second[0], `/${name}`, ...second.slice(2)];
  return new Response(gzipSync(JSON.stringify([poem])));
};
const filter = { query: "شراب", scope: "text", mode: "phrase" };
await self.onmessage({ data: { type: "search", streamResults: true, files: ["one", "missing", "three"], filter } });
assert.deepEqual(loads, [["one", "default"], ["missing", "default"], ["missing", "reload"], ["three", "default"]]);
assert.deepEqual(messages.filter(message => message.type === "result").map(message => message.result.url), ["/one", "/three"]);
assert.deepEqual(messages.at(-1), { type: "page", more: false, failed: 1 });
available = true;
await self.onmessage({ data: { type: "retry" } });
assert.deepEqual(loads.at(-1), ["missing", "default"]);
assert.deepEqual(messages.filter(message => message.type === "result").map(message => message.result.url),
  ["/one", "/three", "/missing"]);
assert.deepEqual(messages.at(-1), { type: "page", more: false, failed: 0 });

messages.length = 0;
await self.onmessage({ data: { type: "search", files: ["one"], filter } });
assert.ok(!messages.some(message => message.type === "result"));
assert.deepEqual(messages.at(-1).page.map(result => result.url), ["/one"]);
console.log("Search keeps matches after a failed download, reloads only missing data, and supports cached pages.");

messages.length = 0;
let releaseCount;
let finishCount;
const countGate = new Promise(resolve => { releaseCount = resolve; });
const totalReady = new Promise(resolve => { finishCount = resolve; });
self.postMessage = message => {
  messages.push(message);
  if (message.type === "total" && message.complete) finishCount(message);
};
globalThis.fetch = async url => {
  if (url.pathname.endsWith("/later")) await countGate;
  const poems = new Array(url.pathname.endsWith("/later") ? 3 : 22).fill(second);
  return new Response(gzipSync(JSON.stringify(poems)));
};
await self.onmessage({ data: {
  type: "search", streamResults: true, countResults: true, files: ["first", "later"], filter,
} });
assert.equal(messages.filter(message => message.type === "result").length, 20);
assert.ok(!messages.some(message => message.type === "total" && message.complete));
releaseCount();
assert.deepEqual(await totalReady, { type: "total", found: 25, complete: true, missing: 0 });
assert.equal(messages.filter(message => message.type === "result").length, 20);
console.log("The total includes matches beyond the visible page without delaying the first matches.");

messages.length = 0;
available = false;
globalThis.fetch = async url => {
  if (url.pathname.endsWith("/missing") && !available) return new Response(null, { status: 503 });
  return new Response(gzipSync(JSON.stringify([second])));
};
await self.onmessage({ data: {
  type: "search", streamResults: true, countResults: true, files: ["one", "missing"], filter,
} });
assert.deepEqual(messages.at(-1), { type: "total", found: 1, complete: true, missing: 1 });
available = true;
await self.onmessage({ data: { type: "retry" } });
assert.deepEqual(messages.at(-1), { type: "total", found: 2, complete: true, missing: 0 });

globalThis.fetch = async () => new Response(gzipSync(JSON.stringify(new Array(23).fill(second))));
await self.onmessage({ data: { type: "export", files: ["one"], filter, poets: { one: "حافظ" } } });
const exported = messages.at(-1);
assert.equal(exported.type, "export-ready");
assert.equal(exported.count, 23);
const csv = await exported.file.text();
assert.ok(csv.includes('"شاعر","عنوان شعر","لینک شعر","بیت نتیجه","بیت قبل","بیت بعد"'));
assert.equal(csv.split('"https://ganjoor.net' + second[1] + '"').length - 1, 23);
for (const neighbour of [...textResult.before, ...textResult.after]) {
  assert.ok(csv.includes(neighbour.replaceAll('"', '""')));
}
console.log("Excel-compatible export includes all matches and their adjacent verses.");
const XLSX = await import("./web/sheetjs-0.20.3.mjs");
self.fonts = { add() {} };
globalThis.FontFace = class { async load() { return this; } };
globalThis.OffscreenCanvas = class {
  getContext() { return { fillRect() {}, fillText() {}, measureText: text => ({ width: text.length * 15 }) }; }
  async convertToBlob() { return new Blob([new Uint8Array([255, 216, 255, 217])]); }
};
for (const format of ["md", "pdf", "xlsx"]) {
  await self.onmessage({ data: { type: "export", files: ["one"], filter, format, poets: { one: "حافظ" } } });
  const result = messages.at(-1);
  assert.equal(result.type, "export-ready");
  assert.equal(result.count, 23);
  if (format === "xlsx") {
    const book = XLSX.read(await result.file.arrayBuffer());
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });
    assert.equal(rows.length, 24);
    assert.equal(rows[1][0], "حافظ");
    assert.deepEqual(rows[1].slice(4), [textResult.before.join("\n"), textResult.after.join("\n")]);
  } else if (format === "pdf") {
    assert.equal(result.file.type, "application/pdf");
    const pdf = await result.file.text();
    assert.ok(pdf.startsWith("%PDF-1.4"));
    assert.equal(pdf.split("/Subtype /Link").length - 1, 23);
    assert.ok(/\/Count [2-9]/u.test(pdf));
  } else {
    const document = await result.file.text();
    assert.equal(document.split("https://ganjoor.net" + second[1]).length - 1, 23);
    assert.ok(document.includes("بیت قبل") && document.includes("بیت بعد"));
  }
}
