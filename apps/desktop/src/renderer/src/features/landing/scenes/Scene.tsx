import { BoardScene } from "./BoardScene";
import { ChannelScene } from "./ChannelScene";
import { CompareScene } from "./CompareScene";
import { FlowScene } from "./FlowScene";
import { HeroScene } from "./HeroScene";
import { PhoneScene } from "./PhoneScene";
import { ReviewScene } from "./ReviewScene";
import { SwitchScene } from "./SwitchScene";
import { TeamScene } from "./TeamScene";

export const SCENES = { hero: HeroScene, flow: FlowScene, channel: ChannelScene, switch: SwitchScene, compare: CompareScene, team: TeamScene, review: ReviewScene, board: BoardScene, phone: PhoneScene };
export type SceneName = keyof typeof SCENES;

/** A scene's place in a page. The page carries its poster; `scenes-client.tsx` brings it to life there. */
export function Scene({ name }: { name: SceneName }) {
  const Drawn = SCENES[name];
  return <div className="scene" data-island={name}><Drawn /></div>;
}
