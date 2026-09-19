import * as cdk from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";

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
  public readonly domain: cognito.UserPoolDomain;

  constructor(scope: Construct, id: string, props: PhilosophyAuthProps) {
    super(scope, id);

    this.userPool = new cognito.UserPool(this, "UserPool", {
      selfSignUpEnabled: false, // no native username/password signup - Google only
      signInAliases: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    new cognito.CfnUserPoolGroup(this, "AdminsGroup", {
      userPoolId: this.userPool.userPoolId,
      groupName: "Admins",
      description: "Global Admin tier - see docs/SPEC.md's Users & Access Control",
    });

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
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [
          cognito.OAuthScope.OPENID,
          cognito.OAuthScope.EMAIL,
          cognito.OAuthScope.PROFILE,
        ],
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
  }
}
