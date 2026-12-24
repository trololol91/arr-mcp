import {expect, it} from 'vitest';

import {text} from './args.js';

it('turns plain values into text and refuses the rest', () => {
    expect([text('a'), text(5), text(false)]).toEqual(['a', '5', 'false']);
    expect(() => text(undefined)).toThrow('got undefined');
    expect(() => text(null)).toThrow('got null');
    expect(() => text({})).toThrow('got object');
});
