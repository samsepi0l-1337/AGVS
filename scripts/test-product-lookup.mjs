import Database from "better-sqlite3";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

const scratch = mkdtempSync(join(tmpdir(), "agvs-product-lookup-"));
let db;
try {
	process.env.AGVS_SQLITE_PATH = join(scratch, "catalog.sqlite");
	const bootstrap = new Database(process.env.AGVS_SQLITE_PATH);
	bootstrap.exec("CREATE TABLE fixture (unused INTEGER)");
	bootstrap.close();
	const { getDb } = await import("../src/api/db.ts");
	const { findProduct, listProducts } =
		await import("../src/api/store/products.ts");
	db = getDb();
	db.exec("INSERT INTO categories VALUES ('test', 0)");
	const item = db.prepare(
		"INSERT INTO items (slug, category_id, published) VALUES (?, 'test', ?)",
	);
	const localizedItem = db.prepare("INSERT INTO item_i18n VALUES (?, ?, ?)");
	const model = db.prepare(
		"INSERT INTO models (item_slug, model_key, sort_order) VALUES (?, ?, ?)",
	);
	const localizedModel = db.prepare(
		"INSERT INTO model_i18n VALUES (?, ?, ?, ?, ?)",
	);
	const image = db.prepare(
		"INSERT INTO model_images (model_row_id, src, alt_text, sort_order) VALUES (?, ?, '', ?)",
	);
	const target = "fixture-200";
	db.transaction(() => {
		for (let i = 0; i < 400; i++) {
			const slug = `fixture-${i}`;
			item.run(slug, slug === target ? 0 : 1);
			for (const lang of ["KR", "EN", "JP"]) {
				if (lang !== "JP" || slug !== target)
					localizedItem.run(slug, lang, `${lang} ${slug}`);
			}
			for (const order of [2, 1]) {
				const id = model.run(slug, `model-${order}`, order).lastInsertRowid;
				localizedModel.run(
					id,
					"EN",
					`Model ${order}`,
					"Subtitle",
					'["Spec",1]',
				);
				for (const position of [2, 1])
					image.run(id, `/assets/${order}-${position}.jpg`, position);
			}
		}
	})();
	for (const lang of ["KR", "EN", "JP"]) {
		const items = listProducts(lang);
		for (const slug of ["fixture-0", target, "fixture-399", "missing"]) {
			assert.deepEqual(
				findProduct(slug, lang),
				items.find((it) => it.slug === slug) ?? null,
			);
		}
	}
	const result = findProduct(target, "EN");
	assert.equal(result.published, false);
	assert.deepEqual(
		result.models.map((it) => it.id),
		["model-1", "model-2"],
	);
	assert.deepEqual(result.models[0].specs, ["Spec"]);
	assert.deepEqual(
		result.models[0].images.map((it) => it.src),
		["assets/1-1.jpg", "assets/1-2.jpg"],
	);
	assert.equal(result.thumbnail, "assets/1-1.jpg");

	const prepare = db.prepare;
	let modelQueries = 0;
	db.prepare = function (sql) {
		const statement = prepare.call(this, sql);
		if (!/FROM models\s+WHERE item_slug/.test(sql)) return statement;
		const all = statement.all.bind(statement);
		statement.all = (...args) => {
			modelQueries++;
			return all(...args);
		};
		return statement;
	};
	try {
		findProduct(target, "EN");
		assert.equal(modelQueries, 1, "hydrate only the requested product");
		modelQueries = 0;
		assert.equal(findProduct("missing", "EN"), null);
		assert.equal(modelQueries, 0, "a miss must not hydrate other products");
	} finally {
		db.prepare = prepare;
	}

	if (process.argv.includes("--benchmark")) {
		const baseline = () => listProducts("EN").find((it) => it.slug === target);
		const optimized = () => findProduct(target, "EN");
		const results = new Map([
			[baseline, []],
			[optimized, []],
		]);
		for (let i = 0; i < 55; i++) {
			for (const run of i % 2 ? [baseline, optimized] : [optimized, baseline]) {
				const start = performance.now();
				run();
				if (i >= 5) results.get(run).push(performance.now() - start);
			}
		}
		for (const [run, times] of results) {
			times.sort((a, b) => a - b);
			console.log(
				`${run.name}: ${((times[24] + times[25]) / 2).toFixed(4)} ms median`,
			);
		}
	}
	console.log("Product lookup behavior and query bounds passed");
} finally {
	db?.close();
	rmSync(scratch, { recursive: true, force: true });
}
