import { isMaintainer } from "@/lib/guards";
import { divisionsOf, headOf, isDivision, roleBadges, type Division, type RoleSubject } from "@/lib/structure";

export interface MemberTone {
  key: string;
  label: string;
  /** Lower comes first. */
  rank: number;
  /** Card outline and the soft background of the role chip. */
  line: string;
  soft: string;
}

const TONES: Record<string, Omit<MemberTone, "key">> = {
  founder: { label: "Founder", rank: 0, line: "#D97706", soft: "#FEF3C7" },
  "co-founder": { label: "Co-Founder", rank: 1, line: "#0369A1", soft: "#E0F2FE" },
  maintainer: { label: "Maintainer", rank: 2, line: "#4F46E5", soft: "#EEF2FF" },
  head: { label: "Head", rank: 3, line: "#7C3AED", soft: "#F3E8FF" },
  lead: { label: "Lead", rank: 4, line: "#0D9488", soft: "#CCFBF1" },
  builder: { label: "Builder", rank: 5, line: "#059669", soft: "#D1FAE5" },
  creative: { label: "Creative", rank: 6, line: "#DB2777", soft: "#FCE7F3" },
  cybersecurity: { label: "Cybersecurity", rank: 7, line: "#DC2626", soft: "#FEE2E2" },
  member: { label: "Anggota", rank: 8, line: "#64748B", soft: "#F1F5F9" },
};

type Person = RoleSubject & { tier?: number | null; full_name?: string };

/** The highest role a person holds decides how their card looks and where it sits in the list. */
export function memberTone(person: RoleSubject): MemberTone {
  const honorific = roleBadges(person)[0];
  const primary = isDivision(person.division) ? person.division : (divisionsOf(person)[0] as Division | undefined);
  const key =
    honorific === "Founder" ? "founder"
    : honorific === "Co-Founder" ? "co-founder"
    : isMaintainer(person) ? "maintainer"
    : headOf(person).length > 0 || person.hierarchy === "head" ? "head"
    : person.hierarchy === "lead" ? "lead"
    : primary ?? "member";
  return { key, ...TONES[key] };
}

export function sortByRole<T extends Person>(members: T[]): T[] {
  return [...members].sort(
    (a, b) => memberTone(a).rank - memberTone(b).rank || (b.tier ?? 0) - (a.tier ?? 0) || (a.full_name ?? "").localeCompare(b.full_name ?? "")
  );
}
