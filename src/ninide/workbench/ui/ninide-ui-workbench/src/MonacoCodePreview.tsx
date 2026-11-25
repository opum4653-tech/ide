import { useEffect, useRef, useState } from "react";
import type * as Monaco from "monaco-editor";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/esm/vs/language/json/json.worker?worker";
import cssWorker from "monaco-editor/esm/vs/language/css/css.worker?worker";
import htmlWorker from "monaco-editor/esm/vs/language/html/html.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

export interface MonacoCodePreviewProps {
  value: string;
  language: string;
  filename?: string;
  className?: string;
}

function configureMonacoWorkers(): void {
  const monacoWindow = window as unknown as {
    MonacoEnvironment?: {
      getWorker(moduleId: string, label: string): Worker;
    };
  };
  monacoWindow.MonacoEnvironment = {
    getWorker(_moduleId, label) {
      if (label === "json") return new jsonWorker();
      if (label === "css" || label === "scss" || label === "less") return new cssWorker();
      if (label === "html" || label === "handlebars" || label === "razor") return new htmlWorker();
      if (label === "typescript" || label === "javascript") return new tsWorker();
      return new editorWorker();
    },
  };
}

export function MonacoCodePreview({
  value,
  language,
  filename,
  className,
}: MonacoCodePreviewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;

    configureMonacoWorkers();

    void import("monaco-editor").then((monaco) => {
      if (disposed || !hostRef.current) return;

      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      const editor = monaco.editor.create(host, {
        value,
        language,
        readOnly: true,
        automaticLayout: false,
        domReadOnly: true,
        contextmenu: true,
        folding: true,
        lineNumbers: "on",
        minimap: { enabled: false },
        renderLineHighlight: "none",
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        wordWrap: "on",
        fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
        fontSize: 12,
        padding: { top: 12, bottom: 12 },
        ariaLabel: filename ? `Code preview: ${filename}` : "Code preview",
        theme: isDark ? "vs-dark" : "vs",
      });
      editorRef.current = editor;

      resizeObserver = new ResizeObserver(() => editor.layout());
      resizeObserver.observe(host);

      themeObserver = new MutationObserver(() => {
        const dark = document.documentElement.getAttribute("data-theme") === "dark";
        monaco.editor.setTheme(dark ? "vs-dark" : "vs");
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
    }).catch(() => {
      if (!disposed) setFailed(true);
    });

    return () => {
      disposed = true;
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      editorRef.current?.dispose();
      editorRef.current = null;
    };
  }, [filename, language, value]);

  if (failed) {
    return (
      <pre className={className}>
        <code>{value}</code>
      </pre>
    );
  }

  return <div ref={hostRef} className={className} data-testid="monaco-code-preview" />;
}
