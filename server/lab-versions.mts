// Lab traceability, U533287: a version manifest that ties an experiment's runs, requests, tool
// calls and results back to the exact component versions. Every field that cannot be determined
// is listed under `unknown` rather than guessed, so a trace never silently claims a version it
// did not observe.
import fs from "node:fs";
import path from "node:path";

export interface LabVersionManifest {
	pi: string;
	mobile: string;
	model: string;
	extensions: string[];
	unknown: string[];
}

interface ManifestInput {
	piVersion?: string;
	mobileVersion?: string;
	model?: { provider: string; id: string };
	extensionNames?: string[];
}

/** Assemble the manifest; any field that is absent or empty is reported under `unknown`. */
export function labVersionManifest(input: ManifestInput): LabVersionManifest {
	const unknown: string[] = [];
	const pi = input.piVersion?.trim();
	const mobile = input.mobileVersion?.trim();
	const model = input.model && input.model.provider && input.model.id ? `${input.model.provider}/${input.model.id}` : "";
	const extensions = (input.extensionNames ?? []).map((n) => n.trim()).filter(Boolean);
	if (!pi) unknown.push("pi");
	if (!mobile) unknown.push("mobile");
	if (!model) unknown.push("model");
	if (extensions.length === 0) unknown.push("extensions");
	return { pi: pi ?? "unknown", mobile: mobile ?? "unknown", model: model || "unknown", extensions, unknown };
}

/** Read a package.json version field without importing the package (works from any cwd). */
export function packageVersion(dir: string): string {
	try {
		const raw = fs.readFileSync(path.join(dir, "package.json"), "utf8");
		const parsed = JSON.parse(raw) as { version?: unknown };
		return typeof parsed.version === "string" ? parsed.version : "";
	} catch {
		return "";
	}
}

/** The pi-coding-agent version, found by walking up node_modules (the package's exports map does
 * not expose ./package.json, so a plain require.resolve fails). */
export function piCodingAgentVersion(): string {
	let dir = import.meta.dirname;
	for (let i = 0; i < 8; i++) {
		const candidate = path.join(dir, "node_modules", "@earendil-works", "pi-coding-agent", "package.json");
		if (fs.existsSync(candidate)) return packageVersion(path.dirname(candidate));
		dir = path.dirname(dir);
	}
	return "";
}

/** The pi-mobile version, read from this workspace's package.json. */
export function piMobileVersion(): string {
	return packageVersion(path.join(import.meta.dirname, ".."));
}
