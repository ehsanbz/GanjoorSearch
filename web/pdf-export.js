// Render with the browser's Persian shaping and embed each page as a JPEG.
export async function createPdfExport() {
  const width = 1190;
  const height = 1684;
  const margin = 86;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const face = new FontFace("Ganjoor PDF", `url(${new URL("./Vazirmatn.woff2", import.meta.url)})`);
  self.fonts.add(await face.load());
  const chunks = [];
  const offsets = [0];
  const pages = [];
  let length = 0;
  let y;
  let links;
  const encoder = new TextEncoder();
  function append(value) {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    length += bytes.length;
  }
  function object(id, data) {
    offsets[id] = length;
    append(`${id} 0 obj\n`);
    for (const part of data) append(part);
    append("\nendobj\n");
  }
  function reset() {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#252525";
    y = margin;
    links = [];
  }
  async function savePage() {
    const image = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: .88 })).arrayBuffer());
    const id = 3 + pages.length * 3;
    const content = "q 595 0 0 842 0 0 cm /Image Do Q";
    const annotations = links.map(([top, url]) => {
      const target = encodeURI(url).replace(/[()\\]/gu, char => "%" + char.charCodeAt(0).toString(16));
      return `<< /Type /Annot /Subtype /Link /Rect [43 ${(height - top - 36) / 2} 552 ${(height - top) / 2}] /Border [0 0 0] /A << /S /URI /URI (${target}) >> >>`;
    });
    object(id, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Image ${id + 1} 0 R >> >> /Contents ${id + 2} 0 R /Annots [${annotations.join(" ")}] >>`]);
    object(id + 1, [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`, image, "\nendstream"]);
    object(id + 2, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
    pages.push(id);
    reset();
  }
  async function line(text, color, size, url) {
    if (y + 40 > height - margin) await savePage();
    ctx.font = `${size}px "Ganjoor PDF"`;
    ctx.fillStyle = color;
    ctx.fillText(text, width - margin, y);
    if (url) links.push([y, url]);
    y += 37;
  }
  async function paragraph(text, color = "#252525", size = 27) {
    ctx.font = `${size}px "Ganjoor PDF"`;
    let current = "";
    for (const word of text.split(/\s+/u)) {
      const next = current ? current + " " + word : word;
      if (current && ctx.measureText(next).width > width - 2 * margin) {
        await line(current, color, size);
        current = word;
      } else current = next;
    }
    if (current) await line(current, color, size);
  }
  append("%PDF-1.4\n");
  reset();
  await line("یافته‌های شعرجو", "#23483b", 34);
  y += 24;
  return {
    async add([poet, title, url, verse, before, after]) {
      if (y + 245 > height - margin) await savePage();
      await paragraph(`${poet} · ${title}`, "#23483b", 28);
      await line("پیوند شعر در گنجور", "#246791", 24, url);
      for (const [label, text] of [["بیت قبل", before], ["بیت یافته‌شده", verse], ["بیت بعد", after]]) {
        if (!text) continue;
        await paragraph(label, "#4a6058", 22);
        for (const part of text.split("\n")) await paragraph(part);
      }
      y += 25;
    },
    async finish() {
      await savePage();
      object(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
      object(2, [`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(id => id + " 0 R").join(" ")}] >>`]);
      const xref = length;
      append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
      for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, "0")} 00000 n \n`);
      append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
      return new Blob(chunks, { type: "application/pdf" });
    },
  };
}
