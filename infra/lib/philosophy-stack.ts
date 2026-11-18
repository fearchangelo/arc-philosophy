import * as cdk from "aws-cdk-lib";
import type * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as route53Targets from "aws-cdk-lib/aws-route53-targets";
import type { Construct } from "constructs";
import { PhilosophyTable } from "./constructs/table";
import { Alerts } from "./constructs/alerts";
import { PhilosophyBudget } from "./constructs/budget";
import { PhilosophySecrets } from "./constructs/secrets";
import { PhilosophyAuth } from "./constructs/auth";
import { PhilosophyApi } from "./constructs/api";
import { MediaBucket } from "./constructs/media-bucket";
import { CollationJob } from "./constructs/collation-job";
import { MeetingReminderJob } from "./constructs/meeting-reminder-job";
import { WebFrontend } from "./constructs/web-frontend";
import { APP_DOMAIN } from "./cert-stack";

// Must be globally unique across all of Cognito in this region.
// Must match mobile/capacitor.config.ts's appId (the app's URL scheme) and
// web/src/lib/native.ts's NATIVE_CALLBACK_URL.
const NATIVE_APP_CALLBACK_URL = "club.practicalphilosophy.app://callback";

const COGNITO_DOMAIN_PREFIX = "practical-philosophy";

const APP_URL = `https://${APP_DOMAIN}`;

export interface PhilosophyStackProps extends cdk.StackProps {
  // For APP_DOMAIN, from CertStack (us-east-1, as CloudFront requires).
  appCertificate: acm.ICertificate;
}

export class PhilosophyStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: PhilosophyStackProps) {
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

    // From infra/cdk.context.json (gitignored) or `--context`, so a real
    // address stays out of the repo. Required: an empty value would quietly
    // drop the alarm and budget subscriptions.
    const notificationEmail = this.node.tryGetContext("notificationEmail") as string | undefined;
    if (!notificationEmail) {
      throw new Error(
        'Set "notificationEmail" in infra/cdk.context.json, or pass --context notificationEmail=...',
      );
    }

    const alerts = new Alerts(this, "Alerts", { emailAddress: notificationEmail });

    const { table } = new PhilosophyTable(this, "Table");
    const secrets = new PhilosophySecrets(this, "Secrets");
    new PhilosophyBudget(this, "Budget", { emailAddress: notificationEmail });

    const auth = new PhilosophyAuth(this, "Auth", {
      googleClientId,
      googleClientSecretValue: secrets.googleClientSecret.secretValue,
      domainPrefix: COGNITO_DOMAIN_PREFIX,
      // NATIVE_APP_CALLBACK_URL: the iOS/Android apps (mobile/) sign in to
      // Google in the system browser - Google refuses embedded web views -
      // which hands the result back to the app through this URL scheme.
      // webCallbackUrl (the bare CloudFront domain) stays registered so
      // old links and bookmarks to it can still sign in.
      callbackUrls: [
        `${APP_URL}/callback`,
        webCallbackUrl,
        "http://localhost:5173/callback",
        NATIVE_APP_CALLBACK_URL,
      ],
      logoutUrls: [
        `${APP_URL}/callback`,
        webCallbackUrl,
        "http://localhost:5173/callback",
        NATIVE_APP_CALLBACK_URL,
      ],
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

    const collationJob = new CollationJob(this, "CollationJob", { table });
    const reminderJob = new MeetingReminderJob(this, "MeetingReminderJob", { table });

    const web = new WebFrontend(this, "WebFrontend", {
      apiUrl: api.api.apiEndpoint,
      userPoolId: auth.userPool.userPoolId,
      userPoolClientId: auth.userPoolClient.userPoolClientId,
      cognitoDomain: `${COGNITO_DOMAIN_PREFIX}.auth.${this.region}.amazoncognito.com`,
      region: this.region,
      domainName: APP_DOMAIN,
      certificate: props.appCertificate,
      mediaUploadHost: media.bucket.bucketRegionalDomainName,
    });

    // "Something is failing" emails - API 5xx and every Lambda's errors.
    // The API alarm tolerates small bursts: a few stray 5xx in a window are
    // routine (at most 5 per 5 minutes in Nov 2026) and alarming on the
    // first one flapped ALARM/OK several times a day. 10 still catches an
    // actual outage.
    alerts.alarmOnMetric(
      api.api.metricServerError({ period: cdk.Duration.minutes(5), statistic: "sum" }),
      "ApiServerErrors",
      "The API returned 10+ 5xx responses in the last 5 minutes",
      10,
    );
    alerts.alarmOnErrors(api.handlerFn, "ApiHandlerErrors", "The API handler Lambda failed");
    alerts.alarmOnErrors(
      api.startPhoneSignInFn,
      "StartPhoneSignInErrors",
      "The phone sign-in bootstrap Lambda failed",
    );
    alerts.alarmOnErrors(
      api.startAppleSignInFn,
      "StartAppleSignInErrors",
      "The Sign in with Apple bootstrap Lambda failed",
    );
    auth.triggerFns.forEach((fn, i) =>
      alerts.alarmOnErrors(fn, `AuthTrigger${i}Errors`, "A Cognito custom-auth trigger failed"),
    );
    alerts.alarmOnErrors(reminderJob.fn, "ReminderJobErrors", "The meeting reminder job failed");
    alerts.alarmOnErrors(collationJob.fn, "CollationJobErrors", "The weekly collation job failed");

    // Alias (not CNAME) record: Route 53 doesn't charge for alias queries
    // to CloudFront.
    new route53.ARecord(this, "AppAliasRecord", {
      zone: appZone,
      target: route53.RecordTarget.fromAlias(new route53Targets.CloudFrontTarget(web.distribution)),
    });

    // Lets api/src/chapters/og-snapshot.ts read WebFrontend's index.html
    // template and write a per-chapter Open Graph snapshot back into the
    // same bucket, so a chapter link shared on WhatsApp/etc. gets a real
    // title/description/photo preview - see that file's header comment.
    web.bucket.grantReadWrite(api.handlerFn);
    api.handlerFn.addEnvironment("WEB_BUCKET_NAME", web.bucket.bucketName);
    api.handlerFn.addEnvironment("WEB_URL", APP_URL);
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
    reminderJob.fn.addEnvironment("WEB_URL", APP_URL);

    new cdk.CfnOutput(this, "ApiUrl", { value: api.api.apiEndpoint });
    new cdk.CfnOutput(this, "TableName", { value: table.tableName });
    new cdk.CfnOutput(this, "WebUrl", { value: APP_URL });
    new cdk.CfnOutput(this, "CloudFrontUrl", {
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
