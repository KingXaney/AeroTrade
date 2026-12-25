// The poker night lobby (/poker-night), shaped from what lib/poker-night/lobby-store reads. Pure and
// client-safe: the page renders what shapeLobby hands it, and a section with nothing in it comes
// back null, so it is not drawn (invariant 8).
//
// - Open tables: not closed, written within LIMITS.hostActiveWindowMs, and not idle past
//   TIMING.IDLE_CLOSE_MS. A table idle that long closes on its next write (room.idleCloseStep), so
//   the lobby already counts it as closed: it is never listed, and it never holds a host's place
//   under the open-table cap (store.countActiveHosted counts by the same filter).
// - Friends' tables: open tables an accepted friend chose to show (showToFriends), never the
//   reader's own.
// - Recent nights: the reader's PokerResult rows (lib/poker-night/results-store.readRecentResults),
//   less any still listed under their open tables. A night is finished once its table closed or
//   went idle (a room the TTL deletes before it closes never writes `closed`), and keeps a link to
//   its table while the room is kept (TIMING.ROOM_TTL_MS): a closed table shows its summary there.
// - The resume card (resumeOf): the open table where the reader holds a seat, newest first
//   (store.listSeatedRooms, matched by holdsSeat), above everything else.
//
// Home's poker night panel is shaped here too (homePokerNight), from the same reads: the tables
// the reader sits at or hosts, then friends' open tables, a few of each, null when there are none.
//
// The rows a store reads carry the host's account id; the view the page gets never does.

import {HOST_COPY, LOBBY_COPY, MODE_COPY, POKER_NIGHT_COPY} from '@/lib/learn/copy/poker-night';
import {avatarForUser, encodeAvatar, isAvatar} from '@/lib/poker-night/avatar';
import {DEFAULT_CONFIG, ENABLED, TABLE_LIMITS, TIMING, VARIANTS, type ConfigIssue} from '@/lib/poker-night/config';
import type {Env} from '@/lib/poker-night/env';
import {boardsFor} from '@/lib/poker-night/games';
import {LIMITS} from '@/lib/poker-night/limits';
import {tablePath} from '@/lib/poker-night/links';
import {resolveTableLook, type TableLook} from '@/lib/poker-night/looks';
import {cleanName} from '@/lib/poker-night/names';
import {DEFAULT_PERSONAL_LOOK, ME_STORAGE_KEY, resolvePersonalLook, type PersonalLook} from '@/lib/poker-night/personal';
import type {RecentNight} from '@/lib/poker-night/results';
import type {BoardCount, GameConfig, RebuyPolicy, TableStatus, Variant} from '@/lib/poker-night/types';

// How many rows each section lists at most. `seated`: how many of the newest open tables the
// reader has a player row at are read to find the ones where they hold a seat (watching, or having
// left, keeps the row).
export const LOBBY_LIMITS = {open: 10, friends: 12, recent: 20, seated: 8} as const;

// How many rows each list of Home's panel shows at most; the lobby has the rest.
export const HOME_LIMITS = {tables: 2, friends: 2} as const;

// ── what the store reads ──

// A table as the store lists it: the room document's mirrors, the hands dealt so far, the game the
// host set (what the next hand deals) and the host's name at the table. Server-side only: it carries
// the host's account id.
export type LobbyRoom = {
    code: string;
    name: string;
    hostUserId: string;
    hostName: string;
    status: TableStatus;
    seats: number;
    seated: number;
    hands: number;
    variant: Variant;
    boards: BoardCount;
    lastActivityAt: number;
};

// The fields of a room document the lobby reads, and nothing private: of the state only its hand
// count and its config's game and boards, no guest, and of each player only the account and the name
// (to find the host's).
export const LOBBY_PROJECTION = {
    _id: 0, code: 1, name: 1, hostUserId: 1, status: 1, seatCount: 1, seatsTaken: 1, lastActivityAt: 1,
    'state.handNo': 1, 'state.config.variant': 1, 'state.config.boards': 1, 'players.userId': 1, 'players.name': 1,
} as const;

// The tables an account plays at (store.listSeatedRooms): the lobby's fields, plus each player's
// pid and each seat's pid and leaving flag — enough for holdsSeat to tell whether the account holds
// a seat, and never a card, a stack, a guest or a pre-action. Server-side only, like every row a
// store reads: the pids stay there.
export const SEATED_PROJECTION = {...LOBBY_PROJECTION, 'players.pid': 1, 'state.seats.pid': 1, 'state.seats.leaving': 1} as const;

export type LobbyDoc = {
    code: string;
    name?: string | null;
    hostUserId: string;
    status: TableStatus;
    seatCount?: number | null;
    seatsTaken?: number | null;
    lastActivityAt?: Date | number | string | null;
    state?: {handNo?: unknown; seats?: unknown; config?: {variant?: unknown; boards?: unknown} | null} | null;
    players?: {userId?: string | null; name?: string | null; pid?: string | null}[] | null;
};

// Whether the account holds a seat at a room read through SEATED_PROJECTION: one of its player rows
// (an account has one per table) sits in the state's seats, and not on its way out (a seat left or
// removed during a hand stays until the hand completes). A seat projected away or malformed is no seat.
export const holdsSeat = (doc: Pick<LobbyDoc, 'state' | 'players'>, userId: string): boolean => {
    const pids = new Set<string>();
    for (const p of doc.players ?? []) if (p.userId === userId && typeof p.pid === 'string' && p.pid !== '') pids.add(p.pid);
    if (pids.size === 0) return false;
    const seats: unknown = doc.state?.seats;
    if (!Array.isArray(seats)) return false;
    return seats.some((seat: unknown) => {
        if (typeof seat !== 'object' || seat === null) return false;
        const {pid, leaving} = seat as {pid?: unknown; leaving?: unknown};
        return typeof pid === 'string' && pids.has(pid) && leaving !== true;
    });
};

const whole = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0);

// A stored game as the lobby reads it: one of VARIANTS, else Texas hold'em (a version 1 document
// has none); its boards 1 to 3, else one.
const variantOf = (value: unknown): Variant => ((VARIANTS as readonly unknown[]).includes(value) ? value as Variant : DEFAULT_CONFIG.variant);
const boardsOf = (value: unknown): BoardCount => (value === 2 || value === 3 ? value : 1);

const timeOf = (value: LobbyDoc['lastActivityAt']): number => {
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
};

// A projected room document as the lobby lists it. The host's name is the name their row sits
// under at the table (it follows a hand-over: the row whose account is the room's host).
export const lobbyRoomFromDoc = (doc: LobbyDoc): LobbyRoom => ({
    code: doc.code,
    name: doc.name ?? '',
    hostUserId: doc.hostUserId,
    hostName: (doc.players ?? []).find((p) => p.userId === doc.hostUserId)?.name ?? '',
    status: doc.status,
    seats: whole(doc.seatCount),
    seated: whole(doc.seatsTaken),
    hands: whole(doc.state?.handNo),
    variant: variantOf(doc.state?.config?.variant),
    boards: boardsOf(doc.state?.config?.boards),
    lastActivityAt: timeOf(doc.lastActivityAt),
});

// The query for a room that may still be open: not closed, written within the host window, not
// expired. The open-table cap and both lobby lists use it; shapeLobby then drops the idle ones.
export const openRoomsFilter = (env: Env, now: number) => ({
    env,
    status: {$ne: 'closed' as const},
    lastActivityAt: {$gt: new Date(now - LIMITS.hostActiveWindowMs)},
    expiresAt: {$gt: new Date(now)},
});

// ── what the page shows ──

export type LobbyTable = {
    code: string;
    name: string;
    status: TableStatus;
    seats: number;
    seated: number;
    hands: number;
    variant: Variant;
    boards: BoardCount;
    href: string;
    shareUrl: string;
};

export type FriendTable = LobbyTable & {host: string};

export type LobbyNight = {
    code: string;
    name: string;
    hands: number;
    net: number;
    finished: boolean;
    // The table's page while the room is kept (its summary once closed), else null.
    href: string | null;
};

// A table as a way back to it — the lobby's resume card, Home's rows — with no share link and no
// account id. `mine`: the reader hosts it; `host`: the host's name at the table ('' when it has
// none); `sitting`: the reader holds a seat there (Rejoin), else they host it from outside a seat
// or it is a friend's to join.
export type TableLink = {
    code: string;
    name: string;
    status: TableStatus;
    seats: number;
    seated: number;
    hands: number;
    variant: Variant;
    boards: BoardCount;
    href: string;
    mine: boolean;
    host: string;
    sitting: boolean;
};

export type LobbySections = {
    // The open table where the reader holds a seat, newest first (resumeOf), else null.
    resume: TableLink | null;
    open: LobbyTable[] | null;
    friends: FriendTable[] | null;
    recent: LobbyNight[] | null;
    // Fewer open tables than LIMITS.hostOpenTables: Start a table is offered.
    canCreate: boolean;
};

// A room the lobby counts as closed: closed, or idle long enough that its next write closes it.
export const isIdle = (room: Pick<LobbyRoom, 'status' | 'lastActivityAt'>, now: number): boolean =>
    room.status !== 'closed' && now - room.lastActivityAt > TIMING.IDLE_CLOSE_MS;

export const isOpenRoom = (room: Pick<LobbyRoom, 'status' | 'lastActivityAt'>, now: number): boolean =>
    room.status !== 'closed' && !isIdle(room, now);

// A night is over once its table closed or went idle.
export const nightFinished = (night: Pick<RecentNight, 'closed' | 'lastAt'>, now: number): boolean =>
    night.closed || now - night.lastAt > TIMING.IDLE_CLOSE_MS;

const orNull = <T>(list: T[]): T[] | null => (list.length > 0 ? list : null);

// The open rooms of a list, newest first, each code once, at most `limit`.
const openOnly = (rooms: readonly LobbyRoom[], now: number, limit: number, skip: ReadonlySet<string> = new Set()): LobbyRoom[] => {
    const seen = new Set(skip);
    const out: LobbyRoom[] = [];
    for (const room of [...rooms].sort((a, b) => b.lastActivityAt - a.lastActivityAt)) {
        if (!isOpenRoom(room, now) || seen.has(room.code)) continue;
        seen.add(room.code);
        out.push(room);
        if (out.length === limit) break;
    }
    return out;
};

const tableOf = (room: LobbyRoom, shareUrl: (code: string) => string): LobbyTable => ({
    code: room.code, name: room.name, status: room.status, seats: room.seats, seated: room.seated, hands: room.hands,
    variant: room.variant, boards: room.boards, href: tablePath(room.code), shareUrl: shareUrl(room.code),
});

const linkOf = (room: LobbyRoom, userId: string, sitting: boolean): TableLink => ({
    code: room.code, name: room.name, status: room.status, seats: room.seats, seated: room.seated, hands: room.hands,
    variant: room.variant, boards: room.boards, href: tablePath(room.code), mine: room.hostUserId === userId, host: room.hostName, sitting,
});

// A table's game as its row opens with it: "Texas hold'em", "PLO", "PLO · 2 boards".
export const modeLine = (table: Pick<LobbyTable, 'variant' | 'boards'>): string => MODE_COPY.label(table.variant, table.boards);

// The line under a table's name: its game, then its seats and hands when the reader hosts it (or its
// host has no name), else who hosts it and its seats — the lobby's own rows' words.
export const tableLine = (table: Pick<TableLink, 'mine' | 'host' | 'seated' | 'seats' | 'hands' | 'variant' | 'boards'>): string =>
    table.mine || table.host === ''
        ? POKER_NIGHT_COPY.openRow(modeLine(table), table.seated, table.seats, table.hands)
        : POKER_NIGHT_COPY.friendsRow(modeLine(table), table.host, table.seated, table.seats);

// The table the lobby's resume card offers: the newest open one of the rooms where the reader holds
// a seat (store.listSeatedRooms has already matched holdsSeat), or null — no card.
export const resumeOf = (userId: string, seated: readonly LobbyRoom[], now: number): TableLink | null => {
    const [room] = openOnly(seated, now, 1);
    return room ? linkOf(room, userId, true) : null;
};

export type LobbyInput = {
    userId: string;
    mine: readonly LobbyRoom[];
    friends: readonly LobbyRoom[];
    results: readonly RecentNight[];
    // The rooms where the reader holds a seat (store.listSeatedRooms): the resume card.
    seated?: readonly LobbyRoom[];
    now: number;
    shareUrl: (code: string) => string;
};

export const shapeLobby = ({userId, mine, friends, results, seated = [], now, shareUrl}: LobbyInput): LobbySections => {
    const own = openOnly(mine.filter((room) => room.hostUserId === userId), now, LOBBY_LIMITS.open);
    const listed = new Set(own.map((room) => room.code));
    const theirs = openOnly(friends.filter((room) => room.hostUserId !== userId && room.hostName !== ''), now, LOBBY_LIMITS.friends, listed);
    const nights = results
        .filter((night) => !listed.has(night.code))
        .slice(0, LOBBY_LIMITS.recent)
        .map((night): LobbyNight => ({
            code: night.code,
            name: night.tableName,
            hands: night.hands,
            net: night.net,
            finished: nightFinished(night, now),
            href: now - night.lastAt < TIMING.ROOM_TTL_MS ? tablePath(night.code) : null,
        }));
    return {
        resume: resumeOf(userId, seated, now),
        open: orNull(own.map((room) => tableOf(room, shareUrl))),
        friends: orNull(theirs.map((room) => ({...tableOf(room, shareUrl), host: room.hostName}))),
        recent: orNull(nights),
        canCreate: own.length < LIMITS.hostOpenTables,
    };
};

// ── Home's poker night panel ──

// Home's panel (components/home/HomePokerNight), drawn only when one of its lists has a row.
//   tables  — the tables the reader holds a seat at, newest first, then the open ones they host
//             without a seat, at most HOME_LIMITS.tables in all;
//   friends — open tables an accepted friend chose to show, never one the reader hosts or sits at
//             (even past the cap above), at most HOME_LIMITS.friends.
export type HomePokerNight = {
    tables: TableLink[] | null;
    friends: TableLink[] | null;
};

export type HomePokerInput = Pick<LobbyInput, 'userId' | 'mine' | 'friends' | 'now'> & {seated: readonly LobbyRoom[]};

export const homePokerNight = ({userId, mine, friends, seated, now}: HomePokerInput): HomePokerNight | null => {
    const sitting = openOnly(seated, now, HOME_LIMITS.tables);
    const hosted = openOnly(mine.filter((room) => room.hostUserId === userId), now, HOME_LIMITS.tables, new Set(sitting.map((room) => room.code)));
    const tables = [...sitting.map((room) => linkOf(room, userId, true)), ...hosted.map((room) => linkOf(room, userId, false))]
        .slice(0, HOME_LIMITS.tables);
    // Never offered to join: a table the reader sits at or hosts, whether or not the list above has room for it.
    const theirsAlready = new Set([...seated, ...mine].map((room) => room.code));
    const theirs = openOnly(
        friends.filter((room) => room.hostUserId !== userId && room.hostName !== ''), now, HOME_LIMITS.friends, theirsAlready,
    );
    if (tables.length === 0 && theirs.length === 0) return null;
    return {tables: orNull(tables), friends: orNull(theirs.map((room) => linkOf(room, userId, false)))};
};

// Home's chip, beside the streak at the top of the page: the table the reader holds a seat at (the
// panel's first row, newest seat first) — the chip is then the way straight back to it, one tap —
// else null, and the chip is the lobby's way in.
export const homeChipOf = (view: HomePokerNight | null): TableLink | null => view?.tables?.find((table) => table.sitting) ?? null;

// ── the name and look an account sits down with ──

// What an account saved (prefs-store.getPokerNightPrefs): any part may be missing. look holds the
// personal look's fields that read (lib/poker-night/personal), table the scene and felt the
// account's new tables open with.
export type SavedProfile = {name: string | null; avatar: string | null; look?: Partial<PersonalLook> | null; table?: TableLook | null};

export type LobbyProfile = {
    // What a new table seats the host as, and what My look starts from.
    name: string;
    avatar: string;
    look: PersonalLook; // the saved personal look over the defaults
    table: TableLook; // the scene and felt a new table opens with
    saved: SavedProfile;
};

// The first word of an account's name, cleaned like any name at a table; '' when nothing is left.
export const firstNameOf = (accountName: string | null | undefined): string =>
    cleanName((accountName ?? '').trim().split(/\s+/)[0] ?? '') ?? '';

// The account's saved name and look, else its first name and the look its id rolls
// (avatar.avatarForUser: the same every time); its saved personal look and table look over the
// defaults. A saved value that no longer reads is ignored, field by field.
export const profileOf = (saved: SavedProfile, accountName: string | null | undefined, userId: string): LobbyProfile => ({
    name: cleanName(saved.name) ?? firstNameOf(accountName),
    avatar: isAvatar(saved.avatar) ? saved.avatar : encodeAvatar(avatarForUser(userId)),
    look: resolvePersonalLook(saved.look ?? null, DEFAULT_PERSONAL_LOOK),
    table: resolveTableLook(saved.table ?? null),
    saved,
});

// ── the look a browser kept ──

// The key the table keeps a browser's name and look under: lib/poker-night/personal's, where the
// whole stored value is read and written.
export {ME_STORAGE_KEY};

// What a browser kept under ME_STORAGE_KEY, as far as the lobby reads it: a name and a look, each
// only when it still reads; null when there is nothing usable (absent, not JSON, neither part).
export const readStoredMe = (raw: string | null): {name: string | null; avatar: string | null} | null => {
    if (!raw) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }
    if (typeof parsed !== 'object' || parsed === null) return null;
    const value = parsed as {name?: unknown; avatar?: unknown};
    const name = cleanName(value.name);
    const avatar = isAvatar(value.avatar) ? value.avatar : null;
    return name === null && avatar === null ? null : {name, avatar};
};

// The browser's look is offered for the account only when it differs from what the account has.
export const storedDiffers = (stored: {name: string | null; avatar: string | null} | null, profile: Pick<LobbyProfile, 'name' | 'avatar'>): boolean =>
    stored !== null && ((stored.name !== null && stored.name !== profile.name) || (stored.avatar !== null && stored.avatar !== profile.avatar));

// ── the form under "Set it up first" ──

// The choices the lobby's form offers; the host drawer reaches every other value at the table.
// Each is within lib/poker-night/config's limits, and the defaults are among them.
export const BLIND_PRESETS: readonly (readonly [smallBlind: number, bigBlind: number])[] = [[5, 10], [10, 20], [25, 50], [50, 100], [100, 200], [500, 1000]];
export const CHIP_PRESETS: readonly number[] = [500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000];
export const SEAT_CHOICES: readonly number[] = Array.from({length: TABLE_LIMITS.seats.max - TABLE_LIMITS.seats.min + 1}, (_, i) => TABLE_LIMITS.seats.min + i);
export const TIMER_PRESETS: readonly number[] = [15, 20, 30, 45, 60, 90, 120];
export const REBUY_CHOICES: readonly RebuyPolicy[] = ['approve', 'off'];

export type TableForm = {blinds: number; chips: number; seats: number; rebuys: RebuyPolicy; turnSeconds: number; variant: Variant; boards: BoardCount};

export const DEFAULT_FORM: Readonly<TableForm> = Object.freeze({
    blinds: BLIND_PRESETS.findIndex(([sb, bb]) => sb === DEFAULT_CONFIG.smallBlind && bb === DEFAULT_CONFIG.bigBlind),
    chips: DEFAULT_CONFIG.buyInMax,
    seats: DEFAULT_CONFIG.seats,
    rebuys: DEFAULT_CONFIG.rebuys,
    turnSeconds: DEFAULT_CONFIG.turnSeconds,
    variant: DEFAULT_CONFIG.variant,
    boards: DEFAULT_CONFIG.boards,
});

// The games the form and the host drawer offer: those this deploy deals (config.ENABLED), Texas
// hold'em first; and the board counts a game may run — the ones the board rule keeps as they are
// (games.boardsFor: one for a one-board game, one to three in PLO), as far as ENABLED opens them. A
// game with one count offers no choice, and BoardsChoice draws nothing for it.
export const GAME_CHOICES: readonly Variant[] = VARIANTS.filter((variant) => ENABLED.variants.includes(variant));
export const boardChoices = (variant: Variant): BoardCount[] =>
    ([1, 2, 3] as const).filter((boards) => boardsFor(variant, boards) === boards && boards <= ENABLED.boards);

const blindsAt = (index: number): readonly [number, number] => BLIND_PRESETS[index] ?? BLIND_PRESETS[DEFAULT_FORM.blinds];

// The starting chips a big blind allows: at least one big blind, at most the cap (500 big blinds,
// and never past the table's absolute cap).
export const chipOptions = (bigBlind: number): number[] =>
    CHIP_PRESETS.filter((chips) => chips >= bigBlind && chips <= Math.min(TABLE_LIMITS.buyIn.bigBlinds * bigBlind, TABLE_LIMITS.buyIn.max));

// The chips the form sends: the one chosen while the blinds allow it, else the allowed one nearest it.
export const chipsFor = (form: Pick<TableForm, 'blinds' | 'chips'>): number => {
    const options = chipOptions(blindsAt(form.blinds)[1]);
    if (options.includes(form.chips)) return form.chips;
    return options.reduce((best, c) => (Math.abs(c - form.chips) < Math.abs(best - form.chips) ? c : best), options[0]);
};

// The config the form asks for: the blinds, starting chips as both ends of the range (the host can
// widen it at the table), the seats, the rebuy policy, the turn timer and the game — on the boards
// the form holds where the game runs that many, else on the nearest count it does (games.boardsFor):
// a count left over from another game is never what is sent.
export const configFromForm = (form: TableForm): Partial<GameConfig> => {
    const [smallBlind, bigBlind] = blindsAt(form.blinds);
    const chips = chipsFor(form);
    return {
        seats: form.seats, smallBlind, bigBlind, buyInMin: chips, buyInMax: chips, rebuys: form.rebuys, turnSeconds: form.turnSeconds,
        variant: form.variant, boards: boardsFor(form.variant, form.boards),
    };
};

// Where a new table opens for its host: its page with the invite sheet open.
export const invitePath = (code: string): string => `${tablePath(code)}?invite=1`;

// A config the limits turn down (config.checkConfig), in the host drawer's words for the first thing
// wrong — the form checks before it sends, and the action again.
export const configIssueText = (issues: readonly ConfigIssue[]): string => {
    const key = issues[0]?.message;
    return key !== undefined && Object.prototype.hasOwnProperty.call(HOST_COPY.issues, key)
        ? HOST_COPY.issues[key as keyof typeof HOST_COPY.issues]
        : LOBBY_COPY.badConfig;
};
