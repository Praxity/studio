import { execFileSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { runPraxityCli } from "../cli";

afterEach(removeCourses);

const lesson = (first: string, last: string) => ({
	"01.prax": `# Loading\n\n${first}\n\nKeep the exit clear.\n\n${last}\n`,
});
const hook = "Check the hook and the chain before every lift you make on this site.";
const gate = "Lock the yard gate and hand in the key when the last truck has left.";
const base = lesson(hook, gate);
const ours = lesson(hook.replace("Check", "Always check"), gate);
const theirs = lesson(hook, gate.replace("Lock", "Always lock"));
const both = lesson(hook.replace("Check", "Always check"), gate.replace("Lock", "Always lock"));

async function branches(savedAtBase: boolean) {
	const course = await newCourse(base);
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args],
			{ cwd: course.root, encoding: "utf8", stdio: "pipe" },
		);
	const commit = () => {
		git("add", "-A");
		git("commit", "-m", "Fixture revision");
	};
	const read = (path: string) => readFile(join(course.root, path), "utf8");
	const identity = async () => ({
		ids: (await course.records()).map(({ id }) => id),
		course: await read(".praxity/identity/course.json"),
		narration: savedAtBase ? "" : await read("narration.yaml"),
	});
	git("init", "-b", "base");
	git("config", "core.autocrlf", "false");
	git("config", "core.hooksPath", "/dev/null");
	if (!savedAtBase) await rm(join(course.root, ".praxity"), { recursive: true });
	commit();
	const branch = async (name: string, files: Lessons) => {
		git("checkout", "-b", name, "base");
		const saved = await course.step(files);
		expect(saved.exitCode, saved.stderr).toBe(0);
		if (!savedAtBase) {
			const { courseId } = JSON.parse(await read(".praxity/identity/course.json"));
			const [lessonId] = (await course.records()).map(({ id }) => id);
			await writeFile(
				join(course.root, "narration.yaml"),
				`version: 2\ncourseId: ${courseId}\nlessons:\n  ${lessonId}:\n    enabled: true\n    segments: []\n`,
			);
		}
		commit();
		return identity();
	};
	const saved = { ours: await branch("ours", ours), theirs: await branch("theirs", theirs) };
	const cli = (...args: string[]) =>
		runPraxityCli(args, { appVersion: "test", exportAssetsDir: "unused" });
	const start = (operation: "merge" | "rebase", from: Side) => {
		git("checkout", from);
		const other = from === "ours" ? "theirs" : "ours";
		expect(() => git(operation, other)).toThrow();
	};
	const advice = async () => {
		const refused = await course.init();
		const inFrench = await course.init("--lang", "fr");
		expect([refused.exitCode, inFrench.exitCode]).toEqual([1, 1]);
		const commands = (text: string) => text.match(/^ {3}git .+$/gmu)?.map((line) => line.trim());
		expect(commands(inFrench.stderr)).toEqual(commands(refused.stderr));
		return { text: refused.stderr, commands: commands(refused.stderr) ?? [] };
	};
	const run = (command: string) => git(...command.split(" ").slice(1));
	return { ...course, git, commit, identity, saved, cli, start, advice, run };
}

type Side = "ours" | "theirs";
const sides: Side[] = ["ours", "theirs"];

it("names identity merge when git left conflict markers in the identity files", async () => {
	const f = await branches(true);
	f.start("merge", "ours");
	await f.write(both);
	for (const [command, advice] of [
		[["identity", "init", f.root], "run praxity identity merge <course>"],
		[["identity", "init", f.root, "--lang", "fr"], "exécutez praxity identity merge <course>"],
		[["inspect", f.root], "run praxity identity merge <course>"],
	] as const) {
		const refused = await f.cli(...command);
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain(advice);
		expect(refused.stderr).not.toContain("course.json");
	}
	const merged = await f.cli("identity", "merge", f.root);
	expect(merged.exitCode, merged.stderr).toBe(0);
	expect(await f.identity()).toEqual(f.saved.ours);
});

it("goes back from a committed merge by the command in the message", async () => {
	const f = await branches(true);
	f.start("merge", "ours");
	f.commit();
	const { commands } = await f.advice();
	expect(commands).toEqual(["git reset --keep HEAD~1"]);
	for (const command of commands) f.run(command);
	expect(await f.identity()).toEqual(f.saved.ours);
	f.start("merge", "ours");
	await f.write(both);
	const merged = await f.cli("identity", "merge", f.root);
	expect(merged.exitCode, merged.stderr).toBe(0);
	expect(await f.identity()).toEqual(f.saved.ours);
});

it("names the damaged file when a branch has committed conflict markers", async () => {
	const f = await branches(true);
	f.start("merge", "ours");
	f.commit();
	f.git("checkout", "theirs");
	f.git("commit", "--allow-empty", "-m", "Later work");
	f.git("checkout", "ours");
	f.git("merge", "--no-commit", "--no-ff", "theirs");
	const refused = await f.cli("identity", "merge", f.root);
	expect(refused.exitCode).toBe(1);
	expect(refused.stderr).toMatch(
		/\.praxity\/identity\/lessons\/.+\.json: Identity: conflict markers/u,
	);
	expect(refused.stderr).not.toContain("run praxity identity merge");
});

const cases = (["merge", "rebase"] as const).flatMap((operation) =>
	sides.flatMap((from) => sides.map((published) => ({ operation, from, published }))),
);
it.each(cases)(
	"keeps the IDs of $published by the steps in the message during a $operation from $from",
	async ({ operation, from, published }) => {
		const f = await branches(false);
		f.start(operation, from);
		const { text, commands } = await f.advice();
		expect(text).toContain("different course IDs");
		expect(text).not.toContain("identity merge");
		expect(commands).toEqual([
			"git merge --abort",
			"git rebase --abort",
			"git reset --keep HEAD~1",
		]);
		const status = f.git("status");
		expect(status.includes("rebas")).toBe(operation === "rebase");
		f.run(`git ${operation} --abort`);
		f.git("checkout", published);
		expect(await f.identity()).toEqual(f.saved[published]);
		const redone = await f.step(both);
		expect(redone.exitCode, redone.stderr).toBe(0);
		expect(await f.identity()).toEqual(f.saved[published]);
		const inspected = await f.cli("inspect", f.root);
		expect(inspected.exitCode, inspected.stderr).toBe(0);
	},
);

it.each(sides)(
	"keeps the IDs of %s by the steps in the message after the merge was committed",
	async (published) => {
		const f = await branches(false);
		f.start("merge", "ours");
		f.commit();
		const { commands } = await f.advice();
		f.run(commands.at(-1) ?? "");
		f.git("checkout", published);
		const redone = await f.step(both);
		expect(redone.exitCode, redone.stderr).toBe(0);
		expect(await f.identity()).toEqual(f.saved[published]);
		const inspected = await f.cli("inspect", f.root);
		expect(inspected.exitCode, inspected.stderr).toBe(0);
	},
);
