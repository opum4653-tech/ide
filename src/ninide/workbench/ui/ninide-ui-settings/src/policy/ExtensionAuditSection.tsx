 






import { definePolicySection, type PolicySectionProps } from "./section-contract";
import { ExtensionAuditPanel } from "./ExtensionAuditPanel";

export const ExtensionAuditSection = definePolicySection(
  { id: "extension-audit", order: 60 },
  function ExtensionAuditSection(_props: PolicySectionProps) {
    return (
      <div className="policy-panel__section" data-testid="policy-section-extension-audit">
        {null}
        <ExtensionAuditPanel />
      </div>
    );
  },
);
