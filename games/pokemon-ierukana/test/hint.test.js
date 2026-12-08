import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, suggest } from '../public/js/logic.js';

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
