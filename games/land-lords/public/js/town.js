/**
 * 盤（外周の24マス）と、くじの札。名前と絵は自作
 * 土地は色の組に分かれる。組をそろえると家賃が上がり、建物を建てられる
 */

export const GROUPS = [
    { name: '川', color: '#7fd0e8', price: 100, build: 60 },
    { name: '花', color: '#f4a6c0', price: 140, build: 80 },
    { name: '森', color: '#9ed27c', price: 180, build: 100 },
    { name: '丘', color: '#f2b266', price: 220, build: 130 },
    { name: '星', color: '#c3a6f0', price: 300, build: 180 }
];

// 組の名前の前に付く1字で、土地の名前を2字にする（小さい画面でも読める）
const land = (name, group) => ({ type: 'land', name, group, price: GROUPS[group].price });
const stop = (name) => ({ type: 'stop', name, price: 160 });

export const SQUARES = [
    { type: 'start', name: '駅前', note: '通ると給料' },
    land('小川', 0),
    { type: 'card', name: 'くじ', note: 'くじを1枚引く' },
    land('清水', 0),
    { type: 'fee', name: '会費', fee: 60, note: '町内会費を払う' },
    land('浅瀬', 0),
    { type: 'rest', name: '軒下', note: 'ひと休み。何も起きない' },
    land('梅野', 1),
    land('藤棚', 1),
    stop('東口'),
    land('桃園', 1),
    { type: 'card', name: 'くじ', note: 'くじを1枚引く' },
    { type: 'rest', name: '広場', note: 'ひと休み。何も起きない' },
    land('杉山', 2),
    land('楓坂', 2),
    { type: 'fee', name: '修繕', fee: 100, note: '道の修繕費を払う' },
    land('椎葉', 2),
    stop('西口'),
    { type: 'storm', name: '大雨', note: '軒下へ戻り、次の番は休み' },
    land('見晴', 3),
    land('風越', 3),
    land('雲見', 3),
    land('流星', 4),
    land('月影', 4)
];

export const SIZE = SQUARES.length;
export const SHELTER = 6;

export const groupSquares = (group) => SQUARES.map((s, i) => (s.group === group ? i : -1)).filter(i => i >= 0);
export const STOPS = SQUARES.map((s, i) => (s.type === 'stop' ? i : -1)).filter(i => i >= 0);
export const isOwnable = (i) => Number.isInteger(i) && (SQUARES[i]?.type === 'land' || SQUARES[i]?.type === 'stop');

// 家賃：[そろっていない, そろった, 建物1, 2, 3]（土地の値段に対する割合）
export const RENT_RATE = [0.3, 0.6, 1.5, 3, 4.5];
export const STOP_RENT = [60, 160];
export const MAX_HOUSES = 3;

export const rentOf = (square, level) => Math.round(SQUARES[square].price * RENT_RATE[level] / 5) * 5;

export const CARDS = [
    { text: '祭りの手伝いのお礼。80もらう', money: 80 },
    { text: '福引きが当たった。150もらう', money: 150 },
    { text: '自転車がこわれた。50払う', money: -50 },
    { text: '寄付を頼まれた。80払う', money: -80 },
    { text: '屋根の点検。建物1つにつき40払う', perHouse: 40 },
    { text: 'お祝いを配る。ほかの人に30ずつ払う', each: -30 },
    { text: '誕生日。ほかの人から30ずつもらう', each: 30 },
    { text: '追い風。3マス進む', move: 3 },
    { text: '呼び出し。駅前まで進み、給料をもらう', home: true },
    { text: '道に迷った。2マス戻る', move: -2 }
];
