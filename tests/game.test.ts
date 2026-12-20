import { describe, expect, it } from "vitest";
import { LEVELS, starsFor, stepCar, type CarState } from "../src/game";
describe("ring road game", () => {
  it("has 8 ring-road sectors", () => {
    expect(LEVELS).toHaveLength(8);
    expect(LEVELS[0].stops).toContain("كارفور المعادي");
  });
  it("gentle acceleration and auto-centering steering", () => {
    const c: CarState = { x: 0, y: 0, angle: 0, speed: 0, steer: 0 };
    for (let i = 0; i < 60; i++)
      stepCar(c, { gas: true, brake: false, left: false, right: true }, 1 / 60);
    expect(c.speed).toBeGreaterThan(100);
    expect(c.speed).toBeLessThan(170);
    expect(c.steer).toBeGreaterThan(0.9);
    for (let i = 0; i < 30; i++)
      stepCar(c, { gas: false, brake: false, left: false, right: false }, 1 / 60);
    expect(Math.abs(c.steer)).toBeLessThan(0.05);
  });
  it("stars", () => {
    expect(starsFor(40, 0)).toBe(3);
    expect(starsFor(5, 4)).toBe(1);
  });
});
