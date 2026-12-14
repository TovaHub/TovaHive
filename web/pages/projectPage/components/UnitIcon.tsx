import { BookOpenText, ChartNoAxesCombined, ClipboardCheck, MessagesSquare, Network, PanelsTopLeft, Rocket, Search, UsersRound, Wrench } from "lucide-react";

const icons = new Map([
  ["buyers", MessagesSquare], ["columns", BookOpenText], ["distribution", Network],
  ["outcomes", ChartNoAxesCombined], ["tools", Wrench],
  ["launch-page", PanelsTopLeft], ["release", Rocket], ["research", Search],
  ["help", BookOpenText], ["quality", ClipboardCheck],
]);

export function UnitIcon({ name }: { name: string }) {
  const Icon = icons.get(name) || UsersRound;
  return <span className="unit-symbol" aria-hidden="true"><Icon size={20} strokeWidth={1.8} /></span>;
}
