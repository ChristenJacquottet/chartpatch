import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sha256Hex, utf8ByteLength, utf8Encode } from "../src/sha256.js";

function nodeSha256(input: string): string {
  return createHash("sha256")
    .update(Buffer.from(new TextEncoder().encode(input)))
    .digest("hex");
}

describe("sha256Hex (pure TypeScript FIPS 180-4)", () => {
  it("matches NIST FIPS 180-4 test vectors", () => {
    // Empty string
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    // "abc"
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    // 448-bit message (2 blocks after padding)
    expect(sha256Hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    // 896-bit message
    expect(
      sha256Hex(
        "abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu",
      ),
    ).toBe("cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1");
  });

  it("matches NIST 1,000,000 'a' characters vector", () => {
    expect(sha256Hex("a".repeat(1_000_000))).toBe(
      "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
    );
  });

  it("matches node:crypto across block padding boundaries", () => {
    for (const length of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 256]) {
      const sample = "x".repeat(length);
      expect(sha256Hex(sample)).toBe(nodeSha256(sample));
    }
  });

  it("matches UTF-8 encoding and node:crypto for multi-byte characters and surrogate pairs", () => {
    const samples = [
      "café résumé naïve",
      "日本語のフィルター値",
      "Привет мир",
      "🚀📊🔥 emoji surrogate pairs",
      `lone high \ud800 and lone low \udc00 surrogates`,
    ];

    const textEncoder = new TextEncoder();
    for (const sample of samples) {
      const expectedBytes = textEncoder.encode(sample);
      expect(utf8ByteLength(sample)).toBe(expectedBytes.length);
      expect(Array.from(utf8Encode(sample))).toEqual(Array.from(expectedBytes));
      expect(sha256Hex(sample)).toBe(nodeSha256(sample));
    }
  });
});
