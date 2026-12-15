import { describe, expect, it } from "vitest";
import { originAllowed } from "../src/origins.js";

describe("originAllowed", () => {
  it("allows the Pages origin, localhost, and clients that send no origin", () => {
    expect(originAllowed(undefined)).toBe(true);
    expect(originAllowed("")).toBe(true);
    expect(originAllowed("https://stephanusnicopratama.github.io")).toBe(true);
    expect(originAllowed("http://localhost:5173")).toBe(true);
    expect(originAllowed("http://127.0.0.1:8787")).toBe(true);
    expect(originAllowed("http://[::1]:5173")).toBe(true);
  });

  it("rejects other sites", () => {
    expect(originAllowed("https://evil.example")).toBe(false);
    expect(originAllowed("https://stephanusnicopratama.github.io.evil.example")).toBe(false);
    expect(originAllowed("http://localhost.evil.example")).toBe(false);
    expect(originAllowed("null")).toBe(false);
    expect(originAllowed("https://user:pass@localhost")).toBe(false);
    expect(originAllowed("https://stephanusnicopratama.github.io/capsa")).toBe(false);
  });
});
