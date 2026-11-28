"use client";

import { useRef, useState } from "react";

interface UploadPanelProps {
  onFile: (file: File) => void;
  onSample: () => void;
  loading: boolean;
  error: string | null;
}

const FORMATS = ["MP3", "WAV", "OGG", "M4A", "FLAC", "WEBM"];

export function UploadPanel({ onFile, onSample, loading, error }: UploadPanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  return (
    <section className="panel upload-panel">
      <div
        className={`dropzone${dragging ? " is-dragging" : ""}${loading ? " is-busy" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <div className="dropzone-glyph" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M24 33V11" strokeLinecap="round" />
            <path d="M15 20l9-9 9 9" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M9 32v4a3 3 0 003 3h24a3 3 0 003-3v-4" strokeLinecap="round" />
          </svg>
        </div>

        <h2>{loading ? "Reading your track…" : "Drop a track to start a session"}</h2>
        <p className="dropzone-copy">
          Load the song you want to chart. Everything is decoded, analysed and played inside this
          browser tab — the audio is never uploaded.
        </p>

        <div className="dropzone-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={() => inputRef.current?.click()}
            disabled={loading}
          >
            Choose audio file
          </button>
          <button type="button" className="button" onClick={onSample} disabled={loading}>
            Load sample loop
          </button>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.opus,.webm"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onFile(file);
            event.target.value = "";
          }}
        />

        <ul className="format-list">
          {FORMATS.map((format) => (
            <li key={format}>{format}</li>
          ))}
        </ul>
      </div>

      {error ? (
        <div className="notice notice-error" role="alert">
          <strong>Could not load that file.</strong>
          <span>{error}</span>
        </div>
      ) : null}

      <div className="upload-notes">
        <div>
          <h3>What this build does</h3>
          <p>Waveform inspection, transport, a real analysis pass (tempo, beats, onsets, energy, bands, accents), four-lane Easy/Hard chart generation, editing, JSON/CSV export and a playable falling-tile preview.</p>
        </div>
        <div>
          <h3>What it does not do yet</h3>
          <p>No multiplayer, online rooms, leaderboards or accounts, and nothing is saved after a refresh. Gameplay is a local single-player preview.</p>
        </div>
      </div>
    </section>
  );
}
