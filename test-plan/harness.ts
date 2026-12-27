// What the test cases of all areas share: a stand-in that answers what a test case tells it to, the
// plan, and the results. run.sh starts it all.
import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {isDeepStrictEqual} from 'node:util';

import {ADDRESS, FAKES} from '../e2e/helpers.ts';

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
/** Answers by "METHOD /path", without the query. A function gets the request. */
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
    const request: Request = {
        method, path: url.pathname, query: Object.fromEntries(url.searchParams),
        body: parse(text, req.headers['content-type'] ?? '')
    };
    requests.push(request);
    const key = `${method} ${url.pathname}`;
    let answer: Answer;
    if (key in routes) {
        const known = routes[key];
        const route = typeof known === 'function'
            ? await (known as (r: Request) => unknown)(request) : known;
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

/** Starts the stand-in and waits for the app. Gives the function that stops it. */
export const startStandIn = async (): Promise<() => void> => {
    for (const address of [ADDRESS, FAKES]) {
        if (!['127.0.0.1', 'localhost'].includes(new URL(address).hostname)) {
            throw new Error(`${address} is not on this computer`);
        }
    }
    const server = createServer((req, res) => {
        handle(req, res).catch((err: unknown) => {
            res.writeHead(500);
            res.end(String(err));
        });
    });
    await new Promise<void>((done, fail) => {
        server.once('error', fail).listen(4001, '127.0.0.1', done);
    });
    const answers = (): Promise<boolean> => fetch(`${ADDRESS}/health`).then((r) => r.ok, () => false);
    for (let left = 100; !await answers(); left--) {
        if (left === 0) throw new Error('the app does not answer');
        await new Promise((next) => { setTimeout(next, 200); });
    }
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
    /** The automated tests that cover it: a file, and a part of the name of the test. */
    tests: {file: string; name: string}[];
    skipped: boolean;
}
export interface Plan {
    cases: PlannedCase[];
    /** How often a row of a test case has the name of a test file, whatever comes after it. */
    mentions: number;
    /** For each tool its inputs, or page its controls, with their test cases. '' is the whole. */
    inventory: Map<string, Map<string, string[]>>;
}

const cells = (line: string): string[] =>
    line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim().replaceAll('\\|', '|'));

/** Reads the tables of plan.md: rows that start with a number or with a name as code. */
export const readPlan = (file: URL): Plan => {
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
        const tool = /^`([^`]+)`$/.exec(first)?.[1];
        if (tool === undefined) continue;
        const inputs = new Map([['', second.match(/TC-\d+/g) ?? []]]);
        for (const part of (rest[0] ?? '').split(';')) {
            const input = /`([^`]+)`/.exec(part)?.[1];
            if (input !== undefined) inputs.set(input, part.match(/TC-\d+/g) ?? []);
        }
        plan.inventory.set(tool, inputs);
    }
    return plan;
};

/** Compares the inventory of the plan with what there really is. Gives the number of items. */
export const checkInventory = (c: Checks, plan: Plan, real: Map<string, string[]>): number => {
    const known = new Set(plan.cases.map(({id}) => id));
    c.equal('test cases with the same number', plan.cases.length, known.size);
    c.equal('automated tests that the plan names',
        plan.cases.flatMap(({tests}) => tests).length, plan.mentions);
    c.equal('names', [...plan.inventory.keys()].sort(), [...real.keys()].sort());
    let count = 0;
    for (const [name, items] of real) {
        const planned = plan.inventory.get(name) ?? new Map<string, string[]>();
        count += items.length;
        c.equal(name, [...planned.keys()].filter((k) => k !== '').sort(), [...items].sort());
        for (const [item, ids] of planned) {
            c.ok(ids.length > 0 && ids.every((id) => known.has(id)),
                `${name} ${item}: no test case, or an unknown one (${ids.join(', ')})`);
        }
    }
    return count;
};

/** What a run of automated tests said. Files start at the top folder of the project. */
export interface TestResult {file: string; name: string; passed: boolean}

const folder = (): string => {
    const out = process.argv[2];
    if (out === undefined) throw new Error('no folder for the results: start this with run.sh');
    return out;
};
export const out = folder();

/** The results of the unit tests, which run.sh has run. */
export const unitTests = (): TestResult[] => {
    const {testResults} = JSON.parse(readFileSync(`${out}/unit-tests.json`, 'utf-8')) as {
        testResults: {name: string; assertionResults: {fullName: string; status: string}[]}[];
    };
    return testResults.flatMap(({name, assertionResults}) => assertionResults.map((r) => ({
        file: name.slice(process.cwd().length + 1), name: r.fullName, passed: r.status === 'passed'
    })));
};

/** Looks up the tests that a test case names. A file is in src/, unless it says ui/ or e2e/. */
const checkTests = (c: Checks, results: TestResult[], tests: PlannedCase['tests']): string => {
    let found = 0;
    for (const {file, name} of tests) {
        const path = /^(ui|e2e)\//.test(file) ? file : `src/${file}`;
        const all = results.filter((r) => r.file === path && r.name.includes(name));
        c.ok(all.length > 0, `${file} has no test "${name}"`);
        const failed = all.filter((r) => !r.passed).map((r) => r.name);
        c.ok(failed.length === 0, `not passed: ${failed.join('; ')}`);
        found += all.length;
    }
    return `${found} automated test${found === 1 ? '' : 's'} passed`;
};

/** A test case that no automated test covers. What it returns is added to the evidence. */
export type Case = (c: Checks) => Promise<string | undefined>;

/** Goes through the plan in its order, and writes the table of results. */
export const runPlan = async (
    plan: Plan, cases: Record<string, Case>, results: TestResult[]
): Promise<void> => {
    const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
    const rows: string[] = [];
    const totals = {PASS: 0, FAIL: 0, SKIPPED: 0};
    const planned = new Set(plan.cases.map(({id}) => id));
    const failures = Object.keys(cases).filter((id) => !planned.has(id))
        .map((id) => `${id} is not in the plan`);
    for (const {id, subject, tests, skipped} of plan.cases) {
        const c = new Checks();
        const run = cases[id];
        let evidence = '';
        if (skipped) {
            evidence = 'see the plan';
        } else if (tests.length > 0) {
            evidence = checkTests(c, results, tests);
        } else if (run) {
            const more = await run(c).catch((err: unknown) => { c.ok(false, String(err)); });
            evidence = `${c.count} check${c.count === 1 ? '' : 's'}`
                + (more === undefined ? '' : `; ${more}`);
        } else {
            c.ok(false, 'the plan names no automated test and cases.ts has no function for it');
        }
        const result = skipped ? 'SKIPPED' : c.failed.length > 0 ? 'FAIL' : 'PASS';
        totals[result]++;
        if (result === 'FAIL') evidence = `${c.failed.length} of ${c.count} checks: ${c.failed[0]}`;
        failures.push(...c.failed.map((f) => `${id} ${f}`));
        rows.push(`| ${id} | ${cell(subject)} | ${result} | ${cell(evidence)} |`);
    }
    writeFileSync(`${out}/results.md`,
        `| TC | Subject | Result | Evidence |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n`);
    if (failures.length > 0) console.log(failures.join('\n'));
    console.log(`${totals.PASS} PASS, ${totals.FAIL} FAIL, ${totals.SKIPPED} SKIPPED; see ${out}/results.md`);
    process.exitCode = failures.length > 0 ? 1 : 0;
};
