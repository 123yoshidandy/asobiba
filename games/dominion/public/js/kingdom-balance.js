/**
 * 王国の札を、役割の組からおまかせで選ぶ（options.balanced）
 * 引く札・アクションを増やす札・購入を増やす札・アタックを必ず混ぜ、アタックは2種まで、安い札も2種は入れる
 * 選んだセットに当てはまる札がない役割は、飛ばす
 */

// 説明文とアタックの印から役割を見分ける（引く札は、手札が増えるもの）
const DRAW = /カードを[2-9]枚引く|カード\s*\+\s*[2-9]|\+\s*[2-9]\s*カード|枚になるまで.{0,8}引く/;
const VILLAGE = /アクション\s*\+\s*[2-9]/;
const BUY = /購入\s*\+/;

export const ROLES = [
    { name: 'attack', need: 1, is: (card) => Boolean(card.isAttack) },
    { name: 'village', need: 2, is: (card) => VILLAGE.test(card.description ?? '') },
    { name: 'draw', need: 2, is: (card) => DRAW.test(card.description ?? '') },
    { name: 'buy', need: 1, is: (card) => BUY.test(card.description ?? '') },
    { name: 'cheap', need: 2, is: (card) => card.cost <= 3 && !card.potionCost }
];
export const MAX_ATTACKS = 2;

// ids から count 種を選ぶ。cardOf(id) は札のデータ、random はゲームの乱数
export function selectBalanced(ids, count, cardOf, random) {
    const pool = [...ids];
    const picked = [];
    const attacks = () => picked.filter(id => cardOf(id).isAttack).length;
    const allowed = (id) => !cardOf(id).isAttack || attacks() < MAX_ATTACKS;
    const take = (list) => {
        const id = list[Math.floor(random() * list.length)];
        pool.splice(pool.indexOf(id), 1);
        picked.push(id);
    };
    for (const role of ROLES) {
        while (picked.length < count && picked.filter(id => role.is(cardOf(id))).length < role.need) {
            const list = pool.filter(id => role.is(cardOf(id)) && allowed(id));
            if (!list.length) break;
            take(list);
        }
    }
    while (picked.length < count && pool.length) {
        const list = pool.filter(allowed);
        take(list.length ? list : pool);
    }
    return picked;
}
