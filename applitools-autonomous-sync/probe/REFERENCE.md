# Custom actions: reference

Every action in [custom-actions.js](probe-lib.js), its options and its answers. For people who write JavaScript. If you don't, start with START-HERE.md and the how-to pages.

Three terms used below: **same-origin** means the same protocol, host and port as the page. **HEAD** is a web request that asks for the status only, not the content; **GET** asks for both. An **ARIA** grid or tree is built from plain elements that carry a `role`, such as `role="grid"`, so tools know what it is.

| My problem | Actions |
|---|---|
| [Find broken links and images](#find-broken-links-and-images) | `link_checker`, `link_checker_clear` |
| [Check a table](#check-a-table) | `table_cell_validate`, `table_row_count`, `table_total_validate`, `table_rows_validate`, `table_math_validate`, `table_column_validate`, `table_sort_validate`, `table_cell_get` |
| [Click inside a table cell](#click-inside-a-table-cell) | `table_cell_click` |
| [See what a click will hit](#see-what-a-click-will-hit) | `block_next_click`, `what_was_clicked` |
| [See what a hover lands on](#see-what-a-hover-lands-on) | `watch_hover`, `what_was_hovered` |
| [Find and click one of many](#find-and-click-one-of-many) | `find_element`, `highlight_element`, `click_element` |
| [Right-click, double-click or hover](#right-click-double-click-or-hover) | `right_click_element`, `double_click_element`, `hover_element` |
| [Open an item in a tree](#open-an-item-in-a-tree) | `open_tree_node` |
| [Wait until the right page shows](#wait-until-the-right-page-shows) | `wait_for_text` |
| [Clean up the page](#clean-up-the-page) | `close_table`, `clear_highlights` |
| [Compare several wordings for one click](#compare-several-wordings-for-one-click) | `wording_report`, `results_table` |
| [Used by tools, not by people](#used-by-tools-not-by-people) | `rescue_failed_step`, `readout_piece`, `check_candidate`, `best_wording` |

## How every action works

- **The answer.** Every action returns one line, which `{js-result}` holds until the next custom action replaces it. The line has at most 400 characters and no braces, backticks or backslashes. Only `open_tree_node` puts double quotes in it, around names.
- **Verify the start of it.** `Verify that {js-result} starts with "matches=3;"` is safer than a long text. A failed Verify whose message is longer than about 255 characters loses that message in the run result. The message adds about 72 characters of its own.
- **A failed `Verify` stops the test.** A failed `Optionally click` does not. An `Optionally verify` that fails counts as passed and leaves no message. Autonomous does not fill in `{js-result}` inside a click step.
- **Where it looks.** The top page, frames from the same site (nested ones too) and open shadow roots. `link_checker` is the exception: the top page only.
- **Names.** Each action is also `__ap.<name>`, such as `__ap.find_element('Save')`. If the page already uses a name, the page keeps it: use the `__ap.` form there. `__ap.taken` lists those names, and the first answer after loading says `taken, use __ap.<name>: ...`.
- **Old names.** `probe`, `clear`, `arm`, `read`, `watch`, `seen`, `table`, `rescue`, `chunk`, `proof` and `verdict` still work in saved tests. Use the new names in new steps.
- **Switching them on.** Every sample on this page starts from `run "load custom actions"`, the small set-up test from Set up once.
- **Which version.** This page describes version 42. To check yours:

```
run "load custom actions"
execute javascript __ap.ret = 'v=' + __ap.v
Verify that {js-result} starts with "v=42"
```

### Rules for JavaScript in a step

- **Set `__ap.ret` to keep your own result.** The `before each step` load puts the last custom action's answer back into `{js-result}`, so a step of your own must say `__ap.ret = <expression>`.
- **No `{name}` and no `${...}`.** Autonomous reads them as test variables, and the step fails with "Unable to resolve parameter or variable". Leave out backticks too.
- **No pairs of backslashes.** They broke the library in Autonomous.
- **No `//` on the last line,** not even in an address such as `https://`. On the last line of a step, Autonomous drops everything after `//`, or after `#` and a space, as a comment. A step with one line is all last line. Code between single quotes is an exception, as in the set-up line: there, `"https://example.com"`, `"x//y"` and `"Order # 1"` all worked with library v40.
- **Don't shorten the library yourself.** A copy squeezed onto one line by another tool saves, but fails when it runs, because of the rules above. setup-line.txt is written to avoid them.
- **Put a space after the comma in a list of selectors,** as in `input[type=radio], input[type=checkbox]`. Without it, Autonomous can refuse a step of many lines.
- **No word "Optionally"** anywhere in the code, not even in a comment. Autonomous refuses to save the step.

### If you load the actions only once

These pages assume that the set-up step starts with `before each step`, as setup-line.txt does. The same line without those three words also works, with two differences:

- A full page load removes the actions. Run the step again after one.
- `block_next_click()` still ends by itself: 350 ms after the click it caught, or as soon as something else is pressed. `watch_hover()` doesn't. Until you call `what_was_hovered()`, every later hover is marked.

## Find broken links and images

How-to: Find broken links and images.

**`link_checker(options)`** checks every `a[href]` and `img[src]` of the top page.

- **Answer:** `ok 0 broken of N`, `broken K of N: <why> <url>, …` or `not sure: 0 of M confirmed`. N counts only the links and images with a clear verdict. `not sure` means that the page has M addresses to check, but none got a clear verdict: every one was not confirmed, skipped or left out. A page with no links or images is `ok 0 broken of 0`. In brackets after it: how many links could not be confirmed and why, how many that may act were skipped, and how many external links (links to other websites) were checked. `<why>` is the status, `no answer` or `did not load`.
- **It only sends HEAD requests,** never GET or anything else, also when a server refuses HEAD. The page's own code can change that: a service worker, or a page that replaces `fetch`, can turn a request into another one or add its own headers, also for other websites. The checker can't prevent it. `external: false` keeps it to your own site's addresses. Each address is checked once, without its `#fragment`. One check can take more than one HEAD: a second try after no answer or a server error, one without credentials when your own site didn't answer in time (a page behind the browser's login box then says 401, and is *not confirmed*), or a second way of asking another website.
- **On your own site** a link is broken when HEAD answers 404 or 410, when it answers 5xx twice in a row (not 501), or when there is no answer twice in a row. Any other error, such as 401, 403, 405 or 501, is *not confirmed*, because it may only be about HEAD. Some servers answer HEAD badly: a page that gives HEAD a 404 or a 5xx but opens normally in a browser is reported as broken. Leave it out with `skip`.
- **On other websites** a link is broken only when the page can read a 404 or 410. See [Links to other websites](#links-to-other-websites).
- **Redirects** are judged by where they land. On your own site, a redirect the page can't follow (to another site, or a loop) counts as working. A redirect to a page that gives no answer is `no answer`.
- **Images.** On your own site, 404 and 410 are broken. After any other failed HEAD, an image that drew works. An image from another site is not requested: it is broken when it did not draw.
- **Skipped:** `mailto:`, `tel:`, `javascript:`, `data:`, `blob:`, same-page anchors, sign-out links, and links that may act. A link is a sign-out link by its address, or when any of its names has the words sign out, sign off, log out or log off anywhere in it (also "Log me out", "Sign out of all devices" and "End my session"): its text (with and without icon glyphs and `aria-hidden` parts), `aria-label`, `aria-labelledby`, `title`, or the alt text, label or title of an icon inside it.
- **Links that may act** are skipped because a server may do the same work for HEAD as for a visit. Their address or one of their names has one of these words, also inside a longer word such as `deleteaccount`: delete, remove, cancel, deactivate, destroy, revoke, terminate, purge, erase, deregister, unregister, unsubscribe, unsub, opt out or close account (also "Close my account"). Plain `deleted`, `removed`, `cancelled` and `cancellation` don't count. Weaker words, such as confirm, accept, verify or reset, count only with a one-time key after them (`confirm?token=…`). For another website its host name counts too. This also skips harmless links, such as a help page called "How to delete a file". `link_checker({skipActions: false})` includes the ones on your own site; those on other websites are always skipped. The check knows a link only by these words: one that acts without them is requested, so leave it out with `skip`.
- **Marks.** It first removes the marks of an earlier check. Each broken element gets a red outline and a `Broken link · <why>` badge, also on an image, that moves nothing on the page. A link that is not confirmed gets no mark. The marks and errors of your own site come first, before any other website is asked. A badge can be cut off at the very top of the page or by a link that clips its content.
- **Console.** One error for each broken one: `[link-check] Broken link · 404: <url> "<text>" on <page>`, or `Broken image` for an image. One info message has the counts and the address of each link that is not confirmed, and of each sign-out link and link that may act that was skipped. The browser logs its own errors too, also for links that work.
- **`__ap.link_report`** holds the lists `checked` (with a verdict), `broken`, `unsure` (not confirmed), `notAsked` (sign-out links and links that may act), `external` and `overLimit`, and `skipped`, which is a count. While other websites are being asked, it holds the result of your own site, and the answer starts with `link_checker running, this site:`.
- **Not checked:** links in frames and shadow roots, links that appear after a click, and buttons that navigate by script. If the page's security policy (`connect-src`) blocks the requests, or the browser is offline, the links are not confirmed.
- **Options:** the `links` group in [Options](#options).

### Links to other websites

A browser lets a page read another website's answer only when that website allows it (CORS). Most don't. This is what the page can tell, the same in Chromium, Firefox and WebKit:

| What the link does | What the page sees | Verdict |
|---|---|---|
| 2xx, or a redirect to one, readable | the status | works |
| 404 or 410, readable | the status | broken |
| another error, readable | the status | not confirmed: `answered 403` |
| any answer, not readable | that the website was reached | not confirmed: `status hidden` |
| anything, when your page's service worker answers in its place (an offline page, for example) | the worker's answer | not confirmed: `answered by this page itself` |
| no answer before the time for all other websites is up | nothing yet | not confirmed: `out of time` |
| the website doesn't exist, refuses the connection or doesn't answer in time | no answer | not confirmed: `no answer` |
| a live website that hides itself from other sites (`Cross-Origin-Resource-Policy`), such as facebook.com or x.com | no answer, exactly like a dead one | not confirmed: `no answer` |
| `http://` link on an `https://` page | nothing: the browser blocks it, so it is not sent | not confirmed |
| your page's `connect-src` blocks it | that it was blocked | not confirmed: `blocked by this page` |

- No cookies and no referrer are sent. But every website that is asked can see which site asked: the first request carries your page's origin, such as `https://test.example.com`, in the `Origin` header.
- **All other websites together get 8 seconds** (`externalTime`), after your own site is done. With 50 links that never answer, the whole check took 8.0 to 8.1 seconds in each of the three browsers. A JavaScript step in Autonomous may take a little under 30 seconds: 28 passed and 30 failed.
- A working page can get a red box when its website answers HEAD with a readable 404. Leave it out with `skip`.
- At most 50 external addresses are checked (`externalMax`). The answer says how many were left out.
- To turn it off: `link_checker({external: false})`. The answer then says `(8 external links not checked)`. A link on your own site that redirects to another website still leads one HEAD request there.

**To get the real status of a few links in Autonomous,** use its own API step: click **Add API call**, choose **Head** (the default is Get) and paste the address. Or type the step: `send http head request to https://example.com/`. It passed on a page that answers 200, and the result shows the status. We have not tried it on an address that fails. It costs one step for each link, and you keep the addresses up to date yourself.

**In a coded test** (Playwright, for example) the test program can send the HEAD requests itself, outside the page. Then every status is readable. Run this once, before `link_checker()`:

```js
// a browser context of its own: it opens no page, and gets no sign-in or headers from the test's settings
const own = await page.context().browser().newContext({ storageState: undefined, extraHTTPHeaders: undefined, httpCredentials: undefined });
await page.exposeBinding('link_checker_head', async ({ frame }, url, timeout) => {
  if (frame !== page.mainFrame()) throw new Error('only for the page being tested'); // Playwright puts it in iframes too
  let timer;
  const late = new Promise((done) => { timer = setTimeout(done, timeout, 0); });
  const asked = own.request.head(url, { timeout }).then((r) => r.status(),
    (e) => /redirect/i.test(e.message) ? -1 : 0); // -1: it answers, but never stops redirecting
  try { return await Promise.race([asked, late]); } finally { clearTimeout(timer); }
});
```

`link_checker()` finds it by its name. It needs a browser that Playwright started, not a persistent context. A website that doesn't answer twice in a row is then broken, unless no other website answered at all: the test machine may be offline. Some websites refuse programs with a 403, and those stay not confirmed. Scripts on the tested page can call this function too, so use it only on pages you trust. Iframes are refused. Close `own` after the check.

**`link_checker_clear()`** takes those marks off. Answer: `cleared N link mark(s)`. `clear_highlights()` and `close_table()` leave them.

## Check a table

How-to: Check a table.

| Call | Answer |
|---|---|
| `table_cell_validate(row, column, expected, mode, matchType, options)` | `ok <mode> <expected>; row <n> col <name>`, or the step fails |
| `table_row_count(expected, compare, options)` | `rows=<n>`, or the step fails. With no `expected` it only counts. With `'shown'` it counts just the rows present: `rows=<n> shown of <total>` |
| `table_total_validate(column, expected, options)` | `ok <column> adds up to <sum>; <n> rows`, or the step fails |
| `table_rows_validate(rule, where, options)` | `ok <rule> in <n> rows`, or the step fails |
| `table_math_validate(sum, where, options)` | `ok <sum> in <n> rows`, or the step fails |
| `table_column_validate(column, rules, where, options)` | `ok <column> <rules> in <n> rows`, or the step fails |
| `table_sort_validate(column, order, where, options)` | `ok <column> <order> as numbers in <n> rows`, or the step fails |
| `table_cell_get(row, column, matchType, options)` | `cell=<text>; row <n> col <name>` |

- **Row:** `'Last Name=Doe'`, or an object such as `{'Last Name': 'Doe', 'First Name': 'Jason'}` when one column is not enough. If the step editor doesn't keep the object when you save, use the string form. You can also give a row number, counted from 0.
- **Column:** its heading, or its number counted from 0.
- **`mode`:** `contains` (the default), `excludes` or `equals`. `contains` looks at the whole cell, each line in it, and each run of text directly in the cell or a line. `excludes` passes exactly when `contains` would fail. `equals` compares the whole cell.
- **`matchType`:** `exact` (the default), `startswith`, `endswith`, `includes` or `regex`. None of them looks at capital letters.
- **`compare`:** `==` (the default), `!=`, `>`, `>=`, `<` or `<=`.
- **`options`:** the `table` group in [Options](#options), or a string with one of them, such as `'css=#orders'`, `'cols=Last Name,Due'` or `'lines=.Line'`. `lines` and `ignore` do nothing in `table_total_validate`, `table_rows_validate` and `table_math_validate`; the answer then ends with `; ignored: lines`. `table_column_validate` refuses an option it doesn't have. `gridTypeSearchOrder` is accepted and ignored: tables are searched in document order.

**Which table.** The visible plain HTML table or ARIA grid that has the named headings and the row. When several have both, the first is read if that row is equal in all of them (for a count: if they have the same number of rows). When only one has the row, the answer ends with `in table #<id>`, or `in table <n> of <total>`; a row given by number is refused unless it is equal in all of them. A table with these headings that can't be read counts too, so another one never answers for it. Otherwise, and always for a click, the step fails: choose with `css`. With no `thead` and no ARIA column headers, the leading rows made only of `th` give the headings, else the first row, and they are not counted as data. Headings in a table of their own are refused when there is no `tbody`, or when another table, wherever it stands, has as many columns and no headings of its own. A heading is matched as it is written, then without its sort arrow or icon. A heading that stands twice under several heading rows is refused: give the column's number.

**What is read.**

- **ARIA grids** (`role="grid"`, `treegrid` or `table`) with `role="row"` at any depth. A row split over pinned columns is one row when its parts carry the same `aria-rowindex` or `row-index` and their cells carry `aria-colindex`. These are refused, not counted: cells or text without `role="row"`, rows in a shadow root or a slot, rows side by side without row and column numbers, rows drawn twice, merged cells, and merged headings when the cells have no `aria-colindex`. Not every grid like this is noticed. One whose headings have a role still counts 0 when its rows have none and there is a single column, when each row is one text, or when the rows are in a closed shadow root. A text that starts with "No" or "Nothing" and a second word is taken for an empty message.
- **Merged cells** in a plain table (`rowspan`, `colspan`) count for every row and column they cover. A row that is one cell across the whole table is a note, not data: the count's answer ends with `the table says: <note>`. The count fails when there are only several such rows or one with a number in brackets, or when the note says that the table is loading, did not load, or has more rows to show. It knows only common English words, so read the note.
- **Footer rows** and AG Grid's pinned rows can be read by name, not by number. They are not counted.
- **Cells** are read as text. `table_cell_validate` refuses a cell with a drop-down list, and a cell without text that shows a box, a named picture or a web component. A cell with only a picture inside a link or button counts as empty for `equals ''`; `excludes` refuses it when the picture's name has the value. `table_cell_get` gives all the choices of a drop-down list, and nothing for an input box.

**Only part of the rows.** A count fails when `aria-rowcount` is above the rows present (or `-1`), when `aria-rowindex` skips numbers, or when the rows leave blank space in the area that scrolls them. Only `>=` and `>` can still pass, when the rows present already prove them, leaving out rows that are blank or still loading; the answer is then `rows=<n>; only <n> of <total> rows here`. An answer about one cell then ends with `only <n> of <total> rows here`. The words "1 to 10 of 57" beside a paged table are not read: its count is the rows on this page.

**Does every row follow a rule.** `table_rows_validate('Balance=$0.00', 'Status=Paid')`: in every row where Status is Paid, Balance must be $0.00. Without the second part the rule is for all rows.

- **Rule:** a heading (or column number), one of `=` `!=` `>` `>=` `<` `<=`, and a value. With `=` and `!=` the value can be a list, `'Status=Open|Pending'`. `any` as the heading means some cell of the row, with `=` only; it also finds text meant for screen readers. A number as the heading is a column number, from 0. When a heading is itself a number, or when a text holds one of `= < > |`, write the rule as a list: `['Status', '=', 'a=b', 'c|d']`.
- **Values** are compared as numbers or dates when the value in the rule is one, else as whole texts without regard to capitals. So 9 is less than 10, and `$0` equals `$0.00`. `INV-7`, `INV7` and `007` are codes, not numbers, so a currency in letters needs a space: `USD 100` is money, `USD100` is a code. `1.10` is the number 1.1, `(128)` is -128, and `30 days` isn't a number. A minus that is only a picture or a color isn't seen. Numbers are read as for the sum; an unclear decimal sign needs `{decimal: ','}`. In a rule, write `1000`, not `1,000`.
- **Dates:** `2026-12-27`, `27 Dec 2026` and `Dec 27, 2026`, with English month names. `03/04/2026` is read by another date in the column that is clear, else it needs `{date: 'DD/MM/YYYY'}` or `{date: 'MM/DD/YYYY'}`. A date with a time counts as the day written in the cell; the time and its zone are left out and nothing is converted. The zone can be `Z`, `UTC`, `GMT`, `+02:00`, or a short name from the US and Canada (`EST`, `EDT`, `ET` and so on, from `AST` to `HST`), Europe (`CET`, `CEST`, `EET`, `EEST`, `BST`, `MSK`), Asia (`IST`, `JST`, `KST`, `HKT`, `SGT`), Australia or New Zealand (`AEST`, `NZDT`). A rule takes only a day; one with a time is refused. Not read: `12/27/26`, `27th Dec 2026`, a date with a weekday, two dates in one cell, and other text after the date or time, also another zone name such as `WEST` or `Eastern Time`.
- **`{match: 'includes'}`**, `startswith` or `endswith` compares the rule as text. It isn't used for the second part. `!=` compares the whole text of the cell, so where an icon or hidden words can stand beside the value, add `{match: 'includes'}`.
- **Always fails:** no rows, no row where the second part is true, a blank (also with `!=`), a value that the rule can't read, a heading that is there twice, or only part of the rows, unless you add `{part: true}`; the answer then starts with `part ok`.
- **In the second part** a blank leaves the row out, and the answer counts it; with `!=` the row is checked. With `=` and `!=`, words without a digit (`Today`, `Free`) are just another value. Anything else that can't be read as the number or date fails the step.
- **Left out:** footer rows, rows that are one wide cell, and rows that are only a total, such as "Total", "Grand total", "Total (USD)" or "Total 2 items". The answer counts and names them. A row with more words, such as "Total Gym", is checked when its cell in the rule's column holds anything but a number (`Error 500`, a date or a code too), when another cell holds text without a digit, or when no cell is empty or merged; else it is left out too. With `any` there is no such column. A cell with a picture, a checkbox or a button isn't empty; a picture that is only a CSS background isn't seen.
- **Also checked:** group rows with empty cells and headings repeated between the rows, so they can fail. A cell that is just "Loading" means the table is still loading. So does a footer whose first cell says `Loading...`, `Loading more` or, with dots at the end, `Loading orders...`, for all five checks: this one, every row, the sum in each row, a clean column and a sorted one. A footer such as `Total, Loading...` is read as a total. A finished footer row called just `Loading`, for example a freight cost, is refused as still loading too, also with `{part: true}`; `Loading fee` is fine.

**Is each row's own sum right.** `table_math_validate('Qty * Price = Amount')` or `('Subtotal + Tax - Discount = Total')`. A wrong row fails with the sum that was done: `row 3 (Ink), col Amount: expected $12.00 (3 * $4.00), found $13.00; 1 of 12 rows wrong`.

- **The sum:** headings, `+ - * /` and one column after the `=`. `*` and `/` come before `+` and `-`, and there are no round brackets for grouping. A plain number is a number, written with a point: `'Price * 0.5 = Half'`, `'Price * 19% = Tax'`.
- **Square brackets** hold a column number, from 0, or a heading with a sign in it: `'[1] * [2] = [3]'`, `'[Sub-total] + Tax = Total'`. So `[2]` is a column and `2` is the number two. A heading that is a number needs its place: for the headings Line, 2025, 2026, Change write `'[2] - [1] = Change'`. `[1]` is always column number 1, never the heading "1". When a heading in the table could also be read as part of the sum (`Price/unit`, `2026`), the step fails and says which `[number]` to write. For 19% beside a column headed "19%", write `0.19`.
- **Rounding:** only the end result is rounded, to the most decimals shown in the result column. It is exact, and a half goes away from zero: 1.005 is 1.01, and -1.005 is -1.01. `{within: 0.01}` lets the rounded result be a cent off, and the answer counts the rows that needed it. For a percent, `within` is in percent points.
- **Percents:** 10% means 0.10, so `Price * Discount` works. `Price - Discount` with 10% is refused; write `Price - Price * Discount`. A cell that holds just `10` is ten, whatever the heading says; write `Price * Discount / 100`.
- **Second part:** as for `table_rows_validate`, `('Qty * Price = Amount', 'Status=Paid')` does the sum only in those rows. A column number has no brackets there: `'4=Paid'`.
- **Always fails:** no rows, a heading that is missing or there twice, a blank or a value that isn't a number in any column of the sum (`.07` without the zero too), a division by zero, two currencies, one merged cell that covers two columns of the sum, one merged result for two rows that each have a sum of their own (a merged price is fine), the result column on both sides, or only part of the rows without `{part: true}`. Plain numbers beside one currency are fine. Numbers are read as for the total below, and one clear column settles the decimal sign for the others.
- **Left out:** the same rows as for a rule, above, counted and named in the answer. A row such as "Total Gym" is also checked when every column of the sum has a value, so "Subtotal North" can be too; leave it out with the second part. The own sum of a Total row that is left out is not checked.
- **Can't tell:** decimals that the page doesn't show. If a price of $0.333 is shown as $0.33, three of them give $0.99 here and $1.00 on the page. Use `within` for that. It doesn't see a currency that stands in a column of its own, and a column hidden on the page is still read.

**Is a column clean.** `table_column_validate('Order ID', 'filled, unique')`. A wrong value fails with its row: `row 9 (ORD-1004), col Order ID: expected unique, found ORD-1004, also in row 4 (ORD-1004); 1 of 40 rows wrong`.

- **Rules,** with commas between them: `filled`, `unique`, at most one of `number`, `money`, `percent`, `email`, `date` or `date <form>`, and last a pattern, `'unique, /ORD-[0-9]+/'`. The form is a day, month and four-digit year, such as `date YYYY-MM-DD`, `date DD/MM/YYYY`, `date M/D/YYYY` or `date MMM D, YYYY`. The pattern must fit the whole text of the cell; an `i` after it ignores capitals. Write `[0-9]`, not `\d`, and repeat it instead of `{4}`: `/ORD-[0-9][0-9][0-9][0-9]/`. The step loses the backslash, and Autonomous reads `{4}` as a test variable.
- **Blank** is an empty cell, one with only spaces (also ones that don't break), `-`, `N/A`, or a dash after a currency sign. `filled` refuses it. The other rules leave it out, and the answer counts it, so two blanks are not duplicates. A column with only blanks fails. "None", "NA", "N.A." and "?" are text, and so is a link such as "Add phone" in an empty cell: `filled` accepts them.
- **A cell with only a picture, a checkbox or a button,** or with a box or a drop-down list, fails the step: it isn't blank, and it can't be read. A picture that is only a CSS background isn't seen, so that cell is blank.
- **`unique` alone** compares the whole text of the cell. Capitals, extra spaces and characters that can't be seen make no difference; `$50.00` and `$50` are two texts. **With a format word** it compares the values: `'unique, money'` finds `$50.00` and `$50`, and `'unique, date'` finds `2026-12-27` and `27 Dec 2026`. A time is compared as written, so `13:30` and `1:30 PM` differ, and so do `9:00` and `09:00`.
- **Formats:** numbers and dates are read as for a rule, above. `number` refuses a currency and `%`, `money` needs a currency sign or code, the same in the whole column. `date` refuses a day or a time that doesn't exist, such as 02/30 or 25:99, and `date <form>` also refuses any time. `email` looks only at the form.
- **Read two ways:** `03/04/2026` and `1.234` have the right form either way, so they pass. To compare them for `unique` the step needs a clear value in the column, `date <form>`, `{date: 'DD/MM/YYYY'}` or `{decimal: ','}`; else it fails. The first clear date or number settles it for the column.
- **Second part:** as for `table_rows_validate`, `('Ref', 'filled, unique', 'Status=Paid')` checks and compares only those rows. `Status=Paid` is the whole text, so a row with "Paid late" is left out too; only the numbers at the end show it (`in 2 rows where Status=Paid; 3 rows seen`).
- **Merged cells:** one cell over two rows is one value, and the answer counts it. A cell over two columns fails the step, also a "Total due" that covers the checked column; leave that row out with the second part, `'Item!=Total due'`.
- **Always fails:** no rows, no row where the second part is true, a heading that is missing or there twice, a rule or option it doesn't know, or only part of the rows without `{part: true}`. With it the answer starts with `part ok`, and `unique` then says nothing about the other rows.
- **Left out:** the same rows as for a rule, above, counted and named in the answer. One difference: a row with more words than a total, such as "A-3, Total Gym", is also checked when another text stands before those words in the same row (a merged cell from the row above doesn't count), or when a phone number, a date or a code stands beside them. Only a name that comes first, with nothing but empty cells or plain numbers and amounts beside it ("Total Gym, (empty), 1002"), looks just like "Total due" and is left out, also with `filled`: read the names. A row such as "Total due, 12/31/2026, $12.00" is checked; the second part leaves it out.
- **Can't tell:** whether a value is correct. A badge or a button in the cell is part of its text, so `A-1 New` and `A-1 Old` are not duplicates; add a pattern to refuse the badge.

**Is a column sorted.** `table_sort_validate('Due')` or `table_sort_validate('Order Date', 'descending')`. It fails with the first pair in the wrong order and how many are wrong: `row 1 (Bach), col Due: expected $100.00 or more, found $51.00 after row 0 (Doe); 2 of 3 pairs wrong`. A pair is a row and the one above it.

- **It compares the values,** never the arrow in the heading or `aria-sort`. The answer says how: `as numbers` (9 before 10, `-$5.00` before `$0`), `as dates` or `as text`. Equal neighbours are fine; a column with one value over and over answers `all equal`.
- **Text:** capitals and accents make no difference. A number inside text counts as a number, so "Item 9" comes before "Item 10". Order numbers such as `#1001` are text too, so `#999` comes before `#1000`. `{as: 'text'}` compares letter by letter instead, as many databases do: "Item 10" before "Item 9", and `$100` before `$51`. **Not for dates, amounts or durations:** `10 days, 9 days` then answers `ok ... ascending`.
- **Dates** are read as for a rule, above. A time counts too, with seconds and AM or PM. Dates with and without a time, or with two time zone names, are not compared. `03/04/2026` needs a clearer date in the column or `{date: 'DD/MM/YYYY'}`.
- **Refused, not guessed:** a mix of kinds (`expected a number like $5.00, found TBD`), and values that look like a number or a date but can't be read as one: `1.2M`, `10 days`, `007`, `3M`, `9:30`, `Rs 1,000`, `Dec 27`, `12/27/26`. The same goes for most full dates and times behind a weekday or another word, and some shorter dates: `Fri 25/12/2026`, `Due 2026-12-25`, `Today 1:00 PM`, `Fri 25 Dec`. The message ends with `{as: 'text'} compares letter by letter`: that is right for codes, and wrong for these.
- **Not refused, and can pass in the wrong order:** some dates behind a word are compared as text, by the word first and not by the day. These are most days without a year (`Fri 12/25`, `Exp 01/28`, `Fri 25 Dec.` with a point, `Fri 25 December`), and a full date joined to the word without a space (`Due02/01/2026`), also when the page shows a gap between them. `Fri 12/25, Mon 12/21` answers `ok ... ascending as text`. So if a column of dates is compared `as text`, don't rely on the answer.
- **Refused, although it is only text:** codes that read as a date or a time, such as `INV/12/05/3`, `PO 12-34-5678`, `Order 2026-12-01`, `SKU:10:22`, `Ratio 1:10` or `Team 5 AM`, and names that start like a month before a number, such as `Market 1` or `Marina 2`. `ORD-2026-12-0001` and `INV/2026/001` are compared. For codes of equal length `{as: 'text'}` is right.
- **Blanks** (as above) may stand together, all first or all last. One in between fails, and so do blanks at both ends.
- **Nothing to compare fails:** no rows, one row, or only one value beside blanks. So does a table that is still loading, also when only its footer says so.
- **Second part:** `('Due', 'ascending', 'Status=Paid')` compares only those rows with each other. In a grouped table the whole column is one list, so check one group at a time: `'Region=North'`. A cell merged over several rows is one value; one merged over several columns is refused.
- **Total rows, footer rows and a row that is one wide cell** are left out, and the answer names them.
- **It can't tell** your site's own order, such as Low, Medium, High, or January, February. Nor quarters: `Q1 2026, Q2 2025` passes, and `Q4 2025, Q1 2026` fails. Letters are ordered as in English, so Å stands with A. A minus sign inside text is not a minus. Sorted on this page says nothing about the other pages: `{part: true}` answers `part ok`.
- **With fixed data** a plain step that lists the values in order does the same: `"Due" column of the table contains "$50.00 $50.00 $51.00 $100.00"`. Use this check when the data changes.

**Does a column add up.** `table_total_validate('Amount')` compares the sum with the table's own total row, `('Due', '$251.00')` with a value, and `('Amount', {totalCss: '#order-total'})` with the one visible element that matches. A label before that total is left out (`Total: $5.00`).

- **Total rows** are body rows with the word "total" anywhere in the first cell that has text, or at the start or end of a later cell, and footer rows with something in the column. Exactly "Total loss" in a later cell is data. Without a value there must be exactly one, last in the body or in the footer. With a value, all of them are left out and the answer ends with `; without <rows>`. Rows that are one wide cell are left out as notes; when a note holds a number the answer ends with `; without the note <text>`. A merged amount counts once. Refused: a table without marked headings whose first row has a digit in this column, and a grid with amounts on different `aria-level`s.
- **Numbers** are added exactly, not as floating point. `$1,234.50`, `+$5.00`, `-$5.00`, `($5.00)` and `5.00-` are read. A unit is a currency sign, three capitals such as `USD`, both (`$5.00 USD`), `kr`, `zł` or `%`. Refused: other words, short forms such as `1.2M`, two units in one column, `%` beside plain numbers, a cell with two values, a box or a named picture. The decimal sign is worked out from the whole column and the total. If all of them can be read in two ways, a comma is for thousands when `$` or `£` stands before the amount: `$2,397` is 2397. One such amount is enough for the column, also when it is only the total, but not when another amount in it has a point, a space or an apostrophe. Everything else that can be read in two ways, such as `$1.234`, `2,397 $`, `€2,397`, `US$2,397` or `2,397`, fails until you add `{decimal: ','}` or `{decimal: '.'}`. That setting always wins.
- **Blanks** (empty, `-`, `$ -`, `N/A`) are left out and counted in the answer. A column with nothing but blanks fails, and so does a table without rows.
- **`within`** is how far the sum may be off, in the column's own unit. The answer then says `within 0.1 of 100%`.
- **Part of the rows** is refused. The signs are those of a count, above, and also, around the table, in its footer or in a row across the whole table: "1 to 10 of 57", "Page 1 of 6", "Showing 10 of 57", an active Load, Show or View more button, an active Next button in a `nav` or a pager, and page numbers from 2 up in a pager. A pager is an element whose class or `aria-label` contains "pagi" or "pager". When other tables are in the same box, only what stands between this table's heading and the next table counts. Under the next heading after the table, a "Show more" or "View more" button, and "Showing 3 of 12" when the table doesn't have 3 rows, are not about this table. Rows that are still loading are refused too: a cell that says only "Loading" or "Please wait" in a row without an amount, or a progress bar in the table. `{part: true}` allows it when you give the total, and the answer starts with `part ok`. It is refused for a total row.

**Which row.** A row that matches exactly always wins, so `Team` never picks `Team Leads`. `matchType` loosens the row name only when no row matches exactly, and then a name that fits several rows is refused unless the object form adds an `instance`, counted from 0. When several rows match exactly, the step fails and names the first two, with two exceptions: the only row with the same capitals is used (`Pen`, not `PEN`), and rows that are equal in every cell can be read, but not clicked. To choose, name another column (how-to). The object form can choose with `instance` too, for example `{'Last Name': 'Doe', instance: 1}` for the second. An `instance` counts only the exact matches when there are any.

**How a cell is split into lines.** By its structure, leaving out links and buttons. Some cells are read wrongly:

- **`excludes` with `exact` can pass while the value is there.** This happens when a line is built from several inline elements (`<div><span>cj, cj</span><span>Owner</span></div>`), when a short list sits next to a block of links with the same number of parts and the lines differ in shape, and when the value is itself a link. For an "is it gone" check, pass `includes` as the `matchType`, or check `contains` on the same cell before the removal.
- **A label or badge beside a list is read as a line too** (`Members:` beside `a`, `b`), so `contains 'Members:'` passes and a loose `table_cell_click` can land on the label.
- **A part with more pieces outweighs a list of one.** A one-line list and its links, kept together in one part, count as two lines. A neighbour with three inline pieces (`<p><b>x</b> <i>y</i> <u>z</u></p>`) is then read instead.
- **`contains` with `exact` also matches a leading run of text.** `contains 'Jane'` passes on `Jane <b>Doe</b>`.

If the lines come out wrong, name them yourself with the `lines` option.

### What the table messages mean

Every message starts with the name of the action, left out here.

**One cell, and the number of rows**

| The message says | It means | Do this |
|---|---|---|
| `row 2 (Doe), col Due: contains $51.00 failed; cell has: $100.00` | The cell says something else. | This is the check doing its job. If the page is right, change your step. |
| `row not found` | No row has that name in that column. | Write the whole name, as the page shows it. |
| `2 rows match Last Name=Doe exactly: ...` | Two different rows have that name. | Name the right one. |
| `table not found with columns ...` | No table has all the headings you named. The message lists the headings it did find. | Copy a heading from that list. |
| `rows=4, expected == 5` | The table has 4 rows, not 5. | The check is doing its job, or the rows had not loaded yet. |
| `found only 10 of 57 rows here` or `only part of the rows here` | The page holds only some of the rows, so the whole table can't be counted. With `'>='` or `'>'`: the rows that are there are not enough to prove it. | Show all the rows, or count the rows that are there. |
| `2 tables match ... equally well` | Several tables have these headings, and they don't give the same answer. | Name the right table. |
| `2 columns are headed ...` | One heading stands over several columns, or two groups of columns use the same heading. | Give the column's number instead, counted from 0. |
| `the table is still loading` | The rows are not there yet. | Put a plain step before it that waits for a row. |
| `the table did not load` | The table shows an error in place of its rows. | Find out why the page has no data. |
| `only wide rows here` | The table shows only lines that go across all columns, such as closed groups. | Open the groups first. |
| `the cell holds more than text` | The cell shows an input box, a picture or a part that can't be read as text. | Use a plain step. |
| `the cell holds a drop-down list` | The step can't tell the chosen entry from the others. | Use a plain step. |
| `cannot read this grid`, `cannot read this table` or `table does not support rowspan or colspan` | The page builds this grid in a way these actions can't read. | Use a plain step. |

**A total**

| The message says | Do this |
|---|---|
| `row 2 (Total), col Amount: expected $22.00 from 2 rows, found $23.00` | The rows add up to $22.00, and the page says $23.00. The check is doing its job. |
| `no total row found` or `2 total rows: ...` | Give the total in the step. It then leaves out the rows it takes for totals, and names them. In `row 2 (North: Total)`, North is the name of the row and Total is the word that makes it a total row. |
| `row 0 (Total Gym) is not the last row` | A row has the word "total" in it, but more rows follow. Give the total in the step. |
| `only 1 to 10 of 57 here`, `only one page of the rows here` or `only part of the rows here` | Show all the rows first. If the button or page number it names has nothing to do with this table, give the total and add `{part: true}`. |
| `the table is still loading` | Put a plain step before it that waits for the last row. |
| `the table has no headings, and its first row would be left out` | The page doesn't mark its headings, and the first row holds a number in this column. That can also be a heading such as `2026`. Use a plain step. |
| `row 0 (North) and row 1 (Pen) are on different levels` | A group and the rows in it both have an amount, so it would count twice. Use a plain step. |
| `1.234 is unclear` | It can be one thousand or one and a bit. Add `{decimal: ','}` or `{decimal: '.'}`: the sign before the decimals. There is one exception: a comma needs no setting when `$` or `£` stands before the amount. `$2,397` is read as two thousand three hundred ninety-seven, unless another amount in the column says otherwise. One such amount is enough, also when it is only the total. A sign after the amount, as in `2,397 $`, doesn't count, and neither does `US$`. |
| `... is not a number` or `is mixed with $` | That cell holds words, a short form such as `$1.2M`, or another currency. It can't be added up. The message ends with the part that is in the way, such as `because of 'M'`. |
| `the cell holds more than one value` | For example an old and a new price. It can't be added up. |
| `totalCss is not a valid selector` | There is a typing mistake in the selector. Ask the person who gave it to you. |

**Every row**

| The message says | Do this |
|---|---|
| `row 7 (INV-1007), col Balance: expected $0.00, found $15.00; 1 of 12 rows wrong` | The check is doing its job. It names the first wrong row. An empty cell is wrong too. |
| `no row where Status=Paid` | Nothing was checked. Look at how the page writes that value. |
| `03/04/2026 can be read two ways` | It can be 3 April or March 4. Add `{date: 'DD/MM/YYYY'}` or `{date: 'MM/DD/YYYY'}`. |
| `only 1 to 10 of 57 here; show them all` | Show all the rows, or add `{part: true}` to check just these. |
| `is not a clear rule` | Copy the form in the message. |

**The sum in each row**

| The message says | Do this |
|---|---|
| `row 3 (Ink), col Amount: expected $12.00 (3 * $4.00), found $13.00; 1 of 12 rows wrong` | The check is doing its job. It names the first wrong row and the sum it did. |
| `expected a number, found a blank cell` | The sum can't be done in that row. If that is fine, leave the row out with the second part. |
| `expected a number of its own` | One merged cell covers two columns of the sum, or one result stands for two rows. Use a plain step. |
| `Price/unit is a heading here; write [1] for it` | The heading looks like a sum or a number. Copy the form in the message. If you mean the number 19% and a column is headed "19%", write `0.19`. |
| `table not found with columns Change, 2026, 2025` | In square brackets a number is a column number, counted from 0. Write `[2]` for the third column. |
| `% is mixed with plain numbers` | $80 - 10% isn't clear. Write `Price - Price * Discount`. |
| `1.15 is mixed with %` or `20% is mixed with $` | One column holds both, often because of a tax row below the items. Leave that row out with the second part. |
| `is not a clear sum` | Copy the form in the message. For columns headed 2025 and 2026, write their column numbers in square brackets. |

**A clean column**

| The message says | Do this |
|---|---|
| `row 3 (Conway), col Due: expected unique, found $50.00, also in row 0 (Smith); 1 of 4 rows wrong` | The check is doing its job: Due has $50.00 twice on the practice page. For amounts that is often fine, so use `unique` for numbers that must differ, such as an order number. |
| `expected date, found 02/30/2026, which is not a real date as MM/DD/YYYY` | That day doesn't exist. If the page writes the day first, add `{date: 'DD/MM/YYYY'}`. |
| `can be read two ways` or `is unclear` | `unique` has to compare the values. Add what the message says. |
| `row 2 (Total due), col Qty: the cell is merged with another column` | The words "Total due" stretch over the column you check. Leave that row out with the second part: `table_column_validate('Qty', 'filled, number', 'Item!=Total due')`. |
| `the cell holds more than text` | The cell has only a picture or a button, or it has a box. Use a plain step. |
| `is not a rule here` or `unknown or wrong option` | Copy a word from the message or from the list above. A pattern comes last. |

**Sorted**

| The message says | Do this |
|---|---|
| `row 3 (Conway), col Due: expected $100.00 or more, found $50.00 after row 2 (Doe); 1 of 3 pairs wrong` | The first two rows in the wrong order. Check the table, and whether you meant `'descending'`. |
| `expected a number like $5.00, found TBD` | The column holds two kinds of values. Leave the row out with the third part. `{as: 'text'}` compares letter by letter, so not for dates, amounts or durations. |
| `expected a number, a date or a word, found 1.2M` | The value can't be compared for certain, or it is a full date or a time behind a word, such as `Fri 25/12/2026`. Use a plain step. `{as: 'text'}` compares letter by letter, which is right for codes, not for dates, amounts or durations. |
| `expected a blank cell, found $7.00` | An empty cell stands between the values. |
| `nothing to compare` | There is only one value, so any order would be right. |

### Limits of the table checks

- It only sees rows that are loaded. If a table has pages, it checks the page that is open, and `table_row_count()` counts the rows on that page. The step fails when it sees a sign that rows are missing, but a list that loads more as you scroll may give no sign.
- `table_total_validate()` has limits of its own: see [Limits of the sum](#limits-of-the-sum).
- It doesn't wait. If the table loads slowly, put a plain step before it, such as `Verify "Doe" is visible`.
- It can't see inside a frame that comes from another website.
- Blank rows that only fill space, and grey placeholder rows, can be counted as rows.
- The heading rows of groups count as rows too: 9 groups with 9 rows are 18.
- `table_cell_get()` gives an empty answer for an input box, and all the choices of a drop-down list.
- A grid built without marks for its rows can be counted as 0, for example when it has only one column.
- An error message in an empty table isn't always recognised, and the count is then 0. Read the words after `the table says`.
- An empty message in other words, such as `Your search returned no results. Please try again.`, can be refused. Messages that start with "No" or "Nothing" are safest.
- An empty grid with its page buttons inside counts as 0 only when the message starts that way and the back and next buttons are switched off.
- A drop-down made of ordinary elements, not a real list box, is read as all its choices, even when it's closed.
- An empty table can be refused when another table without headings has as many columns. Use a plain step.
- If a grid is built around a plain table and you choose the inner table with `css`, the step doesn't see that the grid says rows are missing. Choose the grid.
- A tall grid with few rows can be taken for one with rows missing. Use `table_row_count('shown')` there.
- One missing row can go unnoticed when the grid gives a total but doesn't number its rows.
- A loading sign beside the table, not in it, isn't seen. Nor is a footer that says `Fetching more...`, or that has an empty first cell before `Loading...`, because that can be a total without a name. Wait for a row first.
- A finished footer row called just `Loading`, for example a freight cost, is taken for a table that is still loading. The checks for a sum, every row, the sum in each row, a clean column and a sorted one then fail; use a plain step there. `Loading fee` is fine, and `table_row_count()` still counts the rows.
- A column that is hidden on the page is still read.
- If a simple table has two columns with the same heading, the first is used. Give the column's number for the other one.

### Limits of the sum

These are about `table_total_validate()`. Compare the number of rows in its answer with what you expect.

**It can pass when it should not:**

- **Rows are missing and the page says so in a way it doesn't know.** It knows "1 to 10 of 57", "Showing 10 of 57", "Page 1 of 6", page numbers in a pager, and an active Next or Load more button. It doesn't know `Page [box] of 6`, `Page 1/6`, `2 of 57 results`, `1 to 2 of 1 057`, `Load 10 more`, a Next button in a plain box, a row with only page numbers in an old ASP.NET table, or a list that loads as you scroll.
- **More forms it doesn't know:** `Showing 1 to 2 of 57` right beside the table with the numbers in bold, `Displaying 2 out of 57`, and the buttons `Show all 57`, `See more` and `Load older transactions`. Also a pager that is a table of its own below the data, or one inside a web component, or page numbers right in a box named `paginated-table`, `pageRow` or `pageRoot`.
- **"Show more" or "View more" under a heading in words**, such as "Need more?", is not taken to be about the table above it. Under a heading with a number in it, it is. "Showing 2 of 57" under another heading isn't either when the table has two or more total rows.
- **Rows are still loading** and only show grey blocks, or old rows under a spinner. `Loading data...`, `Loading more…` or `Fetching…` in a row without an amount counts as a blank row.
- **A group or subtotal row without the word "total"**, such as "Sum North" or a group row with its own amount, is added like any other row. So is a subtotal that is called exactly "Total loss", after the first cell.
- **Currencies.** Plain numbers beside a currency are accepted. It doesn't look at other columns, so amounts in USD and EUR are added up when the currency is in a column of its own.
- **`$2,397` that is not in thousands.** Some countries write a comma before the decimals, also with a `$` before the amount. If a page means 2 dollars and 397 thousandths, such as a price per litre, and no other amount in the column shows it, the amount is read as 2397. A right table with such amounts can also fail. Add `{decimal: ','}` for such a page.
- **Signs.** A minus sign that only the style of the page draws isn't seen. `Credit: $5.00` as the total is read as plus 5.
- **A column that is hidden** is added up too.

**It can fail on a right table:**

- Indian amounts such as `₹1,23,456.00` are not read.
- `$20.00` and `$22.00 USD` in one column count as two currencies.
- A row with the word "total" counts as a total row, also when it is a product such as "Total Gym". Only the exact words "Total loss" after the first cell are taken for data. Give the total in the step, and check which rows the answer leaves out.
- A Next button of a wizard looks like the one of a pager. Give the total and add `{part: true}`.
- These can look like more rows too: links for the page size (`10 25`) in a pager, a link or button that is only a number in a box named `pagerow` or `paginatedTable`, a Next button that only its style switches off, a wide row that says `page 1 of 3` or has a Next link, a "View more" under a heading with a number such as "Top 10 products", and, when there are two tables, a "View more" in a box whose title isn't marked as a heading. The way out is the same.
- A row that is one cell across the whole table, such as `Shipping: $5.00`, is not added. The answer then ends with `without the note Shipping: $5.00`.

## Click inside a table cell

**`table_cell_click(row, column, target, targetCss, matchType, options)`** is for a cell that lists several lines, each with its own small control, such as a list of members with a remove icon each. Row, column, `matchType` and `options` work as in [Check a table](#check-a-table).

```
table_cell_click('Group=Team', 'Members', 'beta', 'button')
```

- **`target`** is the text of the line. **`targetCss`** is a CSS selector for the control beside it. Exactly one control must match.
- Without `targetCss` it clicks the line. Without `target` it clicks the middle of the cell, and `targetCss` is not used.
- It can't click a link or button by its words, because links and buttons are not lines. Use a plain step, or [`click_element`](#find-and-click-one-of-many).
- **Answer:** `clicked=<tag> '<text>' …; row <n> col <name> line <target>`. The step fails when the row, the line or the control isn't found, or when more than one fits.

After a removal, check that the line is gone: `table_cell_validate('Group=Team', 'Members', 'beta', 'excludes', 'includes')`.

## See what a click will hit

How-to: See what a click will hit. It also says how long the block lasts.

```
run "load custom actions"
execute javascript block_next_click()
Click the "edit" link
```

**`block_next_click()`** stays on until it has caught one click, then ends by itself. The page doesn't get that click. What it lands on gets a green box, a flash and a label, such as `Blocked click: link "edit"`. Answer: `armed N window(s)`. The block is for looking at what a click would hit, so do not rely on it to protect a button that deletes or charges something real.

- **What uses it up:** only a click. A wait, a Verify, a picture, a JavaScript step or a click step that finds nothing doesn't.
- **When it ends:** when the step after the click starts. Until then, every click of the same step is caught. A click by `click_element()` ends it at once. If you load the file only once, see [above](#if-you-load-the-actions-only-once).
- **Take out checks that follow the blocked click,** also in the click step itself. Nothing happens on the page, so they fail and stop the test.
- **After a page load** on the same site, in the same tab, the block goes on when the library loads there, if that is within two minutes. A click before that is real. So is the next click if the new page empties its `sessionStorage` while it loads. If the tab goes straight on to another test of the same site, or comes back to the site within the two minutes, an unused block is on there too. The same goes for a tab that the page opens before the library is back.
- **To end an unused block:** call `what_was_clicked()`. `clear_highlights()` doesn't end it.
- **A late catch says so.** If the click comes later than the step after `block_next_click()`, the label is orange and ends with `(block was still on from an earlier step)`. The same text is in the browser console, in `{js-result}` of the next step, and in the answers of `what_was_clicked()` and `click_element()`.
- **The box and label** stay until the next real click, the next `block_next_click()` or `clear_highlights()`. The flash stops when the next step starts. If the control is hidden or removed, for example by closing a dialog with Escape, the box stays where it was for one step at most, and goes at once when the address changes. If you load the file only once and the address stays the same, it stays until the next click.
- **Where the box is drawn:** around the control, also on a zoomed page and in a scaled dialog. Where it can't be placed right, such as in a turned dialog or on a control with no size of its own, there is only the label.
- **Where the box can mislead:** if the control is scrolled out of sight inside a list with its own scrollbar, the box is drawn over what is there now. A control that is only see-through (`opacity: 0`) or moved off the page counts as still there. On a zoomed page, the short flash at click time is beside the control.
- **A rerun that can still get through:** the same click step run again after its click was already caught. To the library it looks like the next step. If you load the file only once, this happens when the rerun comes more than 350 ms after the click. In our runs (2026-12-22) Autonomous never did this. We have not seen what it does if the click step itself fails after its click was caught. A rerun after the step found nothing is still blocked.
- **Clicks the page makes by script, and clicks on the library's own table,** are blocked too, but don't use the block up.
- **What it can't block:** a click in a frame from another website, on another website or in another tab, a click on a new page before the library has loaded there, a click in a new frame in its first 50 ms before it has finished loading, and a form sent with Enter when it has no send button.
- The library doesn't scroll, but Autonomous scrolls to its target before it clicks, so the page can still move.

**`what_was_clicked()`** is optional. It names the button, link, field or tree item that was hit, and ends a block that caught nothing. It scrolls to the item, flashes it, and ends after the flash, so a picture right after it is steady.

- **Answer:** `clicked=<tag> '<text>' near '<neighbour>' in <frame> xpath …; path=<url path>`, or `clicked=none`.

**`what_was_clicked(n, 'name')`** also compares the click with match `n` of the last `find_element()`. The name is yours: it is the label for this wording in the report.

- **Answer:** `match #n name ok|miss|none, landed on it|inside it|on its parent <tag>|elsewhere, point inside|outside its box; clicked=…`. `ok` means the click hit that match or something inside it, `miss` means it hit a parent or something else, and `none` means the step found nothing.

## See what a hover lands on

```
run "load custom actions"
execute javascript watch_hover()
Hover over the "Projects" text
Visually check this screen
execute javascript what_was_hovered()
Verify that {js-result} starts with "hovered="
execute javascript clear_highlights()
```

These steps run on `https://www.w3.org/WAI/ARIA/apg/patterns/treeview/examples/treeview-1a/`.

**`watch_hover()`** marks what the pointer settles on (it stays there for 150 ms) with a blue outline and a flash. Something the pointer only passes over gets nothing. It blocks nothing: a hover menu opens as normal. The watch ends when the next step starts. Answer: `watching N window(s)`.

**`what_was_hovered()`** ends the watch and names the last thing. Answer: `hovered=<tag> '<text>' near … ; via event po=0 mo=0 pm=1 mm=1 targets=1`. The counts are the events that fired. Autonomous's `Hover over` sends move events only, no `pointerover` or `mouseover`, and may land on the whole row instead of its text.

## Find and click one of many

How-to: Click the right one of many.

**`find_element(text, css)`** numbers every visible match and opens [the results window](#the-results-window).

| Call | Matches |
|---|---|
| `find_element('Save')` | text, `aria-label`, `title`, `placeholder`, `alt` or `value` that contains Save, ignoring capitals |
| `find_element('=Save')` | one of those is exactly Save, with the same capitals |
| `find_element('css:td.status')` or `find_element('', 'td.status')` | the CSS selector |
| `find_element('Save', 'td')` | both |

Only the innermost match counts. **Answer:** `matches=N; #1 <tag> '<text>' <visible|off-screen|clipped|covered by <x>> in <top|top > frame #id> xpath <xpath> | #2 …`

**`click_element(text, n, x, y, css)`** finds the same way, then clicks match `n`.

- `n` is optional with one match. With more than one and no `n` it clicks nothing.
- `x` and `y` are pixels from the match's top-left corner. The default is its centre. `click_element('Order 1042', 1, 8, 12)` clicks the innermost thing at that point, such as a badge in the corner of a cell.
- With only a selector: `click_element('', 1, null, null, 'span.icon-close')`.
- The events go straight to the element (pointer and mouse down and up, then click), so a cover, or the results window, can't catch them. It removes the highlights and the window first. `block_next_click()` blocks it like any click.
- An app that ignores script clicks won't react. Use the xpath in a plain step: `click the element with xpath selector '<xpath>'`.
- **Answer:** `match #2 of 2; clicked=<tag> '<text>' …`, `match #1 of 1 at 8,12; clicked=…` or `clicked=none; 2 matches, pass a number 1-2 …`

**`highlight_element(…)`** takes the same arguments and clicks nothing. It outlines the one element, scrolls to it and flashes it, and ends after the flash. The outline stays until `clear_highlights()` or the next find. **Answer:** `match #1 of 1; highlighted=<tag> '<text>' near …` or `highlighted=none; 2 matches, pass a number 1-2 …`

### Right-click, double-click or hover

`right_click_element(…)`, `double_click_element(…)` and `hover_element(…)` take the same arguments as `click_element`. Right click sends button 2 and `contextmenu`. Double click sends two clicks and `dblclick`. Hover sends pointer and mouse over, enter and move. The answers start with `right-clicked=`, `double-clicked=` and `hovered=` after the match number.

### The results window

`find_element` lists each match with these columns:

| Column | What it is for |
|---|---|
| state, in | visible, off-screen, clipped or covered, and which frame it is in |
| say | words for a plain step, such as `the "Save" button to the right of the "Total" text` |
| row | words that name the table row |
| xpath | for `click the element with xpath selector '<xpath>'` |
| css | for `find_element('css:...')` |
| proven | the result of `what_was_clicked(n, 'name')` |

**The say and row words are suggestions.** Autonomous can still land on a parent, for example the whole cell, whose centre may miss the thing you want. [Try them](#compare-several-wordings-for-one-click) before you use them.

- "X below of A" picks the first X anywhere lower on the page than A, not the one right under it. Each say text is checked against that rule. If none is unique, it reads `none unique, use xpath or click_element(..., n)`. Long texts are cut at 40 characters on a whole word.
- **For an icon with no text** (an icon font, an SVG or a background image), the row says why it has no name, describes it, and suggests a short CSS selector. Words were measured to find nothing for such icons. Use the selector or the xpath. The same goes for a one-letter badge in a table cell.

**In the Autonomous builder** you can use the window by hand:

- Click a cell to copy it, select text, or use **Copy table** to copy it all as markdown.
- Drag it by its title bar, and resize it from its bottom-right corner.
- **Flash**, at the start of a row, scrolls to that match and blinks a box over it.
- **Clear highlights** removes the marks on the page and keeps the window. It leaves `{js-result}` alone.
- Close it with **Close table**, the **×**, a click on the dimmed page, or Escape. The marks go too. A small icon at the top right of the page then brings it back. The app doesn't see clicks on that icon, except in a window capture listener added before it appeared. A route change in a single-page app removes it, and `block_next_click()` and `watch_hover()` hide it until they end.

**In a test** close it with `close_table()`, not with Escape or a click: those leave the icon over the page's top-right corner. Actions that click or highlight one element close the window themselves and leave no icon. The icon carries `data-applitools-skip`, which leaves it out of the checkpoint picture. The window itself is in the picture, and there you can't copy from it.

## Open an item in a tree

How-to: Open an item in a tree.

**`open_tree_node('A -> B -> C', css)`** opens a path and clicks the last item's label.

- Each name is a child of the one before, so `X -> X` picks the nested X. Names match whole, ignoring capitals and spaces. `>` also splits.
- It opens an item only when it is collapsed, and undoes its last click if that collapsed the item. A second call leaves the tree as it is.
- It works on ARIA trees (`role=tree` and `treeitem`, with `aria-expanded` and `aria-level` or nesting), rc-tree and antd Tree (it scrolls a virtual list to reach rows that aren't loaded), and nested `details` and `summary`.
- It uses the first visible tree that has the first name at its top level. `css` keeps only trees that match it or sit inside it.
- Children that load late get 20 seconds for the whole path.
- **What it clicks to open an item:** the first element in it whose class contains `toggle`, `expand`, `switcher`, `caret`, `twist`, `chevron` or `arrow`. With none, it clicks the label. If the label only goes to a page, the item stays closed and the step fails with `tree node did not open after N taps: "X"`. The W3C navigation treeview example does this.
- **Answer:** `opened "<leaf>" (expanded k of n)`, or the step fails with `tree node not found: "X" under "Y" (has: a, b, ...)`.

## Wait until the right page shows

**`wait_for_text(text, css, seconds)`** waits until an element that matches `css`, in a page that has finished loading, starts with the text. Spaces and capitals are ignored. `css` is required. The default is 20 seconds. Given a path, it waits for the last name, so it can take the same path as `open_tree_node`.

**Answer:** `found <tag> <text>`, or the step fails with `wait_for_text: no <css> starting with <text> after <secs> s`.

## Clean up the page

| Call | Removes | Answer |
|---|---|---|
| `clear_highlights()` | outlines, numbers, boxes and the label of a caught click. The results window stays, and so does a block that hasn't caught a click yet. | `restored=N` |
| `close_table()` | the results window with its outlines and numbers, and the reopen icon | `closed N table(s)` |
| `link_checker_clear()` | the link checker's marks | `cleared N link mark(s)` |

Each one replaces `{js-result}`, so put the Verify for an action before the clean-up. `close_table()` closes the results window, not a table on your page.

## Compare several wordings for one click

```
run "load custom actions"
execute javascript find_element('=edit')
execute javascript block_next_click()
Optionally click "edit" in the "Doe" row
execute javascript what_was_clicked(3, 'row')
execute javascript block_next_click()
Optionally click the "edit" link
execute javascript what_was_clicked(3, 'plain')
execute javascript wording_report()
Visually check this screen
execute javascript close_table()
```

These steps run on `https://the-internet.herokuapp.com/tables`, where match 3 is the "edit" link in the Doe row. Use the first wording marked `ok`. If none is, use the xpath or `click_element`.

**`wording_report()`** lists every `what_was_clicked(n, 'name')` since the last find. Answer: `proven=1/2; #3 row ok; #3 plain miss (…)`.

**`results_table()`** returns the window's list as markdown. Where the page runs in your own browser, `copy(results_table())` in the DevTools console copies it.

## Options

The last argument of a call can be a plain object of options, such as `{highlightElements: false}`. Every key belongs to a group. The `all` keys work in every action. The other groups work only in the actions they name.

| Group | Actions | Key | Type | Default |
|---|---|---|---|---|
| `all` | every action | `highlightElements` | boolean | `true` |
| | | `flashElements` | boolean | `true` |
| | | `showDetails` | boolean | `true` |
| `table` | `table_cell_get`, `table_cell_click`, `table_cell_validate`, `table_row_count`, `table_total_validate`, `table_rows_validate`, `table_math_validate`, `table_column_validate`, `table_sort_validate` | `lines` | string | `''` (found by structure; not for the last five) |
| | | `ignore` | string | `'a,button'` (not for the last five) |
| | | `css` | string | `''` |
| | | `cols` | array or string | `null` |
| | | `gridTypeSearchOrder` | array or string | `['ROLETABLE', 'HTMLTABLE']` (accepted and ignored) |
| | only `table_total_validate` | `totalCss` | string | `''` |
| | `table_total_validate`, `table_math_validate` | `within` | number | `0` |
| | `table_total_validate`, `table_rows_validate`, `table_math_validate`, `table_column_validate`, `table_sort_validate` | `part` | boolean | `false` |
| | | `decimal` | string | `''` (worked out from the column) |
| | `table_rows_validate`, `table_math_validate` (in its second part), `table_column_validate`, `table_sort_validate` | `date` | string | `''` (worked out from the column) |
| | only `table_sort_validate` | `as` | string | `''` (worked out from the column), or `'text'` |
| | only `table_rows_validate` | `match` | string | `'exact'` |
| `find` | `find_element`, `click_element`, `right_click_element`, `double_click_element`, `hover_element`, `highlight_element` | `css` | string | `''` |
| `tree` | `open_tree_node` | `css` | string | `''` |
| `wait` | `wait_for_text` | `css` | string | `''` |
| | | `secs` | number | `20` |
| `links` | `link_checker` | `mark` | boolean | `true` (`false` only logs and reports, as `highlightElements: false` does) |
| | | `images` | boolean | `true` |
| | | `skip` | string, pattern or array of them | `''` (part of an address, or a pattern for it, never to request) |
| | | `skipSignOut` | boolean | `true` |
| | | `external` | boolean | `true` (`false` counts links to other websites and requests none) |
| | | `externalMax` | number | `50` (how many addresses of other websites to check) |
| | | `externalTime` | number | `8000` (ms for all other websites together) |
| | | `skipActions` | boolean | `true` (`false` also requests links on your own site that may act) |
| | | `timeout` | number | `5000` (ms per request) |
| | | `concurrency` | number | `6` (requests at a time) |

- **Which value wins.** The call, then an [overlay](#add-your-own-actions), then the default. `null` in a call gives the default back.
- **A wrong key does not fail the step.** A key that is unknown, belongs to another group or has the wrong type is ignored, and the answer or error ends with `; ignored: <key>`.
- **The first argument of a table action is always the row,** also when it is an object and the only argument.
- **A string in the options place** means CSS for `find`, `tree` and `wait`. For the table actions it is one key, such as `'css=#orders'`.
- **One call at a time.** The `all` keys live in one place for the whole library. Don't overlap asynchronous calls that need different options.

| Case | Step | Answer |
|---|---|---|
| A table key | `table_cell_validate('Team=Members', 'Name', 'Alex', 'contains', {lines: '.Line'})` | `ok contains Alex; row 0 col Name`, with lines read as `.Line` |
| An `all` key | `what_was_clicked(1, {flashElements: false})` | `clicked=...` with no flash |
| A typo | `table_cell_validate('Team=Members', 'Name', 'Alex', 'contains', {line: '.Line'})` | `ok contains Alex; row 0 col Name; ignored: line` |
| Another group's key | `click_element('Save', {lines: '.x'})` | `clicked=...; ignored: lines` |
| A group key where there is no group | `clear_highlights({css: '.toolbar'})` | `restored=N; ignored: css` |

## Add your own actions

Start with make your own check: it shows where your code goes and which signs it can't hold. This part is for people who build more than a few checks.

Your code is an **overlay**: one object with settings and actions for your site. It stands in the set-up step, in front of the library. The library picks it up when it loads. examples/overlay.txt has a whole layout as a list of steps.

```js
(window.__ap_ext=window.__ap_ext||{}).site={name:"site",needs:40,table:{lines:".Line"},actions:{site_open_page:function(path){return this.open_tree_node(path);}}};
```

- **One step holds both.** Autonomous keeps only one `before each step`: a second one replaces the first, and the library is gone. So add no other one later in the test.
- **Check that it was accepted.** An error in a `before each step` doesn't fail the test. This step does, and gives the reason: `execute javascript __ap.extensions('site')`.
- **Settings.** An overlay can set any key in the [option groups](#options). A value in a single call wins over the overlay's value, and that wins over the default. A `null` in a call gives the default back.

### A rule in JavaScript

When no check covers your rule, read the cells yourself. This one says that the last name must stand in another column. On the practice page `site_has_name('Email')` passes with `ok 4 rows, Email has the last name`, and `site_has_name('Web Site')` fails with `row 1 (Bach), col Web Site: no Bach in http://www.frank.com`:

```js
(window.__ap_ext=window.__ap_ext||{}).site={name:"site",needs:40,actions:{site_has_name:function(column){var t=this,n=parseInt(t.table_row_count().slice(5));var read=function(i,c){var s=t.table_cell_get(i,c);return s.slice(5,s.lastIndexOf("; row "));};if(!n)throw new Error("no rows");for(var i=0;i<n;i++){var name=read(i,"Last Name"),text=read(i,column);if(text.toLowerCase().indexOf(name.toLowerCase())<0)throw new Error("row "+i+" ("+name+"), col "+column+": no "+name+" in "+text);}return "ok "+n+" rows, "+column+" has the last name";}}};
```

- `table_row_count()` answers `rows=4`, and fails when only a part of the rows is here. `table_cell_get(0, "Due")` answers `cell=$50.00; row 0 col Due`. The library doesn't hand out its table reader itself, so the code cuts the value out of that answer. An answer has at most 400 characters, so this doesn't suit very long cells.
- A thrown error fails the step. Fail on an empty table too: a rule that looked at nothing must not pass.

### Write a good action

- **Say what you did.** Return a line that names the result, such as `opened 'project-4.docx'`, and Verify it in the next step. A check of your own should throw an error instead, so that it needs no Verify.
- **Take a string, never a trailing `{...}`.** A trailing object is always read as options and never reaches the action. `site_open_page({path: 'Apply'})` runs with no path.
- **Call built-ins as `this.<name>`.** `this.builtins.<name>` takes the same arguments and options and gives the same answer, but always runs the library's own action, also when an overlay [replaces](#actions-and-replaces) it. A replacement needs it to call the original. Up to version 40 it skipped the options and the overlay's settings, and `table_rows_validate` stopped there with `Cannot read properties of undefined`: write `needs:41` when you use it.
- **Keep the code safe for a step:** see [Rules for JavaScript in a step](#rules-for-javascript-in-a-step). Your code stands between single quotes on the last line of the step.

### The rules for `__ap.extend(overlay)`

```js
__ap.extend({ name: 'site', needs: 28, table: { lines: '.Line' }, all: { flashElements: false },
  actions: { site_open_page: function (path) { ... } }, replaces: [] })
```

- `name` is `[a-z][a-z0-9]*`. It may not be a group name or the first word of a built-in (`table`, `find`, `click`, `open`, `close`, `wait`, `link`, …).
- `needs` is the lowest library version (`__ap.v`) the overlay works with.
- Every other top-level key is a group; every key in it must belong to the group, with the right type. An unknown group, an unknown key or a wrong type throws (`extend site: unknown key table.line`).
- `extend` applies the overlay at once and returns `__ap.ret` unchanged. A direct call that is refused **throws** (`needs v32, library is v31`, or the `extend` error). It does not write `window.__ap_ext`; the line in front of the library does that.
- A fresh library load applies every overlay queued in `window.__ap_ext`. A queued overlay refused there cannot throw: the load line ends with `; overlay site refused: <why>` and `extensions('site')` throws the reason.
- **The same overlay again** replaces its own settings, actions and replacements; nothing piles up. A built-in it no longer replaces gets its original back.
- **Two overlays** may not set the same key, or replace the same built-in: `extend beta: conflicts with acme on table.lines`, `extend beta: conflicts with acme on replaces table_cell_get`.

**`__ap.extensions(name)`** returns `ext site needs 28: table.lines, all.flashElements; actions site_open_page; replaces table_cell_get`. Settings are listed in the order the overlay writes them; `: …`, `; actions …` and `; replaces …` appear only when the overlay has them. It throws when the overlay is not applied (`extension site: not loaded`, or why it was refused), and without a name. It is not a plain name.

### Actions and `replaces`

- **Names.** An action is named `<name>_<something>` (`site_open_page`), or is a built-in listed in `replaces`. Both checks run both ways: every name in `replaces` must be a built-in with a function in `actions`, and every action that is a built-in must be listed.
- **Never allowed:** the names before v9 (`probe`, `table`, …) and library properties (`v`, `ret`, `names`, `taken`, `extend`, `extensions`, `util`, `builtins`, `site`).
- **Registration.** `__ap.<action>` runs under the result wrapper: its options are split off, a returned promise is awaited, the line goes through `safe` (one line, at most 400 characters, `"` becomes `'`) and `__ap.ret` holds it. A prefixed action also gets a plain global, unless the page already uses that name (then `__ap.taken` lists it).
- **Inside an action** `this` is `__ap`. Built-ins and other actions called from it inherit its wrapper keys (`all`) unless the nested call passes its own; family keys are not inherited.
- **Replacing a built-in.** `__ap.<built-in>` and its plain global run the replacement, and so do its names before v9 (`__ap.probe` follows `find_element`). The library's own code keeps calling the originals: replacing `find_element` does not change `click_element`.
- **`__ap.builtins`** is an object (not a function) holding each built-in as the library made it, whatever an overlay replaces: `__ap.builtins.table_cell_get(...)`. It takes options and uses the overlay's settings, as `__ap.<built-in>` does. It does not put its answer in `__ap.ret`, so don't read `__ap.ret` after it: some actions, such as `link_checker` and `click_element`, leave a line of their own there. Inside an action this does no harm, because the action's own answer is written at the end.
- **The original from a replacement.** `this.builtins.table_cell_get(row, column)` in a replacement of `table_cell_get` runs the original, never the replacement again. The options of the step still count there, also when the replacement doesn't hand them on: `table_cell_get(0, 'Due', {css: '#orders'})` reads `#orders`. This holds for an original of the same [option group](#options). An option in the call itself wins.

### Helpers: `__ap.util`

The helper set for actions, and nothing else of the library's insides: `norm`, `safe`, `shown`, `roots()` (an array of `{root, where}`, one per document and open shadow root; `root` is a Document or a ShadowRoot), `lightUp(el, color)` (the outline only, no flash; honours `highlightElements`), `press(el, how)` (`how` is `'click'` by default, `'hover'`, `'right_click'` or `'double_click'`; it leaves no outline and does not change `__ap.last`), `sleep(ms)` and `treePath('A -> B')`.

**One async context.** The wrapper keys of a call live in one library-wide context. Do not overlap async calls that need different settings: with three overlapping calls, the context restored can be one from a call that already settled.

## Used by tools, not by people

These four exist for tools that repair a failed step. Don't write them by hand.

| Call | Does | Answer |
|---|---|---|
| `rescue_failed_step(text, kind, max)` | Widens the search for a failed step's text, step by step, and words each candidate. Keeps the first `max` (default 4) as a compact code for `readout_piece()` | `rescue=N rung=R pieces=P` |
| `readout_piece(k)` | Piece `k` of that code, 140 characters, with the piece count and a hash | `c<k>/<P> <hash>:<piece>:e` |
| `check_candidate(n, w)` | After `block_next_click()` and a click step: did it land on candidate `n`? Also ends the block or the watch | `proof #n.w ok\|miss\|none` |
| `best_wording()` | The first wording that was proven | `verdict=WIN #n.w` (under 150 characters) |
