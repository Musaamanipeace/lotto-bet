import { NextRequest, NextResponse } from 'next/server';
import { fetchResultsForDate, fetchResultsForDates } from '@/lib/resultsFetcher';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const datesParam = searchParams.get('dates');
    const date = searchParams.get('date') || undefined;

    if (datesParam) {
      const dateList = datesParam
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
      const data = await fetchResultsForDates(dateList);
      return NextResponse.json(data);
    }

    const data = await fetchResultsForDate(date);
    return NextResponse.json(data);
  } catch (error) {
    console.error('Failed to fetch match results:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to retrieve match results from credible sources at this time.',
      },
      { status: 500 }
    );
  }
}
