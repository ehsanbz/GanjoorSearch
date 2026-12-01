import { prepare } from "./engine.js?v=6";

const form = document.querySelector("#search");
const status = document.querySelector("#status");
const progress = document.querySelector("#search-progress");
const more = document.querySelector("#more");
const retry = document.querySelector("#retry");
const output = document.querySelector("#results");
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

function render(result) {
  const item = document.createElement("li");
  const heading = document.createElement("h2");
  const link = document.createElement("a");
  link.textContent = result.title;
  link.href = new URL("https://ganjoor.net" + result.url);
  heading.append(link);
  item.append(heading);
  for (const [index, line] of result.group.entries()) {
    const verse = document.createElement("p");
    verse.className = result.hits[index] ? "verse match" : "verse";
    verse.textContent = line.original;
    item.append(verse);
  }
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
  worker?.terminate();
  output.replaceChildren();
  more.hidden = true;
  retry.hidden = true;
  status.textContent = "";
  progress.removeAttribute("value");
  let active;
  try {
    active = new Worker("./worker.js?v=9", { type: "module" });
  } catch {
    worker = undefined;
    progress.hidden = true;
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
    return;
  }
  progress.hidden = false;
  worker = active;
  active.onmessage = ({ data: message }) => {
    if (worker !== active) return;
    if (message.type === "progress") {
      if (message.scanned > 0) {
        progress.max = message.total;
        progress.value = message.scanned;
      }
    } else if (message.type === "result") {
      render(message.result);
    } else if (message.type === "page") {
      progress.hidden = true;
      message.page?.forEach(render);
      more.hidden = !message.more;
      more.disabled = false;
      retry.hidden = message.more || !message.failed;
      const count = output.children.length;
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
      status.textContent = "جست‌وجو کامل نشد. دوباره جست‌وجو کن.";
    }
  };
  active.onerror = () => {
    if (worker !== active) return;
    progress.hidden = true;
    status.textContent = "جست‌وجو اجرا نشد. دوباره امتحان کن.";
  };
  active.postMessage({ type: "search", files, filter, streamResults: true });
}

form.addEventListener("submit", event => { event.preventDefault(); start(); });
form.addEventListener("change", updateMode);
more.addEventListener("click", () => {
  more.disabled = true;
  status.textContent = "";
  progress.hidden = false;
  worker.postMessage({ type: "more" });
});
retry.addEventListener("click", () => {
  retry.hidden = true;
  status.textContent = "";
  progress.removeAttribute("value");
  progress.hidden = false;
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
