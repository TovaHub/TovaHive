export function stamp(value: string | null | undefined, dateFormat: Intl.DateTimeFormat) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "—";
  return dateFormat.format(date);
}
