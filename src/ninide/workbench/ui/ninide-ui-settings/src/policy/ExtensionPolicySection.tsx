 





import { definePolicySection, type PolicySectionProps } from "./section-contract";
import { ExtensionPolicyEditor } from "./ExtensionPolicyEditor";

export const ExtensionPolicySection = definePolicySection(
  { id: "extension-policy", order: 50 },
  function ExtensionPolicySection({ onToast }: PolicySectionProps) {
    return (
      <div className="policy-panel__section" data-testid="policy-section-extension-policy">
        <div className="policy-panel__section-title">插件策略(Pi 扩展准入)</div>
        <ExtensionPolicyEditor onToast={onToast} />
      </div>
    );
  },
);
