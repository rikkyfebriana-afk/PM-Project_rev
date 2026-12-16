import type { ReportPresentationData } from '../board/types.ts';

export type CustomerReportFilter = { customer: string; projectId: string };
export type CustomerReportSummary = {
  projects: number;
  openPo: number;
  inProgressPo: number;
  closedPo: number;
  doneProjects: number;
  ongoingProjects: number;
  overdueProjects: number;
};
export type CustomerReportData = ReportPresentationData & {
  audience: 'customer';
  customer: string;
  customerOptions: string[];
  summary: CustomerReportSummary;
};

/** An explicit customer-safe projection, never a complete Project or BOD record. */
export type CustomerReportProject = {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  status: string;
  phase: string;
  progressPct: string;
  timePlanActive: boolean;
  customerPoNumber: string | null;
  customerPoStatus: string;
  customerPoDate: string | null;
  customerPoCompletedDate: string | null;
  customerPoDelivery: string | null;
  plannedStart: string | null;
  plannedFinish: string | null;
  actualFinish: string | null;
  updatedAt: string;
  deletedAt?: string | null;
};
export type CustomerReportTask = {
  id: string;
  projectId: string;
  title: string;
  phase: string;
  weight: string;
  progressPct: string;
  plannedFinish: string;
  actualFinish: string | null;
  archivedAt: string | null;
};
export type CustomerReportMilestone = {
  projectId: string;
  title: string;
  phase: string | null;
  plannedDate: string;
  completedAt: string | null;
  progressPct: string;
  status: string;
};
export type CustomerReportSource = {
  projects: CustomerReportProject[];
  tasks: CustomerReportTask[];
  milestones: CustomerReportMilestone[];
};
export type CustomerReportContext = {
  filter: CustomerReportFilter;
  today: string;
  generatedAt: string;
  demoMode?: boolean;
  companyName?: string;
};
