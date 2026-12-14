import { ProductDemo } from "@/components/product-demo";

// The local prototype remains separate and never changes the backend cookie/identity.
export default async function SandboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <ProductDemo initialModule={typeof params.module === "string" ? params.module : "home"} sandbox />;
}
