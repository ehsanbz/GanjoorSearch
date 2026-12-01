const letters = { ي: "ی", ى: "ی", ك: "ک", "ۀ": "ه", "ة": "ه" };
const sounds = { آ: "ا", ث: "س", ص: "س", ذ: "ز", ض: "ز", ظ: "ز", ط: "ت", ح: "ه" };
const hemistichs = new Set(["Right", "Left", "CenteredVerse1", "CenteredVerse2"]);
const firstHemistichs = new Set(["Right", "CenteredVerse1"]);

export function normalize(value = "") {
  return value.normalize("NFKC").replace(/[يىكۀة]/gu, char => letters[char])
    .replace(/[\p{M}ـ\u200c\u200d]/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
}

function sound(value) {
  return normalize(value).replaceAll(" ", "").replace(/[آثصذضظطح]/gu, char => sounds[char]);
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

function matchesRhyme(rhyme, tokens, mode, distance) {
  if (!rhyme) return false;
  if (mode === "all") return tokens.every(token => rhyme.includes(token));
  if (mode === "any") return !tokens.length || tokens.some(token => rhyme.includes(token));
  if (mode === "near") return matches(rhyme, tokens, mode, distance);
  return rhyme.includes(tokens.join(" "));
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
  for (const [index, original, rhyme, radif, suffix, position] of lines) {
    const key = index ?? Symbol();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ original, text: normalize(original), rhyme, radif, suffix, position });
  }
  for (const group of groups.values()) {
    const bodyHits = filter.body && group.map(line => matches(line.text, filter.body.split(" "), "phrase"));
    if (bodyHits && !bodyHits.some(Boolean)) continue;
    const hits = group.map((line, index) => {
      if (filter.rhyme && !matchesRhyme(line.rhyme, filter.rhyme.split(" "), "phrase")) return false;
      if (filter.radif && !matches(line.radif ?? "", filter.radif.split(" "), "phrase")) return false;
      if (filter.suffix && (!line.suffix || !sound(line.suffix).endsWith(filter.suffix))) return false;
      const { scope, tokens, mode, distance } = filter;
      if (bodyHits && !tokens.length && !filter.rhyme && !filter.radif && !filter.suffix) return bodyHits[index];
      if (scope === "end") return hemistichs.has(line.position) && matches(line.text, tokens, "end", distance);
      if (scope === "start-couplet" || scope === "start-line") {
        const positions = scope === "start-couplet" ? firstHemistichs : hemistichs;
        const phrase = tokens.join(" ");
        return positions.has(line.position) && (` ${line.text} `.startsWith(` ${phrase} `) || !phrase);
      }
      if (scope === "rhyme") return matchesRhyme(line.rhyme, tokens, mode, distance);
      if (scope === "radif") return Boolean(line.radif) && matches(line.radif, tokens, mode, distance);
      if (scope === "both") return matchesRhyme(line.rhyme, tokens, mode, distance) ||
        (line.radif && matches(line.radif, tokens, mode, distance));
      return matches(line.text, tokens, mode, distance);
    });
    if (hits.some(Boolean)) yield { title, url, form, metre, group, hits };
  }
}
