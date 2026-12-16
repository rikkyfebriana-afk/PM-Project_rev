export type BoardFilter = { year: number; projectId: string };
export type BoardTone = 'neutral' | 'positive' | 'warning' | 'critical';
export type BoardMetric = {
  label: string;
  value: string;
  note: string;
  tone?: BoardTone;
};
export type BoardChart = {
  kind: 'bar' | 'line';
  title: string;
  unit: string;
  labels: string[];
  series: { name: string; values: number[]; color?: string }[];
};
export type BoardSlide = {
  id: string;
  section: string;
  kicker: string;
  title: string;
  takeaway: string;
  variant: 'cover' | 'metrics' | 'chart' | 'table' | 'decisions';
  metrics: BoardMetric[];
  chart?: BoardChart;
  table?: {
    columns: string[];
    rows: string[][];
    /** Positive relative widths, shared by web, PDF, and PowerPoint tables. */
    columnWeights?: number[];
  };
  notes: string[];
};
export type BoardColumn = {
  label: string;
  kind?: 'money' | 'number' | 'date';
  width: number;
};
export type BoardSheet = {
  title: string;
  columns: BoardColumn[];
  rows: (string | number | null)[][];
};
export type BoardSummary = {
  projects: number;
  activeProjects: number;
  confirmedPoCount: number;
  confirmedPoValue: string;
  budget: string;
  actual: string;
  forecast: string;
  forecastMarginPct: number | null;
  forecastCoverageCount: number;
  forecastCoveragePoValue: string;
  invoiceBilled: string;
  invoicePaid: string;
  invoiceBalance: string;
  invoiceOverdue: string;
  openActions: number;
  overdueTasks: number;
  lowStockItems: number | null;
};
export type BoardReportData = {
  companyName: string;
  generatedAt: string;
  today: string;
  year: number;
  scopeLabel: string;
  projectId: string;
  demoMode: boolean;
  projectOptions: { id: string; code: string; name: string }[];
  slides: BoardSlide[];
  sheets: BoardSheet[];
  summary: BoardSummary;
  warnings: string[];
};

/** Shared presentation content without the internal BOD financial summary. */
export type ReportPresentationData = Pick<
  BoardReportData,
  | 'companyName'
  | 'generatedAt'
  | 'today'
  | 'year'
  | 'scopeLabel'
  | 'projectId'
  | 'demoMode'
  | 'projectOptions'
  | 'slides'
  | 'sheets'
  | 'warnings'
> & { audience?: 'customer' };

/** Normalized snapshot fields: date-only YYYY-MM-DD, decimal values as exact strings. */
export type BoardRecord = Record<string, string | number | boolean | null>;
export type BoardProject = {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  status: string;
  health: string;
  phase: string;
  progressPct: string;
  poValue: string;
  budgetValue: string;
  actualCost: string;
  forecastCost: string;
  customerPoNumber: string | null;
  customerPoStatus: string;
  customerPoDate: string | null;
  customerPoCompletedDate: string | null;
  customerPoDelivery: string | null;
  customerPoTax: string;
  plannedStart: string | null;
  plannedFinish: string | null;
  actualFinish: string | null;
  manager: string;
  timePlanActive: boolean;
  createdAt: string;
  deletedAt: string | null;
};
export type BoardInvoice = {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  clientName?: string | null;
  projectDeletedAt: string | null;
  customerPoNumber: string | null;
  number: string;
  description: string;
  issueDate: string;
  dueDate: string;
  sentDate: string | null;
  amount: string;
  voidedAt: string | null;
};
export type BoardPayment = {
  id: string;
  invoiceId: string;
  amount: string;
  paidDate: string;
  reference: string;
  actor: string;
  voidedAt: string | null;
};
export type BoardQuotation = {
  id: string;
  number: string;
  title: string;
  clientName: string;
  value: string;
  status: string;
  issuedDate: string;
  sentDate: string | null;
  validUntil: string | null;
  followUpDate: string | null;
  pic: string;
  projects: {
    id: string;
    code: string;
    name?: string;
    customerPoNumber: string | null;
    customerPoStatus: string;
    poValue: string;
    deletedAt: string | null;
  }[];
};
export type BoardSource = {
  projects: BoardProject[];
  invoices: BoardInvoice[];
  payments: BoardPayment[];
  quotations: BoardQuotation[];
  boqs: BoardRecord[];
  boqItems: BoardRecord[];
  materials: BoardRecord[];
  sites: BoardRecord[];
  packages: BoardRecord[];
  milestones: BoardRecord[];
  tasks: BoardRecord[];
  dailyTargets: BoardRecord[];
  actions: BoardRecord[];
  warehouse: BoardRecord[];
  orders: BoardRecord[];
  movements: BoardRecord[];
  costs: BoardRecord[];
  documents: BoardRecord[];
};
export type BoardModelContext = {
  generatedAt: string;
  today: string;
  filter: BoardFilter;
  demoMode?: boolean;
  companyName?: string;
};
