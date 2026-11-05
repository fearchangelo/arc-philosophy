import * as cdk from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import { Construct } from "constructs";

export interface MediaBucketProps {
  /** Origins allowed to PUT to a presigned upload URL - same list as the API's CORS. */
  allowedOrigins: string[];
}

// Chapter logos/photos and meeting photos. Private bucket + CloudFront
// (Origin Access Control) for reads, since this product's audience is
// genuinely global (30 countries) - see docs/PLAN.md's Stack section.
// Writes go direct-to-S3 via a presigned URL (api/src/media/presign.ts),
// not through this distribution.
export class MediaBucket extends Construct {
  public readonly bucket: s3.Bucket;
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: MediaBucketProps) {
    super(scope, id);

    this.bucket = new s3.Bucket(this, "Bucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.PUT],
          allowedOrigins: props.allowedOrigins,
          allowedHeaders: ["*"],
        },
      ],
      // Photos are worth keeping even if the stack is torn down.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.distribution = new cloudfront.Distribution(this, "Distribution", {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
    });
  }
}
