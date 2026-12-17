/* Tiny test harness. Works in a browser and in any plain JS runtime. */
(function (root) {
  'use strict';
  var results = [];
  function test(name, fn) {
    try { fn(); results.push({ name: name, ok: true }); }
    catch (e) { results.push({ name: name, ok: false, msg: (e && e.message) || String(e) }); }
  }
  function eq(actual, expected, msg) {
    var a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'expected ' + b + ', got ' + a);
  }
  function ok(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }
  root.T = { test: test, eq: eq, ok: ok, copy: copy, results: results };
})(typeof window !== 'undefined' ? window : globalThis);
