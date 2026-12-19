/**
 * Minimális QR-kód generátor (byte mód, M hibajavítás, 1–10 verzió).
 * Külső szolgáltatás nélkül, helyben készül a kód, így a termelői és
 * vállalkozói profil QR-kódja letölthető és nyomtatható.
 * A maszk rögzített: a formátumbitek jelzik, olvasó minden maszkot
 * elfogad, a büntetőpont-optimalizálás csak esztétikai kérdés lenne.
 */

const TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const EC_PER_BLOCK_M = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS_M = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGNMENT: number[][] = [
  [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];
const REMAINDER_BITS = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
const MASK = 2;

// ── Galois-mező GF(256), primitív polinom 0x11d ─────────────────────────────
const GF_EXP = new Array<number>(512).fill(0);
const GF_LOG = new Array<number>(256).fill(0);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
}
function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function reedSolomonDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < result.length; j += 1) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < result.length) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function reedSolomonRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift()!;
    result.push(0);
    divisor.forEach((coef, i) => {
      result[i] ^= gfMul(coef, factor);
    });
  }
  return result;
}

class BitBuffer {
  bits: number[] = [];
  append(value: number, length: number) {
    for (let i = length - 1; i >= 0; i -= 1) this.bits.push((value >>> i) & 1);
  }
}

function dataCodewords(version: number): number {
  return TOTAL_CODEWORDS[version - 1] - EC_PER_BLOCK_M[version - 1] * BLOCKS_M[version - 1];
}

function encodeData(bytes: number[], version: number): number[] {
  const capacityBits = dataCodewords(version) * 8;
  const buffer = new BitBuffer();
  buffer.append(0b0100, 4); // byte mód
  buffer.append(bytes.length, version >= 10 ? 16 : 8);
  for (const byte of bytes) buffer.append(byte, 8);
  buffer.append(0, Math.min(4, capacityBits - buffer.bits.length));
  buffer.append(0, (8 - (buffer.bits.length % 8)) % 8);
  const padBytes = [0xec, 0x11];
  for (let i = 0; buffer.bits.length < capacityBits; i += 1) {
    buffer.append(padBytes[i % 2], 8);
  }
  const codewords: number[] = [];
  for (let i = 0; i < buffer.bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | buffer.bits[i + j];
    codewords.push(byte);
  }
  return codewords;
}

function interleaveWithEc(data: number[], version: number): number[] {
  const blocks = BLOCKS_M[version - 1];
  const ecLen = EC_PER_BLOCK_M[version - 1];
  const shortBlockLen = Math.floor(data.length / blocks);
  const longBlocks = data.length % blocks;
  const divisor = reedSolomonDivisor(ecLen);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < blocks; i += 1) {
    const len = shortBlockLen + (i >= blocks - longBlocks ? 1 : 0);
    const block = data.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(reedSolomonRemainder(block, divisor));
  }
  const result: number[] = [];
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxData; i += 1) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
  }
  for (let i = 0; i < ecLen; i += 1) {
    for (const block of ecBlocks) result.push(block[i]);
  }
  return result;
}

function formatBits(mask: number): number {
  // M szint = 00; 5 adatbit + 10 BCH bit, maszkolva 0x5412-vel.
  const data = mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) {
    remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) * 0x537);
  }
  return ((data << 10) | (remainder & 0x3ff)) ^ 0x5412;
}

function versionBits(version: number): number {
  let remainder = version;
  for (let i = 0; i < 12; i += 1) {
    remainder = (remainder << 1) ^ (((remainder >>> 11) & 1) * 0x1f25);
  }
  return (version << 12) | (remainder & 0xfff);
}

function maskApplies(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: { const p = x * y; return p % 2 + p % 3 === 0; }
    case 6: { const p = x * y; return (p % 2 + p % 3) % 2 === 0; }
    default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
  }
}

/** QR mátrix: true = sötét modul. Csendes zóna nélkül. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  let version = 0;
  for (let v = 1; v <= 10; v += 1) {
    const headerBits = 4 + (v >= 10 ? 16 : 8);
    if (headerBits + bytes.length * 8 <= dataCodewords(v) * 8) { version = v; break; }
  }
  if (!version) throw new Error('A szöveg túl hosszú QR-kódhoz.');

  const size = version * 4 + 17;
  const modules: (boolean | null)[][] = Array.from({ length: size }, () => new Array<boolean | null>(size).fill(null));
  const set = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && x < size && y >= 0 && y < size) modules[y][x] = dark;
  };

  // Időzítő minták
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  // Kereső minták elválasztóval
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Igazító minták
  const centers = ALIGNMENT[version - 1];
  for (const cy of centers) {
    for (const cx of centers) {
      const overlapsFinder =
        (cx === centers[0] && cy === centers[0]) ||
        (cx === centers[0] && cy === centers[centers.length - 1]) ||
        (cx === centers[centers.length - 1] && cy === centers[0]);
      if (overlapsFinder) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }
  // Formátumbitek helyének lefoglalása (értéket később írjuk)
  const reserveFormat = () => {
    for (let i = 0; i <= 5; i += 1) set(8, i, false);
    set(8, 7, false); set(8, 8, false); set(7, 8, false);
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, false);
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, false);
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, false);
    set(8, size - 8, true); // sötét modul
  };
  reserveFormat();
  if (version >= 7) {
    for (let i = 0; i < 18; i += 1) {
      set(size - 11 + (i % 3), Math.floor(i / 3), false);
      set(Math.floor(i / 3), size - 11 + (i % 3), false);
    }
  }

  // Adatbitek cikcakkban
  const codewords = interleaveWithEc(encodeData(bytes, version), version);
  const bits: number[] = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) bits.push((byte >>> i) & 1);
  }
  for (let i = 0; i < REMAINDER_BITS[version - 1]; i += 1) bits.push(0);

  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (modules[y][x] === null && bitIndex < bits.length) {
          let dark = bits[bitIndex] === 1;
          bitIndex += 1;
          if (maskApplies(MASK, x, y)) dark = !dark;
          modules[y][x] = dark;
        }
      }
    }
  }

  // Formátumbitek
  const format = formatBits(MASK);
  const getBit = (value: number, i: number) => ((value >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i += 1) set(8, i, getBit(format, i));
  set(8, 7, getBit(format, 6));
  set(8, 8, getBit(format, 7));
  set(7, 8, getBit(format, 8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, getBit(format, i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, getBit(format, i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, getBit(format, i));
  set(8, size - 8, true);

  if (version >= 7) {
    const bits18 = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = getBit(bits18, i);
      set(size - 11 + (i % 3), Math.floor(i / 3), dark);
      set(Math.floor(i / 3), size - 11 + (i % 3), dark);
    }
  }

  return modules.map((row) => row.map((cell) => cell === true));
}
