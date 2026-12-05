import { NextRequest, NextResponse } from 'next/server';
import { runInvestigation } from '@/modules/ai/agents/investigation-graph';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { tokenSymbol, tokenAddress, chainId = 1 } = body;

    if (!tokenSymbol || !tokenAddress) {
      return NextResponse.json(
        { error: 'tokenSymbol and tokenAddress are required' },
        { status: 400 }
      );
    }

    // Run investigation with specialized models
    const result = await runInvestigation(tokenSymbol, tokenAddress, chainId);

    return NextResponse.json(result);
  } catch (error) {
    console.error('Investigation API error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Investigation failed' },
      { status: 500 }
    );
  }
}
