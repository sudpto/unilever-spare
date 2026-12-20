import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {User} from 'firebase/auth';
import {
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  LogOut,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from '../utils/googleAuth';
import {
  blobToDataUrl,
  downloadDriveFileAsBlob,
  DriveAuthError,
  DriveBrowseMode,
  DriveItem,
  DriveSource,
  formatBytes,
  formatShortDate,
  GOOGLE_SHEET_MIME,
  listDriveItems,
  listSharedDrives,
  SharedDrive,
} from '../utils/googleDrive';

export interface ImportedDriveRegisterPage {
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

interface Breadcrumb {
  id: string;
  name: string;
}

interface GoogleDriveModalProps {
  isOpen: boolean;
  mode: DriveBrowseMode;
  onClose: () => void;
  onImportRegisterPages: (
    pages: ImportedDriveRegisterPage[],
    autoExtract: boolean,
  ) => void;
  onImportMasterFile: (file: File) => void;
}

function GoogleSignInButton({
  onClick,
  disabled,
  label,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-[42px] items-center gap-3 rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 active:bg-slate-100 disabled:opacity-60 transition-colors"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="h-[18px] w-[18px] shrink-0"
        aria-hidden="true"
      >
        <path
          fill="#EA4335"
          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        />
        <path
          fill="#4285F4"
          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        />
        <path
          fill="#FBBC05"
          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        />
        <path
          fill="#34A853"
          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        />
        <path fill="none" d="M0 0h48v48H0z" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

export function GoogleDriveModal({
  isOpen,
  mode,
  onClose,
  onImportRegisterPages,
  onImportMasterFile,
}: GoogleDriveModalProps) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [source, setSource] = useState<DriveSource>('my-drive');
  const [sharedDrives, setSharedDrives] = useState<SharedDrive[]>([]);
  const [activeSharedDriveId, setActiveSharedDriveId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([
    {id: 'root', name: 'My Drive'},
  ]);

  const [items, setItems] = useState<DriveItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);

  const currentFolder = breadcrumbs[breadcrumbs.length - 1];

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importProgress) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, importProgress, onClose]);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice('Your Google Drive session expired. Please sign in again to continue.');
  }, []);

  const fetchCurrentListing = useCallback(async () => {
    const activeToken = token || getAccessToken();
    if (!activeToken || !isOpen) return;

    setIsLoadingItems(true);
    setErrorMessage(null);
    setSelectedIds(new Set());

    try {
      if (source === 'shared-drives' && !activeSharedDriveId && !appliedSearch) {
        const drives = await listSharedDrives(activeToken);
        setSharedDrives(drives);
        setItems([]);
        return;
      }

      const fetched = await listDriveItems({
        accessToken: activeToken,
        mode,
        source,
        folderId: currentFolder?.id ?? 'root',
        searchQuery: appliedSearch,
        sharedDriveId: activeSharedDriveId ?? undefined,
      });
      setItems(fetched);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to read Google Drive folder.',
        );
      }
    } finally {
      setIsLoadingItems(false);
    }
  }, [
    token,
    isOpen,
    source,
    activeSharedDriveId,
    appliedSearch,
    mode,
    currentFolder?.id,
    handleAuthExpired,
  ]);

  useEffect(() => {
    if (!isOpen || needsAuth || !token) return;
    void fetchCurrentListing();
  }, [isOpen, needsAuth, token, fetchCurrentListing]);

  // Reset selection when modal re-opens or mode changes
  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds(new Set());
    setErrorMessage(null);
    setImportProgress(null);
    setSearchInput('');
    setAppliedSearch('');
  }, [isOpen, mode]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
      }
    } catch (err) {
      setAuthNotice(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setItems([]);
    setSharedDrives([]);
    setActiveSharedDriveId(null);
    setSource('my-drive');
    setBreadcrumbs([{id: 'root', name: 'My Drive'}]);
    setSelectedIds(new Set());
  };

  const handleSwitchSource = (nextSource: DriveSource) => {
    setSource(nextSource);
    setSearchInput('');
    setAppliedSearch('');
    setActiveSharedDriveId(null);
    setSelectedIds(new Set());
    if (nextSource === 'my-drive') {
      setBreadcrumbs([{id: 'root', name: 'My Drive'}]);
    } else if (nextSource === 'shared-with-me') {
      setBreadcrumbs([{id: 'shared-root', name: 'Shared with me'}]);
    } else {
      setBreadcrumbs([{id: 'shared-drives-root', name: 'Shared Drives'}]);
    }
  };

  const handleOpenFolder = (folder: DriveItem) => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedIds(new Set());
    setBreadcrumbs((prev) => [...prev, {id: folder.id, name: folder.name}]);
  };

  const handleOpenSharedDrive = (drive: SharedDrive) => {
    setActiveSharedDriveId(drive.id);
    setSearchInput('');
    setAppliedSearch('');
    setSelectedIds(new Set());
    setBreadcrumbs([
      {id: 'shared-drives-root', name: 'Shared Drives'},
      {id: drive.id, name: drive.name},
    ]);
  };

  const handleBreadcrumbClick = (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setSearchInput('');
    setAppliedSearch('');
    setSelectedIds(new Set());
    if (source === 'shared-drives' && index === 0) {
      setActiveSharedDriveId(null);
    }
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  const fileItems = useMemo(() => items.filter((i) => !i.isFolder), [items]);
  const selectedFiles = useMemo(
    () => fileItems.filter((f) => selectedIds.has(f.id)),
    [fileItems, selectedIds],
  );

  const toggleSelectItem = (item: DriveItem) => {
    if (item.isFolder) return;
    setSelectedIds((prev) => {
      if (mode === 'master') {
        return prev.has(item.id) ? new Set() : new Set([item.id]);
      }
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
  };

  const toggleSelectAllFiles = () => {
    if (mode === 'master' || fileItems.length === 0) return;
    if (selectedIds.size === fileItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(fileItems.map((f) => f.id)));
    }
  };

  const handleRunImport = async (filesToImport: DriveItem[], autoExtract: boolean) => {
    const activeToken = token || getAccessToken();
    if (!activeToken) {
      handleAuthExpired();
      return;
    }
    if (filesToImport.length === 0) return;

    setErrorMessage(null);
    setImportProgress({done: 0, total: filesToImport.length, currentName: filesToImport[0].name});

    try {
      if (mode === 'master') {
        const target = filesToImport[0];
        const {blob, fileName, mimeType} = await downloadDriveFileAsBlob(target, activeToken);
        const file = new File([blob], fileName, {type: mimeType});
        setImportProgress(null);
        onImportMasterFile(file);
        onClose();
        return;
      }

      const downloadedPages: ImportedDriveRegisterPage[] = [];
      for (let i = 0; i < filesToImport.length; i++) {
        const item = filesToImport[i];
        setImportProgress({done: i, total: filesToImport.length, currentName: item.name});
        const {blob, fileName, mimeType} = await downloadDriveFileAsBlob(item, activeToken);
        const dataUrl = await blobToDataUrl(blob);
        downloadedPages.push({fileName, mimeType, dataUrl});
      }

      setImportProgress(null);
      onImportRegisterPages(downloadedPages, autoExtract);
      onClose();
    } catch (err) {
      setImportProgress(null);
      if (err instanceof DriveAuthError) {
        handleAuthExpired();
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to download files from Google Drive.',
        );
      }
    }
  };

  if (!isOpen) return null;

  const isListingSharedDrivesRoot =
    source === 'shared-drives' && !activeSharedDriveId && !appliedSearch;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gdrive-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-0 sm:p-4"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-white sm:h-[85vh] sm:max-w-4xl sm:rounded-lg sm:border sm:border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="gdrive-modal-title"
              className="truncate text-sm font-semibold text-slate-900"
            >
              {mode === 'master'
                ? 'Import Spare Master from Google Drive'
                : 'Import Register Pages from Google Drive'}
            </h2>
            <p className="truncate text-xs text-slate-500">
              {mode === 'master'
                ? 'Browse your folders and select an Excel file (.xlsx, .xls, .csv) or Google Sheet.'
                : 'Open a folder of handwritten register scans (JPG, PNG, WebP, or PDF) to import single files or an entire folder.'}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!needsAuth && user && (
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600">
                <span className="max-w-[180px] truncate">{user.email || user.displayName}</span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title="Sign out of Google Drive"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(importProgress)}
              aria-label="Close Google Drive browser"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Auth Loading State */}
        {isCheckingAuth ? (
          <div className="flex flex-1 items-center justify-center p-10 text-sm text-slate-500">
            Checking Google Drive connection...
          </div>
        ) : needsAuth ? (
          /* Signed-Out Connect Screen */
          <div className="flex flex-1 flex-col items-center justify-center bg-slate-50/70 px-6 py-12 text-center">
            <div className="max-w-md rounded-lg border border-slate-200 bg-white p-8">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50">
                <FolderOpen className="h-5 w-5 text-blue-700" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                Connect Google Drive
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">
                Sign in with Google to browse your plant folders with read-only access and
                import{' '}
                {mode === 'master'
                  ? 'Spare Master spreadsheets (.xlsx, .xls, .csv, or Google Sheets)'
                  : 'handwritten register photos and PDF scans'}{' '}
                directly into RegisterFlow. Your files remain untouched in Drive.
              </p>

              {authNotice && (
                <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs text-amber-800">
                  {authNotice}
                </div>
              )}

              <div className="mt-6 flex justify-center">
                <GoogleSignInButton
                  onClick={() => void handleSignIn()}
                  disabled={isSigningIn}
                  label={isSigningIn ? 'Signing in...' : 'Sign in with Google'}
                />
              </div>
            </div>
          </div>
        ) : (
          /* Connected Folder Browser */
          <>
            {/* Source Tabs + Search Toolbar */}
            <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5 w-fit">
                {(
                  [
                    {id: 'my-drive', label: 'My Drive'},
                    {id: 'shared-with-me', label: 'Shared with me'},
                    {id: 'shared-drives', label: 'Shared Drives'},
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSwitchSource(tab.id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      source === tab.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setAppliedSearch(searchInput.trim());
                  }}
                  className="relative flex-1 sm:w-64"
                >
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search folders or files..."
                    className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setAppliedSearch('');
                      }}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </form>
                <button
                  type="button"
                  onClick={() => void fetchCurrentListing()}
                  disabled={isLoadingItems}
                  title="Refresh folder"
                  className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingItems ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Breadcrumbs */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-5 py-2 text-xs text-slate-600">
              {appliedSearch ? (
                <div className="flex items-center gap-2">
                  <span>
                    Search results for <strong className="text-slate-900">"{appliedSearch}"</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedSearch('');
                    }}
                    className="text-blue-700 hover:text-blue-800 font-medium"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={`${crumb.id}-${idx}`}>
                      {idx > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      <button
                        type="button"
                        onClick={() => handleBreadcrumbClick(idx)}
                        className={`rounded px-1.5 py-0.5 whitespace-nowrap shrink-0 transition-colors ${
                          isLast
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            {/* Error Banner */}
            {errorMessage && (
              <div className="mx-5 mt-3 flex items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                <span>{errorMessage}</span>
                <button
                  type="button"
                  onClick={() => void fetchCurrentListing()}
                  className="font-medium underline shrink-0"
                >
                  Retry
                </button>
              </div>
            )}

            {/* File / Folder Table */}
            <div className="flex-1 overflow-auto bg-white">
              {isLoadingItems ? (
                <div className="p-5 space-y-2">
                  {Array.from({length: 6}).map((_, i) => (
                    <div key={i} className="h-10 w-full animate-pulse rounded bg-slate-100" />
                  ))}
                </div>
              ) : isListingSharedDrivesRoot ? (
                sharedDrives.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center px-6 py-14 text-center">
                    <Folder className="h-8 w-8 text-slate-300" />
                    <p className="mt-3 text-sm font-medium text-slate-900">
                      No Shared Drives found
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Switch to My Drive or Shared with me to browse your folders.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {sharedDrives.map((drive) => (
                      <button
                        key={drive.id}
                        type="button"
                        onClick={() => handleOpenSharedDrive(drive)}
                        className="flex w-full items-center gap-3 px-5 py-3 text-left text-xs hover:bg-slate-50 transition-colors"
                      >
                        <Folder className="h-4 w-4 shrink-0 text-blue-700" />
                        <span className="font-medium text-slate-900">{drive.name}</span>
                      </button>
                    ))}
                  </div>
                )
              ) : items.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-6 py-14 text-center">
                  <FolderOpen className="h-8 w-8 text-slate-300" />
                  <p className="mt-3 text-sm font-medium text-slate-900">
                    No folders or matching files here
                  </p>
                  <p className="mt-1 text-xs text-slate-500 max-w-sm">
                    {mode === 'master'
                      ? 'Only folders, Excel files (.xlsx, .xls, .csv), and Google Sheets are shown.'
                      : 'Only folders, register photos (JPG, PNG, WebP), and PDF scans are shown.'}
                  </p>
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="w-10 px-4 py-2.5">
                        {mode === 'register' && fileItems.length > 0 && (
                          <input
                            type="checkbox"
                            aria-label="Select all files in folder"
                            checked={
                              fileItems.length > 0 && selectedIds.size === fileItems.length
                            }
                            onChange={toggleSelectAllFiles}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                          />
                        )}
                      </th>
                      <th className="px-2 py-2.5 font-semibold">Name</th>
                      <th className="w-28 px-3 py-2.5 font-semibold">Type</th>
                      <th className="w-24 px-3 py-2.5 text-right font-semibold">Size</th>
                      <th className="w-32 px-4 py-2.5 font-semibold hidden sm:table-cell">
                        Modified
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => {
                      const isSelected = selectedIds.has(item.id);
                      const typeLabel = item.isFolder
                        ? 'Folder'
                        : item.mimeType === GOOGLE_SHEET_MIME
                          ? 'Google Sheet'
                          : item.mimeType === 'application/pdf'
                            ? 'PDF'
                            : item.mimeType.startsWith('image/')
                              ? item.mimeType.replace('image/', '').toUpperCase()
                              : 'Spreadsheet';

                      return (
                        <tr
                          key={item.id}
                          onClick={() => {
                            if (item.isFolder) {
                              handleOpenFolder(item);
                            } else {
                              toggleSelectItem(item);
                            }
                          }}
                          className={`h-10 cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            className="px-4 py-2"
                            onClick={(e) => {
                              if (!item.isFolder) {
                                e.stopPropagation();
                                toggleSelectItem(item);
                              }
                            }}
                          >
                            {!item.isFolder && (
                              <input
                                type={mode === 'master' ? 'radio' : 'checkbox'}
                                checked={isSelected}
                                onChange={() => toggleSelectItem(item)}
                                className="h-3.5 w-3.5 border-slate-300 text-blue-700 focus:ring-blue-600"
                              />
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {item.isFolder ? (
                                <Folder className="h-4 w-4 shrink-0 text-blue-700" />
                              ) : item.mimeType.startsWith('image/') ? (
                                <ImageIcon className="h-4 w-4 shrink-0 text-slate-500" />
                              ) : item.mimeType === 'application/pdf' ? (
                                <FileText className="h-4 w-4 shrink-0 text-red-600" />
                              ) : (
                                <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                              )}
                              <span
                                className={`truncate ${
                                  item.isFolder
                                    ? 'font-medium text-slate-900'
                                    : 'text-slate-800'
                                }`}
                              >
                                {item.name}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                            {typeLabel}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                            {item.isFolder || item.mimeType === GOOGLE_SHEET_MIME
                              ? '—'
                              : formatBytes(item.size)}
                          </td>
                          <td className="px-4 py-2 text-slate-500 tabular-nums whitespace-nowrap hidden sm:table-cell">
                            {formatShortDate(item.modifiedTime)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Footer Actions */}
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
              {importProgress ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-700">
                    <span className="truncate font-medium">
                      Downloading {importProgress.currentName}...
                    </span>
                    <span className="font-mono tabular-nums shrink-0 ml-3">
                      {importProgress.done + 1} / {importProgress.total}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full bg-blue-700 transition-all duration-150"
                      style={{
                        width: `${Math.round(((importProgress.done + 0.5) / importProgress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs text-slate-600 tabular-nums">
                    {mode === 'master'
                      ? selectedFiles.length === 1
                        ? `Selected: ${selectedFiles[0].name}`
                        : 'Select one Excel file or Google Sheet'
                      : `${selectedFiles.length} selected · ${fileItems.length} compatible file${fileItems.length === 1 ? '' : 's'} in folder`}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>

                    {mode === 'master' ? (
                      <button
                        type="button"
                        disabled={selectedFiles.length !== 1}
                        onClick={() => void handleRunImport(selectedFiles, false)}
                        className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        Import Master File
                      </button>
                    ) : (
                      <>
                        {selectedFiles.length === 0 && fileItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleRunImport(fileItems, false)}
                            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                          >
                            Import Folder ({fileItems.length})
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={selectedFiles.length === 0}
                          onClick={() => void handleRunImport(selectedFiles, false)}
                          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          Add Selected{selectedFiles.length > 0 ? ` (${selectedFiles.length})` : ''}
                        </button>
                        <button
                          type="button"
                          disabled={
                            selectedFiles.length === 0 && fileItems.length === 0
                          }
                          onClick={() =>
                            void handleRunImport(
                              selectedFiles.length > 0 ? selectedFiles : fileItems,
                              true,
                            )
                          }
                          className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          {selectedFiles.length > 0
                            ? `Import & Extract (${selectedFiles.length})`
                            : `Import & Extract Folder (${fileItems.length})`}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
