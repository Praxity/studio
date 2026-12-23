export function joinEarlyAnswer(saved: string, typed: string): string {
	if (!typed.trim() || saved === typed) return saved || typed;
	return saved.trim() ? `${saved}\n\n${typed}` : typed;
}

export function setAnswerKeepingCaret(answer: HTMLTextAreaElement, value: string): void {
	const start = answer.value.length - answer.selectionStart;
	const end = answer.value.length - answer.selectionEnd;
	const focused = answer.ownerDocument.activeElement === answer;
	answer.value = value;
	if (focused)
		answer.setSelectionRange(Math.max(0, value.length - start), Math.max(0, value.length - end));
}
