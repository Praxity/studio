# Recorded SCORM 1.2 attempts

`scorm12-attempts-017831a9.json` was recorded by running the learner actions in
`scorm12-attempts.ts` on the SCORM 1.2 host at Studio `017831a9`, the last
version that compressed progress only in courses with choice questions. For each
attempt it holds:

- `calls`: every value, commit and finish sent to the LMS, in order. Times are
  left out, and `cmi.suspend_data` is listed without its content.
- `values`: what the LMS had stored at the end, including the saved progress.
- `opened`: what `017831a9` itself read back from that progress.

`scorm12-recorded-attempts.test.ts` opens the recorded progress and compares the
calls. To record again, check out `017831a9`, copy `scorm12-attempts.ts` and
`scorm12-course.ts` into its `tests/fixtures`, and write the results of
`recordAttempt` and `readAttempt` there. Never record with the version under test.
