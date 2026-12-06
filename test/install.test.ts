import { test } from "node:test";
import assert from "node:assert/strict";
import { Markdown, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { installCodeCopy } from "../index.ts";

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

function createTui(mode: string) {
	const renders: number[] = [];
	return {
		mode,
		requestRender: () => renders.push(1),
		renders,
	};
}

test("installCodeCopy does nothing outside fullscreen mode", () => {
	const tui = createTui("regular");
	const dispose = installCodeCopy(tui as never, async () => {}, () => {});
	const component = new Markdown(source, 1, 0, theme);
	const lines = component.render(60);
	assert.equal(lines.some((line) => stripTerminalSequences(line).includes("[copy]")), false);
	dispose();
});

test("every fenced block gets a copy label on its closing fence", () => {
	const tui = createTui("fullscreen");
	const dispose = installCodeCopy(tui as never, async () => {}, () => {});
	const component = new Markdown(source, 1, 0, theme);
	const lines = component.render(60);
	const labels = lines.filter((line) => stripTerminalSequences(line).includes("[copy]"));
	assert.equal(labels.length, 2);
	assert.ok(labels.every((line) => stripTerminalSequences(line).trim().endsWith("```[copy]") || stripTerminalSequences(line).includes("```[copy]")));
	assert.ok(lines.every((line) => visibleWidth(line) === 60));
	dispose();
});

test("clicking a copy label copies that block with tabs expanded and padding dropped", async () => {
	const tui = createTui("fullscreen");
	const copied: string[] = [];
	const notices: Array<[string, boolean]> = [];
	const dispose = installCodeCopy(
		tui as never,
		async (text) => {
			copied.push(text);
		},
		(message, isError) => notices.push([message, isError]),
	);
	const component = new Markdown(source, 1, 0, theme);
	const lines = component.render(60).map(stripTerminalSequences);
	const labelLine = lines.findIndex((line) => line.includes("```[copy]"));
	assert.ok(labelLine >= 0);
	const start = lines[labelLine]!.indexOf("[copy]");
	const hit = { type: "press", button: "left", x: start, y: labelLine, width: 60 };
	(component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse(hit);
	(component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse({ ...hit, type: "click" });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, ["   gh pr ready 1 && gh pr merge 1 --squash --delete-branch\n# then rebase"]);
	assert.deepEqual(notices, [["Copied 2 lines", false]]);
	void tui;
	dispose();
});

test("hovering repaints only the label and a second click on another block copies that block", async () => {
	const tui = createTui("fullscreen");
	const copied: string[] = [];
	const dispose = installCodeCopy(tui as never, async (text) => void copied.push(text), () => {});
	const component = new Markdown(source, 1, 0, theme);
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	const lines = component.render(60).map(stripTerminalSequences);
	const second = lines.reduce<number>((found, line, index) => (line.includes("[copy]") ? index : found), 0);
	const start = lines[second]!.indexOf("[copy]");
	handle({ type: "move", button: "left", x: start, y: second, width: 60 });
	assert.ok(component.render(60)[second]!.includes("\x1b[7m"));
	handle({ type: "press", button: "left", x: start, y: second, width: 60 });
	handle({ type: "click", button: "left", x: start, y: second, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.deepEqual(copied, ["const a = 1;"]);
	dispose();
});

test("disposing restores the untouched Markdown renderer", () => {
	const tui = createTui("fullscreen");
	const dispose = installCodeCopy(tui as never, async () => {}, () => {});
	const component = new Markdown(source, 1, 0, theme);
	assert.ok(component.render(60).some((line) => line.includes("[copy]")));
	dispose();
	const after = new Markdown(source, 1, 0, theme);
	assert.equal(after.render(60).some((line) => line.includes("[copy]")), false);
	assert.equal(component.render(60).some((line) => line.includes("[copy]")), false);
});

test("decorating survives a backgrounded code block whose lines carry colors", async () => {
	const tui = createTui("fullscreen");
	const copied: string[] = [];
	const dispose = installCodeCopy(tui as never, async (text) => void copied.push(text), () => {});
	const component = new Markdown(source, 1, 0, theme);
	const lines = component.render(60);
	const labels = lines.reduce<number[]>((all, line, index) => (line.includes("[copy]") ? [...all, index] : all), []);
	assert.equal(labels.length, 2);
	const start = stripTerminalSequences(lines[labels[0]!]!).indexOf("[copy]");
	const handle = (component as unknown as { handleMouse: (event: unknown) => unknown }).handleMouse.bind(component);
	handle({ type: "press", button: "left", x: start, y: labels[0]!, width: 60 });
	handle({ type: "click", button: "left", x: start, y: labels[0]!, width: 60 });
	await new Promise((resolve) => setTimeout(resolve, 0));
	assert.equal(copied.length, 1);
	assert.ok(copied[0]!.includes("gh pr ready 1 && gh pr merge 1 --squash --delete-branch"));
	dispose();
});
