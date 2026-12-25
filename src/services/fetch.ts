/**
 * fetch, with an error that names the service. fetch's own message doesn't say which service is
 * down, and can quote the address or the key, so it only goes along as the cause.
 */
export const fetchFrom = async (
    service: string,
    url: string,
    init?: RequestInit
): Promise<Response> => {
    try {
        return await fetch(url, init);
    } catch (err: unknown) {
        throw new Error(`${service} can't be reached`, {cause: err});
    }
};
