import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("static build validates catalog JPEGs without reading full image bodies", async () => {
	const assets = fileURLToPath(new URL("../dist/site/assets/", import.meta.url));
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
		await import("../src/build/render.ts");
		assert.equal(process.exitCode ?? 0, 0);
		assert.ok(fs.existsSync(path.join(assets, "..", "index.html")));
		assert.equal(fullReads, 0);
		assert.ok(headerReads > 0, "the signature check must still read image headers");
	} finally {
		fs.readFileSync = readFileSync;
		fs.readSync = readSync;
	}
});
