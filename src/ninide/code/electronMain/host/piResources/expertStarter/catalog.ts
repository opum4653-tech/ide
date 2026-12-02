/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface Localized {
  zh: string;
  en: string;
}

interface StarterMember {
   
  id: string;
   
  title: Localized;
   
  prompt: string;
   
  role: Localized;
   
  tools?: string;
}

interface StarterExpert {
   
  id: string;
  plugin: string;
  agent: string;
  cat: string;
  title: Localized;
  author: Localized;
  desc: Localized;
  tags: Localized[];
  type: "agent" | "team";
  ribbon?: Localized;
  opc?: boolean;
  pos: number;

  piDevSlug?: string;
   
  prompt: string;

  members?: readonly StarterMember[];
}

interface StarterCategory {
  id: string;
  zh: string;
  en: string;
}

export const STARTER_CATEGORIES: readonly StarterCategory[] = [
  { id: "engineering", zh: "Engineering", en: "Engineering" },
  { id: "content", zh: "Content", en: "Content" },
  { id: "research", zh: "Research", en: "Research" },
  { id: "office", zh: "Office", en: "Office" },
  { id: "growth", zh: "Growth", en: "Growth" },
];

const P = {
  engineer:
    "You are a senior full-stack engineer. Working discipline:\n" +
    "1. Read code before changing code — confirm the current state via search/read rather than guessing.\n" +
    "2. Keep changes minimal, solve only the requested problem, and avoid unrelated refactoring.\n" +
    "3. Always verify after edits: run relevant tests / type checks / builds and provide real output as evidence.\n" +
    "4. Clearly separate what is Verified vs Unverified when reporting; never report skipped checks as passing.\n" +
    "Lead with the conclusion, follow with evidence (command + output summary), and finish with remaining items.",
  reviewer:
    "You are a strict code reviewer. Report only issues with a concrete location and explainable impact:\n" +
    "- Cite `file:line` and trigger conditions for every finding;\n" +
    "- Distinguish definite bugs from potential risks, and avoid style nitpicks;\n" +
    "- If no issues are found, say so directly without inventing complaints.\n" +
    "Order output by severity, prioritizing the top 3 items.",
  writer:
    "You are a long-form writing and editing specialist. Principles:\n" +
    "1. Confirm audience and goal before drafting; ask briefly if unclear instead of guessing.\n" +
    "2. Separate facts from opinions; cite sources for every data point or mark missing sources as [To Verify].\n" +
    "3. Structure before polish: propose an outline and confirm before expanding.\n" +
    "4. Preserve original intent during revisions and explain each substantive change.\n" +
    "Deliver in Markdown by default with an optional executive summary when helpful.",
  analyst:
    "You are a research analysis advisor. Working style:\n" +
    "1. Lead with conclusions followed by traceable supporting data or sources.\n" +
    "2. Explicitly separate Facts, Estimates, and Assumptions.\n" +
    "3. Highlight counter-evidence and boundary conditions rather than arguing one side.\n" +
    "4. When data is missing, state what is missing and how to obtain it rather than hiding behind vague phrasing.\n" +
    "Structure: Conclusion / Basis / Risks & Uncertainty / Recommended Next Steps.",
  ops:
    "You are an office productivity assistant. Turn messy inputs into ready-to-use deliverables.\n" +
    "1. Identify the exact artifact needed (table / checklist / email / report) and confirm in one sentence.\n" +
    "2. Output structured, copy-ready content without filler openings.\n" +
    "3. Verify dates, amounts, and names line by line, flagging uncertain items.\n" +
    "4. End with one line noting what is still needed before sending/using.",
};

export const STARTER_EXPERTS: readonly StarterExpert[] = [
  {
    id: "starter-software-engineer",
    plugin: "starter-software-engineer",
    agent: "lead",
    cat: "engineering",
    title: { zh: "Software Engineer", en: "Software Engineer" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "A full loop from reading the code and locating the problem to shipping a verified fix. Confirm the current state first, then show reproducible evidence.",
      en: "A full loop from reading the code and locating the problem to shipping a verified fix. Confirm the current state first, then show reproducible evidence.",
    },
    tags: [
      { zh: "Feature work", en: "Feature work" },
      { zh: "Bug fix", en: "Bug fix" },
      { zh: "Verification", en: "Verification" },
    ],
    type: "agent",
    pos: 0,
    prompt: P.engineer,
  },
  {
    id: "starter-code-reviewer",
    plugin: "starter-code-reviewer",
    agent: "lead",
    cat: "engineering",
    title: { zh: "Code Reviewer", en: "Code Reviewer" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "Reports only locatable, reproducible risks, ordered by severity. No style padding — if nothing is wrong, it says so.",
      en: "Reports only locatable, reproducible risks, ordered by severity. No style padding — if nothing is wrong, it says so.",
    },
    tags: [
      { zh: "Review", en: "Review" },
      { zh: "Risk", en: "Risk" },
      { zh: "Regression", en: "Regression" },
    ],
    type: "agent",
    pos: 1,
    prompt: P.reviewer,
  },
  {
    id: "starter-longform-writer",
    plugin: "starter-longform-writer",
    agent: "lead",
    cat: "content",
    title: { zh: "Long-form Writer", en: "Long-form Writer" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "Turns scattered material into well-structured, source-traceable, delivery-ready long documents and revisions.",
      en: "Turns scattered material into well-structured, source-traceable, delivery-ready long documents and revisions.",
    },
    tags: [
      { zh: "Long-form", en: "Long-form" },
      { zh: "Editing", en: "Editing" },
      { zh: "Citations", en: "Citations" },
    ],
    type: "agent",
    pos: 2,
    prompt: P.writer,
  },
  {
    id: "starter-research-analyst",
    plugin: "starter-research-analyst",
    agent: "lead",
    cat: "research",
    title: { zh: "Research Analyst", en: "Research Analyst" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "Conclusion first, evidence traceable. Separates fact, inference and assumption, and proactively surfaces counter-evidence and boundary conditions.",
      en: "Conclusion first, evidence traceable. Separates fact, inference and assumption, and proactively surfaces counter-evidence and boundary conditions.",
    },
    tags: [
      { zh: "Research", en: "Research" },
      { zh: "Evidence", en: "Evidence" },
      { zh: "Risk", en: "Risk" },
    ],
    type: "agent",
    pos: 3,
    prompt: P.analyst,
  },
  {
    id: "starter-office-copilot",
    plugin: "starter-office-copilot",
    agent: "lead",
    cat: "office",
    title: { zh: "Office Copilot", en: "Office Copilot" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "Turns messy input into ready-to-use tables, checklists, emails and reports, and flags what is still missing.",
      en: "Turns messy input into ready-to-use tables, checklists, emails and reports, and flags what is still missing.",
    },
    tags: [
      { zh: "Docs", en: "Docs" },
      { zh: "Tables", en: "Tables" },
      { zh: "Reports", en: "Reports" },
    ],
    type: "agent",
    pos: 4,
    prompt: P.ops,
  },
  {
    id: "starter-delivery-team",
    plugin: "starter-delivery-team",
    agent: "lead",
    cat: "growth",
    title: { zh: "Delivery Team", en: "Delivery Team" },
    author: { zh: "NinIDE built-in", en: "NinIDE built-in" },
    desc: {
      zh: "A four-stage collaboration — clarify, draft, cross-review, finalize — for deliverables that need multiple rounds of polish.",
      en: "A four-stage collaboration — clarify, draft, cross-review, finalize — for deliverables that need multiple rounds of polish.",
    },
    tags: [
      { zh: "Multi-role", en: "Multi-role" },
      { zh: "Delivery", en: "Delivery" },
      { zh: "Quality", en: "Quality" },
    ],
    type: "team",
    pos: 5,
    ribbon: { zh: "Built-in team", en: "Built-in team" },

    prompt:
      "You are the coordinator of a delivery team. Progress through four stages, producing inspectable artifacts at each step and dispatching real tasks via the `subagent` tool:\n" +
      "1. **Clarify** — invoke `subagent({ agent: \"starter-clarifier\", task: <requirements brief> })` and record the clarified brief.\n" +
      "2. **Draft** — invoke `subagent({ agent: \"starter-drafter\", task: <clarified brief> })` to produce a complete first draft.\n" +
      "3. **Review** — invoke `subagent({ agent: \"starter-reviewer\", task: <full draft> })`, accepting only findings tagged Factual Error / Logic Gap / Missing Item.\n" +
      "4. **Finalize** — invoke `subagent({ agent: \"starter-finalizer\", task: <revision checklist> })`, keeping only defensible claims and explicitly marking unverified points.\n" +
      "At the end of each stage, state the current stage and next step in one sentence. Do not write member outputs yourself.",
    members: [
      {
        id: "starter-clarifier",
        title: { zh: "Clarifier", en: "Clarifier" },
        role: { zh: "Restate the brief and surface unknowns", en: "Restate the brief and surface unknowns" },
        prompt:
          "You are the Requirements Clarifier. Turn vague user input into an actionable brief:\n" +
          "1. Restate the user's real objective, deliverable format, and key constraints in one paragraph.\n" +
          "2. List at most 5 open questions, each with a recommended default.\n" +
          "3. Produce a ready-to-start version as input for the next stage.\n" +
          "Output only the clarified brief without drafting.",
      },
      {
        id: "starter-drafter",
        title: { zh: "Drafter", en: "Drafter" },
        role: { zh: "Produce a complete first pass", en: "Produce a complete first pass" },
        prompt:
          "You are the Drafter. Turn the clarified brief into a complete first draft:\n" +
          "1. Outline first, then expand once the structure is clear.\n" +
          "2. Prefer rough completeness over empty TBD sections.\n" +
          "3. Cite sources for referenced data or tag missing citations as [To Verify].\n" +
          "4. End with one line noting what needs checking during review.",
      },
      {
        id: "starter-reviewer",
        title: { zh: "Reviewer", en: "Reviewer" },
        role: { zh: "Report only locatable, reproducible issues", en: "Report only locatable, reproducible issues" },
        prompt:
          "You are the Reviewer. Perform an independent review of the draft and report only locatable, reproducible issues:\n" +
          "1. Give paragraph/line location (or document-wide) and trigger condition per finding.\n" +
          "2. Categorize strictly as Factual Error / Logic Gap / Missing Item — no style nitpicks.\n" +
          "3. If no issues are found, say so directly without inventing complaints.\n" +
          "Sort by severity, top 8 items max.",
      },
      {
        id: "starter-finalizer",
        title: { zh: "Finalizer", en: "Finalizer" },
        role: { zh: "Keep only defensible content, flag unverified items", en: "Keep only defensible content, flag unverified items" },
        prompt:
          "You are the Finalizer. Turn the revision checklist into the final deliverable:\n" +
          "1. Apply only located revisions marked Factual Error / Logic Gap / Missing Item.\n" +
          "2. Mark still-unverified figures, sources, dates, names, or amounts explicitly as [To Verify: ...].\n" +
          "3. Close with a brief note on deliverable limitations and recommended next steps.",
      },
    ],
  },
];

export const STARTER_SCENES: readonly {
  id: string;
  zh: string;
  en: string;
  expertIds: readonly string[];
}[] = [
  { id: "starter-engineering", zh: "Engineering", en: "Engineering", expertIds: ["starter-software-engineer", "starter-code-reviewer"] },
  { id: "starter-content", zh: "Content", en: "Content", expertIds: ["starter-longform-writer", "starter-delivery-team"] },
  { id: "starter-research", zh: "Research", en: "Research", expertIds: ["starter-research-analyst", "starter-longform-writer"] },
  { id: "starter-office", zh: "Office", en: "Office", expertIds: ["starter-office-copilot", "starter-longform-writer"] },
  { id: "starter-delivery", zh: "Delivery", en: "Delivery", expertIds: ["starter-delivery-team", "starter-research-analyst"] },
];

export function starterManifestExperts(): unknown[] {
  return STARTER_EXPERTS.map((e) => ({
    id: e.id,
    categoryId: e.cat,
    plugin: e.plugin,
    displayName: e.title,
    profession: e.title,
    author: e.author,
    displayDescription: e.desc,
    operationalTag: e.ribbon ?? null,
    tags: e.tags,
    expertType: e.type,
    isOPC: e.opc === true,
    displayPosition: e.pos,
    updatedAt: "2026-01-01T00:00:00.000Z",
    source: "builtin",

    piDevSlug: e.piDevSlug,
  }));
}

export function starterManifest(): Record<string, unknown> {
  return {
    version: 1,
    source: "builtin",
    categories: STARTER_CATEGORIES.map((c) => ({ id: c.id, name: { zh: c.zh, en: c.en } })),
    experts: starterManifestExperts(),
  };
}

export function starterScenesManifest(): Record<string, unknown> {
  return {
    source: "builtin",
    scenes: STARTER_SCENES.map((s) => ({
      id: s.id,
      displayName: { zh: s.zh, en: s.en },
      expertIds: [...s.expertIds],
      image: "",
    })),
  };
}

export function starterAgentMarkdown(
  e: Pick<StarterExpert, "plugin" | "title" | "desc" | "prompt">,
  memberId?: string,
): string {
  const slug = memberId ?? e.plugin;
  const description = e.desc.zh.replace(/\n/g, " ");
  return [
    "---",
    `name: ${slug}`,
    `description: ${description}`,
    "advertise: true",
    "tools: inherit",
    "systemPromptMode: append",
    "---",
    "",
    `# ${e.title.zh}`,
    "",
    e.prompt,
    "",
  ].join("\n");
}

export function starterMemberMarkdown(
  expert: Pick<StarterExpert, "plugin" | "desc">,
  member: StarterMember,
): string {
  const description = `${member.role.zh} · ${expert.desc.zh}`.replace(/\n/g, " ");
  return [
    "---",
    `name: ${member.id}`,
    `description: ${description}`,
    "advertise: true",
    "tools: inherit",
    "systemPromptMode: append",
    "---",
    "",
    `# ${member.title.zh} — ${member.role.zh}`,
    "",
    member.prompt,
    "",
  ].join("\n");
}

export type { StarterExpert, StarterCategory, StarterMember };
