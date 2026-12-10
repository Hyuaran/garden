'use client';

import { useState } from 'react';
import type { SendListRow } from '@/lib/line/send-list';
import DataTable, { type DataColumn } from '../_components/DataTable/DataTable';
import Modal from '../_components/Modal/Modal';
import { FixedValue, FormRow } from '../forms/_components/form-kit';
import { BroadcastContent } from './BroadcastImageFields';
import BroadcastRecipients from './BroadcastRecipients';

const dateFormat = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const formatDate = (value: string) => dateFormat.format(new Date(value));
const status = ({ sent, failed }: SendListRow) =>
  failed ? (sent ? '一部失敗' : '失敗') : (sent ? '送信済み' : '送信結果未記録');

const columns: DataColumn<SendListRow>[] = [
  { id: 'date', label: '日時', type: 'date', value: row => row.sentAt, render: row => formatDate(row.sentAt) },
  { id: 'title', label: '題名', type: 'text', value: row => row.title },
  { id: 'method', label: '送り方', type: 'text', align: 'mark', value: row => row.method },
  { id: 'kind', label: '種類', type: 'text', value: row => row.kind },
  { id: 'count', label: '人数', type: 'number', value: row => row.count },
  { id: 'sent', label: '送信済', type: 'number', value: row => row.sent },
  { id: 'failed', label: '失敗', type: 'number', value: row => row.failed },
  { id: 'status', label: '状態', type: 'text', align: 'mark', value: status },
];

const options = (labels: string[]) => [...new Set(labels)].map(label => ({ label, value: label }));

export default function SendList({ rows, loading }: { rows: SendListRow[]; loading: boolean }) {
  const [selected, setSelected] = useState<string>();
  const detail = rows.find(row => row.id === selected);
  return <>
    <DataTable rows={rows} loading={loading} rowKey={row => row.id} toolbarFilters={['kind', 'method']}
      columns={columns.map(column => column.id === 'kind' || column.id === 'method'
        ? { ...column, filterOptions: options(rows.map(row => String(column.value(row)))) }
        : column)}
      defaultSort={{ id: 'date', direction: 'desc' }} emptyText="直近90日の送信記録はありません。"
      searchPlaceholder="題名・送信内容"
      searchText={row => [row.title, ...row.messages.flatMap(message => message.type === 'text' ? [message.text] : [])].join(' ')}
      onRowClick={row => setSelected(row.id)} />
    {detail && <Modal title={detail.title} onClose={() => setSelected(undefined)}>
      <FormRow label="日時"><FixedValue>{formatDate(detail.sentAt)}</FixedValue></FormRow>
      <FormRow label="送り方"><FixedValue>{detail.method}</FixedValue></FormRow>
      <FormRow label="種類"><FixedValue>{detail.kind}</FixedValue></FormRow>
      {detail.target && <FormRow label="送信先"><FixedValue>{detail.target}</FixedValue></FormRow>}
      <FormRow label="人数"><FixedValue>{detail.count}人（送信済 {detail.sent}・失敗 {detail.failed}）</FixedValue></FormRow>
      <BroadcastRecipients people={detail.recipients} failurePrefix />
      <BroadcastContent messages={detail.messages} />
    </Modal>}
  </>;
}
