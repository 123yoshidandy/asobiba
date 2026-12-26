// 指紋は、おすすめの技を替える前の編成で取ったもの。取り直すときだけ、前の組に戻して run を呼ぶ
import { SPECIES } from '../public/js/data.js';

const OLD_SETS = { gengar: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], alakazam: ['psychic', 'shadowball', 'dazzlinggleam', 'recover'] };

export function withOldSets(run) {
    const now = Object.entries(OLD_SETS).map(([id]) => [id, SPECIES[id].set]);
    for (const [id, set] of Object.entries(OLD_SETS)) SPECIES[id].set = set;
    try {
        return run();
    } finally {
        for (const [id, set] of now) SPECIES[id].set = set;
    }
}
