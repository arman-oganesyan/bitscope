"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { describe, range, locate, maxBytes } = require("../layout.js");

test("Intel, a 16-bit signal across three bytes", () => {
  const s = describe({ bytes: 8, start: 12, length: 16, order: "intel" });
  assert.equal(s.lsb, 12);
  assert.equal(s.msb, 27);
  assert.deepEqual(locate(s.msb), { byte: 3, bit: 3 });
  assert.deepEqual([...s.masks], [0, 0xf0, 0xff, 0x0f, 0, 0, 0, 0]);
  assert.equal(s.dbc, "12|16@1");
});

test("Motorola, start 28 in DBC ends at 34 after 11 bits", () => {
  const s = describe({ bytes: 5, start: 28, length: 11, order: "motorola" });
  assert.equal(s.msb, 28);
  assert.equal(s.lsb, 34);
  assert.deepEqual([...s.masks], [0, 0, 0, 0x1f, 0xfc]);
  assert.equal(s.dbc, "28|11@0");
});

test("Motorola, crossing a byte boundary from bit 0 to 15", () => {
  const s = describe({ bytes: 2, start: 0, length: 2, order: "motorola" });
  assert.deepEqual([...s.masks], [1, 128]);
  assert.equal(s.lsb, 15);
  assert.equal(s.ranks[15], 0);
  assert.equal(s.ranks[0], 1);
});

test("no wraparound or invented endpoint when a signal overflows", () => {
  for (const [order, start, available] of [["intel", 62, 2], ["motorola", 56, 1]]) {
    const s = describe({ bytes: 8, start, length: 8, order });
    assert.equal(s.complete, false);
    assert.equal(s.capacity, available);
    assert.equal(s.dbc, null);
    assert.equal(s[order === "intel" ? "msb" : "lsb"], null);
    assert.equal(s.ranks.filter(x => x !== null).length, available);
  }
});

test("all starts and legal lengths in an eight-byte payload agree with an independent bit walk", () => {
  for (const order of ["intel", "motorola"]) {
    for (let start = 0; start < 64; start++) {
      let i = start;
      const path = [];
      while (i < 64) {
        path.push(i);
        const length = path.length;
        const s = describe({ bytes: 8, start, length, order });
        assert.ok(s.complete);
        assert.equal(s.lsb, order === "intel" ? start : i);
        assert.equal(s.msb, order === "intel" ? i : start);
        assert.deepEqual(range(start, i, order), { start, length });
        assert.deepEqual(range(i, start, order), { start, length });
        assert.equal(s.ranks.filter(x => x !== null).length, length);
        for (const [k, index] of path.entries()) {
          assert.equal(s.ranks[index], order === "intel" ? k : length - 1 - k);
          assert.ok(s.masks[Math.floor(index / 8)] & (1 << (index % 8)));
        }
        i = order === "intel" ? i + 1 : (i % 8 === 0 ? i + 15 : i - 1);
      }
    }
  }
});

test("full payload and one-bit signals", () => {
  for (const order of ["intel", "motorola"]) {
    for (const bytes of [1, 8, 64, maxBytes]) {
      const start = order === "intel" ? 0 : 7;
      const full = describe({ bytes, start, order, length: bytes * 8 });
      assert.ok(full.masks.every(x => x === 255));
      const single = describe({ bytes, start: bytes * 8 - 1, order, length: 1 });
      assert.equal(single.msb, single.lsb);
      assert.equal(single.msb, bytes * 8 - 1);
    }
  }
});

test("reject malformed inputs", () => {
  for (const patch of [{ bytes: 0 }, { bytes: maxBytes + 1 }, { start: 8 }, { start: -1 },
    { start: 2.5 }, { order: "other" }, { length: 0 }, { length: 1.5 }]) {
    assert.throws(() => describe({ bytes: 1, start: 0, length: 1, order: "intel", ...patch }), RangeError);
  }
});
