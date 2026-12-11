import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";

// The app's own subdomain. practicalphilosophy.club itself (registered at
// Namecheap) stays on Cloudflare DNS with the WordPress site and Zoho
// email; only this subdomain is delegated to Route 53, via NS records in
// Cloudflare pointing at PhilosophyStack's AppZone nameservers (the
// AppZoneNameServers output).
export const APP_DOMAIN = "app.practicalphilosophy.club";

// PhilosophyStack's AppZone, imported by ID rather than passed in: this
// stack has to deploy before PhilosophyStack (which needs the
// certificate), so a reference the other way would be a cycle. The zone
// can't move here either - recreating it would change its nameservers
// and break the Cloudflare delegation. Its ID comes from
// infra/cdk.context.json (gitignored) or `--context appZoneId=...`, so the
// real value stays out of the repo.

// CloudFront only accepts ACM certificates from us-east-1, while the rest
// of the app lives in ca-central-1 - hence a stack of its own.
export class CertStack extends cdk.Stack {
  public readonly certificate: acm.Certificate;

  constructor(scope: Construct, id: string, props: cdk.StackProps) {
    super(scope, id, props);

    cdk.Tags.of(this).add("Project", "arc-philosophy");

    const appZoneId = this.node.tryGetContext("appZoneId") as string | undefined;
    if (!appZoneId) {
      throw new Error('Set "appZoneId" in infra/cdk.context.json, or pass --context appZoneId=...');
    }

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, "AppZone", {
      hostedZoneId: appZoneId,
      zoneName: APP_DOMAIN,
    });

    this.certificate = new acm.Certificate(this, "AppCertificate", {
      domainName: APP_DOMAIN,
      validation: acm.CertificateValidation.fromDns(zone),
    });
  }
}
