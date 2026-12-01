import { prepare } from "./engine.js?v=8";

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
const openExport = document.querySelector("#open-export");
const searchGuide = document.querySelector("#search-guide");
const exampleButtons = searchGuide.querySelectorAll("[data-example]");
const pickers = [
  { field: "poets", panel: document.querySelector("#poet-picker"), empty: "همهٔ شاعران" },
  { field: "forms", panel: document.querySelector("#form-picker"), empty: "همهٔ قالب‌ها" },
];
const examples = {
  rhyme: { poet: "حافظ", query: "آفتاب", scope: "rhyme" },
  radif: { poet: "حافظ", query: "کجا", scope: "radif" },
  combined: { poet: "حافظ", suffix: "ـاب", radif: "کجا" },
  text: { query: "چراغ" },
  startCouplet: { query: "دل", scope: "start-couplet" },
  startLine: { query: "دل", scope: "start-line" },
  end: { query: "دل", scope: "end" },
  compoundRhyme: { poet: "خیام", form: "Robaee", query: "آن", scope: "rhyme", rhyme: "است آن" },
  eitherEnding: { query: "دل", scope: "both" },
  whole: { query: "حی" },
  partial: { query: "حی", wordMatch: "partial" },
  phrase: { query: "دل من" },
  all: { query: "دل جان", mode: "all" },
  any: { query: "دل جان", mode: "any" },
  near: { query: "دل جان", mode: "near", distance: "3" },
  poetForm: { poet: "خیام", form: "Robaee", query: "دل" },
  threeConditions: { rhyme: "آفتاب", radif: "کجا", body: "چراغ" },
  suffix: { suffix: "ـستان" },
  metre: { query: "دل", metre: "مفاعیلن" },
};
let pageBusy = false;

function updateSearchControls() {
  const running = Boolean(worker) && (pageBusy || !totalState?.complete);
  progress.hidden = !running;
  if (running && !pageBusy) progress.removeAttribute("value");
  stopSearch.disabled = !running;
  openExport.disabled = running || !exportSearch || Boolean(exportWorker);
}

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

function addPickerOptions({ field, panel }, options) {
  const fragment = document.createDocumentFragment();
  for (const [value, name] of options) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.name = field;
    input.value = value;
    label.append(input, name);
    fragment.append(label);
  }
  panel.querySelector(".picker-options").append(fragment);
}

function updatePickers() {
  for (const { panel, empty } of pickers) {
    const selected = [...panel.querySelectorAll("input:checked")];
    const names = selected.map(input => input.parentElement.textContent).join("، ");
    const summary = panel.querySelector("summary span");
    summary.textContent = names || empty;
    summary.title = names;
  }
}

function start() {
  if (!catalog) return;
  const values = new FormData(form);
  const filter = Object.fromEntries(values);
  filter.poets = values.getAll("poets");
  filter.forms = values.getAll("forms");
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
  const files = catalog.poets.filter(poet => !filter.poets.length || filter.poets.includes(String(poet.id)))
    .flatMap(poet => poet.files);
  exportWorker?.terminate();
  exportWorker = undefined;
  exportSearch = { files, filter, poets: Object.fromEntries(catalog.poets.flatMap(poet =>
    poet.files.map(file => [file, poet.name]))) };
  exportControls.close();
  openExport.disabled = true;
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
    active = new Worker("./worker.js?v=14", { type: "module" });
  } catch {
    worker = undefined;
    progress.hidden = true;
    stopSearch.disabled = true;
    total.textContent = "";
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
    return;
  }
  pageBusy = true;
  worker = active;
  updateSearchControls();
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
      updateSearchControls();
    } else if (message.type === "result") {
      render(message.result);
      renderTotal();
    } else if (message.type === "page") {
      pageBusy = false;
      message.page?.forEach(render);
      more.hidden = !message.more;
      more.disabled = false;
      retry.hidden = message.more || !message.failed;
      const count = output.children.length;
      if (!totalState && !message.more) {
        totalState = { found: count, complete: true, missing: message.failed };
      }
      updateSearchControls();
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
      stopSearch.disabled = true;
      if (!totalState?.complete) total.textContent = "شمارش کل یافته‌ها انجام نشد.";
      status.textContent = "جست‌وجو کامل نشد. دوباره جست‌وجو کن.";
    }
  };
  active.onerror = () => {
    if (worker !== active) return;
    progress.hidden = true;
    stopSearch.disabled = true;
    if (!totalState?.complete) total.textContent = "شمارش کل یافته‌ها انجام نشد.";
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
  };
  active.postMessage({ type: "search", files, filter, streamResults: true, countResults: true });
}

form.addEventListener("submit", event => { event.preventDefault(); start(); });
form.addEventListener("change", () => {
  updateMode();
  updatePickers();
});
document.addEventListener("click", event => {
  for (const { panel } of pickers) {
    if (!panel.contains(event.target)) panel.open = false;
  }
});
stopSearch.addEventListener("click", () => {
  worker?.terminate();
  worker = undefined;
  progress.hidden = true;
  stopSearch.disabled = true;
  more.hidden = true;
  retry.hidden = true;
  const count = output.children.length;
  status.textContent = count
    ? `جست‌وجو متوقف شد · ${number.format(count)} بیت نمایش داده شد`
    : "جست‌وجو متوقف شد.";
  if (!totalState?.complete) total.textContent = "شمارش کل متوقف شد.";
  updateSearchControls();
});
more.addEventListener("click", () => {
  more.disabled = true;
  status.textContent = "";
  pageBusy = true;
  updateSearchControls();
  worker.postMessage({ type: "more" });
});
document.querySelector("#open-guide").addEventListener("click", () =>
  searchGuide.showModal());
for (const button of exampleButtons) {
  button.addEventListener("click", () => {
    const { poet, form: genre, ...values } = examples[button.dataset.example];
    form.reset();
    const poetId = String(catalog.poets.find(item => item.name === poet)?.id ?? "");
    const selection = { poets: poetId, forms: genre };
    for (const { field, panel } of pickers) {
      for (const input of panel.querySelectorAll("input")) input.checked = input.value === selection[field];
      panel.open = false;
    }
    for (const [name, value] of Object.entries(values)) form.elements[name].value = value;
    const advanced = document.querySelector("#advanced");
    advanced.open = [...advanced.querySelectorAll("input")].some(input => input.value);
    updateMode();
    updatePickers();
    searchGuide.close();
    form.elements.query.focus();
  });
}
document.querySelector("#reset-search").addEventListener("click", () => {
  worker?.terminate();
  exportWorker?.terminate();
  worker = exportWorker = exportSearch = totalState = undefined;
  pageBusy = false;
  form.reset();
  document.querySelector("#advanced").open = false;
  for (const { panel } of pickers) panel.open = false;
  updateMode();
  updatePickers();
  updateSearchControls();
  exportControls.close();
  exportFormat.selectedIndex = 0;
  exportButton.disabled = false;
  output.replaceChildren();
  more.hidden = retry.hidden = true;
  status.textContent = catalog ? "" : status.textContent;
  total.textContent = exportStatus.textContent = "";
  form.elements.query.focus();
});
openExport.addEventListener("click", () => exportControls.showModal());
exportButton.addEventListener("click", () => {
  if (openExport.disabled) return;
  exportControls.close();
  const format = exportFormat.value;
  openExport.disabled = true;
  exportButton.disabled = true;
  exportStatus.textContent = "در حال آماده‌سازی همهٔ یافته‌ها…";
  const finish = message => {
    exportWorker?.terminate();
    exportWorker = undefined;
    exportButton.disabled = false;
    updateSearchControls();
    exportStatus.textContent = message;
  };
  try {
    const active = new Worker("./worker.js?v=14", { type: "module" });
    exportWorker = active;
    active.onmessage = ({ data }) => {
      if (exportWorker !== active) return;
      if (data.type === "export-ready") {
        const url = URL.createObjectURL(data.file);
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
  pageBusy = true;
  updateSearchControls();
  worker.postMessage({ type: "retry" });
});

try {
  const response = await fetch("./data/catalog.json?v=3");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  catalog = await response.json();
  addPickerOptions(pickers[0], catalog.poets.map(poet => [poet.id, poet.name]));
  addPickerOptions(pickers[1], catalog.forms.map(value => [value, labels[value] ?? value]));
  document.querySelector("#count").textContent = `${number.format(catalog.count)} شعر در نمایه`;
  document.querySelector("#submit").disabled = false;
  for (const button of exampleButtons) button.disabled = false;
  status.textContent = "";
} catch {
  status.textContent = "فهرست داده در دسترس نیست.";
}
