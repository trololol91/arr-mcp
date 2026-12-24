/** A tool argument or API field as text for a URL. Anything but a plain value is refused. */
export const text = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    throw new Error(`Expected a text or number, got ${value === null ? 'null' : typeof value}`);
};
