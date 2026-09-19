import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import { Construct } from "constructs";

export interface WebFrontendProps {
  apiUrl: string;
  userPoolId: string;
  userPoolClientId: string;
  cognitoDomain: string;
  region: string;
}

// React/Vite SPA on S3 + CloudFront (Origin Access Control). Unlike
// arc-personal-assistant's no-build-step static site, `web/` here is a real
// build - run `npm run build --workspace web` first so `web/dist` exists
// before `cdk deploy`/`cdk synth` (see docs/PLAN.md's Stack section for why
// this product's surface area warrants a real frontend build).
// config.js is generated at deploy time with the real API/Cognito values,
// so the built bundle itself stays environment-agnostic.
export class WebFrontend extends Construct {
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: WebFrontendProps) {
    super(scope, id);

    const bucket = new s3.Bucket(this, "Bucket", {
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    });

    this.distribution = new cloudfront.Distribution(this, "Distribution", {
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      // SPA client-side routing - unknown paths fall back to index.html.
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: "/index.html" },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: "/index.html" },
      ],
    });

    new s3deploy.BucketDeployment(this, "Deploy", {
      sources: [
        s3deploy.Source.asset(path.join(__dirname, "../../../web/dist")),
        s3deploy.Source.data(
          "config.js",
          `window.PHILOSOPHY_CONFIG = ${JSON.stringify({
            apiUrl: props.apiUrl,
            userPoolId: props.userPoolId,
            userPoolClientId: props.userPoolClientId,
            cognitoDomain: props.cognitoDomain,
            region: props.region,
          })};`,
        ),
      ],
      destinationBucket: bucket,
      distribution: this.distribution,
      distributionPaths: ["/*"],
    });
  }
}
