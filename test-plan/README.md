# Test plan

The automated tests check chosen paths. This folder starts from the other side: a list of everything there is to try, with
at least one test case for each item, so that what was never tried is visible. The plans are kept and run again; a report
is what one run found.

## Areas

| Area | Covers | How it runs |
| --- | --- | --- |
| [tools](tools/plan.md) | Every tool and every input | `test-plan/tools/run/run.sh` |
| pages | Every button, field and link of the pages, and the sign-in page | Not written yet (#76) |
| real services | What only the owner can check, before a release | Not written yet (#76). Until then: "Checklist before a release" in [README.md](../README.md) |

Each area has a `plan.md` and a `report-YYYY-MM-DD.md` for each run that is worth keeping.

## Rules

- Only a server on this computer, with the stand-ins and made-up secrets. Never a deployed server or a real service: some
  tools delete files. The scripts refuse an address that isn't loopback.
- This repository is public. Plans, reports and screenshots hold made-up data only: no real host names, addresses, paths,
  account names or titles from anyone's library. No token goes in a file here.
- A test case has a number, one subject, steps and an expected result. A number is never used again for something else.
- The expected result comes from what the tool or the documents promise, not from what the app does. If a run disagrees,
  that is a finding. Only the owner changes the expected result to match the app.
- A test case that an automated test covers names that test instead of steps.
- One that can't run now stays in the plan, marked `**SKIPPED**`, with the reason.
- A change to a tool, or to a page once its plan is there, also updates its test cases, in the same pull request.

## Run the tools

```bash
npm ci
test-plan/tools/run/run.sh
```

It builds the app, runs the unit tests, starts the app with empty data and a random token, signs in as a new app, and goes
through the plan. At the end it stops what it started and removes the data. It takes less than a minute.

- It needs the ports 3000 (the app), 4000 and 4001 (the stand-ins), and stops when one is in use.
- The app listens on all network interfaces, so for these seconds others on your network can reach it, too. They can't do
  anything without the token.
- The stand-in on port 4001 gives the answers that a test case needs, such as an empty list. The rest goes on to
  `e2e/fakes.ts`, the stand-ins of the end-to-end tests.
- The script has no unit tests. TC-01 checks how it reads the plan instead: every tool, every input, every named test file.
  A test case that it can't match to a test or a function fails.
- The results are in `test-results/tools/results.md`, which git ignores. It ends with an error when a test case fails.

## Write a report

Copy the results into `<area>/report-YYYY-MM-DD.md`, with:

- the commit, and how the app was started
- **Findings:** each failure, with steps, what was expected, what happened, and how bad it is: blocker, should-fix or nit
- **Results:** the table
- what stays behind after the run, and which test cases are worth an automated test

The owner decides which findings become issues. The next report says what became of them.
