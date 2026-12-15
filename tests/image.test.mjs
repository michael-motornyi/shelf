import assert from "node:assert/strict";
import { test } from "node:test";
import {
  imageFilename,
  imageValidationError,
  isImageFilename,
} from "../src/lib/image.ts";

test("validates the image format and 20 MB limit before direct upload", () => {
  assert.equal(imageValidationError("image/png", 20 * 1024 * 1024), null);
  assert.match(
    imageValidationError("image/png", 20 * 1024 * 1024 + 1),
    /20 MB/,
  );
  assert.match(imageValidationError("image/png", 0), /non-empty/);
  assert.match(imageValidationError("image/svg+xml", 10), /Unsupported/);
  assert.match(imageValidationError("toString", 10), /Unsupported/);
  assert.match(imageValidationError("image/png", Number.NaN), /non-empty/);
});

test("storage paths accept only generated screenshot filenames", () => {
  assert.ok(isImageFilename(imageFilename("image/jpeg")));
  assert.equal(isImageFilename("../other.png"), false);
  assert.throws(() => imageFilename("image/svg+xml"), /Unsupported/);
  assert.throws(() => imageFilename("__proto__"), /Unsupported/);
});
