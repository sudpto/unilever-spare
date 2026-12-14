export interface MasterPart {
  id: string;
  partCode: string;
  partName: string;
  uom: string;
  machineLine: string;
  binLocation: string;
  category: string;
}

export interface MasterColumnMapping {
  partCode: string;
  partName: string;
  uom: string;
  machineLine: string;
  binLocation: string;
  category: string;
}

export type MatchConfidence = 'exact' | 'fuzzy' | 'unmatched';
export type TransactionType = 'Issue' | 'Receipt' | 'Return' | 'Stocktake' | 'Unknown';

export interface RegisterEntry {
  id: string;
  pageId: string;
  pageName: string;
  rowNumber: number;
  entryDate: string;
  transactionType: TransactionType;
  rawHandwrittenCode: string;
  rawHandwrittenPart: string;
  rawHandwrittenMachine: string;
  matchedMasterCode: string;
  matchedMasterName: string;
  matchConfidence: MatchConfidence;
  matchReason: string;
  quantity: number;
  uom: string;
  binLocation: string;
  machineOrLine: string;
  issuedToOrRemarks: string;
  needsReview: boolean;
  reviewNote: string;
  verified: boolean;
}

export interface PageMetadata {
  registerTitle: string;
  dateRangeOrHeader: string;
  departmentOrLine: string;
  pageNumber: string;
}

export type PageStatus = 'pending' | 'extracting' | 'ready' | 'verified' | 'error';

export interface RegisterPage {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  status: PageStatus;
  errorMessage?: string;
  metadata?: PageMetadata;
  entries: RegisterEntry[];
  extractedAt?: string;
}

export type AppView = 'workspace' | 'master' | 'export';
