import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

function expandHome(path: string): string {
	if (path === "~") return homedir();
	if (path.startsWith("~/")) return join(homedir(), path.slice(2));
	return path;
}

export function defaultStatePath(env: Record<string, string | undefined> = process.env): string {
	const override = env.PI_BG_STATE?.trim();
	if (override) return resolve(expandHome(override));
	const agentDir = env.PI_CODING_AGENT_DIR?.trim();
	const root = agentDir ? resolve(expandHome(agentDir)) : join(homedir(), ".pi", "agent");
	return join(root, "pi-bg-state.json");
}

export function loadSavedPalette(path: string = defaultStatePath()): string | null {
	if (!existsSync(path)) return null;
	try {
		const data: unknown = JSON.parse(readFileSync(path, "utf-8"));
		if (typeof data === "object" && data !== null && !Array.isArray(data)) {
			const active = (data as Record<string, unknown>).active;
			if (typeof active === "string") {
				const name = active.trim().toLowerCase();
				return name || null;
			}
		}
	} catch {
		// Ignore unreadable or malformed state files.
	}
	return null;
}

export function saveSavedPalette(name: string, path: string = defaultStatePath()): void {
	try {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, `${JSON.stringify({ active: name }, null, 2)}\n`, "utf-8");
	} catch {
		// Persistence is best effort; applying the palette must still work.
	}
}

export function clearSavedPalette(path: string = defaultStatePath()): void {
	try {
		rmSync(path, { force: true });
	} catch {
		// Ignore cleanup failures.
	}
}
