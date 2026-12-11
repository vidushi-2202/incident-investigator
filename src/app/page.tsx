import { Investigator } from "@/components/Investigator";
import { SCENARIOS } from "@/lib/data/scenarios";

export default function Page() {
  const scenarios = SCENARIOS.map((s) => ({ id: s.id, title: s.title, summary: s.summary, defaultAlert: s.defaultAlert }));
  return <Investigator scenarios={scenarios} />;
}
