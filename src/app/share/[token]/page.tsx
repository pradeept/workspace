import { Preview } from "@/component/sharing/Preview";
export default async function Share({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return <Preview token={(await params).token} />;
}
