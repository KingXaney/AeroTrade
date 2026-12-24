import Link from "next/link";
import SearchCommand from "@/components/shell/SearchCommand";
import UserDropdown from "@/components/shell/UserDropdown";
import MobileNav from "@/components/shell/MobileNav";
import type {NavBadges, NavDestination, NavSection} from "@/lib/shell/navigation";
import type {User} from '@/lib/auth/types';
import type {Stock} from '@/lib/stocks/types';
import type {TopicLink} from '@/lib/topics/types';

type HeaderProps = {
    user: User;
    initialStocks: Stock[];
    initialTopics: TopicLink[];
    navBadges: NavBadges;
    /** The audience's lists (navSectionsFor / navPagesFor): the drawer's rows and ⌘K's pages. */
    navSections?: readonly NavSection[];
    navPages?: readonly NavDestination[];
    /** The lab's owner (lib/lab/owner.ts): the account menu then offers the lab's layout, and ⌘K the owner's glossary terms. */
    owner?: boolean;
    /** Someone taking a look round (lib/visitor/visitor.ts): the account menu offers an account instead of one's own. */
    visitor?: boolean;
};

// The top bar: where you are (the logo), how to get anywhere (search) and who you are (the
// account menu). The sections live on the rail (components/shell/Rail.tsx) at lg and in the
// drawer below it; the bar repeats none of them. `.header-bar` (app/globals.css) centres the
// search in the bar from md, whatever the two sides' widths.
function Header({user, initialStocks, initialTopics, navBadges, navSections, navPages, owner = false, visitor = false}: HeaderProps) {
    return (
        <header className='header'>
            <div className='header-wrapper header-bar gap-3'>
                <div className="flex items-center gap-3 shrink-0">
                    <MobileNav badges={navBadges} sections={navSections} visitor={visitor}/>
                    <Link href="/" className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-brand-strong"
                              style={{ fontVariationSettings: "'FILL' 1" }}>
                            terminal
                        </span>
                        <span className="text-xl font-semibold tracking-tighter text-brand font-heading">
                            AeroTrade
                        </span>
                    </Link>
                </div>

                {/* The one search trigger, at every width: ⌘K is a keyboard's shortcut, and a
                    phone has none. */}
                <SearchCommand renderAs="text" label="Search stocks, topics and pages" initialStocks={initialStocks} initialTopics={initialTopics} pages={navPages} owner={owner}/>

                <div className="flex items-center gap-3 shrink-0">
                    <UserDropdown user={user} friendRequests={navBadges.friendRequests ?? 0} owner={owner} visitor={visitor}/>
                </div>
            </div>
        </header>
    )
}

export default Header
