import { NextRequest, NextResponse } from "next/server";

import { fetchExpenses, fetchFinanceMonths } from "@/lib/admin/finance";
import { financeCsv } from "@/lib/admin/finance-csv";
import { parseMonth } from "@/lib/admin/finance-rows";
import { getAdminSession } from "@/lib/admin/session";
import { friendlyAdminError } from "@/lib/friendly-error";

/** One month of finance as CSV (F7.9). */
export async function GET(request: NextRequest) {
  if (!(await getAdminSession())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const month = parseMonth(request.nextUrl.searchParams.get("month") ?? undefined);
  try {
    const [months, expenses] = await Promise.all([fetchFinanceMonths(month), fetchExpenses(month)]);
    return new NextResponse(financeCsv(months.at(-1)!, expenses), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="norte-finance-${month.slice(0, 7)}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: friendlyAdminError(e, "We couldn't make the file. Please try again.") },
      { status: 502 },
    );
  }
}
