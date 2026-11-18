import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as lambdaNode from "aws-cdk-lib/aws-lambda-nodejs";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as iam from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import { lambdaLogGroup } from "./alerts";

export interface PhilosophyAuthProps {
  /** Public - Google OAuth client IDs are exposed client-side anyway. */
  googleClientId: string;
  googleClientSecretValue: cdk.SecretValue;
  /** Unique across all of Cognito - becomes <prefix>.auth.<region>.amazoncognito.com. */
  domainPrefix: string;
  callbackUrls: string[];
  logoutUrls: string[];
}

// Self-service signup via Google, through Cognito's Hosted UI (see
// docs/PLAN.md's Stack section for why this differs from
// arc-personal-assistant's hand-rolled 2-user InitiateAuth flow: this
// product needs open signup, not two pre-created accounts). The single
// global Admin tier is a Cognito Group - small and rarely changing, so
// checking it straight from the JWT (see api/src/lib/authz.ts) is simpler
// than a DynamoDB lookup. Chapter-scoped Leader status is NOT here - it
// lives in DynamoDB (chapters/membership-repo.ts) since it changes without
// requiring token reissuance.
export class PhilosophyAuth extends Construct {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;
  public readonly testClient: cognito.UserPoolClient;
  public readonly domain: cognito.UserPoolDomain;
  /** The phone/OTP custom-auth triggers, for error alarms (philosophy-stack.ts). */
  public readonly triggerFns: lambdaNode.NodejsFunction[];

  constructor(scope: Construct, id: string, props: PhilosophyAuthProps) {
    super(scope, id);

    this.userPool = new cognito.UserPool(this, "UserPool", {
      // Native email+password self-signup (App Notes: "Google sign-in and
      // email sign-in") alongside Google and phone/OTP - Cognito handles
      // the verification-code email and password storage/hashing itself,
      // no custom Lambda trigger needed (unlike phone's CUSTOM_AUTH).
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      // NOT required: phone/OTP sign-up (start-phone-signin.ts) creates
      // users with only a phone_number, no email - a required standard
      // attribute is enforced on every user regardless of creation path,
      // so `required: true` here would make AdminCreateUser reject every
      // phone-only sign-up. Google users still get email fine since
      // Google's federation always supplies it, and email+password
      // sign-up always collects one too (web/src/lib/email-auth.ts).
      standardAttributes: { email: { required: false, mutable: true } },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    // AWS::Cognito::UserPool's tags live under this CFN-specific property
    // (UserPoolTags), which the L2 `cognito.UserPool` doesn't expose as a
    // prop - and the stack-level `cdk.Tags.of()` aspect (philosophy-
    // stack.ts) can't reach it either way, since UserPool isn't ITaggable.
    // The L1 escape hatch is the only way to tag this resource.
    (this.userPool.node.defaultChild as cognito.CfnUserPool).userPoolTagsRaw = {
      Project: "arc-philosophy",
    };

    new cognito.CfnUserPoolGroup(this, "AdminsGroup", {
      userPoolId: this.userPool.userPoolId,
      groupName: "Admins",
      description: "Global Admin tier - see docs/SPEC.md's Users & Access Control",
    });

    // Phone + SMS-OTP sign-in (SPEC.md's Users & Access Control: "no
    // password stored") as a second option alongside Google - a Cognito
    // custom auth challenge, not the newer built-in passwordless USER_AUTH
    // flow, so it uses well-established Lambda triggers instead of a
    // feature this repo can't verify by deploying. See api/src/auth/ for
    // the trigger implementations and start-phone-signin.ts for the public
    // bootstrap endpoint that creates the Cognito user (see
    // infra/lib/constructs/api.ts's unauthenticated /auth/phone/start
    // route) before the browser talks to Cognito directly.
    //
    // DISABLED: phone sign-in is switched off for now (PHONE_SIGNIN_ENABLED
    // in api.ts and web/src/lib/phone-auth.ts). These triggers stay
    // deployed so turning it back on is just flipping those flags - and
    // Sign in with Apple (iOS app; api/src/auth/apple.ts) uses these same
    // triggers, answering the challenge with an Apple identity token.
    const defineAuthChallenge = new lambdaNode.NodejsFunction(this, "DefineAuthChallenge", {
      entry: path.join(__dirname, "../../../api/src/auth/define-challenge.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: cdk.Duration.seconds(5),
      logGroup: lambdaLogGroup(this, "DefineAuthChallengeLogs"),
    });
    const createAuthChallenge = new lambdaNode.NodejsFunction(this, "CreateAuthChallenge", {
      entry: path.join(__dirname, "../../../api/src/auth/create-challenge.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      timeout: cdk.Duration.seconds(10),
      logGroup: lambdaLogGroup(this, "CreateAuthChallengeLogs"),
    });
    // SNS's direct-to-phone-number Publish has no resource-level ARN to
    // scope to - Resource: "*" is the standard, documented IAM shape for
    // SMS sending via SNS.
    createAuthChallenge.addToRolePolicy(
      new iam.PolicyStatement({ actions: ["sns:Publish"], resources: ["*"] }),
    );
    const verifyAuthChallenge = new lambdaNode.NodejsFunction(this, "VerifyAuthChallenge", {
      entry: path.join(__dirname, "../../../api/src/auth/verify-challenge.ts"),
      handler: "handler",
      runtime: lambda.Runtime.NODEJS_24_X,
      // Room to fetch Apple's signing keys on a cold start (Sign in with Apple).
      timeout: cdk.Duration.seconds(10),
      logGroup: lambdaLogGroup(this, "VerifyAuthChallengeLogs"),
    });

    this.triggerFns = [defineAuthChallenge, createAuthChallenge, verifyAuthChallenge];
    this.userPool.addTrigger(cognito.UserPoolOperation.DEFINE_AUTH_CHALLENGE, defineAuthChallenge);
    this.userPool.addTrigger(cognito.UserPoolOperation.CREATE_AUTH_CHALLENGE, createAuthChallenge);
    this.userPool.addTrigger(
      cognito.UserPoolOperation.VERIFY_AUTH_CHALLENGE_RESPONSE,
      verifyAuthChallenge,
    );

    const google = new cognito.UserPoolIdentityProviderGoogle(this, "Google", {
      userPool: this.userPool,
      clientId: props.googleClientId,
      clientSecretValue: props.googleClientSecretValue,
      scopes: ["openid", "email", "profile"],
      attributeMapping: {
        email: cognito.ProviderAttribute.GOOGLE_EMAIL,
        givenName: cognito.ProviderAttribute.GOOGLE_GIVEN_NAME,
        familyName: cognito.ProviderAttribute.GOOGLE_FAMILY_NAME,
        profilePicture: cognito.ProviderAttribute.GOOGLE_PICTURE,
      },
    });

    this.domain = this.userPool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: props.domainPrefix },
    });

    this.userPoolClient = this.userPool.addClient("WebClient", {
      generateSecret: false, // public client - a static SPA can't hold a secret
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.GOOGLE],
      // Lets the same client also drive the phone/OTP CUSTOM_AUTH flow
      // (web/src/lib/phone-auth.ts) and the email+password USER_PASSWORD_AUTH
      // flow (web/src/lib/email-auth.ts) alongside Google's OAuth flow below.
      authFlows: { custom: true, userPassword: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: props.callbackUrls,
        logoutUrls: props.logoutUrls,
      },
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
    });
    // CloudFormation can't infer this ordering from the properties alone -
    // the client references the Google provider only by name in
    // supportedIdentityProviders, not by a direct attribute (Ref/GetAtt).
    this.userPoolClient.node.addDependency(google);

    // USER_PASSWORD_AUTH client used only by e2e/ (Playwright) so tests can
    // get a real, API-Gateway-valid ID token without driving Google's OAuth
    // consent screen (fragile/bot-detected in a headless browser) or SMS.
    // Entirely separate from the production WebClient above - it carries
    // no OAuth/Hosted-UI config, only a direct password-auth flow, so it
    // can't be used to widen the real login surface. See
    // scripts/e2e/seed-test-admin.ts for the seeded test account.
    this.testClient = this.userPool.addClient("TestClient", {
      generateSecret: false,
      authFlows: { userPassword: true, adminUserPassword: true },
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
    });
  }
}
