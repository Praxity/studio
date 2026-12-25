import { execFileSync } from "node:child_process";
import { rm } from "node:fs/promises";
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

async function conflicted(savedAtBase: boolean) {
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
	if (!savedAtBase) await rm(join(course.root, ".praxity"), { recursive: true });
	commit();
	const branch = async (name: string, files: Lessons) => {
		git("checkout", "-b", name, "base");
		const saved = await course.step(files);
		expect(saved.exitCode, saved.stderr).toBe(0);
		commit();
		return ids();
	};
	const saved = { MERGE_HEAD: await branch("theirs", theirs), HEAD: await branch("ours", ours) };
	expect(() => git("merge", "--no-commit", "theirs")).toThrow();
	await course.write(both);
	const cli = (...args: string[]) =>
		runPraxityCli(args, { appVersion: "test", exportAssetsDir: "unused" });
	return { ...course, git, ids, saved, cli };
}

it("names identity merge when git left conflict markers in the identity files", async () => {
	const f = await conflicted(true);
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
	expect(await f.ids()).toEqual(f.saved.HEAD);
});

it.each(["HEAD", "MERGE_HEAD"] as const)(
	"gives commands that keep the identities of %s when the branches have different course IDs",
	async (source) => {
		const f = await conflicted(false);
		const inFrench = await f.init("--lang", "fr");
		const refused = await f.init();
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain("different course IDs");
		expect(refused.stderr).not.toContain("identity merge");
		const commands = refused.stderr.match(/git (?:add|restore) .*?identity(?=[,.])/gu) ?? [];
		expect(commands).toHaveLength(2);
		for (const command of commands) {
			expect(inFrench.stderr).toContain(command);
			f.git(...command.replace("=HEAD", `=${source}`).split(" ").slice(1));
		}
		const init = await f.init();
		expect(init.exitCode, init.stderr).toBe(0);
		expect(await f.ids()).toEqual(f.saved[source]);
	},
);
