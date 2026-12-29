import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

const root = mkdtempSync(path.join(tmpdir(), "agvs-upload-"));
// Exercise actual upload and MIME code, with only the storage root isolated.
// Source imports use .js for tsc output; Node 24 strips the source TS types.
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL?.endsWith("/src/api/upload.ts")) {
      if (specifier === "./config.js") {
        return { url: `data:text/javascript,${encodeURIComponent("export const REPO_ROOT = " + JSON.stringify(root))}`, shortCircuit: true };
      }
      if (specifier.endsWith(".js")) {
        return nextResolve(specifier.replace(/\.js$/, ".ts"), context);
      }
    }
    return nextResolve(specifier, context);
  },
});
beforeEach(() => rmSync(path.join(root, "storage"), { recursive: true, force: true }));
after(() => {
  hook.deregister();
  rmSync(root, { recursive: true, force: true });
});

const { saveUpload } = await import("../src/api/upload.ts");
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const jpeg = Buffer.from([255, 216, 255, 224]);
const webp = Buffer.from("RIFF0000WEBP", "ascii");
const mp4 = Buffer.from("0000ftyp0000", "ascii");
const pdf = Buffer.from("%PDF-1.7", "ascii");
const xls = Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]);
const xlsx = Buffer.from([80, 75, 3, 4]);
const spreadsheet = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function file(buffer, originalName, mimetype) {
  return { buffer, originalName, mimetype, size: buffer.length };
}

test("rejects unknown bytes even when the caller declares an allowed type", () => {
  assert.throws(() => saveUpload(file(Buffer.from("plain sample"), "sample.png", "image/png"), "image"), /Unsupported file type/);
});

test("rejects filename extension inconsistent with detected media type", () => {
  assert.throws(() => saveUpload(file(png, "sample.jpg", "image/png"), "image"), /Invalid upload/);
});

test("does not accept truncated signatures or empty buffers as allowed media", () => {
  for (const bytes of [Buffer.alloc(0), png.subarray(0, 4), Buffer.from([137, 80, 78, 71, 0, 0, 0, 0])]) {
    assert.throws(() => saveUpload(file(bytes, "sample.png", "image/png"), "image"), /Unsupported file type/);
  }
});

test("rejects incomplete document signatures and nonmatching media headers", () => {
  const modified = Buffer.from(webp);
  modified[0] |= 0x80;
  for (const [bytes, name, mime, kind] of [
    [modified, "sample.webp", "image/webp", "image"],
    [Buffer.from("%PDF"), "sample.pdf", "application/pdf", "document"],
    [Buffer.from([208, 207, 17, 224, 0, 0, 0, 0]), "sample.xls", "application/vnd.ms-excel", "document"],
    [Buffer.from("plain sample"), "sample.xlsx", spreadsheet, "document"],
  ]) {
    assert.throws(() => saveUpload(file(bytes, name, mime), kind), /Unsupported file type/);
  }
});

test("retains supported extensions, uppercase normalization and original bytes", () => {
  for (const [buffer, name, mime, kind, ext] of [
    [jpeg, "sample.JPG", "image/jpeg", "image", "jpg"],
    [jpeg, "sample.jpeg", "image/jpeg", "image", "jpeg"],
    [png, "sample.png", "image/png", "image", "png"],
    [webp, "sample.webp", "image/webp", "image", "webp"],
    [mp4, "sample.mp4", "video/mp4", "video", "mp4"],
    [pdf, "sample.pdf", "application/pdf", "document", "pdf"],
    [xls, "sample.xls", "application/vnd.ms-excel", "document", "xls"],
    [xlsx, "sample.xlsx", spreadsheet, "document", "xlsx"],
  ]) {
    const result = saveUpload(file(buffer, name, mime), kind);
    assert.equal(path.extname(result.path), "." + ext);
    assert.equal(result.originalName, name);
    assert.equal(result.mime, mime);
    assert.equal(result.size, buffer.length);
    assert.deepEqual(readFileSync(path.join(root, result.path)), buffer);
  }
  assert.equal(readdirSync(path.join(root, "storage/uploads/images")).length, 4);
});
