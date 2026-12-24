/**
 * 面の並び。各行は右側の 8 マス（左の7マスは空き）で、下の行が地面に接する
 *   t 的 / w 木（どんな当たりでも壊れる） / s 石（強く2回当てると壊れる） / b はじけ樽（まわりを壊す） / x 鉄（壊れず、落ちない）
 * par は、ふつうの玉の数のもと（難しさで足す）
 */

export const LEVELS_DATA = [
    { par: 2, rows: [
        '..t.....',
        '..w.....',
        '..w..t..'] },
    { par: 2, rows: [
        '...t....',
        '...w....',
        '..www...',
        '..wtw...'] },
    { par: 2, rows: [
        '.t...t..',
        '.w...w..',
        '.w.t.w..',
        '.w.w.w..'] },
    { par: 2, rows: [
        '....t...',
        '..wwwt..',
        '..wwww..',
        'x.wbww..'] },
    { par: 3, rows: [
        '..t..t..',
        'x.s..w..',
        'x.s..w..',
        'x.s.tw..'] },
    { par: 3, rows: [
        '.....t..',
        '....www.',
        'x.t.wtw.',
        'x.w.www.',
        'x.w.sss.'] },
    { par: 3, rows: [
        'xx...t..',
        '..t.www.',
        '.wwtwww.',
        '.wwswtw.'] },
    { par: 3, rows: [
        '...t....',
        'x..s....',
        'x..s..t.',
        'x.wbw.w.',
        'xtswswtw'] },
    { par: 3, rows: [
        '...xxxxx',
        '......t.',
        '..t.wwww',
        'x.w.wwww',
        'x.wtsbts'] },
    { par: 3, rows: [
        '.t....t.',
        '.ww..ww.',
        '.wt..tw.',
        '.ssxxss.',
        '.ww..ww.',
        'xwt.twww'] },
    { par: 4, rows: [
        '...tt...',
        'x.wwww..',
        'xtsttst.',
        'xswwwsw.',
        'xswbtsw.'] },
    { par: 4, rows: [
        '...xx..t',
        'x....t.s',
        'x.wwwwws',
        'x.wttwww',
        'x.wwwwww',
        'xbssssbs'] }
];
