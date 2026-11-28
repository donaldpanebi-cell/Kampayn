"use client";

import { formatFileSize } from "@/lib/audio/decode";
import { formatClock } from "@/lib/format";
import type { TrackInfo } from "@/hooks/useWorkspace";

interface TrackStripProps {
  track: TrackInfo;
  onRemove: () => void;
}

export function TrackStrip({ track, onRemove }: TrackStripProps) {
  return (
    <section className="panel track-strip" aria-label="Loaded track">
      <div className="track-ident">
        <span className="track-format">{track.format}</span>
        <div className="track-name-wrap">
          <span className="track-name" title={track.name}>
            {track.name}
          </span>
          <span className="track-sub">
            {formatClock(track.duration)} · {(track.sampleRate / 1000).toFixed(1)} kHz ·{" "}
            {track.channels === 1 ? "mono" : "stereo"} · {formatFileSize(track.size)}
          </span>
        </div>
      </div>
      <button type="button" className="button button-ghost" onClick={onRemove}>
        Remove track
      </button>
    </section>
  );
}
