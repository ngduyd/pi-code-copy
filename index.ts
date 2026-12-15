import { copyToClipboard, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Markdown, stripTerminalSequences, visibleWidth, type TUI } from "@earendil-works/pi-tui";
import {
	type Card,
	type Paint,
	collectCodeTexts,
	decorateFence,
	findFences,
	LABEL,
} from "./blocks.ts";

const PATCH = Symbol.for("pi.code-copy.patch");
const STATE = Symbol.for("pi.code-copy.state");
const WIDGET_KEY = "pi-code-copy";
const BUTTON = "left";

type Lines = readonly string[];

interface State {
	owner: Owner;
	cards: Card[];
	hovered: number | undefined;
}

interface Owner {
	tui: TUI;
	copy(text: string): Promise<void>;
	notify(message: string, isError: boolean): void;
	paint: Paint;
}

interface MouseEvent {
	type: string;
	button: string;
	x: number;
	y: number;
}

interface MarkdownLike {
	cachedTokens?: { deref(): { tokens: readonly unknown[] } | undefined };
	render(width: number): Lines;
	handleMouse?: (event: MouseEvent) => unknown;
	invalidate?: () => void;
}

interface Patch {
	active: boolean;
	owners: Set<Owner>;
	originalRender: MarkdownLike["render"];
	originalHandleMouse?: MarkdownLike["handleMouse"];
	pressed?: { markdown: MarkdownLike; card: Card };
	touched: Set<WeakRef<MarkdownLike>>;
	registered: WeakSet<MarkdownLike>;
}

function currentPatch(): Patch | undefined {
	const held = (Markdown.prototype as unknown as Record<symbol, Patch | undefined>)[PATCH];
	return held?.active ? held : undefined;
}

function activeOwner(patch: Patch): Owner | undefined {
	for (const owner of patch.owners) if (owner.tui.mode === "fullscreen") return owner;
	return undefined;
}

function hitCard(cards: readonly Card[], event: MouseEvent): Card | undefined {
	return cards.find(
		(card) =>
			event.y === card.button.line &&
			event.x >= card.button.start &&
			event.x < card.button.end,
	);
}

function decorate(
	component: MarkdownLike,
	width: number,
	lines: Lines,
	owner: Owner,
	hovered: number | undefined,
): { lines: string[]; cards: Card[] } {
	const plain = lines.map(stripTerminalSequences);
	const fences = findFences(plain);
	const codes = collectCodeTexts(component.cachedTokens?.deref()?.tokens ?? []);
	const out = lines.slice();
	const cards: Card[] = [];
	fences.forEach((fence, index) => {
		const code = codes[index];
		if (code === undefined) return;
		const card = decorateFence(
			out,
			fence,
			code,
			LABEL,
			visibleWidth,
			owner.paint,
			hovered === fence.openLine,
			width,
		);
		if (card) cards.push(card);
	});
	return { lines: out, cards };
}

function eachMarkdown(root: unknown, visit: (component: MarkdownLike) => void): void {
	const seen = new Set<unknown>();
	const walk = (value: unknown): void => {
		if (!value || typeof value !== "object" || seen.has(value)) return;
		seen.add(value);
		if (Array.isArray(value)) {
			for (const child of value) walk(child);
			return;
		}
		if (value instanceof Markdown) visit(value as unknown as MarkdownLike);
		const typed = value as { children?: unknown[]; getMountedRoots?: () => unknown[] };
		if (Array.isArray(typed.children)) for (const child of typed.children) walk(child);
		try {
			const mounted = typed.getMountedRoots?.();
			if (Array.isArray(mounted)) for (const root of mounted) walk(root);
		} catch {
			// A renderer switch can leave the host reference temporarily unresolved.
		}
	};
	walk(root);
}

export interface FrameStyles {
	frame: (text: string) => string;
	lang: (text: string) => string;
	button: (text: string) => string;
	buttonHovered: (text: string) => string;
}

export function makePaint(styles: FrameStyles): Paint {
	return {
		frame: styles.frame,
		lang: styles.lang,
		button: (text, hovered) => (hovered ? styles.buttonHovered(text) : styles.button(text)),
	};
}

export function installCodeCopy(
	tui: TUI,
	styles: FrameStyles,
	copy: (text: string) => Promise<void> = copyToClipboard,
	notify: (message: string, isError: boolean) => void = () => {},
): () => void {
	if (tui.mode !== "fullscreen") return () => {};
	const owner: Owner = { tui, copy, notify, paint: makePaint(styles) };
	const target = Markdown.prototype as unknown as MarkdownLike;
	let patch = currentPatch();
	if (!patch) {
		const created: Patch = {
			active: true,
			owners: new Set(),
			originalRender: target.render,
			originalHandleMouse: target.handleMouse,
			touched: new Set(),
			registered: new WeakSet(),
		};
		target.render = function render(this: MarkdownLike, width: number): Lines {
			const active = activeOwner(created);
			if (!active) return created.originalRender.call(this, width);
			const state = (this as unknown as Record<symbol, State | undefined>)[STATE];
			const previousHovered = state && state.owner === active ? state.hovered : undefined;
			if (!created.registered.has(this)) {
				created.registered.add(this);
				for (const ref of created.touched) if (!ref.deref()) created.touched.delete(ref);
				created.touched.add(new WeakRef(this));
			}
			const rendered = created.originalRender.call(this, width);
			const decorated = decorate(this, width, rendered, active, previousHovered);
			(this as unknown as Record<symbol, State>)[STATE] = {
				owner: active,
				cards: decorated.cards,
				hovered: decorated.cards.some((card) => card.openLine === previousHovered)
					? previousHovered
					: undefined,
			};
			return decorated.lines;
		};
		target.handleMouse = function handleMouse(this: MarkdownLike, event: MouseEvent) {
			const active = activeOwner(created);
			const state = (this as unknown as Record<symbol, State | undefined>)[STATE];
			if (!active || !state || state.owner !== active) {
				return created.originalHandleMouse?.call(this, event);
			}
			const card = hitCard(state.cards, event);
			if (event.type === "move") {
				const hovered = card?.openLine;
				if (state.hovered === hovered) return undefined;
				state.hovered = hovered;
				this.invalidate?.();
				active.tui.requestRender();
				return { handled: true, render: true };
			}
			if (event.type === "press" && event.button === BUTTON && card) {
				created.pressed = { markdown: this, card };
				return { handled: true };
			}
			if (event.type === "click" && event.button === BUTTON && card) {
				const pressed = created.pressed;
				created.pressed = undefined;
				const retargeted =
					pressed !== undefined &&
					(pressed.markdown !== this ||
						pressed.card.openLine !== card.openLine ||
						pressed.card.code !== card.code);
				if (!retargeted) {
					void active.copy(card.code).then(
						() => active.notify(`Copied ${card.code.split("\n").length} lines`, false),
						(error: unknown) =>
							active.notify(
								`Copy failed: ${error instanceof Error ? error.message : String(error)}`,
								true,
							),
					);
				}
				return { handled: true };
			}
			return created.originalHandleMouse?.call(this, event);
		};
		(Markdown.prototype as unknown as Record<symbol, Patch>)[PATCH] = created;
		patch = created;
	}
	const held = patch;
	held.owners.add(owner);
	eachMarkdown(tui, (component) => component.invalidate?.());
	tui.requestRender();
	return () => {
		held.owners.delete(owner);
		if (held.owners.size > 0) return;
		held.active = false;
		target.render = held.originalRender;
		if (held.originalHandleMouse) target.handleMouse = held.originalHandleMouse;
		else delete (target as unknown as Record<string, unknown>).handleMouse;
		delete (Markdown.prototype as unknown as Record<symbol, Patch | undefined>)[PATCH];
		for (const ref of held.touched) ref.deref()?.invalidate?.();
		held.touched.clear();
		eachMarkdown(tui, (component) => component.invalidate?.());
		tui.requestRender();
	};
}

export default function codeCopy(pi: ExtensionAPI): void {
	let uninstall: (() => void) | undefined;
	let attached: TUI | undefined;

	const teardown = () => {
		uninstall?.();
		uninstall = undefined;
		attached = undefined;
	};

	pi.on("session_start", (_event, ctx: ExtensionContext) => {
		teardown();
		if (ctx.mode !== "tui") return;
		const theme = ctx.ui.theme;
		const styles: FrameStyles = {
			frame: (text) => theme.fg("borderMuted", text),
			lang: (text) => theme.fg("muted", text),
			button: (text) => theme.fg("muted", text),
			buttonHovered: (text) => theme.style(text, { fg: "accent", bold: true }),
		};
		ctx.ui.setWidget(WIDGET_KEY, (tui: TUI) => {
			if (attached !== tui) {
				uninstall?.();
				attached = tui;
				uninstall = installCodeCopy(tui, styles, copyToClipboard, (message, isError) =>
					ctx.ui.notify(message, isError ? "error" : "info"),
				);
			}
			return { render: () => [], invalidate: () => {} };
		});
	});

	pi.on("session_shutdown", teardown);
}
