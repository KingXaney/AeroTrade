# Take a look — the whole app, without an account

Status: built on `feat/take-a-look`.

## Why

The owner asked for a front page that looks professional, and for every feature to be open to anyone
who looks at it. Until now a stranger saw one page and a sign-up form, and even a new account had
neither the strategies, the brains, the trading agent world nor the lab (`AGENTS.md`, owner).

## What

- The front page's first button is **Take a look**. It opens the app at once, with every section on
  the rail, on a sample account. `/look` is the same door as a link, to put in a CV or a message.
- A visitor opens everything and changes nothing stored. A bar above each page says so, with
  "Create a free account" and "Leave".
- An ordinary account is unchanged: the strategies, the brains, the agent world and the lab stay the
  owner's there (decided by the owner on 2026-12-20).

## How a visitor can write nothing

There is no visitor account, no password and no session. `/look` sets a cookie, `aero-look`, and
`lib/auth/session.getReader` answers with the fixed `VISITOR` (`lib/visitor/visitor`) when a request
has that cookie and no session.

Only the readers know about it:

| Caller | Function | A visitor is |
|---|---|---|
| A page or layout | `getReader`, `requireUser`, `requireUserId`, `requireOwner` | the visitor |
| A server action, a writing route | `getCurrentUserId`, `getCurrentUser`, `getSessionUser`, `getOwnerUserId` | signed out, so refused |

A new action is therefore closed to visitors without anyone remembering to close it.
`lib/visitor/__tests__/reader-guard.test.ts` holds the first row to pages, layouts and the few
routes listed there: the two CSV downloads, the agent world's poll, and the active-account switch
(which writes a cookie, nothing stored). Two action files ask whether a visitor is looking, and the
test names them: a palette is kept as a cookie in their own browser, and the order ticket and the
search answer for the stocks the app already follows.

The cookie proves nothing and needs to prove nothing: forging it opens what the button opens.

## What a visitor is not sent

Anyone on the internet is a visitor, so `lib/visitor/redact` leaves these out on the server, before
anything reaches a browser. Hiding a thing in a component would still have sent it.

- The views about the machinery: both brains' System, the desk's Company and Data. They print the
  jobs' own messages and the providers' refusals, and read the owner's Paperclip with the owner's key.
- The private services' words inside a desk session. Who decided one is `auto` or `owner` for every
  reader (`lib/agent-world/views`): the row keeps the owner's address, no page is sent it.
- Any stock the app does not already follow. A stock's page asks a data provider on an allowance
  every account shares, so a stranger's own symbol says it needs an account and asks nobody.

`qa-look` stores a session and job messages full of marked private text and reads the raw answers.

## What a visitor never reaches

The owner's own accounts, lab progress, enrolments and Second Opinion (all read by user id, and the
visitor's is `system:visitor`), the broker link (`isBrokerOwner` reads an email the visitor does not
have), Settings' Notifications and Account, and the assistant's model (`/api/chat` reads the
session, so no visitor spends its budget).

## The sample account

`lib/visitor/sample.buildSample` (pure) makes two paper accounts from the app's own stored daily
closes: a mixed portfolio with a dozen dated buys and sells, and one that holds the index alone. Each fill
is that day's real closing price, through the same `applyFill` as any order, and each day's value is
the real closes of what was held. Nothing about the market is made up; the choice of trades is, and
the bar calls it a sample account.

`lib/visitor/sample-store.ensureSample` writes it the first time somebody opens `/look`, under
`system:visitor`, and never again. From then on the nightly jobs value it and pay its interest and
dividends like any account. A symbol with no stored close, or with a split inside the window, is left
out, and an account already written is never built again on later closes; with no closes at all the visitor simply has an empty account.

Its topics are the default topics, whose articles and briefs are stored per keyword set and shared,
so a visitor adds no model call.

## Decided here

| Decision | Alternative |
|---|---|
| One shared, read-only visitor | An account per visitor: each could trade, and each would leave rows and cost jobs |
| The assistant opens but does not answer | A few free messages a day, from a budget real accounts share |
| The cookie lasts 12 hours | Longer, and the front page would be hard to see again |

## The front page

- The hero's chart keeps the surface, its presets and its source; the legend, the slice and the long
  explanation move under one "How to read this" fold, so the first screen is the claim, the buttons
  and the picture.
- The invented "Example screen" goes. Real screens of the app, from the sample account, take its place.
- What is inside, by section, including the parts an ordinary account does not have, each marked as
  open in the look-around.
- The palettes become a small row; the footer links the source code.

## Limits

Pages a visitor opens read the database without an account behind them, and some of them only the
owner could open before. `proxy.ts` brakes each client address (per server instance: a brake, not a
wall), the Navigator's year of bars is kept for the day, and `/look` on a deployment with no price
history looks again at most every five minutes.
