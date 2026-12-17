/*
 * Command-line test runner.
 *   macOS (no install needed):  sh tests/run.sh
 *   With Node.js installed:     node tests/cli.js
 * Run from the repository root.
 */
(function () {
  var isNode = typeof require === 'function' && typeof process !== 'undefined';
  var readText, loadScript, out, exit;
  if (isNode) {
    var fs = require('fs'), path = require('path');
    readText = function (p) { return fs.readFileSync(p, 'utf8'); };
    loadScript = function (p) { require(path.resolve(p)); };
    out = function (s) { console.log(s); };
    exit = function (c) { process.exit(c); };
  } else { // JavaScriptCore (jsc)
    readText = function (p) { return readFile(p); };
    loadScript = function (p) { load(p); };
    out = function (s) { print(s); };
    exit = function (c) { quit(c); };
  }
  loadScript('js/engine.js');
  loadScript('tests/harness.js');
  loadScript('tests/engine.test.js');
  var g = typeof window !== 'undefined' ? window : globalThis;

  // Check 1: every data file listed in data/tests.json.
  var catalogue = JSON.parse(readText('data/tests.json')).tests;
  var y13 = null;
  catalogue.forEach(function (t) {
    var raw = JSON.parse(readText(t.file));
    g.runValidation(raw, t.expect, t.id);
    if (t.id === 'y13-ethics') y13 = raw;
  });
  // Checks 2 to 4.
  if (y13) g.runEngineTests(y13);

  var fails = 0;
  g.T.results.forEach(function (r) {
    out((r.ok ? 'PASS  ' : 'FAIL  ') + r.name + (r.ok ? '' : '\n      ' + r.msg));
    if (!r.ok) fails++;
  });
  out('\n' + (g.T.results.length - fails) + ' passed, ' + fails + ' failed');
  exit(fails ? 1 : 0);
})();
