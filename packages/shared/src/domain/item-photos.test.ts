import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { PHASE1_BOGO } from "../config/pilot-bogo";
import { canAddItemPhoto, hasItemsToBuy, itemPhotoPath, orderDescription } from "./item-photos";

const MIGRATION = readFileSync(
  resolve(__dirname, "../../../../supabase/migrations/20251229090000_item_photos.sql"),
  "utf8",
);

describe("item photos (F2.1)", () => {
  it("allows up to 3 photos, as the database does", () => {
    expect(PHASE1_BOGO.itemPhotosMax).toBe(3);
    expect(canAddItemPhoto(2)).toBe(true);
    expect(canAddItemPhoto(3)).toBe(false);
    expect(MIGRATION).toContain("check (position between 1 and 3)");
    expect(MIGRATION).toContain("if v_count < 1 or v_count > 3 then");
  });

  it("uploads into the customer's own folder, as the Storage policy requires", () => {
    expect(itemPhotoPath("c-1", "f-9")).toBe("c-1/f-9.jpg");
    expect(MIGRATION).toContain("(storage.foldername (name))[1] = (select auth.uid())::text");
  });

  it("takes a photo instead of a typed list", () => {
    expect(hasItemsToBuy("", 0)).toBe(false);
    expect(hasItemsToBuy("ab", 0)).toBe(false);
    expect(hasItemsToBuy("", 1)).toBe(true);
    expect(hasItemsToBuy("2 kg rice", 0)).toBe(true);
  });

  it("describes a photo-only order so the server's description rules still hold", () => {
    expect(orderDescription("  2 kg rice ", 2)).toBe("2 kg rice");
    expect(orderDescription("", 1)).toBe("Items in the photo");
    expect(orderDescription("x", 3)).toBe("Items in the 3 photos");
    expect(orderDescription("", 0)).toBe("");
  });
});
