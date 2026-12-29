---
name: compare-libraries
description: Compare xmlez with other npm libraries that turn an XML Schema into TypeScript that reads and writes XML, by measuring what they read, keep and notice, their types, speed and size with the newest versions, and report where xmlez falls short. Use when the user asks to compare xmlez with other or competing libraries, to benchmark it against them, whether a library does something better, or to check the comparison in the documentation.
---

# Compare xmlez with other libraries

Find the libraries that do the same job, measure them and xmlez with the same schemas and documents, and report what we can learn from them.

This skill only measures and reports. Do not change code or documentation, commit, or open issues, here or in the repositories of others, until the user says yes to it. The one file that it updates is `previous.json`, in step 5.

## 1. Find

```bash
node .agents/skills/compare-libraries/scripts/find.mjs
```

This searches npm and marks each package as `compared`, `left out` or `unlisted`. `libraries.json` has the reasons.

- Look at each `unlisted` one that could turn an XSD into typed reading or writing: its README, its last release and its downloads. Leave out what only validates, only writes types, or is for one format.
- Look again at a library that is left out for a fault, such as xsd-tools, when it has a new version.
- To compare a new one, add it to `libraries.json` and to `scripts/tools.mjs`, in the way that its README says, with its options for strictness and exact numbers where it has them. Otherwise add it to `leftOut` with the reason.

## 2. Measure

Give it an empty directory outside the repository, such as one in the scratchpad. It takes about a minute, and nothing else heavy should run at the same time:

```bash
node .agents/skills/compare-libraries/scripts/compare.mjs <empty directory>
```

It installs the newest version of each library without running install scripts, and our published packages. Add `--local` to measure the working tree in place of them, which builds it first. Say in the report which of the two it was.

| Result      | Meaning                                                                                |
| ----------- | -------------------------------------------------------------------------------------- |
| **read**    | Every value of the valid documents is somewhere in the object                          |
| **kept**    | Reading and writing gives the same document: names, namespaces, order, text and values |
| **copied**  | The same for a `structuredClone` of the object, of the cases that are kept             |
| **noticed** | Documents that are not valid give an error or a report                                 |
| **types**   | The generated TypeScript compiles with `strict`                                        |
| **size**    | One GPX schema bundled for a browser                                                   |
| **speed**   | A GPX track of 10,000 points, in Node.js                                               |

A `-` for **kept** means that the library cannot write. A `-` for **copied** next to a number for **kept** means that nothing was judged, since the objects are instances of classes, which `structuredClone` turns into plain objects. Show **copied** next to **kept**: a full score can belong to a library that keeps few cases.

`scripts/cases.mjs` has the schemas and documents, and `scripts/judge.mjs` decides. The numbers are in `results/summary.json` of the directory, and the generated code in `generated/`.

## 3. Check

Do not report a surprising result before you have looked at it by hand, with the generated code and one small document:

- **`FAILED`, `not generated`, or everything wrong for one library** is most likely a mistake in our script. Read its README again.
- **A loss** can be a limit that the library documents, or one that it warns about when it generates (`WARNED`). Say so: a loss that nobody is told about is worse.
- **A good result of xmlez** gets the same suspicion as a good result of another library. The cases are ours, so they can favour us. Add a case for something that another library does and we do not.
- **Speed** changes from run to run. Do not make a point of less than 15%. When the list of changes has a speed of a library whose version did not change, that is noise: measure it again with `node run.mjs <library> speed` in the directory, with `XMLEZ_FIXTURES` set as `compare.mjs` does.

Known limits, to say in the report where they matter:

- xmlez uses the `DOMParser` of the browser, so the size of xmlez has no XML parser in it. The others bring their own. In Node.js, `xmlez` is measured with fast-xml-parser, and `xmlez-sax` with sax, which we recommend there.
- "read" does not judge how pleasant the objects are, or whether a value is at the right place. Look at the generated types for that.
- xsd-to-zod also has a validator with libxml2 (`xsd-to-zod/validate`), which is not measured.
- Large schemas, imports between files and browsers are not measured.

## 4. Compare

- What do the others read, keep or notice that xmlez does not? Is it worth having, and what would it cost in generated code, which has to stay fast?
- What changed since the last time? The output ends with it.
- Does the result contradict `docs/guide/comparison.md`, a README, or something that we say about others?
- Is there already an issue for it? A new one follows the workflow in `AGENTS.md`.

## 5. Report

Keep it short, with the result first:

1. One or two sentences: where xmlez stands, and the most important thing that it lacks.
2. A table with a row for each library: version, read, kept, copied, noticed, types, speed and size.
3. Where others are better than xmlez, before where xmlez is better. Judge us as strictly as the others.
4. What changed since the last time, and which libraries are new.
5. What was not measured, and results that you did not check.
6. What you recommend, and one question at the end that names exactly what you would do after a yes.

After a run with the published packages where nothing `FAILED`, copy `results/summary.json` to `previous.json` in this skill, and say so. It is committed only when the user says yes.
