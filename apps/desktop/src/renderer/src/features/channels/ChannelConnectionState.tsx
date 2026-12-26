import { createContext, useContext, useState, type ReactNode } from "react";
import { ChannelReactions } from "./channel-reactions";

const ReactionsContext = createContext(new ChannelReactions());
export function ChannelConnectionState({ children }: { children: ReactNode }) {
  const [reactions] = useState(() => new ChannelReactions());
  return <ReactionsContext.Provider value={reactions}>{children}</ReactionsContext.Provider>;
}
export function useChannelReactions() {
  return useContext(ReactionsContext);
}
