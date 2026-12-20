import type { Palette } from "./palettes.ts";

export const COLOR_PUSH = "\x1b]30001\x1b\\";
export const COLOR_POP = "\x1b]30101\x1b\\";
export const ST = "\x1b\\";

const PALETTE_FIELDS: ReadonlyArray<readonly [keyof Palette, string]> = [
	["background", "background"],
	["foreground", "foreground"],
	["cursor", "cursor"],
	["cursorText", "cursor_text"],
	["selectionBackground", "selection_background"],
	["selectionForeground", "selection_foreground"],
];

export function buildSetPaletteSequence(palette: Palette): string {
	const pairs: string[] = [];
	for (const [field, kittyKey] of PALETTE_FIELDS) {
		const value = palette[field];
		if (typeof value === "string" && value.length > 0) {
			pairs.push(`${kittyKey}=${value}`);
		}
	}
	return `\x1b]21;${pairs.join(";")}${ST}`;
}

export interface TerminalSupport {
	supported: boolean;
	reason?: string;
	forced?: boolean;
}

export interface TerminalCheckOptions {
	isTTY?: boolean;
	env?: Record<string, string | undefined>;
}

export function checkTerminalSupport(options: TerminalCheckOptions = {}): TerminalSupport {
	const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
	const env = options.env ?? process.env;

	if (!isTTY) {
		return { supported: false, reason: "stdout is not a terminal" };
	}
	if (env.PI_BG_FORCE === "1") {
		return { supported: true, forced: true };
	}
	if (env.TMUX || env.STY) {
		return { supported: false, reason: "tmux and screen do not pass Kitty color controls through" };
	}
	if (env.KITTY_WINDOW_ID || env.TERM === "xterm-kitty" || env.TERM_PROGRAM === "kitty") {
		return { supported: true };
	}
	return {
		supported: false,
		reason: "not a direct Kitty window (KITTY_WINDOW_ID is unset and TERM is not xterm-kitty)",
	};
}

export interface TerminalOutputStream {
	write(chunk: string): unknown;
}

export function writeToTerminal(sequence: string, stream: TerminalOutputStream = process.stdout): boolean {
	try {
		stream.write(sequence);
		return true;
	} catch {
		return false;
	}
}

export type SequenceWriter = (sequence: string) => void;
