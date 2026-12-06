import { copyToClipboard, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Markdown, stripTerminalSequences, visibleWidth, type TUI } from "@earendil-works/pi-tui";
import { collectCodeTexts, findFences, LABEL, normalizeCode, placeLabel } from "./blocks.ts";

const PATCH = Symbol.for("pi.code-copy.patch");
const STATE = Symbol.for("pi.code-copy.state");
const WIDGET_KEY = "pi-code-copy";
const BUTTON = "left";

type Lines = readonly string[];

interface Region {
	line: number;
	start: number;
	end: number;
	code: string;
}

interface State {
	owner: Owner;
	regions: Region[];
	hovered: number | undefined;
}

interface Owner {
	tui: TUI;
	copy(text: string): Promise<void>;
	notify(message: string, isError: boolean): void;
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
	renderToken(token: unknown, width: number, nextTokenType?: string, styleContext?: unknown): string[];
	handleMouse?: (event: MouseEvent) => unknown;
	invalidate?: () => void;
}

interface Patch {
	active: boolean;
	owners: Set<Owner>;
	originalRender: MarkdownLike["render"];
	originalRenderToken: MarkdownLike["renderToken"];
	originalHandleMouse?: MarkdownLike["handleMouse"];
	pressed?: { markdown: MarkdownLike; region: Region };
}

function currentPatch(): Patch | undefined {
	const held = (Markdown.prototype as unknown as Record<symbol, Patch | undefined>)[PATCH];
	return held?.active ? held : undefined;
}

function activeOwner(patch: Patch): Owner | undefined {
	for (const owner of patch.owners) if (owner.tui.mode === "fullscreen") return owner;
	return undefined;
}

function decorate(
	component: MarkdownLike,
	lines: Lines,
	hovered: number | undefined,
): { lines: string[]; regions: Region[] } {
	const fences = findFences(lines, stripTerminalSequences);
	const codes = collectCodeTexts(component.cachedTokens?.deref()?.tokens ?? []);
	const out = lines.slice();
	const regions: Region[] = [];
	fences.forEach((fence, index) => {
		const source = out[fence.closeLine];
		const code = codes[index];
		if (source === undefined || code === undefined) return;
		const placement = placeLabel(source, LABEL, visibleWidth, hovered === fence.closeLine);
		if (!placement) return;
		out[fence.closeLine] = placement.line;
		regions.push({
			line: fence.closeLine,
			start: placement.start,
			end: placement.end,
			code: normalizeCode(code),
		});
	});
	return { lines: out, regions };
}

function regionAt(state: State, event: MouseEvent): Region | undefined {
	return state.regions.find(
		(region) => region.line === event.y && event.x >= region.start && event.x < region.end,
	);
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

export function installCodeCopy(
	tui: TUI,
	copy: (text: string) => Promise<void> = copyToClipboard,
	notify: (message: string, isError: boolean) => void = () => {},
): () => void {
	if (tui.mode !== "fullscreen") return () => {};
	const owner: Owner = { tui, copy, notify };
	const target = Markdown.prototype as unknown as MarkdownLike;
	let patch = currentPatch();
	if (!patch) {
		const created: Patch = {
			active: true,
			owners: new Set(),
			originalRender: target.render,
			originalRenderToken: target.renderToken,
			originalHandleMouse: target.handleMouse,
		};
		target.render = function render(this: MarkdownLike, width: number): Lines {
			const active = activeOwner(created);
			if (!active) return created.originalRender.call(this, width);
			const state = (this as unknown as Record<symbol, State | undefined>)[STATE];
			const previousHovered = state && state.owner === active ? state.hovered : undefined;
			const decorated = decorate(this, created.originalRender.call(this, width), previousHovered);
			(this as unknown as Record<symbol, State>)[STATE] = {
				owner: active,
				regions: decorated.regions,
				hovered: decorated.regions.some((region) => region.line === previousHovered)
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
			const region = regionAt(state, event);
			if (event.type === "move") {
				const hovered = region?.line;
				if (state.hovered === hovered) return undefined;
				state.hovered = hovered;
				this.invalidate?.();
				active.tui.requestRender();
				return { handled: true, render: true };
			}
			if (event.type === "press" && event.button === BUTTON && region) {
				created.pressed = { markdown: this, region };
				return { handled: true };
			}
			if (event.type === "click" && event.button === BUTTON && region) {
				const pressed = created.pressed;
				created.pressed = undefined;
				const retargeted =
					pressed !== undefined &&
					(pressed.markdown !== this ||
						pressed.region.line !== region.line ||
						pressed.region.code !== region.code);
				if (!retargeted) {
					void active.copy(region.code).then(
						() => active.notify(`Copied ${region.code.split("\n").length} lines`, false),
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
		target.renderToken = held.originalRenderToken;
		if (held.originalHandleMouse) target.handleMouse = held.originalHandleMouse;
		else delete (target as unknown as Record<string, unknown>).handleMouse;
		delete (Markdown.prototype as unknown as Record<symbol, Patch | undefined>)[PATCH];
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
		ctx.ui.setWidget(WIDGET_KEY, (tui: TUI) => {
			if (attached !== tui) {
				uninstall?.();
				attached = tui;
				uninstall = installCodeCopy(tui, copyToClipboard, (message, isError) =>
					ctx.ui.notify(message, isError ? "error" : "info"),
				);
			}
			return { render: () => [], invalidate: () => {} };
		});
	});

	pi.on("session_shutdown", teardown);
}
