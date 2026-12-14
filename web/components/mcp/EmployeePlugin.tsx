import { Download, ExternalLink } from "lucide-react";
import { useI18n } from "../../i18n";
import { projectMcpUrl, siteHref } from "../../layout/navigation";
import { Copy } from "../common/Copy";

const install = "codex plugin marketplace add .\ncodex plugin add tovahive@tovahub";

export function EmployeePlugin({ slug }: { slug: string }) {
  const { t } = useI18n();
  const config = [
    "[mcp_servers.tovahive]",
    "url = " + JSON.stringify(projectMcpUrl(slug)),
    'bearer_token_env_var = "TOVAHIVE_EMPLOYEE_TOKEN"',
  ].join("\n");
  return (
    <section className="employee-plugin">
      <h3>{t.pluginTitle}</h3>
      <p>{t.pluginIntro}</p>
      <a className="btn" download href={siteHref + "assets/tovahive-codex.tar.gz"}>
        <Download size={16} aria-hidden="true" />{t.pluginDownload}
      </a>
      <ol>
        <li>
          {t.pluginInstall}
          <div className="mcp-address">
            <code>{install}</code>
            <Copy value={install} label={t.pluginInstall} />
          </div>
          <a className="text-btn" href="codex://plugins/install/tovahive?marketplace=tovahub">
            {t.pluginOpen} <ExternalLink size={14} aria-hidden="true" />
          </a>
        </li>
        <li>
          {t.pluginConfig}
          <div className="mcp-address">
            <code>{config}</code>
            <Copy value={config} label={t.pluginConfig} />
          </div>
        </li>
        <li>{t.pluginTrust}</li>
      </ol>
    </section>
  );
}
