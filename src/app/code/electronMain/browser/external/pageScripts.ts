/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Runs inside the page through Playwright `page.evaluate`.
 * Keep this function self-contained: it cannot reference imports or outer variables.
 */
export function snapshotInPage() {
  const clean = (value: unknown) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity || "1") > 0.05;
  };
  const query =
    'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="menuitem"], [contenteditable="true"], summary';
  for (const old of Array.from(document.querySelectorAll("[data-ninide-ref]"))) {
    old.removeAttribute("data-ninide-ref");
  }
  const nodes = (Array.from(document.querySelectorAll(query)) as HTMLElement[]).filter(visible).slice(0, 160);
  const elements = nodes.map((el, index) => {
    const ref = String(index);
    el.setAttribute("data-ninide-ref", ref);
    const input = el as HTMLInputElement;
    const label =
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      (el.tagName === "INPUT" && (input.type === "button" || input.type === "submit") ? input.value : "") ||
      el.innerText ||
      input.value ||
      "";
    const out: Record<string, unknown> = {
      ref,
      tag: el.tagName.toLowerCase(),
      text: clean(label).slice(0, 140),
      disabled: (el as HTMLButtonElement).disabled === true,
    };
    const role = el.getAttribute("role");
    const type = el.getAttribute("type");
    const name = el.getAttribute("name");
    if (role) out.role = role;
    if (type) out.type = type;
    if (name) out.name = name;
    if (el.tagName === "A") out.href = el.getAttribute("href") || "";
    if ("value" in el && el.tagName !== "BUTTON" && input.type !== "checkbox" && input.type !== "radio") {
      out.value = clean(input.value).slice(0, 80);
    }
    if (input.type === "checkbox" || input.type === "radio") out.checked = Boolean(input.checked);
    return out;
  });
  const headings = (Array.from(document.querySelectorAll("h1, h2, h3")) as HTMLElement[])
    .filter(visible)
    .slice(0, 30)
    .map((h) => clean(h.textContent).slice(0, 160));
  const text = clean(document.body ? document.body.innerText : "").slice(0, 3000);
  return {
    url: location.href,
    title: document.title,
    headings,
    textExcerpt: text,
    elements,
    scrollY: window.scrollY,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  };
}
