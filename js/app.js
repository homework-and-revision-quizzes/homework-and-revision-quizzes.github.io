/*
 * The interface. All scoring and profile logic lives in engine.js.
 * Screens: start -> test -> review -> results -> second go (intro / question / end, per group) -> summary.
 */
(function () {
  'use strict';

  var E = window.QuizEngine;
  var PREFIX = 'mcq:';
  var SIZE_KEY = PREFIX + 'textsize';

  var app = document.getElementById('app');
  var data = null, test = null, state = null;
  var pendingChoice = null;        // second go: chosen but not yet checked (not saved)
  var viewingResultsFromSummary = false;

  /* ---------- small DOM helper ---------- */

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  function button(label, onclick, cls) {
    return h('button', { type: 'button', class: cls || 'btn', onclick: onclick, text: label });
  }

  function show(nodes, pageTitle) {
    app.replaceChildren.apply(app, nodes.filter(function (n) { return n; }));
    document.title = (pageTitle ? pageTitle + ' – ' : '') + (data ? data.title : 'Self-test');
    window.scrollTo(0, 0);
    var hd = app.querySelector('h1');
    if (hd) { hd.setAttribute('tabindex', '-1'); hd.focus({ preventScroll: true }); }
  }

  function secName(i) { return E.titleCase(data.sections[i][0]); }
  function topicName(i) { return data.topics[i][1]; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* ---------- storage (localStorage only) ---------- */

  function stateKey() { return PREFIX + test.id + ':state'; }
  function fingerprint() { return data.key + '|' + data.questions.length + '|' + data.followups.length; }

  function save() {
    try { localStorage.setItem(stateKey(), JSON.stringify(state)); } catch (e) { /* private mode: carry on unsaved */ }
  }

  function loadSaved() {
    try {
      var s = JSON.parse(localStorage.getItem(stateKey()));
      if (s && s.v === 1 && s.fingerprint === fingerprint()) return s;
    } catch (e) { /* ignore */ }
    return null;
  }

  function clearSaved() {
    try {
      var doomed = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(PREFIX) === 0 && k !== SIZE_KEY) doomed.push(k);
      }
      doomed.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) { /* ignore */ }
  }

  /* ---------- text size ---------- */

  function setSize(n) {
    document.documentElement.setAttribute('data-size', n);
    document.querySelectorAll('.text-size button').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-size') === String(n) ? 'true' : 'false');
    });
    try { localStorage.setItem(SIZE_KEY, String(n)); } catch (e) { /* ignore */ }
  }

  function initTextSize() {
    var n = '1';
    try { n = localStorage.getItem(SIZE_KEY) || '1'; } catch (e) { /* ignore */ }
    if (['1', '2', '3'].indexOf(n) < 0) n = '1';
    setSize(n);
    document.querySelectorAll('.text-size button').forEach(function (b) {
      b.addEventListener('click', function () { setSize(b.getAttribute('data-size')); });
    });
  }

  /* ---------- clear link ---------- */

  function initClear() {
    document.getElementById('clear-data').addEventListener('click', function () {
      if (!window.confirm('Clear all your answers for this test from this device? This cannot be undone.')) return;
      clearSaved();
      state = null;
      document.getElementById('clear-status').textContent = 'Your answers have been cleared from this device.';
      if (data) renderStart();
    });
  }

  /* ---------- routing ---------- */

  function route() {
    if (!state) return renderStart();
    switch (state.stage) {
      case 'test': return renderQuestion();
      case 'review': return renderReview();
      case 'results': return renderResults();
      case 'round': return renderRound();
      case 'summary': return renderSummary();
      default: return renderStart();
    }
  }

  function newAttempt(qIdxs) {
    state = {
      v: 1,
      fingerprint: fingerprint(),
      stage: 'test',
      qIdxs: qIdxs,
      orders: E.makeOrders(qIdxs.map(String)),
      answers: {},
      current: 0,
      groups: null,
      round: null
    };
    save();
    renderQuestion();
  }

  function startAgain() {
    if (!window.confirm('Start again? This clears your answers for this test from this device.')) return;
    clearSaved();
    state = null;
    renderStart();
  }

  function answeredCount() {
    return state.qIdxs.filter(function (qi) { return typeof state.answers[qi] === 'number'; }).length;
  }

  /* ---------- start screen ---------- */

  function renderStart() {
    var saved = state || loadSaved();
    var nodes = [h('h1', { text: data.title })];
    if (data.intro) nodes.push(h('p', { text: data.intro }));
    nodes.push(
      h('p', { text: 'This is a self-test for revision. It is not an exam, and nothing you do here is sent to anyone.' }),
      h('p', { text: 'Each answer option that is not the correct one was written to show a particular misunderstanding. When you submit, you will see which ideas your answers point to, with an explanation of each. Then you get a second go at those ideas.' }),
      h('p', { text: 'There is no time limit, and you will not see any feedback until you submit.' })
    );

    if (saved) {
      var msg;
      if (saved.stage === 'test' || saved.stage === 'review') {
        var n = saved.qIdxs.filter(function (qi) { return typeof saved.answers[qi] === 'number'; }).length;
        msg = 'You have answered ' + n + ' of ' + saved.qIdxs.length + ' questions so far.';
      } else if (saved.stage === 'summary') {
        msg = 'You have finished this test, including the second go.';
      } else {
        msg = 'You have submitted your answers and can carry on from where you stopped.';
      }
      nodes.push(h('section', { class: 'panel', 'aria-labelledby': 'resume-h' }, [
        h('h2', { id: 'resume-h', text: 'You have already started' }),
        h('p', { text: msg }),
        h('div', { class: 'actions' }, [
          button('Carry on', function () { state = saved; route(); }),
          button('Start again', startAgain, 'btn btn-secondary')
        ])
      ]));
      return show(nodes);
    }

    var boxes = [];
    var err = h('p', { class: 'error', id: 'sec-error', role: 'alert' });
    var list = h('div', { class: 'checks' }, data.sections.map(function (s, i) {
      var count = E.questionsForSections(data, [i]).length;
      var cb = h('input', { type: 'checkbox', id: 'sec-' + i, value: String(i) });
      boxes.push(cb);
      return h('div', { class: 'check' }, [
        cb, h('label', { for: 'sec-' + i, text: secName(i) + ' (' + plural(count, 'question', 'questions') + ')' })
      ]);
    }));

    nodes.push(
      h('h2', { text: 'Choose what to do' }),
      h('div', { class: 'actions' }, [
        button('Start the whole test (' + data.questions.length + ' questions)', function () {
          newAttempt(E.allQuestions(data));
        })
      ]),
      h('fieldset', { class: 'sections-choice' }, [
        h('legend', { text: 'Or choose one or more sections' }),
        list,
        err,
        h('div', { class: 'actions' }, [
          button('Start the sections I have chosen', function () {
            var chosen = boxes.filter(function (b) { return b.checked; }).map(function (b) { return +b.value; });
            if (!chosen.length) { err.textContent = 'Choose at least one section first.'; boxes[0].focus(); return; }
            newAttempt(E.questionsForSections(data, chosen));
          }, 'btn btn-secondary')
        ])
      ])
    );
    show(nodes);
  }

  /* ---------- one question (used in the test and the second go) ---------- */

  function optionList(q, order, name, selected, onChoose, locked, hideCorrect) {
    return h('div', { class: 'options' }, E.displayOptions(q, order).map(function (o) {
      var id = name + '-' + o.pos;
      var input = h('input', {
        type: 'radio', name: name, id: id, value: String(o.orig),
        checked: selected === o.orig, disabled: !!locked,
        onchange: function () { onChoose(o.orig); }
      });
      var marks = [];
      var cls = 'option';
      if (locked) {
        if (o.correct && !hideCorrect) { marks.push(h('span', { class: 'mark mark-correct', text: 'Correct answer' })); cls += ' is-correct'; }
        if (o.orig === selected) {
          marks.push(h('span', { class: 'mark mark-chosen', text: 'Your answer' }));
          cls += o.correct ? '' : ' is-chosen';
        }
      }
      return h('div', { class: cls }, [
        input,
        h('label', { for: id }, [h('span', { class: 'option-text', text: o.text })].concat(marks))
      ]);
    }));
  }

  /* ---------- stage 1: the test ---------- */

  function renderQuestion() {
    var pos = Math.min(Math.max(state.current, 0), state.qIdxs.length - 1);
    state.current = pos;
    var qi = state.qIdxs[pos], q = data.questions[qi];
    var total = state.qIdxs.length, last = pos === total - 1;
    var progressText = h('p', { class: 'progress-text', id: 'prog-text' });
    var bar = h('progress', { max: String(total), 'aria-labelledby': 'prog-text' });
    function updateProgress() {
      var n = answeredCount();
      bar.value = n;
      progressText.textContent = 'Answered ' + n + ' of ' + total;
    }
    updateProgress();

    var heading = 'Question ' + (pos + 1) + ' of ' + total;
    var nodes = [
      h('p', { class: 'meta' }, [
        h('span', { class: 'meta-section', text: secName(E.sectionOf(data, qi)) }),
        h('span', { class: 'meta-topic', text: topicName(E.topicOf(data, qi)) })
      ]),
      h('h1', { class: 'q-heading', text: heading }),
      total !== data.questions.length ? h('p', { class: 'paper-n', text: 'Question ' + q.n + ' on the paper' }) : null,
      h('div', { class: 'progress' }, [progressText, bar]),
      h('fieldset', { class: 'question' }, [
        h('legend', { class: 'stem', text: q.stem }),
        optionList(q, state.orders[qi], 'q' + qi, state.answers[qi], function (orig) {
          state.answers[qi] = orig;
          save();
          updateProgress();
        })
      ]),
      h('div', { class: 'actions nav' }, [
        pos > 0 ? button('Back', function () { state.current = pos - 1; save(); renderQuestion(); }, 'btn btn-secondary') : null,
        last
          ? button('Review my answers', function () { state.stage = 'review'; save(); renderReview(); })
          : button('Next', function () { state.current = pos + 1; save(); renderQuestion(); })
      ]),
      !last ? h('p', {}, [button('Go to the review screen', function () { state.stage = 'review'; save(); renderReview(); }, 'link-button')]) : null
    ];
    show(nodes, heading);
  }

  function renderReview() {
    var total = state.qIdxs.length, n = answeredCount();
    var missing = state.qIdxs.map(function (qi, pos) { return { qi: qi, pos: pos }; })
      .filter(function (x) { return typeof state.answers[x.qi] !== 'number'; });

    var nodes = [
      h('h1', { text: 'Check before you submit' }),
      h('p', { text: 'You have answered ' + n + ' of ' + total + ' questions.' })
    ];
    if (missing.length) {
      nodes.push(
        h('h2', { text: 'Not answered yet' }),
        h('p', { text: 'You can still submit, but these questions will not count towards your score.' }),
        h('ul', { class: 'jump-list' }, missing.map(function (x) {
          var q = data.questions[x.qi];
          return h('li', {}, [button('Question ' + (x.pos + 1) + ': ' + q.stem, function () {
            state.stage = 'test'; state.current = x.pos; save(); renderQuestion();
          }, 'link-button')]);
        }))
      );
    } else {
      nodes.push(h('p', { text: 'You have answered every question.' }));
    }
    nodes.push(
      h('p', { text: 'Once you submit, you cannot change these answers. You will then see your results, and get a second go at anything that needs it.' }),
      h('div', { class: 'actions' }, [
        n === 0
          ? h('p', { class: 'error', text: 'Answer at least one question before you submit.' })
          : button('Submit my answers', submit),
        button('Back to the questions', function () { state.stage = 'test'; save(); renderQuestion(); }, 'btn btn-secondary')
      ])
    );
    show(nodes, 'Check before you submit');
  }

  // Caps on the second go. Defaults: every question missed in the test comes back,
  // plus up to two follow-ups per idea. A test can override these in
  // data/tests.json with "secondGo"; null means no cap.
  function secondGoOptions() {
    var o = { perIdea: null, followupsPerIdea: 2, slips: null };
    var c = (test && test.secondGo) || {};
    Object.keys(o).forEach(function (k) { if (k in c) o[k] = c[k]; });
    return o;
  }

  function submit() {
    var prof = E.profile(data, state.qIdxs, state.answers);
    state.groups = E.buildRounds(data, prof, secondGoOptions());
    state.round = { g: 0, i: 0, step: 'intro', orders: {}, answers: {}, done: {}, tries: {}, queue: null, showing: null };
    state.stage = 'results';
    save();
    renderResults();
  }

  /* ---------- stage 2: results and profile ---------- */

  function questionDetail(qi, chosen) {
    var q = data.questions[qi];
    var place = secName(E.sectionOf(data, qi)) + ', ' + topicName(E.topicOf(data, qi));
    var items = [h('p', { class: 'qd-head', text: 'Question ' + q.n + ' (' + place + ')' }),
                 h('p', { class: 'qd-stem', text: q.stem })];
    if (typeof chosen === 'number') {
      var fb = E.feedback(q, chosen);
      items.push(h('dl', { class: 'qd' }, [
        h('dt', { text: 'Your answer' }), h('dd', { text: fb.chosen.text }),
        h('dt', { text: 'What this shows' }), h('dd', { text: fb.chosen.note }),
        h('dt', { text: 'The correct answer' }), h('dd', { text: fb.answer.text }),
        h('dt', { text: 'Why' }), h('dd', { text: fb.answer.note })
      ]));
    } else {
      var ai = E.LETTERS.indexOf(q.answer);
      items.push(h('dl', { class: 'qd' }, [
        h('dt', { text: 'Your answer' }), h('dd', { text: 'Not answered' }),
        h('dt', { text: 'The correct answer' }), h('dd', { text: q.options[ai] }),
        h('dt', { text: 'Why' }), h('dd', { text: q.notes[ai] })
      ]));
    }
    return h('li', { class: 'question-detail' }, items);
  }

  function scoreTable(caption, rows, firstCol) {
    return h('table', { class: 'scores' }, [
      h('caption', { text: caption }),
      h('thead', {}, [h('tr', {}, [h('th', { scope: 'col', text: firstCol }), h('th', { scope: 'col', text: 'Score' })])]),
      h('tbody', {}, rows.map(function (r) {
        var full = r.correct === r.total;
        return h('tr', {}, [
          h('th', { scope: 'row' }, r.label),
          h('td', {}, [r.correct + ' out of ' + r.total, full ? h('span', { class: 'all-correct', text: ' All correct' }) : null])
        ]);
      }))
    ]);
  }

  function renderResults() {
    var s = E.score(data, state.qIdxs, state.answers);
    var prof = E.profile(data, state.qIdxs, state.answers);
    var nodes = [
      h('h1', { text: 'Your results' }),
      h('p', { class: 'big-score', text: 'You scored ' + s.correct + ' out of ' + s.total + ' (' + E.pct(s.correct, s.total) + '%).' })
    ];

    var fullSecs = s.sections.filter(function (x) { return x.correct === x.total; });
    if (fullSecs.length) {
      nodes.push(h('p', { text: 'You answered every question correctly in ' +
        fullSecs.map(function (x) { return E.titleCase(x.name); }).join(', ') + '.' }));
    }
    nodes.push(
      scoreTable('Score by section', s.sections.map(function (x) {
        return { label: [E.titleCase(x.name)], correct: x.correct, total: x.total };
      }), 'Section'),
      scoreTable('Score by topic', s.topics.map(function (x) {
        return { label: [h('span', { class: 'cell-sub', text: E.titleCase(x.section) }), x.name], correct: x.correct, total: x.total };
      }), 'Topic')
    );

    nodes.push(h('h2', { text: 'What your answers show' }));
    if (!prof.misconceptions.length) {
      nodes.push(h('p', { text: 'None of your answers pointed to one of the misconceptions this test looks for.' }));
    } else {
      nodes.push(h('p', { text: '"Shown" means you chose two or more answers linked to this idea. "Possible" means you chose one. Shown ones come first.' }));
      prof.misconceptions.forEach(function (m) {
        var label = m.level === 'shown'
          ? 'Shown: you chose ' + plural(m.count, 'answer', 'answers') + ' linked to this'
          : 'Possible: you chose 1 answer linked to this';
        nodes.push(h('section', { class: 'card', 'aria-labelledby': 'm-' + m.id }, [
          h('h3', { id: 'm-' + m.id, text: m.name }),
          h('p', { class: 'level level-' + m.level, text: label }),
          h('p', { text: m.explanation }),
          h('details', {}, [
            h('summary', { text: m.questions.length === 1 ? 'See the question that showed this' : 'See the ' + m.questions.length + ' questions that showed this' }),
            h('ol', { class: 'detail-list' }, m.questions.map(function (qi) { return questionDetail(qi, state.answers[qi]); }))
          ])
        ]));
      });
    }

    if (prof.slips.length) {
      nodes.push(h('h2', { text: 'Other slips' }),
        h('p', { text: 'These answers are not linked to one of the misconceptions above, but they are still worth a careful look.' }),
        h('details', {}, [
          h('summary', { text: prof.slips.length === 1 ? 'See the question' : 'See the ' + prof.slips.length + ' questions' }),
          h('ol', { class: 'detail-list' }, prof.slips.map(function (qi) { return questionDetail(qi, state.answers[qi]); }))
        ]));
    }
    if (prof.unanswered.length) {
      nodes.push(h('h2', { text: 'Not answered' }),
        h('details', {}, [
          h('summary', { text: prof.unanswered.length === 1 ? 'See the question you did not answer' : 'See the ' + prof.unanswered.length + ' questions you did not answer' }),
          h('ol', { class: 'detail-list' }, prof.unanswered.map(function (qi) { return questionDetail(qi, undefined); }))
        ]));
    }

    var actions;
    if (viewingResultsFromSummary) {
      actions = [button('Back to your summary', function () { viewingResultsFromSummary = false; renderSummary(); })];
    } else if (state.groups.length) {
      nodes.push(h('h2', { text: 'Your second go' }),
        h('p', { text: 'Next, you will look again at each idea above, one at a time. For each one you will answer again every question you got wrong, with the options in a new order' +
          (data.followups.length ? ', and some new questions on the same idea.' : '.') +
          ' This time you will see feedback straight after each answer. If you get one wrong, it comes back until you get it right.' }),
        h('p', { text: 'You will answer ' + plural(state.groups.reduce(function (n, g) { return n + g.items.length; }, 0), 'question', 'questions') + ' in all. Your progress is saved, so you can stop and come back.' }));
      actions = [button(state.stage === 'results' ? 'Start your second go' : 'Carry on with your second go', function () {
        state.stage = 'round'; save(); renderRound();
      })];
    } else {
      actions = [button('See your summary', function () { state.stage = 'summary'; save(); renderSummary(); })];
    }
    nodes.push(h('div', { class: 'actions' }, actions));
    show(nodes, 'Your results');
  }

  /* ---------- stage 3: the second go ---------- */

  function currentGroup() { return state.groups[state.round.g]; }

  function nextGroup() {
    state.round.g++;
    state.round.i = 0;
    state.round.step = 'intro';
    state.round.queue = null;
    state.round.showing = null;
    pendingChoice = null;
    if (state.round.g >= state.groups.length) { state.stage = 'summary'; save(); return renderSummary(); }
    save();
    renderRound();
  }

  // Saved attempts from before retries existed have no done, tries or queue.
  function upgradeRound() {
    var r = state.round;
    if (r.done && r.tries) return;
    r.done = {}; r.tries = {}; r.showing = null;
    Object.keys(r.answers).forEach(function (k) {
      if (E.isCorrect(E.itemQuestion(data, k), r.answers[k])) r.done[k] = true;
      else r.tries[k] = [r.answers[k]];
    });
    r.queue = null;
  }

  // The items of this idea still to get right, in the order they will be asked.
  function ensureQueue(g) {
    if (!state.round.queue) {
      state.round.queue = g.items.filter(function (k) { return !state.round.done[k]; });
      save();
    }
    return state.round.queue;
  }

  function renderRound() {
    var g = currentGroup();
    if (!g) { state.stage = 'summary'; save(); return renderSummary(); }
    upgradeRound();
    if (state.round.step === 'question' && !state.round.showing && !ensureQueue(g).length) state.round.step = 'end';
    if (state.round.step === 'intro' && !g.items.length) state.round.step = 'end';
    if (state.round.step === 'intro') return renderRoundIntro(g);
    if (state.round.step === 'question') return renderRoundQuestion(g);
    return renderRoundEnd(g);
  }

  function roundPosition(g) {
    return 'Second go: ' + (g.kind === 'slips' ? 'other slips' : 'idea ' + (state.round.g + 1) + ' of ' +
      state.groups.filter(function (x) { return x.kind === 'misconception'; }).length);
  }

  function renderRoundIntro(g) {
    var fromTest = g.items.filter(function (k) { return k.charAt(0) === 'q'; }).length;
    var fresh = g.items.length - fromTest;
    var parts = [];
    if (fromTest) parts.push(plural(fromTest, 'question', 'questions') + ' from the test');
    if (fresh) parts.push(plural(fresh, 'new question', 'new questions'));
    var again = 'If you get one wrong, you will see why, and it will come back later with the options in a new order, until you get it right.';
    var nodes = [h('p', { class: 'meta', text: roundPosition(g) }), h('h1', { text: g.name })];
    if (g.kind === 'slips') {
      nodes.push(h('p', { text: 'These are the questions where your answer was not linked to one of the misconceptions. Read each option carefully, and the notes after you answer.' }));
    } else {
      nodes.push(h('p', { class: 'level level-' + g.level, text: g.level === 'shown' ? 'Shown in your answers' : 'Possible in your answers' }),
        h('p', { text: g.explanation }));
    }
    nodes.push(h('p', { text: 'You will answer ' + parts.join(' and ') + '.' }),
      h('p', { text: again }),
      h('div', { class: 'actions' }, [button('Start', function () {
        state.round.step = 'question'; state.round.i = 0; state.round.queue = null; save(); renderRound();
      })]));
    show(nodes, g.name);
  }

  function renderRoundQuestion(g) {
    var r = state.round;
    var showing = r.showing;
    var queue = ensureQueue(g);
    var key = showing ? showing.key : queue[0];
    var q = E.itemQuestion(data, key);
    if (!r.orders[key]) { r.orders[key] = E.shuffledOrder(); save(); }
    var chosen = showing ? showing.choice : pendingChoice;
    var isFollowup = key.charAt(0) === 'f';
    var tries = (r.tries[key] || []).length;
    var doneCount = g.items.filter(function (k) { return r.done[k]; }).length;
    var heading = showing && showing.correct
      ? 'Question ' + doneCount + ' of ' + g.items.length + ' done'
      : 'Question ' + (doneCount + 1) + ' of ' + g.items.length;

    var source = isFollowup
      ? 'New question on this idea'
      : 'From the test: question ' + q.n + ' (' + secName(E.sectionOf(data, +key.slice(1))) + ')';
    var attempt = showing && !showing.correct ? tries : tries + 1;
    if (attempt > 1) source += '. Attempt ' + attempt;

    var feedbackBox = h('div', { class: 'feedback', id: 'feedback' });
    var err = h('p', { class: 'error', role: 'alert' });

    var nodes = [
      h('p', { class: 'meta' }, [h('span', { class: 'meta-section', text: roundPosition(g) }), h('span', { class: 'meta-topic', text: g.name })]),
      h('h1', { class: 'q-heading', text: heading }),
      h('p', { class: 'paper-n', text: source }),
      h('fieldset', { class: 'question' }, [
        h('legend', { class: 'stem', text: q.stem }),
        optionList(q, r.orders[key], 'r' + key + '-' + tries, chosen, function (orig) { pendingChoice = orig; err.textContent = ''; }, !!showing, !!showing && !showing.correct)
      ]),
      err
    ];

    if (showing) {
      var fb = E.feedback(q, chosen);
      var fbKids;
      if (fb.correct) {
        fbKids = [h('h2', { id: 'fb-h', tabindex: '-1', text: 'Correct' }),
          h('p', { text: fb.chosen.text }),
          h('p', { text: fb.chosen.note })];
        if (tries) fbKids.push(h('p', { text: 'You got there on attempt ' + (tries + 1) + '.' }));
      } else {
        var last = queue.length === 1;
        fbKids = [h('h2', { id: 'fb-h', tabindex: '-1', text: 'Not yet' }),
          h('dl', { class: 'qd' }, [
            h('dt', { text: 'Your answer' }), h('dd', { text: fb.chosen.text }),
            h('dt', { text: 'What this shows' }), h('dd', { text: fb.chosen.note })
          ]),
          h('p', { text: last
            ? 'Think about why that answer is wrong, then have another go. The options will be in a new order.'
            : 'This question will come back after the others in this set, with the options in a new order. Think about why that answer is wrong before you try it again.' })];
      }
      feedbackBox.className = 'feedback ' + (fb.correct ? 'feedback-correct' : 'feedback-other');
      fbKids.forEach(function (k) { feedbackBox.appendChild(k); });
      nodes.push(feedbackBox, h('div', { class: 'actions' }, [button(fb.correct ? 'Next' : (queue.length === 1 ? 'Try again' : 'Next'), function () {
        queue.shift();
        if (!showing.correct) {
          queue.push(key);
          r.orders[key] = E.shuffledOrder();
        }
        r.showing = null; pendingChoice = null; save(); renderRound();
        var hd = document.querySelector('h1'); if (hd) { hd.setAttribute('tabindex', '-1'); hd.focus(); }
      })]));
    } else {
      nodes.push(h('div', { class: 'actions' }, [button('Check my answer', function () {
        if (typeof pendingChoice !== 'number') { err.textContent = 'Choose an answer first.'; return; }
        var right = E.isCorrect(q, pendingChoice);
        if (typeof r.answers[key] !== 'number') r.answers[key] = pendingChoice; // first answer is what is scored
        if (right) r.done[key] = true;
        else (r.tries[key] = r.tries[key] || []).push(pendingChoice);
        r.showing = { key: key, choice: pendingChoice, correct: right };
        pendingChoice = null;
        save();
        renderRoundQuestion(g);
        var fh = document.getElementById('fb-h');
        if (fh) { fh.focus(); fh.scrollIntoView({ block: 'start' }); }
      })]));
    }
    show(nodes, g.name + ': ' + heading);
  }

  function renderRoundEnd(g) {
    var st = E.groupStatus(data, g, state.round.answers, state.round.done);
    var last = state.round.g === state.groups.length - 1;
    var msg = st.cleared
      ? (st.total === 1 ? 'Cleared. You answered the question correctly first time.'
                        : 'Cleared. You answered all ' + st.total + ' questions correctly first time.')
      : st.retried
        ? 'Cleared after some retries. You got ' + st.correct + ' of ' + st.total + ' right first time, and the rest on another go. Your summary lists them under What to revise.'
        : 'Still to work on. Your summary will show what to revise.';
    var nodes = [
      h('p', { class: 'meta', text: roundPosition(g) }),
      h('h1', { text: g.name }),
      h('p', { class: 'status ' + (st.cleared || st.retried ? 'status-cleared' : 'status-todo'), text: msg }),
      h('div', { class: 'actions' }, [button(last ? 'See your summary' : 'Next', nextGroup)])
    ];
    show(nodes, g.name);
  }

  /* ---------- stage 4: summary ---------- */

  function renderSummary() {
    var sum = E.summarise(data, state.qIdxs, state.answers, state.groups, state.round ? state.round.answers : {}, state.round ? state.round.done : undefined);
    var f = sum.first;
    var nodes = [
      h('h1', { text: 'Your summary' }),
      h('p', { class: 'print-only', text: data.title }),
      h('h2', { text: 'Scores' }),
      h('p', { text: 'First go: ' + f.correct + ' out of ' + f.total + ' (' + E.pct(f.correct, f.total) + '%).' })
    ];
    if (sum.second.total) {
      nodes.push(h('p', { text: 'Second go: ' + sum.second.correct + ' out of ' + sum.second.total + ' right first time.' }));
    }

    nodes.push(h('h2', { text: 'Ideas' }));
    if (!sum.groups.length) {
      nodes.push(h('p', { text: 'None of your answers pointed to a misconception, so there was no second go.' }));
    } else {
      nodes.push(h('table', { class: 'scores' }, [
        h('caption', { text: 'Before and after your second go' }),
        h('thead', {}, [h('tr', {}, [
          h('th', { scope: 'col', text: 'Idea' }),
          h('th', { scope: 'col', text: 'First go' }),
          h('th', { scope: 'col', text: 'Now' })
        ])]),
        h('tbody', {}, sum.groups.map(function (g) {
          var before = g.kind === 'slips' ? plural(g.count, 'slip', 'slips')
            : (g.level === 'shown' ? 'Shown' : 'Possible');
          return h('tr', {}, [
            h('th', { scope: 'row', text: g.name }),
            h('td', { text: before }),
            h('td', {}, [h('span', { class: g.cleared || g.retried ? 'status-cleared' : 'status-todo',
              text: g.cleared ? 'Cleared (' + g.total + ' of ' + g.total + ' first time)'
                : g.retried ? 'Cleared after retries (' + g.correct + ' of ' + g.total + ' first time)'
                : 'Still to work on' })])
          ]);
        }))
      ]));
    }

    nodes.push(h('h2', { text: 'What to revise' }));
    if (!sum.revise.length) {
      nodes.push(h('p', { text: 'Every question in this attempt is now answered correctly. Nothing is left to revise from it.' }));
    } else {
      nodes.push(h('p', { text: 'These topics have questions you got wrong, in the test and again in your second go, or that you did not answer.' + (sum.revise.some(function (r) { return r.notAsked.length; }) ? ' Some were not asked again in your second go: look at them on your results page.' : '') }),
        h('ul', { class: 'revise' }, sum.revise.map(function (r) {
          var still = [], skipped = [], blank = [];
          r.questions.forEach(function (n) {
            if (typeof state.answers[n - 1] !== 'number') blank.push(n);
            else if (r.notAsked.indexOf(n) >= 0) skipped.push(n);
            else still.push(n);
          });
          var parts = [];
          function part(list, label) {
            if (list.length) parts.push((list.length === 1 ? 'question ' : 'questions ') + list.join(', ') + label);
          }
          part(still, '');
          part(skipped, ' (not asked again)');
          part(blank, ' (not answered)');
          return h('li', { text: E.titleCase(r.section) + ': ' + r.name + ' – ' + parts.join('; ') });
        })));
    }
    var todo = sum.groups.filter(function (g) { return !g.cleared && !g.retried && g.kind === 'misconception'; });
    if (todo.length) {
      nodes.push(h('p', { text: 'Ideas still to work on: ' + todo.map(function (g) { return g.name; }).join('; ') + '.' }));
    }

    var copyStatus = h('p', { role: 'status', class: 'copy-status' });
    nodes.push(
      h('div', { class: 'actions no-print' }, [
        button('Print', function () { window.print(); }),
        button('Copy summary', function () { copySummary(E.summaryText(data, sum), copyStatus); }, 'btn btn-secondary'),
        button('See your full results again', function () { viewingResultsFromSummary = true; renderResults(); }, 'btn btn-secondary'),
        button('Start again', startAgain, 'btn btn-secondary')
      ]),
      copyStatus
    );
    show(nodes, 'Your summary');
  }

  function copySummary(text, statusEl) {
    function done() { statusEl.textContent = 'Summary copied. You can now paste it into a message to your teacher.'; }
    function fallback() {
      var ta = h('textarea', { class: 'visually-hidden', readonly: true, 'aria-hidden': 'true' });
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      if (ok) done();
      else statusEl.textContent = 'Copying did not work in this browser. Use Print instead, or select the text on this page.';
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  /* ---------- loading ---------- */

  function fail(title, lines) {
    show([h('h1', { text: title })].concat(lines.map(function (l) { return h('p', { text: l }); })));
  }

  function chooseTest(tests) {
    data = null;
    show([h('h1', { text: 'Choose a test' }),
      h('ul', { class: 'jump-list' }, tests.map(function (t) {
        return h('li', {}, [h('a', { href: '?test=' + encodeURIComponent(t.id), text: t.title || t.id })]);
      }))]);
  }

  // Print every question panel open, then restore what was open before.
  var openedForPrint = [];
  window.addEventListener('beforeprint', function () {
    openedForPrint = Array.prototype.filter.call(document.querySelectorAll('details:not([open])'), function (d) {
      d.open = true; return true;
    });
  });
  window.addEventListener('afterprint', function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });

  function init() {
    initTextSize();
    initClear();
    fetch('data/tests.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (cat) {
        var tests = cat.tests || [];
        var wanted = new URLSearchParams(location.search).get('test');
        test = tests.filter(function (t) { return t.id === wanted; })[0] || (tests.length === 1 ? tests[0] : null);
        if (!test) return chooseTest(tests);
        return fetch(test.file, { cache: 'no-cache' })
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function (raw) {
            var errs = E.validateData(raw, test.expect);
            if (errs.length) {
              return fail('This test file has problems', ['The file ' + test.file + ' did not pass its checks:'].concat(errs.slice(0, 30)));
            }
            data = E.prepare(raw);
            document.getElementById('site-name').textContent = data.title;
            state = null;
            renderStart();
          });
      })
      .catch(function () {
        fail('The test could not be loaded', [
          'If you opened index.html straight from your computer, it needs to be opened through a local web server instead. The README explains how.',
          'Otherwise, check your connection and reload the page.'
        ]);
      });
  }

  init();
})();
