import { connection } from "next/server";
import { errorResponse, json } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function GET() {
  await connection();
  try {
    return json(await rpc("ss_public_info"));
  } catch (e) {
    return errorResponse(e);
  }
}
