import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import piBgExtension from "../extensions/bg.ts";
import { loadSavedPalette } from "../src/state.ts";
import { COLOR_POP, COLOR_PUSH } from "../src/terminal.ts";

type Handler = (event: unknown, ctx: unknown) => Promise<void> | void;

function createExtension() {
	const handlers = new Map<string, Handler>();
	let commandHandler: ((args: string, ctx: unknown) => Promise<void> | void) | undefined;
	const fakePi = {
		on(event: string, handler: Handler) {
			handlers.set(event, handler);
		},
		registerCommand(_name: string, command: { handler: (args: string, ctx: unknown) => Promise<void> | void }) {
			commandHandler = command.handler;
		},
	};
	piBgExtension(fakePi as never);
	return { handlers, command: commandHandler! };
}

async function shutdown(handlers: Map<string, Handler>, ctx: unknown): Promise<void> {
	for (const [event, handler] of handlers) {
		if (event === "session_shutdown") await handler({}, ctx);
	}
}

test("pi-bg restores colors on quit and remembers the palette for the next session", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-bg-extension-"));
	const configPath = join(dir, "pi-bg.json");
	const statePath = join(dir, "pi-bg-state.json");
	writeFileSync(configPath, JSON.stringify({ startup: null }));

	const previousConfig = process.env.PI_BG_CONFIG;
	const previousState = process.env.PI_BG_STATE;
	const previousForce = process.env.PI_BG_FORCE;
	process.env.PI_BG_CONFIG = configPath;
	process.env.PI_BG_STATE = statePath;
	process.env.PI_BG_FORCE = "1";

	const originalWrite = process.stdout.write;
	const originalIsTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
	const chunks: string[] = [];

	process.stdout.write = ((chunk: string | Uint8Array) => {
		chunks.push(String(chunk));
		return true;
	}) as typeof process.stdout.write;
	Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });

	try {
		const ctx = { mode: "tui", ui: { notify() {} } };

		const first = createExtension();
		await first.handlers.get("session_start")?.({}, ctx);
		await first.command("claude-dark", ctx);
		assert.ok(chunks.some((chunk) => chunk.includes("\x1b]21;background=#1F1E1C")));
		assert.equal(loadSavedPalette(statePath), "claude-dark");

		chunks.length = 0;
		await shutdown(first.handlers, ctx);
		assert.equal(chunks.join(""), COLOR_POP);
		assert.equal(loadSavedPalette(statePath), "claude-dark");

		chunks.length = 0;
		const second = createExtension();
		await second.handlers.get("session_start")?.({}, ctx);
		assert.ok(chunks.join("").includes(COLOR_PUSH));
		assert.ok(chunks.join("").includes("background=#1F1E1C"));

		chunks.length = 0;
		await second.command("off", ctx);
		assert.equal(chunks.join(""), COLOR_POP);
		assert.equal(loadSavedPalette(statePath), null);

		chunks.length = 0;
		await shutdown(second.handlers, ctx);
		assert.equal(chunks.join(""), "");

		chunks.length = 0;
		const third = createExtension();
		await third.handlers.get("session_start")?.({}, ctx);
		assert.equal(chunks.join(""), "");
		await shutdown(third.handlers, ctx);
	} finally {
		process.stdout.write = originalWrite;
		if (originalIsTTY) {
			Object.defineProperty(process.stdout, "isTTY", originalIsTTY);
		} else {
			delete (process.stdout as { isTTY?: boolean }).isTTY;
		}
		if (previousConfig === undefined) delete process.env.PI_BG_CONFIG;
		else process.env.PI_BG_CONFIG = previousConfig;
		if (previousState === undefined) delete process.env.PI_BG_STATE;
		else process.env.PI_BG_STATE = previousState;
		if (previousForce === undefined) delete process.env.PI_BG_FORCE;
		else process.env.PI_BG_FORCE = previousForce;
		rmSync(dir, { recursive: true, force: true });
	}
});
