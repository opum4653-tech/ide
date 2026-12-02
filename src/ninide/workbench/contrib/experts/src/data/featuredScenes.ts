/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { FeaturedScene } from "@ninide/shared-types";

export const FEATURED_SCENES: FeaturedScene[] = [
  { id: "content", zh: "Content Creation", from: "#ffd9e0", to: "#ffe9d6",
    expertIds: ["AiContentCreatorTeam", "ContentCreator", "XiaohongshuOperationsExpert"] },
  { id: "invest", zh: "Investment Analysis", from: "#d6e4ff", to: "#eef2f7",
    expertIds: ["TradingAgentTeam", "EquityResearchExpert", "StockPartnerTeam"] },
  { id: "legal", zh: "Legal Advisory", from: "#efe6d6", to: "#f4eee3",
    expertIds: ["LegalSearchPro", "ContractLegalExpert", "TaxComplianceTeam"] },
  { id: "smb", zh: "Small Business", from: "#d9f0e6", to: "#eef6f1",
    expertIds: ["SalesCoach", "WechatOfficialAccountExpert", "EntrepreneurshipCoach"] },
  { id: "ecom", zh: "E-Commerce Ops", from: "#ffe6cc", to: "#fff1e0",
    expertIds: ["ChinaEcommerceOperationsExpert", "CrossBorderEcommerceExpert", "ContentMonetizationTeam"] },
  { id: "data", zh: "Data Analytics", from: "#d6ecff", to: "#e3f3f6",
    expertIds: ["DataAnalyticsReporter", "GPTResearcherTeam", "HuashuDataPro"] },
  { id: "doc", zh: "Professional Docs", from: "#e7e2f7", to: "#f1eefb",
    expertIds: ["DocumentGenerationExpert", "DocumentProcessingExpert", "OpenSpecDocTeam"] },
  { id: "product", zh: "Product Design", from: "#ffe0ec", to: "#f3e6ff",
    expertIds: ["UiDesigner", "ProductManagementExpert", "ProductStrategyTeam"] },
  { id: "eng", zh: "Engineering", from: "#dcefe6", to: "#e6f1ff",
    expertIds: ["SeniorDeveloper", "SoftwareCompany", "WeChatMiniProgramDeveloper"] },
];

export const FEATURED_SCENES_URL =
  "https://acc-1258344699.cos.accelerate.myqcloud.com/workbuddy/expert-marketplace/featuredScenes.json";
