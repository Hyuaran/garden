import { TextField } from "@/app/system/forms/_components/form-kit";

export type EntryCriteria = {
  values: Record<string, string>;
  change: (key: string, value: string) => void;
};

export default function EntryCriterion({ criteria, name, label, date, compact }: {
  criteria: EntryCriteria; name: string; label: string; date?: boolean; compact?: boolean;
}) {
  return <TextField type="text" aria-label={label} value={criteria.values[name] ?? ""} maxLength={300}
    placeholder={date ? compact ? "//" : "//・2026/11/1...2026/11/30" : undefined}
    onChange={event => criteria.change(name, event.target.value)} />;
}
