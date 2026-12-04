/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  BrowserConsoleEntry,
  BrowserNetworkEntry,
  BrowserPageError,
  BrowserProjectReviewAudit,
  BrowserReviewIssue,
} from "./types";

export interface RawDomAuditSample {
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  overflowOffenders: Array<{ selector: string; right: number; width: number }>;
  smallTapTargets: Array<{ selector: string; width: number; height: number }>;
  brokenImages: Array<{ src: string; alt?: string }>;
  lang: string | null;
  missingAltImages: number;
  unlabeledInputs: number;
  unnamedButtons: number;
  duplicateIdCount: number;
  skippedHeadings: boolean;
}

export function buildReviewAuditFromSamples(params: {
  tabId: string;
  url: string;
  title: string;
  consoleEntries: readonly BrowserConsoleEntry[];
  pageErrors: readonly BrowserPageError[];
  networkEntries: readonly BrowserNetworkEntry[];
  dom: RawDomAuditSample;
  performance: Record<string, unknown>;
  seo: Record<string, unknown>;
}): BrowserProjectReviewAudit {
  const issues: BrowserReviewIssue[] = [];
  const consoleErrors = params.consoleEntries.filter((c) => c.level === "error");
  const consoleWarnings = params.consoleEntries.filter((c) => c.level === "warn");
  const httpErrors = params.networkEntries.filter(
    (n) => Boolean(n.failedReason) || (typeof n.status === "number" && n.status >= 400),
  );

  for (const err of params.pageErrors.slice(-8)) {
    issues.push({
      category: "runtime",
      severity: "error",
      title: "Uncaught JavaScript Exception",
      detail: err.message,
    });
  }
  for (const ce of consoleErrors.slice(-8)) {
    issues.push({
      category: "runtime",
      severity: "error",
      title: "Console Error",
      detail: ce.text,
    });
  }
  for (const req of httpErrors.slice(-10)) {
    issues.push({
      category: "network",
      severity: "error",
      title: req.failedReason ? `Failed Request (${req.failedReason})` : `HTTP ${req.status} Error`,
      detail: `${req.method} ${req.url}`,
    });
  }

  const hasHorizontalOverflow = params.dom.scrollWidth > params.dom.innerWidth + 2;
  if (hasHorizontalOverflow) {
    issues.push({
      category: "layout",
      severity: "error",
      title: "Horizontal Overflow Detected",
      detail: `Document scrollWidth (${params.dom.scrollWidth}px) exceeds viewport (${params.dom.innerWidth}px).`,
      selector: params.dom.overflowOffenders[0]?.selector,
    });
  }
  for (const img of params.dom.brokenImages.slice(0, 6)) {
    issues.push({
      category: "layout",
      severity: "error",
      title: "Broken Image Asset",
      detail: `Failed image load: ${img.src}`,
    });
  }
  if (params.dom.smallTapTargets.length > 0) {
    issues.push({
      category: "layout",
      severity: "warn",
      title: `${params.dom.smallTapTargets.length} Small Touch Target(s) on Mobile Width`,
      detail: `Interactive element smaller than 24x24px: ${params.dom.smallTapTargets[0]?.selector}`,
      selector: params.dom.smallTapTargets[0]?.selector,
    });
  }

  let a11yIssueCount = 0;
  if (!params.dom.lang) {
    a11yIssueCount += 1;
    issues.push({ category: "a11y", severity: "warn", title: "Missing HTML lang attribute", detail: "Add lang attribute on <html>." });
  }
  if (params.dom.missingAltImages > 0) {
    a11yIssueCount += params.dom.missingAltImages;
    issues.push({
      category: "a11y",
      severity: "warn",
      title: "Images Missing alt Attribute",
      detail: `${params.dom.missingAltImages} <img> element(s) lack alt text.`,
    });
  }
  if (params.dom.unlabeledInputs > 0) {
    a11yIssueCount += params.dom.unlabeledInputs;
    issues.push({
      category: "a11y",
      severity: "warn",
      title: "Unlabeled Form Inputs",
      detail: `${params.dom.unlabeledInputs} form input(s) have no accessible label or placeholder.`,
    });
  }
  if (params.dom.unnamedButtons > 0) {
    a11yIssueCount += params.dom.unnamedButtons;
    issues.push({
      category: "a11y",
      severity: "warn",
      title: "Buttons Missing Accessible Label",
      detail: `${params.dom.unnamedButtons} button(s) have empty text and no aria-label/title.`,
    });
  }
  if (params.dom.duplicateIdCount > 0) {
    a11yIssueCount += params.dom.duplicateIdCount;
    issues.push({
      category: "a11y",
      severity: "warn",
      title: "Duplicate DOM IDs",
      detail: `${params.dom.duplicateIdCount} duplicate element IDs found.`,
    });
  }
  if (params.dom.skippedHeadings) {
    a11yIssueCount += 1;
    issues.push({
      category: "a11y",
      severity: "info",
      title: "Skipped Heading Hierarchy",
      detail: "Heading levels skip one or more ranks (e.g. H1 -> H3).",
    });
  }

  let seoIssueCount = 0;
  if (!params.seo.title) {
    seoIssueCount += 1;
    issues.push({ category: "seo", severity: "warn", title: "Missing Document Title", detail: "<title> is empty or missing." });
  }
  if (!params.seo.hasMobileViewport) {
    seoIssueCount += 1;
    issues.push({ category: "seo", severity: "warn", title: "Missing Responsive Viewport Meta", detail: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.' });
  }
  const h1Count = typeof params.seo.h1Count === "number" ? params.seo.h1Count : 0;
  if (h1Count === 0) {
    seoIssueCount += 1;
    issues.push({ category: "seo", severity: "info", title: "No <h1> Heading Found", detail: "Primary landmark heading improves structure and SEO." });
  }

  const lcpMs = typeof params.performance.lcpMs === "number" ? params.performance.lcpMs : null;
  if (lcpMs !== null && lcpMs > 2500) {
    issues.push({
      category: "perf",
      severity: lcpMs > 4000 ? "error" : "warn",
      title: "Slow Largest Contentful Paint (LCP)",
      detail: `LCP is ${lcpMs}ms (target <= 2500ms).`,
    });
  }
  const cls = typeof params.performance.cls === "number" ? params.performance.cls : null;
  if (cls !== null && cls > 0.1) {
    issues.push({
      category: "perf",
      severity: cls > 0.25 ? "error" : "warn",
      title: "Cumulative Layout Shift (CLS)",
      detail: `CLS score is ${cls} (target <= 0.1).`,
    });
  }

  const errorCount = params.pageErrors.length + consoleErrors.length;
  const failedRequestsCount = httpErrors.length;
  const layoutIssueCount = (hasHorizontalOverflow ? 1 : 0) + params.dom.brokenImages.length + params.dom.smallTapTargets.length;
  const brokenAssetCount = params.dom.brokenImages.length;

  const penalty =
    errorCount * 8 +
    failedRequestsCount * 6 +
    (hasHorizontalOverflow ? 10 : 0) +
    brokenAssetCount * 6 +
    a11yIssueCount * 3 +
    seoIssueCount * 2;

  return {
    tabId: params.tabId,
    url: params.url,
    title: params.title,
    auditedAt: new Date().toISOString(),
    summary: {
      score: Math.max(0, Math.min(100, 100 - penalty)),
      errorCount,
      failedRequestsCount,
      layoutIssueCount,
      a11yIssueCount,
      seoIssueCount,
      brokenAssetCount,
    },
    runtime: {
      pageErrors: params.pageErrors.length,
      consoleErrors: consoleErrors.length,
      consoleWarnings: consoleWarnings.length,
      failedNetwork: failedRequestsCount,
      httpErrors: httpErrors.slice(-15).map((e) => ({
        url: e.url,
        method: e.method,
        status: e.status,
        failedReason: e.failedReason,
      })),
    },
    layout: {
      innerWidth: params.dom.innerWidth,
      innerHeight: params.dom.innerHeight,
      scrollWidth: params.dom.scrollWidth,
      scrollHeight: params.dom.scrollHeight,
      hasHorizontalOverflow,
      overflowOffenders: params.dom.overflowOffenders,
      smallTapTargets: params.dom.smallTapTargets,
      brokenImages: params.dom.brokenImages,
    },
    accessibility: {
      lang: params.dom.lang,
      missingAltImages: params.dom.missingAltImages,
      unlabeledInputs: params.dom.unlabeledInputs,
      unnamedButtons: params.dom.unnamedButtons,
      duplicateIdCount: params.dom.duplicateIdCount,
      skippedHeadings: params.dom.skippedHeadings,
    },
    performance: params.performance,
    seo: params.seo,
    issues,
  };
}
