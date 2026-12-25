import type {App} from '@modelcontextprotocol/ext-apps';
import {expect, it, vi} from 'vitest';

import {callTool, readResult} from './call-tool.js';

const answer = (text: string, more: object = {}): {content: unknown[]} =>
    ({content: [{type: 'text', text}], ...more});

it('reads the answer of a tool', () => {
    expect(readResult(answer('{"id":1}'))).toEqual({id: 1});
});

it('turns a failed call into an error with its message', () => {
    expect(() => readResult(answer('Quota used up', {isError: true}))).toThrow('Quota used up');
    // JSON or nothing at all: still a failure.
    expect(() => readResult(answer('{"id":1}', {isError: true}))).toThrow('{"id":1}');
    expect(() => readResult({isError: true})).toThrow('Tool error');
});

it('never takes an answer that it can\'t read for a success', () => {
    for (const result of [{}, {content: []}, answer(''), answer('not JSON')]) {
        expect(() => readResult(result)).toThrow();
    }
});

it('passes the name and the arguments on, and fails when the tool does', async () => {
    const callServerTool = vi.fn(() => Promise.resolve(answer('"done"')));
    const app = {callServerTool} as unknown as App;
    await expect(callTool(app, 'made_up', {id: 1})).resolves.toBe('done');
    expect(callServerTool).toHaveBeenCalledWith({name: 'made_up', arguments: {id: 1}});
    callServerTool.mockResolvedValueOnce(answer('Release is gone', {isError: true}));
    await expect(callTool(app, 'made_up', {})).rejects.toThrow('Release is gone');
});
