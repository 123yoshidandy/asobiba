/**
 * 遊び方の図：画面と同じ札・チップ（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / flow / power / actions / read / showdown / sidepot / end
 */

import { cardHtml, backHtml, chipHtml, chipTone, dealerButton } from './art.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body, cls = '') => `<div class="pic ${cls}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const faces = (cards, tiny = false) => cards.map(c => cardHtml(c, { cls: tiny ? 'tiny' : '' })).join('');
const chips = (amount) => `${chipHtml({ tone: chipTone(amount) })}${amount}`;
// 席：名前の下に札（見える札は表、自分の札は裏の？）
const seat = (name, card, text = '') => `<div class="pic-card"><span class="pic-name-tag">${name}</span>${card === null ? backHtml({ mark: true }) : cardHtml(card)}${note(text)}</div>`;

const POWER_ORDER = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 1];

const SCENES = {
    // 目的：自分の札は見えない。ほかの人の札は見える
    goal: () => pic(`${seat('あなた', null, '見えない')}${seat('CPU1', 4, '見える')}${seat('CPU2', 12, '見える')}${caption(['<b>自分の札は見えない</b>', 'ほかの人の札と、みんなの賭け方から、<b>自分の札の強さを読む</b>'])}`),

    // 1ラウンドの流れ
    flow: () => {
        const line = (label, sub) => `<div class="pic-line"><span class="pic-name">${label}<small>${sub}</small></span></div>`;
        return pic(`${line('① アンティ', 'みんなが少しずつ出す')}${line('② 配る', '1枚ずつ、額に付ける（自分には見えない）')}${line('③ 賭ける', '降りる・合わせる・上げる')}${line('④ 開く', '残った人の札を開いて、いちばん強い人がポット')}`, 'pic-stack');
    },

    // 強さの順：2 がいちばん弱く、A がいちばん強い
    power: () => pic(`<div class="pic-card"><span class="pic-row tight">${faces(POWER_ORDER, true)}</span>${note('← 弱い　　　　強い →')}</div>${caption(['<b>2</b> がいちばん弱く、<b>A（1）</b>がいちばん強い', '同じ数字は引き分け（ポットを分ける）'])}`),

    // 賭け方：4つの動き
    actions: () => pic(`<div class="pic-card"><span class="pic-btn fold">フォールド</span>${note('降りる')}</div><div class="pic-card"><span class="pic-btn call">チェック</span>${note('払わずに次へ')}</div><div class="pic-card"><span class="pic-btn call">コール 20</span>${note('今の額に合わせる')}</div><div class="pic-card"><span class="pic-btn raise">レイズ 60</span>${note('額を上げる')}</div>${caption(['今の額が 20 のとき、<b>レイズ</b>は 40 以上から', '持っているチップを全部出すのが<b>オールイン</b>'])}`),

    // 読み方：賭け方は、「その人に見えているもの」を教えてくれる
    read: () => pic(`${seat('あなた', null)}${seat('CPU1', 4, '見える')}<div class="pic-card"><span class="pic-btn raise">CPU1が大きく賭けた</span>${note('CPU1にはあなたの札が見えている')}</div>${arrow}${caption(['CPU1の札は 4（弱い）。それでも強気なのは、<b>CPU1の目に映るあなたの札が、もっと弱い</b>から？', '→ あなたの札は低いのかも。降りるのが無難', '逆に、みんなが降りたら、あなたの札は強いのかも'])}`),

    // 開く：全員の札を開いて、強い札がポットをもらう
    showdown: () => pic(`${seat('あなた', 9, '')}${seat('CPU1', 6, '')}${seat('CPU2', 13, 'ポットをもらう')}${caption(['残った人が札を開く', '<b>いちばん強い札</b>の人が、ポットをもらう', '降りた人の札も開く（自分の札が何だったかがわかる）'])}`),

    // サイドポット：オールインの額までを争う
    sidepot: () => {
        const bar = (name, segs) => `<div class="pic-card"><span class="pic-bar">${segs.map(([cls, h, text]) => `<span class="seg ${cls}" style="height:${h}px">${text}</span>`).join('')}</span>${note(name)}</div>`;
        return pic(`${bar('A（30）', [['a', 14, '']])}${bar('B（60）', [['a', 14, ''], ['b', 28, '']])}${bar('C（100）', [['a', 14, ''], ['b', 28, ''], ['back', 28, '戻る']])}${caption(['青：<b>メインポット 90</b>（A・B・C）', '緑：<b>サイドポット 60</b>（B・C だけ）', 'C が余分に賭けた 40 は、C に戻る'])}`);
    },

    // 終わり：チップがいちばん多い人の勝ち
    end: () => {
        const list = [['あなた', 148, true], ['CPU1', 112, false], ['CPU2', 40, false], ['CPU3', 0, false]];
        return pic(list.map(([name, amount, win], i) => `<div class="pic-line"><span class="pic-rank">${i + 1}</span><span class="pic-name">${name}</span>${amount > 0 ? `<span class="pic-score ${win ? 'best' : ''}">${chips(amount)}</span>` : '<span class="pic-mark ng">✕ 脱落</span>'}</div>`).join('')
            + caption([`${dealerButton()}はラウンドごとに左へ回る`, '決めたラウンド数が終わるか、1人以外のチップがなくなったら終わり', '<b>チップがいちばん多い人</b>の勝ち']), 'pic-stack');
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
