import { sep } from "node:path";
import { describe, expect, it, vi } from "vitest";
import protectedPathsExtension from "../examples/extensions/protected-paths.ts";
import type { ExtensionAPI } from "../src/core/extensions/index.ts";

type ToolCallHandler = (
	event: { toolName: string; input: { path: string } },
	ctx: { hasUI: boolean },
) => Promise<{ block: boolean } | undefined>;

function createHandler(): ToolCallHandler {
	const on = vi.fn();
	protectedPathsExtension({ on } as unknown as ExtensionAPI);
	return on.mock.calls[0][1] as ToolCallHandler;
}

async function isBlocked(toolName: string, path: string): Promise<boolean> {
	return (await createHandler()({ toolName, input: { path } }, { hasUI: false }))?.block === true;
}

describe("protected-paths example extension", () => {
	it.each([".env", ".git/config", "node_modules/pkg/index.js"])("blocks writes to %s", async (path) => {
		expect(await isBlocked("write", path)).toBe(true);
		expect(await isBlocked("edit", path)).toBe(true);
	});

	it("blocks protected paths written with the separator of the platform", async () => {
		expect(await isBlocked("write", [".git", "config"].join(sep))).toBe(true);
		expect(await isBlocked("edit", ["project", "node_modules", "pkg", "index.js"].join(sep))).toBe(true);
	});

	it("allows other paths and other tools", async () => {
		expect(await isBlocked("write", ["src", "index.ts"].join(sep))).toBe(false);
		expect(await isBlocked("read", ".git/config")).toBe(false);
	});
});
