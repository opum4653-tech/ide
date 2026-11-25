const CJK = /[\u3400-\u9fff]/;

export function isEnglishText(value: string | undefined): value is string {
  return Boolean(value?.trim()) && !CJK.test(value ?? "");
}

export function englishText(value: string | undefined, fallback: string): string {
  return isEnglishText(value) ? value.trim() : fallback;
}

export function humanizeIdentifier(value: string): string {
  return value
    .replace(/^\d+[-_]/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_/]+/g, " ")
    .trim();
}

export function englishIdentifier(value: string, fallback: string): string {
  return englishText(humanizeIdentifier(value), fallback);
}
