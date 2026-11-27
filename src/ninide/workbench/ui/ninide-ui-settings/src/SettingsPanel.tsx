import { useEffect, useId, useMemo, useState, type ComponentType } from "react";
import { Skeleton } from "@ninide/ui-primitives";
import {
  User,
  Mail,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Keyboard,
  Cpu,
  Bot,
  Palette,
  Database,
  Shield,
  HelpCircle,
  ShieldCheck,
  Plus,
  X,
  Eye,
  EyeOff,
  ChevronDown,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
  Wallet,
  Link2,
  Webhook,
  Coins,
  Puzzle,
  Users,
  Folder,
  Monitor,
  KeyRound,
  Activity,
  type LucideIcon,
} from "lucide-react";
import {
  providersList,
  providersSaveProvider,
  providersSaveModel,
  providersDeleteProvider,
  providersDeleteModel,
  providersFetchModels,
  internalReload,
  type ApiBackend,
  type AuthScheme,
  type ModelProviderEntry,
  type ModelEntry,
  type ProviderListModel,
  type ProviderKind,
  type FetchedModel,
} from "@/lib/agent/pi-client";
import { confirm } from "@/lib/platform/electron-api";
import { useAgentPaths } from "@ninide/ui-shared/use-agent-paths";
import {
  AccountLinkingPanel,
  AccountSettingsPanel,
  AgentSettingsPanel,
  AssistantSettingsPanel,
  BillingPanel,
  CreditPricingPanel,
  CreditReconciliationPanel,
  CreditWalletPanel,
  DataSettingsPanel,
  GeneralSettingsPanel,
  HelpSettingsPanel,
  MicrokernelSettingsPanel,
  PersonalizeSettingsPanel,
  PrivacySettingsPanel,
  ResourceCatalogPanel,
  SecuritySettingsPanel,
  SessionManagementPanel,
  ShortcutsSettingsPanel,
  TenantMembersPanel,
  TenantPolicyPanel,
  TokenIntrospectionPanel,
  GatewayHealthPanel,
  WebhookSubscriptionPanel,
} from "./SettingsSections";
import { AuditSettingsPanel } from "./AuditSettingsPanel.js";
import { useRendererContributions, useRendererSlot } from "@/lib/runtime/renderer-plugin-runtime";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { NinIDEPluginPanel, PluginsPanel } from "@ninide/ui-mcp";
import { RendererContributionCard, RendererSlotView } from "@ninide/ui-workbench";

 











type SectionId =
  | "account"
  | "members"
  | "linking"
  | "webhooks"
  | "billing"
  | "pricing"
  | "reconciliation"
  | "wallet"
  | "policy"
  | "resources"
  | "sessions"
  | "introspect"
  | "health"
  | "agent-mail"
  | "notifications"
  | "general"
  | "agent-settings"
  | "shortcuts"
  | "model"
  | "assistant"
  | "personalize"
  | "data"
  | "security"
  | "help"
  | "audit"
   
  | "microkernel"
   
  | "plugins"
  | "ninide-plugin"
  | "privacy";

interface NavItem {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  description?: string;
}

 













interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon;
   
  collapsedByDefault?: boolean;
  items: NavItem[];
   

  subgroups?: { id: string; label: string; items: NavItem[] }[];
   



  flat?: boolean;
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: "general",
    label: "General",
    icon: SettingsIcon,
    items: [
      { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
      { id: "personalize", label: "Personalization", icon: Palette },
      { id: "assistant", label: "Assistant", icon: Bot },
    ],
  },
  {
    id: "agent",
    label: "AI Agents",
    icon: SlidersHorizontal,
    items: [
      { id: "agent-settings", label: "Agent Settings", icon: SlidersHorizontal },
      { id: "model", label: "Models", icon: Cpu },
    ],
  },
  {
    id: "data-security",
    label: "Data & Security",
    icon: Shield,
    items: [
      { id: "data", label: "Data Management", icon: Database },
      { id: "audit", label: "Audit Log", icon: Database },
      { id: "security", label: "Security Center", icon: Shield },
    ],
  },
  {
    id: "about",
    label: "About",
    icon: HelpCircle,
    flat: true,
    items: [
      { id: "help", label: "About NinIDE", icon: HelpCircle },
      { id: "microkernel", label: "System Info", icon: Activity },
    ],
  },
  {
    id: "admin",
    label: "Management Console",
    icon: User,
    collapsedByDefault: true,
    items: [
      { id: "account", label: "Account Management", icon: User },
      { id: "members", label: "Tenant Members", icon: Users },
      { id: "linking", label: "Linked Accounts", icon: Link2 },
      { id: "webhooks", label: "Webhook Subscriptions", icon: Webhook },
      { id: "resources", label: "Resource Catalog", icon: Folder },
      { id: "plugins", label: "Pi Plugins", icon: Puzzle },
      { id: "ninide-plugin", label: "NinIDE Plugins", icon: Bot },
      { id: "policy", label: "Tenant Policies", icon: Shield },
      { id: "sessions", label: "Session Management", icon: Monitor },
      { id: "introspect", label: "Token Introspection", icon: KeyRound },
      { id: "health", label: "Gateway Health", icon: Activity },
      { id: "agent-mail", label: "Agent Email", icon: Mail },
      { id: "notifications", label: "Notification Center", icon: Mail },
      { id: "general", label: "System Settings", icon: SettingsIcon },
    ],
    subgroups: [
      {
        id: "finance",
        label: "Enterprise Finance",
        items: [
          { id: "billing", label: "Enterprise Billing", icon: Wallet },
          { id: "pricing", label: "Credit Pricing", icon: Coins },
          { id: "reconciliation", label: "Cost Reconciliation", icon: Coins },
          { id: "wallet", label: "Deduction Accounts", icon: Wallet },
        ],
      },
    ],
  },
];

 
 
interface Preset {
  label: string;
  baseUrl?: string;
  apiBackend?: ApiBackend;
  authScheme?: AuthScheme;
  models: string[];
  placeholderKey: string;
  helpUrl: string;
}

const PRESETS: Record<ProviderKind, Preset> = {
  anthropic: {
    label: "Anthropic Claude",
    baseUrl: "https://api.anthropic.com/v1",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"],
    placeholderKey: "sk-ant-...",
    helpUrl: "console.anthropic.com",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["gpt-4o", "gpt-4o-mini", "o3-mini"],
    placeholderKey: "sk-...",
    helpUrl: "platform.openai.com",
  },
  pi: {
    label: "Pi (OpenAI-compatible)",
    baseUrl: "",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["pi-4", "pi-4-fast", "pi-3"],
    placeholderKey: "provider-api-key",
    helpUrl: "Pi provider documentation",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["deepseek-chat", "deepseek-reasoner"],
    placeholderKey: "sk-...",
    helpUrl: "platform.deepseek.com",
  },
  qwen: {
    label: "Qwen (DashScope)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["qwen-max", "qwen-plus", "qwen-turbo"],
    placeholderKey: "sk-...",
    helpUrl: "dashscope.console.aliyun.com",
  },
  minimax: {
    label: "MiniMax (Anthropic-compatible)",
    baseUrl: "https://api.minimaxi.com/anthropic",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["MiniMax-M3"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  minimax_openai: {
    label: "MiniMax (OpenAI Chat-Completions)",
    baseUrl: "https://api.minimaxi.com/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["MiniMax-M3"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  orcarouter: {
    label: "Orcarouter.ai (OpenAI Gateway)",
    baseUrl: "https://api.orcarouter.ai/v1",
    apiBackend: "chat_completions",
    authScheme: "bearer",
    models: ["orcarouter/auto", "orcarouter/cheapest", "orcarouter/balanced", "orcarouter/quality"],
    placeholderKey: "sk-orca-...",
    helpUrl: "orcarouter.ai",
  },
  new_api: {
    label: "New API (OpenAI Gateway)",
    models: [],
    placeholderKey: "sk-... (New API Token)",
    helpUrl: "docs.newapi.pro",
  },
  minimax_cn: {
    label: "(legacy) MiniMax CN",
    baseUrl: "https://api.minimaxi.com/anthropic",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: ["MiniMax-M3", "MiniMax-M2.7"],
    placeholderKey: "sk-...",
    helpUrl: "platform.minimaxi.com",
  },
  custom: {
    label: "Custom (OpenAI-compatible)",
    models: [],
    placeholderKey: "your-api-key",
    helpUrl: "(Documentation URL)",
  },
  custom_anthropic: {
    label: "Custom (Anthropic-compatible)",
    apiBackend: "messages",
    authScheme: "x_api_key",
    models: [],
    placeholderKey: "sk-ant-...",
    helpUrl: "(Documentation URL)",
  },
};

export function SettingsPanel({
  open,
  onClose,
  embedded = false,
  onModelsChanged,
  initialSection = "model",
  onOpenEmailPlan,
  onOpenDataDirPicker,
  onReplayTour,
}: {
  open: boolean;
  onClose: () => void;
   
  embedded?: boolean;
   

  onModelsChanged?: () => void | Promise<void>;
  initialSection?: SectionId;
  onOpenEmailPlan?: (planId: string) => void;
   
  onOpenDataDirPicker?: () => void;
   


  onReplayTour?: () => void;
}) {
  const [active, setActive] = useState<SectionId>("model");
 
 
 
const _billingImpl = useSlotComponents("placeholder.billing")[0] as ComponentType<unknown> | undefined;
const _pricingImpl = useSlotComponents("placeholder.credit-pricing")[0] as ComponentType<unknown> | undefined;
const _reconciliationImpl = useSlotComponents("placeholder.credit-reconciliation")[0] as ComponentType<unknown> | undefined;
const _walletImpl = useSlotComponents("placeholder.credit-wallet")[0] as ComponentType<unknown> | undefined;
const _resourcesImpl = useSlotComponents("placeholder.resource-catalog")[0] as ComponentType<unknown> | undefined;
const _pluginsImpl = useSlotComponents("placeholder.plugins")[0] as ComponentType<unknown> | undefined;
const _ninidePluginImpl = useSlotComponents("placeholder.ninide-plugin")[0] as ComponentType<unknown> | undefined;
const BillingPanelImpl = (_billingImpl ?? BillingPanel) as ComponentType<unknown>;
const CreditPricingPanelImpl = (_pricingImpl ?? CreditPricingPanel) as ComponentType<unknown>;
const CreditReconciliationPanelImpl = (_reconciliationImpl ?? CreditReconciliationPanel) as ComponentType<unknown>;
const CreditWalletPanelImpl = (_walletImpl ?? CreditWalletPanel) as ComponentType<unknown>;
const ResourceCatalogPanelImpl = (_resourcesImpl ?? ResourceCatalogPanel) as ComponentType<unknown>;
const PluginsPanelImpl = (_pluginsImpl ?? PluginsPanel) as ComponentType<unknown>;
const NinIDEPluginPanelImpl = (_ninidePluginImpl ?? NinIDEPluginPanel) as ComponentType<unknown>;
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const g of NAV_GROUPS) if (g.collapsedByDefault) init[g.id] = true;
    return init;
  });
  const toggleGroup = (groupId: string) =>
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  const pluginSettingsContributions = useRendererContributions("settings");
  const pluginSettingsSections = useRendererSlot("settings.section");
  const pluginSettingsGeneralItems = useRendererSlot("settings.general.item");

   
   
   
  useEffect(() => {
    if (!open) return;
    setActive(initialSection);
    const group = NAV_GROUPS.find(
      (g) =>
        g.items.some((it) => it.id === initialSection) ||
        g.subgroups?.some((sub) => sub.items.some((it) => it.id === initialSection)),
    );
    if (group && collapsedGroups[group.id]) {
      setCollapsedGroups((prev) => ({ ...prev, [group.id]: false }));
    }
  }, [initialSection, open, collapsedGroups]);

   
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  { 
}
  return (
    <div
      className={"settings-modal-overlay" + (embedded ? " settings-modal-overlay--page" : "")}
      role={embedded ? "region" : "presentation"}
      aria-label={embedded ? "Settings" : undefined}
      onClick={(e) => {
         
        if (!embedded && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={"settings-modal" + (embedded ? " settings-modal--page" : "")}
        role={embedded ? "region" : "dialog"}
        aria-modal={embedded ? undefined : "true"}
        aria-label="Settings"
      >
        <nav className="settings-modal__nav">
          <ul className="settings-navigation">
            {NAV_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const collapsed = !!collapsedGroups[group.id];
              if (group.flat && group.items.length === 1 && !group.subgroups) {
                  const only = group.items[0];
                  const OnlyIcon = only.icon;
                  return (
                    <li key={group.id} className="settings-navigation__group settings-navigation__group--flat">
                      <ul className="settings-navigation__sublist">
                        <li>
                          <button
                            className={
                              "settings-navigation__item" +
                              (active === only.id ? " settings-navigation__item--active" : "")
                            }
                            onClick={() => setActive(only.id)}
                          >
                            <span className="settings-navigation__icon">
                              <OnlyIcon size={16} strokeWidth={1.75} />
                            </span>
                            <span className="settings-navigation__label">{only.label}</span>
                          </button>
                        </li>
                      </ul>
                    </li>
                  );
                }
                return (
                <li
                  key={group.id}
                  className={
                    "settings-navigation__group" +
                    (collapsed ? " settings-navigation__group--collapsed" : "")
                  }
                >
                  <button
                    type="button"
                    className="settings-navigation__group-header"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!collapsed}
                  >
                    <span className="settings-navigation__group-icon">
                      <GroupIcon size={14} strokeWidth={1.75} />
                    </span>
                    <span className="settings-navigation__group-label">{group.label}</span>
                    <span className="settings-navigation__group-chevron" aria-hidden="true">
                      <ChevronDown size={12} strokeWidth={2} />
                    </span>
                  </button>
                  {!collapsed && (
                    <ul className="settings-navigation__sublist">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        return (
                          <li key={item.id}>
                            <button
                              className={
                                "settings-navigation__item" +
                                (active === item.id ? " settings-navigation__item--active" : "")
                              }
                              onClick={() => setActive(item.id)}
                            >
                              <span className="settings-navigation__icon">
                                <Icon size={16} strokeWidth={1.75} />
                              </span>
                              <span className="settings-navigation__label">{item.label}</span>
                            </button>
                          </li>
                        );
                      })}
                      {group.subgroups?.map((sub) => (
                        <li key={sub.id} className="settings-navigation__subgroup">
                          <div className="settings-navigation__subgroup-label">{sub.label}</div>
                          <ul className="settings-navigation__sublist">
                            {sub.items.map((item) => {
                              const Icon = item.icon;
                              return (
                                <li key={item.id}>
                                  <button
                                    className={
                                      "settings-navigation__item" +
                                      (active === item.id ? " settings-navigation__item--active" : "")
                                    }
                                    onClick={() => setActive(item.id)}
                                  >
                                    <span className="settings-navigation__icon">
                                      <Icon size={16} strokeWidth={1.75} />
                                    </span>
                                    <span className="settings-navigation__label">{item.label}</span>
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
                );
            })}
          </ul>
        </nav>

        <div className="settings-modal__content">
          {!embedded && (
            <button
              className="settings-modal__close"
              onClick={onClose}
              aria-label="Close Settings"
              title="Close (Esc)"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
          )}
          <div className="settings-modal__panel">
            {active === "model" ? (
              <ModelsSettingsPanel onModelsChanged={onModelsChanged} />
            ) : active === "personalize" ? (
              <PersonalizeSettingsPanel />
            ) : active === "shortcuts" ? (
              <ShortcutsSettingsPanel />
            ) : active === "privacy" ? (
              <PrivacySettingsPanel />
            ) : active === "help" ? (
              <HelpSettingsPanel onReplayTour={onReplayTour} />
            ) : active === "microkernel" ? (
              <MicrokernelSettingsPanel />
            ) : active === "security" ? (
              <SecuritySettingsPanel />
            ) : active === "data" ? (
              <DataSettingsPanel onOpenDataDirPicker={onOpenDataDirPicker} />
            ) : active === "audit" ? (
              <AuditSettingsPanel />
            ) : active === "general" ? (
              <GeneralSettingsPanel />
            ) : active === "account" ? (
              <AccountSettingsPanel />
            ) : active === "members" ? (
              <TenantMembersPanel />
            ) : active === "linking" ? (
              <AccountLinkingPanel />
            ) : active === "webhooks" ? (
              <WebhookSubscriptionPanel />
            ) : active === "billing" ? (
              <BillingPanelImpl />
            ) : active === "pricing" ? (
              <CreditPricingPanelImpl />
            ) : active === "reconciliation" ? (
              <CreditReconciliationPanelImpl />
            ) : active === "wallet" ? (
              <CreditWalletPanelImpl />
            ) : active === "resources" ? (
              <ResourceCatalogPanelImpl />
            ) : active === "plugins" ? (
              <PluginsPanelImpl />
            ) : active === "ninide-plugin" ? (
              <NinIDEPluginPanelImpl />
            ) : active === "policy" ? (
              <TenantPolicyPanel />
            ) : active === "sessions" ? (
              <SessionManagementPanel />
            ) : active === "introspect" ? (
              <TokenIntrospectionPanel />
            ) : active === "health" ? (
              <GatewayHealthPanel />
            ) : active === "agent-settings" ? (
              <AgentSettingsPanel />
            ) : active === "assistant" ? (
              <AssistantSettingsPanel />
            ) : null}
            {active === "general" && pluginSettingsGeneralItems.length > 0 && (
              <div className="settings-plugin-contributions">
                {pluginSettingsGeneralItems.map((entry) => (
                  <RendererSlotView key={String(entry.options.id ?? entry.options.name)} entry={entry} />
                ))}
              </div>
            )}
            {pluginSettingsSections.filter((entry) => entry.options.id !== "general" && entry.options.id !== "models").map((entry) => (
              <div key={String(entry.options.id ?? entry.options.name)} className="settings-plugin-contributions">
                <RendererSlotView entry={entry} />
              </div>
            ))}
            {pluginSettingsContributions.length > 0 && (
              <div className="settings-plugin-contributions">
                {pluginSettingsContributions.map((contribution) => (
                  <RendererContributionCard key={contribution.id} contribution={contribution} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

 
 
 
 
 
 
 
 
 

 
type ImportingState = { providerId: string; apiKey: string } | null;

function ModelsSettingsPanel({ onModelsChanged }: { onModelsChanged?: () => void }) {
  const agentPaths = useAgentPaths();
  const [data, setData] = useState<ProviderListModel>({ providers: [], models: [] });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
   
  const [editingProvider, setEditingProvider] = useState<{
    original?: ModelProviderEntry;
    draft: ProviderDraft;
  } | null>(null);
   
  const [editingModel, setEditingModel] = useState<{
    providerId: string;
    original?: ModelEntry;
    modelId?: string;
    name: string;
    contextWindow: string;
    reasoning: boolean;
  } | null>(null);
   
  const [importing, setImporting] = useState<ImportingState>(null);

  const reload = async () => {
    try {
      const list = await providersList();
      setData(list);
       
      setSelectedProviderId((prev) => {
        if (prev && list.providers.some((p) => p.id === prev)) return prev;
        return list.providers[0]?.id ?? null;
      });
    } catch (e) {
      setMsg({ kind: "err", text: `Failed to load configuration: ${String(e)}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const modelsOf = (providerId: string) =>
    data.models.filter((m) => m.providerId === providerId);

  const refreshCatalog = () => internalReload("models").catch(() => {});

  const handleSaveProvider = async (draft: ProviderDraft, original?: ModelProviderEntry) => {
    setMsg(null);
    try {
       
       
      const baseId = original?.id ?? draft.providerKind;
      const id = original?.id ?? (() => {
        if (!data.providers.some((provider) => provider.id === baseId)) return baseId;
        let suffix = 2;
        while (data.providers.some((provider) => provider.id === `${baseId}-${suffix}`)) suffix += 1;
        return `${baseId}-${suffix}`;
      })();
      await providersSaveProvider({
        id,
        providerKind: draft.providerKind,
        apiKey: draft.apiKey.trim() || undefined,
        baseUrl: draft.baseUrl.trim() || undefined,
        apiBackend: draft.apiBackend,
        authScheme: draft.authScheme,
        contextWindow: draft.contextWindow ? Number(draft.contextWindow) : undefined,
      });
      await refreshCatalog();
      await onModelsChanged?.();
      setEditingProvider(null);
      setSelectedProviderId(id);
      await reload();
      setMsg({ kind: "ok", text: "Provider configuration saved." });
    } catch (e) {
      setMsg({ kind: "err", text: `Save failed: ${String(e)}` });
    }
  };

  const handleDeleteProvider = async (p: ModelProviderEntry) => {
    const count = modelsOf(p.id).length;
    const confirmText =
      count > 0
        ? `Delete provider "${p.label || p.providerKind}" and its ${count} model(s)?`
        : `Delete provider "${p.label || p.providerKind}"?`;
    if (!await confirm(confirmText, { tone: "danger" })) return;
    setMsg(null);
    try {
      await providersDeleteProvider(p.id);
      await refreshCatalog();
      await onModelsChanged?.();
      if (selectedProviderId === p.id) setSelectedProviderId(null);
      await reload();
      setMsg({ kind: "ok", text: "Provider deleted; model list refreshed." });
    } catch (e) {
      setMsg({ kind: "err", text: `Delete failed: ${String(e)}` });
    }
  };

  const handleSaveModel = async (
    providerId: string,
    modelId: string,
    name: string,
    contextWindow: string,
    reasoning: boolean,
  ) => {
    setMsg(null);
    try {
      await providersSaveModel({
        modelId: modelId.trim(),
        providerId,
        name: name.trim() || undefined,
        contextWindow: contextWindow ? Number(contextWindow) : undefined,
        reasoning,
      });
      await refreshCatalog();
      await onModelsChanged?.();
      setEditingModel(null);
      await reload();
      setMsg({ kind: "ok", text: "Model saved." });
    } catch (e) {
      setMsg({ kind: "err", text: `Save failed: ${String(e)}` });
    }
  };

  const handleDeleteModel = async (m: ModelEntry) => {
    if (!await confirm(`Delete model "${m.name || m.modelId}"?`, { tone: "danger" })) return;
    setMsg(null);
    try {
      await providersDeleteModel(m.providerId, m.modelId);
      await refreshCatalog();
      await onModelsChanged?.();
      await reload();
      setMsg({ kind: "ok", text: "Deleted." });
    } catch (e) {
      setMsg({ kind: "err", text: `Delete failed: ${String(e)}` });
    }
  };

   
   
   
  const handleBatchImport = async (providerId: string, ids: string[]) => {
    setMsg(null);
    try {
      for (const id of ids) {
        await providersSaveModel({ modelId: id, providerId });
      }
      await refreshCatalog();
      await onModelsChanged?.();
      await reload();
      setMsg({ kind: "ok", text: `Imported ${ids.length} model(s).` });
    } catch (e) {
      setMsg({ kind: "err", text: `Import failed: ${String(e)}` });
    }
  };

  const selectedProvider = data.providers.find((p) => p.id === selectedProviderId) ?? null;
  const newProviderDraft: ProviderDraft = useMemo(
    () => ({
      providerKind: "custom",
      apiKey: "",
      baseUrl: "",
      apiBackend: "chat_completions",
      authScheme: "bearer",
      contextWindow: "",
    }),
    [],
  );

  return (
    <div className="models-settings-panel">
      <h2 className="models-settings-panel__title">Models</h2>

      <section className="models-settings-panel__section">
        <div className="models-settings-panel__section-head">
          <h3 className="models-settings-panel__section-title">Providers & Models</h3>
          <button
            className="cb-button cb-button--secondary cb-button--small"
            onClick={() => setEditingProvider({ draft: { ...newProviderDraft } })}
          >
            <span className="cb-button__content">
              <Plus size={13} strokeWidth={2} style={{ marginRight: 4 }} />
              Add Provider
            </span>
          </button>
        </div>
        <div className="models-settings-panel__card-desc models-settings-panel__grouped-note">
          A provider stores API Key, Base URL, and Context Window settings, and can host multiple models. Saved to{" "}
          <code className="models-settings-panel__card-link">{agentPaths.models}</code>。
        </div>

        {loading ? (
          <div className="models-settings-panel__empty">
            <div className="models-settings-panel__empty-title" aria-busy="true">
              <Skeleton width={140} height={13} borderRadius={4} />
            </div>
          </div>
        ) : data.providers.length === 0 ? (
          <div className="models-settings-panel__empty">
            <div className="models-settings-panel__empty-title">No Providers Configured</div>
            <div className="models-settings-panel__empty-desc">
              Click "Add Provider" to get started. Multiple models can be configured per provider.
            </div>
          </div>
        ) : (
          <div className="models-settings-panel__grouped">
            {null}
            <ul className="models-settings-panel__provider-list">
              {data.providers.map((p) => {
                const count = modelsOf(p.id).length;
                const active = p.id === selectedProviderId;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={
                        "models-settings-panel__provider-item" +
                        (active ? " models-settings-panel__provider-item--active" : "")
                      }
                      onClick={() => setSelectedProviderId(p.id)}
                    >
                      <span className="models-settings-panel__provider-name">
                        {PRESETS[p.providerKind]?.label || p.providerKind}
                      </span>
                      <span className="models-settings-panel__provider-meta">
                        {count > 0 ? `${count} models` : "No models"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            {null}
            {selectedProvider && (
              <div className="models-settings-panel__provider-detail">
                <div className="models-settings-panel__provider-detail-head">
                  <div className="models-settings-panel__provider-detail-title">
                    {PRESETS[selectedProvider.providerKind]?.label || selectedProvider.providerKind}
                  </div>
                  <div className="models-settings-panel__provider-detail-actions">
                    <button
                      className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
                      onClick={() =>
                        setEditingProvider({
                          original: selectedProvider,
                          draft: {
                            providerKind: selectedProvider.providerKind,
                            apiKey: "",
                            baseUrl: selectedProvider.baseUrl ?? "",
                            apiBackend: selectedProvider.apiBackend ?? "chat_completions",
                            authScheme: selectedProvider.authScheme ?? "bearer",
                            contextWindow: selectedProvider.contextWindow
                              ? String(selectedProvider.contextWindow)
                              : "",
                          },
                        })
                      }
                      aria-label="Edit Provider"
                      title="Edit Provider"
                    >
                      <Pencil size={14} strokeWidth={1.75} />
                    </button>
                    <button
                      className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
                      onClick={() => handleDeleteProvider(selectedProvider)}
                      aria-label="Delete Provider"
                      title="Delete Provider"
                    >
                      <Trash2 size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                <dl className="models-settings-panel__provider-fields">
                  <div className="models-settings-panel__provider-field">
                    <dt>Base URL</dt>
                    <dd>{selectedProvider.baseUrl || "—"}</dd>
                  </div>
                  <div className="models-settings-panel__provider-field">
                    <dt>Protocol</dt>
                    <dd>{selectedProvider.apiBackend || "—"}</dd>
                  </div>
                  <div className="models-settings-panel__provider-field">
                    <dt>Auth</dt>
                    <dd>{selectedProvider.authScheme || "—"}</dd>
                  </div>
                  <div className="models-settings-panel__provider-field">
                    <dt>Context Window</dt>
                    <dd>
                      {selectedProvider.contextWindow
                        ? `${selectedProvider.contextWindow.toLocaleString()} tokens`
                        : "Default"}
                    </dd>
                  </div>
                </dl>

                <div className="models-settings-panel__models-head">
                  <span className="models-settings-panel__models-head-title">Models</span>
                  <div className="models-settings-panel__models-head-actions">
                    <button
                      className="cb-button cb-button--ghost cb-button--small"
                      onClick={() =>
                        setEditingModel({
                          providerId: selectedProvider.id,
                          modelId: "",
                          name: "",
                          contextWindow: "",
                          reasoning: false,
                        })
                      }
                    >
                      <span className="cb-button__content">
                        <Plus size={13} strokeWidth={2} style={{ marginRight: 4 }} />
                        Add Model
                      </span>
                    </button>
                    <button
                      className="cb-button cb-button--secondary cb-button--small"
                      onClick={() =>
                        setImporting((prev) =>
                          prev && prev.providerId === selectedProvider.id
                            ? null
                            : { providerId: selectedProvider.id, apiKey: "" },
                        )
                      }
                    >
                      <span className="cb-button__content">
                        <RefreshCw size={13} strokeWidth={2} style={{ marginRight: 4 }} />
                        Fetch Models
                      </span>
                    </button>
                  </div>
                </div>

                {modelsOf(selectedProvider.id).length === 0 ? (
                  <div className="models-settings-panel__models-empty">
                    No models under this provider yet. Add models manually or fetch via API Key.
                  </div>
                ) : (
                  <ul className="models-settings-panel__model-list">
                    {modelsOf(selectedProvider.id).map((m) => (
                      <li key={m.modelId} className="models-settings-panel__model-item">
                        <div className="models-settings-panel__model-main">
                          <div className="models-settings-panel__model-name">
                            {m.name || m.modelId}
                          </div>
                          <div className="models-settings-panel__model-meta">
                            <span className="models-settings-panel__model-id">{m.modelId}</span>
                            {m.contextWindow && (
                              <span className="models-settings-panel__model-cw">
                                {m.contextWindow.toLocaleString()} ctx
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="models-settings-panel__model-actions">
                          <button
                            className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
                            onClick={() =>
                              setEditingModel({
                                providerId: selectedProvider.id,
                                original: m,
                                modelId: m.modelId,
                                name: m.name ?? "",
                                contextWindow: m.contextWindow ? String(m.contextWindow) : "",
                                reasoning: m.reasoning ?? false,
                              })
                            }
                            aria-label="Edit Model"
                            title="Edit Model"
                          >
                            <Pencil size={14} strokeWidth={1.75} />
                          </button>
                          <button
                            className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
                            onClick={() => handleDeleteModel(m)}
                            aria-label="Delete Model"
                            title="Delete Model"
                          >
                            <Trash2 size={14} strokeWidth={1.75} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {importing?.providerId === selectedProvider.id && (
                  <ImportModelsInline
                    provider={selectedProvider}
                    existingModelIds={new Set(modelsOf(selectedProvider.id).map((m) => m.modelId))}
                    onClose={() => setImporting(null)}
                    onImport={(ids) => {
                      void handleBatchImport(selectedProvider.id, ids).then(() =>
                        setImporting(null),
                      );
                    }}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {msg && <div className={`settings__msg settings__msg--${msg.kind}`}>{msg.text}</div>}

      {editingProvider && (
        <ProviderEditor
          draft={editingProvider.draft}
          original={editingProvider.original}
          onCancel={() => setEditingProvider(null)}
          onSave={handleSaveProvider}
        />
      )}

      {editingModel && (
        <ModelEditor
          providerId={editingModel.providerId}
          original={editingModel.original}
          initialName={editingModel.name}
          initialContextWindow={editingModel.contextWindow}
          initialReasoning={editingModel.reasoning}
          onCancel={() => setEditingModel(null)}
          onSave={(modelId, name, cw, reasoning) =>
            handleSaveModel(editingModel.providerId, modelId, name, cw, reasoning)
          }
        />
      )}
    </div>
  );
}

 
 
 

interface ProviderDraft {
  providerKind: ProviderKind;
  apiKey: string;
  baseUrl: string;
  apiBackend: ApiBackend;
  authScheme: AuthScheme;
  contextWindow: string;
}

export function ProviderEditor({
  draft,
  original,
  onCancel,
  onSave,
}: {
  draft: ProviderDraft;
  original?: ModelProviderEntry;
  onCancel: () => void;
  onSave: (draft: ProviderDraft, original?: ModelProviderEntry) => void;
}) {
  const [form, setForm] = useState<ProviderDraft>({ ...draft });
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(draft.providerKind === "custom" || draft.providerKind === "new_api");
  const [error, setError] = useState<string | null>(null);
   
   
  const fieldId = useId();
   
   
  type TestStatus = "idle" | "testing" | "ok" | "degraded" | "unreachable" | "error";
  const [testStatus, setTestStatus] = useState<TestStatus>("idle");
  const [testMessage, setTestMessage] = useState<string>("");

  const handleTestConnection = async () => {
    setTestStatus("testing");
    setTestMessage("Testing…");
    try {
      const w = window as unknown as { api: { invoke: (ch: string, args: unknown) => Promise<unknown> } };
      const snap = (await w.api.invoke("agent:providers-test", {
        baseUrl: form.baseUrl,
        apiKey: form.apiKey,
        providerKind: form.providerKind,
      })) as { status?: string; modelsCount?: number; latencyMs?: number; errorCode?: string; errorMessage?: string; probe?: string };
      if (snap.status === "healthy") {
        setTestStatus("ok");
         
         
         
         
         
        const summary = snap.probe === "messages"
          ? `Chat endpoint reachable (${snap.latencyMs ?? "?"} ms)`
          : `${snap.modelsCount ?? 0} model(s) reachable (${snap.latencyMs ?? "?"} ms)`;
        setTestMessage(summary);
      } else if (snap.status === "degraded") {
        setTestStatus("degraded");
        setTestMessage(`Degraded: ${snap.errorCode ?? "?"} — ${snap.errorMessage ?? "Service returned non-2xx status"}`);
      } else if (snap.status === "unreachable") {
        setTestStatus("unreachable");
        setTestMessage(`Unavailable: ${snap.errorCode ?? "?"} — ${snap.errorMessage ?? "Unable to connect to service"}`);
      } else {
        setTestStatus("error");
        setTestMessage(`? Unknown status: ${snap.status}`);
      }
    } catch (err) {
      setTestStatus("error");
      setTestMessage(`IPC bridge error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const preset = PRESETS[form.providerKind];
   
   
   
  const needsBaseUrl = !preset.baseUrl;

  const handleProviderChange = (kind: ProviderKind) => {
    const p = PRESETS[kind];
    setForm((f) => ({
      ...f,
      providerKind: kind,
      baseUrl: p.baseUrl ?? "",
      apiBackend: p.apiBackend ?? f.apiBackend,
      authScheme: p.authScheme ?? f.authScheme,
    }));
    setShowAdvanced(!p.baseUrl || kind === "new_api");
  };

  const canSave = (() => {
    if (needsBaseUrl && !form.baseUrl.trim()) return false;
    if (form.providerKind === "new_api") return true;
     
    if (!original && !form.apiKey.trim()) return false;
    if (form.apiKey.startsWith("•")) return false;
    return true;
  })();

  const handleSaveClick = () => {
    setError(null);
    if (!canSave) {
      setError(needsBaseUrl && !form.baseUrl.trim() ? "Please enter a Base URL." : "Please enter an API Key.");
      return;
    }
    onSave(form, original);
  };

  return (
    <div className="models-settings-panel__editor-overlay" role="dialog" aria-modal="true">
      <div className="models-settings-panel__editor">
        <header className="models-settings-panel__editor-header">
          <div className="models-settings-panel__editor-title-group">
            <div className="models-settings-panel__editor-title">
              {original ? "Edit Provider" : "Add Provider"}
            </div>
            <div className="models-settings-panel__editor-note">
              {form.providerKind === "new_api"
                ? "New API self-hosted OpenAI gateway"
                : form.providerKind === "custom"
                ? "Custom OpenAI-compatible API"
                : form.providerKind === "custom_anthropic"
                  ? "Custom Anthropic-compatible API"
                  : "Supports OpenAI / Anthropic / Pi protocols"}
            </div>
          </div>
          <button
            className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
            onClick={onCancel}
            aria-label="Close"
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </header>

        <div className="models-settings-panel__editor-body">
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-kind`}>Provider</label>
            <div className="models-settings-panel__select-shell">
              <select
                id={`${fieldId}-kind`}
                className="models-settings-panel__select"
                value={form.providerKind}
                onChange={(e) => handleProviderChange(e.target.value as ProviderKind)}
              >
                {(
                  [
                    "anthropic",
                    "openai",
                    "pi",
                    "deepseek",
                    "qwen",
                    "minimax",
                    "minimax_openai",
                    "new_api",
                    "orcarouter",
                    "custom",
                    "custom_anthropic",
                  ] as ProviderKind[]
                ).map((k) => (
                  <option key={k} value={k}>
                    {PRESETS[k].label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
            </div>
          </div>

          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-key`}>{form.providerKind === "new_api" ? "Enterprise Session" : "API Key"}</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-key`}
                className="models-settings-panel__input models-settings-panel__input--with-trailing-icon"
                type={showKey ? "text" : "password"}
                value={form.apiKey}
                onChange={(e) => setForm((f) => ({ ...f, apiKey: e.target.value }))}
                placeholder={form.providerKind === "new_api" ? "Authenticated via session & Resource Gateway" : original ? "Saved (re-enter to replace, leave blank to keep)" : preset.placeholderKey}
                disabled={form.providerKind === "new_api"}
              />
              <button
                className="cb-button cb-button--ghost cb-button--small cb-button--icon-only models-settings-panel__input-toggle"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? "Hide" : "Show"}
                type="button"
              >
                {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>

          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-ctx`}>Context Window (tokens, optional)</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-ctx`}
                className="models-settings-panel__input"
                type="number"
                min={1}
                value={form.contextWindow}
                onChange={(e) => setForm((f) => ({ ...f, contextWindow: e.target.value }))}
                placeholder="e.g. 128000 (leave blank for default)"
              />
            </div>
          </div>

          <button
            className="models-settings-panel__advanced-toggle"
            onClick={() => setShowAdvanced((s) => !s)}
            type="button"
          >
            <ChevronDown
              size={14}
              strokeWidth={1.75}
              style={{
                transition: "transform 0.15s",
                transform: showAdvanced ? "rotate(180deg)" : "none",
              }}
            />
            Advanced
          </button>

          {showAdvanced && (
            <div className="models-settings-panel__advanced">
              <div className="models-settings-panel__field">
                <label className="models-settings-panel__label" htmlFor={`${fieldId}-baseurl`}>Base URL</label>
                <div className="models-settings-panel__input-shell">
                  <input
                    id={`${fieldId}-baseurl`}
                    className="models-settings-panel__input"
                    value={form.baseUrl}
                    onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                    placeholder="https://api.example.com/v1"
                    disabled={!!preset.baseUrl}
                  />
                </div>
              </div>
              <div className="models-settings-panel__field-row">
                <div className="models-settings-panel__field">
                  <label className="models-settings-panel__label" htmlFor={`${fieldId}-backend`}>
                    Protocol
                    {preset.apiBackend && form.apiBackend !== preset.apiBackend && (
                      <span
                        className="models-settings-panel__hint"
                        title="Overrode preset protocol; will connect using selected protocol."
                      >
                        {" "}Overridden
                      </span>
                    )}
                  </label>
                  <div className="models-settings-panel__select-shell">
                    <select
                      id={`${fieldId}-backend`}
                      className="models-settings-panel__select"
                      value={form.apiBackend}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, apiBackend: e.target.value as ApiBackend }))
                      }
                    >
                      <option value="chat_completions">chat_completions</option>
                      <option value="responses">responses</option>
                      <option value="messages">messages</option>
                    </select>
                    <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
                  </div>
                </div>
                <div className="models-settings-panel__field">
                  <label className="models-settings-panel__label" htmlFor={`${fieldId}-auth`}>
                    Auth Scheme
                    {preset.authScheme && form.authScheme !== preset.authScheme && (
                      <span
                        className="models-settings-panel__hint"
                        title="Overrode preset auth; will connect using selected auth."
                      >
                        {" "}Overridden
                      </span>
                    )}
                  </label>
                  <div className="models-settings-panel__select-shell">
                    <select
                      id={`${fieldId}-auth`}
                      className="models-settings-panel__select"
                      value={form.authScheme}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, authScheme: e.target.value as AuthScheme }))
                      }
                    >
                      <option value="bearer">bearer</option>
                      <option value="x_api_key">x_api_key</option>
                    </select>
                    <ChevronDown size={14} strokeWidth={1.75} className="models-settings-panel__select-arrow" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && <div className="models-settings-panel__editor-error">{error}</div>}
          {testStatus !== "idle" && (
            <div
              className="models-settings-panel__editor-error"
              data-testid="provider-test-result"
              data-status={testStatus}
            >
              {testMessage}
            </div>
          )}
        </div>

        <footer className="models-settings-panel__editor-footer">
          <button
            className="cb-button cb-button--secondary cb-button--medium models-settings-panel__editor-cancel"
            onClick={onCancel}
          >
            <span className="cb-button__content">Cancel</span>
          </button>
          <button
            type="button"
            className="cb-button cb-button--secondary cb-button--medium models-settings-panel__editor-test"
            onClick={handleTestConnection}
            disabled={testStatus === "testing" || !form.baseUrl}
            data-testid="provider-test-button"
          >
            <span className="cb-button__content">
              {testStatus === "testing" ? "Testing…" : "Test Connection"}
            </span>
          </button>
          <button
            className="cb-button cb-button--primary cb-button--medium models-settings-panel__editor-save"
            onClick={handleSaveClick}
            disabled={!canSave}
          >
            <span className="cb-button__content">Save</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

 
 
 

function ModelEditor({
  providerId,
  original,
  initialName,
  initialContextWindow,
  initialReasoning,
  onCancel,
  onSave,
}: {
  providerId: string;
  original?: ModelEntry;
  initialName: string;
  initialContextWindow: string;
  initialReasoning: boolean;
  onCancel: () => void;
  onSave: (modelId: string, name: string, contextWindow: string, reasoning: boolean, original?: ModelEntry) => void;
}) {
  const [modelId, setModelId] = useState(original?.modelId ?? "");
  const [name, setName] = useState(initialName);
  const [contextWindow, setContextWindow] = useState(initialContextWindow);
  const [reasoning, setReasoning] = useState(initialReasoning);
  const [error, setError] = useState<string | null>(null);
   
  const fieldId = useId();

  const canSave = modelId.trim().length > 0;

  const handleSaveClick = () => {
    setError(null);
    if (!canSave) {
      setError("Please enter a Model ID.");
      return;
    }
     
     
     
    onSave(modelId.trim(), name, contextWindow, reasoning, original ? { ...original, modelId: modelId.trim() } : undefined);
  };

  return (
    <div className="models-settings-panel__editor-overlay" role="dialog" aria-modal="true">
      <div className="models-settings-panel__editor models-settings-panel__editor--narrow">
        <header className="models-settings-panel__editor-header">
          <div className="models-settings-panel__editor-title-group">
            <div className="models-settings-panel__editor-title">
              {original ? "Edit Model" : "Add Model"}
            </div>
            <div className="models-settings-panel__editor-note">Provider: {providerId}</div>
          </div>
          <button
            className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
            onClick={onCancel}
            aria-label="Close"
          >
            <X size={14} strokeWidth={1.75} />
          </button>
        </header>

        <div className="models-settings-panel__editor-body">
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-id`}>Model ID</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-id`}
                className="models-settings-panel__input"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="e.g. gpt-4o, claude-sonnet-4-5, deepseek-chat"
                disabled={!!original}
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-name`}>Display Name (optional)</label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-name`}
                className="models-settings-panel__input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. My GPT-4o"
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__label" htmlFor={`${fieldId}-model-ctx`}>
              Context Window (tokens, optional, overrides provider)
            </label>
            <div className="models-settings-panel__input-shell">
              <input
                id={`${fieldId}-model-ctx`}
                className="models-settings-panel__input"
                type="number"
                min={1}
                value={contextWindow}
                onChange={(e) => setContextWindow(e.target.value)}
                placeholder="e.g. 128000 (leave blank for default)"
              />
            </div>
          </div>
          <div className="models-settings-panel__field">
            <label className="models-settings-panel__checkbox-row">
              <input
                type="checkbox"
                checked={reasoning}
                onChange={(e) => setReasoning(e.target.checked)}
              />
              <span>
                Enable Reasoning / Extended Thinking
                <span className="models-settings-panel__hint">
                  (Enables thinking controls and stream reasoning, e.g. Claude, DeepSeek-R1)
                </span>
              </span>
            </label>
          </div>
          {error && <div className="models-settings-panel__editor-error">{error}</div>}
        </div>

        <footer className="models-settings-panel__editor-footer">
          <button
            className="cb-button cb-button--secondary cb-button--medium models-settings-panel__editor-cancel"
            onClick={onCancel}
          >
            <span className="cb-button__content">Cancel</span>
          </button>
          <button
            className="cb-button cb-button--primary cb-button--medium models-settings-panel__editor-save"
            onClick={handleSaveClick}
            disabled={!canSave}
          >
            <span className="cb-button__content">Save</span>
          </button>
        </footer>
      </div>
    </div>
  );
}

 
 
 

function ImportModelsInline({
  provider,
  existingModelIds,
  onClose,
  onImport,
}: {
  provider: ModelProviderEntry;
  existingModelIds: Set<string>;
  onClose: () => void;
  onImport: (ids: string[]) => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetched, setFetched] = useState<FetchedModel[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [err, setErr] = useState<string | null>(null);

  const handleFetch = async () => {
    setErr(null);
    if (provider.providerKind === "new_api") {
      setFetching(true);
      try {
        const models = await providersFetchModels(provider.providerKind, undefined, provider.baseUrl ?? undefined);
        if (models.length === 0) setErr("No models available for current tenant.");
        setFetched(models);
        setSelected(new Set());
      } catch (e) {
        setFetched([]);
        setErr(String(e));
      } finally {
        setFetching(false);
      }
      return;
    }
    const key = apiKey.trim();
    if (!key) {
      setErr("Please enter an API Key to fetch models.");
      return;
    }
    setFetching(true);
    try {
      const models = await providersFetchModels(
        provider.providerKind,
        key,
        provider.baseUrl ?? undefined,
      );
      if (models.length === 0) setErr("The endpoint returned no models.");
      setFetched(models);
      setSelected(new Set());
    } catch (e) {
      setFetched([]);
      setErr(String(e));
    } finally {
      setFetching(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () =>
    setSelected(
      selected.size === fetched.length ? new Set() : new Set(fetched.map((m) => m.id)),
    );

  return (
    <div className="models-settings-panel__import">
      <div className="models-settings-panel__import-row">
        <input
          className="models-settings-panel__input"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={provider.providerKind === "new_api" ? "Authenticated via session" : "API Key (used only for this fetch, not stored)"}
          disabled={provider.providerKind === "new_api"}
        />
        <button
          className="cb-button cb-button--secondary cb-button--small"
          onClick={handleFetch}
          disabled={fetching}
          type="button"
        >
          <span className="cb-button__content">
            {fetching ? (
              <Loader2 size={13} strokeWidth={2} className="models-settings-panel__spin" />
            ) : (
              <RefreshCw size={13} strokeWidth={2} style={{ marginRight: 4 }} />
            )}
            {fetching ? "Fetching…" : "Fetch"}
          </span>
        </button>
        <button
          className="cb-button cb-button--ghost cb-button--small cb-button--icon-only"
          onClick={onClose}
          aria-label="Close"
          type="button"
        >
          <X size={14} strokeWidth={1.75} />
        </button>
      </div>

      {err && <div className="models-settings-panel__fetch-error">{err}</div>}

      {fetched.length > 0 && (
        <div className="models-settings-panel__fetch-list">
          <div className="models-settings-panel__fetch-list-header">
            <span>
              Found {fetched.length} models
              {selected.size > 0 && ` · Selected ${selected.size}`}
            </span>
            <button
              className="cb-button cb-button--ghost cb-button--small models-settings-panel__fetch-select-all"
              onClick={toggleAll}
              type="button"
            >
              {selected.size === fetched.length ? "Deselect All" : "Select All"}
            </button>
          </div>
          <ul className="models-settings-panel__fetch-items">
            {fetched.map((m) => {
              const checked = selected.has(m.id);
              const configured = existingModelIds.has(m.id);
              return (
                <li key={m.id}>
                  <label className="models-settings-panel__fetch-item">
                    <input type="checkbox" checked={checked} onChange={() => toggle(m.id)} />
                    <span className="models-settings-panel__fetch-item-id">{m.id}</span>
                    {m.ownedBy && (
                      <span className="models-settings-panel__fetch-item-owner">{m.ownedBy}</span>
                    )}
                    {configured && (
                      <span className="models-settings-panel__fetch-item-badge">Configured</span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="models-settings-panel__import-footer">
            <button
              className="cb-button cb-button--primary cb-button--small"
              disabled={selected.size === 0}
              onClick={() => onImport([...selected])}
              type="button"
            >
              <span className="cb-button__content">Import {selected.size > 0 ? selected.size : ""} models</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
