type Cell = string | number | bigint | boolean | null | undefined;
export function encodeCsv(rows: readonly (readonly Cell[])[]) {
  return rows.map(row => row.map(cell => {
    const value = cell == null ? "" : String(cell);
    const guarded = typeof cell === "string" && /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/u.test(value) ? `'${value}` : value;
    return `"${guarded.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n") + "\r\n";
}
