"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const translations = require("../i18n.js");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("English is the default and all languages are available", () => {
  assert.match(html, /<html lang="en"/);
  const codes = [...html.matchAll(/<option value="([a-z]+)"/g)].map(match => match[1]);
  assert.deepEqual(codes, ["en", "de", "ru"]);
  assert.deepEqual(codes, Object.keys(translations));
});

test("each language covers the UI and retains all message placeholders", () => {
  const keys = Object.keys(translations.en).sort();
  const labels = [...html.matchAll(/data-i18n(?:-[a-z-]+)?="(\w+)"/g)].map(match => match[1]);
  for (const [lang, messages] of Object.entries(translations)) {
    assert.deepEqual(Object.keys(messages).sort(), keys, lang);
    for (const key of labels) assert.ok(messages[key]?.trim(), lang + "." + key);
    for (const key of keys) {
      const expected = translations.en[key];
      const value = messages[key];
      if (typeof expected === "string") {
        assert.ok(value.trim());
        assert.deepEqual(value.match(/\{\w+\}/g), expected.match(/\{\w+\}/g), lang + "." + key);
      } else {
        const plural = new Intl.PluralRules(lang);
        for (const n of [1, 2, 5, 11, 12, 21, 22, 64]) {
          assert.ok((value[plural.select(n)] ?? value.other)?.trim(), lang + "." + key);
        }
      }
    }
  }
});
