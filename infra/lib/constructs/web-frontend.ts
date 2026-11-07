import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as cdk from "aws-cdk-lib";
import type * as acm from "aws-cdk-lib/aws-certificatemanager";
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
  // The site's public domain; the distribution's own *.cloudfront.net
  // domain keeps working alongside it.
  domainName: string;
  certificate: acm.ICertificate;
  /** The media bucket's S3 host - where presigned photo uploads PUT to (api/src/media/presign.ts). */
  mediaUploadHost: string;
}

// The inline <script> blocks in web/index.html (the apps' viewport
// tweak and the config placeholder), hashed so the CSP below can allow
// exactly those and nothing else inline. Read from the built index.html
// at synth time, so the hashes can't drift from what's deployed.
// Group/meeting page snapshots written before 2026-11-05 (api/src/
// chapters/og-snapshot.ts) carry an inline module script that loads the
// live bundle; newer ones reference /live-bundle.js instead. The old
// snapshots stay until each is rewritten (a group's on its next edit, a
// meeting's by the daily job), so their one inline script is allowed by
// hash too - without it every shared link to such a page opens blank.
const LEGACY_SNAPSHOT_LOADER_HASH = "'sha256-/VDZzA86jeaPuPU0FWQkSZiyBZNBUclbSf0/Qg/oxNA='";
// Snapshots are copies of index.html, so they also keep whichever viewport
// tweak was live when they were written. This is the Android-only version
// from before 2026-11-06. It does nothing on the web, but without its hash
// every such page logs a CSP violation.
const LEGACY_VIEWPORT_TWEAK_HASH = "'sha256-sVx9USCPBGbl0eCgAeEqIWSs1GrJIA/9oerzEGDYQVg='";

function inlineScriptHashes(indexHtml: string): string[] {
  const hashes: string[] = [LEGACY_SNAPSHOT_LOADER_HASH, LEGACY_VIEWPORT_TWEAK_HASH];
  for (const match of indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    hashes.push(`'sha256-${crypto.createHash("sha256").update(match[1]).digest("base64")}'`);
  }
  return hashes;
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
  // Exposed so philosophy-stack.ts can grant the API Lambda read/write on
  // it directly (api/src/chapters/og-snapshot.ts writes a per-chapter
  // Open Graph HTML snapshot here on every chapter create/edit) - the API
  // construct is built before this one (it needs api.apiEndpoint), so
  // that grant/env-var wiring has to happen after both exist, in
  // philosophy-stack.ts, rather than as a constructor prop either way.
  public readonly bucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: WebFrontendProps) {
    super(scope, id);

    const bucket = new s3.Bucket(this, "Bucket", {
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    });
    this.bucket = bucket;

    const distRoot = path.join(__dirname, "../../../web/dist");

    // Security headers on every response. The CSP is the one that
    // matters: session tokens live in localStorage (web/src/lib/auth.ts),
    // so a script injection is the one thing that could lift a session -
    // scripts are limited to this origin plus index.html's own two inline
    // blocks (hashed above). Styles allow inline because React sets
    // element styles and DOMPurify'd Markdown may carry them; images
    // come from the media CDN and Google profile photos (any https);
    // connections go to the API, Cognito and the S3 upload host only;
    // the only frames are Google Maps embeds.
    const csp = [
      "default-src 'self'",
      `script-src 'self' ${inlineScriptHashes(
        fs.readFileSync(path.join(distRoot, "index.html"), "utf8"),
      ).join(" ")}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      `connect-src 'self' ${props.apiUrl} https://cognito-idp.${props.region}.amazonaws.com https://${props.cognitoDomain} https://${props.mediaUploadHost}`,
      // The embedded Google Maps on meeting pages.
      "frame-src https://www.google.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; ");
    const securityHeaders = new cloudfront.ResponseHeadersPolicy(this, "SecurityHeaders", {
      securityHeadersBehavior: {
        contentSecurityPolicy: { contentSecurityPolicy: csp, override: true },
        strictTransportSecurity: {
          accessControlMaxAge: cdk.Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
      },
    });

    this.distribution = new cloudfront.Distribution(this, "Distribution", {
      domainNames: [props.domainName],
      certificate: props.certificate,
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
      },
      // SPA client-side routing - unknown paths fall back to index.html.
      // ttl: 0 on both - CloudFront's ErrorCachingMinTTL otherwise defaults
      // to 5 minutes and applies to this rewritten response independently
      // of index.html's own Cache-Control: no-cache (which only governs a
      // request that resolves at "/" directly, not one that arrives via
      // this error-response rewrite) - every other route in this SPA
      // (/chapters/:id, /profile, /meetings/nearby, ...) goes through this
      // path, so without ttl: 0 a deploy could take up to 5 minutes to
      // reach any of them, silently serving the previous bundle in the
      // meantime. A real incident, not a hypothetical: this is what an
      // in-session live-verification pass caught (stale bundle still
      // wired to old, already-fixed API behavior, several deploys back).
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: cdk.Duration.seconds(0),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: "/index.html",
          ttl: cdk.Duration.seconds(0),
        },
      ],
    });

    // Vite's hashed assets (assets/index-<hash>.js/.css) are safe to cache
    // forever - a content change always produces a new filename, so there's
    // no staleness risk. Deployed as its own BucketDeployment so it can get
    // a different Cache-Control than index.html/config.js below.
    new s3deploy.BucketDeployment(this, "DeployAssets", {
      sources: [s3deploy.Source.asset(path.join(distRoot, "assets"))],
      destinationBucket: bucket,
      destinationKeyPrefix: "assets",
      cacheControl: [
        s3deploy.CacheControl.setPublic(),
        s3deploy.CacheControl.maxAge(cdk.Duration.days(365)),
        s3deploy.CacheControl.immutable(),
      ],
      prune: false,
    });

    // index.html and config.js are NOT content-hashed, so they must always
    // be revalidated with the origin - otherwise a browser that cached them
    // (S3/CloudFront send no Cache-Control by default, so browsers fall
    // back to heuristic caching) can keep serving a stale bundle reference
    // indefinitely after a deploy, even though CloudFront's own cache was
    // invalidated. This was silently undermining every deploy in this repo
    // so far: users would see old UI/behavior with no way to tell why.
    new s3deploy.BucketDeployment(this, "DeployRoot", {
      sources: [
        // config.js is excluded too: the copy mobile/scripts/write-config.mjs
        // drops into web/dist for the app bundle must never overwrite the
        // one generated below.
        s3deploy.Source.asset(distRoot, { exclude: ["assets", "assets/**", "config.js"] }),
        s3deploy.Source.data(
          "config.js",
          `window.PHILOSOPHY_CONFIG = ${JSON.stringify({
            apiUrl: props.apiUrl,
            userPoolId: props.userPoolId,
            userPoolClientId: props.userPoolClientId,
            cognitoDomain: props.cognitoDomain,
            region: props.region,
            // The public site's own address - the mobile apps (mobile/)
            // run this same bundle from an app-local origin, so links
            // meant for other people (Share, Invite Friends) can't be built
            // from window.location there.
            webUrl: `https://${props.domainName}`,
          })};`,
        ),
      ],
      destinationBucket: bucket,
      cacheControl: [s3deploy.CacheControl.noCache()],
      prune: false,
      distribution: this.distribution,
      distributionPaths: ["/", "/index.html", "/config.js"],
    });
  }
}
