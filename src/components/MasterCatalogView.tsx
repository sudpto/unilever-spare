import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Download,
  FileSpreadsheet,
  FolderOpen,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {MasterColumnMapping, MasterPart} from '../types';
import {
  applyColumnMapping,
  downloadSampleMasterTemplate,
  inferColumnMapping,
  ParsedWorkbook,
  parseWorkbookFile,
} from '../utils/excel';

interface MasterCatalogViewProps {
  masterParts: MasterPart[];
  masterFileName: string;
  strictMasterMode: boolean;
  incomingFile?: File | null;
  onIncomingFileHandled?: () => void;
  onOpenDrive: () => void;
  onStrictMasterModeChange: (strict: boolean) => void;
  onMasterLoaded: (parts: MasterPart[], fileName: string) => void;
  onClearMaster: () => void;
  onGoToWorkspace: () => void;
}

export function MasterCatalogView({
  masterParts,
  masterFileName,
  strictMasterMode,
  incomingFile,
  onIncomingFileHandled,
  onOpenDrive,
  onStrictMasterModeChange,
  onMasterLoaded,
  onClearMaster,
  onGoToWorkspace,
}: MasterCatalogViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingWorkbook, setPendingWorkbook] = useState<ParsedWorkbook | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<MasterColumnMapping>({
    partCode: '',
    partName: '',
    uom: '',
    machineLine: '',
    binLocation: '',
    category: '',
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const activeSheet = pendingWorkbook?.sheets[selectedSheetIndex] ?? null;

  const handleFileSelected = useCallback(async (file: File) => {
    setUploadError(null);
    try {
      const parsed = await parseWorkbookFile(file);
      if (parsed.sheets.length === 0) {
        setUploadError('No readable data rows were found in that workbook.');
        return;
      }
      setPendingWorkbook(parsed);
      setSelectedSheetIndex(0);
      const firstHeaders = parsed.sheets[0].headers;
      setMapping(inferColumnMapping(firstHeaders));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to read this spreadsheet file.',
      );
    }
  }, []);

  useEffect(() => {
    if (!incomingFile) return;
    void handleFileSelected(incomingFile).finally(() => {
      onIncomingFileHandled?.();
    });
  }, [incomingFile, handleFileSelected, onIncomingFileHandled]);

  const handleSheetChange = (idx: number) => {
    setSelectedSheetIndex(idx);
    if (pendingWorkbook?.sheets[idx]) {
      setMapping(inferColumnMapping(pendingWorkbook.sheets[idx].headers));
    }
  };

  const previewMappedCount = useMemo(() => {
    if (!activeSheet) return 0;
    return applyColumnMapping(activeSheet.rows, mapping).length;
  }, [activeSheet, mapping]);

  const handleApplyMapping = () => {
    if (!pendingWorkbook || !activeSheet) return;
    const parts = applyColumnMapping(activeSheet.rows, mapping);
    if (parts.length === 0) {
      setUploadError('No valid part rows found with the selected column mapping.');
      return;
    }
    onMasterLoaded(parts, `${pendingWorkbook.fileName} (${activeSheet.name})`);
    setPendingWorkbook(null);
  };

  const filteredParts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return masterParts;
    return masterParts.filter(
      (p) =>
        p.partCode.toLowerCase().includes(q) ||
        p.partName.toLowerCase().includes(q) ||
        p.machineLine.toLowerCase().includes(q) ||
        p.binLocation.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    );
  }, [masterParts, searchQuery]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Spare Master Catalog
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Upload your FMCG plant spare master Excel file so register extraction constrains and
            matches handwritten lines strictly to approved part codes and descriptions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={downloadSampleMasterTemplate}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download Template
          </button>
          <button
            type="button"
            onClick={onOpenDrive}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Google Drive
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            {masterParts.length > 0 ? 'Replace Excel File' : 'Upload Spare Master'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileSelected(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {uploadError && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {uploadError}
        </div>
      )}

      {/* Matching Behavior Bar */}
      <div className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Master Matching Constraint
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Choose whether AI extraction must restrict matches strictly to your uploaded master
            codes or also keep unmatched handwritten items for review.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0">
          <button
            type="button"
            onClick={() => onStrictMasterModeChange(true)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              strictMasterMode
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Strict Master Only
          </button>
          <button
            type="button"
            onClick={() => onStrictMasterModeChange(false)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              !strictMasterMode
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Match + Keep Unlisted
          </button>
        </div>
      </div>

      {/* Column Mapping Step when an Excel file is newly uploaded */}
      {pendingWorkbook && activeSheet && (
        <div className="rounded-lg border border-blue-200 bg-white p-6 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Map Columns from {pendingWorkbook.fileName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {activeSheet.rows.length} raw rows detected · {previewMappedCount} unique parts
                ready to import
              </p>
            </div>
            {pendingWorkbook.sheets.length > 1 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="sheet-select"
                  className="text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  Worksheet:
                </label>
                <select
                  id="sheet-select"
                  value={selectedSheetIndex}
                  onChange={(e) => handleSheetChange(Number(e.target.value))}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {pendingWorkbook.sheets.map((s, idx) => (
                    <option key={s.name} value={idx}>
                      {s.name} ({s.rows.length} rows)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                {key: 'partCode', label: 'Part Code / Material ID *'},
                {key: 'partName', label: 'Part Description / Name *'},
                {key: 'uom', label: 'Unit of Measure (UOM)'},
                {key: 'machineLine', label: 'Machine / Production Line'},
                {key: 'binLocation', label: 'Bin / Storage Location'},
                {key: 'category', label: 'Category / Group'},
              ] as const
            ).map((field) => (
              <div key={field.key} className="space-y-1">
                <label className="block text-xs font-medium text-slate-700">
                  {field.label}
                </label>
                <select
                  value={mapping[field.key]}
                  onChange={(e) =>
                    setMapping((prev) => ({...prev, [field.key]: e.target.value}))
                  }
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value="">— Not mapped —</option>
                  {activeSheet.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPendingWorkbook(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApplyMapping}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors"
            >
              Import {previewMappedCount} Master Parts
            </button>
          </div>
        </div>
      )}

      {/* Dropzone when empty and no pending workbook */}
      {masterParts.length === 0 && !pendingWorkbook && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) handleFileSelected(dropped);
          }}
          className={`flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-16 text-center transition-colors ${
            isDragging
              ? 'border-blue-600 bg-blue-50/50'
              : 'border-slate-300 bg-white'
          }`}
        >
          <FileSpreadsheet className="h-10 w-10 text-slate-400" />
          <h3 className="mt-4 text-base font-semibold text-slate-900">
            Drop your Spare Master Excel file here
          </h3>
          <p className="mt-1 text-sm text-slate-600 max-w-md">
            Supports .xlsx, .xls, and .csv workbooks. You will be able to pick the worksheet and
            map your Part Code, Description, UOM, Machine, and Bin columns.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors"
            >
              <Upload className="h-3.5 w-3.5" />
              Choose Excel File
            </button>
            <button
              type="button"
              onClick={onOpenDrive}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Browse Google Drive
            </button>
          </div>
        </div>
      )}

      {/* Active Master Catalog Table */}
      {masterParts.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-900">{masterFileName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{masterParts.length} active parts</span>
              {masterParts.length > 3500 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700">
                    Top 3,500 sent in prompt + full local verification
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by code, name, bin..."
                  className="w-60 rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={onClearMaster}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5 text-slate-500" />
                Clear
              </button>
              <button
                type="button"
                onClick={onGoToWorkspace}
                className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                Scan Register Pages
              </button>
            </div>
          </div>

          <div className="max-h-[480px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Part Code</th>
                  <th className="px-4 py-2.5 font-semibold">Description</th>
                  <th className="px-4 py-2.5 font-semibold">UOM</th>
                  <th className="px-4 py-2.5 font-semibold">Machine / Line</th>
                  <th className="px-4 py-2.5 font-semibold">Bin</th>
                  <th className="px-4 py-2.5 font-semibold">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredParts.slice(0, 300).map((part) => (
                  <tr key={part.id} className="h-10 hover:bg-slate-50/80">
                    <td className="px-4 py-2 font-mono text-[11px] font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {part.partCode}
                    </td>
                    <td className="px-4 py-2 text-slate-800">{part.partName}</td>
                    <td className="px-4 py-2 text-slate-600 whitespace-nowrap">
                      {part.uom || '—'}
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      {part.machineLine || '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                      {part.binLocation || '—'}
                    </td>
                    <td className="px-4 py-2 text-slate-600">{part.category || '—'}</td>
                  </tr>
                ))}
                {filteredParts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      No parts match "{searchQuery}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filteredParts.length > 300 && (
            <div className="border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              Showing first 300 of {filteredParts.length} matching parts. All {masterParts.length}{' '}
              parts remain active for extraction matching.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
