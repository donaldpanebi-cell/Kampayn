/**
 * Minimal, allocation-friendly radix-2 FFT.
 *
 * A hand-rolled transform keeps the analysis worker bundle small and avoids a
 * WASM payload; it is validated against a naive DFT in
 * `scripts/test-analysis.mts`.
 */
export class FFT {
  readonly size: number;
  private readonly cosTable: Float64Array;
  private readonly sinTable: Float64Array;
  private readonly reverse: Uint32Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error(`FFT size must be a power of two, received ${size}`);
    }
    this.size = size;
    const half = size >> 1;
    this.cosTable = new Float64Array(half);
    this.sinTable = new Float64Array(half);
    for (let i = 0; i < half; i++) {
      const angle = (-2 * Math.PI * i) / size;
      this.cosTable[i] = Math.cos(angle);
      this.sinTable[i] = Math.sin(angle);
    }

    let bits = 0;
    while (1 << bits < size) bits++;
    this.reverse = new Uint32Array(size);
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reverse[i] = r;
    }

    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
  }

  /**
   * Transforms a real frame and writes magnitudes for bins
   * `0 .. out.length - 1` (out.length should be size / 2).
   */
  magnitude(input: Float32Array | Float64Array, out: Float32Array): void {
    const { size, re, im, reverse, cosTable, sinTable } = this;

    for (let i = 0; i < size; i++) {
      re[i] = input[i];
      im[i] = 0;
    }

    // Bit-reversal permutation.
    for (let i = 0; i < size; i++) {
      const j = reverse[i];
      if (j > i) {
        let tmp = re[i];
        re[i] = re[j];
        re[j] = tmp;
        tmp = im[i];
        im[i] = im[j];
        im[j] = tmp;
      }
    }

    // Butterfly stages.
    for (let len = 2; len <= size; len <<= 1) {
      const half = len >> 1;
      const step = size / len;
      for (let start = 0; start < size; start += len) {
        for (let k = 0; k < half; k++) {
          const twiddle = k * step;
          const wr = cosTable[twiddle];
          const wi = sinTable[twiddle];
          const i0 = start + k;
          const i1 = i0 + half;
          const xr = re[i1] * wr - im[i1] * wi;
          const xi = re[i1] * wi + im[i1] * wr;
          re[i1] = re[i0] - xr;
          im[i1] = im[i0] - xi;
          re[i0] += xr;
          im[i0] += xi;
        }
      }
    }

    const bins = out.length;
    for (let i = 0; i < bins; i++) out[i] = Math.hypot(re[i], im[i]);
  }
}
