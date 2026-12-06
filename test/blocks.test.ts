import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import {
	collectCodeTexts,
	findFences,
	HOVER_START,
	LABEL,
	normalizeCode,
	placeLabel,
} from "../blocks.ts";

test("collectCodeTexts reads nested code tokens in document order", () => {
	const tokens = [
		{ type: "paragraph", tokens: [{ type: "code", text: "inline" }] },
		{ type: "code", text: "first" },
		{ type: "list", items: [{ tokens: [{ type: "code", text: "nested" }] }, { type: "code", text: "second" }] },
	];
	assert.deepEqual(collectCodeTexts(tokens), ["inline", "first", "nested", "second"]);
});

test("findFences reports every fenced block and ignores quotes and inline code", () => {
	const lines = [
		"Text with `inline` code",
		"```bash",
		"command",
		"```",
		"│ ```js",
		"│ const a = 1;",
		"│ ```",
		"```",
	];
	assert.deepEqual(findFences(lines), [
		{ openLine: 1, closeLine: 3 },
		{ openLine: 4, closeLine: 6 },
	]);
	assert.deepEqual(findFences(["```js", "const a = 1;"]), []);
});

test("normalizeCode expands tabs, drops trailing spaces and the common indent", () => {
	assert.equal(normalizeCode("\t\tgh pr merge\n\t# note  \n"), "   gh pr merge\n# note");
	assert.equal(normalizeCode("a    b\nc"), "a    b\nc");
	assert.equal(normalizeCode("   one\n   two\n"), "one\ntwo");
});

test("placeLabel appends the label in the trailing padding and reports its columns", () => {
	const line = "   gh pr ready 1" + " ".repeat(9);
	const placement = placeLabel(line, LABEL, visibleWidth, false);
	assert.ok(placement);
	assert.equal(visibleWidth(placement.line), visibleWidth(line));
	assert.equal(placement.line, "   gh pr ready 1[copy]" + " ".repeat(3));
	assert.equal(visibleWidth(placement.line.slice(0, placement.start)), 16);
	assert.equal(placement.end - placement.start, LABEL.length);
});

test("placeLabel highlights the label on hover and leaves the visible text untouched", () => {
	const line = "code" + " ".repeat(20);
	const plain = placeLabel(line, LABEL, visibleWidth, false);
	const hovered = placeLabel(line, LABEL, visibleWidth, true);
	assert.ok(plain && hovered);
	assert.equal(stripTerminalSequences(hovered.line), plain.line);
	assert.ok(hovered.line.startsWith(HOVER_START) === false);
	assert.notEqual(hovered.line, plain.line);
	assert.equal(hovered.start, plain.start);
	assert.equal(hovered.end, plain.end);
});

test("placeLabel refuses lines without room for the label", () => {
	assert.equal(placeLabel("code" + " ".repeat(3), LABEL, visibleWidth, false), undefined);
});
