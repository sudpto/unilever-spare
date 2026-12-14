import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  Check,
  RefreshCw,
  RotateCw,
  SwitchCamera,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

export interface CapturedPageItem {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
}

interface CameraCaptureModalProps {
  isOpen: boolean;
  existingPageCount: number;
  onClose: () => void;
  onConfirmPages: (pages: CapturedPageItem[], autoExtract: boolean) => void;
}

function rotateDataUrl90(dataUrl: string): Promise<{dataUrl: string; width: number; height: number}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.height;
      canvas.height = img.width;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable.'));
        return;
      }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve({
        dataUrl: canvas.toDataURL('image/jpeg', 0.92),
        width: canvas.width,
        height: canvas.height,
      });
    };
    img.onerror = () => reject(new Error('Unable to rotate captured image.'));
    img.src = dataUrl;
  });
}

export function CameraCaptureModal({
  isOpen,
  existingPageCount,
  onClose,
  onConfirmPages,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [capturedPages, setCapturedPages] = useState<CapturedPageItem[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [shutterFlash, setShutterFlash] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user', deviceId?: string) => {
      stopStream();
      setCameraState('starting');
      setErrorMessage('');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('error');
        setErrorMessage(
          'Camera access is unavailable in this browser context. Use the native camera picker below instead.',
        );
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = deviceId
          ? {
              deviceId: {exact: deviceId},
              width: {ideal: 1920},
              height: {ideal: 1440},
            }
          : {
              facingMode: {ideal: mode},
              width: {ideal: 1920},
              height: {ideal: 1440},
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
        setDevices(videoInputs);

        const activeTrack = stream.getVideoTracks()[0];
        const activeSettings = activeTrack?.getSettings();
        if (activeSettings?.deviceId) {
          setSelectedDeviceId(activeSettings.deviceId);
        }

        setCameraState('ready');
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera permission was denied. Allow camera access in your browser settings or use the native photo picker below.'
              : err.name === 'NotFoundError'
                ? 'No camera was detected on this device. You can still take photos using the native file/camera picker below.'
                : err.message
            : 'Unable to access the camera.';
        setCameraState('error');
        setErrorMessage(msg);
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCapturedPages([]);
      setPreviewId(null);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    void startCamera(facingMode);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      stopStream();
    };
  }, [isOpen, startCamera, stopStream, facingMode, onClose]);

  if (!isOpen) return null;

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || cameraState !== 'ready' || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);

    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 160);

    setCapturedPages((prev) => {
      const nextNum = existingPageCount + prev.length + 1;
      const item: CapturedPageItem = {
        id: `cam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: `Register_Page_${String(nextNum).padStart(2, '0')}.jpg`,
        mimeType: 'image/jpeg',
        dataUrl,
        width: canvas.width,
        height: canvas.height,
      };
      return [...prev, item];
    });
  };

  const handleSwitchCamera = () => {
    if (devices.length > 1 && selectedDeviceId) {
      const idx = devices.findIndex((d) => d.deviceId === selectedDeviceId);
      const nextDevice = devices[(idx + 1) % devices.length];
      if (nextDevice) {
        setSelectedDeviceId(nextDevice.deviceId);
        void startCamera(facingMode, nextDevice.deviceId);
        return;
      }
    }
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
  };

  const handleRotateCaptured = async (id: string) => {
    const target = capturedPages.find((p) => p.id === id);
    if (!target) return;
    try {
      const rotated = await rotateDataUrl90(target.dataUrl);
      setCapturedPages((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                dataUrl: rotated.dataUrl,
                width: rotated.width,
                height: rotated.height,
              }
            : p,
        ),
      );
    } catch {
      // Ignore rotation failure
    }
  };

  const handleRemoveCaptured = (id: string) => {
    setCapturedPages((prev) => prev.filter((p) => p.id !== id));
    if (previewId === id) {
      setPreviewId(null);
    }
  };

  const handleFallbackFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const items: CapturedPageItem[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Read error'));
        reader.readAsDataURL(file);
      });
      const nextNum = existingPageCount + capturedPages.length + items.length + 1;
      items.push({
        id: `cam-fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fileName: file.name || `Register_Page_${String(nextNum).padStart(2, '0')}.jpg`,
        mimeType: file.type || 'image/jpeg',
        dataUrl,
        width: 0,
        height: 0,
      });
    }
    if (items.length > 0) {
      setCapturedPages((prev) => [...prev, ...items]);
    }
  };

  const previewItem = capturedPages.find((p) => p.id === previewId) ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-0 sm:p-4"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-white sm:h-[90vh] sm:max-w-5xl sm:rounded-lg sm:border sm:border-slate-200">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2
              id="camera-modal-title"
              className="truncate text-sm font-semibold text-slate-900"
            >
              Photograph Register Pages
            </h2>
            <p className="truncate text-xs text-slate-500">
              Capture one or more logbook pages in sequence before adding them to your queue
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowGrid((g) => !g)}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showGrid
                  ? 'border-blue-600 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {showGrid ? 'Guide On' : 'Guide Off'}
            </button>
            <button
              type="button"
              onClick={handleSwitchCamera}
              disabled={cameraState === 'starting'}
              title="Switch camera"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <SwitchCamera className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Switch Camera</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close camera modal"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Viewport: Live Camera or Selected Capture Preview */}
        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-950">
          {previewItem ? (
            <div className="relative flex h-full w-full flex-col items-center justify-center p-4">
              <img
                src={previewItem.dataUrl}
                alt={previewItem.fileName}
                className="max-h-full max-w-full rounded border border-slate-700 object-contain"
              />
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRotateCaptured(previewItem.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Rotate 90°
                </button>
                <button
                  type="button"
                  onClick={() => handleRemoveCaptured(previewItem.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Shot
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewId(null)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100"
                >
                  Back to Camera
                </button>
              </div>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`h-full w-full object-contain ${
                  cameraState === 'ready' ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* Page Alignment Frame Overlay */}
              {cameraState === 'ready' && showGrid && (
                <div className="pointer-events-none absolute inset-6 sm:inset-10 border border-white/30 rounded">
                  <div className="absolute -left-px -top-px h-6 w-6 border-l-2 border-t-2 border-white" />
                  <div className="absolute -right-px -top-px h-6 w-6 border-r-2 border-t-2 border-white" />
                  <div className="absolute -bottom-px -left-px h-6 w-6 border-b-2 border-l-2 border-white" />
                  <div className="absolute -bottom-px -right-px h-6 w-6 border-b-2 border-r-2 border-white" />
                  <div className="absolute inset-x-0 top-1/3 border-t border-dashed border-white/20" />
                  <div className="absolute inset-x-0 top-2/3 border-t border-dashed border-white/20" />
                </div>
              )}

              {/* Shutter flash feedback */}
              {shutterFlash && (
                <div className="pointer-events-none absolute inset-0 bg-white/60 transition-opacity" />
              )}

              {cameraState === 'starting' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
                  <Camera className="h-8 w-8 text-slate-400 animate-pulse" />
                  <p className="text-sm text-slate-300">Starting camera feed...</p>
                </div>
              )}

              {cameraState === 'error' && (
                <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
                  <div className="max-w-md rounded-lg border border-slate-800 bg-slate-900 p-6 text-white">
                    <h3 className="text-sm font-semibold">Camera Access Needed</h3>
                    <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                      {errorMessage}
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => void startCamera(facingMode, selectedDeviceId || undefined)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-700"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry Camera
                      </button>
                      <button
                        type="button"
                        onClick={() => fallbackInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Use Native Camera / Photo
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Capture Button Bar Floating at Bottom of Viewfinder */}
              {cameraState === 'ready' && (
                <div className="absolute bottom-4 inset-x-0 flex items-center justify-center gap-4 px-4">
                  <button
                    type="button"
                    onClick={handleCaptureFrame}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-700 px-6 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-blue-800 active:scale-[0.98] transition-transform whitespace-nowrap"
                  >
                    <Camera className="h-4 w-4" />
                    Capture Page {capturedPages.length + 1}
                  </button>
                </div>
              )}
            </>
          )}

          <input
            ref={fallbackInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFallbackFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        {/* Captured Pages Filmstrip + Modal Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          {capturedPages.length > 0 ? (
            <div className="mb-3 flex items-center gap-3 overflow-x-auto pb-1">
              {capturedPages.map((item, idx) => (
                <div
                  key={item.id}
                  className={`group relative shrink-0 overflow-hidden rounded border bg-white ${
                    previewId === item.id ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPreviewId(item.id)}
                    className="block h-16 w-24 overflow-hidden focus:outline-none"
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.fileName}
                      className="h-full w-full object-cover"
                    />
                  </button>
                  <div className="flex items-center justify-between border-t border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 tabular-nums">
                    <span>P.{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCaptured(item.id)}
                      title="Remove page"
                      className="text-slate-400 hover:text-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mb-3 text-xs text-slate-500">
              No pages captured yet. Line up a logbook page inside the frame and click Capture
              Page.
            </div>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-slate-600 tabular-nums">
              {capturedPages.length} page{capturedPages.length === 1 ? '' : 's'} ready in this
              batch
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={capturedPages.length === 0}
                onClick={() => onConfirmPages(capturedPages, false)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                Add {capturedPages.length > 0 ? `${capturedPages.length} ` : ''}to Queue
              </button>
              <button
                type="button"
                disabled={capturedPages.length === 0}
                onClick={() => onConfirmPages(capturedPages, true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                Add & Extract All
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
