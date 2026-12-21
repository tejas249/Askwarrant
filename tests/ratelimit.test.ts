import { beforeEach, describe, expect, it } from "vitest";
import { blocked, clear, hit, resetAll } from "../src/lib/ratelimit";

const L = { max: 3, windowMs: 1000 };
beforeEach(resetAll);

describe("rate limiter", () => {
  it("allows up to max then rejects with a retry hint", () => {
    expect([1, 2, 3].map(() => hit("k", L, 0).ok)).toEqual([true, true, true]);
    const v = hit("k", L, 100);
    expect(v.ok).toBe(false);
    expect(v.retryAfterSec).toBe(1);
  });
  it("resets after the window", () => {
    for (let i = 0; i < 4; i++) hit("k", L, 0);
    expect(hit("k", L, 1001).ok).toBe(true);
  });
  it("keys are independent", () => {
    for (let i = 0; i < 4; i++) hit("a", L, 0);
    expect(hit("b", L, 0).ok).toBe(true);
  });
  it("blocked() peeks without consuming; clear() lifts it", () => {
    for (let i = 0; i < 3; i++) hit("k", L, 0);
    expect(blocked("k", L, 10).ok).toBe(false);
    expect(blocked("k", L, 10).ok).toBe(false);   // still the same count
    clear("k");
    expect(blocked("k", L, 10).ok).toBe(true);
  });
});
