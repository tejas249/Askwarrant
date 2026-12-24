/** The public "try it" page: a made-up company, three people in it, and who can read what. */

export const DEMO_PEOPLE = [
  { key: "bob", name: "Bob", team: "Engineering" },
  { key: "carol", name: "Carol", team: "HR" },
  { key: "dave", name: "Dave", team: "Sales" },
] as const;
export type DemoPerson = (typeof DEMO_PEOPLE)[number]["key"];
export const DEMO_KEYS = DEMO_PEOPLE.map((p) => p.key) as [DemoPerson, ...DemoPerson[]];

export const EVERYONE = "Everyone";

/** `file` is in evals/fixtures. `owner` can read it, and so can everyone in `group`. */
export const DEMO_DOCS: { title: string; file: string; owner: DemoPerson; group: string }[] = [
  { title: "Company Handbook", file: "company-handbook.md", owner: "carol", group: EVERYONE },
  { title: "Engineering Handbook", file: "engineering-handbook.md", owner: "bob", group: "Engineering" },
  { title: "Operations Runbook", file: "ops-runbook.md", owner: "bob", group: "Engineering" },
  { title: "HR Compensation Guide", file: "hr-compensation.md", owner: "carol", group: "HR" },
  { title: "Sales Playbook", file: "sales-playbook.md", owner: "dave", group: "Sales" },
];

export const demoCanRead = (person: DemoPerson, doc: { group: string }) =>
  doc.group === EVERYONE || DEMO_PEOPLE.find((p) => p.key === person)!.team === doc.group;

/** One per audience, so switching person changes which of them get an answer. */
export const DEMO_QUESTIONS = [
  "What is the salary band for a Senior Engineer?",
  "When are production deploys frozen?",
  "How big a discount can a sales rep approve?",
  "How many days of paid time off do employees get?",
];
