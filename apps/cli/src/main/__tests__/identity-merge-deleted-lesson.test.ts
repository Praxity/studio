import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { runPraxityCli } from "../cli";
import { loadIdentityStore, resolveCourseIdentity } from "../identity-store";

type Changes = Record<string, string | null>;
const roots: string[] = [];
const page = (name: string) => `# ${name}\n\nWords about ${name}.\n`;
const cranes = page("cranes");
const base = { "01.prax": page("apples"), "02.prax": page("boxes"), "03.prax": cranes };
const edited = { "03.prax": `${cranes}\nCheck the hook first.\n` };

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function course(start: Changes = {}, initialized = true) {
	const root = await mkdtemp(join(tmpdir(), "identity-merge-deleted-"));
	roots.push(root);
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args],
			{ cwd: root, encoding: "utf8", stdio: "pipe" },
		);
	const identity = (...args: string[]) =>
		runPraxityCli(["identity", args[0], root, ...args.slice(1)], {
			appVersion: "test",
			exportAssetsDir: "unused",
		});
	const write = async (changes: Changes) => {
		for (const [path, source] of Object.entries(changes)) {
			if (source === null) await rm(join(root, path), { force: true });
			else await writeFile(join(root, path), source);
		}
	};
	const save = async (changes: Changes) => {
		await write(changes);
		const result = await identity("init", "--rederive", "--confirm-unpublished");
		expect(result.exitCode, result.stderr).toBe(0);
	};
	const commit = () => {
		git("add", "-A");
		git("commit", "-m", "Fixture revision");
	};
	const ids = async () => {
		const lessonPaths = (await readdir(root)).filter((name) => name.endsWith(".prax")).sort();
		const { identity: resolved } = await resolveCourseIdentity(root, { lessonPaths });
		expect(resolved.unresolved).toEqual([]);
		return Object.fromEntries(
			lessonPaths.map((path) => [
				path,
				resolved.sourceMappings.filter(({ file }) => file === path).map(({ id }) => id),
			]),
		);
	};
	git("init", "-b", "base");
	git("config", "core.autocrlf", "false");
	git("config", "core.hooksPath", "/dev/null");
	await writeFile(join(root, "course.yaml"), "title: Safety\n");
	await (initialized ? save : write)({ ...base, ...start });
	commit();
	const original = initialized ? await ids() : {};
	const branch = async (name: string, ...steps: Changes[]) => {
		git("checkout", "-b", name, "base");
		for (const changes of steps) await save(changes);
		commit();
		return ids();
	};
	const merge = () => {
		git("checkout", "ours");
		try {
			git("merge", "--no-commit", "--no-ff", "theirs");
		} catch {
			return git("diff", "--name-only", "--diff-filter=U").trim().split("\n");
		}
		return [];
	};
	const identityFiles = async () => {
		const folder = join(root, ".praxity/identity");
		const names = (await readdir(folder, { recursive: true })).filter((name) =>
			name.endsWith(".json"),
		);
		return Promise.all(names.sort().map((name) => readFile(join(folder, name), "utf8")));
	};
	const deletedLesson = async (id: string) => {
		const store = await loadIdentityStore(root);
		const snapshot = store.snapshots.find(({ lessonId }) => lessonId === id);
		return {
			paths: store.heads.map(({ path }) => path).sort(),
			statuses: new Set(Object.values(snapshot?.nodes ?? {}).map(({ status }) => status)),
			ids: Object.keys(snapshot?.nodes ?? {}).sort(),
		};
	};
	return { root, git, write, identityFiles, identity, original, branch, merge, ids, deletedLesson };
}

it.each([
	["ours", [{ "02.prax": null }], [edited]],
	["theirs", [edited], [{ "02.prax": null }]],
	["both branches", [{ "02.prax": null }], [{ "02.prax": null, ...edited }]],
])(
	"merges identities after a lesson was deleted on %s and keeps its record",
	async (_, ours, theirs) => {
		const f = await course();
		const left = await f.branch("ours", ...ours);
		const right = await f.branch("theirs", ...theirs);
		f.merge();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(0);
		expect(await f.ids()).toEqual({
			"01.prax": f.original["01.prax"],
			"03.prax": (left["03.prax"].length > right["03.prax"].length ? left : right)["03.prax"],
		});
		expect(await f.deletedLesson(f.original["02.prax"][0])).toEqual({
			paths: ["01.prax", "02.prax", "03.prax"],
			statuses: new Set(["retired"]),
			ids: [...f.original["02.prax"]].sort(),
		});
		const init = await f.identity("init");
		expect(JSON.parse(init.stdout)).toMatchObject({ ok: true, changed: false });
	},
	30_000,
);

it("keeps a deleted lesson's record when a new lesson has taken its file name", async () => {
	const f = await course();
	const ours = await f.branch("ours", { "02.prax": null }, { "02.prax": page("drums") });
	const theirs = await f.branch("theirs", edited);
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual({ ...ours, "03.prax": theirs["03.prax"] });
	const deleted = f.original["02.prax"][0];
	expect(ours["02.prax"]).not.toContain(deleted);
	expect(await f.deletedLesson(deleted)).toMatchObject({
		paths: ["01.prax", "02.prax", "03.prax", `retired-${deleted}.prax`],
		statuses: new Set(["retired"]),
	});
}, 30_000);

it("gives new IDs to a deleted lesson the author restores during the merge", async () => {
	const f = await course();
	await f.branch("ours", { "02.prax": null });
	const theirs = await f.branch("theirs", edited);
	f.merge();
	await writeFile(join(f.root, "02.prax"), base["02.prax"]);
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	const merged = await f.ids();
	expect(merged).toMatchObject({ "01.prax": theirs["01.prax"], "03.prax": theirs["03.prax"] });
	const deleted = f.original["02.prax"];
	expect(merged["02.prax"].filter((id) => deleted.includes(id))).toEqual([]);
	expect((await f.deletedLesson(deleted[0])).paths).toContain(`retired-${deleted[0]}.prax`);
}, 30_000);

it.each([
	["uses", [{ "04.prax": page("masks") }]],
	["also used and deleted", [{ "04.prax": page("masks") }, { "04.prax": null }]],
])(
	"merges when one branch used and deleted a file name the other %s",
	async (_, steps) => {
		const f = await course();
		await f.branch("ours", { "04.prax": page("drums") }, { "04.prax": null });
		const theirs = await f.branch("theirs", ...steps);
		f.merge();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(0);
		expect(await f.ids()).toEqual(theirs);
	},
	30_000,
);

it("names identity merge when git left conflict markers in the identity files", async () => {
	const f = await course();
	await f.branch("ours", { "02.prax": null, "03.prax": cranes.replace("Words", "Many words") });
	await f.branch("theirs", edited);
	expect(f.merge()).toContainEqual(expect.stringMatching(/^\.praxity\/identity\/lessons\//u));
	await writeFile(join(f.root, "03.prax"), edited["03.prax"].replace("Words", "Many words"));
	const init = await f.identity("init");
	expect(init.exitCode).toBe(1);
	expect(init.stderr).toContain("praxity identity merge");
	expect(init.stderr).not.toContain("course.json");
	const inFrench = await f.identity("init", "--lang", "fr");
	expect(inFrench.stderr).toContain("marqueurs de conflit");
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(Object.keys(await f.ids())).toEqual(["01.prax", "03.prax"]);
}, 30_000);

const boxes = page("boxes");
const ladders = page("ladders");
const twoPages = { "02.prax": `${boxes}\n${ladders}` };
const moved = { "03.prax": `${cranes}\n${ladders}` };

it.each<[string, Changes, Changes, Changes, Changes]>([
	["page the other branch moved", twoPages, { ...moved, "02.prax": boxes }, moved, {}],
	[
		"page the other branch moved before deleting its lesson",
		twoPages,
		{ ...moved, "02.prax": null },
		moved,
		{},
	],
	[
		"lesson the other branch renamed",
		{},
		{ "02.prax": null, "05.prax": boxes },
		{},
		{ "05.prax": boxes },
	],
])(
	"refuses to give new IDs to a %s when the merged course still has it",
	async (_, start, ours, kept, renamed) => {
		const f = await course(start);
		await f.branch("ours", ours);
		await f.branch("theirs", { "02.prax": null });
		f.merge();
		await rm(join(f.root, "02.prax"), { force: true });
		await f.write({ ...kept, ...renamed });
		const before = await f.identityFiles();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(3);
		expect(result.stderr).toContain("Both branches changed the same entity.");
		expect(await f.identityFiles()).toEqual(before);
	},
	30_000,
);

it.each<[string, Changes, Changes, Changes]>([
	["moved page", twoPages, { ...moved, "02.prax": boxes }, { "03.prax": cranes }],
	["renamed lesson", {}, { "02.prax": null, "05.prax": boxes }, { "05.prax": null }],
])(
	"retires a %s when the author accepts the other branch's deletion",
	async (_, start, ours, accepted) => {
		const f = await course(start);
		await f.branch("ours", ours);
		await f.branch("theirs", { "02.prax": null });
		f.merge();
		await rm(join(f.root, "02.prax"), { force: true });
		await f.write(accepted);
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(0);
		expect(await f.ids()).toEqual({
			"01.prax": f.original["01.prax"],
			"03.prax": f.original["03.prax"],
		});
	},
	30_000,
);

it("merges a lesson both branches deleted after one had edited it", async () => {
	const f = await course();
	await f.branch("ours", { "02.prax": boxes.replace("Words", "Many words") }, { "02.prax": null });
	const theirs = await f.branch("theirs", { "02.prax": null });
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual(theirs);
}, 30_000);

it("merges a used and deleted file name when the author renames the other branch's lesson", async () => {
	const f = await course();
	await f.branch("ours", { "04.prax": page("drums") }, { "04.prax": null });
	const theirs = await f.branch("theirs", { "04.prax": page("masks") });
	f.merge();
	await f.write({ "04.prax": null, "05.prax": page("masks") });
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	const { "04.prax": masks, ...others } = theirs;
	expect(await f.ids()).toEqual({ ...others, "05.prax": masks });
}, 30_000);

it.each<[string, Changes, Changes]>([
	["added a paragraph", {}, { "02.prax": `${boxes}\nAdded.\n` }],
	["removed a paragraph", { "02.prax": `${boxes}\nAdded.\n` }, { "02.prax": boxes }],
	["added a page", {}, twoPages],
	[
		"moved a page into it",
		{ "03.prax": `${cranes}\n${ladders}` },
		{ "03.prax": cranes, ...twoPages },
	],
])(
	"refuses to give new IDs to a kept lesson when the other branch %s",
	async (_, start, theirs) => {
		const f = await course(start);
		await f.branch("ours", { "02.prax": null });
		await f.branch("theirs", theirs);
		f.merge();
		await f.write(theirs);
		const before = await f.identityFiles();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(3);
		expect(await f.identityFiles()).toEqual(before);
	},
	30_000,
);

it("refuses new IDs for an unchanged block of a changed page the author keeps under a new title", async () => {
	const f = await course(twoPages);
	await f.branch("ours", { "02.prax": boxes });
	await f.branch("theirs", { "02.prax": `${boxes}\n${ladders}\nAdded.\n` });
	f.merge();
	await f.write({
		"02.prax": `${boxes}\n${ladders.replace("# ladders", "# Step ladders")}\nAdded.\n`,
	});
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(3);
	expect(result.stderr).toContain('"Words about ladders."');
}, 30_000);

it("refuses new IDs for a block the other branch deleted from a moved page", async () => {
	const f = await course({ "02.prax": `${boxes}\n${ladders}\nLast.\n` });
	await f.branch("ours", { "02.prax": boxes, "03.prax": `${cranes}\n${ladders}\nLast.\n` });
	await f.branch("theirs", twoPages);
	f.merge();
	await f.write({ "02.prax": boxes, "03.prax": `${cranes}\n${ladders}\nLast.\n` });
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(3);
	expect(result.stderr).toContain('"Last."');
}, 30_000);

it.each([
	["Theirs, which has the lesson", "MERGE_HEAD"],
	["Ours, which deleted the lesson", "HEAD"],
])(
	"finishes a refused merge by the steps in the message, taking %s",
	async (_, source) => {
		const f = await course();
		const reworded = page("apples").replace("Words", "Many words");
		const kept = { "02.prax": `${boxes}\nAdded.\n` };
		const ours = await f.branch("ours", { "02.prax": null, "01.prax": reworded });
		const theirs = await f.branch("theirs", kept);
		f.merge();
		await f.write({ ...kept, "notes.txt": "Not in git" });
		const refused = await f.identity("merge");
		expect(refused.exitCode, refused.stderr).toBe(3);
		const commands = [...new Set(refused.stderr.match(/^ {3}git .+$/gmu))];
		expect(commands).toHaveLength(3);
		for (const command of commands)
			f.git(...command.trim().replace("=HEAD", `=${source}`).split(" ").slice(1));
		f.git("commit", "-m", "Merge");
		expect(f.git("rev-list", "--merges", "--count", "HEAD").trim()).toBe("1");
		expect(await readFile(join(f.root, "notes.txt"), "utf8")).toBe("Not in git");
		const taken = source === "HEAD" ? ours : theirs;
		expect(await f.ids()).toEqual(taken);
		expect(JSON.parse((await f.identity("init")).stdout)).toMatchObject({ changed: false });
		await f.write(source === "HEAD" ? kept : { "01.prax": reworded });
		const init = await f.identity("init");
		expect(init.exitCode, init.stderr).toBe(0);
		expect(await f.ids()).toMatchObject(taken);
	},
	30_000,
);

it.each(["HEAD", "MERGE_HEAD"])(
	"keeps the identities of %s by the steps in the message when the branches have different course IDs",
	async (source) => {
		const f = await course({}, false);
		const branches = {
			HEAD: await f.branch("ours", {}),
			MERGE_HEAD: await f.branch("theirs", edited),
		};
		f.merge();
		const refused = await f.identity("init");
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain("different course IDs");
		expect(refused.stderr).not.toContain("identity merge");
		for (const command of refused.stderr.match(/git (?:add|restore) \S.*?identity(?=[,.])/gu) ?? [])
			f.git(...command.replace("=HEAD", `=${source}`).split(" ").slice(1));
		const init = await f.identity("init");
		expect(init.exitCode, init.stderr).toBe(0);
		expect(await f.ids()).toMatchObject({
			...branches[source as keyof typeof branches],
			"03.prax": expect.any(Array),
		});
	},
	30_000,
);
