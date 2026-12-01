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

function matches(line, tokens, mode, distance, partial) {
  if (!tokens.length) return true;
  const phrase = tokens.join(" ");
  if (mode === "phrase") return partial ? line.includes(phrase) : ` ${line} `.includes(` ${phrase} `);
  if (mode === "start") return partial ? line.startsWith(phrase) : `${line} `.startsWith(`${phrase} `);
  if (mode === "end") return partial ? line.endsWith(phrase) : ` ${line}`.endsWith(` ${phrase}`);

  const words = line.split(" ");
  const matchWord = (word, token) => partial ? word.includes(token) : word === token;
  const hasWord = (list, token) => list.some(word => matchWord(word, token));
  if (mode === "all") return tokens.every(token => hasWord(words, token));
  if (mode === "any") return tokens.some(token => hasWord(words, token));
  const distinct = new Set(tokens);
  return words.some((word, index) => tokens.some(token => matchWord(word, token)) &&
    tokens.every(token => hasWord(words.slice(index, index + distinct.size + distance), token)));
}

export function prepare(input) {
  const tokens = normalize(input.query).split(" ").filter(Boolean);
  const filters = Object.fromEntries(["rhyme", "radif", "body", "metre"].map(key => [key, normalize(input[key])]));
  return { ...input, ...filters, tokens, suffix: sound(input.suffix) };
}

export function* findInPoem(poem, filter) {
  const [title, url, form, metre, lines] = poem;
  if ((filter.form && form !== filter.form) || (filter.metre && !normalize(metre).includes(filter.metre))) return;
  const { scope, tokens, mode, distance } = filter;
  const partial = filter.wordMatch === "partial";
  const rhyme = filter.rhyme.split(" ").filter(Boolean);
  const radif = filter.radif.split(" ").filter(Boolean);
  const body = filter.body.split(" ").filter(Boolean);
  const groups = new Map();
  for (const [index, original, rhyme, radif, suffix, position] of lines) {
    const key = index ?? Symbol();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ original, text: normalize(original), rhyme, radif, suffix, position });
  }
  for (const group of groups.values()) {
    const bodyHits = body.length && group.map(line => matches(line.text, body, "phrase", distance, partial));
    if (bodyHits && !bodyHits.some(Boolean)) continue;
    const hits = group.map((line, index) => {
      if (rhyme.length && !matches(line.rhyme ?? "", rhyme, "phrase", distance, partial)) return false;
      if (radif.length && !matches(line.radif ?? "", radif, "phrase", distance, partial)) return false;
      if (filter.suffix && (!line.suffix || !sound(line.suffix).endsWith(filter.suffix))) return false;
      if (bodyHits && !tokens.length && !filter.rhyme && !filter.radif && !filter.suffix) return bodyHits[index];
      if (scope === "end") return hemistichs.has(line.position) && matches(line.text, tokens, "end", distance, partial);
      if (scope === "start-couplet" || scope === "start-line") {
        const positions = scope === "start-couplet" ? firstHemistichs : hemistichs;
        return positions.has(line.position) && matches(line.text, tokens, "start", distance, partial);
      }
      if (scope === "rhyme" || scope === "radif") {
        return Boolean(line[scope]) && matches(line[scope], tokens, mode, distance, partial);
      }
      if (scope === "both") return ["rhyme", "radif"].some(field =>
        line[field] && matches(line[field], tokens, mode, distance, partial));
      return matches(line.text, tokens, mode, distance, partial);
    });
    if (hits.some(Boolean)) yield { title, url, form, metre, group, hits };
  }
}
