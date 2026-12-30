import { ErrandStatus } from "@norte/shared";
import { describe, expect, it } from "vitest";

import { riderLostMessage } from "./rider-lost";

describe("riderLostMessage", () => {
  it("says the picked rider didn't accept", () => {
    expect(riderLostMessage(ErrandStatus.AwaitingConfirm)).toMatch(/didn't accept/);
  });
  it("says a rider who had accepted gave the errand back", () => {
    expect(riderLostMessage(ErrandStatus.Confirmed)).toMatch(/can't do this errand/);
    expect(riderLostMessage(ErrandStatus.PickingUp)).toMatch(/can't do this errand/);
  });
  it("says nothing when no rider was picked", () => {
    expect(riderLostMessage(ErrandStatus.AwaitingRider)).toBeNull();
  });
});
