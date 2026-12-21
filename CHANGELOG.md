# Changelog

## [0.1.2] - 2026-12-21

### Fixed

- Quitting Pi with `/quit` or Ctrl+D restores the terminal's previous colors instead of leaving the palette stuck.
- The last applied palette is saved to `~/.pi/agent/pi-bg-state.json` and reapplied when Pi opens a new session. `/bg off` clears the saved palette.

## [0.1.1] - 2026-12-21

### Fixed

- The applied palette now persists after Pi quits instead of popping the Kitty color stack on session shutdown or process exit. `/bg off` still restores the window's previous colors.

## [0.1.0] - 2026-12-20

### Added

- `/bg` command with apply, `set`/`use`, `list`/`ls`, `status`, `off`/`restore`/`reset`, `reload`, and `help` subcommands.
- Argument completions for subcommands and palette names.
- Ten built-in palettes: `claude-dark`, `claude-light`, `catppuccin-mocha`, `catppuccin-latte`, `tokyo-night`, `gruvbox-dark`, `nord`, `dracula`, `solarized-dark`, and `solarized-light`.
- JSON configuration at `~/.pi/agent/pi-bg.json` with custom palettes, built-in overrides, and an opt-in startup palette.
- Kitty color-stack lifecycle: pushes colors on first apply, changes colors without stacking, and pops on `/bg off`.
- JSON Schema and example configuration.
