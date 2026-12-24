import type {ToolModule} from '../tools/types.js';

/** Runs one tool by name. */
export const runner = (tools: ToolModule[]) =>
    (name: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        const tool = tools.find((t) => t.name === name);
        if (!tool) throw new Error(`no tool named ${name}`);
        return tool.handle(args);
    };
