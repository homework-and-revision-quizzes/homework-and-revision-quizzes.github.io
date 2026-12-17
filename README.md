# Adaptive revision self-tests

One engine, many tests. Live at https://homework-and-revision-quizzes.github.io/

- Year 13 Ethics: https://homework-and-revision-quizzes.github.io/?test=y13-ethics
- Year 12 Ethics: https://homework-and-revision-quizzes.github.io/?test=y12-ethics
- Year 10 Sociology: https://homework-and-revision-quizzes.github.io/?test=y10-sociology

A static revision self-test. Students answer the questions with no feedback. They then see their score and which misconceptions their answers point to, and get a second go at exactly those ideas, with feedback after each answer.

Plain HTML, CSS and JavaScript. There's no framework, no build step, no backend and no outside requests. Answers are kept only in the browser's `localStorage`.

## Files

```
index.html          the site
css/style.css       screen styles (dyslexia-friendly defaults)
css/print.css       print stylesheet
js/engine.js        scoring, misconception profile and second-go logic (no interface code)
js/app.js           the interface
data/tests.json     the list of tests the site offers
data/y13-ethics.json  the Year 13 data, unchanged from "quiz data v5 with follow-ups"
tests/              the data check and engine tests
.nojekyll           tells GitHub Pages to serve the files as they are
```

## Run it on your computer

The site loads its data with `fetch`, so it has to be opened through a local web server. Double-clicking `index.html` won't work. Python is already installed on a Mac:

```bash
cd path/to/this/folder
```

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 in a browser. Press Ctrl+C in the terminal to stop the server.

## Run the checks

On a Mac, run this from the folder. It uses the JavaScript engine built into macOS, so you don't need to install anything:

```bash
sh tests/run.sh
```

It checks every data file listed in `data/tests.json`, then runs the engine tests. If Node.js is installed, `node tests/cli.js` does the same. On any computer you can also start the local server and open http://localhost:8000/tests/ to run the same checks in a browser.

## Put it on GitHub Pages

1. Create a new repository on GitHub. It must be public for free GitHub Pages. Upload every file and folder here, including `.nojekyll`. You can drag them into the "Add file > Upload files" page, or use git.
2. In the repository, go to **Settings > Pages**.
3. Under "Build and deployment", set **Source** to "Deploy from a branch". Choose the `main` branch and the `/ (root)` folder, then save.
4. After a minute or two, the page shows the address, such as `https://your-username.github.io/repository-name/`. Give that link to students.

Anyone with the link can read the data file, including the answers. That's fine for a self-test.

## Add another test (for example Year 12 Ethics or Year 10 Sociology)

1. Put the new data file in `data/`, for example `data/y12-ethics.json`. It must use the same format as the Year 13 file:
   - `title`
   - `key`
   - `sections` (`[name, first question index]`)
   - `topics` (`[section name, topic name, first question index]`)
   - `questions` (`n`, `stem`, four `options`, `answer`, four `tags`, four `notes`)
   - `misconceptions` (`id`, `name`, `explanation`)
   - optionally `followups`, which can be left out or left empty

   Indexes count from 0.
2. Add it to `data/tests.json`:

   ```json
   {
     "tests": [
       { "id": "y13-ethics", "file": "data/y13-ethics.json",
         "expect": { "questions": 72, "sections": 8, "topics": 16, "misconceptions": 19, "followups": 38 } },
       { "id": "y12-ethics", "file": "data/y12-ethics.json", "title": "Year 12 Ethics",
         "expect": { "questions": 50 } }
     ]
   }
   ```

   `expect` is optional. Any count you give is checked, and a mismatch is reported.

   `secondGo` is optional too. It controls how long the second go is. By default, every question the student got wrong comes back, plus up to two follow-ups per idea. A question answered wrong in the second go comes back later in the same set, with the options in a new order, until it is answered correctly. The first answer is the one that counts: an idea is "cleared" if everything was right first time, and "cleared after retries" otherwise. To cap the length, add for example `"secondGo": { "perIdea": 3, "followupsPerIdea": 1, "slips": 5 }`. `null` means no cap. Questions that a cap leaves out still appear on the results page, and in "What to revise", marked "not asked again".
3. Run `sh tests/run.sh` to check the new file.
4. Give each test its own link: `…/index.html?test=y12-ethics`. With more than one test listed, the plain address shows a list to choose from, using each entry's `title`. Each test saves its progress separately.

The site checks a data file when it loads. If the file has a problem, the site shows the problems instead of the test, so a broken file never reaches students as a broken test.

Optional extras the engine understands:
- an `intro` string in the data file, shown on the start screen.
- tags can be `"correct"`, `"none"`, or a misconception ID.

If you change a data file after students have started, anyone whose saved answers no longer match the file (a different `key` or a different number of questions or follow-ups) simply starts afresh.
