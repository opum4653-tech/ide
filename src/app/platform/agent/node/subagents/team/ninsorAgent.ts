/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { teamToolsHandlers } from "./service";

export default function teamToolsExtension(ninsorAgent: ExtensionAPI): void {
	ninsorAgent.registerTool({
		name: "team_create",
		description: "Spawn a multi-agent team to tackle a goal in parallel.",
		label: "Create team",
		parameters: Type.Object({ goal: Type.String(), size: Type.Optional(Type.Union([Type.Literal("small"), Type.Literal("medium"), Type.Literal("large")])) }),
		execute: async (_toolCallId, args) => {
			const team = await teamToolsHandlers.create(args.goal, args.size ?? "medium");
		return { content: [{ type: "text", text: JSON.stringify({ ok: true, teamId: team.id, members: team.members.length }) }], details: { ok: true, teamId: team.id, members: team.members.length } };
		},
	});

	ninsorAgent.registerTool({
		name: "team_status",
		description: "Get the current status and member outputs of a running team.",
		label: "Team status",
		parameters: Type.Object({ teamId: Type.String() }),
		execute: async (_toolCallId, args) => {
			const team = await teamToolsHandlers.status(args.teamId);
			if (!team) return { content: [{ type: "text", text: `team ${args.teamId} not found` }], details: { ok: false } };
			const result = {
				ok: true,
				status: team.status,
				members: team.members.map((m) => ({
					id: m.id,
					role: m.role,
					status: m.status,
					output: m.output?.slice(0, 500),
				})),
			};
			return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
		},
	});

	ninsorAgent.registerTool({
		name: "team_delete",
		description: "Mark a team as deleted and remove it from disk.",
		label: "Delete team",
		parameters: Type.Object({ teamId: Type.String() }),
		execute: async (_toolCallId, args) => {
			const ok = await teamToolsHandlers.delete(args.teamId);
			return { content: [{ type: "text", text: JSON.stringify({ ok }) }], details: { ok } };
		},
	});
}

export function createTeamTools(): ToolDefinition[] {
	const tools: ToolDefinition[] = [];
	teamToolsExtension({ registerTool: (tool: ToolDefinition) => tools.push(tool) } as unknown as ExtensionAPI);
	return tools;
}
