import Database from "better-sqlite3";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";

test("archive and video detail reads are bounded to a single slug", async (t) => {
	const scratch = mkdtempSync(join(tmpdir(), "agvs-media-lookup-"));
	let db;
	try {
		process.env.AGVS_SQLITE_PATH = join(scratch, "media.sqlite");
		const bootstrap = new Database(process.env.AGVS_SQLITE_PATH);
		bootstrap.exec("CREATE TABLE fixture (unused INTEGER)");
		bootstrap.close();
		const { getDb } = await import("../src/api/db.ts");
		const { findArchive, listArchives } =
			await import("../src/api/store/archives.ts");
		const { findVideo, listVideos } =
			await import("../src/api/store/videos.ts");
		db = getDb();
		const archive = db.prepare(
			"INSERT INTO archives (slug, image, attachments_json, published, sort_order) VALUES (?, ?, ?, ?, ?)",
		);
		const archiveText = db.prepare(
			"INSERT INTO archive_i18n VALUES (?, ?, ?, ?, ?)",
		);
		const video = db.prepare(
			"INSERT INTO videos (slug, title, type, poster, video, embed, published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		);
		const desc = db.prepare("INSERT INTO video_i18n VALUES (?, ?, ?)");
		const target = "fixture-200";
		const invalid = "fixture-100";
		const detail = JSON.stringify([
			100,
			...Array.from(
				{ length: 12 },
				(_, i) => `Entry ${i}: ${"sample ".repeat(24)}`,
			),
		]);
		const attachment = {
			path: "/assets/file.pdf",
			originalName: "file.pdf",
			mime: "application/pdf",
			size: 100,
		};
		db.transaction(() => {
			for (let i = 0; i < 600; i++) {
				const slug = `fixture-${i}`;
				const published = Number(slug !== target);
				archive.run(
					slug,
					"/assets/cover.jpg",
					slug === invalid ? "[" : JSON.stringify([attachment, {}]),
					published,
					i % 3,
				);
				video.run(
					slug,
					slug,
					i % 2 ? "youtube" : "local",
					"/assets/poster.jpg",
					"/assets/movie.webm",
					"demo",
					published,
					i % 3,
				);
				for (const lang of ["KR", "EN", "JP"]) {
					if (slug === target && lang === "JP") continue;
					archiveText.run(
						slug,
						lang,
						lang + slug,
						"Body",
						slug === invalid ? "[" : detail,
					);
					desc.run(slug, lang, lang + slug);
				}
			}
		})();

		const requireCounts = (lookup, sql, pairs) => {
			const prepare = db.prepare;
			let rowsRead = 0;
			db.prepare = function (query) {
				const stmt = prepare.call(this, query);
				if (sql.test(query)) {
					const all = stmt.all.bind(stmt);
					stmt.all = (...args) => {
						const rows = all(...args);
						rowsRead += rows.length;
						return rows;
					};
				}
				return stmt;
			};
			try {
				for (const [slug, expected] of pairs) {
					rowsRead = 0;
					lookup(slug);
					assert.equal(rowsRead, expected, `rows read for ${slug}`);
				}
			} finally {
				db.prepare = prepare;
			}
		};
		const verifyOrder = (rows) => {
			const byOrder = [...rows].sort(
				(a, b) => a.sortOrder - b.sortOrder || a.slug.localeCompare(b.slug),
			);
			assert.deepEqual(rows, byOrder);
		};
		await t.test(
			"archive order, language, visibility, fallback, and row bounds",
			() => {
				for (const lang of ["KR", "EN", "JP"]) {
					const list = listArchives(lang);
					verifyOrder(list);
					for (const slug of [target, invalid, "fixture-599", "missing"]) {
						assert.deepEqual(
							findArchive(slug, lang),
							list.find((row) => row.slug === slug) ?? null,
						);
					}
				}
				const hit = findArchive(target, "EN");
				assert.equal(hit.published, false);
				assert.equal(hit.thumbnail, "assets/cover.jpg");
				assert.equal(hit.detail.length, 12);
				assert.deepEqual(hit.attachments, [
					{ ...attachment, path: "assets/file.pdf" },
				]);
				assert.deepEqual(findArchive(invalid).attachments, []);
				assert.deepEqual(findArchive(invalid).detail, []);
				assert.equal(findArchive(target, "JP"), null);
				requireCounts(findArchive, /FROM archives a/, [
					[target, 1],
					["missing", 0],
				]);
			},
		);
		await t.test(
			"video order, visibility, locale defaults, and row bounds",
			() => {
				const list = listVideos();
				verifyOrder(list);
				for (const slug of [target, invalid, "fixture-599", "missing"]) {
					assert.deepEqual(
						findVideo(slug),
						list.find((row) => row.slug === slug) ?? null,
					);
				}
				const hit = findVideo(target);
				assert.equal(hit.published, false);
				assert.equal(hit.descriptions.JP, "");
				assert.equal(hit.video, "assets/movie.webm");
				assert.equal(findVideo("fixture-599").embed, "demo");
				requireCounts(findVideo, /FROM videos\s/, [
					[target, 1],
					["missing", 0],
				]);
				requireCounts(findVideo, /FROM video_i18n/, [
					[target, 2],
					["missing", 0],
				]);
			},
		);

		if (process.argv.includes("--benchmark")) {
			for (const [label, list, find] of [
				["archive", listArchives, findArchive],
				["video", listVideos, findVideo],
			]) {
				const durations = [[], []];
				const runs = [
					() => list().find((it) => it.slug === target),
					() => find(target),
				];
				for (let i = 0; i < 60; i++) {
					for (const j of i % 2 ? [0, 1] : [1, 0]) {
						const start = performance.now();
						runs[j]();
						if (i >= 10) durations[j].push(performance.now() - start);
					}
				}
				const medians = durations.map((xs) => {
					xs.sort((a, b) => a - b);
					return ((xs[24] + xs[25]) / 2).toFixed(4);
				});
				console.log(
					`${label} lookup: ${medians.join(" → ")} ms median (list/find → scoped)`,
				);
			}
		}
	} finally {
		db?.close();
		rmSync(scratch, { recursive: true, force: true });
	}
});
