import {redirect} from "next/navigation";
import {getCurrentUserId} from "@/lib/auth/session";
import {setVisitorCookie} from "@/lib/visitor/cookie";
import {lookTarget} from "@/lib/visitor/door";
import {ensureSample} from "@/lib/visitor/sample-store";

export const runtime = 'nodejs';   // mongoose + better-auth need Node, not edge
export const dynamic = 'force-dynamic';

// "Take a look": the front page's first button, and a link that can be sent to anyone. It makes
// sure the sample account is there, hands the visitor their cookie and opens Home, or the page ?to=
// names (lib/visitor/door.ts). Someone already signed in goes to that page as themselves. A GET because it is a link; all it ever writes is the one
// sample (lib/visitor/sample-store.ts), and a sample that cannot be written never keeps anyone out.
export async function GET(request: Request) {
    if (!(await getCurrentUserId())) {
        await ensureSample().catch((error: unknown) => {
            console.error('The sample account could not be written:', error instanceof Error ? error.message : String(error));
        });
        await setVisitorCookie();
    }
    redirect(lookTarget(new URL(request.url).searchParams.get('to')));
}
