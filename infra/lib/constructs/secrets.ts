import * as cdk from "aws-cdk-lib";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";

// Placeholder only - the real Google OAuth client secret is populated
// manually via the AWS Console after both (a) this stack is deployed and
// (b) a Google Cloud OAuth client has been created for this app (see
// docs/PLAN.md's Open Questions / Auth section - that Google Cloud Console
// step is a prerequisite this repo can't automate). Never passes through
// shell history or a chat transcript.
export class PhilosophySecrets extends Construct {
  public readonly googleClientSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.googleClientSecret = new secretsmanager.Secret(this, "GoogleClientSecret", {
      secretName: "philosophy/google-oauth-client-secret",
      secretStringValue: cdk.SecretValue.unsafePlainText("REPLACE_ME_GOOGLE_CLIENT_SECRET"),
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
  }
}
