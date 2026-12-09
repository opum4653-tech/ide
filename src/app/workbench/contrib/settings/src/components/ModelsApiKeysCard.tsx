/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  providersSaveProvider,
  type ModelEntry,
  type ModelProviderEntry,
} from "@app/ui-contract/pi-client";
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
  const azure = byId.get("azure-openai-responses");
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
        overrideBaseUrl: Boolean(v.trim()),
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
        overrideBaseUrl: Boolean(v.trim()),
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
        overrideBaseUrl: Boolean(v.trim()),
        baseUrl: v.trim(),
      }),
  });

  const azureBaseUrlAuto = useAutoSaveSetting({
    value: azure?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "azure-openai-responses",
        providerKind: "azure-openai-responses",
        overrideBaseUrl: Boolean(v.trim()),
        baseUrl: v.trim(),
      }),
  });
  const azureDeploymentAuto = useAutoSaveSetting({
    value: azure?.deploymentName || "",
    onSave: (v) =>
      saveProviderField({
        id: "azure-openai-responses",
        providerKind: "azure-openai-responses",
        deploymentName: v.trim(),
      }),
  });
  const azureKeyAuto = useAutoSaveSetting({
    value: azure?.apiKey || "",
    onSave: (v) => {
      const trimmed = v.trim();
      return saveProviderField({
        id: "azure-openai-responses",
        providerKind: "azure-openai-responses",
        apiKey: trimmed,
        ...(trimmed.length === 0 ? { enabled: false } : {}),
      });
    },
  });

  const awsBaseUrlAuto = useAutoSaveSetting({
    value: bedrock?.baseUrl || "",
    onSave: (v) =>
      saveProviderField({
        id: "amazon-bedrock",
        providerKind: "amazon-bedrock",
        overrideBaseUrl: Boolean(v.trim()),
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
    <div style={{ marginTop: 8 }}>
      <button
        type="button"
        className="settings-accordion-btn"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span>API Keys</span>
      </button>

      {expanded && (
        <div style={{ marginTop: 6 }}>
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
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(openai?.enabled)}
                  aria-label="Use OpenAI API Key"
                  className={"settings-switch" + (openai?.enabled ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({ id: "openai", providerKind: "openai", enabled: !openai?.enabled })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>

            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Override OpenAI Base URL</div>
                <div className="settings-group__desc">Change the base URL for OpenAI API requests.</div>
              </div>
              <div className="settings-group__control">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(openai?.overrideBaseUrl)}
                  aria-label="Override OpenAI Base URL"
                  className={"settings-switch" + (openai?.overrideBaseUrl ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({
                      id: "openai",
                      providerKind: "openai",
                      overrideBaseUrl: !openai?.overrideBaseUrl,
                      baseUrl: !openai?.overrideBaseUrl ? openaiBaseUrlAuto.value.trim() : "",
                    })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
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
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(anthropic?.enabled)}
                  aria-label="Use Anthropic API Key"
                  className={"settings-switch" + (anthropic?.enabled ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({ id: "anthropic", providerKind: "anthropic", enabled: !anthropic?.enabled })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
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
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(google?.enabled)}
                  aria-label="Use Google API Key"
                  className={"settings-switch" + (google?.enabled ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({ id: "google", providerKind: "google", enabled: !google?.enabled })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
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

          {/* Azure OpenAI */}
          <h3 className="settings-group-heading">Azure OpenAI</h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">Use Azure OpenAI</div>
                <div className="settings-group__desc">Configure Azure OpenAI to use OpenAI models through your Azure account.</div>
              </div>
              <div className="settings-group__control">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(azure?.enabled)}
                  aria-label="Use Azure OpenAI"
                  className={"settings-switch" + (azure?.enabled ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({
                      id: "azure-openai-responses",
                      providerKind: "azure-openai-responses",
                      enabled: !azure?.enabled,
                    })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
              </div>
            </div>
            {Boolean(azure?.enabled) && (
              <>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Base URL</div></div>
                  <div className="settings-group__control">
                    <input
                      type="url"
                      className="settings-input"
                      aria-label="Azure Base URL"
                      value={azureBaseUrlAuto.value}
                      onChange={(e) => azureBaseUrlAuto.onChange(e.target.value)}
                      onBlur={azureBaseUrlAuto.onBlur}
                      onKeyDown={azureBaseUrlAuto.onKeyDown}
                      placeholder="https://my-resource.openai.azure.com/openai/v1"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">Deployment Name</div></div>
                  <div className="settings-group__control">
                    <input
                      type="text"
                      className="settings-input"
                      aria-label="Azure Deployment Name"
                      value={azureDeploymentAuto.value}
                      onChange={(e) => azureDeploymentAuto.onChange(e.target.value)}
                      onBlur={azureDeploymentAuto.onBlur}
                      onKeyDown={azureDeploymentAuto.onKeyDown}
                      placeholder="e.g. gpt-4o-deployment"
                    />
                  </div>
                </div>
                <div className="settings-group__row">
                  <div className="settings-group__info"><div className="settings-group__title">API Key</div></div>
                  <div className="settings-group__control">
                    <input
                      type="password"
                      name="azure-api-key"
                      autoComplete="new-password"
                      className="settings-input"
                      aria-label="Azure API Key"
                      value={azureKeyAuto.value}
                      onChange={(e) => azureKeyAuto.onChange(e.target.value)}
                      onBlur={azureKeyAuto.onBlur}
                      onKeyDown={azureKeyAuto.onKeyDown}
                      placeholder="Enter Azure API Key"
                    />
                  </div>
                </div>
                <ProviderModelFields
                  providerId="azure-openai-responses"
                  providerModels={modelsByProvider.get("azure-openai-responses")}
                  modelPlaceholder="e.g. gpt-4o"
                  namePlaceholder="e.g. GPT-4o"
                  onRefresh={onRefresh}
                  onNotify={onNotify}
                />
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
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(bedrock?.enabled)}
                  aria-label="Use AWS Bedrock"
                  className={"settings-switch" + (bedrock?.enabled ? " settings-switch--on" : "")}
                  onClick={() =>
                    void saveProviderField({
                      id: "amazon-bedrock",
                      providerKind: "amazon-bedrock",
                      enabled: !bedrock?.enabled,
                    })
                  }
                >
                  <span className="settings-switch__thumb" />
                </button>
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
        </div>
      )}
    </div>
  );
}
