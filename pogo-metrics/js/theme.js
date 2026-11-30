/* theme.js — the colour theme: auto (follow the system), light or dark.
 *
 * Loaded from <head> WITHOUT defer, ahead of the stylesheet, so a saved choice
 * is on <html> before the first paint and a light-theme visitor never sees a
 * dark flash. It is a file rather than the usual inline snippet because the
 * Content-Security-Policy allows scripts from 'self' only.
 *
 * style.css holds the colours: dark tokens on :root, light ones under
 * prefers-color-scheme and under data-theme="light". This file only sets or
 * removes that attribute, remembers the choice under localStorage "theme", and
 * tells whoever asked (the nav's toggle, the charts, the flat map) that the
 * colours changed, since a canvas cannot follow a CSS variable by itself. */
(function () {
  var KEY = "theme";
  var root = document.documentElement;
  var subs = [];
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

  var mode = "auto";
  try {
    var t = localStorage.getItem(KEY);
    if (t === "light" || t === "dark") mode = t;
  } catch (e) { /* storage blocked: stay on auto */ }

  function apply() {
    if (mode === "auto") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", mode);
  }
  apply();

  function resolved() { return mode === "auto" ? (mq && mq.matches ? "light" : "dark") : mode; }
  function token(name) {
    try { return getComputedStyle(root).getPropertyValue(name).trim(); } catch (e) { return ""; }
  }
  // the browser chrome (address bar, PWA title bar) follows the page background
  function meta() {
    var m = document.querySelector('meta[name="theme-color"]');
    var bg = token("--bg");
    if (m && bg) m.setAttribute("content", bg);
  }
  function fire() {
    meta();
    subs.slice().forEach(function (fn) {
      try { fn(resolved(), mode); } catch (e) { console.warn("theme listener", e); }
    });
  }
  function set(next) {
    mode = next === "light" || next === "dark" ? next : "auto";
    try {
      if (mode === "auto") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, mode);
    } catch (e) { /* storage blocked: the choice lasts for this page only */ }
    apply();
    fire();
  }
  function cycle() {
    set(mode === "auto" ? "light" : mode === "light" ? "dark" : "auto");
    return mode;
  }

  if (mq) {
    var onSystem = function () { if (mode === "auto") fire(); };
    if (mq.addEventListener) mq.addEventListener("change", onSystem);
    else if (mq.addListener) mq.addListener(onSystem);
  }
  // The stylesheet has not been parsed yet when this file runs, so --bg is read
  // once the document is.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", meta);
  else meta();

  /* ── recolouring what was drawn from JS ──────────────────────────────────
     Chart configs hold literal colour strings taken from the palette when the
     chart was built. colorMapper(oldPalette, newPalette) returns a function
     that turns any string derived from an old palette colour into the same
     thing derived from the new one: the colour itself, "#rrggbbaa" built by
     appending an alpha to it, and "rgba(r,g,b,a)" built from its channels. */
  function norm(s) { return String(s).replace(/\s+/g, "").toLowerCase(); }
  function hex6(s) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.replace(/./g, "$&$&");
    return "#" + h;
  }
  function channels(h) {
    return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16); }).join(",");
  }
  function colorMapper(oldPal, newPal) {
    var exact = {}, hex = {}, rgb = {};
    Object.keys(oldPal).forEach(function (k) {
      if (newPal[k] == null) return;
      var o = norm(oldPal[k]), n = norm(newPal[k]);
      if (o === n) return;
      exact[o] = newPal[k];
      var oh = hex6(o), nh = hex6(n);
      if (oh && nh) { hex[oh] = nh; rgb[channels(oh)] = channels(nh); }
    });
    return function (s) {
      if (typeof s !== "string") return s;
      var t = norm(s);
      if (exact[t] != null) return exact[t];
      var h = hex6(t);
      if (h && hex[h]) return hex[h];
      if (/^#[0-9a-f]{8}$/.test(t) && hex[t.slice(0, 7)]) return hex[t.slice(0, 7)] + t.slice(7);
      var m = /^(rgba?\()(\d+),(\d+),(\d+)(.*)$/.exec(t);
      if (m) {
        var to = rgb[m[2] + "," + m[3] + "," + m[4]];
        if (to) return m[1] + to + m[5];
      }
      return s;
    };
  }
  var SKIP = { data: 1, labels: 1, label: 1, text: 1 };
  function walk(o, map, depth, seen) {
    if (!o || typeof o !== "object" || depth > 9 || seen.indexOf(o) >= 0) return;
    seen.push(o);
    if (Array.isArray(o)) {
      for (var i = 0; i < o.length; i++) {
        if (typeof o[i] === "string") o[i] = map(o[i]);
        else if (o[i] && typeof o[i] === "object") walk(o[i], map, depth + 1, seen);
        else if (typeof o[i] === "number") return;   // a run of numbers holds no colours
      }
      return;
    }
    var proto = Object.getPrototypeOf(o);
    if (proto !== Object.prototype && proto !== null) return;   // gradients, canvases, library objects
    Object.keys(o).forEach(function (k) {
      if (SKIP[k]) return;
      var v = o[k];
      if (typeof v === "string") o[k] = map(v);
      else if (v && typeof v === "object") walk(v, map, depth + 1, seen);
    });
  }
  /* Rewrite the colours inside live Chart.js charts and redraw them in place,
     so a theme change keeps every chart's state (the chosen metric, a hidden
     series) instead of rebuilding the page. */
  function recolorCharts(charts, map) {
    (charts || []).forEach(function (ch) {
      if (!ch || !ch.config) return;
      try {
        (ch.config.data.datasets || []).forEach(function (ds) { walk(ds, map, 0, []); });
        walk(ch.config.options, map, 0, []);
        ch.update("none");
      } catch (e) { console.warn("chart recolour", e); }
    });
  }

  window.PogoTheme = {
    mode: function () { return mode; },
    resolved: resolved,
    set: set,
    cycle: cycle,
    token: token,
    onChange: function (fn) { subs.push(fn); },
    colorMapper: colorMapper,
    recolorCharts: recolorCharts,
  };
})();
