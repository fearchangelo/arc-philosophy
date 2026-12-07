import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import { Construct } from "constructs";
import { lambdaLogGroup } from "./alerts";

export interface PhilosophyApiProps {
  table: dynamodb.Table;
  userPool: cognito.UserPool;
  userPoolClient: cognito.UserPoolClient;
  /** Also accepted by the authorizer so e2e/ (Playwright) can call the real API - see auth.ts's testClient. */
  testUserPoolClient: cognito.UserPoolClient;
  mediaBucket: s3.Bucket;
  mediaDistribution: cloudfront.Distribution;
}

// One Lambda behind an HTTP API (Cognito JWT authorizer), routed internally
// by `event.routeKey` (see api/src/http/handler.ts) - mirrors
// arc-personal-assistant's CrudApi/CrudHandler shape. Short-polling chat
// (GET .../messages) is just another route here, deliberately not a
// WebSocket API - see docs/PLAN.md's Stack section.
export class PhilosophyApi extends Construct {
  public readonly api: apigwv2.HttpApi;
  // Exposed so philosophy-stack.ts can grant it access to the web bucket
  // and add the WEB_BUCKET_NAME/WEB_URL env vars once WebFrontend exists
  // (og-snapshot.ts) - WebFrontend is built after this construct (it needs
  // api.apiEndpoint), so that wiring can't happen inside this constructor.
  public readonly handlerFn: lambdaNode.NodejsFunction;
  public readonly startPhoneSignInFn: lambdaNode.NodejsFunction;
  public readonly startAppleSignInFn: lambdaNode.NodejsFunction;

  constructor(scope: Construct, id: string, props: PhilosophyApiProps) {
    super(scope, id);

    const fn = new lambdaNode.NodejsFunction(this, "Handler", {
      entry: path.join(__dirname, "../../../api/src/http/handler.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      memorySize: 256,
      // Room for a big group's announcement (inbox/send.ts's fan-out),
      // still under API Gateway's own 30s limit.
      timeout: cdk.Duration.seconds(29),
      logGroup: lambdaLogGroup(this, "HandlerLogs"),
      environment: {
        TABLE_NAME: props.table.tableName,
        USER_POOL_ID: props.userPool.userPoolId,
        // Mirrors the HttpUserPoolAuthorizer's own userPoolClients below -
        // needed so the Lambda can verify a Bearer token itself on routes
        // that have no authorizer attached at all (see optional-claims.ts).
        USER_POOL_CLIENT_IDS: [
          props.userPoolClient.userPoolClientId,
          props.testUserPoolClient.userPoolClientId,
        ].join(","),
        MEDIA_BUCKET: props.mediaBucket.bucketName,
        MEDIA_DOMAIN: props.mediaDistribution.distributionDomainName,
      },
    });
    this.handlerFn = fn;
    props.table.grantReadWriteData(fn);
    props.mediaBucket.grantPut(fn);
    // Account deletion removes the person's profile pictures (api/src/
    // media/presign.ts's deleteProfilePhotos) - listing and deleting only
    // under profiles/.
    props.mediaBucket.grantRead(fn, "profiles/*");
    props.mediaBucket.grantDelete(fn, "profiles/*");
    // Admin-only lookup so a Leader can be appointed by email instead of by
    // raw Cognito `sub`, plus the User Management screen's list-all-users
    // and grant/revoke-Admin actions (api/src/admin/users-repo.ts).
    fn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "cognito-idp:ListUsers",
          "cognito-idp:ListUsersInGroup",
          "cognito-idp:AdminAddUserToGroup",
          "cognito-idp:AdminRemoveUserFromGroup",
          // Account deletion (api/src/privacy/personal-data.ts).
          "cognito-idp:AdminDeleteUser",
        ],
        resources: [props.userPool.userPoolArn],
      }),
    );

    // Also unauthenticated: Sign in with Apple's bootstrap step (api/src/
    // auth/start-apple-signin.ts) - checks the Apple identity token, then
    // finds or creates the Cognito user before the app runs CUSTOM_AUTH.
    const startAppleSignInFn = new lambdaNode.NodejsFunction(this, "StartAppleSignIn", {
      entry: path.join(__dirname, "../../../api/src/auth/start-apple-signin.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      logGroup: lambdaLogGroup(this, "StartAppleSignInLogs"),
      environment: {
        USER_POOL_ID: props.userPool.userPoolId,
        TABLE_NAME: props.table.tableName,
      },
    });
    this.startAppleSignInFn = startAppleSignInFn;
    props.table.grantReadWriteData(startAppleSignInFn); // per-IP rate limit
    startAppleSignInFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "cognito-idp:ListUsers",
          "cognito-idp:AdminCreateUser",
          "cognito-idp:AdminSetUserPassword",
        ],
        resources: [props.userPool.userPoolArn],
      }),
    );

    const authorizer = new authorizers.HttpUserPoolAuthorizer("Authorizer", props.userPool, {
      userPoolClients: [props.userPoolClient, props.testUserPoolClient],
    });

    // Deliberately unauthenticated (no `authorizer` below) - it's the
    // pre-login bootstrap step for phone/OTP sign-in (api/src/auth/start-
    // phone-signin.ts), called before the browser has any token at all.
    // Phone sign-in is DISABLED for now: see PHONE_SIGNIN_ENABLED below.
    const startPhoneSignInFn = new lambdaNode.NodejsFunction(this, "StartPhoneSignIn", {
      entry: path.join(__dirname, "../../../api/src/auth/start-phone-signin.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      logGroup: lambdaLogGroup(this, "StartPhoneSignInLogs"),
      environment: {
        USER_POOL_ID: props.userPool.userPoolId,
        TABLE_NAME: props.table.tableName,
        // Phone sign-in is disabled for now (start-phone-signin.ts's kill
        // switch) - set to "true" and redeploy to turn it back on, along
        // with web/src/lib/phone-auth.ts's PHONE_SIGNIN_ENABLED.
        PHONE_SIGNIN_ENABLED: "false",
      },
    });
    // Per-phone/per-IP rate limiting (auth/rate-limit.ts) - this is an
    // unauthenticated, public endpoint that gates the one AWS-billed side
    // effect (an SMS) a signed-out caller can trigger, so it needs its own
    // write access rather than piggybacking on the main handler's grant.
    this.startPhoneSignInFn = startPhoneSignInFn;
    props.table.grantReadWriteData(startPhoneSignInFn);
    startPhoneSignInFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: [
          "cognito-idp:ListUsers",
          "cognito-idp:AdminCreateUser",
          "cognito-idp:AdminSetUserPassword",
        ],
        resources: [props.userPool.userPoolArn],
      }),
    );

    this.api = new apigwv2.HttpApi(this, "Api", {
      // Deliberately "*" - not an oversight. The iOS app's origin is
      // capacitor://localhost, and API Gateway refuses that as a CORS
      // origin ("Invalid format for origin capacitor://localhost", a real
      // failed deploy on 2026-11-05), so an allow-list can't include the
      // app. The scheme can't be changed either: WKWebView won't hand
      // http/https to a custom handler, so Capacitor ignores
      // iosScheme "https". Bearer tokens, not cookies, so "*" is not a
      // CSRF hole - the alternatives (CORS from the Lambda, or native
      // fetch in the apps) are in docs/DECISION-SPIKES.md item 3.
      corsPreflight: {
        allowOrigins: ["*"],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.DELETE,
        ],
        allowHeaders: ["authorization", "content-type"],
      },
    });

    // scopePermissionToRoute: false - the default (true) adds a distinct
    // AWS::Lambda::Permission statement per route/method, scoped to that
    // route's own SourceArn. With ~40 routes on one Lambda, that blew
    // through Lambda's 20KB resource-policy size limit (a real deploy
    // failure: "final policy size (20614) is bigger than the limit
    // (20480)"). false collapses every route onto a single wildcard
    // ("*/*/*") permission statement instead - functionally identical
    // (this Lambda is only ever invoked via this API anyway), and CDK
    // dedupes it across all `addRoutes` calls that share this integration.
    const integration = new integrations.HttpLambdaIntegration("Integration", fn, {
      scopePermissionToRoute: false,
    });

    const routes: Array<{ path: string; methods: apigwv2.HttpMethod[] }> = [
      { path: "/chapters", methods: [apigwv2.HttpMethod.POST] },
      { path: "/chapters/photo-upload-url", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/chapters/{chapterId}/photo-upload-url", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/membership",
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      },
      { path: "/me/leaderships", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/pending-reports", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/pending-reviews", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/data-export", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/account", methods: [apigwv2.HttpMethod.DELETE] },
      {
        path: "/me/devices",
        methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      },
      { path: "/me/onboarding-complete", methods: [apigwv2.HttpMethod.POST] },
      { path: "/me/intro-seen", methods: [apigwv2.HttpMethod.POST] },
      { path: "/me/inbox", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/inbox/{threadId}", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/inbox/{threadId}/messages", methods: [apigwv2.HttpMethod.POST] },
      {
        path: "/me/inbox/{threadId}/messages/{messageId}",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      { path: "/chapters/{chapterId}/facilitator-messages", methods: [apigwv2.HttpMethod.POST] },
      { path: "/chapters/{chapterId}/announcements", methods: [apigwv2.HttpMethod.POST] },
      { path: "/me/memberships", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/profile", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.PUT] },
      { path: "/me/profile/photo-upload-url", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/notifications", methods: [apigwv2.HttpMethod.GET] },
      { path: "/me/notifications/{id}/read", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/me/notifications/{id}", methods: [apigwv2.HttpMethod.DELETE] },
      { path: "/chapters/{chapterId}/members", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/facilitators", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/leaders/{userId}",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/chapters/{chapterId}/messages",
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/messages/{messageId}",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      { path: "/chapters/{chapterId}/mode", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/chapters/{chapterId}/status", methods: [apigwv2.HttpMethod.PUT] },
      {
        path: "/chapters/{chapterId}/members/{userId}/mute",
        methods: [apigwv2.HttpMethod.PUT],
      },
      {
        path: "/chapters/{chapterId}/members/{userId}/ban",
        methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      },
      { path: "/chapters/{chapterId}/banned", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/reports",
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/reports/{id}/resolve",
        methods: [apigwv2.HttpMethod.PUT],
      },
      { path: "/chapters/{chapterId}/self-mute", methods: [apigwv2.HttpMethod.PUT] },
      {
        path: "/chapters/{chapterId}/recurrence",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      { path: "/chapters/{chapterId}/meetings", methods: [apigwv2.HttpMethod.POST] },
      { path: "/chapters/{chapterId}/meetings/past", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/meetings/{date}",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/review",
        methods: [apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/review/dismiss",
        methods: [apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/rsvp",
        methods: [apigwv2.HttpMethod.POST, apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/rsvps",
        methods: [apigwv2.HttpMethod.GET],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/attendance",
        methods: [apigwv2.HttpMethod.PUT],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/rsvp-queue",
        methods: [apigwv2.HttpMethod.GET],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/waitlist/{userId}/promote",
        methods: [apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/rsvps/{userId}",
        methods: [apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/rsvps/{userId}/waitlist",
        methods: [apigwv2.HttpMethod.POST],
      },
      { path: "/chapters/{chapterId}/meetings/{date}/check-in", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/meetings/{date}/check-in/{userId}",
        methods: [apigwv2.HttpMethod.PUT],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/check-in/finish",
        methods: [apigwv2.HttpMethod.POST],
      },
      { path: "/chapters/{chapterId}/rsvp-report", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/rsvp-export", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/chapters/{chapterId}/members/{userId}/rsvp-history",
        methods: [apigwv2.HttpMethod.GET],
      },
      { path: "/chapters/{chapterId}/members/{userId}/note", methods: [apigwv2.HttpMethod.PUT] },
      {
        path: "/chapters/{chapterId}/locations",
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST],
      },
      {
        path: "/chapters/{chapterId}/locations/{locationId}",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/chapters/{chapterId}/meetings/{date}/photo-upload-url",
        methods: [apigwv2.HttpMethod.GET],
      },
      { path: "/admin/weekly-topic", methods: [apigwv2.HttpMethod.POST] },
      {
        path: "/admin/weekly-topic/photo-upload-url",
        methods: [apigwv2.HttpMethod.GET],
      },
      { path: "/topic-catalog", methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.POST] },
      { path: "/topic-catalog/{slug}", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/topic-catalog/photo-upload-url", methods: [apigwv2.HttpMethod.GET] },
      { path: "/admin/feature-flags", methods: [apigwv2.HttpMethod.PUT] },
      { path: "/topic-suggestions", methods: [apigwv2.HttpMethod.POST] },
      { path: "/admin/topic-suggestions", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/admin/topic-suggestions/{id}/approve",
        methods: [apigwv2.HttpMethod.PUT],
      },
      {
        path: "/admin/topic-suggestions/{id}/reject",
        methods: [apigwv2.HttpMethod.PUT],
      },
      { path: "/admin/analytics", methods: [apigwv2.HttpMethod.GET] },
      { path: "/admin/meetings", methods: [apigwv2.HttpMethod.GET] },
      { path: "/admin/meetings/delete", methods: [apigwv2.HttpMethod.POST] },
      { path: "/admin/meetings/cancel", methods: [apigwv2.HttpMethod.POST] },
      { path: "/admin/collations/{weekId}", methods: [apigwv2.HttpMethod.GET] },
      { path: "/admin/collations/generate", methods: [apigwv2.HttpMethod.POST] },
      { path: "/admin/audit-log", methods: [apigwv2.HttpMethod.GET] },
      { path: "/admin/users", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/admin/users/{sub}",
        methods: [apigwv2.HttpMethod.GET, apigwv2.HttpMethod.DELETE],
      },
      { path: "/admin/users/{sub}/data-export", methods: [apigwv2.HttpMethod.GET] },
      {
        path: "/admin/users/{sub}/admin",
        methods: [apigwv2.HttpMethod.PUT, apigwv2.HttpMethod.DELETE],
      },
      {
        path: "/admin/users/{sub}/test-new-user",
        methods: [apigwv2.HttpMethod.PUT],
      },
      { path: "/geocode", methods: [apigwv2.HttpMethod.GET] },
    ];

    for (const route of routes) {
      this.api.addRoutes({ path: route.path, methods: route.methods, integration, authorizer });
    }

    // Deliberately unauthenticated GETs - browsing a group/meeting page
    // and sharing its link needs to work signed-out (handler.ts redacts
    // members-only content like jumpOffQuestions/chat/past-meetings/roster
    // for a caller with no claims, same Lambda/integration as every other
    // route). IP-throttled inside the handler itself (checkRateLimit),
    // since this is the one part of the API a fully anonymous caller can
    // hit at all.
    const publicRoutes: Array<{ path: string; methods: apigwv2.HttpMethod[] }> = [
      { path: "/chapters", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/recurrence", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/meetings", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/nearby-meetings", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/meetings/{date}", methods: [apigwv2.HttpMethod.GET] },
      { path: "/chapters/{chapterId}/topic", methods: [apigwv2.HttpMethod.GET] },
      { path: "/feature-flags", methods: [apigwv2.HttpMethod.GET] },
      { path: "/stats/last-week", methods: [apigwv2.HttpMethod.GET] },
    ];
    for (const route of publicRoutes) {
      this.api.addRoutes({ path: route.path, methods: route.methods, integration });
    }

    this.api.addRoutes({
      path: "/auth/phone/start",
      methods: [apigwv2.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration(
        "StartPhoneSignInIntegration",
        startPhoneSignInFn,
      ),
      // No authorizer - see startPhoneSignInFn's comment above.
    });

    this.api.addRoutes({
      path: "/auth/apple/start",
      methods: [apigwv2.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration(
        "StartAppleSignInIntegration",
        startAppleSignInFn,
      ),
      // No authorizer - see startAppleSignInFn's comment above.
    });
  }
}
