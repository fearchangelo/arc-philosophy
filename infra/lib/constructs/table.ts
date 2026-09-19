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
      // A stray table costs nothing to keep; losing chapters/chat/audit
      // history to a fat-fingered stack teardown would sting.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
  }
}
