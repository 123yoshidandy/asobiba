/**
 * 前のビューと今のビューの差から、札の動きを決める（DOM を使わない）
 * 出すのは場と手札の番号（uid）・席・枚数だけ。カード番号は持たない。相手の手札・ライフ・引いた札は、枚数だけ
 */

// これより多く操作が進んでいたら、再接続などの追いつきとして動かさない
const CATCH_UP = 2;
const ZONES = ['front', 'energy'];

const fieldOf = (player) => new Map(ZONES.flatMap((zone) => player[zone].map((card) => [card.uid, { card, zone }])));
const uidsOf = (list) => new Set((list ?? []).map((card) => card.uid));

export function planMoves(before, after) {
    if (!before || !after) return [];
    const step = after.steps - before.steps;
    if (!(step > 0 && step <= CATCH_UP)) return [];
    const moves = [];
    after.players.forEach((player, seat) => {
        const was = before.players[seat];
        const oldField = fieldOf(was);
        const field = fieldOf(player);
        const under = new Set([...field.values()].flatMap(({ card }) => (card.under ?? []).map((each) => each.uid)));
        const own = seat === after.you;
        const oldHand = uidsOf(was.hand);
        const hand = uidsOf(player.hand);
        const piles = uidsOf([...player.outside, ...player.removed]);
        const oldPiles = uidsOf([...was.outside, ...was.removed]);

        let entered = 0;
        for (const [uid, { card, zone }] of field) {
            const old = oldField.get(uid);
            if (!old) {
                entered++;
                moves.push({ kind: (card.under ?? []).length ? 'raid' : 'enter', uid, seat });
                continue;
            }
            if (old.zone !== zone) moves.push({ kind: 'shift', uid, seat });
            if (Boolean(old.card.rested) !== Boolean(card.rested)) moves.push({ kind: card.rested ? 'rest' : 'ready', uid, seat });
            if ((card.attacked ?? 0) > (old.card.attacked ?? 0)) moves.push({ kind: 'attack', uid, seat });
            if ((card.blocked ?? 0) > (old.card.blocked ?? 0)) moves.push({ kind: 'block', uid, seat });
        }

        let returned = 0;
        for (const uid of oldField.keys()) {
            if (field.has(uid) || under.has(uid)) continue;
            if (piles.has(uid)) moves.push({ kind: 'leave', uid, seat });
            else {
                returned++;
                moves.push({ kind: 'bounce', uid, seat });
            }
        }

        if (own) {
            for (const uid of hand) if (!oldHand.has(uid) && !oldField.has(uid)) moves.push({ kind: 'draw', uid, seat });
            for (const uid of oldHand) if (piles.has(uid) && !oldPiles.has(uid)) moves.push({ kind: 'discard', uid, seat });
        } else {
            // 相手の手札は枚数だけ分かる。増えた分（場から戻った分を除く）と、場を通らずに置き場へ出た分
            const drawn = Math.min(player.handCount - was.handCount - returned, was.deckCount - player.deckCount);
            if (drawn > 0) moves.push({ kind: 'draw', seat, count: drawn });
            const thrown = Math.min(was.handCount + returned - entered - player.handCount, [...piles].filter((uid) => !oldPiles.has(uid) && !oldField.has(uid)).length);
            if (thrown > 0) moves.push({ kind: 'discard', seat, count: thrown });
        }

        const flipped = was.life.filter((uid) => !player.life.includes(uid)).length;
        if (flipped) moves.push({ kind: 'life', seat, count: flipped });
        if (player.apRested > was.apRested) moves.push({ kind: 'ap', seat });
    });
    return moves;
}
