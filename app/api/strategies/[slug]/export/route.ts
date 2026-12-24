import {NextResponse} from "next/server";
import {getReader} from "@/lib/auth/session";
import {seesOwnerParts} from "@/lib/lab/owner";
import {getStrategyLedger} from "@/lib/strategies/page-store";
import {csvDownloadHeaders, tradesCsv, tradesCsvFilename} from "@/lib/trading/csv";
import {getEasternDateString} from "@/lib/dates";

// One quant strategy's live fills as a CSV download: its system account's current epoch, in
// the account export's columns (tradesCsv), named for the strategy and the Eastern date. The
// account belongs to the sentinel owner, so the account export's ownership check can never
// pass for it; whoever has the strategy pages may read these (lib/lab/owner.seesOwnerParts): the app's owner,
// and a visitor (lib/visitor/visitor.ts) — it reads and writes nothing.
export async function GET(_request: Request, {params}: {params: Promise<{slug: string}>}) {
    const reader = await getReader();
    if (!reader || !seesOwnerParts(reader)) {
        return NextResponse.json({error: 'Not authenticated'}, {status: 401});
    }

    const {slug} = await params;
    const ledger = await getStrategyLedger(slug);
    if (!ledger) {
        return NextResponse.json({error: 'Strategy not found'}, {status: 404});
    }

    return new NextResponse(tradesCsv(ledger.trades), {
        headers: csvDownloadHeaders(tradesCsvFilename(ledger.def.id, getEasternDateString())),
    });
}
