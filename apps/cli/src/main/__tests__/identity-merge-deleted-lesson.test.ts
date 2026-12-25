import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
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

const setups = new Map<string, ReturnType<typeof setUp>>();
const setupRoots: string[] = [];
afterAll(async () => {
	await Promise.all(setupRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const newFolder = () => mkdtemp(join(tmpdir(), "identity-merge-deleted-"));

async function course(start: Changes = {}, next: Changes = {}) {
	const key = JSON.stringify([start, next]);
	const setup = setups.get(key) ?? setUp(start, next);
	setups.set(key, setup);
	const { repository, started, original } = await setup;
	return { ...(await copyOf(repository)), started, original };
}

async function copyOf(repository: string) {
	const copy = await newFolder();
	roots.push(copy);
	await cp(repository, copy, { recursive: true });
	return open(copy);
}

async function setUp(start: Changes, next: Changes) {
	const repository = await newFolder();
	setupRoots.push(repository);
	const { root, git, save, commit, ids } = open(repository);
	await mkdir(root);
	git("init", "--template=", "-b", "base", "..");
	git("config", "core.autocrlf", "false");
	git("config", "core.hooksPath", "/dev/null");
	git("config", "maintenance.auto", "false");
	await writeFile(join(root, "course.yaml"), "title: Safety\n");
	await save({ ...base, ...start });
	const started = await ids();
	await save(next);
	commit();
	return { repository, started, original: await ids() };
}

function open(repository: string) {
	const root = join(repository, "my course");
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
	return {
		repository,
		root,
		git,
		write,
		save,
		commit,
		identityFiles,
		identity,
		branch,
		merge,
		ids,
		deletedLesson,
	};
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
});

it.each([
	["uses", [{ "04.prax": page("masks") }]],
	["also used and deleted", [{ "04.prax": page("masks") }, { "04.prax": null }]],
])("merges when one branch used and deleted a file name the other %s", async (_, steps) => {
	const f = await course();
	await f.branch("ours", { "04.prax": page("drums") }, { "04.prax": null });
	const theirs = await f.branch("theirs", ...steps);
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual(theirs);
});

const boxes = page("boxes");
const ladders = page("ladders");
const twoPages = { "02.prax": `${boxes}\n${ladders}` };
const moved = { "03.prax": `${cranes}\n${ladders}` };
const added = { "02.prax": `${boxes}\nAdded.\n` };
const first = `# drums\n\nRoll them.\n\nWords about drums.\n`;
const last = `# drums\n\nWords about drums.\n\nRoll them.\n`;

it("merges a lesson both branches deleted after one had edited it", async () => {
	const f = await course();
	await f.branch("ours", { "02.prax": boxes.replace("Words", "Many words") }, { "02.prax": null });
	const theirs = await f.branch("theirs", { "02.prax": null });
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual(theirs);
});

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
});

it("merges both branches' edits when a lesson was deleted before they split", async () => {
	const f = await course({ "04.prax": page("drums") }, { "04.prax": null });
	const ours = await f.branch("ours", { "01.prax": `${page("apples")}\nWash them.\n` });
	const theirs = await f.branch("theirs", edited);
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual({ ...ours, "03.prax": theirs["03.prax"] });
	expect(await f.deletedLesson(f.started["04.prax"][0])).toMatchObject({
		paths: ["01.prax", "02.prax", "03.prax", "04.prax"],
		statuses: new Set(["retired"]),
	});
});

const gone = { "02.prax": null };
it.each<[string, Changes, Changes, Changes, Changes]>([
	["added a paragraph to it", {}, gone, added, added],
	["removed a paragraph from it", added, gone, { "02.prax": boxes }, { "02.prax": boxes }],
	["added a page to it", {}, gone, twoPages, twoPages],
	["moved a page out of it", twoPages, gone, { ...moved, "02.prax": boxes }, { ...moved, ...gone }],
	[
		"moved a page out of it, then deleted it",
		twoPages,
		gone,
		{ ...moved, ...gone },
		{ ...moved, ...gone },
	],
	[
		"moved a page into it",
		moved,
		gone,
		{ "03.prax": cranes, ...twoPages },
		{ "03.prax": cranes, ...twoPages },
	],
	["renamed it", {}, gone, { ...gone, "05.prax": boxes }, { ...gone, "05.prax": boxes }],
	[
		"renamed it and the author accepts the deletion",
		{},
		gone,
		{ ...gone, "05.prax": boxes },
		{ ...gone, "05.prax": null },
	],
	["left it alone and the author restores it", {}, gone, edited, { ...edited, "02.prax": boxes }],
	[
		"reordered a paragraph deleted from another lesson",
		{ "04.prax": first },
		{ ...gone, "04.prax": page("drums") },
		{ "04.prax": last },
		{ ...gone, "04.prax": last },
	],
])(
	"refuses without writing when one branch deleted a lesson and the other %s",
	async (_, start, ours, theirs, chosen) => {
		const f = await course(start);
		await f.branch("ours", ours);
		await f.branch("theirs", theirs);
		f.merge();
		await f.write(chosen);
		const before = await f.identityFiles();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(3);
		expect(await f.identityFiles()).toEqual(before);
	},
);

it("refuses new IDs for the original wording of a paragraph both branches deleted", async () => {
	const f = await course();
	await f.branch("ours", { "02.prax": boxes.replace("Words", "Many words") }, gone);
	await f.branch("theirs", gone);
	f.merge();
	await f.write({ "03.prax": `${cranes}\nWords about boxes.\n` });
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(3);
	expect(result.stderr).toContain('"Words about boxes."');
});

it("still refuses an edited paragraph both branches deleted when no lesson was deleted", async () => {
	const f = await course(added);
	const without = { "02.prax": "# boxes\n\nAdded.\n" };
	const reworded = { "02.prax": added["02.prax"].replace("Words", "Many words") };
	await f.branch("ours", reworded, without);
	await f.branch("theirs", without);
	f.merge();
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(3);
	expect(result.stderr).toContain('"Many words about boxes."');
});

const three = `${boxes}\nCheck the straps.\n\nLift with your legs.\n`;
const shorter = `${boxes}\nLift with your legs.\n`;
const reordered = `# boxes\n\nCheck the straps.\n\nWords about boxes.\n\nLift with your legs.\n`;

it.each<[string, Changes, Changes, Changes]>([
	["reordered", { "02.prax": three }, { "02.prax": reordered }, { "02.prax": reordered }],
	[
		"moved to another lesson",
		{ "02.prax": three },
		{ "02.prax": shorter, "03.prax": `${cranes}\nCheck the straps.\n` },
		{ "02.prax": shorter, "03.prax": `${cranes}\nCheck the straps.\n` },
	],
	["left alone", { "02.prax": three }, edited, { ...edited, "02.prax": three }],
	[
		"moved with its page to another lesson",
		{ "02.prax": `${shorter}\n# straps\n\nCheck the straps.\n` },
		{ "02.prax": shorter, "03.prax": `${cranes}\n# straps\n\nCheck the straps.\n` },
		{ "02.prax": shorter, "03.prax": `${cranes}\n# straps\n\nCheck the straps.\n` },
	],
])(
	"refuses without writing when one branch deleted a paragraph, the other %s it, and the merge keeps it",
	async (_, start, theirs, chosen) => {
		const f = await course(start);
		await f.branch("ours", { "02.prax": shorter });
		await f.branch("theirs", theirs);
		f.merge();
		await f.write(chosen);
		const before = await f.identityFiles();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(3);
		expect(result.stderr).toContain('"Check the straps."');
		expect(result.stderr).toContain("It was deleted, but the merged course still has its text.");
		expect(await f.identityFiles()).toEqual(before);
	},
);

it("accepts the deletion when the author takes the paragraph out", async () => {
	const f = await course({ "02.prax": three });
	const ours = await f.branch("ours", { "02.prax": shorter });
	await f.branch("theirs", { "02.prax": reordered });
	f.merge();
	await f.write({ "02.prax": shorter });
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect(await f.ids()).toEqual(ours);
});

const choice = (stem: string) => `\n::: choice ${stem}\n(x) Yes\n( ) No\n:::\n`;
const summary = (text: string) => `\n# Summary\n\n${text}\n`;
const slow = { timeout: 20_000 }; // timeout: https://github.com/Praxity/studio/actions/runs/51717245196
const repeated = "\nRead this twice before you start.\n";

it.each<[string, string, string]>([
	["question with the same options", choice("Is the ladder safe?"), choice("Is the hook closed?")],
	["page with the same title", summary("Boxes are heavy."), summary("Cranes swing.")],
	["copy of a repeated paragraph", repeated, repeated],
])(
	"merges when a branch without recorded IDs added another %s",
	async (_, deletedText, addedText) => {
		const f = await course({ "02.prax": boxes + deletedText });
		await f.branch("ours", { "02.prax": boxes });
		f.git("checkout", "-b", "theirs", "base");
		await f.write({ "03.prax": cranes + addedText });
		f.git("commit", "-am", "Without identity init");
		f.merge();
		const result = await f.identity("merge");
		expect(result.exitCode, result.stderr).toBe(0);
		const merged = await f.ids();
		expect(merged).toMatchObject({
			"01.prax": f.original["01.prax"],
			"02.prax": f.original["02.prax"].filter((id) => merged["02.prax"].includes(id)),
		});
		expect(merged["03.prax"]).toEqual(expect.arrayContaining(f.original["03.prax"]));
	},
);

it("merges when a branch without recorded IDs replaced a page the other deleted with one of the same title", async () => {
	const f = await course({ "02.prax": boxes + summary("Boxes are heavy.") });
	await f.branch("ours", { "02.prax": boxes });
	f.git("checkout", "-b", "theirs", "base");
	await f.write(edited);
	f.git("commit", "-am", "Without identity init");
	f.merge();
	await f.write({ "02.prax": boxes + summary("Straps wear out.") });
	const result = await f.identity("merge");
	expect(result.exitCode, result.stderr).toBe(0);
	expect((await f.ids())["02.prax"]).toEqual(
		expect.arrayContaining(f.original["02.prax"].slice(0, 3)),
	);
});

it.each([
	["Theirs, which kept the paragraph", "MERGE_HEAD"],
	["Ours, which deleted it", "HEAD"],
])("finishes a refused merge by the printed steps, taking %s", slow, async (_, source) => {
	const list = "\n- Boots\n- Straps\n";
	const question = choice("Is the ladder safe?");
	const f = await course({ "01.prax": page("apples") + list + question, "02.prax": three });
	const other = join(f.root, "../other");
	const praxity = async (...args: string[]) => {
		const result = await runPraxityCli(args, { appVersion: "test", exportAssetsDir: "unused" });
		expect(result.exitCode, result.stderr).toBe(0);
	};
	const otherIds = async () =>
		(await resolveCourseIdentity(other, { lessonPaths: ["01.prax"] })).identity.sourceMappings.map(
			({ id }) => id,
		);
	const saveOther = async (source: string) => {
		await writeFile(join(other, "01.prax"), source);
		await praxity("identity", "init", other);
		f.git("add", "-A", "..");
		f.git("commit", "-m", "Other course");
		return otherIds();
	};
	await mkdir(other);
	await writeFile(join(other, "course.yaml"), "title: Other\n");
	await saveOther(page("ropes"));
	const ours = await f.branch("ours", { "02.prax": shorter });
	const otherOurs = await saveOther(`${page("ropes")}\nOurs.\n`);
	const theirs = await f.branch("theirs", { "02.prax": reordered });
	const otherTheirs = await saveOther(`${page("ropes")}\nTheirs.\n`);
	f.merge();
	await f.write({ "02.prax": reordered, "notes.txt": "Not in git" });
	const refused = await f.identity("merge");
	expect(refused.exitCode, refused.stderr).toBe(3);
	const printed = [...new Set(refused.stderr.match(/^ {3}\S.+$/gmu))].map((line) => line.trim());
	const commands = printed.filter((line) => line.startsWith("git "));
	expect(commands).toHaveLength(3);
	for (const command of commands)
		f.git(...command.replace("=HEAD", `=${source}`).split(" ").slice(1));
	await writeFile(join(other, "01.prax"), `${page("ropes")}\nOurs.\n\nTheirs.\n`);
	await praxity("identity", "merge", other);
	f.git("add", "../other");
	f.git("commit", "-m", "Merge");
	expect((await otherIds()).sort()).toEqual([...new Set([...otherOurs, ...otherTheirs])].sort());
	expect(f.git("rev-list", "--merges", "--count", "HEAD").trim()).toBe("1");
	expect(await readFile(join(f.root, "notes.txt"), "utf8")).toBe("Not in git");
	const taken = source === "HEAD" ? ours : theirs;
	expect(await f.ids()).toEqual(taken);
	const all = async () => Object.values(await f.ids()).flat();
	const kept = await all();
	await f.write({ "03.prax": `${cranes}\nCheck the hook first.\n` });
	await praxity("identity", "init", f.root);
	expect(await all()).toEqual(expect.arrayContaining(kept));
	const before = await all();
	await f.write({
		"01.prax": page("apples") + list,
		"03.prax": `${cranes}\nCheck the hook first.\n${question}`,
	});
	await praxity("identity", "init", f.root);
	expect((await all()).sort()).toEqual(before.sort());
	await praxity(
		...["edit", f.root, "editSource", "--at", "01.prax#1.2"],
		...["--arg", "text=- Boots\n- Straps\n- Gloves"],
	);
	expect(await all()).toEqual(expect.arrayContaining(before));
	if (source === "HEAD") return;
	const redone = (await f.ids())["02.prax"];
	const edit = printed.find((line) => line.startsWith("praxity edit ")) ?? "";
	await praxity(
		...edit
			.split(" ")
			.slice(1)
			.map((arg) => (arg === "<course>" ? f.root : arg === "'<address>'" ? "02.prax#1.1" : arg)),
	);
	expect(await readFile(join(f.root, "02.prax"), "utf8")).toBe(shorter);
	const left = (await f.ids())["02.prax"];
	expect(left).toEqual(redone.filter((id) => left.includes(id)));
	expect(left).toHaveLength(redone.length - 1);
});

describe("a second copy of a deleted page from a branch without recorded IDs", () => {
	const instruction = "Answer each question, then press Check.\n";
	const practice = (stem: string) => `\n# Practice\n\n${instruction}${choice(stem)}`;
	const first = practice("Is the ladder safe?");
	const second = practice("Is the hook closed?");

	let refusal: ReturnType<typeof refuse> | undefined;

	async function refuse() {
		const f = await course({ "02.prax": boxes + first });
		const ours = await f.branch("ours", { "02.prax": boxes });
		f.git("checkout", "-b", "theirs", "base");
		await f.write({ "02.prax": boxes + first + second });
		f.git("commit", "-am", "Without identity init");
		f.merge();
		await f.write({ "02.prax": boxes + second });
		const refused = await f.identity("merge");
		expect(refused.exitCode, refused.stderr).toBe(3);
		expect(refused.stderr).toContain(JSON.stringify(instruction.trim()));
		const repository = await newFolder();
		setupRoots.push(repository);
		await cp(f.repository, repository, { recursive: true });
		return { repository, ours, refused };
	}

	async function refusedMerge() {
		refusal ??= refuse();
		const { repository, ours, refused } = await refusal;
		const f = await copyOf(repository);
		const pass = async (step: string) => {
			const result = await f.identity(step);
			expect(result.exitCode, result.stderr).toBe(0);
		};
		const restore = (source: string) => {
			for (const command of new Set(refused.stderr.match(/^ {3}git .+$/gmu)))
				f.git(...command.trim().replace("=HEAD", `=${source}`).split(" ").slice(1));
			f.git("commit", "-m", "Merge");
		};
		const keepsEveryId = async () => {
			const merged = await f.ids();
			expect(merged).toEqual({
				...ours,
				"02.prax": expect.arrayContaining(ours["02.prax"]),
			});
			expect(await readFile(join(f.root, "02.prax"), "utf8")).toBe(boxes + second);
		};
		return { ...f, refused, pass, restore, keepsEveryId };
	}

	it("keeps every ID by the printed sentence about a new copy", slow, async () => {
		const f = await refusedMerge();
		const sentence = f.refused.stderr.split("\n").find((line) => line.includes("a new copy")) ?? "";
		const steps = [...sentence.matchAll(/praxity identity (\w+) <course>/gu)].map(
			([, step]) => step,
		);
		expect(steps).toEqual(["merge", "init"]);
		await f.write({ "02.prax": boxes + second.replace(`${instruction}\n`, "") });
		await f.pass(steps[0]);
		await f.write({ "02.prax": boxes + second });
		await f.pass(steps[1]);
		await f.keepsEveryId();
	});

	it("keeps every ID by the printed steps, taking Ours", async () => {
		const f = await refusedMerge();
		f.restore("HEAD");
		await f.write({ "02.prax": boxes + second });
		await f.pass("init");
		await f.keepsEveryId();
	});

	it("keeps every ID by the printed steps, taking Theirs", async () => {
		const f = await refusedMerge();
		f.restore("MERGE_HEAD");
		const repeated = await f.identity("init");
		expect(repeated.exitCode).toBe(1);
		expect(repeated.stderr).toContain("Change or remove the extra copy");
		await f.write({ "02.prax": boxes + first });
		await f.pass("init");
		const deletion = await runPraxityCli(["edit", f.root, "deletePage", "--at", "02.prax#2"], {
			appVersion: "test",
			exportAssetsDir: "unused",
		});
		expect(deletion.exitCode, deletion.stderr).toBe(0);
		await f.write({ "02.prax": boxes + second });
		await f.pass("init");
		await f.keepsEveryId();
	});
});
