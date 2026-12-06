import { test } from "node:test";
import assert from "node:assert/strict";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import {
	buildFooter,
	buildHeader,
	collectCodeTexts,
	decorateFence,
	findFences,
	frameBodyLine,
	FRAME,
	LABEL,
	normalizeCode,
} from "../blocks.ts";

const plainPaint = {
	frame: (text: string) => text,
	lang: (text: string) => text,
	button: (text: string, hovered: boolean) => (hovered ? `\x1b[7m${text}\x1b[27m` : text),
};

const paint = { frame: (t: string) => t, lang: (t: string) => t, button: (t: string) => t };

test("findFences records the language and ignores inline code and quotes", () => {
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
		{ openLine: 1, closeLine: 3, lang: "bash" },
		{ openLine: 4, closeLine: 6, lang: "js" },
	]);
	assert.deepEqual(findFences(["```js", "const a = 1;"]), []);
});

test("findFences only reads text after terminal sequences are stripped", () => {
	const red = (text: string) => `\x1b[31m${text}\x1b[39m`;
	const lines = [red("```bash"), red("cmd"), red("```")];
	assert.deepEqual(findFences(lines), []);
	assert.deepEqual(findFences(lines, stripTerminalSequences), [{ openLine: 0, closeLine: 2, lang: "bash" }]);
});

test("collectCodeTexts reads nested code tokens in document order", () => {
	const tokens = [
		{ type: "paragraph", tokens: [{ type: "code", text: "inline" }] },
		{ type: "code", text: "first" },
		{ type: "list", items: [{ tokens: [{ type: "code", text: "nested" }] }, { type: "code", text: "second" }] },
	];
	assert.deepEqual(collectCodeTexts(tokens), ["inline", "first", "nested", "second"]);
});

test("normalizeCode expands tabs, drops trailing spaces and the common indent", () => {
	assert.equal(normalizeCode("\t\tgh pr merge\n\t# note  \n"), "   gh pr merge\n# note");
	assert.equal(normalizeCode("   one\n   two\n"), "one\ntwo");
	assert.equal(normalizeCode("a    b\nc"), "a    b\nc");
});

test("the header carries language and button and is exactly as wide as asked", () => {
	for (const width of [80, 60, 41, 26, 20]) {
		const header = buildHeader(width, "bash", LABEL, visibleWidth, paint, false);
		if (!header) continue;
		assert.equal(visibleWidth(header.line), width, `width ${width}`);
		assert.ok(header.line.startsWith(FRAME.topLeft));
		assert.ok(header.line.endsWith(FRAME.topRight));
		assert.ok(header.line.includes(LABEL));
		assert.equal(header.line.slice(header.button.start, header.button.end), ` ${LABEL} `);
	}
});

test("the header drops the language before it drops the button", () => {
	const wide = buildHeader(60, "bash", LABEL, visibleWidth, paint, false);
	assert.ok(wide?.line.includes("bash"));
	const narrow = buildHeader(18, "bash", LABEL, visibleWidth, paint, false);
	assert.ok(narrow);
	assert.equal(narrow.line.includes("bash"), false);
	assert.ok(narrow.line.includes(LABEL));
	assert.equal(visibleWidth(narrow.line), 18);
	assert.equal(buildHeader(10, "bash", LABEL, visibleWidth, paint, false), undefined);
});

test("hovering repaints only the button and keeps the button columns", () => {
	const plain = buildHeader(50, "bash", LABEL, visibleWidth, plainPaint, false)!;
	const hovered = buildHeader(50, "bash", LABEL, visibleWidth, plainPaint, true)!;
	assert.deepEqual(hovered.button, plain.button);
	assert.equal(visibleWidth(hovered.line), visibleWidth(plain.line));
	assert.equal(stripTerminalSequences(hovered.line), stripTerminalSequences(plain.line));
	assert.equal(hovered.line.slice(0, hovered.button.start), plain.line.slice(0, plain.button.start));
	assert.notEqual(hovered.line, plain.line);
});

test("the footer and every body line measure exactly the card width", () => {
	const width = 44;
	assert.equal(visibleWidth(buildFooter(width, visibleWidth, paint)), width);
	const body = ["  gh pr merge --squash".padEnd(width), " --delete-branch".padEnd(width)];
	assert.ok(body.every((line) => visibleWidth(line) === width));
	for (const line of body) {
		const framed = frameBodyLine(line, width, visibleWidth, paint);
		assert.equal(visibleWidth(framed), width);
		assert.ok(framed.startsWith(FRAME.vertical));
		assert.ok(framed.endsWith(FRAME.vertical));
	}
});

test("a body line that already fills the width keeps its text instead of losing a column", () => {
	const width = 20;
	const tight = "x".repeat(width);
	const framed = frameBodyLine(tight, width, visibleWidth, paint);
	assert.equal(visibleWidth(framed), width);
	assert.equal(stripTerminalSequences(framed).includes("x".repeat(width)), true);
});

test("decorateFence frames the whole block and reports the copied code", () => {
	const lines = ["```bash", "  gh pr ready 1".padEnd(40), "  # note".padEnd(40), "```"];
	const card = decorateFence(lines, { openLine: 0, closeLine: 3, lang: "bash" }, "\tgh pr ready 1\n# note\n", LABEL, visibleWidth, paint, false, 40);
	assert.ok(card);
	assert.equal(card.code, "   gh pr ready 1\n# note");
	assert.equal(lines.length, 4);
	for (const line of lines) assert.equal(visibleWidth(line), 40);
	assert.ok(lines[0]!.includes("bash"));
	assert.ok(lines[0]!.includes(LABEL));
	assert.equal(lines[3], FRAME.bottomLeft + FRAME.horizontal.repeat(38) + FRAME.bottomRight);
	assert.equal(card.button.line, 0);
});

test("a card that cannot fit its header is left untouched", () => {
	const lines = ["```bash", "cmd", "```"];
	const before = [...lines];
	const card = decorateFence(lines, { openLine: 0, closeLine: 2, lang: "bash" }, "cmd", LABEL, visibleWidth, paint, false, 8);
	assert.equal(card, undefined);
	assert.deepEqual(lines, before);
});

test("the plain paint leaves every line free of escape codes", () => {
	const lines = ["```bash", "cmd", "```"];
	decorateFence(lines, { openLine: 0, closeLine: 2, lang: "bash" }, "cmd", LABEL, visibleWidth, plainPaint, false, 40);
	assert.ok(lines.every((line) => !line.includes("\x1b")));
});
