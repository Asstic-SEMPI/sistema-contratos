'use client';

import React, { useRef, useState } from 'react';
import { Upload, FileText, X } from 'lucide-react';

interface FileDropzoneProps {
  label: string;
  helperText?: string;
  accept: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  requiredBadge?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileDropzone({
  label,
  helperText,
  accept,
  file,
  onFileChange,
  requiredBadge,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onFileChange(dropped);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold uppercase tracking-wide text-slate-700">
          {label}
        </label>
        {requiredBadge && (
          <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-[#F8FAFC] border border-[#E2E8F0] text-slate-600 rounded-sm">
            {requiredBadge}
          </span>
        )}
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`border border-dashed rounded-sm p-4 transition-colors cursor-pointer ${
          dragging
            ? 'border-sempi-plum bg-sempi-plum-light'
            : file
              ? 'border-[#335C67]/40 bg-white'
              : 'border-[#E2E8F0] bg-[#F8FAFC]/70 hover:bg-white hover:border-slate-400'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => {
            const selected = e.target.files?.[0] ?? null;
            onFileChange(selected);
          }}
        />

        {file ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-sm bg-[#335C67]/10 text-[#335C67] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                  {file.name}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {formatBytes(file.size)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFileChange(null);
                if (inputRef.current) inputRef.current.value = '';
              }}
              className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-sm transition-colors"
              title="Remover arquivo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-center py-2">
            <Upload className="w-5 h-5 text-slate-400 mb-1.5" />
            <div className="text-xs font-medium text-slate-700">
              Arraste o arquivo aqui ou <span className="text-sempi-plum underline">selecione do computador</span>
            </div>
            {helperText && (
              <div className="text-[11px] font-mono text-slate-500 mt-1">{helperText}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
