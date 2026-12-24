// "Take a look" (docs/specs/2026-12-20-take-a-look.md): a stranger opens the whole app from the
// front page with no sign-up, and changes nothing stored. On seeded closes: the button and the bar;
// the sample account equal to the books the app's own builder makes; a second visitor writing
// nothing; every page of the registry opening with no wall and no address on it; what a visitor
// presses refused in words while every row of the visitor's stays byte for byte; the assistant
// refused before a model; the read-only downloads; a palette kept in the browser alone; the door's
// ?to= held to the app's own pages; the way out; and an account made from there an ordinary one.
// Run: npm run qa -- look   (the harness: README.md)
import {chromium} from 'playwright';
import {MongoClient} from 'mongodb';
import {createJiti} from 'jiti';
import {BASE, MONGO, REPO_ROOT, check, hydrated, outDir, signUp, summary} from './lib.mjs';

const jiti = createJiti(import.meta.url, {alias: {'@': REPO_ROOT.replace(/\/$/, '')}, fsCache: false});
const sample = await jiti.import(`${REPO_ROOT}lib/visitor/sample.ts`);
const {VISITOR_ID, VISITOR_COOKIE} = await jiti.import(`${REPO_ROOT}lib/visitor/visitor.ts`);
const {NAV_PAGES, ACCOUNT_PAGES} = await jiti.import(`${REPO_ROOT}lib/shell/navigation.ts`);
const {LOOK_COPY, OWNER_ONLY, SIGN_IN_NEEDED} = await jiti.import(`${REPO_ROOT}lib/learn/copy/look.ts`);
const {isTradingDay} = await jiti.import(`${REPO_ROOT}lib/prices/market-hours.ts`);
const {getEasternDateString, addCalendarDays} = await jiti.import(`${REPO_ROOT}lib/dates.ts`);

const OUT = outDir('look');
const SESSIONS = 'agentworldsessions';
const browser = await chromium.launch({channel: 'chrome'});
const context = await browser.newContext({viewport: {width: 1440, height: 900}});
const page = await context.newPage();
const shot = (n, p = page) => p.screenshot({path: `${OUT}${n}.png`});
const mongo = await new MongoClient(MONGO).connect();
const db = mongo.db();

// Every row of the visitor's, in every collection, as one comparable text.
const visitorRows = async () => {
    const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
    const rows = {};
    for (const name of names) {
        const found = await db.collection(name).find({userId: VISITOR_ID}).sort({_id: 1}).toArray();
        if (found.length > 0) rows[name] = found;
    }
    return rows;
};
const countsOf = (rows) => Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, list.length]));
const cleared = async () => {
    for (const {name} of await db.listCollections().toArray()) await db.collection(name).deleteMany({userId: VISITOR_ID});
};

// 180 sessions up to the last one, a moving price for each symbol the sample trades.
const sessions = [];
for (let day = addCalendarDays(getEasternDateString(), -1); sessions.length < 180; day = addCalendarDays(day, -1)) if (isTradingDay(day)) sessions.unshift(day);
const bars = sample.SAMPLE_SYMBOLS.flatMap((symbol, s) => sessions.map((date, i) => {
    const close = Math.round((90 + s * 31 + 8 * Math.sin(i / (7 + s)) + i * 0.06 * (s + 1)) * 100) / 100;
    return {symbol, date, close, adjClose: close, source: 'yahoo'};
}));
const symbols = [...sample.SAMPLE_SYMBOLS];
const saved = await db.collection('pricebars').find({symbol: {$in: symbols}}).toArray();

try {
    await cleared();
    await db.collection('pricebars').deleteMany({symbol: {$in: symbols}});
    await db.collection('pricebars').insertMany(bars);
    const closes = new Map(symbols.map((symbol) => [symbol, bars.filter((bar) => bar.symbol === symbol)]));

    // --- the front page ----------------------------------------------------------------------
    await page.goto(`${BASE}/`, {waitUntil: 'load'});
    check('the front page offers "Take a look" first, above the fold', await page.locator('[data-landing-look]').first().innerText() === 'Take a look'
        && (await page.locator('[data-landing-look]').first().boundingBox()).y < 800);
    const front = await page.locator('body').innerText();
    check('…and nothing on it is called a demo', !/\bdemo\b/i.test(front));
    const screens = await page.locator('[data-landing-screen]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    check('…with seven screens, each a way into its own page', screens.length === 7 && screens.every((href) => /^\/look\?to=\//.test(href)), screens.join(' '));
    for (const img of await page.locator('[data-landing-screen] img').all()) await img.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-landing-screen] img')].every((img) => img.complete && img.naturalWidth > 0), null, {timeout: 30000}).catch(() => {});
    check('…whose pictures all load', await page.locator('[data-landing-screen] img').evaluateAll((all) => all.every((img) => img.naturalWidth > 0 && img.alt.length > 20)));
    check('signed out, without it, the app is still shut', (await page.request.get(`${BASE}/portfolio`, {maxRedirects: 0})).headers().location?.endsWith('/sign-in') === true);

    // --- in ----------------------------------------------------------------------------------
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-landing-look]').first().click();
    await page.locator('[data-home]').waitFor({timeout: 90000});
    const bar = page.locator('[data-visitor-bar]');
    check('one press opens Home, under a bar that says it is a sample and saves nothing',
        new URL(page.url()).pathname === '/' && await bar.count() === 1 && (await bar.innerText()).includes(LOOK_COPY.barBody), page.url());
    check('…with every section on the rail', await page.locator('aside.rail a[href="/strategies"], aside.rail a[href="/brain"], aside.rail a[href="/learn"]').count() === 3);
    check('…and places to start where an account has its next step',
        await page.locator('[data-visitor-tour] a').count() === 4 && await page.locator('#home-next-step').count() === 0);
    await shot('01-home');

    // --- the sample --------------------------------------------------------------------------
    const main = sample.buildSample(sample.SAMPLE_PLAN, closes, {startingBalance: 100000});
    const index = sample.buildSample(sample.SAMPLE_INDEX_PLAN, closes, {startingBalance: 100000});
    const accounts = await db.collection('paperaccounts').find({userId: VISITOR_ID}).sort({createdAt: 1}).toArray();
    check('the sample is two accounts, holding exactly what the builder\'s books hold',
        accounts.length === 2 && [main, index].every((books, i) => Math.abs(accounts[i].cash - books.cash) < 1e-6
            && JSON.stringify(accounts[i].positions.map((p) => [p.symbol, p.quantity])) === JSON.stringify(books.positions.map((p) => [p.symbol, p.quantity]))),
        JSON.stringify(accounts.map((a) => [a.name, a.cash])));
    const trades = await db.collection('papertrades').find({userId: VISITOR_ID}).toArray();
    check('…each fill at that day\'s stored close', trades.length === main.trades.length + index.trades.length
        && trades.every((t) => closes.get(t.symbol).some((b) => b.close === t.price && b.date === getEasternDateString(t.createdAt))), String(trades.length));
    const before = await visitorRows();
    check('…one value a session', before.accountsnapshots?.length === main.days.length + index.days.length, JSON.stringify(countsOf(before)));

    const second = await browser.newContext({viewport: {width: 1440, height: 900}});
    const other = await second.newPage();
    await other.goto(`${BASE}/look`, {waitUntil: 'load'});
    check('a second visitor writes nothing more', JSON.stringify(countsOf(await visitorRows())) === JSON.stringify(countsOf(before)));
    await second.close();

    // --- every page --------------------------------------------------------------------------
    const paths = [...NAV_PAGES.map((p) => p.href), ...ACCOUNT_PAGES.map((p) => p.href), '/agent-world/office', '/strategies/dual-momentum', '/stocks/AAPL',
        '/brain?view=navigator', '/culture?view=picks', '/learn?view=library', '/games/arithmetic', '/settings?tab=dashboard'];
    const shut = [];
    for (const path of paths) {
        const response = await page.goto(`${BASE}${path}`, {waitUntil: 'load', timeout: 120000});
        const seen = await page.evaluate(() => ({
            heading: document.querySelector('h1')?.textContent ?? '', bar: document.querySelectorAll('[data-visitor-bar]').length,
            address: /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.exec(document.body.innerText.replace('friend@email.com', ''))?.[0] ?? null,
        }));
        const landed = page.url().replace(BASE, '');
        const framed = path === '/agent-world/office' ? 0 : 1;
        if (response.status() !== 200 || landed !== path || !seen.heading || seen.bar !== framed || seen.address) shut.push({path, status: response.status(), landed, ...seen});
    }
    check(`all ${paths.length} pages open for a visitor, with no wall and nobody's address on them`, shut.length === 0, JSON.stringify(shut).slice(0, 400));
    await page.goto(`${BASE}/settings`, {waitUntil: 'load'});
    check('Settings leaves out what needs an address or a password', await page.locator('[data-settings-tab="appearance"]').count() === 1
        && await page.locator('[data-settings-tab="account"], [data-settings-tab="notifications"], [data-settings-tab="broker"]').count() === 0);
    await page.goto(`${BASE}/brain?view=navigator`, {waitUntil: 'load'});
    check('…and the Navigator leaves out the Second Opinion', !/Second Opinion/.test(await page.locator('[data-app-content]').innerText()));

    // --- what is the owner's to read -----------------------------------------------------------
    // A session decided by hand, with everything private a stored one can hold, and a job's own words.
    const secret = {sessionId: 'qa-look', env: 'development', kind: 'weekly', weekKey: '2026-W01', tradeDate: '2026-01-05', status: 'completed', seq: 1, version: 1, runs: [], symbols: ['AAPL'],
        decision: {decision: 'approved', by: 'private-owner@example.com', at: new Date()}, createdAt: new Date(), note: 'PRIVATE-note', service: {outcome: 'ok', message: 'PRIVATE-service'},
        limits: [{provider: 'x', status: 429, message: 'PRIVATE-limit', at: new Date()}], paperclip: {issueId: 'PRIVATE-issue', url: 'https://private.example', note: 'PRIVATE'}};
    const jobs = ['strategies-daily', 'daily-account-income', 'daily-account-snapshots'];
    const heldJobs = await db.collection('jobruns').find({jobId: {$in: jobs}}).toArray();
    for (const jobId of jobs) await db.collection('jobruns').updateOne({jobId}, {$set: {lastMessage: 'PRIVATE-job', lastRunAt: new Date()}}, {upsert: true});
    await db.collection(SESSIONS).insertOne(secret);
    const leaks = [];
    for (const path of ['/agent-world', '/agent-world/office', '/agent-world?view=company', '/agent-world?view=data', '/api/agent-world/live', '/strategies', '/brain?view=system', '/culture?view=system', '/dashboard']) {
        const body = await (await page.request.get(`${BASE}${path}`)).text();   // all that was sent, not what is shown
        const found = /PRIVATE-\w+|private-owner|private\.example/.exec(body);
        if (found) leaks.push(`${path}: ${found[0]}`);
    }
    const live = await (await page.request.get(`${BASE}/api/agent-world/live`)).json();
    check('nothing private is sent, though the session itself is', leaks.length === 0 && live.session?.sessionId === 'qa-look' && live.session.decision.by === 'owner', JSON.stringify({leaks, session: live.session?.sessionId, by: live.session?.decision?.by}));
    await db.collection(SESSIONS).deleteOne({sessionId: 'qa-look'});
    await db.collection('jobruns').deleteMany({jobId: {$in: jobs}});
    if (heldJobs.length > 0) await db.collection('jobruns').insertMany(heldJobs);
    await page.goto(`${BASE}/brain?view=system`, {waitUntil: 'load'});
    const tabs = await page.locator('[data-app-content] a[href^="/brain"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')));
    check('the machinery\'s own view is not among a visitor\'s tabs', tabs.includes('/brain?view=navigator') && !tabs.includes('/brain?view=system'), tabs.join(' '));
    await page.goto(`${BASE}/stocks/ZZQX`, {waitUntil: 'load'});
    check('a symbol the app does not follow says it needs an account, and nobody is asked about it', await page.locator('[data-stock-needs-account]').count() === 1
        && await db.collection('pricequotes').countDocuments({symbol: 'ZZQX'}) === 0);

    // --- pressing things ---------------------------------------------------------------------
    const still = await visitorRows();
    const toasted = (text, p = page) => p.locator('[data-sonner-toast]', {hasText: text}).first().waitFor({timeout: 20000}).then(() => true, () => false);
    await page.goto(`${BASE}/brain?view=navigator`, {waitUntil: 'load'});
    const enroll = page.getByRole('button', {name: /^Enroll/});
    await hydrated(enroll);
    await enroll.click();
    check('enrolling the Navigator is the owner\'s, and says so', await toasted(OWNER_ONLY));
    await page.goto(`${BASE}/trade`, {waitUntil: 'load'});
    const buy = page.getByRole('button', {name: 'Buy AAPL'});
    await hydrated(buy);
    await buy.click();
    const refusal = page.getByText(SIGN_IN_NEEDED).first();
    check('an order is refused in words', await refusal.waitFor({timeout: 20000}).then(() => true, () => false));
    await shot('02-refused');
    const forged = await page.evaluate(async (id) => {
        const post = (url, body) => fetch(url, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)}).then((r) => r.status);
        return {chat: await post('/api/chat', {messages: [{id: '1', role: 'user', parts: [{type: 'text', text: 'hello'}]}]}), switch: await post('/api/accounts/active', {accountId: id})};
    }, String(accounts[1]._id));
    check('the assistant is refused before any model, and switching the sample account is a cookie', forged.chat === 401 && forged.switch === 200, JSON.stringify(forged));
    await page.goto(`${BASE}/portfolio`, {waitUntil: 'load'});
    check('…which the portfolio follows', await page.locator('h1').innerText() === accounts[1].name, await page.locator('h1').innerText());
    const csv = [await page.request.get(`${BASE}/api/accounts/${accounts[0]._id}/export`), await page.request.get(`${BASE}/api/strategies/dual-momentum/export`)];
    const csvText = await csv[0].text();
    check('the downloads read', csv.every((r) => r.status() === 200) && csvText.trim().split('\n').length === main.trades.length + 1, String(csv.map((r) => r.status())));
    check('after all of it, every row of the visitor\'s is what it was', JSON.stringify(await visitorRows()) === JSON.stringify(still),
        JSON.stringify({before: countsOf(still), after: countsOf(await visitorRows())}));

    // --- a palette ---------------------------------------------------------------------------
    await page.goto(`${BASE}/settings?tab=appearance`, {waitUntil: 'load'});
    const nord = page.getByRole('radiogroup', {name: 'Colour palette'}).getByRole('radio', {name: /^Nord/});
    await hydrated(nord);
    await nord.click();
    await page.waitForFunction(() => document.cookie !== null && document.documentElement.dataset.palette === 'nord', null, {timeout: 15000}).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.goto(`${BASE}/`, {waitUntil: 'load'});
    check('a palette is kept in the browser, and nowhere else', await page.evaluate(() => document.documentElement.dataset.palette) === 'nord'
        && (await db.collection('userpreferences').findOne({userId: VISITOR_ID}))?.appearance === undefined);

    // --- the door ----------------------------------------------------------------------------
    const door = async (to) => (await page.request.get(`${BASE}/look?to=${encodeURIComponent(to)}`, {maxRedirects: 0})).headers().location?.replace(BASE, '');
    const led = {page: await door('/strategies'), off: await door('https://example.com/'), slashes: await door('//example.com'), out: await door('/look/leave')};
    check('?to= opens a page of the app and nothing else', led.page === '/strategies' && led.off === '/' && led.slashes === '/' && led.out === '/', JSON.stringify(led));

    // --- a phone -----------------------------------------------------------------------------
    await page.setViewportSize({width: 390, height: 844});
    for (const path of ['/', '/portfolio', '/strategies']) {
        await page.goto(`${BASE}${path}`, {waitUntil: 'load'});
        check(`on a phone ${path} has the bar and no sideways scroll`, await bar.count() === 1
            && await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 1);
    }
    await shot('03-phone');
    await page.setViewportSize({width: 1440, height: 900});

    // --- out, and an account of one's own -----------------------------------------------------
    await page.goto(`${BASE}/`, {waitUntil: 'load'});
    await page.locator('[data-visitor-leave]').click();
    await page.locator('[data-landing]').waitFor({timeout: 30000});
    check('Leave ends it: the front page is back, and the app is shut', !(await context.cookies()).some((c) => c.name === VISITOR_COOKIE)
        && (await page.request.get(`${BASE}/portfolio`, {maxRedirects: 0})).headers().location?.endsWith('/sign-in') === true);
    await page.goto(`${BASE}/look`, {waitUntil: 'load'});
    await signUp(page, 'Look', {stay: true});
    check('an account made from there is an ordinary one: its own name, no bar, no owner\'s sections',
        /^Welcome back/.test(await page.locator('h1').innerText()) && await bar.count() === 0
        && await page.locator('aside.rail a[href="/strategies"]').count() === 0 && !(await context.cookies()).some((c) => c.name === VISITOR_COOKIE));
    await context.addCookies([{name: VISITOR_COOKIE, value: '1', url: BASE}]);
    await page.goto(`${BASE}/strategies`, {waitUntil: 'load'});
    // The page streams under a loading file, so its redirect is the browser's: wait for Home to draw.
    await page.locator('[data-home] h1').waitFor({timeout: 30000}).catch(() => {});
    check('…and a session always wins over the visitor\'s cookie: sent Home from the owner\'s page, as themselves',
        new URL(page.url()).pathname === '/' && /^Welcome back/.test(await page.locator('h1').first().innerText()) && await bar.count() === 0, page.url());
} catch (err) {
    check(`threw: ${err.message}`, false);
    await shot('99-error').catch(() => {});
} finally {
    await cleared().catch(() => {});
    await db.collection('pricebars').deleteMany({symbol: {$in: symbols}}).catch(() => {});
    if (saved.length > 0) await db.collection('pricebars').insertMany(saved).catch(() => {});
    await mongo.close().catch(() => {});
    await browser.close();
}

summary('look');
