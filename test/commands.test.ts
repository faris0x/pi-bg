import assert from "node:assert/strict";
import test from "node:test";
import { getBgCompletions, runBgCommand, type BgCommandOptions } from "../src/commands.ts";
import { BgController } from "../src/controller.ts";
import { parseConfig, type BgConfig } from "../src/palettes.ts";
import { COLOR_POP, COLOR_PUSH, buildSetPaletteSequence } from "../src/terminal.ts";

interface Harness {
	controller: BgController;
	writes: string[];
	options: BgCommandOptions;
	setNextConfig(config: BgConfig): void;
	readonly loads: number;
}

function makeHarness(
	initialConfig: BgConfig = parseConfig("{}", "/tmp/pi-bg-test.json"),
): Harness {
	let nextConfig = initialConfig;
	let loads = 0;
	const controller = new BgController(initialConfig);
	const writes: string[] = [];
	const options: BgCommandOptions = {
		controller,
		write: (sequence) => writes.push(sequence),
		isTTY: true,
		env: { KITTY_WINDOW_ID: "123" },
		loadConfig: () => {
			loads += 1;
			return nextConfig;
		},
	};
	return {
		controller,
		writes,
		options,
		setNextConfig(config) {
			nextConfig = config;
		},
		get loads() {
			return loads;
		},
	};
}

test("empty arguments show status", () => {
	const harness = makeHarness();
	const result = runBgCommand("", harness.options);
	assert.equal(result.level, "info");
	assert.match(result.message, /^pi-bg status/);
	assert.match(result.message, /Palette: off/);
});

test("shorthand, set, use, and unique prefixes apply palettes through one push", () => {
	const harness = makeHarness();

	const first = runBgCommand("claude-dark", harness.options);
	assert.equal(first.level, "info");
	assert.match(first.message, /Background set to claude-dark/);
	assert.equal(harness.writes.length, 1);
	assert.equal(harness.writes[0], COLOR_PUSH + buildSetPaletteSequence(harness.controller.activePalette!));
	assert.equal(harness.controller.active, "claude-dark");

	const second = runBgCommand("set claude-l", harness.options);
	assert.equal(second.level, "info");
	assert.match(second.message, /Background set to claude-light/);
	assert.equal(harness.writes.length, 2);
	assert.equal(harness.writes[1].includes("30001"), false);
	assert.match(harness.writes[1], /background=#F7F4EE;foreground=#2B2926/);
	assert.equal(harness.controller.active, "claude-light");

	const third = runBgCommand("use CLAUDE-D", harness.options);
	assert.equal(third.level, "info");
	assert.match(third.message, /Background set to claude-dark/);
	assert.equal(harness.writes.length, 3);
	assert.equal(harness.writes[2].includes("30001"), false);
	assert.equal(harness.controller.active, "claude-dark");
});

test("unknown and ambiguous palettes fail without writing", () => {
	const harness = makeHarness();

	const ambiguous = runBgCommand("claude", harness.options);
	assert.equal(ambiguous.level, "error");
	assert.match(ambiguous.message, /Ambiguous palette "claude": claude-dark, claude-light/);
	assert.equal(harness.writes.length, 0);
	assert.equal(harness.controller.active, null);

	const unknown = runBgCommand("set nope", harness.options);
	assert.equal(unknown.level, "error");
	assert.match(unknown.message, /Unknown palette "nope"\. Run \/bg list/);
	assert.equal(harness.writes.length, 0);
});

test("usage mistakes return warnings without writing", () => {
	const harness = makeHarness();

	const missing = runBgCommand("set", harness.options);
	assert.equal(missing.level, "warning");
	assert.equal(missing.message, "Usage: /bg set <palette>");

	const extraSet = runBgCommand("set claude-dark extra", harness.options);
	assert.equal(extraSet.level, "warning");
	assert.match(extraSet.message, /Palette names cannot contain spaces/);

	const extraList = runBgCommand("list extra", harness.options);
	assert.equal(extraList.level, "warning");
	assert.match(extraList.message, /Unexpected argument "extra"/);

	const extraShorthand = runBgCommand("claude-dark extra", harness.options);
	assert.equal(extraShorthand.level, "warning");
	assert.match(extraShorthand.message, /Unexpected argument "extra"/);

	assert.equal(harness.writes.length, 0);
});

test("non-Kitty terminals, tmux, and pipes are refused", () => {
	const harness = makeHarness();
	const base = harness.options;

	const other = runBgCommand("claude-dark", { ...base, env: { TERM: "xterm-256color" } });
	assert.equal(other.level, "error");
	assert.match(other.message, /not a direct Kitty window/);

	const tmux = runBgCommand("claude-dark", {
		...base,
		env: { KITTY_WINDOW_ID: "123", TMUX: "/tmp/tmux" },
	});
	assert.equal(tmux.level, "error");
	assert.match(tmux.message, /tmux and screen/);

	const pipe = runBgCommand("claude-dark", { ...base, isTTY: false });
	assert.equal(pipe.level, "error");
	assert.match(pipe.message, /not a terminal/);

	assert.equal(harness.writes.length, 0);

	const forced = runBgCommand("claude-dark", {
		...base,
		env: { TERM: "xterm-256color", PI_BG_FORCE: "1" },
	});
	assert.equal(forced.level, "info");
	assert.equal(harness.writes.length, 1);
});

test("off, restore, and reset pop the pushed colors once", () => {
	const harness = makeHarness();

	const idle = runBgCommand("off", harness.options);
	assert.equal(idle.level, "info");
	assert.match(idle.message, /No pi-bg palette is active/);
	assert.equal(harness.writes.length, 0);

	runBgCommand("claude-dark", harness.options);
	const off = runBgCommand("off", harness.options);
	assert.equal(off.level, "info");
	assert.equal(off.message, "Restored the window's previous colors.");
	assert.equal(harness.writes.at(-1), COLOR_POP);
	assert.equal(harness.controller.active, null);

	const again = runBgCommand("restore", harness.options);
	assert.match(again.message, /No pi-bg palette is active/);
	assert.equal(harness.writes.filter((sequence) => sequence === COLOR_POP).length, 1);

	runBgCommand("claude-light", harness.options);
	const reset = runBgCommand("reset", harness.options);
	assert.equal(reset.message, "Restored the window's previous colors.");
	assert.equal(harness.writes.filter((sequence) => sequence === COLOR_POP).length, 2);
});

test("list marks the active, custom, and override palettes", () => {
	const config = parseConfig(
		JSON.stringify({
			palettes: {
				frost: { description: "Cold blue dusk", background: "#141C24", foreground: "#DDE7EF" },
				"claude-light": { background: "#FFFDF8", foreground: "#111111" },
			},
		}),
		"/tmp/pi-bg.json",
	);
	const harness = makeHarness(config);
	runBgCommand("claude-dark", harness.options);

	const result = runBgCommand("ls", harness.options);
	assert.equal(result.level, "info");
	assert.match(result.message, /Available palettes \(11; 10 built-in, 2 custom definitions\):/);
	assert.match(result.message, /claude-dark\s+#1F1E1C \/ #E8E6E1\s+Claude Code warm charcoal\s+\[active\]/);
	assert.match(result.message, /claude-light\s+#FFFDF8 \/ #111111\s+Custom palette\s+\[custom override\]/);
	assert.match(result.message, /frost\s+#141C24 \/ #DDE7EF\s+Cold blue dusk\s+\[custom\]/);
});

test("status reports active palette, canvas, terminal, config, and startup", () => {
	const config = parseConfig(
		JSON.stringify({ startup: "claude-dark" }),
		"/tmp/pi-bg.json",
	);
	const harness = makeHarness(config);

	const inactive = runBgCommand("status", harness.options);
	assert.equal(inactive.level, "info");
	assert.match(inactive.message, /Palette: off/);
	assert.match(inactive.message, /Terminal: Kitty color control available/);
	assert.match(inactive.message, /Config: \/tmp\/pi-bg\.json \(loaded\)/);
	assert.match(inactive.message, /Startup: claude-dark/);

	runBgCommand("claude-dark", harness.options);
	const active = runBgCommand("status", harness.options);
	assert.match(active.message, /Palette: claude-dark \(Claude Code warm charcoal\)/);
	assert.match(active.message, /Canvas: #1F1E1C background, #E8E6E1 foreground/);

	const forced = runBgCommand("status", {
		...harness.options,
		env: { TERM: "xterm-256color", PI_BG_FORCE: "1" },
	});
	assert.match(forced.message, /Terminal: Kitty color protocol forced by PI_BG_FORCE/);

	const unsupported = runBgCommand("status", {
		...harness.options,
		env: { TERM: "xterm-256color" },
	});
	assert.match(unsupported.message, /Terminal: unavailable \(not a direct Kitty window/);
});

test("status surfaces config warnings", () => {
	const config = parseConfig("{ bad", "/tmp/broken.json");
	const harness = makeHarness(config);
	const result = runBgCommand("status", harness.options);
	assert.equal(result.level, "warning");
	assert.match(result.message, /Config warnings:/);
	assert.match(result.message, /Invalid JSON in \/tmp\/broken\.json/);
});

test("reload re-applies a changed active palette without pushing again", () => {
	const harness = makeHarness(parseConfig("{}", "/tmp/old.json"));
	runBgCommand("claude-dark", harness.options);
	assert.equal(harness.writes.length, 1);

	const nextConfig = parseConfig(
		JSON.stringify({
			palettes: {
				"claude-dark": {
					description: "Changed Claude Dark",
					background: "#010203",
					foreground: "#F0F0F0",
				},
			},
		}),
		"/tmp/new.json",
	);
	harness.setNextConfig(nextConfig);

	const result = runBgCommand("reload", harness.options);
	assert.equal(result.level, "info");
	assert.match(result.message, /Reloaded \/tmp\/new\.json\./);
	assert.match(result.message, /Re-applied claude-dark\./);
	assert.equal(harness.loads, 1);
	assert.equal(harness.controller.config.path, "/tmp/new.json");
	assert.equal(harness.controller.active, "claude-dark");
	assert.equal(harness.writes.length, 2);
	assert.equal(harness.writes[1].includes("30001"), false);
	assert.match(harness.writes[1], /background=#010203;foreground=#F0F0F0/);
	assert.equal(harness.writes[1], buildSetPaletteSequence(harness.controller.activePalette!));
});

test("reload restores colors when the active custom palette disappears", () => {
	const initial = parseConfig(
		JSON.stringify({
			palettes: { frost: { background: "#141C24", foreground: "#DDE7EF" } },
		}),
		"/tmp/custom.json",
	);
	const harness = makeHarness(initial);
	runBgCommand("frost", harness.options);
	assert.equal(harness.writes.length, 1);

	harness.setNextConfig(parseConfig("{}", "/tmp/default.json"));
	const result = runBgCommand("reload", harness.options);
	assert.equal(result.level, "warning");
	assert.match(result.message, /Palette frost no longer exists; restored the window's previous colors\./);
	assert.equal(harness.controller.active, null);
	assert.equal(harness.writes.length, 2);
	assert.equal(harness.writes[1], COLOR_POP);
});

test("reload with broken config reports warnings", () => {
	const harness = makeHarness(parseConfig("{}", "/tmp/ok.json"));
	harness.setNextConfig(parseConfig("{ broken", "/tmp/broken.json"));
	const result = runBgCommand("reload", harness.options);
	assert.equal(result.level, "warning");
	assert.match(result.message, /Config warnings:/);
	assert.match(result.message, /Invalid JSON in \/tmp\/broken\.json/);
	assert.equal(harness.writes.length, 0);
});

test("help lists the command surface", () => {
	const harness = makeHarness();
	const result = runBgCommand("help", harness.options);
	assert.equal(result.level, "info");
	assert.match(result.message, /\/bg <palette>/);
	assert.match(result.message, /\/bg set <palette>/);
	assert.match(result.message, /\/bg reload/);
	assert.match(result.message, /Config: \/tmp\/pi-bg-test\.json/);
	const alias = runBgCommand("--help", harness.options);
	assert.equal(alias.message, result.message);
});

test("completions cover subcommands, palettes, and set targets", () => {
	const config = parseConfig(
		JSON.stringify({
			palettes: { frost: { background: "#141C24", foreground: "#DDE7EF" } },
		}),
		"/tmp/pi-bg.json",
	);

	const top = getBgCompletions("", config, "claude-dark") ?? [];
	const setItem = top.find((item) => item.label === "set");
	assert.equal(setItem?.value, "set ");
	assert.ok(top.some((item) => item.value === "status"));
	assert.ok(top.some((item) => item.value === "claude-dark"));
	assert.ok(top.some((item) => item.value === "frost"));
	const activeItem = top.find((item) => item.label === "claude-dark");
	assert.match(activeItem?.description ?? "", /active/);

	const claude = getBgCompletions("cl", config, null) ?? [];
	assert.deepEqual(
		claude.map((item) => item.value),
		["claude-dark", "claude-light"],
	);
	assert.equal(claude.some((item) => item.value.includes(" ")), false);

	const setPrefix = getBgCompletions("set cl", config, "claude-dark") ?? [];
	assert.deepEqual(
		setPrefix.map((item) => item.value),
		["set claude-dark", "set claude-light"],
	);
	assert.match(setPrefix[0].description ?? "", /active/);

	const allTargets = getBgCompletions("set ", config) ?? [];
	assert.ok(allTargets.some((item) => item.value === "set frost"));

	const upper = getBgCompletions("SET cl", config) ?? [];
	assert.deepEqual(
		upper.map((item) => item.value),
		["set claude-dark", "set claude-light"],
	);

	const frost = getBgCompletions("set fr", config) ?? [];
	assert.deepEqual(frost.map((item) => item.value), ["set frost"]);
	assert.match(frost[0].description ?? "", /custom/);

	assert.equal(getBgCompletions("zzz", config), null);
	assert.equal(getBgCompletions("off extra", config), null);
	assert.equal(getBgCompletions("set claude-dark extra", config), null);
	assert.equal(getBgCompletions("set zzz", config), null);
});
