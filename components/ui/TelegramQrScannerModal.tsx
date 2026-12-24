import React, { useState, useEffect, useRef, useCallback } from 'react';
import jsQR from 'jsqr';
import { ParsedTelegramQr, parseTelegramQrPayload } from '../../utils/telegramQrParser';
import { XMarkIcon } from '../icons/Icons';

interface TelegramQrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (parsed: ParsedTelegramQr) => void;
}

type ScanMode = 'camera' | 'gallery';

async function tryNativeBarcodeDetector(source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement): Promise<string | null> {
  try {
    const Detector = (window as any).BarcodeDetector;
    if (!Detector) return null;
    const detector = new Detector({ formats: ['qr_code'] });
    const codes = await detector.detect(source);
    if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
      return String(codes[0].rawValue);
    }
  } catch {
    // Fallback to jsQR
  }
  return null;
}

function decodeCanvasWithJsQr(canvas: HTMLCanvasElement, enhanceContrast = false): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  if (enhanceContrast) {
    const data = imgData.data;
    // Compute mean luminance for adaptive-like contrast boost on colored Telegram QR cards
    let sum = 0;
    const pixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    const threshold = sum / Math.max(1, pixels);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const v = lum > threshold ? 255 : 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
  }

  const found = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return found?.data || null;
}

async function decodeImageFile(file: File): Promise<string | null> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось загрузить изображение'));
      el.src = objectUrl;
    });

    // Pass 1: Native BarcodeDetector directly on image
    const nativeHit = await tryNativeBarcodeDetector(img);
    if (nativeHit) return nativeHit;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    // Pass 2: Full image scaled to reasonable max dimension (1400px, then 800px)
    for (const maxSide of [1400, 800]) {
      const scale = Math.min(1, maxSide / Math.max(w, h));
      canvas.width = Math.max(16, Math.round(w * scale));
      canvas.height = Math.max(16, Math.round(h * scale));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const direct = decodeCanvasWithJsQr(canvas, false);
      if (direct) return direct;
      const boosted = decodeCanvasWithJsQr(canvas, true);
      if (boosted) return boosted;
    }

    // Pass 3: Center crop (typical full-screen phone screenshot of a Telegram QR card)
    const cropSize = Math.round(Math.min(w, h) * 0.78);
    const sx = Math.max(0, Math.round((w - cropSize) / 2));
    const sy = Math.max(0, Math.round((h - cropSize) / 2));
    canvas.width = Math.min(1000, cropSize);
    canvas.height = Math.min(1000, cropSize);
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, canvas.width, canvas.height);

    const cropDirect = decodeCanvasWithJsQr(canvas, false);
    if (cropDirect) return cropDirect;
    const cropBoosted = decodeCanvasWithJsQr(canvas, true);
    if (cropBoosted) return cropBoosted;

    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const TelegramQrScannerModal: React.FC<TelegramQrScannerModalProps> = ({
  isOpen,
  onClose,
  onDetected,
}) => {
  const [mode, setMode] = useState<ScanMode>('camera');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [isDecodingImage, setIsDecodingImage] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanTimeRef = useRef<number>(0);
  const handledRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedRaw = useCallback(
    (rawText: string) => {
      if (handledRef.current) return;
      const parsed = parseTelegramQrPayload(rawText);
      if (!parsed.chatId && !parsed.username && !parsed.phone) {
        const msg = `QR распознан («${rawText.slice(0, 60)}${rawText.length > 60 ? '…' : ''}»), но в нём нет Telegram @username, Chat ID или телефона.`;
        if (mode === 'camera') {
          setCameraError(msg);
        } else {
          setGalleryError(msg);
        }
        return;
      }
      handledRef.current = true;
      stopCamera();
      onDetected(parsed);
      onClose();
    },
    [mode, onClose, onDetected, stopCamera]
  );

  // Start / stop live camera when modal is open in 'camera' mode
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setCameraError(null);
      setGalleryError(null);
      setPreviewUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      handledRef.current = false;
      return;
    }

    handledRef.current = false;

    if (mode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      setCameraError(null);
      setIsStartingCamera(true);
      stopCamera();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setIsStartingCamera(false);
        setCameraError('Камера недоступна в этом браузере. Переключитесь на вкладку «Из галереи / фото».');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback without facingMode constraint (useful on desktop webcams)
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        setIsStartingCamera(false);

        const scanFrame = async (now: number) => {
          if (cancelled || handledRef.current) return;

          if (now - lastScanTimeRef.current >= 140) {
            lastScanTimeRef.current = now;
            const vid = videoRef.current;
            const canvas = canvasRef.current;
            if (vid && canvas && vid.readyState >= 2 && vid.videoWidth > 0) {
              // Try native BarcodeDetector first for speed
              let decoded = await tryNativeBarcodeDetector(vid);
              if (!decoded) {
                const scale = Math.min(1, 720 / Math.max(vid.videoWidth, vid.videoHeight));
                canvas.width = Math.round(vid.videoWidth * scale);
                canvas.height = Math.round(vid.videoHeight * scale);
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
                  decoded = decodeCanvasWithJsQr(canvas, false);
                }
              }
              if (decoded && !cancelled && !handledRef.current) {
                handleDecodedRaw(decoded);
                return;
              }
            }
          }

          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch (err: any) {
        if (cancelled) return;
        setIsStartingCamera(false);
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError('Доступ к камере запрещён. Разрешите камеру в браузере или выберите фото QR-кода из галереи.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('Камера не найдена. Вы можете загрузить скриншот QR-кода во вкладке «Из галереи / фото».');
        } else {
          setCameraError(`Не удалось запустить камеру (${err?.message || 'ошибка'}). Попробуйте вкладку «Из галереи / фото».`);
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, mode, facingMode, handleDecodedRaw, stopCamera]);

  // Handle gallery image file selection / drop / clipboard paste
  const processFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setGalleryError('Выберите файл изображения (PNG, JPG, WebP) с QR-кодом.');
        return;
      }
      setGalleryError(null);
      setIsDecodingImage(true);
      setPreviewUrl(prev => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });

      try {
        const raw = await decodeImageFile(file);
        if (!raw) {
          setGalleryError('QR-код на изображении не распознан. Попробуйте более чёткий скриншот или обрежьте картинку ближе к QR-коду.');
          return;
        }
        handleDecodedRaw(raw);
      } catch (err: any) {
        setGalleryError(err?.message || 'Не удалось прочитать изображение.');
      } finally {
        setIsDecodingImage(false);
      }
    },
    [handleDecodedRaw]
  );

  // Allow Ctrl+V / Cmd+V pasting a QR screenshot when modal is open
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            setMode('gallery');
            processFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [isOpen, processFile]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-800">
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              Сканировать Telegram QR
            </h3>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Распознаёт @username, Chat ID и телефон из QR-кода клиента
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Закрыть"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="p-3 pb-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-gray-100 dark:bg-gray-800">
            <button
              type="button"
              onClick={() => {
                setMode('camera');
                setGalleryError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                mode === 'camera'
                  ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Камера
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('gallery');
                setCameraError(null);
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                mode === 'gallery'
                  ? 'bg-white dark:bg-gray-900 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
              }`}
            >
              Из галереи / фото
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3">
          {mode === 'camera' ? (
            <>
              <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-black flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />

                {/* Viewfinder Overlay */}
                {!cameraError && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-56 h-56 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] relative">
                      <div className="absolute -top-0.5 -left-0.5 w-6 h-6 border-t-4 border-l-4 border-sky-400 rounded-tl-xl" />
                      <div className="absolute -top-0.5 -right-0.5 w-6 h-6 border-t-4 border-r-4 border-sky-400 rounded-tr-xl" />
                      <div className="absolute -bottom-0.5 -left-0.5 w-6 h-6 border-b-4 border-l-4 border-sky-400 rounded-bl-xl" />
                      <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 border-b-4 border-r-4 border-sky-400 rounded-br-xl" />
                    </div>
                  </div>
                )}

                {isStartingCamera && !cameraError && (
                  <div className="absolute inset-0 bg-black/70 flex flex-col items-center justify-center gap-2 text-white text-xs">
                    <div className="w-7 h-7 border-2 border-sky-400 border-t-transparent rounded-full animate-spin" />
                    <span>Запуск камеры...</span>
                  </div>
                )}

                {cameraError && (
                  <div className="absolute inset-0 bg-gray-950/90 p-5 flex flex-col items-center justify-center text-center gap-3">
                    <p className="text-xs text-amber-300 leading-relaxed">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => setMode('gallery')}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                    >
                      Загрузить фото из галереи
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                <span>Наведите камеру на QR-код Telegram клиента</span>
                <button
                  type="button"
                  onClick={() => setFacingMode(prev => (prev === 'environment' ? 'user' : 'environment'))}
                  className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold shrink-0"
                >
                  Сменить камеру
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                  e.target.value = '';
                }}
              />

              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={e => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={e => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) processFile(file);
                }}
                className={`cursor-pointer rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                  isDragging
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
                    : 'border-gray-300 dark:border-gray-700 hover:border-blue-400 bg-gray-50/70 dark:bg-gray-800/40'
                }`}
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Загруженный QR-код"
                    className="mx-auto max-h-48 rounded-lg object-contain mb-3 border border-gray-200 dark:border-gray-700"
                  />
                ) : (
                  <div className="mx-auto w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 14.625h2.25m2.25 0h2.25m-4.5 2.25v3.375m4.5-3.375v3.375m-2.25-1.125h2.25" />
                    </svg>
                  </div>
                )}

                <p className="text-sm font-bold text-gray-800 dark:text-gray-200">
                  {isDecodingImage ? 'Распознавание QR-кода...' : 'Выбрать скриншот / фото из галереи'}
                </p>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
                  Нажмите, перетащите картинку или вставьте из буфера (Ctrl+V)
                </p>
              </div>

              {galleryError && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                  {galleryError}
                </div>
              )}
            </div>
          )}

          <p className="text-[10px] text-gray-400 dark:text-gray-500 leading-relaxed">
            Подсказка: стандартный QR-код профиля Telegram содержит ссылку <code>t.me/username</code> (или телефон), поэтому сразу заполнит <b>@username</b>. Если QR содержит числовой <b>Chat ID</b>, CRM также автоматически запросит <b>@username</b> у бота.
          </p>
        </div>
      </div>
    </div>
  );
};
