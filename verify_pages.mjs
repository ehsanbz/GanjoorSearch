import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findInPoem, prepare } from "./web/engine.js";

const [first, second, multiword, masnavi] = JSON.parse(readFileSync(0, "utf8"));
const query = (poem, filters) => [...findInPoem(poem, prepare({
  query: "", scope: "text", mode: "phrase", distance: 1, ...filters,
}))];

assert.equal(query(second, { query: "آفتاب", scope: "rhyme" }).length, 1);
assert.equal(query(second, { query: "شراب", scope: "both" }).length, 0);
assert.equal(query(second, { query: "شراب" }).length, 1);
assert.equal(query(second, { query: "کجا", scope: "radif" }).length, 8);
assert.equal(query(second, { query: "تا به كجا", scope: "end" }).length, 1);
assert.equal(query(second, { query: "شراب کجا", mode: "near" }).length, 1);
assert.equal(query(second, { query: "شراب کجا", mode: "near", distance: 0 }).length, 0);
assert.equal(query(second, { rhyme: "آفتاب", radif: "کجا", body: "چراغ", suffix: "ـاب" }).length, 1);
assert.equal(query(second, { rhyme: "آفتاب", radif: "کجا", body: "شراب" }).length, 0);
assert.equal(query(first, { query: "محمل‌ها", scope: "rhyme" }).length, 1);
assert.equal(query(first, { query: "حافظ", scope: "both" }).length, 0);
assert.equal(query(multiword, { radif: "تو افتاد", rhyme: "گریبان" }).length, 1);
assert.equal(query(multiword, { radif: "چاکم به دل" }).length, 0);
assert.equal(query(masnavi, { query: "شکایت", scope: "rhyme", radif: "میکند" }).length, 1);
assert.equal(query(masnavi, { rhyme: "اشتیاق", suffix: "ـاق", body: "فراق" }).length, 1);
assert.equal(query(masnavi, { rhyme: "اشتیاق", suffix: "ـاق", body: "وصل" }).length, 0);
console.log("16 Ganjoor position and query checks passed.");
