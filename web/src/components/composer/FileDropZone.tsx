import { Camera, Image, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { prefersNativeCameraCapture } from '../../utils/camera.js';
import { formatBytes } from '../../utils/format.js';
import { Button } from '../ui/Button.js';
import { CameraCaptureModal } from './CameraCaptureModal.js';

interface FileDropZoneProps {
  stagedFiles: readonly File[];
  onAddFiles: (files: readonly File[]) => void;
  onClearStaged: () => void;
  onSendFiles: () => void;
}

function HiddenPickerInputs({
  fileInputRef,
  photoInputRef,
  nativeCameraRef,
  onChange,
}: {
  fileInputRef: RefObject<HTMLInputElement | null>;
  photoInputRef: RefObject<HTMLInputElement | null>;
  nativeCameraRef: RefObject<HTMLInputElement | null>;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        aria-label={t('composer.chooseFiles')}
        data-testid="file-picker-input"
        className="sr-only"
        onChange={onChange}
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        aria-label={t('composer.choosePhotos')}
        data-testid="photo-picker-input"
        className="sr-only"
        onChange={onChange}
      />
      <input
        ref={nativeCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label={t('composer.takePhoto')}
        data-testid="native-camera-input"
        className="sr-only"
        onChange={onChange}
      />
    </>
  );
}

function StagedFilesList({
  stagedFiles,
  onClearStaged,
  onSendFiles,
}: {
  stagedFiles: readonly File[];
  onClearStaged: () => void;
  onSendFiles: () => void;
}) {
  const { t, i18n } = useTranslation();
  if (stagedFiles.length === 0) return null;
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-[var(--cb-border)] bg-[var(--cb-bg)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {t('composer.stagedFiles', { count: stagedFiles.length })}
        </span>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClearStaged}>
            {t('composer.clearStaged')}
          </Button>
          <Button variant="primary" onClick={onSendFiles} data-testid="send-files-btn">
            {t('composer.sendButton')}
          </Button>
        </div>
      </div>
      <ul className="max-h-32 space-y-1 overflow-y-auto text-xs tabular-nums text-[var(--cb-muted)]">
        {stagedFiles.map((f, idx) => (
          <li key={`${f.name}-${idx}`} className="flex justify-between gap-2 truncate">
            <span className="truncate">{f.name}</span>
            <span>{formatBytes(f.size, i18n.language)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DropZoneActions({
  onChooseFiles,
  onChoosePhotos,
  onTakePhoto,
}: {
  onChooseFiles: () => void;
  onChoosePhotos: () => void;
  onTakePhoto: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="secondary" onClick={onChooseFiles}>
          <Upload size={16} aria-hidden="true" />
          {t('composer.chooseFiles')}
        </Button>
        <Button variant="secondary" onClick={onChoosePhotos} data-testid="choose-photos-btn">
          <Image size={16} aria-hidden="true" />
          {t('composer.choosePhotos')}
        </Button>
        <Button variant="secondary" onClick={onTakePhoto} data-testid="take-photo-btn">
          <Camera size={16} aria-hidden="true" />
          {t('composer.takePhoto')}
        </Button>
      </div>
      <p className="mt-2 text-xs text-[var(--cb-muted)]">{t('composer.dropOrPaste')}</p>
    </>
  );
}

export function FileDropZone({
  stagedFiles,
  onAddFiles,
  onClearStaged,
  onSendFiles,
}: FileDropZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? []);
    if (list.length > 0) onAddFiles(list);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) onAddFiles(list);
  };

  const handleTakePhotoClick = () => {
    if (prefersNativeCameraCapture()) {
      nativeCameraRef.current?.click();
      return;
    }
    setCameraOpen(true);
  };

  return (
    <div className="mt-5 border-t border-[var(--cb-border)] pt-4">
      <HiddenPickerInputs
        fileInputRef={fileInputRef}
        photoInputRef={photoInputRef}
        nativeCameraRef={nativeCameraRef}
        onChange={handleInputChange}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
          dragging
            ? 'border-[var(--cb-primary)] bg-[var(--cb-bg)]'
            : 'border-[var(--cb-control-border)]'
        }`}
      >
        <DropZoneActions
          onChooseFiles={() => fileInputRef.current?.click()}
          onChoosePhotos={() => photoInputRef.current?.click()}
          onTakePhoto={handleTakePhotoClick}
        />
      </div>
      <StagedFilesList
        stagedFiles={stagedFiles}
        onClearStaged={onClearStaged}
        onSendFiles={onSendFiles}
      />
      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => onAddFiles([file])}
        onFallbackUpload={() => photoInputRef.current?.click()}
      />
    </div>
  );
}
