import { test } from "node:test";
import assert from "node:assert/strict";
import { Markdown, visibleWidth, stripTerminalSequences } from "@earendil-works/pi-tui";
import { installCodeCopy, type FrameStyles } from "../index.ts";
import { FRAME, LABEL } from "../blocks.ts";

const theme = {
	heading: (text: string) => text,
	link: (text: string) => text,
	linkUrl: (text: string) => text,
	code: (text: string) => text,
	codeBlock: (text: string) => text,
	codeBlockBorder: (text: string) => text,
	quote: (text: string) => text,
	quoteBorder: (text: string) => text,
	hr: (text: string) => text,
	listBullet: (text: string) => text,
	bold: (text: string) => text,
	italic: (text: string) => text,
	strikethrough: (text: string) => text,
	underline: (text: string) => text,
	codeBlockIndent: "  ",
};

const styles: FrameStyles = {
	frame: (text) => text,
	lang: (text) => text,
	button: (text) => text,
	buttonHovered: (text) => `\x1b[7m${text}\x1b[27m`,
};

const source = [
	"Run this:",
	"",
	"```bash",
	"\tgh pr ready 1 && gh pr merge 1 --squash --delete-branch   ",
	"# then rebase",
	"```",
	"",
	"```js",
	"const a = 1;",
	"```",
].join("\n");

const single = "```bash\ngh pr ready 1 && gh pr merge 1 --squash --delete-branch\n```";

function createTui(mode: string) {
	return { mode, requestRender: () => {} };
}

function plainLines(component: Markdown, width: number): string[] {
	return component.render(width).map(stripTerminalSequences);
}

function buttonColumn(lines: string[], headerLine: number): number {
	return lines[headerLine]!.indexOf("⧉");
}

test("installCodeCopy does nothing outside fullscreen mode", () => {
	const dispose = installCodeCopy(createTui("regular") as never, styles, async () => {}, () => {});
	const lines = plainLines(new Markdown(single, 1, 0, theme), 60);
	assert.equal(lines.some((line) => line.includes(LABEL)), false);
	dispose();
});

test("every fenced block becomes a card with a button on its header", () => {
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async () => {}, () => {});
	const lines = plainLines(new Markdown(source, 1, 0, theme), 60);
	const headers = lines.reduce<number[]>((all, line, index) => (line.includes(LABEL) ? [...all, index] : all), []);
	assert.equal(headers.length, 2);
	assert.ok(lines[headers[0]!]!.includes("bash"));
	assert.ok(lines[headers[1]!]!.includes("js"));
	assert.ok(lines.every((line) => line.length > 0));
	dispose();
});

test("the card grows by two lines and keeps the code text intact", () => {
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async () => {}, () => {});
	const component = new Markdown(single, 1, 0, theme);
	const lines = plainLines(component, 80);
	const body = lines.filter((line) => line.includes("gh pr ready") && !line.includes("⧉"));
	assert.equal(body.length, 1);
	assert.ok(body[0]!.includes("gh pr ready 1 && gh pr merge 1 --squash --delete-branch"));
	assert.ok(lines[0]!.startsWith(FRAME.topLeft));
	assert.ok(lines.at(-1)!.startsWith(FRAME.bottomLeft));
	dispose();
});

test("every rendered line measures exactly the width at any card width", () => {
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async () => {}, () => {});
	for (const width of [100, 80, 60, 44, 30]) {
		const component = new Markdown(source, 1, 0, theme);
		for (const line of component.render(width)) {
			assert.equal(visibleWidth(line), width, `width ${width}: ${JSON.stringify(stripTerminalSequences(line))}`);
		}
	}
	dispose();
});

test("clicking the button copies that block with tabs expanded and padding dropped", async () => {
	const copied: string[] = [];
	const notices: Array<[string, boolean]> = [];
	const dispose = installCodeCopy(
		createTui("fullscreen") as never,
		styles,
		async (text) => void copied.push(text),
		(message, isError) => notices.push([message, isError]),
	);
	const component = new Markdown(source, 1, 0, theme);
	const lines = plainLines(component, 60);
	const header = lines.findIndex((line) => line.includes(LABEL));
	const column = buttonColumn(lines, header);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	handle({ type: "press", button: "left", x: column, y: header, width: 60 });
	handle({ type: "click", button: "left", x: column, y: header, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, ["   gh pr ready 1 && gh pr merge 1 --squash --delete-branch\n# then rebase"]);
	assert.deepEqual(notices, [["Copied 2 lines", false]]);
	dispose();
});

test("hovering repaints only the button, and each block copies its own code", async () => {
	const copied: string[] = [];
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async (text) => void copied.push(text), () => {});
	const component = new Markdown(source, 1, 0, theme);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	const lines = plainLines(component, 60);
	const headers = lines.reduce<number[]>((all, line, index) => (line.includes(LABEL) ? [...all, index] : all), []);
	const second = headers[1]!;
	const column = buttonColumn(lines, second);
	handle({ type: "move", button: "left", x: column, y: second, width: 60 });
	const hovered = component.render(60)[second]!;
	assert.ok(hovered.includes("\x1b[7m"));
	assert.ok(!component.render(60)[headers[0]!]!.includes("\x1b[7m"));
	handle({ type: "press", button: "left", x: column, y: second, width: 60 });
	handle({ type: "click", button: "left", x: column, y: second, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, ["const a = 1;"]);
	dispose();
});

test("a click away from the button does not copy", async () => {
	const copied: string[] = [];
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async (text) => void copied.push(text), () => {});
	const component = new Markdown(single, 1, 0, theme);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	handle({ type: "press", button: "left", x: 5, y: 0, width: 60 });
	handle({ type: "click", button: "left", x: 5, y: 0, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, []);
	dispose();
});

test("pressing one block's button and releasing on another copies nothing", async () => {
	const copied: string[] = [];
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async (text) => void copied.push(text), () => {});
	const component = new Markdown(source, 1, 0, theme);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	const lines = plainLines(component, 60);
	const headers = lines.reduce<number[]>((all, line, index) => (line.includes(LABEL) ? [...all, index] : all), []);
	const first = { line: headers[0]!, column: buttonColumn(lines, headers[0]!) };
	const second = { line: headers[1]!, column: buttonColumn(lines, headers[1]!) };
	handle({ type: "press", button: "left", x: first.column, y: first.line, width: 60 });
	handle({ type: "click", button: "left", x: second.column, y: second.line, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, []);
	dispose();
});

test("a resize between press and release still copies the pressed block", async () => {
	const copied: string[] = [];
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async (text) => void copied.push(text), () => {});
	const component = new Markdown(single, 1, 0, theme);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	const wide = plainLines(component, 80);
	handle({ type: "press", button: "left", x: buttonColumn(wide, 0), y: 0, width: 80 });
	const narrow = plainLines(component, 40);
	handle({ type: "click", button: "left", x: buttonColumn(narrow, 0), y: 0, width: 40 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, ["gh pr ready 1 && gh pr merge 1 --squash --delete-branch"]);
	dispose();
});

test("repeated renders register each component once", () => {
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async () => {}, () => {});
	const component = new Markdown(single, 1, 0, theme);
	for (let index = 0; index < 100; index += 1) component.render(60);
	const patch = (Markdown.prototype as unknown as Record<symbol, { touched: Set<unknown> }>)[
		Symbol.for("pi.code-copy.patch")
	];
	assert.equal(patch!.touched.size, 1);
	dispose();
});

test("disposing restores the untouched Markdown renderer", () => {
	const dispose = installCodeCopy(createTui("fullscreen") as never, styles, async () => {}, () => {});
	const component = new Markdown(single, 1, 0, theme);
	assert.ok(plainLines(component, 60).some((line) => line.includes(LABEL)));
	dispose();
	assert.equal(plainLines(new Markdown(single, 1, 0, theme), 60).some((line) => line.includes(LABEL)), false);
	assert.equal(plainLines(component, 60).some((line) => line.includes(LABEL)), false);
});
