import { findInPoem, prepare } from "./engine.js?v=5";

async function* results(files, filter, progress) {
  let lastUpdate = 0;
  for (const [index, name] of files.entries()) {
    const response = await fetch(new URL(`data/${name}`, self.location.href));
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    const poems = await new Response(stream).json();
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
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "search") {
      cursor = results(data.files, prepare(data.filter), (scanned, total) =>
        self.postMessage({ type: "progress", scanned, total }));
    }
    let count = 0;
    for (; count < 20; count++) {
      const result = await cursor.next();
      if (result.done) break;
      self.postMessage({ type: "result", result: result.value });
    }
    self.postMessage({ type: "page", more: count === 20 });
  } catch {
    self.postMessage({ type: "error" });
  }
};
