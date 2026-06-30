/**
 * qr — a tiny, dependency-free, SSR-safe QR encoder for Drop links.
 *
 * The platform already ships `@shippie/qr` (brand-styled, async, DOM/canvas via
 * `qr-code-styling`) which is great for the kiosk/marketplace render but is
 * client-only and asynchronous — awkward to render synchronously on the Drop
 * result and to unit-test under vitest. This module is a self-contained
 * byte-mode encoder: synchronous, no DOM, deterministic, returns either a raw
 * module matrix or an inline `<svg>`. Error-correction level L (we want room for
 * a longish `#key=` URL, not redundancy under a logo). Mask pattern 0 is applied
 * unconditionally — a fixed mask keeps output deterministic and scans fine for
 * URLs; we don't run the mask-penalty optimiser.
 *
 * Scope: byte mode, versions 1–10, ECC level L. That covers up to ~270 bytes,
 * comfortably more than any Drop link. Longer input throws.
 */

export interface QrMatrix {
  /** Modules per side. */
  size: number;
  /** Row-major dark/light grid; `modules[row][col]` true = dark. */
  modules: boolean[][];
}

export interface QrSvgOptions {
  /** Pixel side of the rendered SVG. Default 220. */
  size?: number;
  /** Quiet-zone modules around the code. Default 4 (spec minimum). */
  margin?: number;
  /** Dark-module fill. Default '#14120F'. */
  fg?: string;
  /** Background fill. Default '#FAF7EF'. Pass 'transparent' to skip. */
  bg?: string;
}

// ---------------------------------------------------------------------------
// GF(256) arithmetic for Reed–Solomon (primitive 0x11d, generator 2).
// ---------------------------------------------------------------------------
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecCount: number): number[] {
  const gen = rsGenerator(ecCount);
  const res = new Array(ecCount).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < gen.length; i++) res[i] ^= gfMul(gen[i], factor);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Version capacity table (byte mode, ECC level L).
// dataCodewords = total data codewords; ecPerBlock × blocks = EC codewords.
// Versions 1–10, single EC group (levels L for these versions use 1 group).
// ---------------------------------------------------------------------------
interface VersionSpec {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  blocks: number;
}

// Source: QR spec Table-9 (level L). For v1–10, L is a single block group
// except v10 which is 2 blocks. dataCodewords = total - ec*blocks.
const VERSIONS: VersionSpec[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 7, blocks: 1 },
  { version: 2, totalCodewords: 44, ecPerBlock: 10, blocks: 1 },
  { version: 3, totalCodewords: 70, ecPerBlock: 15, blocks: 1 },
  { version: 4, totalCodewords: 100, ecPerBlock: 20, blocks: 1 },
  { version: 5, totalCodewords: 134, ecPerBlock: 26, blocks: 1 },
  { version: 6, totalCodewords: 172, ecPerBlock: 18, blocks: 2 },
  { version: 7, totalCodewords: 196, ecPerBlock: 20, blocks: 2 },
  { version: 8, totalCodewords: 242, ecPerBlock: 24, blocks: 2 },
  { version: 9, totalCodewords: 292, ecPerBlock: 30, blocks: 2 },
  { version: 10, totalCodewords: 346, ecPerBlock: 18, blocks: 4 },
];

function dataCapacity(spec: VersionSpec): number {
  return spec.totalCodewords - spec.ecPerBlock * spec.blocks;
}

/** Byte-mode character-count indicator is 8 bits for v1–9, 16 bits for v10+. */
function charCountBits(version: number): number {
  return version >= 10 ? 16 : 8;
}

function sizeForVersion(version: number): number {
  return 17 + version * 4;
}

// ---------------------------------------------------------------------------
// Bit buffer
// ---------------------------------------------------------------------------
class BitBuffer {
  bits: number[] = [];
  put(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i--) this.bits.push((value >>> i) & 1);
  }
  get length(): number {
    return this.bits.length;
  }
}

// ---------------------------------------------------------------------------
// Matrix construction
// ---------------------------------------------------------------------------
type Cell = boolean | null;

function placeFinder(grid: Cell[][], row: number, col: number): void {
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || rr >= grid.length || cc < 0 || cc >= grid.length) continue;
      const dark =
        (r >= 0 && r <= 6 && (c === 0 || c === 6)) ||
        (c >= 0 && c <= 6 && (r === 0 || r === 6)) ||
        (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      grid[rr][cc] = dark;
    }
  }
}

const ALIGNMENT_POSITIONS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

function placeAlignment(grid: Cell[][], version: number): void {
  const positions = ALIGNMENT_POSITIONS[version] ?? [];
  for (const r of positions) {
    for (const c of positions) {
      // Skip the three that overlap finder patterns.
      if ((r === 6 && c === 6) || (r === 6 && c === positions[positions.length - 1]) || (r === positions[positions.length - 1] && c === 6)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          grid[r + dr][c + dc] = dark;
        }
      }
    }
  }
}

function placeTiming(grid: Cell[][]): void {
  const n = grid.length;
  for (let i = 8; i < n - 8; i++) {
    const dark = i % 2 === 0;
    if (grid[6][i] === null) grid[6][i] = dark;
    if (grid[i][6] === null) grid[i][6] = dark;
  }
}

function reserveFormat(grid: Cell[][]): void {
  const n = grid.length;
  // Dark module (always dark) at (4*version+9, 8) == (n-8, 8).
  grid[n - 8][8] = true;
  for (let i = 0; i <= 8; i++) {
    if (grid[8][i] === null) grid[8][i] = false;
    if (grid[i][8] === null) grid[i][8] = false;
  }
  for (let i = 0; i < 8; i++) {
    if (grid[8][n - 1 - i] === null) grid[8][n - 1 - i] = false;
    if (grid[n - 1 - i][8] === null) grid[n - 1 - i][8] = false;
  }
}

// Mask 0: (row + col) % 2 === 0.
function maskBit(row: number, col: number): boolean {
  return (row + col) % 2 === 0;
}

function placeData(grid: Cell[][], data: number[]): void {
  const n = grid.length;
  const bits: number[] = [];
  for (const byte of data) for (let i = 7; i >= 0; i--) bits.push((byte >>> i) & 1);

  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col > 0; col -= 2) {
    const c = col === 6 ? col - 1 : col; // skip the timing column
    for (let i = 0; i < n; i++) {
      const row = upward ? n - 1 - i : i;
      for (let cc = 0; cc < 2; cc++) {
        const dc = c - cc;
        if (grid[row][dc] !== null) continue;
        let dark = bitIdx < bits.length ? bits[bitIdx] === 1 : false;
        bitIdx++;
        if (maskBit(row, dc)) dark = !dark;
        grid[row][dc] = dark;
      }
    }
    upward = !upward;
  }
}

// Format info for ECC level L + mask 0. Precomputed 15-bit string.
// EC level L = 0b01, mask 0 = 0b000 -> data 0b01000. BCH + mask 0x5412.
function placeFormatInfo(grid: Cell[][]): void {
  const n = grid.length;
  const FORMAT_L_MASK0 = 0b111011111000100; // (0b01000 bch) xor 0x5412
  const bits: number[] = [];
  for (let i = 14; i >= 0; i--) bits.push((FORMAT_L_MASK0 >>> i) & 1);

  // Around top-left finder.
  for (let i = 0; i <= 5; i++) grid[8][i] = bits[i] === 1;
  grid[8][7] = bits[6] === 1;
  grid[8][8] = bits[7] === 1;
  grid[7][8] = bits[8] === 1;
  for (let i = 9; i < 15; i++) grid[14 - i][8] = bits[i] === 1;

  // Around top-right + bottom-left finders.
  for (let i = 0; i <= 7; i++) grid[n - 1 - i][8] = bits[i] === 1;
  for (let i = 8; i < 15; i++) grid[8][n - 15 + i] = bits[i] === 1;
}

/** Build the byte-mode data codeword stream for the chosen version. */
function buildCodewords(bytes: number[], spec: VersionSpec): number[] {
  const buffer = new BitBuffer();
  buffer.put(0b0100, 4); // byte mode
  buffer.put(bytes.length, charCountBits(spec.version));
  for (const b of bytes) buffer.put(b, 8);

  const capacityBits = dataCapacity(spec) * 8;
  // Terminator (up to 4 zero bits).
  const remaining = capacityBits - buffer.length;
  buffer.put(0, Math.min(4, Math.max(0, remaining)));
  // Pad to a byte boundary.
  while (buffer.length % 8 !== 0) buffer.bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < buffer.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | buffer.bits[i + j];
    dataCodewords.push(v);
  }
  // Pad bytes 0xEC, 0x11 alternating.
  const pads = [0xec, 0x11];
  let p = 0;
  while (dataCodewords.length < dataCapacity(spec)) dataCodewords.push(pads[p++ % 2]);

  // Split into blocks, RS-encode, interleave.
  const dataPerBlock = dataCapacity(spec) / spec.blocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCodewords.slice(b * dataPerBlock, (b + 1) * dataPerBlock);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
  }

  const result: number[] = [];
  for (let i = 0; i < dataPerBlock; i++) {
    for (const block of dataBlocks) result.push(block[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of ecBlocks) result.push(block[i]);
  }
  return result;
}

function utf8Bytes(text: string): number[] {
  if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(text));
  // Minimal fallback.
  const out: number[] = [];
  for (const ch of unescape(encodeURIComponent(text))) out.push(ch.charCodeAt(0));
  return out;
}

/**
 * Encode `text` into a QR module matrix (byte mode, ECC level L, mask 0).
 * Throws if the string is too long for version 10.
 */
export function encodeQr(text: string): QrMatrix {
  const bytes = utf8Bytes(text);
  const spec = VERSIONS.find((v) => bytes.length + Math.ceil(charCountBits(v.version) / 8) + 1 <= dataCapacity(v));
  if (!spec) {
    throw new Error('qr: input too long (max ~270 bytes for this encoder)');
  }

  const n = sizeForVersion(spec.version);
  const grid: Cell[][] = Array.from({ length: n }, () => new Array<Cell>(n).fill(null));

  placeFinder(grid, 0, 0);
  placeFinder(grid, 0, n - 7);
  placeFinder(grid, n - 7, 0);
  placeAlignment(grid, spec.version);
  placeTiming(grid);
  reserveFormat(grid);

  const codewords = buildCodewords(bytes, spec);
  placeData(grid, codewords);
  placeFormatInfo(grid);

  const modules: boolean[][] = grid.map((row) => row.map((cell) => cell === true));
  return { size: n, modules };
}

/**
 * Render `text` as an inline `<svg>` QR code. Deterministic for a given input.
 * Suitable for `{@html ...}` on the Drop result and for SSR.
 */
export function toQrSvg(text: string, options: QrSvgOptions = {}): string {
  const { size = 220, margin = 4, fg = '#14120F', bg = '#FAF7EF' } = options;
  const { modules, size: count } = encodeQr(text);
  const dim = count + margin * 2;

  // Merge dark modules in each row into horizontal runs -> compact path.
  let path = '';
  for (let r = 0; r < count; r++) {
    let c = 0;
    while (c < count) {
      if (!modules[r][c]) {
        c++;
        continue;
      }
      let run = 1;
      while (c + run < count && modules[r][c + run]) run++;
      path += `M${c + margin} ${r + margin}h${run}v1h-${run}z`;
      c += run;
    }
  }

  const background =
    bg === 'transparent' ? '' : `<rect width="${dim}" height="${dim}" fill="${bg}"/>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `${background}<path d="${path}" fill="${fg}"/></svg>`
  );
}
