"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Playback transport around an HTMLAudioElement.
 *
 * Using the media element (fed by an object URL) gives reliable seeking,
 * volume and "restart" behaviour across browsers without streaming the file
 * anywhere. Position is polled with requestAnimationFrame while playing so the
 * playhead stays smooth.
 */
export interface TransportState {
  playing: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  ready: boolean;
  error: string | null;
}

export interface TransportControls {
  play: () => void;
  pause: () => void;
  /** Direct access to the backing media element (gameplay clock). */
  getElement: () => HTMLAudioElement | null;
  toggle: () => void;
  seek: (time: number) => void;
  restart: () => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  seekBy: (delta: number) => void;
}

export function useTransport(
  src: string | null,
  options: { poll?: boolean } = {},
): [TransportState, TransportControls] {
  const poll = options.poll ?? true;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frameRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create the audio element once, on the client.
  useEffect(() => {
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = 0.85;
    audioRef.current = audio;
    return () => {
      audio.pause();
      audio.src = "";
      audioRef.current = null;
    };
  }, []);

  // Wire up a new source.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setReady(false);
    setError(null);

    if (!src) {
      audio.removeAttribute("src");
      audio.load();
      return;
    }

    audio.src = src;
    audio.load();

    const handleMetadata = () => {
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
      setReady(true);
    };
    const handleError = () => {
      setError("Playback failed. The browser may not support this audio codec.");
      setReady(false);
    };
    const handleEnded = () => {
      setPlaying(false);
      setCurrentTime(audio.duration || 0);
    };
    const handlePlay = () => setPlaying(true);
    const handlePause = () => setPlaying(false);
    const handleTimeUpdate = () => setCurrentTime(audio.currentTime);

    audio.addEventListener("loadedmetadata", handleMetadata);
    audio.addEventListener("error", handleError);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("timeupdate", handleTimeUpdate);

    return () => {
      audio.removeEventListener("loadedmetadata", handleMetadata);
      audio.removeEventListener("error", handleError);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("timeupdate", handleTimeUpdate);
    };
  }, [src]);

  // Smooth playhead while playing. Disabled while the gameplay preview owns the
  // audio clock so the editor does not re-render on every animation frame.
  useEffect(() => {
    if (!playing || !poll) return;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) setCurrentTime(audio.currentTime);
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [playing, poll]);

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    setError(null);
    void audio.play().catch((cause: unknown) => {
      setError(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "The browser blocked playback. Press play again to allow audio."
          : "Could not start playback.",
      );
    });
  }, []);

  const pause = useCallback(() => audioRef.current?.pause(), []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) play();
    else audio.pause();
  }, [play]);

  const seek = useCallback((time: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const limit = Number.isFinite(audio.duration) ? audio.duration : 0;
    const next = Math.min(Math.max(time, 0), limit || time);
    audio.currentTime = next;
    setCurrentTime(next);
  }, []);

  const restart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setCurrentTime(0);
    void audio.play().catch(() => {
      /* play() rejection is surfaced by the play handler */
    });
  }, []);

  const setVolume = useCallback((value: number) => {
    const clamped = Math.min(1, Math.max(0, value));
    const audio = audioRef.current;
    if (audio) {
      audio.volume = clamped;
      audio.muted = false;
    }
    setVolumeState(clamped);
    setMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      seek(audio.currentTime + delta);
    },
    [seek],
  );

  const state = useMemo<TransportState>(
    () => ({ playing, currentTime, duration, volume, muted, ready, error }),
    [playing, currentTime, duration, volume, muted, ready, error],
  );

  const getElement = useCallback(() => audioRef.current, []);

  const controls = useMemo<TransportControls>(
    () => ({ play, pause, getElement, toggle, seek, restart, setVolume, toggleMute, seekBy }),
    [play, pause, getElement, toggle, seek, restart, setVolume, toggleMute, seekBy],
  );

  return [state, controls];
}
