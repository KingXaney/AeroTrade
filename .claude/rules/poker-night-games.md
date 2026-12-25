---
paths:
  - "lib/poker-night/games.ts"
  - "lib/poker-night/variants.ts"
  - "lib/poker-night/__tests__/games.test.ts"
  - "lib/poker-night/__tests__/games-guard.test.ts"
  - "lib/poker-night/__tests__/own-games.ts"
  - "lib/poker-night/__tests__/variants.test.ts"
---

# poker night — the games: one rules table

Contracts of this feature that a map cannot show: a part of `AGENTS.md`, kept in a file of its
own so it loads only beside the files its `paths:` name. A `### name` in the text is that
feature's file in this folder; Shared, owner and the numbered invariants are in `AGENTS.md`;
the map is `docs/MAP.md`.
Part 4 of 4: the rest is `.claude/rules/poker-night.md`, `.claude/rules/poker-night-table.md` and
`.claude/rules/poker-night-extras.md`.

- One rules table: `lib/poker-night/games.GAMES`, a row a game, keyed by every id of
  `config.VARIANTS` (`Record<Variant, GameRules>`, so an id with no row does not compile). A row
  says the cards dealt and the cards held at the end, the hand rule ('any-five', or 'two-and-three':
  exactly two of the cards held with exactly three of one board), the limit, the boards the game
  runs as a range (PLO one to three, `chicken` three, the others one), the pot's parts in the order
  they are paid ('each-board': a part a board; 'any-board': one part, to the strongest hand on any
  board), the extra step (none, or Triple T's 'throw-away' before the betting), the cards a deal
  keeps back and the seats. No code reads a row's seats yet: the config's check takes the table's
  own limits (`TABLE_LIMITS.seats`) and the cards a deal needs, never the row, and `games.test`
  holds the seats a row names equal to the seat counts that check takes for its game, so a row that
  seats fewer fails there until the check reads it (the lobby's form offers the table's seat counts
  under every game, and a host changes the game on the seats the table has; a form that follows the
  game comes with the first game that seats fewer). The file is data, types and the
  readers that only read it (`boardsFor`, `offersBoards`, `holdsExtra`, `cardsFor`): pure,
  client-safe and importing types alone, so `config` reads it (`HOLE_CARDS`, `PLAYING_CARDS`,
  `cardsNeeded`) and it never reads `config`. The table is frozen whole — itself, every row, each
  row's boards, parts and seats — and the config's two card counts with it, so no reader can change
  a game for the others (`games.test` holds that too). A later game is one more row; a part kind, a
  step or a count the columns do not hold yet lands with that row, in its type. The design is
  `docs/specs/2026-12-22-poker-night-chicken-and-drawmaha.md`.
- The table is the one place a game's id is tested, and it does that by its keys alone. Everything
  else asks for the property it depends on, never the name: `variants.limitOf` the row's limit;
  `handValue`, `bestHand` and `playsBoardFor` its hand rule (`VALUE_BY` and `BEST_BY` are keyed by
  `HandRule`, so a rule the table gains does not compile until it is valued); `partsOf` its parts;
  `readShown` and
  `dock.handStrength` the cards held; the engine's deal the cards dealt, the boards and the step;
  `holdsExtra` a hand still to lose a card to the step (the engine, `views`, `dock`, `announce`);
  `offersBoards` a board count worth saying (`MODE_COPY.label`: a game that always runs the same
  count is its name alone); the Hands guide the limit's glossary entry. No helper hides an id behind
  a name (`isPlo(v)`), and no count stands in for a game where the table can say it: not a hand's
  cards (`hole.length === 3` for "still to throw"), not the boards ("several boards" for hands of
  four: `stage.stageLayout` lays every board count out round the `handSize` its caller names —
  `TableScreen`, the game's `config.PLAYING_CARDS` — and round two when none is named). A property
  the table lacks is a new column with its value for every game, never a test of the name.
- The guard, `lib/poker-night/__tests__/games-guard.test.ts`, parses every `.ts` and `.tsx` under
  `lib/poker-night` and `components/poker-night` but `games.ts` and the tests — with the compiler's
  own parser, so a comment or a sentence that mentions an id is no finding — and holds the rule from
  the other side: the ways to test an id have no end, so it lists the places one may be written at
  all. An id of `config.VARIANTS` is written as a string, as a template with nothing put into it, or
  as the name a row is read by — the `plo` of `GAMES.plo` is the `'plo'` of `GAMES['plo']`, and no
  verdict turns on which of the two was written — and may stand only as data: the value or the key
  of a property in an object written out (`variant: 'holdem'`, `{plo: …}`), a method's key and an
  accessor's with them, bare or in quotes; an element of one of the lists of ids there are, each
  told by its file and the name it is declared under at that file's top level (`config.VARIANTS`,
  `config.ENABLED`'s `variants`, the frozen `GAMES_V2` of `lib/poker-night/migrate`, and a later
  version's `GAMES_V` list beside it); inside a type; the value of a JSX attribute
  (`data-quick-start="holdem"`). Every other id is a finding, named by what is done with it where
  that can be told — compared (an equality or an ordering), written as a `case`, asked of
  `includes`, `indexOf`, `lastIndexOf`, `has` or `get`, in a list, a Set or a Map written out in
  front of one of those, in the test of an `if` or a ternary — and otherwise 'an id outside data': a
  constant named for a game, a list or a Set of one's own, what a helper is handed, a default, a
  fallback. One game's row of any table — the rules', a card count's, the words' — read by its id is
  a finding wherever it is read, dotted or in brackets: compared ('one game's row compared',
  `hole.length >= GAMES.plo.dealt`), a `case`, kept under a name (`const FOUR = HOLE_CARDS.plo`),
  handed on, or drawn (`{MODE_COPY.short.plo}`: the games are drawn by going through their list,
  each one's words read as `MODE_COPY.short[variant]`). Three more are findings: an object keyed by
  ids read where it is written, in place of a table with a name (indexed, asked with `in`, or its
  keys, values or entries taken; `Object.freeze` round it changes nothing); a regular expression,
  written out or a string handed to `RegExp`, whose source holds an id as a whole word; and the type
  `Partial<Record<Variant, …>>`, since a table keyed by games is total (a tally a game is a Map).
  The guard holds itself too: each of those lists is found where it looks and holds ids alone, the
  walk counts the ids there are by where each stands (one that found none could not pass; each floor
  is today's count, so a change that takes an id out of data lowers its floor with it), `games.ts`
  is held to the same rule and to type-only imports, and the matcher to sample lines of three kinds
  — what it catches, what it allows and what is past it. A finding is mended by reading the table,
  or a constant of the config (`DEFAULT_CONFIG.variant`, the game a stored table with none falls
  to): the guard keeps no list of exceptions. It reads spelling, and cannot tell a game's id from
  another word spelt the same: an emote called `chicken` is a finding wherever a game's id would be,
  and so is an id in a schema of one's own (`z.literal('holdem')`). The schema reads a constant of
  the config, and the other word is spelt another way. It reads where an id is written, in those two
  folders, and not what a name holds, so four things are past it and review's to hold: an id that
  reaches a test from where it stands as data, or without being written — through a name that holds
  it (`variant !== DEFAULT_CONFIG.variant`, `V.PLO` of an object, a named table's lookup with a
  fallback unless it is typed as above, a named list of rows searched with a callback as
  `GUIDE_GAMES.find` is, a list in the migration under a version's name that no version froze),
  handed on as data (an id to a component as an attribute; a table to a helper, into a spread, or
  taken apart where it is written), read back off the object it is written in (`[{id:
  'plo'}].some(…)`), by its place in a list (`VARIANTS[1]`), or one game's row taken apart under a
  name of its own (`const {plo} = GAMES`); a count standing in for a game (`hole.length === 3`,
  `GAMES[variant].dealt === 3`), or the name it is shown by (`MODE_COPY.short[variant] === 'PLO'`);
  a part of an id, or its spelling (`variant.startsWith('triple')`, its first letter, its length,
  its order against another string, `'pl' + 'o'`, a pattern of a part, other letters as in
  `/^PLO$/i`, a longer string that holds one — a key joined of a game and a count, several ids split
  or searched — a pattern not written where `RegExp` is called);
  and everything outside the two folders — the feature's words (`lib/learn/copy/poker-night.ts`,
  where `MODE_COPY.label` reads `offersBoards`), its routes and pages under `app/api/poker-night`
  and `app/(play)/play`, and its server action (`lib/actions/poker-night.actions.ts`).
- One rule for the board count, `games.boardsFor(variant, asked)`: a count outside the game's range
  becomes the nearest in it. `config.mergeConfig` (a patch that names a game and no count takes the
  count that game runs; a count the patch names is laid on as asked and checked, never rewritten; a
  name that is no game gets none and is left for the check to refuse), `config.refineConfig` (a
  count the rule would change is refused, under the message it always had, `plo-only`, which
  `HOST_COPY.issues` words), `variants.nextModeOf`, the engine's deal, `lobby.boardChoices` (the
  counts the rule keeps, as far as `ENABLED.boards`), `lobby.configFromForm` and
  `overlays.checkGameForm` all read it, so no two of them can say another count; both forms draw
  `BoardsChoice` under every game, and it draws nothing where there is no choice. A version below
  the live one keeps a literal rule of its own (`MOST_BOARDS_V2` in `lib/poker-night/migrate`): a
  frozen shape reads none of the live tables.
- A pot is paid in parts, and a part is read by its kind, never by its place in the pot as a board.
  That place is named `part` wherever it travels (`PaidPart.part`, `PotPayout.part`,
  `StreamChip.part`); a key named `board` is always a real board.
  `variants.partsOf(variant, boards)` expands the row's `parts` (`PARTS_BY`, keyed by `PartRule`, so
  a rule the table gains does not compile until it has parts): 'each-board' is `{kind: 'board',
  board}` a board, 'any-board' one `{kind: 'any-board'}`. `partValue` is a hand's value for a part —
  on its own board, or the highest it makes on any one — and `showdown.showdown` builds one map of
  values a part. The pay-out asks nothing of a part (`pots.paidParts`, `splitPot`, `splitBoards` and
  `seatShares` split a pot between as many parts as it has lists of winners), and `config.revealMs`
  adds a second for each board or part past the first, whichever is more. For Texas hold'em, PLO and
  Triple T the parts are the boards, so nothing they store or show moved; a `chicken` pot is one
  part, whole to the best hand of any board. `PotPart` is a union: a kind no board makes joins it
  with its game, and every reader that switches on the kind stops compiling until it answers.
- A pot won without a showdown is one part in every game (`showdown.closeBetting`), so a stored
  pot's parts are read by kind only when it holds as many as its game pays:
  `variants.paidAs(variant, boards, stored)` hands back the game's parts then, and otherwise each
  stored part as `{kind: 'whole'}` — the pot itself, no board's. It is decided there and nowhere
  else, and `variants.namedBoard` alone gives a part a board's name (a board's part of a pot paid on
  more than one board; none for a hand's only board, the whole pot or the best of any board). Every
  reader of a result asks those two and compares no counts: `reveal.resultLook`
  (`ResultLook.byBoard`; each winner listed under the board its part belongs to), `hand-log`, and
  `events.diffViews`, which writes each part's `PotPayout.onBoard` for `announce` and `choreography`
  to read as it stands — a split flies only to a board a part is told by. None of what an event or
  a look carries for this is optional: `PotPayout.onBoard`, `RevealedHand.parts` and
  `ResultLook.byBoard` are required (`events.test` and `reveal.test` hold their types), so a win, a
  reveal or a look that left one out does not compile, and no reader keeps a rule of its own for
  one that did. Nothing is read off the win event's own count (`parts`, the parts a pot has).
- `variants.readShown` reads a shown hand twice: `reads`, board by board — what the dock, the
  boards sheet and the log say of each board — and `parts`, one read a part of its game's pot: its
  value, the five cards that play and the board that made them (a board part's own; an any-board
  part's the board where the hand is strongest, the first on a tie). A result names a winner's hand
  from the part read. So far an any-board pot is told plainly, in a one-board game's words: a line a
  winner with the hand that won, its five lit on the board that made them and nowhere else, the
  boards sheet listing the winner under that board, the pot streaming straight from its pill.
  `lib/poker-night/__tests__/chicken-hands` holds the engine and every reader to it on hands a
  rollback would leave: PLO dealt by the engine and relabelled as stored, since nothing deals the game.
- The tests keep a table of their own, `lib/poker-night/__tests__/own-games` (`OWN_GAMES`, each
  game's row typed out by hand from the design; `OWN_BOARDS`, the count each runs when asked for
  one, two and three). `games.test` holds `GAMES` equal to it row for row, and a test that needs a
  game's number reads it there or types it, never from `GAMES`: what the tests check against stays
  independent of the code they check, so a row changed by mistake fails instead of agreeing with
  itself. The tests older than the table that read `config.HOLE_CARDS` or `PLAYING_CARDS`, which
  are now read off `GAMES`, stand on `games.test` holding both to literals.
- An id lands in the same commit as everything its type forces: its row here and in the tests'
  table, its names and its picker line (`MODE_COPY`), its one-tap label (`QuickStart`) and whatever
  else is keyed by `Variant` by then. A game joins `config.ENABLED` in the commit that first deals
  it under test, and not before: the engine and the clock read that list themselves (`dealable`,
  `checkConfig`), so no test deals a game outside it, and until then every input path refuses it —
  'not-open' on the variant, or, for a crafted config that names it on a board count outside its
  range, 'plo-only' on the boards, the stored schema's answer coming first — a table set to the
  game waits between hands and no form offers it (`lobby.GAME_CHOICES` is `VARIANTS` filtered by
  `ENABLED`, and `hands-guide.test` holds the guide's games to that list, so the commit that opens
  a game writes its section). So far that is `chicken`, shown as "Chicken": PLO's cards, hand rule
  and limit, always three boards, one part. It has its row, and nothing deals it. The felt says so
  with the host's own sentence, the one the drawer's Save gives for that game
  (`HOST_COPY.issues['not-open']`): `components/poker-night/TableScreen`'s centre note, keyed on
  `config.dealable` of the table's config while no hand is live and the table is not closed, closing
  or paused, in all three faces — after a hand this build completed, between two hands with the next
  deal already timed (the countdown is drawn only under no note, so none counts down to a deal that
  will not come) and before the first hand. After a hand the sentence is the line under the winner's
  banner, the last thing the banner's plan places, and on a phone a result leaves a pill that long
  no room between the side seats. So on such a table `stage.waitingBannerPlan` plans it: the
  result's own plan where that has the line; else the banner and the line clear of the table alone
  (the pots and the "+N" go within a second or two, the sentence stays as long as the table waits);
  else the banner where it was and the line in a place of its own, wrapped to four lines at most
  (`BannerPlan.wraps`, drawn in the compact banner's padding), clear of the table alone too: on the
  felt inside its rail where the felt has room for it, else beside the felt, as a banner may stand,
  its top tried a pixel at a time from the place under the banner, clear of that place first and
  then across it. That is the felt's best and not a promise: `stage.test` holds it a place at a
  table of five, seven or eight on a 375 × 667 phone whoever is seated, after a fold and after a
  showdown with every hand up, and, sampled where it has none, no such step with room by a search of
  the test's own; where a smaller screen meets a larger table some seatings still have none, the
  felt saying nothing after a hand there, as for every line with no room. Two one-off sweeps count
  them (a hand of four on three boards, tables of two to nine, every set of seats taken and every
  seated viewer, after a fold and after a showdown: one with one winner or two and their "+N", one
  with a winner a board, a "+N" each and every hand up), the worse of the two here: on an upright
  phone none at 390 px, none up to a table of eight at 375 px and just over a third at most at nine,
  and at 320 px none up to a table of four, under one in fifteen at five or six and up to four in
  five from seven; on a phone on its side none up to a table of seven but at 568 × 320, where from
  five it is over three in four (at seven every one), and from eight up to a seventh at 844 × 390
  and up to nearly all at 667 × 375 and 640 × 360. The host's pick of a game dealt here, in the
  drawer, plays on from the next deal; `qa-poker-night-modes` holds the note in a browser in all
  three faces, at 1440 px and on a 375 px phone, after a fold and after a showdown, and the pick.
