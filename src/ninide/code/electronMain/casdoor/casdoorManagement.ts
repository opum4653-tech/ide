/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { managementOperation } from "./casdoorManagementClient";
import {
  clearCasdoorWebhookSubscriptions,
  flushWebhookSubscriptionMigrationForTests,
  isWebhookSubscribed,
  listCasdoorWebhookSubscriptions,
  openWebhookSubscriptionStore,
  resetWebhookSubscriptionsForTests,
  updateCasdoorWebhookSubscriptions,
} from "./casdoorWebhookSubscriptions";

export type {
  CasdoorGroupInput,
  CasdoorGroupSummary,
  CasdoorListQuery,
  CasdoorOrganizationInput,
  CasdoorOrganizationSummary,
  CasdoorPermissionInput,
  CasdoorPermissionSummary,
  CasdoorRoleInput,
  CasdoorRoleSummary,
  CasdoorRuleExpression,
  CasdoorRuleInput,
  CasdoorRuleSummary,
  CasdoorUserInput,
  CasdoorUserPatch,
  CasdoorUserSummary,
} from "./casdoorManagementClient";

export {
  deleteCasdoorPermission,
  deleteCasdoorRole,
  deleteCasdoorUser,
  listCasdoorGroups,
  listCasdoorOrganizations,
  listCasdoorPermissions,
  listCasdoorRoles,
  listCasdoorRules,
  listCasdoorUsers,
  saveCasdoorPermission,
  saveCasdoorRole,
  saveCasdoorUser,
  updateCasdoorPermission,
  updateCasdoorRole,
  updateCasdoorUser,
} from "./casdoorManagementDirectory";

export {
  deleteCasdoorGroup,
  deleteCasdoorOrganization,
  deleteCasdoorRule,
  getCasdoorOrganization,
  saveCasdoorGroup,
  saveCasdoorOrganization,
  saveCasdoorRule,
  updateCasdoorGroup,
  updateCasdoorOrganization,
  updateCasdoorRule,
  type CasdoorOrganizationBranding,
} from "./casdoorManagementOrgGroups";

export {
  deleteAllCasdoorSessions,
  deleteCasdoorSession,
  introspectCasdoorToken,
  inviteCasdoorUser,
  listCasdoorAccountLinking,
  listCasdoorSessions,
  unlinkCasdoorAccount,
  type CasdoorAccountLinkingInput,
  type CasdoorAccountLinkingOption,
  type CasdoorIntrospectInput,
  type CasdoorSessionBulkRevokeResult,
  type CasdoorSessionRevokeInput,
  type CasdoorSessionSummary,
  type CasdoorTokenIntrospection,
  type CasdoorUserInvite,
  type CasdoorUserInviteResult,
} from "./casdoorManagementAccounts";

export {
  CASDOOR_WEBHOOK_EVENT_TYPES,
  clearCasdoorWebhookSubscriptions,
  isWebhookSubscribed,
  listCasdoorWebhookSubscriptions,
  updateCasdoorWebhookSubscriptions,
  type CasdoorWebhookEventType,
  type CasdoorWebhookSubscriptionSnapshot,
} from "./casdoorWebhookSubscriptions";

export const __casdoorManagementTestables = {
  managementOperation,
  clearCasdoorWebhookSubscriptions,
  isWebhookSubscribed,
  listCasdoorWebhookSubscriptions,
  updateCasdoorWebhookSubscriptions,
  resetWebhookSubscriptionsForTests,
  openWebhookSubscriptionsStoreForTests: openWebhookSubscriptionStore,
  flushWebhookSubscriptionMigrationForTests,
};
