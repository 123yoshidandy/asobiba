// 遊ぶ曲（曲のデータは sound/bgm.js）。上ほどゆったり
export const SONGS = [
    { id: 'dawn', name: '夜明けのひかり' },
    { id: 'orchard', name: 'ひだまりの果樹園' },
    { id: 'breakshot', name: '玉突きバーの夜' },
    { id: 'jewel', name: 'きらめきのかけら' },
    { id: 'brisk', name: 'はずむひかり' },
    { id: 'rink', name: 'ひやりとスマッシュ' }
];

export const songById = (id) => SONGS.find((song) => song.id === id) ?? SONGS[0];
