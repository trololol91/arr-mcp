import {type App, PostMessageTransport} from '@modelcontextprotocol/ext-apps';

const setTheme = (theme: string | undefined): void => {
    if (theme) document.documentElement.dataset.theme = theme;
};

/**
 * Connects the page to the chat app and keeps it in the chat app's theme. Until the chat app has
 * given one, the page has the device's. Set the app's other handlers before this.
 */
export const connect = async (app: App): Promise<void> => {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) setTheme('dark');
    // Only for changes: the theme at the start is in the answer to the connection.
    app.onhostcontextchanged = (context) => { setTheme(context.theme); };
    await app.connect(new PostMessageTransport(window.parent, window.parent));
    setTheme(app.getHostContext()?.theme);
};
