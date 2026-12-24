import { describe, expect, it } from 'vitest';
import {
    MAX_ROWS, MODES, PLAY_VARIANTS, boardCount, boardWidth, dailySeed, escapeSecret, evaluateGuess, jstDate, secretsFor, suggest, maxRows, pickAnswer, pickAnswers, createRandom, shareText, variantResult, variantsFor
} from '../public/js/logic.js';
import { answerText } from '../public/js/logic.js';

describe('遊び方ごとの回数・盤の数', () => {
    it('ふつうは従来の10回・1盤。ハードコアは4回、毎日の1問は6回、ダブルは7回・2盤', () => {
        expect(PLAY_VARIANTS).toEqual(['standard', 'daily', 'hardcore', 'double', 'quad', 'escape']);
        expect(maxRows('standard')).toBe(MAX_ROWS);
        expect(maxRows('hardcore')).toBe(4);
        expect(maxRows('daily')).toBe(6);
        expect(maxRows('double')).toBe(7);
        expect(maxRows('quad')).toBe(9);
        expect(maxRows('escape')).toBe(12);
        expect(PLAY_VARIANTS.map(boardCount)).toEqual([1, 1, 1, 2, 4, 1]);
    });
});

describe('答えの決め方（pickAnswers）', () => {
    it('1盤の答えは、従来の pickAnswer と同じ（古い保存のシードから同じ答えに戻る）', () => {
        for (const mode of MODES) {
            for (const seed of [1, 42, 123456789]) {
                expect(pickAnswers(mode, 'standard', seed)).toEqual([pickAnswer(mode, createRandom(seed))]);
            }
        }
    });

    it('同じシードなら同じ答え（記録からの再現）。ダブルは別々の2語で、1つ目は従来と同じ', () => {
        for (const mode of MODES) {
            for (let seed = 0; seed < 200; seed++) {
                const [a, b] = pickAnswers(mode, 'double', seed);
                expect(pickAnswers(mode, 'double', seed)).toEqual([a, b]);
                expect(a).not.toBe(b);
                expect(a).toBe(pickAnswers(mode, 'standard', seed)[0]);
                expect(a).toHaveLength(boardWidth(mode));
                expect(b).toHaveLength(boardWidth(mode));
            }
        }
    });
});

describe('4つ同時', () => {
    it('答えは別々の4語で、1つ目は従来と同じ。全部当てたら勝ち', () => {
        for (const mode of MODES) {
            for (let seed = 0; seed < 100; seed++) {
                const secrets = pickAnswers(mode, 'quad', seed);
                expect(new Set(secrets).size).toBe(4);
                expect(secrets[0]).toBe(pickAnswers(mode, 'standard', seed)[0]);
            }
        }
        const secrets = ['あ', 'い', 'う', 'え'];
        expect(variantResult('quad', ['あ', 'い', 'う'], secrets)).toBe(null);
        expect(variantResult('quad', ['あ', 'い', 'う', 'え'], secrets)).toBe('win');
        expect(variantResult('quad', ['あ', 'い', 'う', ...Array(6).fill('ず')], secrets)).toBe('lose');
    });
});

describe('答えが逃げる', () => {
    it('同じ単語の順なら同じ答えになり、前の行の色は変わらない', () => {
        for (const mode of MODES.filter(m => variantsFor(m).includes('escape'))) {
            const words = [];
            const colors = [];
            for (let i = 0; i < maxRows('escape'); i++) {
                const secret = escapeSecret(mode, words);
                const word = suggest(mode, words.map((w, k) => ({ word: w, result: colors[k] })));
                words.push(word);
                const next = secretsFor(mode, 'escape', 1, words)[0];
                expect(next).toBe(escapeSecret(mode, words));
                words.slice(0, -1).forEach((w, k) => expect(evaluateGuess(w, next)).toEqual(colors[k]));
                colors.push(evaluateGuess(word, next));
                expect(secret).toHaveLength(boardWidth(mode));
                if (next === word) break;
            }
            // 候補に合う言葉を入れていけば、追いつめられる
            expect(variantResult('escape', words, [escapeSecret(mode, words)])).toBe('win');
        }
    });

    it('候補が残っている間は、当たりにしない', () => {
        const first = pickAnswers('word', 'standard', 1)[0];
        expect(escapeSecret('word', [first])).not.toBe(first);
    });
});

describe('毎日の1問（日付のシード）', () => {
    it('日本時間の日付：UTC 15:00 に日付が変わる', () => {
        expect(jstDate(Date.UTC(2026, 11, 7, 14, 59, 59))).toBe('2026-12-07');
        expect(jstDate(Date.UTC(2026, 11, 7, 15, 0, 0))).toBe('2026-12-08');
        expect(jstDate(Date.UTC(2026, 11, 31, 15, 0, 0))).toBe('2027-01-01');
    });

    it('同じ日・同じモードなら同じ答え、日付やモードが違えば別のシード', () => {
        expect(dailySeed('2026-12-08', 'word')).toBe(dailySeed('2026-12-08', 'word'));
        expect(dailySeed('2026-12-08', 'word')).not.toBe(dailySeed('2026-12-09', 'word'));
        expect(dailySeed('2026-12-08', 'word')).not.toBe(dailySeed('2026-12-08', 'pokemon'));
        const answers = pickAnswers('word', 'daily', dailySeed('2026-12-08', 'word'));
        expect(answers).toEqual(pickAnswers('word', 'daily', dailySeed('2026-12-08', 'word')));
    });

    it('1年のあいだ、答えがかたよらない（365日で重複が少ない）', () => {
        const answers = new Set();
        for (let day = 0; day < 365; day++) {
            const date = jstDate(Date.UTC(2027, 0, 1) + day * 86400000);
            answers.add(pickAnswers('word', 'daily', dailySeed(date, 'word'))[0]);
        }
        expect(answers.size).toBeGreaterThan(200);
    });
});

describe('決着（variantResult）', () => {
    const miss = (n) => Array.from({ length: n }, (_, i) => `ずれ${i}`);

    it('ハードコア：4回目までに当てれば勝ち、使い切れば負け', () => {
        expect(variantResult('hardcore', miss(3), ['ひみつ'])).toBe(null);
        expect(variantResult('hardcore', [...miss(3), 'ひみつ'], ['ひみつ'])).toBe('win');
        expect(variantResult('hardcore', miss(4), ['ひみつ'])).toBe('lose');
    });

    it('ダブル：2つとも当てたら勝ち。片方だけなら、7回使い切って負け', () => {
        const secrets = ['あああ', 'いいい'];
        expect(variantResult('double', ['あああ'], secrets)).toBe(null);
        expect(variantResult('double', ['あああ', 'いいい'], secrets)).toBe('win');
        expect(variantResult('double', [...miss(2), 'いいい', 'あああ'], secrets)).toBe('win');
        expect(variantResult('double', ['あああ', ...miss(6)], secrets)).toBe('lose');
        expect(variantResult('double', [...miss(6), 'あああ'], secrets)).toBe('lose');
        expect(variantResult('double', [...miss(5), 'あああ', 'いいい'], secrets)).toBe('win');
    });

    it('毎日の1問：6回', () => {
        expect(variantResult('daily', miss(5), ['ひみつ'])).toBe(null);
        expect(variantResult('daily', miss(6), ['ひみつ'])).toBe('lose');
    });
});

describe('共有する結果（shareText）', () => {
    const rows = (secret, words) => words.map(word => ({ word, result: evaluateGuess(word, secret) }));

    it('絵文字の升目と、使った回数/挑戦できる回数', () => {
        const text = shareText({
            title: 'Wordle ことば・毎日の1問', date: '2026-12-08', variant: 'daily', solved: true,
            boards: [rows('あいうえお', ['かきくけお', 'あいうえお'])]
        });
        expect(text).toBe('Wordle ことば・毎日の1問 2026-12-08 2/6\n\n⬛⬛⬛⬛🟩\n🟩🟩🟩🟩🟩');
    });

    it('当てられなければ X/回数。答えの文字は含めない', () => {
        const text = shareText({
            title: 'T', date: '2026-12-08', variant: 'daily', solved: false,
            boards: [rows('あいうえお', ['おえういあ'])]
        });
        expect(text.split('\n')[0]).toBe('T 2026-12-08 X/6');
        expect(text).not.toContain('あいうえお');
        expect(text).toContain('🟨🟨🟩🟨🟨');
    });

    it('ダブルは盤ごとに升目を並べ、使った回数は長いほう', () => {
        const text = shareText({
            title: 'T', date: 'D', variant: 'double', solved: true, url: 'https://example.test/wordle/',
            boards: [rows('あいうえお', ['あいうえお']), rows('かきくけこ', ['あいうえお', 'かきくけこ'])]
        });
        expect(text.split('\n')).toEqual([
            'T D 2/7', '', '1つ目', '🟩🟩🟩🟩🟩', '', '2つ目', '⬛⬛⬛⬛⬛', '🟩🟩🟩🟩🟩', '', 'https://example.test/wordle/'
        ]);
    });
});

describe('決着したあとの正解', () => {
    it('決着前は空。決着したら、ダブルは2つとも出す', () => {
        const secrets = ['さくらんぼ', 'あいうえお'];
        expect(answerText('double', ['さくらんぼ'], secrets)).toBe('');
        expect(answerText('double', ['さくらんぼ', 'あいうえお'], secrets)).toBe('正解：さくらんぼ と あいうえお');
    });
});
