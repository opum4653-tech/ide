/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { localize } from "@app/nls";
import {
  PlayIcon,
  Code2Icon,
  FileTextIcon,
  ImageToolIcon,
  DatabaseToolIcon,
  WbFileSlideIcon,
  SparklesIcon,
  CheckIcon,
  WarningOutlineIcon } from "@app/primitives/icons";
import {
  agentsList,
  mcpList,
  skillsList,
} from "@app/contract/ninsorAgentClient";
import { RefreshButton, Select, Skeleton } from "@app/primitives";
import type { AgentEntry, McpServerEntry, SkillInfo } from "@app/sharedTypes";

interface Scene {
  key: string;
  label: string;
  icon: typeof Code2Icon;
  description: string;
   
  recommendedSkills: string[];
   
  recommendedMcpKeywords: string[];
   
  recommendedAgentKeywords: string[];
   
  promptTemplate: string;
}

const SCENES: Scene[] = [
  {
    key: "code",
    label: "Code",
    icon: Code2Icon,
    description: "Code writing, review, debugging, refactoring",
    recommendedSkills: ["commit", "review"],
    recommendedMcpKeywords: ["filesystem", "github"],
    recommendedAgentKeywords: ["code"],
    promptTemplate:
      "Please help review this code, identify potential issues, and suggest improvements:\n\n(Paste your code)",
  },
  {
    key: "document",
    label: "Documents",
    icon: FileTextIcon,
    description: "Draft and refine docs, reports, emails",
    recommendedSkills: [],
    recommendedMcpKeywords: [],
    recommendedAgentKeywords: ["doc"],
    promptTemplate:
      "Please help draft a document on the following topic:\n\n(Describe your topic and requirements)",
  },
  {
    key: "image",
    label: "Images",
    icon: ImageToolIcon,
    description: "Image generation, analysis, processing",
    recommendedSkills: [],
    recommendedMcpKeywords: ["image", "dalle", "stable-diffusion"],
    recommendedAgentKeywords: ["image"],
    promptTemplate: "Describe the image you want to generate or analyze:\n\n(Describe image details)",
  },
  {
    key: "data",
    label: "Tables / Data",
    icon: DatabaseToolIcon,
    description: "Data analysis, visualization, SQL",
    recommendedSkills: [],
    recommendedMcpKeywords: ["sqlite", "postgres", "mysql"],
    recommendedAgentKeywords: ["data"],
    promptTemplate:
      "Please help analyze this dataset:\n\n(Describe the data source and analysis goals)",
  },
  {
    key: "slides",
    label: "Slides",
    icon: WbFileSlideIcon,
    description: "Generate PPT decks and presentations",
    recommendedSkills: [],
    recommendedMcpKeywords: [],
    recommendedAgentKeywords: ["ppt", "slide"],
    promptTemplate: "Please help generate a presentation deck:\n\n(Describe the topic and slide count)",
  },
];

interface DiscoverPanelProps {
  sessionId?: string;
   
  onLaunch?: (prompt: string, agent?: AgentEntry) => void;
  onToast?: (msg: string) => void;
}

export function DiscoverPanel({ onLaunch, onToast }: DiscoverPanelProps) {
  const [selected, setSelected] = useState<Scene | null>(null);
  const [prompt, setPrompt] = useState("");
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [servers, setServers] = useState<McpServerEntry[]>([]);
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [chosenAgent, setChosenAgent] = useState<AgentEntry | undefined>(undefined);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [sk, mc, ag] = await Promise.all([
        skillsList().catch(() => [] as SkillInfo[]),
        mcpList().catch(() => [] as McpServerEntry[]),
        agentsList().catch(() => [] as AgentEntry[]),
      ]);
      setSkills(sk);
      setServers(mc);
      setAgents(ag);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleSelectScene = (scene: Scene) => {
    setSelected(scene);
    setPrompt(scene.promptTemplate);
     
    const match = agents.find((a) =>
      scene.recommendedAgentKeywords.some(
        (kw) =>
          a.name.toLowerCase().includes(kw.toLowerCase()) ||
          (a.description ?? "").toLowerCase().includes(kw.toLowerCase()),
      ),
    );
    setChosenAgent(match);
  };

  const depStatus = selected
    ? {
        skills: selected.recommendedSkills.map((kw) => ({
          kw,
          satisfied: skills.some(
            (s) =>
              s.enabled &&
              s.name.toLowerCase().includes(kw.toLowerCase()),
          ),
        })),
        mcp: selected.recommendedMcpKeywords.map((kw) => ({
          kw,
          satisfied: servers.some(
            (s) =>
              s.enabled &&
              s.name.toLowerCase().includes(kw.toLowerCase()),
          ),
        })),
        agents: selected.recommendedAgentKeywords.map((kw) => ({
          kw,
          satisfied: agents.some(
            (a) =>
              a.name.toLowerCase().includes(kw.toLowerCase()) ||
              (a.description ?? "").toLowerCase().includes(kw.toLowerCase()),
          ),
        })),
      }
    : null;

  const allSatisfied =
    depStatus &&
    [...depStatus.skills, ...depStatus.mcp, ...depStatus.agents].every(
      (d) => d.satisfied,
    );
  const hasAnyDeps =
    depStatus &&
    [...depStatus.skills, ...depStatus.mcp, ...depStatus.agents].length > 0;

  const handleLaunch = useCallback(async () => {
    if (!prompt.trim() || !onLaunch) return;
    setLaunching(true);
    try {
      onLaunch(prompt.trim(), chosenAgent);
      onToast?.(localize("mcp.discover.sessionStarted", "Started new session"));
    } catch (e) {
      onToast?.(localize("mcp.discover.startFailed", "Failed to start: {0}", String(e).replace(/^Error:\s*/, "")));
    } finally {
      setLaunching(false);
    }
  }, [prompt, onLaunch, chosenAgent, onToast]);

  return (
    <div className="discover-panel">
      <div className="discover-panel__header">
        <h2 className="discover-panel__title">
          <PlayIcon size="md" /> {localize("mcp.discover.title", "Discover (Quick Launcher)")}
        </h2>
        <RefreshButton
          variant="unstyled"
          className="discover-panel__action-btn"
          iconSize="sm"
          onRefresh={reload}
          loading={loading}
          disabled={loading}
          title={localize("mcp.discover.recheckDeps", "Re-check dependencies")}
        >
          {" "}{localize("mcp.discover.refreshDeps", "Refresh Dependencies")}
        </RefreshButton>
      </div>

      <p className="discover-panel__desc">
        {localize("mcp.discover.desc", "Choose a scenario: App checks whether required skills, MCP servers, and assistants are ready before launching your prompt in a new session. Missing dependencies are highlighted.")}
      </p>

      {null}
      <div className="discover-panel__scenes">
        {SCENES.map((scene) => {
          const Icon = scene.icon;
          const active = selected?.key === scene.key;
          return (
            <button
              key={scene.key}
              className={`discover-scene ${active ? "discover-scene--active" : ""}`}
              onClick={() => handleSelectScene(scene)}
            >
              <Icon size="lg" />
              <div>
                <div className="discover-scene__label">{scene.label}</div>
                <div className="discover-scene__desc">{scene.description}</div>
              </div>
            </button>
          );
        })}
      </div>

      {null}
      {selected && (
        <div className="discover-launcher">
          <h3 className="discover-launcher__title">
            {localize("mcp.discover.launchTitle", "Launch \"{0}\"", selected.label)}
          </h3>

          {null}
          {loading && !depStatus && (
            <div className="discover-launcher__deps" role="status" aria-busy="true" aria-label={localize("mcp.discover.checkingDeps", "Checking dependencies")}>
              <div className="discover-launcher__deps-label">
                {localize("mcp.discover.depCheck", "Dependency Check:")}
                <Skeleton width={96} height={12} borderRadius={4} />
              </div>
              <div className="discover-launcher__dep-list">
                <Skeleton width={132} height={22} borderRadius={999} />
                <Skeleton width={148} height={22} borderRadius={999} />
                <Skeleton width={120} height={22} borderRadius={999} />
              </div>
            </div>
          )}
          {hasAnyDeps && (
            <div className="discover-launcher__deps">
              <div className="discover-launcher__deps-label">
                {localize("mcp.discover.depCheck", "Dependency Check:")}
                {allSatisfied ? (
                  <span className="discover-launcher__deps-ok">
                    <CheckIcon size="sm" /> {localize("mcp.discover.allReady", "All Ready")}
                  </span>
                ) : (
                  <span className="discover-launcher__deps-warn">
                    {localize("mcp.discover.partiallyMissing", "Partially missing (can still launch)")}
                  </span>
                )}
              </div>
              <div className="discover-launcher__dep-list">
                {depStatus?.skills.map((d) => (
                  <DepChip key={`s-${d.kw}`} label={`${localize("mcp.discover.skillLabel", "Skill")}: ${d.kw}`} satisfied={d.satisfied} />
                ))}
                {depStatus?.mcp.map((d) => (
                  <DepChip key={`m-${d.kw}`} label={`MCP: ${d.kw}`} satisfied={d.satisfied} />
                ))}
                {depStatus?.agents.map((d) => (
                  <DepChip key={`a-${d.kw}`} label={`${localize("mcp.discover.agentLabel", "Assistant")}: ${d.kw}`} satisfied={d.satisfied} />
                ))}
              </div>
              {!allSatisfied && (
                <p className="discover-launcher__deps-hint">
                  {localize("mcp.discover.missingHint", "Missing items can be installed in Experts · Skills · Connectors, or ignored to launch anyway with built-in capabilities.")}
                </p>
              )}
            </div>
          )}

          {null}
          {agents.length > 0 && (
            <div className="discover-launcher__field">
              <label className="discover-launcher__field-label" htmlFor="discover-launcher-agent">
                {localize("mcp.discover.useAssistant", "Use Assistant (optional role guidance for the prompt)")}
              </label>
              <Select
                id="discover-launcher-agent"
                aria-label={localize("mcp.discover.useAssistant", "Use Assistant (optional role guidance for the prompt)")}
                className="discover-launcher__select"
                value={chosenAgent?.path ?? ""}
                onValueChange={(val) =>
                  setChosenAgent(agents.find((a) => a.path === val))
                }
                align="left"
              >
                <option value="">{localize("mcp.discover.unspecified", "Unspecified")}</option>
                {agents.map((a) => (
                  <option key={a.path} value={a.path}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {null}
          <div className="discover-launcher__field">
            <label className="discover-launcher__field-label" htmlFor="discover-launcher-prompt">Prompt</label>
            <textarea
              id="discover-launcher-prompt"
              className="discover-launcher__textarea"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={6}
              placeholder={localize("mcp.discover.promptPlaceholder", "Describe what you want the agent to do…")}
            />
          </div>

          <button
            className="discover-launcher__launch"
            onClick={handleLaunch}
            disabled={!prompt.trim() || launching}
          >
            {launching ? (
              localize("mcp.discover.launching", "Launching…")
            ) : (
              <>
                <SparklesIcon size="sm" /> {localize("mcp.discover.runInNewSession", "Run in New Session")}
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function DepChip({ label, satisfied }: { label: string; satisfied: boolean }) {
  return (
    <span
      className={`discover-dep ${satisfied ? "discover-dep--ok" : "discover-dep--miss"}`}
      title={satisfied ? localize("mcp.discover.ready", "Ready") : localize("mcp.discover.notInstalledOrDisabled", "Not installed / disabled")}
    >
      {satisfied ? <CheckIcon size={10} /> : <WarningOutlineIcon size={10} />}
      {label}
    </span>
  );
}
