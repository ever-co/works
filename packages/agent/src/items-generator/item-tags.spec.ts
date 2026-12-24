import { tagsAfterEdit } from './item-tags';

describe('tagsAfterEdit', () => {
    const MAPS = { id: 'maps', name: 'Maps' };
    const EUROPE = { id: 'europa', name: 'Europe' };

    it('writes the names that were sent, each once and without spaces around them', () => {
        expect(tagsAfterEdit(['Maps'], ['Maps', ' Travel ', 'Maps', '  '])).toEqual([
            'Maps',
            'Travel',
        ]);
    });

    it('takes all tags away for an empty list', () => {
        expect(tagsAfterEdit(['Maps'], [])).toEqual([]);
        expect(tagsAfterEdit([MAPS], [])).toEqual([]);
    });

    it('keeps the id of a tag that stays, and gives a new tag one', () => {
        expect(tagsAfterEdit([MAPS, EUROPE], ['Europe', 'City guides'])).toEqual([
            EUROPE,
            { id: 'city-guides', name: 'City guides' },
        ]);
    });

    it('gives every tag an id when only some of them have one', () => {
        expect(tagsAfterEdit(['Travel', EUROPE], ['Travel', 'Europe'])).toEqual([
            { id: 'travel', name: 'Travel' },
            EUROPE,
        ]);
    });

    it('copes with an item that has no tags yet', () => {
        expect(tagsAfterEdit(undefined, ['Maps'])).toEqual(['Maps']);
    });
});
