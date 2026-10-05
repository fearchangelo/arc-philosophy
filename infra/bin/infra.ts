#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { CertStack } from "../lib/cert-stack";
import { PhilosophyStack } from "../lib/philosophy-stack";

const app = new cdk.App();

const account = process.env.CDK_DEFAULT_ACCOUNT;

const certStack = new CertStack(app, "PhilosophyCertStack", {
  env: { region: "us-east-1", account },
  crossRegionReferences: true,
});

new PhilosophyStack(app, "PhilosophyStack", {
  env: {
    region: process.env.CDK_DEFAULT_REGION ?? "ca-central-1",
    account,
  },
  crossRegionReferences: true,
  appCertificate: certStack.certificate,
});
