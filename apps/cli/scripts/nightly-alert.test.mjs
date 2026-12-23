import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { workflowFunction } from "./ci-test-support.mjs";

const workflow = parse(
	readFileSync(new URL("../../../.github/workflows/nightly-alert.yml", import.meta.url), "utf8"),
);
const job = workflow.jobs.alert;
const url = "https://github.com/fixture/studio/actions/runs/42";
const passed = { name: "changes", conclusion: "success" };
const failed = { name: "Test 2/4", conclusion: "failure" };

function report({ issue = "", runId = "42", ...run } = {}) {
	const result = spawnSync(
		"/bin/bash",
		[
			"--noprofile",
			"--norc",
			"-e",
			"-o",
			"pipefail",
			"-c",
			`gh() {
	case "$1 $2" in
		"run view") printf '%s' "$TEST_RUN" ;;
		"issue list") printf '%s' "$TEST_ISSUE" ;;
		*) printf '[%s]' "$@"; printf '\\n' ;;
	esac
}
${job.steps[0].run}`,
		],
		{
			encoding: "utf8",
			env: {
				...process.env,
				LABEL: job.steps[0].env.LABEL,
				RUN_ID: runId,
				TEST_ISSUE: issue,
				TEST_RUN: JSON.stringify({
					event: "schedule",
					status: "completed",
					conclusion: "failure",
					createdAt: "2026-12-17T06:00:00Z",
					jobs: [passed, failed],
					url,
					...run,
				}),
			},
		},
	);
	assert.equal(result.error, undefined);
	return result;
}
const linux = { skip: process.platform !== "linux" };

test("only finished nightly runs and manual requests start the alert", () => {
	const starts = workflowFunction("github", `return (${job.if});`);
	const github = (event_name, event) => ({ repository: "fixture/studio", event_name, event });
	assert.deepEqual(workflow.on.workflow_run, {
		workflows: ["CI"],
		types: ["completed"],
		branches: ["main"],
	});
	assert.equal(starts(github("workflow_run", { workflow_run: { event: "schedule" } })), true);
	assert.equal(starts(github("workflow_dispatch", {})), true);
	for (const event of ["pull_request", "workflow_dispatch", "push"])
		assert.equal(starts(github("workflow_run", { workflow_run: { event } })), false, event);
});

test("the alert holds only its two permissions and runs no repository code", () => {
	assert.deepEqual(workflow.permissions, { actions: "read", issues: "write" });
	assert.equal(job.permissions, undefined);
	assert.equal(job.steps.length, 1);
	assert.equal(job.steps[0].uses, undefined);
	assert.doesNotMatch(job.steps[0].run, /\$\{\{/);
});

test("a run that did not pass opens one assigned issue naming the failed jobs", linux, () => {
	for (const conclusion of ["failure", "timed_out", "cancelled", "startup_failure"]) {
		const { status, stdout, stderr } = report({ conclusion });
		assert.equal(status, 0, stderr);
		assert.match(stdout, /^\[label\]\[create\]\[nightly-failure\]\[--force\]/);
		assert.match(
			stdout,
			/\[issue\]\[create\]\[--title\]\[Nightly CI run on main did not pass\]\[--label\]\[nightly-failure\]\[--assignee\]\[aharlap\]/,
		);
		assert.ok(stdout.includes(`\`${conclusion}\`: ${url}`));
		assert.ok(stdout.includes("\n- `Test 2/4`: failure\n"));
		assert.doesNotMatch(stdout, /changes/);
	}
});

test("a run without jobs still opens an issue", linux, () => {
	const { stdout } = report({ conclusion: "startup_failure", jobs: [] });
	assert.match(stdout, /\[issue\]\[create\]/);
	assert.match(stdout, /\n- None listed\. /);
});

test("another failure comments on the open issue", linux, () => {
	const { status, stdout, stderr } = report({ issue: "7" });
	assert.equal(status, 0, stderr);
	assert.match(stdout, /^\[issue\]\[comment\]\[7\]\[--body\]/);
	assert.ok(stdout.includes("- `Test 2/4`: failure"));
	assert.doesNotMatch(stdout, /\[create\]/);
});

test("a passing run closes the open issue, or does nothing without one", linux, () => {
	const run = { conclusion: "success", jobs: [passed] };
	assert.equal(
		report({ ...run, issue: "7" }).stdout,
		`[issue][close][7][--comment][The CI run started at 2026-12-17T06:00:00Z passed: ${url}]\n`,
	);
	assert.equal(report(run).stdout, "Run 42 passed and no nightly issue is open.\n");
});

test("skipped runs change nothing", linux, () => {
	assert.equal(
		report({ conclusion: "skipped", issue: "7" }).stdout,
		"Run 42 ended as skipped. Nothing to report.\n",
	);
});

test("pull request runs, unfinished runs and malformed IDs are refused", linux, () => {
	for (const [run, message] of [
		[{ event: "pull_request" }, /Only scheduled and manual CI runs/],
		[{ status: "in_progress", conclusion: "" }, /has not finished/],
		[{ runId: "--web" }, /must be a number/],
	]) {
		const { status, stdout } = report({ ...run, issue: "7" });
		assert.equal(status, 1);
		assert.match(stdout, message);
		assert.doesNotMatch(stdout, /\[issue\]/);
	}
});
