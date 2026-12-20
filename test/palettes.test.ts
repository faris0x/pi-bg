import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	BUILTIN_PALETTES,
	createPalette,
	defaultConfigPath,
	loadConfig,
	parseConfig,
	resolvePalette,
} from "../src/palettes.ts";

test("built-in palettes include Claude Dark and Claude Light with their canvas colors", () => {
	assert.equal(BUILTIN_PALETTES.length, 10);
	const dark = BUILTIN_PALETTES.find((palette) => palette.name === "claude-dark");
	const light = BUILTIN_PALETTES.find((palette) => palette.name === "claude-light");
	assert.ok(dark);
	assert.ok(light);
	assert.equal(dark.background, "#1F1E1C");
	assert.equal(dark.foreground, "#E8E6E1");
	assert.equal(light.background, "#F7F4EE");
	assert.equal(light.foreground, "#2B2926");
});

test("every built-in palette passes custom palette validation", () => {
	for (const palette of BUILTIN_PALETTES) {
		const { name, ...definition } = palette;
		const created = createPalette(name, definition);
		assert.equal(created.error, undefined, `${name}: ${created.error}`);
		assert.deepEqual(created.palette, palette);
	}
});

test("parseConfig merges custom palettes, overrides, and startup into built-ins", () => {
	const config = parseConfig(
		JSON.stringify({
			startup: "Frost",
			palettes: {
				frost: {
					description: "Cold blue dusk",
					background: "#141C24",
					foreground: "#DDE7EF",
					cursor: "#9CC7E8",
				},
				"claude-dark": {
					background: "#111111",
					foreground: "#EEEEEE",
				},
			},
		}),
		"/tmp/pi-bg.json",
	);

	assert.deepEqual(config.errors, []);
	assert.equal(config.exists, true);
	assert.equal(config.palettes.size, BUILTIN_PALETTES.length + 1);
	assert.equal(config.startup, "frost");
	assert.equal(config.customNames.size, 2);
	assert.equal(config.palettes.get("claude-dark")?.background, "#111111");
	assert.equal(config.palettes.get("claude-dark")?.description, "Custom palette");
	assert.equal(config.palettes.get("frost")?.cursor, "#9CC7E8");
});

test("parseConfig accepts an empty object as built-ins only", () => {
	const config = parseConfig("{}", "/tmp/pi-bg.json");
	assert.deepEqual(config.errors, []);
	assert.equal(config.palettes.size, BUILTIN_PALETTES.length);
	assert.equal(config.customNames.size, 0);
	assert.equal(config.startup, null);
});

test("parseConfig reports invalid JSON and non-object roots", () => {
	assert.match(parseConfig("{ nope", "/tmp/a.json").errors[0], /Invalid JSON in \/tmp\/a\.json/);
	assert.match(parseConfig("[]", "/tmp/a.json").errors[0], /must be a JSON object/);
});

test("parseConfig reports unknown keys while keeping valid palettes", () => {
	const config = parseConfig(
		JSON.stringify({
			extra: true,
			palettes: {
				frost: { background: "#111111", foreground: "#EEEEEE", glow: "yes" },
				ok: { background: "#222222", foreground: "#DDDDDD" },
			},
		}),
		"/tmp/pi-bg.json",
	);
	assert.ok(config.errors.some((error) => error.includes('Unknown config key "extra"')));
	assert.ok(config.errors.some((error) => error.includes('unknown field: glow')));
	assert.ok(config.palettes.has("frost") === false);
	assert.ok(config.palettes.has("ok"));
});

test("palette validation rejects bad names, reserved names, and unsafe colors", () => {
	assert.match(createPalette("set", { background: "#000", foreground: "#fff" }).error ?? "", /reserved/);
	assert.match(createPalette("restore", { background: "#000", foreground: "#fff" }).error ?? "", /reserved/);
	assert.match(createPalette("-bad", { background: "#000", foreground: "#fff" }).error ?? "", /must start/);
	assert.match(createPalette("bad name", { background: "#000", foreground: "#fff" }).error ?? "", /must start/);
	assert.match(createPalette("ok", { background: "#000;foreground=red", foreground: "#fff" }).error ?? "", /not allowed/);
	assert.match(createPalette("ok", { background: "red blue", foreground: "#fff" }).error ?? "", /not allowed/);
	assert.match(createPalette("ok", { background: "", foreground: "#fff" }).error ?? "", /must not be empty/);
	assert.match(createPalette("ok", { foreground: "#fff" }).error ?? "", /background must be a color string/);
	assert.match(
		createPalette("ok", { background: "#000", foreground: "#fff", cursor: 5 }).error ?? "",
		/cursor must be a color string/,
	);
	assert.match(
		createPalette("ok", { background: "#000", foreground: "#fff", description: 5 }).error ?? "",
		/description must be a string/,
	);
});

test("createPalette normalizes names to lowercase", () => {
	const created = createPalette("Frost", { background: "#141C24", foreground: "#DDE7EF" });
	assert.equal(created.palette?.name, "frost");
});

test("startup validation requires a known palette", () => {
	const missing = parseConfig(JSON.stringify({ startup: "nope" }), "/tmp/pi-bg.json");
	assert.match(missing.errors[0], /unknown palette "nope"/);
	assert.equal(missing.startup, null);

	const wrongType = parseConfig(JSON.stringify({ startup: 5 }), "/tmp/pi-bg.json");
	assert.match(wrongType.errors[0], /must be a palette name or null/);

	const blank = parseConfig(JSON.stringify({ startup: "  " }), "/tmp/pi-bg.json");
	assert.match(blank.errors[0], /must be a palette name or null/);
});

test("resolvePalette supports exact, case-insensitive, and unique prefix matches", () => {
	const config = parseConfig("{}", "/tmp/pi-bg.json");
	assert.equal(resolvePalette("claude-dark", config.palettes).palette?.name, "claude-dark");
	assert.equal(resolvePalette("CLAUDE-DARK", config.palettes).palette?.name, "claude-dark");
	assert.equal(resolvePalette("claude-l", config.palettes).palette?.name, "claude-light");
	const ambiguous = resolvePalette("claude", config.palettes);
	assert.equal(ambiguous.palette, undefined);
	assert.match(ambiguous.error ?? "", /Ambiguous palette "claude": claude-dark, claude-light/);
	const unknown = resolvePalette("nope", config.palettes);
	assert.equal(unknown.palette, undefined);
	assert.match(unknown.error ?? "", /Unknown palette "nope"\. Run \/bg list/);
});

test("defaultConfigPath respects PI_BG_CONFIG, PI_CODING_AGENT_DIR, and home", () => {
	assert.equal(defaultConfigPath({ PI_BG_CONFIG: "/tmp/custom.json" }), "/tmp/custom.json");
	assert.equal(defaultConfigPath({ PI_BG_CONFIG: "~/custom.json" }), join(homedir(), "custom.json"));
	assert.equal(defaultConfigPath({ PI_CODING_AGENT_DIR: "/tmp/agent" }), join("/tmp/agent", "pi-bg.json"));
	assert.equal(defaultConfigPath({}), join(homedir(), ".pi", "agent", "pi-bg.json"));
});

test("loadConfig handles absent and present config files", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-bg-test-"));
	try {
		const missingPath = join(dir, "missing.json");
		const missing = loadConfig(missingPath);
		assert.equal(missing.exists, false);
		assert.deepEqual(missing.errors, []);
		assert.equal(missing.palettes.size, BUILTIN_PALETTES.length);

		const configPath = join(dir, "pi-bg.json");
		writeFileSync(configPath, JSON.stringify({ palettes: { frost: { background: "#141C24", foreground: "#DDE7EF" } } }));
		const loaded = loadConfig(configPath);
		assert.equal(loaded.exists, true);
		assert.deepEqual(loaded.errors, []);
		assert.ok(loaded.palettes.has("frost"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the example config is valid and defines the frost palette", () => {
	const exampleUrl = new URL("../examples/pi-bg.json", import.meta.url);
	const config = parseConfig(readFileSync(exampleUrl, "utf-8"), exampleUrl.pathname);
	assert.deepEqual(config.errors, []);
	assert.equal(config.customNames.has("frost"), true);
	assert.equal(config.startup, null);
});

test("the JSON schema is valid JSON", () => {
	const schemaUrl = new URL("../pi-bg.schema.json", import.meta.url);
	const schema = JSON.parse(readFileSync(schemaUrl, "utf-8"));
	assert.equal(schema.title, "pi-bg configuration");
});
