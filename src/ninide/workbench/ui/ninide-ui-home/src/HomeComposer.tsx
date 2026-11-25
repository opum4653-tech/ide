import { Composer } from "@ninide/ui-conversation";
import type { LucideIcon } from "lucide-react";

interface HomeComposerProps {
  sceneTag?: { label: string; icon: LucideIcon } | null;
  onClearSceneTag?: () => void;
  onSend: (text: string) => void;
}

export function HomeComposer({ sceneTag, onClearSceneTag, onSend }: HomeComposerProps) {
  return (
    <Composer
      streaming={false}
      onSend={onSend}
      onCancel={() => {}}
      sceneTag={sceneTag}
      onClearSceneTag={onClearSceneTag}
    />
  );
}
