/*
 * Quiz engine: pure logic, no DOM.
 * Works in the browser (window.QuizEngine) and in any plain JS runtime (globalThis.QuizEngine).
 *
 * Answers are always stored as the ORIGINAL option index (0 = A, 1 = B, 2 = C, 3 = D),
 * never as the on-screen position. Shuffling only changes the order options are shown in.
 */
(function (root) {
  'use strict';

  var LETTERS = ['A', 'B', 'C', 'D'];

  /* ---------- helpers ---------- */

  function isNonEmptyString(x) {
    return typeof x === 'string' && x.trim().length > 0;
  }

  function isIndex(x) {
    return typeof x === 'number' && Math.floor(x) === x && x >= 0;
  }

  // A tag may in principle carry more than one misconception ID ("M1 M3").
  // The current data never does; this keeps the engine safe if a future file does.
  function tagIds(tag) {
    if (tag === 'correct' || tag === 'none' || typeof tag !== 'string') return [];
    return tag.split(/[\s,+]+/).filter(function (t) { return t.length > 0; });
  }

  function answerIndex(q) {
    return LETTERS.indexOf(q.answer);
  }

  function isCorrect(q, orig) {
    return typeof orig === 'number' && orig === answerIndex(q);
  }

  // Last entry whose start index is <= qi. `pos` is where the start index sits in each entry.
  function rangeIndex(list, pos, qi) {
    var found = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i][pos] <= qi) found = i;
    }
    return found;
  }

  /* ---------- validation ---------- */

  function checkQuestion(q, label, misIds, errors) {
    if (!q || typeof q !== 'object') { errors.push(label + ': not an object'); return; }
    if (!isNonEmptyString(q.stem)) errors.push(label + ': stem is missing');
    ['options', 'tags', 'notes'].forEach(function (f) {
      if (!Array.isArray(q[f]) || q[f].length !== 4) {
        errors.push(label + ': ' + f + ' must have exactly 4 entries');
      }
    });
    if (Array.isArray(q.options)) q.options.forEach(function (o, k) {
      if (!isNonEmptyString(o)) errors.push(label + ': option ' + LETTERS[k] + ' is empty');
    });
    if (Array.isArray(q.notes)) q.notes.forEach(function (o, k) {
      if (!isNonEmptyString(o)) errors.push(label + ': note ' + LETTERS[k] + ' is empty');
    });
    var a = answerIndex(q);
    if (a < 0) errors.push(label + ': answer must be A, B, C or D');
    if (Array.isArray(q.tags)) {
      var nCorrect = q.tags.filter(function (t) { return t === 'correct'; }).length;
      if (nCorrect !== 1) errors.push(label + ': must have exactly one "correct" tag (has ' + nCorrect + ')');
      if (a >= 0 && q.tags[a] !== 'correct') errors.push(label + ': the "correct" tag is not at the answer letter ' + q.answer);
      q.tags.forEach(function (t, k) {
        if (t === 'correct' || t === 'none') return;
        if (misIds.indexOf(t) < 0) errors.push(label + ': tag ' + LETTERS[k] + ' "' + t + '" is not "none" or a known misconception ID');
      });
    }
  }

  /**
   * Returns a list of problems (empty if the file is sound).
   * expect: optional { questions: 72, sections: 8, topics: 16, misconceptions: 16 }
   */
  function validateData(d, expect) {
    var errors = [];
    expect = expect || {};
    if (!d || typeof d !== 'object') return ['The data is not a JSON object'];
    if (!isNonEmptyString(d.title)) errors.push('title is missing');
    if (!Array.isArray(d.questions)) return errors.concat(['questions must be a list']);
    if (!Array.isArray(d.misconceptions)) return errors.concat(['misconceptions must be a list']);
    if (!Array.isArray(d.sections)) return errors.concat(['sections must be a list']);
    if (!Array.isArray(d.topics)) return errors.concat(['topics must be a list']);

    var nQ = d.questions.length;
    function expectCount(name, actual) {
      if (typeof expect[name] === 'number' && expect[name] !== actual) {
        errors.push('expected ' + expect[name] + ' ' + name + ', found ' + actual);
      }
    }
    expectCount('questions', nQ);
    expectCount('sections', d.sections.length);
    expectCount('topics', d.topics.length);
    expectCount('misconceptions', d.misconceptions.length);
    expectCount('followups', Array.isArray(d.followups) ? d.followups.length : 0);

    var misIds = [];
    d.misconceptions.forEach(function (m, i) {
      if (!m || !/^M\d+$/.test(m.id)) { errors.push('misconception ' + (i + 1) + ': bad id'); return; }
      if (misIds.indexOf(m.id) >= 0) errors.push('misconception ' + m.id + ' appears twice');
      misIds.push(m.id);
      if (!isNonEmptyString(m.name)) errors.push('misconception ' + m.id + ': name is missing');
      if (!isNonEmptyString(m.explanation)) errors.push('misconception ' + m.id + ': explanation is missing');
    });

    if (typeof d.key !== 'string' || d.key.length !== nQ) {
      errors.push('key must be a string of ' + nQ + ' letters');
    }

    d.questions.forEach(function (q, i) {
      var label = 'question ' + (i + 1);
      checkQuestion(q, label, misIds, errors);
      if (q && q.n !== i + 1) errors.push(label + ': n is ' + q.n + ', expected ' + (i + 1));
      if (q && typeof d.key === 'string' && d.key.charAt(i) !== q.answer) {
        errors.push(label + ': answer ' + q.answer + ' does not match key letter ' + d.key.charAt(i));
      }
    });

    function checkStarts(list, name, pos) {
      var prev = -1;
      list.forEach(function (s, i) {
        var label = name + ' ' + (i + 1);
        if (!Array.isArray(s) || s.length !== pos + 1) { errors.push(label + ': wrong shape'); return; }
        for (var k = 0; k < pos; k++) if (!isNonEmptyString(s[k])) errors.push(label + ': name is missing');
        var start = s[pos];
        if (!isIndex(start) || start >= nQ) errors.push(label + ': start index ' + start + ' is out of range');
        else if (start <= prev) errors.push(label + ': start index ' + start + ' is not after the previous one');
        if (i === 0 && start !== 0) errors.push(label + ': the first ' + name + ' must start at 0');
        prev = start;
      });
    }
    checkStarts(d.sections, 'section', 1);
    checkStarts(d.topics, 'topic', 2);

    // Each topic must sit inside the section it names.
    var sectionNames = d.sections.map(function (s) { return s[0]; });
    d.topics.forEach(function (t, i) {
      if (!Array.isArray(t)) return;
      var si = sectionNames.indexOf(t[0]);
      if (si < 0) { errors.push('topic ' + (i + 1) + ': section "' + t[0] + '" does not exist'); return; }
      if (isIndex(t[2]) && rangeIndex(d.sections, 1, t[2]) !== si) {
        errors.push('topic ' + (i + 1) + ': starts at question ' + (t[2] + 1) + ', which is not in section "' + t[0] + '"');
      }
    });

    if (d.followups !== undefined && d.followups !== null) {
      if (!Array.isArray(d.followups)) errors.push('followups must be a list if present');
      else d.followups.forEach(function (f, i) {
        var label = 'followup ' + (i + 1);
        checkQuestion(f, label, misIds, errors);
        if (!f || misIds.indexOf(f.misconception) < 0) {
          errors.push(label + ': misconception must be a known ID');
        }
        // id and n are optional, but if present they must run on in order.
        if (f && f.id !== undefined && f.id !== 'F' + (i + 1)) {
          errors.push(label + ': id is ' + f.id + ', expected F' + (i + 1));
        }
        if (f && f.n !== undefined && f.n !== nQ + i + 1) {
          errors.push(label + ': n is ' + f.n + ', expected ' + (nQ + i + 1));
        }
      });
    }
    return errors;
  }

  /* ---------- structure ---------- */

  function prepare(d) {
    var data = {
      title: d.title,
      intro: d.intro,
      key: d.key,
      sections: d.sections,
      topics: d.topics,
      questions: d.questions,
      misconceptions: d.misconceptions,
      followups: Array.isArray(d.followups) ? d.followups : []
    };
    data.misById = {};
    data.misOrder = {};
    data.misconceptions.forEach(function (m, i) {
      data.misById[m.id] = m;
      data.misOrder[m.id] = i;
    });
    return data;
  }

  function sectionOf(data, qi) { return rangeIndex(data.sections, 1, qi); }
  function topicOf(data, qi) { return rangeIndex(data.topics, 2, qi); }

  function questionsForSections(data, sectionIdxs) {
    var wanted = {};
    sectionIdxs.forEach(function (s) { wanted[s] = true; });
    var out = [];
    for (var qi = 0; qi < data.questions.length; qi++) {
      if (wanted[sectionOf(data, qi)]) out.push(qi);
    }
    return out;
  }

  function allQuestions(data) {
    return data.questions.map(function (_, i) { return i; });
  }

  /* ---------- shuffling and option display ---------- */

  function shuffledOrder(rng) {
    rng = rng || Math.random;
    var a = [0, 1, 2, 3];
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function makeOrders(keys, rng) {
    var orders = {};
    keys.forEach(function (k) { orders[k] = shuffledOrder(rng); });
    return orders;
  }

  // What to put on screen, in on-screen order. Everything is looked up by the original index.
  function displayOptions(q, order) {
    var ai = answerIndex(q);
    return order.map(function (orig, pos) {
      return {
        pos: pos,
        orig: orig,
        letter: LETTERS[orig],
        text: q.options[orig],
        note: q.notes[orig],
        tag: q.tags[orig],
        correct: orig === ai
      };
    });
  }

  function feedback(q, orig) {
    var ai = answerIndex(q);
    return {
      correct: orig === ai,
      chosen: { orig: orig, letter: LETTERS[orig], text: q.options[orig], note: q.notes[orig], tag: q.tags[orig] },
      answer: { orig: ai, letter: LETTERS[ai], text: q.options[ai], note: q.notes[ai] }
    };
  }

  /* ---------- items: original questions ("q12") and follow-ups ("f3") ---------- */

  function itemKey(kind, index) { return kind + index; }

  function itemQuestion(data, key) {
    var kind = key.charAt(0), idx = parseInt(key.slice(1), 10);
    return kind === 'f' ? data.followups[idx] : data.questions[idx];
  }

  /* ---------- scoring ---------- */

  function score(data, qIdxs, answers) {
    var res = { correct: 0, total: qIdxs.length, answered: 0, sections: [], topics: [] };
    var secMap = {}, topMap = {};
    qIdxs.forEach(function (qi) {
      var q = data.questions[qi];
      var a = answers[qi];
      var ok = isCorrect(q, a);
      if (typeof a === 'number') res.answered++;
      if (ok) res.correct++;
      var s = sectionOf(data, qi), t = topicOf(data, qi);
      if (!secMap[s]) {
        secMap[s] = { index: s, name: data.sections[s][0], correct: 0, total: 0 };
        res.sections.push(secMap[s]);
      }
      if (!topMap[t]) {
        topMap[t] = { index: t, section: data.topics[t][0], name: data.topics[t][1], correct: 0, total: 0 };
        res.topics.push(topMap[t]);
      }
      secMap[s].total++; topMap[t].total++;
      if (ok) { secMap[s].correct++; topMap[t].correct++; }
    });
    return res;
  }

  /* ---------- misconception profile ---------- */

  function profile(data, qIdxs, answers) {
    var counts = {}, questionsFor = {}, slips = [], unanswered = [];
    qIdxs.forEach(function (qi) {
      var q = data.questions[qi], a = answers[qi];
      if (typeof a !== 'number') { unanswered.push(qi); return; }
      if (isCorrect(q, a)) return;
      var ids = tagIds(q.tags[a]);
      if (ids.length === 0) { slips.push(qi); return; }
      ids.forEach(function (id) {
        if (!data.misById[id]) return;
        counts[id] = (counts[id] || 0) + 1;
        (questionsFor[id] = questionsFor[id] || []).push(qi);
      });
    });
    var list = Object.keys(counts).map(function (id) {
      var m = data.misById[id];
      return {
        id: id,
        name: m.name,
        explanation: m.explanation,
        count: counts[id],
        level: counts[id] >= 2 ? 'shown' : 'possible',
        questions: questionsFor[id]
      };
    });
    list.sort(function (x, y) {
      if (x.level !== y.level) return x.level === 'shown' ? -1 : 1;
      if (x.count !== y.count) return y.count - x.count;
      return data.misOrder[x.id] - data.misOrder[y.id];
    });
    return { misconceptions: list, slips: slips, unanswered: unanswered };
  }

  /* ---------- adaptive round ---------- */

  /**
   * One group per misconception (profile order), then one for "Other slips".
   * items:  what is actually asked in this group (a question already asked under
   *         an earlier group is not asked again).
   * assess: everything the group is judged on, including a question asked under
   *         an earlier group, so a shared question still counts for both.
   * notAsked: original questions left out by the cap (question indexes).
   *
   * opts (all optional; leave out or null for no cap):
   *   perIdea          most questions asked for one misconception
   *   followupsPerIdea most follow-ups among them (the rest are original questions)
   *   slips            most "Other slips" questions asked
   * With perIdea 2 and followupsPerIdea 1, each idea gets one question from the
   * test and one new one; with no follow-ups available, two from the test.
   */
  function isCap(n) { return typeof n === 'number' && n >= 0; }

  function buildRounds(data, prof, opts) {
    opts = opts || {};
    var used = {};
    var groups = [];

    // Prefer questions not already asked under an earlier group.
    function pickOriginals(qs, n) {
      var fresh = qs.filter(function (qi) { return !used[itemKey('q', qi)]; });
      var stale = qs.filter(function (qi) { return used[itemKey('q', qi)]; });
      var chosen = fresh.concat(stale).slice(0, n);
      return qs.filter(function (qi) { return chosen.indexOf(qi) >= 0; }); // keep paper order
    }

    prof.misconceptions.forEach(function (m) {
      var fus = [];
      data.followups.forEach(function (f, fi) { if (f.misconception === m.id) fus.push(fi); });
      var nF = fus.length, nO = m.questions.length;
      if (isCap(opts.followupsPerIdea)) nF = Math.min(nF, opts.followupsPerIdea);
      if (isCap(opts.perIdea)) {
        nF = Math.min(nF, opts.perIdea);
        nO = Math.min(nO, Math.max(opts.perIdea - nF, 0));
        if (nO === 0 && nF === 0 && opts.perIdea > 0) nO = Math.min(1, m.questions.length);
      }
      var origs = pickOriginals(m.questions, nO);
      var items = [], assess = [];
      origs.map(function (qi) { return itemKey('q', qi); })
        .concat(fus.slice(0, nF).map(function (fi) { return itemKey('f', fi); }))
        .forEach(function (k) {
          assess.push(k);
          if (!used[k]) { used[k] = true; items.push(k); }
        });
      groups.push({ kind: 'misconception', id: m.id, name: m.name, explanation: m.explanation,
                    level: m.level, count: m.count, items: items, assess: assess,
                    notAsked: m.questions.filter(function (qi) { return origs.indexOf(qi) < 0; }) });
    });
    if (prof.slips.length) {
      var n = isCap(opts.slips) ? opts.slips : prof.slips.length;
      var origs = pickOriginals(prof.slips, n);
      var items = [];
      origs.forEach(function (qi) {
        var k = itemKey('q', qi);
        if (!used[k]) { used[k] = true; items.push(k); }
      });
      groups.push({ kind: 'slips', id: 'slips', name: 'Other slips', explanation: '',
                    level: null, count: prof.slips.length, items: items,
                    assess: origs.map(function (qi) { return itemKey('q', qi); }),
                    notAsked: prof.slips.filter(function (qi) { return origs.indexOf(qi) < 0; }) });
    }
    return groups;
  }

  /**
   * roundAnswers: the FIRST answer given to each item in the second go.
   * done (optional): items finally answered correctly, after any retries.
   * Without done, an item counts as finished once it has a first answer.
   *   firstTime  items right first time
   *   finished   every item answered (and, with done, finally right)
   *   cleared    finished, all right first time
   *   retried    finished, but some needed another go
   */
  function groupStatus(data, group, roundAnswers, done) {
    var correct = 0, answered = 0, finishedItems = 0;
    group.assess.forEach(function (k) {
      var a = roundAnswers[k];
      if (typeof a === 'number') answered++;
      if (isCorrect(itemQuestion(data, k), a)) correct++;
      if (done ? done[k] : typeof a === 'number') finishedItems++;
    });
    var total = group.assess.length;
    var finished = finishedItems === total;
    return {
      correct: correct,
      answered: answered,
      total: total,
      finished: finished,
      cleared: total > 0 && finished && correct === total,
      retried: total > 0 && !!done && finished && correct < total
    };
  }

  /* ---------- final summary ---------- */

  function summarise(data, qIdxs, answers, groups, roundAnswers, done) {
    var first = score(data, qIdxs, answers);
    var rows = groups.map(function (g) {
      var st = groupStatus(data, g, roundAnswers, done);
      return { kind: g.kind, id: g.id, name: g.name, level: g.level, count: g.count,
               correct: st.correct, total: st.total, cleared: st.cleared, retried: st.retried };
    });
    var secondCorrect = 0, secondTotal = 0;
    Object.keys(roundAnswers).forEach(function (k) {
      secondTotal++;
      if (isCorrect(itemQuestion(data, k), roundAnswers[k])) secondCorrect++;
    });

    // Topics of original questions still not correct after the second go.
    // Unanswered first-time questions were never asked again, so they count too.
    var byTopic = {}, revise = [];
    qIdxs.forEach(function (qi) {
      var q = data.questions[qi];
      if (isCorrect(q, answers[qi])) return;
      var k = itemKey('q', qi);
      if (isCorrect(q, roundAnswers[k])) return;
      var t = topicOf(data, qi);
      if (!byTopic[t]) {
        byTopic[t] = { index: t, section: data.topics[t][0], name: data.topics[t][1], questions: [], notAsked: [] };
        revise.push(byTopic[t]);
      }
      byTopic[t].questions.push(q.n);
      // Answered first time, but left out of the second go by the cap.
      if (typeof answers[qi] === 'number' && typeof roundAnswers[k] !== 'number') byTopic[t].notAsked.push(q.n);
    });
    revise.sort(function (a, b) { return a.index - b.index; });

    return {
      first: first,
      second: { correct: secondCorrect, total: secondTotal },
      groups: rows,
      revise: revise
    };
  }

  function titleCase(s) {
    // For display only: section names are stored in capitals.
    if (s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s\-\/(])([a-z])/g, function (_, p, c) { return p + c.toUpperCase(); });
  }

  function pct(c, t) { return t ? Math.round((100 * c) / t) : 0; }

  function summaryText(data, s) {
    function status(g) {
      if (g.cleared) return 'cleared';
      if (g.retried) return 'cleared after retries (' + g.correct + ' of ' + g.total + ' right first time)';
      return 'still to work on';
    }
    var lines = [];
    lines.push(data.title);
    lines.push('');
    lines.push('First go: ' + s.first.correct + ' out of ' + s.first.total + ' (' + pct(s.first.correct, s.first.total) + '%)');
    s.first.sections.forEach(function (sec) {
      lines.push('  ' + titleCase(sec.name) + ': ' + sec.correct + ' out of ' + sec.total);
    });
    if (s.second.total) {
      lines.push('Second go: ' + s.second.correct + ' out of ' + s.second.total + ' right first time');
    }
    var mis = s.groups.filter(function (g) { return g.kind === 'misconception'; });
    lines.push('');
    if (mis.length) {
      lines.push('Misconceptions:');
      mis.forEach(function (g) {
        lines.push('  ' + g.name + ' - ' + (g.level === 'shown' ? 'shown' : 'possible') +
                   ', now ' + status(g));
      });
    } else {
      lines.push('Misconceptions: none found');
    }
    var slips = s.groups.filter(function (g) { return g.kind === 'slips'; })[0];
    if (slips) {
      lines.push('Other slips: ' + slips.count + ', now ' + status(slips));
    }
    return lines.join('\n');
  }

  root.QuizEngine = {
    LETTERS: LETTERS,
    validateData: validateData,
    prepare: prepare,
    sectionOf: sectionOf,
    topicOf: topicOf,
    questionsForSections: questionsForSections,
    allQuestions: allQuestions,
    shuffledOrder: shuffledOrder,
    makeOrders: makeOrders,
    displayOptions: displayOptions,
    feedback: feedback,
    isCorrect: isCorrect,
    tagIds: tagIds,
    itemKey: itemKey,
    itemQuestion: itemQuestion,
    score: score,
    profile: profile,
    buildRounds: buildRounds,
    groupStatus: groupStatus,
    summarise: summarise,
    summaryText: summaryText,
    titleCase: titleCase,
    pct: pct
  };
})(typeof window !== 'undefined' ? window : globalThis);
