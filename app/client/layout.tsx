import { exigerClient } from "@/lib/session";
import Coquille from "@/components/Coquille";
import Buddy from "@/components/Buddy";
import BandeauDemo from "@/components/BandeauDemo";
import { estSessionDemo } from "@/lib/demo";
import BandeauIntervention from "@/components/BandeauIntervention";

export const dynamic = "force-dynamic";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await exigerClient();
  return (
    <>
      <BandeauIntervention />
      {estSessionDemo(session) && <BandeauDemo />}
      <Coquille session={session}>{children}</Coquille>
      <Buddy role="CLIENT" />
    </>
  );
}
