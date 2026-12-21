# pi-bg

Command-driven terminal background palettes for the Pi coding agent in Kitty. Ships with Claude Dark, Claude Light, and eight more palettes. It uses Kitty's per-window color stack, so quitting Pi or running `/bg off` restores the window's previous colors. Pi remembers the last palette you applied and enables it again when you reopen it.

## Features

- `/bg <palette>` applies a palette, with unique prefix matching and tab completion.
- Ten built-in palettes, including `claude-dark` and `claude-light`.
- Custom palettes in a JSON config, with optional overrides of built-in names.
- Colors stay in the Kitty window only. Other windows and your Kitty config are untouched.
- Restores the previous colors on `/bg off` and when Pi quits.
- Remembers the last active palette and reapplies it at the next session start.
- Opt-in startup palette if you want a fixed palette applied automatically.

## Install

From npm, after the package is published:

```sh
pi install npm:@faris0x/pi-bg
```

From Git:

```sh
pi install git:github.com/faris0x/pi-bg
```

From a local checkout:

```sh
pi install /path/to/pi-bg
```

Pi's package catalog at [pi.dev/packages](https://pi.dev/packages) discovers npm packages that carry the `pi-package` keyword and a `pi` manifest. This package has both.

After installing, run `/reload` in an open Pi session or start Pi in Kitty.

## Usage

The extension is command-driven. On a fresh install it does nothing at startup until you run `/bg`.

| Command | Action |
| --- | --- |
| `/bg <palette>` | Apply a palette. Unique prefixes work, for example `/bg claude-d`. |
| `/bg set <palette>` | Apply a palette. Alias: `/bg use <palette>`. |
| `/bg list` | List palettes with background, foreground, description, and tags. Alias: `/bg ls`. |
| `/bg status` | Show the active palette, terminal support, config path, startup setting, and warnings. |
| `/bg off` | Restore the colors saved before the first `/bg` apply and forget the active palette. Aliases: `/bg restore`, `/bg reset`. |
| `/bg reload` | Re-read the config, refresh custom palettes, and re-apply the active palette if it still exists. |
| `/bg help` | Show command help. |
| `/bg` | Same as `/bg status`. |

Switching from one palette to another changes colors without pushing another copy onto Kitty's color stack. Running `/bg off` after that still restores the colors from before the first apply.

## Built-in palettes

| Name | Background | Foreground | Description |
| --- | --- | --- | --- |
| `claude-dark` | `#1F1E1C` | `#E8E6E1` | Claude Code warm charcoal |
| `claude-light` | `#F7F4EE` | `#2B2926` | Claude Code warm paper |
| `catppuccin-mocha` | `#1E1E2E` | `#CDD6F4` | Catppuccin Mocha |
| `catppuccin-latte` | `#EFF1F5` | `#4C4F69` | Catppuccin Latte |
| `tokyo-night` | `#1A1B26` | `#C0CAF5` | Tokyo Night |
| `gruvbox-dark` | `#282828` | `#EBDBB2` | Gruvbox Dark |
| `nord` | `#2E3440` | `#D8DEE9` | Nord |
| `dracula` | `#282A36` | `#F8F8F2` | Dracula |
| `solarized-dark` | `#002B36` | `#839496` | Solarized Dark |
| `solarized-light` | `#FDF6E3` | `#657B83` | Solarized Light |

Built-ins also set a cursor color, cursor text color, and selection colors. The Claude palettes use the same accent colors as the `claude-dark` and `claude-light` Pi themes.

## Configuration

The config file lives at `~/.pi/agent/pi-bg.json` by default. The remembered active palette is stored next to it in `~/.pi/agent/pi-bg-state.json`.

- Set `PI_CODING_AGENT_DIR` to move the whole Pi agent directory.
- Set `PI_BG_CONFIG` to point at a single config file path.
- Set `PI_BG_STATE` to point at a single state file path.
- A missing config file is fine. Built-in palettes are always available.

Start with [examples/pi-bg.json](examples/pi-bg.json):

```json
{
  "$schema": "https://raw.githubusercontent.com/faris0x/pi-bg/main/pi-bg.schema.json",
  "startup": null,
  "palettes": {
    "frost": {
      "description": "Cold blue dusk",
      "background": "#141C24",
      "foreground": "#DDE7EF",
      "cursor": "#9CC7E8",
      "cursorText": "#141C24",
      "selectionBackground": "#2A3B4D",
      "selectionForeground": "#DDE7EF"
    }
  }
}
```

### Top-level fields

| Field | Type | Meaning |
| --- | --- | --- |
| `$schema` | string, optional | JSON Schema URL for editor completion and validation. |
| `startup` | palette name or `null` | Palette applied automatically on every interactive session start. Default is `null`, which keeps everything manual. |
| `palettes` | object, optional | Custom palettes keyed by name. |

With `"startup": "claude-dark"`, the palette is applied on session start and reapplied on `/reload`, new sessions, resume, and fork. It takes precedence over the remembered last-used palette. Remove `startup` or set it to `null` to let Pi remember whichever palette you last applied with `/bg`; `/bg off` clears that memory so the next session starts with the terminal's own colors.

### Palette fields

| Field | Required | Meaning |
| --- | --- | --- |
| `background` | yes | Default terminal canvas color. |
| `foreground` | yes | Default terminal text color. |
| `description` | no | Label shown in `/bg list`, `/bg status`, and completions. Defaults to `Custom palette`. |
| `cursor` | no | Cursor color. |
| `cursorText` | no | Text color under the cursor. |
| `selectionBackground` | no | Selection background color. |
| `selectionForeground` | no | Selection foreground color. |

Palette names are normalized to lowercase. They must start with a letter or digit and may contain letters, digits, `.`, `_`, and `-`. Names used by `/bg` subcommands (`help`, `list`, `ls`, `set`, `use`, `status`, `off`, `restore`, `reset`, `reload`) are reserved.

A custom palette with the same name as a built-in palette overrides it. `/bg list` marks overrides with `[custom override]`.

Color values follow Kitty's color syntax. `#RRGGBB` and X11 color names such as `steelblue` work, as do Kitty `rgb:` values. Whitespace, control characters, `;`, and `=` are rejected so values cannot break out of the OSC sequence.

Config problems are reported without breaking valid palettes:

- `/bg status` lists warnings under `Config warnings`.
- `/bg reload` reports warnings and still applies valid changes.
- Pi shows a warning at session start if the config has errors.

## How it works

`pi-bg` sends Kitty's own control sequences directly to the current window:

1. `OSC 30001` pushes the window's current colors onto Kitty's per-window stack.
2. `OSC 21` sets `background`, `foreground`, and any optional colors defined by the palette.
3. `OSC 30101` pops the saved colors when `/bg off` runs or when Pi quits.
4. The applied palette name is saved to `~/.pi/agent/pi-bg-state.json` and applied again on the next session start. `/bg off` deletes the saved name.

The extension only writes these sequences when stdout is a TTY and the window looks like a direct Kitty window (`KITTY_WINDOW_ID`, `TERM=xterm-kitty`, or `TERM_PROGRAM=kitty`, with no `TMUX` or `STY`). This keeps other terminals, pipes, tmux, and screen untouched.

If you use SSH or another setup where Kitty is the real terminal but the environment markers do not reach Pi, set `PI_BG_FORCE=1` to bypass the emulator check while still requiring a TTY.

Palettes are independent of Pi's own themes. To match Claude Dark or Claude Light inside Pi, pick the matching Pi theme separately, for example with `/theme` or the `theme` setting (`"claude-light/claude-dark"`).

The extension makes no network requests and no model calls.

## Compatibility

- Pi 1.10.0 or newer.
- Kitty, or another terminal that implements Kitty's `OSC 21` plus `OSC 30001`/`OSC 30101` color stack.
- Node.js 22.19.0 or newer, matching Pi 1.10.0.

## Development

```sh
npm test
npm pack --dry-run
```

`npm test` uses Node's built-in test runner and native TypeScript type stripping. `npm publish` runs the tests first through `prepublishOnly`.

Project layout:

```text
extensions/bg.ts      Pi extension entry point
src/palettes.ts       built-ins, config parsing, palette resolution
src/terminal.ts       Kitty sequences and terminal detection
src/controller.ts     push/set/pop state machine
src/commands.ts       /bg command execution and completions
test/                 palette, terminal, controller, and command tests
pi-bg.schema.json     JSON Schema for pi-bg.json
examples/pi-bg.json   sample config with a custom palette
```

## License

MIT
