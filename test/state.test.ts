import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	clearSavedPalette,
	defaultStatePath,
	loadSavedPalette,
	saveSavedPalette,
} from "../src/state.ts";

test("defaultStatePath respects PI_BG_STATE, PI_CODING_AGENT_DIR, and home", () => {
	assert.equal(defaultStatePath({ PI_BG_STATE: "/tmp/custom-state.json" }), "/tmp/custom-state.json");
	assert.equal(defaultStatePath({ PI_BG_STATE: "~/state.json" }), join(homedir(), "state.json"));
	assert.equal(
		defaultStatePath({ PI_CODING_AGENT_DIR: "/tmp/agent" }),
		join("/tmp/agent", "pi-bg-state.json"),
	);
	assert.equal(defaultStatePath({}), join(homedir(), ".pi", "agent", "pi-bg-state.json"));
});

test("saved palette round-trips, normalizes names, clears, and tolerates broken files", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-bg-state-"));
	const statePath = join(dir, "nested", "pi-bg-state.json");
	try {
		assert.equal(loadSavedPalette(statePath), null);

		saveSavedPalette("CLAUDE-DARK", statePath);
		assert.equal(loadSavedPalette(statePath), "claude-dark");

		clearSavedPalette(statePath);
		assert.equal(loadSavedPalette(statePath), null);
		clearSavedPalette(statePath);

		writeFileSync(join(dir, "bad.json"), "{ nope");
		assert.equal(loadSavedPalette(join(dir, "bad.json")), null);

		writeFileSync(join(dir, "blank.json"), JSON.stringify({ active: "  " }));
		assert.equal(loadSavedPalette(join(dir, "blank.json")), null);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
