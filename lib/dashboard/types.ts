export type DashboardHealth = 'On track' | 'Attention' | 'Critical';
export type DashboardHealthFilter = 'All' | DashboardHealth;

export type DashboardProject = {
  id: string;
  projectId?: string;
  name: string;
  city: string;
  progress: number;
  material: number;
  phase: string;
  finish: string;
  health: DashboardHealth;
  gm: number | null;
};

export type DashboardData = {
  overview?: Awaited<ReturnType<typeof import('./overview').getOverview>>;
  poSummary?: ReturnType<typeof import('@/lib/finance/po-summary').summarizeFinancePo>;
  categoryProjects?: Record<import('./categories').DashboardCategory, string[]>;
  monthlyPo?: import('./po-monthly').MonthlyPoData;
  demoMode: boolean;
  portfolioStatus: Array<{
    label: string;
    value: string;
    note: string;
    tone: 'navy' | 'green' | 'amber' | 'red' | 'slate';
  }>;
  finance: Array<{
    label: string;
    value: string;
    change: string;
    direction: 'up' | 'flat' | 'down';
  }>;
  alerts: Array<{
    title: string;
    count: number;
    detail: string;
    tone: 'red' | 'amber';
  }>;
  mapProjects: Array<{
    id: string;
    city: string;
    project: string;
    latitude: number;
    longitude: number;
    tone: 'green' | 'amber' | 'red';
  }>;
  milestones: Array<{
    day: string;
    month: string;
    label: string;
    meta: string;
    state: 'upcoming' | 'risk';
  }>;
  projects: DashboardProject[];
};
