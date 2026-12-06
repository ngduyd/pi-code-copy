export const LABEL = "⧉ copy";

export const HOVER_START = "\x1b[7m";

export const HOVER_END = "\x1b[27m";

export const TAB_WIDTH = 3;

export const FRAME = {
	topLeft: "╭",
	topRight: "╮",
	bottomLeft: "╰",
	bottomRight: "╯",
	horizontal: "─",
	vertical: "│",
};

export interface Fence {
	openLine: number;
	closeLine: number;
	lang: string;
}

export interface Button {
	line: number;
	start: number;
	end: number;
}

export interface Card {
	openLine: number;
	closeLine: number;
	button: Button;
	code: string;
}

function unquote(line: string): string {
	return line.replace(/^[\s│┃║]*/, "").trim();
}

export function findFences(lines: readonly string[], plain: (line: string) => string = (line) => line): Fence[] {
	const fences: Fence[] = [];
	let openLine = -1;
	let lang = "";
	for (let line = 0; line < lines.length; line++) {
		const text = unquote(plain(lines[line] ?? ""));
		if (openLine < 0) {
			if (!text.startsWith("```")) continue;
			openLine = line;
			lang = text.slice(3).trim();
			continue;
		}
		if (text === "```") {
			fences.push({ openLine, closeLine: line, lang });
			openLine = -1;
			lang = "";
		}
	}
	return fences;
}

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

export interface Paint {
	frame: (text: string) => string;
	lang: (text: string) => string;
	button: (text: string, hovered: boolean) => string;
}

export function buildHeader(
	width: number,
	lang: string,
	label: string,
	measure: (text: string) => number,
	paint: Paint,
	hovered: boolean,
): { line: string; button: Button } | undefined {
	if (width < 8) return undefined;
	const left = FRAME.topLeft + FRAME.horizontal;
	const right = FRAME.horizontal + FRAME.topRight;
	const buttonText = ` ${label} `;
	const langText = lang ? ` ${lang} ` : "";
	const fixed = measure(left) + measure(right) + measure(buttonText);
	if (fixed > width) return undefined;
	const showLang = langText.length > 0 && fixed + measure(langText) + 1 <= width;
	const fill = width - fixed - (showLang ? measure(langText) : 0);
	const buttonStart = measure(left) + (showLang ? measure(langText) : 0) + fill;
	const line = [
		paint.frame(left),
		showLang ? paint.lang(langText) : "",
		paint.frame(FRAME.horizontal.repeat(fill)),
		paint.button(buttonText, hovered),
		paint.frame(right),
	].join("");
	return {
		line,
		button: { line: 0, start: buttonStart, end: buttonStart + measure(buttonText) },
	};
}

export function buildFooter(width: number, measure: (text: string) => number, paint: Paint): string {
	if (width < 2) return paint.frame(FRAME.horizontal.repeat(Math.max(0, width)));
	return paint.frame(FRAME.bottomLeft + FRAME.horizontal.repeat(width - 2) + FRAME.bottomRight);
}

export function frameBodyLine(
	line: string,
	width: number,
	measure: (text: string) => number,
	paint: Paint,
): string {
	if (line.length === 0 || measure(line) !== width) return line;
	const left = line.startsWith(" ") ? paint.frame(FRAME.vertical) + line.slice(1) : line;
	if (!left.endsWith(" ")) return left;
	return left.slice(0, -1) + paint.frame(FRAME.vertical);
}

export function decorateFence(
	lines: string[],
	fence: Fence,
	code: string,
	label: string,
	measure: (text: string) => number,
	paint: Paint,
	hovered: boolean,
	cardWidth: number,
): Card | undefined {
	const header = buildHeader(cardWidth, fence.lang, label, measure, paint, hovered);
	if (!header) return undefined;
	for (let line = fence.openLine + 1; line < fence.closeLine; line++) {
		const source = lines[line];
		if (source !== undefined) lines[line] = frameBodyLine(source, cardWidth, measure, paint);
	}
	lines[fence.openLine] = header.line;
	lines[fence.closeLine] = buildFooter(cardWidth, measure, paint);
	return {
		openLine: fence.openLine,
		closeLine: fence.closeLine,
		button: { ...header.button, line: fence.openLine },
		code: normalizeCode(code),
	};
}

export function cardAt(cards: readonly Card[], line: number, column: number): Card | undefined {
	return cards.find((card) => {
		if (line < card.openLine || line > card.closeLine) return false;
		if (line !== card.button.line) return true;
		return column >= card.button.start && column < card.button.end;
	});
}

export function buttonHit(card: Card, line: number, column: number): boolean {
	return line === card.button.line && column >= card.button.start && column < card.button.end;
}
