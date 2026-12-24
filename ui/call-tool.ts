import type {App} from '@modelcontextprotocol/ext-apps';

/**
 * The answer of a tool. A tool that fails still answers, with `isError` set and the message as
 * text: that is thrown here, so a failure never looks like a success.
 */
export const readResult = (result: {content?: unknown[]; isError?: boolean}): unknown => {
    const text = (result.content?.[0] as {text?: string} | undefined)?.text ?? '';
    if (result.isError) throw new Error(text || 'Tool error');
    return JSON.parse(text);
};

export const callTool = async (
    app: App,
    name: string,
    args: Record<string, unknown>
): Promise<unknown> => readResult(await app.callServerTool({name, arguments: args}));
