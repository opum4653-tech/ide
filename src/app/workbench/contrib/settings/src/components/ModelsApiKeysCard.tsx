/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Select,
  Switch,
} from "@app/primitives";
import {
  providersBenchmark,
  providersSaveProvider,
  type ModelEntry,
  type ModelProviderEntry,
} from "@app/contract/ninsorAgentClient";
import { useAutoSaveSetting } from "../controller/useAutoSaveSetting";
import { ProviderModelFields } from "./ProviderModelFields";

interface ModelsApiKeysCardProps {
  providers: ModelProviderEntry[];
  models: ModelEntry[];
  onRefresh: () => void | Promise<void>;
  onNotify?: (kind: "ok" | "err", text: string) => void;
}

function KeyStatusSubtitle({ provider }: { provider?: ModelProviderEntry }) {
  if (provider?.enabled) return "Enabled";
  return "Disabled";
}

export function ModelsApiKeysCard({
  providers,
  models,
  onRefresh,
  onNotify,
}: ModelsApiKeysCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [testingCustomEndpoint, setTestingCustomEndpoint] = useState(false);
  const [customTestResult, setCustomTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  const byId = new Map(providers.map((p) => [p.id, p]));
  const modelsByProvider = new Map<string, ModelEntry[]>();
  for (const m of models) {
    const list = modelsByProvider.get(m.providerId) ?? [];
    list.push(m);
    modelsByProvider.set(m.providerId, list);
  }

  const openai = byId.get("openai");
  const anthropic = byId.get("anthropic");
  const google = byId.get("google");
  const custom = byId.get("custom");
  const bedrock = byId.get("amazon-bedrock");

  const saveProviderField = async (entry: ModelProviderEntry) => {
    try {
      await providersSaveProvider(entry);
      await onRefresh();
    } catch (err) {
      onNotify?.("err", err instanceof Error ? err.message : String(err));
    }
  };

  const openaiKeyAuto = useAutoSaveSetting({
    value: openai?.apiKey || "",
    onSave: (v) => {
      const trimmed = v.trim();
      return saveProviderField({
        id: "openai",
        providerKind: "openai",
        apiKey: trimmed,
        ...(trimmed.length === 0 ? { enabled: false } : {}),
      });
    },
  });
  const openaiBaseUrlAuto = useAutoSaveSetting({
    value: openai?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "openai",
        providerKind: "openai",
        baseUrl: v.trim(),
      }),
  });

  const anthropicKeyAuto = useAutoSaveSetting({
    value: anthropic?.apiKey || "",
    onSave: (v) => {
      const trimmed = v.trim();
      return saveProviderField({
        id: "anthropic",
        providerKind: "anthropic",
        apiKey: trimmed,
        ...(trimmed.length === 0 ? { enabled: false } : {}),
      });
    },
  });
  const anthropicBaseUrlAuto = useAutoSaveSetting({
    value: anthropic?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "anthropic",
        providerKind: "anthropic",
        baseUrl: v.trim(),
      }),
  });

  const googleKeyAuto = useAutoSaveSetting({
    value: google?.apiKey || "",
    onSave: (v) => {
      const trimmed = v.trim();
      return saveProviderField({
        id: "google",
        providerKind: "google",
        apiKey: trimmed,
        ...(trimmed.length === 0 ? { enabled: false } : {}),
      });
    },
  });
  const googleBaseUrlAuto = useAutoSaveSetting({
    value: google?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "google",
        providerKind: "google",
        baseUrl: v.trim(),
      }),
  });

  const customLabelAuto = useAutoSaveSetting({
    value: custom?.label || "",
    onSave: (v) =>
      saveProviderField({
        id: "custom",
        providerKind: custom?.apiBackend === "messages" ? "custom_anthropic" : "custom",
        label: v.trim(),
      }),
  });
  const customBaseUrlAuto = useAutoSaveSetting({
    value: custom?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "custom",
        providerKind: custom?.apiBackend === "messages" ? "custom_anthropic" : "custom",
        baseUrl: v.trim(),
      }),
  });
  const customKeyAuto = useAutoSaveSetting({
    value: custom?.apiKey || "",
    onSave: (v) =>
      saveProviderField({
        id: "custom",
        providerKind: custom?.apiBackend === "messages" ? "custom_anthropic" : "custom",
        apiKey: v.trim(),
      }),
  });

  const awsBaseUrlAuto = useAutoSaveSetting({
    value: bedrock?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "amazon-bedrock",
        providerKind: "amazon-bedrock",
        baseUrl: v.trim(),
      }),
  });
  const awsAccessKeyAuto = useAutoSaveSetting({
    value: bedrock?.accessKeyId || "",
    onSave: (v) =>
      saveProviderField({
        id: "amazon-bedrock",
        providerKind: "amazon-bedrock",
        accessKeyId: v.trim(),
      }),
  });
  const awsSecretKeyAuto = useAutoSaveSetting({
    value: bedrock?.secretAccessKey || "",
    onSave: (v) =>
      saveProviderField({
        id: "amazon-bedrock",
        providerKind: "amazon-bedrock",
        secretAccessKey: v.trim(),
      }),
  });
  const awsRegionAuto = useAutoSaveSetting({
    value: bedrock?.region || "",
    onSave: (v) =>
      saveProviderField({
        id: "amazon-bedrock",
        providerKind: "amazon-bedrock",
        region: v.trim(),
      }),
  });

  return (
    <Accordion
      type="single"
      collapsible
      value={expanded ? "api-keys" : ""}
      onValueChange={(v) => setExpanded(v === "api-keys")}
      className="settings-api-keys-accordion"
    >
      <AccordionItem value="api-keys">
        <AccordionTrigger className="settings-accordion-btn">
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>API Keys</span>
        </AccordionTrigger>

        <AccordionContent className="settings-api-keys-content">
          {/* OpenAI */}
          <h3 className="settings-group-heading">OpenAI API Key</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">API Key</div>
                <div className="settings-group__desc">You can put in your OpenAI key to use OpenAI models at cost.</div>
              </div>
              <div className="settings-group__control">
                <input
                  type="password"
                  name="openai-api-key"
                  autoComplete="new-password"
                  className="settings-input"
                  aria-label="OpenAI API Key"
                  placeholder="sk-..."
                  value={openaiKeyAuto.value}
                  onChange={(e) => openaiKeyAuto.onChange(e.target.value)}
                  onBlur={openaiKeyAuto.onBlur}
                  onKeyDown={openaiKeyAuto.onKeyDown}
                />
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Use OpenAI API Key</div>
                <div className="settings-group__desc">
                  <KeyStatusSubtitle provider={openai} />
                </div>
              </div>
              <div className="settings-group__control">
                <Switch
                  checked={Boolean(openai?.enabled)}
                  aria-label="Use OpenAI API Key"
                  onCheckedChange={(checked) =>
                    void saveProviderField({ id: "openai", providerKind: "openai", enabled: checked })
                  }
                />
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Override OpenAI Base URL</div>
                <div className="settings-group__desc">Change the base URL for OpenAI API requests.</div>
              </div>
              <div className="settings-group__control">
                <Switch
                  checked={Boolean(openai?.overrideBaseUrl)}
                  aria-label="Override OpenAI Base URL"
                  onCheckedChange={(checked) =>
                    void saveProviderField({
                      id: "openai",
                      providerKind: "openai",
                      overrideBaseUrl: checked,
                      baseUrl: checked ? openaiBaseUrlAuto.value.trim() : "",
                    })
                  }
                />
              </div>
            </div>

            {Boolean(openai?.overrideBaseUrl) && (
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">Base URL</div>
                </div>
                <div className="settings-group__control">
                  <input
                    type="url"
                    className="settings-input"
                    aria-label="OpenAI Base URL"
                    value={openaiBaseUrlAuto.value}
                    onChange={(e) => openaiBaseUrlAuto.onChange(e.target.value)}
                    onBlur={openaiBaseUrlAuto.onBlur}
                    onKeyDown={openaiBaseUrlAuto.onKeyDown}
                    placeholder="https://api.openai.com/v1"
                  />
                </div>
              </div>
            )}

            <ProviderModelFields
              providerId="openai"
              providerModels={modelsByProvider.get("openai")}
              modelPlaceholder="e.g. gpt-4o"
              namePlaceholder="e.g. GPT-4o"
              onRefresh={onRefresh}
              onNotify={onNotify}
            />
          </div>

          {/* Anthropic */}
          <h3 className="settings-group-heading">Anthropic API Key</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">API Key</div>
                <div className="settings-group__desc">
                  You can put in your Anthropic key to use Claude at cost. When enabled, this key will be used for all models beginning with &quot;claude-&quot;.
                </div>
              </div>
              <div className="settings-group__control settings-group__control--inline">
                <input
                  type="password"
                  name="anthropic-api-key"
                  autoComplete="new-password"
                  className="settings-input"
                  aria-label="Anthropic API Key"
                  placeholder="sk-ant-..."
                  value={anthropicKeyAuto.value}
                  onChange={(e) => anthropicKeyAuto.onChange(e.target.value)}
                  onBlur={anthropicKeyAuto.onBlur}
                  onKeyDown={anthropicKeyAuto.onKeyDown}
                />
                <Switch
                  checked={Boolean(anthropic?.enabled)}
                  aria-label="Use Anthropic API Key"
                  onCheckedChange={(checked) =>
                    void saveProviderField({ id: "anthropic", providerKind: "anthropic", enabled: checked })
                  }
                />
              </div>
            </div>
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Base URL</div>
              </div>
              <div className="settings-group__control">
                <input
                  type="url"
                  className="settings-input"
                  aria-label="Anthropic Base URL"
                  value={anthropicBaseUrlAuto.value}
                  onChange={(e) => anthropicBaseUrlAuto.onChange(e.target.value)}
                  onBlur={anthropicBaseUrlAuto.onBlur}
                  onKeyDown={anthropicBaseUrlAuto.onKeyDown}
                  placeholder="https://api.anthropic.com/v1"
                />
              </div>
            </div>
            <ProviderModelFields
              providerId="anthropic"
              providerModels={modelsByProvider.get("anthropic")}
              modelPlaceholder="e.g. claude-sonnet-4-5"
              namePlaceholder="e.g. Claude Sonnet 4.5"
              onRefresh={onRefresh}
              onNotify={onNotify}
            />
          </div>

          {/* Google Gemini */}
          <h3 className="settings-group-heading">Google API Key</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">API Key</div>
                <div className="settings-group__desc">You can put in your Google AI Studio key to use Google models at-cost.</div>
              </div>
              <div className="settings-group__control settings-group__control--inline">
                <input
                  type="password"
                  name="google-api-key"
                  autoComplete="new-password"
                  className="settings-input"
                  aria-label="Google API Key"
                  placeholder="AIza..."
                  value={googleKeyAuto.value}
                  onChange={(e) => googleKeyAuto.onChange(e.target.value)}
                  onBlur={googleKeyAuto.onBlur}
                  onKeyDown={googleKeyAuto.onKeyDown}
                />
                <Switch
                  checked={Boolean(google?.enabled)}
                  aria-label="Use Google API Key"
                  onCheckedChange={(checked) =>
                    void saveProviderField({ id: "google", providerKind: "google", enabled: checked })
                  }
                />
              </div>
            </div>
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Base URL</div>
              </div>
              <div className="settings-group__control">
                <input
                  type="url"
                  className="settings-input"
                  aria-label="Google Base URL"
                  value={googleBaseUrlAuto.value}
                  onChange={(e) => googleBaseUrlAuto.onChange(e.target.value)}
                  onBlur={googleBaseUrlAuto.onBlur}
                  onKeyDown={googleBaseUrlAuto.onKeyDown}
                  placeholder="https://generativelanguage.googleapis.com"
                />
              </div>
            </div>
            <ProviderModelFields
              providerId="google"
              providerModels={modelsByProvider.get("google")}
              modelPlaceholder="e.g. gemini-2.5-pro"
              namePlaceholder="e.g. Gemini 2.5 Pro"
              onRefresh={onRefresh}
              onNotify={onNotify}
            />
          </div>

          {/* Custom Provider (Universal) */}
          <h3 className="settings-group-heading">Custom Provider</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Use Custom Provider</div>
                <div className="settings-group__desc">
                  Connect any custom or OpenAI-compatible provider. Full endpoint URLs (e.g. /v1 or /v1/chat/completions) are preserved as entered.
                </div>
              </div>
              <div className="settings-group__control">
                <Switch
                  checked={Boolean(custom?.enabled)}
                  aria-label="Use Custom Provider"
                  onCheckedChange={(checked) =>
                    void saveProviderField({
                      id: "custom",
                      providerKind: custom?.apiBackend === "messages" ? "custom_anthropic" : "custom",
                      ...(custom?.label ? { label: custom.label } : {}),
                      apiBackend: custom?.apiBackend || "chat_completions",
                      authScheme: custom?.authScheme || "bearer",
                      enabled: checked,
                    })
                  }
                />
              </div>
            </div>
            {Boolean(custom?.enabled) && (
              <>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Provider Name</div></div>
                  <div className="settings-group__control">
                    <input
                      type="text"
                      className="settings-input"
                      aria-label="Custom Provider Name"
                      value={customLabelAuto.value}
                      onChange={(e) => customLabelAuto.onChange(e.target.value)}
                      onBlur={customLabelAuto.onBlur}
                      onKeyDown={customLabelAuto.onKeyDown}
                      placeholder="e.g. My Custom Provider"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Base URL</div></div>
                  <div className="settings-group__control">
                    <input
                      type="text"
                      inputMode="url"
                      spellCheck={false}
                      className="settings-input"
                      aria-label="Custom Base URL"
                      value={customBaseUrlAuto.value}
                      onChange={(e) => customBaseUrlAuto.onChange(e.target.value)}
                      onBlur={customBaseUrlAuto.onBlur}
                      onKeyDown={customBaseUrlAuto.onKeyDown}
                      placeholder="https://example.com/v1 or /v1/chat/completions"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">API Format</div></div>
                  <div className="settings-group__control">
                    <Select
                      aria-label="Custom API Format"
                      value={custom?.apiBackend || "chat_completions"}
                      options={[
                        { value: "chat_completions", label: "OpenAI Chat Completions (/chat/completions)" },
                        { value: "responses", label: "OpenAI Responses (/responses)" },
                        { value: "messages", label: "Anthropic Messages (/messages)" },
                      ]}
                      onValueChange={(nextBackend) =>
                        void saveProviderField({
                          id: "custom",
                          providerKind: nextBackend === "messages" ? "custom_anthropic" : "custom",
                          apiBackend: nextBackend as ModelProviderEntry["apiBackend"],
                          authScheme:
                            custom?.authScheme ??
                            (nextBackend === "messages" ? "x_api_key" : "bearer"),
                        })
                      }
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">Auth Header</div>
                    <div className="settings-group__desc">
                      Header format sent with API key (some Anthropic-compatible relays require Authorization: Bearer).
                    </div>
                  </div>
                  <div className="settings-group__control">
                    <Select
                      aria-label="Custom Auth Header"
                      value={custom?.authScheme || (custom?.apiBackend === "messages" ? "x_api_key" : "bearer")}
                      options={[
                        { value: "bearer", label: "Authorization: Bearer" },
                        { value: "x_api_key", label: "x-api-key (Anthropic Default)" },
                      ]}
                      onValueChange={(nextScheme) =>
                        void saveProviderField({
                          id: "custom",
                          providerKind: custom?.apiBackend === "messages" ? "custom_anthropic" : "custom",
                          authScheme: nextScheme as ModelProviderEntry["authScheme"],
                        })
                      }
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">API Key</div></div>
                  <div className="settings-group__control">
                    <input
                      type="password"
                      name="custom-api-key"
                      autoComplete="new-password"
                      className="settings-input"
                      aria-label="Custom API Key"
                      value={customKeyAuto.value}
                      onChange={(e) => customKeyAuto.onChange(e.target.value)}
                      onBlur={customKeyAuto.onBlur}
                      onKeyDown={customKeyAuto.onKeyDown}
                      placeholder="Enter API Key (optional for local servers)"
                    />
                  </div>
                </div>
                <ProviderModelFields
                  providerId="custom"
                  providerModels={modelsByProvider.get("custom")}
                  modelPlaceholder="e.g. gpt-4o or deepseek-chat"
                  namePlaceholder="e.g. My Custom Model"
                  onRefresh={onRefresh}
                  onNotify={onNotify}
                />
                <div className="settings-group__row">
                  <div className="settings-group__info">
                    <div className="settings-group__title">Verify Endpoint</div>
                    <div
                      className={
                        "settings-group__desc" +
                        (customTestResult
                          ? customTestResult.ok
                            ? " settings-msg--ok"
                            : " settings-msg--err"
                          : "")
                      }
                      data-testid="custom-endpoint-status"
                    >
                      {customTestResult
                        ? customTestResult.message
                        : "Send a minimal probe to verify URL, API format, and authentication."}
                    </div>
                  </div>
                  <div className="settings-group__control">
                    <button
                      type="button"
                      className="settings-btn"
                      data-testid="custom-test-endpoint"
                      disabled={testingCustomEndpoint}
                      onClick={() => {
                        const targetModel = modelsByProvider.get("custom")?.[0]?.modelId;
                        setTestingCustomEndpoint(true);
                        void Promise.all([
                          customLabelAuto.flush(),
                          customBaseUrlAuto.flush(),
                          customKeyAuto.flush(),
                        ])
                          .then(() => providersBenchmark("custom", targetModel))
                          .then((res) => {
                            if (res.ok) {
                              const msg = `Connected (${res.ttftMs}ms)`;
                              setCustomTestResult({ ok: true, message: msg });
                              onNotify?.("ok", `Custom endpoint ready: ${msg}`);
                            } else {
                              const msg = res.error || `HTTP ${res.httpStatus ?? "error"}`;
                              setCustomTestResult({ ok: false, message: msg });
                              onNotify?.("err", msg);
                            }
                          })
                          .catch((err) => {
                            const msg = err instanceof Error ? err.message : String(err);
                            setCustomTestResult({ ok: false, message: msg });
                            onNotify?.("err", msg);
                          })
                          .finally(() => setTestingCustomEndpoint(false));
                      }}
                    >
                      {testingCustomEndpoint ? "Testing..." : "Test Endpoint"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* AWS Bedrock */}
          <h3 className="settings-group-heading">AWS Bedrock</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Use AWS Bedrock</div>
                <div className="settings-group__desc">
                  Configure AWS Bedrock to use Anthropic Claude models through your AWS account or IAM roles without access keys.
                </div>
              </div>
              <div className="settings-group__control">
                <Switch
                  checked={Boolean(bedrock?.enabled)}
                  aria-label="Use AWS Bedrock"
                  onCheckedChange={(checked) =>
                    void saveProviderField({
                      id: "amazon-bedrock",
                      providerKind: "amazon-bedrock",
                      enabled: checked,
                    })
                  }
                />
              </div>
            </div>
            {Boolean(bedrock?.enabled) && (
              <>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Base URL</div></div>
                  <div className="settings-group__control">
                    <input
                      type="url"
                      className="settings-input"
                      aria-label="AWS Bedrock Base URL"
                      value={awsBaseUrlAuto.value}
                      onChange={(e) => awsBaseUrlAuto.onChange(e.target.value)}
                      onBlur={awsBaseUrlAuto.onBlur}
                      onKeyDown={awsBaseUrlAuto.onKeyDown}
                      placeholder="https://bedrock-runtime.us-east-1.amazonaws.com"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Access Key ID</div></div>
                  <div className="settings-group__control">
                    <input
                      type="text"
                      className="settings-input"
                      aria-label="AWS Access Key ID"
                      value={awsAccessKeyAuto.value}
                      onChange={(e) => awsAccessKeyAuto.onChange(e.target.value)}
                      onBlur={awsAccessKeyAuto.onBlur}
                      onKeyDown={awsAccessKeyAuto.onKeyDown}
                      placeholder="AWS Access Key ID"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Secret Access Key</div></div>
                  <div className="settings-group__control">
                    <input
                      type="password"
                      name="aws-secret-access-key"
                      autoComplete="new-password"
                      className="settings-input"
                      aria-label="AWS Secret Access Key"
                      value={awsSecretKeyAuto.value}
                      onChange={(e) => awsSecretKeyAuto.onChange(e.target.value)}
                      onBlur={awsSecretKeyAuto.onBlur}
                      onKeyDown={awsSecretKeyAuto.onKeyDown}
                      placeholder="AWS Secret Access Key"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Region</div></div>
                  <div className="settings-group__control">
                    <input
                      type="text"
                      className="settings-input"
                      aria-label="AWS Region"
                      value={awsRegionAuto.value}
                      onChange={(e) => awsRegionAuto.onChange(e.target.value)}
                      onBlur={awsRegionAuto.onBlur}
                      onKeyDown={awsRegionAuto.onKeyDown}
                      placeholder="e.g. us-east-1"
                    />
                  </div>
                </div>
                <ProviderModelFields
                  providerId="amazon-bedrock"
                  providerModels={modelsByProvider.get("amazon-bedrock")}
                  modelPlaceholder="e.g. us.anthropic.claude-sonnet-4-20250514-v1:0"
                  namePlaceholder="e.g. Claude Sonnet 4"
                  onRefresh={onRefresh}
                  onNotify={onNotify}
                />
              </>
            )}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
