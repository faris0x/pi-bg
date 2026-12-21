import { BgController } from "./controller.ts";
import {
	BUILTIN_PALETTES,
	loadConfig,
	normalizePaletteName,
	resolvePalette,
	type BgConfig,
	type Palette,
} from "./palettes.ts";
import {
	checkTerminalSupport,
	type SequenceWriter,
	type TerminalCheckOptions,
} from "./terminal.ts";

export type NotificationLevel = "info" | "warning" | "error";

export interface BgCommandResult {
	message: string;
	level: NotificationLevel;
}

export interface BgCommandOptions extends TerminalCheckOptions {
	controller: BgController;
	write: SequenceWriter;
	loadConfig?: () => BgConfig;
	onPaletteApplied?: (name: string) => void;
	onPaletteCleared?: () => void;
}

export interface AutocompleteItem {
	value: string;
	label: string;
	description?: string;
}

const BUILTIN_NAMES = new Set(BUILTIN_PALETTES.map((palette) => palette.name));

const PRIMARY_COMMANDS: ReadonlyArray<{ name: string; description: string; takesArg?: boolean }> = [
	{ name: "set", description: "Apply a palette", takesArg: true },
	{ name: "list", description: "List available palettes" },
	{ name: "status", description: "Show active palette, terminal, and config" },
	{ name: "off", description: "Restore the window's previous colors" },
	{ name: "reload", description: "Reload pi-bg.json and re-apply the active palette" },
	{ name: "help", description: "Show pi-bg command help" },
];

const COMMAND_NAMES = new Set([
	"set",
	"use",
	"list",
	"ls",
	"status",
	"off",
	"restore",
	"reset",
	"reload",
	"help",
	"-h",
	"--help",
]);

type ParsedCommand =
	| { kind: "apply"; target: string }
	| { kind: "list" }
	| { kind: "status" }
	| { kind: "off" }
	| { kind: "reload" }
	| { kind: "help" }
	| { kind: "error"; message: string };

function errorResult(message: string): BgCommandResult {
	return { message, level: "error" };
}

function parseBgArgs(args: string): ParsedCommand {
	const tokens = args.trim().split(/\s+/).filter(Boolean);
	if (tokens.length === 0) return { kind: "status" };

	const first = tokens[0].toLowerCase();

	if (first === "set" || first === "use") {
		if (tokens.length < 2) return { kind: "error", message: "Usage: /bg set <palette>" };
		if (tokens.length > 2) {
			return {
				kind: "error",
				message: "Usage: /bg set <palette>\nPalette names cannot contain spaces.",
			};
		}
		return { kind: "apply", target: tokens[1] };
	}

	if (COMMAND_NAMES.has(first)) {
		if (tokens.length > 1) {
			return {
				kind: "error",
				message: `Unexpected argument "${tokens.slice(1).join(" ")}". Run /bg help for usage.`,
			};
		}
		switch (first) {
			case "list":
			case "ls":
				return { kind: "list" };
			case "status":
				return { kind: "status" };
			case "off":
			case "restore":
			case "reset":
				return { kind: "off" };
			case "reload":
				return { kind: "reload" };
			case "help":
			case "-h":
			case "--help":
				return { kind: "help" };
		}
	}

	if (tokens.length > 1) {
		return {
			kind: "error",
			message: `Unexpected argument "${tokens.slice(1).join(" ")}". Palette names cannot contain spaces. Run /bg help for usage.`,
		};
	}

	return { kind: "apply", target: tokens[0] };
}

function supportOptions(options: BgCommandOptions): TerminalCheckOptions {
	return { isTTY: options.isTTY, env: options.env };
}

function applyPalette(target: string, options: BgCommandOptions): BgCommandResult {
	const support = checkTerminalSupport(supportOptions(options));
	if (!support.supported) {
		return errorResult(
			`Cannot set background: ${support.reason}. pi-bg needs a direct Kitty window; PI_BG_FORCE=1 bypasses the terminal check.`,
		);
	}

	const resolved = resolvePalette(target, options.controller.config.palettes);
	if (resolved.error || !resolved.palette) {
		return errorResult(resolved.error ?? `Unknown palette "${target}". Run /bg list to see available palettes.`);
	}

	const palette = resolved.palette;
	options.controller.apply(palette, options.write);
	options.onPaletteApplied?.(palette.name);
	return {
		message: `Background set to ${palette.name} (${palette.description}).`,
		level: "info",
	};
}

function formatPaletteTags(config: BgConfig, palette: Palette, active: string | null): string {
	const tags: string[] = [];
	if (palette.name === active) tags.push("active");
	if (config.customNames.has(palette.name)) {
		tags.push(BUILTIN_NAMES.has(palette.name) ? "custom override" : "custom");
	}
	return tags.length > 0 ? `  [${tags.join(", ")}]` : "";
}

function listResult(controller: BgController): BgCommandResult {
	const config = controller.config;
	const palettes = [...config.palettes.values()];
	const width = Math.max(0, ...palettes.map((palette) => palette.name.length));
	const customCount = config.customNames.size;
	const lines = [
		`Available palettes (${palettes.length}; ${BUILTIN_PALETTES.length} built-in, ${customCount} custom ${customCount === 1 ? "definition" : "definitions"}):`,
	];

	for (const palette of palettes) {
		const tags = formatPaletteTags(config, palette, controller.active);
		lines.push(
			`  ${palette.name.padEnd(width)}  ${palette.background} / ${palette.foreground}  ${palette.description}${tags}`,
		);
	}

	return { message: lines.join("\n"), level: "info" };
}

function statusResult(controller: BgController, options: BgCommandOptions): BgCommandResult {
	const config = controller.config;
	const support = checkTerminalSupport(supportOptions(options));
	const customCount = config.customNames.size;
	const lines = ["pi-bg status"];

	const active = controller.active;
	const activePalette = controller.activePalette;
	if (active) {
		lines.push(`  Palette: ${active}${activePalette ? ` (${activePalette.description})` : ""}`);
		if (activePalette) {
			lines.push(`  Canvas: ${activePalette.background} background, ${activePalette.foreground} foreground`);
		}
	} else {
		lines.push("  Palette: off (terminal colors untouched)");
	}

	if (support.supported) {
		lines.push(`  Terminal: ${support.forced ? "Kitty color protocol forced by PI_BG_FORCE" : "Kitty color control available"}`);
	} else {
		lines.push(`  Terminal: unavailable (${support.reason})`);
	}

	lines.push(
		`  Config: ${config.path} (${config.exists ? "loaded" : "not found, using built-in palettes"})`,
	);
	lines.push(
		`  Palettes: ${config.palettes.size} available (${BUILTIN_PALETTES.length} built-in, ${customCount} custom ${customCount === 1 ? "definition" : "definitions"})`,
	);
	lines.push(`  Startup: ${config.startup ? config.startup : "none (manual /bg)"}`);

	if (config.errors.length > 0) {
		lines.push("  Config warnings:");
		for (const error of config.errors) {
			lines.push(`    - ${error}`);
		}
	}

	return { message: lines.join("\n"), level: config.errors.length > 0 ? "warning" : "info" };
}

function restoreResult(options: BgCommandOptions): BgCommandResult {
	if (options.controller.restore(options.write)) {
		options.onPaletteCleared?.();
		return { message: "Restored the window's previous colors.", level: "info" };
	}
	return { message: "No pi-bg palette is active; terminal colors are untouched.", level: "info" };
}

function helpResult(controller: BgController): BgCommandResult {
	const lines = [
		"pi-bg commands:",
		"  /bg <palette>        Apply a palette (prefixes work)",
		"  /bg set <palette>    Apply a palette (alias: use)",
		"  /bg list             List available palettes (alias: ls)",
		"  /bg status           Show active palette, terminal, and config",
		"  /bg off              Restore the window's previous colors (aliases: restore, reset)",
		"  /bg reload           Reload pi-bg.json and re-apply the active palette",
		"  /bg help             Show this help",
		`Config: ${controller.config.path}`,
	];
	return { message: lines.join("\n"), level: "info" };
}

function reloadResult(options: BgCommandOptions): BgCommandResult {
	const controller = options.controller;
	const previousActive = controller.active;
	const load = options.loadConfig ?? (() => loadConfig());
	const nextConfig = load();
	controller.setConfig(nextConfig);

	const lines = [`Reloaded ${nextConfig.path}.`];
	let level: NotificationLevel = nextConfig.errors.length > 0 ? "warning" : "info";

	if (previousActive) {
		const replacement = nextConfig.palettes.get(previousActive);
		if (replacement) {
			const support = checkTerminalSupport(supportOptions(options));
			if (support.supported) {
				controller.apply(replacement, options.write);
				lines.push(`Re-applied ${replacement.name}.`);
			} else {
				lines.push(`Kept ${previousActive}, but could not re-apply it: ${support.reason}.`);
				level = "warning";
			}
		} else {
			if (controller.restore(options.write)) {
				options.onPaletteCleared?.();
			}
			lines.push(`Palette ${previousActive} no longer exists; restored the window's previous colors.`);
			level = "warning";
		}
	}

	const customCount = nextConfig.customNames.size;
	lines.push(
		`Palettes: ${nextConfig.palettes.size} available (${BUILTIN_PALETTES.length} built-in, ${customCount} custom ${customCount === 1 ? "definition" : "definitions"}).`,
	);
	if (nextConfig.errors.length > 0) {
		lines.push("Config warnings:");
		for (const error of nextConfig.errors) {
			lines.push(`  - ${error}`);
		}
	}

	return { message: lines.join("\n"), level };
}

export function runBgCommand(args: string, options: BgCommandOptions): BgCommandResult {
	const parsed = parseBgArgs(args);
	switch (parsed.kind) {
		case "error":
			return { message: parsed.message, level: "warning" };
		case "apply":
			return applyPalette(parsed.target, options);
		case "list":
			return listResult(options.controller);
		case "status":
			return statusResult(options.controller, options);
		case "off":
			return restoreResult(options);
		case "reload":
			return reloadResult(options);
		case "help":
			return helpResult(options.controller);
	}
}

function paletteCompletionDescription(palette: Palette, config: BgConfig, active: string | null): string {
	const tags: string[] = [palette.description];
	if (palette.name === active) tags.push("active");
	if (config.customNames.has(palette.name)) tags.push("custom");
	return tags.join(" | ");
}

export function getBgCompletions(
	prefix: string,
	config: BgConfig,
	active: string | null = null,
): AutocompleteItem[] | null {
	const trimmed = prefix.trimStart();
	const spaceIndex = trimmed.search(/\s/);

	if (spaceIndex === -1) {
		const token = trimmed.toLowerCase();
		const items: AutocompleteItem[] = [];

		for (const command of PRIMARY_COMMANDS) {
			if (!command.name.startsWith(token)) continue;
			items.push({
				value: command.takesArg ? `${command.name} ` : command.name,
				label: command.name,
				description: command.description,
			});
		}

		for (const palette of config.palettes.values()) {
			if (!palette.name.startsWith(token)) continue;
			items.push({
				value: palette.name,
				label: palette.name,
				description: paletteCompletionDescription(palette, config, active),
			});
		}

		return items.length > 0 ? items : null;
	}

	const subcommand = trimmed.slice(0, spaceIndex).toLowerCase();
	if (subcommand !== "set" && subcommand !== "use") return null;

	const remainder = trimmed.slice(spaceIndex + 1);
	if (/\s/.test(remainder.trim())) return null;
	const token = normalizePaletteName(remainder);
	const items: AutocompleteItem[] = [];

	for (const palette of config.palettes.values()) {
		if (!palette.name.startsWith(token)) continue;
		items.push({
			value: `${subcommand} ${palette.name}`,
			label: palette.name,
			description: paletteCompletionDescription(palette, config, active),
		});
	}

	return items.length > 0 ? items : null;
}
