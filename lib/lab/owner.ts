// Who the app's owner is — its admin: the accounts whose email is listed in LAB_OWNER_EMAILS
// (comma-separated, compared lower-cased). The owner alone has the lab at /learn, both brains
// (/brain, /culture), the trading agent world (/agent-world and its office) and the strategies
// (/strategies): their nav entries, pages, widgets, chat tools, actions and enrolments.
// Pure, so the (root) layout, the pages, the actions and the jobs read one rule
// (lib/lab/owner-store.ts turns it into user ids for the reads that have no session). Unset means
// nobody: a deployment without the variable shows every account the games and none of those, and
// the lab's job spends nothing.

import {isVisitor} from "@/lib/visitor/visitor";

export const LAB_OWNER_ENV = 'LAB_OWNER_EMAILS';

type Env = Readonly<Record<string, string | undefined>>;

export const labOwnerEmails = (env: Env = process.env): string[] =>
    (env[LAB_OWNER_ENV] ?? '').split(',').map((email) => email.trim().toLowerCase()).filter((email) => email.length > 0);

export const isLabOwner = (email: string | null | undefined, env: Env = process.env): boolean =>
    typeof email === 'string' && email.trim().length > 0 && labOwnerEmails(env).includes(email.trim().toLowerCase());

export const labEnabled = (env: Env = process.env): boolean => labOwnerEmails(env).length > 0;

// Who is SHOWN the owner's parts: the owner, and a visitor taking a look round (lib/visitor/visitor.ts),
// whose pages have every section. For what a page draws and nothing else — an action, a job or a
// route that writes asks isLabOwner, which a visitor never passes.
export const seesOwnerParts = (user: {id: string; email: string}, env: Env = process.env): boolean =>
    isVisitor(user.id) || isLabOwner(user.email, env);
