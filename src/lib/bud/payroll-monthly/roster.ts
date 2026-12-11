export type PayrollRosterStatus = { is_active: boolean; termination_date: string | null };

export function onPayrollRoster(employee: PayrollRosterStatus, month: string) {
  return employee.is_active === true || Boolean(employee.termination_date && employee.termination_date > month);
}
