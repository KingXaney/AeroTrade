import {redirect} from "next/navigation";
import {clearVisitorCookie} from "@/lib/visitor/cookie";

export const dynamic = 'force-dynamic';

// The way out of a look round: the cookie goes, and the front page is back at "/".
export async function GET() {
    await clearVisitorCookie();
    redirect('/');
}
