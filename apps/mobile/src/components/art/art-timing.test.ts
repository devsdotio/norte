import { describe, expect, it } from "vitest";

import { ART_PARTS } from "./art-parts";
import { ART_SCENES } from "./art-scenes";
import { trackRange } from "./art-timing";
import type { ArtNode } from "./art-types";

const flat = (nodes: readonly ArtNode[]): ArtNode[] =>
  nodes.flatMap((n) => [n, ...flat(n.kids ?? [])]);

describe("trackRange", () => {
  it("keeps a linear track as written", () => {
    expect(trackRange([[0, 0], [1, 10]], 1, true)).toEqual({
      inputRange: [0, 1],
      outputRange: [0, 10],
    });
  });

  it("eases through the midpoint", () => {
    const { inputRange, outputRange } = trackRange([[0, 0], [1, 10]]);
    expect(outputRange[inputRange.indexOf(0.5)]).toBeCloseTo(5);
    expect(outputRange[1]).toBeLessThan(1);
  });

  it("repeats a track within the scene", () => {
    const { inputRange, outputRange } = trackRange([[0, 0], [1, 4]], 2, true);
    expect(outputRange).toEqual([0, 4, 0, 4]);
    expect(inputRange[1]).toBeCloseTo(0.5);
  });
});

describe("scenes", () => {
  for (const [name, scene] of Object.entries(ART_SCENES)) {
    it(`${name} has valid layers`, () => {
      for (const node of flat(scene.nodes)) {
        if (node.part) expect(ART_PARTS[node.part], node.part).toBeDefined();
        for (const keys of Object.values(node.tracks ?? {})) {
          const { inputRange } = trackRange(keys, node.loops);
          expect(inputRange[0]).toBe(0);
          expect(inputRange.at(-1)).toBeCloseTo(1, 3);
          inputRange.forEach((t, i) => {
            if (i) expect(t).toBeGreaterThan(inputRange[i - 1] ?? 0);
          });
        }
      }
    });
  }
});
