/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 * 状態の値は 1 が岩、2 が「・」
 */

const SIZE = [140, 140];
const puzzle = (numbers) => ({ width: 3, height: 3, numbers });
const state = (cells) => ({ cells });

export default [
    {
        puzzle: puzzle([3, 0, 0, 0, 0, 0, 0, 0, 3]), state: state([0, 2, 1, 2, 2, 2, 1, 2, 0]), size: SIZE, rule: 1, verdict: 'ok', solved: true,
        highlight: [0, 1, 3], caption: '左上の 3 は、自分と右の1マス、下の1マスを見通しています。岩の先は数えません。'
    },
    {
        puzzle: puzzle([3, 0, 0, 0, 0, 0, 0, 0, 3]), state: state([0, 2, 2, 2, 0, 0, 1, 0, 0]), size: SIZE, rule: 1, verdict: 'ng',
        highlight: [0], caption: '右上が洞窟だと、左上の 3 が4マスを見通してしまいます。'
    },
    {
        puzzle: puzzle([5, 0, 0, 0, 0, 0, 0, 0, 0]), state: state([0, 0, 0, 0, 0, 1, 0, 1, 2]), size: SIZE, rule: 2, verdict: 'ng',
        caption: '右下の洞窟が、岩で切り離されています。洞窟はひとつながりです。'
    },
    {
        puzzle: puzzle([3, 0, 0, 0, 0, 0, 0, 0, 0]), state: state([0, 2, 0, 2, 1, 2, 0, 2, 0]), size: SIZE, rule: 3, verdict: 'ng',
        highlight: [4], caption: '真ん中の岩が、端につながっていません。'
    }
];
