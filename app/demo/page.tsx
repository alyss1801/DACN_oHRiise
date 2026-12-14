import { redirect } from "next/navigation";

export default async function DemoPage({ searchParams }: PageProps<"/demo">) {
  const params = await searchParams;
  const moduleId = typeof params.module === "string" ? params.module : "home";
  redirect(`/?module=${encodeURIComponent(moduleId === "iam" ? "access/assignments" : moduleId)}`);
}
