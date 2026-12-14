"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const fields = [$("bytes"), $("start"), $("length")];
  const orders = [...document.querySelectorAll('input[name="order"]')];
  const views = [...document.querySelectorAll("[data-view]")];
  const matrix = $("matrix");
  const scroll = $("scroll");
  const defaults = { bytes: 8, start: 12, length: 16, order: "intel" };
  const maxBits = BitLayout.maxBytes * 8;
  const cells = [];
  let config, signal, correction;
  let mode = "index";
  let focusedIndex = 0;
  let tipTimer, toastTimer;
  let drag = null;

  const root = document.documentElement;
  const language = $("language");
  let messages, plurals, paintedLanguage;

  function localize(code) {
    const locale = Object.hasOwn(BitScopeMessages, code) ? code : "en";
    root.lang = language.value = locale;
    messages = BitScopeMessages[locale];
    plurals = new Intl.PluralRules(locale);
    $("language-name").textContent = language.selectedOptions[0].textContent;
    $("language-code").textContent = locale.toUpperCase();
    for (const element of document.querySelectorAll("[data-i18n]")) {
      element.textContent = messages[element.dataset.i18n];
    }
    for (const attr of ["aria-label", "title", "content"]) {
      const key = "data-i18n-" + attr;
      for (const element of document.querySelectorAll("[" + key + "]")) {
        element.setAttribute(attr, messages[element.getAttribute(key)]);
      }
    }
    themeIcon();
    expandIcon();
    $("toast").hidden = true;
  }

  function unit(n, forms) {
    return forms[plurals.select(n)] ?? forms.other;
  }

  function bits(n) {
    return n + " " + unit(n, messages.bitUnit);
  }

  function hex(n) {
    return n.toString(16).padStart(2, "0").toUpperCase();
  }

  function locationLabel(index) {
    const { byte, bit } = BitLayout.locate(index);
    return `${messages.byte} ${byte} · ${messages.bit} ${bit}`;
  }

  function readConfig() {
    return {
      bytes: $("bytes").valueAsNumber,
      start: $("start").valueAsNumber,
      length: $("length").valueAsNumber,
      order: orders.find(radio => radio.checked).value
    };
  }

  function apply(patch, reveal = true) {
    for (const input of fields) {
      if (input.id in patch) input.value = patch[input.id];
    }
    if (patch.order) orders.forEach(radio => radio.checked = radio.value === patch.order);
    render(reveal);
  }

  function loadLink() {
    const params = new URLSearchParams(location.hash.slice(1));
    const state = {
      bytes: Number(params.get("bytes")),
      start: Number(params.get("start")),
      length: Number(params.get("length")),
      order: params.get("order")
    };
    try {
      if (!params.has("start") || state.length > maxBits) return defaults;
      BitLayout.describe(state);
      return state;
    } catch { return defaults; }
  }

  function syncLink() {
    const initial = Object.keys(defaults).every(key => defaults[key] === config[key]);
    const hash = initial ? "" : "#" + new URLSearchParams(config);
    if (hash === location.hash) return;
    try {
      history.replaceState(null, "", location.href.split("#")[0] + hash);
    } catch { /* Some file viewers do not support the History API. */ }
  }

  function updateRows(bytes) {
    if (matrix.rows.length === bytes) return;
    while (matrix.rows.length > bytes) matrix.deleteRow(-1);
    cells.length = matrix.rows.length * 8;
    const fragment = document.createDocumentFragment();
    for (let b = matrix.rows.length; b < bytes; b++) {
      const row = document.createElement("tr");
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = b;
      row.append(heading);
      for (let offset = 7; offset >= 0; offset--) {
        const index = 8 * b + offset;
        const button = document.createElement("button");
        button.className = "bit";
        button.type = "button";
        button.dataset.index = index;
        button.tabIndex = -1;
        cells[index] = button;
        row.insertCell().append(button);
      }
      row.insertCell().className = "hex";
      fragment.append(row);
    }
    matrix.append(fragment);
    matrix.classList.toggle("wide", bytes > 12);
    matrix.classList.toggle("large", bytes > 125);
  }

  function markTabStop(index) {
    if (cells[focusedIndex]) cells[focusedIndex].tabIndex = -1;
    focusedIndex = index;
    if (cells[index]) cells[index].tabIndex = 0;
  }

  function cellLabel(index) {
    const rank = signal?.ranks[index];
    const role = [];
    if (index === signal?.lsb) role.push("LSB");
    if (index === signal?.msb) role.push("MSB");
    let label = `${messages.index} ${index} · ${locationLabel(index)}`;
    if (rank != null) label += `\n${messages.signalBit} ${rank}` + (role.length ? " · " + role.join(" / ") : "");
    return label;
  }

  function paint() {
    for (let b = 0; b < matrix.rows.length; b++) {
      const row = matrix.rows[b];
      const mask = signal?.masks[b];
      row.classList.toggle("occupied", Boolean(mask));
      const hexCell = row.cells[9];
      const value = mask == null ? "—" : hex(mask);
      if (hexCell.textContent !== value) hexCell.textContent = value;
    }
    cells.forEach((button, index) => {
      const active = signal?.ranks[index] != null;
      const style = "bit" + (active ? " selected" : "") +
        (index === signal?.lsb ? " lsb" : "") + (index === signal?.msb ? " msb" : "");
      const value = mode === "index" ? String(index) : active ? "1" : signal ? "0" : "–";
      if (button.textContent !== value) button.textContent = value;
      if (paintedLanguage !== root.lang || button.className !== style || !button.hasAttribute("aria-label") || active) {
        button.className = style;
        button.setAttribute("aria-label", cellLabel(index));
      }
    });
    paintedLanguage = root.lang;
  }

  function summarize() {
    for (const name of ["lsb", "msb"]) {
      const index = signal?.[name];
      $(name + "-index").textContent = index ?? "—";
      $(name + "-location").textContent = index == null ? "—" : locationLabel(index);
    }
    $("dbc-code").textContent = signal?.dbc ?? "—";
    $("copy-dbc").disabled = $("copy-hex").disabled = !signal?.complete;
  }

  function validate() {
    const { bytes, start, length } = config;
    const size = bytes * 8;
    const validSize = Number.isInteger(bytes) && bytes >= 1 && bytes <= BitLayout.maxBytes;
    $("start").max = validSize ? size - 1 : maxBits - 1;
    updateRows(validSize ? bytes : 0);
    $("size-tag").textContent = validSize ? bits(size) : "—";
    $("bytes-unit").textContent = unit(bytes, messages.byteUnit);
    $("length-unit").textContent = unit(length, messages.bitUnit);
    for (const field of fields) {
      const n = field.valueAsNumber;
      const min = Number(field.min);
      const max = Number(field.max);
      field.setAttribute("aria-invalid", !Number.isInteger(n) || n < min || n > max);
      field.parentElement.querySelector('[data-step="-1"]').disabled = n <= min;
      field.parentElement.querySelector('[data-step="1"]').disabled = n >= max;
    }
    if (!validSize) {
      return [messages.invalidBytes.replace("{max}", BitLayout.maxBytes), messages.resetBytes, { bytes: 8 }];
    }
    if (!Number.isInteger(start) || start < 0 || start >= size) {
      const fix = { start: config.order === "intel" ? 0 : 7 };
      if (length > size) fix.length = size;
      return [messages.invalidStart.replace("{max}", size - 1), fix.length ? messages.fit : messages.first, fix];
    }
    if (!Number.isInteger(length) || length < 1 || length > maxBits) {
      return [messages.invalidLength.replace("{max}", maxBits), messages.oneBit, { length: 1 }];
    }
    signal = BitLayout.describe(config);
    if (!signal.complete) {
      $("length").setAttribute("aria-invalid", "true");
      const fit = bits(signal.capacity);
      return [messages.overflow.replace("{fit}", fit), messages.shorten.replace("{count}", signal.capacity), { length: signal.capacity }];
    }
    return null;
  }

  function revealSignal() {
    const first = cells[config.start];
    if (!first) return;
    const area = scroll.getBoundingClientRect();
    const top = area.top + scroll.querySelector("thead").offsetHeight;
    const start = first.getBoundingClientRect();
    const lastIndex = config.order === "intel" ? signal?.msb : signal?.lsb;
    const last = cells[lastIndex] ?? (signal ? cells.at(-1) : first);
    const bottom = last.getBoundingClientRect().bottom;
    const freeSpace = area.bottom - top - (bottom - start.top);
    // Keep both boundaries visible when they fit. Otherwise show the start.
    if (start.top < top || start.bottom > area.bottom || (freeSpace >= 0 && bottom > area.bottom)) {
      scroll.scrollTop += start.top - top - Math.max(3, freeSpace / 2);
    }
  }

  function render(reveal = false) {
    hideTip();
    config = readConfig();
    signal = null;
    const warning = validate();
    correction = warning?.[2];
    $("warning").hidden = !warning;
    if (warning) {
      $("warning-text").textContent = warning[0];
      $("fix").textContent = warning[1];
    }
    paint();
    summarize();
    if (!matrix.contains(document.activeElement)) markTabStop(cells[config.start] ? config.start : 0);
    if (reveal) revealSignal();
    if (signal && !drag) syncLink();
  }

  for (const field of fields) {
    field.addEventListener("input", () => render(true));
    field.addEventListener("focus", () => field.select());
    field.addEventListener("keydown", event => {
      if (["e", "E", "+", "-", ",", "."].includes(event.key)) event.preventDefault();
      if (event.key === "Enter") field.blur();
    });
    for (const btn of field.parentElement.querySelectorAll("[data-step]")) {
      btn.addEventListener("click", () => {
        const min = Number(field.min);
        const max = Number(field.max);
        const n = field.valueAsNumber;
        const next = Number.isFinite(n) ? Math.round(n) + Number(btn.dataset.step) : min;
        apply({ [field.id]: Math.max(min, Math.min(next, max)) });
      });
    }
  }

  orders.forEach(radio => radio.addEventListener("change", () => render(true)));
  $("fix").addEventListener("click", () => { if (correction) apply(correction); });
  $("reset-btn").addEventListener("click", () => {
    setView("index");
    scroll.scrollTop = 0;
    apply(defaults);
  });

  function setView(view) {
    mode = view;
    views.forEach(button => button.setAttribute("aria-pressed", button.dataset.view === mode));
    paint();
  }
  views.forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));

  function choose(index, extend) {
    markTabStop(index);
    const patch = extend && cells[config.start]
      ? BitLayout.range(config.start, index, config.order) : { start: index };
    apply(patch, false);
  }

  // A tap or click preserves length. A mouse drag defines both endpoints.
  let suppressClick = false;
  matrix.addEventListener("pointerdown", event => {
    const button = event.target.closest(".bit");
    suppressClick = false;
    if (!button || event.button !== 0 || event.pointerType === "touch") return;
    hideTip();
    drag = { from: +button.dataset.index, to: +button.dataset.index, moved: false,
      original: config, id: event.pointerId };
  });

  window.addEventListener("pointermove", event => {
    if (!drag || event.pointerId !== drag.id) return;
    const button = document.elementFromPoint(event.clientX, event.clientY)?.closest(".bit");
    if (!button || drag.to === +button.dataset.index) return;
    drag.moved = true;
    drag.to = +button.dataset.index;
    apply(BitLayout.range(drag.from, drag.to, config.order), false);
  });

  function finishDrag(event) {
    if (!drag || (event.pointerId != null && event.pointerId !== drag.id)) return;
    const { moved, original } = drag;
    drag = null;
    if (!moved) return;
    suppressClick = true;
    if (event.type !== "pointerup") apply(original, false);
    else if (signal) syncLink();
  }
  window.addEventListener("pointerup", finishDrag);
  window.addEventListener("pointercancel", finishDrag);
  window.addEventListener("blur", finishDrag);
  matrix.addEventListener("click", event => {
    const button = event.target.closest(".bit");
    if (!button || (suppressClick && event.detail > 0)) return;
    choose(+button.dataset.index, event.shiftKey);
  });

  matrix.addEventListener("keydown", event => {
    const button = event.target.closest(".bit");
    if (!button) return;
    const index = +button.dataset.index;
    const { bit } = BitLayout.locate(index);
    const next = {
      ArrowLeft: index + (bit < 7 ? 1 : 0),
      ArrowRight: index - (bit > 0 ? 1 : 0),
      ArrowUp: index - 8,
      ArrowDown: index + 8,
      Home: index - bit + 7,
      End: index - bit
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    if (!cells[next]) return;
    markTabStop(next);
    cells[next].focus();
    showTip(cells[next]);
  });

  function hideTip() {
    clearTimeout(tipTimer);
    $("tip").hidden = true;
  }

  function showTip(button) {
    hideTip();
    if (drag || !button) return;
    tipTimer = setTimeout(() => {
      const tip = $("tip");
      tip.textContent = cellLabel(+button.dataset.index);
      const r = button.getBoundingClientRect();
      tip.hidden = false;
      const x = r.left + (r.width - tip.offsetWidth) / 2;
      const y = r.top - tip.offsetHeight - 8;
      tip.style.left = Math.max(6, Math.min(innerWidth - tip.offsetWidth - 6, x)) + "px";
      tip.style.top = (y >= 6 ? y : r.bottom + 8) + "px";
    }, 350);
  }

  matrix.addEventListener("pointerover", event => {
    if (event.pointerType === "mouse") showTip(event.target.closest(".bit"));
  });
  matrix.addEventListener("pointerout", hideTip);
  matrix.addEventListener("focusout", hideTip);
  document.addEventListener("scroll", hideTip, true);

  function toast(message) {
    clearTimeout(toastTimer);
    $("toast").textContent = message;
    $("toast").hidden = false;
    toastTimer = setTimeout(() => { $("toast").hidden = true; }, 2200);
  }

  async function copy(value, messageKey) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const field = document.createElement("textarea");
      field.value = value;
      field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      const previous = document.activeElement;
      document.body.append(field);
      field.select();
      let success = false;
      try { success = document.execCommand("copy"); } catch {}
      field.remove();
      previous.focus({ preventScroll: true });
      if (!success) {
        window.prompt(messages.copyPrompt, value);
        return;
      }
    }
    toast(messages[messageKey]);
  }
  $("copy-dbc").addEventListener("click", () => copy(signal.dbc, "dbcCopied"));
  $("copy-hex").addEventListener("click", () => copy(Array.from(signal.masks, hex).join(" "), "hexCopied"));

  function setIcon(id, name, description) {
    const button = $(id);
    button.querySelector("use").setAttribute("href", "#" + name);
    button.title = description;
    button.setAttribute("aria-label", description);
  }

  function themeIcon() {
    const dark = root.dataset.theme === "dark";
    setIcon("theme", dark ? "sun" : "moon", dark ? messages.light : messages.dark);
  }
  $("theme").addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("bitscope-theme", root.dataset.theme); } catch {}
    themeIcon();
  });

  function expandIcon() {
    const on = $("expand-btn").getAttribute("aria-pressed") === "true";
    setIcon("expand-btn", on ? "shrink" : "expand", on ? messages.collapse : messages.expand);
  }

  function expand(on) {
    document.querySelector(".workspace").classList.toggle("expanded", on);
    $("expand-btn").setAttribute("aria-pressed", on);
    expandIcon();
    revealSignal();
  }
  $("expand-btn").addEventListener("click", () => expand($("expand-btn").getAttribute("aria-pressed") !== "true"));
  let lastWidth = innerWidth;
  window.addEventListener("resize", () => {
    hideTip();
    if (innerWidth <= 640 && document.querySelector(".expanded")) expand(false);
    if (lastWidth !== innerWidth || innerWidth > 640) revealSignal();
    lastWidth = innerWidth;
  });
  const guide = $("guide");
  $("help").addEventListener("click", () => {
    hideTip();
    guide.showModal();
    guide.scrollTop = 0;
  });
  $("close-guide").addEventListener("click", () => guide.close());
  guide.addEventListener("click", event => {
    const r = guide.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) guide.close();
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || guide.open) return;
    hideTip();
    if (document.querySelector(".expanded")) expand(false);
  });

  window.addEventListener("hashchange", () => apply(loadLink()));
  language.addEventListener("change", () => {
    localize(language.value);
    try { localStorage.setItem("bitscope-language", root.lang); } catch {}
    render();
  });
  let preferred = "en";
  try { preferred = localStorage.getItem("bitscope-language") || preferred; } catch {}
  localize(preferred);
  apply(loadLink());
})();
