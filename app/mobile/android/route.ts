import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  try {
    const apk = await readFile(join(process.cwd(), ".demo", "mobile-release", "oHRiise-mobile-demo.apk"));
    return new Response(apk, {
      headers: {
        "content-type": "application/vnd.android.package-archive",
        "content-disposition": 'attachment; filename="oHRiise-mobile-demo.apk"',
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return new Response("File APK chưa sẵn sàng.", { status: 404 });
  }
}
