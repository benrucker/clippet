// Two rules of an export: which encoders it tries, and what its file may be called. docs/export.md.

import assert from "node:assert/strict";
import { test } from "node:test";
import { encoderLadder, type EncoderId } from "../src/shared/ffgraph.ts";
import { MAX_NAME_LENGTH, sanitizeName } from "../src/shared/fileName.ts";

test("with NVENC, a recording in plain 8-bit 4:2:0 is first tried with the GPU decoding it too", () => {
  const available: EncoderId[] = ["nvenc", "x264"];
  for (const pixFmt of ["yuv420p", "yuvj420p", "nv12"]) {
    assert.deepEqual(encoderLadder(available, pixFmt), ["nvenc-cuda", "nvenc", "x264"]);
  }
});

test("any other picture format is decoded on the CPU", () => {
  const available: EncoderId[] = ["nvenc", "x264"];
  for (const pixFmt of ["yuv420p10le", "yuv444p", ""]) {
    assert.deepEqual(encoderLadder(available, pixFmt), available);
  }
});

test("without NVENC, the encoders are tried as they were found", () => {
  assert.deepEqual(encoderLadder(["qsv", "amf", "x264"], "yuv420p"), ["qsv", "amf", "x264"]);
  assert.deepEqual(encoderLadder(["x264"], "yuv420p"), ["x264"]);
});

test("a name loses the characters Windows forbids", () => {
  assert.equal(sanitizeName('a<b>c:d"e/f\\g|h?i*j'), "abcdefghij");
  assert.equal(sanitizeName("tab\there"), "tabhere");
  assert.equal(sanitizeName("Triple save (2)"), "Triple save (2)");
});

test("a name loses the dots and spaces at its end, and the spaces at its start", () => {
  assert.equal(sanitizeName("  clutch. . "), "clutch");
  assert.equal(sanitizeName("v1.2"), "v1.2");
});

test("a name with nothing usable in it is no name", () => {
  for (const name of ["", "   ", "...", "???", " . "]) assert.equal(sanitizeName(name), "");
});

test("a name that Windows keeps for a device is no name, in any case", () => {
  for (const name of ["con", "PRN", "Aux", "nul", "COM1", "lpt9"]) assert.equal(sanitizeName(name), "");
  // Only the whole name counts.
  assert.equal(sanitizeName("console"), "console");
  assert.equal(sanitizeName("com10"), "com10");
});

test("a name is cut to the longest a file may have", () => {
  assert.equal(sanitizeName("x".repeat(MAX_NAME_LENGTH + 20)).length, MAX_NAME_LENGTH);
});
