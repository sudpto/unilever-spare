import React, {useMemo, useRef, useState} from 'react';
import {
  Camera,
  Check,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  ImagePlus,
  Play,
  Plus,
  RotateCw,
  Search,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  MasterPart,
  RegisterEntry,
  RegisterPage,
  TransactionType,
} from '../types';
import {MasterPartPicker} from './MasterPartPicker';
import {PdfSplitProgress} from '../utils/pdf';

interface RegisterWorkspaceProps {
  pages: RegisterPage[];
  selectedPageId: string | null;
  masterParts: MasterPart[];
  masterFileName: string;
  strictMasterMode: boolean;
  pdfSplitProgress: PdfSplitProgress | null;
  pdfSplitError: string | null;
  onDismissPdfError: () => void;
  onSelectPage: (pageId: string) => void;
  onUploadPages: (files: FileList | File[]) => void;
  onOpenCamera: () => void;
  onOpenDrive: () => void;
  onDeletePage: (pageId: string) => void;
  onExtractPage: (pageId: string) => void;
  onExtractAllPending: () => void;
  onUpdateEntry: (pageId: string, entryId: string, patch: Partial<RegisterEntry>) => void;
  onAddEntry: (pageId: string) => void;
  onDeleteEntry: (pageId: string, entryId: string) => void;
  onVerifyAllPageEntries: (pageId: string) => void;
  onGoToMaster: () => void;
}

type RowFilter = 'all' | 'review' | 'matched' | 'unmatched';

export function RegisterWorkspace({
  pages,
  selectedPageId,
  masterParts,
  masterFileName,
  strictMasterMode,
  pdfSplitProgress,
  pdfSplitError,
  onDismissPdfError,
  onSelectPage,
  onUploadPages,
  onOpenCamera,
  onOpenDrive,
  onDeletePage,
  onExtractPage,
  onExtractAllPending,
  onUpdateEntry,
  onAddEntry,
  onDeleteEntry,
  onVerifyAllPageEntries,
  onGoToMaster,
}: RegisterWorkspaceProps) {
  const pageInputRef = useRef<HTMLInputElement>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const selectedPage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) ?? pages[0] ?? null,
    [pages, selectedPageId],
  );

  const pendingCount = useMemo(
    () => pages.filter((p) => p.status === 'pending' || p.status === 'error').length,
    [pages],
  );

  const filteredEntries = useMemo(() => {
    if (!selectedPage) return [];
    const q = searchQuery.trim().toLowerCase();
    return selectedPage.entries.filter((entry) => {
      if (rowFilter === 'review' && !entry.needsReview && entry.verified) return false;
      if (rowFilter === 'matched' && entry.matchConfidence === 'unmatched') return false;
      if (rowFilter === 'unmatched' && entry.matchConfidence !== 'unmatched') return false;
      if (!q) return true;
      return (
        entry.matchedMasterCode.toLowerCase().includes(q) ||
        entry.matchedMasterName.toLowerCase().includes(q) ||
        entry.rawHandwrittenPart.toLowerCase().includes(q) ||
        entry.rawHandwrittenCode.toLowerCase().includes(q) ||
        entry.machineOrLine.toLowerCase().includes(q) ||
        entry.issuedToOrRemarks.toLowerCase().includes(q)
      );
    });
  }, [selectedPage, rowFilter, searchQuery]);

  const pageStats = useMemo(() => {
    if (!selectedPage) return {total: 0, verified: 0, needsReview: 0, unmatched: 0};
    const entries = selectedPage.entries;
    return {
      total: entries.length,
      verified: entries.filter((e) => e.verified).length,
      needsReview: entries.filter((e) => e.needsReview && !e.verified).length,
      unmatched: entries.filter((e) => e.matchConfidence === 'unmatched').length,
    };
  }, [selectedPage]);

  const handleSelectMasterPart = (entryId: string, part: MasterPart | null) => {
    if (!selectedPage) return;
    if (!part) {
      onUpdateEntry(selectedPage.id, entryId, {
        matchedMasterCode: '',
        matchedMasterName: '',
        matchConfidence: 'unmatched',
        matchReason: 'Cleared by reviewer',
        needsReview: true,
        verified: false,
      });
      return;
    }
    onUpdateEntry(selectedPage.id, entryId, {
      matchedMasterCode: part.partCode,
      matchedMasterName: part.partName,
      uom: part.uom || undefined,
      binLocation: part.binLocation || undefined,
      machineOrLine: part.machineLine || undefined,
      matchConfidence: 'exact',
      matchReason: 'Manually selected from Spare Master',
      needsReview: false,
      reviewNote: '',
      verified: true,
    });
  };

  return (
    <div className="flex min-h-[calc(100vh-57px)] flex-col lg:flex-row">
      {/* Left Sidebar: Spare Master summary + Register Pages Queue */}
      <aside className="w-full shrink-0 border-b border-slate-200 bg-white lg:w-[272px] lg:border-b-0 lg:border-r">
        <div className="border-b border-slate-200 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Spare Master Constraint
            </span>
            <button
              type="button"
              onClick={onGoToMaster}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              {masterParts.length > 0 ? 'Manage' : 'Upload Excel'}
            </button>
          </div>
          {masterParts.length > 0 ? (
            <div className="mt-1.5 text-xs text-slate-600 space-y-0.5">
              <div className="truncate font-medium text-slate-800">{masterFileName}</div>
              <div className="tabular-nums text-[11px] text-slate-500">
                {masterParts.length} parts · {strictMasterMode ? 'Strict mode' : 'Open + Match'}
              </div>
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] text-amber-700">
              No Spare Master loaded yet. Upload your Excel file to constrain part matching.
            </p>
          )}
        </div>

        <div className="p-4 space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                Register Pages ({pages.length})
              </span>
              <button
                type="button"
                onClick={() => pageInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <ImagePlus className="h-3 w-3" />
                Add
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onOpenCamera}
                title="Photograph register pages with camera"
                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Camera className="h-3 w-3" />
                Camera
              </button>
              <button
                type="button"
                onClick={onOpenDrive}
                title="Import register pages from Google Drive folder"
                className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <FolderOpen className="h-3 w-3" />
                Drive
              </button>
            </div>
          </div>
            <input
              ref={pageInputRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadPages(e.target.files);
                }
                e.target.value = '';
              }}
            />

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={onExtractAllPending}
              className="flex w-full items-center justify-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 transition-colors"
            >
              <Play className="h-3 w-3" />
              Extract {pendingCount} Pending Page{pendingCount > 1 ? 's' : ''}
            </button>
          )}

          <div className="space-y-1 max-h-[520px] overflow-y-auto">
            {pages.map((page) => {
              const isSelected = selectedPage?.id === page.id;
              const statusLabel =
                page.status === 'pending'
                  ? 'Pending'
                  : page.status === 'extracting'
                    ? 'Extracting...'
                    : page.status === 'verified'
                      ? 'Verified'
                      : page.status === 'error'
                        ? 'Error'
                        : 'Needs Review';
              const statusColor =
                page.status === 'verified'
                  ? 'text-emerald-700'
                  : page.status === 'error'
                    ? 'text-red-700'
                    : page.status === 'extracting'
                      ? 'text-blue-700'
                      : 'text-slate-600';

              return (
                <div
                  key={page.id}
                  onClick={() => onSelectPage(page.id)}
                  className={`group flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-slate-900">
                      {page.fileName}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                      <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
                      {page.entries.length > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="tabular-nums text-slate-500">
                            {page.entries.length} rows
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeletePage(page.id);
                    }}
                    title="Remove page"
                    className="opacity-0 group-hover:opacity-100 rounded p-1 text-slate-400 hover:bg-slate-200/70 hover:text-red-600 transition-opacity"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {pages.length === 0 && (
              <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                No register pages uploaded yet.
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Split-Pane Inspection & Editing Canvas */}
      <main
        className="flex-1 min-w-0 bg-slate-50"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            onUploadPages(e.dataTransfer.files);
          }
        }}
      >
        {pdfSplitProgress && (
          <div className="border-b border-blue-200 bg-blue-50 px-5 py-3">
            <div className="flex items-center justify-between gap-4 text-xs text-blue-900">
              <span className="truncate font-medium">
                Extracting page images from {pdfSplitProgress.fileName}…
              </span>
              <span className="font-mono tabular-nums shrink-0">
                {pdfSplitProgress.currentPage} / {pdfSplitProgress.totalPages}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-blue-200/70">
              <div
                className="h-full bg-blue-700 transition-all duration-150"
                style={{
                  width: `${Math.round(
                    (pdfSplitProgress.currentPage /
                      Math.max(1, pdfSplitProgress.totalPages)) *
                      100,
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {pdfSplitError && (
          <div className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            <span>{pdfSplitError}</span>
            <button
              type="button"
              onClick={onDismissPdfError}
              className="font-medium underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {!selectedPage ? (
          <div className="mx-auto max-w-3xl px-6 py-16">
            <div
              className={`rounded-lg border border-dashed bg-white p-10 text-center transition-colors ${
                isDragging ? 'border-blue-600 bg-blue-50/40' : 'border-slate-300'
              }`}
            >
              <h1 className="text-xl font-semibold text-slate-900">
                Digitize Legacy Handwritten Spare Parts Registers
              </h1>
              <p className="mt-2 text-sm text-slate-600 max-w-xl mx-auto">
                Upload your Spare Master Excel file first to constrain part matching, then drop
                photos or PDF scans of your handwritten register pages to inspect and export a
                clean digital workbook.
              </p>

              <div className="mt-8 grid grid-cols-1 gap-4 text-left sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-semibold text-slate-500">
                      01. Master Catalog
                    </div>
                    <h2 className="mt-1 text-sm font-semibold text-slate-900">
                      {masterParts.length > 0
                        ? `${masterParts.length} Master Parts Loaded`
                        : 'Upload Spare Master Excel'}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      {masterParts.length > 0
                        ? `Active file: ${masterFileName}`
                        : 'Import .xlsx, .xls, or .csv so AI maps handwritten lines strictly to your approved part codes.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onGoToMaster}
                    className="mt-4 inline-flex items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {masterParts.length > 0 ? 'Review Master Catalog' : 'Upload Spare Master'}
                  </button>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-semibold text-slate-500">
                      02. Handwritten Pages
                    </div>
                    <h2 className="mt-1 text-sm font-semibold text-slate-900">
                      Upload Register Scans or Photos
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Supports JPG, PNG, WebP, and multi-page PDFs (automatically split into
                      individual page images and sent one by one).
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => pageInputRef.current?.click()}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                      Upload Scans
                    </button>
                    <button
                      type="button"
                      onClick={onOpenCamera}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Use Camera
                    </button>
                    <button
                      type="button"
                      onClick={onOpenDrive}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Import from Google Drive Folder
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col">
            {/* Page Header Bar */}
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-sm font-semibold text-slate-900">
                    {selectedPage.fileName}
                  </h1>
                  {selectedPage.metadata?.registerTitle && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="truncate text-xs text-slate-600">
                        {selectedPage.metadata.registerTitle}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                  <span>{pageStats.total} rows</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700">{pageStats.verified} verified</span>
                  {pageStats.needsReview > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-700">
                        {pageStats.needsReview} needs review
                      </span>
                    </>
                  )}
                  {pageStats.unmatched > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-700">{pageStats.unmatched} unmatched</span>
                    </>
                  )}
                  {selectedPage.metadata?.departmentOrLine && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{selectedPage.metadata.departmentOrLine}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onExtractPage(selectedPage.id)}
                  disabled={selectedPage.status === 'extracting'}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" />
                  {selectedPage.status === 'extracting'
                    ? 'Extracting...'
                    : selectedPage.entries.length > 0
                      ? 'Re-extract Page'
                      : 'Extract Rows'}
                </button>
                {selectedPage.entries.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAddEntry(selectedPage.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Row
                    </button>
                    <button
                      type="button"
                      onClick={() => onVerifyAllPageEntries(selectedPage.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Verify All
                    </button>
                  </>
                )}
              </div>
            </div>

            {selectedPage.status === 'error' && selectedPage.errorMessage && (
              <div className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                Extraction error: {selectedPage.errorMessage}
              </div>
            )}

            {/* Split Pane: Image Viewer (Left) + Editable Grid (Right) */}
            <div className="grid flex-1 grid-cols-1 xl:grid-cols-12 min-h-0">
              {/* Document / Photo Viewer */}
              <div className="flex flex-col border-b border-slate-200 bg-slate-100 xl:col-span-5 xl:border-b-0 xl:border-r">
                <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2">
                  <span className="text-xs font-medium text-slate-700">
                    Original Register Scan
                  </span>
                  {selectedPage.mimeType !== 'application/pdf' && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                        title="Zoom out"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-11 text-center font-mono text-[11px] text-slate-600 tabular-nums">
                        {Math.round(zoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                        title="Zoom in"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRotation((r) => (r + 90) % 360)}
                        title="Rotate 90°"
                        className="rounded p-1 text-slate-600 hover:bg-slate-100"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative flex-1 overflow-auto p-4 min-h-[380px] max-h-[75vh]">
                  {selectedPage.mimeType === 'application/pdf' ? (
                    <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded border border-slate-200 bg-white p-4">
                      <embed
                        src={selectedPage.dataUrl}
                        type="application/pdf"
                        className="h-[540px] w-full rounded"
                      />
                      <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                        <FileText className="h-3.5 w-3.5" />
                        <span>{selectedPage.fileName}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex min-h-full items-center justify-center">
                      <img
                        src={selectedPage.dataUrl}
                        alt={`Handwritten register page ${selectedPage.fileName}`}
                        referrerPolicy="no-referrer"
                        style={{
                          transform: `scale(${zoom}) rotate(${rotation}deg)`,
                          transformOrigin: 'center center',
                        }}
                        className="max-w-full rounded border border-slate-200 bg-white shadow-sm transition-transform duration-150"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Editable Spreadsheet Grid */}
              <div className="flex flex-col bg-white xl:col-span-7 min-w-0">
                <div className="flex flex-col gap-2 border-b border-slate-200 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-1 rounded-md bg-slate-100 p-0.5">
                    {(
                      [
                        {id: 'all', label: 'All'},
                        {id: 'review', label: 'Needs Review'},
                        {id: 'matched', label: 'Matched'},
                        {id: 'unmatched', label: 'Unmatched'},
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRowFilter(tab.id)}
                        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          rowFilter === tab.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter rows..."
                      className="w-full sm:w-48 rounded-md border border-slate-300 bg-white py-1 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                {selectedPage.status === 'extracting' ? (
                  <div className="p-4 space-y-2">
                    {Array.from({length: 7}).map((_, idx) => (
                      <div
                        key={idx}
                        className="h-10 w-full animate-pulse rounded bg-slate-100"
                      />
                    ))}
                  </div>
                ) : selectedPage.entries.length === 0 ? (
                  <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Ready to extract handwritten rows
                    </h2>
                    <p className="mt-1 text-xs text-slate-600 max-w-md">
                      {masterParts.length > 0
                        ? `Gemini will transcribe each row and match against your ${masterParts.length} Spare Master parts.`
                        : 'No Spare Master uploaded yet — extraction will transcribe raw handwritten parts so you can match them later.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => onExtractPage(selectedPage.id)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Extract Register Rows
                    </button>
                  </div>
                ) : (
                  <div className="flex-1 overflow-auto max-h-[75vh]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-20 border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="w-14 px-3 py-2 font-semibold">#</th>
                          <th className="w-24 px-2 py-2 font-semibold">Date</th>
                          <th className="w-24 px-2 py-2 font-semibold">Type</th>
                          <th className="px-2 py-2 font-semibold">
                            Master Part & Written Text
                          </th>
                          <th className="w-20 px-2 py-2 text-right font-semibold">Qty</th>
                          <th className="w-16 px-2 py-2 font-semibold">UOM</th>
                          <th className="w-32 px-2 py-2 font-semibold">Machine / Bin</th>
                          <th className="w-28 px-2 py-2 font-semibold">Status</th>
                          <th className="w-16 px-2 py-2 text-right font-semibold"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredEntries.map((entry) => (
                          <React.Fragment key={entry.id}>
                            <tr
                              className={`hover:bg-slate-50/70 ${
                                entry.matchConfidence === 'unmatched'
                                  ? 'bg-red-50/25'
                                  : entry.needsReview && !entry.verified
                                    ? 'bg-amber-50/25'
                                    : ''
                              }`}
                            >
                              <td className="px-3 py-2 align-top">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={entry.verified}
                                    onChange={(e) =>
                                      onUpdateEntry(selectedPage.id, entry.id, {
                                        verified: e.target.checked,
                                        needsReview: e.target.checked ? false : entry.needsReview,
                                      })
                                    }
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                                  />
                                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                    {entry.rowNumber}
                                  </span>
                                </label>
                              </td>

                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={entry.entryDate}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      entryDate: e.target.value,
                                    })
                                  }
                                  placeholder="DD/MM/YY"
                                  className="w-full rounded border border-transparent px-1.5 py-1 font-mono text-[11px] text-slate-800 tabular-nums hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                              </td>

                              <td className="px-2 py-1.5 align-top">
                                <select
                                  value={entry.transactionType}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      transactionType: e.target.value as TransactionType,
                                    })
                                  }
                                  className="w-full rounded border border-transparent bg-transparent px-1 py-1 text-xs text-slate-800 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                >
                                  <option value="Issue">Issue</option>
                                  <option value="Receipt">Receipt</option>
                                  <option value="Return">Return</option>
                                  <option value="Stocktake">Stocktake</option>
                                  <option value="Unknown">Unknown</option>
                                </select>
                              </td>

                              <td className="px-2 py-1.5 align-top">
                                <MasterPartPicker
                                  matchedCode={entry.matchedMasterCode}
                                  matchedName={entry.matchedMasterName}
                                  rawHandwrittenCode={entry.rawHandwrittenCode}
                                  rawHandwrittenPart={entry.rawHandwrittenPart}
                                  matchConfidence={entry.matchConfidence}
                                  masterParts={masterParts}
                                  onSelectMasterPart={(part) =>
                                    handleSelectMasterPart(entry.id, part)
                                  }
                                />
                              </td>

                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="number"
                                  step="any"
                                  value={entry.quantity}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      quantity: Number(e.target.value),
                                    })
                                  }
                                  className="w-full rounded border border-transparent px-1.5 py-1 text-right font-mono text-xs font-medium text-slate-900 tabular-nums hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                              </td>

                              <td className="px-2 py-1.5 align-top">
                                <input
                                  type="text"
                                  value={entry.uom}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      uom: e.target.value,
                                    })
                                  }
                                  placeholder="NOS"
                                  className="w-full rounded border border-transparent px-1.5 py-1 text-xs text-slate-700 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                              </td>

                              <td className="px-2 py-1.5 align-top space-y-1">
                                <input
                                  type="text"
                                  value={entry.machineOrLine}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      machineOrLine: e.target.value,
                                    })
                                  }
                                  placeholder="Line / Machine"
                                  className="w-full rounded border border-transparent px-1.5 py-0.5 text-xs text-slate-800 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                                <input
                                  type="text"
                                  value={entry.binLocation}
                                  onChange={(e) =>
                                    onUpdateEntry(selectedPage.id, entry.id, {
                                      binLocation: e.target.value,
                                    })
                                  }
                                  placeholder="Bin"
                                  className="w-full rounded border border-transparent px-1.5 py-0.5 font-mono text-[11px] text-slate-500 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                />
                              </td>

                              <td className="px-2 py-2 align-top text-[11px] font-medium whitespace-nowrap">
                                {entry.verified ? (
                                  <span className="text-emerald-700">Verified</span>
                                ) : entry.matchConfidence === 'unmatched' ? (
                                  <span className="text-red-700">Unmatched</span>
                                ) : entry.needsReview ? (
                                  <span className="text-amber-700">Needs Review</span>
                                ) : (
                                  <span className="text-slate-700">Matched</span>
                                )}
                              </td>

                              <td className="px-2 py-1.5 align-top text-right">
                                <button
                                  type="button"
                                  onClick={() => onDeleteEntry(selectedPage.id, entry.id)}
                                  title="Delete row"
                                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                            {(entry.reviewNote || entry.issuedToOrRemarks) && (
                              <tr className="bg-slate-50/40">
                                <td />
                                <td colSpan={8} className="px-2 pb-2 pt-0.5 text-[11px] text-slate-600">
                                  <div className="flex flex-wrap items-center gap-3">
                                    {entry.reviewNote && (
                                      <span className="text-amber-800">
                                        Note: {entry.reviewNote}
                                      </span>
                                    )}
                                    <input
                                      type="text"
                                      value={entry.issuedToOrRemarks}
                                      onChange={(e) =>
                                        onUpdateEntry(selectedPage.id, entry.id, {
                                          issuedToOrRemarks: e.target.value,
                                        })
                                      }
                                      placeholder="Add technician / remarks..."
                                      className="flex-1 min-w-[200px] rounded border border-transparent px-1.5 py-0.5 text-[11px] text-slate-600 hover:border-slate-200 focus:border-blue-600 focus:bg-white focus:outline-none"
                                    />
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        ))}
                        {filteredEntries.length === 0 && (
                          <tr>
                            <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                              No rows match the current filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
