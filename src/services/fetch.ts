/** The connection was there but the answer wasn't, so the service may have got the request. */
const NO_ANSWER = new Set(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT']);

/** What went wrong, such as ECONNREFUSED. fetch puts it on its error's cause, if anywhere. */
const codeOf = (err: unknown): string | undefined => {
    const cause = err instanceof Error ? err.cause : undefined;
    const code = cause instanceof Error ? (cause as NodeJS.ErrnoException).code : undefined;
    return typeof code === 'string' ? code : undefined;
};

const explain = (service: string, code?: string): string => {
    if (code === undefined || code === 'ERR_INVALID_URL') {
        return `${service} can't be reached: check its address and, if it has one, its key`;
    }
    if (NO_ANSWER.has(code)) {
        return `${service} didn't answer (${code}), but may have carried out the request`;
    }
    return `${service} can't be reached (${code})`;
};

/**
 * fetch, with an error that names the service. fetch's own message doesn't say which service is
 * down, and can quote the address or the key, so only its code goes in the answer.
 */
export const fetchFrom = async (
    service: string,
    url: string,
    init?: RequestInit
): Promise<Response> => {
    try {
        return await fetch(url, init);
    } catch (err: unknown) {
        throw new Error(explain(service, codeOf(err)), {cause: err});
    }
};

/**
 * The JSON in the text of an answer, or an error that names the service. JSON.parse's own message
 * quotes the text, which can be the login page of a proxy. An empty text is an error, too.
 */
export const parseJson = (service: string, text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        throw new Error(`${service}'s answer isn't JSON as expected: check its address, `
            + 'and whether something in front of it answers instead, such as a login page');
    }
};
