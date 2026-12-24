import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, hintPrefix, inputAfterFailure, suggest } from '../public/js/logic.js';

const answer = (state, no) => applyCommand(state, { type: 'answer', no, ts: no }).state;

describe('ヒント（次のおすすめ）', () => {
    it('はじめは図鑑の先頭。頭文字と文字数を返す', () => {
        expect(suggest(createGame({ mode: 'gen', gen: 1, startedAt: 0 }))).toEqual({ type: 'answer', no: 1, initial: 'フ', length: 5, gen: 1 });
    });

    it('答えたものは飛ばして、まだのいちばん若い番号を返す', () => {
        let state = createGame({ mode: 'gen', gen: 1, startedAt: 0 });
        state = answer(answer(state, 1), 2);
        expect(suggest(state).no).toBe(3);
    });

    it('世代モードでは、その世代の中から選ぶ', () => {
        expect(suggest(createGame({ mode: 'gen', gen: 3, startedAt: 0 })).no).toBe(252);
    });

    it('全部答えたら null', () => {
        let state = createGame({ mode: 'gen', gen: 6, startedAt: 0 });
        for (let no = 650; no <= 721; no += 1) state = answer(state, no);
        expect(suggest(state)).toBeNull();
    });
});

describe('ヒントの文字の増え方', () => {
    it('押すたびに1字ずつ増え、最後の1字は残す', () => {
        expect([1, 2, 3, 4, 5, 9].map(count => hintPrefix(1, count))).toEqual(['フ', 'フシ', 'フシギ', 'フシギダ', 'フシギダ', 'フシギダ']);
    });

    it('2字の名前は、何回押しても1字目だけ', () => {
        const pii = 173; // ピィ
        expect([1, 2].map(count => hintPrefix(pii, count))).toEqual(['ピ', 'ピ']);
    });
});

describe('共有図鑑で送れなかったときの入力欄', () => {
    it('欄が空なら送った名前を戻し、次の名前を打っていたら残す', () => {
        expect(inputAfterFailure('', 'ぴかちゅう')).toBe('ぴかちゅう');
        expect(inputAfterFailure('らい', 'ぴかちゅう')).toBe('らい');
    });
});
