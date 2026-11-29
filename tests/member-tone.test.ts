import { describe, expect, it } from "vitest";
import { memberTone, sortByRole } from "../src/lib/member-tone";

const person = (over: Record<string, unknown> = {}) => ({
  id: "x",
  full_name: "Zed",
  hierarchy: "member",
  roles: [],
  titles: [],
  division: "builder",
  divisions: ["builder"],
  head_of: [],
  tier: 0,
  streak: 0,
  ...over,
});

describe("memberTone", () => {
  it("ranks founder, co-founder, maintainer, head, lead, then members by division", () => {
    const founder = person({ titles: ["Founder"], hierarchy: "maintainer", roles: ["maintainer"] });
    const co = person({ titles: ["Co-Founder"], hierarchy: "maintainer", roles: ["maintainer"], head_of: ["creative"] });
    const maintainer = person({ hierarchy: "maintainer", roles: ["maintainer"] });
    const head = person({ hierarchy: "head", head_of: ["builder"] });
    const lead = person({ hierarchy: "lead" });
    const creative = person({ division: "creative", divisions: ["creative"] });

    expect([founder, co, maintainer, head, lead, creative].map((p) => memberTone(p as never).key)).toEqual([
      "founder", "co-founder", "maintainer", "head", "lead", "creative",
    ]);
    const ranks = [founder, co, maintainer, head, lead, creative].map((p) => memberTone(p as never).rank);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it("gives every role its own colour", () => {
    const keys = ["founder", "co-founder", "maintainer", "head", "lead", "builder", "creative", "cybersecurity"];
    const people = [
      person({ titles: ["Founder"], roles: ["maintainer"] }),
      person({ titles: ["Co-Founder"], roles: ["maintainer"] }),
      person({ roles: ["maintainer"] }),
      person({ head_of: ["builder"] }),
      person({ hierarchy: "lead" }),
      person(),
      person({ division: "creative", divisions: ["creative"] }),
      person({ division: "cybersecurity", divisions: ["cybersecurity"] }),
    ];
    const tones = people.map((p) => memberTone(p as never));
    expect(tones.map((t) => t.key)).toEqual(keys);
    expect(new Set(tones.map((t) => t.line)).size).toBe(keys.length);
  });
});

describe("sortByRole", () => {
  it("orders by role rank, then tier, then name", () => {
    const list = [
      person({ id: "b", full_name: "Budi" }),
      person({ id: "a", full_name: "Ani", tier: 2 }),
      person({ id: "h", full_name: "Hana", head_of: ["builder"], hierarchy: "head" }),
      person({ id: "f", full_name: "Yuken", titles: ["Founder"], roles: ["maintainer"] }),
    ];
    expect(sortByRole(list as never[]).map((p) => (p as { id: string }).id)).toEqual(["f", "h", "a", "b"]);
  });
});
