#!/usr/bin/env python3
"""
App Offline DSPy MIPROv2 / GEPA Prompt Optimizer (Dev-Only Utility)
Reads exported agent evaluation / critic / playbook trajectories from SQLite or JSONL
and searches improved instruction candidates for App's planner, coder, and critic prompts.

Usage:
  python scripts/evals/gepaOptimize.py --traces traces.jsonl --output optimized_prompts.json
  python scripts/evals/gepaOptimize.py --db %APPDATA%/App/app.sqlite --dry-run

Optional dependency:
  pip install dspy-ai
"""

import argparse
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List


def load_traces(trace_path: Path | None, db_path: Path | None) -> List[Dict[str, Any]]:
    records: List[Dict[str, Any]] = []
    if trace_path and trace_path.exists():
        for raw in trace_path.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if line:
                records.append(json.loads(line))
    if db_path and db_path.exists():
        conn = sqlite3.connect(str(db_path))
        try:
            rows = conn.execute(
                "SELECT scorer_id, session_id, score, passed, reason, metadata_json, created_at "
                "FROM brain_scores ORDER BY created_at DESC LIMIT 500"
            ).fetchall()
            for r in rows:
                records.append({
                    "id": r[0],
                    "sessionId": r[1],
                    "score": r[2],
                    "passed": bool(r[3]),
                    "detail": r[4] or "",
                    "metadata": json.loads(r[5] or "{}"),
                    "createdAt": r[6],
                })
        except sqlite3.Error as exc:
            print(f"[gepaOptimize] warning: unable to read brain_scores table: {exc}", file=sys.stderr)
        finally:
            conn.close()
    return records


def summarize_weak_categories(records: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    summary: Dict[str, Dict[str, Any]] = {}
    for rec in records:
        cat = str(rec.get("category") or rec.get("id") or "general")
        bucket = summary.setdefault(cat, {"total": 0, "passed": 0, "failures": []})
        bucket["total"] += 1
        if rec.get("passed"):
            bucket["passed"] += 1
        else:
            detail = str(rec.get("detail") or "")
            if detail and len(bucket["failures"]) < 10:
                bucket["failures"].append(detail[:200])
    return summary


def optimize_with_dspy(records: List[Dict[str, Any]], lm_model: str) -> Dict[str, Any] | None:
    try:
        import dspy  # type: ignore
    except ImportError:
        return None

    class PromptPolicySignature(dspy.Signature):
        """Synthesize concise coding-agent instruction improvements from observed evaluation traces."""

        weakness_summary: str = dspy.InputField(desc="Aggregated eval/critic failure patterns by category")
        improved_instruction: str = dspy.OutputField(desc="Actionable system-prompt rule additions")

    lm = dspy.LM(lm_model)
    dspy.configure(lm=lm)
    weak = json.dumps(summarize_weak_categories(records), indent=2)
    trainset = [
        dspy.Example(
            weakness_summary=weak,
            improved_instruction="Verify callers via impactAnalysis before editing and run build checks prior to exit.",
        ).with_inputs("weakness_summary")
    ]
    teleprompter = dspy.MIPROv2(metric=lambda ex, pred, trace=None: bool(pred.improved_instruction.strip()), auto="light")
    compiled = teleprompter.compile(dspy.ChainOfThought(PromptPolicySignature), trainset=trainset)
    result = compiled(weakness_summary=weak)
    return {
        "optimizer": "dspy.MIPROv2",
        "model": lm_model,
        "improvedInstruction": result.improved_instruction,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Offline App DSPy/GEPA prompt optimizer")
    parser.add_argument("--traces", type=Path, help="Path to JSONL eval trajectory log")
    parser.add_argument("--db", type=Path, help="Path to app.sqlite with brain_scores")
    parser.add_argument("--model", default="openai/gpt-4o-mini", help="DSPy LM specifier")
    parser.add_argument("--output", type=Path, default=Path("optimized_prompts.json"))
    parser.add_argument("--dry-run", action="store_true", help="Analyze traces without invoking remote LLM")
    args = parser.parse_args()

    records = load_traces(args.traces, args.db)
    summary = summarize_weak_categories(records)

    optimized: Dict[str, Any] | None = None
    if not args.dry_run and records:
        optimized = optimize_with_dspy(records, args.model)

    payload = {
        "traceCount": len(records),
        "categorySummary": summary,
        "optimized": optimized or {
            "optimizer": "offline-heuristic",
            "reason": "dry-run or dspy-ai not installed",
            "candidateRules": [
                f"[{cat}] Address failure modes: {'; '.join(info['failures'][:3])}"
                for cat, info in summary.items()
                if info["passed"] < info["total"]
            ],
        },
    }
    args.output.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"[gepaOptimize] processed {len(records)} traces -> {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
