// QR コードを読み戻す（テスト用。版 1〜10・誤り訂正 M・バイトモード）。書く側の関数は使わず、仕様から組み直す
const BLOCKS = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31],
    [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [
    (i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
    (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => (i * j) % 2 + (i * j) % 3 === 0,
    (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0, (i, j) => ((i + j) % 2 + (i * j) % 3) % 2 === 0
];

// GF(256) の指数の表
const EXP = [];
for (let i = 0, value = 1; i < 255; i++) {
    EXP.push(value);
    value <<= 1;
    if (value & 256) value ^= 0x11d;
}
const multiply = (a, b) => (a && b ? EXP[(EXP.indexOf(a) + EXP.indexOf(b)) % 255] : 0);
// ブロックが正しければ、すべてのシンドロームが 0
export const syndromes = (block, length) => Array.from({ length }, (_, i) => block.reduce((value, byte) => multiply(value, EXP[i]) ^ byte, 0));

// modules[行][列]
export function decodeQr(modules) {
    const size = modules.length;
    const version = (size - 17) / 4;
    const bit = (row, column) => (modules[row][column] ? 1 : 0);
    // 形式情報（左上の写し。上位ビットから）
    const places = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    const format = places.reduce((value, [row, column]) => (value << 1) | bit(row, column), 0);
    const info = (format ^ 0x5412) >>> 10;
    const [ecLevel, mask] = [info >>> 3, info & 7];

    const isFunction = (row, column) => {
        if (row === 6 || column === 6) return true;
        if ((row < 9 && column < 9) || (row < 9 && column >= size - 8) || (row >= size - 8 && column < 9)) return true;
        if (version >= 7 && ((row < 6 && column >= size - 11) || (column < 6 && row >= size - 11))) return true;
        const centers = ALIGN[version - 1];
        const corner = (a, b) => (a === 6 && b === 6) || (a === 6 && b === centers.at(-1)) || (a === centers.at(-1) && b === 6);
        return centers.some(a => centers.some(b => !corner(a, b) && Math.abs(row - a) <= 2 && Math.abs(column - b) <= 2));
    };
    const bits = [];
    let upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
        if (right === 6) right--;
        for (let step = 0; step < size; step++) {
            const row = upward ? size - 1 - step : step;
            for (const column of [right, right - 1]) {
                if (!isFunction(row, column)) bits.push(bit(row, column) ^ (MASKS[mask](row, column) ? 1 : 0));
            }
        }
        upward = !upward;
    }
    const codewords = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) codewords.push(Number.parseInt(bits.slice(i, i + 8).join(''), 2));

    const [ecLength, short, shortSize, long = 0, longSize = 0] = BLOCKS[version - 1];
    const sizes = [...Array(short).fill(shortSize), ...Array(long).fill(longSize)];
    const blocks = sizes.map(() => []);
    let at = 0;
    for (let i = 0; i < Math.max(...sizes); i++) sizes.forEach((length, block) => { if (i < length) blocks[block].push(codewords[at++]); });
    const data = blocks.flat();
    for (let i = 0; i < ecLength; i++) blocks.forEach(block => block.push(codewords[at++]));

    const stream = data.map(byte => byte.toString(2).padStart(8, '0')).join('');
    const mode = Number.parseInt(stream.slice(0, 4), 2);
    const countBits = version < 10 ? 8 : 16;
    const count = Number.parseInt(stream.slice(4, 4 + countBits), 2);
    const bytes = Array.from({ length: count }, (_, i) => Number.parseInt(stream.slice(4 + countBits + i * 8, 12 + countBits + i * 8), 2));
    return {
        version, ecLevel, mask, mode, format,
        text: new TextDecoder().decode(new Uint8Array(bytes)),
        syndromes: blocks.flatMap(block => syndromes(block, ecLength))
    };
}
