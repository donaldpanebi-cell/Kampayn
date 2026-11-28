/** Decoding of user audio files, entirely in the browser. */

export interface DecodedAudio {
  /** mono mixdown used for waveform peaks and analysis */
  mono: Float32Array;
  sampleRate: number;
  duration: number;
  channels: number;
  /** compressed size in bytes */
  bytes: number;
}

const SUPPORTED_EXTENSIONS = ["mp3", "wav", "ogg", "oga", "m4a", "aac", "flac", "webm", "opus", "mp4"];

export function fileExtension(name: string): string {
  const index = name.lastIndexOf(".");
  return index === -1 ? "" : name.slice(index + 1).toLowerCase();
}

export function isProbablyAudio(file: File): boolean {
  if (file.type.startsWith("audio/")) return true;
  if (file.type === "video/mp4" || file.type === "video/webm") return true;
  return SUPPORTED_EXTENSIONS.includes(fileExtension(file.name));
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Decodes with an OfflineAudioContext so no user gesture / autoplay policy is
 * involved and nothing is sent anywhere.
 */
export async function decodeAudioFile(file: File): Promise<DecodedAudio> {
  if (file.size === 0) throw new Error("That file is empty.");
  if (!isProbablyAudio(file)) {
    throw new Error(
      `“${file.name}” does not look like an audio file. Supported formats: MP3, WAV, OGG, M4A/AAC, FLAC, WebM.`,
    );
  }

  const Context: typeof OfflineAudioContext =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!Context) {
    throw new Error("This browser does not support the Web Audio API, which Chart Lab needs.");
  }

  const arrayBuffer = await file.arrayBuffer();
  const context = new Context(1, 1, 44100);

  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(arrayBuffer);
  } catch {
    throw new Error(
      `The browser could not decode “${file.name}”. The file may be corrupt, DRM-protected, or use a codec this browser does not support.`,
    );
  }

  if (buffer.length === 0 || buffer.duration <= 0) {
    throw new Error(`“${file.name}” decoded to zero length.`);
  }

  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mono[i] += data[i];
  }
  if (channels > 1) {
    for (let i = 0; i < mono.length; i++) mono[i] /= channels;
  }

  return {
    mono,
    sampleRate: buffer.sampleRate,
    duration: buffer.duration,
    channels,
    bytes: file.size,
  };
}
