import assert from "node:assert/strict";
import test from "node:test";
import { BgController } from "../src/controller.ts";
import { BUILTIN_PALETTES, parseConfig, type Palette } from "../src/palettes.ts";
import {
	COLOR_POP,
	COLOR_PUSH,
	ST,
	buildSetPaletteSequence,
	checkTerminalSupport,
	writeToTerminal,
} from "../src/terminal.ts";

function builtin(name: string): Palette {
	const palette = BUILTIN_PALETTES.find((candidate) => candidate.name === name);
	assert.ok(palette, `missing built-in ${name}`);
	return palette;
}

test("buildSetPaletteSequence maps all palette fields to Kitty OSC 21 keys", () => {
	const sequence = buildSetPaletteSequence(builtin("claude-dark"));
	assert.equal(
		sequence,
		`\x1b]21;background=#1F1E1C;foreground=#E8E6E1;cursor=#D97757;cursor_text=#1F1E1C;selection_background=#3A3530;selection_foreground=#E8E6E1${ST}`,
	);
});

test("buildSetPaletteSequence skips optional fields that are absent", () => {
	const sequence = buildSetPaletteSequence({
		name: "minimal",
		description: "Minimal",
		background: "#101010",
		foreground: "#F0F0F0",
	});
	assert.equal(sequence, `\x1b]21;background=#101010;foreground=#F0F0F0${ST}`);
});

test("checkTerminalSupport accepts direct Kitty windows", () => {
	assert.deepEqual(checkTerminalSupport({ isTTY: true, env: { KITTY_WINDOW_ID: "1" } }), { supported: true });
	assert.deepEqual(checkTerminalSupport({ isTTY: true, env: { TERM: "xterm-kitty" } }), { supported: true });
	assert.deepEqual(checkTerminalSupport({ isTTY: true, env: { TERM_PROGRAM: "kitty" } }), { supported: true });
});

test("checkTerminalSupport rejects pipes, tmux, screen, and other terminals", () => {
	const notTty = checkTerminalSupport({ isTTY: false, env: { KITTY_WINDOW_ID: "1" } });
	assert.equal(notTty.supported, false);
	assert.match(notTty.reason ?? "", /not a terminal/);

	const tmux = checkTerminalSupport({ isTTY: true, env: { KITTY_WINDOW_ID: "1", TMUX: "/tmp/tmux" } });
	assert.equal(tmux.supported, false);
	assert.match(tmux.reason ?? "", /tmux and screen/);

	const screen = checkTerminalSupport({ isTTY: true, env: { TERM: "xterm-kitty", STY: "123.pts" } });
	assert.equal(screen.supported, false);
	assert.match(screen.reason ?? "", /tmux and screen/);

	const other = checkTerminalSupport({ isTTY: true, env: { TERM: "xterm-256color" } });
	assert.equal(other.supported, false);
	assert.match(other.reason ?? "", /not a direct Kitty window/);
});

test("PI_BG_FORCE bypasses the emulator check but still needs a TTY", () => {
	assert.deepEqual(
		checkTerminalSupport({ isTTY: true, env: { TERM: "xterm-256color", PI_BG_FORCE: "1" } }),
		{ supported: true, forced: true },
	);
	assert.equal(
		checkTerminalSupport({ isTTY: false, env: { KITTY_WINDOW_ID: "1", PI_BG_FORCE: "1" } }).supported,
		false,
	);
});

test("writeToTerminal swallows closed-stream errors", () => {
	const chunks: string[] = [];
	assert.equal(writeToTerminal("abc", { write: (chunk) => chunks.push(chunk) }), true);
	assert.deepEqual(chunks, ["abc"]);
	assert.equal(
		writeToTerminal("abc", {
			write: () => {
				throw new Error("closed");
			},
		}),
		false,
	);
});

test("BgController pushes once, sets on changes, and pops on restore", () => {
	const config = parseConfig("{}", "/tmp/pi-bg.json");
	const controller = new BgController(config);
	const writes: string[] = [];
	const write = (sequence: string) => writes.push(sequence);
	const dark = builtin("claude-dark");
	const light = builtin("claude-light");

	assert.equal(controller.active, null);
	controller.apply(dark, write);
	assert.equal(controller.active, "claude-dark");
	assert.equal(writes.length, 1);
	assert.equal(writes[0], COLOR_PUSH + buildSetPaletteSequence(dark));

	controller.apply(light, write);
	assert.equal(controller.active, "claude-light");
	assert.equal(writes.length, 2);
	assert.equal(writes[1], buildSetPaletteSequence(light));
	assert.equal(writes[1].includes("30001"), false);

	assert.equal(controller.restore(write), true);
	assert.equal(controller.active, null);
	assert.equal(writes.length, 3);
	assert.equal(writes[2], COLOR_POP);

	assert.equal(controller.restore(write), false);
	assert.equal(writes.length, 3);
});

test("BgController keeps its active palette across config replacement", () => {
	const initial = parseConfig("{}", "/tmp/a.json");
	const controller = new BgController(initial);
	const writes: string[] = [];
	const write = (sequence: string) => writes.push(sequence);
	controller.apply(builtin("claude-dark"), write);

	controller.setConfig(parseConfig("{}", "/tmp/b.json"));
	assert.equal(controller.active, "claude-dark");
	assert.equal(controller.activePalette?.name, "claude-dark");
	assert.equal(controller.config.path, "/tmp/b.json");
});
