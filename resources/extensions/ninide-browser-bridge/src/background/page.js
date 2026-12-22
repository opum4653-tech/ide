/* In-page functions serialized by chrome.scripting.executeScript.
 * Every function must stay self-contained: it cannot call imports or outer variables. */

export function snapshotInPage() {
  const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el);
    return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity || "1") > 0.05;
  };
  const query =
    'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="menuitem"], [contenteditable="true"], summary';
  for (const old of document.querySelectorAll("[data-ninide-ref]")) old.removeAttribute("data-ninide-ref");
  const nodes = Array.from(document.querySelectorAll(query)).filter(visible).slice(0, 160);
  const elements = nodes.map((el, index) => {
    const ref = String(index);
    el.setAttribute("data-ninide-ref", ref);
    const label =
      el.getAttribute("aria-label") ||
      el.getAttribute("placeholder") ||
      el.getAttribute("title") ||
      (el.tagName === "INPUT" && (el.type === "button" || el.type === "submit") ? el.value : "") ||
      el.innerText ||
      el.value ||
      "";
    const out = {
      ref,
      tag: el.tagName.toLowerCase(),
      text: clean(label).slice(0, 140),
      disabled: el.disabled === true,
    };
    const role = el.getAttribute("role");
    const type = el.getAttribute("type");
    const name = el.getAttribute("name");
    if (role) out.role = role;
    if (type) out.type = type;
    if (name) out.name = name;
    if (el.tagName === "A") out.href = el.getAttribute("href") || "";
    if ("value" in el && el.tagName !== "BUTTON" && el.type !== "checkbox" && el.type !== "radio") {
      out.value = clean(el.value).slice(0, 80);
    }
    if (el.type === "checkbox" || el.type === "radio") out.checked = Boolean(el.checked);
    return out;
  });
  const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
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

export function clickInPage(selector) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "Element not found: " + selector };
  el.scrollIntoView({ block: "center", inline: "center" });
  el.focus({ preventScroll: true });
  el.click();
  return {
    ok: true,
    tag: el.tagName.toLowerCase(),
    text: String(el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 80),
  };
}

export function fillInPage(selector, value, submit) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "Element not found: " + selector };
  el.scrollIntoView({ block: "center" });
  el.focus();
  if (el.isContentEditable) {
    el.textContent = value;
  } else if (el.tagName === "SELECT") {
    return { ok: false, error: "Use browser_select for <select> elements." };
  } else {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value");
    if (setter && setter.set) setter.set.call(el, value);
    else el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  if (submit) {
    const form = el.form || el.closest("form");
    if (form && form.requestSubmit) form.requestSubmit();
    else el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  }
  return { ok: true, value: String(value).slice(0, 80) };
}

export function selectInPage(selector, value) {
  const el = document.querySelector(selector);
  if (!el || el.tagName !== "SELECT") return { ok: false, error: "Select element not found: " + selector };
  const options = Array.from(el.options || []);
  const option = options.find((o) => o.value === value || String(o.textContent || "").trim() === value);
  if (!option) {
    return { ok: false, error: "Option not found: " + value + ". Options: " + options.map((o) => o.value).join(", ") };
  }
  el.value = option.value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return { ok: true, value: option.value };
}

export function hoverInPage(selector) {
  const el = document.querySelector(selector);
  if (!el) return { ok: false, error: "Element not found: " + selector };
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect();
  const init = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  el.dispatchEvent(new MouseEvent("mouseover", init));
  el.dispatchEvent(new MouseEvent("mouseenter", init));
  el.dispatchEvent(new MouseEvent("mousemove", init));
  return { ok: true };
}

export function pressKeyInPage(key) {
  const el = document.activeElement || document.body;
  const code = key.length === 1 ? "Key" + key.toUpperCase() : key;
  const init = { key, code, bubbles: true, cancelable: true };
  el.dispatchEvent(new KeyboardEvent("keydown", init));
  el.dispatchEvent(new KeyboardEvent("keypress", { key, bubbles: true, cancelable: true }));
  el.dispatchEvent(new KeyboardEvent("keyup", init));
  if (key === "Enter") {
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
      const form = el.form || el.closest("form");
      if (form && form.requestSubmit) form.requestSubmit();
    } else if (el.tagName === "BUTTON") {
      el.click();
    }
  }
  return { ok: true };
}

export function scrollInPage(direction, amount) {
  const step = typeof amount === "number" && amount > 0 ? amount : Math.round(window.innerHeight * 0.8);
  const dy = direction === "up" ? -step : direction === "top" ? -window.scrollY : direction === "bottom" ? document.body.scrollHeight : step;
  window.scrollBy(0, dy);
  return { ok: true, scrollY: window.scrollY };
}

export function getTextInPage(selector) {
  const el = selector ? document.querySelector(selector) : document.body;
  if (!el) return { ok: false, error: "Element not found: " + selector };
  return { ok: true, text: String(el.innerText || "").slice(0, 8000) };
}

export function waitCheckInPage(text, selector) {
  if (selector) {
    const el = document.querySelector(selector);
    return el ? { found: true, text: String(el.innerText || "").slice(0, 300) } : { found: false };
  }
  const body = document.body ? document.body.innerText : "";
  return body.includes(text) ? { found: true, text: String(text).slice(0, 300) } : { found: false };
}

export async function evaluateInPage(code) {
  try {
    const fn = new Function("return (" + code + ")");
    let value = fn();
    if (value && typeof value.then === "function") value = await value;
    return { ok: true, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
  } catch (error) {
    return { ok: false, error: String(error && error.message ? error.message : error) };
  }
}
