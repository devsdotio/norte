import { accountDeletionBlockMessage } from "@norte/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

// F1.15: the app asks the delete-account Edge Function and reports what it answered; a refusal names what to clear.
const db = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { functions: { invoke: db.invoke } } }));
const mode = vi.hoisted(() => ({ proto: false }));
vi.mock("@/prototype/mode", () => ({
  get PROTOTYPE_MODE() {
    return mode.proto;
  },
}));
const proto = vi.hoisted(() => ({ deleteAccount: vi.fn() }));
vi.mock("@/prototype/backend", () => proto);

const { deleteAccount } = await import("./account-deletion");

function httpError(status: number, body: unknown) {
  return {
    name: "FunctionsHttpError",
    message: "Edge Function returned a non-2xx status code",
    context: new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  };
}

describe("deleteAccount (F1.15)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mode.proto = false;
  });

  it("asks the delete-account function with the confirmation and reports the deletion", async () => {
    db.invoke.mockResolvedValue({ data: { result: "deleted" }, error: null });
    expect(await deleteAccount()).toEqual({ status: "deleted" });
    expect(db.invoke).toHaveBeenCalledWith("delete-account", { body: { confirm: true } });
  });

  it("turns a refusal into what to clear first", async () => {
    db.invoke.mockResolvedValue({ data: null, error: httpError(409, { result: "credit_left" }) });
    expect(await deleteAccount()).toEqual({
      status: "blocked",
      block: "credit_left",
      message: accountDeletionBlockMessage.credit_left,
    });
  });

  it("shows the function's own error copy", async () => {
    db.invoke.mockResolvedValue({
      data: null,
      error: httpError(403, { error: "Admin accounts are deleted by Norte, not from the app." }),
    });
    expect(await deleteAccount()).toEqual({
      status: "error",
      message: "Admin accounts are deleted by Norte, not from the app.",
    });
  });

  it("never reports a deletion it didn't get", async () => {
    for (const answer of [
      { data: null, error: { name: "FunctionsFetchError", message: "Failed to send a request" } },
      { data: { result: "something" }, error: null },
      { data: null, error: httpError(502, "not json-shaped") },
    ]) {
      db.invoke.mockResolvedValue(answer);
      const result = await deleteAccount();
      expect(result.status).toBe("error");
    }
  });

  it("uses the prototype backend in prototype mode", async () => {
    mode.proto = true;
    proto.deleteAccount.mockResolvedValue({ status: "deleted" });
    expect(await deleteAccount()).toEqual({ status: "deleted" });
    expect(db.invoke).not.toHaveBeenCalled();
  });
});
