# pi-code-copy

Click-to-copy buttons for fenced code blocks in Pi's terminal UI.

Every ```` ``` ```` block rendered in fullscreen mode gets a `[copy]` label at the end of its closing fence. Hovering the label reverses it; clicking it writes the block's source to the clipboard and shows a notification with the line count.

## Behavior

- Only rendered fences get a button. Inline code and unclosed fences get none.
- The copied text is the fence's token source, not the highlighted screen text: syntax colors never leak into the clipboard.
- Tabs expand to three spaces, trailing spaces are dropped, and the final newline is trimmed.
- Label placement needs at least six columns of trailing padding on the closing fence. Narrow layouts render the fence without a button instead of overflowing the line.
- Regular (non-fullscreen) mode has no mouse handling in Pi, so the label is not rendered there.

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

- `Markdown.prototype.render` returning one string per rendered line, already padded to the available width.
- `Markdown.prototype.cachedTokens` holding a `WeakRef` to the parsed token tree, where top-level `code` tokens carry the fence source in `text` order matching the rendered fences.
- Alt-screen mouse dispatch calling `handleMouse` on the component under the pointer with `y` local to that component.
- `TUI.mode === "fullscreen"`.

If a Pi upgrade changes any of those, the labels either disappear or land in the wrong place; `test/install.test.ts` fails first. Re-check the patch before shipping a Pi upgrade.
