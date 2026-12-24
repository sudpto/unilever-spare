import React, {useEffect, useState} from 'react';
import {
  AppView,
  MasterPart,
  MatchConfidence,
  PageMetadata,
  RegisterEntry,
  RegisterPage,
  TransactionType,
} from './types';
import {exportDigitalWorkbook, reconcileEntryWithMaster} from './utils/excel';
import {MasterCatalogView} from './components/MasterCatalogView';
import {RegisterWorkspace} from './components/RegisterWorkspace';
import {WorkbookExportView} from './components/WorkbookExportView';
import {
  CameraCaptureModal,
  CapturedPageItem,
} from './components/CameraCaptureModal';
import {
  GoogleDriveModal,
  ImportedDriveRegisterPage,
} from './components/GoogleDriveModal';
import {DriveBrowseMode} from './utils/googleDrive';
import {PdfSplitProgress, renderPdfToPageImages} from './utils/pdf';

const STORAGE_KEYS = {
  masterParts: 'registerflow_master_parts_v1',
  masterFileName: 'registerflow_master_filename_v1',
  strictMode: 'registerflow_strict_mode_v1',
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read file ${file.name}`));
    reader.readAsDataURL(file);
  });
}

const MAX_EXTRACT_IMAGE_DIM = 2000;
const MAX_EXTRACT_PDF_BASE64_BYTES = 18 * 1024 * 1024;
const MAX_MASTER_PARTS_SENT = 2500;

function preparePayloadForExtraction(
  dataUrl: string,
  mimeType: string,
): Promise<{imageBase64: string; mimeType: string}> {
  const originalBase64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;

  if (mimeType === 'application/pdf') {
    if (originalBase64.length > MAX_EXTRACT_PDF_BASE64_BYTES) {
      return Promise.reject(
        new Error(
          'This PDF is too large to send in one request. Split it into smaller pages or upload images of individual pages.',
        ),
      );
    }
    return Promise.resolve({imageBase64: originalBase64, mimeType});
  }

  if (!mimeType.startsWith('image/') || mimeType === 'image/gif') {
    return Promise.resolve({imageBase64: originalBase64, mimeType});
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const largestSide = Math.max(img.width, img.height);
        const scale = largestSide > MAX_EXTRACT_IMAGE_DIM ? MAX_EXTRACT_IMAGE_DIM / largestSide : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({imageBase64: originalBase64, mimeType});
          return;
        }

        // Fill white behind transparent PNG/WebP scans before JPEG conversion
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const compressedUrl = canvas.toDataURL('image/jpeg', 0.85);
        const compressedBase64 = compressedUrl.includes(',')
          ? compressedUrl.split(',')[1]
          : compressedUrl;

        // Only use compressed version if it shrinks the payload or downscaled an oversized photo
        if (scale < 1 || compressedBase64.length < originalBase64.length) {
          resolve({imageBase64: compressedBase64, mimeType: 'image/jpeg'});
        } else {
          resolve({imageBase64: originalBase64, mimeType});
        }
      } catch {
        resolve({imageBase64: originalBase64, mimeType});
      }
    };
    img.onerror = () => resolve({imageBase64: originalBase64, mimeType});
    img.src = dataUrl;
  });
}

async function parseExtractionResponse(response: Response): Promise<Record<string, unknown>> {
  const rawText = await response.text();
  let parsed: Record<string, unknown> | null = null;

  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (parsed !== null) {
    if (!response.ok) {
      const serverError = typeof parsed.error === 'string' ? parsed.error : '';
      throw new Error(serverError || `Server returned HTTP ${response.status}.`);
    }
    return parsed;
  }

  // Non-JSON response (typically an HTML proxy error page such as 413, 502, or 504)
  if (response.status === 413) {
    throw new Error(
      'Upload was too large for the server (HTTP 413). Try cropping the image or splitting a large PDF into individual pages.',
    );
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new Error(
      `The server timed out or was temporarily unavailable (HTTP ${response.status}). Please retry this page—large PDFs or very big Spare Master lists take longer to process.`,
    );
  }
  if (response.status === 404) {
    throw new Error(
      'Extraction endpoint not found (HTTP 404). Make sure the backend server is running.',
    );
  }

  const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
  const cleanTitle = titleMatch?.[1]?.replace(/\s+/g, ' ').trim();
  throw new Error(
    cleanTitle
      ? `Server returned an unexpected response (HTTP ${response.status}: ${cleanTitle}).`
      : `Server returned an unexpected non-JSON response (HTTP ${response.status}).`,
  );
}

function normalizeConfidence(val: unknown): MatchConfidence {
  const s = String(val ?? '').toLowerCase();
  if (s === 'exact') return 'exact';
  if (s === 'fuzzy') return 'fuzzy';
  return 'unmatched';
}

function normalizeTransactionType(val: unknown): TransactionType {
  const s = String(val ?? '').toLowerCase();
  if (s === 'issue') return 'Issue';
  if (s === 'receipt') return 'Receipt';
  if (s === 'return') return 'Return';
  if (s === 'stocktake') return 'Stocktake';
  return 'Unknown';
}

export default function App() {
  const [view, setView] = useState<AppView>('workspace');

  const [masterParts, setMasterParts] = useState<MasterPart[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.masterParts);
      return raw ? (JSON.parse(raw) as MasterPart[]) : [];
    } catch {
      return [];
    }
  });

  const [masterFileName, setMasterFileName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.masterFileName) ?? '';
    } catch {
      return '';
    }
  });

  const [strictMasterMode, setStrictMasterMode] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.strictMode);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });

  const [pages, setPages] = useState<RegisterPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [driveModalMode, setDriveModalMode] = useState<DriveBrowseMode | null>(null);
  const [incomingMasterFile, setIncomingMasterFile] = useState<File | null>(null);
  const [pdfSplitProgress, setPdfSplitProgress] = useState<PdfSplitProgress | null>(null);
  const [pdfSplitError, setPdfSplitError] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.masterParts, JSON.stringify(masterParts));
      localStorage.setItem(STORAGE_KEYS.masterFileName, masterFileName);
    } catch {
      // Ignore quota errors if user uploads a massive master spreadsheet
    }
  }, [masterParts, masterFileName]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.strictMode, String(strictMasterMode));
    } catch {
      // Ignore
    }
  }, [strictMasterMode]);

  const handleMasterLoaded = (parts: MasterPart[], fileName: string) => {
    setMasterParts(parts);
    setMasterFileName(fileName);
  };

  const handleDriveRegisterPagesImported = async (
    importedItems: ImportedDriveRegisterPage[],
    autoExtract: boolean,
  ) => {
    if (importedItems.length === 0) return;

    setView('workspace');
    setPdfSplitError(null);

    const expandedPages: RegisterPage[] = [];
    const errors: string[] = [];

    for (let i = 0; i < importedItems.length; i++) {
      const item = importedItems[i];
      const mimeType = item.mimeType || 'image/jpeg';

      if (mimeType === 'application/pdf') {
        try {
          const rendered = await renderPdfToPageImages(item.dataUrl, item.fileName, {
            onProgress: (progress) => setPdfSplitProgress(progress),
          });
          rendered.forEach((rp, idx) => {
            expandedPages.push({
              id: `drive-${Date.now()}-${i}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              fileName: rp.fileName,
              mimeType: rp.mimeType,
              dataUrl: rp.dataUrl,
              status: 'pending',
              entries: [],
            });
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to split PDF.';
          errors.push(`${item.fileName}: ${msg}`);
        } finally {
          setPdfSplitProgress(null);
        }
      } else {
        expandedPages.push({
          id: `drive-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: item.fileName,
          mimeType,
          dataUrl: item.dataUrl,
          status: 'pending',
          entries: [],
        });
      }
    }

    if (errors.length > 0) {
      setPdfSplitError(`Could not extract pages from: ${errors.join(' · ')}`);
    }

    if (expandedPages.length === 0) return;

    setPages((prev) => [...prev, ...expandedPages]);
    setSelectedPageId(expandedPages[0].id);

    if (autoExtract) {
      for (const page of expandedPages) {
        await extractSinglePage(page);
      }
    }
  };

  const handleDriveMasterFileImported = (file: File) => {
    setIncomingMasterFile(file);
    setView('master');
  };

  const handleClearMaster = () => {
    setMasterParts([]);
    setMasterFileName('');
    try {
      localStorage.removeItem(STORAGE_KEYS.masterParts);
      localStorage.removeItem(STORAGE_KEYS.masterFileName);
    } catch {
      // Ignore
    }
  };

  const handleUploadPages = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('image/') || f.type === 'application/pdf',
    );
    if (files.length === 0) return;

    setView('workspace');
    setPdfSplitError(null);

    const loadedPages: RegisterPage[] = [];
    const errors: string[] = [];

    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        try {
          const rendered = await renderPdfToPageImages(file, file.name, {
            onProgress: (progress) => setPdfSplitProgress(progress),
          });
          rendered.forEach((rp, rpIdx) => {
            loadedPages.push({
              id: `page-${Date.now()}-${index}-${rpIdx}-${Math.random().toString(36).slice(2, 6)}`,
              fileName: rp.fileName,
              mimeType: rp.mimeType,
              dataUrl: rp.dataUrl,
              status: 'pending',
              entries: [],
            });
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to read PDF pages.';
          errors.push(`${file.name}: ${msg}`);
        } finally {
          setPdfSplitProgress(null);
        }
      } else {
        const dataUrl = await readFileAsDataUrl(file);
        loadedPages.push({
          id: `page-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          dataUrl,
          status: 'pending',
          entries: [],
        });
      }
    }

    if (errors.length > 0) {
      setPdfSplitError(`Could not extract pages from: ${errors.join(' · ')}`);
    }

    if (loadedPages.length === 0) return;

    setPages((prev) => [...prev, ...loadedPages]);
    setSelectedPageId(loadedPages[0].id);
  };

  const handleCapturedPages = async (
    capturedItems: CapturedPageItem[],
    autoExtract: boolean,
  ) => {
    if (capturedItems.length === 0) return;

    const newPages: RegisterPage[] = capturedItems.map((item, idx) => ({
      id: `page-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: item.fileName,
      mimeType: item.mimeType || 'image/jpeg',
      dataUrl: item.dataUrl,
      status: 'pending',
      entries: [],
    }));

    setPages((prev) => [...prev, ...newPages]);
    setSelectedPageId(newPages[0].id);
    setCameraModalOpen(false);
    setView('workspace');

    if (autoExtract) {
      for (const page of newPages) {
        await extractSinglePage(page);
      }
    }
  };

  const handleDeletePage = (pageId: string) => {
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== pageId);
      if (selectedPageId === pageId) {
        setSelectedPageId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const extractSinglePage = async (page: RegisterPage) => {
    // Safety net: if an unsplit PDF is ever in the queue, render it into page images
    // and send them to the backend one by one instead of sending a giant raw PDF.
    if (page.mimeType === 'application/pdf') {
      setPages((prev) =>
        prev.map((p) =>
          p.id === page.id ? {...p, status: 'extracting', errorMessage: undefined} : p,
        ),
      );
      try {
        const rendered = await renderPdfToPageImages(page.dataUrl, page.fileName, {
          onProgress: (progress) => setPdfSplitProgress(progress),
        });
        setPdfSplitProgress(null);

        if (rendered.length === 0) {
          throw new Error('No pages could be rendered from this PDF.');
        }

        const splitPages: RegisterPage[] = rendered.map((rp, idx) => ({
          id: `page-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: rp.fileName,
          mimeType: rp.mimeType,
          dataUrl: rp.dataUrl,
          status: 'pending',
          entries: [],
        }));

        setPages((prev) => {
          const idx = prev.findIndex((p) => p.id === page.id);
          if (idx === -1) return [...prev, ...splitPages];
          return [...prev.slice(0, idx), ...splitPages, ...prev.slice(idx + 1)];
        });
        setSelectedPageId(splitPages[0].id);

        for (const sp of splitPages) {
          await extractSinglePage(sp);
        }
        return;
      } catch (error) {
        setPdfSplitProgress(null);
        const message =
          error instanceof Error ? error.message : 'Unable to split PDF into page images.';
        setPages((prev) =>
          prev.map((p) =>
            p.id === page.id ? {...p, status: 'error', errorMessage: message} : p,
          ),
        );
        return;
      }
    }

    setPages((prev) =>
      prev.map((p) =>
        p.id === page.id ? {...p, status: 'extracting', errorMessage: undefined} : p,
      ),
    );

    try {
      const prepared = await preparePayloadForExtraction(page.dataUrl, page.mimeType);
      const compactMaster = masterParts.slice(0, MAX_MASTER_PARTS_SENT).map((m) => {
        const item: {
          partCode: string;
          partName: string;
          uom?: string;
          machineLine?: string;
          binLocation?: string;
        } = {
          partCode: m.partCode.trim(),
          partName: m.partName.trim(),
        };
        const uom = m.uom.trim();
        const machineLine = m.machineLine.trim();
        const binLocation = m.binLocation.trim();
        if (uom) item.uom = uom;
        if (machineLine) item.machineLine = machineLine;
        if (binLocation) item.binLocation = binLocation;
        return item;
      });

      const response = await fetch('/api/extract-register', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageBase64: prepared.imageBase64,
          mimeType: prepared.mimeType,
          pageLabel: page.fileName,
          strictMasterMode,
          masterParts: compactMaster,
        }),
      });

      const payload = await parseExtractionResponse(response);

      const rawEntries = Array.isArray(payload.entries) ? payload.entries : [];
      const mappedEntries: RegisterEntry[] = rawEntries.map(
        (item: Record<string, unknown>, idx: number) => {
          const confidence = normalizeConfidence(item.matchConfidence);
          const needsReview =
            Boolean(item.needsReview) || confidence !== 'exact';
          const entry: RegisterEntry = {
            id: `entry-${page.id}-${idx + 1}-${Date.now()}`,
            pageId: page.id,
            pageName: page.fileName,
            rowNumber: Number(item.rowNumber) || idx + 1,
            entryDate: String(item.entryDate ?? ''),
            transactionType: normalizeTransactionType(item.transactionType),
            rawHandwrittenCode: String(item.rawHandwrittenCode ?? ''),
            rawHandwrittenPart: String(item.rawHandwrittenPart ?? ''),
            rawHandwrittenMachine: String(item.rawHandwrittenMachine ?? ''),
            matchedMasterCode: String(item.matchedMasterCode ?? ''),
            matchedMasterName: String(item.matchedMasterName ?? ''),
            matchConfidence: confidence,
            matchReason: String(item.matchReason ?? ''),
            quantity: Number.isFinite(Number(item.quantity))
              ? Number(item.quantity)
              : 0,
            uom: String(item.uom ?? ''),
            binLocation: String(item.binLocation ?? ''),
            machineOrLine: String(
              item.machineOrLine ?? item.rawHandwrittenMachine ?? '',
            ),
            issuedToOrRemarks: String(item.issuedToOrRemarks ?? ''),
            needsReview,
            reviewNote: String(item.reviewNote ?? ''),
            verified: confidence === 'exact' && !item.needsReview,
          };

          return reconcileEntryWithMaster(entry, masterParts);
        },
      );

      const allVerified =
        mappedEntries.length > 0 && mappedEntries.every((e) => e.verified);

      setPages((prev) =>
        prev.map((p) =>
          p.id === page.id
            ? {
                ...p,
                status: allVerified ? 'verified' : 'ready',
                metadata:
                  payload.pageMetadata && typeof payload.pageMetadata === 'object'
                    ? (payload.pageMetadata as PageMetadata)
                    : undefined,
                entries: mappedEntries,
                extractedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Extraction failed.';
      setPages((prev) =>
        prev.map((p) =>
          p.id === page.id ? {...p, status: 'error', errorMessage: message} : p,
        ),
      );
    }
  };

  const handleExtractPage = (pageId: string) => {
    const target = pages.find((p) => p.id === pageId);
    if (target) {
      void extractSinglePage(target);
    }
  };

  const handleExtractAllPending = async () => {
    const queue = pages.filter(
      (p) => p.status === 'pending' || p.status === 'error',
    );
    for (const page of queue) {
      await extractSinglePage(page);
    }
  };

  const handleUpdateEntry = (
    pageId: string,
    entryId: string,
    patch: Partial<RegisterEntry>,
  ) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const updatedEntries = p.entries.map((e) =>
          e.id === entryId ? {...e, ...patch} : e,
        );
        const allVerified =
          updatedEntries.length > 0 && updatedEntries.every((e) => e.verified);
        return {
          ...p,
          entries: updatedEntries,
          status: allVerified ? 'verified' : 'ready',
        };
      }),
    );
  };

  const handleAddEntry = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const nextRow = p.entries.length + 1;
        const newEntry: RegisterEntry = {
          id: `entry-${pageId}-${Date.now()}`,
          pageId,
          pageName: p.fileName,
          rowNumber: nextRow,
          entryDate: '',
          transactionType: 'Issue',
          rawHandwrittenCode: '',
          rawHandwrittenPart: '',
          rawHandwrittenMachine: '',
          matchedMasterCode: '',
          matchedMasterName: '',
          matchConfidence: 'unmatched',
          matchReason: 'Manually added row',
          quantity: 1,
          uom: '',
          binLocation: '',
          machineOrLine: '',
          issuedToOrRemarks: '',
          needsReview: true,
          reviewNote: '',
          verified: false,
        };
        return {
          ...p,
          status: 'ready',
          entries: [...p.entries, newEntry],
        };
      }),
    );
  };

  const handleDeleteEntry = (pageId: string, entryId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        const nextEntries = p.entries.filter((e) => e.id !== entryId);
        return {
          ...p,
          entries: nextEntries,
          status:
            nextEntries.length > 0 && nextEntries.every((e) => e.verified)
              ? 'verified'
              : 'ready',
        };
      }),
    );
  };

  const handleVerifyAllPageEntries = (pageId: string) => {
    setPages((prev) =>
      prev.map((p) => {
        if (p.id !== pageId) return p;
        return {
          ...p,
          status: 'verified',
          entries: p.entries.map((e) => ({
            ...e,
            verified: true,
            needsReview: false,
          })),
        };
      }),
    );
  };

  const totalExtractedRows = pages.reduce((sum, p) => sum + p.entries.length, 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 border-b border-slate-200 bg-white px-6 py-3">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setView('workspace')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          RegisterFlow
        </button>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setView('workspace')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 ${
              view === 'workspace'
                ? 'border-b-2 border-blue-700 text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Workspace
          </button>
          <button
            type="button"
            onClick={() => setView('master')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 ${
              view === 'master'
                ? 'border-b-2 border-blue-700 text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Spare Master
          </button>
          <button
            type="button"
            onClick={() => setView('export')}
            className={`pb-0.5 transition-colors whitespace-nowrap shrink-0 ${
              view === 'export'
                ? 'border-b-2 border-blue-700 text-slate-900'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Digital Workbook
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            disabled={totalExtractedRows === 0}
            onClick={() => exportDigitalWorkbook(pages, 'xlsx')}
            className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:bg-slate-200 disabled:text-slate-500 transition-colors whitespace-nowrap shrink-0"
          >
            Export Excel
          </button>
        </div>
      </header>

      {view === 'workspace' && (
        <RegisterWorkspace
          pages={pages}
          selectedPageId={selectedPageId}
          masterParts={masterParts}
          masterFileName={masterFileName}
          strictMasterMode={strictMasterMode}
          pdfSplitProgress={pdfSplitProgress}
          pdfSplitError={pdfSplitError}
          onDismissPdfError={() => setPdfSplitError(null)}
          onSelectPage={setSelectedPageId}
          onUploadPages={handleUploadPages}
          onOpenCamera={() => setCameraModalOpen(true)}
          onOpenDrive={() => setDriveModalMode('register')}
          onDeletePage={handleDeletePage}
          onExtractPage={handleExtractPage}
          onExtractAllPending={handleExtractAllPending}
          onUpdateEntry={handleUpdateEntry}
          onAddEntry={handleAddEntry}
          onDeleteEntry={handleDeleteEntry}
          onVerifyAllPageEntries={handleVerifyAllPageEntries}
          onGoToMaster={() => setView('master')}
        />
      )}

      {view === 'master' && (
        <MasterCatalogView
          masterParts={masterParts}
          masterFileName={masterFileName}
          strictMasterMode={strictMasterMode}
          incomingFile={incomingMasterFile}
          onIncomingFileHandled={() => setIncomingMasterFile(null)}
          onOpenDrive={() => setDriveModalMode('master')}
          onStrictMasterModeChange={setStrictMasterMode}
          onMasterLoaded={handleMasterLoaded}
          onClearMaster={handleClearMaster}
          onGoToWorkspace={() => setView('workspace')}
        />
      )}

      {view === 'export' && (
        <WorkbookExportView
          pages={pages}
          onSelectPageInWorkspace={(pageId) => {
            setSelectedPageId(pageId);
            setView('workspace');
          }}
        />
      )}

      <CameraCaptureModal
        isOpen={cameraModalOpen}
        existingPageCount={pages.length}
        onClose={() => setCameraModalOpen(false)}
        onConfirmPages={handleCapturedPages}
      />

      <GoogleDriveModal
        isOpen={driveModalMode !== null}
        mode={driveModalMode ?? 'register'}
        onClose={() => setDriveModalMode(null)}
        onImportRegisterPages={handleDriveRegisterPagesImported}
        onImportMasterFile={handleDriveMasterFileImported}
      />
    </div>
  );
}
