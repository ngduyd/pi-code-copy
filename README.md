# pi-code-copy

Click-to-copy buttons for fenced code blocks in Pi's terminal UI.

Every ```` ``` ```` block rendered in fullscreen mode becomes a card:

```
╭─ bash ──────────────────────────────────── ⧉ copy ─╮
│  gh pr ready 1 && gh pr merge 1 --squash            │
│  # then rebase #2                                   │
╰─────────────────────────────────────────────────────╯
```

The header carries the fence language and a button on its right. Hovering the button reverses it; clicking writes the block's token source to the clipboard and shows a notification with the line count.

## Behavior

- Only rendered fences get a button. Inline code and unclosed fences get none.
- The copied text is the fence's token source, not the highlighted screen text: syntax colors never leak into the clipboard.
- Tabs expand to three spaces, trailing spaces are dropped, and the final newline is trimmed.
- The frame consumes the one column of padding Markdown already reserves on each side, so no code is truncated. A line that has no free padding column keeps its text and loses only that side of the border.
- The language drops out of the header before the button does; below the width needed for the button the fence is drawn unchanged.
- Every produced line measures exactly the terminal width at any size, so resizing re-wraps the code and never clips it.
- Regular (non-fullscreen) mode has no mouse handling in Pi, so no card is drawn there.

## Install

```sh
pi install ./pi-code-copy
```

Or point Pi at the file for one session:

```sh
pi -e /path/to/pi-code-copy/index.ts
```

## Tests

```sh
node --experimental-strip-types --test "test/*.test.ts"
```

The tests cover the pure helpers in `blocks.ts` and the real `Markdown` component with the patch installed: label placement, hover repaint, click-to-copy, multi-block sessions, and teardown.

## How it works, and why it is fragile

Pi exposes no hook for per-block transcript UI in the Markdown renderer. The extension patches `Markdown.prototype.render` and `Markdown.prototype.handleMouse` and keeps its own hit regions per component instance, keyed in a `Symbol` slot. Hover and press state live on the component so a re-render keeps the pointer's target stable.

That makes it dependent on private internals of `@earendil-works/pi-tui`:

- `Markdown.prototype.render` returning one string per rendered line, already padded to the exact available width, with `paddingX` blank columns on each side.
- `Markdown.prototype.cachedTokens` holding a `WeakRef` to the parsed token tree, where top-level `code` tokens carry the fence source in `text` order matching the rendered fences.
- Alt-screen mouse dispatch calling `handleMouse` on the component under the pointer with `x`/`y` local to that component, after the wrapped component has rendered at that width.
- `TUI.mode === "fullscreen"`.

If a Pi upgrade changes any of those, the labels either disappear or land in the wrong place; `test/install.test.ts` fails first. Re-check the patch before shipping a Pi upgrade.
