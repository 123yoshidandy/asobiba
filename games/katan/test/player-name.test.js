import { describe, it, expect } from 'vitest';
import { onlineDefaultName } from '../public/js/player-name.js';

describe('オンラインの名前の初期値（#51）', () => {
    it('ローカル設定の既定名「あなた」は使わない', () => {
        expect(onlineDefaultName({ savedName: 'あなた' })).toBe('');
    });
    it('ログイン名があれば、ローカル設定より優先する', () => {
        expect(onlineDefaultName({ user: 'たろう', savedName: 'あなた' })).toBe('たろう');
    });
    it('前回の部屋の名前が最優先、自分で付けたローカル名は使える', () => {
        expect(onlineDefaultName({ sessionName: 'はなこ', user: 'たろう' })).toBe('はなこ');
        expect(onlineDefaultName({ savedName: 'じろう' })).toBe('じろう');
    });
});
