import Link from "next/link";
import {actionButton} from "@/components/primitives/ActionButton";
import {LOOK_COPY} from "@/lib/learn/copy/look";

// Above every page a visitor opens (lib/visitor/visitor.ts): what this is, that nothing is saved, and
// the two ways on. Leave is a plain link, not next/link: a prefetch of /look/leave would end the
// visit on sight.
const VisitorBar = () => (
    <aside aria-label={LOOK_COPY.barLabel} data-visitor-bar
           className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-strong/20 pb-3">
        <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-fg-muted">
            <strong className="font-semibold text-fg">{LOOK_COPY.barTitle}</strong> {LOOK_COPY.barBody}
        </p>
        <div className="flex items-center gap-2">
            <Link href="/sign-up" className={actionButton({size: 'xs'})}>{LOOK_COPY.signUp}</Link>
            <a href="/look/leave" className={actionButton({variant: 'secondary', size: 'xs'})} data-visitor-leave>{LOOK_COPY.leave}</a>
        </div>
    </aside>
);

export default VisitorBar;
