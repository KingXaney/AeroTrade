// A finished hand as the table shows it until the next deal: who won what (each winner's total over
// every pot, and where a pot was paid board by board, on each board), each shown hand's name on each
// board, and which cards play — on each board, the five cards that play of the players listed under
// it, lifted and glowing; every other card on the boards and in the shown hands dimmed. A pot's
// parts are read by their kind (variants.paidAs), never by their place in the pot: a board's part
// belongs to its board; the best of any board to the board that made its winner's hand; a pot won
// without a showdown to none. Pure and client-safe: read from the view's own result
// (lib/poker-night/view-types HandResultView) with the server's own functions (variants.readShown,
// pots.paidParts), so the page shows exactly what the server decided. The animations
// (lib/poker-night/choreography) only time it. And, while a street is bet, each seat's last move on
// it (streetTags), which its plate keeps once the tag's pop is over.

import {ACTION_COPY, HAND_COPY, TABLE_COPY} from '@/lib/learn/copy/poker-night';
import type {Card} from '@/lib/poker/cards';
import {ENTRY_FLAGS, ENTRY_KINDS, STREETS} from '@/lib/poker-night/config';
import {describeHand, type HandDescription} from '@/lib/poker-night/hand-name';
import {paidParts} from '@/lib/poker-night/pots';
import {BANNER} from '@/lib/poker-night/stage';
import type {EntryKind} from '@/lib/poker-night/types';
import {namedBoard, paidAs, playsBoardFor, readShown, type PaidAs, type PartRead} from '@/lib/poker-night/variants';
import type {HandView, TableView} from '@/lib/poker-night/view-types';

// A shown hand: its cards; on the first board its five cards that play, its name and whether it plays
// the board; on every board, its five cards that play and its name (none before the flop); whether
// any pot paid it.
export type ShownLook = {
    seat: number; cards: Card[]; best: Card[]; description: HandDescription | null; playsBoard: boolean; winner: boolean;
    reads: {best: Card[]; description: HandDescription}[];
};
export type WinnerLook = {seat: number; amount: number; description: HandDescription | null; playsBoard: boolean};
// What the result lists under one board: who won chips there (the most first, then by seat, each
// with the hand that won them) and the cards that play there for them.
export type BoardLook = {index: number; winners: WinnerLook[]; playing: Card[]};

export type ResultLook = {
    handNo: number;
    showdown: boolean;
    winners: WinnerLook[]; // over every pot and part, the most chips first, then by seat
    shown: ShownLook[]; // in show order
    playing: Card[]; // the cards that play, every board's together
    // One entry a board at a showdown, each winner under the board their part belongs to — a board's
    // share under its board, the best of any board under the board that made the hand; one entry,
    // holding every winner, for a hand won without a showdown.
    boards: BoardLook[];
    // Whether the pots were paid board by board, on two or three boards: the banner then says a line
    // a board. False for one board, for a pot paid whole and for a pot won without a showdown: a line
    // a winner.
    byBoard: boolean;
};

const byAmount = (a: WinnerLook, b: WinnerLook): number => b.amount - a.amount || a.seat - b.seat;

// The board a paid part's winner is listed under at a showdown: the part's own board; for the best
// of any board, the board that made the winner's hand (none while that hand is not shown); none for
// the whole pot, which is no board's.
const listedOn = (part: PaidAs | undefined, read: PartRead | null): number | null => {
    if (part === undefined) return null;
    switch (part.kind) {
        case 'board': return part.board;
        case 'any-board': return read?.board ?? null;
        case 'whole': return null;
    }
};

// The result of the view's hand, or null while there is none.
export const resultLook = (hand: Pick<HandView, 'no' | 'variant' | 'boards' | 'result'> | null): ResultLook | null => {
    const result = hand?.result;
    if (!hand || !result) return null;
    // Every shown hand, read on each board and once for each part of its game's pot.
    const reads = result.hands.map((h) => readShown(hand.variant, hand.boards, h));
    const readOf = new Map(reads.map((read) => [read.seat, read]));
    // What a winner's hand makes for a part: its name, and whether it plays the board that made it.
    const look = (seat: number, amount: number, read: PartRead | null): WinnerLook => ({
        seat, amount, description: read ? describeHand(read.value) : null,
        playsBoard: read !== null && playsBoardFor(hand.variant, hand.boards[read.board] ?? [], read.value),
    });
    // Each winner's chips, pot after pot and part after part: in all, and under the board each part
    // belongs to. A hand won without a showdown has one list, whatever its boards.
    const lists = Array.from({length: result.showdown ? Math.max(1, hand.boards.length) : 1}, () => new Map<number, {amount: number; read: PartRead | null}>());
    const totals = new Map<number, number>();
    let byBoard = false;
    for (const pot of result.pots) {
        const paid = paidAs(hand.variant, hand.boards.length, pot.winners.length);
        for (const part of paidParts(pot)) {
            if (namedBoard(paid, part.board) !== null) byBoard = true;
            part.winners.forEach((seat, j) => {
                const share = part.shares[j];
                totals.set(seat, (totals.get(seat) ?? 0) + share);
                // The winner's hand for this part, when it was shown.
                const read = readOf.get(seat)?.parts[part.board] ?? null;
                const at = result.showdown ? listedOn(paid[part.board], read) : 0;
                const list = at === null ? undefined : lists[at];
                if (!list) return;
                const listed = list.get(seat);
                list.set(seat, {amount: (listed?.amount ?? 0) + share, read: listed?.read ?? read});
            });
        }
    }
    const first = hand.boards[0] ?? [];
    const shown = reads.map((read): ShownLook => {
        const top = read.reads[0] ?? null;
        return {
            seat: read.seat, cards: read.cards, best: top?.best ?? [],
            description: top ? describeHand(top.value) : null,
            playsBoard: top !== null && playsBoardFor(hand.variant, first, top.value),
            winner: totals.has(read.seat),
            reads: read.reads.map((r) => ({best: r.best, description: describeHand(r.value)})),
        };
    });
    // Over every pot: each winner with what their hand makes for the first part of the pot — the
    // board in a one-board game; the best of any board where that is what the pot is paid for.
    const winners = [...totals.entries()].filter(([, amount]) => amount > 0)
        .map(([seat, amount]) => look(seat, amount, readOf.get(seat)?.parts[0] ?? null)).sort(byAmount);
    const boards = lists.map((list, index): BoardLook => {
        const listed = [...list.entries()].map(([seat, w]) => ({...w, look: look(seat, w.amount, w.read)})).sort((a, b) => byAmount(a.look, b.look));
        // Paid board by board, a share of no chips names nobody and lights nothing on its board;
        // otherwise a winner whose share of a pot was nothing still lights the cards that won it.
        const lit = byBoard ? listed.filter((w) => w.amount > 0) : listed;
        return {
            index, winners: listed.filter((w) => w.amount > 0).map((w) => w.look),
            playing: result.showdown ? [...new Set(lit.flatMap((w) => w.read?.best ?? []))] : [],
        };
    });
    return {handNo: hand.no, showdown: result.showdown, winners, shown, playing: [...new Set(boards.flatMap((b) => b.playing))], boards, byBoard};
};

// How a card is drawn while a showdown's result shows: one of the cards that play, or dimmed; null
// outside a showdown (an uncontested pot shows nothing).
export const cardLook = (look: ResultLook | null, card: Card): 'win' | 'dim' | null => {
    if (!look || !look.showdown || look.playing.length === 0) return null;
    return look.playing.includes(card) ? 'win' : 'dim';
};

// The board whose lift lights a card (choreography's reveal lifts each board in turn): the first it
// plays on — a board card's own, a hole card's the first board whose winners it plays for — else the
// first board.
export const liftBoardOf = (look: ResultLook | null, card: Card): number => {
    if (!look) return 0;
    const k = look.boards.findIndex((b) => b.playing.includes(card));
    return k < 0 ? 0 : k;
};

// Who played a seat in the view's hand: the result's gone list first (a player cashed out as the
// hand completed, or a seat taken by someone new in the pause), else whoever sits there now — so a
// result never names the wrong player. A view from an older server has no gone list.
export const playerAt = (table: Pick<TableView, 'seats' | 'hand'>, seat: number): string | null => {
    const gone = (table.hand?.result?.gone ?? []).find(([s]) => s === seat);
    return gone ? gone[1] : table.seats[seat]?.pid ?? null;
};

// The seat the viewer played in the view's hand, for the banner's "You win": their seat, only while
// the result says it was theirs (playerAt) — someone who takes a winner's seat in the pause is not
// told they won. Null for a watcher.
export const viewerSeatIn = (table: Pick<TableView, 'seats' | 'hand'>, mySeat: number | null, myPid: string | null): number | null =>
    mySeat !== null && myPid !== null && playerAt(table, mySeat) === myPid ? mySeat : null;

// Whether the winner's banner shows for this hand: once it is complete, with this hand's result and
// someone paid. TableScreen asks too: while it shows, the line under the board (the next deal's
// countdown, the pause) goes where lib/poker-night/stage.bannerPlan puts it.
export const bannerShows = (hand: Pick<HandView, 'no' | 'phase'> | null, look: ResultLook | null): boolean =>
    !!hand && hand.phase === 'complete' && !!look && look.handNo === hand.no && look.winners.length > 0;

// Whether one player won every board's share of every pot (a part of no chips aside): a scoop,
// which the banner says in one line. Only of pots paid board by board: a pot paid whole has no
// boards to win every one of.
export const scoopOf = (look: ResultLook): number | null => {
    if (!look.byBoard || look.winners.length !== 1) return null;
    return look.boards.every((b) => b.winners.length === 1 && b.winners[0].seat === look.winners[0].seat) ? look.winners[0].seat : null;
};

// The banner's words (the first BANNER.rows lines): for each winner it names, the most chips first,
// the head — "You win 70" for the viewer, "Ana wins 1,200" for anyone else, under their seat's name
// when the people have not arrived — and the hand's name ("Full house, threes full of fives", with
// "Plays the board" when it does), or null when no hand was shown. Where the pots were paid board by
// board on two or three (ResultLook.byBoard), a line a board — "Board 2: Ana wins 600", or its chips
// player by player — under the hand of the board's largest winner; or one line, with no hand, when
// one player won every board ("Ana wins every board: 1,800"). A pot paid whole — the best of any
// board — is a line a winner like any one-board game's, whatever boards are on the felt, with the
// hand that won it. seat: whose look the full banner draws; board: the board a line is
// about, null for the whole hand; short: the head without its chips, where the banner has no room for
// it whole ("Board 2: Ana", "Ana wins", "You win every board" — each seat's "+N" says the chips), in
// three parts so that a cut banner never cuts inside a number or a board's name, and a name only to an
// ellipsis on the narrowest screens. lib/poker-night/stage.bannerPlan sizes the banner from these,
// and components/poker-night/WinnerReveal draws them.
export type ShortHead = {lead: string; name: string; tail: string};
export type BannerLine = {key: string; seat: number; board: number | null; mine: boolean; head: string; short: ShortHead; hand: string | null};
export const bannerLines = (look: ResultLook, nameOf: (seat: number) => string | null, mySeat: number | null): BannerLine[] => {
    const name = (seat: number) => nameOf(seat) ?? TABLE_COPY.seat(seat);
    const handOf = (w: WinnerLook) => (w.description ? (w.playsBoard ? `${HAND_COPY.label(w.description)} · ${HAND_COPY.playsBoard}` : HAND_COPY.label(w.description)) : null);
    if (look.showdown && look.byBoard) {
        const scoop = scoopOf(look);
        if (scoop !== null) {
            const w = look.winners[0];
            const mine = scoop === mySeat;
            const head = mine ? TABLE_COPY.bannerScoopYou(w.amount) : TABLE_COPY.bannerScoop(name(scoop), w.amount);
            const short = mine ? {lead: TABLE_COPY.bannerShortEveryYou, name: '', tail: ''} : {lead: '', name: TABLE_COPY.bannerShortNames([name(scoop)]), tail: TABLE_COPY.bannerShortEvery};
            return [{key: `all:${scoop}`, seat: scoop, board: null, mine, head, short, hand: null}];
        }
        return look.boards.filter((b) => b.winners.length > 0).slice(0, BANNER.rows).map((b) => {
            const top = b.winners[0];
            const mine = b.winners.length === 1 && top.seat === mySeat;
            const head = b.winners.length === 1
                ? mine ? TABLE_COPY.bannerBoardYou(b.index, top.amount) : TABLE_COPY.bannerBoard(b.index, name(top.seat), top.amount)
                : TABLE_COPY.bannerBoardSplit(b.index, b.winners.map((w) => ({name: w.seat === mySeat ? null : name(w.seat), amount: w.amount})));
            const short = {lead: TABLE_COPY.bannerShortBoard(b.index), name: TABLE_COPY.bannerShortNames(b.winners.map((w) => (w.seat === mySeat ? null : name(w.seat)))), tail: ''};
            return {key: `board:${b.index}`, seat: top.seat, board: b.index, mine, head, short, hand: handOf(top)};
        });
    }
    return look.winners.slice(0, BANNER.rows).map((w) => {
        const mine = w.seat === mySeat;
        const head = mine ? TABLE_COPY.bannerYou(w.amount) : TABLE_COPY.banner(name(w.seat), w.amount);
        const short = mine ? {lead: TABLE_COPY.bannerShortYou, name: '', tail: ''} : {lead: '', name: TABLE_COPY.bannerShortNames([name(w.seat)]), tail: TABLE_COPY.bannerShortWins};
        return {key: `seat:${w.seat}`, seat: w.seat, board: null, mine, head, short, hand: handOf(w)};
    });
};

// ── the moves of the street ──
//
// What each seat did last on the street being bet, as its tag says it ("Call 40", "Raise to 340", "All
// in 1,200") once the tag's pop is over (components/poker-night/Seat draws it still, data-tag-still),
// so a glance at the table mid-street shows every seat's move: read from the view's log tail, the last
// check, call, bet or raise per seat on the hand's own street. The blinds, antes and posts carry none
// (the blinds' marks and the bet lines say them), nor a fold (the plate says Folded), a refund or a
// card thrown away (Triple T); a raise or an all-in says its total. Nothing between streets' bets
// (a new street starts with none) or once the hand is complete. The tail is the log's last few
// entries, so in a long street at a full table the earliest movers may carry none.
export type StillTag = {kind: EntryKind; amount: number; allIn: boolean; text: string};
const STILL_KINDS = new Set<EntryKind>(['check', 'call', 'bet', 'raise']);
export const streetTags = (hand: Pick<HandView, 'phase' | 'street' | 'logTail'> | null): Map<number, StillTag> => {
    const out = new Map<number, StillTag>();
    if (!hand || hand.phase === 'complete' || hand.phase === 'discard') return out;
    const street = STREETS.indexOf(hand.street);
    for (const [seat, kindIndex, amount, to, flags, entryStreet] of hand.logTail) {
        const kind = ENTRY_KINDS[kindIndex] as EntryKind | undefined;
        if (kind === undefined || seat < 0 || entryStreet !== street) continue;
        if (!STILL_KINDS.has(kind)) {
            // A fold (or a refund) after a seat's move takes its tag away.
            if (kind === 'fold') out.delete(seat);
            continue;
        }
        const allIn = (flags & ENTRY_FLAGS.allIn) !== 0;
        const shown = kind === 'raise' || allIn ? to : amount;
        out.set(seat, {kind, amount: shown, allIn, text: ACTION_COPY.tag(kind, shown, allIn)});
    }
    return out;
};
