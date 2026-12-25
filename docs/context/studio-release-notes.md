# Studio release notes

Studio 0.3.0 was the last desktop release.

## Unreleased

- When a rule requires a question group and another rule hides a question the learner answered wrong, Next no longer waits for the hidden question. Before, if that question still had tries left, learners couldn't leave the page. The answer still counts in the group's result, as before. Export the course again and replace the copy in your LMS. A learner who was stuck can then go on, if the LMS keeps their progress.
- When a rule or a `visible` condition shows a heading, a block or smaller heading in its section stays hidden if it has its own `hide`, a `visible` condition that is false, or a rule that hides it. Before, it appeared with the heading. If you put `hide` on both a heading and a block under it, and want both to appear together, remove `hide` from the block or add its name to the rule that shows the heading. Export the course again to get this change.
- In a course with a pass mark, export and `praxity inspect` now also warn about a rule that hides a needed question when another rule shows the heading above it, because showing the heading no longer brings the question back.
- A rule that requires or jumps to one item of an accordion, tabs, sequence, cards, comparison, columns or categorize block, or to a card's back face, now stops HTML and SCORM export. So does a rule that requires a `float`, which also stops the local preview. Before, Studio ignored such a rule: Next didn't wait, or it opened the following page. The error gives the line and tells you to name a block inside the item, or an activity in the float.
- A course stops exporting, to HTML, SCORM or PDF, if it uses `hide` or `visible` on a `float`, or a rule that shows, hides or jumps to one. It exports again when you change that setting or rule. Before, Studio ignored it, so learners saw an image and text that you meant to hide. Hide the image and each block inside the float instead, with loose text and headings in a `text` block. Or put the float alone under a heading and hide that heading. If the float is in a note, quote or text block, hide that whole block or move the float out of it. The error gives the line and what to do.
- The PDF export now leaves out everything under a heading that has `hide`, up to the next heading of the same or a higher level, as HTML and SCORM courses do. It also leaves out a card's back face or a categorize category that has `hide`. Before, it printed them. If the export now stops because a link goes to hidden content, change the link or remove `hide`. Hiding a question group still leaves out only its title: its questions print.
- Studio now stops the export and the local preview when a rule requires a name that more than one block on the page has, and learners can't complete the first of them, such as a note above a checklist. Both also stop when a rule with `disableCompletion` reads such a name and the first block doesn't have the field that the rule reads. Before, there was no error, and Next could stay blocked for good. The error gives the lines. Give each block its own name.
- In Guided slides, a required question or self-check that is hidden no longer blocks Next. Before, learners couldn't get past the slide, so they couldn't finish the course. Export the course again and replace the copy in your LMS. A learner who was stuck can then go on from where they were, if the LMS keeps their progress when you replace a course. If the question is in a group, they submit the group again first.
- In Guided slides, a hidden heading at the end of a slide no longer hides content on the next slide. This happened when the next slide used `hideTitle`, or started with a group whose title replaced the slide's. If that content held a required question, learners couldn't get past the slide. This removes a known limit of 0.5.0. Export the course again to get this change.
- When learners print a page or save it as a PDF from the browser, the answers they chose in questions and checklists now print clearly, with their tick or dot. Before, a ticked box or chosen circle in a question printed empty unless the learner turned on background graphics, and a checklist's tick was very faint. In a high-contrast mode such as Windows contrast themes, a chosen circle in a table or a retrieval sheet now shows its dot right away. Before, it looked empty, and in a table the dot appeared only after Submit. Export the course again to get this change.
- In SCORM reports, teachers now see the exact words of a choice answer when Studio's simplified form would mislead them. Before, "-10 °C" was reported as `10-c`, "5 > 3" and "5 < 3" as `5-3` and `5-3-2`, and options in non-Latin alphabets as `choice` and `choice-2`. Other choice answers are reported as before. In SCORM 1.2, very long options are shortened, and a multiple-answer question with too many options keeps the simplified form. Long labels that look the same once shortened now show their position, such as `(2)`, in every type of question, when there is room for the whole answer. Export the course again to get this change. Answers already in the LMS, scores and saved progress don't change, so a report can show the old code for one learner and the new words for another. An LMS that charts only questions of type "choice" may leave these questions out in SCORM 2004.

## 0.5.0

This is the first public release since Studio 0.3.0. Version 0.4.0 was never released. If you used Studio 0.3.0, read both sections, 0.5.0 and 0.4.0: everything in the 0.4.0 section is part of 0.5.0 too, except two limits that it names.

Studio is now a command-line tool, `praxity`. The desktop app and its text editor are gone. You read and review the course in your browser with `praxity studio <course>`, and change the text in the lesson files or with `praxity edit`. [The command reference](https://github.com/Praxity/studio/blob/v0.5.0/docs/prax-format/cli.md) covers both, and `praxity export`, which makes the HTML, SCORM and PDF files.

### Install

This version was tested on Macs with Intel and Apple silicon processors, and on Linux. It wasn't tested on Windows.

1. Install [Node.js](https://nodejs.org/en/download) 24.22.1 or a later version 24, or version 26. `node --version` shows the version you have.
2. Run `npm install -g https://github.com/Praxity/studio/releases/download/v0.5.0/praxity-studio-0.5.0.tgz`. If npm reports a permission error, don't use `sudo`. Set npm's global folder to one in your home directory, add its `bin` folder to your PATH and try again. [npm's guide to permission errors](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally/) has the commands.
3. Run `praxity --version`. It prints 0.5.0 and an identifier for the exact build. Include both when you report a problem.
4. To export PDFs, also install [Typst 0.15.1](https://github.com/typst/typst/releases/tag/v0.15.1).

### Before you upgrade

If you used Studio 0.3.0:

- **Courses made with Studio 0.3.0 don't open in this version, and Studio can't convert them.** This version uses a newer lesson format. Studio names each lesson it can't read and changes nothing. To edit or export one of those courses, use 0.3.0, and keep it installed for as long as you need it. You can still [download Studio 0.3.0 for Mac](https://github.com/Praxity/desktop/releases/tag/v0.3.0).
- **SCORM 2004 courses you published with 0.3.0 need two settings in Moodle to protect grades.** If the course has a pass mark, a learner who passed can lower their grade by reopening it and answering again. In the activity's settings in Moodle, set "Force new attempt" to "When previous attempt completed, passed or failed", and "Attempts grading" to "Highest attempt". If the activity limits the number of attempts, also set "Number of attempts" to "Unlimited attempts", because a learner can still lower the grade on the last attempt that Moodle allows. These settings don't protect learners who had already reopened the course after passing, and they don't bring back a grade that has already dropped. SCORM 1.2 courses don't have this problem.
- **Learners' old answers don't carry over if you make one of those courses again in this version.** When the new copy replaces the old one in the same LMS activity, learners who haven't finished must answer again. That includes learners who have passed but not opened every page: in Moodle, their pass is gone until they answer the questions again and reach the pass mark. Learners who had finished and passed keep their result. If they had already reopened the old copy after passing, new answers can still lower it. If "Force new attempt" is set to "Always", learners start again on every visit, but the earlier attempt keeps its pass and score. It is safer to wait until everyone has finished, or to put the new copy in a separate activity.
- **The Export panel is gone.** To set a pass mark, add a `praxity.json` file to the course folder. [Export settings](https://github.com/Praxity/studio/blob/v0.5.0/docs/prax-format/cli.md#export-settings) shows what to write in it.
- **This version can't generate narration.** You can add your own recordings. The steps are at the end of the 0.4.0 section, under "Other changes".

If you built Studio from its source code after 0.3.0, your courses are already in the current format:

- **Export each course again to get these changes.** A published course keeps the old player until you replace the copy in your LMS.
- **Learners keep their progress when you replace one of these courses.** Replace it in the same LMS activity. If your LMS keeps learners' progress when you do that, as Moodle does, learners carry on where they were in the new copy. If "Force new attempt" is set to "Always" in Moodle, they start a new attempt on every visit, with the old copy or the new one.
- **Check your pass mark if the course has a `praxity.json` file.** This file in the course folder holds export settings. Before 0.4.0, Studio ignored the whole file if it left out `version`, `format` or `completionThreshold`. Now its settings apply, so the course may start to report passed or failed.
- **Look for unsaved drafts.** If you edited text in the browser, `praxity recovery list <course>` lists drafts it kept, and `praxity recovery export-drafts <course> <new-folder>` copies each one to a text file. Copy the text you want into the lesson yourself.

Whichever version you used, don't go back to an older SCORM 1.2 copy after learners have used the new one. A copy exported before 0.4.0 may not be able to use progress that the new one saved. Learners may see no progress there, and what they do may not be saved. Their progress opens again when you restore the 0.5.0 copy.

### Known limits

- In a SCORM 2004 course, a question left for a later visit may never be recorded, because a finished course reopens for viewing only. Without a pass mark, a course can finish as soon as the learner opens the last page. With one, it can finish once the learner has passed and opened every page. Put the questions you need answered before the last page. In Moodle, a finished course without a pass mark opens without the learner's answers, but its record stays.
- Hiding a question group hides only its title. Its questions stay visible. Hiding a heading above the group hides the questions, but not the button that checks or submits the whole group. If you want to hide questions, don't group them. Put a heading above them and hide that heading, which hides everything up to the next heading of the same or a higher level.
- Guided slides, which `moduleDeck: true` in `course.yaml` turns on, can't use variables, rules or conditions.
- In Guided slides, a hidden heading at the end of a slide can also hide the next slide's content if that slide uses `hideTitle`. Show the next slide's title, or remove the hidden section.
- PDF export prints the section under a heading that has `hide`. Only the heading itself is left out. Hidden questions print too. Remove the section from the lesson before you export a PDF.

### Fixes for learners

"Before" in this section means 0.4.0. Apart from the lowered grades, we didn't check which of these faults 0.3.0 has. In these notes, a rule is a condition you write in a lesson, such as one that hides a block or requires it. "Force new attempt" is a Moodle setting. We call it off when it is set to "No", and on with either of its other values. With "When previous attempt completed, passed or failed", a new attempt starts only if "Number of attempts" allows another one.

- A lesson whose first page is hidden with `{hide=true}` now works like any other. Before, it lost the label above its title (`kicker`), its duration (`time`), its variables and, in Guided slides, its slide settings, and the course outline didn't group its pages under the lesson.
- A SCORM 2004 course with a pass mark keeps the learner's result when they reopen it after passing and opening every page. It opens with their own answers, for viewing only, and a note says that new answers aren't recorded. A learner who passed but hasn't opened every page can carry on and finish, unless "Force new attempt" is set to "Always" in Moodle, which starts a new attempt on every visit. In 0.3.0 and 0.4.0, Moodle opened the course empty, and new answers replaced the score and the pass. For grades earned in a 0.5.0 copy, you no longer need "Force new attempt" in Moodle. Without it, a learner who has finished can still select "Start a new attempt" before choosing "Enter". Keep it if you want Moodle to start a new attempt every time a learner who has finished comes back. In both cases, set "Attempts grading" to "Highest attempt", or a worse new attempt can lower the grade. We tested this in Moodle 5.3, not in other LMSs. What we say about learners who haven't finished when "Force new attempt" is on comes from Moodle's code, not from a test.
- This also protects most learners who had passed and opened every page in a copy exported with 0.3.0, 0.4.0 or a version between them, once you replace that copy in your LMS. If "Force new attempt" is on in Moodle, they start a new attempt. If it's off, the course still opens empty the first time they reopen it, but the same note appears and nothing they answer on that visit is recorded. From the second time, they see their first answers. If you made a Studio 0.3.0 course again for this version, their record also stays the same. With "Force new attempt" off, the course opens empty and for viewing only every time.
- The exception is a learner who had already reopened the old copy after passing. The new copy can't bring back their first answers. In a Studio 0.3.0 course you made again, no old answers show at all. Moodle shows their attempt as incomplete, or sometimes as completed if they answered the questions again. If they answered again in the old copy, Moodle already holds that newer result, and the new copy continues from it. If they gave no new answers there, the new copy keeps their pass and score when they open it. But if they then answer scored questions again, the new answers count: the score can drop, and the pass is gone until they have answered every question that counts toward the pass mark and reached it. Moodle may show that new pass only after they open the course once more. If "Force new attempt" is set to "Always", they start a new attempt instead, and the old one stays as it is. If it is set to "When previous attempt completed, passed or failed", that happens only when Moodle shows the old attempt as completed.
- When someone opens a SCORM 2004 course with a pass mark through the Preview button in Moodle, their answers aren't recorded. Before, a preview could change that person's own recorded attempt.
- When you hide an accordion, tabs, sequence, comparison or columns block that has a title, only the block and its title are hidden. Before, everything up to the next heading of the same or a higher level was hidden too. In a course with a pass mark, that could hide a question the pass mark needs, so the learner never passed or failed.
- A rule can now require an accordion, tabs, sequence, comparison or columns block that has a title. Before, such a rule blocked Next for good, even after the learner had done the activities in the block.
- When a hidden section has a second hidden heading inside it, all of the section stays hidden. Before, a later part of it could show.
- An ordering question no longer starts with its steps already in the right order. Before, it sometimes did, and the learner had to move a step away and back to get the Submit button.
- After learners submit an ordering question, they can't move its steps until they choose Try again. Before, moving a step could make the result disappear from the page when they reopened it.
- When a recording fails to load, the learner can press Play to try again. It continues from where it stopped. Before, they had to reload the page.
- When a question follows the last recording on a page or slide, Play repeats that recording. Before, Play could do nothing.

### Changes for authors

- A self-check or a write-distractors activity on a hidden page no longer stops the export.
- The warning about SCORM 1.2 storage no longer counts questions on hidden pages.
- If you add a pass mark to a SCORM 2004 course and replace the copy in Moodle, learners who had already finished it get their first visit to the new copy for viewing only. Scored answers count from their second visit. Until then their record stays as it was. If "Force new attempt" is on, they start a new attempt instead, and their answers count at once.
- Studio checks rules only on the pages that learners see. A rule on a hidden page, or in a lesson that `course.yaml` doesn't list, no longer stops the export because it names the wrong block. A syntax error there still does. [Errors and exit codes](https://github.com/Praxity/studio/blob/v0.5.0/docs/prax-format/cli.md#errors-and-exit-codes) says what `praxity inspect` reports about an unlisted lesson.
- When a Guided slides course has variables, rules or conditions, which it can't use, the error names each variable and page, in English or French. It tells you to remove them, or to remove `moduleDeck` from `course.yaml` and publish the course as pages. `praxity inspect` also gives the file and line.
- The export and `praxity inspect` warn you about a variable that no published lesson declares under `variables:`. The course doesn't keep the value of such a variable when the learner leaves the page. If the variable can block Next for good, the export stops; see the list below.
- You can now keep the title of an accordion, tabs, sequence, comparison or columns block that has `hide`, `visible` or `name`. The PDF export now accepts a block that has a title and a `name`.

The 0.4.0 section lists what stops an export. In 0.5.0, an export also stops if the course has:

- in Guided slides, a variable declared in a lesson whose first page is hidden. Guided slides can't use variables, and Studio missed these. Remove the variable, or remove `moduleDeck` from `course.yaml` to publish the course as pages
- a rule that can block Next for good, if Studio accepted it only because a hidden page or an unlisted lesson has a block with the same name. Name a block on a page that learners see
- a rule that requires a `free-response` question with `download`, or a condition that reads one. The question has download buttons instead of Submit, so learners can't complete it. Remove `download`, or use another question. A `private` question that isn't scored still works. So does a question in a question group, unless the group is inside another block
- a rule that keeps Next blocked until a variable changes, when no published lesson declares the variable and no rule on that page sets it. Declare the variable, and add a rule that sets it
- a question that the pass mark or a required knowledge check needs, in the later part of a hidden section that used to show by mistake. Learners no longer see the question, so move it out of the hidden section
- for the HTML and SCORM exports, `hide`, `visible` or a rule that hides or shows one item of an accordion, tabs, sequence, cards, comparison, columns or categorize block, or the back of a card. These never worked, so learners saw the item. Hide a block inside the item, or the whole block. `praxity inspect` reports this even if you only export a PDF

## 0.4.0

This version was never released, but all of it is in 0.5.0. This section compares 0.4.0 with the versions that people could build from Studio's source code after 0.3.0: "before" and "an earlier version" mean one of those. If you only know 0.3.0, read it as a description of how Studio works now. We didn't check which of these faults 0.3.0 has.

### What looks different

- Courses that show one page at a time and have no `navLayout` or `navArchetype` in `course.yaml` now show a bar at the bottom with Previous, the page number and Next, and a course outline beside the page. This applies to the whole course, so a different layout set in one lesson is ignored, with a warning. To keep the previous layouts, set `navLayout: sidebar` under `design` in `course.yaml`.
- The course outline ticks a page only when the learner has finished it, not when they open it, and shows how many pages of the course are done. Learners partway through lose the tick on pages they had only opened. The ticks don't affect completion in the LMS.
- The button at the end of a lesson names the next lesson instead of saying "Next Module".
- The last page says "Course complete" only when the course is complete. Until then it says "End of course".
- If your course sets `colorText`, then hints, option letters and borders take a tint of that colour where contrast allows.
- The highlight activity and the retrieval sheet sit in a card, like the other practice activities.
- A checked question says Correct or Incorrect even when you wrote no feedback. To hide the result and the marks on the answers, write `feedback: never` before the first option, in a question that has no written feedback. "Incorrect" replaces "Not quite".
- Spacing and tick boxes grow with the text when a learner enlarges it.

### Fixes for learners

Answers and progress:

- Long written answers no longer stop a SCORM 1.2 course from saving progress and completing.
- A learner who types or ticks before a page has finished loading no longer loses that work, or a saved answer.
- When the LMS refuses to start or save, the learner is told to close the course and open it again.
- When part of a page doesn't load, a message above the activity says that answers may not be saved.
- A failed save or a failed read no longer erases saved progress.
- In Moodle, SCORM 2004 courses with many questions or long written answers now save to the end. In browsers based on Chromium, such as Chrome and Edge, a save could fail as the learner changed page. The next page then refused their answers until they reopened the course, and Moodle could leave a finished course incomplete.
- When a learner opens the last page they still had to see, a course without a pass mark is reported complete at once. Before, closing the browser on a phone could lose the completion.
- Pages you removed from a course no longer count toward completion.
- A finished SCORM 2004 course without a pass mark reopens for viewing only, so the finished record in the LMS stays as it was. Answers given then aren't recorded.

Questions:

- The page now shows code, equations, images and lists that you put between a question and its answers.
- An option's feedback appears only when the learner chose that option.
- The tick boxes in a self-check look like the ones in a checklist. Safari drew them so pale that they almost disappeared on a white page.
- Fill-in-the-blank answers are right whichever style of apostrophe or quotation mark the learner types.
- A hotspot question with several right spots can now be answered correctly.
- A learner can't use up a try by submitting an empty answer, and a question group says which question still needs an answer.
- When a learner submits a match, categorize, matrix or fill-in-the-blank question with a part left empty, the answer is still there when they come back.
- A question group gives its result even when a rule keeps one of its required questions hidden.
- A question group with a pass mark but no scored questions now passes when the share of right answers reaches that mark. It used to pass only when every answer was right.

Moving through the course:

- Next no longer waits for an activity that a rule hides, or for a question group, card set or accordion the learner has already completed.
- In HTML courses, "Review course" on the last page opens the first page again.
- When Next can't open the next page, it leads the learner to the activity that is still to do, including one on another slide of a card set or on the back of a card.
- Arrow keys stay inside a question on a card, and scroll a wide table on a slide.
- In Guided slides, a link to a later slide opens that slide alone, even if an earlier required self-check isn't done.
- A rule that adds or subtracts points counts once each time its condition becomes true. It could count the same answer more than once.
- When a rule jumps to a block, Next now opens the page that holds it.
- Links in checklist items work.

Screen readers, voice control and small screens:

- After Check, a screen reader reads the result and feedback of every ticked option with the Try again or Continue button.
- Voice control users can say the words shown on Previous and Next.
- Pages in languages such as `fr-ca` are read with the right voice.
- Long lines of code wrap or scroll in their own box, so the page no longer scrolls sideways on a phone.
- In high-contrast mode, the number of the current page stays readable when the learner collapses the course outline.
- A written answer downloaded as a Word file has a real heading.

### Changes in LMS reports

- Teachers can now read learners' answers to match, order, categorize, matrix, hotspot and fill-in-the-blank questions in the LMS report, and Moodle now records the SCORM 2004 answers it used to refuse. Answers already in the LMS don't change.
- The LMS now receives learners' ratings, as answers that are neither right nor wrong.

### Limits that 0.5.0 removed

- In Moodle, a SCORM 2004 course with a pass mark opened empty when a learner reopened it after passing, and new answers could lower the grade.
- Hiding an accordion, tabs, sequence, comparison or columns block that had a title also hid what followed it. A rule that required such a block could block Next for good.

What still applies is under "Known limits" in the 0.5.0 section.

### Changes for authors

Before you export:

- `praxity studio <course>` lists every lesson error before it opens the preview. You can fix them and choose "Check again", or open the preview anyway.
- `praxity inspect <course>` and a refused export list the same lesson errors, each with its file, its line and what to change, in English or French. If a script runs `inspect`, note that it now exits with status 1 for every lesson error. A few other problems that stop the export, such as a missing lesson file, are warnings with status 0.
- The export warns you about a missing image or linked file, a recording that may no longer match its text, a style setting that has no effect, such as `style` on a note, and a rule that can hide a question the pass mark needs.
- `praxity studio <course> --review` opens the course with a comments panel, a way to show the right answers to multiple-choice questions, and a list of problems on each page, such as an image without alt text.

When you edit or merge:

- `praxity edit` says what to correct when it can't read your command.
- Studio keeps an ID for each page and question, so that learners' saved answers stay with the right one. When an edit would lose an ID, `praxity identity init` now explains how to keep it. It also stops, and says what to do, when you copied a question and then changed the original. An export tells you when you need to run it.
- If you renumbered or swapped lesson files and Studio can't tell which lesson is which, `praxity identity init`, the export and `praxity edit` stop and say what to do. An earlier version could give one lesson's IDs to another, so learners saw their saved answers on the wrong content. To insert or reorder lessons, change the `lessons` list in `course.yaml` and leave the file names alone.
- `praxity edit` also stops if you renamed a page by hand and another page had the same title, such as "Knowledge check". Both pages used to lose their IDs. Run `praxity identity init` to see how to keep them.
- When two authors merge their work with Git, `praxity identity merge` combines the IDs from both versions. It now also works in a course with a deleted lesson, unless one author changed the lesson that the other deleted. If Git leaves conflict markers in the files in `.praxity/identity/`, Studio now names this command and says when to run it.
- Before you merge, run `praxity identity init` on each branch and commit. If one author deleted a question and the other only moved it, `praxity identity merge` now stops and says how to finish the merge and keep the IDs. Before, the question could get a new ID without a message, and learners' saved answers no longer matched it.
- If two authors each add a page with the same name and merge their work with Git, Studio still opens the course.

A course that exported with an earlier version stops now if it has:

- a lesson listed in `course.yaml` whose file is missing
- a `praxity.json` file with a value Studio can't use, or with a pass mark when the course has no required, scored question
- a link in an answer option, a fill-in-the-blank text or a bookmark whose address starts with `/` and isn't in `/assets/`
- a button, bookmark, quote source, image, audio or video whose address is of an unusual type, such as `file:` or `ftp:`
- a language that isn't a language code, such as `French` instead of `fr`
- a glossary term that no lesson defines, or that has two different definitions
- a rule that requires a block learners can't complete, such as a note
- a rule or a `visible=` setting that reads a field its block doesn't have, such as `isComplete` instead of `isCompleted`, or any field of a question group. The rule never worked, and it could stop learners from going on
- a rule with `disableCompletion` that reads a name no published block has, or a question on another page. It could block Next for good. To wait for a question on another page, use a variable; the message explains how
- a rule that requires a question group placed inside an accordion, tabs, columns or cards
- a block or text placed inside a block that can't hold it, such as a checklist in a note, or loose text in a checklist. Studio used to leave it out of the course without telling you
- a GIF that flashes quickly
- for the PDF export only, a rating question whose text has a line of code too long for the page or, in a French course, a `$$` equation without a text alternative

Other changes:

- Studio 0.3.0 could generate narration. This version can't, but you can add your own recording to a text block:
  1. Put the recording in the course's `assets` folder, and set `narrationEnabled: true` in `course.yaml`. Use an MP3 file, which all current browsers play. Studio doesn't check the type of file.
  2. Run `praxity identity init <course>`, so that each block keeps its ID.
  3. Run `praxity inspect <course> --blocks --json` and find the text block. Its ID is the `nodeId`.
  4. Run `praxity narration attach <nodeId>:body assets/<recording> --project <course>`.
- A glossary definition now appears on every page that mentions the term, in text, headings, captions, tables and questions. Labels, answer options and feedback show only the term.
- A text link to a file in `/assets/` works in HTML and SCORM exports, and HTML code shown as text no longer stops the export.
- Images inside a note, text or quote block no longer stop the export.
- Phone links, and links to course files and pages, no longer stop the PDF export. A link to a file prints as its label with a footnote.
- The PDF now includes a rating question's text and an order question's lists.
- A lesson can show its own time, such as `time: About 12 minutes`.
- `praxity studio` opens each course at a different address on your computer than earlier versions did. Comments you typed but never sent in an earlier version stay at the old address. [Open Studio](https://github.com/Praxity/studio/blob/v0.5.0/docs/prax-format/cli.md#open-studio) says how to reach them.
- Narration pauses after a heading that has its own recording, from the next export.
- Studio and the exported course player are under the MIT licence.

## Owner steps before the first public release

The owner does these three once, before the first public Rubato pack:

1. Turn on immutable releases in `Praxity/rubato`. The publisher refuses to run without them.
2. Create `RUBATO_RELEASE_TOKEN`, scoped to `Praxity/rubato` with Contents write and Administration read, as described below.
3. Run the ADL Windows checks against the candidate Studio revision and keep their conformance artifacts.

Decision, 2026-10-16: Studio stays on GitHub Free and uses the repository-secret fallback described below, accepting its residual risk. Revisit when anyone other than the owner and the owner's agents gets write access to the repository that runs the Rubato publisher.

## Publish a Rubato pack

The public `cli-release.yml` workflow supports only Studio SHAs from after the
`apps/desktop` to `apps/cli` rename. Its `ref` must contain
`apps/cli/package.json`. A pre-rename SHA uses the unsupported old layout and
fails during archive building, before publication.

A private `CLI candidate` builds only a full SHA on Studio main or the head of a
branch in this repository. Admission refuses pull-request and fork refs, which
GitHub also serves through this repository.
Formal and private candidate builds run in private CI on a macOS runner
under a non-admin account.
To produce a public Rubato pack, dispatch its `main` revision with `ref` set to a
full Studio SHA and `pack_version` set to a new stable version. The SHA must be
an ancestor of Studio main, and its newest `CI` run must be a successful full
main run with a successful `merge-gate`. Run `CI` on main first when necessary.
Admission runs for every candidate, on the same Ubicloud runner class as PR CI.
A private candidate then keeps its build/publish path.
Before a public run, the owner must confirm Studio's Actions billing permits
GitHub-hosted Linux and macOS jobs. With hosted billing blocked, native smokes
and the public publisher cannot start. Fund those runners before dispatching;
private candidates need no new hosted runner.

Leave `publish_pack` false for a dry run. The workflow builds and tests both Mac
archives through the existing candidate script, creates the private candidate,
then runs package smoke checks on native hosted ARM64 and Intel Macs. Only after
those jobs succeed does a hosted Linux job run Rubato's pack publisher. Public
publication currently refuses `publish_pack=true` during hosted admission,
before any Mac build, and again in the publisher step with:
"Formal release needs the native arm64 install check on Rubato's macos-15 job; not wired yet."
Rubato's `macos-install` job on GitHub-hosted `macos-15` must pass a native arm64
install of the exact pack to publish, matched by SHA-256, before that refusal
can be removed. Its current workflow installs the committed `pack.json` and
cannot accept Studio's unpublished pack. Studio's archive smokes do not prove
that pack install. Dry runs and private candidates still work; no PR runs the
self-hosted Mac jobs. The owner's immutable-release, token and Windows ADL
steps above remain required before the first formal release.

Before the first real run, merge the Rubato publisher and provide
`RUBATO_RELEASE_TOKEN`, scoped to Rubato with Contents write and Administration
read. The publisher job always runs in environment `rubato-release` and reads
`RUBATO_RELEASE_TOKEN` only in the hosted publisher step, after admission, both
native smokes and the serialized release build. Studio is private and currently
uses GitHub Free, which cannot provide private environment secrets or deployment
branch policies, so the environment carries no protection there and the job
falls back to a Studio repository secret of the same name.

In a public repository, or once the plan supports private environments, create
`rubato-release` with a required reviewer and deployment limited to `main`, put
the secret in that environment and remove the repository secret. These are
owner setup instructions; the workflow does not change the plan or settings.
GitHub documents the [plan restrictions](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).

Residual risk for the owner: the repository-secret fallback restricts token use
only in this workflow. Any workflow on a writable Studio branch can request
that secret. Its Rubato Contents write permission can alter repository code and
older mutable releases. The release runner uses a non-admin account on the
MacBook Pro. Any process running as that account can rewrite the archives
during the build, before digests are captured; no earlier persistent compromise
is required. The owner must trust Studio writers and all processes in that
account before adding the token. Environments do not isolate that machine.
Move builds to isolated hosted runners when billing permits as the upgrade path.

Enable Rubato release immutability in repository settings. The publisher
refuses versions at or below Latest or any published stable version, an existing
release or tag, and never replaces its assets. A failed upload leaves an inactive draft for owner inspection;
use a new version for a later attempt. Complete the Windows checks below for the
same candidate revision before choosing public publication.

Every push to main starts internal CLI build-ahead for that exact main SHA.
Internal admission accepts successful full main CI or the merged PR's candidate CI.
For a squash merge M of candidate head H, admission requires equal Git trees and
M's first parent as H's ancestor and exact tested main base. Candidate CI records
the fetched main SHA in a successful `Candidate base <SHA>` step, visible through
the run's jobs API. The commit's merged PR association supplies H; PR and job
lists are paginated. Missing associations or recorded-base evidence refuse.
Older revisions can use a successful full `CI` dispatch on main. GitHub's REST run
response does not expose dispatch inputs, so candidate identity uses the exact
`CI candidate <H>` title and H's run metadata.
The newest CI run for H must succeed with a successful `merge-gate`; a later
failure blocks admission. Formal dry runs keep the full main-CI requirement.
The installer uses the same internal-admission adapter, searches main's first 100
first-parent revisions newest first, and reuses successful or running main-push
internal candidates. It still requires a private draft prerelease for installation.
The hourly `CLI candidate freshness` check on Ubicloud measures the oldest
uncovered main push or merge using GitHub's server timestamps. After two hours,
it fails with main's SHA unless that update or a newer main update has a successful
or in-progress build-ahead. New merges do not reset the deadline. Queued runs do
not count. Two hours cover capacity wait, build and setup; committer dates do not
supply freshness evidence.

Green-main build-ahead, requested internal installs, formal dry runs and
private candidates use separate private CI concurrency groups. GitHub keeps one pending run per
group and replaces it when another arrives, even with `cancel-in-progress: false`.
Build-ahead must have its own group so it cannot cancel a pending internal install.
The single runner serializes Mac jobs. See GitHub's
[concurrency rules](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).
Builds wait up to 30 minutes for capacity. The 120-minute job budget covers that
wait, the existing 75-minute build step and 15 minutes for setup and cleanup.
CLI proof runs at 12:00 UTC, after the 07:00 macOS nightly's combined 270-minute
job budget. Internal candidates' x64 archive
receives native smoke; arm64 is build and packaging only until the owner's
version/doctor installation gate. Build job outputs capture each archive name
and SHA-256 before handoff. The private
publisher checks handoff bytes against those outputs and returns its draft's
release ID. Both native smokes and the public publisher download assets by that
ID and compare bytes to the build outputs. Downloaded checksums never supply
the expected digests.

The publisher captures Rubato main once, verifies both archive hashes, inventory,
legal notices and Studio SHA, then exports only Rubato's public install payload.
It checks installer-owned entry, notices and skill paths from the manifest.
Dry runs check remote version/immutability prerequisites without creating a
release. Real runs upload a draft, download and rehash every draft asset before
activation, and read the live release back to require immutability and the exact
asset digest set. A readback failure is a failed release job requiring owner
inspection, even though activation has already occurred.
The release contains the native archives, `pack.json`, `rubato-<version>.tar.gz`
and `SHA256SUMS`. The manifest records Studio's SHA as `tools[].sourceRevision`.
The private source checkout and build-input review provenance stay private.
Historical pack manifests and published releases are never edited. New manifests
use the current Rubato repository URL for carried pins.

## Check the Windows release candidate

Before releasing Studio code inside Rubato, run the ADL Windows checks against the
candidate revision and retain the conformance artifacts. The owner decided on
2026-10-11 to run private Windows checks by hand before release.

When hosted Windows billing is available, dispatch the unchanged suite:

```sh
gh workflow run scorm-adl-conformance-windows.yml --repo <private-ci-repository> --ref <candidate-ref>
```

Hosted uploads contain Praxity reports only. Installed-file inventories and manual
ADL UI evidence stay runner-local. Review the ADL-generated summary and detailed
logs from a private local run before making a full conformance claim; the hosted
artifact alone cannot support that review.

With no payment method and a $0 Actions budget, hosted dispatches cannot start.
On Windows, check out the candidate and the `scorm-adl-2026-05-12` ref of
the private CI asset snapshot into `adl-assets`. Install pnpm, Node 24.22.1 and
Java 8 as specified in the workflow, then run from the Studio checkout:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @praxity/export-pipeline exec tsx scripts/build-test-package.ts scorm2004
.\scripts\scorm-adl-conformance-windows.ps1 -Suite both -AssetDir adl-assets -AssetRef scorm-adl-2026-05-12 -Mode install -Scorm2004PackagePath packages/export-pipeline/test-course-scorm2004.zip
```

These commands match the workflow's defaults. Installation diagnostics and the
manifest validator do not prove ADL UI suite conformance. Complete the required
interactive suite and include its logs with `-ManualUiEvidenceDir <logs-directory>`.
Review `adl-conformance-windows-artifacts/conformance-summary.json` before releasing.

## Historical desktop release notes

The rest of this page records how standalone desktop releases worked.

Write public release notes in [Praxity/desktop Releases](https://github.com/Praxity/desktop/releases).
Create a draft release for the candidate's exact tag before the desktop workflow publishes.
The public site reads those notes when it builds.

Use the exact headings `## English` and `## Français` at the start of a line.
Put a short summary and at least one of these sections inside each language:

| English | Français |
| --- | --- |
| `### New` | `### Nouveautés` |
| `### Improved` | `### Améliorations` |
| `### Fixed` | `### Corrections` |
| `### Changed` | `### Modifications` |

Omit empty sections in both languages. Every section you include needs its counterpart.
For example, notes with only `### Fixed` and `### Corrections` pass the check.
Keep download links and shared installer details above the language headings.
Write Markdown and have a person write or review the French.

The workflow checks the existing release body for the tag, including build-only candidates.
It looks up the tag, then searches one page of up to 100 releases for a matching
draft if the tag lookup returns 404. The check only reads GitHub.

The check warns when a language heading is missing, a language has no allowed
change sections, or a section lacks its counterpart. It names the missing heading
without quoting release content. It also warns if it finds no release or GitHub
returns an error. Warnings never block publication.

After publishing or editing notes, follow the site's
`context/studio-changelog.md` to refresh its snapshot and check both language pages.
