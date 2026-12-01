import { findInPoem, prepare } from "./engine.js?v=5";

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

async function* results(files, filter, progress, failed) {
  let lastUpdate = 0;
  for (const [index, name] of files.entries()) {
    let poems;
    try {
      poems = await loadPoems(name, "default").catch(() => loadPoems(name, "reload"));
    } catch {
      failed.push(name);
      progress(index + 1, files.length);
      continue;
    }
    for (const [poemIndex, poem] of poems.entries()) {
      yield* findInPoem(poem, filter);
      const now = performance.now();
      if (now - lastUpdate >= 100) {
        progress(index + (poemIndex + 1) / poems.length, files.length);
        lastUpdate = now;
      }
    }
    progress(index + 1, files.length);
  }
}

let cursor;
let filter;
let failed = [];
let streamResults;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "search") {
      filter = prepare(data.filter);
      // Older cached pages expect the matches in the page message.
      streamResults = data.streamResults || new URL(self.location.href).searchParams.get("v") === "7";
    }
    if (data.type === "search" || data.type === "retry") {
      const files = data.type === "search" ? data.files : failed;
      failed = [];
      cursor = results(files, filter, (scanned, total) =>
        self.postMessage({ type: "progress", scanned, total }), failed);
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
  } catch {
    self.postMessage({ type: "error" });
  }
};
