/**
 * 遊び方の図：画面と同じ牌（art.js の kindTileHtml。図柄の symbol はページに入れ済み）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は ui.js の helpHtml() の文字列なので、pic(名前) が HTML の文字列を返し、その中に直接入れる
 * 役が多いゲームなので、手番の流れ（ツモ・捨てる・鳴き）と、和了の形、よく出る役（立直・断幺九・役牌）に絞る
 *   場面：shape / turn / wait / riichi / pon / chi / tanyao / yakuhai / dora
 */

import { kindTileHtml } from './art.js';

// '1m 2m 3m' → 種類の番号（萬子 0〜8・筒子 9〜17・索子 18〜26・字牌 27〜33。遊び方の文と同じ書き方）
const kindOf = (code) => {
    const m = code.match(/^(\d)([mpsz])$/);
    return m[2] === 'z' ? 26 + Number(m[1]) : 'mps'.indexOf(m[2]) * 9 + Number(m[1]) - 1;
};
const tile = (code, { side = false, cls = '' } = {}) => code === '?' ? `<span class="tile md back"></span>` : kindTileHtml(kindOf(code), { size: 'md', side, cls });
const tiles = (codes, opts) => codes.split(' ').map(c => tile(c, opts)).join('');
// 牌の組と、その下の注記
const group = (body, note = '', extra = '') => `<div class="pic-group${extra ? ` ${extra}` : ''}"><span class="meld">${body}</span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-tag ng">✕</span>';

const SCENES = {
    // 和了の形：面子4つ（順子・刻子）と雀頭1つ
    shape: () => row(`<div class="pic-groups">${[
        group(tiles('1m 2m 3m'), '順子'),
        group(tiles('5p 5p 5p'), '刻子'),
        group(tiles('7s 8s 9s'), '順子'),
        group(tiles('1z 1z 1z'), '刻子'),
        group(tiles('7z 7z'), '雀頭', 'pic-head')
    ].join('')}</div>${caption(['連番3枚（順子）か同じ牌3枚（刻子）を4つ', '同じ牌2枚（雀頭）を1つ'])}`),

    // 手番：山から1枚ツモり、1枚捨てる
    turn: () => row(`${group(tile('?'), '山')}${arrow}${group(`${tiles('2m 3m 6p 7p')}${tile('8p', { cls: 'pic-new' })}`, 'ツモ（14枚）')}${arrow}${group(tile('2m', { cls: 'pic-new' }), '捨てる')}`),

    // 待ち：ツモでもロンでも和了れる
    wait: () => row(`${group(tiles('4s 5s'), 'テンパイ')}${arrow}${group(`${tile('3s', { cls: 'pic-new' })}${tile('6s', { cls: 'pic-new' })}`, '待ち')}${caption([
        '自分で引いたら「ツモ」',
        'ほかの人が捨てたら「ロン」'
    ])}`),

    // 立直：門前でテンパイなら宣言。宣言した牌は横に倒す
    riichi: () => row(`${group(`${tiles('1p 2p')}${tile('9m', { side: true })}${tiles('3p')}`, '河（捨て牌）')}${caption([
        '鳴いていない手でテンパイなら「リーチ」',
        '宣言した牌は横に倒し、1,000点を出す',
        'そのあとは手を変えられない'
    ])}`),

    // ポン：だれの捨て牌でも、同じ牌2枚と合わせる。倒した牌がもらった牌
    pon: () => row(`${group(tiles('5p 5p'), '手牌')}${group(tile('5p', { cls: 'pic-new' }), '捨て牌')}${arrow}${group(`${tile('5p')}${tile('5p', { side: true })}${tile('5p')}`, 'ポン')}${caption(['だれの捨て牌でもよい'])}`),

    // チー：上家の捨て牌だけ、連番になる2枚と合わせる
    chi: () => row(`${group(tile('3s', { cls: 'pic-new' }), '上家')}${group(tiles('4s 5s'), '手牌')}${arrow}${group(`${tile('3s', { side: true })}${tiles('4s 5s')}`, 'チー')}${caption([
        '上家（左の人）の捨て牌だけ',
        `対面・下家の牌は ${ng} できない`
    ])}`),

    // ドラ：表示牌の次の牌。9の次は1、字牌は東南西北・白發中の順で回る
    dora: () => row(`${group(tile('3m'), '表示牌')}${arrow}${group(tile('4m', { cls: 'pic-new' }), 'ドラ')}${group(tile('9p'), '表示牌')}${arrow}${group(tile('1p', { cls: 'pic-new' }), 'ドラ')}${caption(['字牌は 東→南→西→北→東、白→發→中→白'])}`),

    // 断幺九：2〜8の数牌だけで作る
    tanyao: () => row(`${group(tiles('2m 3m 4m 6p 7p 8p 3s 3s'), '2〜8だけ')}${group(`${tile('1m', { cls: 'pic-ng' })}${tile('9s', { cls: 'pic-ng' })}${tile('5z', { cls: 'pic-ng' })}`, `${ng} 1・9・字牌`)}${caption(['断幺九：2〜8の数牌だけ（1翻）'])}`),

    // 役牌：三元牌・自風・場風を3枚
    yakuhai: () => row(`${group(tiles('5z 5z 5z'))}${group(tiles('6z 6z 6z'))}${group(tiles('7z 7z 7z'))}${caption([
        '役牌：白・發・中や、自風・場風を',
        '3枚そろえる（1組で1翻）'
    ])}`)
};

export const pic = (name) => SCENES[name]();
