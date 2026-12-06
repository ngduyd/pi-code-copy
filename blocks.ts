export const LABEL = "[copy]";

export const HOVER_START = "\x1b[7m";

export const HOVER_END = "\x1b[27m";

export const TAB_WIDTH = 3;

export function collectCodeTexts(tokens: unknown, out: string[] = []): string[] {
	if (!Array.isArray(tokens)) return out;
	for (const token of tokens) {
		if (!token || typeof token !== "object") continue;
		const typed = token as { type?: string; text?: string; tokens?: unknown; items?: unknown };
		if (typed.type === "code" && typeof typed.text === "string") out.push(typed.text);
		collectCodeTexts(typed.tokens, out);
		collectCodeTexts(typed.items, out);
	}
	return out;
}

export interface Fence {
	openLine: number;
	closeLine: number;
}

export function findFences(lines: readonly string[], plain: (line: string) => string = (line) => line): Fence[] {
	const fences: Fence[] = [];
	let openLine = -1;
	for (let line = 0; line < lines.length; line++) {
		const text = plain(lines[line] ?? "").replace(/^[\s│┃║]*/, "").trim();
		if (openLine < 0) {
			if (text.startsWith("```")) openLine = line;
			continue;
		}
		if (text === "```") {
			fences.push({ openLine, closeLine: line });
			openLine = -1;
		}
	}
	return fences;
}

function commonIndent(lines: readonly string[]): string {
	const indents = lines.filter((line) => line.trim().length > 0).map((line) => /^ +/.exec(line)?.[0] ?? "");
	if (indents.length === 0) return "";
	let prefix = indents[0]!;
	for (const indent of indents) {
		let index = 0;
		while (index < prefix.length && index < indent.length && prefix[index] === indent[index]) index++;
		prefix = prefix.slice(0, index);
	}
	return prefix;
}

export function normalizeCode(text: string): string {
	const expanded = text.replace(/\t/g, " ".repeat(TAB_WIDTH));
	const lines = expanded.split("\n").map((line) => line.replace(/ +$/, ""));
	const indent = commonIndent(lines);
	return lines
		.map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
		.join("\n")
		.replace(/\n+$/, "");
}

export interface Placement {
	line: string;
	start: number;
	end: number;
}

export function placeLabel(
	line: string,
	label: string,
	measure: (text: string) => number,
	hovered: boolean,
): Placement | undefined {
	const content = line.replace(/ +$/, "");
	const trailing = measure(line) - measure(content);
	const width = measure(label);
	if (trailing < width) return undefined;
	const start = measure(content);
	return {
		line: content + (hovered ? HOVER_START + label + HOVER_END : label) + " ".repeat(trailing - width),
		start,
		end: start + width,
	};
}
