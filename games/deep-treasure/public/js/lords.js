/**
 * 部族と人物の定義
 * 人物：cost（仲間の値の合計）・kinds（使う部族の数。ちょうど）・points（点）・power（力）
 */

export const TRIBES = [
    { name: '魚人', mark: '魚' }, { name: '蟹族', mark: '蟹' }, { name: '蛸族', mark: '蛸' }, { name: '亀族', mark: '亀' }
];

export const POWERS = {
    spring: '自分の番の始めに真珠+1',
    deep: '探りで札をもらうとき真珠+1',
    ease: '招くのに要る合計が2少ない',
    crown: '終わりに、招いた人物1人につき+2点'
};

// [名前, cost, kinds, points, power]。部族ごとに6人
const ROWS = [
    [['潮読みの若長', 6, 1, 6, 'spring'], ['灯りの番人', 7, 2, 9], ['貝笛の楽師', 8, 1, 10], ['海図の書き手', 9, 3, 13], ['波間の将', 11, 2, 15], ['青の大公', 12, 2, 10, 'crown']],
    [['砂底の大工', 6, 1, 6, 'ease'], ['鋏の門番', 7, 1, 9], ['泡の占い師', 8, 2, 8, 'deep'], ['岩屋の蔵番', 9, 2, 12], ['甲羅磨きの匠', 10, 3, 14], ['紅の城主', 13, 2, 17]],
    [['墨の絵師', 6, 2, 8], ['八つ腕の料理番', 7, 1, 7, 'deep'], ['壺の隠者', 8, 1, 8, 'spring'], ['渦の踊り手', 9, 2, 12], ['深みの学者', 10, 3, 11, 'ease'], ['紫の賢王', 13, 3, 18]],
    [['長寿の語り部', 6, 1, 8], ['苔むす庭師', 7, 2, 7, 'spring'], ['星砂の商人', 8, 2, 8, 'ease'], ['潮流の船頭', 9, 1, 11], ['真珠の細工師', 10, 2, 11, 'deep'], ['緑の老公', 12, 3, 11, 'crown']]
];

export const LORDS = ROWS.flatMap((rows, tribe) => rows.map(([name, cost, kinds, points, power = null], i) => ({ id: tribe * 6 + i, tribe, name, cost, kinds, points, power })));

export const lordById = (id) => LORDS[id];
