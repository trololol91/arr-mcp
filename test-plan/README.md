# Test plan

The automated tests check chosen paths. This folder starts from the other side: a list of everything there is to try,
with at least one test case for each item, so that what was never tried is visible. The plans are kept and run again; a
report is what one run found.

## Areas

| Area | Covers | How it runs |
| --- | --- | --- |
| [tools](tools/plan.md) | Every tool and every input | `test-plan/run.sh tools` |
| [pages](pages/plan.md) | Every button, field and link of the pages, and the sign-in page | `test-plan/run.sh pages` |
| [real services](real-services/plan.md) | What stand-ins can't show | By hand, by the owner, before a release |

Each area has a `plan.md`. Tools and pages also have a `report-YYYY-MM-DD.md` for each run that is worth keeping.

## Rules

- Except for the real services: only a server on this computer, with the stand-ins and made-up secrets. Never a deployed
  server or a real service: some tools delete files. The scripts refuse an address that isn't loopback.
- This repository is public. Plans, reports and screenshots hold made-up data only: no real host names, addresses,
  paths, account names or titles from anyone's library. No token goes in a file here.
- A test case has a number, one subject, steps and an expected result. A number is never used again for something else.
- The expected result comes from what the tool, the page or the documents promise, not from what the app does. If a run
  disagrees, that is a finding. Only the owner changes the expected result to match the app.
- A test case that an automated test covers names that test instead of steps.
- One that can't run now stays in the plan, marked `**SKIPPED**`, with the reason.
- A change to a tool or a page also updates its test cases, in the same pull request.

## Run the tools or the pages

```bash
npm ci
npx playwright install chromium-headless-shell   # for the pages, once
test-plan/run.sh tools
test-plan/run.sh pages
```

It builds the app, runs the unit tests, starts the app with empty data and a random token, signs in as a new app, and
goes through the plan. At the end it stops what it started and removes the data. The tools take less than a minute, the
pages less than two.

- It needs the ports 3000 (the app), 4000 and 4001 (the stand-ins), and stops when one is in use.
- The app listens on all network interfaces, so for these seconds others on your network can reach it, too. They can't
  do anything without the token.
- The stand-in on port 4001 gives the answers that a test case needs, such as an empty list. The rest goes on to
  `e2e/fakes.ts`, the stand-ins of the end-to-end tests.
- For the pages it also runs the end-to-end tests without their image. "No button needs scrolling sideways" depends on
  the fonts of the computer, so it can fail there and pass in `scripts/e2e.sh`.
- The script has no unit tests. TC-01 checks how it reads the plan instead: every tool and input, or every control, and
  every named test file. A test case that it can't match to a test or a function fails.
- The results are in `test-results/<area>/results.md`, and the screenshots of the pages next to it. Git ignores them,
  and the next `scripts/e2e.sh --no-docker` removes them. The script ends with an error when a test case fails.
- Look at the screenshots yourself: the script only checks that nothing is off the screen.

## Write a report

Copy the results into `<area>/report-YYYY-MM-DD.md`, with:

- the commit, and how the app was started
- **Findings:** each failure, with steps, what was expected, what happened, and how bad it is: blocker, should-fix or
  nit
- **Results:** the table
- what stays behind after the run, and which test cases are worth an automated test

The owner decides which findings become issues. The next report says what became of them.
