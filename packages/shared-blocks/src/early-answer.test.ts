// @vitest-environment jsdom
import { expect, it } from "vitest";
import { joinEarlyAnswer, setAnswerKeepingCaret } from "./early-answer";

it.each([
	["Saved words", "New words", "Saved words\n\nNew words"],
	["Saved words", "", "Saved words"],
	["Saved words", " \n", "Saved words"],
	["", "New words", "New words"],
	["  ", "New words", "New words"],
	["Same words", "Same words", "Same words"],
	["", "", ""],
])("joins saved %j and typed %j", (saved, typed, joined) => {
	expect(joinEarlyAnswer(saved, { typed })).toBe(joined);
});

it.each([
	["Saved words", "Saved words, and more", "Saved words, and more"],
	["Saved words", "Saved", "Saved"],
	["Saved words", "", "Saved words"],
	["Newer words", "Saved words!", "Newer words\n\nSaved words!"],
])("doesn't join %j to itself when the learner edits the text put back", (saved, typed, joined) => {
	expect(joinEarlyAnswer(saved, { typed, refilled: "Saved words" })).toBe(joined);
});

it("keeps the caret and selection on the words the learner typed", () => {
	document.body.innerHTML = "<textarea>New words</textarea>";
	const answer = document.querySelector("textarea") as HTMLTextAreaElement;
	answer.focus();
	answer.setSelectionRange(4, 9);
	setAnswerKeepingCaret(answer, "Saved words\n\nNew words");
	expect(answer.value.slice(answer.selectionStart, answer.selectionEnd)).toBe("words");
	setAnswerKeepingCaret(answer, "");
	expect([answer.selectionStart, answer.selectionEnd]).toEqual([0, 0]);
});
