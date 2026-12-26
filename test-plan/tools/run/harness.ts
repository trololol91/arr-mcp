// What the test cases of the tools share: a stand-in that answers what a test case tells it to, the
// plan, and the results. run.sh starts it all.
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {isDeepStrictEqual} from 'node:util';

import {FAKES} from '../../../e2e/helpers.ts';

export interface Request {
    method: string;
    /** Starts with the name of the service, such as /sonarr/api/v3/tag. */
    path: string;
    query: Record<string, string>;
    /** JSON is parsed, a form is an object of its fields. */
    body: unknown;
}
/** An answer that isn't a 200 with JSON. */
export class Answer {
    readonly status: number;
    readonly text: string;
    readonly type: string;

    constructor(status: number, text: string, type = 'application/json') {
        this.status = status;
        this.text = text;
        this.type = type;
    }
}
/** Answers by "METHOD /path", without the query. */
export type Routes = Record<string, unknown>;

let routes: Routes = {};
let requests: Request[] = [];

/** Answers the next requests with these routes, and forgets the ones received so far. */
export const standIn = (next: Routes): void => {
    routes = next;
    requests = [];
};
export const received = (): Request[] => requests;
export const writes = (): Request[] =>
    requests.filter((r) => r.method !== 'GET' && !r.path.startsWith('/anilist'));

const parse = (text: string, type: string): unknown => {
    if (text === '') return undefined;
    return type.includes('json') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
};

const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString();
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = req.method ?? 'GET';
    requests.push({
        method, path: url.pathname, query: Object.fromEntries(url.searchParams),
        body: parse(text, req.headers['content-type'] ?? '')
    });
    const key = `${method} ${url.pathname}`;
    let answer: Answer;
    if (key in routes) {
        const route = routes[key];
        answer = route instanceof Answer ? route : new Answer(200, JSON.stringify(route));
    } else {
        const headers = {'x-api-key': String(req.headers['x-api-key'] ?? '')};
        const passed = await fetch(`${FAKES}${req.url}`, {
            method, headers, body: text === '' ? undefined : text
        });
        answer = new Answer(passed.status, await passed.text());
    }
    res.writeHead(answer.status, {'Content-Type': answer.type});
    res.end(answer.text);
};

export const startStandIn = async (): Promise<() => void> => {
    const server = createServer((req, res) => {
        handle(req, res).catch((err: unknown) => {
            res.writeHead(500);
            res.end(String(err));
        });
    });
    await new Promise<void>((done, fail) => {
        server.once('error', fail).listen(4001, '127.0.0.1', done);
    });
    return () => {
        server.close();
        server.closeAllConnections();
    };
};

/** The checks of one test case. All of them run, so one failure doesn't hide the next. */
export class Checks {
    readonly failed: string[] = [];
    count = 0;

    /** Says what was wrong, or nothing. */
    ok(right: boolean, wrong: string): void {
        this.count++;
        if (!right) this.failed.push(wrong);
    }

    equal(what: string, got: unknown, wanted: unknown): void {
        const show = (value: unknown): string => (JSON.stringify(value) ?? 'nothing').slice(0, 300);
        this.ok(isDeepStrictEqual(got, wanted), `${what}: wanted ${show(wanted)}, got ${show(got)}`);
    }
}

export interface PlannedCase {
    id: string;
    subject: string;
    /** The unit tests that cover it: a file, and a part of the name of the test. */
    tests: {file: string; name: string}[];
    skipped: boolean;
}
export interface Plan {
    cases: PlannedCase[];
    /** How often a row of a test case has the name of a test file, whatever comes after it. */
    mentions: number;
    /** For each tool its inputs, with the test cases that have them as subject. '' is the tool. */
    inventory: Map<string, Map<string, string[]>>;
}

const cells = (line: string): string[] =>
    line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim().replaceAll('\\|', '|'));

/** Reads the tables of plan.md: rows that start with a number or with the name of a tool. */
export const readPlan = (file: string): Plan => {
    const plan: Plan = {cases: [], mentions: 0, inventory: new Map()};
    for (const line of readFileSync(file, 'utf-8').split('\n')) {
        const [first = '', second = '', ...rest] = cells(line);
        if (/^TC-\d+$/.test(first)) {
            const text = rest.join(' ');
            plan.mentions += text.split('.spec.ts').length - 1;
            const tests = [...text.matchAll(/`([\w./-]+\.spec\.ts)`: "(.+?)"(?=, `|$)/g)]
                .map(([, name = '', title = '']) => ({file: name, name: title}));
            plan.cases.push({
                id: first, subject: second, tests, skipped: text.includes('**SKIPPED**')
            });
        }
        const tool = /^`(\w+)`$/.exec(first)?.[1];
        if (tool === undefined) continue;
        const inputs = new Map([['', second.match(/TC-\d+/g) ?? []]]);
        for (const part of (rest[0] ?? '').split(';')) {
            const input = /`(\w+)`/.exec(part)?.[1];
            if (input !== undefined) inputs.set(input, part.match(/TC-\d+/g) ?? []);
        }
        plan.inventory.set(tool, inputs);
    }
    return plan;
};

interface UnitTests {
    testResults: {name: string; assertionResults: {fullName: string; status: string}[]}[];
}

/** Runs no tests: looks up what run.sh's run of the unit tests says about the ones named. */
export const checkUnitTests = (
    c: Checks, results: UnitTests, tests: PlannedCase['tests']
): string => {
    let found = 0;
    for (const {file, name} of tests) {
        const all = results.testResults
            .filter((r) => r.name.endsWith(`/src/${file}`)).flatMap((r) => r.assertionResults)
            .filter((r) => r.fullName.includes(name));
        c.ok(all.length > 0, `${file} has no test "${name}"`);
        const failed = all.filter((r) => r.status !== 'passed').map((r) => r.fullName);
        c.ok(failed.length === 0, `not passed: ${failed.join('; ')}`);
        found += all.length;
    }
    return `${found} unit test${found === 1 ? '' : 's'} passed`;
};
