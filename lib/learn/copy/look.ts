// Every sentence a visitor taking a look round reads that nobody else does
// (docs/specs/2026-12-20-take-a-look.md): the bar above each page, the account menu's lines, the
// sample account's names and its trades' notes. Held to the 'copy' tier of lib/learn/banned.ts.

export const LOOK_COPY = {
    // The front page's first button, and the name of the thing wherever it is mentioned.
    button: 'Take a look',
    greeting: 'Take a look around',

    barTitle: 'You are looking around.',
    barBody: 'Every section is open, on a sample account. Nothing you press here is saved.',
    signUp: 'Create a free account',
    leave: 'Leave',
    barLabel: 'Looking around',

    // Home's panel of places to start, in the first-week step's place.
    tourHeading: 'Where to look first',

    // A stock the app does not already follow, opened on a look round.
    stockTitle: 'This stock needs an account',
    stockBody: 'A look around shows the stocks the app already follows. With a free account any US stock opens.',
    stockLink: 'See the stocks the strategies follow',

    menuName: 'Looking around',
    menuDetail: 'Sample account',
    signIn: 'Sign in',
} as const;

// The stops, in order: what most people would not guess is here.
export const TOUR: readonly {href: string; icon: string; title: string; body: string}[] = [
    {href: '/strategies', icon: 'auto_graph', title: 'Strategies', body: 'Eight published trading rules, each with its own live paper account.'},
    {href: '/brain', icon: 'neurology', title: 'News brain', body: 'What the news keeps coming back to, as a graph you can turn.'},
    {href: '/agent-world/office', icon: 'smart_toy', title: 'The agents\u2019 office', body: 'A trading desk of AI agents, drawn as a 3D floor.'},
    {href: '/poker', icon: 'playing_cards', title: 'Poker solver', body: 'Odds and equilibrium play, worked out in your browser.'},
];

// What an action answers when there is no account behind the press: a visitor's, or a tab left
// open past its session.
export const SIGN_IN_NEEDED = 'This needs an account. Sign in, or create a free one.';
// The same for what only the app's owner may change (lib/auth/session.getOwnerUserId): a new
// account would not open it either.
export const OWNER_ONLY = 'Only the owner can change this.';

// The sample account's second account: the index alone, to set the first beside.
export const SAMPLE_INDEX_ACCOUNT = 'Index fund only';

// The notes on the sample's fills: what was done, in the past tense, as a person keeps a log.
export const SAMPLE_NOTES = {
    index: 'Started with the whole index as the largest holding.',
    software: 'Added one large software company.',
    devices: 'Added a consumer electronics company.',
    chips: 'Added a chip maker.',
    retail: 'Added a retailer.',
    bonds: 'Added long Treasury bonds beside the shares.',
    staples: 'Added a company that pays a steady dividend.',
    trimChips: 'Sold half of the chip maker, so it weighs less in the account.',
    commerce: 'Added an online retailer.',
    bank: 'Added a bank, which the account had none of.',
    sellBonds: 'Sold the bonds to raise cash.',
    gold: 'Added a small holding in gold.',
    allIndex: 'One purchase of the index, and nothing since.',
} as const;
export type SampleNote = keyof typeof SAMPLE_NOTES;
