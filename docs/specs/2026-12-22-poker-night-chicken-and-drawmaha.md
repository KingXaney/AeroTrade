# Poker night: Chicken and Drawmaha

Status: design approved by the owner on 2026-12-23. Built in three pull requests, in order:
`feat/poker-groundwork` (nothing a player sees; in, December 2026), `feat/poker-chicken` and
`feat/poker-drawmaha` (both still to come).
This page is the design; each pull request updates the line above as it lands, and the contracts
that outlive the build move to `.claude/rules/` (the poker night files).

The table itself is `docs/specs/2026-10-06-poker-night.md`; this page adds two games to it and
the groundwork that makes a later game cheap.

## Why

The owner asked for more games at the shared table (`/play/CODE`, lobby `/poker-night`), starting
with a house game and Drawmaha, with more to follow. Today the table deals Texas hold'em, PLO on
one to three boards, and Triple T, and each of those was added by testing the game's name in
dozens of places. Two more games that way would double the places; a third would be worse.

## The two games

**Chicken** — the name shown in the app; its id is `chicken`. Four cards each, three boards,
PLO's rules: a hand is exactly two of your four with exactly three from **one** board, and bets
are capped at the pot. Each pot goes whole to the strongest hand made on **any** of the three
boards among the players who can win it. A tie splits the pot.

**Drawmaha** — high only, pot limit. Five cards each, one board. After the flop's betting each
player still in swaps none to five cards, once, in turn. At the showdown each pot is cut in two:
half to the strongest five-card hand held (the draw half), half to the strongest Omaha hand, two
of the five with three from the board (the Omaha half). One player can win both.

## Decisions

The owner settled the two games' rules and the name shown. The rest was decided for them and
approved with the plan; the alternatives are kept here so a later change knows what it undoes.

| Decision | Choice | The alternative |
|---|---|---|
| Order | Three pull requests: the groundwork, then Chicken, then Drawmaha | Two, the groundwork inside Chicken's. Rejected: the deploy that re-reads every open table should change nothing else |
| Chicken's boards | Always three; the host is not asked; the table's label is "Chicken", never "Chicken · 3 boards" | Let the host pick two or three |
| Chicken's seats | Up to nine (4 × 9 + 15 = 51 cards) | — |
| How the draw runs | In turn, as the written rule: the player after the button first, the button last, each on the turn clock. Cards can be marked while waiting | Everyone at once, as Triple T's throw-away. Faster, but it takes position out of the draw |
| Out of time at the draw | Stand pat (keep all five), counted as a timeout like any turn. A player who is away or leaving stands pat at once. Cards only marked are not a draw | Throw cards for them |
| All in before the draw | Players all in still draw, and hands stay face down until the last draw, then turn up for the rest of the run-out | Turn hands up at once — it would show later drawers what earlier ones hold |
| Drawmaha's seats | At most eight (the arithmetic is below). The start form offers two to eight; a nine-seat table cannot switch to it (a table's seat count is fixed) and the picker says why | Nine seats, the draw capped at what is left |
| Replacement cards | Cards no seat holds and nobody threw; when those run out, cards other players threw, reshuffled. Never the drawer's own thrown cards, never a folded hand's | Refuse a draw the deck cannot serve |
| The odd chip | To the draw half (the BARGE and APT rule) | To the Omaha half |
| What others see of a draw | How many a player drew, by their cards until the hand ends. Never which cards: thrown cards are their thrower's alone, in their log and history | Hide the count |
| Keys at the draw | 1–5 mark a card, Escape clears, Enter draws only when a card is marked. "Stand pat" is always a press on its own button. With Peek on, press and hold looks, a tap marks | Enter stands pat with nothing marked — one stray key would end a draw that cannot be taken back |
| Drawmaha's extras | One board, no "one open" rule, no low variants, no bomb pots | — |
| Awards and the ledger | Unchanged: a hand that paid a player anything counts as won | Count half-wins apart |
| Stored format | A new state version with each change to what is stored: 3 with the groundwork, 4 with Drawmaha. An older deploy then answers "reload" and harms nothing | One version for both games (Drawmaha's stored shape fixed before it is built or measured), or none (an older deploy would close any table that had dealt a new game) |
| Pages left open | The client protocol moves with each deploy that makes a game reachable: 3 with Chicken, 4 with Drawmaha, so an open table reloads once. The groundwork moves neither and reloads nobody, with one exception at the switch: a request an instance of the old build answers after the new build's first write to that table finds a newer state and answers "reload", and that page waits for its Reload button | A build that reads version 3 and still writes 2, deployed first, would close that window. Not done: the window is the requests in flight as the deploy switches (longer only where the host keeps an open page on the build that served it), and what it costs is one press of Reload |

## The card arithmetic

- Chicken at nine seats: 4 × 9 hole cards + 3 × 5 board cards = 51 of 52.
- Drawmaha with n players dealt in: 5n hole cards and the board's five leave 47 − 5n cards that
  no seat holds and the board will never use. A draw swaps cards one for one, so that number
  never changes during a hand. A drawer may not be dealt their own thrown cards, so what a drawer
  of five can be served from is exactly those 47 − 5n: seven at eight players, two at nine. Hence
  eight seats, and `cardsNeeded` counts five cards kept back (5 × 8 + 5 + 5 = 50).
- A folded player's cards still count as held: they are never dealt to a drawer.
- A card a player threw can reach one other hand (its new holder drew it in their one draw, so
  cannot throw it on) and never returns to its thrower.

## The design

### 1. One rules table

`lib/poker-night/games.ts` (data only): `GAMES: Record<Variant, GameRules>`, so a new id does not
compile until it has an entry.

| | cards dealt | cards held at the end | hand rule | limit | boards | the pot's parts | extra step | cards kept back | seats |
|---|---|---|---|---|---|---|---|---|---|
| `holdem` | 2 | 2 | any five of seven | no limit | 1 | board 1 | — | 0 | 2–9 |
| `plo` | 4 | 4 | two + three | pot | 1–3 | one a board | — | 0 | 2–9 |
| `triple-t` | 3 | 2 | any five of seven | no limit | 1 | board 1 | throw one before the betting | 0 | 2–9 |
| `chicken` | 4 | 4 | two + three | pot | 3 | one: the best of any board | — | 0 | 2–9 |
| `drawmaha` | 5 | 5 | two + three | pot | 1 | two: the five held, then the board | a draw after the flop | 5 | 2–8 |

Every test of a game's name becomes a read of this table: the cards dealt and played, the cards
a deal needs, the config's refinement, the limit, the hand's value and its best five, the read of
a shown hand, the next game's name, the deal, the throw-away, the dock's hand name, the guide's
games and the mode's label (which says a board count only for a game that offers a choice).

One rule for the board count, read by the config's merge, both forms and the board picker alike:
a count outside the game's range becomes the nearest in it. (Both forms sent `boards: 1` for
every game but PLO, which would have refused Chicken from the start form and the host drawer
while the one-tap button worked.)

A source guard reads `lib/poker-night` and `components/poker-night`, `games.ts` and the tests
aside, and holds them from the other side: the ways to test an id have no end, so it lists the
places one may be written at all — a property's value or key, the config's and the reader's own
lists of ids, a type, a JSX attribute — and anything else fails, a comparison (`=== 'plo'`) and
one game's row read by its id (`GAMES.plo`) alike. What it cannot see is said in its header: an
id reached through a name that holds it, a count standing in for a game, the feature's files
outside the two folders. The tests keep their own literal table of each game, so what they check
against stays independent of the code they check.

### 2. A pot pays its parts, and a part is not always a board

A settled pot's `winners[k]` meant "board k". It now means "part k of the hand's game":
`variants.partsOf(variant, boards)` gives `{kind: 'board', board} | {kind: 'any-board'} |
{kind: 'hole'}`, and `variants.partValue` scores a hand for a part: Omaha's best on one board;
the highest over the boards; the five held, refusing any other count. For hold'em, PLO and
Triple T the parts are the boards, so no stored pot changes meaning.

- The showdown builds one value map a part in place of one a board; the pay-out itself
  (`pots.paidParts`, `splitPot`, `seatShares`) is untouched. The first part takes the odd chip,
  so Drawmaha lists the draw half first.
- A pot won without a showdown is one part in every game. A part's kind is read only when the
  stored pot has as many parts as its game: one stored part where the game has two is the whole
  pot and is named no half, and an any-board part names a board only for a hand that was shown.
- A shown hand is read once a part, with the board that made it for an any-board part.
- Everything that reads a result reads the part's kind, never its index as a board: the reveal
  and its banner, the hand log, the announcer, the events, the choreography, the board, the
  boards sheet (a pot's winner is listed under the board that made the hand, not always board 1),
  the dock's board pills, and the results pause (a second for each board or part past the first,
  whichever is more).
- `PaidPart.board` and the win event's `PotPayout.board` are renamed `part`, and the event's
  count of a pot's parts, `boards`, is renamed `parts`.

### 3. Versions

- **State version 3 (the groundwork)** adds the `chicken` id and the reading of a pot's parts.
  Version 2's schema is frozen with its own literal lists (its three ids, its bounds, its config
  check), held by a test that it refuses a new id and a five-card hand. The step from 2 to 3
  changes only the number; version 1 stays, chained through it.
- **Version 2 fixtures** are written from the engine as it was before any change, the way
  version 1's were, plus hand-built states for what a seeded night cannot reach (PLO on two and
  three boards live and paid, nine seats on three boards, Triple T before, inside and after its
  throw-away, asks waiting and answered, the private flags, a request with its time, and summary
  rows with three boards, a card thrown away and a hand shown to one player). Each is stepped,
  compared with its file at version 3, held to its invariants and played on. This matters because
  a build closes for good any table whose stored state its schema refuses.
- **State version 4 (Drawmaha)** has its own step and a version 3 corpus written at Chicken's
  last commit. It adds the `drawmaha` id, hands held and shown of two to five, the phase `'draw'`,
  the log kind `'draw'` (appended; its amount is the count drawn, never chips) and a wider thrown
  entry: `Hand.discards` holds, for each seat that has thrown, the seat followed by none to five
  cards. Triple T's pair is the one-card case, so every stored pair still reads; a seat alone
  stood pat; no entry means not yet drawn. No optional stored field is added: the database driver
  writes an `undefined` as `null`, an optional schema field refuses `null`, and a refused state
  closes the table. The shape is fixed only after Drawmaha's heaviest table is built by hand and
  its bytes printed.
- **Hand summaries carry no version**, so their schema is widened in place with Drawmaha: hands
  held and shown to five, and the cards thrown, always an array. Triple T's field stays.
- **The client protocol and the view's version** move to 3 with Chicken and 4 with Drawmaha.
- A game's id or a log kind lands in the same commit as everything its type forces, and a game
  joins `config.ENABLED` in the commit that first deals it under test: nothing can deal a game
  outside that list, and no test can widen it.

### 4. Chicken

Deals as PLO on three boards does and bets as PLO does. The one new rule is the single any-board
part. The table reuses PLO's three-board layout; the dock's three pills mark the strongest. The
result is one line a pot, the hand named with its board ("Ana wins 1,200 · flush on board 2");
the cards that play light on that board alone; the boards sheet lists the winner under it.

### 5. Drawmaha

The hand: deal five each → betting → flop → betting → **the draw** → turn → betting → river →
betting → showdown in two halves.

**The draw** (`lib/poker-night/draw.ts`, pure, wired in by the engine):

- The hand's phase is `'draw'`, its actor the seat drawing, the table's turn moved on for each
  drawer, the deadline the turn's seconds. The order is the hand's stored seat order (clockwise
  from the seat after the button, the button last), folded seats skipped, players all in included.
- It opens one way from all three places that would deal the turn: the street's bets are swept
  into the pot, every early choice cleared and the current bet zeroed, then the first drawer goes
  on the clock. The three places are the end of the flop's betting, betting that ends early (on
  the flop, the draw starts with hands down; before the flop, the board runs out to the flop with
  hands down), and a run-out that has just dealt the flop.
- The move is `{type: 'draw', turn, cards}`: none to five cards, each one held, none twice.
  Refused `not-seated`, `stale` (another turn, or past the deadline's grace), `not-now` (not the
  drawer), `illegal` (a card not held or named twice). A draw the player sends clears their
  timeouts and their away flag, as any move does.
- New cards take the thrown cards' places. The log line is `'draw'` with the count, never a card.
- Where new cards come from: the server attaches a fresh shuffle to the draw as it builds the
  engine's action (a step takes the deck source; a request body is a strict object, so no player
  can send a deck), and the engine refuses a draw without a whole deck. From the shuffle, in
  order: cards no seat holds, outside the board's five and never thrown; if too few, cards other
  seats threw that no seat holds now. One step throws and deals, so there is no half-drawn state.
- The rules the tests hold: no card is in two hands, or in a hand and the board's five; a thrown
  entry is never removed or rewritten while the hand lasts; a thrown card is in at most one other
  hand and never back with its thrower; another seat's thrown card is that seat's secret except
  inside a hand the viewer may see.
- Out of time: stand pat, a timeout counted. Away or leaving: stand pat at once, flagged
  automatic. Nobody can fold or be left alone in a draw, since no bet is owed.
- After the last draw: with two or more able to bet, the turn is dealt and the betting opens from
  the button's left as on any street; otherwise every hand turns up and the board runs out.

**What leaves the server.** How many each seat drew (public, once drawn); the phase; the
viewer's own thrown cards in place of Triple T's one (the same in their history); nothing else.
A second tab of the same player learns its cards changed from the public count, and a polling
table counts the seats to the drawer so it checks often enough.

**A drawer's turn is a turn everywhere a betting turn is**: the chime, the buzz, "Your turn",
the ten-second warning, drawers closing. One helper names the seat on the clock in either phase,
and every reader of "whose turn" asks it.

**At the table.**

- `components/poker-night/DrawPicker`: five toggle buttons in a labelled group, each 44 px or
  more, the marked cards lifted; the confirm reads "Draw 2"; "Stand pat" is its own button. For
  the whole draw phase the five are spread with the seconds alone beside them, so nothing moves
  under the thumb when the turn comes; "Waiting for Ana · 3 of 6 drew" and the confirm sit in the
  controls row. Two rows (3 + 2) in the dock's column on a phone on its side.
- Five cards in the dock at the four's width on a tighter fan; five backs at a seat keep the
  pair's footprint; a turned-up five takes exactly the width of PLO's four (a step of 0.42 of a
  card in place of 0.56), so every floor the stage's tests pin still holds. The ten's index is
  drawn smaller in a hand of five so no rank is cut.
- Plates: the turn ring on the drawer; "Drew 2" or "Stood pat" by the seat's cards and in the
  plate's spoken name until the hand completes. The felt says nothing.
- The dock names two hands: "Draw: two pair" from the deal, "Omaha: flush" from the flop.
- The reveal: the halves light one after the other and stay told apart at rest, not by timing or
  colour alone (a ring on the five held; the lift on the two that play with the board). The
  banner says a line a half where two rows fit, else one line naming both ("Draw: Ana · Omaha:
  Ben", "Ana wins both halves") — never one half alone.
- Screen reader and log: a draw turn is said at once and the focus moves to the first card; every
  draw's count; the viewer's own thrown cards to them alone; the cards they hold after their
  draw, said when their own view brings them, never from the public message.

### 6. Words, lobby and guide

- Every sentence is in `lib/learn/copy/poker-night.ts` under its test. The pick lines fit one
  line on a 320 px phone: "Three boards, one winner a pot. Pot limit." and "Five cards, one draw,
  two halves. Pot limit."
- Five sentences that listed the games or named PLO for a rule the new games share (the games
  card's body, the lobby's subtitle, two shortcut sentences, the shortcuts-off line, the side
  pot's glossary text) are reworded to list no games and to speak by the limit; a copy test holds
  any sentence outside the games' own entries that names a game to an allow-list.
- Glossary: `chicken` (term "Chicken poker") and `drawmaha` (aliases "dramaha", "sviten
  special", "stand pat"; never a bare "draw"), both in the poker night group and its home list.
- A name guard: a test reads the source, the docs and the rule files for the word "chicken" and
  fails on a ruled-out word before it, known to the test only as a hash. The same function is run
  over a branch's commit messages and a pull request's text before each push.
- The lobby offers five games; the seat choices follow the game (two to eight for Drawmaha); the
  one-tap buttons are a 2 × 2 grid under the Texas hold'em button; the choice group gains a
  per-option disabled state with its reason, for the host drawer at a nine-seat table
  ("Drawmaha seats up to eight.").
- The Hands guide gains both games, each with an example held to the evaluator (Chicken: one hand
  over three boards, the best lifted; Drawmaha: five cards whose draw hand and Omaha hand
  differ); the pot-limit definition is printed once.

## The three pull requests

`npm run check` is green at every commit; the browser suites at each pull request's end.

**1 — the groundwork** (nothing a player sees; no page reloads): version 2 fixtures and their
writer; state version 3 with the frozen version 2 schema and the `chicken` id, left out of
`ENABLED`; the rules table, the board-count rule and the source guard; parts by kind through the
pay-out and every reader of a result; the rename of `board` to `part`; and a new invariant, **a
live hand always has something due, and the engine takes it** (a phase the clock does not name
fails at the step that enters it; so does a step the clock names and the engine refuses). An
independent review of the branch from five angles found no fault in what it does and asked for
what was then added: each stored shape pinned whole, version 1's step held by expectation and a
version 2 table taken through the store's own plan; tests on the result's readers where a
one-line change had passed; the source guard turned round, so a game's id is written only as
data; and the one thing here a player can meet, and only after a rollback: a table left on a
game the build does not deal says so on the felt (Risks, 2).

**2 — Chicken**: the game joins `ENABLED` with its engine tests (by-hand cases, the simulation,
the budget, the leak scan); the board named in the banner, the sheet and the log, and the dock's
mark; lobby, words, glossary, guide, the label rule, the reworded sentences and the name guard;
protocol 3; a browser section; docs; a version 3 corpus.

**3 — Drawmaha**: the heaviest table's bytes measured — with the ledger at the thirty rows a
room can hold, where `budget.test` builds fifteen today (thirty full rows put a state near
20,000 bytes against the 16,000 the test holds; nothing enforces a size at run time) — then
state version 4 and the summary's wider schema; five cards and the game joining `ENABLED`; the
draw; the two halves; the on-the-clock helper and the draw picker; lobby, words, glossary, guide
and protocol 4; a browser suite of its own; a phones pass (320, 375 and 390 px upright;
568 × 320 and 667 × 375 on their side); docs.

## Checks

- **By hand** (`engine.test`): Chicken — a hand that loses two boards and wins the pot on the
  third, the same best hand on two boards, a tie that splits, a side pot won by another seat, a
  pot won by a fold. Drawmaha — each half to a different player, one player both, a tied half,
  the odd chip to the draw half, a side pot whose halves go to different seats, a pot won by a
  fold, all in before the flop and on the flop (hands down until the last draw), a draw of none
  and of five, a draw that needs recycled cards at eight players, a timeout, a draw after a
  timeout, a leaver at their turn and before it.
- **The simulation** plays both games in its seeded nights, checks its deal, completion and limit
  by part kind from the test's own table of each game, and holds after every step: the card rules
  above; five cards held before and after a draw; no hand still in turned up while a seat still
  in has yet to draw; something always due in a live hand; every completed hand's summary reading
  back; no stored object holding an `undefined`. Its counters must each fire: a draw of five, a
  recycled card, a hidden run-out, a refused draw, a draw at the deadline, a leaver's stand pat,
  a pot won on each board, both halves to one seat, halves to two.
- **The leak scan** covers arrays of five, the thrown cards under both their names and the
  history rows of every other player, with a draw driver, a planted leak it must find and a count
  above zero of scanned states that hold another seat's thrown card.
- **The budgets** are measured on each game's heaviest table and are not raised.
- **The stored format**: each version's shape is pinned whole, a committed file a shape, so a
  shape the versions share cannot be edited in place unseen; version 1's step is held by
  expectation; and a stored version 2 table is taken through the store's own plan — read, an
  idle tick that writes nothing, a move written back as version 3.
- **The browser**: Chicken started from the button, the form and the host drawer, a hand whose
  winner the suite works out itself from the stored cards, and a hand made on board 3 listed
  under board 3; a live table set back to version 2 that is stepped, written as 3 and played on;
  a table left on a game the build does not deal, which says so on the felt — before its first
  hand, between two hands and after one, on a phone and on a desktop — deals nothing, and plays
  on once its host picks another;
  Drawmaha's five cards at each phone width, the picker by taps, by keys and with Peek on, the
  stage's box unchanged through a draw, "Drew 2" still there on the turn, the halves paid as
  computed, a hidden all-in run-out, a timeout standing pat, a recycled card forced by eight
  players all drawing five, and a nine-seat table's greyed choice.

## Risks

1. **A table that stops.** A phase the clock does not name, or an error thrown in a clock step,
   leaves a table dead until it idles out. The "something is always due" invariant fails at the
   step that enters such a phase, and applies the step the clock names, so one the engine
   refuses or throws on fails there too; the draw's three ways in and its timeout are each
   tested.
2. **Rollbacks.** Rolling back the groundwork or Drawmaha leaves every table written since on
   "reload" until the fix ships — harmed by nothing, but unplayable — and history rows of
   Drawmaha hands unread. Its host cannot close such a table meanwhile either (the older build
   answers "reload" before any write), so it keeps its place under the host's limit of three open
   tables for up to twelve hours after its last write. A bad Drawmaha deploy is fixed forward,
   not rolled back. Rolling back Chicken moves no state version: open pages reload once (the
   protocol goes back) and every table stays readable. A hand of it in play is played out and
   paid as the game pays (the groundwork reads a pot's one part), and a table still set to it
   then waits between hands with its config intact until its host picks a game that build
   deals. The felt says why, in the sentence the host's Save gives: "That game is not open at
   this table yet.", in place of the next deal's countdown. After a hand that sentence is the
   line under the result, wrapped where a phone leaves it no other room; a small phone at a full
   table can still have no place for it (`.claude/rules/poker-night-games.md` has the figures),
   and there the top bar names the game and the host's drawer says the sentence.
3. **Phones.** The ten's index, the dock's draw row and the two-half banner are settled on paper
   from the stylesheet's numbers; the phones pass measures them. If a strip of 10 px proves
   unreadable the fallback is a wider hand with the floors re-measured.
4. **The deploy.** Version 3 re-reads every open table. The version 2 fixtures, the pinned
   shapes and the browser check exist to make that boring. What a player can still meet is the
   exception under Decisions (Pages left open): a request the old build answers after the new
   build's first write to its table is told to reload. Deploy while few tables are in play.

## Not built

Low or split-low variants, the "one open" rule, Drawmaha on more than one board, bomb pots, a
draw sent early and held by the server, Chicken with a chosen number of boards, any further game.
