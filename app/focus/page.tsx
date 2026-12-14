import type { Metadata } from "next";
import { FocusProduct } from "@/components/focus/focus-product";

export const metadata: Metadata = { title: "oHRiise — Focus" };

export default async function FocusPage({ searchParams }: PageProps<"/focus">) {
  const params = await searchParams;
  return <FocusProduct initialModule={typeof params.module === "string" ? params.module : "home"} />;
}
