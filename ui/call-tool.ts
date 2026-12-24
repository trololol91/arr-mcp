import type {App} from '@modelcontextprotocol/ext-apps';

/**
 * Runs a tool of the server and returns its answer. A tool that fails still answers, with `isError`
 * set and the message as text: that is thrown here, so a failure never looks like a success.
 */
export const callTool = async (
    app: App,
    name: string,
    args: Record<string, unknown>
): Promise<unknown> => {
    const result = await app.callServerTool({name, arguments: args});
    const text = (result.content[0] as {text?: string} | undefined)?.text ?? '';
    if (result.isError) throw new Error(text || 'Tool error');
    return JSON.parse(text);
};
