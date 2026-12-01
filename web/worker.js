import { findInPoem, prepare } from "./engine.js?v=2";

async function* results(files, filter, progress) {
  for (const [index, name] of files.entries()) {
    progress(index, files.length);
    const response = await fetch(new URL(`data/${name}`, self.location.href));
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    const poems = await new Response(stream).json();
    for (const poem of poems) yield* findInPoem(poem, filter);
  }
}

let cursor;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === "search") {
      cursor = results(data.files, prepare(data.filter), (scanned, total) =>
        self.postMessage({ type: "progress", scanned, total }));
    }
    const page = [];
    while (page.length < 20) {
      const result = await cursor.next();
      if (result.done) break;
      page.push(result.value);
    }
    self.postMessage({ type: "page", page, more: page.length === 20 });
  } catch {
    self.postMessage({ type: "error" });
  }
};
