# Changelog

## [0.1.0] - 2026-12-20

### Added

- `/bg` command with apply, `set`/`use`, `list`/`ls`, `status`, `off`/`restore`/`reset`, `reload`, and `help` subcommands.
- Argument completions for subcommands and palette names.
- Ten built-in palettes: `claude-dark`, `claude-light`, `catppuccin-mocha`, `catppuccin-latte`, `tokyo-night`, `gruvbox-dark`, `nord`, `dracula`, `solarized-dark`, and `solarized-light`.
- JSON configuration at `~/.pi/agent/pi-bg.json` with custom palettes, built-in overrides, and an opt-in startup palette.
- Kitty color-stack lifecycle: pushes colors on first apply, changes colors without stacking, and pops on restore, session shutdown, or process exit.
- JSON Schema and example configuration.
