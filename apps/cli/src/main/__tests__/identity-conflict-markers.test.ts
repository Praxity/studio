import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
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

async function branches() {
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
	const ids = async () => (await course.records()).map(({ id }) => id);
	git("init", "-b", "base");
	git("config", "core.autocrlf", "false");
	git("config", "core.hooksPath", "/dev/null");
	commit();
	const original = await ids();
	for (const [name, files] of [
		["theirs", theirs],
		["ours", ours],
	] as const) {
		git("checkout", "-b", name, "base");
		const saved = await course.step(files);
		expect(saved.exitCode, saved.stderr).toBe(0);
		commit();
	}
	expect(() => git("merge", "--no-commit", "theirs")).toThrow();
	await course.write(both);
	const cli = (...args: string[]) =>
		runPraxityCli(args, { appVersion: "test", exportAssetsDir: "unused" });
	return { ...course, git, commit, ids, original, cli };
}

it("names identity merge when git left conflict markers in the identity files", async () => {
	const f = await branches();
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
	expect(await f.ids()).toEqual(f.original);
});

it("names the damaged file when a branch has committed conflict markers", async () => {
	const f = await branches();
	f.commit();
	f.git("checkout", "theirs");
	f.git("commit", "--allow-empty", "-m", "Later work");
	f.git("checkout", "ours");
	f.git("merge", "--no-commit", "--no-ff", "theirs");
	const refused = await f.cli("identity", "merge", f.root);
	expect(refused.exitCode).toBe(1);
	expect(refused.stderr).toMatch(/\.praxity\/identity\/lessons\/.+: Identity: conflict markers/u);
	expect(refused.stderr).not.toContain("run praxity identity merge");
});

it("does not name identity merge for conflict markers in the course ID", async () => {
	const { root, init } = await newCourse(base);
	const path = join(root, ".praxity/identity/course.json");
	const saved = await readFile(path, "utf8");
	await writeFile(path, `<<<<<<< HEAD\n${saved}=======\n${saved}>>>>>>> theirs\n`);
	const refused = await init();
	expect(refused.exitCode).toBe(1);
	expect(refused.stderr).toContain("from a backup");
	expect(refused.stderr).not.toContain("identity merge");
});
