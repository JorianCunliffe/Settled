'use client';

import { useEffect, useCallback, useRef, useState } from 'react';
import { useRecorder } from './useRecorder';

interface InitData {
  id: string;
  storagePath: string;
  uploadToken: string;
}

export interface RecordingResult {
  id: string;
  shareUrl: string;
  durationMs: number;
}

interface RecordingPopupProps {
  title?: string;
  onComplete: (result: RecordingResult) => void;
  onCancel: () => void;
  onStateChange?: (state: string) => void;
}

function formatDuration(ms: number) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function RecordingPopup({ title, onComplete, onCancel, onStateChange }: RecordingPopupProps) {
  const [init, setInit] = useState<InitData | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const completedIdRef = useRef<string | null>(null);

  // Fetch a recording session from the API on mount
  useEffect(() => {
    fetch('/api/recordings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    })
      .then((r) => r.json())
      .then((json: { data: InitData | null; error: string | null }) => {
        if (json.error || !json.data) {
          setInitError(json.error ?? 'Could not create recording session');
        } else {
          setInit(json.data);
        }
      })
      .catch(() => setInitError('Network error — could not reach the recording API'));
  }, [title]);

  const handleComplete = useCallback(
    (url: string, durationMs: number) => {
      setShareUrl(url);
      if (init) {
        completedIdRef.current = init.id;
        onComplete({ id: init.id, shareUrl: url, durationMs });
      }
    },
    [init, onComplete],
  );

  const handleError = useCallback((e: Error) => {
    setInitError(e.message);
  }, []);

  const recorder = useRecorder(
    init
      ? {
          recordingId: init.id,
          storagePath: init.storagePath,
          uploadToken: init.uploadToken,
          onComplete: handleComplete,
          onError: handleError,
        }
      : {
          recordingId: '',
          storagePath: '',
          uploadToken: '',
          onComplete: handleComplete,
          onError: handleError,
        },
  );

  const { state, durationMs, error, webcamVideoRef, start, pause, resume, stop, cancel } = recorder;

  // Notify parent of state changes
  useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  // Auto-start once init is ready
  useEffect(() => {
    if (init && state === 'idle') {
      start();
    }
  }, [init, state, start]);

  const copyLink = useCallback(async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [shareUrl]);

  const isActive = state === 'recording' || state === 'paused';
  const isProcessing = state === 'uploading' || state === 'stopping' || state === 'requesting';
  const isDone = state === 'complete';
  const hasError = state === 'error' || !!initError;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 28,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 99999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 0,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          pointerEvents: 'all',
          background: 'rgba(17,17,17,0.96)',
          borderRadius: 16,
          boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '10px 16px',
          minWidth: 320,
          maxWidth: 560,
          backdropFilter: 'blur(12px)',
          border: '1px solid rgba(255,255,255,0.08)',
          color: '#fff',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: 14,
          userSelect: 'none',
        }}
      >
        {/* ── Initialising ── */}
        {!init && !initError && (
          <span style={{ color: '#888', flex: 1, textAlign: 'center' }}>
            Getting ready…
          </span>
        )}

        {/* ── Error ── */}
        {hasError && (
          <>
            <span style={{ color: '#f87171', flex: 1 }}>{initError ?? error ?? 'An error occurred'}</span>
            <button onClick={onCancel} style={btnStyle('#374151')}>
              Close
            </button>
          </>
        )}

        {/* ── Active recording ── */}
        {isActive && (
          <>
            {/* Webcam preview */}
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                overflow: 'hidden',
                flexShrink: 0,
                background: '#222',
                border: '2px solid #ef4444',
              }}
            >
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                ref={webcamVideoRef}
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            </div>

            {/* Indicator + timer */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: state === 'recording' ? '#ef4444' : '#6b7280',
                  animation: state === 'recording' ? 'pulse 1.5s infinite' : 'none',
                  flexShrink: 0,
                }}
              />
              <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 15, fontWeight: 600 }}>
                {formatDuration(durationMs)}
              </span>
              {state === 'paused' && (
                <span style={{ fontSize: 11, color: '#9ca3af', marginLeft: 2 }}>Paused</span>
              )}
            </div>

            {/* Controls */}
            {state === 'recording' ? (
              <button onClick={pause} title="Pause" style={btnStyle('#374151')}>
                ⏸
              </button>
            ) : (
              <button onClick={resume} title="Resume" style={btnStyle('#374151')}>
                ⏵
              </button>
            )}
            <button onClick={stop} title="Stop recording" style={btnStyle('#dc2626')}>
              ⏹ Stop
            </button>
            <button onClick={() => { cancel(); onCancel(); }} title="Cancel" style={btnStyle('transparent', '#6b7280')}>
              ✕
            </button>
          </>
        )}

        {/* ── Processing ── */}
        {isProcessing && (
          <>
            <Spinner />
            <span style={{ flex: 1, color: '#d1d5db' }}>
              {state === 'requesting' ? 'Requesting access…' : 'Processing recording…'}
            </span>
          </>
        )}

        {/* ── Complete ── */}
        {isDone && shareUrl && (
          <>
            <span style={{ color: '#4ade80', fontSize: 18, flexShrink: 0 }}>✓</span>
            <span
              style={{
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 12,
                color: '#9ca3af',
              }}
            >
              {shareUrl}
            </span>
            <button onClick={copyLink} style={btnStyle(copied ? '#166534' : '#374151')}>
              {copied ? 'Copied!' : 'Copy link'}
            </button>
            <button onClick={onCancel} style={btnStyle('transparent', '#6b7280')}>
              Done
            </button>
          </>
        )}
      </div>

      {/* Keyframe injection — only runs once in the page */}
      <style>{`
        @keyframes pulse {
          0%,100%{opacity:1}50%{opacity:.35}
        }
      `}</style>
    </div>
  );
}

function btnStyle(bg: string, color = '#fff'): React.CSSProperties {
  return {
    background: bg,
    border: 'none',
    borderRadius: 8,
    color,
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 500,
    padding: '5px 12px',
    whiteSpace: 'nowrap',
    flexShrink: 0,
  };
}

function Spinner() {
  return (
    <span
      style={{
        width: 16,
        height: 16,
        border: '2px solid #374151',
        borderTop: '2px solid #60a5fa',
        borderRadius: '50%',
        display: 'inline-block',
        animation: 'spin 0.8s linear infinite',
        flexShrink: 0,
      }}
    >
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
    </span>
  );
}
