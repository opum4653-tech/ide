 










import { Check, Circle } from "lucide-react";

const DEFAULT_ACTIVITY = [
  "完成「会议纪要」模板 2 小时前",
  "创建 GTM 发布计划项目 昨天",
  "投资组合再平衡仪表盘 已生成",
];

const DEFAULT_TODO = [
  { id: "t1", text: "回复 NinIDE 关于集成问题", done: false },
  { id: "t2", text: "导出代码片段为 Markdown", done: false },
  { id: "t3", text: "邀请团队成员加入工作空间", done: true },
];

const DEFAULT_TOOLS = ["会议纪要", "GTM 计划", "投资组合"];

export interface HomeOverviewPanelProps {
  activity?: string[];
  todo?: { id: string; text: string; done: boolean }[];
  tools?: string[];
}

export function HomeOverviewPanel({
  activity = DEFAULT_ACTIVITY,
  todo = DEFAULT_TODO,
  tools = DEFAULT_TOOLS,
}: HomeOverviewPanelProps) {
  return (
    <aside className="home-overview-panel" aria-label="工作台概览">
      <section className="home-overview-section home-overview-section--activity">
        <h3 className="home-overview-section__title">最近活动</h3>
        <ul className="home-overview-section__list">
          {activity.map((line, i) => (
            <li key={i} className="home-overview-section__item">
              {line}
            </li>
          ))}
        </ul>
      </section>
      <section className="home-overview-section home-overview-section--todo">
        <h3 className="home-overview-section__title">待办</h3>
        <ul className="home-overview-section__list">
          {todo.map((item) => (
            <li
              key={item.id}
              className={`home-overview-section__item ${item.done ? "is-done" : ""}`}
            >
              <span aria-hidden="true">{item.done ? <Check size={14} /> : <Circle size={14} />}</span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="home-overview-section home-overview-section--tools">
        <h3 className="home-overview-section__title">常用工具</h3>
        <div className="home-overview-section__chips">
          {tools.map((chip) => (
            <span key={chip} className="home-overview-section__chip">
              {chip}
            </span>
          ))}
        </div>
      </section>
    </aside>
  );
}
