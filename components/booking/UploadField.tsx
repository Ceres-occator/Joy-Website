'use client';

import { useEffect, useId, useMemo, useRef } from 'react';
import { FileText, ImagePlus } from 'lucide-react';

type UploadFieldProps = {
  label: string;
  hint?: string;
  file: File | null;
  onChange: (file: File | null) => void;
  accept?: string;
  /** Shown in red under the field, e.g. after a submit attempt with nothing attached */
  error?: string | null;
};

/** A file picker that shows what was attached (thumbnail + name) with a Replace action. */
export default function UploadField({
  label,
  hint,
  file,
  onChange,
  accept = 'image/*',
  error,
}: UploadFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const previewUrl = useMemo(
    () => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null),
    [file]
  );

  // Free the object URL when the file changes or the field unmounts
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const sizeLabel = file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : '';

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="block text-sm font-medium text-gray-900 dark:text-gray-100">
        {label}
      </label>
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        aria-describedby={hint ? `${inputId}-hint` : undefined}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.files?.[0] || null)}
      />

      {file ? (
        <div className="flex items-center gap-3 rounded-md border border-gray-200 dark:border-gray-800 bg-white dark:bg-transparent p-2 pr-3">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-gray-100 flex items-center justify-center">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={previewUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <FileText className="w-5 h-5 text-gray-500" strokeWidth={1.5} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm text-gray-900 dark:text-gray-100">{file.name}</p>
            <p className="text-xs text-gray-600 dark:text-gray-300">{sizeLabel}</p>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-sm font-medium text-emerald-700 hover:underline underline-offset-4"
          >
            Replace
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`neu-btn w-full flex items-center justify-center gap-2 px-4 py-3 text-sm ${
            error ? 'border-red-400 dark:border-red-500' : ''
          }`}
        >
          <ImagePlus className="w-4 h-4" strokeWidth={1.5} />
          Choose photo
        </button>
      )}

      {error ? (
        <p className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-xs text-gray-600 dark:text-gray-300">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
