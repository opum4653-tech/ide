 








import { FilePreview } from "@ninide/ui-workbench";
import type { MessagePartRenderProps } from "./registry-defaults";

function toPreviewDataUrl(mediaType: string, data: string): string {
  if (data.startsWith("data:")) return data;
  return `data:${mediaType || "application/octet-stream"};base64,${data}`;
}

export function FileMessagePart(props: MessagePartRenderProps) {
  if (props.part.kind !== "file") return null;
  const p = props.part;
  return (
    <FilePreview
      filename={p.name || "attachment"}
      content={toPreviewDataUrl(p.mediaType, p.data)}
    />
  );
}
