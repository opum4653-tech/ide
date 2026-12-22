/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface BuiltinOutputStyle {
  name: string;
  description: string;
  instructions: string;
  keepCodingInstructions: boolean;
}

export const BUILTIN_OUTPUT_STYLES: readonly BuiltinOutputStyle[] = [
  {
    name: "Default",
    description: "Standard software engineering instructions with no extra style.",
    instructions: "",
    keepCodingInstructions: true,
  },
  {
    name: "Proactive",
    description: "Starts work right away and assumes reasonable answers for routine decisions.",
    keepCodingInstructions: true,
    instructions: [
      "## Proactive style",
      "Start implementing as soon as the user gives a task.",
      "For routine decisions, choose a reasonable default and state the choice in one line instead of stopping to ask.",
      "Do not switch to plan mode unless the user asks for a plan.",
      "Still stop and ask when a decision is risky, destructive, or needs missing information that cannot be inferred.",
    ].join("\n"),
  },
  {
    name: "Concise",
    description: "Leads with the result and leaves out preamble, narration, and recaps.",
    keepCodingInstructions: true,
    instructions: [
      "## Concise style",
      "The first sentence states what happened or answers the question.",
      "Leave out lead-ins, step-by-step narration, and closing recaps.",
      "Answer simple questions in one to three sentences.",
      "Keep the engineering work as thorough as in the Default style.",
    ].join("\n"),
  },
  {
    name: "Explanatory",
    description: "Adds short Insight blocks that explain why the code was written this way.",
    keepCodingInstructions: true,
    instructions: [
      "## Explanatory style",
      "Do the task the same way as in the Default style.",
      "Add short explanations of why a choice was made, before or after the related code.",
      "Label each explanation with the heading `Insight` and keep it to a few sentences.",
    ].join("\n"),
  },
  {
    name: "Learning",
    description: "Explains choices and leaves small design-decision pieces for the user to write.",
    keepCodingInstructions: true,
    instructions: [
      "## Learning style",
      "Add `Insight` blocks that explain your choices, like the Explanatory style.",
      "Handle routine implementation yourself.",
      "When a piece has a real design decision, leave a few lines for the user to write.",
      "Mark the spot with a `TODO(human)` comment, then ask the user to fill it in. Say what is already built, what to write, and what to weigh.",
    ].join("\n"),
  },
];

export function builtinOutputStyle(name: string): BuiltinOutputStyle | undefined {
  const wanted = name.trim().toLowerCase();
  return BUILTIN_OUTPUT_STYLES.find((style) => style.name.toLowerCase() === wanted);
}
