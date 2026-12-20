---
paths:
  - "lib/landing/**"
  - "components/landing/**"
  - "app/(marketing)/**"
  - "app/api/landing/**"
  - "lib/prices/tiingo.ts"
  - "lib/learn/copy/landing.ts"
  - "lib/learn/copy/terrain.ts"
  - "lib/learn/copy/look.ts"
  - "lib/visitor/**"
  - "components/visitor/**"
  - "app/look/**"
  - "components/auth/AuthShell.tsx"
  - "proxy.ts"
  - "scripts/qa/qa-landing.mjs"
  - "scripts/qa/qa-look.mjs"
---

# landing

Contracts of this feature that a map cannot show: a part of `AGENTS.md`, kept in a file of its
own so it loads only beside the files its `paths:` name. A `### name` in the text is that
feature's file in this folder; Shared, owner and the numbered invariants are in `AGENTS.md`;
the map is `docs/MAP.md`.

- `/` has two faces. `proxy.ts` rewrites a request with no session cookie for exactly `/` to
  `app/(marketing)/welcome` (the address stays `/`) and redirects every other gated path to
  /sign-in; with a cookie it is Home. The landing page reads nothing — no session, no database.
- Its sentences, and the auth pages' right column (`components/auth/AuthShell`), are
  `lib/learn/copy/landing`: numbers only from the app's own constants, no return figure, user
  count or testimonial, and the no-advice list applies as everywhere. `LANDING_INSIDE` is the
  screens: pictures of the real app on the sample account (`public/assets/landing`, taken by
  `scripts/qa/look-shots.mjs`, never drawn), each a link to that page through `/look?to=`, with one
  line under them saying which parts a free account does not have. `components/landing/ThemeDemo` previews a
  palette — six of them in even rows, `data-theme-demo` carrying the palette's id — and saves
  nothing. The page's content starts at `--content-pt`, where the app's does
  (`app/(marketing)/welcome`, held by `lib/theme/__tests__/density.test.ts`), and its header's row
  keeps the page's own sides (`px-6`), so the logo lines up with the hero, not with the app's rail.
- The hero is the momentum terrain, `components/landing/MomentumTerrain`: a 3D surface of SPY's
  normalised momentum — the last 250 sessions along x, lookbacks 5 to 250 days along y, height
  z = ln(P_t/P_{t−n}) / (σ_t√n) on the total-return index — that fetches `app/api/landing/surface`
  after the page paints and loads the three.js scene (`components/landing/terrain-scene`) with a
  dynamic import; the page itself still reads nothing and is the same page without it. The maths
  is pure, `lib/landing/momentum-surface` (fewer sessions when the history is short, null — the
  hero's unavailable state — under 60 or on a cell beyond 20σ). `lib/landing/surface-store` draws
  from Tiingo first once `TIINGO_TOKEN` is set — `lib/prices/tiingo` reads SPY in one payload, the
  token in a header, the fetch cached by Next for an hour, today's row only after 5:30 pm ET, and
  its `adjClose` trusted because it is read inside ONE payload (invariant 11) — else from SPY's
  stored bars through `lib/prices/total-return`; either surface is memoised per ET day on its last
  bar's stamp (`lib/day-memo`), and the route caches five minutes (a 404, never). The footer names
  the source, Tiingo with its credit linked, the credit one unbroken line. Colours are the
  `--terrain-*` tokens in `app/globals.css`, read from the document at runtime and re-read when
  the page's theme switcher repaints it (never hex in a component); motion follows the OS setting
  and `html[data-motion]` (no auto-rotate, no intro, presets and the flatten toggle jump); on a
  coarse pointer the orbit controls are off and the canvas keeps `touch-action: pan-y`, so a phone
  scrolls past it; the wheel is the page's until the surface is grabbed, while + and −, a pinch, or
  Ctrl and the wheel zoom at any time; without WebGL the
  same grid is the 2D heatmap (`components/landing/terrain-heatmap`); the loop draws only while the
  hero is on screen and something moves. Its sentences are `lib/learn/copy/terrain`; its terms
  (`normalized-momentum`, `lookback`, `volatility`, homed on the front door in `lib/learn/where`)
  are the panel's one `WhatTheseMean`, passed in by the page with `ask={false}`, since the chat
  widget is not mounted there. The hero keeps its own size, and
  folds the legend, the slice and the definitions under "How to read this" (`[data-terrain-how]`),
  the source line and Tiingo's credit staying in sight; Home draws the same component as a
  strip that expands in place, from a server read (see home).
- "Take a look" (the owner's wording: no reader-facing line says "demo") opens the whole app with no
  account. `app/look` writes the sample account once (`lib/visitor/sample-store` over the pure
  `lib/visitor/sample`, from stored closes), sets the visitor's cookie and redirects to `?to=`, held
  to the registry's pages by `lib/visitor/door`; `app/look/leave` clears it, as signing in, up or out
  does. Both are plain `<a>` links, never `next/link`: a prefetch would start or end the visit.
- A visitor (`lib/visitor/visitor`, the id `system:visitor`) can write nothing, by construction:
  `lib/auth/session.getReader` and the `require*` functions hand it to pages and layouts and to the
  four read-only routes `lib/visitor/__tests__/reader-guard.test.ts` lists, and every action asks
  `getCurrentUserId`/`getCurrentUser`/`getOwnerUserId`, to which a visitor is signed out. Never call
  a reader from an action. What an action refuses says `SIGN_IN_NEEDED` or, for the owner's own,
  `OWNER_ONLY` (`lib/learn/copy/look`). Their palette is a cookie (`setAppearance`).
- What a visitor must not be SENT is `lib/visitor/redact` (pure), applied on the server: the operator
  views (System, Company, Data: `viewsFor`), a desk session's private words (`visitorLive`), the
  strategies job's stamp, and any stock the app does not follow (`visitorMayOpenStock`, before a
  provider is asked). A new owner page that prints a job's message, a provider's error or an address
  goes through it; a component that hides a thing has still sent it.
- Every page a visitor opens carries `components/visitor/VisitorBar`, but for the office, which has
  its own frame. Home gives them `components/visitor/VisitorTour` where an account has its next step;
  Settings drops Notifications and Account; the Navigator page drops the Second Opinion.
- No line of `LANDING_COPY` (`lib/learn/copy/landing`) names a page that is the owner's alone (### owner in
  `AGENTS.md`), and its glossary count is `lib/learn/where.glossaryKeysFor` for an account that
  is not the owner's — the glossary such an account sees; its test holds both.
