import type { BgConfig, Palette } from "./palettes.ts";
import { COLOR_POP, COLOR_PUSH, buildSetPaletteSequence, type SequenceWriter } from "./terminal.ts";

export class BgController {
	private currentConfig: BgConfig;
	private activeName: string | null = null;

	constructor(config: BgConfig) {
		this.currentConfig = config;
	}

	get config(): BgConfig {
		return this.currentConfig;
	}

	get active(): string | null {
		return this.activeName;
	}

	get activePalette(): Palette | undefined {
		if (!this.activeName) return undefined;
		return this.currentConfig.palettes.get(this.activeName);
	}

	setConfig(config: BgConfig): void {
		this.currentConfig = config;
	}

	apply(palette: Palette, write: SequenceWriter): void {
		const setSequence = buildSetPaletteSequence(palette);
		if (this.activeName === null) {
			write(COLOR_PUSH + setSequence);
		} else {
			write(setSequence);
		}
		this.activeName = palette.name;
	}

	restore(write: SequenceWriter): boolean {
		if (this.activeName === null) return false;
		write(COLOR_POP);
		this.activeName = null;
		return true;
	}
}
