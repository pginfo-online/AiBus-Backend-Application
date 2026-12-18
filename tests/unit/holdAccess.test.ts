import { expect, it } from "vitest";
import { mayCheckout, mayReuseHold } from "../../src/modules/holds/access";

it("requires the account for its own holds and a local UUID for guests", () => {
  expect(mayCheckout("owner", undefined, true)).toBe(false);
  expect(mayCheckout("owner", "other", true)).toBe(false);
  expect(mayCheckout("owner", "owner", false)).toBe(true);
  expect(mayCheckout(null, "user", false)).toBe(false);
  expect(mayCheckout(null, undefined, true)).toBe(true);
});
it("only reuses a matching request by the same signed-in traveller", () => {
  const ctx = { requestHash: "a" };
  expect(mayReuseHold(null, undefined, ctx, "a")).toBe(false);
  expect(mayReuseHold("a", "a", ctx, "b")).toBe(false);
  expect(mayReuseHold("a", "a", ctx, "a")).toBe(true);
  expect(mayReuseHold("a", "b", ctx, "a")).toBe(false);
});
