/**
 * 特別な手を CPU が使うかを決める（DOM に依存しない）。使わないときは null（ふつうの読みで打つ）
 * - すぐ勝てる手や、ふつうの1手で勝ちになる形があるときは使わない
 * - 攻め：相手の活三を止めながら（または手が進んでから）自分の活三を作る
 * - 守り：ふつうの1手では止めきれない相手の形を、崩す
 * - やさしいは、ときどき適当に使う。ふつうは攻めの形を半分の局面で見落とす。つよいは毎回調べる
 */

import { Position, SHAPE, seeded } from './ai.js';
import { applyCard, cardCommand, cardTargets, CARDS } from './special.js';
import { EMPTY } from './rules.js';

const WIDTH = 8;            // 2つ置くときの、1つごとの候補の数
const EASY_RATE = 0.12;     // やさしいが、使える手番で札を使う割合
const NORMAL_ATTACK = 0.5;  // ふつうが、攻めの形を調べる割合
const ATTACK_FROM = 10;     // 相手に活三がなくても、札で攻め始める手数

// color が、次の1手で五にできる点の集まりと、活四を作れる点の集まり
function threats(pos, color) {
    const five = [];
    const four = [];
    for (const sq of pos.candidates()) {
        let open = false;
        let win = false;
        for (let d = 0; d < 4; d++) {
            const shape = pos.shape(sq, color, d);
            if (shape === SHAPE.FIVE) win = true;
            else if (shape === SHAPE.OPEN4) open = true;
        }
        if (win) five.push(sq);
        else if (open) four.push(sq);
    }
    return { five: five.length, four: four.length };
}

const top = (pos, color, width) => pos.scan(color).moves
    .map(m => ({ sq: m.sq, key: m.attack * 1.1 + m.defense }))
    .sort((a, b) => b.key - a.key || a.sq - b.sq)
    .slice(0, width)
    .map(m => m.sq);

// 札の使い方の候補（点の並び。special.js の cardCommand の順）。pos は呼ぶ前の状態に戻る
function candidates(pos, board, size, color, card, wrap) {
    const list = [];
    if (card === 'remove') {
        for (const from of cardTargets(board, size, color, card, [], { wrap })) {
            pos.remove(from);
            for (const sq of top(pos, color, 5)) list.push([from, sq]);
            pos.place(from, 3 - color);
        }
        return list;
    }
    if (card === 'double') {
        for (const a of top(pos, color, WIDTH)) {
            pos.place(a, color);
            for (const b of top(pos, color, WIDTH)) list.push([a, b]);
            pos.remove(a);
        }
        return list;
    }
    board.forEach((c, from) => {
        if (c !== color) return;
        for (const to of top(pos, color, 5)) {
            pos.remove(from);
            pos.place(to, color);
            for (const sq of top(pos, color, 4)) list.push([from, to, sq]);
            pos.remove(to);
            pos.place(from, color);
        }
    });
    return list;
}

// 盤 before から after への変化を pos に反映して、f を呼んだあと戻す
function withBoard(pos, before, after, f) {
    const changed = [];
    after.forEach((c, sq) => { if (c !== before[sq]) changed.push(sq); });
    for (const sq of changed) {
        if (before[sq] !== EMPTY) pos.remove(sq);
        if (after[sq] !== EMPTY) pos.place(sq, after[sq]);
    }
    const result = f();
    for (const sq of changed) {
        if (after[sq] !== EMPTY) pos.remove(sq);
        if (before[sq] !== EMPTY) pos.place(sq, before[sq]);
    }
    return result;
}

// slip：見落とすか（ヒントは false）
export function chooseCard(view, level, { slip = true } = {}) {
    const card = view.special?.usable ? view.special.cards[view.current] : null;
    if (!card || !Object.hasOwn(CARDS, card)) return null;
    const { board, size } = view;
    const color = view.toPlay;
    const other = 3 - color;
    const wrap = view.field === 'torus';
    const pos = new Position(board, size, { field: view.field });
    const random = seeded((pos.hash() ^ 0x1b873593) >>> 0);
    const mine = threats(pos, color);
    const theirs = threats(pos, other);
    if (mine.five || (mine.four && !theirs.five)) return null;
    const use = (picks) => {
        const command = cardCommand(card, picks);
        return applyCard(board, size, color, card, command, { wrap }).error ? null : command;
    };

    if (level === 'easy') {
        if (random() >= EASY_RATE) return null;
        const list = candidates(pos, board, size, color, card, wrap);
        for (let i = 0; i < 5 && list.length; i++) {
            const command = use(list[Math.floor(random() * list.length)]);
            if (command) return command;
        }
        return null;
    }

    // 止めるしかない形：五の点が2つ・四と活三・活三が2つ以上
    const danger = theirs.five >= 2 || (theirs.five === 1 && theirs.four > 0) || theirs.four >= 3;
    const attack = !slip || level === 'strong' || random() < NORMAL_ATTACK;
    if (!attack && !danger) return null;
    let win = null;
    let guard = null;
    for (const picks of candidates(pos, board, size, color, card, wrap)) {
        const command = cardCommand(card, picks);
        const done = applyCard(board, size, color, card, command, { wrap });
        if (done.error) continue;
        const [a, b, value] = withBoard(pos, board, done.board, () => [threats(pos, color), threats(pos, other), pos.score]);
        if (b.five) continue;
        const strong = a.four >= 1 && b.four === 0 && (theirs.four > 0 || view.moveNumber >= ATTACK_FROM);
        const score = a.five * 100 + a.four * 10 + (color === 1 ? value : -value) / 1000;
        if (attack && strong && (!win || score > win.score)) win = { command, score };
        if (danger && b.four === 0 && (!guard || score > guard.score)) guard = { command, score };
    }
    return win?.command ?? guard?.command ?? null;
}
