"use strict";

// DBC numbers positions from the least significant bit of each byte (LSB0).
// The Motorola traversal reverses the positions within each byte. This mapping
// is its own inverse, so it also converts a traversal offset back to an index.
const BitLayout = (() => {
  const maxBytes = 256;

  function position(index, order) {
    return order === "motorola" ? index ^ 7 : index;
  }

  function locate(index) {
    return { byte: Math.floor(index / 8), bit: index % 8 };
  }

  function range(a, b, order) {
    const from = position(a, order);
    const to = position(b, order);
    return {
      start: position(Math.min(from, to), order),
      length: Math.abs(to - from) + 1
    };
  }

  function describe({ bytes, start, length, order }) {
    if (!Number.isInteger(bytes) || bytes < 1 || bytes > maxBytes) {
      throw new RangeError("Invalid payload size");
    }
    const size = bytes * 8;
    if (!Number.isInteger(start) || start < 0 || start >= size) {
      throw new RangeError("Invalid start bit");
    }
    if (!Number.isSafeInteger(length) || length < 1) {
      throw new RangeError("Invalid signal length");
    }
    if (order !== "intel" && order !== "motorola") {
      throw new RangeError("Unknown byte order");
    }

    const first = position(start, order);
    const capacity = size - first;
    const complete = length <= capacity;
    const intel = order === "intel";
    const end = complete ? position(first + length - 1, order) : null;
    const masks = new Uint8Array(bytes);
    // Each occupied cell contains its significance in the signal, LSB = 0.
    const ranks = new Array(size).fill(null);
    for (let i = 0; i < Math.min(capacity, length); i++) {
      const index = position(first + i, order);
      const { byte, bit } = locate(index);
      masks[byte] |= 1 << bit;
      ranks[index] = intel ? i : length - 1 - i;
    }
    return {
      capacity, complete, ranks, masks,
      lsb: intel ? start : end,
      msb: intel ? end : start,
      dbc: complete ? `${start}|${length}@${intel ? 1 : 0}` : null
    };
  }

  return { maxBytes, locate, range, describe };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BitLayout;
