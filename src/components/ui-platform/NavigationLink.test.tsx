import { beforeEach, expect, it, vi } from "vitest";
const hooks = vi.hoisted(() => ({ intent: false }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(), useState: () => [hooks.intent, (value: boolean) => { hooks.intent = value; }] }));
import { NavigationLink } from "./NavigationLink";
beforeEach(() => { hooks.intent = false; });
it("does not prefetch every protected page and warms a link on focus or hover", () => {
  const focus = vi.fn();
  const link = NavigationLink({ href: "/services", onFocus: focus });
  expect(link.props.prefetch).toBe(false);
  link.props.onFocus({});
  expect(focus).toHaveBeenCalledTimes(1);
  expect(NavigationLink({ href: "/services" }).props.prefetch).toBe(true);
  expect(NavigationLink({ href: "/" }).props.prefetch).toBe(null);
  expect(NavigationLink({ href: "/results" }).props.prefetch).toBe(null);
});
