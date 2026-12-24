// scripts/make-puzzles.mjs が作る（手で直さない）。どの枠も、解けることを探索で確かめてある
export const PUZZLES = {
    easy: [
        { width: 3, height: 5, holes: [], pieces: 'LTY' },
        { width: 3, height: 5, holes: [], pieces: 'LNV' },
        { width: 3, height: 5, holes: [], pieces: 'NPU' },
        { width: 4, height: 5, holes: [], pieces: 'NTVY' },
        { width: 4, height: 5, holes: [], pieces: 'FLPU' },
        { width: 4, height: 5, holes: [], pieces: 'FPUY' },
        { width: 4, height: 5, holes: [], pieces: 'LPWY' },
        { width: 5, height: 5, holes: [], pieces: 'ILPTY' },
        { width: 5, height: 5, holes: [], pieces: 'LNPVY' },
        { width: 5, height: 5, holes: [], pieces: 'IPTVW' },
        { width: 5, height: 5, holes: [], pieces: 'FLPUX' },
        { width: 5, height: 5, holes: [], pieces: 'IPUVZ' }
    ],
    normal: [
        { width: 5, height: 6, holes: [], pieces: 'FILPVW' },
        { width: 5, height: 6, holes: [], pieces: 'FILNPV' },
        { width: 5, height: 6, holes: [], pieces: 'FLNPTU' },
        { width: 5, height: 7, holes: [], pieces: 'LNPTUVY' },
        { width: 5, height: 7, holes: [], pieces: 'FLNUVYZ' },
        { width: 5, height: 7, holes: [], pieces: 'FILPTUX' },
        { width: 4, height: 10, holes: [], pieces: 'ILPTUVXZ' },
        { width: 4, height: 10, holes: [], pieces: 'FILNPTUW' },
        { width: 5, height: 8, holes: [], pieces: 'FILUVXYZ' },
        { width: 5, height: 8, holes: [], pieces: 'ILPTVXYZ' },
        { width: 6, height: 5, holes: [], pieces: 'IPTUWY' },
        { width: 6, height: 5, holes: [], pieces: 'LNPUVW' }
    ],
    strong: [
        { width: 5, height: 9, holes: [], pieces: 'FLNPTUWXY' },
        { width: 5, height: 10, holes: [], pieces: 'FLNPTUVWXY' },
        { width: 5, height: 11, holes: [], pieces: 'FILNPTUVWYZ' },
        { width: 6, height: 10, holes: [], pieces: 'FILNPTUVWXYZ' },
        { width: 5, height: 12, holes: [], pieces: 'FILNPTUVWXYZ' },
        { width: 8, height: 8, holes: [27, 28, 35, 36], pieces: 'FILNPTUVWXYZ' },
        { width: 4, height: 15, holes: [], pieces: 'FILNPTUVWXYZ' }
    ]
};
