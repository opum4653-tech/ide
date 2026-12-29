/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { SkeletonShapeBlock, Spinner } from "@app/primitives";
import {
  harnessRecoveryClaim,
  harnessRecoveryList,
  harnessRecoveryResolve,
  harnessRecoveryStatus,
  type HarnessRecoveryClaim,
  type HarnessRecoveryIntent,
} from "@app/contract/ninsorAgentClient";

interface RecoveryListProps {
  onToast?: (message: string) => void;
}

interface ClaimState {
  claim: HarnessRecoveryClaim;
  busy: "committed" | "aborted" | null;
}

export function RecoveryList({ onToast }: RecoveryListProps) {
  const [status, setStatus] = useState<{ pending: number; uncertain: number; byMethod: Record<string, number> }>({ pending: 0, uncertain: 0, byMethod: {} });
  const [intents, setIntents] = useState<readonly HarnessRecoveryIntent[]>([]);
  const [claims, setClaims] = useState<Record<string, ClaimState>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [snapshot, listed] = await Promise.all([harnessRecoveryStatus(), harnessRecoveryList()]);
      setStatus({ pending: snapshot.pending, uncertain: snapshot.uncertain, byMethod: snapshot.byMethod });
      setIntents(listed.intents);
    } catch (cause) {
      setError(`Could not load recovery queue: ${String(cause).replace(/^Error:\s*/u, "")}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const handleClaim = useCallback(async (rpcId: string) => {
    setError(null);
    try {
      const claim = await harnessRecoveryClaim(rpcId, "app-ui");
      setClaims((prev) => ({ ...prev, [rpcId]: { claim, busy: null } }));
      onToast?.(`Claimed a recovery signature for ${claim.method} (valid for 30 minutes)`);
    } catch (cause) {
      setError(`Could not claim recovery action: ${String(cause).replace(/^Error:\s*/u, "")}`);
    }
  }, [onToast]);

  const handleResolve = useCallback(async (rpcId: string, action: "committed" | "aborted") => {
    const claim = claims[rpcId];
    if (!claim) return;
    setClaims((prev) => ({ ...prev, [rpcId]: { ...prev[rpcId], busy: action } }));
    try {
      await harnessRecoveryResolve(rpcId, claim.claim.token, action);
      setClaims((prev) => {
        const next = { ...prev };
        delete next[rpcId];
        return next;
      });
      onToast?.(`${action === "committed" ? "Confirmed" : "Aborted"}: ${rpcId}`);
      await refresh();
    } catch (cause) {
      setClaims((prev) => ({ ...prev, [rpcId]: { ...prev[rpcId], busy: null } }));
      setError(`${action === "committed" ? "Could not confirm" : "Could not abort"}: ${String(cause).replace(/^Error:\s*/u, "")}`);
    }
  }, [claims, onToast, refresh]);

  if (loading) {
    return (
      <div className="recovery-list">
        <div className="recovery-list__header">
          <ShieldCheck size={20} />
          <h3>Side-effect recovery</h3>
        </div>
        <div className="recovery-list__loading" aria-busy="true">
          <SkeletonShapeBlock shape="entry-list" count={3} />
        </div>
      </div>
    );
  }

  const uncertain = intents.filter((intent) => intent.status === "uncertain");

  return (
    <div className="recovery-list">
      <div className="recovery-list__header">
        <ShieldCheck size={20} />
        <div>
          <h3>Side-effect recovery</h3>
          <p>{status.pending} pending, {status.uncertain} uncertain. After a restart, each action must be explicitly committed or aborted; actions are never silently rerun.</p>
        </div>
      </div>
      {error ? <div className="recovery-list__error">{error}</div> : null}
      {uncertain.length === 0 ? (
        <div className="recovery-list__empty">
          <ShieldAlert size={16} />
          No unresolved side effects. All host receipts have been recorded.
        </div>
      ) : (
        <ul className="recovery-list__items">
          {uncertain.map((intent) => {
            const claim = claims[intent.rpcId];
            return (
              <li key={intent.rpcId} className="recovery-list__item">
                <div className="recovery-list__meta">
                  <code className="recovery-list__rpcid">{intent.rpcId}</code>
                  <span className="recovery-list__method">{intent.method}</span>
                  <span className="recovery-list__status">{intent.status}</span>
                </div>
                <div className="recovery-list__detail">
                  <span>Created {new Date(intent.createdAt).toLocaleString()}</span>
                  <span>Expires {new Date(intent.expiresAt).toLocaleString()}</span>
                  {intent.claimedBy ? <span>Claimed by {intent.claimedBy}</span> : null}
                </div>
                <div className="recovery-list__actions">
                  {!claim ? (
                    <button type="button" onClick={() => void handleClaim(intent.rpcId)}>Claim recovery signature</button>
                  ) : (
                    <>
                      <button type="button" onClick={() => void handleResolve(intent.rpcId, "committed")} disabled={claim.busy !== null}>
                        {claim.busy === "committed" ? <Spinner size={14} label="Committing" /> : <CheckCircle2 size={14} />} committed
                      </button>
                      <button type="button" onClick={() => void handleResolve(intent.rpcId, "aborted")} disabled={claim.busy !== null} className="danger">
                        {claim.busy === "aborted" ? <Spinner size={14} label="Aborting" /> : <XCircle size={14} />} aborted
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
