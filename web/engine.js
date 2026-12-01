const letters = { ي: "ی", ى: "ی", ك: "ک", "ۀ": "ه", "ة": "ه" };
const sounds = { ث: "س", ص: "س", ذ: "ز", ض: "ز", ظ: "ز", ط: "ت", ح: "ه" };

export function normalize(value = "") {
  return value.normalize("NFKC").replace(/[يىكۀة]/gu, char => letters[char])
    .replace(/[\p{M}ـ\u200c\u200d]/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
}

function sound(value) {
  return normalize(value).replaceAll(" ", "").replace(/[ثصذضظطح]/gu, char => sounds[char]);
}

function matches(line, tokens, mode, distance) {
  if (!tokens.length) return true;
  if (mode === "phrase") return ` ${line} `.includes(` ${tokens.join(" ")} `);
  const words = line.split(" ");
  if (mode === "end") return line === tokens.join(" ") || line.endsWith(` ${tokens.join(" ")}`);
  if (mode === "all") return tokens.every(token => words.includes(token));
  if (mode === "any") return tokens.some(token => words.includes(token));
  const distinct = new Set(tokens);
  return words.some((word, index) => distinct.has(word) &&
    tokens.every(token => words.slice(index, index + distinct.size + distance).includes(token)));
}

export function prepare(input) {
  const tokens = normalize(input.query).split(" ").filter(Boolean);
  const filters = Object.fromEntries(["rhyme", "radif", "body", "metre"].map(key => [key, normalize(input[key])]));
  return { ...input, ...filters, tokens, suffix: sound(input.suffix) };
}

export function* findInPoem(poem, filter) {
  const [title, url, form, metre, lines] = poem;
  if ((filter.form && form !== filter.form) || (filter.metre && !normalize(metre).includes(filter.metre))) return;
  const groups = new Map();
  for (const [index, original, rhyme, radif, suffix] of lines) {
    const key = index ?? Symbol();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ original, text: normalize(original), rhyme, radif, suffix });
  }
  for (const group of groups.values()) {
    if (filter.body && !group.some(line => matches(line.text, filter.body.split(" "), "phrase"))) continue;
    const hits = group.map(line => {
      if (filter.rhyme && line.rhyme !== filter.rhyme) return false;
      if (filter.radif && !matches(line.radif ?? "", filter.radif.split(" "), "phrase")) return false;
      if (filter.suffix && (!line.suffix || !sound(line.suffix).endsWith(filter.suffix))) return false;
      const { scope, tokens, mode, distance } = filter;
      if (scope === "end" && line.rhyme === null) return false;
      if (scope === "end") return matches(line.text, tokens, "end", distance);
      if (scope === "rhyme" || scope === "radif") {
        return Boolean(line[scope]) && matches(line[scope], tokens, mode, distance);
      }
      if (scope === "both") return ["rhyme", "radif"].some(key =>
        line[key] && matches(line[key], tokens, mode, distance));
      return matches(line.text, tokens, mode, distance);
    });
    if (hits.some(Boolean)) yield { title, url, form, metre, group, hits };
  }
}
