import { statusOf, type Employee, type Member, type Tag } from './tags';

export type Contact = { key: string; employee_id?: string | null; label: string; url: string; updated_at: string; updated_by: string | null };
export const menuGroups = ['guest', 'telema', 'koizumi', 'ishihara', 'miyanaga', 'nhk', 'kanden', 'office'] as const;
export type MenuGroup = typeof menuGroups[number];
export const groupLabels: Record<MenuGroup, string> = { guest: '従業員以外の方', telema: 'ブロードバンド事業・新人チーム・チームなしのアルバイト', koizumi: 'ブロードバンド事業・小泉チーム', ishihara: 'ブロードバンド事業・石原チーム', miyanaga: 'ブロードバンド事業・宮永チーム', nhk: 'NHK派遣事業', kanden: '関西電力事業', office: 'ブロードバンド事業・チームなし（アルバイト以外）' };
export function menuGroup(e: Employee, tags: Tag[], members: Member[]): MenuGroup {
  if (!e.line_user_id || e.line_link_source === 'unfollowed' || statusOf(e) === '退職') return 'guest';
  const own = tags.filter(t => members.some(m => m.employee_id === e.employee_id && m.tag_id === t.id));
  return employeeMenuGroup(e.employment_type, own);
}
export function employeeMenuGroup(employmentType: string, own: Pick<Tag, 'kind' | 'name'>[]): MenuGroup {
  if (own.some(t => t.kind === 'business' && t.name === 'ブロードバンド事業')) {
    if (own.some(t => t.kind === 'team' && t.name === '小泉チーム')) return 'koizumi';
    if (own.some(t => t.kind === 'team' && t.name === '石原チーム')) return 'ishihara';
    if (own.some(t => t.kind === 'team' && t.name === '宮永チーム')) return 'miyanaga';
    if (!own.some(t => t.kind === 'team') && employmentType !== 'アルバイト') return 'office';
    return 'telema';
  }
  if (own.some(t => t.kind === 'business' && t.name === 'NHK派遣事業')) return 'nhk';
  if (own.some(t => t.kind === 'business' && t.name === '関西電力事業')) return 'kanden';
  // 事業の無い人（業務委託・役員・タグ付け前）は従業員以外の方と同じメニュー。
  return 'guest';
}
export function menuContactKey(group: MenuGroup) {
  if (group === 'koizumi') return 'team:小泉チーム';
  if (group === 'ishihara') return 'team:石原チーム';
  return group === 'nhk' || group === 'kanden' || group === 'office' ? group : 'miyanaga';
}
function menuContact(key: string, contacts: Contact[]) {
  return contacts.find(c => c.key === key && c.url) ||
    (key !== 'guest_home' ? contacts.find(c => c.key === 'miyanaga') : undefined);
}
export type LeaderContact = { name: string; url: string };
export function menuLeader(group: MenuGroup, contacts: Contact[]): LeaderContact | null {
  const contact = menuContact(menuContactKey(group), contacts);
  return contact?.label && contact.url && validContactUrl(contact.key, contact.url)
    ? { name: contact.label, url: contact.url } : null;
}
export function validContactUrl(key: string, url: string) {
  if (!url) return true;
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && (key === 'guest_home' || (url.startsWith('https://line.me/') && u.hostname === 'line.me')); } catch { return false; }
}
type Action = { type: 'message'; text: string } | { type: 'uri'; uri: string };
export function menuSecondaryContactKey(group: MenuGroup) {
  if (group === 'miyanaga') return 'team:石原チーム';
  if (group === 'koizumi' || group === 'ishihara') return 'miyanaga';
}
export function menuDefinition(group: MenuGroup, contacts: Contact[], liffId?: string, formsId = process.env.NEXT_PUBLIC_LIFF_FORMS_ID) {
  const message = (text: string): Action => ({ type: 'message', text });
  const contact = (key: string): Action => {
    const url = menuContact(key, contacts)?.url;
    return url && validContactUrl(key, url) ? { type: 'uri', uri: url } : message('準備中');
  };
  const secondaryContactKey = menuSecondaryContactKey(group);
  const four = !!secondaryContactKey;
  const guest = group === 'guest';
  // 右下はもう一方のチームのリーダーなので、見出しを「マネージャー」ではなくそのチーム名にした絵を使う（宮永チーム→「石原チーム」・石原チーム→「宮永チーム」）。
  const image = guest ? 'guest_1' : group === 'miyanaga' ? 'employee_4_miyanaga' : group === 'ishihara' ? 'employee_4_ishihara' : four ? 'employee_4_base' : 'employee_3_base';
  // 従業員以外の方のメニューに会社のホームページなど法人が分かるものは載せない（2026-10-29 東海林さん）。
  const actions: Action[] = guest ? [message('お問い合わせ')] : [
    formsId ? { type: 'uri', uri: 'https://liff.line.me/' + formsId } : message('申告フォーム'), liffId ? { type: 'uri', uri: 'https://liff.line.me/' + liffId } : message('シフト'),
    contact(menuContactKey(group)),
    ...(secondaryContactKey ? [contact(secondaryContactKey)] : []),
  ];
  const columns = four ? 2 : actions.length;
  const xs = Array.from({ length: columns + 1 }, (_, i) => Math.round(i * 2500 / columns));
  return { image, body: { size: { width: 2500, height: four ? 1686 : 843 }, selected: true, name: 'Garden ' + group, chatBarText: 'メニュー', areas: actions.map((action, i) => ({ bounds: { x: xs[i % columns], y: Math.floor(i / columns) * 843, width: xs[i % columns + 1] - xs[i % columns], height: 843 }, action })) } };
}

export const roleLabels: Record<string, string> = {
  miyanaga: '宮永チームのリーダー', 'team:小泉チーム': '小泉チームのリーダー', 'team:石原チーム': '石原チームのリーダー', nhk: 'NHK派遣事業の担当', kanden: '関西電力事業の担当', office: '事務の担当',
};
export const contactName = (name: string) => name.trim().replace(/[\s　]+/g, ' ');
export function resolveContacts(roles: Contact[], employees: Employee[]): Contact[] {
  return roles.map(role => {
    if (role.key === 'guest_home') return role;
    const person = employees.find(e => e.employee_id === role.employee_id && statusOf(e) === '在籍中');
    return {...role, label: person ? contactName(person.name) : '', url: person?.line_contact_url || ''};
  });
}
export function contactRows(employees: Employee[], roles: Contact[]): Contact[] {
  return [...employees.filter(e => statusOf(e) === '在籍中' && e.line_contact_url).map(e => ({key: e.employee_id, employee_id: e.employee_id, label: contactName(e.name), url: e.line_contact_url!, updated_at: '', updated_by: null}))];
}
export function menuImageLabels(group: MenuGroup, contacts: Contact[]) {
  if (group === 'guest') return [];
  const surname = (key: string) => contactName(menuContact(key, contacts)?.label || '').split(' ')[0];
  const label = (key: string, x: number, y: number, size: number) => ({text: surname(key) ? surname(key) + 'さんに連絡' : '準備中', x, y, size});
  const secondaryContactKey = menuSecondaryContactKey(group);
  if (secondaryContactKey) return [label(menuContactKey(group),625,1483,58),label(secondaryContactKey,1875,1483,58)];
  return [label(menuContactKey(group),2083,640,46)];
}
