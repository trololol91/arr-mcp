import {ADDRESS, FAKES} from './helpers.ts';

/** Waits until the app and the stand-ins answer. */
const setup = async (): Promise<void> => {
    for (const url of [`${ADDRESS}/health`, `${FAKES}/calls`]) {
        for (let left = 100; ; left--) {
            const ok = await fetch(url).then((r) => r.ok, () => false);
            if (ok) break;
            if (left === 0) throw new Error(`${url} does not answer`);
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
    }
};

export default setup;
