import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getBgCompletions, runBgCommand, type BgCommandOptions } from "../src/commands.ts";
import { BgController } from "../src/controller.ts";
import { formatConfigErrors, loadConfig } from "../src/palettes.ts";
import { writeToTerminal, type SequenceWriter } from "../src/terminal.ts";

export default function piBgExtension(pi: ExtensionAPI) {
	const controller = new BgController(loadConfig());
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
		};
	}

	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;

		const config = loadConfig();
		controller.setConfig(config);

		if (config.errors.length > 0) {
			ctx.ui.notify(`pi-bg${formatConfigErrors(config)}`, "warning");
		}

		if (config.startup) {
			const result = runBgCommand(config.startup, commandOptions());
			if (result.level === "error") {
				ctx.ui.notify(result.message, "warning");
			}
		}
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
