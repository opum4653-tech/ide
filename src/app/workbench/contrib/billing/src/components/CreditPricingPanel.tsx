/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { localize } from "@app/nls";
import { Select, Skeleton } from "@app/ui-primitives";
import { Coins, RefreshCw, Save } from "lucide-react";
import {
  casdoorListCreditPricing,
  casdoorQuoteCredits,
  casdoorUpdateCreditPricing,
  casdoorStatus,
} from "@/lib/casdoor/casdoorClient";
import type { CasdoorCreditPricing, CasdoorCreditQuote } from "@app/auth-casdoor";

function SectionShell({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <div className="settings-section">
      <h2 className="settings-section__title">{title}</h2>
      {desc && <p className="settings-section__desc">{desc}</p>}
      <div className="settings-section__body">{children}</div>
    </div>
  );
}

interface DraftPricing {
  model: string;
  inputPointsPerThousand: number;
  outputPointsPerThousand: number;
  minimumPoints: number;
  inputCostPerMillion?: number;
  outputCostPerMillion?: number;
  costCurrency?: string;
  costSource?: CasdoorCreditPricing["costSource"];
}

function describeError(error: unknown): string {
  if (!error) return localize("billing.common.operationFailed", "Operation failed");
  if (error instanceof Error) return error.message.replace(/^Error:\s*/, "");
  return String(error).replace(/^Error:\s*/, "");
}

function toDraft(pricing: CasdoorCreditPricing): DraftPricing {
  return {
    model: pricing.model,
    inputPointsPerThousand: pricing.inputPointsPerThousand,
    outputPointsPerThousand: pricing.outputPointsPerThousand,
    minimumPoints: pricing.minimumPoints,
    inputCostPerMillion: pricing.inputCostPerMillion,
    outputCostPerMillion: pricing.outputCostPerMillion,
    costCurrency: pricing.costCurrency,
    costSource: pricing.costSource,
  };
}

export function CreditPricingPanel() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<DraftPricing[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingModel, setSavingModel] = useState<string | null>(null);
  const [quoteModel, setQuoteModel] = useState("");
  const [quotePromptTokens, setQuotePromptTokens] = useState(1000);
  const [quoteCompletionTokens, setQuoteCompletionTokens] = useState(500);
  const [quote, setQuote] = useState<CasdoorCreditQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setMessage(null);
    try {
      const session = await casdoorStatus().catch(() => null);
      setTenantId(session?.tenantContext.activeTenantId ?? null);
      const list = await casdoorListCreditPricing().catch((error) => {
        setMessage({ kind: "warn", text: localize("billing.pricing.loadFailed", "Failed to load pricing: {0}", describeError(error)) });
        return [] as CasdoorCreditPricing[];
      });
      const draftList = list.map(toDraft);
      setDrafts(draftList);
      setOriginals(draftList.map((entry) => ({ ...entry })));
      setQuoteModel((current) => current && draftList.some((entry) => entry.model === current) ? current : draftList[0]?.model ?? "");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const [originals, setOriginals] = useState<DraftPricing[]>([]);
  const dirty = useMemo(() => {
    const set = new Set<string>();
    const originalMap = new Map(originals.map((entry) => [entry.model, entry]));
    for (const draft of drafts) {
      const original = originalMap.get(draft.model);
      if (!original) continue;
      const isDirty =
        draft.inputPointsPerThousand !== original.inputPointsPerThousand ||
        draft.outputPointsPerThousand !== original.outputPointsPerThousand ||
        draft.minimumPoints !== original.minimumPoints ||
        draft.inputCostPerMillion !== original.inputCostPerMillion ||
        draft.outputCostPerMillion !== original.outputCostPerMillion ||
        draft.costCurrency !== original.costCurrency ||
        draft.costSource !== original.costSource;
      if (isDirty) set.add(draft.model);
    }
    return set;
  }, [drafts, originals]);

  const update = useCallback((model: string, patch: Partial<Omit<DraftPricing, "model">>) => {
    setDrafts((prev) => prev.map((entry) => (entry.model === model ? { ...entry, ...patch } : entry)));
  }, []);

  const handleSave = useCallback(async (model: string) => {
    const draft = drafts.find((entry) => entry.model === model);
    if (!draft) return;
    setSavingModel(model);
    try {
      await casdoorUpdateCreditPricing({
        model: draft.model,
        inputPointsPerThousand: Math.max(0, Math.floor(draft.inputPointsPerThousand)),
        outputPointsPerThousand: Math.max(0, Math.floor(draft.outputPointsPerThousand)),
        minimumPoints: Math.max(0, Math.floor(draft.minimumPoints)),
        ...(draft.inputCostPerMillion === undefined || draft.outputCostPerMillion === undefined ? {} : {
          inputCostPerMillion: Math.max(0, draft.inputCostPerMillion),
          outputCostPerMillion: Math.max(0, draft.outputCostPerMillion),
          costCurrency: draft.costCurrency || "USD",
          costSource: draft.costSource || "configured-pricing",
        }),
      });
      setMessage({ kind: "ok", text: localize("billing.pricing.saved", "Saved pricing for model {0}", draft.model) });
    } catch (error) {
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setSavingModel(null);
    }
  }, [drafts]);

  const handleQuote = useCallback(async () => {
    if (!quoteModel || !tenantId) return;
    setQuoting(true);
    setMessage(null);
    try {
      const result = await casdoorQuoteCredits({
        model: quoteModel,
        promptTokens: Math.max(0, Math.floor(quotePromptTokens)),
        completionTokens: Math.max(0, Math.floor(quoteCompletionTokens)),
      });
      setQuote(result);
    } catch (error) {
      setQuote(null);
      setMessage({ kind: "err", text: describeError(error) });
    } finally {
      setQuoting(false);
    }
  }, [quoteCompletionTokens, quoteModel, quotePromptTokens, tenantId]);

  return (
    <SectionShell
      title={localize("billing.pricing.title", "Credit Pricing")}
      desc={localize("billing.pricing.desc", "Configure retail credit rates and provider cost baselines. Credits are used for user billing while cost rates feed New API reconciliation and gross margin tracking; they do not override one another.")}
    >
      {!tenantId ? (
        <p className="settings-hint">{localize("billing.pricing.signInRequired", "Sign in and select a tenant first to configure credit pricing.")}</p>
      ) : (
        <p className="settings-hint">
          {localize("billing.common.currentTenant", "Current tenant")}: <strong>{tenantId}</strong> · {localize("billing.pricing.count", "{0} rules", drafts.length)}
        </p>
      )}

      <div className="account-section" data-testid="credit-pricing-section">
        <div className="account-section__header">
          <h3 className="account-section__title">
            <Coins size={16} /> {localize("billing.pricing.modelPricing", "Model Pricing")}
          </h3>
          <button className="settings-btn" onClick={reload} disabled={loading}>
            <RefreshCw size={14} /> {localize("billing.common.refresh", "Refresh")}
          </button>
        </div>
        {loading && drafts.length === 0 ? (
          <div className="settings-hint" role="status" aria-busy="true">
            <Skeleton count={4} height={24} />
          </div>
        ) : drafts.length === 0 ? (
          <p className="settings-hint">{localize("billing.pricing.empty", "No pricing rules found. Add initial rules via Gateway environment variables or the backend API.")}</p>
        ) : (
          <ul className="shortcuts-list" data-testid="credit-pricing-list">
            {drafts.map((draft) => {
              const isDirty = dirty.has(draft.model);
              return (
                <li key={draft.model} className="shortcuts-list__row">
                  <div className="shortcuts-list__row-meta">
                    <span className="shortcuts-list__action">{draft.model}</span>
                    <span className="shortcuts-list__key">
                      {localize("billing.pricing.inputLabel", "Input:")}{" "}
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.inputPointsPerThousand}
                        onChange={(event) => update(draft.model, { inputPointsPerThousand: Number(event.target.value) || 0 })}
                        data-testid={`credit-pricing-input-${draft.model}`}
                        style={{ width: 70, marginRight: 8 }}
                      />
                      {localize("billing.pricing.outputLabel", "Output:")}{" "}
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.outputPointsPerThousand}
                        onChange={(event) => update(draft.model, { outputPointsPerThousand: Number(event.target.value) || 0 })}
                        data-testid={`credit-pricing-output-${draft.model}`}
                        style={{ width: 70, marginRight: 8 }}
                      />
                      {localize("billing.pricing.minLabel", "Min:")}{" "}
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={draft.minimumPoints}
                        onChange={(event) => update(draft.model, { minimumPoints: Number(event.target.value) || 0 })}
                        data-testid={`credit-pricing-min-${draft.model}`}
                        style={{ width: 70 }}
                      />
                      <span className="shortcuts-list__key"> {localize("billing.pricing.creditsPerK", "credits / 1K tokens")}</span>
                      <span className="shortcuts-list__key"> {localize("billing.pricing.costPerM", "Cost / 1M tokens:")}{" "}</span>
                      <input type="number" min={0} step={0.01} value={draft.inputCostPerMillion ?? ""} onChange={(event) => update(draft.model, { inputCostPerMillion: event.target.value === "" ? undefined : Number(event.target.value) })} data-testid={`credit-pricing-cost-input-${draft.model}`} style={{ width: 78, marginRight: 8 }} />
                      /
                      <input type="number" min={0} step={0.01} value={draft.outputCostPerMillion ?? ""} onChange={(event) => update(draft.model, { outputCostPerMillion: event.target.value === "" ? undefined : Number(event.target.value) })} data-testid={`credit-pricing-cost-output-${draft.model}`} style={{ width: 78, marginRight: 8 }} />
                      {draft.costCurrency ?? "USD"}
                    </span>
                  </div>
                  <button
                    className="settings-btn"
                    data-testid={`credit-pricing-save-${draft.model}`}
                    onClick={() => handleSave(draft.model)}
                    disabled={!isDirty || savingModel === draft.model || !tenantId}
                  >
                    <Save size={14} /> {localize("billing.common.save", "Save")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="account-section" data-testid="credit-quote-section">
        <div className="account-section__header">
          <h3 className="account-section__title">{localize("billing.pricing.quoteHeading", "Server Credit Quote")}</h3>
        </div>
        <p className="settings-hint">{localize("billing.pricing.quoteDesc", "Quotes are computed by the Gateway using current tenant rates for estimation only and do not deduct credits; final billing uses actual New API usage.")}</p>
        <div className="shortcuts-list__row">
          <div className="shortcuts-list__key">
            {localize("billing.pricing.quoteModel", "Model")}
            <Select
              aria-label={localize("billing.pricing.quoteModel", "Model")}
              value={quoteModel}
              onValueChange={(val) => { setQuoteModel(val); setQuote(null); }}
              data-testid="credit-quote-model"
              align="left"
            >
              {drafts.map((draft) => <option key={draft.model} value={draft.model}>{draft.model}</option>)}
            </Select>
          </div>
          <label className="shortcuts-list__key">
            {localize("billing.pricing.quotePrompt", "Prompt tokens")}
            <input type="number" min={0} step={1} value={quotePromptTokens} onChange={(event) => setQuotePromptTokens(Number(event.target.value) || 0)} data-testid="credit-quote-prompt" />
          </label>
          <label className="shortcuts-list__key">
            {localize("billing.pricing.quoteCompletion", "Completion tokens")}
            <input type="number" min={0} step={1} value={quoteCompletionTokens} onChange={(event) => setQuoteCompletionTokens(Number(event.target.value) || 0)} data-testid="credit-quote-completion" />
          </label>
          <button className="settings-btn" onClick={() => void handleQuote()} disabled={quoting || !tenantId || !quoteModel} data-testid="credit-quote-submit">
            {quoting ? localize("billing.pricing.quoting", "Quoting…") : localize("billing.pricing.getQuote", "Get Quote")}
          </button>
        </div>
        {quote && (
          <p className="settings-msg settings-msg--ok" data-testid="credit-quote-result" role="status">
            {localize(
              "billing.pricing.quoteResult",
              "Estimated {0} credits ({1} tokens){2}, valid until {3}",
              quote.estimatedPoints,
              quote.totalTokens,
              quote.estimatedProviderCost === undefined ? "" : `, estimated provider cost ~${quote.estimatedProviderCost} ${quote.costCurrency ?? "USD"}`,
              new Date(quote.quoteValidUntil).toLocaleString(),
            )}
          </p>
        )}
      </div>

      {message && (
        <p
          className={`settings-msg ${message.kind === "ok" ? "settings-msg--ok" : message.kind === "warn" ? "settings-msg--warn" : "settings-msg--err"}`}
          data-testid="credit-pricing-message"
          role={message.kind === "err" ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </SectionShell>
  );
}

export default CreditPricingPanel;
