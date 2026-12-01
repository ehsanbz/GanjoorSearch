import { prepare } from "./engine.js?v=7";

const form = document.querySelector("#search");
const status = document.querySelector("#status");
const total = document.querySelector("#result-total");
const progress = document.querySelector("#search-progress");
const stopSearch = document.querySelector("#stop-search");
const more = document.querySelector("#more");
const retry = document.querySelector("#retry");
const output = document.querySelector("#results");
const exportButton = document.querySelector("#export");
const exportControls = document.querySelector("#export-controls");
const exportFormat = document.querySelector("#export-format");
const exportStatus = document.querySelector("#export-status");
const examples = {
  rhyme: { query: "آفتاب", scope: "rhyme" },
  radif: { query: "کجا", scope: "radif" },
  combined: { suffix: "ـاب", radif: "کجا" },
};
const labels = {
  Ghazal: "غزل", Ghaside: "قصیده", Ghete: "قطعه", Robaee: "رباعی",
  Dobeyti: "دوبیتی", Masnavi: "مثنوی", Generic: "سایر", TarkibBand: "ترکیب‌بند",
  TarjeeBand: "ترجیع‌بند", MultiBand: "چندبندی", Mosammat: "مسمط",
  Mostazad: "مستزاد", RobaeeMostazad: "رباعی مستزاد",
};
const number = new Intl.NumberFormat("fa");
let worker;
let catalog;
let exportWorker;
let exportSearch;
let printTab;
let totalState;

function renderTotal() {
  const found = Math.max(totalState?.found ?? 0, output.children.length);
  const count = number.format(found);
  let message;
  if (!totalState?.complete) {
    message = found ? `دست‌کم ${count} بیت پیدا شد` : "در حال شمارش کل یافته‌ها…";
  } else if (totalState.missing) {
    message = `${count} بیت در بخش‌های بارگیری‌شده پیدا شد · شمارش کل کامل نیست`;
  } else {
    message = `کل یافته‌ها · ${count} بیت`;
  }
  if (total.textContent !== message) total.textContent = message;
}

function renderVerse(original, matched, ranges = []) {
  const verse = document.createElement("p");
  verse.className = matched ? "verse match" : "verse";
  let endOfPrevious = 0;
  for (const [start, end] of ranges) {
    verse.append(original.slice(endOfPrevious, start));
    const mark = document.createElement("mark");
    mark.textContent = original.slice(start, end);
    verse.append(mark);
    endOfPrevious = end;
  }
  verse.append(original.slice(endOfPrevious));
  return verse;
}

function appendContext(item, lines, label) {
  if (!lines?.length) return;
  const context = document.createElement("div");
  context.className = "couplet-context";
  const caption = document.createElement("p");
  caption.className = "context-label";
  caption.textContent = label;
  context.append(caption);
  for (const original of lines) context.append(renderVerse(original, false));
  item.append(context);
}

function render(result) {
  const item = document.createElement("li");
  const heading = document.createElement("h2");
  const link = document.createElement("a");
  link.textContent = result.title;
  link.href = new URL("https://ganjoor.net" + result.url);
  heading.append(link);
  item.append(heading);
  appendContext(item, result.before, "بیت قبل");
  for (const [index, line] of result.group.entries()) {
    item.append(renderVerse(line.original, result.hits[index], line.ranges));
  }
  appendContext(item, result.after, "بیت بعد");
  const details = new Set();
  for (const [index, line] of result.group.entries()) {
    if (!result.hits[index] || !line.rhyme) continue;
    details.add(`قافیهٔ استنباطی: ${line.rhyme}`);
    if (line.radif) details.add(`ردیف استنباطی: ${line.radif}`);
  }
  if (result.metre) details.add(result.metre);
  if (details.size) {
    const metadata = document.createElement("p");
    metadata.className = "metadata";
    metadata.textContent = [...details].join(" · ");
    item.append(metadata);
  }
  output.append(item);
}

function updateMode() {
  const anchored = ["start-couplet", "start-line", "end"].includes(form.elements.scope.value);
  const mode = form.elements.mode;
  mode.disabled = anchored;
  document.querySelector("#distance").hidden = anchored || mode.value !== "near";
}

function start() {
  if (!catalog) return;
  const filter = Object.fromEntries(new FormData(form));
  filter.mode ??= "phrase";
  filter.distance = Number(filter.distance);
  const data = prepare(filter);
  if (!data.tokens.length && !data.rhyme && !data.radif && !data.suffix && !data.body) {
    status.textContent = "واژه یا یکی از شرط‌های متنی را وارد کن.";
    return;
  }
  if (data.mode === "near" && data.tokens.length < 2) {
    status.textContent = "برای جست‌وجوی مجاورت دست‌کم دو واژه وارد کن.";
    return;
  }
  const files = catalog.poets.filter(poet => !filter.poet || String(poet.id) === filter.poet)
    .flatMap(poet => poet.files);
  exportWorker?.terminate();
  exportWorker = undefined;
  printTab?.close();
  printTab = undefined;
  exportSearch = { files, filter, poets: Object.fromEntries(catalog.poets.flatMap(poet =>
    poet.files.map(file => [file, poet.name]))) };
  exportControls.hidden = true;
  exportButton.disabled = false;
  exportStatus.textContent = "";
  worker?.terminate();
  output.replaceChildren();
  more.hidden = true;
  retry.hidden = true;
  status.textContent = "";
  totalState = undefined;
  renderTotal();
  progress.removeAttribute("value");
  let active;
  try {
    active = new Worker("./worker.js?v=10", { type: "module" });
  } catch {
    worker = undefined;
    progress.hidden = true;
    stopSearch.hidden = true;
    total.textContent = "";
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
    return;
  }
  progress.hidden = false;
  stopSearch.hidden = false;
  worker = active;
  active.onmessage = ({ data: message }) => {
    if (worker !== active) return;
    if (message.type === "progress") {
      if (message.scanned > 0) {
        progress.max = message.total;
        progress.value = message.scanned;
      }
    } else if (message.type === "total") {
      totalState = message;
      renderTotal();
      stopSearch.hidden = progress.hidden && message.complete;
    } else if (message.type === "result") {
      render(message.result);
      exportControls.hidden = false;
      renderTotal();
    } else if (message.type === "page") {
      progress.hidden = true;
      message.page?.forEach(render);
      more.hidden = !message.more;
      more.disabled = false;
      retry.hidden = message.more || !message.failed;
      const count = output.children.length;
      if (!totalState && !message.more) {
        totalState = { found: count, complete: true, missing: message.failed };
      }
      stopSearch.hidden = Boolean(totalState?.complete);
      renderTotal();
      if (message.failed) {
        const missing = `${number.format(message.failed)} بخش بارگیری نشد.`;
        status.textContent = count ? `${number.format(count)} بیت نمایش داده شد · ${missing}` : missing;
        return;
      }
      status.textContent = output.children.length
        ? `${number.format(output.children.length)} بیت نمایش داده شد${message.more ? "" : " · پایان نتایج"}`
        : "بیتی با این شرط‌ها پیدا نشد.";
    } else if (message.type === "error") {
      progress.hidden = true;
      stopSearch.hidden = true;
      if (!totalState?.complete) total.textContent = "شمارش کل یافته‌ها انجام نشد.";
      status.textContent = "جست‌وجو کامل نشد. دوباره جست‌وجو کن.";
    }
  };
  active.onerror = () => {
    if (worker !== active) return;
    progress.hidden = true;
    stopSearch.hidden = true;
    if (!totalState?.complete) total.textContent = "شمارش کل یافته‌ها انجام نشد.";
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
  };
  active.postMessage({ type: "search", files, filter, streamResults: true, countResults: true });
}

form.addEventListener("submit", event => { event.preventDefault(); start(); });
form.addEventListener("change", updateMode);
stopSearch.addEventListener("click", () => {
  worker?.terminate();
  worker = undefined;
  progress.hidden = true;
  stopSearch.hidden = true;
  more.hidden = true;
  retry.hidden = true;
  const count = output.children.length;
  status.textContent = count
    ? `جست‌وجو متوقف شد · ${number.format(count)} بیت نمایش داده شد`
    : "جست‌وجو متوقف شد.";
  if (!totalState?.complete) total.textContent = "شمارش کل متوقف شد.";
});
more.addEventListener("click", () => {
  more.disabled = true;
  status.textContent = "";
  progress.hidden = false;
  stopSearch.hidden = false;
  worker.postMessage({ type: "more" });
});
exportButton.addEventListener("click", () => {
  const format = exportFormat.value;
  if (format === "pdf") {
    printTab = window.open("about:blank", "_blank");
    if (!printTab) {
      exportStatus.textContent = "برای خروجی PDF اجازهٔ باز شدن تب چاپ را بده.";
      return;
    }
    printTab.opener = null;
    printTab.document.body.textContent = "در حال آماده‌سازی PDF…";
  }
  exportButton.disabled = true;
  exportStatus.textContent = "در حال آماده‌سازی همهٔ یافته‌ها…";
  const finish = message => {
    printTab?.close();
    printTab = undefined;
    exportWorker?.terminate();
    exportWorker = undefined;
    exportButton.disabled = false;
    exportStatus.textContent = message;
  };
  try {
    const active = new Worker("./worker.js?v=12", { type: "module" });
    exportWorker = active;
    active.onmessage = ({ data }) => {
      if (exportWorker !== active) return;
      if (data.type === "export-ready") {
        const url = URL.createObjectURL(data.file);
        if (format === "pdf") {
          if (!printTab || printTab.closed) {
            URL.revokeObjectURL(url);
            finish("تب چاپ بسته شد. دوباره تلاش کن.");
            return;
          }
          printTab.location.href = url;
          printTab = undefined;
          finish("در تب چاپ، «ذخیره به‌صورت PDF» را انتخاب کن.");
          return;
        }
        const link = document.createElement("a");
        link.href = url;
        link.download = `ganjoor-results.${format}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        finish(`${number.format(data.count)} یافته در فایل خروجی است.`);
      } else {
        finish("خروجی کامل نشد. دوباره تلاش کن.");
      }
    };
    active.onerror = () => {
      if (exportWorker === active) finish("خروجی کامل نشد. دوباره تلاش کن.");
    };
    active.postMessage({ type: "export", format, ...exportSearch });
  } catch {
    finish("خروجی کامل نشد. دوباره تلاش کن.");
  }
});
retry.addEventListener("click", () => {
  retry.hidden = true;
  status.textContent = "";
  progress.removeAttribute("value");
  progress.hidden = false;
  stopSearch.hidden = false;
  worker.postMessage({ type: "retry" });
});
for (const button of document.querySelectorAll(".example")) {
  button.addEventListener("click", () => {
    form.reset();
    form.elements.poet.value = String(catalog.poets.find(poet => poet.name === "حافظ")?.id ?? "");
    for (const [key, value] of Object.entries(examples[button.dataset.example])) form.elements[key].value = value;
    form.querySelector("details").open = button.dataset.example === "combined";
    updateMode();
    start();
  });
}

try {
  const response = await fetch("./data/catalog.json?v=3");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  catalog = await response.json();
  for (const poet of catalog.poets) form.elements.poet.append(new Option(poet.name, poet.id));
  for (const value of catalog.forms) form.elements.form.append(new Option(labels[value] ?? value, value));
  document.querySelector("#count").textContent = `${number.format(catalog.count)} شعر در نمایه`;
  for (const button of document.querySelectorAll("#submit, .example")) button.disabled = false;
  status.textContent = "";
} catch {
  status.textContent = "فهرست داده در دسترس نیست.";
}
