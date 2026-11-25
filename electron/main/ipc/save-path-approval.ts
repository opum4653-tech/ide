 






















import { resolve } from "node:path";

const MAX_APPROVED = 64;
const approvedSavePaths = new Set<string>();

 
export function approveSavePath(candidate: string | null): string | null {
  if (!candidate) return null;
  const resolved = resolve(candidate);
  approvedSavePaths.add(resolved);
  while (approvedSavePaths.size > MAX_APPROVED) {
    approvedSavePaths.delete(approvedSavePaths.values().next().value as string);
  }
  return candidate;
}

 



export function requireApprovedSavePath(candidate: string): string {
  const resolved = resolve(candidate);
  if (!approvedSavePaths.has(resolved)) throw new Error("导出路径必须来自保存对话框");
  approvedSavePaths.delete(resolved);
  return resolved;
}

 
export function approvedSavePathCount(): number {
  return approvedSavePaths.size;
}

 
export function resetApprovedSavePaths(): void {
  approvedSavePaths.clear();
}
