import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import piBgExtension from "../extensions/bg.ts";
import { COLOR_POP } from "../src/terminal.ts";

type Handler = (event: unknown, ctx: unknown) => Promise<void> | void;

test("pi-bg keeps the applied palette when a session shuts down or the process exits", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-bg-extension-"));
	const configPath = join(dir, "pi-bg.json");
	writeFileSync(configPath, JSON.stringify({ startup: null }));

	const previousConfig = process.env.PI_BG_CONFIG;
	const previousForce = process.env.PI_BG_FORCE;
	process.env.PI_BG_CONFIG = configPath;
	process.env.PI_BG_FORCE = "1";

	const originalWrite = process.stdout.write;
	const originalIsTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
	const chunks: string[] = [];
	const exitListenersBefore = process.listenerCount("exit");

	process.stdout.write = ((chunk: string | Uint8Array) => {
		chunks.push(String(chunk));
		return true;
	}) as typeof process.stdout.write;
	Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });

	try {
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
		const ctx = { mode: "tui", ui: { notify() {} } };

		await handlers.get("session_start")?.({}, ctx);
		assert.ok(commandHandler);
		await commandHandler("claude-dark", ctx);
		assert.ok(chunks.some((chunk) => chunk.includes("\x1b]21;background=#1F1E1C")));

		const beforeShutdown = chunks.length;
		for (const [event, handler] of handlers) {
			if (event === "session_shutdown") await handler({}, ctx);
		}
		assert.equal(chunks.slice(beforeShutdown).join("").includes(COLOR_POP), false);
		assert.equal(process.listenerCount("exit"), exitListenersBefore);
	} finally {
		process.stdout.write = originalWrite;
		if (originalIsTTY) {
			Object.defineProperty(process.stdout, "isTTY", originalIsTTY);
		} else {
			delete (process.stdout as { isTTY?: boolean }).isTTY;
		}
		if (previousConfig === undefined) delete process.env.PI_BG_CONFIG;
		else process.env.PI_BG_CONFIG = previousConfig;
		if (previousForce === undefined) delete process.env.PI_BG_FORCE;
		else process.env.PI_BG_FORCE = previousForce;
		rmSync(dir, { recursive: true, force: true });
	}
});
