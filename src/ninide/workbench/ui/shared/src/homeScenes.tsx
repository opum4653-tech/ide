/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  Briefcase,
  FileText,
  FileSpreadsheet,
  Landmark,
  BarChart3,
  Search,
  Video,
  Code2,
  Globe,
  Bot,
  Layers,
  PenTool,
  Image,
  Palette,
  Presentation,
  User,
  type LucideIcon,
} from "lucide-react";

import type { ReactNode } from "react";

export type HomeModeId = "working" | "coding" | "design";

export interface HomeTemplate {
   
  title: string;
   
  prompt: string;
   
  glyph?: ReactNode;
   
  gradient?: string;
}

export interface HomeCategory {
  id: string;
   
  label: string;
  icon: LucideIcon;
  templates: HomeTemplate[];
}

export interface HomeMode {
  id: HomeModeId;
  label: string;
   
  subtitle: string;
  icon: LucideIcon;
  categories: HomeCategory[];
}

export const COLLAPSED_VISIBLE_COUNT = 7;

export const HOME_MODES: HomeMode[] = [
  {
    id: "working",
    label: "General Tasks",
    subtitle: "Your Workspace Superpower",
    icon: Briefcase,
    categories: [
      {
        id: "doc",
        label: "Documents",
        icon: FileText,
        templates: [
          {
            title: "Financial Statement Analysis",
            prompt:
              "Perform a complete financial analysis: aggregate raw financial metrics, compute YoY/MoM growth, and synthesize findings into an actionable report.",
          },
          {
            title: "Markdown to Styled PDF",
            prompt:
              "Convert the provided Markdown document into an elegantly formatted PDF document with tables, code blocks, and an auto-generated table of contents.",
          },
          {
            title: "Competitive Analysis",
            prompt:
              "Conduct a competitive analysis comparing key market alternatives across features, pricing, target personas, and strategic advantages.",
          },
          {
            title: "Weekly Status Report",
            prompt:
              "Compile project progress updates into a professional status report detailing completed milestones, upcoming plans, and blockers.",
          },
          {
            title: "Structured Weekly Summary",
            prompt:
              "Generate a structured weekly review based on this week's project log: milestones achieved, upcoming deliverables, and risk mitigation.",
            gradient: "linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)",
            glyph: <FileSpreadsheet size={48} strokeWidth={1.5} />,
          },
        ],
      },
      {
        id: "finance",
        label: "Finance",
        icon: Landmark,
        templates: [
          {
            title: "Investment Portfolio Recommendations",
            prompt:
              "Based on my risk tolerance and investment horizon, recommend an asset allocation and portfolio, including the proportion and rationale for each asset class.",
          },
          {
            title: "Financial Statement Analysis",
            prompt:
              "Analyze the key metrics in this financial statement, including revenue, net income, gross margin, and operating cash flow. Highlight strengths and potential risks.",
          },
          {
            title: "Risk Assessment Report",
            prompt:
              "Write a risk assessment report that identifies the main risks, evaluates their impact and likelihood, and proposes mitigation plans.",
          },
        ],
      },
      {
        id: "data",
        label: "Data Analysis & Visualization",
        icon: BarChart3,
        templates: [
          {
            title: "Sales Dashboard",
            prompt:
              "Design a dashboard for the sales data I provide, including KPI cards, trend lines, top rankings, and dimensional drill-downs.",
          },
          {
            title: "User Retention Analysis",
            prompt:
              "Analyze user retention by calculating day 1, day 7, and day 30 retention, plotting a retention curve, and identifying likely causes of churn.",
          },
          {
            title: "Outlier Detection",
            prompt:
              "Detect outliers in this dataset, explain the method used (such as IQR or Z-score), and list records that may be anomalous.",
          },
        ],
      },
      {
        id: "personal",
        label: "Workspace",
        icon: User,
        templates: [
          {
            title: "Plan Today's Tasks",
            prompt:
              "Create a to-do list based on today's goals and unfinished tasks, organized by priority and time block.",
          },
          {
            title: "Weekly Review",
            prompt:
              "Prepare a weekly review summarizing completed work, outcomes, unfinished tasks, and next week's plan, and identify areas to improve.",
          },
        ],
      },
      {
        id: "slides",
        label: "Presentations",
        icon: Presentation,
        templates: [
          {
            title: "Product Introduction Slides",
            prompt:
              "Create a 10-slide product introduction covering target users, key features, differentiators, and next steps.",
          },
          {
            title: "Quarterly Business Review",
            prompt:
              "Outline a quarterly review presentation covering performance, key projects, challenges, and goals for next quarter.",
          },
        ],
      },
      {
        id: "research",
        label: "Deep Research",
        icon: Search,
        templates: [
          {
            title: "Industry Research Report",
            prompt:
              "Prepare an industry research report covering market size, competitive landscape, technology trends, and leading companies, with sources.",
          },
          {
            title: "Technology Comparison",
            prompt:
              "Compare the candidate technologies across performance, ecosystem, learning curve, and maintainability, then recommend an option with rationale.",
          },
          {
            title: "Literature Review",
            prompt:
              "Write a literature review on this topic, summarizing common perspectives, research methods, and unresolved questions.",
          },
        ],
      },
      {
        id: "video",
        label: "Video Creation",
        icon: Video,
        templates: [
          {
            title: "Product Promo Script",
            prompt:
              "Write a 30-second promotional video script for my product, including scene breakdowns, visuals, narration, subtitles, and timing.",
          },
          {
            title: "Tutorial Video Outline",
            prompt:
              "Turn this process into a tutorial video outline, describing the visuals and narration for each shot.",
          },
        ],
      },
    ],
  },
  {
    id: "coding",
    label: "Code Development",
    subtitle: "Your Development Superpower",
    icon: Code2,
    categories: [
      {
        id: "dev",
        label: "Everyday Development",
        icon: Code2,
        templates: [
          {
            title: "Code Review",
            prompt:
              "Review the following code for potential bugs, edge cases, performance issues, and readability problems, and suggest specific improvements.",
          },
          {
            title: "Generate Unit Tests",
            prompt:
              "Write comprehensive unit tests for the following function, covering normal behavior, edge cases, and errors, with any necessary mocks.",
          },
          {
            title: "Refactoring Recommendations",
            prompt:
              "Analyze the following code and propose a refactor that reduces coupling and improves testability and readability. Explain each step.",
          },
        ],
      },
      {
        id: "web",
        label: "Web Development",
        icon: Globe,
        templates: [
          {
            title: "Build a Landing Page",
            prompt:
              "Build a responsive, semantic product landing page with a hero section, feature overview, testimonials, and call-to-action.",
          },
          {
            title: "Debug an API Integration",
            prompt:
              "Help debug this frontend-backend API integration. I'll provide the request and response; identify the issue and suggest a fix.",
          },
        ],
      },
      {
        id: "agent",
        label: "Agent Applications",
        icon: Bot,
        templates: [
          {
            title: "Design an Agent Workflow",
            prompt:
              "Design an agent workflow with a clear goal, tool list, state transitions, and error handling, and describe each step.",
          },
          {
            title: "Improve a System Prompt",
            prompt:
              "Improve the following system prompt for better instruction following and more consistent output, and explain each change.",
          },
        ],
      },
      {
        id: "skill",
        label: "Skill Development",
        icon: Layers,
        templates: [
          {
            title: "Create a Skill Scaffold",
            prompt:
              "Create a skill scaffold with a directory structure, metadata declaration, and a minimal runnable example.",
          },
          {
            title: "Debug a Skill",
            prompt:
              "Help debug this skill. I'll describe the expected and actual behavior; find the discrepancy and recommend a fix.",
          },
        ],
      },
    ],
  },
  {
    id: "design",
    label: "Design & Architecture",
    subtitle: "Your Creative Superpower",
    icon: Palette,
    categories: [
      {
        id: "ppt",
        label: "Presentation Design",
        icon: Layers,
        templates: [
          {
            title: "Pixel-Art Product Presentation",
            prompt:
              "Create a six-slide product presentation with a vivid pixel-art theme and layout.",
          },
          {
            title: "Thesis Defense Presentation",
            prompt:
              "Create a 10-slide master's thesis defense presentation with a clear academic structure and a deep navy palette.",
          },
          {
            title: "Product Launch Presentation",
            prompt:
              "Create a 10-slide product launch presentation in a minimalist, futuristic style, highlighting key benefits and the roadmap.",
          },
        ],
      },
      {
        id: "poster",
        label: "Visual Posters",
        icon: Image,
        templates: [
          {
            title: "Event Key Visual",
            prompt:
              "Develop a key visual poster for this event, including composition, colors, typography, and copy layout.",
          },
          {
            title: "Holiday Marketing Poster",
            prompt:
              "Design a festive marketing poster with a strong atmosphere, clear information hierarchy, and a portrait mobile layout.",
          },
        ],
      },
      {
        id: "brand",
        label: "Brand Design",
        icon: PenTool,
        templates: [
          {
            title: "Logo Concepts",
            prompt:
              "Propose three logo concepts for my brand, explaining the design idea, color palette, and intended use for each.",
          },
          {
            title: "Brand Visual Guidelines",
            prompt:
              "Create brand visual guidelines covering the logo, primary colors, supporting graphics, and typography rules.",
          },
        ],
      },
      {
        id: "webdesign",
        label: "Web Design",
        icon: Globe,
        templates: [
          {
            title: "Homepage Redesign Plan",
            prompt:
              "Propose a homepage redesign covering information architecture, visual style, and layout for key sections.",
          },
          {
            title: "Component Library Design",
            prompt:
              "Plan a foundational component library, listing core components, state variants, and an organization scheme for design tokens.",
          },
        ],
      },
    ],
  },
];

export function getMode(modeId: HomeModeId): HomeMode {
  return HOME_MODES.find((m) => m.id === modeId) ?? HOME_MODES[0];
}
