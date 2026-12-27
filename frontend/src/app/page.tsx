import { Simulator } from "@/components/Simulator";
import { facts } from "@/lib/facts";

export default function Page() {
  return <Simulator facts={facts()} />;
}
