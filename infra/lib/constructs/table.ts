import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import { Construct } from "constructs";

// Single table, on-demand capacity - see docs/PLAN.md's Stack section for
// why (bursty, timezone-scattered traffic; no capacity planning wanted).
export class PhilosophyTable extends Construct {
  public readonly table: dynamodb.Table;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.table = new dynamodb.Table(this, "Table", {
      partitionKey: { name: "PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "SK", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      // Only rate-limit records (auth/rate-limit.ts) set this today - every
      // other item type has no `ttl` attribute and is therefore never
      // auto-expired.
      timeToLiveAttribute: "ttl",
      // A stray table costs nothing to keep; losing chapters/chat/audit
      // history to a fat-fingered stack teardown would sting.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Cross-chapter meeting lookups for Phase 3 (admin analytics, the
    // weekly photo collation) - GSI1PK="MEETING", GSI1SK="<date>#<chapterId>"
    // lets those queries range over a date window without a full table
    // scan (which would also read every chat message and audit entry in
    // the table). Only Meeting items set these attributes.
    this.table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: dynamodb.AttributeType.STRING },
    });

    // "Which chapters is this user a member/leader of" - the base table's
    // PK=CHAPTER#<id>/SK=MEMBER#<userId> shape only supports looking up one
    // chapter's members, never the reverse (a user's own memberships
    // across chapters), without a full table scan. GSI2PK="MEMBER#<userId>",
    // GSI2SK="CHAPTER#<chapterId>" flips that. Only Membership items set
    // these attributes.
    this.table.addGlobalSecondaryIndex({
      indexName: "GSI2",
      partitionKey: { name: "GSI2PK", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "GSI2SK", type: dynamodb.AttributeType.STRING },
    });
  }
}
