import * as cdk from "aws-cdk-lib";
import * as route53 from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";
import { PhilosophyTable } from "./constructs/table";
import { PhilosophyBudget } from "./constructs/budget";
import { PhilosophySecrets } from "./constructs/secrets";
import { PhilosophyAuth } from "./constructs/auth";
import { PhilosophyApi } from "./constructs/api";
import { MediaBucket } from "./constructs/media-bucket";
import { CollationJob } from "./constructs/collation-job";
import { MeetingReminderJob } from "./constructs/meeting-reminder-job";
import { WebFrontend } from "./constructs/web-frontend";

const NOTIFICATION_EMAIL = "you@example.com";

// Must be globally unique across all of Cognito in this region.
// Must match mobile/capacitor.config.ts's appId (the app's URL scheme) and
// web/src/lib/native.ts's NATIVE_CALLBACK_URL.
const NATIVE_APP_CALLBACK_URL = "club.practicalphilosophy.app://callback";

const COGNITO_DOMAIN_PREFIX = "practical-philosophy";

// The app's own subdomain. practicalphilosophy.club itself (registered at
// Namecheap) stays on Cloudflare DNS with the WordPress site and Zoho
// email; only this subdomain is delegated here, via NS records in
// Cloudflare pointing at this hosted zone's nameservers (the
// AppZoneNameServers output).
const APP_DOMAIN = "app.practicalphilosophy.club";

export class PhilosophyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    cdk.Tags.of(this).add("Project", "arc-philosophy");

    // Chicken-and-egg: the Cognito OAuth callback URL wants the web app's
    // CloudFront domain, but that domain doesn't exist until WebFrontend is
    // deployed once. First deploy with the localhost default (for local
    // dev against a deployed backend); after it finishes, redeploy with
    // `cdk deploy --context webCallbackUrl=https://<WebUrl output>/callback`
    // to point Cognito at the real deployed frontend.
    const webCallbackUrl =
      (this.node.tryGetContext("webCallbackUrl") as string | undefined) ??
      "http://localhost:5173/callback";
    const googleClientId =
      (this.node.tryGetContext("googleClientId") as string | undefined) ??
      "REPLACE_ME_GOOGLE_CLIENT_ID";

    const appZone = new route53.PublicHostedZone(this, "AppZone", { zoneName: APP_DOMAIN });

    const { table } = new PhilosophyTable(this, "Table");
    const secrets = new PhilosophySecrets(this, "Secrets");
    new PhilosophyBudget(this, "Budget", { emailAddress: NOTIFICATION_EMAIL });

    const auth = new PhilosophyAuth(this, "Auth", {
      googleClientId,
      googleClientSecretValue: secrets.googleClientSecret.secretValue,
      domainPrefix: COGNITO_DOMAIN_PREFIX,
      // NATIVE_APP_CALLBACK_URL: the iOS/Android apps (mobile/) sign in to
      // Google in the system browser - Google refuses embedded web views -
      // which hands the result back to the app through this URL scheme.
      callbackUrls: [webCallbackUrl, "http://localhost:5173/callback", NATIVE_APP_CALLBACK_URL],
      logoutUrls: [webCallbackUrl, "http://localhost:5173/callback", NATIVE_APP_CALLBACK_URL],
    });

    const media = new MediaBucket(this, "Media");

    const api = new PhilosophyApi(this, "Api", {
      table,
      userPool: auth.userPool,
      userPoolClient: auth.userPoolClient,
      testUserPoolClient: auth.testClient,
      mediaBucket: media.bucket,
      mediaDistribution: media.distribution,
    });

    new CollationJob(this, "CollationJob", { table });
    const reminderJob = new MeetingReminderJob(this, "MeetingReminderJob", { table });

    const web = new WebFrontend(this, "WebFrontend", {
      apiUrl: api.api.apiEndpoint,
      userPoolId: auth.userPool.userPoolId,
      userPoolClientId: auth.userPoolClient.userPoolClientId,
      cognitoDomain: `${COGNITO_DOMAIN_PREFIX}.auth.${this.region}.amazoncognito.com`,
      region: this.region,
    });

    // Lets api/src/chapters/og-snapshot.ts read WebFrontend's index.html
    // template and write a per-chapter Open Graph snapshot back into the
    // same bucket, so a chapter link shared on WhatsApp/etc. gets a real
    // title/description/photo preview - see that file's header comment.
    web.bucket.grantReadWrite(api.handlerFn);
    api.handlerFn.addEnvironment("WEB_BUCKET_NAME", web.bucket.bucketName);
    api.handlerFn.addEnvironment("WEB_URL", `https://${web.distribution.distributionDomainName}`);
    // Mobile push notifications (api/src/push/send.ts) - both Lambdas that
    // create notifications push them to the recipient's phones.
    for (const fn of [api.handlerFn, reminderJob.fn]) {
      secrets.pushCredentials.grantRead(fn);
      fn.addEnvironment("PUSH_SECRET_ARN", secrets.pushCredentials.secretArn);
    }

    // Same for meeting link previews (api/src/meetings/og-snapshot.ts),
    // which the reminder job also refreshes daily and Sunday evening.
    web.bucket.grantReadWrite(reminderJob.fn);
    reminderJob.fn.addEnvironment("WEB_BUCKET_NAME", web.bucket.bucketName);
    reminderJob.fn.addEnvironment("WEB_URL", `https://${web.distribution.distributionDomainName}`);

    new cdk.CfnOutput(this, "ApiUrl", { value: api.api.apiEndpoint });
    new cdk.CfnOutput(this, "TableName", { value: table.tableName });
    new cdk.CfnOutput(this, "WebUrl", {
      value: `https://${web.distribution.distributionDomainName}`,
    });
    new cdk.CfnOutput(this, "UserPoolId", { value: auth.userPool.userPoolId });
    new cdk.CfnOutput(this, "UserPoolClientId", { value: auth.userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, "TestClientId", { value: auth.testClient.userPoolClientId });
    new cdk.CfnOutput(this, "CognitoDomain", {
      value: `${COGNITO_DOMAIN_PREFIX}.auth.${this.region}.amazoncognito.com`,
    });
    new cdk.CfnOutput(this, "MediaDomain", {
      value: media.distribution.distributionDomainName,
    });
    new cdk.CfnOutput(this, "AppZoneNameServers", {
      value: cdk.Fn.join(" ", appZone.hostedZoneNameServers ?? []),
    });
  }
}
