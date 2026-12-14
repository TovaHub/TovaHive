import {
  Bird, Bot, Cat, Fish, Flame, Flower2, Gem, Leaf, Moon, Mountain, Orbit, Rabbit,
  Rocket, Star, Sun, type LucideIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import type { AvatarId } from "../../../shared/staff";

const symbols: Record<AvatarId, [LucideIcon, string]> = {
  bot: [Bot, "#3264c4"], cat: [Cat, "#ad6026"], bird: [Bird, "#08788c"],
  rabbit: [Rabbit, "#ae4979"], fish: [Fish, "#226ba1"], rocket: [Rocket, "#6650be"],
  orbit: [Orbit, "#4959bd"], sun: [Sun, "#ab650a"], moon: [Moon, "#7256a1"],
  star: [Star, "#b24852"], flower: [Flower2, "#a53e75"], leaf: [Leaf, "#29724e"],
  mountain: [Mountain, "#266d76"], flame: [Flame, "#bf4625"], gem: [Gem, "#804eac"],
};

export function Identity({ name, avatar }: { name: string; avatar?: AvatarId }) {
  if (avatar && Object.hasOwn(symbols, avatar)) {
    const [Icon, color] = symbols[avatar];
    return (
      <span className="avatar avatar-symbol" aria-hidden="true" style={{ "--symbol-color": color } as CSSProperties}>
        <Icon size="62%" strokeWidth={2.1} />
      </span>
    );
  }
  const tone = Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
  return (
    <span className={"avatar tone-" + tone} aria-hidden="true">
      {Array.from(name.trim())[0]?.toUpperCase()}
    </span>
  );
}
