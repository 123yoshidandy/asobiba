/**
 * 遊び方の図（ルールの例。形は puzzle-kit の registry.js の先頭のコメント）
 */

const SIZE = [160, 196];
// 山は 0〜11 が 1〜12時、12 が真ん中
const puzzle = (entries) => ({ piles: Array.from({ length: 13 }, (_, i) => entries[i] ?? []) });

export default [
    {
        puzzle: puzzle({ 12: [2], 2: [25] }), state: { moves: '' }, highlight: [2], size: SIZE, rule: 1,
        caption: '真ん中の山から ♠3 を選ぶと、次は3時の山です。'
    },
    {
        puzzle: puzzle({ 12: [2], 2: [25] }), state: { moves: '0' }, highlight: [25], size: SIZE, rule: 1,
        caption: '3時の山の ♥K を選ぶと、次は真ん中に戻ります。'
    },
    {
        puzzle: puzzle({ 12: [2], 2: [25] }), state: { moves: '00' }, size: SIZE, rule: 2, verdict: 'ok', solved: true,
        caption: '全部の札を選べたらクリアです。'
    },
    {
        puzzle: puzzle({ 12: [2, 4], 2: [25] }), state: { moves: '1' }, size: SIZE, rule: 2, verdict: 'ng',
        caption: '5時の山には札がないのに、ほかに札が残っているので、行きづまりです。'
    }
];
