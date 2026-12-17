import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const modules = fs
	.readdirSync("dist/scripts", { recursive: true })
	.filter(
		(file) =>
			file.endsWith(".js") &&
			fs.statSync(path.join("dist/scripts", file)).isFile(),
	)
	.map((file) => file.split(path.sep).join("/"))
	.sort();
assert.ok(modules.length > 0, "Run the JavaScript build first.");

for (const locale of ["", "en", "jp"]) {
	const directory = path.join("dist/site", locale);
	const pages = fs
		.readdirSync(directory)
		.filter((file) => file.endsWith(".html"));
	assert.ok(
		pages.length > 0,
		"Run the static build for all three locales first.",
	);
	const root = locale === "" ? "./" : "../";
	const expected = modules.map((module) => root + "assets/js/" + module);
	for (const page of pages) {
		const file = path.join(directory, page);
		const html = fs.readFileSync(file, "utf8");
		const preloads = [
			...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g),
		].map((match) => match[1]);
		assert.deepEqual(preloads, expected, file);
	}
}
