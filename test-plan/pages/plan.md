# Test plan: pages

Every button, field and link of the pages that the tools open in a chat, and of the sign-in page. How to run it:
[../README.md](../README.md).

There are two kinds of test cases:

- **Covered:** end-to-end or unit tests already check it. The test case names them: the file, and a part of the name of
  the test. The run looks up whether they exist and passed.
- **Run:** `cases.ts` does it in a browser that plays the chat app, with the real app behind it. Each one runs at phone
  width (390 x 844) and at desktop width (1280 x 800). The function with the number of the test case has the exact
  steps.

The names in this plan say what a control does. Which element that is on the page is only in the list `CONTROLS` in
`cases.ts`, so a new look changes that list and not the plan.

What holds for every control, in every test case:

- No script error on the page, and no question to an address outside this computer.
- A control that fails says so on the page, and can be used again.
- A control that changes something does it once, also after a double click.

## Inventory

5 pages with 31 controls. TC-01 fails when a page has a control that is missing here. TC-02 to TC-07 apply to every page
that a tool opens.

| Page | Page as a whole | Controls |
| --- | --- | --- |
| `sonarr_interactive_search_ui` | TC-02, TC-03 | `grab` TC-10, TC-11, TC-12, TC-13 |
| `radarr_interactive_search_ui` | TC-02, TC-03 | `grab` TC-10, TC-11, TC-12, TC-13 |
| `tmdb_discover_ui` | TC-02, TC-03, TC-30, TC-41, TC-42 | `sort: soonest` TC-20; `sort: popular` TC-20, TC-22, TC-24; `sort: top rated` TC-21; `sort: newest` TC-21, TC-23; `lowest rating` TC-25, TC-26, TC-27, TC-29; `highest rating` TC-25, TC-26, TC-27, TC-29; `year` TC-25, TC-26, TC-27; `language` TC-25, TC-26, TC-27; `genres` TC-25, TC-26, TC-27, TC-28; `genres to leave out` TC-25, TC-26, TC-27; `countries to leave out` TC-25, TC-26, TC-27; `providers` TC-25, TC-26, TC-27; `apply` TC-25, TC-26, TC-28; `whole text` TC-31, TC-32, TC-33; `ratings` TC-33, TC-34; `request` TC-33, TC-35, TC-36, TC-37, TC-38; `load more` TC-39, TC-40, TC-43 |
| `anilist_discover_ui` | TC-02, TC-03, TC-62 | `sort: trending` TC-51, TC-52, TC-53; `sort: popular` TC-51; `sort: best first` TC-50, TC-51; `sort: worst first` TC-51, TC-54; `sort: title` TC-51, TC-54; `sort: most episodes` TC-51; `whole text` TC-55, TC-56; `request` TC-55, TC-57, TC-58, TC-59; `load more` TC-55, TC-60, TC-61 |
| `sign-in` | TC-74 | `access token` TC-70, TC-71, TC-72; `connect` TC-70, TC-71, TC-72, TC-75; `try again` TC-73 |

## All pages

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-01 | The inventory above | Open every page with every type, and collect what can be used on it | The same controls, and each names a test case of this plan |
| TC-03 | Each page at rest, in light and in dark | Open it, take a screenshot, and look at it | Everything can be read, nothing is cut off, nothing needs scrolling sideways |
| TC-05 | The chat app changes its theme | Light to dark, and back | The page follows |
| TC-06 | The service fails when the page opens | Open each page | The error is on the page, as text |
| TC-07 | An empty list | Open each page | The page says that there is nothing |

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-02 | No control needs scrolling sideways, also at 320, 681 and 844 px | `e2e/ui.spec.ts`: "no button needs scrolling sideways" |
| TC-04 | A chat app that is dark from the start, in a browser that is light | `e2e/ui.spec.ts`: "every page opens in the chat app's theme" |

## Releases from Sonarr and Radarr

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-10 | `grab`: works | `e2e/ui.spec.ts`: "sonarr releases: grab one, and see when it fails", `e2e/ui.spec.ts`: "radarr releases: grab one, and see when it fails" |
| TC-12 | `grab`: again after it failed | `e2e/ui.spec.ts`: "sonarr releases: grab again after it failed", `e2e/ui.spec.ts`: "radarr releases: grab again after it failed" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-11 | `grab`: fails | Grab while the service answers with an error | The row says so, and only this row |
| TC-13 | `grab`: double click | Double click | Asked once |

## TMDB

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-20 | `sort: soonest` and `sort: popular` | `e2e/ui.spec.ts`: "TMDB: the active sort button is the order of the list" |
| TC-23 | A late answer after another order was chosen | `e2e/ui.spec.ts`: "TMDB: a late answer never replaces the order that was chosen last" |
| TC-24 | The active sort button after a failed load | `e2e/ui.spec.ts`: "TMDB: the active sort button loads its order again only after a failed load" |
| TC-31 | `whole text`: works | `e2e/ui.spec.ts`: "TMDB: look closer, request, filter and page" |
| TC-34 | `ratings`: with ratings, without, failed, and again | `e2e/ui.spec.ts`: "TMDB: look closer, request, filter and page" |
| TC-35 | `request`: works, and is refused | `e2e/ui.spec.ts`: "TMDB: look closer, request, filter and page" |
| TC-39 | `load more`: adds the next page | `e2e/ui.spec.ts`: "TMDB: look closer, request, filter and page" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-21 | `sort: top rated` and `sort: newest` | Click both, for a list of movies and one of shows | Asks for this order, by the date of its kind, and marks the button |
| TC-22 | The sort button that is already active | Click it | Nothing is loaded again |
| TC-25 | Each field on its own | Fill it, and `apply` | Asks with this filter only |
| TC-26 | All fields together, then emptied | Fill all, with spaces and commas too many; `apply`; empty them; `apply` | Asks with all of them; then with none |
| TC-27 | Opened with filters | Open the page with a filter for each field, and one that has no field | The fields show them, also with quotes and tags in them, and `apply` keeps the one without a field |
| TC-28 | A name that TMDB doesn't know | An unknown provider, then a correct one | The error names it and the valid ones, the field keeps what was typed, and the second try works |
| TC-29 | A rating outside 0 to 10 | `lowest rating` 11, `highest rating` -1 | Not sent, or the page says that it can't be |
| TC-30 | The lists in a fixed order | Open all 12 types | No fields and no sort buttons for trending and top rated, all of them for the others |
| TC-32 | `whole text`: fails | Click it while Seerr fails, and again when it works | The page says that it failed; then the whole text |
| TC-33 | `whole text`, `ratings` and `request` of a show | Click all three | Each asks for a show, not for a movie |
| TC-36 | `request`: refused twice | Click it twice, with a different reason each time | Only the last reason is there; when it works later, none is |
| TC-37 | `request`: which titles have it | A title of each status | Not when it is available, processing or pending. Partial and unknown ones have it |
| TC-38 | `request`: double click | Double click | Asked once |
| TC-40 | `load more`: with an order and a filter, up to the last page | Open the page at page 2 of 4 with a filter, choose an order, load all | Pages 2, 3 and 4 with the same order and filter, then no button |
| TC-41 | A title without a year | Open the page with one | No year, instead of a word or a made-up one |
| TC-42 | Pictures | A title with a picture and one without | The picture from TMDB's address, which the page tells the chat app about; a placeholder for the other |
| TC-43 | `load more`: fails | Click it while TMDB fails, and again when it works | The page says that it failed, keeps its titles, and then adds the next ones |

## AniList

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-50 | `sort: best first` | `e2e/ui.spec.ts`: "AniList: look closer, request, page and sort" |
| TC-53 | The active sort button after a failed load | `e2e/ui.spec.ts`: "AniList: the active sort button loads its order again only after a failed load" |
| TC-54 | A late answer after another order was chosen | `e2e/ui.spec.ts`: "AniList: a late answer never replaces the order that was chosen last" |
| TC-55 | `whole text`, `request` and `load more`: work | `e2e/ui.spec.ts`: "AniList: look closer, request, page and sort" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-51 | Every sort button of every type | Open the four types, click each button | Asks for this order, keeps the season, year or query, and marks the button. The first one is the order that the list opened with |
| TC-52 | The sort button that is already active | Click it when its list has loaded | Nothing is loaded again |
| TC-56 | `whole text`: fails | Click it while AniList fails, and again when it works | The page says that it failed; then the whole text |
| TC-57 | `request`: with an English title | Click it | Asks with both titles |
| TC-58 | `request`: refused twice | As TC-36 | As TC-36 |
| TC-59 | `request`: double click | Double click | Asked once |
| TC-60 | `load more`: for a season, up to the last page | Open the season at page 2 of 3 | Page 3 with the same season and year, then no button |
| TC-61 | `load more`: fails | As TC-43 | As TC-43 |
| TC-62 | Pictures | As TC-42 | The same, with AniList's address |

## Sign-in

It has one look, dark, whatever the browser prefers.

**Covered**

| TC | Subject | Tests |
| --- | --- | --- |
| TC-70 | `access token` and `connect`: works | `e2e/server.spec.ts`: "signs in through the browser like a chat app does" |
| TC-71 | `access token` and `connect`: a wrong token | `e2e/server.spec.ts`: "signs in through the browser like a chat app does" |

**Run**

| TC | Subject | Steps | Expected |
| --- | --- | --- | --- |
| TC-72 | `connect` without a token | Click it with an empty field | Nothing is sent |
| TC-73 | `try again` | A wrong token, click the link, the right token | Back on the sign-in page, and signed in |
| TC-74 | The page at rest, and with a very long return address | Look at both, and at the page after a wrong token | Everything can be read, nothing needs scrolling sideways |
| TC-75 | `connect` on a page that was already used | Open it in two windows, sign in in one, then in the other | It says to start again from the app, and nobody is signed in |
