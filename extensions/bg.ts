import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBgCompletions, runBgCommand, type BgCommandOptions } from "../src/commands.ts";
import { BgController } from "../src/controller.ts";
import { formatConfigErrors, loadConfig } from "../src/palettes.ts";
import { clearSavedPalette, loadSavedPalette, saveSavedPalette } from "../src/state.ts";
import { checkTerminalSupport, writeToTerminal, type SequenceWriter } from "../src/terminal.ts";

const CONTROLLERS = Symbol.for("faris.pi-bg.active-controllers");
type GlobalWithControllers = typeof globalThis & { [CONTROLLERS]?: Set<BgController> };

function activeControllers(): Set<BgController> {
	const g = globalThis as GlobalWithControllers;
	let controllers = g[CONTROLLERS];
	if (!controllers) {
		controllers = new Set<BgController>();
		g[CONTROLLERS] = controllers;
		process.on("exit", () => {
			for (const controller of [...controllers!]) {
				controller.restore((sequence) => {
					writeToTerminal(sequence);
				});
			}
			controllers!.clear();
		});
	}
	return controllers;
}

export default function piBgExtension(pi: ExtensionAPI) {
	const controller = new BgController(loadConfig());
	const controllers = activeControllers();
	const write: SequenceWriter = (sequence) => {
		writeToTerminal(sequence);
	};

	function commandOptions(): BgCommandOptions {
		return {
			controller,
			write,
			isTTY: process.stdout.isTTY,
			env: process.env,
			loadConfig: () => loadConfig(),
			onPaletteApplied: (name) => {
				saveSavedPalette(name);
			},
			onPaletteCleared: () => {
				clearSavedPalette();
			},
		};
	}

	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;

		// A previous session may have ended without a shutdown hook; never stack twice.
		controller.restore(write);
		const config = loadConfig();
		controller.setConfig(config);
		controllers.add(controller);

		if (config.errors.length > 0) {
			ctx.ui.notify(`pi-bg${formatConfigErrors(config)}`, "warning");
		}

		if (config.startup) {
			const result = runBgCommand(config.startup, commandOptions());
			if (result.level === "error") {
				ctx.ui.notify(result.message, "warning");
			}
			return;
		}

		const saved = loadSavedPalette();
		if (!saved || !config.palettes.has(saved)) return;
		if (!checkTerminalSupport({ isTTY: process.stdout.isTTY, env: process.env }).supported) return;
		runBgCommand(saved, commandOptions());
	});

	pi.on("session_shutdown", async () => {
		controller.restore(write);
		controllers.delete(controller);
	});

	pi.registerCommand("bg", {
		description: "Set or inspect Kitty terminal background palettes",
		getArgumentCompletions: (prefix) => getBgCompletions(prefix, controller.config, controller.active),
		handler: async (args, ctx) => {
			const result = runBgCommand(args, commandOptions());
			ctx.ui.notify(result.message, result.level);
		},
	});
}
