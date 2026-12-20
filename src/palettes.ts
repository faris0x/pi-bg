import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export interface Palette {
	name: string;
	description: string;
	background: string;
	foreground: string;
	cursor?: string;
	cursorText?: string;
	selectionBackground?: string;
	selectionForeground?: string;
}

export const BUILTIN_PALETTES: readonly Palette[] = [
	{
		name: "claude-dark",
		description: "Claude Code warm charcoal",
		background: "#1F1E1C",
		foreground: "#E8E6E1",
		cursor: "#D97757",
		cursorText: "#1F1E1C",
		selectionBackground: "#3A3530",
		selectionForeground: "#E8E6E1",
	},
	{
		name: "claude-light",
		description: "Claude Code warm paper",
		background: "#F7F4EE",
		foreground: "#2B2926",
		cursor: "#C15F3C",
		cursorText: "#F7F4EE",
		selectionBackground: "#E4DFD6",
		selectionForeground: "#2B2926",
	},
	{
		name: "catppuccin-mocha",
		description: "Catppuccin Mocha",
		background: "#1E1E2E",
		foreground: "#CDD6F4",
		cursor: "#F5E0DC",
		cursorText: "#1E1E2E",
		selectionBackground: "#585B70",
		selectionForeground: "#CDD6F4",
	},
	{
		name: "catppuccin-latte",
		description: "Catppuccin Latte",
		background: "#EFF1F5",
		foreground: "#4C4F69",
		cursor: "#DC8A78",
		cursorText: "#EFF1F5",
		selectionBackground: "#ACB0BE",
		selectionForeground: "#4C4F69",
	},
	{
		name: "tokyo-night",
		description: "Tokyo Night",
		background: "#1A1B26",
		foreground: "#C0CAF5",
		cursor: "#7AA2F7",
		cursorText: "#1A1B26",
		selectionBackground: "#33467C",
		selectionForeground: "#C0CAF5",
	},
	{
		name: "gruvbox-dark",
		description: "Gruvbox Dark",
		background: "#282828",
		foreground: "#EBDBB2",
		cursor: "#FE8019",
		cursorText: "#282828",
		selectionBackground: "#504945",
		selectionForeground: "#EBDBB2",
	},
	{
		name: "nord",
		description: "Nord",
		background: "#2E3440",
		foreground: "#D8DEE9",
		cursor: "#88C0D0",
		cursorText: "#2E3440",
		selectionBackground: "#434C5E",
		selectionForeground: "#D8DEE9",
	},
	{
		name: "dracula",
		description: "Dracula",
		background: "#282A36",
		foreground: "#F8F8F2",
		cursor: "#F8F8F2",
		cursorText: "#282A36",
		selectionBackground: "#44475A",
		selectionForeground: "#F8F8F2",
	},
	{
		name: "solarized-dark",
		description: "Solarized Dark",
		background: "#002B36",
		foreground: "#839496",
		cursor: "#93A1A1",
		cursorText: "#002B36",
		selectionBackground: "#073642",
		selectionForeground: "#93A1A1",
	},
	{
		name: "solarized-light",
		description: "Solarized Light",
		background: "#FDF6E3",
		foreground: "#657B83",
		cursor: "#586E75",
		cursorText: "#FDF6E3",
		selectionBackground: "#EEE8D5",
		selectionForeground: "#586E75",
	},
];

export const RESERVED_NAMES: ReadonlySet<string> = new Set([
	"help",
	"list",
	"ls",
	"set",
	"use",
	"status",
	"off",
	"restore",
	"reset",
	"reload",
]);

const PALETTE_NAME = /^[a-z0-9][a-z0-9._-]*$/;
const COLOR_VALUE = /^[^\s\x00-\x1f\x7f;=]+$/;
const PALETTE_KEYS = new Set([
	"description",
	"background",
	"foreground",
	"cursor",
	"cursorText",
	"selectionBackground",
	"selectionForeground",
]);
const CONFIG_KEYS = new Set(["$schema", "startup", "palettes"]);

export interface BgConfig {
	path: string;
	exists: boolean;
	palettes: Map<string, Palette>;
	customNames: Set<string>;
	startup: string | null;
	errors: string[];
}

export interface PaletteResolution {
	palette?: Palette;
	error?: string;
}

export function normalizePaletteName(raw: string): string {
	return raw.trim().toLowerCase();
}

function validateColor(value: unknown, field: string): { color?: string; error?: string } {
	if (typeof value !== "string") {
		return { error: `${field} must be a color string` };
	}
	const color = value.trim();
	if (!color) {
		return { error: `${field} must not be empty` };
	}
	if (!COLOR_VALUE.test(color)) {
		return { error: `${field} "${color}" contains characters that are not allowed in a Kitty color` };
	}
	return { color };
}

export function createPalette(nameRaw: string, input: unknown): { palette?: Palette; error?: string } {
	const name = normalizePaletteName(nameRaw);
	if (!PALETTE_NAME.test(name)) {
		return { error: `Palette name "${nameRaw}" must start with a letter or digit and use only letters, digits, ".", "_" or "-"` };
	}
	if (RESERVED_NAMES.has(name)) {
		return { error: `Palette name "${name}" is reserved for a /bg subcommand` };
	}
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		return { error: `Palette "${name}" must be an object` };
	}

	const raw = input as Record<string, unknown>;
	const unknownKeys = Object.keys(raw).filter((key) => !PALETTE_KEYS.has(key));
	if (unknownKeys.length > 0) {
		return { error: `Palette "${name}" has unknown field${unknownKeys.length === 1 ? "" : "s"}: ${unknownKeys.join(", ")}` };
	}

	const background = validateColor(raw.background, `palette "${name}" background`);
	if (background.error) return { error: background.error };
	const foreground = validateColor(raw.foreground, `palette "${name}" foreground`);
	if (foreground.error) return { error: foreground.error };

	let description = "Custom palette";
	if (raw.description !== undefined) {
		if (typeof raw.description !== "string") {
			return { error: `palette "${name}" description must be a string` };
		}
		const trimmed = raw.description.trim();
		if (trimmed) description = trimmed;
	}

	const palette: Palette = {
		name,
		description,
		background: background.color!,
		foreground: foreground.color!,
	};

	const optionalFields = [
		["cursor", "cursor"],
		["cursorText", "cursorText"],
		["selectionBackground", "selectionBackground"],
		["selectionForeground", "selectionForeground"],
	] as const;

	for (const [key, label] of optionalFields) {
		const value = raw[key];
		if (value === undefined) continue;
		const checked = validateColor(value, `palette "${name}" ${label}`);
		if (checked.error) return { error: checked.error };
		palette[key] = checked.color!;
	}

	return { palette };
}

function emptyConfig(path: string, exists: boolean): BgConfig {
	const palettes = new Map<string, Palette>();
	for (const palette of BUILTIN_PALETTES) {
		palettes.set(palette.name, palette);
	}
	return { path, exists, palettes, customNames: new Set(), startup: null, errors: [] };
}

export function parseConfig(text: string, path: string): BgConfig {
	const config = emptyConfig(path, true);

	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (error) {
		config.errors.push(`Invalid JSON in ${path}: ${error instanceof Error ? error.message : String(error)}`);
		return config;
	}

	if (typeof data !== "object" || data === null || Array.isArray(data)) {
		config.errors.push(`Config in ${path} must be a JSON object`);
		return config;
	}

	const raw = data as Record<string, unknown>;

	for (const key of Object.keys(raw)) {
		if (!CONFIG_KEYS.has(key)) {
			config.errors.push(`Unknown config key "${key}" in ${path}`);
		}
	}

	if (raw.$schema !== undefined && typeof raw.$schema !== "string") {
		config.errors.push(`"$schema" in ${path} must be a string`);
	}

	if (raw.palettes !== undefined) {
		if (typeof raw.palettes !== "object" || raw.palettes === null || Array.isArray(raw.palettes)) {
			config.errors.push(`"palettes" in ${path} must be an object mapping palette names to palettes`);
		} else {
			for (const [name, definition] of Object.entries(raw.palettes as Record<string, unknown>)) {
				const created = createPalette(name, definition);
				if (created.error) {
					config.errors.push(created.error);
				} else if (created.palette) {
					config.palettes.set(created.palette.name, created.palette);
					config.customNames.add(created.palette.name);
				}
			}
		}
	}

	if (raw.startup !== undefined && raw.startup !== null) {
		if (typeof raw.startup !== "string" || !raw.startup.trim()) {
			config.errors.push(`"startup" in ${path} must be a palette name or null`);
		} else {
			const startup = normalizePaletteName(raw.startup);
			if (!config.palettes.has(startup)) {
				config.errors.push(`"startup" in ${path} names unknown palette "${raw.startup}"`);
			} else {
				config.startup = startup;
			}
		}
	}

	return config;
}

function expandHome(path: string): string {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return path;
}

export function defaultConfigPath(env: Record<string, string | undefined> = process.env): string {
	const override = env.PI_BG_CONFIG?.trim();
	if (override) return resolve(expandHome(override));
	const agentDir = env.PI_CODING_AGENT_DIR?.trim();
	const root = agentDir ? resolve(expandHome(agentDir)) : join(homedir(), ".pi", "agent");
	return join(root, "pi-bg.json");
}

export function loadConfig(path: string = defaultConfigPath()): BgConfig {
	if (!existsSync(path)) {
		return emptyConfig(path, false);
	}
	try {
		return parseConfig(readFileSync(path, "utf-8"), path);
	} catch (error) {
		const config = emptyConfig(path, true);
		config.errors.push(`Could not read ${path}: ${error instanceof Error ? error.message : String(error)}`);
		return config;
	}
}

export function resolvePalette(input: string, palettes: Map<string, Palette>): PaletteResolution {
	const query = normalizePaletteName(input);
	if (!query) return { error: "Missing palette name" };

	const exact = palettes.get(query);
	if (exact) return { palette: exact };

	const matches = [...palettes.values()].filter((palette) => palette.name.startsWith(query));
	if (matches.length === 1) return { palette: matches[0] };
	if (matches.length > 1) {
		return {
			error: `Ambiguous palette "${input}": ${matches.map((palette) => palette.name).join(", ")}`,
		};
	}
	return { error: `Unknown palette "${input}". Run /bg list to see available palettes.` };
}

export function formatConfigErrors(config: BgConfig): string {
	if (config.errors.length === 0) return "";
	return `\nConfig warnings:\n${config.errors.map((error) => `  - ${error}`).join("\n")}`;
}
