/*
 * Tests. Two entry points, both used by tests/cli.js and tests/index.html:
 *   runValidation(raw, expect, label)  - check 1: the data file itself
 *   runEngineTests(raw)                - checks 2 to 4: scoring, shuffling, follow-ups
 * `raw` is the parsed JSON of a real data file (the Y13 file for the engine tests).
 */
(function (root) {
  'use strict';
  var E = root.QuizEngine, T = root.T;

  function runValidation(raw, expect, label) {
    T.test('[' + label + '] data file passes validation', function () {
      var errs = E.validateData(raw, expect);
      T.ok(errs.length === 0, errs.length + ' problem(s):\n    ' + errs.join('\n    '));
    });
  }

  /* ---------- helpers for building made-up answer sets ---------- */

  function correctIdx(q) { return E.LETTERS.indexOf(q.answer); }

  function allCorrect(data, qIdxs) {
    var a = {};
    qIdxs.forEach(function (qi) { a[qi] = correctIdx(data.questions[qi]); });
    return a;
  }

  // First question (in order) that has an option tagged `tag`, skipping indexes in `skip`.
  function findOption(data, tag, skip) {
    skip = skip || [];
    for (var qi = 0; qi < data.questions.length; qi++) {
      if (skip.indexOf(qi) >= 0) continue;
      var k = data.questions[qi].tags.indexOf(tag);
      if (k >= 0) return { qi: qi, orig: k };
    }
    throw new Error('no option tagged ' + tag);
  }

  function runEngineTests(raw) {
    var data = E.prepare(raw);
    var all = E.allQuestions(data);
    var N = data.questions.length;

    /* ===== Check 1 extras: validation catches real faults ===== */

    T.test('validation: catches a broken copy of the file', function () {
      var bad = T.copy(raw);
      bad.questions[0].answer = 'B';                 // no longer matches key or tag
      bad.questions[1].tags[0] = 'M99';              // unknown misconception
      bad.questions[2].tags = ['correct', 'correct', 'none', 'none'];
      bad.questions[3].notes = bad.questions[3].notes.slice(0, 3);
      bad.sections[7][1] = 500;                      // out of range
      bad.topics[3][2] = 2;                          // not ascending
      var errs = E.validateData(bad, {}).join('\n');
      T.ok(/question 1: answer B does not match key/.test(errs), 'key mismatch not caught');
      T.ok(/question 1: the "correct" tag is not at the answer letter/.test(errs), 'tag position not caught');
      T.ok(/question 2: tag A "M99"/.test(errs), 'unknown tag not caught');
      T.ok(/question 3: must have exactly one "correct" tag/.test(errs), 'double correct not caught');
      T.ok(/question 4: notes must have exactly 4/.test(errs), 'short notes not caught');
      T.ok(/section 8: start index 500 is out of range/.test(errs), 'section range not caught');
      T.ok(/topic 4: start index 2 is not after/.test(errs), 'topic order not caught');
    });

    T.test('validation: a file with no followups field is valid', function () {
      var r = T.copy(raw); delete r.followups;
      T.eq(E.validateData(r, { questions: 72 }), []);
      r.followups = [];
      T.eq(E.validateData(r, { questions: 72 }), []);
    });

    T.test('validation: catches a follow-up with an unknown misconception', function () {
      var r = T.copy(raw);
      r.followups = [T.copy(raw.questions[0])];
      r.followups[0].misconception = 'M42';
      var errs = E.validateData(r, {}).join('\n');
      T.ok(/followup 1: misconception must be a known ID/.test(errs), errs);
    });

    /* ===== Check 2: scoring with made-up answer sets ===== */

    T.test('scoring: all correct', function () {
      var ans = allCorrect(data, all);
      var s = E.score(data, all, ans);
      T.eq([s.correct, s.total, s.answered], [N, N, N]);
      T.eq(s.sections.length, data.sections.length);
      s.sections.forEach(function (x) { T.eq(x.correct, x.total, x.name); });
      T.eq(s.topics.length, data.topics.length);
      var p = E.profile(data, all, ans);
      T.eq([p.misconceptions.length, p.slips.length, p.unanswered.length], [0, 0, 0]);
      T.eq(E.buildRounds(data, p), []);
      var sum = E.summarise(data, all, ans, [], {});
      T.eq(sum.revise, []);
      T.eq(sum.first.correct, N);
    });

    T.test('scoring: all incorrect', function () {
      var ans = {}, expectCounts = {}, expectSlips = 0;
      all.forEach(function (qi) {
        var q = data.questions[qi];
        var k = (correctIdx(q) + 1) % 4;
        ans[qi] = k;
        if (q.tags[k] === 'none') expectSlips++;
        else expectCounts[q.tags[k]] = (expectCounts[q.tags[k]] || 0) + 1;
      });
      var s = E.score(data, all, ans);
      T.eq([s.correct, s.total], [0, N]);
      s.sections.forEach(function (x) { T.eq(x.correct, 0, x.name); });
      var p = E.profile(data, all, ans);
      T.eq(p.slips.length, expectSlips, 'slips');
      p.misconceptions.forEach(function (m) {
        T.eq(m.count, expectCounts[m.id], m.id);
        T.eq(m.questions.length, m.count, m.id + ' questions');
        T.eq(m.level, m.count >= 2 ? 'shown' : 'possible', m.id + ' level');
      });
      T.eq(p.misconceptions.length, Object.keys(expectCounts).length);
      // Every wrong answer accounted for exactly once.
      var total = p.slips.length;
      p.misconceptions.forEach(function (m) { total += m.count; });
      T.eq(total, N);
      // Ordering: shown before possible, then most frequent first.
      for (var i = 1; i < p.misconceptions.length; i++) {
        var a = p.misconceptions[i - 1], b = p.misconceptions[i];
        T.ok(a.level === b.level ? a.count >= b.count : a.level === 'shown', 'order at ' + i);
      }
      // Each question asked again once only, all in the second go.
      var groups = E.buildRounds(data, p), seen = {};
      groups.forEach(function (g) { g.items.forEach(function (k) {
        if (k.charAt(0) === 'q') { T.ok(!seen[k], k + ' asked twice'); seen[k] = true; }
      }); });
      T.eq(Object.keys(seen).length, N);
      T.eq(groups[groups.length - 1].kind, 'slips');
    });

    T.test('scoring: one misconception chosen once is "possible"', function () {
      var hit = findOption(data, 'M2');
      var ans = allCorrect(data, all);
      ans[hit.qi] = hit.orig;
      T.eq(E.score(data, all, ans).correct, N - 1);
      var p = E.profile(data, all, ans);
      T.eq(p.misconceptions.length, 1);
      T.eq([p.misconceptions[0].id, p.misconceptions[0].level, p.misconceptions[0].count], ['M2', 'possible', 1]);
      T.eq(p.misconceptions[0].questions, [hit.qi]);
      T.eq(p.slips, []);
    });

    T.test('scoring: the same misconception chosen twice is "shown"', function () {
      var h1 = findOption(data, 'M2');
      var h2 = findOption(data, 'M2', [h1.qi]);
      var ans = allCorrect(data, all);
      ans[h1.qi] = h1.orig; ans[h2.qi] = h2.orig;
      var p = E.profile(data, all, ans);
      T.eq([p.misconceptions[0].id, p.misconceptions[0].level, p.misconceptions[0].count], ['M2', 'shown', 2]);
      T.eq(p.misconceptions[0].questions, [h1.qi, h2.qi]);
    });

    T.test('scoring: shown are listed before possible, most frequent first', function () {
      var ans = allCorrect(data, all), used = [];
      function pick(tag) { var h = findOption(data, tag, used); used.push(h.qi); ans[h.qi] = h.orig; }
      pick('M9');                       // M9 once: possible
      pick('M5'); pick('M5');           // M5 twice: shown
      pick('M3'); pick('M3'); pick('M3'); // M3 three times: shown
      var p = E.profile(data, all, ans);
      T.eq(p.misconceptions.map(function (m) { return m.id + ':' + m.level; }),
           ['M3:shown', 'M5:shown', 'M9:possible']);
    });

    T.test('scoring: a "none" slip goes to Other slips only', function () {
      var hit = findOption(data, 'none');
      var ans = allCorrect(data, all);
      ans[hit.qi] = hit.orig;
      var p = E.profile(data, all, ans);
      T.eq(p.misconceptions, []);
      T.eq(p.slips, [hit.qi]);
      var groups = E.buildRounds(data, p);
      T.eq(groups.length, 1);
      T.eq([groups[0].kind, groups[0].name, groups[0].items], ['slips', 'Other slips', ['q' + hit.qi]]);
    });

    T.test('scoring: a section-only attempt', function () {
      var kant = 2; // third section
      var qs = E.questionsForSections(data, [kant]);
      var start = data.sections[kant][1], end = data.sections[kant + 1][1];
      T.eq(qs.length, end - start);
      T.eq(qs[0], start);
      var ans = allCorrect(data, qs);
      ans[0] = (correctIdx(data.questions[0]) + 1) % 4; // outside the section: must be ignored
      ans[start] = (correctIdx(data.questions[start]) + 1) % 4;
      var s = E.score(data, qs, ans);
      T.eq([s.correct, s.total], [qs.length - 1, qs.length]);
      T.eq(s.sections.map(function (x) { return x.index; }), [kant]);
      s.topics.forEach(function (t) { T.eq(t.section, data.sections[kant][0]); });
      var p = E.profile(data, qs, ans);
      var wrongCount = p.slips.length;
      p.misconceptions.forEach(function (m) { wrongCount += m.count; });
      T.eq(wrongCount, 1, 'only the in-section answer counts');
      // Two sections together.
      var two = E.questionsForSections(data, [0, 7]);
      T.eq(two.length, data.sections[1][1] + (N - data.sections[7][1]));
    });

    T.test('scoring: unanswered questions score nothing and are listed', function () {
      var ans = allCorrect(data, all);
      delete ans[5]; delete ans[40];
      var s = E.score(data, all, ans);
      T.eq([s.correct, s.answered], [N - 2, N - 2]);
      var p = E.profile(data, all, ans);
      T.eq(p.unanswered, [5, 40]);
      T.eq(p.misconceptions.length + p.slips.length, 0);
      var sum = E.summarise(data, all, ans, [], {});
      T.eq(sum.revise.map(function (r) { return r.questions; }), [[6], [41]]);
    });

    T.test('second go: cleared, still to work on, and what to revise', function () {
      var h1 = findOption(data, 'M2'), h2 = findOption(data, 'M2', [h1.qi]);
      var ans = allCorrect(data, all);
      ans[h1.qi] = h1.orig; ans[h2.qi] = h2.orig;
      var groups = E.buildRounds(data, E.profile(data, all, ans));
      var g = groups[0];
      // Everything right: cleared.
      var round = {};
      g.items.forEach(function (k) { round[k] = correctIdx(E.itemQuestion(data, k)); });
      T.ok(E.groupStatus(data, g, round).cleared, 'should be cleared');
      var sum = E.summarise(data, all, ans, groups, round);
      T.eq(sum.revise, []);
      T.eq(sum.groups[0].cleared, true);
      // One original still not right: still to work on, its topic to revise.
      round['q' + h2.qi] = h2.orig;
      var st = E.groupStatus(data, g, round);
      T.eq([st.cleared, st.correct, st.total], [false, g.items.length - 1, g.items.length]);
      sum = E.summarise(data, all, ans, groups, round);
      T.eq(sum.revise.length, 1);
      T.eq(sum.revise[0].index, E.topicOf(data, h2.qi));
      T.eq(sum.revise[0].questions, [h2.qi + 1]);
    });

    T.test('second go: a question carrying two misconceptions is asked once, under the first', function () {
      // The real data never tags one option with two IDs; build a made-up case.
      var r = T.copy(raw);
      var q = r.questions[0];
      var k = (correctIdx(q) + 1) % 4;
      q.tags[k] = 'M5 M7';
      var h = findOption(E.prepare(r), 'M5', [0]);
      var d2 = E.prepare(r);
      var ans = allCorrect(d2, all);
      ans[0] = k; ans[h.qi] = h.orig;
      var p = E.profile(d2, all, ans);
      T.eq(p.misconceptions.map(function (m) { return m.id; }), ['M5', 'M7']);
      var groups = E.buildRounds(d2, p);
      T.ok(groups[0].items.indexOf('q0') >= 0, 'asked under M5');
      T.ok(groups[1].items.indexOf('q0') < 0, 'not asked again under M7');
      T.ok(groups[1].assess.indexOf('q0') >= 0, 'still counts for M7');
    });

    T.test('summary text: scores and misconception names only', function () {
      var h1 = findOption(data, 'M2'), slip = findOption(data, 'none', [h1.qi]);
      var ans = allCorrect(data, all);
      ans[h1.qi] = h1.orig; ans[slip.qi] = slip.orig;
      var groups = E.buildRounds(data, E.profile(data, all, ans));
      var txt = E.summaryText(data, E.summarise(data, all, ans, groups, {}));
      T.ok(txt.indexOf(data.misById.M2.name) >= 0, 'has the name');
      T.ok(txt.indexOf('First go: ' + (N - 2) + ' out of ' + N) >= 0, 'has the score');
      T.ok(txt.indexOf(data.misById.M2.explanation) < 0, 'no explanation');
      T.ok(txt.indexOf(data.questions[h1.qi].stem) < 0, 'no question text');
      T.ok(!/wrong/i.test(txt), 'does not use the word wrong');
    });

    /* ===== Check 3: shuffling never changes what is correct or which note is shown ===== */

    T.test('shuffle: correct option and notes follow the original letter (2,000 shuffles)', function () {
      var seed = 12345;
      function rng() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
      var qs = data.questions.concat(data.followups);
      var perms = {};
      for (var round = 0; round < 2000; round++) {
        var q = qs[round % qs.length];
        var order = E.shuffledOrder(rng);
        perms[order.join('')] = true;
        T.eq(order.slice().sort(), [0, 1, 2, 3], 'is a permutation');
        var shown = E.displayOptions(q, order);
        var correctShown = shown.filter(function (o) { return o.correct; });
        T.eq(correctShown.length, 1, 'exactly one correct');
        T.eq(correctShown[0].letter, q.answer, 'correct is the answer letter');
        T.eq(correctShown[0].text, q.options[correctIdx(q)], 'correct text');
        shown.forEach(function (o, pos) {
          T.eq(o.pos, pos);
          T.eq(o.text, q.options[o.orig]);
          T.eq(o.note, q.notes[o.orig]);
          T.eq(o.tag, q.tags[o.orig]);
          // What the student would see after choosing this on-screen option.
          var fb = E.feedback(q, o.orig);
          T.eq(fb.correct, o.orig === correctIdx(q));
          T.eq(fb.chosen.note, q.notes[o.orig]);
          T.eq(fb.chosen.text, q.options[o.orig]);
          T.eq(fb.answer.note, q.notes[correctIdx(q)]);
          T.eq(fb.answer.text, q.options[correctIdx(q)]);
        });
      }
      T.eq(Object.keys(perms).length, 24, 'all 24 orders occur');
    });

    T.test('shuffle: choosing by screen position under any order gives the same score', function () {
      var orders = E.makeOrders(all);
      var ans = {};
      all.forEach(function (qi) {
        var shown = E.displayOptions(data.questions[qi], orders[qi]);
        // Pick the option on screen whose text is the correct answer's text.
        var target = data.questions[qi].options[correctIdx(data.questions[qi])];
        shown.forEach(function (o) { if (o.text === target) ans[qi] = o.orig; });
      });
      T.eq(E.score(data, all, ans).correct, N);
    });

    /* ===== The cap on the second go ===== */

    var CAP = { perIdea: 2, followupsPerIdea: 1, slips: 3 };

    function manyWrong(d2) {
      // M3 chosen three times, M9 once, four "none" slips.
      var ans = allCorrect(d2, all), used = [];
      function pick(tag) { var h = findOption(d2, tag, used); used.push(h.qi); ans[h.qi] = h.orig; return h.qi; }
      var m3 = [pick('M3'), pick('M3'), pick('M3')], m9 = pick('M9');
      var slips = [pick('none'), pick('none'), pick('none'), pick('none')];
      return { ans: ans, m3: m3, m9: m9, slips: slips };
    }

    T.test('cap: one question from the test and one follow-up per idea; slips capped at 3', function () {
      var s = manyWrong(data);
      var groups = E.buildRounds(data, E.profile(data, all, s.ans), CAP);
      var m3 = groups[0];
      T.eq(m3.id, 'M3');
      T.eq(m3.items.length, 2);
      T.eq(m3.items[0], 'q' + s.m3[0], 'first M3 question from the test');
      T.eq(m3.items[1].charAt(0), 'f', 'then a follow-up');
      T.eq(data.followups[+m3.items[1].slice(1)].misconception, 'M3');
      T.eq(m3.notAsked, [s.m3[1], s.m3[2]]);
      T.eq(groups[1].items.length, 2, 'M9: one from the test, one follow-up');
      var slips = groups[groups.length - 1];
      T.eq(slips.items, s.slips.slice(0, 3).map(function (qi) { return 'q' + qi; }));
      T.eq(slips.notAsked, [s.slips[3]]);
      var total = groups.reduce(function (n, g) { return n + g.items.length; }, 0);
      T.eq(total, 7);
    });

    T.test('cap: cleared depends only on what was asked; skipped questions still go to revise', function () {
      var s = manyWrong(data);
      var groups = E.buildRounds(data, E.profile(data, all, s.ans), CAP);
      var round = {};
      groups.forEach(function (g) { g.items.forEach(function (k) { round[k] = correctIdx(E.itemQuestion(data, k)); }); });
      groups.forEach(function (g) { T.ok(E.groupStatus(data, g, round).cleared, g.id + ' should be cleared'); });
      var sum = E.summarise(data, all, s.ans, groups, round);
      var listed = [], notAsked = [];
      sum.revise.forEach(function (r) { listed = listed.concat(r.questions); notAsked = notAsked.concat(r.notAsked); });
      var expected = [s.m3[1], s.m3[2], s.slips[3]].map(function (qi) { return qi + 1; }).sort(function (a, b) { return a - b; });
      T.eq(listed.slice().sort(function (a, b) { return a - b; }), expected);
      T.eq(notAsked.slice().sort(function (a, b) { return a - b; }), expected);
    });

    T.test('cap: with no follow-ups, two questions from the test per idea', function () {
      var r = T.copy(raw); delete r.followups;
      var d2 = E.prepare(r);
      var s = manyWrong(d2);
      var groups = E.buildRounds(d2, E.profile(d2, all, s.ans), CAP);
      T.eq(groups[0].items, ['q' + s.m3[0], 'q' + s.m3[1]]);
      T.eq(groups[1].items, ['q' + s.m9]);
    });

    T.test('cap: null or missing options mean no cap', function () {
      var s = manyWrong(data);
      var p = E.profile(data, all, s.ans);
      var a = E.buildRounds(data, p), b = E.buildRounds(data, p, { perIdea: null, followupsPerIdea: null, slips: null });
      T.eq(a, b);
      T.eq(a[0].items.length, 5, 'three from the test and two follow-ups');
      T.eq(a[0].notAsked, []);
    });

    /* ===== Check 4: with and without follow-ups ===== */

    T.test('follow-ups: a small made-up list', function () {
      var r = T.copy(raw);
      var base = T.copy(raw.questions[0]);
      function fu(mis) { var f = T.copy(base); f.misconception = mis; delete f.n; return f; }
      r.followups = [fu('M2'), fu('M5'), fu('M2')];
      T.eq(E.validateData(r, {}), []);
      var d2 = E.prepare(r);
      var h = findOption(d2, 'M2');
      var ans = allCorrect(d2, all);
      ans[h.qi] = h.orig;
      var groups = E.buildRounds(d2, E.profile(d2, all, ans));
      T.eq(groups.length, 1);
      T.eq(groups[0].items, ['q' + h.qi, 'f0', 'f2'], 'original first, then its follow-ups; M5 follow-up not asked');
      // Cleared needs every item right, follow-ups included.
      var round = { };
      round['q' + h.qi] = correctIdx(d2.questions[h.qi]);
      round.f0 = correctIdx(d2.followups[0]);
      round.f2 = (correctIdx(d2.followups[2]) + 1) % 4;
      T.eq(E.groupStatus(d2, groups[0], round).cleared, false);
      round.f2 = correctIdx(d2.followups[2]);
      T.eq(E.groupStatus(d2, groups[0], round).cleared, true);
      // Follow-ups never count towards the first score.
      T.eq(E.score(d2, all, ans).total, N);
      var sum = E.summarise(d2, all, ans, groups, round);
      T.eq([sum.second.correct, sum.second.total], [3, 3]);
    });

    T.test('follow-ups: none at all (field missing, or empty)', function () {
      [undefined, []].forEach(function (fv) {
        var r = T.copy(raw);
        if (fv === undefined) delete r.followups; else r.followups = fv;
        var d2 = E.prepare(r);
        T.eq(d2.followups, []);
        var h = findOption(d2, 'M2');
        var ans = allCorrect(d2, all);
        ans[h.qi] = h.orig;
        var groups = E.buildRounds(d2, E.profile(d2, all, ans));
        T.eq(groups[0].items, ['q' + h.qi]);
        var round = {}; round['q' + h.qi] = correctIdx(d2.questions[h.qi]);
        T.eq(E.groupStatus(d2, groups[0], round).cleared, true);
      });
    });

    T.test('follow-ups: the real file gives every misconception two', function () {
      data.misconceptions.forEach(function (m) {
        var n = data.followups.filter(function (f) { return f.misconception === m.id; }).length;
        T.eq(n, 2, m.id);
      });
    });

    /* ===== Default second go: every wrong question, two follow-ups, retries ===== */

    var DEFAULT = { perIdea: null, followupsPerIdea: 2, slips: null };

    T.test('default: every wrong question comes back, plus two follow-ups per idea', function () {
      var s = manyWrong(data);
      var groups = E.buildRounds(data, E.profile(data, all, s.ans), DEFAULT);
      var m3 = groups[0];
      T.eq(m3.id, 'M3');
      T.eq(m3.items.filter(function (k) { return k.charAt(0) === 'q'; }), s.m3.map(function (qi) { return 'q' + qi; }));
      T.eq(m3.items.filter(function (k) { return k.charAt(0) === 'f'; }).length, 2);
      T.eq(m3.notAsked, []);
      var slips = groups[groups.length - 1];
      T.eq(slips.items, s.slips.map(function (qi) { return 'q' + qi; }));
      groups.forEach(function (g) { T.eq(g.notAsked, [], g.id + ' leaves nothing out'); });
    });

    T.test('retries: right first time is cleared; right after a retry is cleared after retries', function () {
      var s = manyWrong(data);
      var groups = E.buildRounds(data, E.profile(data, all, s.ans), DEFAULT);
      var g = groups[0], first = {}, done = {};
      // Every item right first time except the first, which is wrong, then right.
      g.items.forEach(function (k, i) {
        var q = E.itemQuestion(data, k);
        first[k] = i === 0 ? (correctIdx(q) + 1) % 4 : correctIdx(q);
      });
      var st = E.groupStatus(data, g, first, done);
      T.eq([st.finished, st.cleared, st.retried], [false, false, false], 'nothing done yet');
      g.items.forEach(function (k, i) { if (i > 0) done[k] = true; });
      st = E.groupStatus(data, g, first, done);
      T.eq([st.finished, st.cleared, st.retried], [false, false, false], 'one still to get right');
      done[g.items[0]] = true;
      st = E.groupStatus(data, g, first, done);
      T.eq([st.finished, st.cleared, st.retried, st.correct, st.total], [true, false, true, g.items.length - 1, g.items.length]);
      var sum = E.summarise(data, all, s.ans, groups, first, done);
      T.eq(sum.groups[0].retried, true);
      T.ok(/cleared after retries/.test(E.summaryText(data, sum)), 'summary text says cleared after retries');
      // The question that needed a retry is still listed to revise.
      var listed = [];
      sum.revise.forEach(function (r) { listed = listed.concat(r.questions); });
      T.ok(listed.indexOf(s.m3[0] + 1) >= 0, 'retried question is listed to revise');
    });

    T.test('retries: all right first time is cleared, not retried', function () {
      var s = manyWrong(data);
      var groups = E.buildRounds(data, E.profile(data, all, s.ans), DEFAULT);
      var g = groups[0], first = {}, done = {};
      g.items.forEach(function (k) { first[k] = correctIdx(E.itemQuestion(data, k)); done[k] = true; });
      var st = E.groupStatus(data, g, first, done);
      T.eq([st.finished, st.cleared, st.retried], [true, true, false]);
    });
  }

  root.runValidation = runValidation;
  root.runEngineTests = runEngineTests;
})(typeof window !== 'undefined' ? window : globalThis);
