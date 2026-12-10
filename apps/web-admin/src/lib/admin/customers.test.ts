import { describe, expect, it } from "vitest";

import { mapCustomerRow, type AdminCustomerDbRow } from "./customer-row";

const base: AdminCustomerDbRow = {
  id: "c1",
  display_name: "Maria Santos",
  phone: "09171234567",
  created_at: "2026-12-01T08:00:00Z",
  customer_status: "active",
  delivered_count: 3,
  at_fault_cancel_count: 1,
  wrong_pin_reports: 0,
};

describe("mapCustomerRow", () => {
  it("maps the admin_customers columns", () => {
    expect(mapCustomerRow(base, 2)).toEqual({
      id: "c1",
      name: "Maria Santos",
      phone: "09171234567",
      joinedAt: "2026-12-01T08:00:00Z",
      status: "active",
      delivered: 3,
      noShows: 1,
      wrongPins: 0,
      flagged: false,
    });
  });

  it("flags the customer once wrong-pin reports reach the threshold", () => {
    expect(mapCustomerRow({ ...base, wrong_pin_reports: 1 }, 2).flagged).toBe(false);
    expect(mapCustomerRow({ ...base, wrong_pin_reports: 2 }, 2).flagged).toBe(true);
    expect(mapCustomerRow({ ...base, wrong_pin_reports: 5 }, 2).flagged).toBe(true);
    expect(mapCustomerRow({ ...base, wrong_pin_reports: 2 }, 3).flagged).toBe(false);
  });

  it("shows an empty or missing name as \"No name yet\"", () => {
    expect(mapCustomerRow({ ...base, display_name: "   " }, 2).name).toBe("No name yet");
    expect(mapCustomerRow({ ...base, display_name: null }, 2).name).toBe("No name yet");
  });

  it("trims the name and reads counts that arrive as strings", () => {
    const row = mapCustomerRow(
      {
        ...base,
        display_name: "  Jun  ",
        delivered_count: "4" as unknown as number,
        wrong_pin_reports: "2" as unknown as number,
      },
      2,
    );
    expect(row.name).toBe("Jun");
    expect(row.delivered).toBe(4);
    expect(row.flagged).toBe(true);
  });

  it("treats an unknown status as active and keeps suspended", () => {
    expect(mapCustomerRow({ ...base, customer_status: "suspended" }, 2).status).toBe("suspended");
    expect(mapCustomerRow({ ...base, customer_status: "weird" }, 2).status).toBe("active");
  });
});
