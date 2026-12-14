import type { Metadata } from "next";
import { ProductDemo } from "@/components/product-demo";
import "./mobile-workspace.css";

export const metadata: Metadata = { title: "oHRiise Mobile" };

export default async function MobilePage({ searchParams }: PageProps<"/mobile">) {
  const { module } = await searchParams;
  return <ProductDemo initialModule={typeof module === "string" ? module : "home"} mobileDemo />;
}
