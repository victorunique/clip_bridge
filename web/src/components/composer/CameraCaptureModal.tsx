import { Camera, Check, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import { buildCapturedPhotoName, mapCameraErrorKey, stopMediaStream } from '../../utils/camera.js';
import { Button } from '../ui/Button.js';

type FacingMode = 'environment' | 'user';

interface CameraCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
  onFallbackUpload: () => void;
}

async function requestCameraStream(facingMode: FacingMode): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('UNSUPPORTED');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode }, audio: false });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'name' in err) {
      const name = String((err as { name: unknown }).name);
      if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
        return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
    }
    throw err;
  }
}

function captureVideoFrame(video: HTMLVideoElement): Promise<File | null> {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0, width, height);
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve(new File([blob], buildCapturedPhotoName(), { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92,
    );
  });
}

function useCameraStream(open: boolean, facingMode: FacingMode, paused: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || paused) {
      setStream(null);
      setLoading(false);
      return;
    }
    let active = true;
    let acquired: MediaStream | null = null;
    setLoading(true);
    setErrorKey(null);
    void requestCameraStream(facingMode)
      .then((nextStream) => {
        if (!active) {
          stopMediaStream(nextStream);
          return;
        }
        acquired = nextStream;
        setStream(nextStream);
      })
      .catch((err: unknown) => {
        if (active) setErrorKey(mapCameraErrorKey(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      stopMediaStream(acquired);
    };
  }, [open, facingMode, paused]);

  return { stream, loading, errorKey };
}

function CameraErrorView({
  errorKey,
  onFallbackUpload,
}: {
  errorKey: string;
  onFallbackUpload: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="space-y-4 rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-6 text-center"
    >
      <p className="text-sm text-[var(--cb-danger)]">{t(errorKey)}</p>
      <Button variant="secondary" onClick={onFallbackUpload}>
        <Upload size={16} aria-hidden="true" />
        {t('camera.fallbackUpload')}
      </Button>
    </div>
  );
}

function CameraPreviewView({
  previewUrl,
  onRetake,
  onConfirm,
}: {
  previewUrl: string;
  onRetake: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-lg border border-[var(--cb-border)] bg-black">
        <img
          src={previewUrl}
          alt={t('camera.title')}
          className="mx-auto max-h-[60vh] w-full object-contain"
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onRetake} data-testid="camera-retake-btn">
          <RotateCcw size={16} aria-hidden="true" />
          {t('camera.retake')}
        </Button>
        <Button variant="primary" onClick={onConfirm} data-testid="camera-use-btn">
          <Check size={16} aria-hidden="true" />
          {t('camera.usePhoto')}
        </Button>
      </div>
    </div>
  );
}

function CameraLiveView({
  videoRef,
  loading,
  canCapture,
  onSwitchCamera,
  onCapture,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  loading: boolean;
  canCapture: boolean;
  onSwitchCamera: () => void;
  onCapture: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-lg border border-[var(--cb-border)] bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="mx-auto max-h-[60vh] w-full object-contain"
        />
        {loading && (
          <p className="absolute inset-0 flex items-center justify-center bg-black/50 text-sm text-white">
            {t('camera.starting')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={onSwitchCamera} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" />
          {t('camera.switchCamera')}
        </Button>
        <Button
          variant="primary"
          onClick={onCapture}
          disabled={loading || !canCapture}
          data-testid="camera-shutter-btn"
        >
          <Camera size={16} aria-hidden="true" />
          {t('camera.capture')}
        </Button>
      </div>
    </div>
  );
}

function useCameraModalEffects(
  open: boolean,
  stream: MediaStream | null,
  capturedFile: File | null,
  videoRef: RefObject<HTMLVideoElement | null>,
  onClose: () => void,
  onReset: () => void,
): string | null {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      onReset();
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, onReset]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream, videoRef]);

  useEffect(() => {
    if (!capturedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(capturedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [capturedFile]);

  return previewUrl;
}

function CameraModalBody({
  effectiveError,
  previewUrl,
  videoRef,
  loading,
  canCapture,
  onFallback,
  onRetake,
  onConfirm,
  onSwitchCamera,
  onCapture,
}: {
  effectiveError: string | null;
  previewUrl: string | null;
  videoRef: RefObject<HTMLVideoElement | null>;
  loading: boolean;
  canCapture: boolean;
  onFallback: () => void;
  onRetake: () => void;
  onConfirm: () => void;
  onSwitchCamera: () => void;
  onCapture: () => void;
}) {
  if (effectiveError) {
    return <CameraErrorView errorKey={effectiveError} onFallbackUpload={onFallback} />;
  }
  if (previewUrl) {
    return <CameraPreviewView previewUrl={previewUrl} onRetake={onRetake} onConfirm={onConfirm} />;
  }
  return (
    <CameraLiveView
      videoRef={videoRef}
      loading={loading}
      canCapture={canCapture}
      onSwitchCamera={onSwitchCamera}
      onCapture={onCapture}
    />
  );
}

export function CameraCaptureModal({
  open,
  onClose,
  onCapture,
  onFallbackUpload,
}: CameraCaptureModalProps) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [captureErrorKey, setCaptureErrorKey] = useState<string | null>(null);
  const { stream, loading, errorKey } = useCameraStream(open, facingMode, capturedFile !== null);

  useModalFocus(open, dialogRef);
  const previewUrl = useCameraModalEffects(
    open,
    stream,
    capturedFile,
    videoRef,
    onClose,
    useCallback(() => {
      setCapturedFile(null);
      setCaptureErrorKey(null);
    }, []),
  );

  if (!open) return null;

  const handleCapture = async () => {
    if (!videoRef.current) return;
    setCaptureErrorKey(null);
    const file = await captureVideoFrame(videoRef.current);
    if (!file) setCaptureErrorKey('camera.captureFailed');
    else setCapturedFile(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      data-testid="camera-capture-modal"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-xl rounded-xl border border-[var(--cb-border)] bg-[var(--cb-surface)] p-5 shadow-xl"
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="camera-modal-title" className="text-base font-semibold">
            {t('camera.title')}
          </h2>
          <Button variant="ghost" onClick={onClose} aria-label={t('app.close')}>
            <X size={18} aria-hidden="true" />
          </Button>
        </div>
        <CameraModalBody
          effectiveError={errorKey ?? captureErrorKey}
          previewUrl={previewUrl}
          videoRef={videoRef}
          loading={loading}
          canCapture={stream !== null}
          onFallback={() => {
            onClose();
            onFallbackUpload();
          }}
          onRetake={() => setCapturedFile(null)}
          onConfirm={() => {
            if (capturedFile) onCapture(capturedFile);
            onClose();
          }}
          onSwitchCamera={() =>
            setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
          }
          onCapture={() => void handleCapture()}
        />
      </div>
    </div>
  );
}
