import type { OperationPhase } from '@/lib/operations/validation';
import type { ActionRecord, OperationRecord } from '@/lib/operations/queries';

export const hubTabs = [
  'overview',
  'planning',
  'fabrication',
  'fat',
  'delivery',
  'site-work',
  'documents',
  'history',
] as const;
export type HubTab = (typeof hubTabs)[number];
export type HubPermissions = {
  po: boolean;
  operations: boolean;
  boq: boolean;
  materials: boolean;
  documents: boolean;
  timePlan: boolean;
  teamTargets: boolean;
  finance: boolean;
};
export type HubSite = {
  id: string;
  projectId: string;
  code: string;
  name: string;
  address: string;
  responsible: string;
  notes: string;
  updatedAt: string;
};
export type HubStageTotal = {
  phase: OperationPhase;
  required: boolean;
  targetQty: string;
  actualQty: string;
  acceptedQty: string;
  remainingQty: string;
  complete: boolean;
  records: number;
};
export type HubPackage = {
  id: string;
  projectId: string;
  siteId: string | null;
  code: string;
  name: string;
  unit: string;
  quantity: string;
  serialNumbers: string;
  responsible: string;
  template: string;
  requiredPhases: OperationPhase[];
  plannedStart: string;
  plannedFinish: string;
  notes: string;
  updatedAt: string;
  stages: HubStageTotal[];
};
export type HubOperationDetails = {
  drawingRef: string;
  inspector: string;
  testResult: string;
  carrier: string;
  vehicleNo: string;
  destination: string;
  recipient: string;
  condition: string;
  siteReadiness: string;
  serialNumbers: string;
  blocker: string;
  nextAction: string;
  nextActionDue: string;
  checklist: { title: string; done: boolean }[];
};
export type HubOperation = OperationRecord & {
  packageId: string | null;
  planTaskId: string | null;
  targetQty: string | null;
  actualQty: string | null;
  acceptedQty: string | null;
  plannedStart: string;
  actualStart: string;
  actualFinish: string;
  completedAt: string | null;
  details: HubOperationDetails;
};
export type HubPlanTask = {
  id: string;
  title: string;
  phase: string;
  responsible: string;
  weight: string;
  progressPct: string;
  plannedStart: string;
  plannedFinish: string;
  actualStart: string;
  actualFinish: string;
  predecessorId: string | null;
  operationId: string | null;
};
export type HubDocument = {
  id: string;
  originalName: string;
  category: string;
  milestoneId: string | null;
  createdAt: string;
  sizeBytes: number;
};
export type HubBoq = {
  id: string;
  version: number;
  status: string;
  totalValue: string;
  itemCount: number;
  items: {
    id: string;
    itemNo: string;
    itemCode: string | null;
    description: string;
    itemType: string;
    unit: string;
    quantity: string;
    unitPrice: string;
    lineTotal: string;
  }[];
};
export type ProjectHubData = {
  demoMode: boolean;
  today: string;
  canEdit: boolean;
  permissions: HubPermissions;
  project: {
    id: string;
    code: string;
    name: string;
    clientName: string;
    status: string;
    health: string;
    phase: string;
    progressPct: string;
    timePlanActive: boolean;
    address: string;
    plannedStart: string;
    plannedFinish: string;
    actualFinish: string;
    projectManagerName: string;
    updatedAt: string;
  };
  po: null | {
    number: string;
    status: string;
    value: string;
    tax: string;
    date: string;
    delivery: string;
  };
  finance: null | {
    budgetValue: string;
    actualCost: string;
    forecastCost: string;
  };
  sites: HubSite[];
  packages: HubPackage[];
  operations: HubOperation[];
  actions: ActionRecord[];
  documents: HubDocument[];
  tasks: HubPlanTask[];
  dailyTargets: {
    id: string;
    title: string;
    pic: string;
    scheduledDate: string;
    status: string;
    targetQty: string;
    actualQty: string;
    unit: string;
  }[];
  boqs: HubBoq[];
  materials: {
    id: string;
    code: string;
    description: string;
    unit: string;
    requiredQty: string;
    receivedQty: string;
    installedQty: string;
    warehouseIssuedQty: string;
    status: string;
  }[];
  history: {
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
    actor: string;
    summary: string;
  }[];
  metrics: {
    sites: number;
    packages: number;
    openActions: number;
    overdueOperations: number;
    completedOperations: number;
    totalOperations: number;
  };
  nextActions: {
    id: string;
    title: string;
    responsible: string;
    dueDate: string;
    source: string;
    href: string;
  }[];
  closeReadiness: { ready: boolean; checked: boolean; reasons: string[] };
};
