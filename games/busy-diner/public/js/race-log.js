// packages/solo-race-kit 0.3.3 からコピーしたファイル。ここでは直さず、packages/solo-race-kit で直してから同期する
/**
 * オンラインの記録（時間つきの操作の文字列。solo-race-kit の差分送りで使う。DOM に触れない）
 * 1 操作は「前の操作からの刻み数（36 進）＋操作の文字」。'S' は時間だけ進めた印で、先頭は必ず '0S'
 * 記録は後ろに足すだけなので、前に送った記録が、いつも次の記録の頭になる
 */

// ops：操作の文字の形（正規表現。数字と英小文字で始めない）
export function createRaceLog(ops) {
    const token = new RegExp(`([0-9a-z]+)(S|${ops})`, 'y');
    const stateOf = (game) => (game.raceLog ??= { text: '0S', t: 0, count: 0 });
    const add = (race, t, op) => {
        race.text += `${(t - race.t).toString(36)}${op}`;
        race.t = t;
    };

    return {
        // game.log の増えた分と、今の刻み now までの進みを足して返す。encode(entry) は [刻み, 操作の文字]
        write(game, now, encode) {
            const race = stateOf(game);
            for (; race.count < game.log.length; race.count++) add(race, ...encode(game.log[race.count]));
            if (now > race.t) add(race, now, 'S');
            return race.text;
        },

        // [刻み, 操作の文字] の列にする。形が違えば投げる
        read(text) {
            if (typeof text !== 'string' || !text.startsWith('0S')) throw new Error('記録の形が違います');
            const entries = [];
            let t = 0;
            token.lastIndex = 2;
            while (token.lastIndex < text.length) {
                const match = token.exec(text);
                if (!match || parseInt(match[1], 36).toString(36) !== match[1]) throw new Error('記録の形が違います');
                // 進みのない 'S' は、write が書かない余分な印なので断る
                if (match[1] === '0' && match[2] === 'S') throw new Error('記録の形が違います');
                t += parseInt(match[1], 36);
                entries.push([t, match[2]]);
            }
            return entries;
        },

        // 再生したゲームは、受け取った記録の続きから書く
        adopt(game, text, t) {
            game.raceLog = { text, t, count: game.log.length };
        },

        // 分けて送るとき、(from, to] のうちで切ってよい最も後ろの位置（from は区切りの位置）
        boundary(log, from, to) {
            let end = from;
            token.lastIndex = from;
            while (token.exec(log) && token.lastIndex <= to) end = token.lastIndex;
            return end;
        }
    };
}
