import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("static build validates catalog JPEGs without reading full image bodies", async () => {
	const defaultSite = fileURLToPath(new URL("../dist/site", import.meta.url));
	const output = fs.mkdtempSync(path.join(os.tmpdir(), "agvs-catalog-test-"));
	const assets = path.join(output, "assets") + path.sep;
	const rmSync = fs.rmSync;
	let defaultRemovals = 0;
	fs.rmSync = function (file, ...args) {
		if (file === defaultSite) {
			defaultRemovals++;
			return;
		}
		return rmSync.call(this, file, ...args);
	};
	const readFileSync = fs.readFileSync;
	const readSync = fs.readSync;
	let fullReads = 0;
	let headerReads = 0;
	fs.readFileSync = function (file, ...args) {
		if (typeof file === "string" && file.startsWith(assets) && /\.jpe?g$/i.test(file)) {
			fullReads++;
		}
		return readFileSync.call(this, file, ...args);
	};
	fs.readSync = function (fd, buffer, offset, length, position) {
		if (length === 2 && position === 0) headerReads++;
		return readSync.apply(this, arguments);
	};
	try {
		const { renderSite } = await import("../src/build/render.ts");
		assert.equal(defaultRemovals, 0, "importing the renderer must not rewrite the default site");
		renderSite(output);
		assert.equal(defaultRemovals, 0, "the regression must build only in its scratch directory");
		assert.ok(fs.existsSync(path.join(assets, "..", "index.html")));
		assert.equal(fullReads, 0);
		assert.ok(headerReads > 0, "the signature check must still read image headers");
	} finally {
		fs.readFileSync = readFileSync;
		fs.readSync = readSync;
		fs.rmSync = rmSync;
		fs.rmSync(output, { recursive: true, force: true });
	}
});
