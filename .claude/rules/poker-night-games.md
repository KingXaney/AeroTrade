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
  keeps back and the seats. The file is data, types and the readers that only read it (`boardsFor`,
  `offersBoards`, `holdsExtra`, `cardsFor`): pure, client-safe and importing types alone, so
  `config` reads it (`HOLE_CARDS`, `PLAYING_CARDS`, `cardsNeeded`) and it never reads `config`. A
  later game is one more row; a part kind, a step or a count the columns do not hold yet lands with
  that row, in its type. The design is `docs/specs/2026-12-22-poker-night-chicken-and-drawmaha.md`.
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
  own parser, so a comment or a sentence that mentions an id is no finding — and fails on an id of
  `config.VARIANTS` compared (`===`, `!==`, `==`, `!=`), written as a `case`, asked of `includes`,
  `indexOf` or `has`, in a list written out in front of one of them, or anywhere in the test of a
  ternary or an `if`; and on one game's row read in a comparison (`HOLE_CARDS['triple-t']`,
  `GAMES.plo`). An id as data stays legal: a value (`variant: 'holdem'`), a list, a key of an object
  keyed by ids, a type. It holds `games.ts` to no id test either and to type-only imports, and its
  own matcher to sample lines it must catch and must allow. A finding is mended by reading the
  table: the guard keeps no list of exceptions. It reads the syntax of those two folders and no
  more, so three things are past it and review's to hold: an id that reaches a test as data (a
  constant named for it, a list searched with a callback, a helper handed the id outside an `if` or
  a ternary), a count standing in for a game, and the feature's words outside the folders
  (`lib/learn/copy/poker-night.ts`, where `MODE_COPY.label` reads `offersBoards`).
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
  `checkConfig`), so no test deals a game outside it, and until then every input path answers
  'not-open', a table set to the game waits between hands and no form offers it
  (`lobby.GAME_CHOICES` is `VARIANTS` filtered by `ENABLED`). So far that is `chicken`, shown as
  "Chicken": PLO's cards, hand rule and limit, always three boards, one part. It has its row, and
  nothing deals it.
