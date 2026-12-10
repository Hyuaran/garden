import type { BroadcastRecipient } from '@/lib/line/tags';
import { FixedValue, FormRow } from '../forms/_components/form-kit';

export function RecipientNames({ people, failurePrefix = false }: {
  people: { employee_id: string; name: string; ok?: boolean }[];
  failurePrefix?: boolean;
}) {
  return <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
    {people.map(person => <span key={person.employee_id}
      style={{ padding: '2px 10px', border: '1px solid var(--line)', borderRadius: 999, fontWeight: 400, whiteSpace: 'nowrap' }}>
      {failurePrefix && person.ok === false && '（失敗）'}{person.name}{!failurePrefix && person.ok === false && '（失敗）'}
    </span>)}
  </span>;
}

export default function BroadcastRecipients({ people, failurePrefix }: { people?: BroadcastRecipient[] | null; failurePrefix?: boolean }) {
  return <FormRow label="送った人"><FixedValue>
    {people
      ? <RecipientNames people={[...people].sort((a, b) => Number(a.ok) - Number(b.ok))} failurePrefix={failurePrefix} />
      : '記録なし（2026年12月10日より前の送信）'}
  </FixedValue></FormRow>;
}
