'use client';

import { useRef, useState, useCallback, useEffect, RefObject } from 'react';
import { createClient } from '@/lib/supabase/client';

export type RecorderState =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'paused'
  | 'stopping'
  | 'uploading'
  | 'complete'
  | 'error';

interface UseRecorderOptions {
  recordingId: string;
  storagePath: string;
  uploadToken: string;
  onComplete: (shareUrl: string, durationMs: number) => void;
  onError: (error: Error) => void;
}

interface UseRecorderReturn {
  state: RecorderState;
  durationMs: number;
  error: string | null;
  webcamVideoRef: RefObject<HTMLVideoElement>;
  start: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  cancel: () => void;
}

export function useRecorder({
  recordingId,
  storagePath,
  uploadToken,
  onComplete,
  onError,
}: UseRecorderOptions): UseRecorderReturn {
  const [state, setState] = useState<RecorderState>('idle');
  const [durationMs, setDurationMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const userStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startTimeRef = useRef<number>(0);
  const pausedMsRef = useRef<number>(0);
  const pauseStartRef = useRef<number>(0);

  const stopTracks = useCallback(() => {
    displayStreamRef.current?.getTracks().forEach((t) => t.stop());
    userStreamRef.current?.getTracks().forEach((t) => t.stop());
    displayStreamRef.current = null;
    userStreamRef.current = null;
  }, []);

  const teardown = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => null);
    audioCtxRef.current = null;
    stopTracks();
    chunksRef.current = [];
  }, [stopTracks]);

  const start = useCallback(async () => {
    setState('requesting');
    setError(null);

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      displayStreamRef.current = displayStream;

      const userStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      userStreamRef.current = userStream;

      // Webcam live preview (visible in the floating popup)
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = new MediaStream(userStream.getVideoTracks());
        webcamVideoRef.current.muted = true;
        await webcamVideoRef.current.play();
      }

      // Offscreen screen video element
      const screenVideo = document.createElement('video');
      screenVideo.srcObject = displayStream;
      screenVideo.muted = true;
      screenVideoRef.current = screenVideo;
      await screenVideo.play();

      // Canvas sized to the screen capture
      const videoTrack = displayStream.getVideoTracks()[0];
      const settings = videoTrack?.getSettings() ?? {};
      const W = (settings.width as number | undefined) ?? 1920;
      const H = (settings.height as number | undefined) ?? 1080;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d')!;

      // Draw loop: screen full-frame + webcam PIP (bottom-right, rounded rect)
      const drawFrame = () => {
        ctx.drawImage(screenVideo, 0, 0, W, H);

        const wv = webcamVideoRef.current;
        if (wv && wv.readyState >= 2 && wv.videoWidth > 0) {
          const pipW = Math.round(W * 0.22);
          const pipH = Math.round((pipW * wv.videoHeight) / wv.videoWidth);
          const x = W - pipW - 24;
          const y = H - pipH - 24;
          const radius = 14;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(x + radius, y);
          ctx.lineTo(x + pipW - radius, y);
          ctx.quadraticCurveTo(x + pipW, y, x + pipW, y + radius);
          ctx.lineTo(x + pipW, y + pipH - radius);
          ctx.quadraticCurveTo(x + pipW, y + pipH, x + pipW - radius, y + pipH);
          ctx.lineTo(x + radius, y + pipH);
          ctx.quadraticCurveTo(x, y + pipH, x, y + pipH - radius);
          ctx.lineTo(x, y + radius);
          ctx.quadraticCurveTo(x, y, x + radius, y);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(wv, x, y, pipW, pipH);
          ctx.restore();
        }

        animFrameRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      // Mixed audio: system audio (if available) + microphone
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const dest = audioCtx.createMediaStreamDestination();

      const sysAudio = displayStream.getAudioTracks();
      if (sysAudio.length > 0) {
        audioCtx.createMediaStreamSource(new MediaStream(sysAudio)).connect(dest);
      }
      audioCtx
        .createMediaStreamSource(new MediaStream(userStream.getAudioTracks()))
        .connect(dest);

      // Combined video (canvas) + mixed audio
      const combined = new MediaStream([
        ...canvas.captureStream(30).getVideoTracks(),
        ...dest.stream.getAudioTracks(),
      ]);

      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm'].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const recorder = new MediaRecorder(combined, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (animFrameRef.current !== null) {
          cancelAnimationFrame(animFrameRef.current);
          animFrameRef.current = null;
        }

        const blob = new Blob(chunksRef.current, { type: mimeType ?? 'video/webm' });
        const duration = Date.now() - startTimeRef.current - pausedMsRef.current;

        setState('uploading');

        try {
          const supabase = createClient();
          const { error: uploadErr } = await supabase.storage
            .from('recordings')
            .uploadToSignedUrl(storagePath, uploadToken, blob, {
              contentType: mimeType ?? 'video/webm',
            });

          if (uploadErr) throw new Error(uploadErr.message);

          const res = await fetch(`/api/recordings/${recordingId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ durationMs: duration, status: 'complete' }),
          });
          const json: { data: { shareUrl: string } | null; error: string | null } =
            await res.json();

          if (!res.ok || json.error || !json.data?.shareUrl) {
            throw new Error(json.error ?? 'Failed to finalize recording');
          }

          setState('complete');
          onComplete(json.data.shareUrl, duration);
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Upload failed';
          setError(msg);
          setState('error');
          onError(new Error(msg));
          await fetch(`/api/recordings/${recordingId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'failed' }),
          }).catch(() => null);
        } finally {
          teardown();
        }
      };

      // Auto-stop when the user ends the screen share from the browser UI
      videoTrack?.addEventListener('ended', () => {
        if (recorderRef.current?.state !== 'inactive') recorderRef.current?.stop();
      });

      recorder.start(1000);
      startTimeRef.current = Date.now();
      pausedMsRef.current = 0;

      setState('recording');

      timerRef.current = setInterval(() => {
        if (recorderRef.current?.state === 'recording') {
          setDurationMs(Date.now() - startTimeRef.current - pausedMsRef.current);
        }
      }, 250);
    } catch (e) {
      teardown();
      const msg = e instanceof Error ? e.message : 'Could not start recording';
      setError(msg);
      setState('error');
      onError(new Error(msg));
    }
  }, [recordingId, storagePath, uploadToken, teardown, onComplete, onError]);

  const pause = useCallback(() => {
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.pause();
      pauseStartRef.current = Date.now();
      setState('paused');
    }
  }, []);

  const resume = useCallback(() => {
    if (recorderRef.current?.state === 'paused') {
      pausedMsRef.current += Date.now() - pauseStartRef.current;
      recorderRef.current.resume();
      setState('recording');
    }
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      stopTracks();
      recorderRef.current.stop();
      setState('stopping');
    }
  }, [stopTracks]);

  const cancel = useCallback(() => {
    if (recorderRef.current?.state !== 'inactive') recorderRef.current?.stop();
    teardown();
    setState('idle');
    setDurationMs(0);
    setError(null);
  }, [teardown]);

  useEffect(() => () => { teardown(); }, [teardown]);

  return { state, durationMs, error, webcamVideoRef, start, pause, resume, stop, cancel };
}
