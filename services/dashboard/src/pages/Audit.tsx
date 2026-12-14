import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost, ApiError } from "../api/client";
import type { Mismatch } from "../api/types";

type Entry = {
  id: number;
  subject: string;
  subjectId: string;
  actor: string;
  action: string;
  note: string;
  previous: string | null;
  current: string | null;
  createdAt: string;
};
type Page = { entries: Entry[]; next: number | null };
function Timeline({ entries, global = false }: { entries: Entry[]; global?: boolean }) {
  if (!entries.length) return <p>No activity yet.</p>;
  return (
    <ol className="timeline">
      {entries.map((e) => (
        <li key={e.id}>
          <strong>{e.action.replaceAll("_", " ")}</strong> · {e.actor} ·{" "}
          {new Date(e.createdAt).toLocaleString()}
          {global && (
            <div className="mono">
              {e.subject} · {e.subjectId}
            </div>
          )}
          {e.previous !== e.current && (
            <div>
              {e.previous} → {e.current}
            </div>
          )}
          <p>{e.note}</p>
        </li>
      ))}
    </ol>
  );
}
export function Audit() {
  const [before, setBefore] = useState<number>();
  const log = useQuery({
    queryKey: ["audit", before],
    queryFn: () => apiGet<Page>("/audit" + (before ? "?before=" + before : "")),
    refetchInterval: before ? false : 10000,
  });
  return (
    <div>
      <h2>Audit log</h2>
      <p>Case reviews, orders, refunds and completed settlements</p>
      {before && <button onClick={() => setBefore(undefined)}>Latest activity</button>}
      {log.isError && <p role="alert">Could not load activity.</p>}
      {log.isLoading && <p>Loading activity…</p>}
      {log.data && <Timeline entries={log.data.entries} global />}
      {log.data?.next && (
        <button onClick={() => setBefore(log.data?.next ?? undefined)}>Older activity</button>
      )}
    </div>
  );
}
export function Review({ row, role }: { row: Mismatch; role: string }) {
  const client = useQueryClient();
  const path = "/mismatches/" + row.id;
  const [note, setNote] = useState("");
  const [draftVersion, setDraftVersion] = useState(row.revision);
  const stale = !!note && draftVersion !== row.revision;
  const history = useQuery({
    queryKey: ["history", row.id, row.revision],
    queryFn: () => apiGet<{ entries: Entry[] }>(path + "/history"),
  });
  const save = useMutation({
    mutationFn: (action: string) => apiPost(path + "/review", { note, action, revision: row.revision }),
    onSuccess: () => setNote(""),
    onSettled: () => client.invalidateQueries({ queryKey: ["stats", "mismatches"] }),
  });
  const closed = row.reviewStatus === "RESOLVED";
  const actions = closed
    ? role === "admin"
      ? ["REOPEN"]
      : []
    : ["COMMENT", row.reviewStatus === "OPEN" ? "INVESTIGATE" : "RESOLVE"];
  return (
    <section className="card review">
      <h3>
        {row.reason} · {row.reviewStatus}
      </h3>
      <p>
        Payment {row.paymentEvent.gatewayEventId} · {row.paymentEvent.gatewayStatus}
      </p>
      <p>Order {row.paymentEvent.orderId ?? "unavailable"}</p>
      <pre>{JSON.stringify(row.detail, null, 2)}</pre>
      {role !== "viewer" && actions.length > 0 && (
        <>
          <label>
            Review note
            <textarea
              value={note}
              maxLength={1000}
              disabled={save.isPending}
              onChange={(e) => {
                if (!note) setDraftVersion(row.revision);
                setNote(e.target.value);
              }}
              placeholder="Describe your findings and any action taken"
            />
          </label>
          {stale && (
            <p role="alert">
              The case changed while you were writing. Check the latest history.{" "}
              <button onClick={() => setDraftVersion(row.revision)}>Keep note for updated case</button>
            </p>
          )}
          <p>Resolving a case leaves payments and ledger entries unchanged.</p>
          <div className="form-row">
            {actions.map((a) => (
              <button
                key={a}
                disabled={save.isPending || stale || !note.trim()}
                onClick={() => save.mutate(a)}
              >
                {a[0] + a.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </>
      )}
      {save.isError && (
        <p role="alert">
          {save.error instanceof ApiError && save.error.status === 409
            ? "This case changed. Review the latest activity before retrying."
            : "Could not save review. Check the history before retrying."}
        </p>
      )}
      <h3>Case history</h3>
      {history.isError && <p role="alert">Could not load case history.</p>}
      {history.data && <Timeline entries={history.data.entries} />}
    </section>
  );
}
