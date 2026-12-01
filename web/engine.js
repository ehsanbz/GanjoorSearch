const letters = { ي: "ی", ى: "ی", ك: "ک", "ۀ": "ه", "ة": "ه" };
const sounds = { آ: "ا", ث: "س", ص: "س", ذ: "ز", ض: "ز", ظ: "ز", ط: "ت", ح: "ه" };
const hemistichs = new Set(["Right", "Left", "CenteredVerse1", "CenteredVerse2"]);
const firstHemistichs = new Set(["Right", "CenteredVerse1"]);

function normalizeCharacters(value) {
  return value.normalize("NFKC").replace(/[يىكۀة]/gu, char => letters[char])
    .replace(/[\p{M}ـ\u200c\u200d]/gu, "").toLowerCase();
}

export function normalize(value = "") {
  return normalizeCharacters(value).match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
}

function sound(value) {
  return normalize(value).replaceAll(" ", "").replace(/[آثصذضظطح]/gu, char => sounds[char]);
}

function* nearbyWindows(words, tokens, distance, matchWord) {
  const width = new Set(tokens).size + distance;
  for (const [index, word] of words.entries()) {
    if (!tokens.some(token => matchWord(word, token))) continue;
    const window = words.slice(index, index + width);
    if (tokens.every(token => window.some(part => matchWord(part, token)))) yield [index, index + window.length];
  }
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
  return !nearbyWindows(words, tokens, distance, matchWord).next().done;
}

function* occurrences(text, term, partial) {
  for (let index = text.indexOf(term); index !== -1; index = text.indexOf(term, index + 1)) {
    const end = index + term.length;
    if (partial || ((index === 0 || text[index - 1] === " ") && (end === text.length || text[end] === " "))) {
      yield [index, end];
    }
  }
}

function* matchRanges(text, tokens, mode, distance, partial) {
  if (!tokens.length || !matches(text, tokens, mode, distance, partial)) return;
  const phrase = tokens.join(" ");
  if (mode === "start") {
    yield [0, phrase.length];
  } else if (mode === "end") {
    yield [text.length - phrase.length, text.length];
  } else if (mode === "phrase") {
    yield* occurrences(text, phrase, partial);
  } else {
    const words = [...text.matchAll(/\S+/gu)];
    const nearby = mode === "near"
      ? [...nearbyWindows(words.map(match => match[0]), tokens, distance,
                          (word, token) => partial ? word.includes(token) : word === token)]
      : null;
    for (const [index, word] of words.entries()) {
      if (nearby && !nearby.some(([start, end]) => index >= start && index < end)) continue;
      for (const token of tokens) {
        for (const [start, end] of occurrences(word[0], token, partial)) {
          yield [word.index + start, word.index + end];
        }
      }
    }
  }
}

function endingOffsets(line) {
  const { text, rhyme, radif } = line;
  if (radif && !text.endsWith(radif)) return {};
  const radifStart = text.length - (radif?.length ?? 0);
  const rhymeEnd = text[radifStart - 1] === " " ? radifStart - 1 : radifStart;
  const rhymeStart = rhymeEnd - (rhyme?.length ?? 0);
  return {
    radif: radif ? radifStart : undefined,
    rhyme: rhyme && text.slice(rhymeStart, rhymeEnd) === rhyme ? rhymeStart : undefined,
  };
}

function originalRanges({ original, text }, normalizedRanges) {
  if (!normalizedRanges.length) return [];
  let rebuilt = "";
  let space = false;
  const offsets = [];
  for (const cluster of original.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    const length = cluster[0].length;
    for (const char of normalizeCharacters(cluster[0])) {
      if (!/[\p{L}\p{N}]/u.test(char)) {
        space = true;
        continue;
      }
      if (space && rebuilt) {
        rebuilt += " ";
        offsets.push(null);
      }
      space = false;
      rebuilt += char;
      for (let i = 0; i < char.length; i++) offsets.push([cluster.index, cluster.index + length]);
    }
  }
  // Avoid incorrect offsets if whole-string normalization differs for this script.
  if (rebuilt !== text) return [];
  const merged = [];
  for (const [start, end] of normalizedRanges.sort((a, b) => a[0] - b[0])) {
    const originalStart = offsets[start][0];
    const originalEnd = offsets[end - 1][1];
    const previous = merged.at(-1);
    if (previous && originalStart <= previous[1]) previous[1] = Math.max(previous[1], originalEnd);
    else merged.push([originalStart, originalEnd]);
  }
  return merged;
}

function highlight(line, hit, bodyHit, filter, terms) {
  const { scope, tokens, mode, distance, suffix } = filter;
  const { body, rhyme, radif, partial } = terms;
  const ranges = bodyHit ? [...matchRanges(line.text, body, "phrase", distance, partial)] : [];
  if (hit) {
    const offsets = endingOffsets(line);
    const addEnding = (field, query, method) => {
      const offset = offsets[field];
      if (offset === undefined) return;
      for (const [start, end] of matchRanges(line[field], query, method, distance, partial)) {
        ranges.push([start + offset, end + offset]);
      }
    };
    if (scope === "rhyme" || scope === "radif" || scope === "both") {
      if (scope !== "radif") addEnding("rhyme", tokens, mode);
      if (scope !== "rhyme") addEnding("radif", tokens, mode);
    } else {
      const anchored = scope === "start-couplet" || scope === "start-line" ? "start" : scope === "end" ? "end" : mode;
      ranges.push(...matchRanges(line.text, tokens, anchored, distance, partial));
    }
    addEnding("rhyme", rhyme, "phrase");
    addEnding("radif", radif, "phrase");
    if (suffix && offsets.rhyme !== undefined && sound(line.rhyme).endsWith(suffix)) {
      const ending = [...line.rhyme.matchAll(/[^ ]/gu)].slice(-suffix.length);
      const start = offsets.rhyme + ending[0].index;
      ranges.push([start, offsets.rhyme + line.rhyme.length]);
    }
  }
  return originalRanges(line, ranges);
}

function coupletText(group) {
  return group?.filter(line => hemistichs.has(line.position)).map(line => line.original) ?? [];
}

export function prepare(input) {
  const tokens = normalize(input.query).split(" ").filter(Boolean);
  const filters = Object.fromEntries(["rhyme", "radif", "body", "metre"].map(key => [key, normalize(input[key])]));
  const forms = input.forms ?? (input.form ? [input.form] : []);
  return { ...input, ...filters, forms, tokens, suffix: sound(input.suffix) };
}

export function* findInPoem(poem, filter, includeDetails = true) {
  const [title, url, form, metre, lines] = poem;
  if ((filter.forms.length && !filter.forms.includes(form)) ||
      (filter.metre && !normalize(metre).includes(filter.metre))) return;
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
  const couplets = includeDetails
    ? [...groups.values()].filter(group => group.some(line => hemistichs.has(line.position)))
    : [];
  const coupletIndices = new Map(couplets.map((group, index) => [group, index]));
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
    if (hits.some(Boolean)) {
      if (!includeDetails) {
        yield true;
        continue;
      }
      const index = coupletIndices.get(group);
      const before = index === undefined ? [] : coupletText(couplets[index - 1]);
      const after = index === undefined ? [] : coupletText(couplets[index + 1]);
      const result = group.map((line, i) => ({
        ...line, ranges: highlight(line, hits[i], bodyHits && bodyHits[i], filter, { rhyme, radif, body, partial }),
      }));
      yield { title, url, form, metre, group: result, hits, before, after };
    }
  }
}
