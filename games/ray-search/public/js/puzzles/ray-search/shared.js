/** 端とマスの呼び名（種類と画面で使う） */

import { HIT, BACK } from './logic.js';

export { HIT, BACK };

export const portName = (size, port) => `${['上', '右', '下', '左'][Math.floor(port / size)]}の${(port % size) + 1}番`;
export const cellName = (size, cell) => `上から${Math.floor(cell / size) + 1}・左から${(cell % size) + 1}`;
export const resultText = (puzzle, port) => {
    const end = puzzle.ends[port];
    return end === HIT ? '吸収' : end === BACK ? '反射' : `${portName(puzzle.size, end)}へ出た`;
};
