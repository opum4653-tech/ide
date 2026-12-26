/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export * from "./service";
export * from "./teamConfig";
export * from "./teamRunner";
export {
  __setTeamsRootForTest,
  addTeamMember,
  createTeam,
  findTeamByLead,
  isValidMailboxEntry,
  listTeamIds,
  markTeamMailboxRead,
  readTeam,
  readTeamMailbox,
  removeTeamFiles,
  sendTeamMessage,
  teamDir,
  teamsRoot,
  updateTeam,
  updateTeamMember,
  type MailboxReadResult,
  type TeamMailboxEntry,
  type TeamMemberRecord,
  type TeamMemberStatus,
  type TeamRecord as RuntimeTeamRecord,
} from "./teamStore";
export * from "./teamTools";
