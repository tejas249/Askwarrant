import { NextResponse } from "next/server";
import { endSession } from "@/lib/session";

export async function POST() {
  return endSession(NextResponse.json({ ok: true }));
}
