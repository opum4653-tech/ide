/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { Skeleton } from "@ninide/ui-primitives";
import { loadMermaid } from "../lib/mermaidLoader";
import styles from "../styles/MermaidNodeView.module.css";

type RenderState =
  | { status: "loading" }
  | { status: "ready"; svg: string }
  | { status: "error"; message: string };

export function MermaidNodeView({ node, updateAttributes, selected, deleteNode }: NodeViewProps) {
  const code = String(node.attrs.code ?? "");
  const [state, setState] = useState<RenderState>({ status: "loading" });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(code);
  const renderIdRef = useRef(0);

  useEffect(() => {
    setDraft((current) => (current === code ? current : code));
  }, [code]);

  useEffect(() => {
    let cancelled = false;
    const ticket = ++renderIdRef.current;
    if (code.trim().length === 0) {
      setState({ status: "error", message: localize("editor.mermaid.emptySource", "Diagram source is empty") });
      return () => {
        cancelled = true;
      };
    }
    setState({ status: "loading" });
    void loadMermaid()
      .then((mermaid) => mermaid.render(`ob-mermaid-${ticket}`, code))
      .then((result) => {
        if (cancelled || renderIdRef.current !== ticket) return;
        setState({ status: "ready", svg: result.svg });
      })
      .catch((error: unknown) => {
        if (cancelled || renderIdRef.current !== ticket) return;
        setState({ status: "error", message: String(error).replace(/^Error:\s*/, "") });
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  const commit = useCallback(() => {
    setEditing(false);
    updateAttributes({ code: draft });
  }, [draft, updateAttributes]);

  return (
    <NodeViewWrapper
      className={[
        styles.node,
        selected ? styles.nodeSelected : "",
        editing ? styles.nodeEditing : "",
      ]
        .filter(Boolean)
        .join(" ")}
      data-type="mermaid"
    >
      <div className={styles.header} contentEditable={false}>
        <span className={styles.badge}>Mermaid</span>
        <div className={styles.actions}>
          <button type="button" className={styles.action} onClick={() => setEditing((v) => !v)}>
            {editing ? localize("common.cancel", "Cancel") : localize("editor.mermaid.editSource", "Edit Source")}
          </button>
          <button type="button" className={styles.action} onClick={() => deleteNode()}>
            {localize("common.delete", "Delete")}
          </button>
        </div>
      </div>

      {editing ? (
        <div className={styles.editor} contentEditable={false}>
          <textarea
            className={styles.textarea}
            value={draft}
            spellCheck={false}
            aria-label={localize("editor.mermaid.sourceAria", "Mermaid Source")}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setDraft(code);
                setEditing(false);
              }
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) commit();
            }}
          />
        </div>
      ) : null}

      {state.status === "loading" ? (
        <div className={styles.placeholder} contentEditable={false} aria-busy="true">
          <Skeleton width={168} height={13} borderRadius={4} />
        </div>
      ) : null}

      {state.status === "ready" ? (
        <div
          className={styles.canvas}
          contentEditable={false}

          dangerouslySetInnerHTML={{ __html: state.svg }}
        />
      ) : null}

      {state.status === "error" ? (
        <div className={styles.error} contentEditable={false} role="status">
          <div className={styles.errorTitle}>{localize("editor.mermaid.renderError", "Unable to render diagram")}</div>
          <div className={styles.errorMessage}>{state.message}</div>
          <pre className={styles.errorCode}>{code}</pre>
        </div>
      ) : null}
    </NodeViewWrapper>
  );
}
