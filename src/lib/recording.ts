'use client';

/**
 * Programmatic API for the screen recorder.
 *
 * Usage (inside any client-side React component or event handler):
 *
 *   import { startRecording } from '@/lib/recording';
 *
 *   const result = await startRecording({ title: 'Task #42 walkthrough' });
 *   console.log(result.shareUrl); // permanent share link
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import { RecordingPopup, RecordingResult } from '@/components/recording/RecordingPopup';

export type { RecordingResult };

export interface RecordingOptions {
  /** Optional title stored with the recording metadata */
  title?: string;
  /** Called whenever the recorder transitions between states */
  onStateChange?: (state: string) => void;
}

/**
 * Opens the recording popup, captures screen + webcam + audio, uploads the
 * result to Supabase Storage, and resolves with the permanent share URL.
 *
 * Rejects if the user cancels or an unrecoverable error occurs.
 */
export function startRecording(options: RecordingOptions = {}): Promise<RecordingResult> {
  return new Promise<RecordingResult>((resolve, reject) => {
    const container = document.createElement('div');
    container.setAttribute('data-recording-root', 'true');
    document.body.appendChild(container);

    const root = createRoot(container);

    function unmount() {
      // Schedule unmount after current render cycle to avoid React warnings
      setTimeout(() => {
        root.unmount();
        if (document.body.contains(container)) {
          document.body.removeChild(container);
        }
      }, 0);
    }

    root.render(
      React.createElement(RecordingPopup, {
        title: options.title,
        onStateChange: options.onStateChange,
        onComplete: (result: RecordingResult) => {
          unmount();
          resolve(result);
        },
        onCancel: () => {
          unmount();
          reject(new Error('Recording cancelled'));
        },
      }),
    );
  });
}
