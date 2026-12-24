// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

const screen = (controller = { isOnline: false }) => Object.assign(Object.create(UI.prototype), {
    controller, view: { players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }] }
});
const over = (winner, you = 0) => ({ winner, you, firstSeat: 0, players: [{ name: 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }] });

describe('終局の状態の文', () => {
    it('勝った側と理由を1行で出す', () => {
        expect(screen().resultLine(over(1))).toBe('CPU の勝ち：あなたの女王は動けない');
        expect(screen().resultLine(over(0))).toBe('あなたの勝ち：CPUの女王は動けない');
        expect(screen().resultLine({ ...over(1), timedOut: 0 })).toBe('CPU の勝ち：あなたが時間切れ');
    });
});

describe('ヒントの★', () => {
    it('おすすめどおりなら残し、違う女王・動き先を選んだら消す', () => {
        const ui = Object.assign(screen(), { hintCmd: { from: 3, to: 9, arrow: 12 } });
        ui.dropHintUnless('from', 3);
        ui.dropHintUnless('to', 9);
        expect(ui.hintCmd).not.toBeNull();
        ui.dropHintUnless('to', 10);
        expect(ui.hintCmd).toBeNull();
    });
});
