# Praxity Studio

Praxity Studio makes accessible eLearning courses from text files. You or an AI agent write the lessons, you review them in your browser, and Studio exports the course as HTML, SCORM or PDF. Studio is a command-line tool, `praxity`, that runs on your computer.

## Install

Studio works on a Mac (Apple silicon or Intel) and on Linux. We haven't tested it on Windows.

1. Install [Node.js](https://nodejs.org/en/download) 24.22.1 or a later version 24, or version 26.
2. Install Studio:

   ```sh
   npm install -g https://github.com/Praxity/studio/releases/download/v0.5.0/praxity-studio-0.5.0.tgz
   ```

   If npm reports a permission error, don't use `sudo`. Set npm's global folder to one in your home directory, add its `bin` folder to your PATH and try again. [npm's guide to permission errors](https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally/) has the commands.
3. Run `praxity --version` and check that it shows 0.5.0.
4. To export PDFs, also install [Typst 0.15.1](https://github.com/typst/typst/releases/tag/v0.15.1).

If an AI agent writes your courses, have it read `README.md`, `SKILL.md` and `cli.md` in the `prax-format` folder of the installed `@praxity/studio` package. The same files are in [docs/prax-format](docs/prax-format/README.md).

To review a course, run `praxity studio <course-folder>`. It opens the course in your browser. Run `praxity --help` for the other commands, or read the [command reference](docs/prax-format/cli.md).

Courses made with Studio 0.3.0 or older don't open in this version. To keep editing them, use [Studio 0.3.0 for Mac](https://github.com/Praxity/desktop/releases/tag/v0.3.0), which gets no more updates. The [release notes](docs/context/studio-release-notes.md) say what changed and list the known limits.

## Build from source

This is for contributors. See [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
pnpm install --frozen-lockfile
pnpm build:cli
node dist/studio-cli/praxity.mjs studio <course-folder> --no-open
```

Open the printed URL to read the course. Use `--review` for local review comments. Validate a course with `praxity inspect <course-folder> --schema 1`.

Development checks: `pnpm typecheck`, `pnpm lint`, `pnpm test:affected`, and `pnpm test:cli` after building. See [browser canvas](docs/context/browser-editor.md) and [testing](docs/context/testing-strategy.md).

The optional local review HTTP service caps new threads at 1,000, reviewer writes at 100 total messages per thread, and mutations at 100,000 per review. Author replies and resolves bypass the message and mutation count caps. Reviewer writes stop at 3,670,016 serialized UTF-8 bytes, reserving 524,288 bytes for the author up to the 4,194,304-byte state cap. The byte cap normally binds before the mutation count cap. Reaching a cap refuses the new write without changing history; identical retries retain their original receipts. See [review HTTP behavior](docs/context/browser-editor.md).

## Licence

Praxity-authored code uses the [MIT licence](LICENSE). See [NOTICE](NOTICE) for third-party and separately licensed content.

Earlier versions of this repository published under PolyForm Perimeter 1.0.1 or earlier Praxity terms are also available under MIT from 2026-11-21. See [LICENSING.md](LICENSING.md).
