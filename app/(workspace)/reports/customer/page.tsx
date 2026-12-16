import { requireUser } from '@/lib/auth/require-user';
import { hasFullAccess } from '@/lib/auth/roles';
import {
  getCustomerReport,
  getCustomerReportOptions,
} from '@/lib/reports/customer/queries';
import { customerReportFilterSchema } from '@/lib/reports/customer/validation';
import { CustomerReportInputError } from '@/lib/reports/customer/model';
import type { CustomerReportData } from '@/lib/reports/customer/types';
import { CustomerReportsWorkspace } from '@/components/modules/customer-reports-workspace';
import { ReportTabs } from '@/components/modules/report-tabs';

export const metadata = { title: 'Laporan Progress Customer' };
export const maxDuration = 60;

export default async function CustomerReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    customer?: string | string[];
    projectId?: string | string[];
  }>;
}) {
  const user = await requireUser();
  if (!hasFullAccess(user.role))
    return (
      <p className="p-8">
        Laporan customer hanya dapat dibuat oleh Admin atau Project Manager.
      </p>
    );
  const parsed = customerReportFilterSchema.safeParse(await searchParams);
  const filter = parsed.success ? parsed.data : { customer: '', projectId: '' };
  let options: Awaited<ReturnType<typeof getCustomerReportOptions>> = {
    customerOptions: [],
    projectOptions: [],
  };
  let data: CustomerReportData | null = null;
  let error = parsed.success
    ? undefined
    : 'Filter tidak valid. Pilih customer dan proyek dari daftar yang tersedia.';
  try {
    options = await getCustomerReportOptions(user);
  } catch (cause) {
    if (!(cause instanceof CustomerReportInputError)) throw cause;
    error = cause.message;
  }
  if (!error && parsed.success && filter.customer) {
    try {
      data = await getCustomerReport(user, filter);
    } catch (cause) {
      if (!(cause instanceof CustomerReportInputError)) throw cause;
      error = cause.message;
    }
  } else if (filter.projectId)
    error = 'Pilih satu customer sebelum memilih proyek.';
  // Only the selected customer's project names are serialized into this page.
  const safeOptions = {
    ...options,
    projectOptions: options.projectOptions.filter(
      (project) => project.customer === filter.customer,
    ),
  };
  return (
    <>
      <ReportTabs active="customer" />
      <CustomerReportsWorkspace
        key={`${filter.customer}:${filter.projectId}`}
        data={data ? { ...data, sheets: [] } : null}
        options={safeOptions}
        filter={filter}
        error={error}
      />
    </>
  );
}
