import { Download } from "lucide-react";
type Cell = string | number | null | undefined;

function field(value: Cell) {
  let text = String(value ?? "");
  // Spreadsheet programs can evaluate formulas even inside quoted fields.
  if (typeof value === "string" && /^[\s\p{Cc}]*[=+@\-＝＋＠－]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function csv(rows: Cell[][]) {
  return rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n";
}

export function ExportCsv<T>({
  name,
  rows,
  columns,
}: {
  name: string;
  rows: T[] | undefined;
  columns: Record<string, (row: T) => Cell>;
}) {
  function download() {
    if (!rows?.length) return;
    const getters = Object.values(columns);
    const data = csv([Object.keys(columns), ...rows.map((row) => getters.map((get) => get(row)))]);
    const url = URL.createObjectURL(new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "reconflow-" + name + "-" + new Date().toISOString().slice(0, 10) + ".csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <button type="button" className="secondary" disabled={!rows?.length} onClick={download}>
      <Download size={15} aria-hidden /> Export CSV ({rows?.length ?? 0})
    </button>
  );
}
