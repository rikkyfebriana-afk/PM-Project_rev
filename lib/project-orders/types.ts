export type ProjectOrderRecord = {
  id: string;
  code: string;
  name: string;
  quantity: string;
  unit: string;
  siteId: string | null;
  siteName: string | null;
  updatedAt: string;
  completedQty: string | null;
  remainingQty: string | null;
  unitLocked: boolean;
  hasBoqBasis: boolean;
};

export type ProjectOrderQuantityRow = {
  phase: string | null;
  targetQty: string | null;
  actualQty: string | null;
  acceptedQty: string | null;
};
