import Link from "next/link";
import {rowCard} from "@/components/primitives/RowCard";
import {TOUR} from "@/lib/learn/copy/look";

// Home's places to start for a visitor (lib/visitor/visitor.ts), where an account has its next step.
const VisitorTour = () => (
    <ul className="grid gap-2 sm:grid-cols-2" data-visitor-tour>
        {TOUR.map((stop) => (
            <li key={stop.href}>
                <Link href={stop.href} className={rowCard({interactive: true, className: 'flex h-full items-start gap-3'})}>
                    <span className="material-symbols-outlined text-xl text-brand" aria-hidden="true">{stop.icon}</span>
                    <span className="min-w-0">
                        <span className="block font-heading text-sm font-semibold text-fg">{stop.title}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{stop.body}</span>
                    </span>
                </Link>
            </li>
        ))}
    </ul>
);

export default VisitorTour;
