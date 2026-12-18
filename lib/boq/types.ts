import type {
  BoqOrderAllocationInput,
  BoqOrderAllocationSnapshot,
} from './order-basis';
export const BOQ_ALLOWED_EXTENSIONS = ['.xlsx', '.csv'] as const;

export const BOQ_MAX_FILE_SIZE = 5 * 1024 * 1024;
export const MAX_BOQ_IMPORT_ROWS = 1_000;

export const boqStatuses = ['DRAFT', 'APPROVED', 'SUPERSEDED'] as const;
export const boqItemTypes = ['MATERIAL', 'SERVICE', 'OTHER'] as const;

export type BoqStatusValue = (typeof boqStatuses)[number];
export type BoqItemTypeValue = (typeof boqItemTypes)[number];

export type BoqImportField =
  | 'projectId'
  | 'fileName'
  | 'sheetName'
  | 'itemNo'
  | 'itemCode'
  | 'itemType'
  | 'description'
  | 'unit'
  | 'quantity'
  | 'unitPrice'
  | 'rows';

export type BoqImportRowInput = {
  itemNo: string;
  itemCode: string | null;
  itemType: BoqItemTypeValue;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  quantityBasis?: 'TOTAL' | 'PER_ORDER_UNIT';
  orderAllocations?: BoqOrderAllocationInput[];
};

export type BoqImportPayload = {
  projectId: string;
  fileName: string;
  sheetName: string;
  rows: BoqImportRowInput[];
};

export type BoqImportCommitRequest = {
  projectId: string;
  documentId: string;
  sheetName: string;
};

export type BoqImportIssue = {
  /** One-based position in the normalized payload. Omitted for import metadata. */
  row?: number;
  field: BoqImportField;
  message: string;
};

export type BoqImportResult = {
  id: string;
  version: number;
  itemCount: number;
  totalValue: string;
};

export type BoqImportActionState =
  | {
      status: 'success' | 'duplicate';
      message: string;
      boq: BoqImportResult;
    }
  | {
      status: 'error';
      message: string;
      issues?: BoqImportIssue[];
    };

export type BoqApprovalResult = {
  id: string;
  version: number;
  createdMaterials: number;
  updatedMaterials: number;
  deactivatedMaterials: number;
  budgetValue: string;
  previousBudgetValue: string;
};

export type BoqApprovalActionState =
  | {
      status: 'success';
      message: string;
      approval: BoqApprovalResult;
    }
  | {
      status: 'conflict' | 'error';
      message: string;
      issues?: string[];
    };

export type BoqApprovalPayload = {
  boqId: string;
  expectedApprovedBoqId: string | null;
};

export type BoqWorkspaceProject = {
  id: string;
  code: string;
  name: string;
  clientName: string | null;
  canEdit: boolean;
  orders: {
    id: string;
    code: string;
    name: string;
    quantity: string;
    unit: string;
    siteName: string | null;
  }[];
};

export type BoqWorkspaceRevision = {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  version: number;
  status: BoqStatusValue;
  sourceFileName: string | null;
  sourceSheetName: string | null;
  itemCount: number;
  totalValue: string;
  createdAt: string;
  approvedAt: string | null;
  approvedByName: string | null;
};

export type BoqWorkspaceData = {
  demoMode: boolean;
  canApprove: boolean;
  projects: BoqWorkspaceProject[];
  boqs: BoqWorkspaceRevision[];
  costing: BoqProjectCosting | null;
  metrics: {
    versions: number;
    approved: number;
    drafts: number;
    items: number;
    totalValue: string;
  };
};

export type BoqCostItem = {
  id: string;
  itemNo: string;
  itemCode: string | null;
  itemType: BoqItemTypeValue;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  receivedQty: string | null;
  installedQty: string | null;
  warehouseIssuedQty: string | null;
  quantityBasis: 'TOTAL' | 'PER_ORDER_UNIT';
  orderAllocations: BoqOrderAllocationSnapshot[];
  orderBasisStale: boolean;
};

export type BoqProjectCosting = {
  projectId: string;
  projectUpdatedAt: string;
  /** Stored Finance budget; withheld when the account lacks FINANCE access. */
  projectBudgetValue: string | null;
  approvedBoqId: string | null;
  approvedVersion: number | null;
  approvedTotalValue: string | null;
  /** Approved BoQ total minus the stored project budget. */
  differenceValue: string | null;
  latestVersion: number;
  staleOrderItemCount: number;
  revision: {
    id: string;
    version: number;
    status: BoqStatusValue;
    totalValue: string;
    subtotals: Record<BoqItemTypeValue, string>;
    zeroHppCount: number;
    items: BoqCostItem[];
  } | null;
};

/** Removal always creates a separate correction Draft; the source stays intact. */
export type BoqRemovalPayload = {
  reason: string;
  confirm: 'yes';
  requestId: string;
} & (
  | {
      boqId: string;
      itemId: string;
      expectedLatestVersion: number;
    }
  | {
      materialId: string;
      expectedMaterialUpdatedAt: string;
    }
);

export type BoqRemovalActionState =
  | {
      status: 'success' | 'duplicate';
      message: string;
      boq: BoqImportResult;
      reviewUrl: string;
    }
  | {
      status: 'conflict' | 'error';
      message: string;
    };
